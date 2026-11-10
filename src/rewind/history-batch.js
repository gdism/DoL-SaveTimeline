// Explicit finite source batches. No discovery, default budgets, automatic retry or data eviction.
function createHistoryBatch(host,isDisposed,getSession,getHistories,readers,realtimePending){
    const schema=createTimelineSchemas(host),data=createDataTools(host.JSON),jobs=new WeakMap();let owned=null,disposed=false;
    const error=(code,reason)=>failure(code,'historical-batch',{reason:reason});
    const env=()=>data.stringify({namespace:host.Config?.saves?.id,gameVersion:host.StartConfig?.version||null,engineVersion:host.engineVersion||null});
    const get=h=>!disposed&&!isDisposed()&&jobs.get(h);
    const clear=c=>{if(c.timer!==null){host.clearTimeout(c.timer);c.timer=null;}};
    function problem(c,r){c.problem=r;c.processing=false;clear(c);}
    function schedule(c){if(disposed||isDisposed()||!c.processing||c.busy||c.complete||c.timer!==null)return;c.timer=host.setTimeout(()=>{c.timer=null;void pump(c);},c.budget.pollMs);}
    function valid(c){const s=c.session.inspect();return s.ok&&!s.value.disposed&&s.value.ownerId===c.ownerId&&env()===c.environment;}
    function blocked(c){
        if(!host.Engine?.isIdle?.()){c.waitingFor='game';c.deferrals.game++;return true;}
        if(c.session.inspect().value?.activeMutation){c.waitingFor='protected-application';c.deferrals.protectedApplication++;return true;}
        if(realtimePending()){c.waitingFor='realtime';c.deferrals.realtime++;return true;}c.waitingFor=null;return false;
    }
    function copySources(input,max){
        const a=schema.clone(input);if(!Array.isArray(a)||!a.length||a.length>max)throw Error('Explicit source count exceeds finite budget; no truncation');const seen=new Set();
        for(const s of a){
            const keys=Object.keys(s||{});let key;
            if(s.kind==='slot'&&keys.length===3&&keys.every(k=>['kind','slotRef','revision'].includes(k))){
                if(!/^[0-9a-f]{64}$/.test(s.revision))throw Error('Slot revision SHA required');const r=s.slotRef;if(!r||Object.keys(r).length!==3||Object.keys(r).some(k=>!['backend','kind','id'].includes(k))||!['idb','legacy'].includes(r.backend)||typeof r.id!=='string')throw Error('Exact native slot selection required');
                const auto=r.backend==='legacy'&&r.kind==='auto'&&r.id==='auto',n=Number(r.id);if(!auto&&(!Number.isSafeInteger(n)||n<0||n>=10000||String(n)!==r.id||r.kind!==(r.backend==='idb'&&n===0?'auto':'manual')))throw Error('Slot kind/id mismatch');key='slot:'+r.backend+':'+r.kind+':'+r.id;
            }else if(s.kind==='implicit'&&keys.length===2&&keys.includes('selection')){
                const r=s.selection;if(!r||Object.keys(r).length!==4||Object.keys(r).some(k=>!['backupId','recordSha256','payloadSha256','revision'].includes(k)))throw Error('Exact published backup selection required');schema.id(r.backupId);if(!/^[0-9a-f]{64}$/.test(r.recordSha256)||!/^[0-9a-f]{64}$/.test(r.payloadSha256)||!Number.isSafeInteger(r.revision)||r.revision<1)throw Error('Published revision and SHA required');key='implicit:'+r.backupId;
            }else throw Error('Unknown historical source selection');
            if(seen.has(key))throw Error('Duplicate source selection');seen.add(key);
        }return a;
    }
    async function pump(c){
        if(!c.processing||c.busy||c.complete||disposed||isDisposed())return;
        if(!valid(c)){problem(c,error('ENVIRONMENT_MISMATCH','Batch owner/environment changed'));return;}
        if(blocked(c)){schedule(c);return;}c.busy=true;
        try{
            const row=c.rows[c.index];
            if(!c.child){
                c.controller=new host.AbortController();row.state='reading';
                const r=await readers[row.source.kind](row.source,c.budget.entryBudget,{signal:c.controller.signal});
                if(r.ok){c.child=r.value.history;row.state='extracting';row.warnings=(r.warnings||[]).map(w=>Object.assign({},w));}
                // A late child stays owned and cancelled; never lose the only frozen input.
                if(disposed||isDisposed()){if(c.child){getHistories().cancel(c.child);getHistories().release(c.child);}return;}
                if(!c.processing){if(c.child)getHistories().cancel(c.child);row.state='cancelled';return;}
                if(!valid(c)){if(c.child)getHistories().cancel(c.child);problem(c,error('ENVIRONMENT_MISMATCH','Environment changed during source read'));return;}
                if(!r.ok){row.state='failed';problem(c,r);}return;
            }
            const inspected=getHistories().inspect(c.child);if(!inspected.ok){row.state='failed';problem(c,inspected);return;}const v=inspected.value;
            if(v.inFlight)return;
            if(v.complete){
                row.receipt={profileId:v.profileId,branchId:v.branchId,sourceSha256:v.sourceSha256,verified:v.verified,frozenFrames:v.frozenFrames,lastVerified:v.lastVerified?Object.assign({},v.lastVerified):null};
                const released=getHistories().release(c.child);if(!released.ok){problem(c,released);return;}c.child=null;row.state='complete';row.inputReleased=true;c.index++;
                c.complete=c.index===c.rows.length;if(c.complete)c.processing=false;
            }else if(v.problem||!v.processing){row.state='failed';problem(c,v.problem?failure(v.problem.code,v.problem.phase,v.problem.details):error('CANCELLED','Owned child stopped; explicit retry required'));}
        }catch(e){if(c.rows[c.index])c.rows[c.index].state='failed';problem(c,error(e.code||'HISTORY_BATCH_FAILED',e.message));}
        finally{c.busy=false;c.controller=null;schedule(c);}
    }
    function start(sources,budget){
        if(disposed||isDisposed())return error('MODULE_DISPOSED','Batch service disposed');
        try{
            if(owned)return error('OPERATION_BUSY','Release the previous owned finite batch first');
            const b=schema.clone(budget);if(!b||Object.keys(b).length!==3||Object.keys(b).some(k=>!['maxSources','entryBudget','pollMs'].includes(k))||!Number.isSafeInteger(b.maxSources)||b.maxSources<1||b.maxSources>100||!Number.isSafeInteger(b.pollMs)||b.pollMs<1||b.pollMs>60000)throw Error('Explicit finite batch budgets required');b.entryBudget=copyHistoryExtractionBudget(b.entryBudget);const a=copySources(sources,b.maxSources);
            if(!host.setTimeout||!host.clearTimeout||!host.AbortController)return error('ENGINE_UNSUPPORTED','Cancellable tasks unavailable');const session=getSession();if(!session.ok)return session;const s=session.value.inspect();if(!s.ok||s.value.disposed)return error('MODULE_DISPOSED','Batch owner unavailable');
            const h=Object.freeze({historyBatchCapabilityId:host.crypto.randomUUID()}),c={handle:h,session:session.value,ownerId:s.value.ownerId,environment:env(),budget:b,rows:a.map(source=>({source:source,state:'queued',receipt:null,inputReleased:false,warnings:[]})),index:0,child:null,timer:null,controller:null,busy:false,processing:true,complete:false,problem:null,waitingFor:null,deferrals:{game:0,protectedApplication:0,realtime:0}};
            jobs.set(h,c);owned=c;schedule(c);return ok({batch:h,selectedSources:a.length,selectionFrozen:true,defaultStartup:false});
        }catch(e){return error('REQUEST_INVALID',e.message);}
    }
    function inspect(h){const c=get(h);if(!c)return error(disposed||isDisposed()?'MODULE_DISPOSED':'OPERATION_INVALID','Owned batch capability required');const child=c.child?getHistories().inspect(c.child):null;return ok({complete:c.complete,processing:c.processing,inFlight:c.busy||!!child?.value?.inFlight,sourceReadInFlight:c.busy,currentIndex:c.index,completedSources:c.rows.filter(r=>r.state==='complete').length,verifiedEntries:c.rows.reduce((n,r)=>n+(r.receipt?.verified||0),0)+(child?.value?.verified||0),selectedSources:c.rows.length,rows:c.rows.map(r=>({source:schema.clone(r.source),state:r.state,inputReleased:r.inputReleased,receipt:r.receipt?schema.clone(r.receipt):null,warnings:r.warnings.map(w=>Object.assign({},w))})),currentHistory:c.child,current:child?.value||null,problem:c.problem?{code:c.problem.code,phase:c.problem.phase,details:Object.assign({},c.problem.details)}:null,waitingFor:c.waitingFor,deferrals:Object.assign({},c.deferrals),budget:schema.clone(c.budget),defaultStartup:false});}
    function cancel(h){const c=get(h);if(!c)return error('OPERATION_INVALID','Owned batch capability required');c.processing=false;clear(c);c.controller?.abort();if(c.child)getHistories().cancel(c.child);if(!c.complete)c.rows[c.index].state='cancelled';return ok({cancelRequested:true,inFlight:inspect(h).value.inFlight,frozenInputRetained:!!c.child,selectionRetained:true,storedDataDeleted:false});}
    function retry(h){const c=get(h);if(!c)return error('OPERATION_INVALID','Owned batch capability required');if(inspect(h).value.inFlight)return error('OPERATION_BUSY','Observe the previous attempt before retry');if(!valid(c))return error('ENVIRONMENT_MISMATCH','Original owner/environment required');if(c.complete)return ok({complete:true,scheduled:false});if(c.child){const r=getHistories().retry(c.child);if(!r.ok)return r;}c.processing=true;c.problem=null;c.rows[c.index].state=c.child?'extracting':'queued';schedule(c);return ok({scheduled:true,sameFrozenSelection:true,sameFrozenInput:!!c.child,automaticRetry:false});}
    function release(h){const c=get(h);if(!c)return error('OPERATION_INVALID','Owned batch capability required');if(inspect(h).value.inFlight)return error('OPERATION_BUSY','Observe cancellation before release');cancel(h);if(c.child){const r=getHistories().release(c.child);if(!r.ok)return r;}jobs.delete(h);owned=null;c.rows=[];c.child=null;return ok({released:true,storedDataDeleted:false});}
    function dispose(){if(disposed)return;if(owned){const c=owned;cancel(c.handle);if(c.child)getHistories().release(c.child);jobs.delete(c.handle);owned=null;}disposed=true;}
    return Object.freeze({start:start,inspect:inspect,cancel:cancel,retry:retry,release:release,dispose:dispose});
}
