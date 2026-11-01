// Finite real native-step producer/IDB experiment; no production budget inferred.
module.exports=async function exerciseTimelineRecorder(){
 const sc=window.SugarCube,api=window.AutoBackup2Rewind,name='AutoBackup2.Timeline',ensure=(v,m)=>{if(!v)throw Error(m);},text=JSON._real_stringify.bind(JSON),pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 if(!api){ensure(!window.AutoBackup2Backup.startTimelineRecording&&!(await indexedDB.databases()).some(db=>db.name===name),'Backup-only enabled automatic rewind');return {status:'passed',rewindAbsent:true};}
 ensure(!(await indexedDB.databases()).some(db=>db.name===name),'Explicit producer ran automatically at startup');
 sc.Engine.play('Start2');for(let i=0;i<4;i++)sc.Engine.play('Orphanage Intro');sc.State.goTo(3);sc.Engine.show();
 for(let i=0;i<100&&!sc.State.variables.weatherObj?.starSeed;i++)await pause(20);
 ensure(sc.State.variables.weatherObj?.starSeed&&sc.Engine.isIdle()&&!document.querySelector('#passages .error'),'Unhealthy native fixture');
 const cap=()=>{const r=api.captureSessionSnapshot();ensure(r.ok,'Complete capture failed');return r.value.wire;},target=cap(),originalPut=IDBObjectStore.prototype.put;
 const inspect=h=>{const r=api.inspectTimelineRecording(h);ensure(r.ok,'Recording inspect failed '+text(r));return r.value;};
 const samples=[],playMs=[],responseDelays=[];let monitor=true,last=performance.now(),phase='native-burst',lastPhase=phase;
 function heartbeat(){if(!monitor)return;const n=performance.now();responseDelays.push({fromPhase:lastPhase,toPhase:phase,delayMs:n-last});last=n;lastPhase=phase;setTimeout(heartbeat,20);}setTimeout(heartbeat,20);
 async function settle(h,problem){const end=performance.now()+90000;while(performance.now()<end){const s=inspect(h);samples.push({phase:phase,at:performance.now(),captured:s.captured,pending:s.pending,verified:s.verified,bytes:s.pendingTargetUtf16Bytes,age:s.oldestPendingAgeMs,heap:performance.memory?.usedJSHeapSize??null});
  if(s.inFlight)ensure(s.inFlightDurableOutcomeUnconfirmed&&!s.committedUnverifiedComplete,'In-flight storage was reported as fully known');if(!s.inFlight&&(problem?s.problem:!s.pending)){ensure(problem||!s.problem,'Queue stopped '+text(s.problem));return s;}if(!s.inFlight&&s.problem&&!problem)throw Error('Unexpected queue failure '+text(s.problem));await pause(20);}throw Error('Finite producer experiment timed out');}
 try{
  const a=api.startTimelineRecording();ensure(a.ok,'Explicit recording start failed '+text(a));const h=a.value.recording,refs=[api.captureMoment().value.wire];
  window.jQuery(document).on(':historyupdate.ab2ProducerReference',()=>{const r=api.captureMoment();ensure(r.ok,'Independent reference capture failed');refs.push(r.value.wire);});
  try{for(let i=0;i<12;i++){const t=performance.now();sc.Engine.play(sc.State.passage);playMs.push(performance.now()-t);}}
  finally{window.jQuery(document).off('.ab2ProducerReference');}
  const initial=inspect(h),nodes=initial.pendingNodes;ensure(initial.captured===13&&initial.pending===13&&initial.verified===0&&refs.length===13,'Fast native steps missed before first async write '+text(initial));
  ensure(!api.inspectTimelineRecording({...h}).ok,'Forged recording accepted');
  for(let i=0;i<nodes.length;i++){const pending=await api.readPendingTimelineCapture(h,nodes[i].nodeId);if(pending.ok)ensure(pending.value.wire===refs[i],'Queued independent step differs from immediate native control');}
  phase='realtime-drain';const drained=await settle(h);phase='independent-readback';ensure(drained.captured===13&&drained.verified===13&&drained.pendingTargetUtf16Bytes===0&&sc.State.history.length===5,'Every intermediate did not persist');
  for(let i=0;i<nodes.length;i++){const r=await api.readTimelineNode(nodes[i].nodeId);ensure(r.ok&&r.value.wire===refs[i],'Persistent intermediate differs '+i);}
  ensure((await api.inspectTimelineNode(nodes[2].nodeId)).value.node.kind==='delta','Producer used only full snapshots');
  api.cancelTimelineRecording(h);const count=inspect(h).captured;sc.Engine.play(sc.State.passage);ensure(inspect(h).captured===count,'Cancelled producer kept recording');
  phase='publication-fault-and-retry';let aborted=false,b;
  try{
   IDBObjectStore.prototype.put=function(value,...args){const r=originalPut.call(this,value,...args);if(this.transaction.db.name===name&&this.name==='jobs'&&value.phase==='verified'&&!aborted){aborted=true;this.transaction.abort();}return r;};
   b=api.startTimelineRecording();ensure(b.ok,'Second producer failed');const failed=await settle(b.value.recording,true);ensure(aborted&&failed.committedUnverified===1&&failed.verified===0&&failed.capturing&&!failed.processing,'Failed publication claimed ready or stopped capture');
   for(let i=0;i<7;i++)sc.Engine.play(sc.State.passage);ensure(inspect(b.value.recording).pending===8,'Storage failure lost later captured steps');
  }finally{IDBObjectStore.prototype.put=originalPut;}
  const retry=api.retryTimelineRecording(b.value.recording);ensure(retry.ok,'Explicit original queue retry refused');const retried=await settle(b.value.recording);ensure(retried.captured===8&&retried.verified===8,'Retried original queue not complete');api.cancelTimelineRecording(b.value.recording);
  phase='cancel-and-explicit-drain';let c,cancelled=false;
  try{
   IDBObjectStore.prototype.put=function(value,...args){const r=originalPut.call(this,value,...args);if(this.transaction.db.name===name&&this.name==='payloads'&&!cancelled){cancelled=true;this.transaction.addEventListener('complete',()=>api.cancelTimelineRecording(c.value.recording),{once:true});}return r;};
   c=api.startTimelineRecording();ensure(c.ok,'Cancellation source failed');const stopped=await settle(c.value.recording,true);ensure(cancelled&&!stopped.capturing&&stopped.committedUnverified===1,'Post-stage cancellation lost committed facts');
   const frozen=await api.readPendingTimelineCapture(c.value.recording,stopped.pendingNodes[0].nodeId);ensure(frozen.ok&&!frozen.value.verified,'Cancelled capture lost independent body');
  }finally{IDBObjectStore.prototype.put=originalPut;}
  api.retryTimelineRecording(c.value.recording);const cancelledDrained=await settle(c.value.recording);ensure(!cancelledDrained.capturing&&cancelledDrained.verified===1,'Explicit drain silently resumed capture');api.cancelTimelineRecording(c.value.recording);
  phase='full-session-protection-and-restore';const d=api.startTimelineRecording();ensure(d.ok,'Restore boundary source failed');await settle(d.value.recording);const prepared=await api.prepareSessionRestore(target);ensure(prepared.ok,'Real full restore preparation failed '+text(prepared));
  let activeSeen=0;window.jQuery(document).on(':historyupdate.ab2ProducerMutation :passageinit.ab2ProducerMutation :passageend.ab2ProducerMutation',()=>{if(api.inspectCoordination().value.activeMutation)activeSeen++;});
  let applied;try{applied=await api.applySessionRestore(prepared.value.operationId);}finally{window.jQuery(document).off('.ab2ProducerMutation');}
  const after=inspect(d.value.recording);ensure(applied.ok&&applied.value.receiptVerified&&cap()===target&&activeSeen>0&&after.captured===1&&!after.capturing&&after.problem.code==='PROTECTED_MUTATION','Protected restoration events entered recording '+text({applied,after,activeSeen}));api.cancelTimelineRecording(d.value.recording);
  phase='full-session-compensation';const e=api.startTimelineRecording();ensure(e.ok,'Compensation boundary source failed');await settle(e.value.recording);const before=cap(),prepare=await api.prepareSessionRestore(target);ensure(prepare.ok,'Compensation preparation failed');let thrown=false,compensated;
  window.jQuery(document).on(':passageinit.ab2ProducerFailure',()=>{if(!thrown){thrown=true;throw Error('Owned recorder boundary application failure');}});
  try{compensated=await api.applySessionRestore(prepare.value.operationId);}finally{window.jQuery(document).off('.ab2ProducerFailure');}
  const afterCompensation=inspect(e.value.recording);ensure(compensated.code==='APPLICATION_FAILED'&&compensated.details.compensationVerified&&compensated.details.receiptVerified&&cap()===before&&afterCompensation.captured===1&&!afterCompensation.capturing,'Compensation entered recording or lost protection');api.cancelTimelineRecording(e.value.recording);
  ensure(!api.inspectCoordination().value.activeMutation&&!document.querySelector('#passages .error'),'Mutation boundary leaked');
  return {status:'passed',automaticSteps:13,allIntermediateBodiesEqual:true,nativeHistoryCount:sc.State.history.length,sourceUnbound:true,defaultStartup:false,
   fastAdvanceBeforeInitialization:true,realPublicationAbortPreserved:true,explicitRetryVerified:retried.verified,cancelledCommittedUnverifiedPreserved:true,cancelledDrainDoesNotResumeCapture:true,
   protectedRestoreEventsExcluded:true,compensationEventsExcluded:true,protectedMutationEventsObserved:activeSeen,playMs,responseIntervals:responseDelays,samples,
   captureMs:drained.captureMs,commitMs:drained.commitMs,peakPending:drained.peakPending,peakPendingTargetUtf16Bytes:drained.peakPendingTargetUtf16Bytes,
   scope:'Finite explicit-start realtime producer; no parallel historical extraction, default startup, fork or performance acceptance'};
 }finally{monitor=false;IDBObjectStore.prototype.put=originalPut;window.jQuery(document).off('.ab2ProducerReference').off('.ab2ProducerMutation').off('.ab2ProducerFailure');}
};
