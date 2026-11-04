module.exports=async function armedController(){
 const api=window.AutoBackup2Rewind,sc=window.SugarCube,ensure=(v,m)=>{if(!v)throw Error(m);};
 if(!api)return {status:'passed',rewindAbsent:true};
 const S=sc.State,E=sc.Engine,$=window.jQuery,pause=ms=>new Promise(r=>setTimeout(r,ms));
 const mark=stage=>{window.__ab2EntryRestoreProgress={stage,at:performance.now()};};
 const entry=()=>{const r=api.captureMoment();ensure(r.ok,'Entry capture failed');return r.value.wire;};
 const startState=h=>{const r=api.inspectTimelineRecordingStart(h);ensure(r.ok,'Native start capability invalid');return r.value;};
 const state=h=>{const r=api.inspectTimelineRecording(h);ensure(r.ok,'Recording capability invalid');return r.value;};
 async function settle(h){for(let i=0;i<5000;i++){const r=state(h);ensure(!r.problem,'Boundary producer failed '+JSON._real_stringify(r.problem));if(!r.inFlight&&!r.pending)return r;await pause(10);}throw Error('Boundary recording did not settle');}
 mark('healthy-native-source');E.play('Start2');for(let i=0;i<4;i++)E.play('Orphanage Intro');S.goTo(3);E.show();
 for(let i=0;i<100&&!S.variables.weatherObj?.starSeed;i++)await pause(20);ensure(S.variables.weatherObj?.starSeed&&E.isIdle()&&!document.querySelector('#passages .error'),'Unhealthy native start fixture');
 let ticket,bypass,waiting;const refs=[];
 $(document).one(':passageinit.ab2BoundaryArm',()=>{ensure(!E.isIdle(),'Probe did not arm during native play');bypass=api.startTimelineRecording({allowPlaying:true});const arm=api.armTimelineSourceController();ensure(arm.ok,'Owned boundary arm refused');ticket=arm.value.start;waiting=startState(ticket);ensure(waiting.phase==='waiting'&&waiting.recording===null,'Arm captured a stale previous entry');});
 try{mark('same-stack-native-capture');E.play(S.passage);refs.push(entry());for(let i=0;i<12;i++){E.play(S.passage);refs.push(entry());}}finally{$(document).off('.ab2BoundaryArm');}
 ensure(bypass.code==='ENGINE_NOT_READY','Public start bypassed the idle guard');const started=startState(ticket),before=state(started.recording),ids=before.pendingNodes.map(x=>x.nodeId);
 ensure(started.phase==='recording'&&before.captured===13&&before.pending===13&&before.verified===0&&!before.inFlight,'First native boundary or same-stack intermediate was missed');ensure(api.inspectTimelineRecordingStart({...ticket}).code==='OPERATION_INVALID','Copied native start adopted ownership');
 mark('verified-native-bodies');const done=await settle(started.recording);ensure(done.verified===13,'Boundary producer did not verify all entries');
 for(let i=0;i<ids.length;i++){const r=await api.readTimelineNode(ids[i]);ensure(r.ok&&r.value.wire===refs[i]&&r.value.node.seq===i+1,'A native boundary entry differs from its independent control');}
 const ctrl=api.inspectTimelineSourceController(started.controller);ensure(ctrl.ok,'Native boundary did not hand off its controller');E.backward();E.play(S.passage);E.play(S.passage);const rotated=api.inspectTimelineSourceController(started.controller).value,rotatedBefore=state(rotated.recording);ensure(rotated.transitions===1&&rotatedBefore.captured===3&&rotatedBefore.navigationAnchor,'Handoff lost first steps after native navigation');const rotatedDone=await settle(rotated.recording);ensure(rotatedDone.verified===3,'Rotated queue did not verify');
 api.cancelTimelineRecordingStart(ticket);ensure(api.inspectTimelineSourceController(started.controller).value.phase==='cancelled'&&!state(rotated.recording).capturing,'Cancelling arm failed to cancel owned rotations');
 mark('redraw-does-not-start');const arm=api.armTimelineSourceController();ensure(arm.ok,'Second native arm refused');const replacementTicket=arm.value.start;$(document).trigger(':historyupdate');E.show();ensure(startState(replacementTicket).phase==='waiting','Duplicate history or show started a producer');
 mark('same-value-source-replacement');const native=S.marshalForSave(),wire=entry(),oldHistory=S.history;S.unmarshalForSave(native);const fresh=startState(replacementTicket);ensure(S.history!==oldHistory&&entry()===wire&&fresh.phase==='recording'&&fresh.boundaryKind==='observed-source-replacement'&&fresh.profileId!==started.profileId,'Same-value source was joined to the previous recording');E.show();
 const one=await settle(fresh.recording),read=await api.readTimelineNode(fresh.initialNodeId);ensure(one.captured===1&&one.verified===1&&read.ok&&read.value.wire===wire,'Replacement initial native entry was not independently fixed');api.cancelTimelineRecordingStart(replacementTicket);
 mark('cancel-before-boundary');const cancelled=api.armTimelineSourceController();ensure(cancelled.ok,'Cancel test could not arm');api.cancelTimelineRecordingStart(cancelled.value.start);E.play(S.passage);ensure(startState(cancelled.value.start).phase==='cancelled'&&state(fresh.recording).captured===1,'Cancelled waiting start or previous capture resumed');
 ensure(E.isIdle()&&!document.querySelector('#passages .error'),'Boundary start altered native continuation');
 return {status:'passed',armedWhilePlaying:true,publicIdleBypassRefused:true,waitingDidNotCapturePriorEntry:true,capturedBeforeAsyncDrain:before.captured,pendingBeforeAsyncDrain:before.pending,verifiedBeforeAsyncDrain:before.verified,verified:done.verified,allIntermediateBodiesEqual:true,
  firstNodeId:ids[0],lastNodeId:ids.at(-1),firstProfileId:started.profileId,replacementProfileId:fresh.profileId,sameValueReplacementSeparate:true,replacementCaptured:one.captured,redrawAndDuplicateIgnored:true,cancelledDoesNotResume:true,copiedCapabilityRefused:true,
  defaultStartup:false,automaticSourceSwitching:true,rotatedVerified:rotatedDone.verified,ownedRotationsCancelled:true,scope:'Explicit one-shot native boundary start; not default boot, all load hooks or complete E09'};
};
