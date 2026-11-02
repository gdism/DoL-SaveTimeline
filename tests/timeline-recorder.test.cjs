const {test}=require('node:test'),assert=require('node:assert/strict');
const {timelineFixture}=require('./timeline-fixture.cjs');
function setup(){
 const e=timelineFixture();e.context.testTurn=()=>new Promise(resolve=>setImmediate(resolve));
 e.evaluate(`var recorder=createTimelineRecorder(host,service,()=>actor),started=recorder.start(),recording=started.value.recording;
 async function tick(){const first=scheduled.entries().next().value;if(first){scheduled.delete(first[0]);first[1]();}await testTurn();}
 async function settle(){for(let i=0;i<10000;i++){await tick();const s=recorder.inspect(recording).value;if(!s.inFlight&&(!s.pending||s.problem))return s;}throw Error('Fixture queue timeout');}`);
 return e;
}
test('automatic native producer captures each intermediate before asynchronous initialization and drain',async()=>{
 const e=setup(),r=await e.run(async function(){for(let i=0;i<12;i++)step();const before=recorder.inspect(recording),rowsBefore=records.nodes.size;
  host.State.history[host.State.activeIndex].variables.value=999;const final=await settle(),rows=[...records.nodes.values()].sort((a,b)=>a.seq-b.seq),values=[];
  for(const row of rows)values.push((await service.reconstruct(row.nodeId)).value.decoded.moment.variables.value);
  return {before,rowsBefore,final,values,history:host.State.history.length};});
 assert.equal(r.rowsBefore,0);assert.equal(r.before.value.captured,13);assert.equal(r.before.value.pending,13);assert.equal(r.final.verified,13);assert.equal(r.final.pending,0);
 assert.deepEqual(Array.from(r.values),Array.from({length:13},(_,i)=>i+1));assert.equal(r.history,5);assert.equal(r.final.defaultStartup,false);assert.equal(r.final.pendingTargetUtf16Bytes,0);assert.equal(r.final.pendingLogicalInputUtf16Bytes,0);
});
test('rapid native steps while initialization is in flight remain separately captured and persisted',async()=>{
 const e=setup(),r=await e.run(async function(){let release;const gate=new Promise(resolve=>release=resolve),initialize=driver.initialize;driver.initialize=async(...args)=>{await gate;return initialize(...args);};
  await tick();for(let i=0;i<6;i++)step();const during=recorder.inspect(recording).value;release();const final=await settle();return {during,final,nodes:records.nodes.size};});
 assert.equal(r.during.inFlight,true);assert.equal(r.during.inFlightDurableOutcomeUnconfirmed,true);assert.equal(r.during.committedUnverifiedComplete,false);assert.equal(r.during.captured,7);assert.equal(r.during.pending,7);assert.equal(r.final.verified,7);assert.equal(r.nodes,7);
});
test('each write is a separate task and playing engine waits for passage end without polling',async()=>{
 const e=setup(),r=await e.run(async function(){fault.playing=true;await tick();const waiting=recorder.inspect(recording).value,timers=scheduled.size;step();await tick();const still=records.nodes.size;
  fault.playing=false;emit(':passageend');const final=await settle();return {waiting,timers,still,final};});
 assert.equal(r.waiting.waitingForEngine,true);assert.equal(r.timers,0);assert.equal(r.still,0);assert.equal(r.final.verified,2);
});
test('write failure is visible without automatic retry or lost newly captured steps',async()=>{
 const e=setup(),r=await e.run(async function(){fault.stageFail=true;const failed=await settle();const stagesBefore=stages;for(let i=0;i<4;i++)step();await tick();const backlog=recorder.inspect(recording).value;
  fault.stageFail=false;const retry=recorder.retry(recording),final=await settle();return {failed,backlog,stagesBefore,retry,final,nodes:records.nodes.size};});
 assert.ok(r.failed.problem);assert.equal(r.failed.processing,false);assert.equal(r.failed.capturing,true);assert.equal(r.backlog.pending,5);assert.equal(r.stagesBefore,0);assert.equal(r.retry.ok,true);assert.equal(r.final.verified,5);assert.equal(r.nodes,5);
});
test('cancel after staging preserves committed-unverified frontier, then explicit retry drains same captures without resuming capture',async()=>{
 const e=setup(),r=await e.run(async function(){step();fault.afterStage=()=>recorder.cancel(recording);const failed=await settle(),node=failed.pendingNodes[0].nodeId,body=await recorder.readPending(recording,node);
  step();const cancelled=recorder.inspect(recording).value;fault.afterStage=null;recorder.retry(recording);const final=await settle();return {failed,body,cancelled,final,nodes:records.nodes.size};});
 assert.equal(r.failed.committedUnverified,1);assert.equal(r.failed.verified,0);assert.equal(r.body.ok,true);assert.equal(r.body.value.verified,false);assert.equal(r.cancelled.captured,2);assert.equal(r.final.capturing,false);assert.equal(r.final.verified,2);assert.equal(r.nodes,2);
});
test('cancel immediately keeps pending body and permits a separate future recording without joining missed steps',async()=>{
 const e=setup(),r=await e.run(async function(){const cancelled=recorder.cancel(recording);step();const before=recorder.inspect(recording).value,body=await recorder.readPending(recording,before.pendingNodes[0].nodeId),next=recorder.start();
  return {cancelled,before,body,next,old:started.value,records:records.nodes.size};});
 assert.equal(r.cancelled.ok,true);assert.equal(r.before.captured,1);assert.equal(r.body.value.storage,'captured-memory');assert.equal(r.records,0);assert.equal(r.next.ok,true);assert.notEqual(r.next.value.branchId,r.old.branchId);assert.notEqual(r.next.value.profileId,r.old.profileId);
});
test('protected mutation and compensation native events do not enter automatic recording, peers see synchronous boundary',async()=>{
 const e=setup(),r=await e.run(async function(){const peer=acquireOperationSession(host,'backup').value,ticket=peer.prepare('restore-current').value.ticket;let during,created,captured;
  const applied=await peer.apply(ticket,'same',()=> 'same',()=>{during=actor.value.inspect().value.activeMutation;created=service.create();captured=service.capture(started.value.writer);step();step();return 'simulated application and compensation';});
  const final=recorder.inspect(recording).value;return {during,created,captured,applied,final,after:actor.value.inspect().value.activeMutation};});
 assert.equal(r.during.module,'backup');assert.equal(r.created.code,'OPERATION_BUSY');assert.equal(r.captured.code,'OPERATION_BUSY');assert.equal(r.applied.ok,true);assert.equal(r.after,null);assert.equal(r.final.captured,1);assert.equal(r.final.problem.code,'PROTECTED_MUTATION');assert.equal(r.final.capturing,false);
});
test('native backward activation is a visible branch requirement and preserves already captured queue',async()=>{
 const e=setup(),r=await e.run(async function(){step();step();back(0);const state=recorder.inspect(recording).value,body=await recorder.readPending(recording,state.pendingNodes[2].nodeId);return {state,body,records:records.nodes.size};});
 assert.equal(r.state.captured,3);assert.equal(r.state.pending,3);assert.equal(r.state.capturing,false);assert.equal(r.state.problem.code,'BRANCH_REQUIRED');assert.equal(r.body.value.verified,false);assert.equal(r.records,0);
});
test('same current native moment repeated history event is not duplicated before or after verification',async()=>{
 const e=setup(),r=await e.run(async function(){emit(':historyupdate');await settle();emit(':historyupdate');const final=await settle();return {final,nodes:records.nodes.size};});
 assert.equal(r.final.captured,1);assert.equal(r.final.verified,1);assert.equal(r.nodes,1);
});
test('opaque recording capability and disposal revoke timers/listeners without deleting evidence',async()=>{
 const e=setup(),r=await e.run(async function(){await settle();step();const forged=recorder.inspect({...recording}),other=createTimelineRecorder(host,service,()=>actor).inspect(recording),before=records.nodes.size;
  recorder.dispose();step();return {forged,other,before,after:records.nodes.size,timers:scheduled.size,inspect:recorder.inspect(recording),listeners:handlers.filter(x=>x.name.includes('.ab2Recorder')).length};});
 assert.equal(r.forged.code,'OPERATION_INVALID');assert.equal(r.other.code,'OPERATION_INVALID');assert.equal(r.inspect.code,'MODULE_DISPOSED');assert.equal(r.before,r.after);assert.equal(r.timers,0);assert.equal(r.listeners,0);
});
test('source replacement immediately after verified publication preserves known durable success without joining the new source',async()=>{
 const e=setup(),r=await e.run(async function(){fault.afterPublish=()=>{host.State.history=[clone(host.State.history[host.State.activeIndex])];host.State.activeIndex=0;};
  const final=await settle(),read=await service.reconstruct(final.lastVerified.nodeId);return {final,read,nodes:records.nodes.size};});
 assert.equal(r.final.verified,1);assert.equal(r.final.pending,0);assert.equal(r.final.processing,false);assert.equal(r.final.problem.code,'SOURCE_CHANGED');assert.equal(r.read.ok,true);assert.equal(r.nodes,1);
});

test('retry while capture is active preserves capture of the next native step',async()=>{
 const e=setup(),r=await e.run(async function(){fault.stageFail=true;await settle();fault.stageFail=false;const retry=recorder.retry(recording);await settle();const before=recorder.inspect(recording).value;step();const after=recorder.inspect(recording).value;const final=await settle();return {retry,before,after,final,nodes:records.nodes.size};});
 assert.equal(r.retry.ok,true);assert.equal(r.before.capturing,true);assert.equal(r.after.capturing,true);assert.equal(r.after.captured,r.before.captured+1);assert.equal(r.final.verified,r.after.captured);assert.equal(r.nodes,r.after.captured);
});
