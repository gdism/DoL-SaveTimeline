const {test}=require('node:test'),assert=require('node:assert/strict');const {timelineFixture}=require('./timeline-fixture.cjs');const {entryRestoreFixture}=require('./entry-restore-fixture.cjs');
function setup(){const e=timelineFixture();e.context.testTurn=()=>new Promise(r=>setImmediate(r));e.evaluate(`
 var recorder=createTimelineRecorder(host,service,()=>actor),startController=recorder.startSourceController().value,controller=startController.controller;
 function view(){return recorder.inspectSourceController(controller).value;}
 async function tick(){const a=scheduled.entries().next().value;if(a){scheduled.delete(a[0]);a[1]();}await testTurn();}
 async function drain(){for(let i=0;i<20000;i++){await tick();const c=view(),states=c.recordings.map(h=>recorder.inspect(h).value);if(c.phase==='failed')throw Error(dataTools.stringify(c.problem));if(states.every(s=>!s.inFlight&&(!s.pending||!s.processing)))return states;}throw Error('controller queue timeout');}
 function replace(){host.State.history=clone(host.State.history);host.State.variables=host.State.history[host.State.activeIndex].variables;emit(':historyupdate');}
 `);return e;}

test('one controller captures rapid steps, repeated backward/forward forks and every first step after each rotation',async()=>{
 const e=setup(),r=await e.run(async function(){for(let i=0;i<8;i++)step();back(2);back(1);back(3);step('NewOne');step('NewTwo');const before=view(),states=before.recordings.map(h=>recorder.inspect(h).value),done=await drain();return {before,states,done,profiles:records.profiles.size,branches:records.branches.size,nodes:records.nodes.size};});
 assert.equal(r.before.phase,'watching');assert.equal(r.before.transitions,3);assert.equal(r.before.lastTransition,'known-native-navigation');assert.deepEqual(Array.from(r.states,s=>s.captured),[9,1,1,3]);assert.deepEqual(Array.from(r.done,s=>s.verified),[9,1,1,3]);assert.equal(r.profiles,1);assert.equal(r.branches,4);assert.equal(r.nodes,14);
});

test('equal-valued history replacement starts an independent profile and preserves old frozen inputs',async()=>{
 const e=setup(),r=await e.run(async function(){step();step();const old=recorder.inspect(startController.recording).value;replace();const now=view(),current=recorder.inspect(now.recording).value;for(let i=0;i<6;i++)step();const done=await drain();return {old,now,current,done,profiles:records.profiles.size};});assert.equal(r.now.lastTransition,'independent-observed-source');assert.notEqual(r.old.profileId,r.current.profileId);assert.equal(r.profiles,2);assert.deepEqual(Array.from(r.done,s=>s.verified),[3,7]);
});

test('duplicate history and redraw events do not rotate, duplicate captures or create profiles',async()=>{
 const e=setup(),r=await e.run(async function(){emit(':historyupdate');emit(':passageinit');emit(':passageend');await drain();emit(':historyupdate');return {view:view(),state:recorder.inspect(view().recording).value,profiles:records.profiles.size};});assert.equal(r.view.transitions,0);assert.equal(r.state.captured,1);assert.equal(r.profiles,1);
});

test('unowned existing historical object is independent rather than guessed into known lineage',async()=>{
 const e=timelineFixture();e.context.testTurn=()=>new Promise(r=>setImmediate(r));e.evaluate(`step();step();var recorder=createTimelineRecorder(host,service,()=>actor),controller=recorder.startSourceController().value.controller;`);const r=await e.run(async function(){back(0);const c=recorder.inspectSourceController(controller).value;return {c,states:c.recordings.map(h=>recorder.inspect(h).value)};});assert.equal(r.c.lastTransition,'independent-observed-source');assert.notEqual(r.states[0].profileId,r.states[1].profileId);
});

test('prior write failure remains manual across automatic replacement and later captures remain independently readable',async()=>{
 const e=setup(),r=await e.run(async function(){fault.stageFail=true;for(let i=0;i<10000&&!recorder.inspect(startController.recording).value.problem;i++)await tick();replace();step();fault.stageFail=false;const done=await drain(),old=done[0],body=await recorder.readPending(startController.recording,old.pendingNodes[0].nodeId);return {done,body};});assert.equal(r.done[0].processing,false);assert.ok(r.done[0].problem);assert.equal(r.done[0].verified,0);assert.equal(r.done[1].verified,2);assert.equal(r.body.value.verified,false);
});

test('unsupported native gap fails visibly rather than creating a false independent continuation',async()=>{
 const e=setup(),r=await e.run(async function(){const m=clone(host.State.history[0]);host.State.history.push(m);host.State.activeIndex=1;host.State.variables=m.variables;emit(':historyupdate');return {view:view(),state:recorder.inspect(startController.recording).value};});assert.equal(r.view.phase,'failed');assert.equal(r.view.transitions,0);assert.equal(r.view.problem.code,'SOURCE_CHANGED');assert.equal(r.state.capturing,false);
});

test('opaque ownership, active admission exclusion, cancel and dispose leave no automatic restart',async()=>{
 const e=setup(),r=await e.run(async function(){const copied=recorder.inspectSourceController({...controller}),other=createTimelineRecorder(host,service,()=>actor).inspectSourceController(controller),start=recorder.start(),arm=recorder.armNativeStart();const cancel=recorder.cancelSourceController(controller);step();replace();const state=view(),counts=state.recordings.map(h=>recorder.inspect(h).value.captured);recorder.dispose();return {copied,other,start,arm,cancel,state,counts,timers:scheduled.size,listeners:handlers.filter(x=>x.name.includes('.ab2Sources')).length};});assert.equal(r.copied.code,'OPERATION_INVALID');assert.equal(r.other.code,'OPERATION_INVALID');assert.equal(r.start.code,'OPERATION_BUSY');assert.equal(r.arm.code,'OPERATION_BUSY');assert.equal(r.cancel.ok,true);assert.equal(r.state.phase,'cancelled');assert.deepEqual(Array.from(r.counts),[1]);assert.equal(r.timers,0);assert.equal(r.listeners,0);
});

test('unknown protected mutation stays held and cannot manufacture an independent source afterwards',async()=>{
 const e=setup(),r=await e.run(async function(){await drain();const peer=acquireOperationSession(host,'backup').value,t=peer.prepare('restore-current').value.ticket;await peer.apply(t,'same',()=> 'same',()=>{replace();});step();step();return {view:view(),state:recorder.inspect(startController.recording).value,profiles:records.profiles.size};});assert.equal(r.view.phase,'protected');assert.equal(r.view.transitions,0);assert.equal(r.state.captured,1);assert.equal(r.profiles,1);
});

test('verified protected entry apply hands controller to its actual fork and still holds publication for the receipt',async()=>{
 const e=await entryRestoreFixture(true),r=await e.run(async function(){const c=forkRecorder.startSourceController().value;for(let i=0;i<10000;i++){await tickFork();const s=forkRecorder.inspect(c.recording).value;if(!s.pending&&!s.inFlight)break;}
 const p=await entryService.prepareRestore(entryWindow);let during;fault.onResultDigest=()=>{step('NewOne');step('NewTwo');during={controller:forkRecorder.inspectSourceController(c.controller).value,recording:forkRecorder.inspect(observedFork.recording).value};};const applied=await entryService.applyRestore(p.value.operationId);if(!applied.ok)return {applied};const activated=await forkRecorder.activateRestoredFork(observedFork.recording);step('AfterReceipt');const done=await drainFork();return {applied,activated,during,done,controller:forkRecorder.inspectSourceController(c.controller).value,previous:forkRecorder.inspect(c.recording).value,profiles:records.profiles.size,branches:records.branches.size};});assert.equal(r.applied.ok,true,JSON.stringify(r));assert.equal(r.during.controller.lastTransition,'owned-verified-restore-fork');assert.equal(r.during.recording.publicationHeldForReceipt,true);assert.equal(r.during.recording.verified,0);assert.equal(r.during.recording.captured,2);assert.equal(r.done.verified,3);assert.equal(r.controller.transitions,1);assert.equal(r.previous.problem,null);assert.equal(r.previous.sealedBatch,true);assert.equal(r.previous.pending,0);assert.equal(r.profiles,2);assert.equal(r.branches,3);
});

test('back to the owned virtual restored parent after receipt verification keeps its original lineage',async()=>{
 const e=await entryRestoreFixture(true),r=await e.run(async function(){const c=forkRecorder.startSourceController().value;for(let i=0;i<10000;i++){await tickFork();const s=forkRecorder.inspect(c.recording).value;if(!s.pending&&!s.inFlight)break;}const p=await entryService.prepareRestore(entryWindow);await entryService.applyRestore(p.value.operationId);await forkRecorder.activateRestoredFork(observedFork.recording);step('A');step('B');await drainFork();back(2);const view=forkRecorder.inspectSourceController(c.controller).value;for(let i=0;i<10000;i++){await tickFork();const s=forkRecorder.inspect(view.recording).value;if(!s.pending&&!s.inFlight)break;}const current=forkRecorder.inspect(view.recording).value,window=await service.readReplayWindow(current.lastVerified?.nodeId);return {view,current,window,profiles:records.profiles.size,parent:dataTools.parse(entryWindow).target};});assert.equal(r.view.phase,'watching',JSON.stringify(r));assert.equal(r.view.lastTransition,'known-native-navigation');assert.equal(r.current.forkNodeId,r.parent.nodeId);assert.equal(r.current.parentBranchId,r.parent.branchId);assert.equal(r.current.verified,1);assert.equal(r.window.ok,true,JSON.stringify(r.window));assert.equal(r.profiles,2);
});

test('navigation while a protected receipt is still unverified cannot publish an independent source',async()=>{
 const e=await entryRestoreFixture(true),r=await e.run(async function(){const c=forkRecorder.startSourceController().value;for(let i=0;i<10000;i++){await tickFork();const s=forkRecorder.inspect(c.recording).value;if(!s.pending&&!s.inFlight)break;}const p=await entryService.prepareRestore(entryWindow);let during;fault.onResultDigest=()=>{step('A');back(0);during=forkRecorder.inspectSourceController(c.controller).value;};const result=await entryService.applyRestore(p.value.operationId);return {during,result,profiles:records.profiles.size,branches:records.branches.size};});assert.equal(r.during.phase,'failed');assert.equal(r.during.problem.code,'RECOVERY_PENDING');assert.equal(r.during.recordings.length,2);assert.equal(r.profiles,2);assert.equal(r.branches,2);
});
