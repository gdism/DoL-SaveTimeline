const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {engine,run,root}=require('./engine.cjs');
function setup(){const e=engine();for(const name of ['src/adapters/game/known-methods.js','src/rewind/moment-codec.js'])e.run(fs.readFileSync(path.join(root,name),'utf8'));
 e.context.realMomentText=fs.readFileSync(path.join(root,'tests/private/real-moment-p1-internal.json'),'utf8');
 e.run('var momentCodec=createMomentCodec(host);');return e;}
test('real 70万-character native moment round-trips its six known helpers, dates, sets and PRNG without evaluation',()=>{
 const e=setup(),r=run(e,function(){const read=momentCodec.decode(realMomentText);if(!read.ok)return {read};
  const a=momentCodec.encode(read.value.moment,read.value.random),b=momentCodec.decode(a.value.wire),c=momentCodec.encode(b.value.moment,b.value.random);
  const vars=b.value.moment.variables;let dates=0,sets=0,functions=0;function count(v){if(typeof v==='function')functions++;if(v instanceof Date)dates++;if(v instanceof Set)sets++;if(v&&typeof v==='object')for(const key of Object.keys(v))count(v[key]);}count(vars);
  return {readOk:true,aOk:a.ok,bOk:b.ok,canonical:a.value.wire===c.value.wire,chars:a.value.charCount,dates,sets,functions,seed:b.value.random.seed,pull:b.value.random.pull,momentPull:b.value.moment.pull};});
 assert.equal(r.readOk,true,JSON.stringify(r));assert.equal(r.aOk&&r.bOk&&r.canonical,true);assert.ok(r.chars>700000);assert.equal(r.functions,6);assert.equal(r.dates,183);assert.equal(r.sets,2);assert.equal(r.pull,r.momentPull);
});
test('reviewed get/set helpers preserve this behavior and cannot revive arbitrary functions or execute markers',()=>{
 const e=setup(),r=run(e,function(){const a=momentCodec.decode(realMomentText).value,vars=a.moment.variables;
  const original=vars.iModConfigs;original.set('ab2Independent',4);const a1=original.get('ab2Independent');original.set('ab2Nested','field',7);const a2=original.get('ab2Nested','field');
  let called=0;vars.otherFunction=function(){called++;};const unknown=momentCodec.encode(a.moment,a.random);delete vars.otherFunction;
  const raw=JSON._real_parse?JSON._real_parse(realMomentText):JSON.parse(realMomentText);raw.moment.variables.iModConfigs.set=['(revive:eval)','(function(){globalThis.didExecute=true;})'];
  const malicious=momentCodec.decode(dataTools.stringify(raw));return {a1,a2,called,unknown,malicious,executed:globalThis.didExecute===true};});
 assert.equal(r.a1,4);assert.equal(r.a2,7);assert.equal(r.called,0);assert.equal(r.unknown.code,'CODEC_UNSUPPORTED_TYPE');assert.equal(r.malicious.code,'CODEC_UNSUPPORTED_TYPE');assert.equal(r.executed,false);
});
test('single capture freezes only the native moment, not rendered variables or the full history',()=>{
 const e=setup(),r=run(e,function(){const a=momentCodec.decode(realMomentText).value;
  host.State={history:[a.moment],activeIndex:0,variables:{renderedOnly:true},prng:{isEnabled:()=>true,seed:a.random.seed}};
  const saved=momentCodec.capture();a.moment.variables.ab2After=99;const read=momentCodec.decode(saved.value.wire);
  return {savedOk:saved.ok,independent:read.value.moment.variables.ab2After===undefined,noRendered:read.value.moment.variables.renderedOnly===undefined,count:saved.value.observedHistoryLength,pull:read.value.random.pull};});
 assert.equal(r.savedOk&&r.independent&&r.noRendered,true);assert.equal(r.count,1);
});
test('accessors, unknown/shared functions and shared objects are rejected with a path before values are read',()=>{
 const e=setup(),r=run(e,function(){const a=momentCodec.decode(realMomentText).value;let reads=0;Object.defineProperty(a.moment.variables,'getter',{enumerable:true,get(){reads++;return 3;}});
  const accessor=momentCodec.encode(a.moment,a.random);delete a.moment.variables.getter;
  const b=momentCodec.decode(realMomentText).value;b.moment.variables.iModVar.get=b.moment.variables.iModConfigs.get;const sharedFn=momentCodec.encode(b.moment,b.random);
  const c=momentCodec.decode(realMomentText).value;const obj={};c.moment.variables.ab2a=obj;c.moment.variables.ab2b=obj;const shared=momentCodec.encode(c.moment,c.random);
  return {reads,accessor,sharedFn,shared};});
 assert.equal(r.reads,0);for(const name of ['accessor','sharedFn','shared']){assert.equal(r[name].code,'CODEC_UNSUPPORTED_TYPE');assert.ok(r[name].details.path);}
});
test('typed values and random state remain explicit, while the previous default codec keeps rejecting functions',()=>{
 const e=setup(),r=run(e,function(){const vars={map:new Map([['key',new Set([1,2])]]),when:new Date('2026-01-02T00:00:00.000Z'),special:[undefined,-0,NaN,Infinity],re:/ab/gi};
  const encoded=momentCodec.encode({title:'X',variables:vars},{enabled:false,seed:null,pull:null}),decoded=momentCodec.decode(encoded.value.wire),v=decoded.value.moment.variables;
  const real=momentCodec.decode(realMomentText).value;let oldRejected=false;try{dataTools.nativeData(real.moment);}catch(error){oldRejected=error.code==='CODEC_UNSUPPORTED_TYPE';}
  const bad=momentCodec.encode(real.moment,{...real.random,pull:real.random.pull+1});return {encodedOk:encoded.ok,map:v.map instanceof Map,set:v.map.get('key') instanceof Set,date:v.when instanceof Date,minus:Object.is(v.special[1],-0),nan:Number.isNaN(v.special[2]),oldRejected,bad};});
 assert.equal(r.encodedOk&&r.map&&r.set&&r.date&&r.minus&&r.nan&&r.oldRejected,true);assert.equal(r.bad.code,'MOMENT_FORMAT_INVALID');
});
test('literal revival marker arrays remain data, including nested internal escape markers',()=>{
 const e=setup(),r=run(e,function(){const literal=['(revive:eval)','(function(){globalThis.literalExecuted=true;})'],nested=['(revive:ab2-literal-array)',literal];
  const out=momentCodec.encode({title:'Literal',variables:{literal,nested:dataTools.parse(dataTools.stringify(nested))}},{enabled:false,seed:null,pull:null});
  const read=momentCodec.decode(out.value.wire);return {ok:read.ok,equal:dataTools.stringify(read.value.moment.variables.literal)===dataTools.stringify(literal),nested:dataTools.stringify(read.value.moment.variables.nested)===dataTools.stringify(nested),executed:globalThis.literalExecuted===true};});
 assert.equal(r.ok&&r.equal&&r.nested,true);assert.equal(r.executed,false);
});
test('sparse arrays preserve holes, undefined and named fields, with explicit internal length validation',()=>{
 const e=setup(),r=run(e,function(){const array=new Array(4);array[1]=undefined;array[3]=8;array.tint='red';
  const sameCount=new Array(1);sameCount.named='kept';
  const out=momentCodec.encode({title:'Array',variables:{array,sameCount}},{enabled:false,seed:null,pull:null}),read=momentCodec.decode(out.value.wire),v=read.value.moment.variables;
  let oldRejected=false;try{dataTools.nativeData(sameCount);}catch(error){oldRejected=error.code==='CODEC_UNSUPPORTED_TYPE';}
  const raw=dataTools.parse(out.value.wire);raw.moment.variables.array[1].length=1;const bad=momentCodec.decode(dataTools.stringify(raw));
  return {ok:read.ok,len:v.array.length,hole:!Object.hasOwn(v.array,'0'),undef:Object.hasOwn(v.array,'1')&&v.array[1]===undefined,tint:v.array.tint,named:v.sameCount.named,zeroHole:!Object.hasOwn(v.sameCount,'0'),oldRejected,bad};});
 assert.equal(r.ok&&r.hole&&r.undef&&r.zeroHole&&r.oldRejected,true);assert.equal(r.len,4);assert.equal(r.tint,'red');assert.equal(r.named,'kept');assert.equal(r.bad.code,'CODEC_UNSUPPORTED_TYPE');
});

test('descriptor traversal preserves exact audited real moment bytes including typed helpers',()=>{const e=setup(),r=run(e,function(){const codec=createMomentCodec(host),d=codec.decode(realMomentText),r=codec.encode(d.value.moment,d.value.random);return r;});assert.equal(r.ok,true);assert.equal(r.value.wire.length,710159);assert.equal(require('node:crypto').createHash('sha256').update(r.value.wire).digest('hex'),'1079238b8260d655a0ffb2e4e10dd38617d34f111f68334fd74bc9fc8e8f34ba');});
test('hidden accessors are refused without invocation on plain arrays and special typed values',()=>{const e=setup(),r=run(e,function(){let called=0;const results=[];for(const v of [{},[],new Date('2026-11-16'),new Set([1]),new Map([['x',1]])]){Object.defineProperty(v,'hidden',{get(){called++;throw Error('must not execute');},enumerable:false});const m={title:'owned',variables:{v}},r=momentCodec.encode(m,{enabled:false,seed:null,pull:null});results.push({code:r.code,path:r.details?.path});}return {called,results};});assert.equal(r.called,0);assert.equal(r.results.every(x=>x.code==='CODEC_UNSUPPORTED_TYPE'&&x.path.endsWith('.hidden')),true);});
