// Complete explicit parameters; no experimental budget is promoted to a product default.
function copyHistoricalBackgroundConfig(host,input){
    const s=createTimelineSchemas(host),v=s.clone(input),fields=(o,keys)=>o&&Object.keys(o).length===keys.length&&Object.keys(o).every(k=>keys.includes(k)),integer=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
    const bad=()=>{throw Object.assign(Error('Explicit historical scope, inventory/extraction/reuse budgets and pollMs required'),{code:'REQUEST_INVALID'});};
    if(!fields(v,['request','budget']))bad();const r=v.request,b=v.budget;
    if(!fields(r,['backends','includeImplicit'])||!Array.isArray(r.backends)||new Set(r.backends).size!==r.backends.length||r.backends.some(x=>!['idb','legacy'].includes(x))||typeof r.includeImplicit!=='boolean'||!r.backends.length&&!r.includeImplicit)bad();
    if(!fields(b,['inventory','extraction','reuse','pollMs'])||!integer(b.pollMs,1,60000))bad();
    const i=b.inventory,e=b.extraction,u=b.reuse;
    if(!fields(i,['maxCandidates','pageSize','delayMs'])||!integer(i.maxCandidates,1,20000)||!integer(i.pageSize,1,100)||!integer(i.delayMs,1,60000))bad();
    if(!fields(e,['batchSize','batchBudget','delayMs'])||!integer(e.batchSize,1,100)||!integer(e.delayMs,1,60000))bad();
    const q=e.batchBudget;if(!fields(q,['maxSources','entryBudget','pollMs'])||!integer(q.maxSources,e.batchSize,100)||!integer(q.pollMs,1,60000))bad();q.entryBudget=copyHistoryExtractionBudget(q.entryBudget);q.entryBudget.useConfiguredPacing=true;
    if(!fields(u,['pageSize','maxPages','reconstructionBudget'])||!integer(u.pageSize,1,50)||!integer(u.maxPages,1,20000))bad();u.reconstructionBudget=copyReconstructionBudget(u.reconstructionBudget);return v;
}
function createHistoricalBackground(host,isDisposed,getSession,getInventory,getExtractions,realtimePending,notify){
    const schema=createTimelineSchemas(host),jobs=new WeakMap();let owned=null,disposed=false;
    const error=(code,reason)=>failure(code,'historical-background',{reason:reason}),get=h=>!disposed&&!isDisposed()&&jobs.get(h),env=()=>({namespace:host.Config?.saves?.id,gameVersion:host.StartConfig?.version||null,engineVersion:host.engineVersion||null});
    const emit=(kind,details)=>{try{notify?.(kind,details);}catch(_){}};
    function clear(c){if(c.timer!==null){host.clearTimeout(c.timer);c.timer=null;}}
    function schedule(c){if(c.processing&&!c.complete&&!c.busy&&c.timer===null&&!disposed&&!isDisposed())c.timer=host.setTimeout(()=>{c.timer=null;pump(c);},c.config.budget.pollMs);}
    function valid(c){const s=c.session.inspect(),e=env();return !disposed&&!isDisposed()&&s.ok&&!s.value.disposed&&s.value.ownerId===c.ownerId&&Object.keys(e).every(k=>e[k]===c.environment[k]);}
    function child(c){return c.extraction?getExtractions().inspect(c.extraction):c.inventory?getInventory().inspect(c.inventory):null;}
    function fail(c,r){c.processing=false;c.problem=r;clear(c);emit('historical-background-failed',{phase:c.phase,code:r.code});}
    function blocked(c){if(!host.Engine?.isIdle?.()){c.waitingFor='game';c.deferrals.game++;return true;}if(c.session.inspect().value?.activeMutation){c.waitingFor='protected-application';c.deferrals.protectedApplication++;return true;}if(realtimePending()){c.waitingFor='realtime';c.deferrals.realtime++;return true;}c.waitingFor=null;return false;}
    function pump(c){
        if(!c.processing||c.busy||c.complete||disposed||isDisposed())return;
        if(!valid(c)){if(c.inventory)getInventory().cancel(c.inventory);if(c.extraction)getExtractions().cancel(c.extraction);fail(c,error('ENVIRONMENT_MISMATCH','Original background owner/environment required'));return;}
        if(blocked(c)){schedule(c);return;}c.busy=true;
        try{
            if(!c.inventory&&!c.extraction){const r=getInventory().start(c.config.request,c.config.budget.inventory);if(!r.ok){fail(c,r);return;}c.inventory=r.value.inventory;emit('historical-background-stage',{phase:'inventory'});return;}
            const r=child(c);if(!r?.ok){fail(c,r||error('OPERATION_INVALID','Owned background child unavailable'));return;}const v=r.value;if(v.inFlight)return;
            if(c.extraction){
                if(v.complete){c.complete=true;c.processing=false;c.phase='complete';emit('historical-background-complete',{verifiedEntries:v.verifiedEntries,completedSources:v.completedSources,reusedSources:v.reusedSources});}
                else if(v.problem||!v.processing)fail(c,v.problem?failure(v.problem.code,v.problem.phase,v.problem.details):error('CANCELLED','Owned extraction stopped; explicit retry required'));return;
            }
            if(v.complete){
                c.inventoryObservation={observed:v.observed,readable:v.readable,empty:v.empty,coverageComplete:v.coverageComplete,startedAt:v.startedAt,completedAt:v.completedAt};
                if(!v.coverageComplete){fail(c,error('INVENTORY_INCOMPLETE','Unknown or failed source coverage; not silently omitted'));return;}
                const b=c.config.budget,started=getExtractions().start(c.inventory,b.extraction,b.reuse);if(!started.ok){fail(c,started);return;}c.extraction=started.value.extraction;c.phase='extraction';
                const released=getInventory().release(c.inventory);if(!released.ok){getExtractions().cancel(c.extraction);fail(c,released);return;}c.inventory=null;emit('historical-background-stage',{phase:'extraction',observed:v.observed});
            }else if(v.problem||!v.processing)fail(c,v.problem?failure(v.problem.code,v.problem.phase,v.problem.details):error('CANCELLED','Owned inventory stopped; explicit retry required'));
        }catch(e){fail(c,error(e.code||'HISTORICAL_BACKGROUND_FAILED',e.message));}
        finally{c.busy=false;schedule(c);}
    }
    function start(request,budget){
        if(disposed||isDisposed())return error('MODULE_DISPOSED','Historical background disposed');
        try{if(owned)return error('OPERATION_BUSY','Release the owned historical background before starting another');const config=copyHistoricalBackgroundConfig(host,{request:request,budget:budget});
            if(!host.setTimeout||!host.clearTimeout)return error('ENGINE_UNSUPPORTED','Task scheduling unavailable');const s=getSession();if(!s.ok)return s;const state=s.value.inspect();if(!state.ok||state.value.disposed)return error('MODULE_DISPOSED','Background owner unavailable');
            const h=Object.freeze({historicalBackgroundCapabilityId:host.crypto.randomUUID()}),c={handle:h,config:config,session:s.value,ownerId:state.value.ownerId,environment:env(),phase:'inventory',inventory:null,extraction:null,inventoryObservation:null,processing:true,busy:false,complete:false,problem:null,timer:null,waitingFor:null,deferrals:{game:0,protectedApplication:0,realtime:0}};owned=c;jobs.set(h,c);schedule(c);emit('historical-background-start',{request:config.request,configuredPacing:true});return ok({background:h,parametersFrozen:true,configuredPacing:true,defaultStartup:false});
        }catch(e){return error(e.code||'REQUEST_INVALID',e.message);}
    }
    function inspect(h){const c=get(h);if(!c)return error('OPERATION_INVALID','Owned historical background required');const r=child(c);return ok({phase:c.phase,processing:c.processing,complete:c.complete,inFlight:c.busy||!!r?.value?.inFlight,problem:c.problem?{code:c.problem.code,phase:c.problem.phase,details:Object.assign({},c.problem.details)}:null,request:schema.clone(c.config.request),budget:schema.clone(c.config.budget),inventoryObservation:c.inventoryObservation?Object.assign({},c.inventoryObservation):null,current:r?.ok?r.value:null,waitingFor:c.waitingFor,deferrals:Object.assign({},c.deferrals),configuredPacing:true,automaticRetry:false,defaultStartup:false});}
    function cancel(h){const c=get(h);if(!c)return error('OPERATION_INVALID','Owned historical background required');c.processing=false;clear(c);if(c.inventory)getInventory().cancel(c.inventory);if(c.extraction)getExtractions().cancel(c.extraction);if(!c.complete)c.phase=c.extraction?'extraction':'inventory';emit('historical-background-cancel',{phase:c.phase,complete:c.complete});return ok({cancelRequested:true,inFlight:inspect(h).value.inFlight,storedDataDeleted:false});}
    function retry(h){const c=get(h);if(!c)return error('OPERATION_INVALID','Owned historical background required');if(inspect(h).value.inFlight)return error('OPERATION_BUSY','Observe previous background child outcome first');if(!valid(c))return error('ENVIRONMENT_MISMATCH','Original owner/environment required');if(c.complete)return ok({complete:true,scheduled:false});let rescan=false;
        if(c.extraction){const r=getExtractions().retry(c.extraction);if(!r.ok)return r;}
        else if(c.inventory){const status=getInventory().inspect(c.inventory);if(!status.ok)return status;if(!status.value.complete||!status.value.coverageComplete){const r=getInventory().release(c.inventory);if(!r.ok)return r;c.inventory=null;rescan=true;}}
        c.processing=true;c.problem=null;schedule(c);emit('historical-background-retry',{phase:c.phase,rescan:rescan});return ok({scheduled:true,inventoryRescan:rescan,sameFrozenExtraction:!!c.extraction,automaticRetry:false});
    }
    function receipts(h,q){const c=get(h);return c?.extraction?getExtractions().receipts(c.extraction,q):error(c?'SOURCE_NOT_INITIALIZED':'OPERATION_INVALID','Historical extraction receipts unavailable');}
    function release(h){const c=get(h);if(!c)return error('OPERATION_INVALID','Owned historical background required');if(inspect(h).value.inFlight)return error('OPERATION_BUSY','Wait for owned read/cancel outcome');cancel(h);if(c.extraction){const r=getExtractions().release(c.extraction);if(!r.ok)return r;}if(c.inventory){const r=getInventory().release(c.inventory);if(!r.ok)return r;}jobs.delete(h);owned=null;return ok({released:true,storedDataDeleted:false});}
    function dispose(){if(disposed)return;if(owned){cancel(owned.handle);jobs.delete(owned.handle);owned=null;}disposed=true;}
    return Object.freeze({start:start,inspect:inspect,cancel:cancel,retry:retry,receipts:receipts,release:release,dispose:dispose});
}
