// Complete protection copies only in a newly-owned profile; original player files are read-only.
module.exports=async function exerciseRecoverySafety(phase,previous,realSave){
    const sc=window.SugarCube,api=window.AutoBackup2Rewind||window.AutoBackup2Backup,moduleName=window.AutoBackup2Rewind?'rewind':'backup';
    const dbName=moduleName==='rewind'?'AutoBackup2.RewindRecovery':'AutoBackup2.BackupRecovery';
    const ensure=(value,message)=>{if(!value)throw Error(message);},stringify=JSON._real_stringify.bind(JSON),parse=JSON._real_parse.bind(JSON);
    const signature=()=>JSON.stringify({history:sc.State.history,variables:sc.State.variables,index:sc.State.activeIndex,expired:sc.State.expired,qc:sc.State.qc,seed:sc.State.prng.seed,pull:sc.State.prng.pull});
    async function raw(tableName,key,action){
        const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(dbName,1);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
        try{return await new Promise((resolve,reject)=>{const tx=db.transaction([tableName],action?'readwrite':'readonly'),table=tx.objectStore(tableName);let result;
            tx.oncomplete=()=>resolve(result);tx.onabort=()=>reject(tx.error||Error('Owned recovery fixture transaction failed'));
            const r=key===null?table.getAllKeys():table.get(key);r.onsuccess=()=>{try{result=r.result;if(action)action(result,table);}catch(error){tx.abort();reject(error);}};
        });}finally{db.close();}
    }
    if(phase==='resume'){
        const before=signature(),ref=sc.State.history,read=await api.readSafetyCopy(previous.operationId);
        ensure(read.ok&&read.value.usable&&read.value.copy.payloadSha256===previous.sha256&&read.value.decoded.historyCount===20,'Complete protection copy did not survive reload');
        ensure((await api.retrySafetyCopy(previous.operationId)).code==='OPERATION_INVALID','Reload auto-adopted an old preparation');
        const status=await api.inspectRecoveryJob(previous.operationId);ensure(status.ok&&status.value.job.phase==='safety-ready'&&!status.value.payloadRead,'Reload job diagnostics failed');
        ensure(before===signature()&&ref===sc.State.history,'Reading a protection copy restored/changed game state');
        if(previous.peerOperationId){const peer=await window.AutoBackup2Backup.readSafetyCopy(previous.peerOperationId);ensure(peer.ok&&peer.value.usable,'Combined backup-owned copy missing after reload');}
        if(moduleName==='rewind'&&!window.AutoBackup2Backup)ensure(!(await indexedDB.databases()).some(v=>['AutoBackup2.Backup','AutoBackup2.BackupRecovery'].includes(v.name)),'Rewind-only opened backup storage');
        for(const module of [window.AutoBackup2Backup,window.AutoBackup2Rewind].filter(Boolean))module.dispose();
        ensure((await api.readSafetyCopy(previous.operationId)).code==='MODULE_DISPOSED','Disposed recovery API still active');
        return {status:'passed',fullCopySurvivesReload:true,oldPreparationNotAdopted:true,diagnosticsReadable:true,noAutomaticRestore:true,independentOwnership:true,disposed:true};
    }
    ensure(phase==='start','Unknown safety fixture phase');
    ensure(!(await indexedDB.databases()).some(v=>v.name.startsWith('AutoBackup2.')&&v.name.endsWith('Recovery')),'Protection library was opened at startup');
    const imported=sc.Save.deserialize(realSave);ensure(imported!==false&&sc.State.history.length===20&&sc.State.activeIndex===16,'Owned real recovery input failed');
    let onSave=0,onLoad=0;const saving=()=>onSave++,loading=()=>onLoad++;sc.Save.onSave.add(saving);sc.Save.onLoad.add(loading);
    const before=signature(),ref=sc.State.history,activeRef=sc.State.variables,originalPut=IDBObjectStore.prototype.put;let interrupted=false,aborted;
    try{
        IDBObjectStore.prototype.put=function(value,...args){const request=originalPut.call(this,value,...args);if(this.transaction.db.name===dbName&&this.name==='copies'&&!interrupted){interrupted=true;this.transaction.abort();}return request;};
        aborted=await api.prepareSafetyCopy();
    }finally{IDBObjectStore.prototype.put=originalPut;}
    ensure(interrupted&&!aborted.ok&&!aborted.details.committed,'Aborted protection write reported a commit');
    ensure((await raw('copies',null)).length===0&&(await raw('jobs',null)).length===0,'Protection abort left a half copy/job');
    ensure(api.releaseSafetyPreparation(aborted.details.operationId).ok,'Aborted preparation could not be released');
    const expected=api.captureSessionSnapshot();ensure(expected.ok,'Expected complete state unavailable');
    const ready=await api.prepareSafetyCopy();ensure(ready.ok&&ready.value.safetyReady&&ready.value.stateApplied===false,'Protection copy was not independently verified');
    const operationId=ready.value.operationId,read=await api.readSafetyCopy(operationId);
    ensure(read.ok&&read.value.usable&&read.value.copy.wire===expected.value.wire&&read.value.copy.module===moduleName&&read.value.decoded.historyCount===20&&read.value.decoded.nativeState.index===16,'Stored complete protection bytes or ownership differ');
    ensure(read.value.copy.source.ownerId===api.inspectCoordination().value.ownerId&&read.value.copy.source.identity==='observed-source-unbound','Protection source was not tied to its real owner');
    read.value.decoded.active.variables.ab2DetachedRead=7;
    ensure(sc.State.variables.ab2DetachedRead===undefined,'Read returned an active mutable game reference');
    const originalCopy=await raw('copies',operationId),bad=Object.assign({},originalCopy,{wire:originalCopy.wire+' '});
    await raw('copies',operationId,(row,table)=>table.put(bad));ensure((await api.readSafetyCopy(operationId)).code==='HASH_MISMATCH','Corrupt protection body was accepted');
    await raw('copies',operationId,(row,table)=>table.put(originalCopy));
    const originalJob=await raw('jobs',operationId),badJob=Object.assign({},originalJob,{jobSha256:'0'.repeat(64)});
    await raw('jobs',operationId,(row,table)=>table.put(badJob));ensure((await api.inspectRecoveryJob(operationId)).code==='HASH_MISMATCH','Corrupt protection job was accepted');
    await raw('jobs',operationId,(row,table)=>table.put(originalJob));ensure((await api.readSafetyCopy(operationId)).ok,'Exact protection fixture restore failed');
    let peerOperationId=null;
    if(window.AutoBackup2Backup&&window.AutoBackup2Rewind){
        const peer=await AutoBackup2Backup.prepareSafetyCopy();ensure(peer.ok&&peer.value.payloadSha256===ready.value.payloadSha256,'Independent backup/rewind copy bytes differ');peerOperationId=peer.value.operationId;
        const peerRead=await AutoBackup2Backup.readSafetyCopy(peerOperationId);ensure(peerRead.ok&&peerRead.value.copy.module==='backup'&&peerRead.value.copy.source.ownerId!==read.value.copy.source.ownerId,'Combined modules did not own separate protection records');
        ensure(AutoBackup2Backup.releaseSafetyPreparation(peerOperationId).ok,'Peer preparation release failed');
    }
    ensure(before===signature()&&ref===sc.State.history&&activeRef===sc.State.variables&&onSave===0&&onLoad===0,'Protection preparation changed native state or invoked save/load hooks');
    ensure(api.releaseSafetyPreparation(operationId).ok&&(await api.readSafetyCopy(operationId)).ok,'Releasing preparation deleted stored protection');
    let changed=false,stale;
    try{
        IDBObjectStore.prototype.put=function(value,...args){const request=originalPut.call(this,value,...args);if(this.transaction.db.name===dbName&&this.name==='copies'&&!changed){changed=true;this.transaction.addEventListener('complete',()=>sc.Engine.show(),{once:true});}return request;};
        stale=await api.prepareSafetyCopy();
    }finally{IDBObjectStore.prototype.put=originalPut;}
    ensure(changed&&stale.code==='SOURCE_CHANGED'&&stale.details.safetyReady&&stale.details.committed&&stale.details.stateApplied===false,'Source movement after protection did not fence operation');
    ensure((await api.readSafetyCopy(stale.details.operationId)).value.usable,'Stale operation deleted the verified old protection copy');api.releaseSafetyPreparation(stale.details.operationId);
    const abort=new AbortController();let cancelled=false,late;
    try{
        IDBObjectStore.prototype.put=function(value,...args){const request=originalPut.call(this,value,...args);if(this.transaction.db.name===dbName&&this.name==='copies'&&!cancelled){cancelled=true;this.transaction.addEventListener('complete',()=>abort.abort(),{once:true});}return request;};
        late=await api.prepareSafetyCopy({signal:abort.signal});
    }finally{IDBObjectStore.prototype.put=originalPut;}
    ensure(cancelled&&late.code==='CANCELLED'&&late.details.committed&&late.details.safetyReady&&late.details.stateApplied===false,'Late cancellation hid committed protection');api.releaseSafetyPreparation(late.details.operationId);
    ensure(onSave===0&&onLoad===0,'Recovery copy processing ran native save/load callbacks');sc.Save.onSave.delete(saving);sc.Save.onLoad.delete(loading);
    return {status:'passed',operationId:operationId,sha256:ready.value.payloadSha256,peerOperationId:peerOperationId,historyCount:20,
        realAtomicAbort:true,fullStoredBytesEqual:true,sourceOwnerBound:true,detachedRead:true,badBodyRejected:true,badJobRejected:true,
        memoryReleaseKeepsCopy:true,staleOperationRefusedAfterCopy:true,lateCancellationPreservesCommit:true,nativeSaveLoadCallbacks:0,stateApplied:false};
};
