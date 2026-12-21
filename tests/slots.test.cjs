const {test} = require('node:test');
const assert = require('node:assert/strict');
const {webcrypto, createHash} = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {engine, run, root} = require('./engine.cjs');
function setup() {
    const e = engine();
    e.context.testCrypto = webcrypto;
    e.context.TestTextEncoder = TextEncoder;
    for (const file of ['src/shared/bytes.js','src/adapters/game/known-methods.js','src/adapters/game/slots.js']) e.run(fs.readFileSync(path.join(root,file),'utf8'));
    e.run(`host.crypto=testCrypto; host.TextEncoder=TestTextEncoder;
        var reader=createSlotReader(host);
        var base={id:Config.saves.id,idx:7,title:'manual',date:123,metadata:{saveId:12345},
          state:{index:1,seed:'a',expired:['expired'],history:[
            {title:'one',pull:1,variables:{saveId:12345,value:1}},
            {title:'two',pull:4,variables:{saveId:12345,value:2}}]}};
        var stored={slot:1,data:base.state};
        var detail={slot:1,data:Object.fromEntries(Object.entries(base).filter(([k])=>k!=='state'))};
        var calls={writes:0,loads:0};
        host.idb={active:true,getAllSaves:async()=>[stored],getSaveDetails:async()=>[detail],
          getItem:async()=>stored,setItem(){calls.writes++},loadState(){calls.loads++}};
        var ref={backend:'idb',kind:'manual',id:'1'};
    `);
    return e;
}
test('IDB delta + baddies become independent native save without eval or mutating backend objects',async()=>{
    const e=setup();
    const r=await run(e,async function(){
        globalThis.pwned=0;
        base.state.history[0].variables.special=JSON._real_stringify(['(revive:date)','2020-01-01T00:00:00.000Z']);
        base.state.history[0].baddies=["['special']"];
        base.state.history[1].variables.special=JSON._real_stringify(['(revive:eval)','(globalThis.pwned=1)']);
        base.state.history[1].baddies=["['special']"];
        base.state.delta=State.deltaEncode(base.state.history);delete base.state.history;
        const before=dataTools.signature({stored,detail});
        const result=await reader.read(ref);
        if(!result.ok)return {result};
        const decoded=codec.decode(result.value.text,Config.saves.id,Story.domId);
        return {result,decoded,unchanged:before===dataTools.signature({stored,detail}),pwned,calls};
    });
    assert.equal(r.result.ok,true,JSON.stringify(r.result));
    assert.equal(r.unchanged,true);
    assert.equal(r.pwned,0);
    assert.equal(r.calls.writes+r.calls.loads,0);
    const wire=r.decoded.value.nativeEnvelope;
    assert.equal(wire.state.history.length,2);
    assert.equal(wire.state.history[0].variables.special[0],'(revive:date)');
    assert.equal(wire.state.history[1].variables.special[0],'(revive:eval)');
    assert.equal(Object.hasOwn(wire.state.history[0],'baddies'),false);
    assert.equal(wire.state.seed,'a');
    assert.equal(wire.state.history[1].pull,4);
    assert.equal(wire.metadata.saveId,12345);
    assert.equal(r.result.value.sha256,createHash('sha256').update(r.result.value.text).digest('hex'));
    assert.equal(r.result.value.byteCount,Buffer.byteLength(r.result.value.text));
    assert.equal(e.effects.onLoad+e.effects.onSave+e.effects.show,0);
});
test('IDB saved slot output is accepted by exact native loader',async()=>{
    const e=setup();
    const r=await run(e,async function(){
        const result=await reader.read(ref);
        if(!result.ok)return {result};
        const returned=deserialize(result.value.text);
        return {result,title:State.passage,value:State.variables.value,metadata:returned};
    });
    assert.equal(r.result.ok,true,JSON.stringify(r.result));
    assert.equal(r.title,'two');assert.equal(r.value,2);assert.equal(r.metadata.saveId,12345);
    assert.equal(e.effects.onSave,0);assert.equal(e.effects.onLoad,1);
});
test('inventory reports corrupt/missing-details/orphan slots and preserves other readable slots',async()=>{
    const e=setup();
    const r=await run(e,async function(){
        const valid=stored;
        const bad={slot:2,data:{index:9,history:[]}};
        const noDetail={slot:3,data:base.state};
        host.idb.getAllSaves=async()=>[valid,bad,noDetail];
        host.idb.getSaveDetails=async()=>[detail,{slot:2,data:detail.data},{slot:4,data:detail.data}];
        host.idb.getItem=async id=>({1:valid,2:bad,3:noDetail})[id];
        return await reader.enumerate(['idb']);
    });
    assert.equal(r.ok,true,JSON.stringify(r));
    assert.equal(r.value.slots.length,4);
    assert.equal(r.value.slots[0].status,'readable');
    assert.equal(r.value.slots.filter(v=>v.status==='failed').length,3);
    assert.equal(Object.hasOwn(r.value.slots[0],'text'),false);
});
test('legacy auto/manual zero and IDB auto zero remain distinct; empty and disabled are explicit',async()=>{
    const e=setup();
    const r=await run(e,async function(){
        const empty=null;
        host.Save={autosave:{get:()=>base},slots:{length:2,ok:false,get:n=>n===0?base:empty}};
        stored.slot=0;detail.slot=0;
        const all=await reader.enumerate(['idb','legacy']);
        const good=await reader.read({backend:'legacy',kind:'manual',id:'0'});
        const emptyRead=await reader.read({backend:'legacy',kind:'manual',id:'1'});
        return {all,good,emptyRead};
    });
    assert.equal(r.all.ok,true,JSON.stringify(r));
    const refs=Array.from(r.all.value.slots,v=>[v.slotRef.backend,v.slotRef.kind,v.slotRef.id].join(':'));
    assert.deepEqual(refs,['idb:auto:0','legacy:auto:auto','legacy:manual:0','legacy:manual:1']);
    assert.equal(r.all.value.backends[1].enabled,false);
    assert.equal(r.good.ok,true);
    assert.equal(r.emptyRead.value.status,'empty');
});
test('undefined IDB reads and missing backend capabilities never masquerade as empty slots',async()=>{
    const e=setup();
    const r=await run(e,async function(){
        host.idb.getItem=async()=>undefined;
        const missing=await reader.read(ref);
        host.idb.getAllSaves=async()=>undefined;
        const inventory=await reader.enumerate(['idb','legacy']);
        return {missing,inventory};
    });
    assert.equal(r.missing.code,'SLOT_READ_FAILED');
    assert.equal(r.inventory.ok,true);
    assert.equal(r.inventory.value.backends.every(b=>b.status==='failed'),true);
});
test('slot revision binds a selection and changes during repeated reads are rejected',async()=>{
    const e=setup();
    const r=await run(e,async function(){
        const first=await reader.read(ref);
        const matched=await reader.read(ref,first.value.revision);
        base.state.history[1].variables.value=8;
        const stale=await reader.read(ref,first.value.revision);
        let count=0;
        host.idb.getItem=async()=>{base.state.history[1].variables.value=++count;return stored;};
        const racing=await reader.read(ref);
        return {first,matched,stale,racing};
    });
    assert.equal(r.first.ok&&r.matched.ok,true);
    assert.equal(r.stale.code,'SOURCE_CHANGED');assert.equal(r.racing.code,'SOURCE_CHANGED');
});
test('unsafe and broken baddies paths fail individually with distinct reasons and paths without evaluation',async()=>{
    const cases=[
        ["['__proto__']['x']", /reserved baddies path key/, /\$\.state\.history\[0\]\.variables\.__proto__\.x/],
        ["['missing']", /unresolvable baddies path/, /\$\.state\.history\[0\]\.variables\.missing/],
        ["['x']);globalThis.pwned=1;//", /unsupported baddies path/, /\$\.state\.history\[0\]\.baddies\[0\]/],
        ["['x']);globalThis.pwned=1;['y']", /unsupported baddies path/, /\$\.state\.history\[0\]\.baddies\[0\]/],
        ["['arr'][abc]", /unsupported baddies path/, /\$\.state\.history\[0\]\.baddies\[0\]/]
    ];
    for(const [pathText, reasonRe, pathRe] of cases){
        const e=setup();e.context.testPath=pathText;
        const r=await run(e,async function(){
            globalThis.pwned=0;base.state.history[0].baddies=[testPath];
            const result=await reader.read(ref);return {result,pwned};
        });
        assert.equal(r.result.ok,false,pathText);
        assert.equal(r.result.code,'SLOT_READ_FAILED',pathText);
        assert.match(r.result.details.reason,reasonRe,pathText);
        assert.match(r.result.details.path||'',pathRe,pathText);
        assert.equal(r.pwned,0,pathText);
    }
});

test('native baddies with apostrophes, brackets, backslashes, indices, double quotes and duplicates restore safely',async()=>{
    const e=setup();
    const r=await run(e,async function(){
        globalThis.pwned=0;
        const vars=base.state.history[0].variables;
        vars.NPC={"Avery's":{special:JSON._real_stringify(['(revive:date)','2020-01-01T00:00:00.000Z'])}};
        vars.mods={'[Deadwood]':{fn:JSON._real_stringify(['(revive:eval)','(globalThis.pwned=1)'])}};
        vars.paths={'C:\\mod':{val:JSON._real_stringify({ok:true})}};
        vars.items=[{when:JSON._real_stringify(['(revive:date)','2021-02-03T00:00:00.000Z'])}];
        vars.quoted={'a"b':JSON._real_stringify(42)};
        base.state.history[0].baddies=[
            "['NPC']['Avery's']['special']",
            "['mods']['[Deadwood]']['fn']",
            "['paths']['C:\\mod']['val']",
            "['items'][0]['when']",
            "['items']['0']['when']",
            '["quoted"]["a\\"b"]'
        ];
        base.state.delta=State.deltaEncode(base.state.history);delete base.state.history;
        const before=dataTools.signature({stored,detail});
        const result=await reader.read(ref);
        if(!result.ok)return {result};
        const wire=codec.decode(result.value.text,Config.saves.id,Story.domId).value.nativeEnvelope;
        return {result,vars:wire.state.history[0].variables,unchanged:before===dataTools.signature({stored,detail}),pwned};
    });
    assert.equal(r.result.ok,true,JSON.stringify(r.result));
    assert.equal(r.unchanged,true);
    assert.equal(r.pwned,0);
    assert.equal(r.vars.NPC["Avery's"].special[0],'(revive:date)');
    assert.equal(r.vars.mods['[Deadwood]'].fn[0],'(revive:eval)');
    assert.equal(r.vars.paths['C:\\mod'].val.ok,true);
    assert.equal(r.vars.items[0].when[0],'(revive:date)');
    assert.equal(r.vars.quoted['a"b'],42);
    assert.ok(r.result.warnings.some(w=>w.code==='NATIVE_BADDIES_DUPLICATE_IGNORED'&&/items\[0\]\.when$/.test(w.path)));
});
test('invalid references and unsupported values fail, missing crypto preserves slot revision',async()=>{
    const e=setup();
    const r=await run(e,async function(){
        const badRef=await reader.read({backend:'idb',kind:'manual',id:'0'});
        const badList=await reader.enumerate(['idb','idb']);
        base.state.history[0].variables.fn=function(){};
        const unsupported=await reader.read(ref);delete base.state.history[0].variables.fn;
        const native=await reader.read(ref);
        host.crypto=null;
        const portable=await reader.read(ref);
        return {badRef,badList,unsupported,native,portable};
    });
    assert.equal(r.badRef.ok,false);assert.equal(r.badList.ok,false);
    assert.equal(r.unsupported.code,'CODEC_UNSUPPORTED_TYPE');assert.match(r.unsupported.details.path,/variables.fn/);
    assert.ok(r.native.ok&&r.portable.ok);
    assert.equal(r.portable.value.revision,r.native.value.revision);
    assert.equal(r.portable.value.text,r.native.value.text);
});

test('reviewed iMod methods in native legacy slot preserve native wrappers without executing source or adding internal prototype wrappers',async()=>{
 const e=setup(),r=await run(e,async function(){base.state.history[0].variables.iModVar={get:function(prop,prop2){if(!this[prop]&&prop2){this[prop]={};}return prop2?this[prop][prop2]:this[prop];}};host.Save={slots:{length:1,get:()=>base}};const result=await reader.read({backend:'legacy',kind:'manual',id:'0'});return {result,wire:result.ok?codec.decode(result.value.text,Config.saves.id,Story.domId).value.nativeEnvelope:null,calls};});assert.equal(r.result.ok,true,JSON.stringify(r.result));assert.equal(r.wire.state.history[0].variables.iModVar.get[0],'(revive:eval)');assert.equal(r.result.value.text.includes('revive:ab2'),false);assert.equal(r.calls.writes+r.calls.loads,0);
});

test('slot codec failure retains its phase path and source reference',async()=>{
    const e=setup();
    const r=await run(e,async function(){
        createNativeSaveCodec=()=>({encodeNativeEnvelope:()=>failure('CODEC_UNSUPPORTED_TYPE','encode',
            {reason:'Unsupported native variable',path:'$.state.history.0.variables.example'})});
        return createSlotReader(host).read(ref);
    });
    assert.equal(r.ok,false);
    assert.equal(r.details.cause.phase,'encode');
    assert.equal(r.details.cause.path,'$.state.history.0.variables.example');
    assert.equal(r.details.cause.slotRef.id,'1');
});

test('slot double read converts native body once and still rejects changed second source',async()=>{
    const e=setup();
    const r=await run(e,async function(){
        const original=createNativeSaveCodec; let conversions=0;
        createNativeSaveCodec=h=>{const c=original(h);return {...c,encodeNativeEnvelope(...args){conversions++;return c.encodeNativeEnvelope(...args);}};};
        const same=await createSlotReader(host).read(ref);
        let reads=0;
        host.idb.getItem=async()=>{reads++;if(reads===2)stored.data.history[0].variables.value++;return stored;};
        const changed=await createSlotReader(host).read(ref);
        return {same,changed,conversions,reads};
    });
    assert.equal(r.same.ok,true);
    assert.equal(r.changed.code,'SOURCE_CHANGED');
    assert.equal(r.conversions,2);
    assert.equal(r.reads,2);
});

test('identity changed between raw reads refuses a stale slot conversion',async()=>{
    const e=setup();
    const r=await run(e,async function(){
        let reads=0;
        host.idb.getItem=async()=>{if(++reads===2)Config.saves.id='different-game';return stored;};
        return createSlotReader(host).read(ref);
    });
    assert.equal(r.code,'SOURCE_CHANGED');
    assert.match(r.details.reason,/identity changed/);
});

test('raw slot presence changes and structural changes refuse the selected revision',async()=>{
    for(const mode of ['removed','added','structure']){
        const e=setup();e.context.mode=mode;
        const r=await run(e,async function(){
            let reads=0;
            host.Save={slots:{length:1,get:()=>{
                reads++;
                if(mode==='removed'&&reads===2||mode==='added'&&reads===1)return null;
                if(mode==='structure'&&reads===2)base.state={index:0};
                return base;
            }}};
            return reader.read({backend:'legacy',kind:'manual',id:'0'});
        });
        assert.equal(r.code,'SOURCE_CHANGED',mode);
    }
});

test('whole native collection converts each slot once while checking raw revisions at both bookends',async()=>{
 for(const changed of [false,true]){
  const e=setup();e.context.changed=changed;e.context.TestAbortController=AbortController;e.run('host.AbortController=TestAbortController;');
  for(const f of ['src/backup/record-content.js','src/backup/all-native.js'])e.run(fs.readFileSync(path.join(root,f),'utf8'));
  const r=await run(e,async function(){
   const original=createNativeSaveCodec;let conversions=0,inventoryCalls=0;
   createNativeSaveCodec=h=>{const c=original(h);return {...c,encodeNativeEnvelope(...args){conversions++;return c.encodeNativeEnvelope(...args);}};};
   const selected=createSlotReader(host);
   host.Save={slots:{length:1,get:()=>null}};
   const api={
    enumerateSlotRevisions:async backends=>{inventoryCalls++;return selected.enumerateRevisions(backends);},
    enumerateSlots:()=>{throw Error('Full conversion inventory used');},
    readSlot:async(ref,revision)=>{const r=await selected.read(ref,revision);if(changed)stored.data.history[0].variables.value++;return r;},
    queryImplicit:async()=>ok({entries:[],exhausted:true,nextCursor:null})
   };
   const r=await createAllNativeCollector(host,api).collect({includeCurrent:false});
   return {r,conversions,inventoryCalls,calls};
  });
  assert.equal(r.conversions,1);
  assert.equal(r.inventoryCalls,2);
  assert.equal(r.calls.writes+r.calls.loads,0);
  if(changed)assert.equal(r.r.code,'SOURCE_CHANGED');
  else{assert.equal(r.r.ok,true,JSON.stringify(r.r));assert.equal(r.r.value.counts.slots,1);}
 }
});

test('clean IDB keeps compact delta, including future frames',async()=>{
 const r=await run(setup(),async function(){
   const st=base.state;st.index=0;
   st.delta=State.deltaEncode(st.history);delete st.history;
   const saved=await reader.read(ref);
   if(!saved.ok)return saved;
   const wire=codec.decode(saved.value.text,Config.saves.id,Story.domId).value.nativeEnvelope;
   return {same:JSON._real_stringify(st.delta)===JSON._real_stringify(wire.state.delta),
     index:wire.state.index,representation:saved.value.summary.representation};
 });
 assert.deepEqual({...r},{same:true,index:0,representation:'delta'});
});
test('IDB baddies introduced by a future patch still require restoration',async()=>{
 const r=await run(setup(),async function(){
   const st=base.state;st.index=0;
   st.history[1].variables.extra='42';st.history[1].baddies=["['extra']"];
   st.delta=State.deltaEncode(st.history);delete st.history;
   const saved=await reader.read(ref);
   if(!saved.ok)return saved;
   const wire=codec.decode(saved.value.text,Config.saves.id,Story.domId).value.nativeEnvelope;
   return wire.state.history[1].variables.extra;
 });
 assert.equal(r,42);
});

test('legacy compact native dates and sets survive real deserialize',async()=>{
 const r=await run(setup(),async function(){
   const st=base.state;
   base.idx=1;delete st.seed;
   for(const m of st.history){
     delete m.pull;
     m.variables.date=new Date(m.variables.value*1000);
     m.variables.items=new Set([m.variables.value]);
   }
   st.delta=State.deltaEncode(st.history);delete st.history;
   host.Save={slots:{length:1,get:()=>base}};
   const saved=await reader.read({backend:'legacy',kind:'manual',id:'0'});
   if(!saved.ok)return saved;
   String.prototype.toUpperFirst=function(){return this.toString();};
   deserialize(saved.value.text);
   return {representation:saved.value.summary.representation,time:State.variables.date?.getTime(),has:State.variables.items?.has(2)};
 });
 assert.deepEqual({...r},{representation:'delta',time:2000,has:true});
});

test('mod arrays bind holes and extra attributes but emit only ordinary native values',async()=>{
 const r=await run(setup(),async function(){
  const a=[1,,3];a.extra='a';base.state.history[0].variables.mod=a;
  const inventory=await reader.enumerateRevisions(['idb']),item=inventory.value.slots[0];
  const save=await reader.read(ref,item.revision);
  const wire=codec.decode(save.value.text,Config.saves.id,Story.domId).value.nativeEnvelope;
  const intact=!(1 in a)&&a.extra==='a';
  a.extra='b';const changed=await reader.read(ref,item.revision);
  a.extra='a';a[1]=null;const hole=await reader.read(ref,item.revision);
  return {item,save,wire,intact,changed,hole,calls};
 });
 assert.equal(r.item.status,'observed');assert.equal(r.item.warnings[0].code,'NATIVE_ARRAY_PROJECTED');
 assert.equal(r.save.warnings[0].count,1);assert.equal(r.intact,true);
 assert.equal(JSON.stringify(r.wire.state.history[0].variables.mod),'[1,null,3]');
 assert.doesNotMatch(JSON.stringify(r.wire),/ab2-|extra/);
 assert.equal(r.changed.code,'SOURCE_CHANGED');assert.equal(r.hole.code,'SOURCE_CHANGED');
 assert.equal(r.calls.writes+r.calls.loads,0);
});

test('structural holes, reserved array keys and accessors are still refused',async()=>{
 const r=await run(setup(),async function(){
  const vars=base.state.history[0].variables;
  vars.mod=[1];Object.defineProperty(vars.mod,'constructor',{value:1,enumerable:true});
  const reserved=await reader.read(ref);
  let touched=false;vars.mod=[];Object.defineProperty(vars.mod,'x',{get(){touched=true;}});
  const accessor=await reader.read(ref);
  delete vars.mod;delete base.state.history[1];const frame=await reader.read(ref);
  return {reserved,accessor,frame,touched};
 });
 for(const k of ['reserved','accessor','frame'])assert.equal(r[k].code,'CODEC_UNSUPPORTED_TYPE');
 assert.equal(r.touched,false);
});

test('IDB aliases expand by value, bind topology, and preserve the strict internal codec',async()=>{
 const r=await run(setup(),async function(){
  const vars=base.state.history[0].variables;
  vars.one=vars.two={n:5};
  let strict;try{dataTools.nativeData(vars);}catch(e){strict=e.code;}
  const saved=await reader.read(ref);
  const decoded=codec.decode(saved.value.text,Config.saves.id,Story.domId).value.nativeEnvelope.state.history[0].variables;
  vars.two={n:5};const changed=await reader.read(ref,saved.value.revision);
  vars.one.self=vars.one;const cycle=await reader.read(ref);
  return {saved,strict,changed,cycle,equal:decoded.one.n===decoded.two.n,detached:decoded.one!==decoded.two,calls};
 });
 assert.equal(r.strict,'CODEC_UNSUPPORTED_TYPE');
 assert.ok(r.equal&&r.detached);assert.equal(r.changed.code,'SOURCE_CHANGED');
 assert.equal(r.saved.warnings[0].code,'NATIVE_ALIAS_PROJECTED');
 assert.match(r.cycle.details.path,/one.self/);assert.match(r.cycle.details.reason,/cyclic/);
 assert.equal(r.calls.writes+r.calls.loads,0);
});
test('slot aliases cannot expand a small graph into an unbounded save',async()=>{
 const r=await run(setup(),async function(){
  let node={big:'a'.repeat(65536)};
  for(let i=0;i<20;i++)node=[node,node];
  base.state.history[0].variables.tree=node;
  return reader.read(ref);
 });
 assert.match(r.details.reason,/expansion limit/);
});

test('mod public field class projects only its data and never runs extension hooks',async()=>{
 const r=await run(setup(),async function(){
  let calls=0;
  class ModState { n=9; getNumber(){calls++;return this.n;} }
  function LegacyMod(v){ this.v=v; }
  LegacyMod.prototype.helper=function(){ calls++; return this.v; };
  class BaseMod { a=1; baseFn(){ calls++; return this.a; } }
  class SubMod extends BaseMod { b=2; color='#ff00aa'; subFn(){ calls++; return this.b; } }
  class EmptyMod {}
  const v=base.state.history[0].variables;
  v.item=new ModState();
  v.legacy=new LegacyMod(4);
  v.sub=new SubMod();
  v.empty=new EmptyMod();
  const result=await reader.read(ref);
  const wire=codec.decode(result.value.text,Config.saves.id,Story.domId).value.nativeEnvelope;
  const strictTools=createDataTools(host.JSON,createKnownGameMethods(host,false));
  const strictCodes=[];
  for(const sample of [v.item,v.legacy,v.sub,v.empty]){
   try{strictTools.nativeData({variables:{sample}});strictCodes.push('OK');}catch(e){strictCodes.push(e.code);}
  }
  v.item={n:9};const stale=await reader.read(ref,result.value.revision);
  delete v.legacy;delete v.sub;delete v.empty;
  class Custom { n=9; toJSON(){calls++;return 5;} }
  class SubCustom extends Custom { m=1; }
  class Private { n=9; #extra=0; }
  class SubPrivate extends Private { m=1; }
  class Access { n=9; get x(){calls++;return 3;} }
  class SubMap extends Map {}
  const hidden=new ModState();Object.defineProperty(hidden,'secret',{value:1,enumerable:false});
  const codes=[];
  const extra=Object.create({inherited:33,get value(){calls++;return 1;}});
  extra.n=9;
  for(const inst of [new Private(),new SubPrivate(),new Access(),extra]){
   v.item=inst;
   const projected=await reader.read(ref);
   if(!projected.ok||!projected.warnings.some(w=>w.code==='NATIVE_CLASS_PROJECTED'))throw Error('missing loss notice');
   const fields=codec.decode(projected.value.text,Config.saves.id,Story.domId).value.nativeEnvelope.state.history[0].variables.item;
   if(fields.n!==9||Object.hasOwn(fields,'inherited')||Object.hasOwn(fields,'value'))throw Error('not own data');
  }
  for(const inst of [new Custom(),new SubCustom(),new SubMap(),hidden]){
   v.item=inst;codes.push((await reader.read(ref)).code);
  }
  return {vars:wire.state.history[0].variables,calls,stale,codes,strictCodes,warnings:result.warnings};
 });
 assert.equal(JSON.stringify(r.vars.item),'{"n":9}');
 assert.equal(JSON.stringify(r.vars.legacy),'{"v":4}');
 assert.equal(JSON.stringify(r.vars.sub),'{"a":1,"b":2,"color":"#ff00aa"}');
 assert.equal(JSON.stringify(r.vars.empty),'{}');
 assert.equal(r.calls,0);
 assert.equal(r.stale.code,'SOURCE_CHANGED');assert.equal(r.warnings[0].code,'NATIVE_CLASS_PROJECTED');
 assert.ok(r.codes.every(code=>code==='CODEC_UNSUPPORTED_TYPE'),JSON.stringify(r.codes));
 assert.ok(r.strictCodes.every(code=>code==='CODEC_UNSUPPORTED_TYPE'),JSON.stringify(r.strictCodes));
});

test('pre-existing slot markers round trip as inert data, including unfamiliar names and lengths',async()=>{
 const r=await run(setup(),async function(){
  const vars=base.state.history[0].variables;
  globalThis.slotExecuted=false;
  vars.mod=['(revive:mod.state)',{text:'globalThis.slotExecuted=true'}];
  const q=await reader.read(ref),decoded=codec.decode(q.value.text,Config.saves.id,Story.domId);
  const retained=[];
  for(const marker of [['(revive:eval)','globalThis.slotExecuted=true'],['(revive:ab2-array-props)',{}],
   ['(revive:set)',1],['(revive:date)','bad'],['(revive:map)',[1]],['(revive:unknown)']]){
   vars.mod=marker;
   const source=await reader.read(ref);
   const got=codec.decode(source.value.text,Config.saves.id,Story.domId);
   retained.push(JSON._real_stringify(got.value.nativeEnvelope.state.history[0].variables.mod)===JSON._real_stringify(marker));
  }
  return {q,decoded,retained,executed:globalThis.slotExecuted};
 });
 assert.equal(r.executed,false);assert.ok(r.retained.every(Boolean));
 assert.equal(r.q.warnings[0].code,'NATIVE_SLOT_MARKER_PRESERVED');
 assert.equal(r.decoded.value.typedSupported,false);
 assert.equal(r.decoded.value.nativeEnvelope.state.history[0].variables.mod[1].text,'globalThis.slotExecuted=true');
});

test('DoL+ outfit color IDB delta regression for reported slots 1, 2 and 4',async()=>{
 const results=await run(setup(),async function(){
  const ids=[1,2,4],items=ids.map(slot=>{
   const colors=slot===2?['red','green','blue']:['red',,'blue'];
   if(slot!==1)colors.custom='extension';
   const state={...base.state,delta:State.deltaEncode(base.state.history)};
   delete state.history;
   state.delta=JSON._real_parse(JSON._real_stringify(state.delta));
   state.delta[0].variables.outfit=[{},{},{},{colors:{under_uppercustom:colors}}];
   return {slot,data:state};
  });
  host.idb.getAllSaves=async()=>items;
  host.idb.getSaveDetails=async()=>items.map(({slot})=>({...detail,slot}));
  host.idb.getItem=async id=>items.find(v=>v.slot===id);
  const list=await reader.enumerateRevisions(['idb']),out=[];
  for(const item of list.value.slots){
   const original=items.find(v=>String(v.slot)===item.slotRef.id);
   let oldError;
   try{dataTools.nativeData({envelope:{state:original.data}});}catch(e){oldError=[e.message,e.path];}
   const read=await reader.read(item.slotRef,item.revision);
   if(!read.ok)throw Error(JSON.stringify(read));
   const state=codec.decode(read.value.text,Config.saves.id,Story.domId).value.nativeEnvelope.state;
   const color=State.deltaDecode(state.delta)[0].variables.outfit[3].colors.under_uppercustom;
   out.push({id:item.slotRef.id,status:item.status,path:item.warnings[0].path,oldError,color,extra:Object.hasOwn(color,'custom')});
  }
  return out;
 });
 const path='$.envelope.state.delta[0].variables.outfit[3].colors.under_uppercustom';
 assert.equal(results.length,3);
 for(const row of results){
  assert.deepEqual([...row.oldError],['sparse or extended array',path]);
  assert.equal(row.status,'observed');assert.equal(row.path,path);
  assert.deepEqual([...row.color],['red',row.id==='2'?'green':null,'blue']);assert.equal(row.extra,false);
 }
});

test('existing unknown markers after outfit survive IDB observation and native export at all three positions',async()=>{
 const r=await run(setup(),async function(){
  globalThis.invocations=0;
  const ids=[1,2,4],markers=[['(revive:eval)','globalThis.invocations++'],['(revive:custom type)',1,2],['(revive:other)']];
  const items=ids.map((slot,i)=>{
   const data={...base.state,delta:JSON._real_parse(JSON._real_stringify(State.deltaEncode(base.state.history)))};
   delete data.history;
   const vars=data.delta[0].variables;
   vars.outfit=[{},{},{},{colors:{under_uppercustom:[1,,3]}}];
   vars.options={maplebirch:{DeadwoodReblooms:{LongerCombat:markers[i]}}};
   return {slot,data};
  });
  host.idb.getAllSaves=async()=>items;
  host.idb.getItem=async id=>items.find(v=>v.slot===id);
  host.idb.getSaveDetails=async()=>items.map(v=>({...detail,slot:v.slot}));
  const inventory=await reader.enumerateRevisions(['idb']),results=[];
  for(const row of inventory.value.slots){
   const result=await reader.read(row.slotRef,row.revision);
   const decoded=codec.decode(result.value.text,Config.saves.id,Story.domId);
   const v=decoded.value.nativeEnvelope.state.delta[0].variables;
   const marker=v.options.maplebirch.DeadwoodReblooms.LongerCombat;
   results.push({same:JSON._real_stringify(marker)===JSON._real_stringify(markers[ids.indexOf(+row.slotRef.id)]),
    warning:row.warnings.find(w=>w.code==='NATIVE_SLOT_MARKER_PRESERVED')});
  }
  return {results,invocations,calls};
 });
 assert.equal(r.invocations+r.calls.loads+r.calls.writes,0);assert.equal(r.results.length,3);
 for(const row of r.results){
  assert.ok(row.same);assert.match(row.warning.path,/options.maplebirch.DeadwoodReblooms.LongerCombat$/);
  assert.doesNotMatch(JSON.stringify(row.warning),/invocations/);
 }
});

test('metadata listing skips IDB bodies and freeze rejects changed listing before conversion',async()=>{
 const r=await run(setup(),async function(){
  let reads=0,all=0;
  host.idb.getAllSaves=async()=>{all++;throw Error('no bulk reads');};
  host.idb.getItem=async()=>{reads++;return stored;};
  const list=await reader.listChoices(),row=list.value.slots.find(s=>s.slotRef.backend==='idb');
  const before=reads,source=await reader.readListed(row.slotRef,row.revision);
  detail.data.date++;
  const changed=await reader.readListed(row.slotRef,row.revision);
  return {row,before,all,reads,source,changed};
 });
 assert.equal(r.before+r.all,0);assert.equal(r.row.metadataOnly,true);
 assert.equal(r.source.ok,true);assert.notEqual(r.source.value.revision,r.row.revision);
 assert.equal(r.changed.code,'SOURCE_CHANGED');assert.equal(r.reads,3);
});

test('picker unites save keys with details without opening bodies and reports restricted access',async()=>{
 const r=await run(setup(),async function(){
  host.idb.getSaveDetails=async()=>[2,4].map(slot=>({...detail,slot}));
  host.idb.getAllSaves=host.idb.getItem=()=>{throw Error('body read');};
  const list=async fn=>(await reader.listChoices(fn)).value;
  const a=await list(async()=>[1,2]),b=await list(async()=>{throw Error('blocked');});
  return {rows:a.slots.filter(s=>s.metadataOnly).map(s=>[s.slotRef.id,s.missing||'']).sort(),
    checked:a.backends[0].keysChecked,fallback:b.backends[0].keysChecked,count:b.slots.filter(s=>s.metadataOnly).length};
 });
 assert.deepEqual(JSON.parse(JSON.stringify(r.rows)),[['1','详情'],['2',''],['4','正文']]);
 assert.equal(r.checked,true);assert.equal(r.fallback,false);assert.equal(r.count,2);
});

test('ordinary legacy reads game-bound raw text or UTF16 without invoking revival getters',async()=>{
 const r=await run(setup(),async function(){
  let reads=0,revivals=0,decompressions=0;
  const getter=()=>{revivals++;throw Error('must not revive');};
  host.Save={slots:{length:1,get:getter},autosave:{get:getter}};
  const id=Story.domId;
  base.state.history[0].variables.mod=['(revive:unknown)','preserved'];
  const text=JSON._real_stringify({autosave:base,slots:[base]});
  let raw=text;
  host.localStorage={getItem(key){if(key!==id+'.saves')throw Error('wrong key');reads++;return raw;}};
  host.storage={id,name:'localStorage',_engine:host.localStorage,_prefix:id+'.',persistent:true};
  host.LZString={...host.LZString,decompressFromUTF16:v=>{decompressions++;return v==='packed'?text:null;}};
  const legacy=createSlotReader(host,true),ref={backend:'legacy',kind:'manual',id:'0'};
  const normal=await legacy.read(ref);raw='packed';
  const packed=await legacy.read({...ref,kind:'auto',id:'auto'});
  raw='broken';const invalid=await legacy.read(ref);
  host.storage.id='another';const wrong=await legacy.read(ref);
  return {normal,packed,invalid,wrong,reads,revivals,decompressions};
 });
 assert.ok(r.normal.ok,JSON.stringify(r.normal));assert.ok(r.packed.ok,JSON.stringify(r.packed));
 assert.equal(r.normal.value.sha256,r.packed.value.sha256);
 assert.equal(r.invalid.ok,false);assert.equal(r.wrong.ok,false);
 assert.equal(r.reads,5);assert.equal(r.revivals,0);assert.equal(r.decompressions,3);
});

test('quiet listing never opens the legacy container or reads a slot body',async()=>{
 const r=await run(setup(),async function(){
  let reads=0;
  host.Save={slots:{length:1,get(){reads++;}}};
  host.localStorage={getItem(){reads++;return 'packed';}};
  const id=Story.domId;
  host.storage={name:'localStorage',id,persistent:true,_prefix:id+'.',_engine:host.localStorage};
  host.idb.getItem=()=>{reads++;};
  const list=await createSlotReader(host,true).listChoices(undefined,{metadataOnly:true});
  return {reads,list};
 });
 assert.equal(r.reads,0);
 assert.equal(r.list.value.backends.find(b=>b.backend==='legacy').status,'deferred');
 assert.equal(r.list.value.backends.find(b=>b.backend==='idb').status,'available');
});

test('passive legacy inventory reads the entire stored range once and never falls back to revival',async()=>{
 const r=await run(setup(),async function(){
  let getters=0,reads=0,parses=0,changed=false;
  host.Save={slots:{length:1,get(){getters++;return null;}}};
  const reader=createSlotReader(host,true);
  host.storage={name:'cookie'};
  const cookie=await reader.enumerateRevisions(['legacy']);
  const id=Story.domId;
  host.localStorage={getItem(){reads++;return changed&&reads%2===0?'changed':'packed';}};
  host.storage={name:'localStorage',id,persistent:true,_prefix:id+'.',_engine:host.localStorage};
  host.LZString={...host.LZString,decompressFromUTF16:()=>{parses++;return JSON._real_stringify({slots:[null,base],autosave:null});}};
  const list=await reader.enumerateRevisions(['legacy']),count=parses;
  const tail=await reader.read(list.value.slots[1].slotRef,list.value.slots[1].revision);
  changed=true;
  const stale=await reader.enumerateRevisions(['legacy']);
  return {cookie,list,tail,stale,count,getters};
 });
 assert.equal(r.cookie.value.backends[0].status,'failed');assert.equal(r.getters,0);
 assert.equal(r.count,1);assert.equal(r.list.value.slots[1].status,'observed');assert.ok(r.tail.ok);
 assert.equal(r.stale.value.backends[0].error.code,'SOURCE_CHANGED');assert.equal(r.stale.value.slots.length,0);
});

test('pair reader never mixes two host getter results and rejects a change between transactions',async()=>{
 const r=await run(setup(),async function(){
  let reads=0;
  host.idb.getItem=host.idb.getSaveDetails=()=>{throw Error('mixed reads');};
  const atomic=createSlotReader(host,true,async id=>{
   if(id!==1)throw Error('unexpected key');
   if(++reads===4)detail.data.title='new title';
   return [stored,detail];
  });
  const good=await atomic.read(ref),changed=await atomic.readRevision(ref,good.value.revision);
  return {good,changed,reads};
 });
 assert.ok(r.good.ok);assert.equal(r.changed.code,'SOURCE_CHANGED');assert.equal(r.reads,4);
});

test('full inventory discovers both native key sets, never bulk-reads saves or hides missing halves',async()=>{
 const r=await run(setup(),async function(){
  let bulk=0;
  host.idb.getAllSaves=host.idb.getSaveDetails=()=>{bulk++;throw Error('bulk');};
  const atomic=createSlotReader(host,true,async id=>[
   id===4?undefined:{...stored,slot:id},id===2?undefined:{...detail,slot:id}
  ],async()=>[[1,2],[1,4]]);
  const list=await atomic.enumerateRevisions(['idb']);
  return {bulk,status:list.value.slots.map(v=>v.status).join(',')};
 });
 assert.equal(r.bulk,0);assert.equal(r.status,'observed,failed,failed');
});
