// Portable normal metadata. The repository is given only a memory read driver, never storage.
function createArchiveImplicitRecord(host){
 const data=createDataTools(host.JSON),uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v),sha=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v),utc=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v,issue=(code,reason)=>{throw Object.assign(Error(reason),{code});};
 function freeze(input){const r=data.parsePlain(data.stringify(data.nativeData(input)),65536),required=['backupId','schemaVersion','requestId','requestFingerprint','createdAt','reason','profileRef','payloadId','nativeFormatVersion','payloadSha256','payloadBytes','historyCount','activeIndex','sourceBackend','pinned','captureRevision','attachmentState','status','revision','recordSha256','verifiedAt'],optional=['capturedAt','sourceSlotRef','attachmentRef'];if(!r||required.some(k=>!Object.hasOwn(r,k))||Object.keys(r).some(k=>!required.includes(k)&&!optional.includes(k))||r.schemaVersion!==1||!['backupId','requestId','payloadId'].every(k=>uuid(r[k]))||!['requestFingerprint','payloadSha256','captureRevision','recordSha256'].every(k=>sha(r[k]))||!utc(r.createdAt)||!utc(r.verifiedAt)||Object.hasOwn(r,'capturedAt')&&(!utc(r.capturedAt)||r.sourceBackend!=='current')||!['current','import','idb','legacy'].includes(r.sourceBackend))issue('SCHEMA_UNSUPPORTED','Unknown portable normal record');if(r.profileRef!==null&&(!r.profileRef||Object.keys(r.profileRef).length!==1||!uuid(r.profileRef.profileId)))issue('SCHEMA_UNSUPPORTED','Unknown profile reference');if(['idb','legacy'].includes(r.sourceBackend)){const ref=r.sourceSlotRef,integer=ref&&/^(0|[1-9][0-9]{0,3})$/.test(ref.id);if(!ref||Object.keys(ref).length!==3||ref.backend!==r.sourceBackend||typeof ref.id!=='string'||(ref.backend==='idb'?!integer||ref.kind!==(ref.id==='0'?'auto':'manual'):ref.kind==='auto'?ref.id!=='auto':ref.kind!=='manual'||!integer))issue('SCHEMA_UNSUPPORTED','Unknown normal source slot');}else if(Object.hasOwn(r,'sourceSlotRef'))issue('SCHEMA_UNSUPPORTED','Unexpected normal source slot');return r;}
 async function verify(input,text,options){const r=freeze(input),guard=()=>{if(options?.signal?.aborted)issue('CANCELLED','Normal record check cancelled');options?.check?.();if(typeof host.Engine?.isIdle==='function'&&!host.Engine.isIdle())issue('OPERATION_BUSY','Game has priority over normal metadata checks');const p=host.rewindReadPriority;if(p!=null&&(!p.ok||p.value?.version!==1||typeof p.value.realtimeBusy!=='boolean'))issue('PRIORITY_UNAVAILABLE','Known readonly priority protocol required');if(p?.value.realtimeBusy)issue('OPERATION_BUSY','Realtime recording has priority over metadata checks');};guard();if(typeof text!=='string')issue('REQUEST_INVALID','Selected native body required');const payload={payloadId:r.payloadId,text,sha256:r.payloadSha256,byteCount:r.payloadBytes,formatVersion:r.nativeFormatVersion},repository=createBackupRepository(host,{read:async()=>({record:r,payload})});const checked=await repository.read(r.backupId,{signal:options?.signal});guard();if(!checked.ok)issue(checked.code,checked.details?.reason||checked.code);return {record:checked.value.record,sourceAuthenticated:false,persistentDataWritten:false};}
 return Object.freeze({freeze,verify});
}

// The append-once storage record and the portable chain envelope have distinct hashes.
// Wire bytes travel in the existing attachment entry; only the exact storage metadata travels here.
function createStoredAttachmentRecord(host){
    const data=createDataTools(host.JSON),bytes=createByteTools(host),issue=(code,reason)=>{throw Object.assign(Error(reason),{code});};
    function freeze(input){
        const r=data.parsePlain(data.stringify(data.nativeData(input)),4096),keys=['schemaVersion','backupId','normalPayloadSha256','wireSha256','wireChars','storedAt','recordSha256'];
        if(!r||Array.isArray(r)||Object.keys(r).length!==keys.length||keys.some(k=>!Object.hasOwn(r,k))||r.schemaVersion!==1||
                !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(r.backupId)||
                !['normalPayloadSha256','wireSha256','recordSha256'].every(k=>typeof r[k]==='string'&&/^[0-9a-f]{64}$/.test(r[k]))||
                !Number.isSafeInteger(r.wireChars)||r.wireChars<1||typeof r.storedAt!=='string'||!Number.isFinite(Date.parse(r.storedAt))||new Date(r.storedAt).toISOString()!==r.storedAt)
            issue('ATTACHMENT_FORMAT_INVALID','Unknown stored attachment metadata');
        return r;
    }
    async function verify(input,wire,normal,options){
        const r=freeze(input),check=()=>{if(options?.signal?.aborted)issue('CANCELLED','Stored attachment check cancelled');options?.check?.();};check();
        if(typeof wire!=='string'||r.backupId!==normal.backupId||r.normalPayloadSha256!==normal.payloadSha256||r.wireChars!==wire.length)issue('ATTACHMENT_BINDING_MISMATCH','Stored attachment body binding differs');
        const {recordSha256,...metadata}=r;
        if(await bytes.sha256(bytes.bytes(data.stringify(metadata)))!==recordSha256||await bytes.sha256(bytes.bytes(wire))!==r.wireSha256)issue('HASH_MISMATCH','Stored attachment metadata or wire differs');check();return r;
    }
    return Object.freeze({freeze,verify});
}
