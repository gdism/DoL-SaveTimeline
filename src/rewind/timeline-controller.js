function timelineController(host, store=timelineStore(host)) {
    const {State:S,Config} = host.SugarCube;
    const params = {...AB2_CONSTANTS.BUDGETS.timeline};
    const log = (stage,code,detail={}) => host.AutoBackup2Backup?.audit?.log?.('timeline-'+stage,code,detail);
    const pipe = momentPipeline(host,store,params,log);
    const owner = host.crypto.randomUUID();
    let session=null, refs = new WeakMap(), generation=0, lastMs=0, depth;
    const allowed = () => !!S.current && S.passage!=='Start' && !S.variables?.ironmanmode &&
        (!Config.saves.isAllowed || Config.saves.isAllowed());
    function configure(options) {
        for (const [k,v] of Object.entries(options)) {
            if (!Object.hasOwn(params,k)||!Number.isSafeInteger(v)||v<1||v>AB2_CONSTANTS.BUDGETS.timelineLimits[k])
                throw Error(k+' 超出允许范围');
        }
        Object.assign(params,options);
        pipe.trim();
    }
    function setDepth(n) {
        if (!Number.isInteger(n)||n<2||n>100||S.variables?.ironmanmode) throw Error('非铁人模式下可设 2～100 步');
        depth = n;
        Config.history.maxStates=n;
        if (S.variables?.options) S.variables.options.maxStates=n;
    }
    function add(moment,n,index) {
        const frame = {...moment,variables:host.clone(moment.variables)};
        const cut = n<=session.headSeq;
        refs.set(moment,n);
        session.headSeq=session.activeSeq=n;
        const v=frame.variables, seconds=Number(v.timeStamp)||0;
        const clock = new Date((Number(v.startDate)||0)+seconds*1000);
        const expired = Array.from(S.expired||[]);
        const row = {sessionId:session.sessionId,seq:n,parentStepId:n===1?null:n-1,lane:0,
            linkedBackupId:null,badgeKind:null,mark:'',link:'',title:frame.title,pull:frame.pull,
            expiredAdded:expired.at(-1)??null,expired,depth:index+1,capturedAt:Date.now(),
            day:Math.floor(seconds/86400)+1,gameTime:clock.toISOString().slice(11,16)};
        pipe.add({row,session,frame,cut,interval:params.anchorInterval});
    }
    function reset() { generation++; refs=new WeakMap(); session=null; }
    function capture() {
        const started = performance.now();
        if (!allowed()) { if (session) reset(); return; }
        if (depth) setDepth(depth);
        const i=S.activeIndex, current=S.current;
        if (refs.has(current)) {
            if (session.activeSeq!==refs.get(current)) generation++;
            session.activeSeq=refs.get(current);
            return;
        }
        generation++;
        const prev=refs.get(S.history[i-1]);
        if (prev) add(current,prev+1,i);
        else {
            reset();
            session={sessionId:host.crypto.randomUUID(),leaseOwnerId:owner,createdAt:Date.now(),
                seed:S.prng?.seed,saveId:current.variables.saveId,character:current.variables.saveName,
                baseSeq:1,initialExpired:[...(S.expired||[])],headSeq:0,activeSeq:0,persisted:0};
            for (let j=0;j<=i;j++) add(S.history[j],j+1,j);
        }
        lastMs=performance.now()-started;
        log('capture','queued',{seq:session.activeSeq,ms:lastMs});
    }
    function safeCapture() {
        try { capture(); } catch(e) { reset(); log('capture','failed',{message:e.message}); }
    }
    host.jQuery(host.document).on(':onloadsave.ab2tl',reset).on(':passagestart.ab2tl',safeCapture);
    safeCapture();
    return {store,pipe,params,configure,setDepth,capture,reset,flush:pipe.flush,
        status:()=>({...pipe.status(),lastMs,generation,session:session&&{...session}})};
}
