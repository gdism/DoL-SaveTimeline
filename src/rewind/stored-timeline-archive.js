// Export the already frozen attachment; never replace it with a new live-library snapshot.
function createStoredNormalTimelineArchive(host,isDisposed,isRealtimeBusy,getSession,services){
    const raw=createDataTools(host.JSON),schema=createTimelineSchemas(host),controllers=new Set();
    let disposed=false;
    const error=(code,reason)=>{throw Object.assign(Error(reason),{code});};
    const now=()=>host.performance?.now?.()??Date.now();
    const environment=()=>raw.stringify({namespace:host.Config?.saves?.id,gameVersion:host.StartConfig?.version||null,engineVersion:host.engineVersion||null});
    function value(result){if(!result.ok)error(result.code,result.details?.reason||result.code);return result.value;}
    async function build(input,inputBudgets,inputArchiveBudget,options){
        let controller,forward;
        try{
            const selected=schema.clone(input),keys=['backupId','recordSha256','payloadSha256','revision'];
            if(!selected||Object.keys(selected).length!==keys.length||keys.some(k=>!Object.hasOwn(selected,k)))error('REQUEST_INVALID','Exact current normal selection required');
            schema.id(selected.backupId);
            if(![selected.recordSha256,selected.payloadSha256].every(v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v))||!Number.isSafeInteger(selected.revision)||selected.revision<1)error('REQUEST_INVALID','Invalid normal selection');
            const budgets=services.copyBudgets(inputBudgets),archiveBudget=copyNormalTimelineArchiveBudget(inputArchiveBudget);
            const env=environment(),started=now(),session=value(getSession()),source=raw.stringify(value(session.inspect()).source);
            if(!host.AbortController)error('ENGINE_UNSUPPORTED','Cancellation unavailable');
            controller=new host.AbortController();controllers.add(controller);
            forward=()=>controller.abort();options?.signal?.addEventListener('abort',forward,{once:true});if(options?.signal?.aborted)forward();
            const check=()=>{
                if(disposed||isDisposed())error('MODULE_DISPOSED','Stored timeline export disposed');
                if(controller.signal.aborted)error('CANCELLED','Stored timeline export cancelled');
                if(environment()!==env)error('ENVIRONMENT_MISMATCH','Stored timeline export environment changed');
                if(!host.Engine?.isIdle?.()||isRealtimeBusy())error('OPERATION_BUSY','Game and realtime recording have priority');
                const current=value(session.inspect());
                if(current.activeMutation||current.recoveryPending)error(current.recoveryPending?'RECOVERY_PENDING':'OPERATION_BUSY','Protected operation prevents export');
                if(raw.stringify(current.source)!==source)error('SOURCE_CHANGED','Game source changed during export');
                if(now()-started>archiveBudget.maxMs)error('ARCHIVE_BUDGET_EXCEEDED','Whole stored timeline export elapsed budget exceeded');
            };
            const readNormal=async()=>{
                check();if(!services.readNormal)error('HISTORICAL_SOURCE_UNAVAILABLE','Normal provider unavailable');
                const normal=value(await services.readNormal(selected.backupId,{signal:controller.signal}));check();
                if(keys.some(k=>normal.record?.[k]!==selected[k]))error('SOURCE_CHANGED','Selected normal backup changed');
                return normal;
            };
            check();const stored=value(await services.readStored(selected,budgets,{signal:controller.signal}));check();
            if(!stored.storedPreparedChainVerified||!stored.immutable||typeof stored.wire!=='string')error('ATTACHMENT_UNAVAILABLE','Verified frozen attachment unavailable');
            const normal=await readNormal(),output=value(await services.build(stored.wire,normal.text,budgets,archiveBudget,{signal:controller.signal}));check();
            const final=await readNormal();
            if(final.text!==normal.text||raw.stringify(final.record)!==raw.stringify(normal.record))error('SOURCE_CHANGED','Normal backup changed while building ZIP');
            return ok({...output,storedAttachmentVerified:true,storedAttachmentRecordSha256:stored.recordSha256,normalSelectionVerified:true,liveTimelineSnapshotTaken:false,normalCompletionStateUpdated:false});
        }catch(e){return failure(typeof e.code==='string'?e.code:'STORED_ARCHIVE_FAILED','build-stored-normal-timeline-archive',{reason:e.message,partialResultReturned:false,persistentDataWritten:false,stateApplied:false,fullGameClone:false});}
        finally{options?.signal?.removeEventListener('abort',forward);if(controller)controllers.delete(controller);}
    }
    return Object.freeze({build,dispose:()=>{disposed=true;for(const c of controllers)c.abort();}});
}
