module.exports=async function resume(previous){
 const a=AutoBackup2Backup,r=AutoBackup2Rewind,sc=SugarCube,J=JSON._real_stringify.bind(JSON);
 const ensure=(v,m)=>{if(!v)throw Error(m);},take=v=>{ensure(v?.ok,v?.code+' '+v?.details?.reason);return v.value;};
 const stage=s=>window.__ab2EntryRestoreProgress={stage:s,at:performance.now()};
 async function drain(){
  for(let i=0;i<3000;i++){
   const v=take(r.inspectAutomaticTimelineRecording());
   if(!take(r.inspectReadPriority()).realtimeBusy&&v.queues.allCapturedVerified)return;
   await new Promise(f=>setTimeout(f,20));
  }
  throw Error('Realtime recording still busy');
 }
 const inventory=async()=>J(take(await a.enumerateSlots(['idb','legacy'])).slots);
 stage('check-unfinished-intent');
 const id=previous.operationId,head=take(await a.inspectCloneWorkflow(id)).head;
 ensure(head.phase==='running'&&head.revision===previous.revision&&head.request.protectionId===previous.protectionId&&
   head.sourceArchiveSha256===previous.sha&&!head.childOperationId,'interrupted receipt changed '+J({phase:head.phase,revision:head.revision,parent:head.request.protectionId===previous.protectionId,source:head.sourceArchiveSha256===previous.sha,child:!!head.childOperationId}));
 ensure(await inventory()===previous.native,'cold native mismatch');
 sc.Engine.play('Start2');sc.Engine.play('Orphanage Intro');
 sc.State.variables.ab2CloneMarker='cold-newer';await drain();
 const current=take(a.captureSessionSnapshot()).wire,flow=a.createCloneTransfer();
 try{
  stage('inspect-pending');
  const read=take(await flow.resume(id));
  ensure(read.historicalReceiptOnly&&flow.inspect().phase==='pending'&&take(a.captureSessionSnapshot()).wire===current,'resume changed progress');
  stage('manual-apply');
  const result=take(await flow.apply());
  ensure(result.coreParticipantsVerified&&result.continuityPublished&&sc.State.variables.ab2CloneMarker==='source-20261204','restore failed');
  await drain();const completed=take(await a.inspectCloneWorkflow(id)).head;
  ensure(completed.phase==='state-verified'&&take(await a.readSafetyCopy(completed.childOperationId)).copy.wire===current,'new session safety lost');
  sc.Engine.play(sc.State.passage);await drain();
  ensure(await inventory()===previous.native&&take(await r.readTimelineNode(previous.nodeId)).resultSha256===previous.nodeHash,'target history changed');
  return {status:'passed',operationId:id,explicitResume:true,newerSessionProtected:true,continued:true,nativeUnchanged:true};
 }finally{flow.dispose();}
};
