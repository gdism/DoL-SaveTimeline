const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{webcrypto}=require('node:crypto');
const {engine,run,root}=require('./engine.cjs');
function setup(){const e=engine();Object.assign(e.context,{testCrypto:webcrypto,TestTextEncoder:TextEncoder,TestAbortController:AbortController});
 for(const name of ['src/shared/bytes.js','src/adapters/game/known-methods.js','src/rewind/moment-codec.js','src/shared/session-snapshot.js','src/shared/recovery-repository.js'])e.run(fs.readFileSync(path.join(root,name),'utf8'));
 e.run(`host.crypto=testCrypto;host.TextEncoder=TestTextEncoder;host.StartConfig={version:'fixed'};host.engineVersion='fixed';
 host.State={history:[{title:'Start',variables:{value:1},pull:5}],activeIndex:0,expired:[],qc:1,passage:'Start',variables:{value:2},prng:{isEnabled:()=>true,seed:0.7,pull:7}};
 var snapshots=createSessionSnapshotCodec(host),copies=new Map(),jobs=new Map(),fault={},writes=0;
 const copy=v=>v==null?v:dataTools.parse(dataTools.stringify(v));
 var driver={stage:async(c,j,signal)=>{if(signal?.aborted)throw Object.assign(Error('cancel'),{code:'CANCELLED'});if(fault.quota)throw Object.assign(Error('quota'),{name:'QuotaExceededError'});
 if(copies.has(c.operationId)){if(copies.get(c.operationId).recordSha256!==c.recordSha256||copies.get(c.operationId).wire!==c.wire)throw Object.assign(Error('conflict'),{code:'WRITE_CONFLICT'});return {existing:true};}
 copies.set(c.operationId,copy(c));jobs.set(c.operationId,copy(j));writes++;fault.afterStage?.();return {existing:false};},
 read:async id=>{const c=copy(copies.get(id)),j=copy(jobs.get(id));if(fault.corruptRead&&c)c.wire+=' ';return {copy:c,job:j};},job:async id=>{if(fault.badJobRead)throw Error('job read failed');return copy(jobs.get(id));},listJobs:async()=>[...jobs.values()].map(copy),
 publish:async(expected,next)=>{if(fault.failPublish)throw Error('publish failure');if(dataTools.stringify(jobs.get(next.operationId))!==dataTools.stringify(expected.job))throw Object.assign(Error('conflict'),{code:'WRITE_CONFLICT'});jobs.set(next.operationId,copy(next));fault.afterPublish?.();}};
 var repo=createRecoveryRepository(host,driver,snapshots,'rewind');
 var request={operationId:host.crypto.randomUUID(),source:{ownerId:host.crypto.randomUUID(),sourceInstanceId:host.crypto.randomUUID(),generation:1,revision:0,namespace:host.Config.saves.id,gameVersion:'fixed',engineVersion:'fixed',identity:'observed-source-unbound'},capturedAt:'2026-11-02T00:00:00.000Z',wire:snapshots.capture().value.wire};`);
 return e;}
test('protection copy atomically stages, reads, publishes and verifies before reporting safety ready',async()=>{
 const e=setup(),r=await run(e,async function(){const result=await repo.save(request),read=await repo.read(request.operationId),job=await repo.inspect(request.operationId),again=await repo.save(request);return {result,read,job,again,writes};});
 assert.equal(r.result.ok,true,JSON.stringify(r.result));assert.equal(r.result.value.safetyReady,true);assert.equal(r.read.value.usable,true);assert.equal(r.read.value.decoded.active.variables.value,2);assert.equal(r.job.value.job.phase,'safety-ready');assert.equal(r.job.value.payloadRead,false);assert.equal(r.again.value.existing,true);assert.equal(r.writes,1);
});
test('same operation conflicts cannot overwrite the original full state or metadata',async()=>{
 const e=setup(),r=await run(e,async function(){const first=await repo.save(request);host.State.variables.value=99;const changed={...request,wire:snapshots.capture().value.wire};const conflict=await repo.save(changed);const saved=await repo.read(request.operationId);return {first,conflict,saved,writes};});
 assert.equal(r.conflict.code,'WRITE_CONFLICT');assert.equal(r.saved.value.decoded.active.variables.value,2);assert.equal(r.writes,1);
});
test('request metadata freezes before the first await and input type errors produce no storage writes',async()=>{
 const e=setup(),r=await run(e,async function(){const original=copy(request),pending=repo.save(request);request.source.namespace='wrong';request.wire='bad';const result=await pending;
  const bad={...original,operationId:host.crypto.randomUUID(),source:{...original.source,ownerId:[original.source.ownerId]}};const invalid=await repo.save(bad);return {result,invalid,read:await repo.read(original.operationId),writes};});
 assert.equal(r.result.ok,true);assert.equal(r.read.value.copy.source.namespace,'degrees-of-lewdity');assert.equal(r.invalid.code,'SCHEMA_UNSUPPORTED');assert.equal(r.writes,1);
});
test('pre-cancel and quota errors do not claim saved data, while late cancellation keeps verified commit truth',async()=>{
 const e=setup(),r=await run(e,async function(){const pre=new TestAbortController();pre.abort();const cancelled=await repo.save(request,{signal:pre.signal});fault.quota=true;const quota=await repo.save(request);fault.quota=false;
 const late=new TestAbortController();fault.afterStage=()=>late.abort();const stored=await repo.save(request,{signal:late.signal});return {cancelled,quota,stored,writes};});
 assert.equal(r.cancelled.code,'CANCELLED');assert.equal(r.quota.code,'QUOTA_EXCEEDED');assert.equal(r.quota.details.committed,false);assert.equal(r.stored.ok,true);assert.equal(r.stored.warnings[0].code,'CANCEL_AFTER_COMMIT');assert.equal(r.writes,1);
});
test('readback corruption and failed publication preserve staged data as recovery pending, never fake usable',async()=>{
 for(const kind of ['corruptRead','failPublish']){const e=setup();e.context.kind=kind;const r=await run(e,async function(){fault[kind]=true;const result=await repo.save(request);fault[kind]=false;const read=await repo.read(request.operationId);return {result,read,writes};});
  assert.equal(r.result.code,'RECOVERY_PENDING',kind);assert.equal(r.result.details.committed,true);assert.equal(r.read.value.usable,false);assert.equal(r.read.value.job.phase,'safety-staged');assert.equal(r.writes,1);}
});
test('corrupt job receipts are rejected and staged requests can be explicitly completed without duplicate copies',async()=>{
 const e=setup(),r=await run(e,async function(){fault.failPublish=true;const staged=await repo.save(request);fault.failPublish=false;const resumed=await repo.save(request);
  jobs.get(request.operationId).revision=9;const corrupt=await repo.read(request.operationId),diagnostic=await repo.inspect(request.operationId);return {staged,resumed,corrupt,diagnostic,writes};});
 assert.equal(r.staged.code,'RECOVERY_PENDING');assert.equal(r.resumed.ok,true);assert.equal(r.resumed.value.existing,true);assert.equal(r.corrupt.ok,false);assert.equal(r.diagnostic.ok,false);assert.equal(r.writes,1);
});

test('durable application arms against a verified copy and publishes a bound result receipt without changing copy bytes',async()=>{
 for(const outcome of ['applied','refused','compensated','pending']){const e=setup();e.context.outcome=outcome;const r=await run(e,async function(){await repo.save(request);const original=copies.get(request.operationId).wire,target='b'.repeat(64),armed=await repo.arm(request.operationId,target),pending=await repo.pending(request.source.namespace);
  const result=await repo.settle(request.operationId,target,outcome,{code:'TEST_FAILURE',reason:'controlled test'}),read=await repo.read(request.operationId),after=await repo.pending(request.source.namespace),reuse=await repo.arm(request.operationId,target);
  return {armed,pending,result,read,after,reuse,unchanged:original===copies.get(request.operationId).wire};});
  assert.equal(r.armed.ok,true,JSON.stringify(r.armed));assert.equal(r.pending.value.pending.length,1);assert.equal(r.result.ok,true,JSON.stringify(r.result));assert.equal(r.result.value.receiptVerified,true);assert.equal(r.read.value.usable,true);assert.equal(r.unchanged,true);assert.equal(r.after.value.pending.length,outcome==='pending'?1:0);assert.equal(r.reuse.code,'OPERATION_INVALID');
 }
});
test('application request binding, corrupt receipts and an unverified arm cannot pretend that no modification is pending',async()=>{
 const e=setup(),r=await run(e,async function(){await repo.save(request);const target='b'.repeat(64);fault.badJobRead=true;const armed=await repo.arm(request.operationId,target);fault.badJobRead=false;
  const pending=await repo.pending(request.source.namespace),foreign=await repo.settle(request.operationId,'c'.repeat(64),'applied');jobs.get(request.operationId).application.targetSha256='d'.repeat(64);const corrupt=await repo.pending(request.source.namespace);return {armed,pending,foreign,corrupt};});
 assert.equal(r.armed.code,'RECOVERY_PENDING');assert.equal(r.armed.details.committed,true);assert.equal(r.pending.value.pending.length,1);assert.equal(r.foreign.code,'WRITE_CONFLICT');assert.equal(r.corrupt.code,'HASH_MISMATCH');
});

test('backup native-save job binds raw file SHA and a distinct actual session result',async()=>{
 const e=setup(),r=await run(e,async function(){
  repo=createRecoveryRepository(host,driver,snapshots,'backup');
  const saved=await repo.save(request),target='a'.repeat(64),actual='b'.repeat(64);
  const armed=await repo.arm(request.operationId,target,{targetKind:'native-save',nativeSha256:target});
  const applied=await repo.settle(request.operationId,target,'applied',null,actual);
  const inspected=await repo.inspect(request.operationId),read=await repo.read(request.operationId);
  return {saved,armed,applied,inspected,read};
 });
 assert.equal(r.armed.ok,true,JSON.stringify(r.armed));assert.equal(r.armed.value.job.schemaVersion,3);
 assert.equal(r.applied.ok,true,JSON.stringify(r.applied));
 assert.equal(r.inspected.value.job.application.targetSha256,'a'.repeat(64));
 assert.equal(r.inspected.value.job.application.resultSha256,'b'.repeat(64));
 assert.equal(r.read.value.usable,true);
});
test('native-save arming rejects foreign module and mismatched native file binding',async()=>{
 for(const mode of ['rewind','mismatch']){
  const e=setup();e.context.mode=mode;
  const r=await run(e,async function(){
   if(mode!=='rewind')repo=createRecoveryRepository(host,driver,snapshots,'backup');
   await repo.save(request);
   return repo.arm(request.operationId,'a'.repeat(64),{targetKind:'native-save',nativeSha256:(mode==='mismatch'?'b':'a').repeat(64)});
  });
  assert.equal(r.code,'SCHEMA_UNSUPPORTED',mode);
 }
});
test('native-save result requires its own verified checksum and rehashed target swaps are rejected',async()=>{
 const e=setup(),r=await run(e,async function(){
  repo=createRecoveryRepository(host,driver,snapshots,'backup');await repo.save(request);
  await repo.arm(request.operationId,'a'.repeat(64),{targetKind:'native-save',nativeSha256:'a'.repeat(64)});
  const missing=await repo.settle(request.operationId,'a'.repeat(64),'applied');
  const row=jobs.get(request.operationId);row.application.nativeSha256='b'.repeat(64);
  const {jobSha256,...body}=row;row.jobSha256=await createByteTools(host).sha256(new host.TextEncoder().encode(dataTools.stringify(body)));
  const forged=await repo.inspect(request.operationId);
  return {missing,forged};
 });
 assert.equal(r.missing.code,'REQUEST_INVALID');assert.equal(r.forged.code,'SCHEMA_UNSUPPORTED');
});

test('native-save job cannot publish a fully compensated outcome while external effects are unknown',async()=>{
 const e=setup(),r=await run(e,async function(){
  repo=createRecoveryRepository(host,driver,snapshots,'backup');await repo.save(request);
  await repo.arm(request.operationId,'a'.repeat(64),{targetKind:'native-save',nativeSha256:'a'.repeat(64)});
  const refused=await repo.settle(request.operationId,'a'.repeat(64),'compensated',{code:'FAILED',reason:'State restored'});
  return {refused,pending:await repo.pending(host.Config.saves.id)};
 });
 assert.equal(r.refused.code,'REQUEST_INVALID');assert.equal(r.pending.value.pending.length,1);
});
