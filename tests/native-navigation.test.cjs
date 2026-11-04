const {test}=require('node:test'),assert=require('node:assert/strict');
const {timelineFixture}=require('./timeline-fixture.cjs');
function setup(){const e=timelineFixture();e.context.testTurn=()=>new Promise(r=>setImmediate(r));e.evaluate(`
 var recorder=createTimelineRecorder(host,service,()=>actor),originRecording=recorder.start().value;
 function control(){const s=host.State,c=createMomentCodec(host);return dataTools.stringify({frames:s.history.map(m=>c.encode(m,{enabled:true,seed:s.prng.seed,pull:m.pull}).value.wire),index:s.activeIndex,expired:[...s.expired],qc:s.qc});}
 async function tick(){const a=scheduled.entries().next().value;if(a){scheduled.delete(a[0]);a[1]();}await testTurn();}
 async function settle(h){for(let i=0;i<10000;i++){await tick();const s=recorder.inspect(h).value;if(!s.inFlight&&(!s.pending||s.problem))return s;}throw Error('queue timeout');}
 `);return e;}

test('known native backward forks preserve navigation-time capped window and old future across cold readers',async()=>{
 const e=setup(),r=await e.run(async function(){for(let i=0;i<8;i++)step('Step'+i);const old=await settle(originRecording.recording),oldId=old.lastVerified.nodeId,oldWire=(await service.reconstruct(oldId)).value.wire;
 back(1);const expected=control(),fork=recorder.forkAtCurrent(originRecording.recording);if(!fork.ok)return {fork};const before=recorder.inspect(fork.value.recording).value,anchor=fork.value.initialNodeId;
 step('ForkOne');const expectedNext=control();const done=await settle(fork.value.recording),cold=createTimelineRepository(host,driver),window=await cold.readReplayWindow(anchor),next=await cold.readReplayWindow(done.lastVerified.nodeId),oldAgain=await cold.reconstruct(oldId);
 return {fork,before,done,expected,expectedNext,window,next,oldSame:oldAgain.value?.wire===oldWire,profiles:records.profiles.size,branches:records.branches.size,old:recorder.inspect(originRecording.recording).value};});
 assert.equal(r.fork.ok,true,JSON.stringify(r));assert.equal(r.before.captured,1);assert.equal(r.before.initializationAnchors,1);assert.equal(r.done.verified,2);assert.equal(r.window.ok,true,JSON.stringify(r.window));assert.equal(JSON.stringify(r.window.value.nativeState.expired),JSON.stringify(['Start','Step0','Step1','Step2']));
 assert.equal(JSON.stringify(r.window.value.nativeState.history.map(m=>m.title)),JSON.stringify(['Step3','Step4','Step5','Step6','Step7']));assert.equal(r.window.value.nativeState.index,1);
 assert.equal(r.window.value.wire.includes('native-navigation-anchor'),false);assert.equal(r.next.ok,true,JSON.stringify(r.next));
 const native=w=>JSON.stringify(JSON.parse(w).native);assert.equal(native(r.window.value.wire),r.expected);assert.equal(native(r.next.value.wire),r.expectedNext);assert.equal(r.oldSame,true);assert.equal(r.profiles,1);assert.equal(r.branches,2);assert.equal(r.old.sealedBatch,true);
});

test('known native forward activation can fork with its actual future context',async()=>{
 const e=setup(),r=await e.run(async function(){step('A');step('B');step('C');await settle(originRecording.recording);back(0);back(2);const expected=control(),fork=recorder.forkAtCurrent(originRecording.recording);if(!fork.ok)return {fork};await settle(fork.value.recording);const w=await service.readReplayWindow(fork.value.initialNodeId);return {fork,w,expected};});
 assert.equal(r.fork.ok,true,JSON.stringify(r));assert.equal(r.w.ok,true,JSON.stringify(r.w));assert.equal(JSON.stringify(JSON.parse(r.w.value.wire).native),r.expected);assert.equal(r.w.value.nativeState.index,2);
});

test('unverified original parent is synchronously captured as a waiting dependency, not already saved',async()=>{
 const e=setup(),r=await e.run(async function(){step();back(0);const fork=recorder.forkAtCurrent(originRecording.recording);return {fork,state:recorder.inspect(fork.value.recording).value,nodes:records.nodes.size,branches:records.branches.size};});assert.equal(r.fork.ok,true);assert.equal(r.state.waitingForParent,true);assert.equal(r.state.verified,0);assert.equal(r.state.pending,1);assert.equal(r.nodes,0);assert.equal(r.branches,0);
});

test('same-valued replacement and copied/foreign capabilities cannot select a native parent',async()=>{
 const e=setup(),r=await e.run(async function(){await settle(originRecording.recording);const copied=recorder.forkAtCurrent({...originRecording.recording}),foreign=createTimelineRecorder(host,service,()=>actor).forkAtCurrent(originRecording.recording);host.State.history=[clone(host.State.history[0])];const replacement=recorder.forkAtCurrent(originRecording.recording);return {copied,foreign,replacement,branches:records.branches.size};});assert.equal(r.copied.code,'OPERATION_INVALID');assert.equal(r.foreign.code,'OPERATION_INVALID');assert.equal(r.replacement.code,'SOURCE_CHANGED');assert.equal(r.branches,1);
});

test('mutated native target and damaged durable parent fail without publishing a false fork',async()=>{
 const e=setup(),r=await e.run(async function(){step();await settle(originRecording.recording);back(0);const id=[...records.nodes.values()].find(n=>n.seq===1).nodeId;records.payloads.get(id).wire+=' ';const fork=recorder.forkAtCurrent(originRecording.recording);if(!fork.ok)return {fork};const failed=await settle(fork.value.recording);return {fork,failed,branches:records.branches.size,nodes:records.nodes.size};});assert.equal(r.fork.ok,true);assert.ok(r.failed.problem);assert.equal(r.failed.verified,0);assert.equal(r.failed.pending,1);assert.equal(r.branches,1);assert.equal(r.nodes,2);
});

test('navigation context corruption fails closed while ordinary old branch remains available',async()=>{
 const e=setup(),r=await e.run(async function(){step();step();const old=await settle(originRecording.recording);back(0);const fork=recorder.forkAtCurrent(originRecording.recording).value;await settle(fork.recording);records.replayContexts.get(fork.initialNodeId).wire+=' ';return {bad:await service.readReplayWindow(fork.initialNodeId),old:await service.readReplayWindow(old.lastVerified.nodeId)};});assert.equal(r.bad.ok,false);assert.equal(r.old.ok,true);
});

test('protected application cannot masquerade as natural native navigation',async()=>{
 const e=setup(),r=await e.run(async function(){await settle(originRecording.recording);const peer=acquireOperationSession(host,'backup').value,t=peer.prepare('restore-current').value.ticket;let fork;await peer.apply(t,'same',()=> 'same',()=>{fork=recorder.forkAtCurrent(originRecording.recording);});return fork;});assert.equal(r.code,'PROTECTED_MUTATION');
});
