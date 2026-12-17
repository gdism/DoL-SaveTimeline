const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),{webcrypto}=require('node:crypto');
const root=path.resolve(__dirname,'..');
function setup(){const context=vm.createContext({webcrypto,TextEncoder,AbortController});
 vm.runInContext(fs.readFileSync(path.join(root,'src/adapters/game/target.js'),'utf8'),context);
 for(const file of ['result','data','bytes','operation-coordinator','recovery-repository','recovery-service'])vm.runInContext(fs.readFileSync(path.join(root,'src/shared/'+file+'.js'),'utf8'),context);
 vm.runInContext(`var events=new Set(),fault={},copies=new Map(),jobs=new Map(),calls=0,lockHeld=false;
 var host={JSON,crypto:webcrypto,TextEncoder,AbortController,document:{},Config:{saves:{id:'dol'}},StartConfig:{version:'fixed'},engineVersion:'fixed',State:{history:[{title:'Start',variables:{value:1}}],activeIndex:0,variables:{value:1}},
 navigator:{locks:{request:async(name,opt,fn)=>fn(lockHeld?null:{name})}},jQuery:()=>({on:(name,fn)=>events.add(fn),off:()=>events.clear()})};
 const clone=v=>v==null?v:JSON.parse(JSON.stringify(v));
 var codec={format:'ab2-native-session-v1',capture:()=>ok({wire:JSON.stringify({history:host.State.history,index:host.State.activeIndex,active:host.State.variables})}),
 decode:wire=>{try{const d=JSON.parse(wire);return ok({environment:{namespace:'dol',gameVersion:'fixed',engineVersion:'fixed'},nativeState:{history:d.history,index:d.index},active:{variables:d.active}});}catch(_){return failure('SESSION_FORMAT_INVALID','decode');}}};
 var driver={stage:async(copy,job)=>{copies.set(copy.operationId,clone(copy));jobs.set(job.operationId,clone(job));return {existing:false};},read:async id=>({copy:clone(copies.get(id)),job:clone(jobs.get(id))}),
 job:async id=>{if(fault.armReadFail&&jobs.get(id)?.phase==='application-armed')throw Error('arm read failed');return clone(jobs.get(id));},listJobs:async()=>[...jobs.values()].map(clone),
 publish:async(expected,next)=>{if(fault.failPhase===next.phase)throw Error('Controlled publication failure');if(JSON.stringify(expected.job)!==JSON.stringify(jobs.get(next.operationId)))throw Object.assign(Error('conflict'),{code:'WRITE_CONFLICT'});jobs.set(next.operationId,clone(next));if(next.phase==='application-armed')fault.afterArm?.();else if(next.phase.startsWith('application-'))fault.afterReceipt?.();}};
 var repository=createRecoveryRepository(host,driver,codec,'rewind');
 var application={prepare:wire=>codec.decode(wire),apply:decoded=>{calls++;host.State.history=clone(decoded.nativeState.history);host.State.activeIndex=decoded.nativeState.index;host.State.variables=clone(decoded.active.variables);if(fault.failEvery||fault.failFirst&&calls===1)throw Error('Controlled native apply failure');}};
 var actor=acquireOperationSession(host,'rewind'),service=createRecoveryService(host,'rewind',codec,()=>actor,repository,application);
 var target=codec.capture().value.wire;host.State.variables.value=2;`,context);
 return {context,run:fn=>vm.runInContext('('+fn.toString()+')()',context)};
}
test('protected restore persists an application receipt and its complete safety copy can be explicitly restored with new protection',async()=>{
 const e=setup(),r=await e.run(async function(){const prepared=await service.prepareRestore(target),restored=await service.applyRestore(prepared.value.operationId),firstValue=host.State.variables.value;
  const safe=await service.read(prepared.value.operationId),undo=await service.prepareRestore(safe.value.copy.wire),undone=await service.applyRestore(undo.value.operationId);
  return {prepared,restored,firstValue,safeValue:safe.value.decoded.active.variables.value,undone,value:host.State.variables.value,pending:await service.pending(),repeat:await service.applyRestore(prepared.value.operationId)};});
 assert.equal(r.prepared.ok,true,JSON.stringify(r.prepared));assert.equal(r.restored.ok&&r.restored.value.stateApplied&&r.restored.value.receiptVerified,true);assert.equal(r.firstValue,1);assert.equal(r.safeValue,2);assert.equal(r.undone.ok,true);assert.equal(r.value,2);assert.equal(r.pending.value.pending.length,0);assert.equal(r.repeat.code,'OPERATION_INVALID');
});
test('K2 compares complete current content after the safety copy and arm commit, including unreported in-place changes',async()=>{
 for(const when of ['beforeArm','duringArm']){const e=setup();e.context.when=when;const r=await e.run(async function(){const p=await service.prepareRestore(target);if(when==='beforeArm')host.State.variables.value=3;else fault.afterArm=()=>{host.State.variables.value=3;};
  const result=await service.applyRestore(p.value.operationId),job=await service.inspect(p.value.operationId);return {result,value:host.State.variables.value,calls,job,pending:await service.pending()};});
  assert.equal(r.result.code,'SOURCE_CHANGED',when);assert.equal(r.result.details.stateApplied,false);assert.equal(r.result.details.applicationAttempted,false);assert.equal(r.value,3);assert.equal(r.calls,0);assert.equal(r.job.value.job.phase,'application-refused');assert.equal(r.pending.value.pending.length,0);
 }
});
test('native source movement during arming refuses old restoration and retains the independently readable original protection',async()=>{
 const e=setup(),r=await e.run(async function(){const p=await service.prepareRestore(target);fault.afterArm=()=>{host.State.history=[{title:'Other',variables:{value:4}}];host.State.variables.value=4;for(const fn of events)fn();};
  const result=await service.applyRestore(p.value.operationId),safe=await service.read(p.value.operationId);return {result,safeValue:safe.value.decoded.active.variables.value,value:host.State.variables.value,calls};});
 assert.equal(r.result.code,'SOURCE_CHANGED');assert.equal(r.safeValue,2);assert.equal(r.value,4);assert.equal(r.calls,0);
});
test('a failed synchronous application is compensated and verified before publishing a compensated failure receipt',async()=>{
 const e=setup(),r=await e.run(async function(){const p=await service.prepareRestore(target);fault.failFirst=true;const result=await service.applyRestore(p.value.operationId);return {result,value:host.State.variables.value,calls,job:await service.inspect(p.value.operationId),next:await service.prepareRestore(target)};});
 assert.equal(r.result.code,'APPLICATION_FAILED');assert.equal(r.result.details.compensationVerified,true);assert.equal(r.result.details.stateApplied,false);assert.equal(r.result.details.applicationAttempted,true);assert.equal(r.value,2);assert.equal(r.calls,2);assert.equal(r.job.value.job.phase,'application-compensated');assert.equal(r.next.ok,true);
});
test('compensation failure retains uncertainty and blocks dependent restoration while safe data and diagnostics remain readable after a new document',async()=>{
 const e=setup(),r=await e.run(async function(){const p=await service.prepareRestore(target);fault.failEvery=true;const result=await service.applyRestore(p.value.operationId),safe=await service.read(p.value.operationId),job=await service.inspect(p.value.operationId),blocked=await service.prepareRestore(target);
  service.dispose();host.document={};actor=acquireOperationSession(host,'rewind');service=createRecoveryService(host,'rewind',codec,()=>actor,repository,application);
  return {result,safe,job,blocked,reloaded:await service.prepareRestore(target),pending:await service.pending()};});
 assert.equal(r.result.code,'RECOVERY_PENDING');assert.equal(r.result.details.stateApplied,null);assert.equal(r.safe.value.usable,true);assert.equal(r.job.value.job.phase,'recovery-pending');assert.equal(r.blocked.code,'RECOVERY_PENDING');assert.equal(r.reloaded.code,'RECOVERY_PENDING');assert.equal(r.pending.value.pending.length,1);
});
test('receipt failure after verified game application never rolls back newer progress or reports durable success',async()=>{
 const e=setup(),r=await e.run(async function(){const p=await service.prepareRestore(target);fault.failPhase='application-applied';const result=await service.applyRestore(p.value.operationId);host.State.variables.value=9;
  return {result,value:host.State.variables.value,calls,job:await service.inspect(p.value.operationId),blocked:await service.prepareRestore(target),safe:await service.read(p.value.operationId)};});
 assert.equal(r.result.code,'RECOVERY_PENDING');assert.equal(r.result.details.stateApplied,true);assert.equal(r.result.details.receiptVerified,false);assert.equal(r.value,9);assert.equal(r.calls,1);assert.equal(r.job.value.job.phase,'application-armed');assert.equal(r.blocked.code,'RECOVERY_PENDING');assert.equal(r.safe.value.usable,true);
});
test('successful receipt describes the synchronous complete application and preserves later game changes',async()=>{
 const e=setup(),r=await e.run(async function(){const p=await service.prepareRestore(target);fault.afterReceipt=()=>{host.State.variables.value=9;};const applied=await service.applyRestore(p.value.operationId);return {applied,targetSha256:p.value.targetSha256,value:host.State.variables.value,calls,job:await service.inspect(p.value.operationId)};});
 assert.equal(r.applied.ok,true);assert.equal(r.applied.value.receiptVerified,true);assert.equal(r.applied.value.stateApplied,true);assert.equal(r.applied.value.appliedSnapshotSha256,r.targetSha256);assert.equal(r.applied.value.verificationPoint,'synchronous-complete-session');assert.equal(r.value,9);assert.equal(r.calls,1);assert.equal(r.job.value.job.phase,'application-applied');
});
test('cancel before final mutation and lock contention publish refused outcomes, while late cancel preserves verified applied facts',async()=>{
 for(const kind of ['cancel','busy','late']){const e=setup();e.context.kind=kind;const r=await e.run(async function(){const p=await service.prepareRestore(target),controller=new AbortController();if(kind==='cancel')fault.afterArm=()=>controller.abort();if(kind==='busy')lockHeld=true;if(kind==='late')fault.afterReceipt=()=>controller.abort();
  const result=await service.applyRestore(p.value.operationId,{signal:controller.signal});return {result,calls,value:host.State.variables.value,job:await service.inspect(p.value.operationId)};});
  if(kind==='late'){assert.equal(r.result.ok,true);assert.equal(r.result.warnings[0].code,'CANCEL_AFTER_APPLY');assert.equal(r.value,1);assert.equal(r.calls,1);}
  else {assert.equal(r.result.code,kind==='cancel'?'CANCELLED':'OPERATION_BUSY');assert.equal(r.calls,0);assert.equal(r.value,2);assert.equal(r.job.value.job.phase,'application-refused');}
 }
});
test('an arm committed without readback blocks modification and keeps the recoverable persisted intent',async()=>{
 const e=setup(),r=await e.run(async function(){const p=await service.prepareRestore(target);fault.armReadFail=true;const result=await service.applyRestore(p.value.operationId);fault.armReadFail=false;return {result,calls,value:host.State.variables.value,pending:await service.pending(),safe:await service.read(p.value.operationId)};});
 assert.equal(r.result.code,'RECOVERY_PENDING');assert.equal(r.result.details.committed,true);assert.equal(r.calls,0);assert.equal(r.value,2);assert.equal(r.pending.value.pending.length,1);assert.equal(r.safe.value.usable,true);
});

test('target environment is rechecked after asynchronous target preparation before protecting a different source',async()=>{
 const e=setup(),r=await e.run(async function(){// Source changes while the frozen target hash is prepared.
  const work=service.prepareRestore(target);host.Config.saves.id='other';const result=await work;return {result,copies:copies.size,calls};});
 assert.equal(r.result.code,'ENVIRONMENT_MISMATCH');assert.equal(r.copies,0);assert.equal(r.calls,0);
});

test('a validly rehashed but rebound copy cannot replace the exact source metadata frozen by this preparation',async()=>{
 const e=setup(),r=await e.run(async function(){const p=await service.prepareRestore(target),id=p.value.operationId,copy=copies.get(id);copy.source.generation++;
  const hash=async value=>{const bytes=new TextEncoder().encode(JSON.stringify(value)),digest=await webcrypto.subtle.digest('SHA-256',bytes);return [...new Uint8Array(digest)].map(v=>v.toString(16).padStart(2,'0')).join('');};
  const metadata=Object.fromEntries(Object.entries(copy).filter(([key])=>!['wire','recordSha256'].includes(key)));copy.recordSha256=await hash(metadata);
  const job=jobs.get(id);job.copyRecordSha256=copy.recordSha256;const {jobSha256,...body}=job;job.jobSha256=await hash(body);
  const result=await service.applyRestore(id);return {result,calls,value:host.State.variables.value,pending:await service.pending()};});
 assert.equal(r.result.code,'RECOVERY_PENDING');assert.equal(r.result.details.applicationAttempted,false);assert.equal(r.calls,0);assert.equal(r.value,2);assert.equal(r.pending.value.pending.length,1);
});

test('the native entry refuses unreviewed QC, missing passages, random modes and versions before modification',async()=>{
 const e=setup(),r=await e.run(async function(){host.engineVersion='2.36.1+34';host.StartConfig.version='0.5.12.13';host.State.qc=1;host.State.prng={isEnabled:()=>true};
  let writes=0;host.State.unmarshalForSave=()=>writes++;host.Engine={isIdle:()=>true,show:()=>writes++};host.Story={has:()=>true};
  const decoded={nativeState:{idx:1,history:[{title:'Start'}]},active:{random:{enabled:true}}},entry=createNativeSessionApplication(host,{decode:()=>ok(decoded)});
  const healthy=entry.prepare('x');decoded.nativeState.idx='1';const targetQC=entry.prepare('x');decoded.nativeState.idx=1;host.State.qc='1';const sourceQC=entry.prepare('x');host.State.qc=1;
  host.Story.has=()=>false;const passage=entry.prepare('x');host.Story.has=()=>true;decoded.active.random.enabled=false;const random=entry.prepare('x');host.engineVersion='other';const version=entry.prepare('x');return {healthy,targetQC,sourceQC,passage,random,version,writes};});
 assert.equal(r.healthy.ok,true);assert.equal(r.targetQC.code,'SESSION_QC_UNSUPPORTED');assert.equal(r.sourceQC.code,'SESSION_QC_UNSUPPORTED');assert.equal(r.passage.code,'TARGET_PASSAGE_MISSING');assert.equal(r.random.code,'PRNG_MODE_MISMATCH');assert.equal(r.version.code,'ENGINE_UNSUPPORTED');assert.equal(r.writes,0);
});

test('complete restore readiness requires the original observer to acknowledge after receipt IO, not merely before it',async()=>{for(const mode of ['present','removed','rejected']){const e=setup();e.context.mode=mode;const r=await e.run(async function(){const observer=acquireOperationSession(host,'backup'),seen=[];const off=observer.value.onFullRestore(event=>{seen.push(event.phase);return mode==='rejected'?failure('OWNED_OBSERVER_FAILED','fixture'):ok({ready:true});});if(mode==='removed')fault.afterReceipt=off;const p=await service.prepareRestore(target),result=await service.applyRestore(p.value.operationId);return {result,seen,value:host.State.variables.value};});assert.equal(r.result.ok,true);assert.equal(r.value,1);assert.equal(r.result.value.recordingContinuationReady,mode==='present');assert.equal(r.result.value.recordingCaptureReady,mode!=='rejected');if(mode!=='present')assert.equal(r.result.value.recordingError.code,'COMPLETE_RESTORE_RECORDING_PENDING');assert.equal(r.seen[0],'applied');}});

function nativeSetup(){
 const e=setup();
 vm.runInContext(`
  host.State.qc=1;actor=acquireOperationSession(host,'backup');
  repository=createRecoveryRepository(host,driver,codec,'backup');
  var externalEffects=0,nativeCalls=0,compensations=0;
  application={kind:'native-save',prepare:()=>codec.decode(target),
   apply:()=>{nativeCalls++;externalEffects++;host.State.variables={value:99};if(fault.nativeFailure)throw Error('Native hook failed');return {nativeLoadCompleted:true,nativeLoadHooksExecuted:true};},
   compensate:decoded=>{compensations++;host.State.history=clone(decoded.nativeState.history);host.State.activeIndex=decoded.nativeState.index;host.State.variables=clone(decoded.active.variables);}
  };
  service=createRecoveryService(host,'backup',codec,()=>actor,repository,application);
 `,e.context);
 return e;
}
test('native-save coordination binds the file and actual post-hook session separately without replacing the loaded variables',async()=>{
 const e=nativeSetup(),r=await e.run(async function(){
  const p=await service.prepareRestore('owned-native-save-text');
  const untouched=host.State.variables.value,applied=await service.applyRestore(p.value.operationId);
  const job=await service.inspect(p.value.operationId);
  return {p,untouched,applied,job,current:host.State.variables.value,nativeCalls,compensations};
 });
 assert.equal(r.untouched,2);assert.equal(r.nativeCalls,1);assert.equal(r.compensations,0);
 assert.equal(r.current,99);assert.equal(r.applied.ok,true,JSON.stringify(r.applied));
 assert.equal(r.job.value.job.schemaVersion,3);
 assert.notEqual(r.applied.value.resultSha256,r.applied.value.targetSha256);
 assert.equal(r.applied.value.appliedSnapshotSha256,r.job.value.job.application.resultSha256);
});
test('failed native load restores only the protected session and remains pending for unknown external effects',async()=>{
 const e=nativeSetup(),r=await e.run(async function(){
  fault.nativeFailure=true;
  const p=await service.prepareRestore('owned-native-save-text');
  const applied=await service.applyRestore(p.value.operationId),pending=await service.pending();
  const repeated=await service.applyRestore(p.value.operationId);
  return {applied,pending,repeated,current:host.State.variables.value,nativeCalls,externalEffects,compensations};
 });
 assert.equal(r.applied.code,'RECOVERY_PENDING');assert.equal(r.applied.value,undefined);
 assert.equal(r.applied.details.currentSessionCompensationVerified,true);
 assert.equal(r.applied.details.compensationVerified,false);
 assert.equal(r.current,2);assert.equal(r.externalEffects,1);assert.equal(r.nativeCalls,1);assert.equal(r.compensations,1);
 assert.equal(r.pending.value.pending.length,1);assert.equal(r.repeated.code,'OPERATION_INVALID');
});
test('native result receipt failure retains the applied result and prevents automatic replay',async()=>{
 const e=nativeSetup(),r=await e.run(async function(){
  const p=await service.prepareRestore('owned-native-save-text');fault.failPhase='application-applied';
  const applied=await service.applyRestore(p.value.operationId),repeat=await service.applyRestore(p.value.operationId);
  return {applied,repeat,current:host.State.variables.value,nativeCalls,compensations};
 });
 assert.equal(r.applied.code,'RECOVERY_PENDING');assert.equal(r.applied.details.stateApplied,true);
 assert.equal(r.current,99);assert.equal(r.nativeCalls,1);assert.equal(r.compensations,0);
 assert.equal(r.repeat.code,'OPERATION_INVALID');
});

test('native-save preparation refuses an adapter without independent session compensation',async()=>{
 const e=nativeSetup(),r=await e.run(async function(){
  delete application.compensate;const result=await service.prepareRestore('owned-native-save-text');
  return {result,nativeCalls,copies:copies.size};
 });
 assert.equal(r.result.code,'ENGINE_UNSUPPORTED');assert.equal(r.nativeCalls,0);assert.equal(r.copies,0);
});

test('native-save asynchronous adapter results cannot claim synchronous application or compensation',async()=>{
 for(const which of ['apply','compensate']){
  const e=nativeSetup();e.context.which=which;
  const r=await e.run(async function(){
   if(which==='apply')application.apply=async()=>{nativeCalls++;host.State.variables={value:99};};
   else{fault.nativeFailure=true;application.compensate=async()=>{compensations++;host.State.variables={value:2};};}
   const p=await service.prepareRestore('owned-native-save-text'),result=await service.applyRestore(p.value.operationId);
   return {result,nativeCalls,compensations};
  });
  assert.equal(r.result.code,'RECOVERY_PENDING',which);
  assert.equal(r.result.details.stateApplied,null,which);
  if(which==='compensate')assert.equal(r.result.details.currentSessionCompensationVerified,false);
 }
});
