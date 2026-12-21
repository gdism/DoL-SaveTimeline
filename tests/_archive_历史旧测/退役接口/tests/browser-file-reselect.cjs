module.exports=async function reselect(){
 const by=k=>document.getElementById('ab2-import-'+k),pause=()=>new Promise(r=>setTimeout(r,25));
 const bytes=Uint8Array.from(atob(window.__ab2PhysicalCloneInput),c=>c.charCodeAt(0));delete window.__ab2PhysicalCloneInput;
 const create=()=>{const dt=new DataTransfer();dt.items.add(new File([bytes],'owned-full-physical.zip',{type:'application/zip'}));return dt;};
 const dt=create(),stages=[];
 async function select(list,stage){
  window.__ab2EntryRestoreProgress={stage,at:performance.now()};
  const f=by('file');f.files=list;f.dispatchEvent(new Event('change',{bubbles:true}));
  for(let n=0;n<400&&by('panel').dataset.active==='true';n++)await pause();
  const info={stage,count:f.files.length,phase:by('panel').dataset.phase,active:by('panel').dataset.active};
  stages.push(info);return info;
 }
 by('open').click();const original=dt.files;
 const first=await select(original,'initial');
 if(first.phase!=='selected')throw Error('initial '+first.phase);
 by('preview').click();
 for(let n=0;n<4800&&by('preview').disabled;n++)await pause();
 if(!by('preview-result').textContent.includes('只读核验通过'))throw Error(by('message').textContent);
 by('close').click();
 const oldCount=original.length,transferCount=dt.files.length;
 by('open').click();
 await select(original,'same-list');await select(dt.files,'same-transfer');
 const fresh=await select(create().files,'fresh-transfer');
 if(stages.some(s=>s.phase!==(s.count?'selected':'idle'))||fresh.phase!=='selected'||by('panel').dataset.operationId)throw Error('fresh-file read failed');
 by('close').click();
 return {status:'passed',oldCount,transferCount,stages};
};
