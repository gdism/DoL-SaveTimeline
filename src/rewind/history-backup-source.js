// Factory-private optional connection to the verified normal-backup repository; no game or backup writes.
function createHistoryBackupSource(host,isDisposed,getHistories,provider){
    const raw=createDataTools(host.JSON),bytes=createByteTools(host),schema=createTimelineSchemas(host);
    const error=(code,reason)=>failure(code,'historical-backup-source',{reason:reason});
    const environment=()=>raw.stringify({namespace:host.Config?.saves?.id,gameVersion:host.StartConfig?.version||null,engineVersion:host.engineVersion||null});
    const available=()=>provider&&typeof provider.read==='function'&&typeof provider.list==='function';
    function selection(value){
        const v=schema.clone(value);if(!v||Object.keys(v).length!==4||Object.keys(v).some(k=>!['backupId','recordSha256','payloadSha256','revision'].includes(k)))throw Object.assign(Error('Exact published backup selection required'),{code:'REQUEST_INVALID'});
        schema.id(v.backupId);if(!/^[0-9a-f]{64}$/.test(v.recordSha256)||!/^[0-9a-f]{64}$/.test(v.payloadSha256)||!Number.isSafeInteger(v.revision)||v.revision<1)throw Object.assign(Error('Published metadata/payload SHA and revision required'),{code:'REQUEST_INVALID'});return v;
    }
    async function list(query,options){
        try{
            if(isDisposed())return error('MODULE_DISPOSED','History module disposed');if(!available())return error('HISTORICAL_SOURCE_UNAVAILABLE','Normal backup module is not connected');
            const q=schema.clone(query),before=environment();if(options?.signal?.aborted)return error('CANCELLED','Cancelled before backup enumeration');const result=await provider.list(q,options);
            if(isDisposed())return error('MODULE_DISPOSED','History module disposed');if(options?.signal?.aborted)return error('CANCELLED','Cancelled during backup enumeration');if(before!==environment())return error('ENVIRONMENT_MISMATCH','Environment changed during backup enumeration');return result;
        }catch(e){return error(e.code||'BACKUP_READ_FAILED',e.message);}
    }
    async function consume(input,budget,options,verifyOnly){
        try{
            if(isDisposed())return error('MODULE_DISPOSED','History module disposed');if(!available())return error('HISTORICAL_SOURCE_UNAVAILABLE','Normal backup module is not connected');
            const selected=selection(input),b=copyHistoryExtractionBudget(budget),before=environment();if(options?.signal?.aborted)return error('CANCELLED','Cancelled before backup read');
            const result=await provider.read(selected.backupId,options);
            if(isDisposed())return error('MODULE_DISPOSED','History module disposed');if(options?.signal?.aborted)return error('CANCELLED','Cancelled during backup read');if(before!==environment())return error('ENVIRONMENT_MISMATCH','Environment changed during backup read');if(!result.ok)return result;
            const v=result.value,record=v.record;
            if(record.backupId!==selected.backupId||record.recordSha256!==selected.recordSha256||record.payloadSha256!==selected.payloadSha256||record.revision!==selected.revision||!['ready','pending-attachment'].includes(record.status))return error('SOURCE_CHANGED','Selected published normal backup changed');
            if(typeof v.text!=='string'||v.text.length>b.maxChars)return error('HISTORY_BUDGET_EXCEEDED','Native input exceeds explicit character budget');
            const digest=await bytes.sha256(bytes.bytes(v.text));
            if(isDisposed())return error('MODULE_DISPOSED','History module disposed');if(options?.signal?.aborted)return error('CANCELLED','Cancelled during source digest');if(before!==environment())return error('ENVIRONMENT_MISMATCH','Environment changed during source digest');if(digest!==selected.payloadSha256)return error('HASH_MISMATCH','Verified normal text differs from selected payload digest');
            if(verifyOnly)return ok({nativeTextSha256:digest,sourceBackup:schema.clone(selected),sourceReadVerified:true},[...(result.warnings||[]),...(record.status==='pending-attachment'?[{code:'ATTACHMENT_INCOMPLETE',reason:'Normal body verified; timeline attachment unavailable'}]:[])]);
            const started=getHistories().startNativeSave(v.text,b,null,selected);
            if(started.ok){started.value.sourceBackup=schema.clone(selected);started.value.nativeTextSha256=digest;started.warnings.push(...(result.warnings||[]));if(record.status==='pending-attachment'&&!started.warnings.some(w=>w.code==='ATTACHMENT_INCOMPLETE'))started.warnings.push({code:'ATTACHMENT_INCOMPLETE',reason:'Normal native body is verified; timeline attachment remains unavailable'});}return started;
        }catch(e){return error(e.code||'BACKUP_READ_FAILED',e.message);}
    }
    return Object.freeze({list:list,start:(s,b,o)=>consume(s,b,o,false),verify:(s,b,o)=>consume(s,b,o,true),selection:selection});
}
