// Explicit inventory -> consecutive finite batches. No source rediscovery, identity adoption or automatic retry.
function createHistoryInventoryExtraction(host,isDisposed,getSession,getInventory,getBatches,realtimePending){
    const schema=createTimelineSchemas(host),data=createDataTools(host.JSON),jobs=new WeakMap();let owned=null,disposed=false;
    const error=(code,reason)=>failure(code,'inventory-history-extraction',{reason:reason}),get=h=>!disposed&&!isDisposed()&&jobs.get(h);
    const clear=c=>{if(c.timer!==null){host.clearTimeout(c.timer);c.timer=null;}};
    function schedule(c){if(disposed||isDisposed()||!c.processing||c.busy||c.complete||c.timer!==null)return;c.timer=host.setTimeout(()=>{c.timer=null;void pump(c);},c.budget.delayMs);}
    function fail(c,r){c.problem=r;c.processing=false;clear(c);}
    function valid(c){const s=c.session.inspect(),e=c.view.environment;return !disposed&&!isDisposed()&&s.ok&&!s.value.disposed&&s.value.ownerId===c.ownerId&&host.Config?.saves?.id===e.namespace&&(host.StartConfig?.version||null)===e.gameVersion&&(host.engineVersion||null)===e.engineVersion;}
    function blocked(c){if(!host.Engine?.isIdle?.()){c.waitingFor='game';c.deferrals.game++;return true;}if(c.session.inspect().value?.activeMutation){c.waitingFor='protected-application';c.deferrals.protectedApplication++;return true;}if(realtimePending()){c.waitingFor='realtime';c.deferrals.realtime++;return true;}c.waitingFor=null;return false;}
    async function pump(c){
        if(!c.processing||c.busy||c.complete||disposed||isDisposed())return;if(!valid(c)){if(c.batch)getBatches().cancel(c.batch);fail(c,error('ENVIRONMENT_MISMATCH','Original inventory environment/owner required'));return;}if(blocked(c)){schedule(c);return;}c.busy=true;
        try{
            if(c.batch){
                const r=getBatches().inspect(c.batch);if(!r.ok){fail(c,r);return;}const v=r.value;if(v.inFlight)return;
                if(v.complete){const receipts=v.rows.map(row=>({source:schema.clone(row.source),receipt:schema.clone(row.receipt),warnings:(row.warnings||[]).map(w=>Object.assign({},w))}));const released=getBatches().release(c.batch);if(!released.ok){fail(c,released);return;}c.receipts.push(...receipts);c.verified+=v.verifiedEntries;c.completedBatches++;c.batch=null;c.pending=[];return;}
                if(!v.processing||v.problem){fail(c,v.problem?failure(v.problem.code,v.problem.phase,v.problem.details):error('CANCELLED','Owned batch stopped; explicit retry required'));}return;
            }
            if(c.pending.length){const r=getBatches().start(c.pending,c.budget.batchBudget);if(!r.ok){fail(c,r);return;}c.batch=r.value.batch;return;}
            if(c.offset<c.view.total){const rows=c.view.page(c.offset,c.budget.batchSize);c.offset+=rows.length;c.pending=rows.filter(r=>r.selection).map(r=>r.selection);c.empty+=rows.length-c.pending.length;return;}
            c.complete=true;c.processing=false;
        }catch(e){fail(c,error(e.code||'HISTORY_EXTRACTION_FAILED',e.message));}
        finally{c.busy=false;schedule(c);}
    }
    function start(inventory,budget){
        if(disposed||isDisposed())return error('MODULE_DISPOSED','Inventory extraction disposed');
        try{
            if(owned)return error('OPERATION_BUSY','Release the owned inventory extraction first');const b=schema.clone(budget);
            if(!b||Object.keys(b).length!==3||Object.keys(b).some(k=>!['batchSize','batchBudget','delayMs'].includes(k))||!Number.isSafeInteger(b.batchSize)||b.batchSize<1||b.batchSize>100||!Number.isSafeInteger(b.delayMs)||b.delayMs<1||b.delayMs>60000)throw Error('Explicit finite inventory extraction budget required');
            const q=b.batchBudget;if(!q||Object.keys(q).length!==3||Object.keys(q).some(k=>!['maxSources','entryBudget','pollMs'].includes(k))||!Number.isSafeInteger(q.maxSources)||q.maxSources<b.batchSize||q.maxSources>100||!Number.isSafeInteger(q.pollMs)||q.pollMs<1||q.pollMs>60000)throw Error('Batch budget must admit one whole metadata page');q.entryBudget=copyHistoryExtractionBudget(q.entryBudget);
            if(!host.setTimeout||!host.clearTimeout||!host.AbortController)return error('ENGINE_UNSUPPORTED','Cancellable task scheduling required');const view=getInventory().acquire(inventory);if(!view.ok)return view;const s=getSession();if(!s.ok)return s;const state=s.value.inspect();if(!state.ok||state.value.disposed)return error('MODULE_DISPOSED','Creator owner unavailable');
            const h=Object.freeze({inventoryExtractionCapabilityId:host.crypto.randomUUID()}),c={handle:h,session:s.value,ownerId:state.value.ownerId,view:view.value,budget:b,offset:0,pending:[],batch:null,receipts:[],verified:0,empty:0,completedBatches:0,processing:true,busy:false,complete:false,problem:null,timer:null,waitingFor:null,deferrals:{game:0,protectedApplication:0,realtime:0}};if(!valid(c))return error('ENVIRONMENT_MISMATCH','Inventory environment changed');owned=c;jobs.set(h,c);schedule(c);return ok({extraction:h,observedSources:c.view.total,metadataFrozen:true,defaultStartup:false});
        }catch(e){return error('REQUEST_INVALID',e.message);}
    }
    function inspect(h){const c=get(h);if(!c)return error('OPERATION_INVALID','Owned inventory extraction required');const batch=c.batch?getBatches().inspect(c.batch):null;return ok({complete:c.complete,processing:c.processing,inFlight:c.busy||!!batch?.value?.inFlight,problem:c.problem?{code:c.problem.code,phase:c.problem.phase,details:Object.assign({},c.problem.details)}:null,observedSources:c.view.total,metadataConsumed:c.offset,emptySources:c.empty,completedSources:c.receipts.length+(batch?.value?.completedSources||0),verifiedEntries:c.verified+(batch?.value?.verifiedEntries||0),completedBatches:c.completedBatches,currentBatch:c.batch,current:batch?.value||null,waitingFor:c.waitingFor,deferrals:Object.assign({},c.deferrals),defaultStartup:false});}
    function receipts(h,query){const c=get(h);if(!c)return error('OPERATION_INVALID','Owned inventory extraction required');try{const q=schema.clone(query);if(!q||Object.keys(q).length!==2||Object.keys(q).some(k=>!['offset','limit'].includes(k))||!Number.isSafeInteger(q.offset)||q.offset<0||q.offset>c.receipts.length||!Number.isSafeInteger(q.limit)||q.limit<1||q.limit>100)throw Error('Explicit receipt offset and limit 1..100 required');const end=Math.min(c.receipts.length,q.offset+q.limit);return ok({entries:c.receipts.slice(q.offset,end).map(r=>schema.clone(r)),nextOffset:end<c.receipts.length?end:null,publishedSources:c.receipts.length,complete:c.complete});}catch(e){return error('REQUEST_INVALID',e.message);}}
    function cancel(h){const c=get(h);if(!c)return error('OPERATION_INVALID','Owned inventory extraction required');c.processing=false;clear(c);if(c.batch)getBatches().cancel(c.batch);return ok({cancelRequested:true,inFlight:inspect(h).value.inFlight,metadataAndInputsRetained:true,storedDataDeleted:false});}
    function retry(h){const c=get(h);if(!c)return error('OPERATION_INVALID','Owned inventory extraction required');if(inspect(h).value.inFlight)return error('OPERATION_BUSY','Observe previous attempt before retry');if(!valid(c))return error('ENVIRONMENT_MISMATCH','Original owner/environment required');if(c.complete)return ok({complete:true,scheduled:false});if(c.batch){const r=getBatches().retry(c.batch);if(!r.ok)return r;}c.processing=true;c.problem=null;schedule(c);return ok({scheduled:true,sameFrozenInventory:true,sameOwnedBatch:!!c.batch,automaticRetry:false});}
    function release(h){const c=get(h);if(!c)return error('OPERATION_INVALID','Owned inventory extraction required');if(inspect(h).value.inFlight)return error('OPERATION_BUSY','Observe cancellation before release');cancel(h);if(c.batch){const r=getBatches().release(c.batch);if(!r.ok)return r;}jobs.delete(h);owned=null;c.view=null;c.receipts=[];c.pending=[];return ok({released:true,storedDataDeleted:false});}
    function dispose(){if(disposed)return;if(owned){cancel(owned.handle);jobs.delete(owned.handle);owned=null;}disposed=true;}
    return Object.freeze({start:start,inspect:inspect,receipts:receipts,cancel:cancel,retry:retry,release:release,dispose:dispose});
}
