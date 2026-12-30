const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const ui=fs.readFileSync('src/rewind/rewind-ui.js','utf8');
const api=Function(ui+';return {timelinePreferences,stepDetails}')();
test('M1 compact defaults, custom migration, duplicate place and empty preview',()=>{
 const p=api.timelinePreferences({}),r={seq:1,cnLocation:'孤儿院',cnTitle:'孤儿院'};
 const a=api.stepDetails(r,2,null,[r],p);
 assert.equal(a[1],'');assert.equal(a[2],'📍 孤儿院');assert.equal(a[18],'');
 assert.deepEqual(api.timelinePreferences({details:[9]}).details,[9]);
 assert.match(ui,/⚙ 显示项/);assert.match(ui,/quick-detail-/);
});
test('M2 grouped tools',()=>{for(const label of ['ab2-cluster','合并成组','组外按','组内按','格一折','分隔','缩放','导航'])assert.ok(ui.includes(label))});
const {forkShape,treeGeometry}=Function(ui+';return {forkShape,treeGeometry}')();
test('M6 ports bisect each face for both axes',()=>{
 for(const k of [2,3,4,5])for(const vertical of [true,false]){
 const h=100*(1+(k-2)*.14),{vertices:v,ports}=forkShape(k,vertical?h:200,vertical?200:h,vertical);
 assert.equal(v.length,k+3);assert.equal(ports.length,k);
 assert.equal(Math.round(Math.abs(v[0][+!vertical]-v.at(-1)[+!vertical])),100);
 ports.forEach((p,i)=>assert.deepEqual(p,v[i+1].map((x,j)=>(x+v[i+2][j])/2)));
 }
});
test('M6 nested lanes, isolated hub and collapsed sibling',()=>{
 const rows=[null,1,2,2,4,4,2].map((parentStepId,i)=>({seq:i+1,parentStepId,branchId:[0,0,0,1,1,2,3][i],cnLocation:'x'}));
 for(const vertical of [true,false])for(const collapsed of [true,false]){
 const {nodes,edges}=treeGeometry(rows,{1:{firstSeq:4,collapsed}},3,api.timelinePreferences({}),1,new Map(),vertical,218,120);
 assert.equal(nodes.length,collapsed?5:7);assert.equal(edges.length,nodes.length-1);
 for(const a of nodes)for(const b of nodes)if(a!==b)assert.ok(a.x+a.w<=b.x||b.x+b.w<=a.x||a.y+a.h<=b.y||b.y+b.h<=a.y);
 assert.equal(nodes[1].fork.ports.length,3);
 }
});
test('M7 viewport bounds on 50 lanes',()=>{
 const visible=Function(ui+';return visibleTreeNodes')();
 const nodes=Array.from({length:10000},(_,i)=>({x:i%200*300,y:Math.floor(i/200)*200,w:220,h:140}));
 for(const z of [.01,.1,1,3]){
 const view=visible(nodes,z,0,0,100,60,920,460);
 assert.ok(view.length&&view.length<10000);
 assert.ok(view.every(g=>g.x*z<=1100&&g.y*z<=600));
 }
});
test('M8 native dialog palette',()=>{
 const loader=fs.readFileSync('src/adapters/loader/mods.js','utf8');
 for(const code of [ui,loader]){
 assert.doesNotMatch(code,/#142037|#75bffa|#182330|#7397b8/);
 assert.match(code,/var\(--850,#111\)/);assert.match(code,/var\(--150,#777\)/);
 }
});
