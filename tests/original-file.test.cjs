const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {createHash,webcrypto}=require('node:crypto');
const source=['adapters/game/slots','shared/data','shared/bytes','backup/original-file'].map(n=>fs.readFileSync('src/'+n+'.js','utf8')).join('\n');
const prepare=vm.runInNewContext(source+';prepareOriginalFile',{File,ok:value=>({ok:true,value}),failure:(code,phase,details)=>({ok:false,code,details})});
const host={crypto:webcrypto,JSON,Blob};
test('BOM, invalid UTF-8, empty input and unknown ZIP bytes survive without text conversion',async()=>{
 for(const [name,input] of [['a.save',[239,187,191,255,0,13,10]],['b.zip',[1,2,0]],['other.exe',[]]]){
  const file=new File([new Uint8Array(input)],name);
  file.text=()=>{throw Error('no decoding');};
  const {value:v}=await prepare(host,file);
  assert.deepEqual([...new Uint8Array(await v.blob.arrayBuffer())],input);
  const receipt=JSON.parse(await v.manifest.text());
  assert.equal(receipt.sha256,createHash('sha256').update(Buffer.from(input)).digest('hex'));
  assert.equal(receipt.name,name);assert.equal(receipt.parsed,false);assert.equal(receipt.byteCount,input.length);
  assert.ok(v.filename.endsWith(name==='other.exe'?'.bin':name.slice(1)));
 }
});
test('over-budget, mismatched length, cancellation and altered copy yield no file',async()=>{
 const file=new File(['ab'],'x.save');
 const altered={...host,Blob:class extends Blob{async arrayBuffer(){return new Uint8Array([97,99]).buffer;}}};
 const c=new AbortController();
 const late=prepare(host,file,{signal:c.signal});c.abort();
 assert.equal((await late).code,'CANCELLED');
 for(const r of [await prepare(host,file,{maxBytes:1}),await prepare(host,{size:3,name:'a',arrayBuffer:()=>file.arrayBuffer()}),await prepare(altered,file)]){
  assert.equal(r.ok,false);assert.equal(r.value,undefined);
 }
});

test('legacy raw text survives malformed data and isolated surrogates, refuses changes',async()=>{
 const copy=vm.runInNewContext(source+';prepareLegacyTextCopy',{ok:value=>({ok:true,value}),failure:(code)=>({ok:false,code})});
 const raw='bad\\u0000\\ud800@@revive@@';
 let value=raw;
 const h={...host,TextEncoder,Story:{domId:'game'},localStorage:{getItem:()=>value}};
 h.storage={id:'game',_engine:h.localStorage,persistent:true,name:'localStorage',_prefix:'game.'};
 const result=await copy(h);
 assert.equal(JSON.parse(await result.value.blob.text()).raw,raw);
 assert.match(result.value.filename,/legacy-.*[.]json$/);
 assert.equal((await copy(h,{maxChars:1})).ok,false);
 const late=copy(h);value='different';
 assert.equal((await late).ok,false);
 value=null;assert.equal((await copy(h)).ok,false);
});

test('platform file access bypasses shadow methods and rejects file-like getter traps',async()=>{
 let calls=0;
 const file=new File(['abc'],'safe.save');
 const traps=Object.fromEntries(['name','size','arrayBuffer'].map(key=>[key,{get(){calls++;throw Error('read');}}]));
 Object.defineProperties(file,traps);
 const valid=await prepare(host,file);
 assert.equal(valid.ok,true,JSON.stringify(valid));assert.equal(valid.value.receipt.name,'safe.save');
 assert.equal((await prepare(host,Object.defineProperties({},traps))).ok,false);
 assert.equal(calls,0);
});
