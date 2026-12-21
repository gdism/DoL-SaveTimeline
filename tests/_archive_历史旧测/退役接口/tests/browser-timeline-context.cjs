// Actual known-v1 migration and root replay-context atomicity, owned test DB only.
module.exports=async function exerciseTimelineContext(phase,previous){
 const api=window.AutoBackup2Rewind,sc=window.SugarCube,name='AutoBackup2.Timeline',ensure=(v,m)=>{if(!v)throw Error(m);},text=JSON._real_stringify.bind(JSON);
 const hash=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(typeof v==='string'?v:text(v)))),n=>n.toString(16).padStart(2,'0')).join('');
 const tables=['profiles','branches','writers','nodes','payloads','jobs'];
 async function raw(table,key,update){const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(name);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
  try{return await new Promise((resolve,reject)=>{const tx=db.transaction([table],update?'readwrite':'readonly'),store=tx.objectStore(table);let result;tx.oncomplete=()=>resolve(result);tx.onabort=()=>reject(tx.error||Error('Owned context fixture tx aborted'));const r=key===null?store.getAll():store.get(key);r.onsuccess=()=>{result=r.result;if(update)update(result,store);};});}finally{db.close();}}
 if(!api)return {status:'passed',rewindAbsent:true,reloadRequired:false};
 if(phase==='resume'){
  const get=IDBObjectStore.prototype.get,reads=[];let result;
  try{IDBObjectStore.prototype.get=function(key){if(this.transaction.db.name===name&&this.name==='replayContexts')reads.push(key);return get.call(this,key);};result=await api.readTimelineReplayContext(previous.rootNodeId);}finally{IDBObjectStore.prototype.get=get;}
  ensure(result.ok&&result.value.verified&&result.value.payloadSha256===previous.contextSha256&&await hash(result.value.wire)===previous.contextSha256&&reads.length===1&&reads[0]===previous.rootNodeId,'Reload did not read/verify persistent context');
  ensure((await api.readTimelineNode(previous.legacyRootId)).ok&&(await api.readTimelineReplayContext(previous.legacyRootId)).code==='REPLAY_CONTEXT_UNAVAILABLE','Legacy root was changed or context invented after reload');
  return {status:'passed',actualPersistentContextReads:reads,contextSha256:result.value.payloadSha256,legacyStillReadable:true,legacyContextNotInvented:true};
 }
 ensure(!(await indexedDB.databases()).some(d=>d.name===name),'Timeline opened before explicit use');
 sc.Engine.play('Start2');for(let i=0;i<4;i++)sc.Engine.play('Orphanage Intro');sc.State.goTo(3);sc.Engine.show();
 for(let i=0;i<100&&!sc.State.variables.weatherObj?.starSeed;i++)await new Promise(resolve=>setTimeout(resolve,20));
 ensure(sc.State.variables.weatherObj?.starSeed&&!document.querySelector('#passages .error'),'Native context fixture not healthy');
 const wire=api.captureMoment().value.wire,source=api.inspectCoordination().value.source,profileId=crypto.randomUUID(),branchId=crypto.randomUUID(),writerId=crypto.randomUUID(),nodeId=crypto.randomUUID(),ownerId=crypto.randomUUID(),createdAt=new Date().toISOString(),resultSha256=await hash(wire),seal=async body=>Object.assign(body,{recordSha256:await hash(body)});
 const profile=await seal({schemaVersion:1,profileId,identity:'observed-source-unbound',createdAt,source:{...source}}),writer=await seal({schemaVersion:1,writerId,profileId,branchId,ownerId,leaseSha256:await hash('owned-unclaimable-v1-test-grant'),source:{...source},epoch:1,status:'active',revision:1,createdAt});
 const node=await seal({schemaVersion:1,nodeId,profileId,branchId,writerId,parentNodeId:null,seq:1,kind:'anchor',anchorNodeId:nodeId,depth:0,baseResultSha256:null,resultSha256,payloadFormat:'ab2-typed-moment-v1',payloadSha256:resultSha256,payloadBytes:new TextEncoder().encode(wire).length,capturedAt:createdAt,source:{...source},capture:{momentId:crypto.randomUUID(),parentMomentId:null,ordinal:0,origin:'observed-native-entry'}});
 const branch=await seal({schemaVersion:1,branchId,profileId,parentBranchId:null,forkNodeId:null,writerId,status:'open',revision:2,headRevision:1,headNodeId:nodeId,headSeq:1,headResultSha256:resultSha256,pendingNodeId:null,createdAt}),payload={nodeId,wire,payloadSha256:resultSha256,payloadBytes:node.payloadBytes};
 const job=await seal({schemaVersion:1,nodeId,nodeRecordSha256:node.recordSha256,payloadSha256:resultSha256,resultSha256,phase:'verified',revision:2,createdAt,verifiedAt:createdAt}),seed={profiles:profile,branches:branch,writers:writer,nodes:node,payloads:payload,jobs:job};
 const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(name,1);r.onupgradeneeded=()=>{for(const t of tables){const s=r.result.createObjectStore(t,{keyPath:t==='profiles'?'profileId':t==='branches'?'branchId':t==='writers'?'writerId':'nodeId'});if(t==='nodes')s.createIndex('byBranchSeq',['branchId','seq'],{unique:true});}};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
 await new Promise((resolve,reject)=>{const tx=db.transaction(tables,'readwrite');for(const t of tables)tx.objectStore(t).put(seed[t]);tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});db.close();
 const migrated=await api.readTimelineNode(nodeId);ensure(migrated.ok&&migrated.value.wire===wire,'Known v1 root not readable after upgrade');
 for(const t of tables)ensure(text(await raw(t,null))===text([seed[t]]),'Migration changed old '+t);
 ensure((await raw('replayContexts',null)).length===0&&(await api.readTimelineReplayContext(nodeId)).code==='REPLAY_CONTEXT_UNAVAILABLE','Migration invented legacy context');
 const before=api.captureSessionSnapshot().value.wire,created=api.createTimelineSource({captureReplayContext:true});ensure(created.ok&&created.value.replayContextPreparation.ok,'Root context preparation failed');const a=created.value;await api.initializeTimelineSource(a.writer);
 const put=IDBObjectStore.prototype.put;let aborted=false;
 try{IDBObjectStore.prototype.put=function(value,...args){const r=put.call(this,value,...args);if(this.transaction.db.name===name&&this.name==='replayContexts'&&!aborted){aborted=true;this.transaction.abort();}return r;};const failed=await api.appendTimelineCapture(a.writer,a.initialCapture.capture);ensure(aborted&&!failed.ok&&!failed.details.committed,'Atomic context abort claimed committed root');}
 finally{IDBObjectStore.prototype.put=put;}
 for(const t of ['nodes','payloads','jobs'])ensure(await raw(t,a.initialCapture.nodeId)===undefined,'Atomic abort left partial '+t);ensure(await raw('replayContexts',a.initialCapture.nodeId)===undefined,'Atomic abort left context');
 ensure((await api.appendTimelineCapture(a.writer,a.initialCapture.capture)).value.replayContextVerified,'Original root did not retry with verified context');
 const original=await raw('replayContexts',a.initialCapture.nodeId),good=await api.readTimelineReplayContext(a.initialCapture.nodeId);ensure(good.ok&&good.value.context.prefixFrames.length===3&&good.value.context.futureFrames.length===1,'Persisted typed native context wrong');
 await raw('replayContexts',a.initialCapture.nodeId,(v,s)=>s.put({...v,wire:v.wire+' '}));ensure((await api.readTimelineReplayContext(a.initialCapture.nodeId)).code==='HASH_MISMATCH'&&(await api.readTimelineNode(a.initialCapture.nodeId)).ok,'Bad context hid valid independent moment');await raw('replayContexts',a.initialCapture.nodeId,(v,s)=>s.put(original));
 const c=api.createTimelineSource({captureReplayContext:true}).value;await api.initializeTimelineSource(c.writer);const transaction=IDBDatabase.prototype.transaction;let staged=null,drifted=false;
 try{
  IDBObjectStore.prototype.put=function(value,...args){if(this.transaction.db.name===name&&this.name==='replayContexts'&&value.rootNodeId===c.initialCapture.nodeId)staged=value;return put.call(this,value,...args);};
  IDBDatabase.prototype.transaction=function(stores,mode,...args){if(this.name===name&&mode==='readwrite'&&staged&&!drifted){drifted=true;const tx=transaction.call(this,['replayContexts'],'readwrite');put.call(tx.objectStore('replayContexts'),{...staged,wire:staged.wire+' '});}return transaction.call(this,stores,mode,...args);};
  const failed=await api.appendTimelineCapture(c.writer,c.initialCapture.capture);ensure(drifted&&!failed.ok&&failed.details.committed&&!failed.details.publicationCommitted,'Context drift was overwritten or published');
 }finally{IDBObjectStore.prototype.put=put;IDBDatabase.prototype.transaction=transaction;}
 ensure((await api.inspectTimelineNode(c.initialCapture.nodeId)).value.job.phase==='committed-unverified','Drift lost staged facts');await raw('replayContexts',c.initialCapture.nodeId,(v,s)=>s.put(staged));ensure((await api.appendTimelineCapture(c.writer,c.initialCapture.capture)).ok,'Same root/context did not explicitly retry after original fixture restoration');
 const get=IDBObjectStore.prototype.get;let contextReads=0;try{IDBObjectStore.prototype.get=function(key){if(this.transaction.db.name===name&&this.name==='replayContexts')contextReads++;return get.call(this,key);};await api.inspectTimelineNode(a.initialCapture.nodeId);}finally{IDBObjectStore.prototype.get=get;}
 ensure(contextReads===0&&api.captureSessionSnapshot().value.wire===before,'Metadata read body or IO changed game');
 return {status:'passed',reloadRequired:true,legacyRootId:nodeId,rootNodeId:a.initialCapture.nodeId,contextSha256:good.value.payloadSha256,
  knownV1NonemptyMigrationPreserved:true,rootAndContextAtomicAbort:true,contextReadbackVerified:true,contextDriftBeforePublishRejected:true,sameRequestRetry:true,
  missingLegacyContextExplicit:true,badContextDoesNotHideMoment:true,metadataDoesNotReadContext:true,nativeStateUnchanged:true,rootStartContextMs:created.value.replayContextPreparation.captureMs};
};
