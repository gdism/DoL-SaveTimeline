module.exports=async function contrast(){
 const a=AutoBackup2Backup,checked=r=>{if(!r.ok)throw Error(r.code+' '+r.details?.reason);return r.value;};
 const bytes=Uint8Array.from(atob(window.__ab2PhysicalCloneInput),v=>v.charCodeAt(0));
 delete window.__ab2PhysicalCloneInput;
 const flow=a.createCloneTransfer();
 try{
  checked(flow.configure({budgets:{},executionBudget:{}}));
  checked(flow.select(bytes,'actual-combined.zip'));
  const target=checked(await a.inspectMods()),v=checked(await flow.preview()),e=v.environment;
  if(e.sourceOnly.join()!=='AutoBackup2-combined'||e.targetOnly.join()!=='AutoBackup2-backup-only'||
    e.packages.repacked.join()!=='AutoBackup2-combined'||e.targetRevision!==target.revision||
    e.orderChanged||!e.versions[0].match||!e.versions[1].match||flow.inspect().operationId||flow.inspect().canApply)
   throw Error('Combined to backup-only comparison failed');
  return {status:'passed',sourceOnly:e.sourceOnly,targetOnly:e.targetOnly,versions:e.versions,
   orderChanged:e.orderChanged,sourcePackageIncluded:true,applicationAuthorized:false};
 }finally{flow.dispose();}
};
