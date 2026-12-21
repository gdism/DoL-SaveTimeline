const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {engine,run,root}=require('./engine.cjs');
function setup(){const e=engine();for(const name of ['src/adapters/game/known-methods.js','src/rewind/moment-codec.js','src/rewind/moment-delta.js'])e.run(fs.readFileSync(path.join(root,name),'utf8'));
 e.context.realText=fs.readFileSync(path.join(root,'tests/private/real-moment-p1-internal.json'),'utf8');
 e.run(`host.engineVersion='2.36.1+34';host.ClothesItem=${fs.readFileSync(path.join(root,'tests/private/clothes-item-actual.js'),'utf8')};var mc=createMomentCodec(host),dc=createMomentDeltaCodec(host),original=mc.decode(realText).value;var base=mc.encode(original.moment,original.random).value.wire;`);return e;}
test('real typed moment delta exactly preserves helpers, Date/Map/Set, sparse arrays, numeric edge data and actual ClothesItem prototypes',()=>{
 const e=setup(),r=run(e,function(){const target=mc.decode(base).value,v=target.moment.variables;
  const clothing=Object.create(host.ClothesItem.prototype);clothing.slot='upper';clothing.name='plain';clothing.integrity=44;v.ab2Clothing=clothing;
  v.ab2Date=new Date('2026-11-02T00:00:00.000Z');v.ab2Map=new Map([['key',new Set([1,2])]]);v.ab2Regex=/abc/gi;
  const sparse=new Array(4);sparse[1]=undefined;sparse.extra=-0;v.ab2Sparse=sparse;v.ab2NaN=NaN;target.random.pull++;target.moment.pull++;
  const expected=mc.encode(target.moment,target.random).value.wire,delta=dc.create(base,expected),applied=delta.ok?dc.apply(base,delta.value.wire):delta;
  const decoded=applied.ok?mc.decode(applied.value.wire):applied,c=decoded.value?.moment.variables;
  return {delta,baseChars:base.length,appliedOk:applied.ok,exact:applied.value?.wire===expected,prototype:c&&Object.getPrototypeOf(c.ab2Clothing)===host.ClothesItem.prototype,
    date:c?.ab2Date instanceof Date,map:c?.ab2Map instanceof Map,set:c?.ab2Map.get('key') instanceof Set,hole:c&&!Object.hasOwn(c.ab2Sparse,'0'),undefinedOwn:c&&Object.hasOwn(c.ab2Sparse,'1')&&c.ab2Sparse[1]===undefined,
    negativeZero:c&&Object.is(c.ab2Sparse.extra,-0),nan:c&&Number.isNaN(c.ab2NaN),helper:c&&c.iModConfigs.get('notDefined')===undefined,baseUnchanged:mc.encode(original.moment,original.random).value.wire===base};});
 assert.equal(r.delta.ok,true,JSON.stringify(r.delta));for(const key of ['appliedOk','exact','prototype','date','map','set','hole','undefinedOwn','negativeZero','nan','helper','baseUnchanged'])assert.equal(r[key],true,key);assert.ok(r.delta.value.charCount<r.baseChars);
});
test('native value diff plus explicit repairs preserves new-key insertion order and equal-valued delete/reinsert order',()=>{
 const e=setup(),r=run(e,function(){const a=mc.decode(base).value;a.moment.variables.ab2Order={first:1,last:2};const first=mc.encode(a.moment,a.random).value.wire;
  delete a.moment.variables.ab2Order.first;a.moment.variables.ab2Order.first=1;const second=mc.encode(a.moment,a.random).value.wire,one=dc.create(first,second);
  a.moment.variables.ab2Order.z=3;a.moment.variables.ab2Order.a=4;const third=mc.encode(a.moment,a.random).value.wire,two=dc.create(second,third);
  return {one,two,exact1:one.ok&&dc.apply(first,one.value.wire).value.wire===second,exact2:two.ok&&dc.apply(second,two.value.wire).value.wire===third,nativePatch:one.ok&&dataTools.parse(one.value.wire).patch};});
 assert.equal(r.one.ok&&r.two.ok&&r.exact1&&r.exact2,true,JSON.stringify(r));assert.ok(r.one.value.orderRepairs>0&&r.two.value.orderRepairs>0);assert.equal(r.nativePatch,null);
});
test('successive typed deltas retain every intermediate result without embedding the target full moment',()=>{
 const e=setup(),r=run(e,function(){let previous=base;const deltas=[],targets=[];
  for(let i=1;i<=6;i++){const value=mc.decode(previous).value;value.moment.variables.ab2Step=i;value.moment.variables.ab2Array=Array.from({length:7-i},(_,n)=>n+i);value.random.pull++;value.moment.pull++;
   const target=mc.encode(value.moment,value.random).value.wire,delta=dc.create(previous,target);if(!delta.ok)return {delta};deltas.push(delta.value.wire);targets.push(target);previous=target;}
  let rebuilt=base,all=true;for(let i=0;i<deltas.length;i++){const result=dc.apply(rebuilt,deltas[i]);if(!result.ok)return {result};rebuilt=result.value.wire;all&&=rebuilt===targets[i];}
  return {all,count:deltas.length,maxDelta:Math.max(...deltas.map(x=>x.length)),targetChars:targets[0].length,format:dataTools.parse(deltas[0]).format};});
 assert.equal(r.all,true,JSON.stringify(r));assert.equal(r.count,6);assert.ok(r.maxDelta<r.targetChars/10);assert.equal(r.format,'ab2-native-delta-v1');
});
test('malformed native ops and prototype payloads are refused before native patch execution',()=>{
 const e=setup(),r=run(e,function(){const original=host.State;let calls=0;host.State={deltaEncode:original.deltaEncode,deltaDecode:(...args)=>{calls++;return original.deltaDecode(...args);}};
  const cases=[{moment:[3,'2026-11-02']},{moment:[99,0]},{missing:{foo:[2,3]}},{moment:{variables:{ab2Array:{'~':[1,0,999999999]}}}}];
  const results=cases.map(patch=>dc.apply(base,dataTools.stringify({format:dc.format,patch,orders:[]})));
  const proto=dc.apply(base,'{"format":"ab2-native-delta-v1","patch":{"__proto__":[2,{"ab2Polluted":true}]},"orders":[]}');return {results,proto,calls,polluted:({}).ab2Polluted===true};});
 for(const result of r.results)assert.equal(result.ok,false);assert.equal(r.proto.ok,false);assert.equal(r.calls,0);assert.equal(r.polluted,false);
});
test('invalid repair paths, duplicate repairs and unknown revival data cannot execute or silently become a usable moment',()=>{
 const e=setup(),r=run(e,function(){const encode=(patch,orders)=>dataTools.stringify({format:dc.format,patch,orders});
  const badPath=dc.apply(base,encode(null,[[['missing'],[]]])),duplicate=dc.apply(base,encode(null,[[[],['formatVersion','moment','random']],[[],['formatVersion','moment','random']]]));
  const hostile=dc.apply(base,encode({moment:{variables:{ab2Injected:[2,['(revive:eval)','(function(){globalThis.ab2Executed=true})()']]}}},[]));
  const invalid=dc.apply(base,encode(null,[[[],['formatVersion','moment','constructor']]]));return {badPath,duplicate,hostile,invalid,executed:globalThis.ab2Executed===true};});
 for(const key of ['badPath','duplicate','hostile','invalid'])assert.equal(r[key].ok,false,key);assert.equal(r.executed,false);
});
test('unknown engines and over-budget or malformed source data fail without touching native game history',()=>{
 const e=setup(),r=run(e,function(){const history=host.State.history;host.engineVersion='unknown';const version=dc.create(base,base);host.engineVersion='2.36.1+34';const oversized=dc.apply(base,' '.repeat(32*1024*1024+1)),malformed=dc.apply(base,'{}'),badBase=dc.create('{}',base);
  return {version,oversized,malformed,badBase,same:history===host.State.history};});
 assert.equal(r.version.code,'ENGINE_UNSUPPORTED');assert.equal(r.oversized.ok,false);assert.equal(r.malformed.ok,false);assert.equal(r.badBase.ok,false);assert.equal(r.same,true);assert.equal(e.effects.onSave+e.effects.onLoad+e.effects.show,0);
});
