// Only an owned isolated origin. Direct fixture installation is not a product import claim.
module.exports=async function backupStoredRead(input){
    const api=window.AutoBackup2Backup,sc=window.SugarCube,J=JSON._real_stringify.bind(JSON),ensure=(v,m)=>{if(!v)throw Error(m);};
    ensure(api&&!window.AutoBackup2Rewind,'Standalone backup fixture required');
    const B=input.budgets,bytes=Uint8Array.from(atob(input.base64),c=>c.charCodeAt(0)),checked=await api.inspectFullArchive(bytes,{maxEntries:4096,maxArchiveBytes:134217728,maxEntryBytes:134217728,maxMs:60000},{attachmentBudgets:B});
    ensure(checked.ok&&checked.value.sha256===input.sha256,'Owned actual ZIP admission failed');
    const attachment=checked.value.timelineAttachments[0],record=checked.value.implicitRecords[0].record,normal=checked.value.saves.find(s=>s.backupId===record.backupId);
    ensure(attachment.storedRecord&&record.attachmentState==='stored-verified','Actual completed source required');
    const names=['AutoBackup2.Backup','AutoBackup2.TimelineAttachments'];
    ensure(!(await indexedDB.databases()).some(d=>names.includes(d.name)),'Owned seed databases already exist; refusing replacement');
    async function database(name){return new Promise((resolve,reject)=>{const q=indexedDB.open(name,1);q.onupgradeneeded=()=>{const db=q.result;if(name===names[0]){const s=db.createObjectStore('backups',{keyPath:'backupId'});s.createIndex('createdAtId',['createdAt','backupId']);db.createObjectStore('payloads',{keyPath:'payloadId'});db.createObjectStore('requests',{keyPath:'requestId'});}else db.createObjectStore('attachments',{keyPath:'backupId'});};q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});}
    async function write(name,stores,action){const db=await database(name);try{await new Promise((resolve,reject)=>{const tx=db.transaction(stores,'readwrite');action(tx);tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});}finally{db.close();}}
    const sidecar={...attachment.storedRecord,wire:attachment.wire};
    await write(names[0],['backups','payloads','requests'],tx=>{tx.objectStore('backups').add(record);tx.objectStore('payloads').add({payloadId:record.payloadId,text:normal.text,sha256:record.payloadSha256,byteCount:record.payloadBytes,formatVersion:record.nativeFormatVersion});tx.objectStore('requests').add({requestId:record.requestId,fingerprint:record.requestFingerprint,backupId:record.backupId});});
    await write(names[1],['attachments'],tx=>tx.objectStore('attachments').add(sidecar));
    const selected=Object.fromEntries(['backupId','recordSha256','payloadSha256','revision'].map(k=>[k,record[k]]));
    const before=J({history:sc.State.history,variables:sc.State.variables,index:sc.State.activeIndex}),txs=[],opens=[],open=indexedDB.open,transaction=IDBDatabase.prototype.transaction;
    let result,stale,cancel;
    try{indexedDB.open=function(name,...args){opens.push(name);ensure(name!=='AutoBackup2.Timeline','Backup reader opened a live Timeline');return open.call(this,name,...args);};IDBDatabase.prototype.transaction=function(stores,mode,...args){txs.push({name:this.name,mode:mode||'readonly'});ensure(mode===undefined||mode==='readonly','Readonly API attempted a write');return transaction.call(this,stores,mode,...args);};
        result=await api.readStoredTimelineAttachment(selected,B);stale=await api.readStoredTimelineAttachment({...selected,revision:selected.revision+1},B);const ac=new AbortController();ac.abort();cancel=await api.readStoredTimelineAttachment(selected,B,{signal:ac.signal});
    }finally{indexedDB.open=open;IDBDatabase.prototype.transaction=transaction;}
    ensure(result.ok&&result.value.storedPreparedChainVerified&&result.value.immutable&&result.value.attachmentComplete&&!result.value.persistentDataWritten&&!result.value.normalCompletionStateUpdated,'Real standalone stored read failed '+J(result));
    ensure(result.value.wire===attachment.wire&&result.value.recordSha256===attachment.storedRecord.recordSha256,'Frozen stored bytes differ');ensure(stale.code==='SOURCE_CHANGED'&&cancel.code==='CANCELLED','Stale or cancelled read returned contents');
    let collection=null;
    const policy={includeCurrent:false,includeStoredAttachments:true,attachmentBudgets:B};
    if(input.collect){
        const all=await api.collectAllNativeSaves(policy);ensure(all.ok,'Stored full collection failed '+J(all));
        ensure(all.value.counts.implicit===1&&all.value.implicitRecords.length===1&&all.value.timelineAttachments.length===1&&!all.value.nativeOnly,'Stored selection omitted metadata/chain');
        ensure(all.value.timelineAttachments[0].wire===attachment.wire&&J(all.value.implicitRecords[0].record)===J(record),'Collector refroze or changed the original attachment/metadata');
        let blob,prepared;const create=URL.createObjectURL;
        try{URL.createObjectURL=function(b){blob=b;return create.call(this,b);};prepared=await api.prepareFullExport({requestId:crypto.randomUUID(),saves:all.value.saves,implicitRecords:all.value.implicitRecords,timelineAttachments:all.value.timelineAttachments,mods:null,missingPolicy:'stop',continuity:null});ensure(prepared.ok&&blob,'Collected v6 build failed '+J(prepared));const disk=new Uint8Array(await blob.arrayBuffer()),read=await api.inspectFullArchive(disk,{maxEntries:4096,maxArchiveBytes:134217728,maxEntryBytes:134217728,maxMs:60000},{attachmentBudgets:B});ensure(read.ok&&read.value.manifest.packageVersion===6&&read.value.implicitRecords[0].record.revision===record.revision&&read.value.timelineAttachments[0].wire===attachment.wire,'Collected v6 changed frozen content');let raw='';for(let n=0;n<disk.length;n+=32768)raw+=String.fromCharCode(...disk.subarray(n,n+32768));collection={sha256:prepared.value.sha256,byteCount:disk.length,base64:btoa(raw),counts:all.value.counts,wireUnchanged:true,recordUnchanged:true,packageVersion:6};}
        finally{URL.createObjectURL=create;if(prepared?.ok)ensure(api.releaseExport(prepared.value.handle).ok,'Collected export URL retained');}
    }
    await write(names[1],['attachments'],tx=>tx.objectStore('attachments').put({...sidecar,wire:sidecar.wire+' '}));
    const corrupt=await api.readStoredTimelineAttachment(selected,B),corruptCollection=input.collect?await api.collectAllNativeSaves(policy):null;await write(names[1],['attachments'],tx=>tx.objectStore('attachments').put(sidecar));ensure(!corrupt.ok&&!corrupt.value,'Corrupt stored row returned contents');if(input.collect)ensure(!corruptCollection.ok&&!corruptCollection.value,'Bad stored chain downgraded to native-only collection');
    ensure(before===J({history:sc.State.history,variables:sc.State.variables,index:sc.State.activeIndex}),'Stored reads changed game');ensure(!(await indexedDB.databases()).some(d=>d.name==='AutoBackup2.Timeline'),'Standalone fixture created Timeline');
    return {status:'passed',collection,ownedFixtureInstalledDirectly:true,productImportPerformed:false,exactSourceArchiveSha256:input.sha256,storedRecordSha256:result.value.recordSha256,wireChars:result.value.wire.length,normalRevision:record.revision,attachmentComplete:true,allProductTransactionsReadonly:txs.every(t=>t.mode==='readonly'),transactions:txs,openedDatabaseNames:[...new Set(opens)],timelineCreated:false,staleRejected:true,cancelled:true,corruptRejected:true,corruptFixtureRestored:true,gameUnchanged:true};
};
