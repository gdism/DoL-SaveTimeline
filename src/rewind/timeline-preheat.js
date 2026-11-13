// Explicit, finite read-only preheat. It cannot authorize restoration or change recording policy.
function createTimelinePreheat(host,isDisposed,getSession,getTimeline,realtimePending,notify){
    const schema=createTimelineSchemas(host),jobs=new WeakMap();let owned=null,disposed=false;
    const error=(code,reason)=>failure(code,'timeline-preheat',{reason:reason}),emit=(kind,details)=>{try{notify?.(kind,schema.clone(details));}catch(_){}};
    function environment(){return {namespace:host.Config?.saves?.id,gameVersion:host.StartConfig?.version,engineVersion:host.engineVersion};}
    function current(c){const r=c.session.inspect();return r.ok&&!r.value.disposed&&r.value.ownerId===c.ownerId&&schema.sameSource(r.value.source,c.source)&&Object.keys(c.environment).every(k=>environment()[k]===c.environment[k]);}
    function blocked(c){const state=c.session.inspect().value;return !host.Engine?.isIdle?.()?'game':state.activeMutation||state.recoveryPending?'protectedApplication':realtimePending()?'realtime':null;}
    function get(h){return !disposed&&!isDisposed()?jobs.get(h):null;}
    function clear(c){if(c.timer!==null)host.clearTimeout(c.timer);c.timer=null;}
    function schedule(c,delay){if(c.processing&&!c.busy&&c.timer===null)c.timer=host.setTimeout(()=>{c.timer=null;void pump(c);},delay??c.budget.delayMs);}
    function fail(c,r){c.processing=false;c.phase='failed';c.problem={code:r.code,phase:r.phase,details:r.details||{}};clear(c);emit('timeline-preheat-failed',{code:r.code,completed:c.completed});}
    async function pump(c){
        if(!c.processing||c.busy||disposed||isDisposed())return;c.busy=true;
        try{
            if(!current(c)){fail(c,error('SOURCE_CHANGED','Preheat owner/source/environment changed'));return;}
            const block=blocked(c);
            if(block){c.waitingFor=block;c.deferrals[block]++;return;}c.waitingFor=null;
            if(getTimeline().inspectCache().generation!==c.cacheGeneration){fail(c,error('PREHEAT_INVALIDATED','Cache settings changed'));return;}
            const b=c.budget.reconstructionBudget,remaining={maxReads:b.maxReads-c.reads,maxPayloadBytes:b.maxPayloadBytes-c.bytes,maxMs:b.maxMs-Math.ceil(c.elapsed)};
            if(Object.values(remaining).some(x=>x<1)){fail(c,error('RECONSTRUCTION_BUDGET_EXCEEDED','Cumulative preheat budget exhausted'));return;}
            c.phase='reading';c.unitProgress=null;let yielded=null;const r=await getTimeline()[c.mode==='window'?'preheatWindow':'preheatNode'](c.targets[c.completed],{budget:remaining,signal:c.controller.signal,onProgress:p=>{if(c.busy&&!disposed&&!isDisposed())c.unitProgress=schema.clone(p);},live:()=>{if(!c.processing||disposed||isDisposed()||!current(c))return false;const reason=blocked(c);if(reason){yielded=reason;return false;}return true;}}),facts=r.ok?r.value:r.details||{};
            c.reads+=facts.metadataAndBodyReads||0;c.bytes+=facts.payloadBytes||0;c.elapsed+=facts.elapsedMs||0;c.unitProgress=null;
            if(!c.processing||disposed||isDisposed())return;if(!current(c)){fail(c,error('SOURCE_CHANGED','Preheat changed during read'));return;}if(!r.ok){if(r.code==='OPERATION_INVALID'&&yielded){if(getTimeline().inspectCache().generation!==c.cacheGeneration){fail(c,error('PREHEAT_INVALIDATED','Cache settings changed'));return;}c.waitingFor=yielded;c.deferrals[yielded]++;c.phase='waiting';return;}fail(c,r);return;}
            c.results.push(schema.clone(r.value));c.completed++;if(c.completed===c.targets.length){c.processing=false;c.phase='complete';emit('timeline-preheat-complete',{completed:c.completed,reads:c.reads,payloadBytes:c.bytes});}
        }catch(e){fail(c,error(e.code||'PREHEAT_FAILED',e.message));}
        finally{c.unitProgress=null;c.busy=false;schedule(c,c.waitingFor?c.budget.blockedPollMs:c.budget.delayMs);}
    }
    function start(input,budget,mode,options){
        if(disposed||isDisposed())return error('MODULE_DISPOSED','Preheat disposed');
        try{
            if(owned)return error('OPERATION_BUSY','Release the owned preheat first');const targets=schema.clone(input),b=schema.clone(budget),keys=['reconstructionBudget','delayMs','blockedPollMs'];
            if(!Array.isArray(targets)||!targets.length||targets.length>20||new Set(targets.map(x=>x?.nodeId)).size!==targets.length)throw Error('Explicit 1..20 unique targets required');
            for(const q of targets){if(!q||Object.keys(q).length!==2||!Object.hasOwn(q,'nodeId')||typeof q.recordSha256!=='string'||!/^[0-9a-f]{64}$/.test(q.recordSha256))throw Error('Exact target selection required');schema.id(q.nodeId);}
            if(!b||Object.keys(b).length!==3||Object.keys(b).some(k=>!keys.includes(k))||!['delayMs','blockedPollMs'].every(k=>Number.isSafeInteger(b[k])&&b[k]>=1&&b[k]<=60000))throw Error('Explicit preheat scheduling parameters required');b.reconstructionBudget=copyReconstructionBudget(b.reconstructionBudget);
            let cacheOptions=null;if(options!==undefined){cacheOptions=schema.clone(options);if(!cacheOptions||Object.keys(cacheOptions).length!==1||!Object.hasOwn(cacheOptions,'cache')||!cacheOptions.cache)throw Error('Exact explicit cache limits required');createVerifiedTimelineCache(host).configure(cacheOptions.cache);}
            if(!host.setTimeout||!host.clearTimeout||!host.AbortController)return error('ENGINE_UNSUPPORTED','Preheat scheduling unavailable');const acquired=getSession();if(!acquired.ok)return acquired;const state=acquired.value.inspect();if(!state.ok)return state;
            if(cacheOptions)getTimeline().configureCache(cacheOptions.cache);const cache=getTimeline().inspectCache();if(!cache.enabled)return error('CACHE_DISABLED','Explicit bounded cache must be configured first');
            const h=Object.freeze({timelinePreheatCapabilityId:host.crypto.randomUUID()}),c={handle:h,mode:mode==='window'?'window':'node',targets:targets,budget:b,session:acquired.value,ownerId:state.value.ownerId,source:schema.clone(state.value.source),environment:environment(),cacheGeneration:cache.generation,controller:new host.AbortController(),timer:null,busy:false,processing:true,phase:'scheduled',problem:null,completed:0,reads:0,bytes:0,elapsed:0,results:[],waitingFor:null,deferrals:{game:0,protectedApplication:0,realtime:0}};
            owned=c;jobs.set(h,c);schedule(c);emit('timeline-preheat-start',{targets:targets,budget:b});return ok({preheat:h,parametersFrozen:true,defaultEnabled:false});
        }catch(e){return error(e.code||'REQUEST_INVALID',e.message);}
    }
    function inspect(h){const c=get(h);return c?ok({mode:c.mode,phase:c.phase,processing:c.processing,inFlight:c.busy,completed:c.completed,total:c.targets.length,problem:c.problem?schema.clone(c.problem):null,targets:schema.clone(c.targets),budget:schema.clone(c.budget),results:schema.clone(c.results),currentUnit:c.unitProgress?schema.clone(c.unitProgress):null,metadataAndBodyReads:c.reads+(c.unitProgress?.metadataAndBodyReads||0),payloadBytes:c.bytes+(c.unitProgress?.payloadBytes||0),activeElapsedMs:c.elapsed+(c.unitProgress?.elapsedMs||0),elapsedIsSampled:true,waitingFor:c.waitingFor,deferrals:Object.assign({},c.deferrals),stateApplied:false,automaticRetry:false,defaultEnabled:false}):error(disposed||isDisposed()?'MODULE_DISPOSED':'OPERATION_INVALID','Owned preheat required');}
    function cancel(h){const c=get(h);if(!c)return error('OPERATION_INVALID','Owned preheat required');c.processing=false;if(c.phase!=='complete')c.phase='cancelled';clear(c);c.controller.abort();emit('timeline-preheat-cancel',{completed:c.completed,inFlight:c.busy});return ok({cancelRequested:true,inFlight:c.busy,stateApplied:false,storedDataDeleted:false});}
    function release(h){const c=get(h);if(!c)return error('OPERATION_INVALID','Owned preheat required');if(c.busy)return error('OPERATION_BUSY','Wait for in-flight cancellation outcome');cancel(h);jobs.delete(h);owned=null;return ok({released:true,storedDataDeleted:false});}
    return Object.freeze({start:start,inspect:inspect,cancel:cancel,release:release,dispose:()=>{if(disposed)return;if(owned){cancel(owned.handle);jobs.delete(owned.handle);owned=null;}disposed=true;}});
}
