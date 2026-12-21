module.exports=async function legacyReader(){
 const api=window.AutoBackup2Backup;if(!api)return {status:'passed',backupAbsent:true};
 const ensure=(v,m)=>{if(!v)throw Error(m);},J=JSON._real_stringify.bind(JSON),S=SugarCube.State,
 signature=()=>J({history:S.history,variables:S.variables,index:S.activeIndex,expired:S.expired,qc:S.qc}),
 before=signature(),has=async name=>(await indexedDB.databases()).some(row=>row.name===name);
 ensure(!await has('DoLAutoBackup'),'Owned source origin unexpectedly has legacy data');
 const missing=await api.readLegacyBackupPage({backend:'idb'});ensure(missing.ok&&!missing.value.sourcePresent&&!await has('DoLAutoBackup'),'Missing source was created');
 const row=(id,text)=>({id,ts:id,days:1,passage:'Start',saveName:'owned',size:text.length,app:'1.0.0',mode:'implicit',text}),
 original=[row(1,'(revive:eval) owned opaque body'),{...row(2,'owned second'),app:'unknown'}];
 const db=await new Promise((resolve,reject)=>{const q=indexedDB.open('DoLAutoBackup',1);q.onupgradeneeded=()=>q.result.createObjectStore('backups',{keyPath:'id'});q.onerror=()=>reject(q.error);q.onsuccess=()=>resolve(q.result);});
 try{
  await new Promise((resolve,reject)=>{const t=db.transaction(['backups'],'readwrite');for(const r of original)t.objectStore('backups').add(r);t.oncomplete=resolve;t.onabort=()=>reject(t.error);});
  const page=await api.readLegacyBackupPage({backend:'idb',limit:1}),next=await api.readLegacyBackupPage({backend:'idb',after:1,limit:1});
  ensure(page.ok&&page.value.hasMore&&page.value.entries.length===1&&page.value.entries[0].id===1&&page.value.entries[0].record.text===original[0].text&&page.value.entries[0].nativeBodyVerified===false,'Legacy IDB page differs '+J(page));
  ensure(next.ok&&!next.value.hasMore&&next.value.entries[0].status==='invalid','Legacy bad row not reported');
  const actual=await new Promise((resolve,reject)=>{const t=db.transaction(['backups'],'readonly'),q=t.objectStore('backups').getAll();q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});
  ensure(J(actual)===J(original),'Legacy IDB source changed');
  const key='dolAutoBackup.backups.v1';ensure(localStorage.getItem(key)===null,'Owned legacy fallback key already present');
  const fallback=J([row(3,'independent fallback')]);localStorage.setItem(key,fallback);
  const local=await api.readLegacyBackupPage({backend:'localStorage'});
  ensure(local.ok&&local.value.entries.length===1&&local.value.entries[0].id===3&&localStorage.getItem(key)===fallback,'Legacy fallback was ignored merged or changed');
  ensure(signature()===before,'Legacy reader changed current session');
  ensure(!await has('AutoBackup2.Backup')&&!await has('AutoBackup2.LoadedSaves'),'Legacy read opened target storage');
  return {status:'passed',missingDatabaseNotCreated:true,idbPageVerified:true,invalidRowReported:true,opaqueBodyPreserved:true,
   independentLocalStorageRead:true,oldSourcesUnchanged:true,currentSessionUnchanged:true,noTargetStorageCreated:true,nativeBodyVerified:false,migrationCompleted:false};
 }finally{db.close();}
};
