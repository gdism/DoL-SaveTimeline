const {test}=require('node:test'),assert=require('node:assert/strict');const {timelineFixture}=require('./timeline-fixture.cjs');
test('source creation fixes an independent initial moment synchronously, then publishes only after verified storage',async()=>{
 const e=timelineFixture(),r=await e.run(async function(){const created=service.create(),writer=created.value.writer,initial=created.value.initialCapture,empty=records.profiles.size;
  host.State.history[0].variables.value=9;const read=await service.readCapture(writer,initial.capture),frozen=dataTools.parse(read.value.wire).moment.variables.value;
  const initialized=await service.initialize(writer),appended=await service.append(writer,initial.capture),state=await service.inspectSource(writer);
  return {createdOk:created.ok,empty,frozen,initialized,appended,state,counts:[records.nodes.size,records.payloads.size,records.jobs.size]};});
 assert.equal(r.createdOk,true);assert.equal(r.empty,0);assert.equal(r.frozen,1);assert.equal(r.initialized.ok,true,JSON.stringify(r.initialized));assert.equal(r.appended.ok,true,JSON.stringify(r.appended));assert.equal(r.appended.value.verified,true);assert.equal(r.state.value.durableBranch.headSeq,1);assert.equal(r.state.value.durableBranch.pendingNodeId,null);assert.deepEqual(Array.from(r.counts),[1,1,1]);
});
test('normal source revisions retain all intermediate captures, and indexed reconstruction reads only anchor plus dependent deltas',async()=>{
 const e=timelineFixture(),r=await e.run(async function(){const c=service.create().value,w=c.writer,captures=[c.initialCapture.capture];await service.initialize(w);
  for(let i=0;i<8;i++){step();const next=service.capture(w,{anchor:i===3});if(!next.ok)return {next};captures.push(next.value.capture);}
  const receipts=[];for(const capture of captures){const result=await service.append(w,capture);if(!result.ok)return {result};receipts.push(result.value);}
  io.length=0;const target=await service.reconstruct(receipts[2].nodeId),later=await service.reconstruct(receipts[7].nodeId),repeat=await service.append(w,captures[0]);
  return {target,later,repeat,receipts,io,count:records.nodes.size,history:host.State.history.length,state:await service.inspectSource(w)};});
 assert.equal(r.count,9,JSON.stringify(r.result||r.next));assert.equal(r.history,5);assert.equal(r.target.ok&&r.later.ok,true);assert.equal(r.target.value.decoded.moment.variables.value,3);assert.equal(r.target.value.bodyReads,3);assert.equal(r.later.value.bodyReads,4);assert.equal(r.target.value.cacheUsed,false);assert.equal(r.later.value.trace[0].kind,'anchor');assert.ok(r.later.value.trace.slice(1).every(x=>x.kind==='delta'&&x.via==='branch-seq-index'));assert.equal(r.repeat.value.existing,true);assert.equal(r.state.value.durableBranch.headSeq,9);assert.equal(r.state.value.pending.length,0);
});
test('forged and foreign capabilities cannot claim an existing profile even when all game save IDs and payload values match',async()=>{
 const e=timelineFixture(),r=await e.run(async function(){host.State.history[0].variables.saveId='same';const a=service.create().value,b=service.create().value;await service.initialize(a.writer);await service.initialize(b.writer);
  const forged=await service.initialize({...a.writer}),foreign=await service.append(b.writer,a.initialCapture.capture),first=await service.append(a.writer,a.initialCapture.capture),second=await service.append(b.writer,b.initialCapture.capture);
  const otherActor=acquireOperationSession(host,'rewind'),other=createTimelineService(host,()=>otherActor,guard,repository),otherOwner=await other.initialize(a.writer);
  return {distinct:a.profileId!==b.profileId,forged,foreign,otherOwner,first,second,profiles:records.profiles.size};});
 assert.equal(r.distinct,true);for(const k of ['forged','foreign','otherOwner'])assert.equal(r[k].code,'OPERATION_INVALID');assert.equal(r.first.ok&&r.second.ok,true);assert.equal(r.first.value.resultSha256,r.second.value.resultSha256);assert.equal(r.profiles,2);
});
test('a child cannot publish ahead of its parent, and captured bytes stay fixed while a request explicitly retries',async()=>{
 const e=timelineFixture(),r=await e.run(async function(){const c=service.create().value,w=c.writer;await service.initialize(w);step();const child=service.capture(w).value;host.State.history[host.State.activeIndex].variables.value=99;
  const early=await service.append(w,child.capture),root=await service.append(w,c.initialCapture.capture),ready=await service.append(w,child.capture),read=await service.reconstruct(child.nodeId);
  return {early,root,ready,value:read.value?.decoded.moment.variables.value,count:records.nodes.size};});
 assert.equal(r.early.ok,false);assert.equal(r.root.ok&&r.ready.ok,true,JSON.stringify(r.ready));assert.equal(r.value,2);assert.equal(r.count,2);
});
test('stage readback and publish failures leave an unverified frontier, then same-capture retry publishes exactly once',async()=>{
 for(const kind of ['corruptBodyRead','publishFail']){const e=timelineFixture();e.context.kind=kind;const r=await e.run(async function(){const c=service.create().value,w=c.writer;await service.initialize(w);fault[kind]=true;const failed=await service.append(w,c.initialCapture.capture);fault[kind]=false;
   const before=await service.inspectSource(w),unavailable=await service.reconstruct(c.initialCapture.nodeId),retried=await service.append(w,c.initialCapture.capture),after=await service.inspectSource(w);return {failed,before,unavailable,retried,after,stages,publishes};});
  assert.equal(r.failed.ok,false,kind);assert.equal(r.failed.details.committed,true);assert.equal(r.before.value.durableBranch.headSeq,0);assert.equal(r.before.value.durableBranch.pendingNodeId,r.before.value.pending[0].nodeId);assert.equal(r.unavailable.code,'NODE_NOT_VERIFIED');assert.equal(r.retried.ok,true,JSON.stringify(r.retried));assert.equal(r.after.value.durableBranch.headSeq,1);assert.equal(r.stages,1);assert.equal(r.publishes,1);
 }
});
test('cancel after staging preserves committed-unverified facts, while late cancel preserves the published node',async()=>{
 for(const when of ['stage','publish']){const e=timelineFixture();e.context.when=when;const r=await e.run(async function(){const c=service.create().value,w=c.writer;await service.initialize(w);const controller=new TestAbortController();fault[when==='stage'?'afterStage':'afterPublish']=()=>controller.abort();
   const result=await service.append(w,c.initialCapture.capture,{signal:controller.signal}),state=await service.inspectSource(w);return {result,state,stages,publishes};});
  if(when==='stage'){assert.equal(r.result.code,'CANCELLED');assert.equal(r.result.details.committed,true);assert.equal(r.state.value.durableBranch.headSeq,0);assert.equal(r.publishes,0);}
  else{assert.equal(r.result.ok,true);assert.equal(r.result.warnings[0].code,'CANCEL_AFTER_PUBLISH');assert.equal(r.state.value.durableBranch.headSeq,1);assert.equal(r.publishes,1);}
 }
});
test('known missing/corrupt dependency refuses that target while a later independent anchor remains usable',async()=>{
 const e=timelineFixture(),r=await e.run(async function(){const c=service.create().value,w=c.writer;await service.initialize(w);const receipts=[(await service.append(w,c.initialCapture.capture)).value];
  for(let i=1;i<=5;i++){step();const n=service.capture(w,{anchor:i===3}).value;receipts.push((await service.append(w,n.capture)).value);}
  records.payloads.get(receipts[1].nodeId).wire+=' ';const bad=await service.reconstruct(receipts[2].nodeId),good=await service.reconstruct(receipts[5].nodeId),root=await service.reconstruct(receipts[0].nodeId);
  return {bad,good,root};});
 assert.equal(r.bad.code,'HASH_MISMATCH');assert.equal(r.good.ok&&r.root.ok,true);assert.equal(r.good.value.bodyReads,3);assert.equal(r.good.value.decoded.moment.variables.value,6);
});
test('gaps and native old-frame activation require a new branch instead of fabricating continuity',async()=>{
 for(const kind of ['gap','back']){const e=timelineFixture();e.context.kind=kind;const r=await e.run(async function(){const c=service.create().value,w=c.writer;step();service.capture(w);step();if(kind==='back'){service.capture(w);back(1);}else step();const refused=service.capture(w);return {refused,status:await service.inspectSource(w)};});
  assert.equal(r.refused.code,kind==='gap'?'CAPTURE_GAP':'BRANCH_REQUIRED');assert.equal(r.status.value.admissionOpen,false);assert.equal(r.status.value.automaticRecorder,false);
 }
});
test('source replacement and closure reject late publication while captured data remains independently readable',async()=>{
 const e=timelineFixture(),r=await e.run(async function(){const c=service.create().value,w=c.writer;await service.initialize(w);fault.afterStage=()=>{host.State.history=host.State.history.slice();emit(':historyupdate');};
  const result=await service.append(w,c.initialCapture.capture),state=await service.inspectSource(w),copy=await service.readCapture(w,c.initialCapture.capture),closed=await service.close(w);return {result,state,copy,closed,publishes};});
 assert.equal(r.result.ok,false);assert.equal(r.result.details.committed,true);assert.equal(r.state.value.sourceMatchesCurrent,false);assert.equal(r.state.value.durableBranch.headSeq,0);assert.equal(r.copy.ok,true);assert.equal(r.copy.value.status,'committed-unverified');assert.equal(r.closed.ok,true);assert.equal(r.closed.value.storedDataDeleted,false);assert.equal(r.publishes,0);
});
test('close/dispose revokes only local writers, preserves published data, and blocks dependent writes during recovery pending',async()=>{
 const e=timelineFixture(),r=await e.run(async function(){const a=service.create().value,b=service.create().value;await service.initialize(a.writer);await service.initialize(b.writer);await service.append(a.writer,a.initialCapture.capture);
  const closed=await service.close(a.writer),refused=await service.append(a.writer,a.initialCapture.capture),peer=await service.append(b.writer,b.initialCapture.capture),read=await service.reconstruct(a.initialCapture.nodeId);
  fault.recoveryPending=true;step();const n=service.capture(b.writer),blocked=await service.append(b.writer,n.value.capture);service.dispose();const disposed=await service.reconstruct(a.initialCapture.nodeId);
  return {closed,refused,peer,read,blocked,disposed,sourceHandlers:handlers.filter(x=>x.name.includes('.ab2Timeline')).length,rows:records.nodes.size};});
 assert.equal(r.closed.ok,true);assert.equal(r.refused.code,'OPERATION_INVALID');assert.equal(r.peer.ok&&r.read.ok,true);assert.equal(r.blocked.code,'RECOVERY_PENDING');assert.equal(r.disposed.code,'MODULE_DISPOSED');assert.equal(r.sourceHandlers,0);assert.equal(r.rows,2);
});

test('initialization quota and readback failures preserve exact committed facts and allow only an explicit same-source retry',async()=>{
 const e=timelineFixture(),r=await e.run(async function(){const c=service.create().value,w=c.writer;fault.quota=true;const quota=await service.initialize(w),empty=records.profiles.size;fault.quota=false;
  fault.afterInitialize=()=>{fault.corruptSourceRead=true;};const pending=await service.initialize(w);fault.corruptSourceRead=false;fault.afterInitialize=null;
  const status=await service.inspectSource(w),retry=await service.initialize(w);return {quota,empty,pending,status,retry,profiles:records.profiles.size,writers:records.writers.size};});
 assert.equal(r.quota.code,'QUOTA_EXCEEDED');assert.equal(r.quota.details.committed,false);assert.equal(r.empty,0);assert.equal(r.pending.code,'HASH_MISMATCH');assert.equal(r.pending.details.committed,true);assert.equal(r.status.value.initialized,false);assert.equal(r.status.value.initializationCommitted,true);assert.equal(r.retry.ok,true);assert.equal(r.retry.value.existing,true);assert.equal(r.profiles,1);assert.equal(r.writers,1);
});
test('close during initialization revokes admission immediately and reports unknown durable closure until explicitly finished',async()=>{
 const e=timelineFixture(),r=await e.run(async function(){const c=service.create().value,w=c.writer;let closing;fault.afterInitialize=()=>{closing=service.close(w);};const initialized=await service.initialize(w),firstClose=await closing;
  fault.afterInitialize=null;const final=await service.close(w),state=await service.inspectSource(w),captured=await service.readCapture(w,c.initialCapture.capture);return {initialized,firstClose,final,state,captured,nodes:records.nodes.size};});
 assert.equal(r.initialized.code,'OPERATION_INVALID');assert.equal(r.initialized.details.committed,true);assert.equal(r.firstClose.code,'RECOVERY_PENDING');assert.equal(r.firstClose.details.persistedSource,'unknown');assert.equal(r.final.ok,true);assert.equal(r.state.value.durableBranch.status,'closed');assert.equal(r.state.value.persistedWriterStatus,'closed');assert.equal(r.captured.ok,true);assert.equal(r.nodes,0);
});

test('a damaged stored ancestor blocks publication of a newly staged descendant until its dependency closure is actually readable',async()=>{
 const e=timelineFixture(),r=await e.run(async function(){const c=service.create().value,w=c.writer;await service.initialize(w);const root=(await service.append(w,c.initialCapture.capture)).value;
  step();const second=service.capture(w).value;await service.append(w,second.capture);const original=copy(records.payloads.get(root.nodeId));records.payloads.get(root.nodeId).wire+=' ';
  step();const third=service.capture(w).value,failed=await service.append(w,third.capture),status=await service.inspectSource(w),unavailable=await service.reconstruct(third.nodeId);
  records.payloads.set(root.nodeId,original);const retry=await service.append(w,third.capture);return {failed,status,unavailable,retry,nodes:records.nodes.size};});
 assert.equal(r.failed.code,'HASH_MISMATCH');assert.equal(r.failed.details.committed,true);assert.equal(r.failed.details.publicationCommitted,false);assert.equal(r.status.value.durableBranch.headSeq,2);assert.equal(r.unavailable.code,'NODE_NOT_VERIFIED');assert.equal(r.retry.ok,true);assert.equal(r.retry.value.dependencyClosureVerifiedAtCommit,true);assert.equal(r.nodes,3);
});
test('an explicitly captured independent anchor can preserve new progress without claiming a damaged earlier state is usable',async()=>{
 const e=timelineFixture(),r=await e.run(async function(){const c=service.create().value,w=c.writer;await service.initialize(w);const root=(await service.append(w,c.initialCapture.capture)).value;
  step();const second=service.capture(w).value;await service.append(w,second.capture);records.payloads.get(root.nodeId).wire+=' ';step();const independent=service.capture(w,{anchor:true}).value,stored=await service.append(w,independent.capture);
  const good=await service.reconstruct(independent.nodeId),bad=await service.reconstruct(second.nodeId);return {stored,good,bad};});
 assert.equal(r.stored.ok&&r.good.ok,true);assert.equal(r.good.value.decoded.moment.variables.value,3);assert.equal(r.good.value.bodyReads,1);assert.equal(r.bad.code,'HASH_MISMATCH');
});

test('distinct native moments with identical complete values remain separate consecutive nodes instead of being deduplicated by SHA',async()=>{
 const e=timelineFixture(),r=await e.run(async function(){const c=service.create().value,w=c.writer;await service.initialize(w);const receipts=[(await service.append(w,c.initialCapture.capture)).value];
  for(let i=0;i<2;i++){emit(':passageinit');const next=clone(host.State.history[host.State.activeIndex]);host.State.history.push(next);host.State.activeIndex=host.State.history.length-1;host.State.variables=next.variables;emit(':historyupdate');emit(':passageend');const captured=service.capture(w).value;receipts.push((await service.append(w,captured.capture)).value);}
  const target=await service.reconstruct(receipts[2].nodeId);return {ids:receipts.map(row=>row.nodeId),hashes:receipts.map(row=>row.resultSha256),target,nodes:records.nodes.size,payloads:records.payloads.size};});
 assert.equal(new Set(r.ids).size,3);assert.equal(new Set(r.hashes).size,1);assert.equal(r.nodes,3);assert.equal(r.payloads,3);assert.equal(r.target.ok,true);assert.equal(r.target.value.bodyReads,3);assert.deepEqual(Array.from(r.target.value.trace.map(row=>row.seq)),[1,2,3]);
});
