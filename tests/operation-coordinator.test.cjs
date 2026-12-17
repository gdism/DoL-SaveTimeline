const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),{randomUUID}=require('node:crypto');
const root=path.resolve(__dirname,'..');
function setup(){
 const context=vm.createContext({randomUUID,AbortController});for(const name of ['src/shared/result.js','src/shared/operation-coordinator.js'])vm.runInContext(fs.readFileSync(path.join(root,name),'utf8'),context);
 vm.runInContext(`var events=new Set(),held=false,lockCalls=0;var doc={};
 var host={document:doc,crypto:{randomUUID},Config:{saves:{id:'dol'}},StartConfig:{version:'fixed'},engineVersion:'fixed-engine',State:{history:[{title:'Start',variables:{}}],activeIndex:0},
 jQuery:()=>({on:(name,fn)=>events.add(fn),off:()=>events.clear()}),navigator:{locks:{request:async(name,options,fn)=>{lockCalls++;return fn(held?null:{name});}}}};
 var a=acquireOperationSession(host,'rewind').value,b=acquireOperationSession(host,'backup').value;function event(){for(const fn of events)fn();}`,context);
 return {run:code=>vm.runInContext('('+code.toString()+')()',context),context};
}
test('same document modules share source fencing but have distinct owners and opaque tickets',async()=>{
 const e=setup(),r=await e.run(async function(){const x=a.prepare('restore-current'),y=b.prepare('restore-current');return {same:x.value.source.sourceInstanceId===y.value.source.sourceInstanceId,different:a.inspect().value.ownerId!==b.inspect().value.ownerId,foreign:b.check(x.value.ticket),forged:a.check({...x.value.ticket}),events:events.size};});
 assert.equal(r.same&&r.different,true);assert.equal(r.foreign.code,'OPERATION_INVALID');assert.equal(r.forged.code,'OPERATION_INVALID');assert.equal(r.events,1);
});
test('preparation is unlocked, final synchronous read/apply occurs once and invalidates old preparations',async()=>{
 const e=setup(),r=await e.run(async function(){const x=a.prepare('restore-current'),old=b.prepare('restore-current');let called=0;const before=lockCalls;
  const result=await a.apply(x.value.ticket,'signature',()=> 'signature',()=>{called++;return 'done';});return {before,result,called,stale:b.check(old.value.ticket),repeat:a.check(x.value.ticket)};});
 assert.equal(r.before,0);assert.equal(r.result.ok,true);assert.equal(r.called,1);assert.equal(r.stale.code,'SOURCE_CHANGED');assert.equal(r.repeat.code,'OPERATION_INVALID');
});
test('native events, source replacement and config changes refuse stale application without mutation',async()=>{
 for(const kind of ['event','history','config']){const e=setup();e.context.kind=kind;const r=await e.run(async function(){const x=a.prepare('restore-current');let mutations=0;
  if(kind==='event')event();if(kind==='history')host.State.history=[{title:'Start',variables:{}}];if(kind==='config')host.Config.saves.id='other';
  const result=await a.apply(x.value.ticket,'s',()=> 's',()=>mutations++);return {result,mutations,scope:a.inspect().value.source,old:x.value.source};});
  assert.equal(r.result.code,'SOURCE_CHANGED',kind);assert.equal(r.mutations,0);if(kind!=='event')assert.notEqual(r.scope.sourceInstanceId,r.old.sourceInstanceId);}
});
test('final reader detects unreported in-place changes and refuses asynchronous or stale checking',async()=>{
 const e=setup(),r=await e.run(async function(){let mutations=0;const bad=await a.apply(a.prepare('restore-current').value.ticket,'old',()=> 'new',()=>mutations++);
  const asyncRead=await a.apply(a.prepare('restore-current').value.ticket,'s',()=>Promise.resolve('s'),()=>mutations++);
  const changedRead=await a.apply(a.prepare('restore-current').value.ticket,'s',()=>{event();return 's';},()=>mutations++);return {bad,asyncRead,changedRead,mutations};});
 assert.equal(r.bad.code,'SOURCE_CHANGED');assert.equal(r.asyncRead.code,'SOURCE_CHECK_INVALID');assert.equal(r.changedRead.code,'SOURCE_CHANGED');assert.equal(r.mutations,0);
});
test('busy or unsupported Web Locks and cancelled preparation never apply game state',async()=>{
 const e=setup(),r=await e.run(async function(){let mutations=0;held=true;const busy=await a.apply(a.prepare('restore-current').value.ticket,'s',()=> 's',()=>mutations++);held=false;
  const abort=new AbortController();abort.abort();const cancel=await a.apply(a.prepare('restore-current').value.ticket,'s',()=> 's',()=>mutations++,{signal:abort.signal});
  delete host.navigator.locks;const unsupported=await a.apply(a.prepare('restore-current').value.ticket,'s',()=> 's',()=>mutations++);return {busy,cancel,unsupported,mutations};});
 assert.equal(r.busy.code,'OPERATION_BUSY');assert.equal(r.cancel.code,'CANCELLED');assert.equal(r.unsupported.code,'ENGINE_UNSUPPORTED');assert.equal(r.mutations,0);
});
test('uncertain mutation blocks dependent work even after all modules dispose and reacquire',async()=>{
 const e=setup(),r=await e.run(async function(){const failed=await a.apply(a.prepare('restore-current').value.ticket,'s',()=> 's',()=>{throw Error('after possible mutation');});
  const other=b.prepare('restore-current');a.dispose();b.dispose();const listenersAfter=events.size;const c=acquireOperationSession(host,'rewind').value;
  return {failed,other,reacquired:c.prepare('restore-current'),inspect:c.inspect(),listenersAfter,listenersNow:events.size};});
 assert.equal(r.failed.code,'RECOVERY_PENDING');assert.equal(r.failed.details.applicationAttempted,true);assert.equal(r.other.code,'RECOVERY_PENDING');assert.equal(r.reacquired.code,'RECOVERY_PENDING');assert.ok(r.inspect.value.recoveryPending);assert.equal(r.listenersAfter,0);assert.equal(r.listenersNow,1);
});
test('async mutation and lock failure after application preserve uncertainty; owner disposal does not cancel peers',async()=>{
 const e=setup(),r=await e.run(async function(){const t=b.prepare('restore-current');a.dispose();const peer=b.check(t.value.ticket);const result=await b.apply(t.value.ticket,'s',()=> 's',()=>Promise.resolve('late'));return {peer,result,next:b.prepare('restore-current')};});
 assert.equal(r.peer.ok,true);assert.equal(r.result.code,'RECOVERY_PENDING');assert.equal(r.next.code,'RECOVERY_PENDING');
 const f=setup(),x=await f.run(async function(){host.navigator.locks.request=async(name,opt,fn)=>{fn({name});throw Error('transport failed after callback');};
  const result=await a.apply(a.prepare('restore-current').value.ticket,'s',()=> 's',()=> 'applied');return {result,next:a.prepare('restore-current')};});
 assert.equal(x.result.code,'RECOVERY_PENDING');assert.equal(x.next.code,'RECOVERY_PENDING');
});
test('cancelling an owned preparation revokes that ticket without invalidating a peer',async()=>{
 const e=setup(),r=await e.run(async function(){const x=a.prepare('restore-current'),y=b.prepare('restore-current'),foreign=a.cancel(y.value.ticket),own=a.cancel(x.value.ticket);
  return {foreign,own,revoked:a.check(x.value.ticket),peer:b.check(y.value.ticket)};});
 assert.equal(r.foreign.code,'OPERATION_INVALID');assert.equal(r.own.ok,true);assert.equal(r.revoked.code,'OPERATION_INVALID');assert.equal(r.peer.ok,true);
});

test('only an owned operation can retain uncertainty after its synchronous work or receipt failure',async()=>{
 const e=setup(),r=await e.run(async function(){const ticket=a.prepare('restore-current').value.ticket;const foreign=b.markUncertain(ticket,'foreign');await a.apply(ticket,'s',()=> 's',()=>true);
  const pending=a.markUncertain(ticket,'receipt failed'),blocked=b.prepare('restore-current');return {foreign,pending,blocked};});
 assert.equal(r.foreign.code,'OPERATION_INVALID');assert.equal(r.pending.code,'RECOVERY_PENDING');assert.equal(r.blocked.code,'RECOVERY_PENDING');
});
test('active mutation is visible to peers only inside synchronous application and denies reentrant preparations',async()=>{
 const e=setup(),r=await e.run(async function(){const old=b.prepare('restore-current').value.ticket;let during,prepare,check,readActive;
  const result=await a.apply(a.prepare('restore-current').value.ticket,'s',()=>{readActive=b.inspect().value.activeMutation;return 's';},()=>{
   during=b.inspect().value.activeMutation;during.module='tampered';prepare=b.prepare('restore-current');check=b.check(old);return b.inspect().value.activeMutation;});
  return {readActive,during,prepare,check,result,after:b.inspect().value.activeMutation};});
 assert.equal(r.readActive,null);assert.equal(r.prepare.code,'OPERATION_BUSY');assert.equal(r.check.code,'OPERATION_BUSY');assert.equal(r.result.value.value.module,'rewind');assert.equal(r.after,null);
 const f=setup(),x=await f.run(async function(){await a.apply(a.prepare('restore-current').value.ticket,'s',()=> 's',()=>{throw Error('failed');});return b.inspect().value;});
 assert.equal(x.activeMutation,null);assert.ok(x.recoveryPending);
});

test('denied lock lookup or request preserves read access and does not enter mutation',async()=>{
 const f=setup(),r=await f.run(async function(){
  let calls=0;const ticket=a.prepare('restore-current').value.ticket;
  const apply=()=>a.apply(ticket,'s',()=> 's',()=>calls++);
  host.navigator={get locks(){throw Error('blocked');}};
  const mode=a.inspect().value.mutationMode,lookup=await apply();
  host.navigator={locks:{request:async()=>{throw Error('denied');}}};
  const denied=await apply();
  return {mode,lookup,denied,calls,read:a.inspect().ok,valid:a.check(ticket).ok};
 });
 assert.equal(r.mode,'unsupported');assert.equal(r.calls,0);assert.ok(r.read&&r.valid);
 for(const result of [r.lookup,r.denied]){
  assert.equal(result.code,'OPERATION_LOCK_FAILED');assert.equal(result.details.applicationAttempted,false);
 }
});
