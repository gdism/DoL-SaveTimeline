const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const {webcrypto,createHash}=require('node:crypto'),JSZip=require('./jszip-fixture.cjs');
function fixture(){const c=vm.createContext({testCrypto:webcrypto,Blob,DecompressionStream,TextEncoder,TextDecoder,setTimeout,AbortController});for(const f of ['src/shared/bytes.js','src/shared/graph-codec.js','src/shared/zip-store.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'..',f),'utf8'),c);vm.runInContext('var now=0,host={crypto:testCrypto,Blob,DecompressionStream,TextEncoder,TextDecoder,setTimeout,performance:{now:()=>now}},zip=createZipStore(host);',c);return {zip:vm.runInContext('zip',c),run:s=>vm.runInContext(s,c)};}
const B={maxEntries:100,maxArchiveBytes:1048576,maxEntryBytes:100000,maxMs:60000},hash=b=>createHash('sha256').update(b).digest('hex');
async function input(e){return (await e.zip.build([{path:'aaaa',bytes:new Uint8Array([1,2,3])},{path:'bbbb',bytes:new Uint8Array([4,5])},{path:'目录/空.txt',bytes:new Uint8Array()}])).bytes;}
function changed(original,action){const b=new Uint8Array(original),v=new DataView(b.buffer);action(b,v,b.length-22,v.getUint32(b.length-6,true));return b;}
test('strict ZIP read verifies independent files, Unicode, empty bodies, CRC and SHA with owned input',async()=>{const e=fixture(),source=await input(e),reference=new Uint8Array(source),pending=e.zip.read(source,B);source.fill(0);const out=await pending;assert.equal(out.sha256,hash(reference));assert.equal(out.entryCount,3);assert.equal(out.persistentDataWritten,false);assert.equal(out.sourceAuthenticated,false);const parsed=await JSZip.loadAsync(reference,{checkCRC32:true});for(const f of out.files){const body=await parsed.file(f.path).async('uint8array');assert.deepEqual(Array.from(f.bytes),Array.from(body));assert.equal(f.sha256,hash(body));}assert.deepEqual(Array.from(out.files,f=>f.path),['aaaa','bbbb','目录/空.txt']);});
test('entry, archive, count and elapsed limits reject without returning a partial archive',async()=>{const e=fixture(),source=await input(e);for(const b of [{...B,maxEntries:2},{...B,maxArchiveBytes:source.length-1},{...B,maxEntryBytes:1}])await assert.rejects(e.zip.read(source,b),x=>x.code==='ZIP_BUDGET_EXCEEDED');await assert.rejects(e.zip.read(source,{...B,maxMs:1},{check:()=>e.run('now+=2')}),x=>x.code==='ZIP_BUDGET_EXCEEDED');});
test('budgets reject unknown or accessor fields without executing getters',async()=>{const e=fixture(),source=await input(e);let calls=0;const b={...B};Object.defineProperty(b,'maxEntries',{get(){calls++;return 3;}});await assert.rejects(e.zip.read(source,b),x=>x.code==='ZIP_BUDGET_INVALID');assert.equal(calls,0);await assert.rejects(e.zip.read(source,{...B,unknown:1}),x=>x.code==='ZIP_BUDGET_INVALID');});
test('corrupt bodies, multi-disk, trailing bytes, unsupported compression and local central disagreement are rejected',async()=>{const e=fixture(),source=await input(e),cases=[
 ['HASH_MISMATCH',changed(source,b=>b[34]^=1)],
 ['ZIP_FORMAT_INVALID',changed(source,(b,v,end)=>v.setUint16(end+4,1,true))],
 ['ZIP_FORMAT_INVALID',new Uint8Array([...source,0])],
 ['ZIP_FORMAT_INVALID',changed(source,(b,v,end,c)=>v.setUint16(c+10,8,true))],
 ['ZIP_FORMAT_INVALID',changed(source,(b,v)=>v.setUint32(18,100,true))],
 ['ZIP_FORMAT_INVALID',changed(source,(b,v,end,c)=>v.setUint32(c+42,1,true))]
 ];for(const [code,b] of cases)await assert.rejects(e.zip.read(b,B),x=>x.code===code,code);});
test('unsafe or duplicate paths and invalid UTF8 are refused before content is exposed',async()=>{const e=fixture(),source=await input(e),edit=(name,second=false)=>changed(source,(b,v,end,c)=>{const at=second?c+50:c,local=v.getUint32(at+42,true);b.set(name,at+46);b.set(name,local+30);});await assert.rejects(e.zip.read(edit([46,46,47,120]),B),x=>x.code==='ZIP_PATH_INVALID');await assert.rejects(e.zip.read(edit([97,97,97,97],true),B),x=>x.code==='ZIP_FORMAT_INVALID');await assert.rejects(e.zip.read(edit([255,97,97,97]),B),x=>x.code==='ZIP_FORMAT_INVALID');});
test('pre-cancel and cancellation during yielded CRC never publish a partial file list',async()=>{const e=fixture(),source=await input(e),pre=new AbortController();pre.abort();await assert.rejects(e.zip.read(source,B,{signal:pre.signal}),x=>x.code==='CANCELLED');const c=new AbortController(),pending=e.zip.read(source,B,{signal:c.signal});c.abort();await assert.rejects(pending,x=>x.code==='CANCELLED');const after=await e.zip.read(source,B);assert.equal(after.files.length,3);});

test('partial reader accepts common ZIP32 compression and directory entries only by explicit route',async()=>{
 const e=fixture();
 for(const compression of ['STORE','DEFLATE']){
   const zip=new JSZip();zip.file('dir/one.save','abc'.repeat(200));zip.file('two.save','ok');
   const bytes=await zip.generateAsync({type:'uint8array',compression});
   await assert.rejects(e.zip.read(bytes,B));
   const out=await e.zip.readPartial(bytes,B);
   assert.equal(out.problems.length,0);assert.equal(out.files.length,2);assert.equal(out.expandedBytes,602);
   assert.equal(out.files[0].sha256,hash('abc'.repeat(200)));
   const small=await e.zip.readPartial(bytes,{...B,maxEntryBytes:10});
   assert.equal(small.files.length,1);assert.equal(small.problems[0].code,'ZIP_BUDGET_EXCEEDED');
 }
});
test('partial reader isolates CRC failures and excludes both duplicate paths',async()=>{
 const e=fixture(),source=await input(e);
 const damaged=changed(source,b=>b[34]^=1);
 const out=await e.zip.readPartial(damaged,B);
 assert.equal(out.files.length,2);assert.equal(out.problems[0].code,'HASH_MISMATCH');
 const dupe=changed(source,(b,v,end,c)=>{b.fill(97,37+30,37+34);b.fill(97,c+50+46,c+50+50);});
 const d=await e.zip.readPartial(dupe,B);
 assert.equal(d.files.length,1);assert.equal(d.problems.filter(p=>p.code==='ZIP_DUPLICATE').length,2);
});

test('partial unsafe names are isolated and cancellation never returns files',async()=>{
 const e=fixture(),source=await input(e);
 const bad=changed(source,(b,v,end,c)=>{b[30]=b[c+46]=47;});
 const r=await e.zip.readPartial(bad,B);
 assert.equal(r.files.length,2);assert.equal(r.problems[0].code,'ZIP_PATH_INVALID');
 const controller=new AbortController();
 await assert.rejects(e.zip.readPartial(source,B,{signal:controller.signal,check:()=>controller.abort()}),x=>x.code==='CANCELLED');
});
test('partial deflate counts output despite forged size',async()=>{
 const e=fixture(),zip=new JSZip();zip.file('one','z'.repeat(10000));
 const raw=await zip.generateAsync({type:'uint8array',compression:'DEFLATE'});
 const forged=changed(raw,(b,v,end,c)=>{v.setUint32(22,1,true);v.setUint32(c+24,1,true);});
 const r=await e.zip.readPartial(forged,{...B,maxEntryBytes:32});
 assert.equal(r.files.length,0);assert.equal(r.problems[0].code,'ZIP_BUDGET_EXCEEDED');
 await assert.rejects(e.zip.readPartial(forged,{...B,maxArchiveBytes:1000}),x=>x.code==='ZIP_BUDGET_EXCEEDED');
});
