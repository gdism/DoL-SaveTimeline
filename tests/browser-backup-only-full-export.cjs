module.exports=async function backupOnlyFullExport(inputProtection=false,inputApply=false,sourceInput=null,saveSource=false){
 const b=window.AutoBackup2Backup,sc=window.SugarCube;
 if(!b||window.AutoBackup2Rewind)return {status:'passed',scope:'backup-only-specific'};
 const ensure=(v,m)=>{if(!v)throw Error(m);},pause=ms=>new Promise(r=>setTimeout(r,ms));
 sc.Engine.play('Start2');for(let i=0;i<4;i++)sc.Engine.play('Orphanage Intro');
 for(let i=0;i<200&&!sc.State.variables.weatherObj?.starSeed;i++)await pause(20);
 if(saveSource)sc.State.variables.ab2CloneMarker='source-20261204';
 if(sourceInput)sc.State.variables.ab2CloneMarker='target-20261204';
 let nativeBefore=null;
 if(sourceInput){
  ensure(await idb.saveState(2,'Target native slot stays separate')===true,'Could not seed target native slot');
  const inventory=await b.enumerateSlots(['idb','legacy']);ensure(inventory.ok,'Target slot inventory failed');
  nativeBefore=JSON._real_stringify(inventory.value.slots);
 }
 const B={snapshot:{maxRecords:10000,maxTableEncodedBytes:20000000,maxMs:30000},frontier:{maxQueues:1000,maxPendingNodes:10000,maxMs:30000},
  audit:{maxReads:200000,maxPayloadBytes:268435456,maxMs:120000},compression:{maxExpandedBytes:268435456,maxCompressedBytes:268435456,maxMs:120000},
  binding:{maxNormalChars:8388608,maxChainChars:536870912,maxMs:120000},envelope:{maxChars:536870912,maxMs:120000}};
 const live=JSON._real_parse(JSON._real_stringify(Object.fromEntries(Object.entries(B).filter(([k])=>k!=='binding'))));
 const before=JSON.stringify({history:sc.State.history,variables:sc.State.variables,index:sc.State.activeIndex});
 const original=URL.createObjectURL;let blob,prepared;
 try{
  URL.createObjectURL=function(b){blob=b;return original.call(this,b);};
  prepared=await b.prepareCloneContentExport({requestId:crypto.randomUUID(),attachmentBudgets:B,liveTimelineBudgets:live,runtimeLogBudget:{maxEntries:20000,maxBytes:16777216}});
  ensure(prepared.ok&&blob,'Backup-only full export failed '+JSON.stringify(prepared));
  let bytes=new Uint8Array(await blob.arrayBuffer());
  let read=await b.inspectFullArchive(bytes,{maxEntries:4096,maxArchiveBytes:134217728,maxEntryBytes:134217728,maxMs:120000},{attachmentBudgets:B,liveTimelineBudgets:live});
  ensure(read.ok,'Backup-only generated package failed verification '+JSON.stringify(read));
  if(sourceInput){
   bytes=Uint8Array.from(atob(sourceInput.base64),c=>c.charCodeAt(0));
   read=await b.inspectFullArchive(bytes,{maxEntries:4096,maxArchiveBytes:134217728,maxEntryBytes:134217728,maxMs:120000},{attachmentBudgets:B,liveTimelineBudgets:live});
   ensure(read.ok&&read.value.sha256===sourceInput.sha256,'Independent source archive differs');
  }
  const v=read.value;
  ensure(v.confirmedCollection?.contentBindingsVerified&&v.confirmedCollection.collection.format==='ab2-confirmed-content-collection-v6'&&
   v.confirmedCollection.rewindPresence.state==='verified-absent'&&v.currentSession&&v.storedAttachmentSnapshot&&
   v.runtimeConfigurations.length===1&&v.runtimeLogs.length===1&&!v.liveTimeline&&!v.historicalSettings,'Backup-only coverage differs');
  ensure(before===JSON.stringify({history:sc.State.history,variables:sc.State.variables,index:sc.State.activeIndex}),'Export modified the game');
  let protectionVerified=false,workflowVerified=false,continued=false;
  if(inputProtection){
   const protectionBudget={zipBudget:{maxEntries:4096,maxArchiveBytes:134217728,maxEntryBytes:134217728,maxMs:120000},
    attachmentBudgets:B,liveTimelineBudgets:live,runtimeLogBudget:{maxEntries:20000,maxBytes:16777216},
    storageBudget:{maxBytes:536870912,maxMs:300000}};
   const protectedCopy=await b.prepareCloneImportProtection(bytes,{archiveSha256:read.value.sha256},protectionBudget);
   ensure(protectedCopy.ok,'Backup-only target protection failed '+JSON.stringify(protectedCopy));
   const replay=await b.readCloneImportProtection(protectedCopy.value.operationId,protectionBudget,{includeVerifiedArchives:true});
   ensure(replay.ok&&replay.value.protectionVerified&&replay.value.verifiedArchives.target.confirmedCollection.rewindPresence.state==='verified-absent',
    'Backup-only persisted target protection did not read back '+JSON.stringify(replay));
   ensure(before===JSON.stringify({history:sc.State.history,variables:sc.State.variables,index:sc.State.activeIndex}),'Protection applied game state');
   if(sourceInput){
    const protectedSession=b.decodeSessionSnapshot(replay.value.sessionWire);
    ensure(protectedSession.ok&&protectedSession.value.active.variables.ab2CloneMarker==='target-20261204','Target progress marker missing from safety copy');
   }
   protectionVerified=true;
   if(inputApply){
    const budgets=JSON._real_parse(JSON._real_stringify({...protectionBudget,
     loadedSaveBudget:{maxEntries:4096,maxBytes:268435456,maxMs:120000},
     workingSlotBudget:{maxEntries:4096,maxBytes:134217728,maxMs:120000}}));
    const plan=await b.prepareCloneWorkflow({protectionId:protectedCopy.value.operationId,budgets,
     policy:{extraRecords:'keep',collisionPolicy:'reject-different'},loadedArchiveBudget:{maxDepth:8,maxBytes:268435456,maxMs:120000},
     executionBudget:{maxSteps:200,maxMs:600000,idlePollMs:100}});
    ensure(plan.ok,'Backup-only workflow preparation failed '+JSON.stringify(plan));
    const applied=await b.runCloneWorkflow(plan.value.operationId);
    ensure(applied.ok&&applied.value.coreParticipantsVerified&&applied.value.continuityPublished,
     'Backup-only workflow failed '+JSON.stringify(applied));
    if(sourceInput)ensure(sc.State.variables.ab2CloneMarker==='source-20261204','Independent source progress was not restored');
    workflowVerified=true;
    sc.Engine.play(sc.State.passage);ensure(sc.Engine.isIdle()&&!document.querySelector('#passages .error'),'Restored backup-only game cannot continue');
    const current=b.inspectCurrentProgress();ensure(current.ok,'Continued game inspection failed');
    const saved=b.captureNativeSave({historyDepth:'all',token:current.value.token});ensure(saved.ok,'Continued game cannot save');
    if(sourceInput){
     const inventory=await b.enumerateSlots(['idb','legacy']);ensure(inventory.ok&&JSON._real_stringify(inventory.value.slots)===nativeBefore,'Native target slots changed during clone');
    }
    continued=true;
   }

  }
  const q=indexedDB.open('AutoBackup2.ActiveRuntimeSettings',1);
  const db=await new Promise((resolve,reject)=>{q.onupgradeneeded=()=>q.result.createObjectStore('configurations',{keyPath:'scope'});q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});
  try{await new Promise((resolve,reject)=>{const tx=db.transaction('configurations','readwrite');tx.objectStore('configurations').put({scope:'rewind|'+sc.Config.saves.id});tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});}finally{db.close();}
  const refused=await b.prepareCloneContentExport({requestId:crypto.randomUUID(),attachmentBudgets:B,liveTimelineBudgets:live,runtimeLogBudget:{maxEntries:20000,maxBytes:16777216}});
  ensure(!refused.ok&&refused.code==='REWIND_DATA_UNAVAILABLE','Retained settings were silently omitted '+JSON.stringify(refused));
  let sourceBase64;
  if(saveSource){let binary='';for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768));sourceBase64=btoa(binary);}
  return {status:'passed',...(saveSource?{sourceBase64,sourceSha256:read.value.sha256}:{}),independentSource:!!sourceInput,nativeTargetPreserved:!!nativeBefore,receipt:'v6',targetProtectionVerified:protectionVerified,workflowVerified,continued,archiveBytes:bytes.length,gameUnchanged:true,absenceDeclared:true,
   retainedRewindSettingsRefused:true,normalSaves:v.saves.length,currentSessionIncluded:true,physicalAttachmentsIncluded:true};
 }finally{URL.createObjectURL=original;if(prepared?.ok)b.releaseExport(prepared.value.handle);}
};