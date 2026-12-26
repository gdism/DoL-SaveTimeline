
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const [archive,zip]=new Function(['shared/bytes','shared/zip-store','shared/bounded-lz','shared/graph-codec','backup/current','backup/idb-record','backup/archive'].map(f=>fs.readFileSync('src/'+f+'.js','utf8')).join('\n')+';return [createArchive,createZipStore]')();
const budget={maxEntries:4096,maxMs:120000,maxEntryBytes:134217728,maxArchiveBytes:134217728};
test('one compressed graph, sparse alias and passive load',async()=>{
 const a=archive(globalThis,budget),x=[];x[7]=['(revive:eval)','throw Error()'];x.custom=new Uint16Array([33]);
 const body={details:{data:{}},saves:{data:{index:0,delta:[{variables:{x,y:x},baddies:['literal']}]}}};
 const p=await a.pack([{header:{title:'X'},read:()=>body}]);
 assert.equal(p.entryCount,2);assert.deepEqual([...p.bytes.slice(30+p.bytes[26],32+p.bytes[26])],[31,139]);
 const z=await a.inspect(p.bytes);const f=(await z.items[0].read()).saves.data.delta[0];
 assert.equal(f.variables.x,f.variables.y);assert.equal(0 in f.variables.x,false);assert.equal(f.variables.x.custom[0],33);
 assert.deepEqual(f.baddies,['literal']);assert.deepEqual(f.variables.x[7],x[7])
});
test('external ZIP partial',async t=>{
 if(!process.env.SAMPLE)return t.skip('supply SAMPLE');
 const bytes=new Uint8Array(fs.readFileSync(process.env.SAMPLE));
 const p=await zip(globalThis).build([{path:'x.save',bytes},{path:'bad.save',bytes:new Uint8Array([1])}]);
 const z=await archive(globalThis,budget).inspect(p.bytes);
 assert.equal(z.items.length,1);assert.equal(z.problems.length,1);
 assert.deepEqual((await z.items[0].read()).bytes,bytes)
});

