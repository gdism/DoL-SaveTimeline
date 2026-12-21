module.exports=async function verifyUndo(workflowId){
 const api=AutoBackup2Backup,sc=SugarCube,by=id=>document.getElementById('ab2-clone-'+id);
 const take=r=>{if(!r.ok)throw Error(r.code+' '+r.details?.reason);return r.value;};
 const ensure=(v,m)=>{if(!v)throw Error(m);};
 const stage=s=>window.__ab2EntryRestoreProgress={stage:s,at:performance.now()};
 async function wait(){
  for(let i=0;i<2000;i++){
   if(by('panel').dataset.active==='false')return;
   await new Promise(r=>setTimeout(r,25));
  }
  throw Error('Undo did not settle');
 }
 const inventory=async()=>JSON._real_stringify(take(await api.enumerateSlots(['idb','legacy'])).slots);
 const cap=()=>take(api.captureSessionSnapshot()).wire;
 const head=take(await api.inspectCloneWorkflow(workflowId)).head;
 const original=take(await api.readSafetyCopy(head.childOperationId)).copy;
 const before=cap(),slots=await inventory();
 stage('undo-look-up');
 by('open').click();by('operation').value=workflowId;by('operation').dispatchEvent(new Event('input'));by('lookup').click();await wait();
 ensure(by('panel').dataset.phase==='verified-history'&&by('apply').disabled,'Completed workflow replayable');
 stage('undo-protect');
 by('undo-prepare').click();await wait();
 ensure(!by('undo-confirm').disabled&&by('undo-apply').disabled&&before===cap(),by('undo-message').textContent);
 const undoId=by('undo-message').textContent.match(/[a-f0-9-]{36}/)?.[0];
 ensure(undoId&&take(await api.readSafetyCopy(undoId)).copy.wire===before,'new protection mismatch');
 stage('undo-apply');
 by('undo-confirm').click();by('undo-apply').click();await wait();
 ensure(by('undo-message').textContent.includes('已核验会话撤回')&&cap()===original.wire,by('undo-message').textContent);
 ensure(sc.State.variables.__ab2PhysicalPlayerTarget==='protected-C','pre-import sentinel missing');
 const step=sc.State.turns;sc.Engine.play('Orphanage Intro');
 ensure(sc.State.turns===step+1&&sc.State.variables.__ab2PhysicalPlayerTarget==='protected-C','undo following turn failed');
 ensure(await inventory()===slots,'native slot changed on undo');
 return {status:'passed',workflowId,undoId,originalPayload:original.payloadSha256,exactSession:true,newSafetyVerified:true,nativeUnchanged:true,continued:1};
};
