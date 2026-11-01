const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {engine,run,root}=require('./engine.cjs');
function setup(){const e=engine();for(const file of ['src/adapters/game/known-methods.js','src/rewind/moment-codec.js','src/shared/session-snapshot.js'])e.run(fs.readFileSync(path.join(root,file),'utf8'));
 e.context.realText=fs.readFileSync(path.join(root,'tests/private/real-moment-p1-internal.json'),'utf8');
 e.run(`var mc=createMomentCodec(host),first=mc.decode(realText).value,second=mc.decode(realText).value,active=mc.decode(realText).value;
 second.moment.variables.ab2Future=true;active.moment.variables.ab2Rendered=true;
 host.StartConfig={version:'fixed'};host.engineVersion='fixed';
 host.State={history:[first.moment,second.moment],activeIndex:0,expired:['old'],qc:1,passage:first.moment.title,variables:active.moment.variables,
 prng:{isEnabled:()=>true,seed:first.random.seed,pull:first.random.pull+2}};var snapshots=createSessionSnapshotCodec(host);`);
 return e;}
test('complete snapshot keeps future history, expired/qc, typed active overlay and both random positions independently',()=>{
 const e=setup(),r=run(e,function(){const saved=snapshots.capture();if(!saved.ok)return {saved};const decoded=snapshots.decode(saved.value.wire);
  host.State.variables.after=1;host.State.history[1].variables.after=2;return {savedOk:saved.ok,decodedOk:decoded.ok,count:decoded.value.historyCount,index:decoded.value.nativeState.index,
   expired:decoded.value.nativeState.expired,qc:decoded.value.nativeState.idx,future:decoded.value.nativeState.history[1].variables.ab2Future,
   noActiveInMoment:decoded.value.nativeState.history[0].variables.ab2Rendered===undefined,rendered:decoded.value.active.variables.ab2Rendered,
   independent:decoded.value.active.variables.after===undefined&&decoded.value.nativeState.history[1].variables.after===undefined,
   currentPull:decoded.value.active.random.pull,entryPull:decoded.value.nativeState.history[0].pull,getWorks:decoded.value.active.variables.iModConfigs.get('neverDefined')===undefined};});
 assert.equal(r.savedOk,true,JSON.stringify(r));assert.equal(r.decodedOk&&r.future&&r.noActiveInMoment&&r.rendered&&r.independent&&r.getWorks,true);assert.equal(r.count,2);assert.equal(r.index,0);assert.equal(r.qc,1);assert.equal(r.currentPull,r.entryPull+2);assert.equal(r.expired[0],'old');
 assert.equal(e.effects.onSave+e.effects.onLoad+e.effects.show,0);
});
test('decoded safe methods can cross codec instances and be snapshotted again without widening function support',()=>{
 const e=setup(),r=run(e,function(){const a=snapshots.capture(),decoded=snapshots.decode(a.value.wire);host.State.history=decoded.value.nativeState.history;host.State.variables=decoded.value.active.variables;
  const b=createSessionSnapshotCodec(host).capture();return {aOk:a.ok,bOk:b.ok,equal:a.value.wire===b.value.wire};});
 assert.equal(r.aOk&&r.bOk&&r.equal,true);
});
test('invalid environments, history positions and corrupt frames fail before game writes',()=>{
 const e=setup(),r=run(e,function(){const a=snapshots.capture(),raw=dataTools.parse(a.value.wire);raw.environment.namespace='other';const env=snapshots.decode(dataTools.stringify(raw));
  raw.environment.namespace=host.Config.saves.id;raw.native.index=2;const index=snapshots.decode(dataTools.stringify(raw));raw.native.index=0;raw.native.frames[1]='{}';const frame=snapshots.decode(dataTools.stringify(raw));
  return {env,index,frame,title:host.State.passage,count:host.State.history.length};});
 assert.equal(r.env.code,'ENVIRONMENT_MISMATCH');assert.equal(r.index.code,'SESSION_FORMAT_INVALID');assert.equal(r.frame.ok,false);assert.equal(r.count,2);
});
test('any unsupported historical or active value rejects the entire snapshot instead of truncating sources',()=>{
 const e=setup(),r=run(e,function(){host.State.history[1].variables.ab2Unknown=()=>5;const historical=snapshots.capture();delete host.State.history[1].variables.ab2Unknown;
  host.State.variables.ab2Unknown=()=>6;const active=snapshots.capture();return {historical,active};});
 assert.equal(r.historical.code,'CODEC_UNSUPPORTED_TYPE');assert.equal(r.historical.details.frameIndex,1);assert.equal(r.active.code,'CODEC_UNSUPPORTED_TYPE');
});
test('null prototype data is preserved and exotic builtins cannot run custom serializers or iterators',()=>{
 const e=setup(),r=run(e,function(){const dict=Object.create(null);dict.foo=3;host.State.variables.ab2Dictionary=dict;const saved=snapshots.capture(),decoded=snapshots.decode(saved.value.wire);
  let executed=0;const date=new Date();Object.defineProperty(date,'toISOString',{value:()=>{executed++;return 'bad';}});host.State.variables.ab2Bad=date;const extended=snapshots.capture();
  class UnsafeMap extends Map{[Symbol.iterator](){executed++;return super[Symbol.iterator]();}}host.State.variables.ab2Bad=new UnsafeMap();const subclass=snapshots.capture();
  return {proto:Object.getPrototypeOf(decoded.value.active.variables.ab2Dictionary)===null,value:decoded.value.active.variables.ab2Dictionary.foo,executed,extended,subclass};});
 assert.equal(r.proto,true);assert.equal(r.value,3);assert.equal(r.executed,0);assert.equal(r.extended.code,'CODEC_UNSUPPORTED_TYPE');assert.equal(r.subclass.code,'CODEC_UNSUPPORTED_TYPE');
});
test('explicit parser limit stops before copying later history instead of building an oversized full snapshot',()=>{
 const e=setup(),r=run(e,function(){let later=0;Object.defineProperty(host.State.history,'1',{enumerable:true,configurable:true,get(){later++;return second.moment;}});
  const result=createSessionSnapshotCodec(host,{maxChars:1000}).capture();return {result,later};});
 assert.equal(r.result.code,'SESSION_FORMAT_INVALID');assert.ok(r.result.details.reason.includes('limit exceeded during history'));assert.equal(r.later,0);
});
test('native moment pull accessors are rejected before capture reads them',()=>{
 const e=setup(),r=run(e,function(){let reads=0;Object.defineProperty(host.State.history[0],'pull',{configurable:true,enumerable:true,get(){reads++;return 1;}});
  return {full:snapshots.capture(),single:mc.capture(),reads};});
 assert.equal(r.full.code,'CODEC_UNSUPPORTED_TYPE');assert.equal(r.single.code,'CODEC_UNSUPPORTED_TYPE');assert.equal(r.reads,0);
});

test('audited real ClothesItem prototype survives independent snapshots without executing its constructor',()=>{
 const e=setup();e.run('host.ClothesItem='+fs.readFileSync(path.join(root,'tests/private/clothes-item-actual.js'),'utf8')+';');
 const r=run(e,function(){const item=Object.create(host.ClothesItem.prototype);Object.assign(item,{slot:'over_upper',name:'test',integrity:73,custom:undefined,nested:{a:1}});
  host.State.variables.ab2Clothes=item;host.State.history[0].variables.ab2Clothes=item;
  const saved=snapshots.capture();if(!saved.ok)return {saved};const decoded=snapshots.decode(saved.value.wire),copy=decoded.value.active.variables.ab2Clothes;
  const proto=Object.getPrototypeOf(copy)===host.ClothesItem.prototype;item.nested.a=9;
  let strictRejected=false;try{dataTools.nativeData(item);}catch(_){strictRejected=true;}
  return {savedOk:true,decodedOk:decoded.ok,proto,keys:Object.keys(copy),independent:copy.nested.a===1,undefinedOwn:Object.hasOwn(copy,'custom')&&copy.custom===undefined,
   noDefaults:!Object.hasOwn(copy,'integrity_max'),strictRejected};});
 assert.equal(r.savedOk,true,JSON.stringify(r));assert.equal(r.decodedOk&&r.proto&&r.independent&&r.undefinedOwn&&r.noDefaults&&r.strictRejected,true);
});
test('unknown or altered game classes and extended prototypes remain rejected without executing accessors',()=>{
 const e=setup();e.run('host.ClothesItem='+fs.readFileSync(path.join(root,'tests/private/clothes-item-actual.js'),'utf8')+';');
 const r=run(e,function(){const item=Object.create(host.ClothesItem.prototype);item.slot='upper';host.State.variables.ab2Clothes=item;
  const saved=snapshots.capture();let calls=0;Object.defineProperty(host.ClothesItem.prototype,'unsafe',{get(){calls++;return 3;},configurable:true});
  const extended=snapshots.capture(),decodeExtended=snapshots.decode(saved.value.wire);delete host.ClothesItem.prototype.unsafe;
  const original=host.ClothesItem;host.ClothesItem=class ClothesItem{};const altered=snapshots.decode(saved.value.wire);host.ClothesItem=original;
  class Subclass extends original{}host.State.variables.ab2Clothes=Object.create(Subclass.prototype);const subclass=snapshots.capture();
  return {savedOk:saved.ok,extended,decodeExtended,altered,subclass,calls};});
 assert.equal(r.savedOk,true);for(const name of ['extended','decodeExtended','altered','subclass'])assert.equal(r[name].code,'CODEC_UNSUPPORTED_TYPE',name);assert.equal(r.calls,0);
});
