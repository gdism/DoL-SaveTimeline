function checkCloneNormalDependencyMetadata(host,row,key){
    const bad=message=>{throw Object.assign(Error(message),{code:'SCHEMA_UNSUPPORTED'});},known=createArchiveImplicitRecord(host).freeze(row),ref=known.attachmentRef;
    if(key!==known.backupId||known.reason!=='manual'||typeof known.pinned!=='boolean'||!Number.isSafeInteger(known.revision)||known.revision<1||!(known.status==='ready'&&['absent','stored-verified'].includes(known.attachmentState)||known.status==='pending-attachment'&&known.attachmentState==='required-unavailable'))bad('Unknown current normal publication/dependency state');
    if(known.attachmentState==='stored-verified'){
        const fields=['format','backupId','normalPayloadSha256','wireSha256','wireChars','attachmentRecordSha256'];if(!ref||Object.keys(ref).length!==fields.length||fields.some(k=>!Object.hasOwn(ref,k))||ref.format!=='ab2-normal-timeline-completion-v1'||ref.backupId!==known.backupId||ref.normalPayloadSha256!==known.payloadSha256||!['wireSha256','attachmentRecordSha256'].every(k=>typeof ref[k]==='string'&&/^[0-9a-f]{64}$/.test(ref[k]))||!Number.isSafeInteger(ref.wireChars)||ref.wireChars<1||ref.wireChars>134217728)bad('Unknown current normal attachment dependency');
    }else if(Object.hasOwn(known,'attachmentRef'))bad('Unexpected current normal attachment reference');return known;
}
// Private normal-table kernel. Public native-only and pair services supply fully protected plans.
function createCloneNativeNormalRemovalStore(host,providedSides){
    const data=createDataTools(host.JSON),same=(a,b)=>data.stringify(a)===data.stringify(b),bad=(code,message)=>Object.assign(Error(message),{code});
    async function run(plan,budget,signal,check,verifyOnly,charge){
        return withNormalLibraryAccess(host,'exclusive',signal,check,async()=>{
            const sides=providedSides||createTimelineAttachmentStore(host);
            for(const item of plan.items){check();let row;try{row=await sides.read(item.record.backupId,signal);}catch(e){if(e.code!=='ATTACHMENT_UNAVAILABLE')throw e;}check();if(row)throw bad('DEPENDENCY_RETAINED','A current sidecar exists; native-only removal cannot discard it');}
            const db=await new Promise((resolve,reject)=>{const q=host.indexedDB.open('AutoBackup2.Backup',1);let explicit;
                q.onupgradeneeded=()=>{explicit=bad('TARGET_CHANGED','Existing normal database required');q.transaction.abort();};q.onblocked=()=>{explicit=bad('WRITE_CONFLICT','Normal removal database blocked');reject(explicit);};q.onerror=()=>reject(explicit||q.error);q.onsuccess=()=>{q.result.onversionchange=()=>q.result.close();if(explicit)q.result.close();else resolve(q.result);};});
            return new Promise((resolve,reject)=>{let tx,result,explicit;const finish=()=>{signal?.removeEventListener('abort',abort);db.close();},fail=e=>{explicit=e;try{tx.abort();}catch(_){finish();reject(e);}},abort=()=>fail(bad('CANCELLED','Normal removal cancelled'));
                try{
                    check();tx=db.transaction(['backups','payloads','requests'],verifyOnly?'readonly':'readwrite');tx.oncomplete=()=>{finish();resolve(result);};tx.onabort=()=>{finish();reject(explicit||tx.error||bad('WRITE_FAILED','Normal removal aborted'));};tx.onerror=()=>{};
                    const tables={backups:tx.objectStore('backups'),payloads:tx.objectStore('payloads'),requests:tx.objectStore('requests')};
                    if(db.objectStoreNames.length!==3||Object.entries(tables).some(([k,s])=>s.keyPath!==({backups:'backupId',payloads:'payloadId',requests:'requestId'})[k]||s.autoIncrement||s.indexNames.length!==(k==='backups'?1:0)))throw bad('SCHEMA_UNSUPPORTED','Known normal three-table layout required');
                    const index=tables.backups.index('createdAtId');if(!same(index.keyPath,['createdAt','backupId'])||index.unique||index.multiEntry)throw bad('SCHEMA_UNSUPPORTED','Known normal index required');
                    signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted){abort();return;}
                    const selected=new Map(plan.items.map(item=>[item.record.backupId,item])),observed=new Map(),outsiders=new Map();let uncertain=false,scanned=0;
                    const take=v=>{check();charge?.(v);},next=(q,f)=>{q.onsuccess=()=>{try{take(q.result??null);f(q.result);}catch(e){fail(e);}};};
                    const key='clone-native-normal:'+plan.receipt.removalId,batch={requestId:key,format:plan.receipt.format,receipt:plan.receipt};
                    next(tables.requests.get(key),prior=>{
                        if(prior&&!same(prior,batch))throw bad('REMOVAL_RECEIPT_INVALID','Stored batch receipt differs');if(!prior&&verifyOnly)throw bad('REMOVAL_RECEIPT_INVALID','Own atomic batch receipt required');
                        const cursor=tables.backups.openCursor();cursor.onsuccess=()=>{try{check();const c=cursor.result;if(!c){preflight(!!prior);return;}if(++scanned>budget.maxRecords)throw bad('CLONE_INVENTORY_BUDGET_EXCEEDED','Normal reference scan exceeded');const row=c.value;take(row);
                            // New or changed outsiders are not covered by the original protection.
                            // Reject unknown fields instead of guessing their dependency semantics.
                            checkCloneNormalDependencyMetadata(host,row,c.key);
                            if(selected.has(c.key)){if(c.key!==row?.backupId)throw bad('TARGET_CHANGED','Normal primary key differs');observed.set(c.key,row);}
                            else if(!row||typeof row.payloadId!=='string')uncertain=true;else outsiders.set(row.payloadId,(outsiders.get(row.payloadId)||0)+1);c.continue();}catch(e){fail(e);}};
                    });
                    function preflight(repeated){
                        if(repeated&&observed.size)throw bad('TARGET_CHANGED','Old removal receipt cannot delete a normal reintroduced later');
                        if(!repeated&&(observed.size!==selected.size||[...selected].some(([id,item])=>!same(observed.get(id),item.record))))throw bad('TARGET_CHANGED','Protected normal metadata changed or disappeared');
                        const actual=[],payloads=new Map();let n=0;
                        function itemNext(){
                            check();if(n===plan.items.length){commit(repeated,actual,payloads);return;}const item=plan.items[n++],r=item.record;
                            const request=()=>next(tables.requests.get(r.requestId),value=>{
                                if(repeated){const d=value?.deletionReceipt,expected=item.tombstone;if(!d||!same({...value,deletionReceipt:undefined},{...item.request,deletionReceipt:undefined})||Object.keys(d).length!==Object.keys(expected).length||Object.keys(expected).filter(k=>!['deletedAt','receiptSha256'].includes(k)).some(k=>d[k]!==expected[k]))throw bad('REMOVAL_RECEIPT_INVALID','Original request tombstone differs');actual.push(d);}
                                else{if(!same(value,item.request))throw bad('TARGET_CHANGED','Original normal request mapping changed');actual.push(item.tombstone);}itemNext();
                            });
                            if(repeated){request();return;}next(tables.payloads.get(r.payloadId),p=>{if(!same(p,item.payload))throw bad('TARGET_CHANGED','Protected native payload changed');payloads.set(r.payloadId,p);request();});
                        }itemNext();
                    }
                    function commit(repeated,tombstones,payloads){
                        check();let removedPayloads=0;if(!repeated){
                            for(const item of plan.items){tables.backups.delete(item.record.backupId);tables.requests.put({...item.request,deletionReceipt:item.tombstone});}
                            for(const id of payloads.keys())if(!uncertain&&!outsiders.get(id)){tables.payloads.delete(id);removedPayloads++;}tables.requests.add(batch);
                        }
                        result={atomic:true,alreadyRemoved:repeated,normalRowsRemovedThisAttempt:repeated?0:plan.items.length,payloadRowsRemovedThisAttempt:removedPayloads,receipt:batch.receipt,tombstones,scanned,uncertainReferencesRetained:uncertain};
                    }
                }catch(e){if(tx)fail(e);else{db.close();reject(e);}}
            });
        },true);
    }
    return Object.freeze({run});
}

function createCloneNativeNormalExtras(host,api,isDisposed,providedStore){
    const data=createDataTools(host.JSON),bytes=createByteTools(host),copy=v=>data.nativeData(v),clock=()=>host.performance?.now?.()??Date.now(),hash=v=>bytes.sha256(bytes.bytes(data.stringify(v)));
    const issue=(code,message)=>{throw Object.assign(Error(message),{code});},value=r=>{if(!r?.ok)issue(r?.code||'CLONE_EXTRA_REMOVAL_FAILED',r?.details?.reason||'Normal removal participant refused');return r.value;};
    const sha=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v),uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
    const base={scope:'native-only-normal-backups-only',stateApplied:false,nativeSlotsWritten:false,settingsApplied:false,attachmentsRemoved:0,allTargetExtrasRemoved:false,crossDatabaseAtomic:false,fullClone:false};
    async function run(id,input,components,options){let attempted=false,committed=false,result,removalId=null;
        try{
            const selection=copy(input),b=copy(components),keys=['zipBudget','attachmentBudgets','liveTimelineBudgets','runtimeLogBudget','loadedSaveBudget','workingSlotBudget','storageBudget'];
            if(!uuid(id)||!selection||Object.keys(selection).length!==5||!sha(selection.headerSha256)||!sha(selection.sourceArchiveSha256)||selection.extraRecords!=='remove'||selection.scope!=='native-only-normal-backups'||!Array.isArray(selection.backupIds)||!selection.backupIds.length||selection.backupIds.length>4093||selection.backupIds.some(v=>!uuid(v))||new Set(selection.backupIds).size!==selection.backupIds.length)issue('REQUEST_INVALID','Explicit nonempty protected native-only normal selection required');selection.backupIds.sort();
            if(!b||Object.keys(b).length!==keys.length||keys.some(k=>!Object.hasOwn(b,k)))issue('REQUEST_INVALID','Complete clone component budgets required');for(const k of keys)copyCloneAdmissionBudgetPatch(host,{[k]:b[k]});
            const nested=copy(options?.loadedArchiveBudget);copyCloneAdmissionBudgetPatch(host,{loadedArchiveBudget:nested});const budget=copyTimelineSnapshotBudget(copy(options?.removalBudget??{maxRecords:200000,maxTableEncodedBytes:268435456,maxMs:120000}));
            const started=clock(),document=host.document,environment=data.stringify([host.Config?.saves?.id,host.StartConfig?.version,host.engineVersion]);let rows=0,totalBytes=0;
            const check=()=>{if(isDisposed())issue('MODULE_DISPOSED','Normal removal disposed');if(options?.signal?.aborted)issue('CANCELLED','Normal removal cancelled');if(document!==host.document||environment!==data.stringify([host.Config?.saves?.id,host.StartConfig?.version,host.engineVersion]))issue('ENVIRONMENT_MISMATCH','Normal removal environment changed');if(clock()-started>budget.maxMs)issue('CLONE_INVENTORY_BUDGET_EXCEEDED','Whole normal removal elapsed budget exceeded');const p=host.rewindReadPriority;if(p!=null&&(!p.ok||p.value?.version!==1||typeof p.value.realtimeBusy!=='boolean'))issue('PRIORITY_UNAVAILABLE','Known realtime priority required');if(!host.Engine?.isIdle?.()||p?.value.realtimeBusy)issue('OPERATION_BUSY','Game and realtime recording have priority');};
            const charge=v=>{check();if(++rows>budget.maxRecords)issue('CLONE_INVENTORY_BUDGET_EXCEEDED','Cumulative normal removal reads exceeded');totalBytes+=bytes.bytes(data.stringify(v)).length;if(totalBytes>budget.maxTableEncodedBytes)issue('CLONE_INVENTORY_BUDGET_EXCEEDED','Cumulative normal removal encoded bytes exceeded');};
            check();const pb={...b,loadedLibraryBudgets:copy(b),loadedArchiveBudget:nested};delete pb.loadedSaveBudget;delete pb.workingSlotBudget;
            const p=value(await api.readCloneImportProtection(id,pb,{signal:options?.signal,includeVerifiedArchives:true}));check();if(p.operationId!==id||p.phase!=='protection-ready'||p.protectionVerified!==true||p.header.recordSha256!==selection.headerSha256||p.header.sourceArchiveSha256!==selection.sourceArchiveSha256)issue('CLONE_PROTECTION_INVALID','Selected ready protection changed');
            const read=async raw=>{const r=value(await api.inspectFullArchive(raw,b.zipBudget,{signal:options?.signal,attachmentBudgets:b.attachmentBudgets,liveTimelineBudgets:b.liveTimelineBudgets,loadedLibraryBudgets:copy(b),loadedArchiveBudget:nested}));check();return r;},archives=await cloneProtectionArchives(p,read,check),{source,target}=archives,h=p.header;
            if(source.contentVerified!==true||target.contentVerified!==true||source.confirmedCollection?.contentBindingsVerified!==true||source.sha256!==h.sourceArchiveSha256||target.sha256!==h.protectionArchiveSha256)issue('CLONE_PROTECTION_INVALID','Protected archive content differs');
            const sourceIds=new Set(source.implicitRecords.map(v=>v.record.backupId)),targetRows=new Map(target.implicitRecords.map(v=>[v.record.backupId,v.record])),items=[];
            for(const backupId of selection.backupIds){check();const r=targetRows.get(backupId),native=target.saves.find(s=>s.kind==='implicit'&&s.backupId===backupId);
                if(!r||sourceIds.has(backupId))issue('CLONE_EXTRA_SELECTION_INVALID','Only frozen target-only normal identities may be selected');
                if(r.status!=='ready'||r.pinned||r.attachmentState!=='absent'||Object.hasOwn(r,'attachmentRef')||target.timelineAttachments.some(a=>a.backupId===backupId)||!native||native.sha256!==r.payloadSha256)issue('CLONE_EXTRA_SCOPE_UNDECLARED','Only unpinned ready normals with no declared sidecar are supported');
                const tombstone={schemaVersion:1,backupId:r.backupId,requestId:r.requestId,expectedRevision:r.revision,recordSha256:r.recordSha256,payloadId:r.payloadId,payloadSha256:r.payloadSha256,requestFingerprint:r.requestFingerprint,deletedAt:new Date().toISOString()};tombstone.receiptSha256=await hash(tombstone);check();
                items.push({record:copy(r),payload:{payloadId:r.payloadId,text:native.text,sha256:r.payloadSha256,byteCount:r.payloadBytes,formatVersion:r.nativeFormatVersion},request:{requestId:r.requestId,fingerprint:r.requestFingerprint,backupId:r.backupId},tombstone});
            }
            const body={format:'ab2-clone-native-normal-removal-v1',protectionId:id,headerSha256:h.recordSha256,sourceArchiveSha256:h.sourceArchiveSha256,targetArchiveSha256:h.protectionArchiveSha256,normals:items.map(({record:r})=>({backupId:r.backupId,requestId:r.requestId,recordSha256:r.recordSha256,revision:r.revision,payloadId:r.payloadId,payloadSha256:r.payloadSha256}))};removalId=await hash(body);const sealed={...body,removalId},receipt={...sealed,receiptSha256:await hash(sealed)},plan={items,receipt};check();
            const store=providedStore||createCloneNativeNormalRemovalStore(host);attempted=true;result=await store.run(plan,budget,options?.signal,check,false,charge);committed=result?.normalRowsRemovedThisAttempt>0;check();
            if(result?.atomic!==true||typeof result.alreadyRemoved!=='boolean'||result.normalRowsRemovedThisAttempt!==(result.alreadyRemoved?0:items.length)||!Number.isSafeInteger(result.payloadRowsRemovedThisAttempt)||result.payloadRowsRemovedThisAttempt<0||result.payloadRowsRemovedThisAttempt>new Set(items.map(i=>i.record.payloadId)).size||result.alreadyRemoved&&result.payloadRowsRemovedThisAttempt!==0||data.stringify(result.receipt)!==data.stringify(receipt))issue('CLONE_PARTICIPANT_UNVERIFIED','Exact atomic normal removal outcome required');
            const verified=await store.run(plan,budget,options?.signal,check,true,charge);check();
            if(result?.atomic!==true||verified?.atomic!==true||verified.alreadyRemoved!==true||verified.normalRowsRemovedThisAttempt!==0||verified.payloadRowsRemovedThisAttempt!==0||data.stringify(verified.receipt)!==data.stringify(receipt)||!Array.isArray(verified.tombstones)||verified.tombstones.length!==items.length)issue('IMPORT_READBACK_FAILED','Atomic normal removal receipt/readback differs');
            for(let i=0;i<items.length;i++){const actual=verified.tombstones[i],{receiptSha256,...raw}=actual;check();if(Object.keys(actual).length!==Object.keys(items[i].tombstone).length||Object.keys(raw).filter(k=>k!=='deletedAt').some(k=>raw[k]!==items[i].tombstone[k])||typeof raw.deletedAt!=='string'||!Number.isFinite(Date.parse(raw.deletedAt))||new Date(raw.deletedAt).toISOString()!==raw.deletedAt||await hash(raw)!==receiptSha256)issue('REMOVAL_RECEIPT_INVALID','Original deletion tombstone integrity differs');}
            check();return ok({...base,operationId:id,removalId,protectionHeaderSha256:h.recordSha256,protectedOriginalsRetained:true,atomicRemovalReceiptVerified:true,normalRowsRemovedThisAttempt:result.normalRowsRemovedThisAttempt,payloadRowsRemovedThisAttempt:result.payloadRowsRemovedThisAttempt,alreadyRemoved:result.alreadyRemoved,rowsRead:rows,encodedBytesRead:totalBytes,budget,persistentDataWritten:committed});
        }catch(e){return failure(attempted?'RECOVERY_PENDING':typeof e.code==='string'?e.code:e.name==='QuotaExceededError'?'QUOTA_EXCEEDED':'CLONE_EXTRA_REMOVAL_FAILED','remove-clone-native-normal-extras',{...base,operationId:id,removalId,cause:typeof e.code==='string'?e.code:e.name,reason:e.message,normalRowsMayHaveChanged:attempted,normalRowsRemovedThisAttempt:committed?result.normalRowsRemovedThisAttempt:null,persistentDataWritten:committed});}
    }
    return Object.freeze({run});
}
