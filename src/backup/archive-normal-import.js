// Import one verified original normal record; game/config/continuity and other records remain separate operations.
function createFullArchiveNormalImport(host,isDisposed,inspect,providedStore,providedSideStore){
    const data=createDataTools(host.JSON),sha=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v),uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v),issue=(code,reason)=>{throw Object.assign(Error(reason),{code});};
    let store=providedStore,sideStore=providedSideStore;
    const environment=()=>data.stringify({namespace:host.Config?.saves?.id,gameVersion:host.StartConfig?.version,engineVersion:host.engineVersion});
    function same(a,b){if(a===b)return true;if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;const x=Object.getOwnPropertyDescriptors(a),y=Object.getOwnPropertyDescriptors(b),keys=Reflect.ownKeys(x);return keys.length===Reflect.ownKeys(y).length&&keys.every(k=>typeof k==='string'&&y[k]&&!x[k].get&&!x[k].set&&!y[k].get&&!y[k].set&&same(x[k].value,y[k].value));}
    async function importSelected(input,selection,budget,options){
        let committed=false,selected,record;
        try{
            const keys=['archiveSha256','backupId','recordSha256','revision'],d=Object.getOwnPropertyDescriptors(selection||{});
            if(Reflect.ownKeys(d).length!==4||keys.some(k=>!d[k]||d[k].get||d[k].set)||!sha(d.archiveSha256.value)||!sha(d.recordSha256.value)||!uuid(d.backupId.value)||!Number.isSafeInteger(d.revision.value)||d.revision.value<1)issue('REQUEST_INVALID','Exact archive, original normal record digest and revision required');
            selected=Object.fromEntries(keys.map(k=>[k,d[k].value]));const before=environment();
            const check=()=>{if(isDisposed())issue('MODULE_DISPOSED','Normal import owner disposed');if(options?.signal?.aborted)issue('CANCELLED','Normal import cancelled');if(environment()!==before)issue('ENVIRONMENT_MISMATCH','Normal import environment changed');const p=host.rewindReadPriority;if(p!=null&&(!p.ok||p.value?.version!==1||typeof p.value.realtimeBusy!=='boolean'))issue('PRIORITY_UNAVAILABLE','Known realtime priority required');if(!host.Engine?.isIdle?.()||p?.value.realtimeBusy)issue('OPERATION_BUSY','Game and realtime recording have priority');};
            check();const read=await inspect(input,budget,{signal:options?.signal,attachmentBudgets:options?.attachmentBudgets,liveTimelineBudgets:options?.liveTimelineBudgets,check});check();if(!read.ok)return read;
            const archive=read.value;if(archive.sha256!==selected.archiveSha256)issue('SOURCE_CHANGED','Selected full archive changed');if(!archive.compatibility.gameVersion||!archive.compatibility.engineVersion)issue('ENVIRONMENT_MISMATCH','Compatible archive game/engine required');
            const metadata=archive.implicitRecords.find(v=>v.record.backupId===selected.backupId);if(!metadata)issue('NORMAL_STORAGE_METADATA_MISSING','Original normal metadata required; no old metadata invented');record=metadata.record;
            if(record.recordSha256!==selected.recordSha256||record.revision!==selected.revision)issue('TARGET_CHANGED','Selected original normal record changed');
            const normal=archive.saves.find(v=>v.kind==='implicit'&&v.backupId===record.backupId);if(!normal)issue('NORMAL_BODY_MISSING','Verified original native body missing');
            let expectedSide=null;
            if(record.attachmentState==='stored-verified'){
                const side=archive.timelineAttachments.find(v=>v.backupId===record.backupId);
                if(!side?.storedRecord)issue('ATTACHMENT_COORDINATION_REQUIRED','Original verified immutable sidecar metadata must be included and staged first');
                const n=side.normal;
                if(!n||['backupId','payloadSha256','captureRevision','requestFingerprint','sourceBackend'].some(k=>n[k]!==record[k])||n.storedAt!==record.createdAt||(n.capturedAt??null)!==(record.capturedAt??null)||!same(n.profileRef,record.profileRef)||!same(n.sourceSlotRef,record.sourceSlotRef||null))issue('ATTACHMENT_BINDING_MISMATCH','Original normal provenance differs from its immutable sidecar');
                expectedSide={...side.storedRecord,wire:side.wire};
            }
            const checkSide=async()=>{if(!expectedSide)return;sideStore=sideStore||createTimelineAttachmentStore(host);const row=await sideStore.read(record.backupId,options?.signal);check();if(!same(row,expectedSide))issue('ATTACHMENT_COORDINATION_REQUIRED','Original immutable sidecar missing or changed; normal completion not confirmed');};
            await checkSide();check();
            const snapshot={record,payload:{payloadId:record.payloadId,text:normal.text,sha256:record.payloadSha256,byteCount:record.payloadBytes,formatVersion:record.nativeFormatVersion},request:{requestId:record.requestId,fingerprint:record.requestFingerprint,backupId:record.backupId}};
            store=store||createBackupStore(host);const inserted=await store.importExact(snapshot,options?.signal,check);committed=!inserted.alreadyStored;check();
            const after=await store.readExact(snapshot,options?.signal);check();if(!same(after,snapshot))issue('NORMAL_IMPORT_READBACK_FAILED','Imported normal record/payload/request readback differs');
            const verified=await createArchiveImplicitRecord(host).verify(after.record,after.payload.text,{signal:options?.signal,check});check();await checkSide();check();
            return ok({backupId:record.backupId,recordSha256:verified.record.recordSha256,revision:record.revision,pinned:record.pinned,status:record.status,archiveSha256:archive.sha256,alreadyStored:inserted.alreadyStored,committed,persistentDataWritten:committed,normalRecordPublished:true,normalBodyVerified:true,storedAttachmentVerified:!!expectedSide,normalCompletionStateUpdated:committed&&!!expectedSide,attachmentComplete:!!expectedSide,timelineImported:false,stateApplied:false,settingsApplied:false,sourceAuthenticated:false,fullClone:false});
        }catch(e){return failure(committed?'RECOVERY_PENDING':e.name==='QuotaExceededError'?'QUOTA_EXCEEDED':typeof e.code==='string'?e.code:'NORMAL_IMPORT_FAILED','import-original-normal-record',{reason:e.message,cause:e.code||e.name,backupId:selected?.backupId||null,recordSha256:record?.recordSha256||null,revision:record?.revision||null,committed,persistentDataWritten:committed,normalRecordPublished:committed,normalCompletionStateUpdated:committed&&record?.attachmentState==='stored-verified',attachmentComplete:false,stateApplied:false,settingsApplied:false,fullClone:false});}
    }
    return Object.freeze({importSelected});
}
