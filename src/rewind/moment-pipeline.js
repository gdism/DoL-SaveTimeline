function momentPipeline(host,store,params,log) {
    const {State} = host.SugarCube, idb = host.idb;
    const tools = createByteTools(host);
    const queue = [], cache = new Map();
    let size = 0, working, failure, previous;
    const key = (id,n) => id+'/'+n;
    function trim() {
        while (cache.size > params.cacheFrames || size > params.cacheBytes) {
            const first = cache.keys().next().value;
            size -= cache.get(first).cost;
            cache.delete(first);
        }
    }
    function keep(item) {
        const k = key(item.row.sessionId,item.row.seq);
        size -= cache.get(k)?.cost || 0;
        cache.delete(k);
        cache.set(k,item);
        size += item.cost;
        trim();
    }
    async function read(id,n,budget) {
        const row = await store.get('steps',[id,n]);
        if (!row) throw Error('缺少回溯步 #'+n);
        if (budget) {
            budget.maxBytes += row.gzBytes.length;
            budget.maxReads++;
            budget.maxMs = Date.now()-budget.start;
            for (const k of ['maxBytes','maxReads','maxMs'])
                if (budget[k]>params[k]) throw budgetError(k,budget[k],params[k],'TIMELINE_LIMIT');
        }
        if (await tools.sha256(row.gzBytes)!==row.sha256) throw Error('回溯步校验失败 #'+n);
        return row;
    }
    async function replay(id,n,budget={start:Date.now(),maxBytes:0,maxReads:0},cancel=()=>false) {
        const rows = [await read(id,n,budget)];
        const anchor = rows[0].anchorSeq;
        if (!Number.isInteger(anchor)||anchor<1||anchor>n) throw Error('锚点越界');
        while(rows.at(-1).seq!==anchor){
            const child=rows.at(-1),i=child.parentStepId;
            if(!Number.isInteger(i)||i<anchor||i>=child.seq||rows.length>=64)throw Error('父链异常');
            if (cancel()) throw Error('预热已取消');
            rows.push(await read(id,i,budget));
        }
        let item;
        for (const row of rows.reverse()) {
            if (cancel()) throw Error('预热已取消');
            if (row.anchorSeq!==anchor || row.kind!==(item?'delta':'anchor')) throw Error('差分链断开');
            const bytes = await graphStream(row.gzBytes,true,params.maxBytes);
            const data = reconstructOwnIDBGraph(passiveJSON(new TextDecoder().decode(bytes)));
            const frame = item ? State.deltaDecode([item.frame,data])[1] : data;
            if (frame.title!==row.title || !frame.variables) throw Error('帧结构异常 #'+row.seq);
            item = {row,frame,cost:item ? item.cost+bytes.length : bytes.length};
            if (!cancel()) keep(item);
        }
        return item;
    }
    function nuke(frame) {
        const saved = idb.baddies.splice(0);
        try {
            idb.funNuke(frame.variables,'',false);
            if (idb.baddies.length) frame.baddies = idb.baddies.splice(0);
        } finally { idb.baddies.splice(0,idb.baddies.length,...saved); }
    }
    async function persist(job) {
        const {session,row,interval} = job;
        let frame=job.frame;
        const {sessionId:id,seq:n} = row;
        if (!job.nuked) { nuke(frame);
            // Native IDB strips user-defined prototypes before graph transport.
            job.frame = frame = structuredClone(frame);
            job.nuked=true; }
        let base = previous;
        if (n>1 && (base?.row.sessionId!==id || base.row.seq!==row.parentStepId))
            base = cache.get(key(id,row.parentStepId)) || await replay(id,row.parentStepId);
        const distance=base?(base.row.anchorDistance??base.row.seq-base.row.anchorSeq)+1:0;
        const anchor = job.forceAnchor || n===1 || distance>=interval;
        row.anchorDistance=anchor?0:distance;
        row.kind = anchor?'anchor':'delta';
        row.anchorSeq = anchor?n:base.row.anchorSeq;
        const data = anchor ? frame : State.deltaEncode([base.frame,frame])[1];
        const bytes = tools.bytes(wireJSON(encodeIDBRecordGraph(data)));
        row.gzBytes = await graphStream(bytes,false,AB2_CONSTANTS.BUDGETS.medium.maxEntryBytes);
        row.payloadBytes = row.gzBytes.length;
        row.sha256 = await tools.sha256(row.gzBytes);
        await store.write(session,row);
        if ((await read(id,n)).sha256!==row.sha256) throw Error('写后校验不一致');
        previous = {row,frame,cost:bytes.length+(anchor?0:base.cost)};
        keep(previous);
        session.persisted = n;if(job.live)job.live.persisted=n;
        log('write','verified',{seq:n,bytes:row.payloadBytes});
    }
    function drain() {
        return working ??= (async()=>{
            failure = null;
            while (queue.length) {
                await new Promise(ok=>setTimeout(ok,0));
                try { await persist(queue[0]); queue.shift(); }
                catch(e) { failure=e; log('write','failed',{message:e.message,seq:queue[0].row.seq}); break; }
            }
        })().finally(()=>working=null);
    }
    return {replay,trim,clear(){cache.clear();previous=null;size=0},
        peek(id,n){const item=cache.get(key(id,n));if(item)keep(item);return item},
        add(job) { queue.push(job); if (!failure) drain(); },
        async flush() { await drain(); if (failure) throw failure; },
        status:()=>({pending:queue.length,error:failure?.message,cached:cache.size,bytes:size})};
}
