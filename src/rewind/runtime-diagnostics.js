// One document/game pool, shared even when backup and rewind are separate bundles.
function acquireRuntimeLogBuffer(host,moduleName,owner){
    const bad=(code,reason)=>{throw Object.assign(Error(reason),{code});},doc=host.document,key=Symbol.for('AutoBackup2.runtime-log-buffer'),namespace=host.Config?.saves?.id;
    if(!doc||typeof namespace!=='string'||!namespace)bad('ENGINE_NOT_READY','Known document/game required for shared log buffer');
    const d=Object.getOwnPropertyDescriptor(doc,key);if(d&&(d.get||d.set))bad('LOG_BUFFER_INCOMPATIBLE','Log pool accessor refused');let pool=d?.value;
    if(pool){const ds=Object.getOwnPropertyDescriptors(pool),keys=['version','namespace','attach','configure','inspect','lock','unlock','detach'];if(Reflect.ownKeys(ds).length!==keys.length||keys.some(k=>!ds[k]||ds[k].get||ds[k].set)||ds.version.value!==1||keys.slice(2).some(k=>typeof ds[k].value!=='function'))bad('LOG_BUFFER_INCOMPATIBLE','Unknown log buffer protocol');if(ds.namespace.value!==namespace)bad('ENVIRONMENT_MISMATCH','Log buffer belongs to another game');}
    else{
        const states=new Map();let limits={maxEvents:1000,maxBytes:8*1024*1024},writer=null;
        const inspect=()=>({version:1,namespace,parameters:{...limits},pendingEvents:[...states.values()].reduce((n,s)=>n+s.pending.length,0),pendingBytes:[...states.values()].reduce((n,s)=>n+s.pendingBytes,0),inFlight:writer!==null});
        pool=Object.freeze({version:1,namespace,
            attach:(module,token)=>{let state=states.get(module);if(state?.owner&&state.owner!==token||state?.busy)bad('OPERATION_BUSY','Another live logger owns this module buffer');if(!state){state={owner:null,config:null,pending:[],pendingBytes:0,problem:null,rejected:0,flushed:0,busy:false};states.set(module,state);}state.owner=token;return state;},
            configure:b=>{const v=inspect();if(writer||v.pendingEvents>b.maxEvents||v.pendingBytes>b.maxBytes)bad('OPERATION_BUSY','Cannot shrink below pending logs or change during flush');limits={...b};return inspect();},inspect,
            lock:token=>{if(writer)return false;writer=token;return true;},unlock:token=>{if(writer===token)writer=null;},
            detach:(module,token)=>{const state=states.get(module);if(state?.owner===token)state.owner=null;}
        });Object.defineProperty(doc,key,{value:pool,enumerable:false,writable:false,configurable:false});
    }
    return {pool,state:pool.attach(moduleName,owner)};
}
// Bounded metadata admission. Default background scheduling is a separate owner.
function createRuntimeDiagnostics(host,getFacts,providedStore,moduleName="rewind"){
    if(!["backup","rewind"].includes(moduleName))throw Object.assign(Error("Known diagnostic module required"),{code:"REQUEST_INVALID"});
    const scope=namespace=>moduleName+"|"+namespace;
    const data=createDataTools(host.JSON),bytes=createByteTools(host),copy=v=>data.parsePlain(data.stringify(data.nativeData(v)),65536),owner=Object.freeze({});const preparations=new Set();let preparing=false,disposed=false,busy=false,store=providedStore,shared=null,q={config:null,pending:[],pendingBytes:0,problem:null,rejected:0,flushed:0};
    const error=(code,reason)=>failure(code,'runtime-diagnostics',{reason}),repository=()=>store||(store=createRuntimeLogStore(host));
    function buffer(){if(!shared){const lease=acquireRuntimeLogBuffer(host,moduleName,owner);shared=lease.pool;q=lease.state;}if(shared.namespace!==host.Config?.saves?.id)throw Object.assign(Error('Log buffer game changed'),{code:'ENVIRONMENT_MISMATCH'});return shared;}
    function bounds(input){let b;try{b=copy(input);}catch(e){throw Object.assign(Error(e.message),{code:'REQUEST_INVALID'});}if(!b||Object.keys(b).length!==2||Object.keys(b).some(k=>!['maxEvents','maxBytes'].includes(k))||!Number.isSafeInteger(b.maxEvents)||b.maxEvents<1||b.maxEvents>10000||!Number.isSafeInteger(b.maxBytes)||b.maxBytes<1024||b.maxBytes>16*1024*1024)throw Object.assign(Error('Finite log maxEvents/maxBytes required'),{code:'REQUEST_INVALID'});return b;}
    function configureShared(input){if(disposed)return error('MODULE_DISPOSED','Diagnostics disposed');try{const b=bounds(input);return ok(buffer().configure(b));}catch(e){return error(e.code||'REQUEST_INVALID',e.message);}}
    function environment(){return {namespace:host.Config?.saves?.id||null,gameVersion:host.StartConfig?.version||null,engineVersion:host.engineVersion||null,userAgent:host.navigator?.userAgent||null,language:host.navigator?.language||null,platform:host.navigator?.platform||null,origin:host.location?.origin||null,protocol:host.location?.protocol||null};}
    function record(kind,details){
        if(disposed||!q.config)return error(disposed?'MODULE_DISPOSED':'LOG_NOT_ENABLED','Diagnostic admission unavailable');
        try{const total=buffer().inspect(),e=environment();if(!e.namespace)throw Error('Game namespace unavailable');const row={schemaVersion:1,id:host.crypto.randomUUID(),scope:scope(e.namespace),createdAt:new Date().toISOString(),kind,environment:e,details:copy(details||{})},size=bytes.bytes(data.stringify(row)).length;
            if(q.pending.length>=q.config.maxEvents||q.pendingBytes+size>q.config.maxBytes||total.pendingEvents>=total.parameters.maxEvents||total.pendingBytes+size>total.parameters.maxBytes){q.rejected++;q.problem=error('LOG_BUFFER_FULL','Shared diagnostic buffer full; original events retained, new details not recorded');return q.problem;}q.pending.push({row,size});q.pendingBytes+=size;return ok({eventId:row.id,queued:true,durable:false});
        }catch(e){q.problem=error(e.code||'LOG_EVENT_INVALID',e.message);return q.problem;}
    }
    function enable(budget){if(disposed)return error('MODULE_DISPOSED','Diagnostics disposed');try{const b=bounds(budget);buffer();if(busy||q.pending.length>b.maxEvents||q.pendingBytes>b.maxBytes)return error('OPERATION_BUSY','New diagnostic bounds cannot discard pending events');q.config=b;return record('enabled',{parameters:copy(b)});}catch(e){return error(e.code||'REQUEST_INVALID',e.message);}}
    function snapshot(){if(disposed)return error('MODULE_DISPOSED','Diagnostics disposed');try{return record('snapshot',getFacts());}catch(e){return error('LOG_SNAPSHOT_FAILED',e.message);}}
    function inspect(){return disposed?error('MODULE_DISPOSED','Diagnostics disposed'):ok({enabled:!!q.config,parameters:q.config?copy(q.config):null,pendingEvents:q.pending.length,pendingBytes:q.pendingBytes,inFlight:busy,rejectedEvents:q.rejected,verifiedWrites:q.flushed,problem:q.problem?{code:q.problem.code,phase:q.problem.phase,details:copy(q.problem.details)}:null,sharedBuffer:shared?shared.inspect():null,automaticFlush:false,environment:environment()});}
    async function flush(options){
        if(disposed)return error('MODULE_DISPOSED','Diagnostics disposed');if(busy)return error('OPERATION_BUSY','Diagnostic flush already running');if(!q.pending.length)return ok({verifiedWrites:q.flushed,pendingEvents:0,environmentTransitionsAtomic:true});
        try{if(!buffer().lock(owner))return error('OPERATION_BUSY','Another module log flush is running');}catch(e){return error(e.code||'LOG_BUFFER_INCOMPATIBLE',e.message);}busy=true;q.busy=true;
        try{while(q.pending.length){if(disposed||options?.signal?.aborted)return error(disposed?'MODULE_DISPOSED':'CANCELLED','Remaining original diagnostic events retained');const facts=getFacts();if(!host.Engine?.isIdle?.()||facts.realtimeBusy||facts.inFlight)return error('DIAGNOSTICS_DEFERRED','Game and realtime work have priority; no background spin');const item=q.pending[0],written=await repository().append(item.row,options?.signal),after=await repository().read(item.row.id);if(data.stringify(after)!==data.stringify(item.row))return q.problem=error('LOG_READBACK_FAILED','Diagnostic event readback differs; original input retained');if(written.transition){const env=await repository().read(written.transition.id);if(data.stringify(env)!==data.stringify(written.transition))return q.problem=error('LOG_READBACK_FAILED','Environment transition readback differs');}q.pending.shift();q.pendingBytes-=item.size;q.flushed++;}q.problem=null;return ok({verifiedWrites:q.flushed,pendingEvents:0,environmentTransitionsAtomic:true});}
        catch(e){return q.problem=error(e.name==='QuotaExceededError'?'QUOTA_EXCEEDED':e.code||'LOG_WRITE_FAILED',e.message);}
        finally{busy=false;q.busy=false;shared?.unlock(owner);}
    }
    async function page(query){if(disposed)return error('MODULE_DISPOSED','Diagnostics disposed');try{const e=environment();return ok(await repository().page(scope(e.namespace),copy(query)));}catch(e){return error(e.code||'LOG_READ_FAILED',e.message);}}
    async function prepare(input,options){
        if(disposed)return error('MODULE_DISPOSED','Diagnostics disposed');if(preparing)return error('OPERATION_BUSY','Another log preparation is running');let controller,forward;
        try{
            const budget=copyRuntimeLogExportBudget(input),env=copy(environment()),pendingAtStart=q.pending.length;if(!env.namespace)return error('ENGINE_NOT_READY','Known log namespace required');
            controller=new host.AbortController();forward=()=>controller.abort();preparations.add(controller);options?.signal?.addEventListener('abort',forward,{once:true});if(options?.signal?.aborted)forward();preparing=true;
            function guard(){if(disposed)throw Object.assign(Error('Diagnostics disposed'),{code:'MODULE_DISPOSED'});if(controller.signal.aborted)throw Object.assign(Error('Log preparation cancelled'),{code:'CANCELLED'});if(data.stringify(environment())!==data.stringify(env))throw Object.assign(Error('Log environment changed during preparation'),{code:'ENVIRONMENT_MISMATCH'});const facts=getFacts();if(!host.Engine?.isIdle?.()||facts.realtimeBusy||facts.inFlight)throw Object.assign(Error('Game/realtime work has priority; retry manually'),{code:'DIAGNOSTICS_DEFERRED'});}
            guard();const result=await repository().collect(scope(env.namespace),budget,controller.signal,guard);guard();const encoded=bytes.bytes(result.text);if(encoded.length!==result.byteCount||encoded.length>budget.maxBytes||result.entries>budget.maxEntries)throw Object.assign(Error('Collected log differs from bounds'),{code:'LOG_EXPORT_LIMIT'});const sha=await bytes.sha256(encoded);guard();
            return ok({format:'ab2-runtime-log-jsonl-v1',mimeType:'application/x-ndjson;charset=utf-8',scope:scope(env.namespace),text:result.text,entries:result.entries,byteCount:encoded.length,sha256:sha,durableSnapshot:true,indexCoverageVerified:result.indexCoverageVerified,pendingIncluded:false,pendingEventsAtStart:pendingAtStart,pendingEventsAtFinish:q.pending.length,downloadRequested:false,fullClone:false});
        }catch(e){return error(e.code||'LOG_PREPARE_FAILED',e.message);}
        finally{if(controller){preparations.delete(controller);options?.signal?.removeEventListener('abort',forward);preparing=false;}}
    }
    return Object.freeze({enable,configureShared,record,snapshot,inspect,flush,page,prepare,dispose:function(){disposed=true;for(const c of preparations)c.abort();shared?.detach(moduleName,owner);}});
}
