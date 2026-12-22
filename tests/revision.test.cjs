const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const [compare,install]=new Function(fs.readFileSync('src/adapters/loader/mods.js','utf8')+';return [compareMods,installOrdered]')();
test('numeric packages, split counts, confirmation, framework restart and ordered writes',async()=>{
 const mods=['internal','maplebirch','a:b','c','AB'].map((name,order)=>({name,order,version:'1',missing:!order,path:order?'mods/'+order+(order===3?'.modpack':'.zip'):undefined}));
 const data={meta:{mods},mods:mods.slice(1).map(m=>({...m,bytes:m.name}))};
 let stored=['AB'],active=false;
 const controller={listModIndexDB:async()=>stored.slice(),checkModZipFileIndexDB:async name=>({name}),
 async addModIndexDB(n){assert.equal(active,false);active=true;await new Promise(r=>setTimeout(r,5));stored.push(n);active=false},
 async overwriteModIndexDBModList(list){stored=list}};
 const u={getModListNameNoAlias:()=>['internal',...stored],getModAndFromInfo:n=>({mod:{version:'1'}}),getModLoadController:()=>controller};
 const host={modUtils:u},run=ok=>install(host,compare(data,u).rows,new AbortController().signal,()=>{},()=>{},()=>ok);
 assert.deepEqual(compare(data,u).counts,[1,3,0,1]);
 assert.equal(compare(data,u).rows[2].filename,'02_a_b.zip');
 await run(false);assert.deepEqual(stored,['AB']);
 await run(true);assert.deepEqual(stored,['AB','maplebirch','a:b']);
 host.maplebirch={};u.parseModPack=async name=>({name,fileMeta:{'boot.json':true}});
 await run(true);assert.deepEqual(stored,['maplebirch','a:b','c','AB']);
 mods[1].version='2';assert.deepEqual(compare(data,u).counts,[4,0,1,0]);
});
