const {test}=require('node:test'),assert=require('node:assert/strict');const {timelineFixture}=require('./timeline-fixture.cjs');
test('root node and independent replay context publish together with full root/source bindings',async()=>{
 const e=timelineFixture(),r=await e.run(async function(){const c=service.create({captureReplayContext:true}),w=c.value.writer;await service.initialize(w);const root=c.value.initialCapture;
  const committed=await service.append(w,root.capture),read=await service.readReplayContext(root.nodeId),profile=records.profiles.get(c.value.profileId);return {c,committed,read,contextRows:records.replayContexts.size,profileHasWire:Object.hasOwn(profile,'wire')};});
 assert.equal(r.c.value.replayContextPreparation.ok,true);assert.equal(r.committed.ok,true,JSON.stringify(r.committed));assert.equal(r.committed.value.replayContextVerified,true);assert.equal(r.read.ok,true,JSON.stringify(r.read));assert.equal(r.read.value.rootResultSha256,r.committed.value.resultSha256);assert.equal(r.read.value.context.rootSlotIncluded,false);assert.equal(r.contextRows,1);assert.equal(r.profileHasWire,false);
});
test('old context-free roots remain reconstructible and explicitly unavailable for native replay',async()=>{
 const e=timelineFixture(),r=await e.run(async function(){const c=service.create().value;await service.initialize(c.writer);await service.append(c.writer,c.initialCapture.capture);return {read:await service.reconstruct(c.initialCapture.nodeId),context:await service.readReplayContext(c.initialCapture.nodeId),rows:records.replayContexts.size};});assert.equal(r.read.ok,true);assert.equal(r.context.code,'REPLAY_CONTEXT_UNAVAILABLE');assert.equal(r.rows,0);
});
test('context preparation failure is diagnosed separately and does not prevent independent realtime moment recording',async()=>{
 const e=timelineFixture(),r=await e.run(async function(){host.State.expired=new Proxy([],{ownKeys(){throw Error('unreadable historical context');}});const c=service.create({captureReplayContext:true});await service.initialize(c.value.writer);const root=await service.append(c.value.writer,c.value.initialCapture.capture);return {c,root,context:await service.readReplayContext(c.value.initialCapture.nodeId)};});assert.equal(r.c.ok,true);assert.equal(r.c.value.replayContextPreparation.ok,false);assert.equal(r.root.ok,true);assert.equal(r.root.value.replayContextVerified,false);assert.equal(r.context.code,'REPLAY_CONTEXT_UNAVAILABLE');
});
test('bad context readback keeps the staged root unpublished and retries only the same frozen body',async()=>{
 const e=timelineFixture(),r=await e.run(async function(){const c=service.create({captureReplayContext:true}).value;await service.initialize(c.writer);fault.corruptContextRead=true;const failed=await service.append(c.writer,c.initialCapture.capture),before=await service.inspectSource(c.writer);fault.corruptContextRead=false;
  const retry=await service.append(c.writer,c.initialCapture.capture);return {failed,before,retry,rows:records.replayContexts.size,nodes:records.nodes.size};});assert.equal(r.failed.ok,false);assert.equal(r.failed.details.committed,true);assert.equal(r.before.value.durableBranch.headSeq,0);assert.equal(r.retry.ok,true,JSON.stringify(r.retry));assert.equal(r.rows,1);assert.equal(r.nodes,1);
});
test('context from another same-valued root cannot replace the exact original root even with matching moment result SHA',async()=>{
 const e=timelineFixture(),r=await e.run(async function(){const a=service.create({captureReplayContext:true}).value,b=service.create({captureReplayContext:true}).value;
  for(const c of [a,b]){await service.initialize(c.writer);await service.append(c.writer,c.initialCapture.capture);}const first=records.replayContexts.get(a.initialCapture.nodeId),second=records.replayContexts.get(b.initialCapture.nodeId);records.replayContexts.set(a.initialCapture.nodeId,copy(second));
  return {same:first.rootResultSha256===second.rootResultSha256,refused:await service.readReplayContext(a.initialCapture.nodeId),other:await service.readReplayContext(b.initialCapture.nodeId)};});assert.equal(r.same,true);assert.equal(r.refused.code,'REPLAY_ROOT_MISMATCH');assert.equal(r.other.ok,true);
});
test('context corruption refuses replay context while ordinary valid moment reconstruction stays independently available',async()=>{
 const e=timelineFixture(),r=await e.run(async function(){const c=service.create({captureReplayContext:true}).value;await service.initialize(c.writer);await service.append(c.writer,c.initialCapture.capture);records.replayContexts.get(c.initialCapture.nodeId).wire+=' ';return {context:await service.readReplayContext(c.initialCapture.nodeId),moment:await service.reconstruct(c.initialCapture.nodeId)};});assert.equal(r.context.code,'HASH_MISMATCH');assert.equal(r.moment.ok,true);
});
test('literal marker text in a context error stays diagnostic and cannot abort otherwise valid realtime source creation',async()=>{
 const e=timelineFixture(),r=await e.run(async function(){host.State.expired=new Proxy([],{ownKeys(){throw Error('(revive:owned diagnostic)');}});const c=service.create({captureReplayContext:true});if(!c.ok)return {c};
  const original=c.value.replayContextPreparation.details.reason;c.value.replayContextPreparation.details.reason='changed returned DTO';await service.initialize(c.value.writer);const root=await service.append(c.value.writer,c.value.initialCapture.capture),inspected=await service.inspectSource(c.value.writer);return {c,root,original,inspected};});
 assert.equal(r.c.ok,true,JSON.stringify(r.c));assert.equal(r.root.ok,true);assert.equal(r.inspected.value.replayContextPreparation.details.reason,r.original);assert.match(r.original,/revive:owned diagnostic/);
});
