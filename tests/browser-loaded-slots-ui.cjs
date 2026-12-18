module.exports=async function loadedSlotsUI(input,previous,reexport=false){
 if(!input){
   const flow=AutoBackup2Backup.createCloneTransfer();
   if(!flow.configure({budgets:{},executionBudget:{}}).ok)throw Error('Default slot budgets unavailable');
   const cfg=flow.inspect().admissionBudgets;
   input={budgets:cfg.budgets,nestedBudget:cfg.loadedArchiveBudget,afterClone:true};
   flow.dispose();
   if(previous){SugarCube.Engine.play('Start2');SugarCube.Engine.play('Orphanage Intro');}
 }
 const a=AutoBackup2Backup,r=AutoBackup2Rewind,sc=SugarCube,J=JSON._real_stringify.bind(JSON),ensure=(v,m)=>{if(!v)throw Error(m);},pause=ms=>new Promise(f=>setTimeout(f,ms)),by=id=>document.getElementById('ab2-loaded-'+id),b=input.budgets,o={loadedArchiveBudget:input.nestedBudget};
 async function drain(){for(let n=0;n<6000;n++){const s=r.inspectAutomaticTimelineRecording().value,h=r.inspectAutomaticHistoricalExtraction().value;ensure(!s.problem&&!h.problem,'background '+J({s,h}));if(s.queues.allCapturedVerified&&!r.inspectReadPriority().value.realtimeBusy&&(!h.background||h.phase==='complete'||h.phase==='inactive'))return;await pause(10);}throw Error('UI recording not settled');}
 async function wait(predicate,label){for(let n=0;n<12000;n++){if(predicate())return;await pause(10);}throw Error('slot UI '+label+' '+by('message').textContent);}
 async function inventory(){
   const v=(await a.enumerateSlots(['idb','legacy'])).value;
   if(input.afterClone)ensure(v.backends.length===2&&v.backends.every(x=>x.status==='available')&&!v.slots.some(x=>x.status==='failed')&&v.slots.some(x=>x.status==='readable'&&x.slotRef.backend==='idb'&&x.slotRef.id==='2'),'native slot missing');
   return J(v.slots);
 }
 await drain();const native=await inventory();const nativeHash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(native))),x=>x.toString(16).padStart(2,'0')).join('');
 if(input.afterClone&&previous)ensure(nativeHash===previous.nativeHash,'native slots changed across restart');
 ensure(by('open')?.closest('li')?.previousElementSibling?.id==='menu-item-saves','loaded button not beside native');by('open').click();const fields=[...by('panel').querySelectorAll('input[data-clone-budget]')],field=p=>fields.find(n=>n.dataset.cloneBudget===p);ensure(field('budgets.attachmentBudgets.snapshot.maxRecords').value==='100000'&&field('budgets.attachmentBudgets.snapshot.maxTableEncodedBytes').value==='256'&&field('budgets.attachmentBudgets.snapshot.maxMs').value==='120'&&field('budgets.workingSlotBudget.maxEntries').value==='4096'&&field('budgets.workingSlotBudget.maxBytes').value==='128','confirmed default form differs');
 const c={budgets:b,loadedArchiveBudget:input.nestedBudget,maxFileBytes:134217728,executionBudget:{maxSteps:200,maxMs:600000,idlePollMs:100}};for(const n of fields){if(input.afterClone)continue;let v=c;for(const key of n.dataset.cloneBudget.split('.'))v=v?.[key];ensure(Number.isSafeInteger(v),'missing UI fixture parameter '+n.dataset.cloneBudget);n.value=String(v/Number(n.dataset.cloneBudgetScale));n.dispatchEvent(new Event('input',{bubbles:true}));}
 if(!input.afterClone){await wait(()=>by('panel').dataset.phase!=='working','first open');by('refresh').click();}await wait(()=>by('panel').dataset.phase!=='working'&&by('message').textContent.includes('已读取'),'list');ensure(!by('new').disabled,'native saving restriction blocked '+String(typeof sc.Config.saves.isAllowed));let selected=previous?.selected;
 function slotAction(action){
   const key=action+'-'+selected.slotId;
   for(let n=0;n<512;n++){
     const node=by(key);
     if(node)return node;
     if(by('next').disabled)break;
     by('next').click();
   }
   throw Error('Independent slot action missing after pagination: '+action+' '+by('message').textContent);
 }
 if(!previous){by('title').value='玩家界面存档';const before=(await a.listLoadedSlotOverrides(b.workingSlotBudget)).value.entries;by('new').click();ensure(!by('commit').disabled===false,'save requires acknowledgement');ensure((await a.listLoadedSlotOverrides(b.workingSlotBudget)).value.entries.length===before.length,'new click saved before consent');by('confirm').click();by('commit').click();await wait(()=>by('panel').dataset.phase!=='working','new save');let rows=(await a.listLoadedSlotOverrides(b.workingSlotBudget)).value.entries,row=rows.find(v=>!before.some(p=>p.slotId===v.slotId));ensure(row?.status==='saved','new slot not saved '+by('message').textContent);selected={slotId:row.slotId,recordSha256:row.recordSha256};by('title').value='玩家覆盖 (revive:eval)';slotAction('save').click();by('confirm').click();by('commit').click();await wait(()=>by('panel').dataset.phase!=='working','overwrite');rows=(await a.listLoadedSlotOverrides(b.workingSlotBudget)).value.entries;row=rows.find(v=>v.slotId===selected.slotId);ensure(row.revision===2&&row.title==='玩家覆盖 (revive:eval)','overwrite revision/title');selected={slotId:row.slotId,recordSha256:row.recordSha256};const snapshot=await a.prepareLoadedLibrarySnapshot(b,o);ensure(snapshot.ok&&(await a.verifyLoadedLibrarySnapshot(snapshot.value.wire,b,o)).ok,'literal title poisoned full transport');}
 else{ensure((await r.readTimelineNode(previous.lastNodeId)).value.resultSha256===previous.lastNodeSha256,'prior UI path missing cold');ensure((await a.readLoadedSlot(selected,b.workingSlotBudget,b,o)).ok,'cold UI saved slot missing');}
 const loaded=await a.readLoadedSlot(selected,b.workingSlotBudget,b,o);ensure(loaded.ok&&loaded.value.currentSession,'saved UI full session');sc.State.variables.__ab2LoadedUISentinel='later progress';sc.Engine.play('Orphanage Intro');await drain();const before=a.captureSessionSnapshot().value.wire;slotAction('load').click();await wait(()=>['ready','error'].includes(by('panel').dataset.phase),'prepare');ensure(by('panel').dataset.phase==='ready'&&a.captureSessionSnapshot().value.wire===before&&by('commit').disabled,'UI prepare applied or no safety '+by('message').textContent);by('confirm').click();by('commit').click();await wait(()=>['done','error'].includes(by('panel').dataset.phase),'apply');ensure(by('panel').dataset.phase==='done'&&a.captureSessionSnapshot().value.wire===loaded.value.currentSession.wire,'UI actual complete restoration '+by('message').textContent);await drain();const baseline=r.inspectAutomaticTimelineRecording().value.queues.totals;for(let n=0;n<4;n++){sc.Engine.play('Orphanage Intro');await drain();}const totals=r.inspectAutomaticTimelineRecording().value.queues.totals,recording=r.inspectAutomaticTimelineRecording().value.currentRecording,node=await r.readTimelineNode(recording.lastVerified.nodeId);ensure(node.ok&&totals.captured-baseline.captured===4&&totals.verified-baseline.verified===4,'UI new steps not 4/4');
 let coldRows={},deleted=false;if(previous){slotAction('delete').click();ensure((await a.readLoadedSlot(selected,b.workingSlotBudget,b,o)).ok,'delete happened without consent');by('confirm').click();by('commit').click();await wait(()=>by('panel').dataset.phase!=='working','delete');const row=(await a.listLoadedSlotOverrides(b.workingSlotBudget)).value.entries.find(v=>v.slotId===selected.slotId);ensure(row.status==='deleted'&&(await a.readLoadedSlot({slotId:row.slotId,recordSha256:row.recordSha256},b.workingSlotBudget,b,o)).code==='LOADED_SLOT_EMPTY'&&by('load-'+row.slotId).disabled,'UI delete did not empty slot');deleted=true;
 if(reexport){
   const identity=v=>({slotId:v.slotId,status:v.status,recordSha256:v.recordSha256});
   const before=(await a.listLoadedSlotOverrides(b.workingSlotBudget)).value.entries;
   by('title').value='cold transfer';by('new').click();by('confirm').click();by('commit').click();
   await wait(()=>by('panel').dataset.phase!=='working','cold resave');
   const rows=(await a.listLoadedSlotOverrides(b.workingSlotBudget)).value.entries;
   const saved=rows.find(v=>!before.some(old=>old.slotId===v.slotId));
   ensure(saved?.status==='saved','missing new cold save');
   coldRows={retained:identity(saved),deleted:identity(row)};
 }
 }
 ensure(await inventory()===native,'UI wrote native slots');by('close').click();ensure(by('panel').hidden,'UI close');return {status:'passed',...coldRows,nativeHash,selected,playerNewSave:!previous,playerOverwrite:!previous,playerProtectedLoad:true,playerDelete:deleted,prepareDidNotApply:true,confirmationRequired:true,defaultsVerified:true,newStepsCaptured:4,newStepsVerified:4,lastNodeId:recording.lastVerified.nodeId,lastNodeSha256:node.value.resultSha256,previousPathColdVerified:!!previous,nativeSlotsUnchanged:true,nativePageComplete:false,fullClone:false};
};
