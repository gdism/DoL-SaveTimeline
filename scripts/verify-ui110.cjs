const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const dir=path.join(process.env.AB_TEST_ROOT,'1.1.0','A53');
const logs=fs.readFileSync(path.join(dir,'checks.jsonl'),'utf8').trim().split('\n').map(line=>JSON.parse(line));
const run=logs.slice(logs.findLastIndex(x=>x[1]==='boot'));
const get=k=>run.find(e=>e[1]===k).slice(2);
const one=k=>get(k)[0];
assert.equal(get('boot')[2],28);
assert.deepEqual(get('migration'),[35,false,2]);
assert.deepEqual(one('before'),logs.find(e=>e[1]==='before')[2]);
assert.deepEqual(one('after'),one('before'));
assert.equal(one('after')[0],3);
assert.equal(one('after')[3],0);
assert.deepEqual(one('bookmark'),[true,true,true]);
assert.equal(one('wide')[0],'x');
assert.equal(one('narrow')[0],'y');
assert(one('narrow')[4]>300);
assert.equal(new Set(one('rects').map(r=>r[0])).size,2);
assert.equal(new Set(one('shape').map(r=>r[3])).size,2);
assert.equal(one('adjacency')[3],0);
assert.equal(one('adjacency')[0],1);
assert.equal(one('adjacency')[1],one('adjacency')[2]);
assert.equal(one('wide')[12],false);
assert.equal(one('advanced')[12],true);
assert.equal(one('options')[3],10);
assert.equal(one('group-open'),'32');
assert.equal(one('group-close'),'16');
const shape=one('shape');
assert.deepEqual(shape.slice(4,15).map(r=>Number(r[1])),Array.from({length:11},(_,i)=>46+i));
for(const cards of [shape.map(r=>r.slice(2)),one('rects')]){
    for(const [i,[x,y,w,h]] of cards.entries())for(const [a,b,c,d] of cards.slice(i+1))
        assert(x+w<=a||y+h<=b||a+c<=x||b+d<=y,'overlap');
}
assert.equal(one('overview')[1],'4');
assert.equal(one('detail')[1],'57');
assert.equal(one('detail')[2],44);
assert.equal(one('pinch')[1],'4');
assert.equal(one('colors')[11].filter(Boolean).length,2);
assert.match(one('hitTarget'),/canvas/);
assert(one('clickMap')[7]<one('narrow')[7]);
assert(one('dragMap')[7]>one('clickMap')[7]);
const cases=run.filter(x=>x[1]==='mapping');
assert.equal(cases.length,8);
for(const [,,width,n,bounds,[actual,overflow]] of cases){
    assert.equal(n,actual);
    assert(overflow<=0);
    assert.deepEqual(bounds[0].slice(1),bounds[1].slice(1));
}
assert(get('audit')[1]['timeline-minimap']>=2);
console.log(JSON.stringify({start:run[0][0],slots:one('after'),map:['narrow','clickMap','dragMap'].map(k=>one(k)[7]),images:run.filter(x=>x[1]==='image').map(x=>path.basename(x[2])),audit:one('audit'),adjacency:one('adjacency')},null,2));
