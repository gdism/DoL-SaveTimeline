// Only the test runner's fresh origin with a single owned package is eligible.
module.exports=async function removal({client,waitFor,digest,combined,standalone}){
 async function swap(from,to){
  const install=async(oldName,nextName,base64)=>{
   const c=modUtils.getModLoadController();
   const boot=await c.checkModZipFileIndexDB(base64);
   if(boot.name!==nextName||!modUtils.getMod(oldName)||(await c.listModIndexDB()).length!==1)
    throw Error('Unexpected test installation');
   await c.removeModIndexDB(oldName);
   if((await c.listModIndexDB()).length)throw Error('Old test package still present');
   await c.addModIndexDB(nextName,base64);
  };
  await client.evaluate('('+install.toString()+')('+[from.name,to.name,to.base64].map(v=>JSON.stringify(v)).join(',')+')');
  await client.send('Page.reload',{ignoreCache:true});
  await waitFor(client,'!!window.SugarCube?.State && !!window.modUtils?.getMod('+JSON.stringify(to.name)+')',45);
  const source=await client.evaluate('modUtils.getModAndFromInfo('+JSON.stringify(to.name)+').mod.cache.scriptFileItems.items');
  if(source.length!==1||digest(source[0].content)!==to.sha)throw Error('Unexpected module after swap');
 }
 const seed=async()=>{
  const r=AutoBackup2Rewind,sc=SugarCube;
  sc.Engine.play('Start2');sc.Engine.play('Orphanage Intro');
  for(let i=0;i<3000;i++){
   const v=r.inspectAutomaticTimelineRecording().value,id=v.currentRecording?.lastVerified?.nodeId;
   if(id&&v.queues.allCapturedVerified)return {id,sha:(await r.readTimelineNode(id)).value.resultSha256};
   await new Promise(f=>setTimeout(f,20));
  }
  throw Error('No verified node before module change');
 };
 const node=await client.evaluate('('+seed.toString()+')()');
 await swap(combined,standalone);
 const inspect=async()=>{
  if(window.AutoBackup2Rewind||!window.AutoBackup2Backup)throw Error('Expected standalone backup');
  const a=AutoBackup2Backup,flow=a.createCloneTransfer();
  try{
   if(!flow.configure({budgets:{},executionBudget:{}}).ok)throw Error('No default budgets');
   const b=flow.inspect().admissionBudgets.budgets;
   const presence=await a.inspectRewindPersistentPresence();
   const result=await a.prepareCloneContentExport({requestId:crypto.randomUUID(),attachmentBudgets:b.attachmentBudgets,
    liveTimelineBudgets:b.liveTimelineBudgets,runtimeLogBudget:{maxEntries:20000,maxBytes:16777216}});
   if(!presence.ok||presence.value.state==='verified-absent'||result.ok||result.code!=='REWIND_DATA_UNAVAILABLE')
    throw Error('Unexpected residual library result '+presence.code+' '+result.code);
   return {presence:presence.value.state,refusal:result.code};
  }finally{flow.dispose();}
 };
 const check=await client.evaluate('('+inspect.toString()+')()');
 await swap(standalone,combined);
 const restored=await client.evaluate('AutoBackup2Rewind.readTimelineNode('+JSON.stringify(node.id)+')');
 if(!restored.ok||restored.value.resultSha256!==node.sha)throw Error('Original timeline node changed');
 return {status:'passed',...check,node,originalNodeVerified:true,standaloneScript:standalone.sha,combinedScript:combined.sha};
};
