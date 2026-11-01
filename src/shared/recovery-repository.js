function createRecoveryRepository(host,store,snapshotCodec,moduleName){
    const data=createDataTools(host.JSON),bytes=createByteTools(host),uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,digest=/^[0-9a-f]{64}$/;
    function issue(code,message){throw Object.assign(new Error(message),{code:code});}
    const hash=value=>bytes.sha256(bytes.bytes(typeof value==='string'?value:data.stringify(value)));
    const clone=value=>data.parsePlain(data.stringify(data.nativeData(value)),65536);
    function keys(value,expected){return value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===expected.length&&Object.keys(value).every(key=>expected.includes(key));}
    function id(value){if(typeof value!=='string'||!uuid.test(value))issue('REQUEST_INVALID','Full recovery operation UUID required');return value;}
    function source(value){
        const s=clone(value),fields=['ownerId','sourceInstanceId','generation','revision','namespace','gameVersion','engineVersion','identity'];
        if(!keys(s,fields)||typeof s.ownerId!=='string'||!uuid.test(s.ownerId)||typeof s.sourceInstanceId!=='string'||!uuid.test(s.sourceInstanceId)||!Number.isSafeInteger(s.generation)||s.generation<1||!Number.isSafeInteger(s.revision)||s.revision<0||typeof s.namespace!=='string'||!s.namespace||s.namespace.length>128||s.identity!=='observed-source-unbound'||![null,'string'].includes(s.gameVersion===null?null:typeof s.gameVersion)||![null,'string'].includes(s.engineVersion===null?null:typeof s.engineVersion))issue('SCHEMA_UNSUPPORTED','Invalid recovery source context');
        return s;
    }
    function iso(value){if(typeof value!=='string'||!Number.isFinite(Date.parse(value))||new Date(value).toISOString()!==value)issue('SCHEMA_UNSUPPORTED','Canonical recovery timestamp required');return value;}
    function metadata(copy){return Object.fromEntries(Object.entries(copy).filter(([key])=>!['wire','recordSha256'].includes(key)));}
    async function validateJob(job){
        if(!job)issue('RECOVERY_PENDING','Recovery job missing');
        const v=clone(job),fields=['schemaVersion','module','operationId','copySha256','copyRecordSha256','phase','revision','createdAt','jobSha256'];
        if(!keys(v,fields)||v.schemaVersion!==1||v.module!==moduleName||!['safety-staged','safety-ready'].includes(v.phase)||v.revision!==(v.phase==='safety-staged'?1:2)||typeof v.copySha256!=='string'||!digest.test(v.copySha256)||typeof v.copyRecordSha256!=='string'||!digest.test(v.copyRecordSha256))issue('SCHEMA_UNSUPPORTED','Invalid recovery job');
        id(v.operationId);iso(v.createdAt);const {jobSha256,...body}=v;if(typeof jobSha256!=='string'||await hash(body)!==jobSha256)issue('HASH_MISMATCH','Recovery job checksum mismatch');return v;
    }
    async function validate(bundle){
        const copy=bundle?.copy;if(!copy||!bundle.job)issue('RECOVERY_PENDING','Recovery copy or job missing');
        if(!keys(copy,['schemaVersion','module','operationId','source','format','capturedAt','payloadBytes','payloadSha256','wire','recordSha256'])||copy.schemaVersion!==1||copy.module!==moduleName||copy.format!==snapshotCodec.format||typeof copy.wire!=='string'||!Number.isSafeInteger(copy.payloadBytes)||copy.payloadBytes<1||typeof copy.payloadSha256!=='string'||!digest.test(copy.payloadSha256)||typeof copy.recordSha256!=='string'||!digest.test(copy.recordSha256))issue('SCHEMA_UNSUPPORTED','Invalid recovery copy');
        id(copy.operationId);iso(copy.capturedAt);source(copy.source);
        if(await hash(metadata(copy))!==copy.recordSha256)issue('HASH_MISMATCH','Recovery metadata checksum mismatch');
        const payload=bytes.bytes(copy.wire);if(payload.length!==copy.payloadBytes||await bytes.sha256(payload)!==copy.payloadSha256)issue('HASH_MISMATCH','Recovery state checksum mismatch');
        const decoded=snapshotCodec.decode(copy.wire);if(!decoded.ok)issue(decoded.code,decoded.details?.reason||'Recovery state unsupported');
        if(decoded.value.environment.namespace!==copy.source.namespace||decoded.value.environment.gameVersion!==copy.source.gameVersion||decoded.value.environment.engineVersion!==copy.source.engineVersion)issue('WRITE_CONFLICT','Recovery copy source versions differ');
        const job=await validateJob(bundle.job);
        if(job.operationId!==copy.operationId||job.copySha256!==copy.payloadSha256||job.copyRecordSha256!==copy.recordSha256||job.createdAt!==copy.capturedAt)issue('WRITE_CONFLICT','Recovery job/copy binding mismatch');
        return {copy:copy,job:job,usable:job.phase==='safety-ready',decoded:decoded.value};
    }
    function fail(error,phase,operationId,committed){return failure(committed?'RECOVERY_PENDING':error.name==='QuotaExceededError'?'QUOTA_EXCEEDED':typeof error.code==='string'?error.code:'RECOVERY_STORAGE_FAILED',phase,{operationId:operationId||null,committed:!!committed,cause:error.code||error.name,reason:error.message});}
    async function save(request,options){
        const signal=options?.signal;let operationId,committed=false;
        try{
            if(signal?.aborted)issue('CANCELLED','Recovery copy cancelled');
            const descriptors=Object.getOwnPropertyDescriptors(request||{});if(Object.values(descriptors).some(d=>d.get||d.set)||!keys(request,['operationId','source','capturedAt','wire']))issue('REQUEST_INVALID','Explicit immutable recovery request required');
            operationId=id(request.operationId);const context=source(request.source),capturedAt=iso(request.capturedAt),wire=request.wire;
            if(typeof wire!=='string')issue('REQUEST_INVALID','Complete session wire required');
            const decoded=snapshotCodec.decode(wire);if(!decoded.ok)issue(decoded.code,decoded.details?.reason||'Complete session unsupported');
            if(context.namespace!==decoded.value.environment.namespace||context.gameVersion!==decoded.value.environment.gameVersion||context.engineVersion!==decoded.value.environment.engineVersion)issue('WRITE_CONFLICT','Recovery source context mismatch');
            const payload=bytes.bytes(wire),payloadSha256=await bytes.sha256(payload);
            const copy={schemaVersion:1,module:moduleName,operationId:operationId,source:context,format:snapshotCodec.format,capturedAt:capturedAt,payloadBytes:payload.length,payloadSha256:payloadSha256,wire:wire};copy.recordSha256=await hash(metadata(copy));
            let job={schemaVersion:1,module:moduleName,operationId:operationId,copySha256:payloadSha256,copyRecordSha256:copy.recordSha256,phase:'safety-staged',revision:1,createdAt:capturedAt};job.jobSha256=await hash(job);
            if(signal?.aborted)issue('CANCELLED','Recovery copy cancelled before storage');
            const staged=await store.stage(copy,job,signal);committed=true;
            let verified=await validate(await store.read(operationId));
            if(verified.copy.recordSha256!==copy.recordSha256||verified.copy.wire!==wire)issue('WRITE_CONFLICT','Recovery copy changed after write');
            if(!verified.usable){
                const {jobSha256,...body}=verified.job;job=Object.assign({},body,{phase:'safety-ready',revision:2});job.jobSha256=await hash(job);
                await store.publish({copy:verified.copy,job:verified.job},job);verified=await validate(await store.read(operationId));
            }
            if(!verified.usable)issue('RECOVERY_PENDING','Recovery publication not verified');
            return ok({operationId:operationId,payloadSha256:copy.payloadSha256,payloadBytes:copy.payloadBytes,recordSha256:copy.recordSha256,safetyReady:true,existing:!!staged.existing},signal?.aborted?[{code:'CANCEL_AFTER_COMMIT',reason:'Complete protection copy already stored and verified'}]:[]);
        }catch(error){return fail(error,'save-recovery-copy',operationId,committed);}
    }
    async function read(operationId){try{id(operationId);const verified=await validate(await store.read(operationId));return ok(verified,verified.usable?[]:[{code:'RECOVERY_PENDING',reason:'Copy body verified but not published'}]);}catch(error){return fail(error,'read-recovery-copy',operationId,false);}}
    async function inspect(operationId){try{id(operationId);const job=await validateJob(await store.job(operationId));return ok({job:job,payloadRead:false});}catch(error){return fail(error,'inspect-recovery-job',operationId,false);}}
    return Object.freeze({save:save,read:read,inspect:inspect});
}
