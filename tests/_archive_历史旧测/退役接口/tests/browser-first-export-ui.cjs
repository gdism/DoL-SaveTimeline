module.exports=async function firstExportUI(phase,profile,previewInput){
 const a=AutoBackup2Backup,by=id=>document.getElementById('ab2-first-export-'+id),ensure=(v,m)=>{if(!v)throw Error(m);},pause=ms=>new Promise(f=>setTimeout(f,ms));
 for(let n=0;n<1000;n++){if(by('panel')&&by('panel').dataset.active==='false')break;await pause(10);}ensure(by('panel'),'first UI missing');const before=a.captureSessionSnapshot().value.wire;
 const sc=SugarCube,bar=document.getElementById('ui-bar'), stowed=()=>bar.classList.contains('stowed');
 if(phase==='seed'){
  await idb.setItem(2,sc.State.marshalForSave(),{id:sc.Config.saves.id,idx:1,title:'Owned Start slot',date:Date.now(),metadata:{saveId:54321}});
  return {status:'passed',seeded:2};
 }
 const title=sc.State.passage,allowed=sc.Config.saves.isAllowed();
 ensure(title==='Start'&&(await idb.getAllSaves()).length>0,'expected Start with existing saves: '+title);
 if(phase!=='resume'){
  sc.Dialog.close();
  if(!stowed())document.getElementById('ui-bar-toggle').click();
  await pause(500);ensure(stowed(),'cannot stow');
 }
 if(phase==='start'){ensure(!by('panel').hidden&&by('panel').querySelector('p').textContent==='是否先进行一次全量备份以保证存档安全？','first question missing or counts added');by('import').click();ensure(!document.getElementById('ab2-import-panel').hidden,'same-page import did not open');await pause(500);const expanded=!stowed(),focused=document.activeElement.id;ensure(expanded&&focused==='ab2-import-file','import visibility '+focused);
 let previewResult=null,protectionResult=null;
 if(previewInput){
  const ui=id=>document.getElementById('ab2-import-'+id),dt=new DataTransfer();
  dt.items.add(new File([Uint8Array.from(atob(previewInput),c=>c.charCodeAt(0))],'start.zip'));
  ui('file').files=dt.files;ui('file').dispatchEvent(new Event('change'));
  for(let i=0;i<500&&ui('preview').disabled;i++)await pause(10);
  ui('preview').click();
  for(let i=0;i<2000&&ui('panel').dataset.active==='true';i++)await pause(10);
  previewResult=ui('preview-result').textContent;
  ensure(previewResult.includes('槽位 1 份')&&previewResult.includes('缺件包')&&ui('apply').disabled&&!ui('panel').dataset.protectionId,'preview failed '+ui('message').textContent);
  ui('extras').value='keep';ui('collision').click();
  ensure(!ui('prepare').disabled,'prepare unavailable');
  ui('prepare').click();
  for(let i=0;i<3000&&ui('panel').dataset.active==='true';i++)await pause(10);
  protectionResult=ui('message').textContent;
  ensure(protectionResult.includes('无法完整保护')&&ui('apply').disabled,'protection result '+protectionResult);
 }
 const r=await a.readFirstExportRecord();ensure(r.ok&&r.value.state==='unrecorded','import click forged answer');document.getElementById('ab2-import-close').click();ensure(a.captureSessionSnapshot().value.wire===before,'import changed current');return {status:'passed',title,allowed,expanded,focused,previewResult,protectionResult,samePageImport:true,noAnswerForged:true,currentUnchanged:true};}
 const expected=profile==='backup-only'?'accepted':'dismissed';
 if(phase==='answer'){ensure(!by('panel').hidden,'no answer before reload suppressed prompt');by(profile==='backup-only'?'yes':'close').click();for(let n=0;n<1000;n++){if(by('panel').hidden)break;await pause(10);}const r=await a.readFirstExportRecord();ensure(r.ok&&r.value.record.firstExport.answer===expected&&by('panel').hidden,'real answer not recorded');
 let proof=null;
 if(expected==='accepted'){
  const full=id=>document.getElementById('ab2-full-export-'+id);
  await pause(500);
  for(let n=0;n<4000&&full('panel').dataset.active==='true';n++)await pause(10);
  proof={title,allowed,expanded:!stowed(),focused:document.activeElement.id,...full('panel').dataset,message:full('message').textContent.slice(0,240)};
  ensure(proof.expanded&&proof.focused==='ab2-full-export-message'&&proof.resultCode==='CAPTURE_RESTRICTED'&&full('download').disabled&&!full('saved-only').hidden,'Start export '+JSON._real_stringify(proof));
  full('saved-only').click();
  const main=document.getElementById('ab2-backup-main'),msg=document.getElementById('ab2-backup-message');
  for(let n=0;n<2000&&main.disabled;n++)await pause(10);
  ensure(main.textContent==='下载 ZIP'&&msg.textContent.includes('缺件包已准备'),'partial ZIP '+msg.textContent);
  proof.savedOnly=msg.textContent;
  full('close').click();
 }
 ensure(a.captureSessionSnapshot().value.wire===before,'answer changed current');return {status:'passed',actualAnswer:expected,forcedExportOnAccept:expected==='accepted',proof,currentUnchanged:true};}
 ensure(phase==='resume','unknown phase');const r=await a.readFirstExportRecord();ensure(r.ok&&r.value.record.firstExport.answer===expected&&by('panel').hidden,'reload reasked or lost actual answer');ensure(document.getElementById('ab2-full-export-panel').hidden,'reload automatically exported');
 if(profile==='backup-only'){
  await new Promise((resolve,reject)=>{
   const q=indexedDB.open('AutoBackup2.RuntimeSettings',1);
   q.onupgradeneeded=()=>q.result.createObjectStore('configurations',{keyPath:'scope'});
   q.onerror=()=>reject(q.error);
   q.onsuccess=()=>{
    const db=q.result,tx=db.transaction('configurations','readwrite');
    tx.oncomplete=()=>{db.close();resolve();};
    tx.onabort=()=>{db.close();reject(tx.error);};
    tx.objectStore('configurations').add({scope:'rewind|'+sc.Config.saves.id});
   };
  });
  const full=id=>document.getElementById('ab2-full-export-'+id);
  full('open').click();full('prepare').click();
  for(let i=0;i<2000&&full('panel').dataset.active==='true';i++)await pause(10);
  ensure(full('panel').dataset.resultCode==='REWIND_DATA_UNAVAILABLE'&&full('download').disabled&&!full('saved-only').hidden,'residual not protected '+full('message').textContent);
  full('saved-only').click();
  const main=document.getElementById('ab2-backup-main'),msg=document.getElementById('ab2-backup-message');
  for(let i=0;i<2000&&main.disabled;i++)await pause(10);
  ensure(msg.textContent.includes('缺件包已准备')&&main.textContent==='下载 ZIP','residual partial '+msg.textContent);
 }
 return {status:'passed',residualOfferVerified:profile==='backup-only',askedOncePreserved:true,noAutomaticExport:true,actualAnswer:expected};
};
