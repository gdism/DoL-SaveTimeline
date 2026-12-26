const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs');
const controller=new Function(['shared/constants','shared/bytes','shared/graph-codec','rewind/timeline-store',
    'rewind/moment-pipeline','rewind/timeline-controller'].map(n=>fs.readFileSync('src/'+n+'.js','utf8')).join('\n')+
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
