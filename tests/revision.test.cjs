const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const [compare,install]=new Function(fs.readFileSync('src/adapters/loader/mods.js','utf8')+';return [compareMods,installOrdered]')();
test('numeric packages, split counts, confirmation, framework restart and ordered writes',async()=>{
 const mods=['internal','maplebirch','a:b','c','AB'].map((name,order)=>({name,order,version:'1',missing:!order,path:order?'mods/'+order+(order===3?'.modpack':'.zip'):undefined}));
 const data={meta:{mods},mods:mods.slice(1).map(m=>({...m,bytes:new TextEncoder().encode(m.name)}))};
 let stored=['AB'],active=false;
 const controller={listModIndexDB:async()=>stored.slice(),checkModZipFileIndexDB:async b=>({name:new TextDecoder().decode(b)}),
 async addModIndexDB(n){assert.equal(active,false);active=true;await new Promise(r=>setTimeout(r,5));stored.push(n);active=false},
 async overwriteModIndexDBModList(list){stored=list}};
 const u={getModListNameNoAlias:()=>['internal',...stored],getModAndFromInfo:n=>({mod:{version:'1'}}),getModLoadController:()=>controller};
 const host={modUtils:u},run=ok=>install(host,compare(data,u).rows,new AbortController().signal,()=>{},()=>{},()=>ok);
 assert.deepEqual(compare(data,u).counts,[1,3,0,1]);
 assert.equal(compare(data,u).rows[2].filename,'02_a_b.zip');
 await run(false);assert.deepEqual(stored,['AB']);
 await run(true);assert.deepEqual(stored,['AB','maplebirch','a:b']);
 host.maplebirch={};u.parseModPack=async b=>({name:new TextDecoder().decode(b),fileMeta:{'boot.json':true}});
 await run(true);assert.deepEqual(stored,['maplebirch','a:b','c','AB']);
 mods[1].version='2';assert.deepEqual(compare(data,u).counts,[4,0,1,0]);
});

const [summary,budgetError,audit]=new Function(['shared/graph-codec','backup/current','backup/archive','shared/zip-store','backup/operation-audit'].map(n=>fs.readFileSync('src/'+n+'.js','utf8')).join('\n')+';return [saveSummary,budgetError,createAudit]')();
test('summary follows current delta scalar updates and never revives markers',()=>{
 const h=summary({index:1,delta:[{title:'A',variables:{startDate:63790009201,timeStamp:0}},{title:[2,'B'],variables:{timeStamp:[2,3600]},baddies:['example']},{title:[2,'C']}]},{date:1234});
 assert.equal(h.gameTime,'2022/6/5 08:00 星期日');assert.equal(h.savedAt,1234);assert.equal(h.passage,'B');assert.match(h.marker,/baddies/);
});
test('precise size limit diagnostic',()=>{
 const e=budgetError('maxArchiveBytes',536870913,536870912,'ARCHIVE_SIZE_EXCEEDED');
 assert.equal(e.code,'ARCHIVE_SIZE_EXCEEDED');
 for(const n of ['536870913','536870912','512.00 MiB','超出 1 字节'])assert.ok(e.message.includes(n));
});
test('log stays in one timed batch, sanitizes and discards payload fields',async()=>{
 const rows=[],original=global.setTimeout;
 let timers=0;
 const indexedDB={open(){
    const q={result:{close(){},transaction(){
       const tx={objectStore:()=>({put:r=>rows.push(r)})};
       queueMicrotask(()=>tx.oncomplete());return tx;
    }}};
    queueMicrotask(()=>q.onsuccess());return q;
 }};
 try{
   global.setTimeout=(f,ms)=>{assert.equal(ms,5000);return ++timers};
   const a=audit({indexedDB},()=>true);
   for(let i=0;i<50;i++)a.log('inspect','ARCHIVE_SIZE_EXCEEDED','test',{message:'token=secret123 C:\\Users\\name\\file',actual:536870913,limit:536870912,variables:{x:'do not log'}});
   assert.equal(timers,1);assert.equal(rows.length,0);
   await a.flush();assert.equal(rows.length,50);assert.equal(rows[0].data.actual,536870913);
   assert.doesNotMatch(JSON.stringify(rows),/secret123|Users|do not log/);
 }finally{global.setTimeout=original}
});

test('ZIP entries have exact standalone buffers for JML and IndexedDB',async()=>{
 const zip=new Function(['shared/bytes','shared/zip-store'].map(n=>fs.readFileSync('src/'+n+'.js','utf8')).join('\n')+';return createZipStore(globalThis)')();
 const parts=['a.zip','b.modpack'].map(path=>({path,bytes:new Uint8Array(128)}));
 const input=await zip.build(parts);
 const result=await zip.readPartial(input.bytes,{maxEntries:4096,maxArchiveBytes:536870912,maxEntryBytes:268435456,maxMs:120000});
 assert.equal(result.files.length,2);
 for(const f of result.files){assert.equal(f.bytes.byteOffset,0);assert.equal(f.bytes.buffer.byteLength,128)}
});
