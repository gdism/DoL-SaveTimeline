function createRecoveryService(host,moduleName,snapshotCodec,getSession,providedRepository){
    let repository=providedRepository,disposed=false;const prepared=new Map(),controllers=new Set(),maxPrepared=4;
    function repo(){if(!repository)repository=createRecoveryRepository(host,createRecoveryStore(host,moduleName),snapshotCodec,moduleName);return repository;}
    function unavailable(phase){return failure('MODULE_DISPOSED',phase);}
    async function controlled(options,action){
        if(disposed)return unavailable('recovery-operation');if(!host?.AbortController)return failure('ENGINE_UNSUPPORTED','recovery-operation');
        const controller=new host.AbortController(),forward=()=>controller.abort();controllers.add(controller);
        try{options?.signal?.addEventListener('abort',forward,{once:true});if(options?.signal?.aborted)forward();return await action(controller.signal);}
        catch(error){return failure(error.code||'RECOVERY_OPERATION_FAILED','recovery-operation',{reason:error.message});}
        finally{controllers.delete(controller);options?.signal?.removeEventListener('abort',forward);}
    }
    async function save(entry,signal){
        if(entry.busy)return failure('OPERATION_BUSY','prepare-safety-copy',{operationId:entry.request.operationId});
        const fresh=entry.session.check(entry.ticket);if(!fresh.ok)return fresh;
        if(signal.aborted)return failure('CANCELLED','prepare-safety-copy',{operationId:entry.request.operationId});
        entry.busy=true;
        try{
            const result=await repo().save(entry.request,{signal:signal});if(!result.ok)return result;
            const details=Object.assign({},result.value,{stateApplied:false});entry.saved=details;
            if(disposed)return failure('MODULE_DISPOSED','prepare-safety-copy',Object.assign({committed:true},details));
            if(signal.aborted)return failure('CANCELLED','prepare-safety-copy',Object.assign({committed:true},details));
            const current=entry.session.check(entry.ticket);if(!current.ok)return failure(current.code,'prepare-safety-copy',Object.assign({committed:true},details));
            return ok(Object.assign({prepared:true,preparationTicketCurrent:true},details),result.warnings);
        }finally{entry.busy=false;}
    }
    function prepare(options){return controlled(options,async signal=>{
        if(signal.aborted)return failure('CANCELLED','prepare-safety-copy');
        if(prepared.size>=maxPrepared)return failure('PREPARATION_LIMIT','prepare-safety-copy',{reason:'Release an earlier in-memory preparation first; stored copies are retained'});
        const acquired=getSession();if(!acquired.ok)return acquired;const session=acquired.value,plan=session.prepare('restore-current');if(!plan.ok)return plan;
        const capturedAt=new Date().toISOString(),capture=snapshotCodec.capture();if(!capture.ok){session.cancel(plan.value.ticket);return capture;}
        const inspected=session.inspect();if(!inspected.ok){session.cancel(plan.value.ticket);return inspected;}
        const request={operationId:plan.value.ticket.operationId,source:Object.assign({ownerId:inspected.value.ownerId},plan.value.source),capturedAt:capturedAt,wire:capture.value.wire};
        const entry={request:request,ticket:plan.value.ticket,session:session,busy:false,saved:null};prepared.set(request.operationId,entry);return save(entry,signal);
    });}
    function retry(operationId,options){return controlled(options,signal=>{const entry=prepared.get(operationId);return entry?save(entry,signal):failure('OPERATION_INVALID','retry-safety-copy');});}
    function release(operationId){
        if(disposed)return unavailable('release-safety-preparation');const entry=prepared.get(operationId);if(!entry)return failure('OPERATION_INVALID','release-safety-preparation');
        if(entry.busy)return failure('OPERATION_BUSY','release-safety-preparation');entry.session.cancel(entry.ticket);prepared.delete(operationId);return ok({released:true,storedCopyDeleted:false,operationId:operationId});
    }
    function read(operationId,options){return controlled(options,async signal=>{
        if(signal.aborted)return failure('CANCELLED','read-safety-copy');const result=await repo().read(operationId);
        return signal.aborted?failure('CANCELLED','read-safety-copy'):disposed?unavailable('read-safety-copy'):result;
    });}
    function inspect(operationId){return disposed?Promise.resolve(unavailable('inspect-recovery-job')):repo().inspect(operationId);}
    return Object.freeze({prepare:prepare,retry:retry,release:release,read:read,inspect:inspect,
        dispose:function(){disposed=true;for(const c of controllers)c.abort();for(const entry of prepared.values())entry.session.cancel(entry.ticket);prepared.clear();}});
}
