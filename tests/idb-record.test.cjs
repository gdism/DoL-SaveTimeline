const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const code=fs.readFileSync('src/backup/idb-record.js','utf8');
test('passive IDB graph preserves holes, aliases, undefined, cycles and markers',()=>{
 const result=vm.runInNewContext(code+`
 const a=[,undefined,null];a.extra=['(revive:eval)','doNotRun()'];a.self=a;
 JSON.stringify(encodeIDBRecordGraph([a,a]))`);
 const [root,nodes]=JSON.parse(result);
 assert.deepEqual(root,['ref',0]);assert.deepEqual(nodes[0][2],[['0',['ref',1]],['1',['ref',1]]]);
 assert.deepEqual(nodes[1],['array',3,[['1',['undefined']],['2',null],['extra',['ref',2]],['self',['ref',1]]]]);
 assert.deepEqual(nodes[2][2][1],['1','doNotRun()']);
});
test('graph checks budgets and descriptors without invoking user code',()=>{
 assert.throws(()=>vm.runInNewContext(code+';encodeIDBRecordGraph([1,2],2)'),/预算/);
 assert.throws(()=>vm.runInNewContext(code+';encodeIDBRecordGraph({get value(){throw Error("ran");}})'),/不安全/);
 assert.throws(()=>vm.runInNewContext(code+';encodeIDBRecordGraph({constructor:1})'),/不安全/);
});

const shared=fs.readFileSync('src/adapters/game/slots.js','utf8')+'\n'+['data','bytes'].map(f=>fs.readFileSync('src/shared/'+f+'.js','utf8')).join('\n');
async function copy(ids,setup=''){
 return vm.runInNewContext(shared+code+`
 const ok=value=>({ok:true,value}),failure=(code,phase,details)=>({ok:false,code,details});
 const rows={saves:[1,2],details:[2,4]};
 const db={close(){},transaction(stores,mode){
  if(mode!=='readonly')throw Error('write');
  const tx={objectStore:name=>({get:id=>({result:rows[name].includes(id)?{slot:id,data:{}}:undefined})})};
  queueMicrotask(()=>tx.oncomplete());return tx;
 }};
 const host={JSON,Blob,TextEncoder,idb:{dbName:'test'},indexedDB:{open(){
  const q={result:db};queueMicrotask(()=>q.onsuccess());return q;
 }}};
 ${setup}
 prepareIDBRecordCopy(host,ids,null,globalThis.listed)`,{ids,Blob,TextEncoder,queueMicrotask});
}
test('one-sided rows are preserved explicitly and absent slots fail',async()=>{
 const result=await copy([1,2,4]);
 assert.equal(result.ok,true);
 assert.deepEqual(JSON.parse(JSON.stringify(result.value.missing)),[{id:1,part:'详情'},{id:4,part:'正文'}]);
 const file=JSON.parse(await result.value.blob.text());
 assert.equal((file.payload.match(/"undefined"/g)||[]).length,2);
 assert.equal((await copy([2])).value.missing.length,0);
 assert.equal((await copy([3])).ok,false);
});

test('copy rejects changed listing metadata and newly missing bodies',async()=>{
 const token="globalThis.listed=[slotListingToken(JSON,'2',{})];";
 assert.equal((await copy([2],token)).ok,true);
 for(const setup of [token+'rows.saves=[];', "globalThis.listed=[slotListingToken(JSON,'2',{date:42})];"]){
  const r=await copy([2],setup);
  assert.equal(r.ok,false);assert.match(r.details.reason,/已变化/);
 }
});

test('v1 distinguishes fixed views from unsupported resizable buffer graphs',()=>{
 const fixed=vm.runInNewContext(code+`
 const buf=new ArrayBuffer(4);
 JSON.stringify(encodeIDBRecordGraph([buf,new Uint8Array(buf),new DataView(buf)]))`);
 const nodes=JSON.parse(fixed)[1];
 assert.deepEqual(nodes[1],['bytes',[0,0,0,0]]);
 for(const i of [2,3])assert.deepEqual(nodes[i][2],['ref',1]);
 if('resizable' in ArrayBuffer.prototype){
  for(const expr of ['buf','new Uint8Array(buf)','new DataView(buf)']){
   assert.throws(()=>vm.runInNewContext(code+';const buf=new ArrayBuffer(4,{maxByteLength:16});encodeIDBRecordGraph('+expr+')'),/可变长度/);
  }
 }
});
