module.exports=async function physicalCloneUI(input){
 const a=AutoBackup2Backup,r=AutoBackup2Rewind,sc=SugarCube,J=JSON._real_stringify.bind(JSON),parse=JSON._real_parse.bind(JSON),ensure=(v,m)=>{if(!v)throw Error(m);},pause=ms=>new Promise(f=>setTimeout(f,ms)),by=id=>document.getElementById('ab2-import-'+id),stage=s=>window.__ab2EntryRestoreProgress={stage:s,at:performance.now()};
 const take=(v,m)=>{ensure(v?.ok,m+': '+J({code:v?.code,details:v?.details}));return v.value;},hash=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(J(v)))),n=>n.toString(16).padStart(2,'0')).join('');
 async function drain(){for(let n=0;n<20000;n++){const h=r.inspectAutomaticHistoricalExtraction().value,s=r.inspectAutomaticTimelineRecording().value;ensure(!h.problem&&!s.problem,'UI background');if(!r.inspectReadPriority().value.realtimeBusy&&s.queues.allCapturedVerified&&(!h.background||['complete','inactive'].includes(h.phase)))return;await pause(10);}throw Error('UI not settled');}
 async function wait(phase){for(let n=0;n<90000;n++){const panel=by('panel');if(panel.dataset.active==='false'){if(phase==='selected'&&!by('file').files.length)throw Error('Selection lost: empty FileList after close; provide a fresh File');if(panel.dataset.phase===phase)return;if(['error','pending'].includes(panel.dataset.phase))throw Error(by('message').textContent);}await pause(10);}throw Error('UI timeout '+by('message').textContent);}
 async function side(id){const db=await new Promise((resolve,reject)=>{const q=indexedDB.open('AutoBackup2.TimelineAttachments',1);q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});try{return await new Promise((resolve,reject)=>{const q=db.transaction('attachments','readonly').objectStore('attachments').get(id);q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});}finally{db.close();}}
 ensure(input.sourceOrigin!==location.origin,'independent UI origin');const encoded=window.__ab2PhysicalCloneInput;ensure(encoded?.length===input.base64Chars,'UI selected source missing');const bytes=Uint8Array.from(atob(encoded),v=>v.charCodeAt(0));delete window.__ab2PhysicalCloneInput;
 async function inventory(){
   const v=take(await a.enumerateSlots(['idb','legacy']),'native inventory');
   ensure(v.backends.length===2&&v.backends.every(x=>x.status==='available')&&!v.slots.some(x=>x.status==='failed')&&v.slots.some(x=>x.status==='readable'&&x.slotRef.backend==='idb'&&x.slotRef.id==='2'),'native IDB 2 not verified');
   return J(v.slots);
 }
 if(input.titleFirst){
   stage('title-first-file');
   ensure(sc.State.passage==='Start','expected title page');
   const titleWire=a.captureSessionSnapshot(),titlePassage=sc.State.passage;
   by('open').click();
   const files=new DataTransfer();files.items.add(new File([bytes],'source.zip',{type:'application/zip'}));
   by('file').files=files.files;by('file').dispatchEvent(new Event('change',{bubbles:true}));await wait('selected');
   by('preview').click();
   for(let i=0;i<12000&&by('preview').disabled;i++)await pause(10);
   ensure(by('preview-result').textContent.includes('只读核验通过')&&!by('panel').dataset.operationId&&
    sc.State.passage===titlePassage&&(!titleWire.ok||a.captureSessionSnapshot().value.wire===titleWire.value.wire),'title preview changed state');
   by('close').click();
 }
 stage('physical-player-own-target');sc.Engine.play('Start2');sc.State.variables.__ab2PhysicalPlayerTarget='protected-C';for(let n=0;n<4;n++)sc.Engine.play('Orphanage Intro');await drain();for(let n=0;n<200&&!sc.State.variables.weatherObj?.starSeed;n++)await pause(10);await drain();ensure(await idb.saveState(2,'Own native C retained')===true,'UI own slot');await drain();
 const cfgFlow=a.createCloneTransfer();take(cfgFlow.configure({budgets:{},executionBudget:{}}),'default config');const cfg=cfgFlow.inspect().admissionBudgets,b=parse(J(cfg.budgets)),o={attachmentBudgets:b.attachmentBudgets,liveTimelineBudgets:b.liveTimelineBudgets,loadedLibraryBudgets:parse(J(b)),loadedArchiveBudget:cfg.loadedArchiveBudget},source=take(await a.inspectFullArchive(bytes,b.zipBudget,o),'UI source');cfgFlow.dispose();ensure(source.sha256===input.sourceSha256&&source.storedAttachmentSnapshot.sidecarRows===input.expectedPhysicalRows,'UI source identity');
 for(const api of [a,r]){const record=parse(J(take(await api.captureRuntimeConfiguration(),'target config').record));record.settings.logging.intervalMs=6500;const {recordSha256,...body}=record;record.recordSha256=await hash(body);take(await api.applyRuntimeConfiguration(record),'target settings');await drain();take(await api.persistActiveRuntimeConfiguration(record,null),'target active config');take(await api.saveRuntimeConfiguration(record,null),'target saved config');}
 const saved=take(await a.saveCurrentImplicit({historyDepth:'all'}),'UI C normal');let c=take(await a.readImplicit(saved.backupId),'read C');const choose=()=>Object.fromEntries(['backupId','recordSha256','payloadSha256','revision'].map(k=>[k,c.record[k]])),p=take(await r.prepareNormalTimelineAttachment(choose(),b.attachmentBudgets),'C chain');take(await r.persistNormalTimelineAttachment(choose(),p.wire,b.attachmentBudgets),'C side');take(await r.completeNormalTimelineAttachment(choose(),b.attachmentBudgets),'C complete');c=take(await a.readImplicit(c.record.backupId),'C ready');const cSide=await side(c.record.backupId),native=await inventory(),current=a.captureSessionSnapshot().value.wire;
 stage('physical-player-file-and-prepare');ensure(by('open')&&by('panel').hidden,'UI missing');by('open').click();const dt=new DataTransfer();dt.items.add(new File([bytes],'owned-full-physical.zip',{type:'application/zip'}));by('file').files=dt.files;by('file').dispatchEvent(new Event('change',{bubbles:true}));await wait('selected');ensure(by('prepare').disabled&&by('apply').disabled&&a.captureSessionSnapshot().value.wire===current,'file selection chose policy or applied');stage('player-preview');by('preview').click();
 for(let i=0;i<12000&&by('preview').disabled;i++)await pause(10);
 ensure(by('preview-result').textContent.includes('只读核验通过')&&!by('panel').dataset.operationId&&a.captureSessionSnapshot().value.wire===current,'read-only preview failed or applied '+by('message').textContent);
 const previewEnvironment=by('preview-result').textContent;
 ensure(previewEnvironment.includes('游戏（来源 → 当前）')&&previewEnvironment.includes('加载器（来源 → 当前）')&&previewEnvironment.includes('包中已重新打包'),'missing preview environment');
 by('close').click();
 ensure(by('panel').hidden&&!by('file').files.length&&a.captureSessionSnapshot().value.wire===current,'close did not cancel selection');
 stage('player-reselect');
 const again=new DataTransfer();again.items.add(new File([bytes],'owned-full-physical.zip',{type:'application/zip'}));
 by('open').click();by('file').files=again.files;ensure(by('file').files.length===1,'reselection missing');by('file').dispatchEvent(new Event('change',{bubbles:true}));await wait('selected');
 by('extras').value='keep';by('extras').dispatchEvent(new Event('change'));by('collision').click();ensure(!by('prepare').disabled,'policy consent missing');stage('player-protect');by('prepare').click();await wait('ready');const operationId=by('panel').dataset.operationId,head=take(await a.inspectCloneWorkflow(operationId),'UI workflow'),pb={...parse(J(head.head.request.budgets)),loadedLibraryBudgets:parse(J(head.head.request.budgets)),loadedArchiveBudget:parse(J(head.head.request.loadedArchiveBudget))};delete pb.loadedSaveBudget;delete pb.workingSlotBudget;
 const readyEnvironment=by('message').textContent+by('identity').textContent;
 ensure(readyEnvironment.includes('准备时的环境对照')&&readyEnvironment.includes('包中已重新打包')&&!readyEnvironment.includes('日志未入队'),'confirmation environment '+readyEnvironment.slice(0,240));
 ensure(a.captureSessionSnapshot().value.wire===current&&!by('confirm').checked&&by('apply').disabled,'UI preparation applied or preselected consent');const protection=take(await a.readCloneImportProtection(head.head.request.protectionId,pb),'UI protection'),target=take(await a.inspectFullArchive(protection.protectionBytes,b.zipBudget,o),'UI protected content');ensure(target.storedAttachmentSnapshot.snapshot.rows.some(v=>J(v)===J(cSide))&&target.persistentRuntimeConfigurations.every(v=>v.activeRows===1&&v.storedRows===1),'target C/settings not completely protected');
 stage('physical-player-explicit-complete');by('confirm').click();ensure(!by('apply').disabled,'UI independent confirmation');by('apply').click();await wait('complete');stage('physical-player-drain');await drain();stage('physical-player-check-receipts');ensure(by('panel').dataset.coreVerified==='true'&&by('panel').dataset.fullClone==='false'&&sc.State.variables.__ab2PhysicalPlayerTarget===undefined,'UI current/core result');const text=by('scope').textContent,counts=source.storedAttachmentSnapshot.normalCoverage.counts;for(const term of ['物理附件 '+source.storedAttachmentSnapshot.sidecarRows+' 条','待完成正常记录 '+counts.pendingNormalRecords+' 份','尚无附件 '+counts.pendingWithoutSidecar+' 份','原发布状态保留'])ensure(text.includes(term),'UI truthful scope missing '+term);
 for(const row of source.storedAttachmentSnapshot.snapshot.rows)ensure(J(await side(row.backupId))===J(row),'UI original side bytes');for(const n of source.implicitRecords){const actual=take(await a.readImplicit(n.record.backupId),'UI source normal');ensure(J(actual.record)===J(n.record)&&actual.text===source.saves.find(s=>s.backupId===n.record.backupId).text,'UI original normal state');}const orphan=source.storedAttachmentSnapshot.snapshot.rows.find(v=>!source.implicitRecords.some(n=>n.record.backupId===v.backupId));ensure(orphan&&!(await a.readImplicit(orphan.backupId)).ok,'UI orphan promoted');ensure(J(take(await a.readImplicit(c.record.backupId),'UI C kept').record)===J(c.record)&&J(await side(c.record.backupId))===J(cSide)&&await inventory()===native,'UI changed C/native');
 for(const [module,api]of [['backup',a],['rewind',r]]){const actual=take(await api.captureRuntimeConfiguration(),'UI effective config').record,expected=source.runtimeConfigurations.find(v=>v.record.module===module).record,persistent=take(await api.capturePersistentRuntimeConfiguration(),'UI original saved config'),wanted=source.persistentRuntimeConfigurations.find(v=>v.module===module);ensure(actual.settings.logging.intervalMs===expected.settings.logging.intervalMs&&J(persistent.active)===J(wanted.active)&&J(persistent.stored)===J(wanted.stored),'UI source config not adopted');}ensure(J(take(await a.readFirstExportRecord(),'UI source inquiry').record)===J(source.continuity),'UI source inquiry');by('close').click();
 const completed=take(await a.inspectCloneWorkflow(operationId),'applied workflow');
 const child=take(await a.inspectCloneSessionApplication(completed.head.childOperationId),'session receipt');
 ensure(child.childReceiptVerified&&child.plan.sourceSessionSha256===source.currentSession.sessionSha256,'source session receipt mismatch');
 const importedSlots=source.saves.filter(v=>v.kind==='slot');
 if(importedSlots.length){
   stage('player-verify-imported-slots');
   const options={loadedArchiveBudget:cfg.loadedArchiveBudget};
   const listed=take(await a.listLoadedSaves({after:null,limit:50},b,options),'independent library');
   ensure(!listed.hasMore,'fixture exceeds verified page');
   for(const slot of importedSlots){
     const entry=listed.entries.find(v=>v.archiveSha256===input.sourceSha256&&v.entryId===slot.entryId);
     ensure(entry?.kind==='slot'&&entry.nativeSha256===slot.sha256,'missing imported native slot');
     const read=take(await a.readLoadedSave({loadedSaveId:entry.loadedSaveId,recordSha256:entry.recordSha256},b,options),'read imported slot');
     ensure(read.sourceArchiveVerified&&read.text===slot.text,'imported native text differs');
   }
 }
 let coldSlotRoundTrip=false;
 if(input.coldSlotProof){
   stage('verify-cold-transfer');
   const rows=take(await a.listLoadedSlotOverrides(b.workingSlotBudget),'cold slot list').entries;
   for(const key of ['retained','deleted']){
     const expected=input.coldSlotProof[key],row=rows.find(v=>v.slotId===expected.slotId);
     ensure(row&&row.recordSha256===expected.recordSha256&&row.status===expected.status,'cold slot mismatch '+key);
     const result=await a.readLoadedSlot({slotId:row.slotId,recordSha256:row.recordSha256},b.workingSlotBudget,{loadedArchiveBudget:cfg.loadedArchiveBudget});
     ensure(key==='retained'?result.ok&&result.value.currentSession:!result.ok&&result.code==='LOADED_SLOT_EMPTY','cold slot read mismatch '+key);
   }
   coldSlotRoundTrip=true;
 }
 stage('physical-player-following-game');const first=r.inspectAutomaticTimelineRecording().value.queues.totals;for(let n=0;n<4;n++){sc.Engine.play('Orphanage Intro');await drain();}const last=r.inspectAutomaticTimelineRecording().value.queues.totals;ensure(last.captured-first.captured===4&&last.verified-first.verified===4,'UI future 4/4');return {status:'passed',coldSlotRoundTrip,environmentShownBeforeConsent:true,titleFirst:!!input.titleFirst,operationId,parentId:head.head.request.protectionId,sourceSha256:input.sourceSha256,physicalRows:source.storedAttachmentSnapshot.sidecarRows,originalNormalRecords:source.implicitRecords.length,pendingNormalRecords:counts.pendingNormalRecords,pendingWithoutSidecar:counts.pendingWithoutSidecar,domFileSelected:true,verifiedImportedSlots:importedSlots.length,sessionSha256:source.currentSession.sessionSha256,previewAndCloseVerified:true,selectionAndPreparationDidNotApply:true,separateExplicitConfirmation:true,physicalOriginalStatesShown:true,originalSourceRowsAndMetadataEqual:true,orphanNotPublished:true,completeTargetCAndSettingsProtected:true,targetCAndNativeRetained:true,sourceDifferentSettingsAdopted:true,sourceInquiryAdopted:true,currentRestored:true,futureCaptured:4,futureVerified:4,fullClone:false};
};
