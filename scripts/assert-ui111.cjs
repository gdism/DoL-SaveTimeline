'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const file=path.join(process.env.AB_TEST_ROOT,'1.1.1','A53','checks.jsonl');
const all=fs.readFileSync(file,'utf8').trim().split('\n').map(s=>JSON.parse(s));
const rows=all.slice(all.findLastIndex(r=>r[1]==='boot'));
const many=k=>rows.filter(r=>r[1]===k).map(r=>r.slice(2));
const one=k=>{assert.equal(many(k).length,1,k);return many(k)[0][0]};
assert.equal(many('error').length,0);
assert.equal(many('boot')[0][2],28);
assert.deepEqual(one('after'),one('before'));
assert.equal(one('after')[0],3);assert.equal(one('after')[3],0);
assert.equal(one('migration'),35);
assert.deepEqual(one('roundtrip111'),[35,'医院','hospital',true,'验证',42,'验证',true]);
assert(one('oldHeaders').every(([a,b,,,note,hash])=>a===b&&note&&hash));
assert.equal(one('beginUI')[1][1],'ab2-tab-rewind');
assert(one('merged')[1].some(g=>g[2].includes('森林')));
assert(one('double'));assert.equal(one('cancel'),one('prejump')[2]);
assert.equal(one('jump111')[0],one('cancel')-1);
assert.deepEqual(one('undo111').slice(0,2),[one('cancel'),one('prejump')[1]]);
for(const k of ['pixels','S-pixels'])assert(one(k).every(n=>n>0));
assert.equal(many('shape111').length,6);
for(const [w,,[state,overlap]] of many('shape111')){
    assert.equal(state[0],w===390?'y':'x');assert(!overlap);
}
for(const [w,a,b] of many('drag111'))assert(b[w===390?4:3]>a[w===390?4:3]);
for(const [k,flags] of many('nav'))assert.deepEqual(flags,[k==='slider',k==='map']);
assert.equal(one('auto111').length,36);
for(const [,auto,z,count,overlap] of one('auto111')){
    assert(!overlap);if(auto&&z>1.18)assert.equal(count,65);
}
assert.equal(many('inner111').length,3);
assert(parseInt(one('pinch111')[0][9])>100&&!one('pinch111')[1]);
assert(one('tap111'));
console.log('A53 verified',one('pixels'),one('pinch111')[0][9],one('tap111'),many('fixture').at(-1));

