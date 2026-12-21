// All physical sidecar payloads travel as original rows. Local operation receipts are not capabilities to clone.
function createStoredAttachmentSnapshot(host,isDisposed,providedInventory){
    const data=createDataTools(host.JSON),bytes=createByteTools(host),copy=v=>data.nativeData(v),clock=()=>host.performance?.now?.()??Date.now(),hash=v=>bytes.sha256(bytes.bytes(data.stringify(v)));
    const issue=(code,message)=>{throw Object.assign(Error(message),{code});},value=r=>{if(!r?.ok)issue(r?.code||'ATTACHMENT_SNAPSHOT_FAILED',r?.details?.reason||'Attachment inventory refused');return r.value;};
    const exact=(v,keys)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k)),sha=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v),integer=v=>Number.isSafeInteger(v)&&v>=0;
    const environment=()=>({namespace:host.Config?.saves?.id??null,gameVersion:host.StartConfig?.version??null,engineVersion:host.engineVersion??null});
    const validEnvironment=e=>exact(e,['namespace','gameVersion','engineVersion'])&&Object.values(e).every(v=>typeof v==='string'&&v.length>0&&v.length<=256);
    const base={persistentDataWritten:false,stateApplied:false,nativeSlotsWritten:false,normalRecordsPublished:false,normalBodiesIncluded:false,managementReceiptsIncluded:false,chainContentVerified:false,sourceAuthenticated:false,protectionPrepared:false,fullClone:false};
    function context(input,options){
        const budget=copyTimelineSnapshotBudget(copy(input??{maxRecords:20000,maxTableEncodedBytes:268435456,maxMs:120000})),started=clock(),document=host.document,env=data.stringify(environment());
        const check=()=>{if(isDisposed())issue('MODULE_DISPOSED','Attachment snapshot disposed');if(options?.signal?.aborted)issue('CANCELLED','Attachment snapshot cancelled');if(document!==host.document||env!==data.stringify(environment()))issue('ENVIRONMENT_MISMATCH','Attachment snapshot environment changed');if(clock()-started>budget.maxMs)issue('ATTACHMENT_SNAPSHOT_BUDGET_EXCEEDED','Attachment snapshot elapsed budget exceeded');const p=host.rewindReadPriority;if(p!=null&&(!p.ok||p.value?.version!==1||typeof p.value.realtimeBusy!=='boolean'))issue('PRIORITY_UNAVAILABLE','Known realtime priority required');if(!host.Engine?.isIdle?.()||p?.value.realtimeBusy)issue('OPERATION_BUSY','Game and realtime recording have priority');};
        check();return {budget,check};
    }
    async function verify(wire,input,options){
        try{
            const {budget,check}=context(input,options);if(options?.expectedWireSha256!==undefined&&!sha(options.expectedWireSha256))issue('REQUEST_INVALID','Known expected wire SHA required');
            if(typeof wire!=='string'||!wire.length)issue('ATTACHMENT_SNAPSHOT_INVALID','Snapshot text required');if(wire.length>budget.maxTableEncodedBytes)issue('ATTACHMENT_SNAPSHOT_BUDGET_EXCEEDED','Snapshot text exceeds byte budget');
            const encoded=bytes.bytes(wire);if(encoded.length>budget.maxTableEncodedBytes)issue('ATTACHMENT_SNAPSHOT_BUDGET_EXCEEDED','Snapshot encoded bytes exceeded');
            const packet=data.parsePlain(wire,budget.maxTableEncodedBytes);check();
            if(!exact(packet,['format','scope','environment','capturedAt','coverage','rows','recordSha256'])||packet.format!=='ab2-stored-attachment-snapshot-v1'||packet.scope!=='all-physical-sidecar-payload-rows'||!validEnvironment(packet.environment)||typeof packet.capturedAt!=='string'||!Number.isFinite(Date.parse(packet.capturedAt))||new Date(packet.capturedAt).toISOString()!==packet.capturedAt||!sha(packet.recordSha256)||!Array.isArray(packet.rows)||!exact(packet.coverage,['physicalRowsObserved','sidecarRows','localOperationReceiptsExcluded','managementReceiptsIncluded','normalBodiesIncluded'])||packet.coverage.managementReceiptsIncluded!==false||packet.coverage.normalBodiesIncluded!==false||!['physicalRowsObserved','sidecarRows','localOperationReceiptsExcluded'].every(k=>integer(packet.coverage[k]))||packet.coverage.sidecarRows!==packet.rows.length||packet.coverage.physicalRowsObserved!==packet.rows.length+packet.coverage.localOperationReceiptsExcluded||data.stringify(packet)!==wire)issue('ATTACHMENT_SNAPSHOT_INVALID','Exact canonical sidecar snapshot required');
            if(packet.rows.length>budget.maxRecords||packet.coverage.physicalRowsObserved>budget.maxRecords)issue('ATTACHMENT_SNAPSHOT_BUDGET_EXCEEDED','Snapshot row budget exceeded');
            const {recordSha256,...body}=packet;if(await hash(body)!==recordSha256)issue('HASH_MISMATCH','Snapshot content checksum differs');check();
            const ids=new Set();let prior='';for(const raw of packet.rows){check();const row=copy(raw),{wire:inner,...metadata}=row;
                const r=await createStoredAttachmentRecord(host).verify(metadata,inner,{backupId:metadata.backupId,payloadSha256:metadata.normalPayloadSha256},{signal:options?.signal,check});check();if(ids.has(r.backupId)||r.backupId<=prior)issue('ATTACHMENT_SNAPSHOT_INVALID','Unique sorted attachment identities required');ids.add(r.backupId);prior=r.backupId;
            }
            const wireSha256=await bytes.sha256(encoded);check();if(options?.expectedWireSha256!==undefined&&options.expectedWireSha256!==wireSha256)issue('HASH_MISMATCH','Snapshot differs from selected source');
            const current=environment(),mismatches=Object.keys(current).filter(k=>current[k]!==packet.environment[k]);
            return ok({...base,format:packet.format,scope:packet.scope,snapshot:packet,wireSha256,recordSha256,encodedBytes:encoded.length,sidecarRows:packet.rows.length,localOperationReceiptsExcluded:packet.coverage.localOperationReceiptsExcluded,storageIntegrityVerified:true,compatible:mismatches.length===0,environmentMismatches:mismatches,budget});
        }catch(e){return failure(typeof e.code==='string'?e.code:'ATTACHMENT_SNAPSHOT_INVALID','verify-stored-attachment-snapshot',{...base,reason:e.message,partialResultReturned:false});}
    }
    async function prepare(input,options){
        try{
            const {budget,check}=context(input,options),env=environment();if(!validEnvironment(env))issue('ENVIRONMENT_UNSUPPORTED','Known source namespace/game/engine versions required');
            const observed=value(await(providedInventory||createStoredAttachmentInventory(host,isDisposed)).capture(budget,{signal:options?.signal}));check();
            if(observed.format!=='ab2-stored-attachment-inventory-v1'||observed.scope!=='all-physical-sidecar-rows'||observed.normalMetadataBookendChecked!==true||observed.attachmentSnapshotAtomic!==true||observed.persistentDataWritten!==false||observed.stateApplied!==false||!Array.isArray(observed.frozenRows)||!integer(observed.physicalRowsObserved)||!integer(observed.counts?.localReceipts)||observed.physicalRowsObserved!==observed.frozenRows.length+observed.counts.localReceipts)issue('CLONE_PARTICIPANT_UNVERIFIED','Complete frozen physical attachment inventory required');
            const rows=copy(observed.frozenRows).sort((a,b)=>a.backupId.localeCompare(b.backupId));
            const body={format:'ab2-stored-attachment-snapshot-v1',scope:'all-physical-sidecar-payload-rows',environment:env,capturedAt:new Date().toISOString(),coverage:{physicalRowsObserved:observed.physicalRowsObserved,sidecarRows:rows.length,localOperationReceiptsExcluded:observed.counts.localReceipts,managementReceiptsIncluded:false,normalBodiesIncluded:false},rows};
            const packet={...body,recordSha256:await hash(body)};check();const wire=data.stringify(packet),verified=value(await verify(wire,budget,{signal:options?.signal}));check();if(!verified.compatible)issue('ENVIRONMENT_MISMATCH','Frozen snapshot source environment changed');
            return ok({...base,format:body.format,scope:body.scope,wire,wireSha256:verified.wireSha256,recordSha256:packet.recordSha256,encodedBytes:verified.encodedBytes,sidecarRows:rows.length,localOperationReceiptsExcluded:observed.counts.localReceipts,storageIntegrityVerified:true,sourceInventoryCounts:copy(observed.counts),budget});
        }catch(e){return failure(typeof e.code==='string'?e.code:'ATTACHMENT_SNAPSHOT_FAILED','prepare-stored-attachment-snapshot',{...base,reason:e.message,partialResultReturned:false});}
    }
    return Object.freeze({prepare,verify});
}
