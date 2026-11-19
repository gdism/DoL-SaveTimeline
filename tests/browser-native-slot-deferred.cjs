module.exports=async function(){
 const api=window.AutoBackup2Backup,original=IDBFactory.prototype.open,game=api.captureSessionSnapshot();
 if(!game.ok)throw Error('Initial session unavailable');
 let opens=0,gets=0;const args={get operationId(){gets++;throw Error('Deferred input evaluated');}};
 try{
  IDBFactory.prototype.open=function(...a){opens++;return original.apply(this,a);};
  const idb=await api.importIdbSlotsFromCloneProtection(args,args,args),legacy=await api.importLegacySlotsFromCloneProtection(args,args,args);
  const after=api.captureSessionSnapshot();
  for(const r of [idb,legacy])if(r.ok||r.code!=='FEATURE_DEFERRED'||r.details.persistentDataWritten!==false||r.details.stateApplied!==false)throw Error('Writer was not deferred');
  if(opens||gets||!after.ok||after.value.wire!==game.value.wire)throw Error('Deferred writer performed work');
  return {status:'passed',idbCode:idb.code,legacyCode:legacy.code,noDatabaseOpen:true,noCallerGetterAccess:true,sessionUnchanged:true,fullClone:false};
 }finally{IDBFactory.prototype.open=original;}
};
