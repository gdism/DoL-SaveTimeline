// Physical rows are observed independently of normal publication. Observation never authorizes removal.
function createStoredAttachmentInventoryStore(host){
    const error=(code,message)=>Object.assign(Error(message),{code});
    async function snapshot(budget,signal,check,charge){
        check();if(!host.indexedDB)throw error('ENGINE_UNSUPPORTED','Attachment IndexedDB unavailable');
        const db=await new Promise((resolve,reject)=>{let missing=false,explicit;const q=host.indexedDB.open('AutoBackup2.TimelineAttachments',1);
            q.onupgradeneeded=()=>{missing=true;q.transaction.abort();};q.onblocked=()=>{explicit=error('WRITE_CONFLICT','Attachment inventory blocked');reject(explicit);};
            q.onerror=()=>missing?resolve(null):reject(explicit||q.error);q.onsuccess=()=>{q.result.onversionchange=()=>q.result.close();if(explicit||missing)q.result.close();else resolve(q.result);};
        });
        if(!db){check();return {atomicSnapshot:true,databaseAbsent:true,rows:[]};}
        return new Promise((resolve,reject)=>{let tx,explicit;const rows=[];
            const finish=()=>{signal?.removeEventListener('abort',abort);db.close();},fail=e=>{explicit=e;try{tx.abort();}catch(_){finish();reject(e);}},abort=()=>fail(error('CANCELLED','Attachment inventory cancelled'));
            try{
                check();if(db.objectStoreNames.length!==1||!db.objectStoreNames.contains('attachments'))throw error('SCHEMA_UNSUPPORTED','Known attachment single-table layout required');
                tx=db.transaction('attachments','readonly');tx.oncomplete=()=>{finish();resolve({atomicSnapshot:true,databaseAbsent:false,rows});};tx.onabort=()=>{finish();reject(explicit||tx.error||error('READ_FAILED','Attachment inventory aborted'));};tx.onerror=()=>{};
                const table=tx.objectStore('attachments');if(table.keyPath!=='backupId'||table.autoIncrement||table.indexNames.length)throw error('SCHEMA_UNSUPPORTED','Known attachment primary key required');
                signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted){abort();return;}
                const q=table.openCursor();q.onsuccess=()=>{try{check();const c=q.result;if(!c)return;if(rows.length>=budget.maxRecords)throw error('CLONE_INVENTORY_BUDGET_EXCEEDED','Physical attachment rows exceeded');const row={primaryKey:c.key,record:c.value};charge(row);rows.push(row);c.continue();}catch(e){fail(e);}};
            }catch(e){if(tx)fail(e);else{db.close();reject(e);}}
        });
    }
    return Object.freeze({snapshot});
}

function createStoredAttachmentInventory(host,isDisposed,provided){
    const data=createDataTools(host.JSON),bytes=createByteTools(host),copy=v=>data.nativeData(v),same=(a,b)=>data.stringify(a)===data.stringify(b),hash=v=>bytes.sha256(bytes.bytes(data.stringify(v))),clock=()=>host.performance?.now?.()??Date.now();
    const issue=(code,message)=>{throw Object.assign(Error(message),{code});},sha=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v),uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
    const exact=(v,keys)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
    const base={persistentDataWritten:false,stateApplied:false,nativeSlotsWritten:false,removalAuthorized:false,protectionPrepared:false,chainContentVerified:false,normalBodiesVerified:false,sourceAuthenticated:false,crossDatabaseAtomic:false,fullClone:false};
    async function observe(input,options,captureRows=false){
        try{
            const budget=copyTimelineSnapshotBudget(copy(input??{maxRecords:20000,maxTableEncodedBytes:268435456,maxMs:120000})),started=clock(),document=host.document,env=data.stringify([host.Config?.saves?.id,host.StartConfig?.version,host.engineVersion]);let rowsRead=0,encodedBytesRead=0;
            const check=()=>{if(isDisposed())issue('MODULE_DISPOSED','Attachment inventory disposed');if(options?.signal?.aborted)issue('CANCELLED','Attachment inventory cancelled');if(document!==host.document||env!==data.stringify([host.Config?.saves?.id,host.StartConfig?.version,host.engineVersion]))issue('ENVIRONMENT_MISMATCH','Attachment inventory environment changed');if(clock()-started>budget.maxMs)issue('CLONE_INVENTORY_BUDGET_EXCEEDED','Attachment inventory elapsed budget exceeded');const p=host.rewindReadPriority;if(p!=null&&(!p.ok||p.value?.version!==1||typeof p.value.realtimeBusy!=='boolean'))issue('PRIORITY_UNAVAILABLE','Known realtime priority required');if(!host.Engine?.isIdle?.()||p?.value.realtimeBusy)issue('OPERATION_BUSY','Game and realtime recording have priority');};
            const charge=v=>{check();if(++rowsRead>budget.maxRecords||(encodedBytesRead+=bytes.bytes(data.stringify(v)).length)>budget.maxTableEncodedBytes)issue('CLONE_INVENTORY_BUDGET_EXCEEDED','Cumulative attachment inventory budget exceeded');};
            const normalStore=provided?.normalStore||createCloneNormalReadStore(host),sideStore=provided?.sideStore||createStoredAttachmentInventoryStore(host);
            check();const before=await normalStore.metadataSnapshot(budget,options?.signal,check,charge);check();if(before?.atomicSnapshot!==true||!Array.isArray(before.rows))issue('CLONE_PARTICIPANT_UNVERIFIED','Atomic normal metadata required');
            const normals=new Map();for(const raw of before.rows){const r=checkCloneNormalDependencyMetadata(host,raw.record,raw.primaryKey);if(normals.has(r.backupId))issue('SCHEMA_UNSUPPORTED','Duplicate normal primary key');const body=Object.fromEntries(Object.entries(r).filter(([k])=>!['status','verifiedAt','revision','recordSha256'].includes(k)));if(await hash(body)!==r.recordSha256)issue('HASH_MISMATCH','Normal metadata checksum differs');check();normals.set(r.backupId,r);}
            const snapshot=await sideStore.snapshot(budget,options?.signal,check,charge);check();if(snapshot?.atomicSnapshot!==true||typeof snapshot.databaseAbsent!=='boolean'||!Array.isArray(snapshot.rows)||snapshot.databaseAbsent&&snapshot.rows.length)issue('CLONE_PARTICIPANT_UNVERIFIED','Atomic physical attachment snapshot required');
            const entries=[],receipts=[],imports=[],seen=new Set(),counts={bound:0,staged:0,unbound:0,orphan:0,conflict:0,localReceipts:0,localImportReceipts:0,missingDeclared:0},sideIds=new Set();
            for(const raw of snapshot.rows){
                check();const key=raw.primaryKey,row=copy(raw.record);if(typeof key!=='string'||row?.backupId!==key||seen.has(key))issue('SCHEMA_UNSUPPORTED','Unknown or duplicate physical attachment key');seen.add(key);
                if(key.startsWith('stored-sidecar-import:')){
                    const r=await createStoredAttachmentImportReceipt(host).verifyRow(row,key,check);check();imports.push({importId:r.importId,sourceWireSha256:r.sourceWireSha256,receiptSha256:r.receiptSha256,entries:r.entries.length,sourceProtectionRevalidated:false});counts.localReceipts++;counts.localImportReceipts++;continue;
                }
                if(key.startsWith('clone-side-removal:')){
                    const r=row.receipt;if(!exact(row,['backupId','format','receipt'])||row.format!=='ab2-normal-pair-side-removal-row-v1'||!exact(r,['format','removalId','groupReceiptSha256','protectionId','headerSha256','sidecars','receiptSha256'])||r.format!=='ab2-clone-normal-pair-side-removal-v1'||!['removalId','groupReceiptSha256','headerSha256','receiptSha256'].every(k=>sha(r[k]))||!uuid(r.protectionId)||key!=='clone-side-removal:'+r.removalId||!Array.isArray(r.sidecars)||!r.sidecars.length||r.sidecars.length>4093||r.sidecars.some(s=>!exact(s,['backupId','recordSha256','wireSha256'])||!uuid(s.backupId)||!sha(s.recordSha256)||!sha(s.wireSha256)))issue('REMOVAL_RECEIPT_INVALID','Unknown local attachment removal receipt');
                    const ids=r.sidecars.map(s=>s.backupId),{receiptSha256,...body}=r;if(new Set(ids).size!==ids.length||!same(ids,ids.slice().sort())||await hash(body)!==receiptSha256)issue('REMOVAL_RECEIPT_INVALID','Local attachment receipt checksum/order differs');check();receipts.push({removalId:r.removalId,protectionId:r.protectionId,receiptSha256,sidecars:ids.length,protectionBindingRevalidated:false});counts.localReceipts++;continue;
                }
                if(!uuid(key)||typeof row.wire!=='string')issue('ATTACHMENT_FORMAT_INVALID','Unknown physical attachment row');
                const {wire,...metadata}=row,m=await createStoredAttachmentRecord(host).verify(metadata,wire,{backupId:key,payloadSha256:metadata.normalPayloadSha256},{signal:options?.signal,check});check();sideIds.add(key);
                const n=normals.get(key);let classification,reason=null;
                if(!n)classification='orphan';
                else if(n.payloadSha256!==m.normalPayloadSha256){classification='conflict';reason='NORMAL_PAYLOAD_BINDING_DIFFERS';}
                else if(n.attachmentState==='stored-verified'){
                    const ref=n.attachmentRef;if(ref.attachmentRecordSha256!==m.recordSha256||ref.wireSha256!==m.wireSha256||ref.wireChars!==m.wireChars){classification='conflict';reason='NORMAL_COMPLETION_DIFFERS';}else classification='bound';
                }else classification=n.status==='pending-attachment'?'staged':'unbound';
                counts[classification]++;entries.push({backupId:key,classification,reason,recordSha256:m.recordSha256,normalPayloadSha256:m.normalPayloadSha256,wireSha256:m.wireSha256,wireChars:m.wireChars,normalRecordSha256:n?.recordSha256??null,normalPresent:!!n,storageIntegrityVerified:true,chainContentVerified:false});
            }
            const missing=[];for(const n of normals.values())if(n.attachmentState==='stored-verified'&&!sideIds.has(n.backupId)){counts.missingDeclared++;missing.push({backupId:n.backupId,normalRecordSha256:n.recordSha256,expectedAttachmentRecordSha256:n.attachmentRef.attachmentRecordSha256});}
            const after=await normalStore.metadataSnapshot(budget,options?.signal,check,charge);check();if(after?.atomicSnapshot!==true||!same(before.rows,after.rows))issue('TARGET_CHANGED','Normal metadata changed during attachment observation');
            return ok({...base,format:'ab2-stored-attachment-inventory-v1',scope:'all-physical-sidecar-rows',normalMetadataBookendChecked:true,attachmentSnapshotAtomic:true,attachmentDatabaseAbsent:snapshot.databaseAbsent,counts,entries,localRemovalReceipts:receipts,localImportReceipts:imports,missingDeclaredAttachments:missing,physicalRowsObserved:snapshot.rows.length,normalRecordsObserved:normals.size,rowsRead,encodedBytesRead,budget,...(captureRows?{frozenRows:snapshot.rows.filter(v=>uuid(v.primaryKey)).map(v=>copy(v.record))}:{})});
        }catch(e){return failure(typeof e.code==='string'?e.code:'ATTACHMENT_INVENTORY_FAILED','inspect-stored-attachment-inventory',{...base,reason:e.message,partialResultReturned:false});}
    }
    return Object.freeze({inspect:(input,options)=>observe(input,options,false),capture:(input,options)=>observe(input,options,true)});
}
