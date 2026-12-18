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
  stage('cross-protect');const plan=await flow.prepare({extraRecords:'keep',collisionPolicy:'reject-different'}),state=flow.inspect();
  ensure(state.sourceArchiveSha256===input.sha&&state.protectionId&&take(b.captureSessionSnapshot()).wire===current,'source/protection mismatch '+plan.code);
  if(!combined){
   ensure(!plan.ok&&plan.code==='CLONE_PROTECTION_INCOMPLETE'&&!state.operationId&&!state.canApply,'unexpected cross-module admission '+plan.code);
   ensure(await inventory()===native,'refused import changed native slots');
   return {status:'passed',direction:'combined-to-backup',protectionId:state.protectionId,refusal:plan.code,applied:false,nativeUnchanged:true};
  }
  take(plan);stage('cross-apply');const done=take(await flow.apply());
  ensure(done.coreParticipantsVerified&&done.continuityPublished&&sc.State.variables.ab2CloneMarker==='source-20261204','source progress missing');
  await drain();sc.Engine.play(sc.State.passage);await drain();
  const save=take(b.captureNativeSave({historyDepth:'all',token:take(b.inspectCurrentProgress()).token}));
  ensure(save.text.length&&await inventory()===native,'resave/native');
  ensure(await persistent()===settings&&take(await r.readTimelineNode(nodeId)).resultSha256===nodeHash,'target rewind changed');
  return {status:'passed',direction:'backup-to-combined',operationId:state.operationId,protectionId:state.protectionId,
    applied:true,continued:true,resaved:true,nativeUnchanged:true,rewindConfigurationAndNodePreserved:true};
 }finally{flow.dispose();}
};
