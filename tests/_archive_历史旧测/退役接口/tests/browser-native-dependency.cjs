module.exports=async function nativeDependency(){
 const api=window.AutoBackup2Rewind,sc=window.SugarCube,ensure=(v,m)=>{if(!v)throw Error(m);},text=JSON._real_stringify.bind(JSON),parse=JSON._real_parse.bind(JSON);
 if(!api)return {status:'passed',rewindAbsent:true};
 const S=sc.State,E=sc.Engine,pause=ms=>new Promise(r=>setTimeout(r,ms)),state=h=>api.inspectTimelineRecording(h).value;
 const mark=stage=>{window.__ab2EntryRestoreProgress={stage,at:performance.now()};};
 const entry=()=>api.captureMoment().value.wire,snapshot=()=>parse(api.captureSessionSnapshot().value.wire).native;
 async function settle(h){for(let i=0;i<5000;i++){const s=state(h);ensure(!s.problem,'Dependent recording failed '+text(s.problem));if(!s.pending&&!s.inFlight)return s;await pause(10);}throw Error('Dependency queue timeout');}
 mark('healthy-native-source');E.play('Start2');for(let i=0;i<4;i++)E.play('Orphanage Intro');S.goTo(3);E.show();for(let i=0;i<100&&!S.variables.weatherObj?.starSeed;i++)await pause(20);ensure(S.variables.weatherObj?.starSeed&&E.isIdle()&&!document.querySelector('#passages .error'),'Unhealthy native input');
 const root=api.startTimelineRecording().value;for(let i=0;i<4;i++)E.play(S.passage);E.backward();E.backward();const expectedRoot=snapshot(),fork=api.forkTimelineRecordingAtCurrentEntry(root.recording);ensure(fork.ok,'Unpublished owned target fork refused');const child=fork.value,h=child.recording,before=state(h);ensure(before.waitingForParent&&before.pending===1&&before.verified===0&&!before.initialized,'Unpublished child reported ready');
 const controls=[entry()],ids=[child.initialNodeId];for(let i=0;i<3;i++){E.play(S.passage);controls.push(entry());}const captured=state(h);ids.push(...captured.pendingNodes.slice(1).map(n=>n.nodeId));
 const put=IDBObjectStore.prototype.put;let aborted=false,childFirstOldVerified=null,failed,waiting,afterWait;
 try{
  IDBObjectStore.prototype.put=function(v,...args){const q=put.call(this,v,...args);if(this.transaction.db.name==='AutoBackup2.Timeline'&&this.name==='jobs'&&v.phase==='verified'){
   if(v.nodeId===child.forkNodeId&&!aborted){aborted=true;this.transaction.abort();}
   if(v.nodeId===child.initialNodeId)childFirstOldVerified=state(root.recording).verified;
  }return q;};
  mark('actual-parent-publication-abort');for(let i=0;i<5000;i++){failed=state(root.recording);if(failed.problem&&!failed.inFlight)break;await pause(10);}waiting=state(h);
  ensure(aborted&&failed.problem&&failed.committedUnverified===1,'Parent publication abort not exercised');ensure(waiting.waitingForParent&&waiting.verified===0&&!waiting.initialized&&waiting.pending===4,'Committed-unverified parent woke child');
  await pause(100);afterWait=state(root.recording);ensure(afterWait.verified===failed.verified&&afterWait.pending===failed.pending&&state(h).verified===0,'Parent was automatically retried');
  IDBObjectStore.prototype.put=put;mark('manual-parent-retry');ensure(api.retryTimelineRecording(root.recording).ok,'Explicit parent retry refused');
  const childDone=await settle(h),oldDone=await settle(root.recording);ensure(childDone.verified===4&&oldDone.verified===5,'Frozen dependency inputs did not drain');
  for(let i=0;i<ids.length;i++){const r=await api.readTimelineNode(ids[i]);ensure(r.ok&&r.value.wire===controls[i],'Dependent native entry changed before commit');}
  const rootWindow=await api.readTimelineReplayWindow(child.initialNodeId);ensure(rootWindow.ok&&text(parse(rootWindow.value.wire).native)===text(expectedRoot),'Unpublished-parent fork window differs');api.sealTimelineRecording(h);
  ensure(E.isIdle()&&!document.querySelector('#passages .error'),'Native continuation broken');return {status:'passed',capturedBeforeDrain:captured.captured,verifiedBeforeDrain:captured.verified,parentPublicationAborted:true,parentCommittedUnverified:failed.committedUnverified,childStayedWaiting:true,parentDidNotAutoRetry:true,manualRetrySameParentNodeId:child.forkNodeId,parentVerified:oldDone.verified,childVerified:childDone.verified,allFrozenEntriesEqual:true,navigationWindowEqual:true,storedDataDeleted:false,defaultStartup:false,automaticSourceSwitching:false};
 }finally{IDBObjectStore.prototype.put=put;}
};
