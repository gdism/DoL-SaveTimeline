// Only used by check-game in its new profile and randomized local origin.
module.exports=async function exerciseFirstExportState(phase,previous){
    const api=window.AutoBackup2Backup,sc=window.SugarCube,stringify=JSON._real_stringify.bind(JSON);
    const ensure=(value,message)=>{if(!value)throw Error(message);};
    const signature=()=>stringify({history:sc.State.history,variables:sc.State.variables,qc:sc.State.qc,index:sc.State.activeIndex});
    const before=signature();
    async function raw(action){
        const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('AutoBackup2.BackupState',1);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
        try{return await new Promise((resolve,reject)=>{
            const tx=db.transaction(['firstExports'],'readwrite'),table=tx.objectStore('firstExports');let result;
            tx.oncomplete=()=>resolve(result);tx.onabort=()=>reject(tx.error||Error('Owned state transaction aborted'));
            const r=table.get(sc.Config.saves.id);r.onsuccess=()=>{try{result=action(r.result,table);}catch(e){tx.abort();reject(e);}};
        });}finally{db.close();}
    }
    if(phase==='resume'){
        const read=await api.readFirstExportRecord();
        ensure(read.ok&&read.value.revision===previous.revision&&read.value.record.firstExport.answer==='dismissed','Real reload lost the first-export outcome');
        const another=JSON._real_parse(stringify(read.value.record));another.firstExport.answer='accepted';another.firstExport.modVersion='999';
        const kept=await api.recordFirstExportOutcome(another);
        ensure(kept.ok&&!kept.value.created&&kept.value.revision===previous.revision,'Ordinary upgrade replaced the prior outcome');
        ensure(before===signature(),'Reload checks changed native game state');
        api.dispose();
        ensure((await api.readFirstExportRecord()).code==='MODULE_DISPOSED','Disposed first-export read remained active');
        ensure((await api.recordFirstExportOutcome(another)).code==='MODULE_DISPOSED','Disposed first-export write remained active');
        return {status:'passed',reloadPreserved:true,revision:read.value.revision,ordinaryUpgradePreserved:true,disposeVerified:true,gameUnchanged:true};
    }
    ensure(phase==='start','Unknown owned state phase');
    ensure(!(await indexedDB.databases()).some(db=>db.name==='AutoBackup2.BackupState'),'Module startup opened first-export storage');
    const empty=await api.readFirstExportRecord();ensure(empty.ok&&empty.value.state==='unrecorded'&&empty.value.record===null,'Empty state was treated as first use or a recorded outcome');
    const record={formatVersion:1,gameId:sc.Config.saves.id,firstExport:{answer:'dismissed',answeredAt:new Date().toISOString(),modVersion:api.version,saveMechanism:null}};
    const pre=new AbortController();pre.abort();
    ensure((await api.recordFirstExportOutcome(record,{signal:pre.signal})).code==='CANCELLED','Pre-aborted state write proceeded');
    const originalAdd=IDBObjectStore.prototype.add;
    let interrupted=false,aborted,quota;
    try{
        IDBObjectStore.prototype.add=function(...args){
            const result=originalAdd.apply(this,args);
            if(this.transaction.db.name==='AutoBackup2.BackupState'&&this.name==='firstExports'){interrupted=true;this.transaction.abort();}
            return result;
        };
        aborted=await api.recordFirstExportOutcome(record);
    }finally{IDBObjectStore.prototype.add=originalAdd;}
    ensure(interrupted&&!aborted.ok&&(await api.readFirstExportRecord()).value.state==='unrecorded','Aborted real state transaction partially persisted');
    try{
        IDBObjectStore.prototype.add=function(...args){
            if(this.transaction.db.name==='AutoBackup2.BackupState'&&this.name==='firstExports')throw new DOMException('Owned injected quota fault','QuotaExceededError');
            return originalAdd.apply(this,args);
        };
        quota=await api.recordFirstExportOutcome(record);
    }finally{IDBObjectStore.prototype.add=originalAdd;}
    ensure(quota.code==='QUOTA_EXCEEDED'&&(await api.readFirstExportRecord()).value.state==='unrecorded','Quota fault was reported as saved');
    const same=JSON._real_parse(stringify(record)),first=api.recordFirstExportOutcome(record);
    record.firstExport.answer='accepted';
    const results=await Promise.all([first,api.recordFirstExportOutcome(same)]);
    ensure(results.every(r=>r.ok)&&results.filter(r=>r.value.created).length===1,'Real competing state transactions did not keep one first record');
    ensure(results[0].value.revision===results[1].value.revision&&results.every(r=>r.value.record.firstExport.answer==='dismissed'),'State input was not frozen or competing writes replaced it');
    const read=await api.readFirstExportRecord();ensure(read.ok&&read.value.revision===results[0].value.revision,'Stored state was not verified');
    let original;
    await raw((row,table)=>{original=row;table.put({...row,sha256:'0'.repeat(64)});});
    const badRead=await api.readFirstExportRecord(),badWrite=await api.recordFirstExportOutcome(same);
    ensure(badRead.code==='HASH_MISMATCH'&&badWrite.code==='HASH_MISMATCH','Corrupted state became unrecorded or was overwritten');
    await raw((row,table)=>table.put(original));
    ensure((await api.readFirstExportRecord()).value.revision===read.value.revision,'Owned state fixture was not restored');
    // Existing callers omit continuity: the common service must include stored evidence itself.
    const originalUrl=URL.createObjectURL;let blob,prepared,archiveBytes;
    try{
        URL.createObjectURL=function(value){blob=value;return originalUrl.call(this,value);};
        prepared=await api.prepareFullExport({requestId:crypto.randomUUID(),saves:[],mods:{packages:false,names:'all'},missingPolicy:'stop'});
        ensure(prepared.ok&&blob&&prepared.value.manifest.continuity.state==='included','Stored prompt record was omitted by default');
        archiveBytes=Array.from(new Uint8Array(await blob.arrayBuffer()));
    }finally{
        URL.createObjectURL=originalUrl;
        if(prepared?.ok)ensure(api.releaseExport(prepared.value.handle).ok,'Owned state ZIP handle was not released');
    }
    ensure(before===signature(),'First-export state checks changed native game');
    ensure(!(await indexedDB.databases()).some(db=>db.name==='AutoBackup2.Backup'||db.name==='AutoBackup2.Timeline'),'State-only operation opened backup payload or rewind storage');
    return {status:'passed',revision:read.value.revision,record:read.value.record,concurrentFirstWriter:true,inputFrozen:true,
        abortAtomic:true,injectedQuotaRejected:true,corruptionRejected:true,gameUnchanged:true,
        archiveBytes:archiveBytes,archiveSha256:prepared.value.sha256};
};
