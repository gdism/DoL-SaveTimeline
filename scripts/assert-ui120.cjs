'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {version}=require('../package.json');
const file=path.join(process.env.AB_TEST_ROOT,version,'A53','checks.jsonl');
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
assert.equal(many('shape111').length,8);
for(const [w,,[state,overlap]] of many('shape111')){
    assert.equal(state[0],w===390?'y':'x');assert(!overlap);
}
for(const [w,a,b] of many('drag111'))assert(b[w===390?4:3]>a[w===390?4:3]);
for(const [k,flags] of many('nav'))assert.deepEqual(flags,[k==='slider',k==='map']);
assert.equal(one('auto111').length,36);
for(const [,auto,z,count,overlap] of one('auto111')){
    assert(!overlap);if(auto&&z>1.18)assert.equal(count,65);
}
assert.equal(many('inner111').length,4);
assert(parseInt(one('pinch111')[0][9])>100&&!one('pinch111')[1]);
assert(one('tap111'));
const [writes,quick,full,copy,unchanged,previews,sections,filters,ordered]=one('audit120');
assert.equal(writes,0);assert(unchanged&&filters&&ordered&&sections===18);
assert.equal(full.重建,full.总步);assert.equal(full.摘要一致,full.总步);
assert.equal(quick.问题.length+full.问题.length+copy.问题.length,0);assert(copy.副本);
assert(previews>0);
assert.deepEqual(one('settings120').slice(1),[60,160]);
for(const [n,v] of one('settings120')[0])assert.equal(n,v);
assert.equal(many('camera120').length,2);
for(const [,measurements] of many('camera120'))for(const [,ratio,x,y] of measurements)assert(ratio<1e-6&&x<.1&&y<.1);
for(const [,a,b] of many('diagonal120'))assert(b[0]>a[0]&&b[1]>a[1]);
assert.equal(many('diagonal120').length,2);
for(const [auto,z,count,frames,overlap,width,css] of one('dense120')){
 assert(!overlap&&width===2*css);
 if(!auto)assert.equal(count,one('dense120')[0][2]);
 if(auto&&z===1.74)assert(frames>0&&count===65);
}
const report=JSON.parse(fs.readFileSync(path.join('build',version,'build-report.json'),'utf8'));
assert.equal(report.length,3);
for(const pkg of report){
 const buf=fs.readFileSync(path.join('build',version,pkg.package));
 assert.equal(require('crypto').createHash('sha256').update(buf).digest('hex'),pkg.sha256);
 if(pkg.profile==='backup-only')assert(!pkg.sources.some(s=>s.startsWith('src/rewind/')));
}

console.log('A53 verified',one('pixels'),one('pinch111')[0][9],one('tap111'),many('fixture').at(-1));


assert.deepEqual(one('copyLoad120'),[26,'Forest Lemon Pick',27,'Forest']);
assert.equal(full.锚点,4);assert.equal(full.差分,23);
assert.equal(previews,10);
if(version==='1.2.1'){
    assert.deepEqual(one('toggle121'),[true,false,true,false]);
    assert.deepEqual(one('buttons121'),['30%','35%','100%']);
    assert.equal(many('zoom121').length,10);
}
const camera=many('camera120').flatMap(r=>r[1]);
console.log('camera max errors',...([1,2,3].map(i=>Math.max(...camera.map(r=>r[i])))));
console.log('slots',one('after'),'pixels',one('S-pixels'),'copy',one('copyLoad120'));

fs.writeFileSync(path.join(path.dirname(file),'verified-'+Date.now()+'.json'),JSON.stringify({packages:report.map(p=>[p.package,p.sha256]),rows},null,2),{flag:'wx'});
