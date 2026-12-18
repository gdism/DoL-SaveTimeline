const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {createHash,webcrypto}=require('node:crypto');
const source=['shared/data','shared/bytes','backup/original-file'].map(n=>fs.readFileSync('src/'+n+'.js','utf8')).join('\n');
const prepare=vm.runInNewContext(source+';prepareOriginalFile',{ok:value=>({ok:true,value}),failure:(code,phase,details)=>({ok:false,code,details})});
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
