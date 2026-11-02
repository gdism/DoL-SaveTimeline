// Actual gap-free fork capture, separate old/new durable paths and process restart.
module.exports=async function exerciseTimelineFork(phase,previous){
 const api=window.AutoBackup2Rewind,sc=window.SugarCube,name='AutoBackup2.Timeline',ensure=(v,m)=>{if(!v)throw Error(m);},text=JSON._real_stringify.bind(JSON),parse=JSON._real_parse.bind(JSON),pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 if(!api)return {status:'passed',restartRequired:false,rewindAbsent:true};
 const mark=stage=>{window.__ab2EntryRestoreProgress={stage,at:performance.now()};};mark(phase+'-fork');
 const hash=async wire=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(wire))),n=>n.toString(16).padStart(2,'0')).join('');
 async function raw(dbName,table,key){const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(dbName);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});try{return await new Promise((resolve,reject)=>{const tx=db.transaction([table],'readonly'),s=tx.objectStore(table);let result;const r=key===null?s.getAll():s.get(key);r.onsuccess=()=>result=r.result;tx.oncomplete=()=>resolve(result);tx.onabort=()=>reject(tx.error);});}finally{db.close();}}
 async function settled(handle,problem){for(let i=0;i<5000;i++){const r=api.inspectTimelineRecording(handle);ensure(r.ok,'Recording handle invalid');if(!r.value.inFlight&&(problem?r.value.problem:!r.value.pending))return r.value;await pause(10);}throw Error('Finite fork queue did not settle');}
 if(phase==='resume'){
  ensure(window.__ab2ForkCacheProbe===undefined,'Old document survived process restart');const get=IDBObjectStore.prototype.get,index=IDBIndex.prototype.get,payloadReads=[],indexReads=[];let target;
  try{IDBObjectStore.prototype.get=function(key){if(this.transaction.db.name===name&&this.name==='payloads')payloadReads.push(key);return get.call(this,key);};IDBIndex.prototype.get=function(key){if(this.objectStore.transaction.db.name===name&&this.name==='byBranchSeq')indexReads.push([...key]);return index.call(this,key);};target=await api.readTimelineNode(previous.newTargetNodeId);}finally{IDBObjectStore.prototype.get=get;IDBIndex.prototype.get=index;}
  ensure(target.ok&&target.value.resultSha256===previous.newTargetSha256&&await hash(target.value.wire)===previous.newTargetSha256&&target.value.node.branchId===previous.newBranchId,'Cold fork target reconstruction failed');
  ensure(text(payloadReads)===text(target.value.trace.map(r=>r.nodeId))&&target.value.bodyReads===5&&indexReads.length===4,'Cold fork target did not read anchor/old parent/new deltas');
  ensure(target.value.trace.some(r=>r.nodeId===previous.forkNodeId)&&target.value.trace[0].kind==='anchor'&&target.value.node.kind==='delta','Cold fork ancestry differs');
  const old=await api.readTimelineNode(previous.oldFutureNodeId),oldBranch=await raw(name,'branches',previous.oldBranchId),newBranch=await raw(name,'branches',previous.newBranchId),replayWindow=await api.readTimelineReplayWindow(previous.newTargetNodeId);
  ensure(old.ok&&old.value.resultSha256===previous.oldFutureSha256&&oldBranch.headNodeId===previous.oldFutureNodeId&&newBranch.forkNodeId===previous.forkNodeId&&newBranch.parentBranchId===previous.oldBranchId&&newBranch.headSeq===8&&replayWindow.ok,'Cold old future/new fork/window unavailable');
  const headers=await raw(name,'nodes',null),anchors=new Set(headers.filter(r=>r.kind==='anchor').map(r=>r.nodeId));for(const p of await raw(name,'payloads',null))if(anchors.has(p.nodeId))ensure(await hash(p.wire)!==previous.newTargetSha256,'Fork target hidden as full anchor');
  for(const c of await raw(name,'replayContexts',null)){const n=parse(c.wire).native;for(const wire of [...n.prefixFrames,...n.futureFrames])ensure(await hash(wire)!==previous.newTargetSha256,'Fork target hidden in context frame');}
  for(const db of await indexedDB.databases())if(['AutoBackup2.BackupRecovery','AutoBackup2.RewindRecovery'].includes(db.name))for(const c of await raw(db.name,'copies',null))for(const wire of parse(c.wire).native.frames)ensure(await hash(wire)!==previous.newTargetSha256,'Fork target exists in a protection full-frame shortcut');
  ensure((await api.initializeTimelineSource(previous.writer)).code==='OPERATION_INVALID'&&api.retryTimelineRecording(previous.recording).code==='OPERATION_INVALID','Cold process adopted copied writer/recording IDs');
  return {status:'passed',oldFutureReconstructed:true,newPathReconstructed:true,nativeWindowReconstructed:true,actualPayloadReads:payloadReads,actualIndexReads:indexReads,trace:target.value.trace,
   bodyReads:target.value.bodyReads,oldBranchHeadPreserved:true,noCompleteTargetInAnchorsContextsOrProtectionCopies:true,oldCapabilitiesNotAdopted:true,identity:'observed-source-unbound'};
 }
 const S=sc.State,E=sc.Engine,cap=()=>{const r=api.captureSessionSnapshot();ensure(r.ok,'Complete native capture failed');return r.value.wire;};
 E.play('Start2');for(let i=0;i<4;i++)E.play('Orphanage Intro');S.goTo(3);E.show();for(let i=0;i<100&&!S.variables.weatherObj?.starSeed;i++)await pause(20);
 ensure(S.variables.weatherObj?.starSeed&&!document.querySelector('#passages .error'),'Fork fixture not healthy');
 const source=api.createTimelineSource({captureReplayContext:true});ensure(source.ok,'Old source unavailable');const writer=source.value.writer,captures=[source.value.initialCapture],controls=[cap()];let count=0;
 window.jQuery(document).on(':historyupdate.ab2ForkControl',()=>{count++;const c=api.captureTimelineMoment(writer,{anchor:count===7});ensure(c.ok,'Old source capture failed');captures.push(c.value);controls.push(cap());});
 try{for(let i=0;i<13;i++)E.play(S.passage);}finally{window.jQuery(document).off('.ab2ForkControl');}
 await api.initializeTimelineSource(writer);for(const c of captures)ensure((await api.appendTimelineCapture(writer,c.capture)).ok,'Old source publication failed');await api.closeTimelineWriter(writer);
 const forkNodeId=captures[8].nodeId,oldFutureNodeId=captures[13].nodeId,oldFuture=await api.readTimelineNode(oldFutureNodeId),oldBranch=await raw(name,'branches',source.value.branchId),original=cap();
 const native=api.decodeSessionSnapshot(controls[8]);ensure(native.ok,'Independent old target control invalid');S.unmarshalForSave(native.value.nativeState);E.show();const expectedResultSha=await hash(cap());
 const full=await api.prepareSessionRestore(original);ensure(full.ok&&(await api.applySessionRestore(full.value.operationId)).ok&&cap()===original,'Protected control reset failed');
 // Refuse destructive restore while a current-source root remains unverified.
 mark('pending-old-source-gate');const put=IDBObjectStore.prototype.put;let rootAborted=false,root;
 try{IDBObjectStore.prototype.put=function(v,...args){const r=put.call(this,v,...args);if(this.transaction.db.name===name&&this.name==='jobs'&&v.phase==='verified'&&!rootAborted){rootAborted=true;this.transaction.abort();}return r;};root=api.startTimelineRecording();ensure(root.ok,'Current producer start failed');await settled(root.value.recording,true);}finally{IDBObjectStore.prototype.put=put;}
 const blocked=await api.prepareTimelineRestore(forkNodeId);ensure(blocked.ok,'Gate source protection failed');const beforeGate=cap(),refused=await api.applyTimelineRestore(blocked.value.operationId);ensure(refused.code==='TIMELINE_PENDING'&&!refused.details.applicationAttempted&&cap()===beforeGate,'Pending old capture was discarded by restoration');
 api.retryTimelineRecording(root.value.recording);await settled(root.value.recording,false);api.cancelTimelineRecording(root.value.recording);
 mark('fork-prepare');const prepared=await api.prepareTimelineRestore(forkNodeId);ensure(prepared.ok,'Fork restore preparation failed');const digest=crypto.subtle.digest;let rendered=false,injected=false,initAborted=false,newBranchId=null;
 window.jQuery(document).on(':passageend.ab2ForkGap',()=>{if(api.inspectCoordination().value.activeMutation?.operationId===prepared.value.operationId)rendered=true;});
 let result;
 try{
  crypto.subtle.digest=function(...args){if(rendered&&!injected&&!api.inspectCoordination().value.activeMutation){injected=true;S.variables.ab2ForkRoute='new-route';for(let i=0;i<8;i++)E.play(S.passage);}return digest.apply(this,args);};
  IDBObjectStore.prototype.put=function(v,...args){const r=put.call(this,v,...args);if(this.transaction.db.name===name&&this.name==='branches'&&v.forkNodeId===forkNodeId&&v.headSeq===0&&!initAborted){newBranchId=v.branchId;initAborted=true;this.transaction.abort();}return r;};
  result=await api.applyTimelineRestore(prepared.value.operationId);
 }finally{crypto.subtle.digest=digest;IDBObjectStore.prototype.put=put;window.jQuery(document).off('.ab2ForkGap');}
 ensure(result.ok&&result.value.stateApplied&&result.value.receiptVerified&&result.value.resultSha256===expectedResultSha&&injected&&initAborted&&!result.value.branchCreated&&result.value.recordingCaptureReady,'Fork gap/init failure facts incorrect '+text(result));
 const recording=result.value.recording,queued=api.inspectTimelineRecording(recording);ensure(queued.ok&&queued.value.captured===8&&queued.value.pending===8&&queued.value.verified===0&&queued.value.capturing,'Steps between apply and receipt were lost');
 ensure(await raw(name,'branches',newBranchId)===undefined,'Fork init abort left a partial branch');const newIds=queued.value.pendingNodes.map(r=>r.nodeId);let expectedWire=(await api.readPendingTimelineCapture(recording,newIds[2])).value.wire;const expectedSha=await hash(expectedWire);expectedWire=null;
 mark('fork-explicit-retry');ensure(api.retryTimelineRecording(recording).ok,'Original fork queue retry failed');const final=await settled(recording,false);ensure(final.verified===8&&!final.pending,'New branch queue did not verify every step');
 const newBranch=await raw(name,'branches',final.branchId);ensure(newBranch.parentBranchId===source.value.branchId&&newBranch.forkNodeId===forkNodeId&&newBranch.headSeq===8&&text(await raw(name,'branches',source.value.branchId))===text(oldBranch),'Fork rewrote old future/parent');
 for(const id of newIds)ensure((await api.readTimelineNode(id)).ok,'A new intermediate step not reconstructible');
 const newTarget=await api.readTimelineNode(newIds[2]),oldAgain=await api.readTimelineNode(oldFutureNodeId);ensure(newTarget.ok&&newTarget.value.resultSha256===expectedSha&&oldAgain.ok&&oldAgain.value.resultSha256===oldFuture.value.resultSha256,'Old/new paths not independently reconstructible');
 const current=parse(cap());for(const wire of current.native.frames)ensure(await hash(wire)!==expectedSha,'Selected new target still in native window');
 window.__ab2ForkCacheProbe=true;const summary={status:'passed',restartRequired:true,oldBranchId:source.value.branchId,oldFutureNodeId,oldFutureSha256:oldFuture.value.resultSha256,forkNodeId,newBranchId:final.branchId,
  newTargetNodeId:newIds[2],newTargetSha256:expectedSha,recording,writer,oldFuturePreserved:true,newStepsCapturedBeforeReceipt:8,newStepsVerified:8,pendingOldSourceRefused:true,forkInitAtomicAbort:true,sameForkRetry:true,
  postRenderResultEqual:true,scope:'Minimum protected delta restore/fork flow; not default startup, native back, arbitrary source transitions or complete E09'};
 api.cancelTimelineRecording(recording);api.dispose();return summary;
};
