const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
function fixture(){const calls=[],releases=[],prepares=[],applies=[],context=vm.createContext({host:{JSON,AbortController},api:{prepareLoadedSlotRestore:(...v)=>{calls.push('prepare');return new Promise(r=>prepares.push(r));},applySessionRestore:(...v)=>{calls.push('apply');return new Promise(r=>applies.push(r));},releaseSafetyPreparation:id=>releases.push(id)}});for(const p of ['src/shared/result.js','src/shared/data.js','src/backup/loaded-slots-ui.js'])vm.runInContext(fs.readFileSync(p,'utf8'),context);const run=s=>vm.runInContext(s,context);run(`var flow=createLoadedSlotRestoreFlow(host,api),selection={slotId:'owned',recordSha256:'a'.repeat(64)},b={workingSlotBudget:{maxEntries:1,maxBytes:100,maxMs:100}},ready=id=>({ok:true,value:{operationId:id,prepared:true,safetyReady:true,stateApplied:false,targetSha256:'b'.repeat(64),loadedSlotRecordSha256:selection.recordSha256}});flow.select(selection,b,{maxDepth:8});`);return {run,calls,releases,prepares,applies};}
test('slot preparation cannot apply and explicit application dispatches only once',async()=>{const e=fixture();e.run('var p=flow.prepare()');assert.deepEqual(e.calls,['prepare']);assert.equal((await e.run('flow.apply()')).code,'OPERATION_BUSY');e.prepares.shift()(e.run('ready("own")'));await e.run('p');e.run('var q=flow.apply()');assert.equal((await e.run('flow.apply()')).code,'OPERATION_BUSY');e.applies.shift()({ok:true,value:{stateApplied:true,receiptVerified:true}});assert.equal((await e.run('q')).ok,true);assert.equal(e.run('flow.inspect().phase'),'done');});
test('changed selection and close fence late preparation and release only its own ticket',async()=>{const e=fixture();e.run('var p=flow.prepare();flow.select({...selection,slotId:"other"},b,{maxDepth:8})');e.prepares.shift()(e.run('ready("old")'));assert.equal((await e.run('p')).code,'CANCELLED');assert.deepEqual(e.releases,['old']);assert.equal(e.calls.includes('apply'),false);e.run('var q=flow.prepare();flow.dispose()');e.prepares.shift()(e.run('ready("late")'));await e.run('q');assert.ok(e.releases.includes('late'));});
test('unverified safety and mismatched slot digest cannot enable confirmation',async()=>{for(const mode of ['safety','digest']){const e=fixture();e.run('var p=flow.prepare()');const r=e.run('ready("bad")');if(mode==='safety')r.value.safetyReady=false;else r.value.loadedSlotRecordSha256='c'.repeat(64);e.prepares.shift()(r);assert.equal((await e.run('p')).code,'PREPARATION_INVALID');assert.equal(e.run('flow.inspect().canApply'),false);assert.deepEqual(e.releases,['bad']);}});
test('unknown or incomplete application receipt blocks new selection and preserves operation identity',async()=>{const e=fixture();e.run('var p=flow.prepare()');e.prepares.shift()(e.run('ready("pending")'));await e.run('p');e.run('var q=flow.apply();flow.cancel()');e.applies.shift()({ok:true,value:{stateApplied:true,receiptVerified:false}});assert.equal((await e.run('q')).code,'RECOVERY_PENDING');assert.equal(e.run('flow.inspect().operationId'),'pending');assert.equal(e.run('flow.select(selection,b,{maxDepth:8})').code,'OPERATION_BUSY');});

const readPage=vm.runInNewContext(fs.readFileSync('src/backup/loaded-slots-ui.js','utf8')+';readLoadedSlotPage');
test('only retry busy page reads and retain the original cursor',async()=>{
 const calls=[],signal=new AbortController().signal;
 let busy=0;
 const api={
  async listLoadedSlotOverrides(){calls.push('slots');return {ok:true};},
  async listLoadedSaves(q){calls.push(q.after);return busy?{ok:true}:{ok:false,code:'OPERATION_BUSY'};}
 };
 const page=await readPage({setTimeout,clearTimeout},api,{},'cursor',{signal},()=>busy++,1);
 assert.equal(page.problem,null);assert.deepEqual(calls,['slots','cursor','slots','cursor']);
 api.listLoadedSlotOverrides=async()=>({ok:false,code:'READ_FAILED'});
 const failure=await readPage({},api,{},null,{signal},()=>assert.fail());
 assert.equal(failure.problem.code,'READ_FAILED');assert.equal(calls.length,4);
});
test('closing cancels a busy wait and discards late metadata before the next read',async()=>{
 for(const late of [false,true]){
  const c=new AbortController();let calls=0;
  const api={async listLoadedSlotOverrides(){calls++;if(late)c.abort();return late?{ok:true}:{ok:false,code:'OPERATION_BUSY'};}};
  const result=await readPage({setTimeout,clearTimeout},api,{},null,{signal:c.signal},()=>queueMicrotask(()=>c.abort()));
  assert.equal(result,null);assert.equal(calls,1);
 }
});

test('first page summary selects active frame without reviving unknown markers or loading',()=>{
 const {engine,run}=require('./engine.cjs'),e=engine();
 e.run(fs.readFileSync('src/backup/loaded-slots-ui.js','utf8'));
 const r=run(e,function(){
  globalThis.ran=0;
  const frames=[{title:'start',variables:{days:2}},{title:'active',variables:{days:0,mod:['(revive:eval)','globalThis.ran++']}}];
  const save={id:Config.saves.id,metadata:{saveName:'<Title>'},date:1600000000000,state:{index:1,history:frames}};
  const preview=()=>loadedSlotSummary(host,codec.encodeNativeEnvelope(save,Story.domId).value.text);
  const plain=preview();
  save.state={index:1,delta:State.deltaEncode(frames)};
  const delta=preview();
  delete save.date;delete save.metadata;
  save.state={index:0,history:[{title:'empty',variables:{}}]};
  return {plain,delta,missing:preview(),ran:globalThis.ran,invalid:loadedSlotSummary(host,'?')};
 });
 for(const v of [r.plain,r.delta]){
  assert.equal(v.days,0);assert.equal(v.passage,'active');assert.equal(v.title,'<Title>');assert.equal(v.time,1600000000000);
 }
 assert.equal(r.invalid,null);assert.equal(r.missing.days,null);assert.equal(r.missing.time,null);
 assert.equal(r.ran+e.effects.onLoad+e.effects.onSave,0);
});

test('preview cancellation fences late reads and stops the rest of the page',async()=>{
 const c=new AbortController(),ctx=vm.createContext({signal:c.signal,stop:()=>c.abort()});
 vm.runInContext(fs.readFileSync('src/backup/loaded-slots-ui.js','utf8'),ctx);
 const r=await vm.runInContext(`(async()=>{
  let reads=0,shown=0;
  const row={slotId:'one',recordSha256:'known'},item={row,show:()=>shown++};
  loadedSlotSummary=()=>({title:'x'});
  await populateLoadedSummaries({setTimeout:f=>f()},{readLoadedSlot:async()=>{reads++;stop();return {ok:true,value:row};}},
   {budgets:{}},[item,item],signal);
  return {reads,shown};
 })()`,ctx);
 assert.equal(r.reads,1);assert.equal(r.shown,0);
});

test('loaded file export binds the selected record and retains exact text without applying',async()=>{
 const c=new AbortController(),ctx=vm.createContext({Blob,signal:c.signal,crypto:require('node:crypto').webcrypto});
 for(const f of ['shared/result','shared/bytes','backup/loaded-slots-ui'])vm.runInContext(fs.readFileSync('src/'+f+'.js','utf8'),ctx);
 const r=await vm.runInContext(`(async()=>{
  const row={slotId:'one',recordSha256:'known'},host={Blob,crypto},config={budgets:{}};
  const api={readLoadedSlot:async()=>ok({...row,text:'ab2+/='})};
  const file=await prepareLoadedSlotFile(host,api,config,row,signal);
  const changed=await prepareLoadedSlotFile(host,api,config,{...row,recordSha256:'other'},signal);
  return {text:await file.value.blob.text(),hash:file.value.sha256,changed};
 })()`,ctx);
 assert.equal(r.text,'ab2+/=');assert.equal(r.changed.code,'TARGET_CHANGED');
 assert.equal(r.hash,require('node:crypto').createHash('sha256').update(r.text).digest('hex'));
});

test('only prepared native text goes to clipboard and permission errors allow a download retry',async()=>{
 const copy=vm.runInNewContext(fs.readFileSync('src/backup/loaded-slots-ui.js','utf8')+';copyPreparedLoadedText');
 const calls=[],file={text:'ordinary',wire:'session'};
 const host={navigator:{clipboard:{writeText:v=>calls.push(v)}}};
 assert.match(await copy(host,null),/先准备/);
 const task=copy(host,file);
 assert.deepEqual(calls,['ordinary']);assert.match(await task,/已复制/);
 host.navigator.clipboard.writeText=async()=>{throw Error('permission');};
 assert.match(await copy(host,file),/未允许/);assert.equal(file.text,'ordinary');
 assert.match(await copy({},file),/不支持/);
});
