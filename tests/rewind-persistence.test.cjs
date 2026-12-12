const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
function setup(open){
 const context=vm.createContext({JSON,setTimeout,clearTimeout,AbortController,open});
 vm.runInContext(fs.readFileSync('src/shared/result.js','utf8')+'\n'+fs.readFileSync('src/backup/rewind-persistence.js','utf8')+
  "\nvar host={JSON,Config:{saves:{id:'game'}},StartConfig:{version:'0.5.12.13'},engineVersion:'2.36.1+34',indexedDB:{open},IDBKeyRange:{},setTimeout,clearTimeout};var probe=createRewindPersistenceProbe(host);",context);
 return {context,run:s=>vm.runInContext(s,context)};
}
test('missing databases abort creation and return four explicit absence observations',async()=>{
 let aborts=0,opens=0;
 const e=setup((...args)=>{
  assert.equal(args.length,1);opens++;
  const q={transaction:{abort(){aborts++;q.error={name:'AbortError'};queueMicrotask(()=>q.onerror());}}};
  queueMicrotask(()=>q.onupgradeneeded({oldVersion:0}));return q;
 });
 const r=await e.run('probe.inspect()');
 assert.equal(r.ok,true,JSON.stringify(r));assert.equal(r.value.state,'verified-absent');
 assert.equal(opens,4);assert.equal(aborts,4);assert.equal(r.value.persistentDataWritten,false);
});
test('blocked, unexpected creation failure and unsupported old database never mean absent',async()=>{
 for(const mode of ['blocked','error','old']){
  const e=setup(()=>{
   const q={transaction:{abort(){q.error={name:'UnknownError'};queueMicrotask(()=>q.onerror());}}};
   queueMicrotask(()=>{if(mode==='blocked')q.onblocked();else q.onupgradeneeded({oldVersion:mode==='old'?1:0});});
   return q;
  });
  const r=await e.run('probe.inspect()');assert.equal(r.ok,false,mode);assert.equal(r.details.state,'unknown');
 }
});
test('deadline closes a late successful open and does not issue a transaction',async()=>{
 let request,closed=0;
 const e=setup(()=>request={});
 const result=await e.run('probe.inspect({maxMs:10})');
 assert.equal(result.code,'PRESENCE_BUDGET_EXCEEDED');
 request.result={close(){closed++;},transaction(){throw Error('Late transaction');}};
 request.onsuccess();assert.equal(closed,1);
});
test('pre-cancel does not open storage and in-flight cancel closes a late handle',async()=>{
 let opens=0,request,closed=0;const e=setup(()=>{opens++;return request={};});
 const r=await e.run('(async()=>{const c=new AbortController();c.abort();return probe.inspect({signal:c.signal});})()');
 assert.equal(r.code,'CANCELLED');assert.equal(opens,0);
 const work=e.run('var c=new AbortController();var work=probe.inspect({signal:c.signal});c.abort();work');
 assert.equal((await work).code,'CANCELLED');
 request.result={close(){closed++;}};request.onsuccess();assert.equal(closed,1);
});
test('environment changes before a missing-database callback refuse the observation',async()=>{
 let request;const e=setup(()=>request={transaction:{abort(){request.error={name:'AbortError'};queueMicrotask(()=>request.onerror());}}});
 const work=e.run("var work=probe.inspect();host.Config.saves.id='changed';work");
 request.onupgradeneeded({oldVersion:0});assert.equal((await work).code,'SOURCE_CHANGED');
});

test('native DOMException numeric codes never escape as public error codes',async()=>{
 const e=setup(()=>{throw new DOMException('Denied','SecurityError');});
 const r=await e.run('probe.inspect()');
 assert.equal(r.code,'PRESENCE_READ_FAILED');assert.equal(r.details.causeName,'SecurityError');
});

test('only intact foreign metadata excludes a timeline; local and ambiguous rows remain protected',async()=>{
 const e=require('./timeline-fixture.cjs').timelineFixture();
 e.evaluate(fs.readFileSync('src/backup/rewind-persistence.js','utf8'));
 const r=await e.run(async function(){
  const c=service.create({captureReplayContext:true}).value;
  await service.initialize(c.writer);
  await service.append(c.writer,c.initialCapture.capture);
  const probe=ns=>foreignTimelineOnly(host,records,ns,()=>{});
  const ns=records.profiles.get(c.profileId).source.namespace;

  const own=await probe(ns), foreign=await probe('unrelated');
  const payload=[...records.payloads.values()][0],context=[...records.replayContexts.values()][0];
  const original=payload.wire;
  payload.wire+='!';
  const swapped=await probe('unrelated');
  payload.wire=original;
  const saved=context.wire;
  delete context.wire;
  const absent=await probe('unrelated');
  context.wire=saved;
  const decoded=JSON.parse(saved);decoded.environment.namespace='unrelated';
  const wire=JSON.stringify(decoded),schema=createTimelineSchemas(host);
  const {recordSha256,wire:prior,...meta}=context;
  meta.payloadSha256=await schema.hash(wire);meta.payloadBytes=new host.TextEncoder().encode(wire).length;
  records.replayContexts.set(context.rootNodeId,{...await schema.seal(meta),wire});
  const mixed=await probe('unrelated');
  records.replayContexts.set(context.rootNodeId,context);
  records.payloads.set('orphan',true);
  const orphan=await probe('unrelated');
  records.payloads.delete('orphan');
  records.profiles.get(c.profileId).source.namespace='corrupt';
  return {mixed,own,foreign,orphan,swapped,absent,bad:await probe('unrelated')};
 });
 assert.equal(r.mixed,false);assert.equal(r.swapped,false);assert.equal(r.absent,false);assert.equal(r.own,false);assert.equal(r.foreign,true);assert.equal(r.orphan,false);assert.equal(r.bad,false);
});
