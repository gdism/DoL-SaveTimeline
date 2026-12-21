module.exports=async function limitedHost(){
 const a=AutoBackup2Backup,peer=window.__ab2Peer,sc=SugarCube;
 const ensure=(v,m)=>{if(!v)throw Error(m);},take=v=>{ensure(v.ok,v.code+' '+v.details?.reason);return v.value;};
 sc.Engine.play('Start2');sc.Engine.play('Orphanage Intro');
 const native=crypto,undo=[];
 function mask(obj,key,value){
  const d=Object.getOwnPropertyDescriptor(obj,key);
  Object.defineProperty(obj,key,{value,configurable:true});
  undo.push(()=>d?Object.defineProperty(obj,key,d):delete obj[key]);
 }
 const names=async()=>(await indexedDB.databases()).map(d=>d.name).filter(n=>/LoadedSaves|LoadedSlots|BackupRecovery|RewindRecovery/.test(n)).sort().join();
 const before=await names();
 const session=take(a.inspectCoordination()),manager=document[Symbol.for('AutoBackup2.operation-coordinator.v1')],owner=manager.acquire('limited-host');
 let ready,release,mutations=0,prepared,blob;
 const held=new Promise(r=>ready=r);
 const hold=peer.navigator.locks.request('AutoBackup2.game.'+session.source.namespace,()=>new Promise(r=>{release=r;ready();}));
 const apply=()=>owner.apply(take(owner.prepare('restore-current')).ticket,'s',()=> 's',()=>mutations++);
 try{
  await Promise.race([held,hold]);ensure((await apply()).code==='OPERATION_BUSY','peer failed to exclude');
  release();await hold;take(await apply());ensure(mutations===1,'post-release');
  mask(navigator,'locks',undefined);ensure((await apply()).code==='ENGINE_UNSUPPORTED'&&mutations===1,'missing lock');
  mask(indexedDB,'databases',undefined);
  const loaded=take(await a.inspectLoadedLibraryPresence());take(await a.inspectPendingRecovery());
  ensure(loaded.exists===/LoadedSaves|LoadedSlots/.test(before),'presence');
  mask(window,'crypto',{getRandomValues:native.getRandomValues.bind(native)});
  mask(window,'CompressionStream',undefined);mask(window,'DecompressionStream',undefined);
  const token=take(a.inspectCurrentProgress()).token;
  const save=take(a.captureNativeSave({historyDepth:'all',token}));
  const create=URL.createObjectURL;mask(URL,'createObjectURL',function(v){blob=v;return create.call(this,v);});
  prepared=take(await a.prepareFullExport({requestId:native.randomUUID(),saves:[{kind:'current',text:save.text}],mods:null,missingPolicy:'stop'}));
  const buf=new Uint8Array(await blob.arrayBuffer()),flow=a.createCloneTransfer();take(flow.configure({budgets:{},executionBudget:{}}));
  const b=flow.inspect().admissionBudgets.budgets;flow.dispose();
  const verified=take(await a.inspectFullArchive(buf,b.zipBudget));
  const digest=Array.from(new Uint8Array(await native.subtle.digest('SHA-256',buf)),n=>n.toString(16).padStart(2,'0')).join('');
  ensure(digest===verified.sha256&&verified.saves[0].text===save.text,'zip differs');
 }finally{
  release?.();if(prepared)a.releaseExport(prepared.handle);
  for(const restore of undo.reverse())restore();owner.dispose();
 }
 ensure(before===await names(),'presence probe created a database');
 return {status:'passed',secondTabLock:true,mutations,knownDatabaseSetUnchanged:true,zipBytes:blob.size,verifiedWithNativeDigest:true};
};
