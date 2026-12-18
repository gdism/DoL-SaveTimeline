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
