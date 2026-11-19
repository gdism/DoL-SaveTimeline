// Local recovery evidence only. This store never mutates a participating game/library store.
function createCloneProtectionStore(host){
 const data=createDataTools(host.JSON),name='AutoBackup2.CloneRecovery',same=(a,b)=>data.stringify(a)===data.stringify(b),error=(code,reason)=>Object.assign(Error(reason),{code});
 function sameBytes(a,b){if(!(a instanceof Uint8Array)||!(b instanceof Uint8Array)||a.length!==b.length)return false;for(let i=0;i<a.length;i++)if(a[i]!==b[i])return false;return true;}
 function sameArtifact(a,b){return !!a&&!!b&&a.operationId===b.operationId&&same(a.header,b.header)&&a.sessionWire===b.sessionWire&&sameBytes(a.sourceBytes,b.sourceBytes)&&sameBytes(a.protectionBytes,b.protectionBytes);}
 function open(){return new Promise((resolve,reject)=>{if(!host.indexedDB){reject(error('ENGINE_UNSUPPORTED','Clone recovery IndexedDB unavailable'));return;}const q=host.indexedDB.open(name,1);let blocked=false;q.onupgradeneeded=()=>{q.result.createObjectStore('artifacts',{keyPath:'operationId'});q.result.createObjectStore('jobs',{keyPath:'operationId'});};q.onblocked=()=>{blocked=true;reject(error('WRITE_CONFLICT','Clone recovery upgrade blocked'));};q.onerror=()=>reject(q.error);q.onsuccess=()=>{const db=q.result;db.onversionchange=()=>db.close();if(blocked){db.close();return;}resolve(db);};});}
 async function transaction(mode,signal,check,action){
  if(signal?.aborted)throw error('CANCELLED','Clone protection cancelled');check?.();const db=await open();
  try{return await new Promise((resolve,reject)=>{const tx=db.transaction(['artifacts','jobs'],mode);let result,problem;const abort=e=>{problem=e;try{tx.abort();}catch(_){}},cancel=()=>abort(error('CANCELLED','Clone protection transaction cancelled'));
   tx.oncomplete=()=>{signal?.removeEventListener('abort',cancel);resolve(result);};tx.onabort=()=>{signal?.removeEventListener('abort',cancel);reject(problem||tx.error||error('WRITE_FAILED','Clone protection transaction aborted'));};signal?.addEventListener('abort',cancel,{once:true});
   const then=(q,next)=>{q.onsuccess=()=>{try{next(q.result);}catch(e){abort(e);}};};
   try{if(db.objectStoreNames.length!==2||['artifacts','jobs'].some(k=>{const s=tx.objectStore(k);return s.keyPath!=='operationId'||s.autoIncrement||s.indexNames.length;}))throw error('SCHEMA_UNSUPPORTED','Unknown clone recovery storage layout');if(signal?.aborted)throw error('CANCELLED','Clone protection cancelled');check?.();action({tx,then,done:v=>result=v});}catch(e){abort(e);}
  });}finally{db.close();}
 }
 function bundle(t,id,done){t.then(t.tx.objectStore('artifacts').get(id),artifact=>t.then(t.tx.objectStore('jobs').get(id),job=>done({artifact,job})));}
 function read(id,signal,check){return transaction('readonly',signal,check,t=>bundle(t,id,t.done));}
 function stage(artifact,job,signal,check){return transaction('readwrite',signal,check,t=>bundle(t,artifact.operationId,current=>{check?.();if(current.artifact||current.job){if(!sameArtifact(current.artifact,artifact)||!same(current.job,job))throw error('WRITE_CONFLICT','Clone recovery operation identity already has different data');t.done({existing:true});return;}t.tx.objectStore('artifacts').add(artifact);t.tx.objectStore('jobs').add(job);t.done({existing:false});}));}
 function publish(expected,job,signal,check){return transaction('readwrite',signal,check,t=>bundle(t,expected.artifact.operationId,current=>{if(!sameArtifact(current.artifact,expected.artifact)||!same(current.job,expected.job))throw error('WRITE_CONFLICT','Clone protection changed before ready publication');check?.();t.tx.objectStore('jobs').put(job);t.done({published:true});}));}
 return Object.freeze({read,stage,publish});
}
