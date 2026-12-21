// Receipt observations never authorize removal or assert that records are currently absent.
function createCloneNormalReceiptStore(host) {
    const error=(code,message)=>Object.assign(Error(message),{code});
    async function scan(onRow,signal,check) {
        const scopes=[{name:'AutoBackup2.Backup',table:'requests',key:'requestId',prefix:'clone-native-normal:',kind:'normal'},
            {name:'AutoBackup2.TimelineAttachments',table:'attachments',key:'backupId',prefix:'clone-side-removal:',kind:'side'}];
        if(!host.indexedDB||!host.IDBKeyRange)throw error('ENGINE_UNSUPPORTED','IndexedDB prefix ranges required');
        for(const scope of scopes) {
            check();
            const db=await new Promise((resolve,reject)=>{
                const q=host.indexedDB.open(scope.name,1);let explicit,missing=false;
                q.onupgradeneeded=()=>{missing=true;q.transaction.abort();};
                q.onblocked=()=>{explicit=error('WRITE_CONFLICT','Receipt database blocked');reject(explicit);};
                q.onerror=()=>missing?resolve(null):reject(explicit||q.error);
                q.onsuccess=()=>{q.result.onversionchange=()=>q.result.close();if(explicit||missing)q.result.close();else resolve(q.result);};
            });
            if(!db)continue;
            await new Promise((resolve,reject)=>{
                let tx,explicit;
                const finish=()=>{signal?.removeEventListener('abort',abort);db.close();};
                const fail=e=>{explicit=e;try{tx.abort();}catch(_){finish();reject(e);}};
                const abort=()=>fail(error('CANCELLED','Receipt scan cancelled'));
                try {
                    check();const names=scope.kind==='normal'?['backups','payloads','requests']:['attachments'];
                    if(db.objectStoreNames.length!==names.length||names.some(n=>!db.objectStoreNames.contains(n)))throw error('SCHEMA_UNSUPPORTED','Known receipt database layout required');
                    tx=db.transaction(names,'readonly');
                    tx.oncomplete=()=>{finish();resolve();};tx.onabort=()=>{finish();reject(explicit||tx.error||error('READ_FAILED','Receipt scan aborted'));};tx.onerror=()=>{};
                    for(const name of names){const s=tx.objectStore(name),indexCount=name==='backups'?1:0;
                        if(s.keyPath!==({backups:'backupId',payloads:'payloadId',requests:'requestId',attachments:'backupId'})[name]||s.autoIncrement||s.indexNames.length!==indexCount)throw error('SCHEMA_UNSUPPORTED','Unknown receipt table keys/indexes');
                        if(name==='backups'){const index=s.index('createdAtId');if(index.unique||index.multiEntry||JSON.stringify(index.keyPath)!=='["createdAt","backupId"]')throw error('SCHEMA_UNSUPPORTED','Unknown normal receipt index');}
                    }
                    signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted){abort();return;}
                    const q=tx.objectStore(scope.table).openCursor(host.IDBKeyRange.bound(scope.prefix,scope.prefix+'\uffff'));
                    q.onsuccess=()=>{try{check();const c=q.result;if(!c)return;onRow({kind:scope.kind,key:c.key,row:c.value});c.continue();}catch(e){fail(e);}};
                }catch(e){if(tx)fail(e);else{db.close();reject(e);}}
            });
        }
    }
    return Object.freeze({scan});
}

function createCloneNormalRemovalReceipts(host,api,isDisposed,providedStore) {
    const data=createDataTools(host.JSON),bytes=createByteTools(host),copy=v=>data.nativeData(v),same=(a,b)=>data.stringify(a)===data.stringify(b);
    const hash=v=>bytes.sha256(bytes.bytes(data.stringify(v))),clock=()=>host.performance?.now?.()??Date.now();
    const issue=(code,message)=>{throw Object.assign(Error(message),{code});};
    const value=r=>{if(!r?.ok)issue(r?.code||'CLONE_INVENTORY_FAILED',r?.details?.reason||'Receipt participant refused');return r.value;};
    const sha=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v),uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
    const base={recordsRemoved:0,persistentDataWritten:false,stateApplied:false,nativeSlotsWritten:false,removalAuthorized:false,currentStateRevalidated:false,receiptReadIsExecutionVerification:false,crossDatabaseAtomic:false,fullClone:false};
    async function inspect(id,input,options) {
        try {
            if(!uuid(id))issue('REQUEST_INVALID','Complete protection identity required');
            const b=copy(input),keys=['zipBudget','attachmentBudgets','liveTimelineBudgets','runtimeLogBudget','loadedSaveBudget','workingSlotBudget','storageBudget'];
            if(!b||Object.keys(b).length!==keys.length||keys.some(k=>!Object.hasOwn(b,k)))issue('REQUEST_INVALID','Complete component budgets required');
            for(const k of keys)copyCloneAdmissionBudgetPatch(host,{[k]:b[k]});
            const nested=copy(options?.loadedArchiveBudget);copyCloneAdmissionBudgetPatch(host,{loadedArchiveBudget:nested});
            const budget=copyTimelineSnapshotBudget(copy(options?.removalReceiptBudget??{maxRecords:20000,maxTableEncodedBytes:16777216,maxMs:120000}));
            const started=clock(),document=host.document,environment=data.stringify([host.Config?.saves?.id,host.StartConfig?.version,host.engineVersion]);let rowsRead=0,encodedBytesRead=0;
            const check=()=>{
                if(isDisposed())issue('MODULE_DISPOSED','Receipt owner disposed');if(options?.signal?.aborted)issue('CANCELLED','Receipt query cancelled');
                if(document!==host.document||environment!==data.stringify([host.Config?.saves?.id,host.StartConfig?.version,host.engineVersion]))issue('ENVIRONMENT_MISMATCH','Receipt environment changed');
                if(clock()-started>budget.maxMs)issue('CLONE_INVENTORY_BUDGET_EXCEEDED','Receipt query elapsed budget exceeded');
                const p=host.rewindReadPriority;if(p!=null&&(!p.ok||p.value?.version!==1||typeof p.value.realtimeBusy!=='boolean'))issue('PRIORITY_UNAVAILABLE','Known realtime priority required');
                if(!host.Engine?.isIdle?.()||p?.value.realtimeBusy)issue('OPERATION_BUSY','Game and realtime recording have priority');
            };
            check();const pb={...b,loadedLibraryBudgets:copy(b),loadedArchiveBudget:nested};delete pb.loadedSaveBudget;delete pb.workingSlotBudget;
            const p=value(await api.readCloneImportProtection(id,pb,{signal:options?.signal,includeVerifiedArchives:true}));check();
            if(p.operationId!==id||p.phase!=='protection-ready'||p.protectionVerified!==true||!sha(p.header?.recordSha256))issue('CLONE_PROTECTION_INVALID','Fresh ready complete protection required');
            const read=async raw=>{const a=value(await api.inspectFullArchive(raw,b.zipBudget,{signal:options?.signal,attachmentBudgets:b.attachmentBudgets,liveTimelineBudgets:b.liveTimelineBudgets,loadedLibraryBudgets:copy(b),loadedArchiveBudget:nested}));check();return a;};
            const {source,target}=await cloneProtectionArchives(p,read,check),h=p.header;
            if(source.contentVerified!==true||target.contentVerified!==true||source.confirmedCollection?.contentBindingsVerified!==true||source.sha256!==h.sourceArchiveSha256||target.sha256!==h.protectionArchiveSha256)issue('CLONE_PROTECTION_INVALID','Verified protected archive bindings required');
            const found=[];
            await (providedStore||createCloneNormalReceiptStore(host)).scan(entry=>{
                check();if(++rowsRead>budget.maxRecords||(encodedBytesRead+=bytes.bytes(data.stringify(entry)).length)>budget.maxTableEncodedBytes)issue('CLONE_INVENTORY_BUDGET_EXCEEDED','Cumulative receipt scan budget exceeded');
                const {kind,key,row}=entry,prefix=kind==='normal'?'clone-native-normal:':kind==='side'?'clone-side-removal:':null,r=row?.receipt;
                if(!prefix||typeof key!=='string'||!r||!sha(r.removalId)||key!==prefix+r.removalId||Object.keys(row).length!==3||row[kind==='normal'?'requestId':'backupId']!==key||row.format!==(kind==='normal'?r.format:'ab2-normal-pair-side-removal-row-v1')||!(kind==='side'?r.format==='ab2-clone-normal-pair-side-removal-v1':['ab2-clone-native-normal-removal-v1','ab2-clone-normal-pair-removal-v1'].includes(r.format)))issue('REMOVAL_RECEIPT_INVALID','Unknown receipt envelope or key');
                if(r.protectionId===id)found.push(copy(entry));
            },options?.signal,check);check();
            const sourceIds=new Set(source.implicitRecords.map(v=>v.record.backupId)),targets=new Map(target.implicitRecords.map(v=>[v.record.backupId,v.record])),sides=new Map(target.timelineAttachments.map(v=>[v.backupId,v]));
            const operations=new Map();
            for(const {kind,row} of found) {
                check();const r=row.receipt,pair=kind==='side'||r.format==='ab2-clone-normal-pair-removal-v1',list=kind==='side'?r.sidecars:pair?r.pairs:r.normals;
                const ids=Array.isArray(list)?list.map(v=>v?.backupId):[];
                if(!ids.length||ids.length>4093||ids.some(v=>!uuid(v))||new Set(ids).size!==ids.length||!same(ids,ids.slice().sort()))issue('REMOVAL_RECEIPT_INVALID','Known sorted nonempty protected receipt selection required');
                const normals=[],pairs=[],sidecars=[];
                for(const backupId of ids) {
                    const n=targets.get(backupId),side=sides.get(backupId);if(!n||sourceIds.has(backupId))issue('REMOVAL_RECEIPT_INVALID','Receipt includes non-target-only identity');
                    checkCloneNormalDependencyMetadata(host,n,backupId);
                    if(n.status!=='ready'||n.pinned)issue('REMOVAL_RECEIPT_INVALID','Receipt includes protected/pending normal');
                    const normal={backupId,requestId:n.requestId,recordSha256:n.recordSha256,revision:n.revision,payloadId:n.payloadId,payloadSha256:n.payloadSha256};normals.push(normal);
                    if(pair){
                        const m=side?.storedRecord,ref=n.attachmentRef;
                        if(n.attachmentState!=='stored-verified'||!m||m.backupId!==backupId||m.normalPayloadSha256!==n.payloadSha256||m.recordSha256!==ref?.attachmentRecordSha256||m.wireSha256!==ref?.wireSha256||m.wireChars!==ref?.wireChars)issue('REMOVAL_RECEIPT_INVALID','Receipt pair differs from original completion');
                        pairs.push({...normal,attachmentRecordSha256:m.recordSha256,attachmentWireSha256:m.wireSha256});sidecars.push({backupId,recordSha256:m.recordSha256,wireSha256:m.wireSha256});
                    }else if(n.attachmentState!=='absent'||Object.hasOwn(n,'attachmentRef')||side)issue('REMOVAL_RECEIPT_INVALID','Native-only receipt contains attachment dependency');
                }
                const body={format:pair?'ab2-clone-normal-pair-removal-v1':'ab2-clone-native-normal-removal-v1',protectionId:id,headerSha256:h.recordSha256,sourceArchiveSha256:h.sourceArchiveSha256,targetArchiveSha256:h.protectionArchiveSha256,...(pair?{pairs}:{normals})};
                const removalId=await hash(body),sealed={...body,removalId},expected={...sealed,receiptSha256:await hash(sealed)};
                const sideBody={format:'ab2-clone-normal-pair-side-removal-v1',removalId,groupReceiptSha256:expected.receiptSha256,protectionId:id,headerSha256:h.recordSha256,sidecars};
                const expectedSide=pair?{...sideBody,receiptSha256:await hash(sideBody)}:null;check();
                if(!same(r,kind==='side'?expectedSide:expected))issue('REMOVAL_RECEIPT_INVALID','Receipt differs from verified original protection');
                let item=operations.get(removalId);
                if(!item){item={removalId,kind:pair?'normal-backup-pairs':'native-only-normal-backups',selection:{headerSha256:h.recordSha256,sourceArchiveSha256:h.sourceArchiveSha256,extraRecords:'remove',scope:pair?'normal-backup-pairs':'native-only-normal-backups',backupIds:ids},groupReceiptSha256:expected.receiptSha256,normalReceiptVerified:false,sideReceiptVerified:false,frozenSelectionVerified:true};operations.set(removalId,item);}
                const flag=kind==='side'?'sideReceiptVerified':'normalReceiptVerified';if(item[flag])issue('REMOVAL_RECEIPT_INVALID','Duplicate receipt stage');item[flag]=true;
            }
            for(const item of operations.values())item.receiptState=item.kind==='native-only-normal-backups'?'normal-receipt-present':item.normalReceiptVerified&&item.sideReceiptVerified?'both-receipts-present':item.sideReceiptVerified?'side-receipt-present':'normal-receipt-present-side-unobserved';
            check();return ok({...base,format:'ab2-clone-normal-removal-receipt-query-v1',operationId:id,protectionHeaderSha256:h.recordSha256,operations:[...operations.values()].sort((a,b)=>a.removalId.localeCompare(b.removalId)),rowsRead,encodedBytesRead,budget});
        }catch(e){return failure(typeof e.code==='string'?e.code:'CLONE_INVENTORY_FAILED','inspect-clone-normal-removal-receipts',{...base,reason:e.message,partialResultReturned:false});}
    }
    return Object.freeze({inspect});
}
