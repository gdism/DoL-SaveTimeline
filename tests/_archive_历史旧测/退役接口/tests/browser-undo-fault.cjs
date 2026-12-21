module.exports=async function undoFault(input){
 const a=AutoBackup2Backup,by=k=>document.getElementById('ab2-clone-'+k);
 const ensure=(v,m)=>{if(!v)throw Error(m);},take=r=>{ensure(r.ok,r.code);return r.value;};
 const wait=async()=>{for(let n=0;n<2400;n++){if(by('panel').dataset.active==='false')return;await new Promise(r=>setTimeout(r,25));}throw Error('undo busy');};
 if(input){
   by('open').click();by('pending').click();await wait();
   ensure(by('pending-result').textContent.includes(input.id),'pending missing after reload');
   ensure(take(await a.readSafetyCopy(input.id)).copy.payloadSha256===input.sha256,'safety changed on reload');
   const refused=await a.prepareCloneSessionUndo(input.workflowId);
   ensure(refused.code==='RECOVERY_PENDING'&&refused.details.pending.some(v=>v.operationId===input.id),'uncertain undo replayed');
   return {status:'passed',pendingFound:true,repeatRefused:true};
 }
 const cap=()=>take(a.captureSessionSnapshot()).wire;
 const before=cap(),workflowId=by('panel').dataset.operationId;
 by('undo-prepare').click();await wait();
 ensure(!by('undo-confirm').disabled&&cap()===before,'fault preparation '+by('undo-message').textContent);
 const id=by('undo-message').textContent.match(/[a-f0-9-]{36}/)?.[0];
 let calls=0;
 jQuery(document).on(':passageinit.ab2UndoFault',()=>{calls++;throw Error('owned undo and compensation failure');});
 try{by('undo-confirm').click();by('undo-apply').click();await wait();}
 finally{jQuery(document).off('.ab2UndoFault');}
 const message=by('undo-message').textContent;
 ensure(calls===2&&message.includes('待核验')&&message.includes(id)&&!message.includes('已核验补偿'),message);
 const safety=take(await a.readSafetyCopy(id)).copy;
 ensure(safety.wire===before,'pre-undo progress missing');
 return {status:'passed',id,workflowId,sha256:safety.payloadSha256,calls};
};
