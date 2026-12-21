const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const [createCurrent,protect]=new Function(['current','clone-protection'].map(f=>fs.readFileSync('src/backup/'+f+'.js','utf8')).join('\n')+';return [createCurrent,createProtection]')();
test('history only, original hooks and native deserialize',()=>{
 const calls=[],State={passage:'Room',length:97,history:{length:101},index:96,variables:{},get active(){throw Error('active')},
 marshalForSave:n=>({history:Array.from({length:n},()=>({variables:{}})),index:100}),deltaEncode:x=>x,deltaDecode:x=>x,unmarshalForSave:()=>calls.push('state')};
 const idb={baddies:['prior'],funNuke(){this.baddies.push('path')},ekuNnuf(){calls.push('revive')}};
 const game=createCurrent({idb,SugarCube:{State,Story:{},Config:{saves:{}},Save:{onLoad:{handlers:[()=>calls.push('hook')]},deserialize:()=>undefined},Engine:{show:()=>calls.push('show')}}});
 const body=game.capture();assert.equal(body.saves.data.delta.length,101);assert.deepEqual(idb.baddies,['prior']);
 game.restore(body);assert.equal(calls.length,104);assert.deepEqual(calls.slice(-3),['hook','state','show']);
 game.restore({text:'a'});State.variables.ironmanmode=true;assert.throws(game.capture);
});
test('failure aborts, next load can undo',async()=>{
 const seen=[],game={token:()=>1,start:()=>false,allowed:()=>true,capture:()=>({details:{data:{title:'X'}}}),restore:x=>seen.push(x)};
 const store={read:async id=>({header:{rev:1},body:id}),commit:async()=>{throw Error('full')}};
 const p=protect(game,store,()=>{}),h={rev:1,backupId:'B'};
 await assert.rejects(p.load(h,()=>true));assert.equal(seen.length,0);
 store.commit=async()=>[{rev:1,backupId:'A'}];await p.load(h,()=>true);await p.undo();assert.deepEqual(seen,['B','A'])
});
