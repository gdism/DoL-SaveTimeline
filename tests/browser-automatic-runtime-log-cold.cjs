module.exports=async function coldLogs(previous){
 const apis=[window.AutoBackup2Backup,window.AutoBackup2Rewind].filter(Boolean),J=JSON._real_stringify.bind(JSON),ensure=(v,m)=>{if(!v)throw Error(m);};
 for(let n=0;n<400&&!apis.every(a=>a.inspectRuntimeDiagnostics().value.verifiedWrites>0);n++)await new Promise(resolve=>setTimeout(resolve,50));
 const rows=[];for(const api of apis){const auto=api.inspectAutomaticRuntimeLogging(),diag=api.inspectRuntimeDiagnostics();ensure(auto.ok&&auto.value.phase==='active'&&auto.value.intervalMs===5000&&diag.value.automaticFlush&&diag.value.verifiedWrites>0,'Cold default logger not running');let cursor=null;do{const p=await api.readRuntimeLogPage({limit:100,cursor});ensure(p.ok,'Cold durable logs unreadable');rows.push(...p.value.entries);cursor=p.value.nextCursor;}while(cursor);}
 for(const old of previous.durableGapRecords)ensure(rows.some(r=>r.id===old.id&&J(r)===J(old)),'Cold process lost/changed original gap record');return {status:'passed',oldGapRecordsExact:true,gapRecords:previous.durableGapRecords.length,defaultAutomaticLogging:true,modules:apis.length};
};
