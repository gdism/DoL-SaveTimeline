module.exports=async function exercisePin(phase,previous){
    const api=window.AutoBackup2Backup,sc=window.SugarCube,stringify=JSON._real_stringify.bind(JSON);
    function ensure(value,message){if(!value)throw new Error(message);}
    const signature=()=>stringify({history:sc.State.history,variables:sc.State.variables,index:sc.State.activeIndex,qc:sc.State.qc});
    const before=signature();
    if(phase==='resume'){
        const read=await api.readImplicit(previous.backupId);
        ensure(read.ok&&read.value.record.pinned&&read.value.record.revision===4&&read.value.record.payloadSha256===previous.payloadSha256,'Pinned state did not survive reload');
        const list=await api.listImplicit({limit:100});
        ensure(list.ok&&list.value.entries.find(entry=>entry.backupId===previous.backupId)?.pinned===true,'List lost pinned state');
        ensure(before===signature(),'Pin reload read changed game');return {status:'passed',pinnedAfterReload:true,revision:4,gameUnchanged:true};
    }
    const candidates=await api.listImplicit({limit:100});ensure(candidates.ok&&candidates.value.entries.length,'Owned backup fixture missing');
    const id=candidates.value.entries[0].backupId,original=await api.readImplicit(id);ensure(original.ok,'Owned fixture not readable');
    const pin=await api.setImplicitPinned({backupId:id,expectedRevision:original.value.record.revision,pinned:true});
    ensure(pin.ok&&pin.value.revision===2&&pin.value.pinned,'Real pin failed: '+stringify(pin));
    const pair=await Promise.all([api.setImplicitPinned({backupId:id,expectedRevision:2,pinned:false}),api.setImplicitPinned({backupId:id,expectedRevision:2,pinned:false})]);
    ensure(pair.filter(result=>result.ok).length===1&&pair.some(result=>result.code==='WRITE_CONFLICT'),'Concurrent pin did not reject stale write');
    const noop=await api.setImplicitPinned({backupId:id,expectedRevision:3,pinned:false});ensure(noop.ok&&noop.value.revision===3,'No-op changed revision');
    const add=IDBObjectStore.prototype.put;let interrupted=false;
    IDBObjectStore.prototype.put=function(value,...args){
        const result=add.call(this,value,...args);
        if(this.transaction.db.name==='AutoBackup2.Backup'&&this.name==='backups'&&!interrupted){interrupted=true;this.transaction.abort();}
        return result;
    };
    let aborted;try{aborted=await api.setImplicitPinned({backupId:id,expectedRevision:3,pinned:true});}finally{IDBObjectStore.prototype.put=add;}
    ensure(interrupted&&!aborted.ok,'Real pinned transaction abort not observed');
    const afterAbort=await api.readImplicit(id);ensure(afterAbort.ok&&!afterAbort.value.record.pinned&&afterAbort.value.record.revision===3,'Aborted pin left partial metadata');
    const last=await api.setImplicitPinned({backupId:id,expectedRevision:3,pinned:true});ensure(last.ok&&last.value.revision===4,'Pin after abort failed');
    const after=await api.readImplicit(id);ensure(after.ok&&after.value.text===original.value.text&&after.value.record.payloadSha256===original.value.record.payloadSha256,'Pin changed normal payload');
    ensure(before===signature(),'Pinned management changed native game');
    return {status:'passed',backupId:id,revision:4,payloadSha256:after.value.record.payloadSha256,concurrentStaleRejected:true,abortAtomic:true,payloadUnchanged:true,gameUnchanged:true};
};
