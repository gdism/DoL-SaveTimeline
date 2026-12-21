const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{webcrypto}=require('node:crypto');
function row(id,text='owned-native'){return {id,ts:id,days:1,passage:'Start',saveName:'owned',size:text.length,app:'1.0.0',mode:'implicit',text};}
function setup(raw=null,open=()=>{throw Error('unexpected database read');}){
 const c=vm.createContext({JSON,TextEncoder,webcrypto,setTimeout,clearTimeout,AbortController,open,raw});
 for(const f of ['src/shared/result.js','src/shared/data.js','src/shared/bytes.js','src/backup/legacy-store-reader.js'])vm.runInContext(fs.readFileSync(f,'utf8'),c);
 vm.runInContext("var reads=[],writes=0,dead=false,host={JSON,crypto:webcrypto,TextEncoder,setTimeout,clearTimeout,Config:{saves:{id:'game'}},StartConfig:{version:'0.5.12.13'},engineVersion:'2.36.1+34',Engine:{isIdle:()=>true},indexedDB:{open},localStorage:{getItem:key=>{reads.push(key);return raw;},setItem(){writes++;throw Error('must remain readonly');}},IDBKeyRange:{only:key=>({exact:key}),lowerBound:(key,open)=>({key,open})}},reader=createLegacyBackupReader(host,()=>dead);",c);
 return {c,run:s=>vm.runInContext(s,c)};
}
test('legacy localStorage pages are sorted exact observations, preserve originals and never validate or execute native bodies',async()=>{
 const raw=JSON.stringify([row(3),row(1,'(revive:eval) must stay data'),row(2)]),e=setup(raw),r=await e.run("reader.page({backend:'localStorage',limit:2})");
 assert.equal(r.ok,true,JSON.stringify(r));assert.deepEqual(Array.from(r.value.entries,x=>x.id),[1,2]);assert.equal(r.value.hasMore,true);assert.equal(r.value.after,2);
 assert.equal(r.value.nativeBodiesVerified,false);assert.equal(r.value.migrationCompleted,false);assert.equal(r.value.sourceNamespace,null);
 assert.match(r.value.entries[0].nativeSha256,/^[a-f0-9]{64}$/);assert.equal(e.run('raw'),raw);assert.equal(e.run('writes'),0);
 const next=await e.run("reader.page({backend:'localStorage',after:2,limit:2})");assert.deepEqual(Array.from(next.value.entries,x=>x.id),[3]);assert.equal(next.value.hasMore,false);

});
test('malformed duplicate over-budget and missing legacy fallback are distinct; no silent empty fallback on errors',async()=>{
 for(const [raw,code] of [['broken','LEGACY_READ_FAILED'],['{}','LEGACY_RECORD_INVALID'],[JSON.stringify([row(1),row(1)]),'LEGACY_RECORD_INVALID']]){
  const e=setup(raw),r=await e.run("reader.page({backend:'localStorage'})");assert.equal(r.code,code);assert.equal(e.run('writes'),0);
 }
 const e=setup(JSON.stringify([row(1)]));assert.equal((await e.run("reader.page({backend:'localStorage',maxBytes:1})")).code,'LEGACY_READ_BUDGET_EXCEEDED');
 const absent=await setup().run("reader.page({backend:'localStorage'})");assert.equal(absent.ok,true);assert.equal(absent.value.sourcePresent,false);
});
test('missing IndexedDB aborts tentative creation, never opens a version or uses localStorage fallback',async()=>{
 let aborts=0,args;const e=setup(null,(...a)=>{args=a;const q={transaction:{abort(){aborts++;q.error={name:'AbortError'};queueMicrotask(()=>q.onerror());}}};queueMicrotask(()=>q.onupgradeneeded({oldVersion:0}));return q;});
 const r=await e.run("reader.page({backend:'idb'})");assert.equal(r.ok,true);assert.equal(r.value.sourcePresent,false);assert.equal(aborts,1);assert.deepEqual(args,['DoLAutoBackup']);assert.equal(e.run('reads.length'),0);
});
test('unknown legacy schema refuses, closes handle and does not fall back or upgrade',async()=>{
 let closed=0;const e=setup(null,()=>{const q={result:{version:2,close(){closed++;}}};queueMicrotask(()=>q.onsuccess());return q;});
 const r=await e.run("reader.page({backend:'idb'})");assert.equal(r.code,'SCHEMA_UNSUPPORTED');assert.equal(closed,1);assert.equal(e.run('reads.length'),0);
});
test('legacy IndexedDB cursor is readonly and page continuation observes one extra key without reading its value',async()=>{
 let closed=0,extraReads=0,mode;const list=[row(1),row(2),row(3)];
 const e=setup(null,()=>{const q={result:{version:1,objectStoreNames:{length:1,contains:n=>n==='backups'},close(){closed++;},transaction(names,m){mode=m;const tx={objectStore(){return {keyPath:'id',autoIncrement:false,indexNames:{length:0},openCursor(range){let i=range?.exact?list.findIndex(r=>r.id===range.exact):range?list.findIndex(r=>r.id>range.key):0;const cur={};
 function emit(){let continued=false;cur.result=i<0||i>=list.length?null:{primaryKey:list[i].id,get value(){if(i===2)extraReads++;return list[i];},continue(){continued=true;i=range?.exact?-1:i+1;queueMicrotask(emit);}};cur.onsuccess();if(!continued)queueMicrotask(()=>tx.oncomplete());}
 queueMicrotask(emit);return cur;}};},abort(){queueMicrotask(()=>tx.onabort());}};return tx;}}};queueMicrotask(()=>q.onsuccess());return q;});
 const r=await e.run("reader.page({backend:'idb',limit:2})");assert.equal(r.ok,true);assert.equal(mode,'readonly');assert.equal(r.value.hasMore,true);assert.deepEqual(Array.from(r.value.entries,x=>x.id),[1,2]);assert.equal(extraReads,0);assert.equal(closed,1);
 const page=await e.run("reader.page({backend:'idb',maxBytes:"+r.value.pageEncodedBytes+"})");
 assert.equal(page.value.after,2);assert.equal(page.value.hasMore,true);
 const next=await e.run("reader.page({backend:'idb',after:2})");
 assert.equal(next.value.entries[0].id,3);assert.equal(next.value.hasMore,false);
 const {id,recordSha256,nativeSha256}=r.value.entries[1];
 e.c.selection=JSON.stringify({backend:'idb',id,recordSha256,nativeSha256});
 const reread=()=>e.run('reader.reread({...JSON.parse(selection)})');
 assert.equal((await reread()).value.entry.id,2);
 list.splice(1,1);assert.equal((await reread()).code,'SOURCE_CHANGED');
});
test('cancel timeout and late database success cannot publish a page or leak a connection',async()=>{
 let q,closed=0;const e=setup(null,()=>q={});const p=e.run("var c=new AbortController();var p=reader.page({backend:'idb'},{signal:c.signal});c.abort();p");
 assert.equal((await p).code,'CANCELLED');q.result={close(){closed++;}};q.onsuccess();assert.equal(closed,1);
 const timeout=await setup(null,()=>({})).run("reader.page({backend:'idb',maxMs:2})");assert.equal(timeout.code,'LEGACY_READ_BUDGET_EXCEEDED');
});
test('query getters and busy game refuse before any source access; invalid rows are explicitly listed',async()=>{
 const e=setup(JSON.stringify([{...row(1),app:'unknown'},row(2)]));
 const r=await e.run("reader.page({backend:'localStorage'})");assert.equal(r.ok,true);assert.equal(r.value.entries[0].status,'invalid');assert.equal(r.value.entries[1].status,'observed');
 const before=e.run('reads.length'),bad=await e.run("reader.page({get backend(){throw Error('must not execute')}})");assert.equal(bad.ok,false);
 e.run('host.Engine.isIdle=()=>false');assert.equal((await e.run("reader.page({backend:'localStorage'})")).code,'OPERATION_BUSY');assert.equal(e.run('reads.length'),before);
});

test('opaque legacy records larger than the new parser limit remain observable within the explicit read budget',async()=>{
 const e=setup(JSON.stringify([row(1,'x'.repeat(9*1024*1024))])),r=await e.run("reader.page({backend:'localStorage',maxBytes:32*1024*1024})");
 assert.equal(r.ok,true,JSON.stringify(r));assert.equal(r.value.entries[0].status,'observed');assert.equal(r.value.entries[0].record.size,9*1024*1024);assert.equal(r.value.nativeBodiesVerified,false);
 const bad=setup(JSON.stringify([{...row(1),app:'unknown'}])),v=await bad.run("reader.page({backend:'localStorage'})");
 assert.ok(v.value.pageEncodedBytes>0);assert.match(v.value.byteAccounting,/invalid-diagnostics/);
});

test('local document budget is independent and oversized next record stays pending',async()=>{
 const e=setup(JSON.stringify([1,2,3,4].map(i=>row(i,'x'.repeat((i===1?5:4)*1048576-512)))));
 const a=await e.run("reader.page({backend:'localStorage',maxDocumentBytes:20000000})");
 assert.equal(a.value.after,3);assert.equal(a.value.hasMore,true);
 const b=await e.run("reader.page({backend:'localStorage',after:3,maxDocumentBytes:20000000})");
 assert.equal(b.value.entries[0].id,4);assert.equal(b.value.hasMore,false);
 const c=await e.run("reader.page({backend:'localStorage',maxDocumentBytes:20000000,maxBytes:1})");
 assert.equal(c.details.recordId,1);
 assert.equal((await e.run("reader.page({backend:'localStorage'})")).code,'LEGACY_READ_BUDGET_EXCEEDED');
});

test('five MiB document fits separate two MiB pages',async()=>{
 const e=setup(JSON.stringify([1,2,3,4,5].map(i=>row(i,'x'.repeat(1048000)))));
 const r=await e.run("reader.page({backend:'localStorage',maxDocumentBytes:5242880,maxBytes:2097152})");
 assert.equal(r.value.after,2);assert.equal(r.value.hasMore,true);
});

test('exact observation requires unchanged record and body, never a neighboring ID',async()=>{
 const e=setup(JSON.stringify([row(2),row(3)]));
 const {id,recordSha256,nativeSha256}=(await e.run("reader.page({backend:'localStorage'})")).value.entries[0];
 e.c.query=JSON.stringify({backend:'localStorage',id,recordSha256,nativeSha256});
 const read=()=>e.run('reader.reread({...JSON.parse(query)})');
 const first=await read();assert.equal(first.ok,true,JSON.stringify(first));assert.equal(first.value.entry.record.text,'owned-native');
 assert.equal((await e.run("reader.reread({...JSON.parse(query),nativeSha256:'0'.repeat(64)})")).code,'SOURCE_CHANGED');
 for(const rows of [[{...row(2),days:3}],[row(2,'edited')],[row(3)],[]]){
   e.c.raw=JSON.stringify(rows);assert.equal((await read()).code,'SOURCE_CHANGED');
 }
 assert.equal(e.run('writes'),0);
});

test('body inspection separates observation, decoding and version admission without native hooks',async()=>{
 const {engine}=require('./engine.cjs'),e=engine({nativeLoadHandlers:true});
 Object.assign(e.context,{TextEncoder,webcrypto});
 for(const f of ['src/shared/bytes.js','src/adapters/game/native-validation.js','src/backup/legacy-store-reader.js'])e.run(fs.readFileSync(f,'utf8'));
 e.run(`Object.assign(host,{crypto:webcrypto,TextEncoder,StartConfig,Engine:{isIdle:()=>true},localStorage:{getItem:()=>raw}});
 var reader=createLegacyBackupReader(host,()=>false);
 function save(version){
   const state={index:0,history:[{title:'Start',variables:{x:1}}]};
   if(version)state.loadedVersion=version;
   return codec.encodeNativeEnvelope({id:Config.saves.id,idx:1,state},Story.domId).value.text;
 }`);
 for(const [text,parsed,admissible] of [[e.run("save('0.5.12.13')"),true,true],[e.run('save()'),true,false],['broken',false,false],['x'.repeat(8388609),false,false]]){
   e.context.raw=JSON.stringify([row(1,text)]);
   const r=await e.run(`(async()=>{const backend='localStorage',p=await reader.page({backend});
     const {id,recordSha256,nativeSha256}=p.value.entries[0];
     return reader.inspectBody({backend,id,recordSha256,nativeSha256});})()`);
   assert.equal(r.value.parsed,parsed);assert.equal(r.value.admissible,admissible);
   if(!admissible)assert.ok(r.value.problem.code);
 }
 assert.equal(e.effects.onLoad+e.effects.onSave,0);
});

test('receipt lookup aborts first creation without initializing any target tables',async()=>{
 let aborted=0;
 const e=setup(null,()=>{const q={transaction:{abort(){aborted++;q.error={name:'AbortError'};queueMicrotask(()=>q.onerror());}}};
 queueMicrotask(()=>q.onupgradeneeded({oldVersion:0}));return q;});
 e.run(fs.readFileSync('src/backup/idb-store.js','utf8'));
 assert.equal(await e.run("createBackupStore(host).legacyReceipt('test')"),null);
 assert.equal(aborted,1);
});
