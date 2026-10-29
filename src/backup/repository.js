function createBackupRepository(host, store, attachmentState) {
    const data=createDataTools(host.JSON), byteTools=createByteTools(host), codec=createNativeSaveCodec(host);
    const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
    const digestPattern=/^[0-9a-f]{64}$/;
    function issue(code,message){const e=new Error(message);e.code=code;throw e;}
    function uuid(value){if(typeof value!=='string'||!uuidPattern.test(value))issue('REQUEST_INVALID','Full UUID required');return value;}
    function cancelled(signal){if(signal?.aborted)issue('CANCELLED','Cancelled before publication');}
    function plain(value){return data.parsePlain(data.stringify(data.nativeData(value)),9*1024*1024);}
    function immutable(record){return Object.fromEntries(Object.entries(record).filter(([key])=>!['status','verifiedAt','revision','recordSha256'].includes(key)));}
    const hash=value=>byteTools.sha256(byteTools.bytes(typeof value==='string'?value:data.stringify(value)));
    function checkHistory(state){
        if(!state.delta)return;
        let previous,expanded=0;
        const limit=32*1024*1024;
        for(let n=0;n<state.delta.length;n++){
            if(n && typeof host.State?.deltaDecode!=='function')issue('ENGINE_UNSUPPORTED','Native delta decoder unavailable');
            const moment=n?host.State.deltaDecode([previous,state.delta[n]])?.[1]:state.delta[0];
            if(!moment || typeof moment.title!=='string' || !moment.variables || typeof moment.variables!=='object' || Array.isArray(moment.variables))issue('SAVE_FORMAT_INVALID','Delta does not reconstruct valid native moments');
            if(Object.hasOwn(moment,'pull')&&(!Number.isFinite(moment.pull)||moment.pull<0))issue('SAVE_FORMAT_INVALID','Invalid reconstructed random-state field');
            // Keep one previous moment, not the whole expanded history. JSON wrappers stay opaque.
            expanded+=data.stringify(moment).length;
            if(expanded>limit)issue('SAVE_EXPANSION_LIMIT','Reconstructed native history exceeds 32 Mi characters');
            previous=moment;
        }
    }
    function fail(e,phase,backupId){
        const code=e.name==='QuotaExceededError'?'QUOTA_EXCEEDED':typeof e.code==='string'?e.code:'BACKUP_STORAGE_FAILED';
        return failure(code,phase,{reason:e.message,backupId:backupId||null});
    }
    function freezeRequest(request){
        const value=plain(request);
        const keys=['requestId','text','profileRef','sourceBackend','sourceSlotRef','captureRevision'];
        if(!value || Object.keys(value).some(k=>!keys.includes(k)))issue('REQUEST_INVALID','Unsupported backup request field');
        uuid(value.requestId);
        if(typeof value.text!=='string')issue('REQUEST_INVALID','Native save text required');
        if(value.profileRef!==null){
            if(!value.profileRef || Object.keys(value.profileRef).some(k=>k!=='profileId'))issue('REQUEST_INVALID','Explicit profile reference or null required');
            uuid(value.profileRef.profileId);
        }
        if(!['current','idb','legacy','import'].includes(value.sourceBackend))issue('REQUEST_INVALID','Explicit source backend required');
        if(!digestPattern.test(value.captureRevision))issue('REQUEST_INVALID','Source revision SHA-256 required');
        if(['idb','legacy'].includes(value.sourceBackend)){
            const ref=value.sourceSlotRef;
            if(!ref || Object.keys(ref).some(k=>!['backend','kind','id'].includes(k)) || ref.backend!==value.sourceBackend ||
                !['auto','manual'].includes(ref.kind)||typeof ref.id!=='string'||ref.id.length>64)issue('REQUEST_INVALID','Source slot reference required');
            const numeric=/^(0|[1-9][0-9]{0,3})$/.test(ref.id);
            if(ref.backend==='idb' ? !numeric || ref.kind!==(ref.id==='0'?'auto':'manual') :
                ref.kind==='auto'?ref.id!=='auto':!numeric)issue('REQUEST_INVALID','Invalid backend-specific source slot');
        }else if(value.sourceSlotRef!==undefined)issue('REQUEST_INVALID','Unexpected source slot reference');
        return value;
    }
    async function validate(snapshot){
        if(!snapshot?.record || !snapshot.payload)issue('RECOVERY_PENDING','Backup record or payload missing');
        const record=plain(snapshot.record), payload=plain(snapshot.payload);
        uuid(record.backupId);uuid(record.payloadId);uuid(record.requestId);
        if(record.schemaVersion!==1 || record.payloadId!==payload.payloadId || record.reason!=='manual' ||
            !['staged','ready','pending-attachment'].includes(record.status)||
            !['absent','required-unavailable'].includes(record.attachmentState)||
            record.status==='ready'&&record.attachmentState!=='absent'||
            record.status==='pending-attachment'&&record.attachmentState!=='required-unavailable'||
            typeof record.createdAt!=='string'||!Number.isFinite(Date.parse(record.createdAt))||record.pinned!==false)issue('SCHEMA_UNSUPPORTED','Invalid backup schema/state');
        if(record.status==='staged' ? record.revision!==0 || record.verifiedAt!==undefined :
            record.revision!==1 || typeof record.verifiedAt!=='string' || !Number.isFinite(Date.parse(record.verifiedAt)))issue('SCHEMA_UNSUPPORTED','Invalid publication revision');
        if(await hash(immutable(record))!==record.recordSha256)issue('HASH_MISMATCH','Backup metadata checksum mismatch');
        const checked=codec.decode(payload.text,host.Config?.saves?.id,host.Story?.domId);
        if(!checked.ok)issue(checked.code,checked.details.reason);
        checkHistory(checked.value.nativeEnvelope.state);
        const content=byteTools.bytes(payload.text), sha=await byteTools.sha256(content);
        if(sha!==payload.sha256 || sha!==record.payloadSha256 || content.length!==payload.byteCount || content.length!==record.payloadBytes ||
            payload.formatVersion!=='dol-native-save-v1' || record.nativeFormatVersion!==payload.formatVersion ||
            record.historyCount!==checked.value.summary.historyCount || record.activeIndex!==checked.value.summary.activeIndex)issue('HASH_MISMATCH','Native save payload or summary mismatch');
        return {record:record,payload:payload,warnings:checked.warnings};
    }
    async function save(request,options){
        const signal=options?.signal;
        let backupId,committed=false;
        try{
            cancelled(signal);
            const input=freezeRequest(request);
            const checked=codec.decode(input.text,host.Config?.saves?.id,host.Story?.domId);
            if(!checked.ok)return checked;
            checkHistory(checked.value.nativeEnvelope.state);
            const bytes=byteTools.bytes(input.text), sha=await byteTools.sha256(bytes);
            const sourceSlotRef=input.sourceSlotRef?{backend:input.sourceSlotRef.backend,kind:input.sourceSlotRef.kind,id:input.sourceSlotRef.id}:null;
            const fingerprint=await hash({requestId:input.requestId,payloadSha256:sha,profileRef:input.profileRef,
                sourceBackend:input.sourceBackend,sourceSlotRef:sourceSlotRef,captureRevision:input.captureRevision,attachmentState:attachmentState});
            cancelled(signal);
            if(typeof host.crypto?.randomUUID!=='function')issue('ENGINE_UNSUPPORTED','UUID generator unavailable');
            const payloadId=host.crypto.randomUUID(),candidateBackupId=host.crypto.randomUUID();
            const record={backupId:candidateBackupId,schemaVersion:1,requestId:input.requestId,requestFingerprint:fingerprint,
                createdAt:new Date().toISOString(),reason:'manual',profileRef:input.profileRef,
                payloadId:payloadId,nativeFormatVersion:'dol-native-save-v1',payloadSha256:sha,payloadBytes:bytes.length,
                historyCount:checked.value.summary.historyCount,activeIndex:checked.value.summary.activeIndex,
                sourceBackend:input.sourceBackend,pinned:false,captureRevision:input.captureRevision,
                attachmentState:attachmentState,status:'staged',revision:0};
            if(input.sourceSlotRef)record.sourceSlotRef=input.sourceSlotRef;
            record.recordSha256=await hash(immutable(record));
            const snapshot=await store.stage({record:record,payload:{payloadId:payloadId,text:input.text,sha256:sha,byteCount:bytes.length,formatVersion:'dol-native-save-v1'}},signal);
            backupId=snapshot.record.backupId;
            // Read what actually committed, not the objects passed to the transaction.
            const verified=await validate(await store.read(backupId));
            if(verified.record.requestFingerprint!==fingerprint)issue('WRITE_CONFLICT','Request content changed');
            cancelled(signal);
            await store.publish(verified,signal);committed=true;
            const published=await validate(await store.read(backupId));
            if(!['ready','pending-attachment'].includes(published.record.status))issue('RECOVERY_PENDING','Publication not confirmed');
            const warnings=published.warnings.slice();
            if(published.record.status==='pending-attachment')warnings.push({code:'ATTACHMENT_INCOMPLETE',reason:'Native save preserved; timeline attachment not available'});
            if(signal?.aborted)warnings.push({code:'CANCEL_AFTER_COMMIT',reason:'Publication already committed and verified'});
            return ok(published.record,warnings);
        }catch(e){
            if(committed)return failure('RECOVERY_PENDING','save-implicit',{backupId:backupId,committed:true,cause:e.code||e.name,reason:e.message});
            return fail(e,'save-implicit',backupId);
        }
    }
    async function read(backupId){
        try{
            uuid(backupId);
            const verified=await validate(await store.read(backupId));
            if(verified.record.backupId!==backupId)issue('HASH_MISMATCH','Backup identity mismatch');
            if(verified.record.status==='staged')issue('RECOVERY_PENDING','Staged backup not published; retry original request explicitly');
            return ok({record:verified.record,text:verified.payload.text},verified.warnings);
        }catch(e){return fail(e,'read-implicit',backupId);}
    }
    async function list(query){
        try{
            const input=plain(query);
            if(!input || Object.keys(input).some(k=>!['limit','cursor'].includes(k)) || !Number.isInteger(input.limit)||input.limit<1||input.limit>100)issue('REQUEST_INVALID','Explicit page limit must be 1..100');
            if(input.cursor!==undefined&&input.cursor!==null && (!Array.isArray(input.cursor)||input.cursor.length!==2||typeof input.cursor[0]!=='string'||!uuidPattern.test(input.cursor[1])))issue('REQUEST_INVALID','Invalid backup cursor');
            const page=await store.page(input);
            const entries=[];
            for(const entry of page.entries){
                const record=plain(entry.record);
                const intact=await hash(immutable(record))===record.recordSha256;
                entries.push(intact?{backupId:record.backupId,createdAt:record.createdAt,status:record.status,
                    profileRef:record.profileRef,historyCount:record.historyCount,payloadBytes:record.payloadBytes,
                    attachmentState:record.attachmentState,verification:'read-required'}:
                    {backupId:record.backupId,status:'invalid',verification:'metadata-check-failed'});
            }
            return ok({entries:entries,nextCursor:page.nextCursor});
        }catch(e){return fail(e,'list-implicit');}
    }
    return Object.freeze({save:save,read:read,list:list});
}
