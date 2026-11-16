// Sidecar first, normal CAS second, then full sidecar readback. Cross-database writes are not atomic.
function createNormalTimelineCompletion(host,isDisposed,isRealtimeBusy,getSession,services){
    const raw=createDataTools(host.JSON),schema=createTimelineSchemas(host),controllers=new Set();let disposed=false;
    const error=(code,reason)=>{throw Object.assign(Error(reason),{code});},now=()=>host.performance?.now?.()??Date.now();
    const env=()=>raw.stringify({namespace:host.Config?.saves?.id,gameVersion:host.StartConfig?.version||null,engineVersion:host.engineVersion||null});
    function value(r){if(!r.ok)error(r.code,r.details?.reason||r.code);return r.value;}
    function reference(v){return {format:'ab2-normal-timeline-completion-v1',backupId:v.record.backupId,normalPayloadSha256:v.record.normalPayloadSha256,wireSha256:v.record.wireSha256,wireChars:v.record.wireChars,attachmentRecordSha256:v.recordSha256};}
    async function complete(input,inputBudgets,options){
        let controller,forward,committed=false,recorded=false,backupId;
        try{
            const s=schema.clone(input),keys=['backupId','recordSha256','payloadSha256','revision'];
            if(!s||Object.keys(s).length!==4||keys.some(k=>!Object.hasOwn(s,k)))error('REQUEST_INVALID','Exact current normal selection required');
            backupId=schema.id(s.backupId);if(![s.recordSha256,s.payloadSha256].every(v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v))||!Number.isSafeInteger(s.revision)||s.revision<1)error('REQUEST_INVALID','Invalid normal selection');
            const b=services.copyBudgets(inputBudgets),environment=env(),started=now(),session=value(getSession()),source=raw.stringify(value(session.inspect()).source);
            if(!services.completeNormal)error('ATTACHMENT_COMPLETION_UNAVAILABLE','Private normal-completion writer unavailable');
            if(!host.AbortController)error('ENGINE_UNSUPPORTED','Cancellation unavailable');
            controller=new host.AbortController();controllers.add(controller);forward=()=>controller.abort();options?.signal?.addEventListener('abort',forward,{once:true});if(options?.signal?.aborted)forward();
            const check=()=>{
                if(disposed||isDisposed())error('MODULE_DISPOSED','Completion disposed');if(controller.signal.aborted)error('CANCELLED','Completion cancelled');
                if(env()!==environment)error('ENVIRONMENT_MISMATCH','Completion environment changed');
                if(!host.Engine?.isIdle?.()||isRealtimeBusy())error('OPERATION_BUSY','Game and realtime recording have priority');
                const current=value(session.inspect());if(current.activeMutation||current.recoveryPending)error(current.recoveryPending?'RECOVERY_PENDING':'OPERATION_BUSY','Protected operation prevents completion');
                if(raw.stringify(current.source)!==source)error('SOURCE_CHANGED','Game source changed');
                if(now()-started>b.envelope.maxMs)error('ATTACHMENT_BUDGET_EXCEEDED','Whole normal completion elapsed budget exceeded');
            };
            check();const before=value(await services.readStored(s,b,{signal:controller.signal}));check();
            if(!before.storedPreparedChainVerified||!before.immutable)error('ATTACHMENT_UNAVAILABLE','Fully verified persistent sidecar required');
            const ref=reference(before),result=await services.completeNormal(s,ref,{signal:controller.signal,check});
            if(!result.ok){committed=!!result.details?.committed;recorded=committed;error(result.code,result.details?.reason||result.code);}
            committed=!!result.value.committed;recorded=true;check();
            const selected=Object.fromEntries(keys.map(k=>[k,result.value.record[k]])),after=value(await services.readStored(selected,b,{signal:controller.signal}));check();
            if(!after.attachmentComplete||raw.stringify(reference(after))!==raw.stringify(ref)||after.wire!==before.wire)error('ATTACHMENT_READBACK_FAILED','Completed normal and frozen sidecar readback differ');
            return ok({backupId,selection:selected,normalRecord:result.value.record,attachmentRef:ref,attachmentComplete:true,normalCompletionRecorded:true,normalCompletionStateUpdated:committed,committed,alreadyComplete:!!result.value.alreadyComplete,persistentDataWritten:committed,stateApplied:false});
        }catch(e){return failure(recorded?'RECOVERY_PENDING':typeof e.code==='string'?e.code:'ATTACHMENT_COMPLETION_FAILED','complete-normal-timeline-attachment',{reason:e.message,cause:e.code||e.name,backupId:backupId||null,committed,normalCompletionRecorded:recorded,normalCompletionStateUpdated:committed,attachmentComplete:false,stateApplied:false});}
        finally{options?.signal?.removeEventListener('abort',forward);if(controller)controllers.delete(controller);}
    }
    return Object.freeze({complete,dispose:()=>{disposed=true;for(const c of controllers)c.abort();}});
}
