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
test('lazy takeover, identity past turn cap, redraw, truncation, mixed anchors',async()=>{
    const {api,S,host,step,rows,config}=fixture();
    assert.equal(api.status().session,null);
    api.setDepth(5);assert.equal(S.variables.options.maxStates,config.history.maxStates);
    for(let n=1;n<=115;n++){if(n===109)api.configure({anchorInterval:3});step(n);api.capture()}
    assert.equal(S.turns,105);assert.equal(api.status().pending,115);
    S.activeIndex-=3;api.capture();step(500);
    await api.flush();
    assert.equal(rows.size,113);
    assert.equal(rows.get(113).parentStepId,112);assert.equal(rows.get(1).parentStepId,null);
    assert.equal(rows.get(113).lane,0);assert.equal(rows.get(113).linkedBackupId,null);
    assert.deepEqual(host.idb.baddies,['saved']);
    const id=api.status().session.sessionId;
    for(const n of [8,107,110,113])assert.equal((await api.pipe.replay(id,n)).frame.variables.n,n===113?500:n);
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
