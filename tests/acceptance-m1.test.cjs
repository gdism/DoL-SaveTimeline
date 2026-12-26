
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const JSZip=require('./jszip-fixture.cjs');
const {game,protect,graph,decode,archive}=new Function(['shared/bytes','shared/bounded-lz','shared/zip-store','shared/graph-codec','backup/current','backup/idb-record','backup/archive','backup/clone-protection'].map(f=>fs.readFileSync('src/'+f+'.js','utf8')).join('\n')+
 ';return {game:createCurrent,protect:createProtection,graph:encodeIDBRecordGraph,decode:reconstructOwnIDBGraph,archive:createArchive}')();
const limits={maxEntries:4096,maxMs:120000,maxEntryBytes:134217728,maxArchiveBytes:134217728};
test('a late cancelled confirmation cannot call the native engine',async()=>{
 const controller=new AbortController(),calls=[];
 const p=protect({start:()=>true,token:()=>1,restore:()=>calls.push('restore')},{read:async()=>({header:{rev:'x'},body:{}})},()=>{});
 await assert.rejects(p.load({backupId:'a',rev:'x'},()=>{controller.abort();return true},false,controller.signal));
 assert.deepEqual(calls,[])
});
test('onLoad error keeps a way back and releases the operation lock',async()=>{
 const calls=[],a={backupId:'A',rev:'1'},b={backupId:'B',rev:'1'};
 const p=protect({start:()=>false,allowed:()=>true,token:()=>1,capture:()=>({details:{data:{title:'A'}}}),restore:id=>{calls.push(id);if(id==='B')throw Error('hook')}},
 {read:async id=>({header:{rev:'1'},body:id}),commit:async()=>[a]},()=>{});
 await assert.rejects(p.load(b,()=>true));assert.equal(p.last,a);
 await p.undo();assert.deepEqual(calls,['B','A']);assert.equal(p.last,null);
});
test('accessor is never invoked, hidden fields ignored, malformed tokens rejected',()=>{
 let n=0;const o={a:2};
 Object.defineProperty(o,'hidden',{get(){n++}});
 assert.deepEqual(decode(graph(o)),{a:2});
 Object.defineProperty(o,'danger',{enumerable:true,get(){n++}});
 assert.throws(()=>graph(o));assert.equal(n,0);
 for(const g of [[['ref',0],[['object',[['__proto__',1]]]]],[['ref',1],[]],[['ref',0],[['bytes',{length:2**32}]]]])assert.throws(()=>decode(g));
});
test('graph contains a cycle, typed aliases and literal native markers; no revival until confirmed',async()=>{
 const a=archive(globalThis,limits),buffer=new ArrayBuffer(24),v={a:new Uint32Array(buffer),b:new DataView(buffer),code:['(revive:eval)','globalThis.revived=true']};
 v.self=v;const body={saves:{data:{index:0,delta:[{variables:v,baddies:["['code']"]}]}},details:{data:{}}};
 const zip=await a.pack([{header:{title:'native'},read:()=>body}]);
 const r=await a.inspect(zip.bytes);const f=(await r.items[0].read()).saves.data.delta[0];
 assert.equal(f.variables.self,f.variables);assert.equal(f.variables.a.buffer,f.variables.b.buffer);
 assert.deepEqual(f.variables.code,v.code);assert.equal(globalThis.revived,undefined);
});
test('DEFLATE ordinary zip with a valid and a corrupt save and unrelated manifest',async t=>{
 if(!process.env.SAMPLE)return t.skip('supply SAMPLE');
 const z=new JSZip();z.file('ok.save',fs.readFileSync(process.env.SAMPLE));z.file('bad.save','!');z.file('manifest.json','unrelated');
 const input=await z.generateAsync({type:'uint8array',compression:'DEFLATE'});
 const r=await archive(globalThis,limits).inspect(input);
 assert.equal(r.items.length,1);assert.equal(r.items[0].header.title,'ok.save');assert.ok(r.problems.some(x=>x.path==='bad.save'));
});
test('Start and ironman cannot be captured, existing slot paths do not depend on allowed()',()=>{
 const State={length:1,passage:'Start',variables:{}},a=game({SugarCube:{State,Config:{saves:{isAllowed:()=>true}}}});
 assert.throws(a.capture);State.passage='Test';State.variables.ironmanmode=true;assert.throws(a.capture);
});

