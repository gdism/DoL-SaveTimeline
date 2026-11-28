// Append-once sidecar storage. Normal backup records and the live timeline are never rewritten.
function createTimelineAttachmentStore(host){
 const name='AutoBackup2.TimelineAttachments',problem=(code,reason)=>Object.assign(Error(reason),{code});
 function open(creating){return new Promise((resolve,reject)=>{if(!host.indexedDB)return reject(problem('ENGINE_UNSUPPORTED','Attachment IndexedDB unavailable'));let q;try{q=host.indexedDB.open(name,1);}catch(e){reject(e);return;}let blocked=false;q.onblocked=()=>{blocked=true;reject(problem('WRITE_CONFLICT','Attachment database open blocked'));};q.onupgradeneeded=e=>{try{if(blocked){q.transaction.abort();return;}if(e.oldVersion!==0)throw problem('SCHEMA_UNSUPPORTED','Unknown attachment database version');if(!creating)throw problem('ATTACHMENT_UNAVAILABLE','No attachment database exists');q.result.createObjectStore('attachments',{keyPath:'backupId'});}catch(error){q.transaction.abort();reject(error);}};q.onerror=()=>reject(q.error);q.onsuccess=()=>{const db=q.result;db.onversionchange=()=>db.close();if(blocked){db.close();return;}if(db.objectStoreNames.length!==1||!db.objectStoreNames.contains('attachments')){db.close();reject(problem('SCHEMA_UNSUPPORTED','Unknown attachment table layout'));return;}resolve(db);};});}
 async function transaction(mode,signal,action){return mode==='readwrite'?withNormalLibraryAccess(host,'shared',signal,action.check,()=>transactionUnlocked(mode,signal,action)):transactionUnlocked(mode,signal,action);}
 async function transactionUnlocked(mode,signal,action){if(signal?.aborted)throw problem('CANCELLED','Attachment IO cancelled');const db=await open(mode==='readwrite');return new Promise((resolve,reject)=>{let tx,value,explicit;try{tx=db.transaction('attachments',mode);const s=tx.objectStore('attachments');if(s.keyPath!=='backupId'||s.autoIncrement||s.indexNames.length)throw problem('SCHEMA_UNSUPPORTED','Unknown attachment key/index layout');}catch(e){try{tx?.abort();}catch(_){}db.close();reject(e);return;}const finish=()=>{signal?.removeEventListener('abort',abort);db.close();},abort=()=>{explicit=problem('CANCELLED','Attachment IO cancelled');try{tx.abort();}catch(_){}};tx.oncomplete=()=>{finish();resolve(value);};tx.onabort=()=>{finish();reject(explicit||tx.error||problem('WRITE_FAILED','Attachment transaction aborted'));};tx.onerror=()=>{};signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted){abort();return;}if(action.execute){const then=(q,f)=>{q.onsuccess=()=>{try{action.check?.();f(q.result);}catch(e){explicit=e;try{tx.abort();}catch(_){finish();reject(e);}}};};try{action.check?.();action.execute({tx,then,done:v=>value=v});}catch(e){explicit=e;try{tx.abort();}catch(_){finish();reject(e);}}return;}const q=tx.objectStore('attachments').get(action.backupId);q.onsuccess=()=>{try{action.check?.();const current=q.result;if(mode==='readonly'){value=current;return;}if(current){if(current.wire!==action.record.wire)throw problem('ATTACHMENT_IMMUTABLE','Existing frozen attachment cannot be replaced');value={record:current,existing:true};return;}tx.objectStore('attachments').add(action.record);value={record:action.record,existing:false};}catch(e){explicit=e;try{tx.abort();}catch(_){finish();reject(e);}}};});}
 function removalTransaction(plan,mode,signal,check,charge){
  const receiptKey='clone-side-removal:'+plan.receipt.removalId,receiptRow={backupId:receiptKey,format:'ab2-normal-pair-side-removal-row-v1',receipt:plan.receipt},same=(a,b)=>(host.JSON._real_stringify||host.JSON.stringify)(a)===(host.JSON._real_stringify||host.JSON.stringify)(b);
  return transactionUnlocked(mode,signal,{check,execute:t=>{const table=t.tx.objectStore('attachments');t.then(table.get(receiptKey),prior=>{
   charge?.(prior??null);if(prior&&!same(prior,receiptRow))throw problem('REMOVAL_RECEIPT_INVALID','Attachment removal receipt differs');let n=0;const rows=[];
   function next(){
    check();if(n===plan.rows.length){
     if(prior){t.done({atomic:true,alreadyRemoved:true,rowsRemovedThisAttempt:0,receipt:prior.receipt});return;}
     if(mode==='readonly'){t.done({atomic:false,alreadyRemoved:false,rowsMatched:true});return;}
     for(const row of rows)table.delete(row.backupId);table.add(receiptRow);t.done({atomic:true,alreadyRemoved:false,rowsRemovedThisAttempt:rows.length,receipt:plan.receipt});return;
    }
    const expected=plan.rows[n++];t.then(table.get(expected.backupId),actual=>{charge?.(actual??null);if(prior){if(actual!==undefined)throw problem('TARGET_CHANGED','Old receipt cannot remove a sidecar reintroduced later');}else{if(!same(actual,expected))throw problem('TARGET_CHANGED','Protected immutable sidecar changed or disappeared');rows.push(actual);}next();});
   }next();
  });}});
 }
 async function removeExact(plan,budget,signal,check,beforeRemove,verifyOnly,charge){
  if(!plan||!Array.isArray(plan.rows)||!plan.rows.length||plan.rows.length>budget.maxRecords||new Set(plan.rows.map(r=>r.backupId)).size!==plan.rows.length||typeof beforeRemove!=='function'||!plan.receipt||typeof plan.receipt.removalId!=='string'||!/^[0-9a-f]{64}$/.test(plan.receipt.removalId))throw problem('REQUEST_INVALID','Exact protected sidecar batch and normal preflight required');
  return withNormalLibraryAccess(host,'exclusive',signal,check,async()=>{
   const observed=await removalTransaction(plan,'readonly',signal,check,charge);check();if(observed.alreadyRemoved)return observed;
   if(verifyOnly)throw problem('REMOVAL_RECEIPT_MISSING','Own atomic attachment removal receipt required');
   await beforeRemove();check();return removalTransaction(plan,'readwrite',signal,check,charge);
  },true);
 }
 return Object.freeze({read:(backupId,signal)=>transaction('readonly',signal,{backupId}),insert:(record,signal,check)=>transaction('readwrite',signal,{backupId:record.backupId,record,check}),removeExact,name});
}
