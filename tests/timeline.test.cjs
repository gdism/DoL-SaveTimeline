const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs');
const controller=new Function(['shared/constants','shared/bytes','shared/graph-codec','backup/current','rewind/timeline-store',
    'rewind/moment-pipeline','rewind/timeline-transfer','rewind/timeline-controller'].map(n=>fs.readFileSync('src/'+n+'.js','utf8')).join('\n')+
    ';return timelineController')();
function fixture(){
    const rows=new Map(), events={}, config={history:{maxStates:5},saves:{}};
    const store={get:async(_,k)=>structuredClone(rows.get(k[1])),async write(s,r){
        if(this.fail)throw Error('quota');
        for(const i of rows.keys())if(i>=r.seq)rows.delete(i);
        rows.set(r.seq,structuredClone(r));
    }};
    const S={history:[],activeIndex:-1,get current(){return this.history[this.activeIndex]},
        get turns(){return Math.min(105,this.current.variables.n)},variables:{options:{}},prng:{seed:'seed'},
        deltaEncode:([a,b])=>[a,{...b,variables:{n:b.variables.n-a.variables.n}}],
        deltaDecode:([a,b])=>[a,{...b,variables:{n:a.variables.n+b.variables.n}}]};
    const host={TextEncoder,crypto,clone:structuredClone,SugarCube:{State:S,Config:config},idb:{baddies:['saved'],funNuke(){}},
        jQuery:()=>({on(k,f){events[k]=f;return this}})};
    const api=controller(host,store);
    function step(n){
        S.history.splice(S.activeIndex+1,Infinity,{title:'P'+n,variables:{n},pull:n});
        if(S.history.length>5)S.history.shift();
        S.activeIndex=S.history.length-1;
        api.capture();
    }
    return {api,S,host,store,step,rows,config,events};
}
test('lazy takeover, identity past turn cap, redraw, branching, mixed anchors',async()=>{
    const {api,S,host,step,rows,config}=fixture();
    assert.equal(api.status().session,null);
    api.setDepth(5);assert.equal(S.variables.options.maxStates,config.history.maxStates);
    for(let n=1;n<=115;n++){if(n===109)api.configure({anchorInterval:3});step(n);api.capture()}
    assert.equal(S.turns,105);assert.equal(api.status().pending,115);
    S.activeIndex-=3;api.capture();step(500);
    await api.flush();
    assert.equal(rows.size,116);
    assert.equal(rows.get(113).parentStepId,112);assert.equal(rows.get(1).parentStepId,null);
    assert.equal(rows.get(116).lane,1);assert.equal(rows.get(113).linkedBackupId,null);
    assert.deepEqual(host.idb.baddies,['saved']);
    const id=api.status().session.sessionId;
    for(const n of [8,107,110,113,116])assert.equal((await api.pipe.replay(id,n)).frame.variables.n,n===116?500:n);
    S.variables.ironmanmode=true;step(501);assert.equal(api.status().pending,0);
    assert.throws(()=>api.setDepth(4));assert.throws(()=>api.configure({anchorInterval:65}));
});
test('quota retains FIFO, retry and both cache limits',async()=>{
    const {api,store,step,rows}=fixture();
    store.fail=true;step(1);step(2);await assert.rejects(api.flush(),/quota/);
    assert.equal(api.status().pending,2);
    store.fail=false;api.configure({cacheFrames:1});await api.flush();
    assert.equal(rows.size,2);assert.equal(api.status().cached,1);
    api.configure({cacheBytes:1});assert.equal(api.status().cached,0);
});
test('virtual window stays bounded for long histories and covers both ends',()=>{
    const slice=new Function(fs.readFileSync('src/rewind/rewind-ui.js','utf8')+';return timelineWindow')();
    const rows=Array.from({length:10000},(_,i)=>i);
    for(let i=0;i<10000;i+=97){
        const view=slice(rows,i*142);assert.equal(view.length,44);assert(view.includes(i));
    }
});
test('damaged delta cannot contaminate next anchor or other reads',async()=>{
    const {api,rows,step}=fixture();
    for(let i=1;i<=12;i++)step(i);
    await api.flush();
    const id=api.status().session.sessionId;
    rows.get(6).gzBytes[3]^=1;
    await assert.rejects(api.pipe.replay(id,8),/校验/);
    assert.equal((await api.pipe.replay(id,10)).frame.variables.n,10);
    for(const k of Object.keys(api.params))assert.throws(()=>api.configure({[k]:0}));
});
test('enginego synchronously refills without invoking the renderer or load hooks',async()=>{
    const {api,S,step,events,host}=fixture();
    for(let i=1;i<=15;i++)step(i);
    await api.flush();
    S.activeIndex=2;S.expired=Array(10).fill('past');S.qc=1;
    S.unmarshalForSave=data=>{
        assert.equal(data.seed,'seed');assert.equal(data.idx,1);
        S.history=structuredClone(data.history);S.activeIndex=data.index;S.expired=data.expired;
    };
    const turns=S.activeIndex+S.expired.length+1;
    events[':enginego.ab2tl']({offset:-1,succeded:true});
    assert.equal(S.activeIndex,6);assert.equal(S.current.pull,13);
    assert.equal(S.activeIndex+S.expired.length+1,turns);
    assert.equal(api.status().session.activeSeq,13);
    api.cancel();
});
test('passive chain envelopes round-trip and reject corrupt payloads before insertion',async()=>{
    const {api,rows,step,host,store}=fixture();
    for(let n=1;n<=9;n++)step(n);
    await api.flush();
    const create=new Function(['shared/constants','shared/bytes','shared/graph-codec','rewind/timeline-transfer']
        .map(n=>fs.readFileSync('src/'+n+'.js','utf8')).join('\n')+';return timelineTransfer')();
    const t=create(host,store,'test',()=>{});
    const packed=await t.pack(api.status().session);
    const chain=await t.unpack(packed,true);
    assert.equal(chain.session.external,true);
    assert.notEqual(chain.session.sessionId,api.status().session.sessionId);
    assert.equal(chain.rows[8].kind,'anchor');
    assert.deepEqual(chain.rows[4].gzBytes,rows.get(5).gzBytes);
    packed[0]^=1;await assert.rejects(t.unpack(packed));
    rows.get(4).gzBytes[0]^=1;await assert.rejects(t.pack(api.status().session),/#4/);
});

test('entry clone isolates pending changes, preserves sparse properties and calls native custom hooks',async()=>{
    const {api,S,host,rows}=fixture();
    let calls=0;
    class Special { clone(){calls++;return {value:17}} }
    host.clone=x=>x.clone(true);
    const a=new Array(8);a[4]=new Special();a.named={amount:3};
    S.history=[{title:'A',variables:{a}}];S.activeIndex=0;api.capture();
    a.named.amount=9;
    await api.flush();
    const {frame}=await api.pipe.replay(api.status().session.sessionId,1);
    assert.equal(frame.variables.a.named.amount,3);
    assert.equal(frame.variables.a[4].value,17);
    assert.equal(0 in frame.variables.a,false);
    assert.equal(calls,1);
});
test('10,000-step lane mounts bounded cards and search requires explicit confirmation',async()=>{
    const [install,defaults]=new Function(['shared/constants','shared/graph-codec','shared/tutorial','rewind/rewind-ui']
        .map(n=>fs.readFileSync('src/'+n+'.js','utf8')).join('\n')+
        ';return [installTimelineUI,AB2_CONSTANTS.BUDGETS.timeline]')();
    const elements=[];
    const element=tag=>{
        const x={tag,children:[],dataset:{},style:{},clientWidth:850,scrollLeft:0,
            appendChild(child){this.children.push(child)},replaceChildren(){this.children=[]},
            setAttribute(k,v){this[k]=v}};
        x.classList={remove(){}};
        if(tag==='dialog')x.showModal=()=>{x.open=true};
        if(tag==='canvas')x.getContext=()=>x.width?new Proxy({createLinearGradient:()=>({addColorStop(){}})},{get:(obj,key)=>obj[key]||(()=>{})}):null;
        if(tag==='canvas'&&!elements.some(e=>e.id==='ab2-moment-1'))x.getContext=undefined;
        elements.push(x);return x;
    };
    const doc={head:element('head'),body:element('body'),createElement:element};
    const host={document:doc,SugarCube:{State:{variables:{}},Config:{history:{maxStates:5}}},
        localStorage:{getItem:()=>null}};
    const rows=Array.from({length:10000},(_,i)=>({seq:i+1,title:'Passage '+(i+1),cnTitle:'用于验证卡片高度和缩略逻辑的超长中文场景描述',gameDate:'2023/11/27 周一',kind:i%8?'delta':'anchor',
        badgeKind:i===5000?'protection':'',day:i,gameTime:'10:00'}));
    let jumps=0;
    const session={sessionId:'one',activeSeq:5001,headSeq:10000};
    const t={store:{list:async()=>[session],headers:async()=>rows},params:defaults,
        status:()=>({session,generation:1}),flush:async()=>{},warm(){},configure(){},log(){},
        jump:async(id,n)=>{assert.equal(n,9997);assert.equal(id,'one');jumps++}};
    install(host,t);await t.refresh();
    const id=k=>elements.find(e=>e.id==='ab2-'+k);
    const lane=elements.find(e=>e.dataset.lane==='0');
    assert.ok(lane.children.length>0&&lane.children.length<=44);
    const card=lane.children.find(c=>c.className.includes('current'));
    assert.match(card.children[0].textContent,/◉.*⚓.*🛡/);
    assert(lane.children.some(c=>c.className.includes('future')));
    elements.find(e=>e.placeholder).value='#9997';
    await id('rewind-search').onclick();
    assert.ok(lane.children.length>0&&lane.children.length<=44);
    assert.equal(id('view-small-4').checked,false);
    assert.equal(id('view-small-7').checked,true);
    assert(!id('audit-quick')&&!id('audit-json').open&&id('audit-actions').hidden);
    assert(!id('rewind-settings')&&!id('inspect'));
    for(let n=1;n<=18;n++)assert(id('rewind-advanced').children.includes(id('pref-panel-'+n)));
    assert.equal(id('rewind-advanced').children[1],id('rewind-heat'));
    assert.match(lane.children.find(c=>c.id==='ab2-moment-9997').style.border,/2dd4bf/);
    assert.equal(id('rewind-apply').disabled,true);
    await id('rewind-prepare').onclick();
    assert.equal(jumps,0);assert.equal(id('rewind-apply').disabled,false);
    await id('rewind-apply').onclick();assert.equal(jumps,1);
    session.branches=Object.fromEntries(Array.from({length:50},(_,id)=>[id,{id,firstSeq:id*200+1,headSeq:id*200+200}]));
    rows.forEach((r,i)=>Object.assign(r,{branchId:Math.floor(i/200),parentStepId:i%200===0&&i?1:i||null}));
    await t.refresh();assert(lane.children.length>0&&lane.children.length<=44);
    assert(lane.children.some(x=>x.className.includes('current')));
    assert.equal(id('inner-count').disabled,true);
    let removed=false;
    t.store.get=async()=>session;t.removeSession=async key=>{assert.equal(key,'one');removed=true};
    t.store.list=async()=>removed?[]:[session];
    const request=id('remove-session').onclick();
    await new Promise(ok=>setImmediate(ok));
    const modal=id('tree-confirm');
    assert.ok(modal&&!removed);
    modal.remove=()=>{};modal.close=value=>{modal.returnValue=value;modal.onclose()};
    await id('tree-ok').onclick();await request;
    assert.ok(removed);assert.ok(id('remove-session').disabled);
});

test('v1 missing index values remain addressable and v2 header excludes bytes',()=>{
    const header=new Function(fs.readFileSync('src/rewind/timeline-store.js','utf8')+';return stepHeader')();
    const row={sessionId:'s',seq:9,title:'Forest',mark:null,gzBytes:new Uint8Array(32)};
    assert.equal(header(row).title,'Forest');assert.equal(header(row).cnTitle,'森林');
    assert.equal(header(row).seq,9);
    assert.equal('gzBytes' in header(row),false);
    assert.equal(header({...row,display:{bookmarkNote:'树',seq:42}}).bookmarkNote,'树');
});

test('189 steps, inclusive mixed bounds, manual expansion, period gaps and 18 fields',()=>{
    const [groups,lines,defaults]=new Function(fs.readFileSync('src/rewind/rewind-ui.js','utf8')+';return [timelineGroups,timelineLines,timelineDefaults]')();
    const rows=Array.from({length:189},(_,i)=>({seq:i+1,cnLocation:'森林',day:450,capturedAt:1+i*1000}));
    assert.deepEqual(defaults.small,[1,2,3,5,6,7]);
    assert.equal(lines(rows[0],1).length,18);
    assert.equal(lines(rows[0],1)[5],'第 450 天');
    assert.equal(groups(rows,95,.74,'place').length,1);
    for(const z of [.75,1,1.18])assert.equal(groups(rows,95,z,'place').length,13);
    assert.equal(groups(rows,95,1.19,'place').length,189);
    assert.equal(groups(rows,95,.5,'place',new Set([1])).length,189);
    rows.at(-1).capturedAt+=1800001;
    assert.equal(groups(rows,95,.5,'period').length,2);
});

test('groups preserve order and expose hidden badges',()=>{
    const [groups,lines]=new Function(fs.readFileSync('src/rewind/rewind-ui.js','utf8')+';return [timelineGroups,groupLines]')();
    const rows=['A','A','B','A'].map((cnLocation,i)=>({cnLocation,seq:i+1,star:i===1}));
    const g=groups(rows,1,.4,'place');
    assert.deepEqual(g.map(x=>x.first.seq),[1,3,4]);
    assert.match(lines(g[0],1)[4],/◉.*⭐/);
});

test('full display metadata stays scalar and survives transfer with edited bookmark',async()=>{
    const {host,api,rows,step,store}=fixture();
    host.SugarCube.Story={get:()=>({description:()=> '树林'})};
    step(1);await api.flush();
    assert.equal(rows.get(1).display.cnTitle,'树林');
    store.headers=async()=>[{seq:1,cnTitle:'树林',bookmarkNote:'岔路',star:true}];
    const create=new Function(['shared/constants','shared/bytes','shared/graph-codec','rewind/timeline-transfer']
        .map(n=>fs.readFileSync('src/'+n+'.js','utf8')).join('\n')+';return timelineTransfer')();
    const t=create(host,store,'test',()=>{});
    const result=await t.unpack(await t.pack(api.status().session));
    assert.equal(result.rows[0].display.bookmarkNote,'岔路');
    assert.equal(result.rows[0].display.star,true);
});
test('upgrade backfills v1 rows directly without depending on secondary index',async()=>{
    const create=new Function(fs.readFileSync('src/rewind/timeline-store.js','utf8')+';return timelineStore')();
    const old=[{sessionId:'a',seq:1,day:1,link:null,title:'Forest',gzBytes:[9]},
        {sessionId:'a',seq:2,title:'Home',badgeKind:'snapshot'}];
    const headers=[],cursor={},q={result:{objectStoreNames:{contains:()=>true},
        createObjectStore(name){assert.equal(name,'stepHeaders');return {add:h=>headers.push(h)}},
        transaction(){const tx={objectStore:()=>({getAll:()=>{
            const get={result:headers};queueMicrotask(()=>{get.onsuccess();tx.oncomplete()});return get;
        }})};return tx}},
        transaction:{objectStore:()=>({indexNames:{contains:()=>false},openCursor:()=>cursor})}};
    const host={indexedDB:{open:(_name,v)=>{assert.equal(v,2);return q}},IDBKeyRange:{bound:()=>1}};
    const init=new Function('AB2_CONSTANTS',fs.readFileSync('src/rewind/timeline-store.js','utf8')+';return timelineStore')({STORAGE:{databases:{timeline:'test'}}});
    const pending=init(host).headers('a');
    q.onupgradeneeded();
    for(const value of old){cursor.result={value,continue(){}};cursor.onsuccess()}
    cursor.result=null;cursor.onsuccess();q.onsuccess();
    const result=await pending;
    assert.deepEqual(result.map(h=>h.seq),[1,2]);
    assert.equal(result[1].badgeKind,'snapshot');
    assert.equal(old[0].gzBytes[0],9);
});
test('inspection is passive, validates dependencies, stops on quota, corruption, concurrency and cancel',async()=>{
 const [inspect,header]=Function(['shared/constants','shared/bytes','shared/graph-codec','rewind/timeline-store','rewind/timeline-controller'].map(n=>fs.readFileSync('src/'+n+'.js','utf8')).join('\n')+';return [inspectTimeline,stepHeader]')();
 const {api,host,step,rows}=fixture();
 for(let i=1;i<=12;i++)step(i);
 await api.flush();
 const session=api.status().session,id=session.sessionId;
 let fault='',writes=0;
 const store={range:()=>0,run:async(names,mode,read)=>{
    if(mode!=='readonly'){writes++;throw Error('quota')}
    let value;read(()=>({count(){const q={result:12};queueMicrotask(()=>q.onsuccess?.());return q}}),x=>value=x);
    await Promise.resolve();return value;
 },get:async(k,key)=>{
    if(k==='sessions')return {...session};
    if(k==='attachments')return;
    const n=key[1],r=structuredClone(rows.get(n));
    if(n===4){
        if(fault==='step')return;
        if(fault==='header'&&k==='stepHeaders')return;
        if(fault==='hash')r.sha256='x';
        if(fault==='parent')r.parentStepId=6;
        if(fault==='anchor')r.anchorSeq=2;
        if(fault==='link')r.linkedBackupId='missing';
    }
    return k==='stepHeaders'?header(r):r;
 }};
 const run=opts=>inspect(host,{store,params:api.params},id,{full:true,...opts});
 const clean=await run();assert.deepEqual(clean.问题,[]);assert.equal(clean.重建,12);
 assert.equal((await run({from:6,to:7})).依赖起点,1);
 fault='header';assert.equal((await run()).可补步骤,1);
 for(fault of ['hash','step','parent','anchor','link']){
   const r=await run({copy:true,confirm:()=>true});assert.ok(r.问题[0].includes('#4'));assert.equal(r.重建,7);
 }
 fault='';assert.equal(writes,0);
 await assert.rejects(run({copy:true,confirm:()=>true}),/quota/);
 const ac=new AbortController();ac.abort();await assert.rejects(run({signal:ac.signal}),/取消/);
 const stale=await run({copy:true,confirm:()=>true,progress:()=>session.updatedAt=1});
 assert.match(stale.问题.join(),/过期/);assert.equal(writes,1);
});
test('M5 controller suppresses capture hooks during setup and releases on error',async()=>{
 const {api,S,host,step,events}=fixture();step(1);await api.flush();
 S.expired=[];S.temporary={flag:7};S.variables.money=13;S.prng.pull=42;
 const before=structuredClone([S.variables,S.temporary,S.prng,S.history,S.activeIndex,api.status().session]);
 const frames=Array.from({length:65},(_,i)=>({frame:{title:'Forest',variables:{money:i}},header:{}}));
 const prev=host.document;
 // Re-enter via a getter during sandbox setup, before the first await.
 host.document={getElementById(){
    events[':onloadsave.ab2tl']();events[':passagestart.ab2tl']();
    events[':enginego.ab2tl']({succeded:true,offset:-1});events[':passageend.ab2preview']({});
    return null;
 }};
 await assert.rejects(api.extract(frames,1,{}),/不支持隔离/);
 assert.deepEqual([S.variables,S.temporary,S.prng,S.history,S.activeIndex,api.status().session],before);
 host.document=prev;events[':onloadsave.ab2tl']();assert.equal(api.status().session,null);
});

test('M6 missing middle header and remapped compressed attachment',async()=>{
 const {host,api,rows,step,store}=fixture();
 for(let i=1;i<=3;i++)step(i);await api.flush();
 rows.get(3).linkedBackupId='old';rows.get(3).badgeKind='snapshot';
 store.headers=async()=>[{seq:1,preview:'一'},{seq:3,preview:'三',linkedBackupId:'old'}];
 let saved;
 store.run=async(_,mode,fn)=>fn(()=>({add:r=>saved=r}));
 const create=Function(['shared/constants','shared/bytes','shared/graph-codec','rewind/timeline-transfer']
    .map(n=>fs.readFileSync('src/'+n+'.js','utf8')).join('\n')+';return timelineTransfer')();
 const transfer=create(host,store,'test',()=>{}),bytes=await transfer.pack(api.status().session);
 assert.equal(await transfer.importFiles([{backupId:'old',bytes}],new Map([['old','new']])),1);
 const data=await transfer.unpack(saved.gzChainBytes);
 assert.equal(saved.backupId,'new');assert(!data.rows[1].display?.preview);
 assert.equal(data.rows[2].display.preview,'三');assert.equal(data.rows[2].linkedBackupId,'new');
 assert.equal(data.rows[2].display.linkedBackupId,'new');
});
test('M4 corrupt digest at #38 affects #39-40 only before next anchor',async()=>{
 const [inspect,header,summary]=Function(['shared/constants','shared/bytes','shared/graph-codec','rewind/timeline-store','rewind/timeline-controller']
    .map(n=>fs.readFileSync('src/'+n+'.js','utf8')).join('\n')+';return [inspectTimeline,stepHeader,auditSummary]')();
 const {api,rows,step,host}=fixture();api.configure({anchorInterval:8});
 for(let n=1;n<=65;n++)step(n);await api.flush();
 const s=api.status().session;
 rows.get(38).sha256='corrupt';
 const store={range:()=>0,run:async(names,mode,fn)=>{
     assert.equal(mode,'readonly');let result;
     fn(()=>({count(){const q={result:65};queueMicrotask(()=>q.onsuccess?.());return q}}),v=>result=v);
     await Promise.resolve();return result;
 },get:async(name,key)=>name==='sessions'?s:name==='steps'?rows.get(key[1]):header(rows.get(key[1]))};
 const r=await inspect(host,{store,params:api.params},s.sessionId,{full:true});
 assert.equal(r.重建,62);assert.equal(r.连续有效,37);
 assert.deepEqual(r.异常.map(x=>x.n),[38,39,40]);assert.match(summary(r),/#38（摘要不符）、#39～#40（受 #38 影响无法回放）/);
});

test('M2 reconstruct five overlapping saves into two isolated chains',async()=>{
 const {api,S,store}=fixture(),sessions=[],steps=new Map(),headers=[];
 S.deltaDecode=([a,d])=>[a,{...d,variables:{saveId:a.variables.saveId,timeStamp:a.variables.timeStamp+d.dt}}];
 S.deltaEncode=([a,b])=>[a,{title:b.title,pull:b.pull,dt:b.variables.timeStamp-a.variables.timeStamp}];
 store.list=async()=>sessions;
 store.get=async(_,k)=>steps.get(k.join('/'));
 store.run=async(_,mode,fn)=>fn(name=>({add:r=>{
  if(name==='sessions')sessions.push(r);
  else if(name==='stepHeaders')headers.push(r);
  else steps.set(r.sessionId+'/'+r.seq,r);
 }}));
 const src=(saveId,...ns)=>({title:saveId+ns[0],read:()=>({saves:{data:{index:ns.length-1,
  delta:S.deltaEncode(ns.map(n=>({title:'P'+n,pull:n,variables:{saveId,timeStamp:n}})))}}})});
 await api.buildHistory([src('A',20,21),src('B',1,2),src('A',1,2),src('A',2,3),src('B',2,3)]);
 assert.equal(sessions.length,2);
 for(const s of sessions){
  const ns=s.saveId==='A'?[1,2,3,20,21]:[1,2,3];
  assert.equal(s.headSeq,ns.length);
  for(const [i,n] of ns.entries()){
   const h=headers.find(r=>r.sessionId===s.sessionId&&r.seq===i+1);
   assert.ok(h.sourceSaveTitle.startsWith(s.saveId)&&h.sourceSegmentId);
   assert.equal(h.kind,[1,3,20].includes(n)?'anchor':'delta');
   assert.deepEqual((await api.pipe.replay(s.sessionId,i+1)).frame.variables,{saveId:s.saveId,timeStamp:n});
  }
 }

 const gzChainBytes=await api.pack(sessions[0]);
 const sha256=require('node:crypto').createHash('sha256').update(gzChainBytes).digest('hex');
 const get=store.get;
 store.get=async(k,id)=>k==='attachments'?{gzChainBytes,sha256}:get(k,id);
 const next={...src('A',21,22),id:'linked'};
 sessions.length=0;
 await api.buildHistory([next]);
 assert.equal(sessions[0].headSeq,6);
 assert.equal((await api.pipe.replay(sessions[0].sessionId,6)).frame.variables.timeStamp,22);
 gzChainBytes[0]^=1;
 await assert.rejects(api.buildHistory([next]),/附件校验失败/);
});

test('M5 four children at five, nested fork, ancestral refill and GC',async()=>{
 const {api,S,step,rows,events}=fixture();
 for(let i=1;i<=6;i++)step(i);
 for(let i=7;i<=9;i++){S.activeIndex--;api.capture();step(i)}
 step(10);S.activeIndex--;api.capture();step(11);
 await api.flush();
 const s=api.point();
 assert.deepEqual([6,7,8,9].map(i=>rows.get(i).parentStepId),[5,5,5,5]);
 assert.equal(rows.get(11).parentStepId,9);
 assert.equal((await api.pipe.replay(s.sessionId,11)).frame.variables.n,11);
 const gc=Function(fs.readFileSync('src/rewind/timeline-store.js','utf8')+';return branchGarbage')();
 assert.deepEqual(gc(s,[...rows.values()],2,[]),[8]);
 assert.deepEqual(gc(s,[...rows.values()].filter(x=>x.seq!==8),3,[]),[10]);
 for(let i=12;i<=15;i++)step(i);
 await api.flush();S.activeIndex=1;S.expired=[];
 S.unmarshalForSave=d=>{S.history=d.history;S.activeIndex=d.index};
 events[':enginego.ab2tl']({offset:-1,succeded:true});
 assert.deepEqual(S.history.slice(0,5).map(x=>x.pull),[3,4,5,9,11]);api.cancel();
});

test('M5 protected cross-branch jump and undo rebind actual ids',async()=>{
 const {host,S,store,rows}=fixture(),saved=new Map();
 S.unmarshalForSave=d=>{S.history=structuredClone(d.history);S.activeIndex=d.index};
 Object.assign(host.SugarCube,{Story:{domId:'t'},Save:{onLoad:{handlers:[]}},Engine:{show(){}}});
 host.AutoBackup2Backup={store:{commit:async([{body}])=>{const backupId=crypto.randomUUID();saved.set(backupId,{body});return [{backupId}]},read:async id=>saved.get(id)},game:{start:()=>false,capture:()=>structuredClone({history:S.history,index:S.activeIndex}),restore:d=>S.unmarshalForSave(d)}};
 const api=controller(host,store);
 delete host.AutoBackup2Backup;
 let persisted;store.get=async(k,key)=>k==='sessions'?(api.point()||persisted):k==='attachments'?saved.get(key):rows.get(key[1]);
 store.headers=async()=>[...rows.values()];
 store.run=async(a,b,fn)=>fn(()=>({get(key){const result=rows.get(key[1]);return {result,set onsuccess(f){queueMicrotask(f)}}},put(){},add:h=>saved.set(h.backupId,{...saved.get(h.backupId),...h})}));
 const step=n=>{S.history.splice(++S.activeIndex,Infinity,{title:'p'+n,variables:{n},pull:n});api.capture()};
 step(1);step(2);step(3);S.activeIndex--;api.capture();step(4);await api.flush();
 persisted=api.point();await api.jump(api.point().sessionId,3);
 assert.deepEqual(S.history.map(m=>m.pull),[1,2,3]);
 await api.undo();
 assert.deepEqual(S.history.map(m=>m.pull),[1,2,4]);assert.equal(api.point().activeSeq,4);
 api.cancel();
});

test('M7 five branches ten references, remap, sparse active ancestry, v1',async()=>{
 const {api,host,store,step,S,rows}=fixture();
 for(let i=1;i<=12;i++)step(i);
 for(let i=13;i<=16;i++){S.activeIndex--;api.capture();step(i)}
 await api.flush();
 const s=api.point(),links=Array.from({length:10},(_,i)=>({backupId:'b'+i,mode:'ref',sessionId:s.sessionId,tipSeq:12+i%5}));
 const get=store.get;store.get=(name,key)=>name==='attachments'?links.find(a=>a.backupId===key):get(name,key);
 store.list=async()=>[s];store.headers=async()=>[...rows.values()].map(({seq,parentStepId,branchId})=>({seq,parentStepId,branchId}));
 const saved={sessions:[],attachments:[],steps:[],stepHeaders:[]};
 store.run=async(a,b,fn)=>fn(k=>({get:()=>({set onsuccess(f){f()}}),add:r=>saved[k].push(r)}));
 const create=Function(['shared/constants','shared/bytes','shared/graph-codec','rewind/timeline-store','rewind/timeline-transfer']
 .map(n=>fs.readFileSync('src/'+n+'.js','utf8')).join('\n')+';return [timelineTransfer,graphStream]')();
 const t=create[0](host,store,'owner',()=>{}),all=[],one=[];
 await t.exportFiles(all,s,links,true);
 assert.equal(all.length,1);assert.equal(all[0].kind,'ab2-timeline-v2');
 assert.equal(await t.importFiles(all,new Map(links.map(a=>[a.backupId,'new'+a.backupId]))),1);
 assert.equal(saved.attachments.length,10);assert.equal(saved.steps.length,16);
 assert.equal(Object.keys(saved.sessions[0].branches).length,5);
 await t.exportFiles(one,s,links,true,null,'activeBranch');
 const part=await t.unpack(one[0].bytes);
 assert.deepEqual(part.rows.map(r=>r.seq),[1,2,3,4,5,6,7,8,9,10,11,16]);
 assert.equal(part.refs.length,2);
 const linear=await t.pack(s,12,null,[],true),stream=create[1];
 const raw=await stream(linear,true,1e7);
 const start=Buffer.from(raw).indexOf('ab2-timeline-v2');
 raw[start+14]=49;
 assert.equal((await t.unpack(await stream(raw,false,1e7))).rows.length,12);
 assert.ok(all[0].bytes.length<linear.length*5);
});

test('M7 full topology audit decodes each shared ancestor exactly once',async()=>{
 const [inspect,header,calls]=Function(['shared/constants','shared/bytes','shared/graph-codec','rewind/timeline-store','rewind/timeline-controller']
 .map(n=>fs.readFileSync('src/'+n+'.js','utf8')).join('\n')+
 ';const rawStream=graphStream;let decodes=0;graphStream=(a,u,l)=>{if(u)decodes++;return rawStream(a,u,l)};return [inspectTimeline,stepHeader,()=>decodes]')();
 const {api,S,rows,step,host}=fixture();
 for(let n=1;n<=9;n++)step(n);
 for(let n=10;n<=13;n++){S.activeIndex--;api.capture();step(n)}
 await api.flush();
 const s=api.point();
 const store={range:()=>0,run:async()=>[rows.size,rows.size],headers:async()=>[...rows.values()].map(header),
 get:async(name,key)=>name==='sessions'?s:name==='steps'?rows.get(key[1]):header(rows.get(key[1]))};
 const r=await inspect(host,{store,params:api.params},s.sessionId,{full:true});
 assert.deepEqual(r.问题,[]);assert.equal(r.重建,13);assert.equal(calls(),13);
 rows.get(13).anchorSeq=12;
 assert.equal((await inspect(host,{store,params:api.params},s.sessionId,{full:true})).异常[0].n,13);
});

for(const alive of [false,true,null])test('jump and continue with previous owner alive='+alive,async()=>{
 const {host,S,store,rows}=fixture();
 S.unmarshalForSave=d=>{S.history=structuredClone(d.history);S.activeIndex=d.index};
 Object.assign(host.SugarCube,{Story:{domId:'t'},Save:{onLoad:{handlers:[]}},Engine:{show(){}}});
 host.AutoBackup2Backup={game:{start:()=>true}};
 const held=new Set();
 if(alive!==null)host.navigator={locks:{async request(name,opt,cb){
  if(cb){assert.ok(opt.ifAvailable);return cb(held.has(name)?null:{name})}
  held.add(name);return opt({name});
 }}};
 const api=controller(host,store);
 const sessions=new Map(),all=new Map();
 store.write=async(s,r)=>{sessions.set(s.sessionId,structuredClone(s));all.set([s.sessionId,r.seq].join(),structuredClone(r))};
 store.get=async(k,id)=>structuredClone(k==='sessions'?sessions.get(id):all.get(id.join()));
 store.headers=async id=>[...all.values()].filter(r=>r.sessionId===id).map(({gzBytes,...h})=>h);
 store.claim=async(id,old,owner)=>{
  const s=sessions.get(id);assert.equal(s.leaseOwnerId,old);s.leaseOwnerId=owner;delete s.importedFromSaves;return s;
 };
 store.run=async(a,b,fn)=>fn(k=>({add:r=>{if(k==='sessions')sessions.set(r.sessionId,r);if(k==='steps')all.set([r.sessionId,r.seq].join(),r)}}));
 const step=async n=>{S.history.splice(++S.activeIndex,Infinity,{title:'p'+n,variables:{n},pull:n});api.capture();await api.flush()};
 await step(1);await step(2);
 const id=api.point().sessionId,original=sessions.get(id);
 original.leaseOwnerId='prior';original.importedFromSaves=true;
 if(alive)held.add('ab2-tl-owner-prior');
 api.reset();await api.jump(id,1);await step(3);
 const current=api.point();
 assert.equal(sessions.size,alive===false?1:2);
 assert.equal(current.sessionId===id,alive===false);
 assert.ok(!current.importedFromSaves);
 assert.equal(all.get([current.sessionId,3].join()).parentStepId,1);
 if(alive!==false){assert.match(current.character,/并行副本/);assert.equal(original.leaseOwnerId,'prior');assert.ok(!all.has(id+',3'))}
 else assert.ok(held.has('ab2-tl-owner-'+current.leaseOwnerId));
 store.remove=async key=>sessions.delete(key);
 await api.removeSession(current.sessionId);assert.equal(api.point(),null);assert.ok(!sessions.has(current.sessionId));
 api.cancel();
});

test('lease CAS rejects stale ownership and remove preserves a replayable attachment',async()=>{
 const {api,step,host,rows}=fixture();step(1);step(2);await api.flush();
 const source=api.point(),id=source.sessionId;
 const data={sessions:new Map([[id,source]]),steps:rows,stepHeaders:new Map(),
  attachments:new Map([['a',{backupId:'a',sessionId:id,mode:'ref',tipSeq:2}]])};
 const request=value=>({result:structuredClone(value),set onsuccess(fn){fn()}});
 const run=async(names,mode,body)=>{
  let result;
  body(k=>({get:key=>request(data[k].get(Array.isArray(key)?key[1]:key)),
   getAll:()=>request([...data[k].values()]),put:r=>data[k].set(r.backupId||r.sessionId,r),
   delete:key=>key===id?data[k].delete(key):data[k].clear()}),r=>result=r,e=>{throw e});
  return result;
 };
 host.IDBKeyRange={bound:()=>({})};
 const [make,transfer]=Function('transaction',['shared/constants','shared/bytes','shared/graph-codec','rewind/timeline-store','rewind/timeline-transfer']
  .map(n=>fs.readFileSync('src/'+n+'.js','utf8')).join('\n').replace('let opening;', 'let opening;run=transaction;')+';return [timelineStore,timelineTransfer]')(run);
 const store=make(host);
 const claimed=await store.claim(id,source.leaseOwnerId,'new');
 await assert.rejects(store.claim(id,source.leaseOwnerId,'stale'),/租约/);
 await store.remove(id,claimed);
 assert.equal(data.sessions.size,0);assert.equal(rows.size,0);
 const attachment=data.attachments.get('a');assert.equal(attachment.mode,'chain');
 assert.equal((await transfer(host,store,'test',()=>{}).unpack(attachment.gzChainBytes)).rows.length,2);
});

test('SugarCube reload binds restored history before first automatic capture',async()=>{
 const {host,S,store,rows}=fixture();
 let saved,hide,source;
 host.addEventListener=(event,fn)=>{if(event==='pagehide')hide=fn};
 host.performance={getEntriesByType:()=>[{type:'reload'}]};
 host.sessionStorage={setItem:(k,v)=>saved=v,getItem:()=>saved,removeItem:()=>{saved=null}};
 host.navigator={locks:{async request(name,opts,cb){return (cb||opts)({name})}}};
 store.get=async(k,id)=>k==='sessions'?source:rows.get(id[1]);
 store.headers=async()=>[...rows.values()];
 store.claim=async(id,old,owner)=>({...source,leaseOwnerId:owner});
 const a=controller(host,store);
 S.history=[{title:'a',pull:1,variables:{n:1}}];S.activeIndex=0;
 a.capture();await a.flush();source=a.point();
 // Native saves may include forward history which has never been captured.
 S.history.push({title:'future',variables:{n:2},pull:2});
 hide();assert.ok(saved);
 S.history=structuredClone(S.history);
 const b=controller(host,store);await b.flush();
 assert.equal(b.point().sessionId,source.sessionId);
 assert.notEqual(b.point().leaseOwnerId,source.leaseOwnerId);
 assert.equal(b.point().activeSeq,1);assert.equal(rows.size,1);
 S.activeIndex=1;b.capture();await b.flush();assert.equal(rows.get(2).parentStepId,1);
});
