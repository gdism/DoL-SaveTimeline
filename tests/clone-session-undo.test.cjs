const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const c=vm.createContext({});
for(const name of ['shared/result','backup/clone-session-plan'])vm.runInContext(fs.readFileSync('src/'+name+'.js','utf8'),c);
function setup(){
 const calls=[],ctrl=new AbortController();
 const head={operationId:'w',phase:'state-verified',childOperationId:'child',request:{protectionId:'parent'},parentHeaderSha256:'header',sourceSessionSha256:'session',sourceArchiveSha256:'source'};
 const plan={operationId:'child',parentProtectionId:'parent',parentHeaderSha256:'header',sourceSessionSha256:'session',sourceArchiveSha256:'source',childSafetySha256:'digest'};
 const copy={operationId:'child',module:'backup',payloadSha256:'digest',wire:'before'};
 const prepared={operationId:'new',safetyReady:true,prepared:true,stateApplied:false,targetSha256:'digest'};
 const api={inspectCloneWorkflow:()=>c.ok({head}),inspectCloneSessionApplication:()=>c.ok({childReceiptVerified:true,stateApplied:true,plan}),
  readSafetyCopy:()=>c.ok({copy}),prepareSessionRestore:wire=>{calls.push(wire);return c.ok(prepared);},
  releaseSafetyPreparation:id=>calls.push('released '+id)};
 return {head,plan,copy,prepared,api,calls,ctrl,run:()=>c.prepareCloneSessionUndo(api,'w',{signal:ctrl.signal})};
}
test('undo prepares the original protected session under a new ticket without applying it',async()=>{
 const f=setup(),r=await f.run();assert.equal(r.value.operationId,'new');assert.equal(r.value.stateApplied,false);assert.deepEqual(f.calls,['before']);
});
test('unfinished workflow, foreign plan or different safety copy cannot start undo',async()=>{
 for(const change of [f=>f.head.phase='pending',f=>f.plan.parentProtectionId='other',f=>f.plan.parentHeaderSha256='other',f=>f.plan.sourceSessionSha256='other',f=>f.plan.sourceArchiveSha256='other',f=>f.copy.payloadSha256='other',f=>f.ctrl.abort()]){
  const f=setup();change(f);assert.equal((await f.run()).ok,false);assert.deepEqual(f.calls,[]);
 }
});
test('late cancellation and mismatched new protection release only the new preparation',async()=>{
 for(const cancel of [true,false]){
  const f=setup();if(cancel){const save=f.api.prepareSessionRestore;f.api.prepareSessionRestore=w=>{f.ctrl.abort();return save(w);};}
  else f.prepared.targetSha256='other';
  assert.equal((await f.run()).ok,false);assert.deepEqual(f.calls,['before','released new']);
 }
});

test('cancelled after commit retains safety receipt but releases preparation capacity',async()=>{
 const f=setup();
 f.api.prepareSessionRestore=()=>c.failure('CANCELLED','prepare-safety-copy',{committed:true,operationId:'new'});
 const r=await f.run();assert.equal(r.details.operationId,'new');assert.ok(r.details.committed);
 assert.deepEqual(f.calls,['released new']);
 f.api.prepareSessionRestore=()=>c.failure('RECOVERY_PENDING','prepare-session-restore',{pending:[{operationId:'prior'}]});
 assert.equal((await f.run()).details.pending[0].operationId,'prior');assert.equal(f.calls.length,1);
});
