const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {engine,run,root,privateRoot}=require('./engine.cjs');
function setup(){const e=engine();e.run('host.ClothesItem='+fs.readFileSync(path.join(privateRoot,'clothes-item-actual.js'),'utf8')+';');e.run(fs.readFileSync(path.join(root,'src/backup/current.js'),'utf8'));e.context.testCrypto=require('node:crypto').webcrypto;e.run('host.crypto=testCrypto;host.Engine={isIdle:()=>true};var current=createCurrentCapture(host,codec);');return e;}
test('audited ClothesItem native wire matches actual SugarCube JSON and loads without internal tags or constructors',()=>{const e=setup(),r=run(e,function(){const c=new host.ClothesItem({slot:'upper',name:'shirt',variable:'shirt',index:4});State.variables.wardrobe={upper:[c]};State.create('clothes');const selected=current.inspect(),a=current.capture({historyDepth:'all',token:selected.value?.token});if(!a.ok)return {a};const native=codec.decode(a.value.text,Config.saves.id,Story.domId),projected=native.value.nativeEnvelope.state.history[0].variables.wardrobe.upper[0],expected=JSON._real_parse(JSON.stringify(c)),body=LZString.decompressFromBase64(a.value.text),unchanged=State.history[0].variables.wardrobe.upper[0] instanceof host.ClothesItem;deserialize(a.value.text);return {a,exact:JSON._real_stringify(projected)===JSON._real_stringify(expected),internalTag:body.includes('(revive:ab2-'),unchanged,loaded:State.variables.wardrobe.upper[0],typed:native.value.typedSupported};});assert.equal(r.a.ok,true,JSON.stringify(r));assert.equal(r.exact&&r.unchanged&&r.typed,true);assert.equal(r.internalTag,false);assert.equal(r.loaded.name,'shirt');assert.equal(e.effects.onLoad,1);assert.equal(e.effects.onSave+e.effects.alerts,0);});
test('selection detects loss of the audited prototype even when native public fields are identical',()=>{const e=setup(),r=run(e,function(){State.variables.wardrobe={upper:[new host.ClothesItem({slot:'upper',name:'shirt'})]};State.create('x');const s=current.inspect();Object.setPrototypeOf(State.history[0].variables.wardrobe.upper[0],Object.prototype);return current.capture({historyDepth:'all',token:s.value.token});});assert.equal(r.code,'SOURCE_CHANGED');});
test('unknown class, modified ClothesItem prototype and unreviewed callback remain refused without invocation',()=>{for(const kind of ['unknown','modified','callback']){const e=setup();e.context.kind=kind;const r=run(e,function(){let calls=0;const c=new host.ClothesItem({slot:'upper',name:'shirt'});if(kind==='unknown')State.variables.item=new(class Other{value=1;})();else{State.variables.item=c;if(kind==='modified')host.ClothesItem.prototype.extra=function(){calls++;};else c.callback=function(){calls++;};}State.create('x');const a=codec.captureCurrent({historyDepth:'all'});return {a,calls};});assert.equal(r.a.code,'CODEC_UNSUPPORTED_TYPE',JSON.stringify(r));assert.equal(r.calls,0);assert.equal(e.effects.onSave+e.effects.onLoad,0);}});

test('host clothing extension survives equip, native reload, unequip and resave',()=>{
 const e=setup();
 const source=fs.readFileSync(path.join(privateRoot,'clothes-item-actual.js'),'utf8')
   .replace('constructor(props)', 'dye = {tone:7,hex:"#abcdef"}; constructor(props)');
 e.run('host.ClothesItem='+source+';');
 const result=run(e,function(){
   const c=new host.ClothesItem({slot:'upper',name:'shirt'});
   State.variables.worn={upper:c};
   State.create('wear');
   const first=codec.captureCurrent({historyDepth:'all'});
   if(!first.ok)return first;
   const tools=createDataTools(JSON,createKnownGameMethods(host));
   const copy=tools.fromNativeData(tools.nativeData(c));
   deserialize(first.value.text);
   const v=State.variables;
   v.wardrobe=[v.worn.upper];delete v.worn.upper;
   State.create('remove');
   const second=codec.captureCurrent({historyDepth:'all'});
   if(!second.ok)return second;
   deserialize(second.value.text);
   return {typed:copy instanceof host.ClothesItem,independent:copy.dye!==c.dye,
     same:JSON.stringify(c)===JSON.stringify(State.variables.wardrobe[0]),tone:State.variables.wardrobe[0].dye.tone};
 });
 assert.deepEqual({...result},{typed:true,independent:true,same:true,tone:7});
 assert.equal(e.effects.onLoad,2);
});

test('private clothing state blocks instance revival at its path but not ordinary public data',()=>{
 const e=setup();
 const result=run(e,function(){
   host.ClothesItem=class ClothesItem{#secret=1;constructor(name){this.name=name;}};
   const item=new host.ClothesItem('shirt');
   State.variables.item=item;State.create('wear');
   let path;
   try{createDataTools(JSON,createKnownGameMethods(host)).nativeData({item});}catch(err){path=err.path;}
   const selected=current.inspect(),save=current.capture({historyDepth:'all',token:selected.value?.token});
   if(!save.ok)return save;
   deserialize(save.value.text);
   return {path,name:State.variables.item.name};
 });
 assert.deepEqual({...result},{path:'$.item',name:'shirt'});
});

test('hidden clothing serializer fails at field without invocation',()=>{
 const r=run(setup(),function(){
   let calls=0;
   const item=new host.ClothesItem({slot:'upper',name:'shirt'});
   Object.defineProperty(item,'toJSON',{value(){calls++;}});
   try{createDataTools(JSON,createKnownGameMethods(host)).nativeData({item});}catch(err){return {calls,path:err.path};}
 });
 assert.deepEqual({...r},{calls:0,path:'$.item.toJSON'});
});
