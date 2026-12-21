const {test}=require('node:test'),assert=require('node:assert/strict');
const {timelineFixture}=require('./timeline-fixture.cjs');
function setup(){const e=timelineFixture();e.context.testTurn=()=>new Promise(r=>setImmediate(r));e.evaluate(`var recorder=createTimelineRecorder(host,service,()=>actor);async function tick(){const a=scheduled.entries().next().value;if(a){scheduled.delete(a[0]);a[1]();}await testTurn();}async function settle(h){for(let i=0;i<10000;i++){await tick();const s=recorder.inspect(h).value;if(!s.inFlight&&(!s.pending||s.problem))return s;}throw Error('Native boundary queue did not drain');}`);return e;}

test('busy native boundary starts synchronously and captures all same-stack steps before any timer or IO',async()=>{
 const e=setup(),r=await e.run(async function(){fault.playing=true;const arm=recorder.armNativeStart(),publicBypass=recorder.start({allowPlaying:true});const refs=[];for(let i=0;i<8;i++){step();refs.push(createMomentCodec(host).capture().value.wire);}const started=recorder.inspectNativeStart(arm.value.start),before=recorder.inspect(started.value.recording).value,rowsBefore=records.nodes.size;fault.playing=false;emit(':passageend');const final=await settle(started.value.recording),rows=[...records.nodes.values()].sort((a,b)=>a.seq-b.seq),wires=[];for(const row of rows)wires.push((await service.reconstruct(row.nodeId)).value.wire);return {arm,publicBypass,started,before,rowsBefore,final,refs,wires};});
 assert.equal(r.arm.value.phase,'waiting');assert.equal(r.publicBypass.code,'OPERATION_BUSY');assert.equal(r.started.value.phase,'recording');assert.equal(r.started.value.boundaryKind,'observed-new-native-entry');assert.equal(r.before.captured,8);assert.equal(r.before.pending,8);assert.equal(r.rowsBefore,0);assert.equal(r.final.verified,8);assert.deepEqual(Array.from(r.wires),Array.from(r.refs));assert.equal(r.started.value.defaultStartup,false);
});

test('an initially empty native history can establish its first root during the playing stack',async()=>{
 const e=setup(),r=await e.run(async function(){const first=clone(host.State.history[0]);host.State.history=[];host.State.activeIndex=-1;fault.playing=true;const armed=recorder.armNativeStart();emit(':passageinit');host.State.history.push(first);host.State.activeIndex=0;host.State.variables=first.variables;emit(':historyupdate');emit(':passageend');const start=recorder.inspectNativeStart(armed.value.start).value;for(let i=0;i<4;i++)step();const before=recorder.inspect(start.recording).value;fault.playing=false;emit(':passageend');return {start,before,done:await settle(start.recording)};});
 assert.equal(r.start.phase,'recording');assert.equal(r.before.captured,5);assert.equal(r.done.verified,5);
});

test('duplicate history events and redraw do not start, while a same-value replacement gets an independent root',async()=>{
 const e=setup(),r=await e.run(async function(){const arm=recorder.armNativeStart();emit(':historyupdate');emit(':passageinit');emit(':passageend');const waiting=recorder.inspectNativeStart(arm.value.start).value;const wire=createMomentCodec(host).capture().value.wire;host.State.history=clone(host.State.history);emit(':historyupdate');const started=recorder.inspectNativeStart(arm.value.start).value;const pending=recorder.inspect(started.recording).value,body=await recorder.readPending(started.recording,pending.pendingNodes[0].nodeId);const done=await settle(started.recording);return {waiting,started,body,wire,done};});
 assert.equal(r.waiting.phase,'waiting');assert.equal(r.waiting.recording,null);assert.equal(r.started.boundaryKind,'observed-source-replacement');assert.equal(r.body.value.wire,r.wire);assert.equal(r.done.captured,1);assert.equal(r.done.verified,1);assert.equal(r.started.automaticSourceSwitching,false);
});

test('public start keeps its idle guard and native start capabilities reject foreign and copied handles',async()=>{
 const e=setup(),r=await e.run(async function(){fault.playing=true;const bypass=recorder.start(false),arm=recorder.armNativeStart(),copy=recorder.inspectNativeStart({...arm.value.start}),foreign=createTimelineRecorder(host,service,()=>actor).inspectNativeStart(arm.value.start),duplicate=recorder.armNativeStart();return {bypass,copy,foreign,duplicate};});
 assert.equal(r.bypass.code,'ENGINE_NOT_READY');assert.equal(r.copy.code,'OPERATION_INVALID');assert.equal(r.foreign.code,'OPERATION_INVALID');assert.equal(r.duplicate.code,'OPERATION_BUSY');
});

test('cancelling a waiting or started boundary request revokes only its owned recording and keeps pending input',async()=>{
 const e=setup(),r=await e.run(async function(){const a=recorder.armNativeStart();recorder.cancelNativeStart(a.value.start);step();const cancelled=recorder.inspectNativeStart(a.value.start).value;const b=recorder.armNativeStart();step();const started=recorder.inspectNativeStart(b.value.start).value;recorder.cancelNativeStart(b.value.start);step();const state=recorder.inspect(started.recording).value,body=await recorder.readPending(started.recording,state.pendingNodes[0].nodeId);return {cancelled,state,body,nodes:records.nodes.size,listeners:handlers.filter(x=>x.name.includes('.ab2NativeStart')).length};});
 assert.equal(r.cancelled.phase,'cancelled');assert.equal(r.cancelled.recording,null);assert.equal(r.state.capturing,false);assert.equal(r.state.processing,false);assert.equal(r.state.captured,1);assert.equal(r.body.ok,true);assert.equal(r.nodes,0);assert.equal(r.listeners,0);
});

test('protected synchronous application events fail the armed request instead of starting an unrelated producer',async()=>{
 const e=setup(),r=await e.run(async function(){const armed=recorder.armNativeStart(),ticket=actor.value.prepare('restore-current').value.ticket;const applied=await actor.value.apply(ticket,'same',()=> 'same',()=>{step();return 'protected-render';});return {applied,state:recorder.inspectNativeStart(armed.value.start).value,nodes:records.nodes.size,timers:scheduled.size};});
 assert.equal(r.applied.ok,true);assert.equal(r.state.phase,'failed');assert.equal(r.state.problem.code,'PROTECTED_MUTATION');assert.equal(r.state.recording,null);assert.equal(r.nodes,0);assert.equal(r.timers,0);
});

test('environment changes leave a terminal failure without automatic restart',async()=>{
 const e=setup(),r=await e.run(async function(){const armed=recorder.armNativeStart();host.StartConfig.version='changed';step();const failed=recorder.inspectNativeStart(armed.value.start).value;host.StartConfig.version='0.5.12.13';step();const later=recorder.inspectNativeStart(armed.value.start).value;return {failed,later,nodes:records.nodes.size,timers:scheduled.size};});
 assert.equal(r.failed.phase,'failed');assert.equal(r.failed.problem.code,'SOURCE_CHANGED');assert.equal(r.later.phase,'failed');assert.equal(r.nodes,0);assert.equal(r.timers,0);
});

test('arming refuses current array accessors without invoking them, and dispose revokes pending boundary listeners',async()=>{
 const e=setup(),r=await e.run(async function(){const first=host.State.history[0];let invoked=0;Object.defineProperty(host.State.history,'0',{configurable:true,get(){invoked++;return first;}});const unsupported=recorder.armNativeStart();Object.defineProperty(host.State.history,'0',{configurable:true,writable:true,value:first});const armed=recorder.armNativeStart();recorder.dispose();step();return {unsupported,invoked,inspect:recorder.inspectNativeStart(armed.value.start),listeners:handlers.filter(x=>x.name.includes('.ab2NativeStart')).length,nodes:records.nodes.size};});
 assert.equal(r.unsupported.code,'SOURCE_SHAPE_UNSUPPORTED');assert.equal(r.invoked,0);assert.equal(r.inspect.code,'MODULE_DISPOSED');assert.equal(r.listeners,0);assert.equal(r.nodes,0);
});

test('unsupported first-entry encoding fails without publishing or automatically recapturing a later clean entry',async()=>{
 const e=setup(),r=await e.run(async function(){const armed=recorder.armNativeStart();host.State.history=clone(host.State.history);host.State.history[0].variables.unsupported=()=>42;emit(':historyupdate');const failed=recorder.inspectNativeStart(armed.value.start).value;delete host.State.history[0].variables.unsupported;step();return {failed,later:recorder.inspectNativeStart(armed.value.start).value,nodes:records.nodes.size,timers:scheduled.size};});
 assert.equal(r.failed.phase,'failed');assert.equal(typeof r.failed.problem.code,'string');assert.equal(r.failed.recording,null);assert.equal(r.later.phase,'failed');assert.equal(r.nodes,0);assert.equal(r.timers,0);
});
