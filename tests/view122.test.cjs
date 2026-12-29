const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const api=names=>Function(['timeline-store','rewind-ui'].map(n=>fs.readFileSync('src/rewind/'+n+'.js','utf8')).join('\n')+';return ['+names+']')();
test('M1 automatic aspect, drag and axis memory',()=>{
 const [prefs,size,drag]=api('timelinePreferences,birdSize,resizedBird');
 let p=prefs({birdWidth:277});
 for(const [w,h] of [[300,600],[1200,500]]){
   const [x,y]=size(p,w<h,w,h);assert(Math.abs(x/y-w/h)<1e-8);
 }
 p=drag(p,true,172,281);assert.equal(p.birdSyncAspect,false);
 for(const w of [320,322,350])assert.deepEqual(size(prefs(p),true,w,459),[172,281]);
 assert.deepEqual(size(p,false),[277,145]);
 assert.deepEqual(size(p,true),[172,281]);
});
test('M2 forest, nearby frame and migration',()=>{
 const [prefs,view,geo]=api('timelinePreferences,viewGroups,chainGeometry');
 const rows=Array.from({length:43},(_,i)=>({seq:i+23,cnLocation:'森林'}));
 const p=prefs({scope:'near'});
 assert.equal(p.scope,'all');assert.equal(prefs({scope:'open'}).scope,'open');
 assert.equal(view(rows,65,p,1,new Map()).groups[0].items.length,43);
 p.scope='near';
 const {groups,open}=view(rows,65,p,1,new Map());
 assert(open.has('60-65'));assert.equal(groups.length,2);
 assert.equal(geo(groups,p,4,false,218,155,open).frames.length,1);
 assert.equal(view(rows,65,p,1,new Map(rows.slice(-6).map(r=>[r.seq,false]))).open.size,0);
});
test('M3 advanced maintenance follows timeline and contains all sections',()=>{
 const ui=fs.readFileSync('src/rewind/rewind-ui.js','utf8');
 assert(!ui.includes('⚙ 回溯设置'));assert(!ui.includes('🔧 差分链检查与重建'));
 assert(ui.indexOf("'rewind-advanced'")>ui.indexOf("'rewind-search'"));
 assert.match(ui,/settingsPanel=advanced/);
});
test('M4 readable report, folded details and damaged dependency intervals',()=>{
 const [summary]=api('auditSummary');
 const r={已检:65,重建:65,问题:[],异常:[],锚点:9,差分:56};
 assert.match(summary(r),/校验通过/);assert.match(summary({...r,无正文:65}),/缺失正文描述 65/);
 assert.match(summary({...r,问题:['#38'],异常:[38,39,40].map(n=>({n,reason:n===38?'摘要不符':'受 #38 影响无法回放'}))}),/#38（摘要不符）、#39～#40/);
});
test('M4 hidden backup preserves original compressed bytes and missing headers',async()=>{
 const [rewrite,key]=api('rewriteChain,undoKey');
 const session={sessionId:'s',headSeq:2,activeSeq:2},step=n=>({sessionId:'s',seq:n,gzBytes:new Uint8Array([0,n,255])});
 const tables={sessions:[session],steps:[step(1),step(2)],stepHeaders:[{sessionId:'s',seq:1,star:true}]};
 const original=structuredClone(tables);
 function request(result){const q={result:structuredClone(result)};queueMicrotask(()=>q.onsuccess?.());return q}
 const store={range:id=>id,run:(_,mode,fn)=>new Promise((done,fail)=>fn(k=>({
 get:id=>request(tables[k].find(s=>s.sessionId===id)),getAll:id=>request(tables[k].filter(s=>s.sessionId===id)),
 add:s=>tables[k].push(s),delete:id=>tables[k]=tables[k].filter(s=>s.sessionId!==id),
 put:h=>tables[k][tables[k].findIndex(s=>s.sessionId===h.sessionId&&s.seq===h.seq)]=h
 }),done,fail))};
 await rewrite({},store,session,{rows:original.steps,old:original.stepHeaders,heads:[1,2].map(seq=>({sessionId:'s',seq,preview:'补齐'})),overwrite:true});
 const b=tables.sessions.find(s=>s.sessionId===key('s'));assert(b.hiddenFromList);
 await rewrite({},store,session,{undo:true,time:b.backedUpAt});assert.deepEqual(tables,original);
});
test('M5 65 isolated frames: set, random, audio, alert, hooks, throw, abort',async()=>{
 const source=fs.readFileSync('src/rewind/timeline-controller.js','utf8');
 const batch=Function(source+';return previewBatch')();
 const live={variables:{money:1},temporary:{n:5},history:[1],activeIndex:0,prng:{seed:78,pull:12},captured:4,dom:'真实正文'};
 const before=structuredClone(live),frames=Array.from({length:65},(_,i)=>({header:{},frame:{variables:{money:3},pull:i}}));
 let closed=0;
 const create=async()=>({close(){closed++},render(frame,seed){
   assert.equal(seed,78);frame.variables.money+=999;
   if(frame.pull===40)throw Error('第三方宏');
   return frame.pull%2?'你站在林间。':'你走进大厅。';
 }});
 const result=await batch(live,frames,78,{},create);
 assert.equal(result.补齐正文,64);assert.equal(result.提取失败,1);
 assert.equal(frames[0].header.previewSource,'重建补齐');assert.equal(frames[0].header.preview,'你走进大厅。');
 assert(frames.every(x=>x.frame.variables.money===3));
 const ac=new AbortController();
 await assert.rejects(batch(live,frames,78,{signal:ac.signal,progress:n=>{if(n===8)ac.abort()}},create),/取消/);
 assert.equal(closed,2);assert.deepEqual(live,before);
});

test('M5 snapshots circular models without touching getters',()=>{
 const clone=Function(fs.readFileSync('src/rewind/timeline-controller.js','utf8')+';return previewSnapshot')();
 const model={layers:{},get sideEffect(){throw Error('unexpected getter')}};
 model.layers.base={model};const copy=clone(model);
 assert.notEqual(copy,model);assert.equal(copy.layers.base.model,copy);
});
