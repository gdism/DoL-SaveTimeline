module.exports=async function modSlots(sourceSha){
 const a=AutoBackup2Backup,r=window.AutoBackup2Rewind,sc=SugarCube,ids=[1,2,4];
 const take=q=>{if(!q.ok)throw Error(q.code+' '+q.details?.reason+' '+q.details?.path);return q.value;};
 const by=id=>document.getElementById('ab2-'+id);
 const spans=[],longTasks=[];
 const observe=entries=>{for(const e of entries)longTasks.push({at:e.startTime,ms:e.duration});};
 const observer=typeof PerformanceObserver!=='undefined'&&PerformanceObserver.supportedEntryTypes.includes('longtask')
  ?new PerformanceObserver(list=>observe(list.getEntries())):null;
 observer?.observe({type:'longtask'});
 function stage(name,expected){
  const at=performance.now(),last=spans.at(-1);
  if(last)last.elapsedMs=at-last.at;
  spans.push({stage:name,at});
  window.__ab2EntryRestoreProgress={stage:name,at,...(expected?{expected}:{})};
 }
 function measure(name,call,asyncCall=false){
  stage(name);
  const span=spans.at(-1),start=performance.now(),value=call(),returned=performance.now();
  span.syncMs=returned-start;
  if(!asyncCall){span.totalMs=span.syncMs;return value;}
  return value.then(result=>{
   const end=performance.now();
   span.awaitMs=end-returned;span.totalMs=end-start;
   return result;
  });
 }
 function finishTiming(){
  const end=performance.now();spans.at(-1).elapsedMs=end-spans.at(-1).at;
  if(observer)observe(observer.takeRecords());
  const boundaryTasks=[];
  for(const s of spans){
   const hits=longTasks.filter(t=>t.at<s.at+s.elapsedMs&&t.at+t.ms>s.at);
   s.longestContainedTaskMs=observer?hits.filter(t=>t.at>=s.at&&t.at+t.ms<=s.at+s.elapsedMs).reduce((v,t)=>Math.max(v,t.ms),0):null;
  }
  for(const t of longTasks){
   const phases=spans.filter(s=>t.at<s.at+s.elapsedMs&&t.at+t.ms>s.at).map(s=>s.stage);
   if(phases.length>1)boundaryTasks.push({...t,phases});
  }
  return {spans,boundaryTasks,longTaskSupported:!!observer,longTaskCount:observer?longTasks.length:null,
   longestObservedTaskMs:observer?longTasks.reduce((v,t)=>Math.max(v,t.ms),0):null,
   limits:'Page performance.now durations include polling and waits. Long Tasks reports observed tasks >=50 ms, not exact blocking or cause. syncMs is call-to-return; awaitMs includes scheduled work and waits; totalMs includes both. Boundary tasks are listed separately, not attributed to individual phases. Zero means none observed; null means unsupported.'};
 }
 try{
 async function wait(test,label){
  for(let n=0;n<900;n++){
   if(test())return;
   await new Promise(f=>setTimeout(f,50));
  }
  throw Error(label+' '+by(label.includes('loaded')?'loaded-message':'backup-message')?.textContent);
 }
 const idle=()=>wait(()=>!r||(!take(r.inspectReadPriority()).realtimeBusy&&take(r.inspectAutomaticTimelineRecording()).queues.allCapturedVerified),'busy');
 window.__ab2ModExecuted=0;
 const markers={1:['(revive:eval)','window.__ab2ModExecuted++'],2:['(revive:opaque type)',1,2],4:['(revive:unknown)']};
 stage('seed');
 sc.Engine.play('Start2');for(let i=0;i<4;i++)sc.Engine.play('Orphanage Intro');
 await idle();
 if((await idb.getAllSaves()).some(v=>ids.includes(v.slot)))throw Error('Expected unoccupied test slots');
 for(const id of ids)if(!await idb.saveState(id,'AB2 isolated mod '+id))throw Error('Unable to seed');
 const db=await new Promise((resolve,reject)=>{const q=indexedDB.open(idb.dbName);q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});
 try{
  await new Promise((resolve,reject)=>{
   const tx=db.transaction('saves','readwrite'),store=tx.objectStore('saves');
   tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error||Error('fixture failed'));
   for(const id of ids){
    const q=store.get(id);
    q.onsuccess=()=>{
     const item=q.result,frames=item.data.history||item.data.delta;
     const vars=frames[0].variables;
     const colors=id===2?['red','green','blue']:['red',,'blue'];
     if(id!==1)colors.custom='extension';
     vars.outfit=[{},{},{},{colors:{under_uppercustom:colors}}];
     vars.options={...vars.options,maplebirch:{DeadwoodReblooms:{LongerCombat:markers[id]}}};
     const shared={value:id},arr=[1,,3];arr.note='extra';
     frames[0].variables.ab2ModProbe=id===1?arr:id===2?{a:shared,b:shared}:{a:shared,b:shared,arr};
     store.put(item);
    };
   }
  });
 }finally{db.close();}
 stage('inventory');
 const inventory=async()=>take(await a.enumerateSlotRevisions(['idb'])).slots.filter(s=>ids.includes(+s.slotRef.id));
 const before=await inventory();
 if(before.length!==3||before.some(s=>!s.warnings?.length||s.status!=='observed'))throw Error('Missing projected slots '+JSON._real_stringify(before));
 const paths=before.map(s=>s.warnings.find(w=>w.code==='NATIVE_ARRAY_PROJECTED')?.path);
 if(paths.some(path=>path!=='$.envelope.state.delta[0].variables.outfit[3].colors.under_uppercustom'))
  throw Error('Expected reported path '+JSON._real_stringify(paths));
 by('shell-launch').click();
 stage('open-panel');
 await wait(()=>!by('backup-refresh').disabled,'panel ready');
 stage('idle-open-panel');
 await new Promise(resolve=>setTimeout(resolve,2000));
 stage('selection-refresh');
 const row=id=>document.querySelector('[data-key="slot:idb:manual:'+id+'"]');
 by('backup-refresh').click();
 await wait(()=>ids.every(id=>row(id)&&!row(id).disabled),'selection');
 stage('selection-toggle');
 for(const id of ids)if(!row(id).checked)row(id).click();
 stage('external-original');
 const original=by('original-file'),transfer=new DataTransfer();
 transfer.items.add(new File([new Uint8Array([239,187,191,255,0,13,10])],'unknown.save'));
 original.files=transfer.files;original.dispatchEvent(new Event('change'));
 await wait(()=>!by('original-download').disabled,'external original');
 by('original-download').click();by('original-manifest').click();
 by('original-clear').click();
 stage('idb-record-copy');
 const copy=by('idb-copy');
 if(!copy||copy.disabled)throw Error('No IDB copy action');
 copy.click();await wait(()=>!copy.disabled&&copy.textContent.includes('下载'),'raw copy');
 copy.click();
 stage('custom-export');
 const create=URL.createObjectURL;let blob;
 try{
  URL.createObjectURL=function(v){blob=v;return create.call(this,v);};
  by('backup-main').click();
  await wait(()=>blob&&by('backup-main').textContent.includes('ZIP')&&!by('backup-main').disabled,'pack');
 }finally{URL.createObjectURL=create;}
 stage('custom-hash');
 const ownBytes=new Uint8Array(await blob.arrayBuffer());
 const ownSha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',ownBytes)),v=>v.toString(16).padStart(2,'0')).join('');
 stage('request-ui-download',{sha256:ownSha,bytes:ownBytes.length});
 await wait(()=>window.__modDownloadRequested,'download gesture');
 stage('read-transfer');
 const bytes=sourceSha?Uint8Array.from(atob(window.__ab2PhysicalCloneInput),c=>c.charCodeAt(0)):ownBytes;
 delete window.__ab2PhysicalCloneInput;
 const flow=a.createCloneTransfer();take(flow.configure({budgets:{},executionBudget:{}}));
 const cfg=flow.inspect().admissionBudgets,b=cfg.budgets,o={loadedArchiveBudget:cfg.loadedArchiveBudget};flow.dispose();
 stage('preview');
 const archive=take(await a.inspectPartialArchive(bytes,b.zipBudget,o));
 if(archive.sha256!==(sourceSha||ownSha))throw Error('Imported other ZIP');
 if(archive.saves.length!==3||archive.problems.length)throw Error('Preview mismatch');
 take(await a.importPartialSaves(bytes,{archiveSha256:archive.sha256,entryIds:archive.saves.map(s=>s.entryId),confirmed:true},b,o));
 const list=take(await a.listLoadedSaves({after:null,limit:50},b,o)).entries.filter(s=>s.archiveSha256===archive.sha256);
 if(list.length!==3)throw Error('Library mismatch');
 const restored=[],preservedOnly=[];
 for(const row of list){
  const id=+row.slotRef.id;stage('restore-'+id);await idle();
  const selection={loadedSaveId:row.loadedSaveId,recordSha256:row.recordSha256};
  const body=take(await a.readLoadedSave(selection,b,o));
  if(!body.sourceArchiveVerified||body.text!==archive.saves.find(s=>s.entryId===row.entryId)?.text)throw Error('body differs');
  const current=take(a.captureSessionSnapshot()).wire;
  const prepared=await a.prepareLoadedSaveRestore(selection,b,o);
  if(window.__ab2ModExecuted)throw Error('Marker executed during passive handling');
  if(id===1){
   if(prepared.ok||prepared.code!=='NATIVE_LOAD_RESTRICTED'||take(a.captureSessionSnapshot()).wire!==current)
    throw Error('Expected backup-only expression '+prepared.code);
   preservedOnly.push(id);continue;
  }
  const ready=take(prepared);
  if(take(a.captureSessionSnapshot()).wire!==current)throw Error('early apply');
  take(await a.applySessionRestore(ready.operationId));
  await idle();
  const colors=sc.State.history[0].variables.outfit[3].colors.under_uppercustom;
  if(colors[0]!=='red'||colors[1]!== (id===2?'green':null)||colors[2]!=='blue'||Object.hasOwn(colors,'custom'))
   throw Error('Outfit mismatch '+id);
  const v=sc.State.history[0].variables.ab2ModProbe;
  const arr=id===1?v:v?.arr;
  if(id!==2&&(!arr||arr[1]!==null||arr[2]!==3||Object.hasOwn(arr,'note')))throw Error('array mismatch '+id);
  if(id!==1&&(v.a.value!==id||v.b.value!==id))throw Error('alias mismatch '+id);
  sc.Engine.play('Orphanage Intro');await idle();restored.push(id);
 }
 if(window.__ab2ModExecuted||preservedOnly.length!==1||restored.length!==2)throw Error('Unexpected restoration scope');
 const after=await inventory();
 if(before.some(s=>!after.some(t=>t.slotRef.id===s.slotRef.id&&t.revision===s.revision)))throw Error('native revision changed');
 stage('loaded-ui-export');
 if(by('shell').hidden)by('shell-launch').click();
 by('tab-library').click();
 await wait(()=>list.every(v=>by('loaded-preview-'+v.loadedSaveId)),'loaded metadata');
 if(document.querySelector('#ab2-loaded-list [data-preview="ready"]'))throw Error('unexpected automatic preview');
 for(const v of list){
  const button=by('loaded-preview-'+v.loadedSaveId);
  button.click();
  await wait(()=>button.closest('.savesListRow').dataset.preview==='ready','requested loaded preview');
 }
 const first=list[0],button=by('loaded-export-'+first.loadedSaveId);
 if(!button||!button.closest('.savesListRow').querySelector('details')?.textContent.includes(first.recordSha256))
  throw Error('record details missing');
 button.click();
 await wait(()=>!by('loaded-download').parentElement.hidden,'loaded download ready');
 by('loaded-download').click();
 const exportedText=archive.saves.find(v=>v.entryId===first.entryId).text;
 const loadedSha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(exportedText))),v=>v.toString(16).padStart(2,'0')).join('');
 by('shell-close').click();
 if(!by('loaded-download').parentElement.hidden)throw Error('download retained after close');
 const snapshot=take(await measure('reexport-snapshot',()=>a.prepareLoadedLibrarySnapshot(b,o),true));
 const recheck=take(await measure('reexport-verify',()=>a.verifyLoadedLibrarySnapshot(snapshot.wire,b,o),true));
 if(recheck.entryCount!==3||recheck.archiveCount!==1||!recheck.sourceArchivesVerified||
    recheck.wireSha256!==snapshot.wireSha256||window.__ab2ModExecuted)throw Error('Loaded export failed');
 const selected=take(measure('ordinary-inspect-token',()=>a.inspectOrdinaryCurrent()));
 const captured=take(measure('ordinary-capture',()=>a.captureOrdinaryCurrent({historyDepth:'all',token:selected.token})));
 if(captured.summary.historyCount!==sc.State.history.length)throw Error('ordinary history shortened');
 const saved=take(await measure('ordinary-save-implicit',()=>a.saveCurrentImplicit({historyDepth:'all'}),true));
 const implicit=take(await measure('ordinary-read-implicit',()=>a.readImplicit(saved.backupId),true));
 if(implicit.text!==captured.text)throw Error('Implicit capture differs from ordinary capture');
 stage('legacy-text');
 if(sc.Save.slots.get(0)!==null||!sc.Save.slots.save(0,'Owned legacy'))throw Error('Cannot seed owned legacy fixture');
 const raw=localStorage.getItem(sc.Story.domId+'.saves'),compression=sc.Config.saves.useLZString;
 const legacy=take(await a.readSlot({backend:'legacy',kind:'manual',id:'0'}));
 if(!legacy.text||!raw||sc.Config.saves.useLZString!==compression)throw Error('legacy reading changed settings');
 const legacyCopy=take(await a.prepareLegacyTextCopy());
 if(JSON._real_parse(await legacyCopy.blob.text()).raw!==raw)throw Error('legacy copy differs');
 by('original-legacy').click();
 await wait(()=>!by('original-download').disabled,'legacy download');
 by('original-download').click();
 stage('one-sided');
 const owned=await new Promise((resolve,reject)=>{
  const q=indexedDB.open(idb.dbName);q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);
 });
 try{
  await new Promise((resolve,reject)=>{
   const tx=owned.transaction(['saves','details'],'readwrite');
   tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
   tx.objectStore('saves').add({slot:97,data:{orphan:true}});
   tx.objectStore('details').add({slot:98,data:{title:'details only'}});
  });
 }finally{owned.close();}
 const observed=take(await a.listBackupChoices()).slots.filter(s=>s.metadataOnly);
 const orphans=[97,98].map(id=>observed.find(s=>s.slotRef.id===String(id)));
 if(orphans[0]?.missing!=='详情'||orphans[1]?.missing!=='正文')throw Error('missing one-sided rows');
 const partial=take(await a.prepareIDBRecordCopy([97,98],null,orphans.map(s=>s.revision)));
 if(!partial.graphVerified||partial.missing.length!==2)throw Error('incorrect missing flags');
 stage('all-preservation');
 await idle();
 by('shell-launch').click();
 await wait(()=>!by('backup-all-native').disabled,'ordinary action');
 let preserved;
 try{
  URL.createObjectURL=function(v){preserved=v;return create.call(this,v);};
  by('backup-all-native').click();
  await wait(()=>!by('backup-partial').hidden&&!by('backup-all-native').disabled,'confirm IDB preservation');
  if(!by('backup-message').textContent.includes('idb:97')||!by('backup-message').textContent.includes('idb:98'))
   throw Error('Missing ordinary gaps');
  stage('all-confirm-and-prepare');
  by('backup-partial').click();
  await wait(()=>preserved&&by('backup-main').textContent.includes('ZIP')&&!by('backup-main').disabled,'preservation ZIP');
 }finally{URL.createObjectURL=create;}
 stage('all-inspect');
 const mixed=new Uint8Array(await preserved.arrayBuffer());
 const verified=take(await a.inspectFullArchive(mixed,b.zipBudget,o));
 if(verified.manifest.completion!=='partial'||verified.idbOriginals?.loadable!==false||
    ![97,98].every(id=>verified.idbOriginals.ids.includes(id))||
    verified.saves.some(s=>['97','98'].includes(s.slotRef?.id)))throw Error('Originals admitted for loading');
 const recovered=take(await a.inspectPartialArchive(mixed,b.zipBudget,o));
 if(recovered.saves.length!==verified.saves.length)throw Error('Normal subset differs');
 stage('mixed-idb-omissions');
 // One-sided 99 cannot be converted, and its structured-clone Error has no v1 graph encoding.
 const mixedDB=await new Promise((resolve,reject)=>{
  const q=indexedDB.open(idb.dbName);q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);
 });
 let mixedEvidence;
 try{
  await new Promise((resolve,reject)=>{
   const tx=mixedDB.transaction('saves','readwrite');
   tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
   tx.objectStore('saves').add({slot:99,data:{probe:new Error('isolated-99')}});
  });
  await idle();
  let packet;
  try{
   URL.createObjectURL=function(v){packet=v;return create.call(this,v);};
   stage('mixed-collect');
   by('backup-all-native').click();
   await wait(()=>!by('backup-partial').hidden&&!by('backup-partial').disabled,'mixed explicit confirmation');
   const prompt=by('backup-message').textContent;
   if(packet||!prompt.includes('idb:99')||!prompt.includes('IDB_TYPE_UNSUPPORTED'))
    throw Error('Mixed ZIP published early or missing omission reason: '+prompt);
   stage('mixed-confirm-and-prepare');
   by('backup-partial').click();
   await wait(()=>packet&&by('backup-main').textContent.includes('ZIP')&&!by('backup-main').disabled,'mixed ZIP');
  }finally{URL.createObjectURL=create;}
  stage('mixed-inspect');
  const zip=new Uint8Array(await packet.arrayBuffer()),full=take(await a.inspectFullArchive(zip,b.zipBudget,o));
  const gaps=full.manifest.missingItems,kept=full.idbOriginals?.ids;
  if(full.manifest.completion!=='partial'||full.idbOriginals?.loadable!==false||
     !verified.idbOriginals.ids.every(id=>kept.includes(id))||kept.includes(99)||
     ![97,98,99].every(id=>gaps.some(g=>g.kind==='slot'&&g.ref==='idb:'+id))||
     !gaps.some(g=>g.kind==='idb-original'&&g.ref==='idb:99'&&g.code==='IDB_TYPE_UNSUPPORTED'))
   throw Error('Incorrect mixed preservation coverage');
  stage('mixed-idb-isolation');
  const preview=take(await a.inspectPartialArchive(zip,b.zipBudget,o));
  if([full,preview].some(v=>v.saves.some(s=>['97','98','99'].includes(s.slotRef?.id))))
   throw Error('Preservation-only records entered the recovery list');
  const normal=preview.saves.find(s=>s.slotRef?.backend==='idb'&&s.slotRef.id==='2');
  if(!normal)throw Error('Mixed archive lost normal slot 2');
  take(await a.importPartialSaves(zip,{archiveSha256:preview.sha256,entryIds:[normal.entryId],confirmed:true},b,o));
  const loaded=take(await a.listLoadedSaves({after:null,limit:50},b,o)).entries.filter(s=>s.archiveSha256===preview.sha256);
  if(loaded.length!==1||loaded[0].entryId!==normal.entryId||loaded[0].slotRef?.id!=='2')
   throw Error('Mixed import crossed selection boundary');
  const unchanged=await inventory();
  if(before.some(s=>!unchanged.some(t=>t.slotRef.id===s.slotRef.id&&t.revision===s.revision)))
   throw Error('Native slot changed during mixed import');
  await new Promise((resolve,reject)=>{
   const tx=mixedDB.transaction(['saves','details'],'readonly');
   const body=tx.objectStore('saves').get(99),detail=tx.objectStore('details').get(99);
   tx.onabort=()=>reject(tx.error);
   tx.oncomplete=()=>body.result?.data?.probe?.message==='isolated-99'&&detail.result===undefined?
    resolve():reject(Error('Omitted native record changed'));
  });
  mixedEvidence={confirmed:true,kept,omitted:99,reason:'IDB_TYPE_UNSUPPORTED',loadedId:2,sha256:preview.sha256};
 }finally{mixedDB.close();}
 stage('external-zip');
 const all=by('backup-all');
 all.checked=false;all.dispatchEvent(new Event('change'));
 const rawBytes=[239,187,191,255,0,13,10];
 function chooseFile(input,file){
  const files=new DataTransfer();files.items.add(file);
  input.files=files.files;input.dispatchEvent(new Event('change'));
 }
 chooseFile(original,new File([new Uint8Array(rawBytes)],'raw.save'));
 const include=by('original-include');
 await wait(()=>!include.disabled,'external ZIP selection');
 if(include.checked)throw Error('External ZIP inclusion must be explicit');
 include.click();
 stage('external-prepare');
 let externalZip,downloaded;
 try{
  URL.createObjectURL=function(v){externalZip=v;return create.call(this,v);};
  by('backup-main').click();
  await wait(()=>externalZip&&!by('backup-main').disabled&&by('backup-main').textContent.includes('ZIP'),'external-only ZIP');
 }finally{URL.createObjectURL=create;}
 stage('external-preview');
 const extBytes=new Uint8Array(await externalZip.arrayBuffer());
 const extPreview=take(await a.inspectPartialArchive(extBytes,b.zipBudget,o));
 if(extPreview.packageVersion!==15||extPreview.saves.length||extPreview.externalOriginal?.loadable!==false)
  throw Error('External bytes appeared in ordinary recovery');
 stage('request-external-zip',{sha256:extPreview.sha256,bytes:extBytes.length});
 await wait(()=>window.__modExternalZipReady,'external disk ZIP');
 const diskZip=Uint8Array.from(atob(window.__ab2PhysicalCloneInput),c=>c.charCodeAt(0));
 delete window.__ab2PhysicalCloneInput;
 if(diskZip.length!==extBytes.length||extBytes.some((v,i)=>v!==diskZip[i]))throw Error('External ZIP disk bytes differ');
 by('original-clear').click();
 if(!by('backup-main').disabled||include.checked)throw Error('Old original selection survived clear');
 stage('external-zip-extract');
 chooseFile(by('original-zip'),new File([diskZip],'ordinary.zip'));
 const extract=by('original-extract');
 await wait(()=>!extract.disabled||by('original-extract-status').textContent.includes('无法提取'),'external verification');
 if(extract.disabled)throw Error(by('original-extract-status').textContent);
 try{
  URL.createObjectURL=function(v){downloaded=v;return create.call(this,v);};
  stage('request-extracted-original',{sha256:extPreview.externalOriginal.sha256,bytes:rawBytes.length});
  await wait(()=>window.__modExtractedReady,'extracted original disk download');
 }finally{URL.createObjectURL=create;}
 const extractedBytes=new Uint8Array(await downloaded.arrayBuffer());
 if(extractedBytes.length!==rawBytes.length||rawBytes.some((v,i)=>extractedBytes[i]!==v))
  throw Error('External bytes changed');
 by('original-extract-clear').click();
 if(!extract.disabled||window.__ab2ModExecuted)throw Error('Extraction state not isolated');
 const externalEvidence={sha256:extPreview.externalOriginal.sha256,archiveSha256:extPreview.sha256,
  byteCount:extractedBytes.length,byteEqual:true,loadable:false};
 stage('strict-session-current-only');
 await idle();
 const pickSession=document.querySelector('[data-key="current-session"]');
 if(!pickSession||pickSession.disabled||pickSession.checked)throw Error('Expected available unselected session');
 pickSession.click();
 const fallback=by('backup-current-only'),frameVars=sc.State.history[0].variables;
 const probeKey='ab2StrictSessionProbe';
 if(Object.hasOwn(frameVars,probeKey)||!Object.isExtensible(frameVars))throw Error('Session fixture collision');
 let currentPacket,diagnostic;
 try{
  URL.createObjectURL=function(v){currentPacket=v;return create.call(this,v);};
  // Only a new field in this isolated synthetic history. Both captures run
  // synchronously; remove the fixture before yielding to other game work.
  class ProbeNpc { constructor(){this.id=42;} }
  Object.defineProperty(frameVars,probeKey,{value:[new ProbeNpc()],configurable:true,enumerable:true,writable:true});
  try{
   by('backup-main').click();
   diagnostic=by('backup-message').textContent;
   if(fallback.hidden||currentPacket||!diagnostic.includes('capture-session')||
      !diagnostic.includes(probeKey+'[0]')||!by('backup-partial').hidden)
    throw Error('Expected explicit current-only offer: '+diagnostic);
   fallback.click();
  }finally{delete frameVars[probeKey];}
  await wait(()=>currentPacket&&!by('backup-main').disabled&&by('backup-main').textContent.includes('ZIP'),'current-only preparation');
 }finally{URL.createObjectURL=create;}
 const ordinaryOnly=take(await a.inspectFullArchive(new Uint8Array(await currentPacket.arrayBuffer()),b.zipBudget,o));
 if(ordinaryOnly.manifest.packageVersion!==1||ordinaryOnly.saves.length!==1||
    ordinaryOnly.saves[0].kind!=='current'||ordinaryOnly.manifest.entries.length!==1||
    ordinaryOnly.currentSession||ordinaryOnly.manifest.coverage.fullClone!==false||
    Object.hasOwn(frameVars,probeKey)||window.__ab2ModExecuted)throw Error('Unexpected current-only scope');
 const sessionOffer={stage:'capture-session',syntheticField:probeKey,explicit:true,
  sha256:ordinaryOnly.sha256,onlyCurrent:true,fullClone:false};
 stage('strict-session-retain-selection');
 const without=by('backup-without-session'),checked=key=>document.querySelector('[data-key="'+key+'"]')?.checked;
 if(!checked('current-session')||!checked('current'))throw Error('Original session selection lost');
 if(!row(2).checked)row(2).click();
 chooseFile(original,new File([new Uint8Array(rawBytes)],'retain.save'));
 await wait(()=>!include.disabled,'external retained selection');
 include.click();
 let retainedPacket;
 try{
  URL.createObjectURL=function(v){retainedPacket=v;return create.call(this,v);};
  class SelectionProbe {}
  Object.defineProperty(frameVars,probeKey,{value:[new SelectionProbe()],configurable:true,enumerable:true,writable:true});
  try{
   by('backup-main').click();
   if(without.hidden||fallback.hidden||retainedPacket||!checked('current-session')||
      !by('backup-message').textContent.includes(probeKey+'[0]'))throw Error('Missing retain-selection offer');
   without.click();
  }finally{delete frameVars[probeKey];}
  await wait(()=>retainedPacket&&!by('backup-main').disabled&&by('backup-main').textContent.includes('ZIP'),'retained selection');
 }finally{URL.createObjectURL=create;}
 const retained=take(await a.inspectFullArchive(new Uint8Array(await retainedPacket.arrayBuffer()),b.zipBudget,o));
 if(checked('current-session')||!checked('current')||!row(2).checked||!include.checked||
    retained.currentSession||retained.manifest.coverage.fullClone!==false||retained.saves.length!==2||
    !retained.saves.some(s=>s.kind==='current')||!retained.saves.some(s=>s.slotRef?.backend==='idb'&&s.slotRef.id==='2')||
    !retained.idbOriginals?.ids.includes(2)||retained.externalOriginal?.sha256!==externalEvidence.sha256||
    Object.hasOwn(frameVars,probeKey)||window.__ab2ModExecuted)throw Error('Session retry lost selected content');
 sessionOffer.retained={sha256:retained.sha256,current:true,slot:2,external:true,session:false};
 by('original-clear').click();
 all.checked=false;all.dispatchEvent(new Event('change'));
 stage('large-inventory');
 const fixtureDB=await new Promise((resolve,reject)=>{
  const q=indexedDB.open(idb.dbName);q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);
 });
 const added=5000-observed.length-1; // slot 99 was added after observation
 try{
  await new Promise((resolve,reject)=>{
   const tx=fixtureDB.transaction(['saves','details'],'readwrite');
   tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
   const saves=tx.objectStore('saves'),details=tx.objectStore('details');
   for(let i=0;i<added;i++){
    saves.add({slot:100+i,data:{probe:true}});
    details.add({slot:100+i,data:{title:'Inventory '+i,date:i}});
   }
  });
 }finally{fixtureDB.close();}
 const start=performance.now(),large=take(await a.listBackupChoices()),elapsed=performance.now()-start;
 const rows=large.slots.filter(s=>s.metadataOnly);
 if(rows.length!==5000||rows.some(v=>v.nativeBodyVerified||v.text)||!large.backends.find(v=>v.backend==='idb')?.keysChecked)
  throw Error('Incomplete inventory '+rows.length);
 await new Promise(resolve=>setTimeout(resolve,0)); // let the final measured task finish
 const coldEntries=list.map(({loadedSaveId,recordSha256,slotRef,nativeSha256})=>({
  loadedSaveId,recordSha256,id:slotRef.id,nativeSha256
 }));
 return {status:'passed',coldEntries,timing:finishTiming(),sessionOffer,externalEvidence,mixedEvidence,preservedIds:verified.idbOriginals.ids,loadedSha,inventory:{positions:rows.length,elapsedMs:elapsed},implicit:saved.status,reexport:recheck.entryCount,ordinaryHistory:captured.summary.historyCount,legacySha:legacyCopy.receipt.sha256,oneSided:partial.missing,restored,preservedOnly,ownSha,independent:!!sourceSha,expressionCalls:window.__ab2ModExecuted,paths,bytes:bytes.length,sha256:archive.sha256,nativeUnchanged:true};
 }finally{observer?.disconnect();}
};
