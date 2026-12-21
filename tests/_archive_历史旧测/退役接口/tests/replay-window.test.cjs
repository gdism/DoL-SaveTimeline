const {test}=require('node:test'),assert=require('node:assert/strict');const {timelineFixture}=require('./timeline-fixture.cjs');
function setup(){const e=timelineFixture();e.evaluate(`function nativeControl(){const codec=createMomentCodec(host),s=host.State;return dataTools.stringify({frames:s.history.map(m=>codec.encode(m,{enabled:true,seed:s.prng.seed,pull:m.pull}).value.wire),index:s.activeIndex,expired:[...s.expired],qc:s.qc});}`);return e;}
test('native root window preserves preceding and future frames, then every delta window matches actual native history',async()=>{
 const e=setup(),r=await e.run(async function(){const first=clone(host.State.history[0]),future=clone(first);first.title='Before';first.pull=0;future.title='Future';future.pull=3;host.State.history.unshift(first);host.State.history.push(future);host.State.activeIndex=1;
  const c=service.create({captureReplayContext:true}).value,expected=[nativeControl()],ids=[c.initialCapture.nodeId];await service.initialize(c.writer);await service.append(c.writer,c.initialCapture.capture);
  for(let i=0;i<8;i++){step('Step'+i);const next=service.capture(c.writer,{anchor:i===5}).value;expected.push(nativeControl());ids.push(next.nodeId);await service.append(c.writer,next.capture);}
  const values=[];for(const id of ids){const read=await service.readReplayWindow(id);if(!read.ok)return {read};values.push({native:dataTools.stringify(dataTools.parse(read.value.wire).native),cache:read.value.cacheUsed,applied:read.value.stateApplied,index:read.value.nativeState.index});}return {expected,values};});
 assert.ok(r.values,JSON.stringify(r.read));assert.deepEqual(Array.from(r.values,x=>x.native),Array.from(r.expected));assert.equal(r.values[0].index,1);assert.equal(r.values.every(x=>x.cache===false&&x.applied===false),true);
});
test('per-step changed limits, finite expired retention, zero and Infinity reproduce native create exactly',async()=>{
 const e=setup(),r=await e.run(async function(){const c=service.create({captureReplayContext:true}).value;await service.initialize(c.writer);await service.append(c.writer,c.initialCapture.capture);const states=[];
  for(const [maxStates,maxExpired] of [[2,3],[2,3],[2,1],[4,0],[1,0],[3,Infinity],[2,Infinity],[1,4]]){host.Config.history.maxStates=maxStates;host.Config.history.maxExpired=maxExpired;step('Limit'+states.length);const n=service.capture(c.writer).value,expected=nativeControl();await service.append(c.writer,n.capture);const actual=await service.readReplayWindow(n.nodeId);if(!actual.ok)return {actual};states.push({expected,actual:dataTools.stringify(dataTools.parse(actual.value.wire).native)});}return {states};});
 assert.ok(r.states,JSON.stringify(r.actual));assert.equal(r.states.length,8);for(const s of r.states)assert.equal(s.actual,s.expected);
});
test('bad old delta body outside a later independent complete window does not invalidate the later window',async()=>{
 const e=setup(),r=await e.run(async function(){const c=service.create({captureReplayContext:true}).value,ids=[c.initialCapture.nodeId];await service.initialize(c.writer);await service.append(c.writer,c.initialCapture.capture);
  for(let i=1;i<14;i++){step('Step'+i);const n=service.capture(c.writer,{anchor:i===7}).value;ids.push(n.nodeId);await service.append(c.writer,n.capture);}const expected=nativeControl();records.payloads.get(ids[1]).wire+=' ';
  return {bad:await service.readReplayWindow(ids[2]),good:await service.readReplayWindow(ids[13]),expected};});
 assert.equal(r.bad.ok,false);assert.equal(r.good.ok,true,JSON.stringify(r.good));assert.equal(JSON.stringify(r.good.value.nativeState.history.map(m=>m.title)),JSON.stringify(['Step9','Step10','Step11','Step12','Step13']));
});
test('historical v1 step remains a valid moment but cannot silently assume missing native history settings',async()=>{
 const e=setup(),r=await e.run(async function(){const c=service.create({captureReplayContext:true}).value;await service.initialize(c.writer);await service.append(c.writer,c.initialCapture.capture);step();const n=service.capture(c.writer).value;await service.append(c.writer,n.capture);
  const schema=createTimelineSchemas(host),{recordSha256,...body}=records.nodes.get(n.nodeId);body.schemaVersion=1;delete body.title;delete body.nativeHistory;const node=await schema.seal(body);records.nodes.set(n.nodeId,node);
  const {recordSha256:oldJob,...job}=records.jobs.get(n.nodeId);job.nodeRecordSha256=node.recordSha256;records.jobs.set(n.nodeId,await schema.seal(job));return {moment:await service.reconstruct(n.nodeId),window:await service.readReplayWindow(n.nodeId),root:await service.readReplayWindow(c.initialCapture.nodeId)};});
 assert.equal(r.moment.ok,true);assert.equal(r.window.code,'REPLAY_STEP_CONTEXT_UNAVAILABLE');assert.equal(r.root.ok,true);
});
test('a metadata title rebound with fresh checksums is rejected when its actual window body disagrees',async()=>{
 const e=setup(),r=await e.run(async function(){const c=service.create({captureReplayContext:true}).value;await service.initialize(c.writer);await service.append(c.writer,c.initialCapture.capture);step();const n=service.capture(c.writer).value;await service.append(c.writer,n.capture);
  const schema=createTimelineSchemas(host),{recordSha256,...body}=records.nodes.get(n.nodeId);body.title='Wrong';const node=await schema.seal(body);records.nodes.set(n.nodeId,node);const {recordSha256:ignored,...job}=records.jobs.get(n.nodeId);job.nodeRecordSha256=node.recordSha256;records.jobs.set(n.nodeId,await schema.seal(job));return service.readReplayWindow(n.nodeId);});assert.equal(r.code,'HASH_MISMATCH');
});
test('cancel and missing root context refuse without modifying the actual source',async()=>{
 const e=setup(),r=await e.run(async function(){const c=service.create().value;await service.initialize(c.writer);await service.append(c.writer,c.initialCapture.capture);const before=nativeControl(),controller=new TestAbortController();controller.abort();return {cancel:await service.readReplayWindow(c.initialCapture.nodeId,{signal:controller.signal}),missing:await service.readReplayWindow(c.initialCapture.nodeId),same:nativeControl()===before};});assert.equal(r.cancel.code,'CANCELLED');assert.equal(r.missing.code,'REPLAY_CONTEXT_UNAVAILABLE');assert.equal(r.same,true);
});
