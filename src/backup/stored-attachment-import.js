function createStoredAttachmentImportStore(host){
    const data=createDataTools(host.JSON),same=(a,b)=>data.stringify(a)===data.stringify(b),error=(code,message)=>Object.assign(Error(message),{code});
    async function run(plan,verifyOnly,signal,check,charge){
        check();const db=await new Promise((resolve,reject)=>{let explicit;const q=host.indexedDB.open('AutoBackup2.TimelineAttachments',1);
            q.onblocked=()=>{explicit=error('WRITE_CONFLICT','Attachment import blocked');reject(explicit);};
            q.onupgradeneeded=e=>{try{if(explicit)throw explicit;if(verifyOnly||e.oldVersion!==0)throw error('IMPORT_RECEIPT_INVALID','Existing known attachment import database required');q.result.createObjectStore('attachments',{keyPath:'backupId'});}catch(err){explicit=err;q.transaction.abort();}};
            q.onerror=()=>reject(explicit||q.error);q.onsuccess=()=>{q.result.onversionchange=()=>q.result.close();if(explicit)q.result.close();else resolve(q.result);};
        });
        return new Promise((resolve,reject)=>{let tx,explicit,result;const finish=()=>{signal?.removeEventListener('abort',abort);db.close();},fail=e=>{explicit=e;try{tx.abort();}catch(_){finish();reject(e);}},abort=()=>fail(error('CANCELLED','Attachment import cancelled'));
            try{
                check();if(db.objectStoreNames.length!==1||!db.objectStoreNames.contains('attachments'))throw error('SCHEMA_UNSUPPORTED','Known attachment table required');tx=db.transaction('attachments',verifyOnly?'readonly':'readwrite');tx.oncomplete=()=>{finish();resolve(result);};tx.onabort=()=>{finish();reject(explicit||tx.error||error('WRITE_FAILED','Attachment import aborted'));};tx.onerror=()=>{};
                const table=tx.objectStore('attachments');if(table.keyPath!=='backupId'||table.autoIncrement||table.indexNames.length)throw error('SCHEMA_UNSUPPORTED','Known attachment primary key required');
                signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted){abort();return;}
                const key='stored-sidecar-import:'+plan.receipt.importId,receiptRow={backupId:key,format:'ab2-stored-attachment-import-receipt-row-v1',receipt:plan.receipt};
                const next=(q,f)=>{q.onsuccess=()=>{try{check();charge(q.result??null);f(q.result);}catch(e){fail(e);}};};
                next(table.get(key),prior=>{
                    if(prior&&!same(prior,receiptRow))throw error('IMPORT_RECEIPT_INVALID','Own attachment import receipt differs');if(!prior&&verifyOnly)throw error('IMPORT_RECEIPT_INVALID','Own atomic attachment import receipt required');let i=0;const absent=[];
                    function readNext(){check();if(i===plan.rows.length){
                        if(!prior){for(const r of absent){check();table.add(r);}table.add(receiptRow);}
                        result={atomic:true,alreadyImported:!!prior,rowsMatched:plan.rows.length,rowsAddedThisAttempt:absent.length,receiptWrittenThisAttempt:!prior,receipt:plan.receipt};return;
                    }const expected=plan.rows[i++];next(table.get(expected.backupId),actual=>{
                        if(actual!==undefined&&!same(actual,expected))throw error('IMPORT_CONFLICT','Different target sidecar retained');if(actual===undefined){if(prior)throw error('TARGET_CHANGED','Old import receipt cannot recreate a row removed later');absent.push(expected);}readNext();
                    });}readNext();
                });
            }catch(e){if(tx)fail(e);else{db.close();reject(e);}}
        });
    }
    return Object.freeze({run});
}

function createStoredAttachmentImport(host,isDisposed,provided){
    const data=createDataTools(host.JSON),bytes=createByteTools(host),copy=v=>data.nativeData(v),same=(a,b)=>data.stringify(a)===data.stringify(b),clock=()=>host.performance?.now?.()??Date.now(),hash=v=>bytes.sha256(bytes.bytes(data.stringify(v)));
    const issue=(code,message)=>{throw Object.assign(Error(message),{code});},value=r=>{if(!r?.ok)issue(r?.code||'ATTACHMENT_IMPORT_FAILED',r?.details?.reason||'Attachment source refused');return r.value;};
    const base={stagedOnly:true,stateApplied:false,nativeSlotsWritten:false,settingsApplied:false,normalRecordPublished:false,normalRecordsPublished:false,protectionPrepared:false,chainContentVerified:false,sourceAuthenticated:false,fullClone:false};
    async function run(wire,selection,input,options){let attempted=false,committed=false,importId=null,result;
        try{
            const s=copy(selection);if(!s||Object.keys(s).length!==2||s.collisionPolicy!=='reject-different'||typeof s.wireSha256!=='string'||!/^[0-9a-f]{64}$/.test(s.wireSha256))issue('REQUEST_INVALID','Explicit source wire SHA and reject-different policy required');
            const budget=copyTimelineSnapshotBudget(copy(input??{maxRecords:200000,maxTableEncodedBytes:536870912,maxMs:300000})),started=clock(),document=host.document,env=data.stringify([host.Config?.saves?.id,host.StartConfig?.version,host.engineVersion]);let rowsRead=0,encodedBytesRead=0;
            const check=()=>{if(isDisposed())issue('MODULE_DISPOSED','Attachment import disposed');if(options?.signal?.aborted)issue('CANCELLED','Attachment import cancelled');if(document!==host.document||env!==data.stringify([host.Config?.saves?.id,host.StartConfig?.version,host.engineVersion]))issue('ENVIRONMENT_MISMATCH','Attachment import environment changed');if(clock()-started>budget.maxMs)issue('ATTACHMENT_IMPORT_BUDGET_EXCEEDED','Attachment import elapsed budget exceeded');const p=host.rewindReadPriority;if(p!=null&&(!p.ok||p.value?.version!==1||typeof p.value.realtimeBusy!=='boolean'))issue('PRIORITY_UNAVAILABLE','Known realtime priority required');if(!host.Engine?.isIdle?.()||p?.value.realtimeBusy)issue('OPERATION_BUSY','Game and realtime recording have priority');};
            const charge=v=>{check();if(++rowsRead>budget.maxRecords||(encodedBytesRead+=bytes.bytes(data.stringify(v)).length)>budget.maxTableEncodedBytes)issue('ATTACHMENT_IMPORT_BUDGET_EXCEEDED','Cumulative attachment import reads exceeded');};
            check();const source=value(await createStoredAttachmentSnapshot(host,isDisposed).verify(wire,budget,{signal:options?.signal,expectedWireSha256:s.wireSha256}));check();if(!source.compatible)issue('ENVIRONMENT_MISMATCH','Attachment source environment is incompatible');if(!source.snapshot.rows.length)issue('EMPTY_SELECTION','No sidecar payloads to stage');
            const rows=copy(source.snapshot.rows),receipt=await createStoredAttachmentImportReceipt(host).make(source.wireSha256,source.recordSha256,source.snapshot.environment,rows,check);check();importId=receipt.importId;
            const store=provided?.sideStore||createStoredAttachmentImportStore(host),normalStore=provided?.normalStore||createCloneNormalReadStore(host),plan={rows,receipt};
            await withNormalLibraryAccess(host,'exclusive',options?.signal,check,async()=>{
                const before=await normalStore.metadataSnapshot(budget,options?.signal,check,charge);check();if(before?.atomicSnapshot!==true||!Array.isArray(before.rows))issue('CLONE_PARTICIPANT_UNVERIFIED','Current normal metadata required');
                const normals=new Map();for(const raw of before.rows){check();const n=checkCloneNormalDependencyMetadata(host,raw.record,raw.primaryKey),body=Object.fromEntries(Object.entries(n).filter(([k])=>!['status','verifiedAt','revision','recordSha256'].includes(k)));if(normals.has(n.backupId)||await hash(body)!==n.recordSha256)issue('HASH_MISMATCH','Current normal metadata identity differs');normals.set(n.backupId,n);}
                for(const row of rows){const n=normals.get(row.backupId);if(n&&(n.payloadSha256!==row.normalPayloadSha256||n.attachmentState==='stored-verified'&&(n.attachmentRef.attachmentRecordSha256!==row.recordSha256||n.attachmentRef.wireSha256!==row.wireSha256||n.attachmentRef.wireChars!==row.wireChars)))issue('IMPORT_CONFLICT','Current normal binding differs; nothing overwritten');}
                check();attempted=true;result=await store.run(plan,false,options?.signal,check,charge);committed=result?.receiptWrittenThisAttempt===true;check();
                if(result?.atomic!==true||typeof result.alreadyImported!=='boolean'||result.receiptWrittenThisAttempt!==!result.alreadyImported||result.rowsMatched!==rows.length||!Number.isSafeInteger(result.rowsAddedThisAttempt)||result.rowsAddedThisAttempt<0||result.rowsAddedThisAttempt>rows.length||result.alreadyImported&&result.rowsAddedThisAttempt!==0||!same(result.receipt,receipt))issue('CLONE_PARTICIPANT_UNVERIFIED','Exact atomic attachment import outcome required');
                const verified=await store.run(plan,true,options?.signal,check,charge);check();if(verified?.atomic!==true||verified.alreadyImported!==true||verified.receiptWrittenThisAttempt!==false||verified.rowsAddedThisAttempt!==0||verified.rowsMatched!==rows.length||!same(verified.receipt,receipt))issue('IMPORT_READBACK_FAILED','Imported original sidecars and own atomic receipt differ');
                const after=await normalStore.metadataSnapshot(budget,options?.signal,check,charge);check();if(after?.atomicSnapshot!==true||!same(before.rows,after.rows))issue('TARGET_CHANGED','Current normal metadata changed during attachment staging');
            },true);
            check();return ok({...base,phase:'verified',operationId:importId,receiptSha256:receipt.receiptSha256,sha256:source.wireSha256,sourcePacketRecordSha256:source.recordSha256,atomicImportReceiptVerified:true,recordsAdded:result.rowsAddedThisAttempt,recordsVerified:rows.length,alreadyImported:result.alreadyImported,persistentDataWritten:committed,rowsRead,encodedBytesRead,budget});
        }catch(e){return failure(attempted?'RECOVERY_PENDING':typeof e.code==='string'?e.code:'ATTACHMENT_IMPORT_FAILED','import-stored-attachment-snapshot',{...base,operationId:importId,cause:e.code||e.name,reason:e.message,writeAttempted:attempted,persistentDataWritten:committed,recordsAdded:committed?result?.rowsAddedThisAttempt:null});}
    }
    return Object.freeze({run});
}
