const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
function setup(){
 const c=vm.createContext({});
 vm.runInContext(fs.readFileSync('src/shared/result.js','utf8')+`
 var calls=[],full=new Set(['session-owned']),native=new Set(),foreign=false,disposed=[];
 function createRewindExportBridge(){return {client:{}};}
 function createSessionSnapshotCodec(){return {};}
 function createCurrentCapture(){return {dispose(){}};}
 function createManualCurrentBackup(){return {dispose(){}};}
 function createFirstExportUpgradePolicy(){return {};}
 function createAllNativeCollector(){return {dispose(){}};}
 function installBackupUI(){return {dispose(){}};}
 function createNativeFileApplication(){return {kind:'native-save'};}
 function createRecoveryService(host,module,codec,session,repo,application){
  const name=application?'native':'session',owned=application?native:full;
  return {ownsPrepared:id=>owned.has(id),
   prepareRestore:async()=>{if(foreign)return failure('RECOVERY_PENDING','fixture',{operationId:'session-owned'});owned.add('native-owned');return ok({operationId:'native-owned'});},
   applyRestore:async id=>{calls.push([name,'apply',id]);return owned.has(id)?ok({}):failure('OPERATION_INVALID','fixture');},
   retry:async id=>{calls.push([name,'retry',id]);return ok({});},
   release:id=>{calls.push([name,'release',id]);owned.delete(id);return ok({});},
   dispose:()=>{disposed.push(name);owned.clear();}
  };
 }
 var host={},adapter={createSaveCodec:()=>({})},services={dispose(){}};
 `+fs.readFileSync('src/backup/entry.js','utf8')+';var api=createBackupModule(adapter,services,host);',c);
 return s=>vm.runInContext(s,c);
}
test('native apply retry release and disposal use actual in-memory preparation ownership',async()=>{
 const run=setup(),r=await run(`(async()=>{
  await api.prepareNativeSaveRestore('file');await api.applySessionRestore('native-owned');await api.retrySafetyCopy('native-owned');
  api.releaseSafetyPreparation('native-owned');await api.applySessionRestore('native-owned');
  await api.prepareNativeSaveRestore('file');api.dispose();return {calls,disposed};
 })()`);
 assert.deepEqual(JSON.parse(JSON.stringify(r.calls)),[
  ['native','apply','native-owned'],['native','retry','native-owned'],['native','release','native-owned'],['session','apply','native-owned']]);
 assert.ok(r.disposed.includes('native'));assert.ok(r.disposed.includes('session'));
});
test('a foreign pending operation ID returned by failed native preparation cannot acquire native execution authority',async()=>{
 const run=setup(),r=await run(`(async()=>{
  foreign=true;const prepared=await api.prepareNativeSaveRestore('file');await api.applySessionRestore('session-owned');
  return {prepared,calls};
 })()`);
 assert.equal(r.prepared.code,'RECOVERY_PENDING');
 assert.deepEqual(JSON.parse(JSON.stringify(r.calls)),[['session','apply','session-owned']]);
});
