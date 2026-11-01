// Synthetic normal backups in check-game's newly-created profile only.
module.exports=async function exerciseDelete(phase,previous){
    const api=window.AutoBackup2Backup,sc=window.SugarCube,stringify=JSON._real_stringify.bind(JSON),parse=JSON._real_parse.bind(JSON);
    const el=name=>document.getElementById('ab2-library-'+name),ensure=(value,message)=>{if(!value)throw Error(message);};
    const signature=()=>stringify({history:sc.State.history,variables:sc.State.variables,index:sc.State.activeIndex,qc:sc.State.qc});
    const nativeSlots=async()=>stringify({saves:await idb.getAllSaves(),details:await idb.getSaveDetails(),legacy:sc.storage.get('saves')});
    const hash=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),n=>n.toString(16).padStart(2,'0')).join('');
    const request=record=>({backupId:record.backupId,expectedRevision:record.revision,requestId:record.requestId,expectedRecordSha256:record.recordSha256});
    async function raw(storeName,key,action){
        const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('AutoBackup2.Backup',1);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
        try{return await new Promise((resolve,reject)=>{const tx=db.transaction([storeName],action?'readwrite':'readonly'),table=tx.objectStore(storeName);let result;
            tx.oncomplete=()=>resolve(result);tx.onabort=()=>reject(tx.error||Error('Owned deletion fixture transaction failed'));
            const r=table.get(key);r.onsuccess=()=>{try{result=r.result;if(action)action(result,table);}catch(error){tx.abort();reject(error);}};
        });}finally{db.close();}
    }
    async function settled(){const end=performance.now()+12000;while(el('refresh').disabled&&performance.now()<end)await new Promise(resolve=>setTimeout(resolve,20));ensure(!el('refresh').disabled,'Deletion UI timed out');}
    if(phase==='resume'){
        const before=signature(),slots=await nativeSlots();
        const retry=await api.deleteImplicit(previous.intent);ensure(retry.ok&&retry.value.alreadyDeleted&&retry.value.payloadRemoved,'Reload lost the verified deletion receipt');
        const resurrect=await api.storeNativeSave(previous.input);ensure(resurrect.code==='BACKUP_DELETED','Original request resurrected a deleted backup after reload');
        const remaining=await api.readImplicit(previous.remainingId);ensure(remaining.ok,'Deletion harmed an unrelated backup');
        ensure(before===signature()&&slots===await nativeSlots(),'Deletion reload checks changed game/native slots');api.dispose();
        ensure((await api.deleteImplicit(previous.intent)).code==='MODULE_DISPOSED','Disposed deletion API still active');
        return {status:'passed',receiptSurvivesReload:true,originalRequestBlocked:true,otherBackupIntact:true,gameAndSlotsUnchanged:true,disposeVerified:true};
    }
    ensure(phase==='start','Unknown delete fixture phase');
    ensure(!(await indexedDB.databases()).some(db=>db.name==='AutoBackup2.Backup'),'Deletion startup opened the library');
    const before=signature(),slots=await nativeSlots();
    let onSave=0,onLoad=0;const savedObserver=()=>onSave++,loadedObserver=()=>onLoad++;
    sc.Save.onSave.add(savedObserver);sc.Save.onLoad.add(loadedObserver);
    const body=LZString.compressToBase64(stringify({id:sc.Config.saves.id,idx:1,state:{index:1,seed:'owned-delete',history:[
        {title:'Start',pull:1,variables:{saveId:24680,value:1}},{title:'Start',pull:2,variables:{saveId:24680,value:2}}
    ]}})),tail={};tail[sc.Story.domId]=body.length;
    const text=body+LZString.compressToBase64(stringify(tail)),revision=await hash(text);
    const make=()=>({requestId:crypto.randomUUID(),text:text,profileRef:null,sourceBackend:'import',captureRevision:revision});
    const input=make(),target=await api.storeNativeSave(input),other=await api.storeNativeSave(make()),remaining=await api.storeNativeSave(make());
    ensure(target.ok&&other.ok&&remaining.ok,'Owned deletion seeds failed');
    const id=target.value.backupId,otherId=other.value.backupId,originalDelete=IDBObjectStore.prototype.delete;let interrupted=false,aborted;
    try{
        IDBObjectStore.prototype.delete=function(...args){const r=originalDelete.apply(this,args);if(this.name==='backups'&&this.transaction.db.name==='AutoBackup2.Backup'){interrupted=true;this.transaction.abort();}return r;};
        aborted=await api.deleteImplicit(request(target.value));
    }finally{IDBObjectStore.prototype.delete=originalDelete;}
    ensure(interrupted&&!aborted.ok&&(await api.readImplicit(id)).ok,'Real deletion abort left a partial deletion');
    ensure(!(await raw('requests',input.requestId)).deletionReceipt,'Aborted deletion left a receipt');
    const pinned=await api.setImplicitPinned({backupId:id,expectedRevision:1,pinned:true});ensure(pinned.ok,'Owned pin failed');
    ensure((await api.deleteImplicit(request(target.value))).code==='WRITE_CONFLICT','Stale deletion ignored revision');
    ensure((await api.deleteImplicit(request(pinned.value))).code==='BACKUP_PINNED','Pinned deletion proceeded');
    const unpinned=await api.setImplicitPinned({backupId:id,expectedRevision:2,pinned:false});ensure(unpinned.ok,'Owned unpin failed');
    // Build a valid future deduplication shape without enabling product deduplication.
    const originalOther=await raw('backups',otherId),shared=parse(stringify(originalOther));shared.payloadId=target.value.payloadId;
    shared.recordSha256=await hash(stringify(Object.fromEntries(Object.entries(shared).filter(([key])=>!['status','verifiedAt','revision','recordSha256'].includes(key)))));
    await raw('backups',otherId,(row,table)=>{ensure(stringify(row)===stringify(originalOther),'Owned sharing fixture changed concurrently');table.put(shared);});
    ensure((await api.readImplicit(otherId)).ok,'Owned shared backup was not valid before deletion');
    sc.Dialog.close();for(const key of ['story','ui-bar'])document.getElementById(key).classList.remove('gateBlur');
    document.getElementById('ab2-settings').open=true;el('open').click();await settled();el('view-'+id).click();await settled();
    ensure(!el('delete').disabled,'Verified unpinned deletion control disabled');
    el('delete').click();ensure(!el('delete-confirm').hidden&&el('delete-detail').textContent.includes(id),'Deletion confirmation target absent');
    el('delete-keep').click();ensure(el('delete-confirm').hidden&&(await api.readImplicit(id)).ok,'Cancelling the intent deleted data');
    el('delete').click();el('delete-confirm').click();await settled();
    ensure(el('message').textContent.includes('已删除并回读确认')&&!el('list').querySelector('[data-backup-id="'+id+'"]'),'UI deletion did not verify/update its list');
    ensure((await api.readImplicit(otherId)).ok&&await raw('payloads',target.value.payloadId),'Deleting one reference removed a shared payload');
    const intent=request(unpinned.value),retry=await api.deleteImplicit(intent);ensure(retry.ok&&retry.value.alreadyDeleted&&!retry.value.payloadRemoved,'Repeated deletion did not retain shared state');
    ensure((await api.storeNativeSave(input)).code==='BACKUP_DELETED','Old save request resurrected the deleted entry');
    const otherRead=await api.readImplicit(otherId),last=await api.deleteImplicit(request(otherRead.value.record));
    ensure(last.ok&&last.value.payloadRemoved&&(await raw('payloads',target.value.payloadId))===undefined,'Last reference did not release the shared payload');
    const receiptRow=await raw('requests',input.requestId),broken=parse(stringify(receiptRow));broken.deletionReceipt.receiptSha256='0'.repeat(64);
    await raw('requests',input.requestId,(row,table)=>table.put(broken));
    ensure((await api.deleteImplicit(intent)).code==='HASH_MISMATCH','Bad deletion receipt was accepted');
    await raw('requests',input.requestId,(row,table)=>table.put(receiptRow));
    ensure(before===signature()&&slots===await nativeSlots()&&onSave===0&&onLoad===0,'Single deletion changed native game/slots or ran native callbacks');el('close').click();
    sc.Save.onSave.delete(savedObserver);sc.Save.onLoad.delete(loadedObserver);
    return {status:'passed',intent: intent,input:input,remainingId:remaining.value.backupId,atomicAbort:true,staleAndPinnedRejected:true,
        explicitUIConfirmation:true,cancelIntentPreserved:true,sharedPayloadPreserved:true,lastReferenceReleased:true,
        repeatedDeleteVerified:true,originalRequestBlocked:true,badReceiptRejected:true,gameAndSlotsUnchanged:true,nativeCallbacks:0};
};
