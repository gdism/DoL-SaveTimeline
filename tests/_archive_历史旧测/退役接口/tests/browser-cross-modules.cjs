module.exports=async function crossModules(input){
 const b=window.AutoBackup2Backup,r=window.AutoBackup2Rewind,sc=SugarCube,J=JSON._real_stringify.bind(JSON);
 const ensure=(v,m)=>{if(!v)throw Error(m);},take=v=>{ensure(v?.ok,v?.code+' '+v?.details?.reason+' '+v?.details?.cause);return v.value;};
 const combined=input.profile==='combined',pause=()=>new Promise(f=>setTimeout(f,20));
 const stage=s=>window.__ab2EntryRestoreProgress={stage:s,at:performance.now()};
 ensure(b&&!!r===combined&&location.origin!==input.origin,'Actual target modules or origin differ');
 const bytes=Uint8Array.from(atob(window.__ab2PhysicalCloneInput),c=>c.charCodeAt(0));delete window.__ab2PhysicalCloneInput;
 const inventory=async()=>J(take(await b.enumerateSlots(['idb','legacy'])).slots);
 async function drain(){
  if(!r)return;
  for(let i=0;i<5000;i++){
   const recording=take(r.inspectAutomaticTimelineRecording()),h=take(r.inspectAutomaticHistoricalExtraction());
   if(!take(r.inspectReadPriority()).realtimeBusy&&recording.queues.allCapturedVerified&&(!h.background||['complete','inactive'].includes(h.phase)))return;
   await pause();
  }
  throw Error('Target background did not yield');
 }
 stage('cross-seed');sc.Engine.play('Start2');for(let i=0;i<4;i++)sc.Engine.play('Orphanage Intro');
 for(let i=0;i<200&&!sc.State.variables.weatherObj?.starSeed;i++)await pause();
 sc.State.variables.ab2CloneMarker='target-20261204';
 ensure(await idb.saveState(2,'Independent target C')===true,'target native seed');await drain();
 let nodeId,nodeHash,settings;
 const persistent=async()=>{const v=take(await r.capturePersistentRuntimeConfiguration());return J([v.active,v.stored]);};
 if(combined){
  const config=take(await r.captureRuntimeConfiguration()).record;
  take(await r.persistActiveRuntimeConfiguration(config,null));take(await r.saveRuntimeConfiguration(config,null));
  settings=await persistent();
  nodeId=take(r.inspectAutomaticTimelineRecording()).currentRecording.lastVerified.nodeId;
  nodeHash=take(await r.readTimelineNode(nodeId)).resultSha256;
 }
 const native=await inventory(),current=take(b.captureSessionSnapshot()).wire,flow=b.createCloneTransfer();
 try{
  take(flow.configure({budgets:{},executionBudget:{}}));take(flow.select(bytes,'cross.zip'));
  stage('cross-preview');const preview=take(await flow.preview());
  ensure(preview.environment.sourceOnly.includes(combined?'AutoBackup2-backup-only':'AutoBackup2-combined'),'source module mismatch');
  if(input.faults&&!combined){
   stage('cross-protection-read-fault');
   const proto=IDBObjectStore.prototype,get=proto.get;
   let denied=false,failed;
   try{
    proto.get=function(...args){
     if(!denied&&this.transaction.db.name==='AutoBackup2.CloneRecovery'&&this.name==='artifacts'&&this.transaction.mode==='readonly'){
      denied=true;throw Error('isolated protection read failure');
     }
     return get.apply(this,args);
    };
    failed=await flow.prepare({extraRecords:'keep',collisionPolicy:'reject-different'});
   }finally{proto.get=get;}
   const state=flow.inspect(),d=failed.details;
   ensure(denied&&!failed.ok&&d.committed&&d.cloneProtectionStage==='verify-persisted-protection'&&
     d.stateApplied===false&&state.protectionId&&!state.operationId&&!state.canApply,'protection guard '+J(d));
   ensure(take(b.captureSessionSnapshot()).wire===current&&await inventory()===native,'failed protection changed target');
   return {status:'passed',readFailure:failed.code,stage:d.cloneProtectionStage,protectionId:state.protectionId,applied:false,nativeUnchanged:true};
  }
  stage('cross-protect');const plan=await flow.prepare({extraRecords:'keep',collisionPolicy:'reject-different'}),state=flow.inspect();
  ensure(state.sourceArchiveSha256===input.sha&&state.protectionId&&take(b.captureSessionSnapshot()).wire===current,'source/protection mismatch '+plan.code);
  if(!combined){
   ensure(!plan.ok&&plan.code==='CLONE_PROTECTION_INCOMPLETE'&&!state.operationId&&!state.canApply,'unexpected cross-module admission '+plan.code);
   ensure(await inventory()===native,'refused import changed native slots');
   return {status:'passed',direction:'combined-to-backup',protectionId:state.protectionId,refusal:plan.code,applied:false,nativeUnchanged:true};
  }
  take(plan);
  let newer=null,newerProtection=null;
  if(input.advance){
   stage('advance-after-protection');
   sc.State.variables.ab2CloneMarker='newer-target';
   sc.Engine.play(sc.State.passage);await drain();
   newer=take(b.captureSessionSnapshot()).wire;
   ensure(newer!==current&&flow.inspect().phase==='ready','expected newer progress before confirmation');
  }
  stage('cross-apply');const proto=IDBObjectStore.prototype,add=proto.add;
  if(input.close){
   stage('close-after-confirmation');
   let stop;
   const barrier=new Promise(resolve=>{stop=resolve;});
   try{
    proto.add=function(value,...args){
     if(this.transaction.db.name==='AutoBackup2.CloneExecution'&&this.name==='events'&&
        value.operationId===state.operationId&&value.stage==='data-armed'){
      // Model losing the process after commit, before the awaiting code runs.
      this.transaction.oncomplete=()=>stop(value.revision);
     }
     return add.call(this,value,...args);
    };
    const revision=await Promise.race([barrier,flow.apply().then(v=>{throw Error('Missed interruption '+v.code);})]);
    ensure(flow.inspect().active&&take(b.captureSessionSnapshot()).wire===current,'application raced close');
    return {status:'passed',interrupted:true,operationId:state.operationId,protectionId:state.protectionId,
      sha:input.sha,revision,native,nodeId,nodeHash};
   }finally{proto.add=add;}
  }
  let lateCancel=null,done;
  try{
   if(input.faults)proto.add=function(value,...args){
    if(this.transaction.db.name==='AutoBackup2.CloneExecution'&&this.name==='events'&&value.stage==='continuity-verified')
     this.transaction.addEventListener('complete',()=>{lateCancel=flow.cancel();},{capture:true,once:true});
    return add.call(this,value,...args);
   };
   done=take(await flow.apply());
  }finally{if(input.faults)proto.add=add;}
  if(input.faults)ensure(lateCancel?.value?.inFlight&&lateCancel.value.operationId===state.operationId&&flow.inspect().phase==='complete','late cancellation '+J(lateCancel));
  ensure(done.coreParticipantsVerified&&done.continuityPublished&&sc.State.variables.ab2CloneMarker==='source-20261204','source progress missing');
  if(input.advance){
   const head=take(await b.inspectCloneWorkflow(state.operationId)).head;
   const safety=take(await b.readSafetyCopy(head.childOperationId));
   const child=take(await b.inspectCloneSessionApplication(head.childOperationId));
   ensure(child.childReceiptVerified&&safety.copy.wire===newer&&child.plan.childSafetySha256===safety.copy.payloadSha256,'newer target protection differs');
   newerProtection={child:head.childOperationId,sha256:safety.copy.payloadSha256};
  }
  await drain();sc.Engine.play(sc.State.passage);await drain();
  const save=take(b.captureNativeSave({historyDepth:'all',token:take(b.inspectCurrentProgress()).token}));
  ensure(save.text.length&&await inventory()===native,'resave/native');
  ensure(await persistent()===settings&&take(await r.readTimelineNode(nodeId)).resultSha256===nodeHash,'target rewind changed');
  return {status:'passed',direction:'backup-to-combined',operationId:state.operationId,protectionId:state.protectionId,
    newerProtection,lateCancel:lateCancel?.value,applied:true,continued:true,resaved:true,nativeUnchanged:true,rewindConfigurationAndNodePreserved:true};
 }finally{flow.dispose();}
};
