module.exports=async function partialRoundtrip(input){
 const a=window.AutoBackup2Backup,sc=SugarCube,by=id=>document.getElementById('ab2-'+id);
 const ensure=(b,m)=>{if(!b)throw Error(m);},pause=()=>new Promise(r=>setTimeout(r,20));
 async function wait(fn,label){for(let i=0;i<1500;i++){if(fn())return;await pause();}throw Error(label);}
 const take=r=>{ensure(r.ok,r.code+' '+r.details?.reason);return r.value;};
 const flow=a.createCloneTransfer();take(flow.configure({budgets:{},executionBudget:{}}));
 const cfg=flow.inspect().admissionBudgets,b=cfg.budgets,o={loadedArchiveBudget:cfg.loadedArchiveBudget};flow.dispose();
 sc.Engine.play('Start2');for(let i=0;i<4;i++)sc.Engine.play('Orphanage Intro');
 await wait(()=>!window.AutoBackup2Rewind?.inspectReadPriority().value.realtimeBusy,'busy');
 const inventory=async()=>JSON._real_stringify(take(await a.enumerateSlots(['idb','legacy'])).slots);
 const settings=async()=>{
   const {active,stored}=take(await a.capturePersistentRuntimeConfiguration());
   return JSON._real_stringify([take(await a.readFirstExportRecord()),active,stored]);
 };
 const originalSettings=await settings();
 const native=await inventory(),before=take(a.captureSessionSnapshot()).wire;
 const list=async()=>take(await a.listLoadedSaves({after:null,limit:50},b,o)).entries;
 if(input.phase==='seed'){
   by('import-open').click();
   const settle=()=>wait(()=>by('import-panel').dataset.active==='false','import busy');
   for(const source of input.packages){
     const dt=new DataTransfer(),bytes=Uint8Array.from(atob(source),v=>v.charCodeAt(0));
     ensure(!(await a.inspectFullArchive(bytes,b.zipBudget,o)).ok,'mixed archive accepted as strict');
     dt.items.add(new File([bytes],'fixture.zip'));by('import-file').files=dt.files;
     by('import-file').dispatchEvent(new Event('change'));await settle();
     for(let n=0;n<3;n++){
       by('import-partial-preview').click();await settle();
       const boxes=by('import-panel').querySelectorAll('input[type=checkbox][value]:not([value="on"])');
       ensure(boxes.length===1,'preview '+by('import-message').textContent+' '+by('import-partial-result').textContent);
       boxes[0].click();
       if(!n){by('import-cancel').click();ensure(by('import-partial-confirm').hidden,'cancel');continue;}
       by('import-partial-confirm').click();await settle();
       ensure(by('import-partial-result').textContent.includes('新增 '+(n===1?1:0)),by('import-message').textContent);
     }
   }
 }else if(input.phase==='target')take(await a.importLoadedLibrarySnapshot(input.wire,{wireSha256:input.wireSha256},b,o));
 const rows=await list();
 ensure(rows.length===2&&rows.every(x=>x.nativeSha256===input.sha256&&x.format==='ab2-partial-save-v1'),'partial rows');
 ensure(originalSettings===await settings()&&before===take(a.captureSessionSnapshot()).wire&&native===await inventory(),'receive changed game');
 if(input.phase==='seed')return {status:'passed',count:rows.length};
 by('loaded-open').click();by('loaded-refresh').click();
 for(const row of rows){
 const preLoad=take(a.captureSessionSnapshot()).wire;
 const load='loaded-load-'+row.loadedSaveId;
 await wait(()=>by(load),'slot missing');ensure(by('loaded-list').textContent.includes('部分导入普通档'),'partial source missing');by(load).click();
 const phase=()=>by('loaded-panel').dataset.phase;
 await wait(()=>['ready','error'].includes(phase()),'protection timeout');
 ensure(phase()==='ready'&&by('loaded-commit').disabled&&preLoad===take(a.captureSessionSnapshot()).wire,by('loaded-message').textContent);
 by('loaded-confirm').click();by('loaded-commit').click();
 await wait(()=>['done','error'].includes(phase()),'load timeout');
 ensure(phase()==='done'&&sc.State.variables.ab2MigratedStep==='1a5fc9d4-e0cf-405e-b617-8cc1b3856f16',by('loaded-message').textContent);
 sc.Engine.play(sc.State.passage);
 await wait(()=>!window.AutoBackup2Rewind?.inspectReadPriority().value.realtimeBusy,'recording');
 ensure(native===await inventory()&&sc.Save.serialize(),'play or isolation');
 }
 const result={status:'passed',count:rows.length,loaded:rows.length,protectedLoad:true,continued:true};
 if(input.phase==='cold'){const snap=take(await a.prepareLoadedLibrarySnapshot(b,o));result.wire=snap.wire;result.wireSha256=snap.wireSha256;}
 return result;
};
