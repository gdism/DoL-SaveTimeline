const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {engine,run,root}=require('./engine.cjs');
function setup(random=false){
 const e=engine({nativeLoadHandlers:true});
 if(random){
   const source=fs.readFileSync(path.join(root,'tests/private/sugarcube.txt'),'utf8');
   const start=source.indexOf('class PRNG{');
   assert.ok(start>=0);
   e.run(source.slice(start,source.indexOf('window.PRNG=PRNG',start))+';State.prng.init(0.5);');
 }
 for(const f of ['src/shared/bytes.js','src/rewind/moment-codec.js','src/shared/session-snapshot.js',
  'src/adapters/game/native-validation.js','src/shared/recovery-service.js','src/backup/native-file-application.js'])
  e.run(fs.readFileSync(path.join(root,f),'utf8'));
 e.run(`
  host.StartConfig=StartConfig;host.engineVersion='2.36.1+34';host.Engine=Engine;Engine.isIdle=()=>true;
  host.document={querySelectorAll:()=>[]};host.Save=Save;Story.has=title=>['First','Second'].includes(title);
  Save.deserialize=deserialize;Save.onLoad={handlers:_onLoadHandlers,add:f=>_onLoadHandlers.add(f),delete:f=>_onLoadHandlers.delete(f)};
  String.prototype.toUpperFirst=function(){return this.toString();};
  State.create('First');State.variables.value=1;State.create('Second');State.variables.value=2;
  var application=createNativeFileApplication(host,createSessionSnapshotCodec(host)),observedSave=null;
  function file(metadata){
   const c=codec.captureCurrent({historyDepth:'all'});if(!c.ok)throw Error(JSON._real_stringify(c));
   const obj=codec.decode(c.value.text,Config.saves.id,Story.domId).value.nativeEnvelope;
   if(metadata!==undefined)obj.metadata=metadata;
   const result=codec.encodeNativeEnvelope(obj,Story.domId);if(!result.ok)throw Error(JSON._real_stringify(result));return result.value.text;
  }
 `);
 return e;
}
for(const metadata of [undefined,null,false,0,'',{}])test('native loader handles metadata '+JSON.stringify(metadata)+' with one load and clean observer',async()=>{
 const e=setup();e.context.metadata=metadata;if(metadata&&typeof metadata==='object')e.run('metadata=JSON._real_parse(JSON._real_stringify(metadata));');
 const r=await run(e,async function(){
  const text=file(metadata),before=JSON.stringify(State.variables),size=Save.onLoad.handlers.size;
  const p=application.prepare(text);if(!p.ok)throw Error(JSON._real_stringify(p));
  const previewUntouched=before===JSON.stringify(State.variables);
  Save.onLoad.add(save=>{observedSave=save;save.state.history[save.state.index].variables.fromOnLoad=7;});
  const realSize=Save.onLoad.handlers.size;
  application.apply(p.value);
  return {previewUntouched,loaded:State.variables.fromOnLoad,sizeRestored:Save.onLoad.handlers.size===realSize,
   metadataRestored:metadata!==null||observedSave.metadata===null};
 });
 assert.equal(r.previewUntouched,true);assert.equal(r.loaded,7);assert.equal(r.sizeRestored,true);
 assert.equal(r.metadataRestored,true);assert.equal(e.effects.onLoad,1);assert.equal(e.effects.onSave,0);
});
test('native swallowed onLoad error refuses completion and removes only its own observer',()=>{
 const e=setup();e.run("var text=file(null),p=application.prepare(text);Save.onLoad.add(()=>{throw Error('fixture hook');});var size=Save.onLoad.handlers.size;");
 assert.throws(()=>e.run('application.apply(p.value)'),/did not confirm/);
 assert.equal(e.run('Save.onLoad.handlers.size===size'),true);assert.equal(e.effects.alerts,1);
});
test('observer follows dynamically registered hooks without replaying existing handlers',()=>{
 const e=setup();e.run(`var count=0,text=file(null),p=application.prepare(text);
  Save.onLoad.add(()=>{count++;Save.onLoad.add(save=>{count++;save.state.history[save.state.index].variables.dynamic=3;});});
  application.apply(p.value);`);
 assert.equal(e.run('count'),2);assert.equal(e.run('State.variables.dynamic'),3);assert.equal(e.effects.onLoad,1);
});
test('render metadata changes are retained instead of being overwritten by marker cleanup',()=>{
 const e=setup();e.run(`var text=file(null),p=application.prepare(text);
  Save.onLoad.add(save=>{observedSave=save;});Engine.show=()=>{observedSave.metadata={changed:true};};`);
 assert.throws(()=>e.run('application.apply(p.value)'),/did not confirm/);
 assert.equal(e.run('observedSave.metadata.changed'),true);
});
test('preview retains unknown revival wire without executing it or registering a load handler',()=>{
 const e=setup();e.run(`var invoked=0;globalThis.untrusted=()=>invoked++;
  var obj=codec.decode(file(),Config.saves.id,Story.domId).value.nativeEnvelope;
  obj.state.history[0].variables.extra=['(revive:eval)','untrusted()'];
  var text=codec.encodeNativeEnvelope(obj,Story.domId).value.text,size=Save.onLoad.handlers.size;
  var p=application.prepare(text);`);
 assert.equal(e.run('p.ok'),true);assert.equal(e.run('p.value.loadRestricted'),true);
 assert.throws(()=>e.run('application.apply(p.value)'),e=>e.code==='NATIVE_LOAD_RESTRICTED');
 assert.equal(e.run('invoked'),0);
 assert.equal(e.run('Save.onLoad.handlers.size===size'),true);assert.equal(e.effects.onLoad,0);
});

test('native active passage absence is rejected before any load or observer registration',()=>{
 const e=setup();e.run("var text=file(),size=Save.onLoad.handlers.size;Story.has=()=>false;var p=application.prepare(text);");
 assert.equal(e.run('p.code'),'TARGET_PASSAGE_MISSING');assert.equal(e.run('Save.onLoad.handlers.size===size'),true);assert.equal(e.effects.onLoad,0);
});
test('onLoad cannot switch namespace or QC and still publish a reviewed load',()=>{
 for(const mode of ['qc','namespace']){
  const e=setup();e.context.mode=mode;
  e.run("var text=file(),p=application.prepare(text);Save.onLoad.add(save=>{if(mode==='qc')save.idx=2;else{save.id='different';Config.saves.id='different';}});");
  assert.throws(()=>e.run('application.apply(p.value)'),/reviewed environment or QC/);
 }
});
test('marker cleanup does not overwrite render changes to its property attributes',()=>{
 const e=setup();e.run("var text=file(null),p=application.prepare(text);Save.onLoad.add(save=>observedSave=save);Engine.show=()=>Object.defineProperty(observedSave,'metadata',{writable:false});");
 assert.throws(()=>e.run('application.apply(p.value)'),/cleanup could not be confirmed/);
 assert.equal(e.run("Object.getOwnPropertyDescriptor(observedSave,'metadata').writable"),false);
});

test('metadata cleanup still runs if removing the observer fails',()=>{
 const e=setup();e.run("var text=file(null),p=application.prepare(text);Save.onLoad.add(save=>observedSave=save);Save.onLoad.delete=()=>{throw Error('fixture delete failed');};");
 assert.throws(()=>e.run('application.apply(p.value)'),/delete failed/);
 assert.equal(e.run('observedSave.metadata'),null);
});

test('preview verifies future frames but never expands the whole delta for its active title',()=>{
 const e=setup(true);
 const r=run(e,function(){
   const env=codec.decode(file(),Config.saves.id,Story.domId).value.nativeEnvelope;
   const st=env.state;
   const frames=Array.from({length:121},(_,i)=>({pull:i,title:i===75?'Second':'First',variables:{i,payload:'x'.repeat(4096)}}));
   st.index=75;st.delta=State.deltaEncode(frames);delete st.history;
   const text=codec.encodeNativeEnvelope(env,Story.domId).value.text;
   const calls=[];
   host.State={deltaDecode(pair){calls.push(pair.length);return State.deltaDecode(pair);}};
   Story.has=t=>t==='Second';
   const start=Date.now(),p=application.prepare(text);
   const metrics={compact:JSON._real_stringify(st.delta).length,expanded:JSON._real_stringify(frames).length,ms:Date.now()-start};
   if(!p.ok)return {p};
   host.State=State;
   application.apply(p.value);
   const index=State.activeIndex,i=State.variables.i;
   const expected=new PRNG(st.seed,75).random();
   const next=State.random();
   const saved=codec.captureCurrent({historyDepth:'all'});
   if(!saved.ok)return {saved};
   deserialize(saved.value.text);
   return {random:next===expected&&State.random()===expected,metrics,index,i,after:State.variables.i,count:p.value.historyCount,calls:calls.length,max:Math.max(...calls)};
 });
 console.log(r.metrics);
 assert.deepEqual({...r,metrics:null},{random:true,metrics:null,index:75,i:75,after:75,count:121,calls:120,max:2});
});

test('reconstructed future frames count toward the exact 32 Mi character budget',()=>{
 const r=run(setup(),function(){
   const env=codec.decode(file(),Config.saves.id,Story.domId).value.nativeEnvelope;
   const st=env.state;delete st.history;st.index=0;
   const frame={title:'First',variables:{payload:''}};
   const n=128, size=32*1024*1024/n-JSON._real_stringify(frame).length;
   frame.variables.payload='x'.repeat(size);
   const frames=Array.from({length:n},()=>frame);
   function check(){
     st.delta=State.deltaEncode(frames);
     const start=Date.now();
     const p=application.prepare(codec.encodeNativeEnvelope(env,Story.domId).value.text);
     console.log({compact:JSON._real_stringify(st.delta).length,ms:Date.now()-start});
     return p.ok||p.code;
   }
   const exact=check();
   frames[n-1]={title:'FirstX',variables:frame.variables};
   return {exact,over:check()};
 });
 assert.deepEqual({...r},{exact:true,over:'SAVE_EXPANSION_LIMIT'});
});

test('native restore distinguishes a passive mod marker beside native undefined from an unknown expression',()=>{
 const e=setup();
 e.run(`var obj=codec.decode(file(),Config.saves.id,Story.domId).value.nativeEnvelope;
 var vars=obj.state.history[0].variables;
 vars.passive=['(revive:custom type)',1,2];
 function inspectExpr(expr){
  vars.special=['(revive:eval)',expr];
  const wire=codec.encodeNativeEnvelope(obj,Story.domId).value.text;
  return application.prepare(wire).value.loadRestricted;
 }`);
 assert.equal(e.run("inspectExpr('undefined')"),false);
 assert.equal(e.run("inspectExpr('/foo/g')"),false);
 assert.equal(e.run("inspectExpr('/foo/;untrusted();/bar/')"),true);
 assert.equal(e.run("inspectExpr('untrusted()')"),true);
});
