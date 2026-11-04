const {test}=require('node:test'),assert=require('node:assert/strict');const {timelineFixture}=require('./timeline-fixture.cjs');
function setup(){const e=timelineFixture();e.context.testTurn=()=>new Promise(r=>setImmediate(r));e.evaluate(`
 var recorder=createTimelineRecorder(host,service,()=>actor),rootRecording=recorder.start().value;
 async function tick(){const a=scheduled.entries().next().value;if(a){scheduled.delete(a[0]);a[1]();}await testTurn();}
 async function allDone(){for(let i=0;i<15000;i++){await tick();const active=[rootRecording,...forks].map(x=>recorder.inspect(x.recording).value);if(active.every(s=>!s.inFlight&&(!s.pending||s.problem||!s.processing)))return active;}throw Error('dependency scheduler timeout');}var forks=[];
 `);return e;}

test('unpublished parent drains before dependent fork, then live queue takes priority over old future',async()=>{
 const e=setup(),r=await e.run(async function(){for(let i=0;i<7;i++)step();back(1);const f=recorder.forkAtCurrent(rootRecording.recording);forks.push(f.value);for(let i=0;i<5;i++)step();const before=recorder.inspect(f.value.recording).value,branchesBefore=records.branches.size,order=[];fault.afterPublish=()=>order.push([...records.jobs.values()].filter(j=>j.phase==='verified').map(j=>j.nodeId));const done=await allDone();return {f,before,done,branchesBefore,nodes:[...records.nodes.values()].map(n=>({id:n.nodeId,branch:n.branchId,seq:n.seq})),order};});
 assert.equal(r.f.ok,true);assert.equal(r.before.waitingForParent,true);assert.equal(r.before.captured,6);assert.equal(r.before.verified,0);assert.equal(r.branchesBefore,0);assert.equal(r.done[0].verified,8);assert.equal(r.done[1].verified,6);assert.equal(r.done[1].waitingForParent,false);
 const published=r.order.map(x=>Array.from(x).at(-1)),rows=Array.from(r.nodes);const oldParent=rows.find(x=>x.id===r.f.value.forkNodeId),newFirst=rows.find(x=>x.branch===r.f.value.branchId&&x.seq===1),oldLast=rows.find(x=>x.branch!==r.f.value.branchId&&x.seq===8);
 assert.ok(published.indexOf(oldParent.id)<published.indexOf(newFirst.id));assert.ok(published.indexOf(newFirst.id)<published.indexOf(oldLast.id));
});

test('committed-unverified parent never wakes child; manual same-parent retry preserves all captures',async()=>{
 const e=setup(),r=await e.run(async function(){step();step();back(0);const f=recorder.forkAtCurrent(rootRecording.recording).value;forks.push(f);step();fault.publishFail=true;
 for(let i=0;i<10000&&!recorder.inspect(rootRecording.recording).value.problem;i++)await tick();const failed=recorder.inspect(rootRecording.recording).value,waiting=recorder.inspect(f.recording).value,staged=stages,published=publishes,timers=scheduled.size;for(let i=0;i<3;i++)step();for(let i=0;i<60;i++)await tick();const noRetry=stages===staged&&publishes===published,still=recorder.inspect(f.recording).value;fault.publishFail=false;const retry=recorder.retry(rootRecording.recording),done=await allDone();return {failed,waiting,timers,noRetry,still,retry,done};});
 assert.equal(r.failed.committedUnverified,1);assert.equal(r.waiting.waitingForParent,true);assert.equal(r.waiting.verified,0);assert.equal(r.timers,0);assert.equal(r.noRetry,true);assert.equal(r.still.captured,5);assert.equal(r.retry.ok,true);assert.equal(r.done[0].verified,3);assert.equal(r.done[1].verified,5);
});

test('a storage fault predating native back is not silently retried by successful fork admission',async()=>{
 const e=setup(),r=await e.run(async function(){fault.stageFail=true;for(let i=0;i<10000&&!recorder.inspect(rootRecording.recording).value.problem;i++)await tick();step();back(0);const f=recorder.forkAtCurrent(rootRecording.recording).value;forks.push(f);fault.stageFail=false;for(let i=0;i<50;i++)await tick();const before={old:recorder.inspect(rootRecording.recording).value,child:recorder.inspect(f.recording).value,nodes:records.nodes.size};recorder.retry(rootRecording.recording);const done=await allDone();return {before,done};});assert.equal(r.before.old.processing,false);assert.equal(r.before.child.waitingForParent,true);assert.equal(r.before.nodes,0);assert.equal(r.done[1].verified,1);
});

test('multiple navigation generations form a dependency DAG and drain without polling or invented steps',async()=>{
 const e=setup(),r=await e.run(async function(){step();step();back(0);const a=recorder.forkAtCurrent(rootRecording.recording).value;forks.push(a);step();step();back(0);const b=recorder.forkAtCurrent(a.recording).value;forks.push(b);step();const before=forks.map(f=>recorder.inspect(f.recording).value);const done=await allDone();return {before,done,profiles:records.profiles.size,branches:records.branches.size,nodes:records.nodes.size};});assert.equal(r.before.every(x=>x.waitingForParent),true);assert.deepEqual(Array.from(r.done,x=>x.verified),[3,3,2]);assert.equal(r.profiles,1);assert.equal(r.branches,3);assert.equal(r.nodes,8);
});

test('cancelled dependent does not publish on later parent verification; explicit retry drains frozen inputs only',async()=>{
 const e=setup(),r=await e.run(async function(){step();back(0);const f=recorder.forkAtCurrent(rootRecording.recording).value;forks.push(f);step();const original=recorder.inspect(f.recording).value.pendingNodes.map(n=>n.nodeId);recorder.cancel(f.recording);await allDone();const paused=recorder.inspect(f.recording).value;step();recorder.retry(f.recording);const done=await allDone();return {paused,done,original,nodes:[...records.nodes.values()].filter(n=>n.branchId===f.branchId).map(n=>n.nodeId)};});assert.equal(r.paused.verified,0);assert.equal(r.paused.pending,2);assert.equal(r.done[1].capturing,false);assert.equal(r.done[1].verified,2);assert.deepEqual(Array.from(r.nodes),Array.from(r.original));
});

test('failed original initialization remains visible and child retains its independent target input',async()=>{
 const e=setup(),r=await e.run(async function(){step();back(0);const f=recorder.forkAtCurrent(rootRecording.recording).value;forks.push(f);step();fault.quota=true;for(let i=0;i<10000&&!recorder.inspect(rootRecording.recording).value.problem;i++)await tick();const before=recorder.inspect(f.recording).value,body=await recorder.readPending(f.recording,before.pendingNodes[0].nodeId);fault.quota=false;recorder.retry(rootRecording.recording);return {before,body,done:await allDone()};});assert.equal(r.before.waitingForParent,true);assert.equal(r.before.verified,0);assert.equal(r.body.ok,true);assert.equal(r.body.value.storage,'captured-memory');assert.equal(r.body.value.verified,false);assert.equal(r.done[1].verified,2);
});
