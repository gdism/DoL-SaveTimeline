// Owned healthy native file; reference parsing below is the game's parser on our generated test bytes only.
module.exports=async function nativeSaveRestore(phase,previous,mode){
 const api=window.AutoBackup2Backup,sc=window.SugarCube;if(!api&&mode==='legacy')throw Error('Backup module missing');if(!api)return {status:'passed',backupAbsent:true};const S=sc.State,E=sc.Engine,pause=ms=>new Promise(r=>setTimeout(r,ms)),ensure=(v,m)=>{if(!v)throw Error(m);},text=JSON._real_stringify.bind(JSON),hash=async w=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(w))),b=>b.toString(16).padStart(2,'0')).join(''),cap=()=>{const r=api.captureSessionSnapshot();ensure(r.ok,'Complete capture failed '+text(r));return r.value.wire;},mark=stage=>window.__ab2EntryRestoreProgress={stage,at:performance.now()};
 async function prepareArchive(file){
  // Owned standard ZIP STORE fixture, separate from the product's ZIP writer.
  const encoder=new TextEncoder(),entryId=crypto.randomUUID(),raw=JSON._real_parse(window.LZString.decompressFromBase64(file)),game=api.inspectGame().value,mods=await api.inspectMods();ensure(mods.ok,'Owned loader metadata unavailable');const nativeSha256=await hash(file),path='saves/current/'+entryId+'.save',manifest={packageVersion:1,producerVersion:'owned-fixture',createdAt:new Date().toISOString(),requestId:crypto.randomUUID(),selection:{saves:[{kind:'current'}],mods:null},completion:'complete',coverage:{scope:'selected-content',fullClone:false},continuity:{state:'not-provided',path:null},environment:{gameVersion:game.gameVersion,engineVersion:game.engineVersion,loaderVersion:mods.value.loaderVersion},entries:[{entryId,kind:'current-save',path,bytes:encoder.encode(file).length,sha256:nativeSha256,formatVersion:'dol-native-save-v1',historyCount:(raw.state.history||raw.state.delta).length,activeIndex:raw.state.index}],warnings:[],missingItems:[]};
  const files=[{path:'manifest.json',body:text(manifest)},{path,body:file}].map(f=>({name:encoder.encode(f.path),body:encoder.encode(f.body)})),size=22+files.reduce((n,f)=>n+76+2*f.name.length+f.body.length,0),zip=new Uint8Array(size),view=new DataView(zip.buffer),u16=(a,v)=>view.setUint16(a,v,true),u32=(a,v)=>view.setUint32(a,v,true);let offset=0;
  for(const f of files){let crc=0xffffffff;for(const b of f.body){crc^=b;for(let i=0;i<8;i++)crc=crc&1?(crc>>>1)^0xedb88320:crc>>>1;}f.crc=(crc^0xffffffff)>>>0;f.offset=offset;u32(offset,0x04034b50);u16(offset+4,20);u16(offset+6,0x800);u16(offset+12,33);u32(offset+14,f.crc);u32(offset+18,f.body.length);u32(offset+22,f.body.length);u16(offset+26,f.name.length);zip.set(f.name,offset+30);zip.set(f.body,offset+30+f.name.length);offset+=30+f.name.length+f.body.length;}
  const central=offset;for(const f of files){u32(offset,0x02014b50);u16(offset+4,20);u16(offset+6,20);u16(offset+8,0x800);u16(offset+14,33);u32(offset+16,f.crc);u32(offset+20,f.body.length);u32(offset+24,f.body.length);u16(offset+28,f.name.length);u32(offset+42,f.offset);zip.set(f.name,offset+46);offset+=46+f.name.length;}u32(offset,0x06054b50);u16(offset+8,files.length);u16(offset+10,files.length);u32(offset+12,offset-central);u32(offset+16,central);
  const archiveSha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',zip)),b=>b.toString(16).padStart(2,'0')).join(''),selected={archiveSha256,entryId,nativeSha256},budget={maxEntries:4,maxArchiveBytes:8388608,maxEntryBytes:8388608,maxMs:60000},before={history:S.history,variables:S.variables,index:S.activeIndex,marker:S.variables.ab2NativeChanged},bad=await api.prepareFullArchiveNativeRestore(zip,{...selected,nativeSha256:'f'.repeat(64)},budget);ensure(bad.code==='TARGET_CHANGED'&&bad.details.stateApplied===false&&S.history===before.history&&S.variables===before.variables&&S.activeIndex===before.index&&S.variables.ab2NativeChanged===before.marker,'Changed archive selection prepared/applied state '+text({bad,sameHistory:S.history===before.history,sameVariables:S.variables===before.variables,sameIndex:S.activeIndex===before.index}));const r=await api.prepareFullArchiveNativeRestore(zip,selected,budget);ensure(r.ok&&r.value.archiveSha256===archiveSha256&&r.value.archiveEntryId===entryId&&r.value.archiveNativeSha256===nativeSha256&&!r.value.fullGameClone&&!r.value.settingsApplied&&!r.value.slotsWritten&&!r.value.modsInstalled&&!r.value.continuityApplied,'Archive protected selection differs '+text(r));return r;
 }
 async function prepareFile(file){
  if(mode==='archive')return prepareArchive(file);if(mode!=='ui')return api.prepareNativeSaveRestore(file);
  document.getElementById('ab2-native-restore-open').click();const input=document.getElementById('ab2-native-restore-file'),panel=document.getElementById('ab2-native-restore-panel'),dt=new DataTransfer();dt.items.add(new File([file],'owned-native.save',{type:'text/plain'}));input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));
  for(let i=0;i<500&&panel.dataset.phase!=='selected';i++)await pause(10);ensure(panel.dataset.phase==='selected'&&document.getElementById('ab2-native-restore-apply').hidden,'File selection applied or failed');document.getElementById('ab2-native-restore-prepare').click();
  for(let i=0;i<5000&&panel.dataset.phase==='preparing';i++)await pause(10);ensure(panel.dataset.phase==='ready','UI prepare failed '+document.getElementById('ab2-native-restore-message').textContent);
  const d=panel.dataset;return {ok:true,value:{operationId:d.operationId,targetNativeSha256:d.targetNativeSha256,nativeHistoryCount:Number(d.nativeHistoryCount),nativeLoadHooksExecuted:d.nativeLoadHooksExecuted==='true',migrationsExecuted:d.migrationsExecuted==='true'}};
 }
 async function applyFile(id){
  if(mode!=='ui')return api.applySessionRestore(id);const panel=document.getElementById('ab2-native-restore-panel');ensure(panel.dataset.operationId===id,'UI preparation ticket differs');document.getElementById('ab2-native-restore-apply').click();
  for(let i=0;i<5000&&panel.dataset.phase==='applying';i++)await pause(10);ensure(panel.dataset.phase==='done','UI apply failed '+document.getElementById('ab2-native-restore-message').textContent);const receipt=await api.inspectRecoveryJob(id);ensure(receipt.ok&&receipt.value.job.phase==='application-applied','UI success receipt missing');return {ok:true,value:{operationId:id,stateApplied:panel.dataset.stateApplied==='true',receiptVerified:panel.dataset.receiptVerified==='true',targetSha256:receipt.value.job.application.targetSha256,appliedSnapshotSha256:receipt.value.job.application.resultSha256}};
 }
 window.AutoBackup2Rewind?.cancelAutomaticTimelineRecording();for(let i=0;i<1000&&window.AutoBackup2Rewind?.inspectReadPriority().value?.realtimeBusy;i++)await pause(10);
 E.play('Start2');for(let i=0;i<4;i++)E.play('Orphanage Intro');for(let i=0;i<100&&!S.variables.weatherObj?.starSeed;i++)await pause(20);ensure(E.isIdle()&&!document.querySelector('#passages .error'),'Healthy native source unavailable');
 async function migrated(file,resume){
  const key='dolAutoBackup.backups.v1',backend='localStorage';
  const raw=text([{id:1,ts:1,days:null,passage:'Start',saveName:'owned',app:'1.0.0',mode:'implicit',size:file.length,text:file}]);
  if(!resume){ensure(localStorage.getItem(key)===null,'legacy source exists');localStorage.setItem(key,raw);}
  ensure(localStorage.getItem(key)===raw,'legacy source changed');
  for(let n=0;n<3000&&window.AutoBackup2Rewind?.inspectReadPriority().value.realtimeBusy;n++)await pause(20);
  const page=await api.readLegacyBackupPage({backend});ensure(page.ok,'legacy page '+page.code);
  const {id,recordSha256,nativeSha256}=page.value.entries[0],q={backend,id,recordSha256,nativeSha256};
  const initial=await api.inspectLegacyMigration(q);
  ensure(initial.ok&&initial.value.nativeBodyMigrated===resume,'legacy receipt '+text(initial).slice(0,240));
  const saved=await api.migrateLegacyBackup(q,true);
  ensure(saved.ok&&saved.value.nativeBodyMigrated,'migration '+text(saved).slice(0,240));
  if(resume)ensure(previous.migration.backupId===saved.value.backupId,'duplicate migration');
  const read=await api.readImplicit(saved.value.backupId);
  ensure(read.ok&&read.value.text===file&&localStorage.getItem(key)===raw,'migration readback');
  return {file:read.value.text,receipt:saved.value};
 }
 if(phase==='resume'){
  const reread=mode==='legacy'?await migrated(previous.nativeText,true):null;
  if(reread)for(const key of ['requestId','backupId','recordSha256','nativeSha256'])ensure(reread.receipt[key]===previous.migration[key],'migration identity '+key);
  const receipt=await api.inspectRecoveryJob(previous.successOperationId);ensure(receipt.ok&&receipt.value.job.phase==='application-applied','Applied receipt missing after page reload');const p=await prepareFile(reread?.file??previous.nativeText);ensure(p.ok,'Reload native prepare failed '+text(p));const safe=await api.readSafetyCopy(p.value.operationId);ensure(safe.ok&&safe.value.usable,'Reload protection unavailable');const applied=await applyFile(p.value.operationId),current=cap(),currentSha=await hash(current);ensure(applied.ok&&applied.value.stateApplied&&applied.value.receiptVerified&&applied.value.targetSha256===previous.targetSha&&S.variables.ab2NativeTarget===11&&S.history.length===previous.nativeHistoryCount&&S.activeIndex===previous.nativeIndex&&currentSha===applied.value.appliedSnapshotSha256,'Reload native target comparison '+text({applied,expectedTargetSha:previous.targetSha,currentSha,currentChars:current.length,marker:S.variables.ab2NativeTarget,currentNativeSha:p.value.targetNativeSha256,expectedNativeSha:await hash(previous.nativeText)}));let exported;
  if(reread){
   S.variables.ab2MigratedStep=crypto.randomUUID();E.play(S.passage);
   const body=sc.Save.serialize();
   exported={body,marker:S.variables.ab2MigratedStep,index:S.activeIndex,sha256:await hash(body)};
  }
  return {status:'passed',exported,pageReloadReceiptVerified:true,newPreparationRequired:true,protectedNativeApply:true,synchronousCompleteTargetVerified:true,exactStateAfterAwait:currentSha===applied.value.appliedSnapshotSha256,currentSha,sourceNativeSha256:p.value.targetNativeSha256};
 }
 mark('native-file-reference');for(let i=0;i<4;i++)E.play(S.passage);S.goTo(S.history.length-2);E.show();S.variables.ab2NativeTarget=11;E.play(S.passage);E.play(S.passage);S.goTo(S.history.length-2);E.show();const original=sc.Save.serialize(),migration=mode==='legacy'?await migrated(original,false):null,file=migration?.file??original;ensure(window.LZString.decompressFromBase64(file).includes('ab2NativeTarget'),'Owned marker never entered native file');
 // Independent reference uses the game's ordinary loader on our generated file.
 const native=JSON._real_parse(window.LZString.decompressFromBase64(file)),history=native.state.history||native.state.delta,index=native.state.index;
 ensure(sc.Save.deserialize(file)!==null,'Independent native reference failed');
 for(let i=0;i<100&&!S.variables.weatherObj?.starSeed;i++)await pause(20);ensure(S.variables.weatherObj?.starSeed,'Independent native weather initialization incomplete');
 function comparable(wire){
  const value=JSON._real_parse(wire),clean=variables=>{if(variables?.saveDetails)delete variables.saveDetails.loadTime;return variables;};
  value.native.frames=value.native.frames.map(w=>{const frame=JSON._real_parse(w);clean(frame.moment.variables);return frame;});
  value.active.variablesWire=JSON._real_parse(value.active.variablesWire);clean(value.active.variablesWire.variables);
  return text(value);
 }
 const referenceLoadCount=S.variables.saveDetails?.loadCount;
 const target=cap(),targetSha=await hash(file);E.play(S.passage);const continuation=cap();S.variables.ab2NativeChanged=33;const changed=cap();let saveCount=0,loadCount=0;const save=()=>saveCount++,load=()=>loadCount++;sc.Save.onSave.add(save);sc.Save.onLoad.add(load);
 try{
  mark('native-file-protection');const p=await prepareFile(file);ensure(p.ok,'Native prepare failed '+text(p));ensure(p.value.targetNativeSha256===await hash(file)&&!p.value.nativeLoadHooksExecuted&&!p.value.migrationsExecuted,'Native prepare provenance facts differ');const safe=await api.readSafetyCopy(p.value.operationId),atPrepared=cap();if(!(safe.ok&&safe.value.usable&&safe.value.copy.wire===atPrepared)){const w=safe.value?.copy?.wire||'',i=[...atPrepared].findIndex((c,i)=>c!==w[i]);throw Error('Complete protection timing comparison '+text({ok:safe.ok,sameEarlier:w===changed,sameCurrent:w===atPrepared,copyChars:w.length,currentChars:atPrepared.length,differenceAt:i,copy:w.slice(Math.max(0,i-100),i+180),current:atPrepared.slice(Math.max(0,i-100),i+180)}));}const protectedCurrent=safe.value.copy.wire;
  const loadStarted=Date.now(),result=await applyFile(p.value.operationId),actual=cap(),expectedComparable=comparable(target),actualComparable=comparable(actual);if(!(result.ok&&result.value.stateApplied&&result.value.receiptVerified&&actualComparable===expectedComparable)){const stable=v=>Array.isArray(v)?v.map(stable):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])])):v,semantic=w=>{const v=JSON._real_parse(w);v.native.frames=v.native.frames.map(f=>JSON._real_parse(f));v.active.variablesWire=JSON._real_parse(v.active.variablesWire);return text(stable(v));},i=[...expectedComparable].findIndex((c,i)=>c!==actualComparable[i]);throw Error('Protected native target comparison '+text({result,semanticEqual:semantic(target)===semantic(actual),expectedChars:target.length,actualChars:actual.length,differenceAt:i,expected:expectedComparable.slice(Math.max(0,i-100),i+200),actual:actualComparable.slice(Math.max(0,i-100),i+200)}));}ensure(S.variables.saveDetails.loadTime instanceof Date&&+S.variables.saveDetails.loadTime>=loadStarted&&+S.variables.saveDetails.loadTime<=Date.now()&&S.variables.saveDetails.loadCount===referenceLoadCount,'Native load-time/count semantics differ');E.play(S.passage);ensure(comparable(cap())===comparable(continuation),'Native PRNG continuation differs');
  const undo=await api.prepareSessionRestore(safe.value.copy.wire);ensure(undo.ok,'Native restore undo protection refused');const undone=await api.applySessionRestore(undo.value.operationId);ensure(undone.ok&&cap()===protectedCurrent,'Native restore undo differs');
  const stale=await api.prepareNativeSaveRestore(file);ensure(stale.ok,'Stale native prepare refused');S.variables.ab2NativeNewer=91;const before=cap(),refused=await api.applySessionRestore(stale.value.operationId);ensure(refused.code==='SOURCE_CHANGED'&&!refused.details.applicationAttempted&&cap()===before,'Stale native restore overwrote progress');
  const c=new AbortController();c.abort();const cancelled=await api.prepareNativeSaveRestore(file,{signal:c.signal});ensure(cancelled.code==='CANCELLED','Cancelled native file accepted');if(mode==='ui'){const ticket=await prepareFile(file),unchanged=cap();document.getElementById('ab2-native-restore-cancel').click();ensure(document.getElementById('ab2-native-restore-panel').dataset.phase==='cancelled'&&document.getElementById('ab2-native-restore-apply').hidden&&cap()===unchanged,'UI ready cancellation changed state or kept confirmation');const kept=await api.readSafetyCopy(ticket.value.operationId);ensure(kept.ok&&kept.value.usable,'UI cancellation deleted the durable protection');}const variants=[];
  let heldSave=null;const hold=save=>{heldSave=save;};sc.Save.onLoad.add(hold);
  try{
   for(const metadata of [null,false,{}]){
    const raw=JSON._real_parse(window.LZString.decompressFromBase64(file));raw.metadata=metadata;
    const body=window.LZString.compressToBase64(text(raw)),variant=body+window.LZString.compressToBase64(text({[sc.Story.domId]:body.length}));
    const beforeHooks=loadCount,prepared=await api.prepareNativeSaveRestore(variant);
    ensure(prepared.ok&&loadCount===beforeHooks,'Variant preview executed load hooks '+text(prepared));
    const applied=await api.applySessionRestore(prepared.value.operationId),job=await api.inspectRecoveryJob(prepared.value.operationId);
    ensure(applied.ok&&applied.value.nativeLoadCompleted&&applied.value.nativeLoadHooksExecuted&&loadCount===beforeHooks+1&&
     job.ok&&job.value.job.schemaVersion===3&&job.value.job.application.targetKind==='native-save'&&
     job.value.job.application.targetSha256===await hash(variant)&&job.value.job.application.resultSha256===applied.value.appliedSnapshotSha256&&
     text(heldSave.metadata)===text(metadata)&&S.variables.ab2NativeTarget===11,'Variant native load or cleanup failed '+text({applied,job}));
    variants.push(metadata===null?'null':metadata===false?'false':'object');
   }
  }finally{sc.Save.onLoad.delete(hold);}
  ensure(saveCount===0&&loadCount===4,'Native loads must run once each and must not run save hooks');
  return {status:'passed',migration:migration?.receipt,archiveSelectionUsed:mode==='archive',playerUIUsed:mode==='ui',playerReadyCancelVerified:mode==='ui',successOperationId:p.value.operationId,nativeText:file,targetSha,nativeHistoryCount:history.length,nativeIndex:index,fullNativeHistory:true,targetMatchesIndependentNativeReference:true,completeProtectionVerified:true,nativeContinuationEqual:true,protectedUndoVerified:true,staleRefused:true,cancelled:true,nativeSaveCallbacks:saveCount,nativeLoadCallbacks:loadCount,nativeMetadataVariants:variants,scope:'Reviewed current-version QC1 ordinary native load with onLoad; page reload is not a new process'};
 }finally{sc.Save.onSave.delete(save);sc.Save.onLoad.delete(load);}
};
