module.exports=async function advancedSelection(){
 const a=AutoBackup2Backup,r=AutoBackup2Rewind,sc=SugarCube;
 const ensure=(v,m)=>{if(!v)throw Error(m);},take=v=>{ensure(v.ok,v.code+' '+v.details?.reason);return v.value;};
 const by=k=>document.getElementById('ab2-backup-'+k),row=k=>by('panel').querySelector('[data-key="'+k+'"]');
 const wait=async fn=>{for(let n=0;n<3000;n++){if(fn())return;await new Promise(f=>setTimeout(f,20));}throw Error(by('message').textContent);};
 sc.Engine.play('Start2');for(let i=0;i<4;i++)sc.Engine.play('Orphanage Intro');
 await wait(()=>!r.inspectReadPriority().value.realtimeBusy&&r.inspectAutomaticTimelineRecording().value.queues.allCapturedVerified);
 const flow=a.createCloneTransfer();take(flow.configure({budgets:{},executionBudget:{}}));
 const cfg=flow.inspect().admissionBudgets,b=cfg.budgets;flow.dispose();
 async function attach(){
 const id=take(await a.saveCurrentImplicit({historyDepth:'all'})).backupId;
 const record=take(await a.readImplicit(id)).record;
 const binding=()=>Object.fromEntries(['backupId','recordSha256','payloadSha256','revision'].map(k=>[k,record[k]]));
 const frozen=take(await r.prepareNormalTimelineAttachment(binding(),b.attachmentBudgets));
 take(await r.persistNormalTimelineAttachment(binding(),frozen.wire,b.attachmentBudgets));
 take(await r.completeNormalTimelineAttachment(binding(),b.attachmentBudgets));
 return id;
 }
 const id=await attach(),id2=await attach(),second='attachment:'+id2,plain='implicit:'+id2;
 by('advanced').click();by('refresh').click();await wait(()=>!by('refresh').disabled);
 const side='attachment:'+id,keys=['current-session',side,'live-library','loaded-library'];
 for(const key of keys)ensure(row(key)&&!row(key).disabled,'unavailable '+key+' '+by('message').textContent);
 by('all').click();ensure(by('all').checked,'all');by('all').click();
 row(side).click();ensure(row('implicit:'+id).checked&&by('all').indeterminate,'dependency');
 row('implicit:'+id).click();ensure(!row(side).checked,'detach');
 row('current-session').click();by('main').click();ensure(row(side).disabled,'busy');by('cancel').click();
 ensure(!row(side).disabled&&by('main').textContent==='备份','cancel');row('current').click();
 const create=URL.createObjectURL,results=[];let blob;
 try{
  URL.createObjectURL=function(v){if(v instanceof Blob)blob=v;return create.call(this,v);};
  for(const subset of [...keys.map(k=>[k]),[...keys,second],[side,plain]]){
   by('refresh').click();await wait(()=>!by('refresh').disabled);
   for(const key of subset)row(key).click();
   blob=null;by('main').click();await wait(()=>!by('refresh').disabled);
   ensure(blob&&by('main').textContent==='下载 ZIP',subset.join()+' '+by('message').textContent);
   const v=take(await a.inspectFullArchive(new Uint8Array(await blob.arrayBuffer()),b.zipBudget,{
    attachmentBudgets:b.attachmentBudgets,liveTimelineBudgets:b.liveTimelineBudgets,loadedLibraryBudgets:b,loadedArchiveBudget:cfg.loadedArchiveBudget}));
   const flags=[!!v.currentSession,v.timelineAttachments?.length>0,!!v.liveTimeline,!!v.loadedLibrary];
   ensure(!v.confirmedCollection&&flags.every((yes,i)=>yes===subset.includes(keys[i])),'scope');
   const sides=subset.filter(k=>k.startsWith('attachment:')).length;
   ensure(v.timelineAttachments.length===sides&&v.saves.length===Number(flags[0])+sides+Number(subset.includes(plain)),'native count');
   if(subset.includes(plain))ensure(v.implicitRecords.length===2&&v.saves.find(s=>s.backupId===id2).nativeOnly&&by('message').textContent.includes('不能据此整组恢复'),'mixed metadata');
   results.push({flags,sha256:v.sha256,bytes:v.byteCount});
   by('all').click();by('all').click();
  }
 }finally{URL.createObjectURL=create;}
 return {status:'passed',results};
};
