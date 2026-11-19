module.exports=async function loadedLibraryProducer(previous){
 if(!window.AutoBackup2Backup||!window.AutoBackup2Rewind)return {status:'passed',notApplicable:true};
 const api=window.AutoBackup2Backup,J=JSON._real_stringify.bind(JSON),ensure=(v,m)=>{if(!v)throw Error(m);},budgets=previous.budgets;
 const db=await new Promise((resolve,reject)=>{const q=indexedDB.open('AutoBackup2.LoadedSaves',1);q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});
 const first=await new Promise((resolve,reject)=>{const t=db.transaction('entries','readonly'),q=t.objectStore('entries').get(previous.selected[0].loadedSaveId);q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});
 let edit,triggered=0;const cursor=IDBObjectStore.prototype.openCursor;
 try{
  IDBObjectStore.prototype.openCursor=function(...a){const q=cursor.apply(this,a);if(this.transaction.db.name==='AutoBackup2.LoadedSaves'&&this.name==='entries'&&this.transaction.mode==='readonly'&&!triggered++){edit=new Promise((resolve,reject)=>{const t=db.transaction('entries','readwrite');t.objectStore('entries').delete(first.loadedSaveId);t.oncomplete=resolve;t.onabort=()=>reject(t.error);});}return q;};
  const snapshot=await api.prepareLoadedLibrarySnapshot(budgets);await edit;ensure(snapshot.ok&&snapshot.value.archiveCount===1&&snapshot.value.entryCount===previous.selected.length&&triggered===1,'Atomic loaded snapshot failed '+J(snapshot));
  const verified=await api.verifyLoadedLibrarySnapshot(snapshot.value.wire,budgets);ensure(verified.ok&&verified.value.entryCount===previous.selected.length,'Frozen snapshot followed later source mutation '+J(verified));
  await new Promise((resolve,reject)=>{const t=db.transaction('entries','readwrite');t.objectStore('entries').put(first);t.oncomplete=resolve;t.onabort=()=>reject(t.error);});
  const broken=JSON._real_parse(snapshot.value.wire);broken.entries.pop();delete broken.recordSha256;broken.recordSha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(J(broken)))),n=>n.toString(16).padStart(2,'0')).join('');const refused=await api.verifyLoadedLibrarySnapshot(J(broken),budgets);ensure(!refused.ok,'Missing source mapping was accepted with resealed checksum');
  return {status:'passed',wire:snapshot.value.wire,wireSha256:snapshot.value.wireSha256,recordSha256:snapshot.value.recordSha256,byteCount:snapshot.value.byteCount,archives:1,entries:previous.selected.length,selected:previous.selected,budgets,atomicSnapshotBeforeQueuedMutation:true,returnedWireIndependentOfLiveChanges:true,missingMappingDespiteRecomputedHashRejected:true,fullClone:false};
 }finally{IDBObjectStore.prototype.openCursor=cursor;db.close();}
};
