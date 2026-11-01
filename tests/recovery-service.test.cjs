const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),{randomUUID}=require('node:crypto');
const root=path.resolve(__dirname,'..');
function setup(){const context=vm.createContext({randomUUID,AbortController});
 for(const file of ['src/shared/result.js','src/shared/operation-coordinator.js','src/shared/recovery-service.js'])vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),context);
 vm.runInContext(`var events=new Set(),requests=[],records=new Map(),fault={},captures=0;
 var host={document:{},crypto:{randomUUID},AbortController,Config:{saves:{id:'dol'}},StartConfig:{version:'fixed'},engineVersion:'fixed',State:{history:[{title:'Start',variables:{}}],activeIndex:0,variables:{value:1}},
 navigator:{locks:{request:async(name,opt,fn)=>fn({name})}},jQuery:()=>({on:(name,fn)=>events.add(fn),off:()=>events.clear()})};
 var actor=acquireOperationSession(host,'rewind');
 var codec={capture:()=>{captures++;return ok({wire:JSON.stringify({history:host.State.history,active:host.State.variables})});}};
 var repository={save:async(request,options)=>{requests.push(JSON.parse(JSON.stringify(request)));if(fault.wait)await fault.wait;if(fault.failure)return failure('QUOTA_EXCEEDED','save-recovery-copy',{operationId:request.operationId,committed:false});
 records.set(request.operationId,request);fault.afterStore?.();return ok({operationId:request.operationId,safetyReady:true,payloadSha256:'a'.repeat(64),payloadBytes:request.wire.length});},
 read:async id=>records.has(id)?ok({copy:records.get(id),usable:true}):failure('RECOVERY_PENDING','read-recovery-copy'),inspect:async id=>ok({job:{operationId:id,phase:records.has(id)?'safety-ready':'missing'},payloadRead:false})};
 var service=createRecoveryService(host,'rewind',codec,()=>actor,repository);`,context);
 return {context,run:fn=>vm.runInContext('('+fn.toString()+')()',context)};
}
test('preparation binds a real owner/source and stores a copy without state application or lock use',async()=>{
 const e=setup(),r=await e.run(async function(){const result=await service.prepare(),read=await service.read(result.value.operationId);return {result,read,captures,request:requests[0],value:host.State.variables.value};});
 assert.equal(r.result.ok,true);assert.equal(r.result.value.prepared,true);assert.equal(r.result.value.stateApplied,false);assert.equal(r.request.source.identity,'observed-source-unbound');assert.equal(typeof r.request.source.ownerId,'string');assert.equal(r.read.value.usable,true);assert.equal(r.captures,1);assert.equal(r.value,1);
});
test('explicit retry keeps the frozen previous request and does not recapture newer in-place data',async()=>{
 const e=setup(),r=await e.run(async function(){fault.failure=true;const first=await service.prepare(),id=first.details.operationId;fault.failure=false;host.State.variables.value=99;
  const retry=await service.retry(id);return {first,retry,captures,same:requests[0].wire===requests[1].wire&&requests[0].capturedAt===requests[1].capturedAt,read:await service.read(id)};});
 assert.equal(r.first.code,'QUOTA_EXCEEDED');assert.equal(r.retry.ok,true);assert.equal(r.captures,1);assert.equal(r.same,true);assert.equal(JSON.parse(r.read.value.copy.wire).active.value,1);
});
test('native source changes after storage reject the prepared operation while retaining its verified safety copy',async()=>{
 const e=setup(),r=await e.run(async function(){fault.afterStore=()=>{host.State.history=[{title:'Other',variables:{}}];};const result=await service.prepare();const id=result.details.operationId;
  return {result,read:await service.read(id),retry:await service.retry(id),requests:requests.length};});
 assert.equal(r.result.code,'SOURCE_CHANGED');assert.equal(r.result.details.committed,true);assert.equal(r.result.details.safetyReady,true);assert.equal(r.result.details.stateApplied,false);assert.equal(r.read.value.usable,true);assert.equal(r.retry.code,'SOURCE_CHANGED');assert.equal(r.requests,1);
});
test('cancel before work stores nothing, late cancellation reports the already-ready copy without applying state',async()=>{
 const e=setup(),r=await e.run(async function(){const pre=new AbortController();pre.abort();const cancelled=await service.prepare({signal:pre.signal});
  const late=new AbortController();fault.afterStore=()=>late.abort();const result=await service.prepare({signal:late.signal});return {cancelled,result,captures,stored:records.size};});
 assert.equal(r.cancelled.code,'CANCELLED');assert.equal(r.result.code,'CANCELLED');assert.equal(r.result.details.committed,true);assert.equal(r.result.details.safetyReady,true);assert.equal(r.result.details.stateApplied,false);assert.equal(r.captures,1);assert.equal(r.stored,1);
});
test('releasing bounded in-memory preparations never deletes protected copies or auto-evicts older handles',async()=>{
 const e=setup(),r=await e.run(async function(){const ids=[];for(let i=0;i<4;i++)ids.push((await service.prepare()).value.operationId);
  const limited=await service.prepare(),released=service.release(ids[0]),read=await service.read(ids[0]),again=await service.prepare();return {limited,released,read,again,stored:records.size,captures};});
 assert.equal(r.limited.code,'PREPARATION_LIMIT');assert.equal(r.released.value.storedCopyDeleted,false);assert.equal(r.read.value.usable,true);assert.equal(r.again.ok,true);assert.equal(r.stored,5);assert.equal(r.captures,5);
});
test('disposal during a committed preparation keeps truthful storage status and invalidates later calls',async()=>{
 const e=setup(),r=await e.run(async function(){fault.afterStore=()=>service.dispose();const result=await service.prepare();return {result,next:await service.prepare(),read:await service.read(result.details.operationId),stored:records.size};});
 assert.equal(r.result.code,'MODULE_DISPOSED');assert.equal(r.result.details.committed,true);assert.equal(r.result.details.safetyReady,true);assert.equal(r.next.code,'MODULE_DISPOSED');assert.equal(r.read.code,'MODULE_DISPOSED');assert.equal(r.stored,1);
});
test('uncertain mutation blocks new preparation while verified copies and diagnostics remain readable',async()=>{
 const e=setup(),r=await e.run(async function(){const saved=await service.prepare(),a=actor.value;await a.apply(a.prepare('restore-current').value.ticket,'s',()=> 's',()=>{throw Error('uncertain');});
  return {blocked:await service.prepare(),read:await service.read(saved.value.operationId),job:await service.inspect(saved.value.operationId)};});
 assert.equal(r.blocked.code,'RECOVERY_PENDING');assert.equal(r.read.value.usable,true);assert.equal(r.job.value.payloadRead,false);
});
