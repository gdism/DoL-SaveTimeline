// Only synthetic normal backups in check-game's newly-created browser profile.
module.exports=async function exerciseBatchDelete(phase,previous){
    const api=window.AutoBackup2Backup,sc=window.SugarCube,stringify=JSON._real_stringify.bind(JSON),parse=JSON._real_parse.bind(JSON);
    const ensure=(value,message)=>{if(!value)throw Error(message);};
    const signature=()=>stringify({history:sc.State.history,variables:sc.State.variables,index:sc.State.activeIndex,qc:sc.State.qc});
    const slots=async()=>stringify({saves:await idb.getAllSaves(),details:await idb.getSaveDetails(),legacy:sc.storage.get('saves')});
    const hash=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),n=>n.toString(16).padStart(2,'0')).join('');
    const intent=record=>({backupId:record.backupId,expectedRevision:record.revision,requestId:record.requestId,expectedRecordSha256:record.recordSha256});
    async function raw(tableName,key,action){
        const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('AutoBackup2.Backup',1);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
        try{return await new Promise((resolve,reject)=>{const tx=db.transaction([tableName],action?'readwrite':'readonly'),table=tx.objectStore(tableName);let result;
            tx.oncomplete=()=>resolve(result);tx.onabort=()=>reject(tx.error||Error('Owned batch fixture aborted'));
            const r=table.get(key);r.onsuccess=()=>{try{result=r.result;if(action)action(result,table);}catch(error){tx.abort();reject(error);}};
        });}finally{db.close();}
    }
    if(phase==='resume'){
        const before=signature(),native=await slots();
        const repeat=await api.deleteImplicitBatch(previous.completed);ensure(repeat.ok&&repeat.value.verifiedDeleted===3&&repeat.value.outcomes.every(row=>row.result.value.alreadyDeleted),'Batch receipts did not survive reload');
        ensure((await api.storeNativeSave(previous.original)).code==='BACKUP_DELETED','Batch original save resurrected after reload');
        for(const id of previous.remaining)ensure((await api.readImplicit(id)).ok,'Batch harmed an unattempted/unselected backup');
        ensure(before===signature()&&native===await slots(),'Reload batch checks changed game/slots');api.dispose();
        ensure((await api.deleteImplicitBatch(previous.completed)).code==='MODULE_DISPOSED','Disposed batch API accepted work');
        return {status:'passed',receiptsSurviveReload:true,originalSaveBlocked:true,remainingIntact:true,gameAndSlotsUnchanged:true,disposed:true};
    }
    ensure(phase==='start','Unknown batch fixture phase');
    ensure(!(await indexedDB.databases()).some(db=>db.name==='AutoBackup2.Backup'),'Batch startup opened storage');
    const before=signature(),native=await slots();let onSave=0,onLoad=0;
    const saving=()=>onSave++,loading=()=>onLoad++;sc.Save.onSave.add(saving);sc.Save.onLoad.add(loading);
    const body=LZString.compressToBase64(stringify({id:sc.Config.saves.id,idx:1,state:{index:1,seed:'owned-batch',history:[
        {title:'Start',pull:1,variables:{saveId:24681,value:1}},{title:'Start',pull:2,variables:{saveId:24681,value:2}}
    ]}})),tail={};tail[sc.Story.domId]=body.length;
    const text=body+LZString.compressToBase64(stringify(tail)),revision=await hash(text),seeds=[],inputs=[];
    for(let i=0;i<8;i++){
        const input={requestId:crypto.randomUUID(),text:text,profileRef:null,sourceBackend:'import',captureRevision:revision};
        const result=await api.storeNativeSave(input);ensure(result.ok,'Owned batch seed failed');seeds.push(result.value);inputs.push(input);
    }
    // Valid shared body shape, not a product deduplication claim.
    const shared=await raw('backups',seeds[1].backupId);shared.payloadId=seeds[0].payloadId;
    shared.recordSha256=await hash(stringify(Object.fromEntries(Object.entries(shared).filter(([key])=>!['status','verifiedAt','revision','recordSha256'].includes(key)))));
    await raw('backups',shared.backupId,(row,table)=>table.put(shared));seeds[1]=(await api.readImplicit(shared.backupId)).value.record;
    const pinned=await api.setImplicitPinned({backupId:seeds[7].backupId,expectedRevision:1,pinned:true});ensure(pinned.ok,'Owned batch pin failed');seeds[7]=pinned.value;
    const rejected=await api.deleteImplicitBatch({items:[intent(seeds[6]),intent(seeds[7])]});
    ensure(rejected.code==='BATCH_DELETE_REJECTED'&&rejected.details.summary.unattempted===2&&(await api.readImplicit(seeds[6].backupId)).ok,'Batch preflight deleted before finding pinned row');
    seeds[7]=(await api.setImplicitPinned({backupId:seeds[7].backupId,expectedRevision:2,pinned:false})).value;
    const completed={items:seeds.slice(0,3).map(intent)},originalDelete=IDBObjectStore.prototype.delete;let calls=0,partial;
    try{
        IDBObjectStore.prototype.delete=function(...args){const r=originalDelete.apply(this,args);if(this.name==='backups'&&this.transaction.db.name==='AutoBackup2.Backup'&&++calls===2)this.transaction.abort();return r;};
        partial=await api.deleteImplicitBatch(completed);
    }finally{IDBObjectStore.prototype.delete=originalDelete;}
    ensure(partial.code==='BATCH_DELETE_INCOMPLETE'&&partial.details.summary.verifiedDeleted===1&&partial.details.summary.failed===1&&partial.details.summary.unattempted===1,'Batch real abort did not report precise partial result');
    ensure(!(await api.readImplicit(seeds[0].backupId)).ok&&(await api.readImplicit(seeds[1].backupId)).ok&&(await api.readImplicit(seeds[2].backupId)).ok,'Batch aborted wrong entries');
    ensure(!!await raw('payloads',seeds[0].payloadId),'First batch deletion lost shared body');
    const finished=await api.deleteImplicitBatch(completed);ensure(finished.ok&&finished.value.outcomes[0].result.value.alreadyDeleted&&finished.value.verifiedDeleted===3,'Explicit retry failed to verify previous completion');
    ensure((await raw('payloads',seeds[0].payloadId))===undefined,'Last shared reference did not release body');
    const mid=new AbortController(),originalPut=IDBObjectStore.prototype.put;let intercepted=false,cancelled;
    try{
        IDBObjectStore.prototype.put=function(value,...args){const r=originalPut.call(this,value,...args);if(this.name==='requests'&&this.transaction.db.name==='AutoBackup2.Backup'&&value.deletionReceipt&&!intercepted){intercepted=true;this.transaction.addEventListener('complete',()=>mid.abort(),{once:true});}return r;};
        cancelled=await api.deleteImplicitBatch({items:[intent(seeds[4]),intent(seeds[5])]},{signal:mid.signal});
    }finally{IDBObjectStore.prototype.put=originalPut;}
    ensure(intercepted&&cancelled.code==='CANCELLED'&&cancelled.details.summary.verifiedDeleted===1&&cancelled.details.summary.unattempted===1&&(await api.readImplicit(seeds[5].backupId)).ok,'Late cancel lost commit truth or continued batch');
    ensure(before===signature()&&native===await slots()&&onSave===0&&onLoad===0,'Batch deletion changed game/native slots/callbacks');
    sc.Save.onSave.delete(saving);sc.Save.onLoad.delete(loading);
    return {status:'passed',completed:completed,original:inputs[0],remaining:[3,5,6,7].map(i=>seeds[i].backupId),
        preflightNoWrites:true,realAbortPartial:true,sharedBodyPreserved:true,lastSharedReferenceReleased:true,explicitRetryVerified:true,
        cancellationKeepsCommittedTruth:true,unattemptedIntact:true,gameAndSlotsUnchanged:true,nativeCallbacks:0};
};
