// Explicit revision-bound reads only. This service never loads or writes a game slot.
function createHistorySlotSource(host,isDisposed,getHistories){
    const reader=createSlotReader(host),raw=createDataTools(host.JSON);
    const env=()=>raw.stringify({namespace:host.Config?.saves?.id,gameVersion:host.StartConfig?.version||null,engineVersion:host.engineVersion||null});
    async function enumerate(backends){
        if(isDisposed())return failure('MODULE_DISPOSED','historical-slot-source');
        const before=env(),result=await reader.enumerate(backends);
        if(isDisposed())return failure('MODULE_DISPOSED','historical-slot-source');
        if(before!==env())return failure('ENVIRONMENT_MISMATCH','historical-slot-source');return result;
    }
    async function consume(slotRef,expectedRevision,budget,options,verifyOnly){
        try{
            if(isDisposed())return failure('MODULE_DISPOSED','historical-slot-source');
            if(typeof expectedRevision!=='string'||!/^[0-9a-f]{64}$/.test(expectedRevision))return failure('REQUEST_INVALID','historical-slot-source',{reason:'Selected slot revision SHA-256 required'});
            budget=copyHistoryExtractionBudget(budget);if(options?.signal?.aborted)return failure('CANCELLED','historical-slot-source');const before=env(),result=await reader.read(slotRef,expectedRevision);
            if(isDisposed())return failure('MODULE_DISPOSED','historical-slot-source');
            if(options?.signal?.aborted)return failure('CANCELLED','historical-slot-source');if(before!==env())return failure('ENVIRONMENT_MISMATCH','historical-slot-source');if(!result.ok)return result;
            const value=result.value;if(value.status!=='readable')return failure('SLOT_EMPTY','historical-slot-source',{slotRef:value.slotRef});
            if(verifyOnly){if(value.text.length>budget.maxChars)return failure('HISTORY_BUDGET_EXCEEDED','historical-slot-source');return ok({nativeTextSha256:value.sha256,sourceSlot:Object.assign({},value.slotRef,{revision:value.revision}),sourceReadVerified:true},result.warnings||[]);}
            const slot=Object.assign({},value.slotRef,{revision:value.revision}),started=getHistories().startNativeSave(value.text,budget,slot);
            if(started.ok)Object.assign(started.value,{sourceSlot:Object.assign({},slot),nativeTextSha256:value.sha256});return started;
        }catch(e){return failure(e.code||'SLOT_READ_FAILED','historical-slot-source',{reason:e.message,path:e.path||null});}
    }
    return Object.freeze({enumerate:enumerate,start:(r,v,b,o)=>consume(r,v,b,o,false),verify:(r,v,b,o)=>consume(r,v,b,o,true)});
}
