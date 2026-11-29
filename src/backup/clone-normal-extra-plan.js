// Published normal bodies and their immutable sidecars are a pair. Observation is not deletion authority.
function createCloneNormalExtraPlan(host) {
    const data=createDataTools(host.JSON),bytes=createByteTools(host),clock=()=>host.performance?.now?.()??Date.now();
    const issue=(code,message)=>{throw Object.assign(Error(message),{code});},same=(a,b)=>data.stringify(a)===data.stringify(b);
    const sha=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
    async function compare(source,target,current,binding,input,options) {
        const budget=copyTimelineSnapshotBudget(input??{maxRecords:200000,maxTableEncodedBytes:268435456,maxMs:120000}),started=clock();let rows=0,total=0;
        function check(){options?.check?.();if(options?.signal?.aborted)issue('CANCELLED','Normal C inspection cancelled');if(clock()-started>budget.maxMs)issue('CLONE_INVENTORY_BUDGET_EXCEEDED','Normal C inspection time exceeded');}
        async function index(items,key){
            if(!Array.isArray(items))issue('CLONE_EXTRA_SCOPE_UNDECLARED','Declared normal/attachment rows required');const map=new Map();
            for(const item of items){check();if(++rows>budget.maxRecords)issue('CLONE_INVENTORY_BUDGET_EXCEEDED','Normal C row budget exceeded');total+=bytes.bytes(data.stringify(item)).length;if(total>budget.maxTableEncodedBytes)issue('CLONE_INVENTORY_BUDGET_EXCEEDED','Normal C byte budget exceeded');const id=item?.[key];if(typeof id!=='string'||!id||map.has(id))issue('CLONE_INVENTORY_INVALID','Missing or duplicate normal identity');map.set(id,item);if(rows%32===0)await new Promise(resolve=>host.setTimeout(resolve,0));}return map;
        }
        async function library(a,frozen){
            if(frozen&&(a?.contentVerified!==true||frozen==='source'&&a.confirmedCollection?.contentBindingsVerified!==true))issue('CLONE_EXTRA_SCOPE_UNDECLARED','Verified complete frozen normal scope required');
            if(!frozen&&(a?.consistency!=='bookend-checked'||a.attachmentCoverage!=='stored-implicit-attachments'))issue('CLONE_PARTICIPANT_UNVERIFIED','Bookend-checked current normal scope required');
            const metadata=await index(a.implicitRecords?.map(item=>({backupId:item.record?.backupId,record:item.record})),'backupId'),saves=await index(a.saves?.filter(s=>s.kind==='implicit'),'backupId'),sides=await index(a.timelineAttachments,'backupId');
            if(metadata.size!==saves.size)issue('CLONE_INVENTORY_INVALID','Normal metadata/body coverage differs');
            const records=new Map();for(const [id,item]of metadata){const r=item.record,n=saves.get(id),side=sides.get(id);
                if(!r||r.backupId!==id||!sha(r.recordSha256)||!sha(r.payloadSha256)||typeof r.payloadId!=='string'||!Number.isSafeInteger(r.revision)||r.revision<1||typeof r.pinned!=='boolean'||r.status!=='ready'||!n||typeof n.text!=='string')issue('CLONE_INVENTORY_INVALID','Published verified normal body required');
                if(r.attachmentState==='stored-verified'){
                    const ref=r.attachmentRef,s=side?.storedRecord;if(!s||!ref||side.backupId!==id||s.backupId!==id||s.normalPayloadSha256!==r.payloadSha256||ref.backupId!==id||ref.normalPayloadSha256!==r.payloadSha256||ref.wireSha256!==s.wireSha256||ref.wireChars!==s.wireChars||ref.attachmentRecordSha256!==s.recordSha256||typeof side.wire!=='string'||side.wire.length!==s.wireChars)issue('CLONE_INVENTORY_INVALID','Complete normal/sidecar binding required');
                }else if(r.attachmentState!=='absent'||side||Object.hasOwn(r,'attachmentRef'))issue('CLONE_INVENTORY_INVALID','Unknown or incomplete normal attachment scope');
                records.set(id,{record:r,text:n.text,side:side?{storedRecord:side.storedRecord,wire:side.wire}:null});
            }
            if([...sides.keys()].some(id=>!records.has(id)))issue('CLONE_INVENTORY_INVALID','Unpaired attachment in published normal collection');return records;
        }
        check();if(!sha(binding?.headerSha256)||!sha(binding.sourceArchiveSha256)||!sha(binding.targetArchiveSha256)||typeof binding.operationId!=='string'||source?.sha256!==binding.sourceArchiveSha256||target?.sha256!==binding.targetArchiveSha256)issue('CLONE_PROTECTION_INVALID','Exact protected source/target binding required');
        const s=await library(source,'source'),t=await library(target,'target'),c=await library(current,false),orphans=await index(current.orphanAttachments??[],'backupId'),unbound=await index(current.unboundAttachments??[],'backupId');
        for(const [id,r]of s)if(t.has(id)&&!same(r,t.get(id)))issue('IMPORT_CONFLICT','Same normal backup identity differs between source and target');
        for(const [id]of orphans)if(c.has(id)||!t.has(id)||s.has(id))issue('CLONE_INVENTORY_INVALID','Orphan observations must belong to protected C normals with no current normal body');
        for(const [id]of unbound)if(!c.has(id)||c.get(id).side||!t.has(id)||s.has(id))issue('CLONE_INVENTORY_INVALID','Unbound observations must belong to protected C normals without a current declared sidecar');
        const payloadUsers=new Map();for(const [backupId,v]of c){const key=v.record.payloadId;if(!payloadUsers.has(key))payloadUsers.set(key,[]);payloadUsers.get(key).push({backupId,recordSha256:v.record.recordSha256});}
        const bundles=[],counts={eligible:0,retainedPolicy:0,retainedDependency:0,targetChanged:0,alreadyAbsent:0};
        for(const [id,r]of t){check();if(s.has(id))continue;const now=c.get(id),orphan=orphans.get(id),pendingSide=unbound.get(id),status=!now&&!orphan?'already-absent':!now||!same(r,now)?'target-changed':now.record.pinned?'retained-policy':pendingSide?'retained-dependency':'eligible';
            const sharedPayloadReferences=(payloadUsers.get(r.record.payloadId)||[]).filter(v=>v.backupId!==id);
            bundles.push({backupId:id,status,recordSha256:r.record.recordSha256,revision:r.record.revision,payloadId:r.record.payloadId,payloadSha256:r.record.payloadSha256,attachmentRecordSha256:r.side?.storedRecord.recordSha256??null,orphanAttachmentObserved:!!orphan,unboundAttachmentObserved:!!pendingSide,unboundAttachmentRecordSha256:pendingSide?.storedRecord.recordSha256??null,sharedPayloadReferences,payloadMayBeReleased:status==='eligible'&&sharedPayloadReferences.length===0});
            counts[{'eligible':'eligible','retained-policy':'retainedPolicy','retained-dependency':'retainedDependency','target-changed':'targetChanged','already-absent':'alreadyAbsent'}[status]]++;
        }
        check();return {format:'ab2-clone-normal-extra-plan-v1',...data.nativeData(binding),scope:'published-normal-backups-and-bound-sidecars',bundles,counts,rowsChecked:rows,encodedRowBytes:total,budget,currentObserved:true,orphanAttachmentChecks:current.orphanAttachmentChecks??0,additionalSidecarChecks:current.additionalSidecarChecks??0,removalAuthorized:false,recordsRemoved:0,persistentDataWritten:false,stateApplied:false,crossDatabaseAtomic:false,fullClone:false,limitations:['OBSERVATION_ONLY_REQUIRES_FRESH_COORDINATION_AND_CAS','PINNED_RECORDS_RETAINED','SHARED_PAYLOADS_REQUIRE_TRANSACTIONAL_REFERENCE_CHECK','UNPUBLISHED_NORMALS_AND_OTHER_UNBOUND_SIDECARS_OUTSIDE_SCOPE','LIVE_TIMELINE_HISTORY_PROVENANCE_IS_NOT_A_NORMAL_BODY_DEPENDENCY']};
    }
    return Object.freeze({compare});
}

// No stage/publish/query call: a missing backup database is observed empty by aborting creation.
function createCloneNormalReadStore(host) {
    const bytes=createByteTools(host),data=createDataTools(host.JSON),issue=(code,message)=>Object.assign(Error(message),{code});
    async function snapshot(budget,signal,check,metadataOnly=false,charge){
        check();if(!host.indexedDB)throw issue('ENGINE_UNSUPPORTED','Normal IndexedDB unavailable');
        let absent=false;const db=await new Promise((resolve,reject)=>{const q=host.indexedDB.open('AutoBackup2.Backup',1);let explicit;
            q.onupgradeneeded=()=>{absent=true;explicit=issue('NORMAL_LIBRARY_ABSENT','No normal database');q.transaction.abort();};q.onblocked=()=>{explicit=issue('WRITE_CONFLICT','Normal readonly open blocked');reject(explicit);};q.onerror=()=>absent?resolve(null):reject(explicit||q.error);q.onsuccess=()=>{if(explicit){q.result.close();return;}q.result.onversionchange=()=>q.result.close();resolve(q.result);};});
        if(!db){check();return {rows:[],atomicSnapshot:true};}
        return new Promise((resolve,reject)=>{let tx,explicit;const rows=[];let total=0;
            const finish=()=>{signal?.removeEventListener('abort',abort);db.close();},fail=e=>{explicit=e;try{tx.abort();}catch(_){finish();reject(e);}},abort=()=>fail(issue('CANCELLED','Normal readonly snapshot cancelled'));
            try{
                check();if(db.objectStoreNames.length!==3||!['backups','payloads','requests'].every(k=>db.objectStoreNames.contains(k)))throw issue('SCHEMA_UNSUPPORTED','Unknown normal store layout');
                tx=db.transaction(['backups','payloads'],'readonly');tx.oncomplete=()=>{finish();resolve({rows,atomicSnapshot:true});};tx.onabort=()=>{finish();reject(explicit||tx.error||issue('READ_FAILED','Normal snapshot aborted'));};tx.onerror=()=>{};
                const backups=tx.objectStore('backups'),payloads=tx.objectStore('payloads');
                if(backups.keyPath!=='backupId'||backups.autoIncrement||backups.indexNames.length!==1||!backups.indexNames.contains('createdAtId')||data.stringify(backups.index('createdAtId').keyPath)!==data.stringify(['createdAt','backupId'])||backups.index('createdAtId').unique||backups.index('createdAtId').multiEntry||payloads.keyPath!=='payloadId'||payloads.autoIncrement||payloads.indexNames.length)throw issue('SCHEMA_UNSUPPORTED','Unknown normal key/index layout');
                signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted){abort();return;}
                const q=backups.openCursor();q.onsuccess=()=>{try{check();const c=q.result;if(!c)return;if(rows.length>=budget.maxRecords)throw issue('CLONE_INVENTORY_BUDGET_EXCEEDED','Normal snapshot rows exceeded');const record=c.value;if(!record||typeof record.payloadId!=='string')throw issue('SCHEMA_UNSUPPORTED','Unknown normal payload identity');const take=row=>{check();total+=bytes.bytes(data.stringify(row)).length;if(total>budget.maxTableEncodedBytes)throw issue('CLONE_INVENTORY_BUDGET_EXCEEDED','Normal snapshot bytes exceeded');charge?.(row);rows.push(row);c.continue();};if(metadataOnly){take({primaryKey:c.key,record});return;}const p=payloads.get(record.payloadId);p.onsuccess=()=>{try{take({primaryKey:c.key,record,payload:p.result});}catch(e){fail(e);}};}catch(e){fail(e);}};
            }catch(e){if(tx)fail(e);else{finish();reject(e);}}
        });
    }
    return Object.freeze({snapshot,metadataSnapshot:(budget,signal,check,charge)=>snapshot(budget,signal,check,true,charge)});
}

function createCloneNormalExtraInspection(host,api,isDisposed,providedStore,providedNormalStore) {
    const data=createDataTools(host.JSON),clock=()=>host.performance?.now?.()??Date.now(),issue=(code,message)=>{throw Object.assign(Error(message),{code});};
    const value=r=>{if(!r?.ok)issue(r?.code||'CLONE_INVENTORY_FAILED',r?.details?.reason||'Normal C participant refused');return r.value;};
    async function inspect(id,input,options){
        try{
            const b=data.nativeData(input),keys=['zipBudget','attachmentBudgets','liveTimelineBudgets','runtimeLogBudget','loadedSaveBudget','workingSlotBudget','storageBudget'];
            if(!b||Object.keys(b).length!==keys.length||keys.some(k=>!Object.hasOwn(b,k)))issue('REQUEST_INVALID','Complete clone component budgets required');for(const key of keys)copyCloneAdmissionBudgetPatch(host,{[key]:b[key]});
            const nested=data.nativeData(options?.loadedArchiveBudget);copyCloneAdmissionBudgetPatch(host,{loadedArchiveBudget:nested});
            const budget=copyTimelineSnapshotBudget(data.nativeData(options?.inventoryBudget??{maxRecords:200000,maxTableEncodedBytes:268435456,maxMs:120000})),started=clock(),document=host.document,environment=data.stringify([host.Config?.saves?.id,host.StartConfig?.version,host.engineVersion]);
            const check=()=>{if(isDisposed())issue('MODULE_DISPOSED','Normal C inspection disposed');if(options?.signal?.aborted)issue('CANCELLED','Normal C inspection cancelled');if(document!==host.document||environment!==data.stringify([host.Config?.saves?.id,host.StartConfig?.version,host.engineVersion]))issue('ENVIRONMENT_MISMATCH','Normal C environment changed');if(clock()-started>budget.maxMs)issue('CLONE_INVENTORY_BUDGET_EXCEEDED','Whole normal C inspection time exceeded');const p=host.rewindReadPriority;if(p!=null&&(!p.ok||p.value?.version!==1||typeof p.value.realtimeBusy!=='boolean'))issue('PRIORITY_UNAVAILABLE','Known realtime priority required');if(!host.Engine?.isIdle?.()||p?.value.realtimeBusy)issue('OPERATION_BUSY','Game and realtime recording have priority');};
            check();const pb={...b,loadedLibraryBudgets:data.nativeData(b),loadedArchiveBudget:nested};delete pb.loadedSaveBudget;delete pb.workingSlotBudget;
            const p=value(await api.readCloneImportProtection(id,pb,{signal:options?.signal,includeVerifiedArchives:true}));check();if(p.operationId!==id||p.phase!=='protection-ready'||p.protectionVerified!==true)issue('CLONE_PROTECTION_INVALID','Ready complete protection required');
            const read=async raw=>{const r=value(await api.inspectFullArchive(raw,b.zipBudget,{signal:options?.signal,attachmentBudgets:b.attachmentBudgets,liveTimelineBudgets:b.liveTimelineBudgets,loadedLibraryBudgets:data.nativeData(b),loadedArchiveBudget:nested}));check();return r;};
            const {source,target}=await cloneProtectionArchives(p,read,check),h=p.header;
            const normalStore=providedNormalStore||createCloneNormalReadStore(host),before=await normalStore.snapshot(budget,options?.signal,check);check();
            if(before?.atomicSnapshot!==true||!Array.isArray(before.rows))issue('CLONE_PARTICIPANT_UNVERIFIED','Atomic readonly normal snapshot required');
            const current={saves:[],implicitRecords:[],timelineAttachments:[],consistency:'bookend-checked',attachmentCoverage:'stored-implicit-attachments'};
            let sideStore;
            for(const raw of before.rows){check();const r=raw.record,checked=value(await createBackupRepository(host,{read:async()=>raw}).read(r?.backupId,{signal:options?.signal}));check();
                current.implicitRecords.push({backupId:r.backupId,record:createArchiveImplicitRecord(host).freeze(checked.record)});current.saves.push({kind:'implicit',backupId:r.backupId,text:checked.text});
                if(r.attachmentState!=='absent'){
                    sideStore=sideStore||providedStore||createTimelineAttachmentStore(host);const row=await sideStore.read(r.backupId,options?.signal);check();if(!row)issue('ATTACHMENT_UNAVAILABLE','Current normal sidecar missing');const {wire,...metadata}=data.nativeData(row);
                    await createStoredAttachmentRecord(host).verify(metadata,wire,{backupId:r.backupId,payloadSha256:r.payloadSha256},{signal:options?.signal,check});
                    const verified=value(await api.verifyPortableTimelineAttachment(wire,checked.text,b.attachmentBudgets,{signal:options?.signal}));check();const n=verified.normal;
                    if(!n||['backupId','payloadSha256','captureRevision','requestFingerprint','sourceBackend'].some(k=>n[k]!==r[k])||(n.capturedAt??null)!==(r.capturedAt??null)||n.storedAt!==r.createdAt||data.stringify(n.profileRef)!==data.stringify(r.profileRef)||data.stringify(n.sourceSlotRef)!==data.stringify(r.sourceSlotRef||null))issue('CLONE_PARTICIPANT_UNVERIFIED','Current sidecar normal provenance differs');
                    current.timelineAttachments.push({backupId:r.backupId,wire,storedRecord:metadata});
                }
            }
            const present=new Map(current.implicitRecords.map(r=>[r.record.backupId,r.record])),sourceIds=new Set(source.implicitRecords.map(r=>r.record.backupId)),orphans=[],unbound=[];let store,checks=0,orphanChecks=0,orphanBytes=0;
            // Inspect every protected C identity: a native-only record may already have a staged sidecar.
            for(const item of target.implicitRecords){const frozen=item.record,id=frozen.backupId,now=present.get(id);check();if(sourceIds.has(id)||now?.attachmentState==='stored-verified')continue;if(++checks>budget.maxRecords)issue('CLONE_INVENTORY_BUDGET_EXCEEDED','Additional sidecar check budget exceeded');if(!now)orphanChecks++;store=store||providedStore||createTimelineAttachmentStore(host);let row;
                try{row=await store.read(id,options?.signal);}catch(e){if(e.code!=='ATTACHMENT_UNAVAILABLE')throw e;}
                check();if(!row)continue;const {wire,...metadata}=data.nativeData(row),normal=(now?current.saves:target.saves).find(n=>n.kind==='implicit'&&n.backupId===id),payloadSha256=(now||frozen).payloadSha256;orphanBytes+=typeof wire==='string'?createByteTools(host).bytes(wire).length:0;if(orphanBytes>budget.maxTableEncodedBytes)issue('CLONE_INVENTORY_BUDGET_EXCEEDED','Additional sidecar bytes exceeded');
                await createStoredAttachmentRecord(host).verify(metadata,wire,{backupId:id,payloadSha256},{signal:options?.signal,check});
                const verified=value(await api.verifyPortableTimelineAttachment(wire,normal.text,b.attachmentBudgets,{signal:options?.signal}));check();if(verified.normal?.backupId!==id||verified.normal?.payloadSha256!==payloadSha256)issue('CLONE_PARTICIPANT_UNVERIFIED','Additional chain normal binding differs');(now?unbound:orphans).push({backupId:id,storedRecord:metadata,wire});
            }
            const after=await normalStore.snapshot(budget,options?.signal,check);check();if(after?.atomicSnapshot!==true||data.stringify(before.rows)!==data.stringify(after.rows))issue('TARGET_CHANGED','Normal library changed during sidecar inspection');
            const result=await createCloneNormalExtraPlan(host).compare(source,target,{...current,orphanAttachments:orphans,unboundAttachments:unbound,orphanAttachmentChecks:orphanChecks,additionalSidecarChecks:checks},{operationId:id,headerSha256:h.recordSha256,sourceArchiveSha256:h.sourceArchiveSha256,targetArchiveSha256:h.protectionArchiveSha256},budget,{signal:options?.signal,check});check();return ok({...result,protectedInventoriesRevalidated:true,currentCollectionBookendChecked:true});
        }catch(e){return failure(typeof e.code==='string'?e.code:e.name&&e.name!=='Error'?e.name:'CLONE_INVENTORY_FAILED','inspect-clone-normal-extras',{reason:e.message,recordsRemoved:0,persistentDataWritten:false,stateApplied:false,partialResultReturned:false,fullClone:false});}
    }
    return Object.freeze({inspect});
}
