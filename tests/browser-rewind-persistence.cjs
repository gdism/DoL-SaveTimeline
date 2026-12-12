module.exports=async function rewindPresence(source,foreign){
 const ensure=(v,m)=>{if(!v)throw Error(m);},real=indexedDB;
 const prefix='ab2-presence-'+crypto.randomUUID()+'-';
 const namespace=window.SugarCube.Config.saves.id,scope='rewind|'+namespace;
 const host={JSON,crypto,TextEncoder,Config:{saves:{id:namespace}},StartConfig:{version:'0.5.12.13'},engineVersion:'2.36.1+34',
   indexedDB:{open:name=>real.open(prefix+name)},IDBKeyRange,setTimeout:window.setTimeout.bind(window),clearTimeout:window.clearTimeout.bind(window)};
 // Source is supplied by the task-owned harness, never by an imported save.
 const probe=new Function('host',source+';return createRewindPersistenceProbe(host);')(host);
 const timeline=['profiles','branches','writers','nodes','payloads','jobs','replayContexts'];
 async function seed(name,table,row,mode){
  const db=await new Promise((resolve,reject)=>{
   const q=real.open(prefix+name,name==='AutoBackup2.Timeline'?2:1);
   q.onupgradeneeded=()=>{
    const db=q.result;
    if(name==='AutoBackup2.Timeline')for(const t of timeline){
     const s=db.createObjectStore(t,{keyPath:t==='profiles'?'profileId':t==='branches'?'branchId':t==='writers'?'writerId':t==='replayContexts'?'rootNodeId':'nodeId'});
     if(t==='nodes')s.createIndex('byBranchSeq',['branchId','seq'],{unique:true});
    }else if(name==='AutoBackup2.RuntimeLog'){
     db.createObjectStore('events',{keyPath:'id'}).createIndex('scope-time',['scope','createdAt','id'],{unique:true});
     db.createObjectStore('environments',{keyPath:'scope'});
    }else db.createObjectStore('configurations',{keyPath:'scope'});
   };
   q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);
  });
  try{await new Promise((resolve,reject)=>{const tx=db.transaction(table,'readwrite');if(mode==='clear')tx.objectStore(table).clear();else tx.objectStore(table).put(row);tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});}
  finally{db.close();}
 }
 const empty=await probe.inspect();
 ensure(empty.ok&&empty.value.state==='verified-absent','Missing db probe failed '+JSON.stringify(empty));
 ensure(!(await real.databases()).some(db=>db.name.startsWith(prefix)),'Probe created a database');
 let cases=1;
 for(const table of timeline){
  const key=table==='profiles'?'profileId':table==='branches'?'branchId':table==='writers'?'writerId':table==='replayContexts'?'rootNodeId':'nodeId';
  await seed('AutoBackup2.Timeline',table,{[key]:'orphan'});
  const r=await probe.inspect();ensure(r.ok&&r.value.ranges[0].state==='present','Timeline orphan missing '+table);
  await seed('AutoBackup2.Timeline',table,null,'clear');cases++;
 }
 const other=foreign.profiles[0].source.namespace;
 host.Config.saves.id='foreign-test-'+other;
 for(const table of timeline){
  ensure(foreign[table].length===1,'Incomplete fixture '+table);
  await seed('AutoBackup2.Timeline',table,foreign[table][0]);
 }
 const excluded=await probe.inspect();
 ensure(excluded.ok&&excluded.value.state==='verified-absent'&&excluded.value.timelineScope==='verified-foreign-excluded','Unexpected foreign result '+JSON.stringify(excluded));
 host.Config.saves.id=other;
 ensure((await probe.inspect()).value.state==='present','Same namespace excluded');
 host.Config.saves.id=namespace;
 for(const table of timeline)await seed('AutoBackup2.Timeline',table,null,'clear');
 cases+=2;
 for(const db of ['AutoBackup2.RuntimeSettings','AutoBackup2.ActiveRuntimeSettings']){
  await seed(db,'configurations',{scope:'rewind|foreign'});
  let r=await probe.inspect();ensure(r.ok&&r.value.state==='verified-absent','Foreign settings contaminate current scope');
  await seed(db,'configurations',{scope});r=await probe.inspect();
  ensure(r.ok&&r.value.state==='present','Own settings missing');
  await seed(db,'configurations',null,'clear');cases+=2;
 }
 await seed('AutoBackup2.RuntimeLog','environments',{scope});
 let r=await probe.inspect();ensure(r.ok&&r.value.state==='present','Log environment missing');
 await seed('AutoBackup2.RuntimeLog','environments',null,'clear');cases++;
 await seed('AutoBackup2.RuntimeLog','events',{id:'valid',scope,createdAt:'2026-12-04T00:00:00.000Z'});
 r=await probe.inspect();ensure(r.ok&&r.value.state==='present','Log event missing');
 await seed('AutoBackup2.RuntimeLog','events',null,'clear');cases++;
 await seed('AutoBackup2.RuntimeLog','events',{id:'unindexed'});
 r=await probe.inspect();ensure(!r.ok&&r.code==='INDEX_INCOMPLETE','Unindexed log falsely reported absent');
 cases++;
 const live=window.AutoBackup2Backup?await window.AutoBackup2Backup.inspectRewindPersistentPresence():null;
 ensure(!live||live.ok,'Public API failed '+JSON.stringify(live));
 return {status:'passed',cases,foreignAndLocal:true,noDatabaseCreatedByProbe:true,allSevenOrphanTables:true,settingsAndLogPresence:true,
   unindexedLogRefused:true,liveApi:live?.value?.state||'backup-absent',testPrefix:prefix};
};