function timelineController(host, store=timelineStore(host)) {
    const {State:S,Config} = host.SugarCube;
    const params = {...AB2_CONSTANTS.BUDGETS.timeline};
    const standalone=!host.AutoBackup2Backup && typeof createAudit==='function' ? createAudit(host,()=>true):null;
    const log = (stage,code,detail={}) => {
        const name='timeline-'+stage;
        if(standalone)standalone.log(name,code,undefined,detail);
        else host.AutoBackup2Backup?.audit?.log(name,code,detail);
    };
    const pipe = momentPipeline(host,store,params,log);
    const owner = host.crypto.randomUUID();
    const lockName=id=>'ab2-tl-owner-'+id;
    // The document owns this lock until the browser tears down its execution context.
    const ready=new Promise(resolve=>{
        try {
            const locks=host.navigator?.locks;
            if(!locks)return resolve(null);
            locks.request(lockName(owner),lock=>{
                resolve(lock?locks:null);
                if(lock)return new Promise(()=>{});
            }).catch(()=>resolve(null));
        } catch {resolve(null)}
    });
    async function available(id){
        if(id===owner)return true;
        const locks=await ready;
        if(!locks)return null;
        try{return await locks.request(lockName(id),{ifAvailable:true},lock=>Boolean(lock))}
        catch{return null}
    }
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
    // SugarCube history is already a detached entry frame. Match its enumerable
    // key clone for ordinary records, including array holes and named properties.
    // Custom classes, DOM objects and clone hooks retain the engine's semantics.
    function copyEntry(value) {
        if (value===null || typeof value!=='object') return value;
        const proto=Object.getPrototypeOf(value);
        if ((proto!==Object.prototype && proto!==Array.prototype) ||
            typeof value.clone==='function' || (value.nodeType && typeof value.cloneNode==='function'))
            return host.clone(value);
        const copy=Array.isArray(value)?new Array(value.length):{};
        for (const k of Object.keys(value)) {
            const child=copyEntry(value[k]);
            if (k==='__proto__') Object.defineProperty(copy,k,{value:child,enumerable:true,writable:true,configurable:true});
            else copy[k]=child;
        }
        return copy;
    }
    let previewTicket;
    let topology=new Map();
    const parent=n=>topology.get(n)?.parentStepId;
    function cursor(n){
        session.activeSeq=n;session.activeBranchId=topology.get(n)?.branchId??0;
    }
    async function loadTree(s){
        const rows=await store.headers(s.sessionId);
        return new Map(rows.map(r=>[r.seq,treeHeader(r)]));
    }
    function add(moment,prev,index) {
        const frame = {...moment,variables:copyEntry(moment.variables)};
        timelineTree(session);
        const n=++session.nextSeq,base=topology.get(prev);
        let branchId=base?.branchId??0,b=session.branches[branchId];
        if(prev&&b.headSeq!==prev){
            const id=++session.nextBranchId;
            b=session.branches[id]={id,name:'分支 #'+(id+1),parentBranchId:branchId,forkFromSeq:prev,
                firstSeq:n,createdAt:Date.now(),pinned:false,collapsed:false};
            branchId=id;
        }
        b.headSeq=session.headSeq=n;session.nodeCount++;
        refs.set(moment,n);
        const v=frame.variables, seconds=Number(v.timeStamp)||0;
        const clock = new Date(((Number(v.startDate)||62135596800)-62135596800+seconds)*1000);
        const expired = Array.from(S.expired||[]);
        const row = {sessionId:session.sessionId,seq:n,parentStepId:prev||null,lane:branchId,branchId,
            linkedBackupId:null,badgeKind:null,mark:'',link:'',title:frame.title,pull:frame.pull,
            expiredAdded:expired.at(-1)??null,expired,depth:(base?.depth??0)+1,nativeDepth:index+1,capturedAt:Date.now(),
            day:Math.floor(seconds/86400)+1,gameTime:clock.toISOString().slice(11,16)};
        row.display=timelineMetadata(host,frame,clock,n===1 && S.history.length>1);
        if(index===S.activeIndex)previewTicket={row,moment,generation};
        topology.set(n,treeHeader(row));cursor(n);
        pipe.add({row,session:structuredClone(session),live:session,frame,interval:params.anchorInterval});
    }
    let extractingPreview=false;
    async function extract(frames,seed,options){
        if(extractingPreview||restoring||busy)throw Error('请等待当前操作结束');
        extractingPreview=true;
        try{
            // Canvas models can contain cycles and uncloneable host objects.
            const snapshot={variables:previewSnapshot(S.variables),temporary:previewSnapshot(S.temporary),
                history:S.history,index:S.activeIndex,expired:[...S.expired],seed:S.prng?.seed,pull:S.prng?.pull};
            const result=await previewBatch(host,frames,seed,options);
            if(S.history!==snapshot.history||S.activeIndex!==snapshot.index||S.prng?.pull!==snapshot.pull||
                S.prng?.seed!==snapshot.seed)throw Error('活动局已变化，停止修复');
            return result;
        }finally{extractingPreview=false}
    }
    function reset() { if(restoring||extractingPreview)return; hot.clear(); generation++; refs=new WeakMap();topology.clear();session=null; }
    function capture() {
        const started = performance.now();
        if (!allowed()) {
            if (session) {log('capture','paused',{message:'标题页、禁存或铁人模式'});reset()}
            return;
        }
        if (depth) setDepth(depth);
        const i=S.activeIndex, current=S.current;
        if (refs.has(current)) {
            if (session.activeSeq!==refs.get(current)) {
                generation++;
                log('cursor','move',{count:refs.get(current)});
            }
            cursor(refs.get(current));
            return;
        }
        generation++;
        const prev=refs.get(S.history[i-1]);
        if (prev) {hot.clear();add(current,prev,i);}
        else {
            reset();
            session={sessionId:host.crypto.randomUUID(),leaseOwnerId:owner,createdAt:Date.now(),
                seed:S.prng?.seed,saveId:current.variables.saveId,character:current.variables.saveName,
                baseSeq:1,initialExpired:[...(S.expired||[])],headSeq:0,activeSeq:0,persisted:0};
            for (let j=0;j<=i;j++) add(S.history[j],j,j);
        }
        lastMs=performance.now()-started;
        log('capture','queued',{count:session.activeSeq,durationMs:lastMs});
    }
    const game = host.AutoBackup2Backup?.game || createCurrent(host);
    const backup = host.AutoBackup2Backup;
    let busy=false, last, heat=0, hot=new Map(), restoring=false;
    function revive(item) {
        const f=structuredClone(item.frame);
        if (f.baddies) {
            host.idb.ekuNnuf(f.variables,[...f.baddies]);
            delete f.baddies;
        }
        return f;
    }
    function register(ids) {
        refs=new WeakMap();
        S.history.forEach((m,i)=>{if(ids[i])refs.set(m,ids[i])});
        cursor(ids[S.activeIndex]);
        generation++;
        hot.clear();
    }
    const budget=()=>({start:Date.now(),maxBytes:0,maxReads:0});
    const earliest=()=>refs.get(S.history[0]);
    async function preheat(immediate=false) {
        const id=session?.sessionId, first=earliest(), gen=generation, token=++heat;
        if (!allowed()||!id||!(first>1)) return;
        const canceled=()=>gen!==generation||token!==heat;
        const limits=budget();
        log('preheat','start');
        if (!immediate) await new Promise(ok=>setTimeout(ok,params.delayMs));
        while (!canceled()&&!immediate&&(busy||host.navigator?.scheduling?.isInputPending?.()))
            await new Promise(ok=>setTimeout(ok,params.blockedPollMs));
        if(canceled()) return;
        await pipe.flush();
        const prepared=new Map();
        for (let n=parent(first),i=0;n&&i<params.refillBatch;n=parent(n),i++) {
            if(canceled()) return;
            const item=pipe.peek(id,n)||await pipe.replay(id,n,limits,canceled);
            if(canceled())return;
            prepared.set(n,item);
        }
        hot=prepared;
        log('preheat','done',{count:hot.size});
    }
    function warm() { preheat().catch(e=>log('preheat','stopped',{message:e.message})); }
    function refill() {
        const first=earliest(), id=session?.sessionId;
        if (!id||!allowed()||!(first>1)) return false;
        const extra=[];
        for(let n=parent(first),i=0;n&&i<params.refillBatch;n=parent(n),i++){
            const x=hot.get(n)||pipe.peek(id,n);
            if (!x || x.row.sessionId!==id) break;
            extra.push(x);
        }
        if (!extra.length) return false;
        extra.reverse();
        const history=extra.map(revive).concat(S.history);
        const index=S.activeIndex+extra.length;
        // Retain immediate forward navigation, with a bounded native window.
        history.length=Math.min(history.length,Math.max(Config.history.maxStates,index+2));
        const expired=[...S.expired].slice(0,Math.max(0,S.expired.length-extra.length));
        const before=S.current;
        const item=pipe.peek(id,refs.get(before));
        const exact=item?.row.expired;
        if (exact && exact.length>=extra.length && S.expired.length===100 && S.activeIndex+1===(item.row.nativeDepth??item.row.depth))
            expired.splice(0,expired.length,...exact.slice(0,-extra.length));
        const ids=extra.map(x=>x.row.seq).concat(S.history.map(m=>refs.get(m)));
        S.unmarshalForSave({history,index,expired,seed:session.seed,idx:S.qc});
        register(ids);
        log('refill','done',{count:extra.length});
        warm();
        return true;
    }
    function boundary() {
        const button=host.document?.getElementById?.('history-backward');
        if (button && allowed() && S.activeIndex===0 && earliest()>1) button.disabled=false;
    }
    host.jQuery(host.document).on(':enginego.ab2tl',e=>{
        if (extractingPreview||!e.succeded||e.offset>=0||!allowed()||busy) return;
        try {
            if(S.activeIndex<=params.lowWatermark) {
                if(!refill()) queueMicrotask(warm);
            }
        } catch(err){ log('refill','failed',{message:err.message}); }
    }).on(':historyupdate.ab2tl :passageend.ab2tl',()=>{if(!extractingPreview)queueMicrotask(boundary)});
    host.document?.addEventListener('click',async e=>{
        if(!e.target.closest?.('#history-backward')||S.activeIndex!==0||!(earliest()>1)||!allowed())return;
        e.preventDefault(); e.stopImmediatePropagation();
        if(busy)return;
        const gen=generation;
        busy=true;
        try {
            await preheat(true);
            if(gen===generation && refill()) host.SugarCube.Engine.backward();
        } catch(err){ log('boundary','failed',{message:err.message}); }
        finally { busy=false; boundary(); }
    },true);
    const transfer=timelineTransfer(host,store,owner,log);
    async function buildHistory(sources,options={}){
        if(!sources.length)throw Error('请先勾选存档');
        const groups=new Map(),tools=createByteTools(host);
        const check=()=>options.signal?.throwIfAborted();
        for(const [i,source] of sources.entries()){
            check();options.progress?.(i,sources.length,'读取存档');
            const body=await source.read();
            const decoded=body.saves?null:passiveJSON(decodeNativeBase64(body.text||new TextDecoder().decode(body.bytes),params.maxBytes));
            const state=body.saves?.data||decoded.state;
            const history=state.delta?S.deltaDecode(state.delta):state.history;
            if(!history?.[state.index])throw Error(source.title+' 历史索引无效');
            const v=history[state.index].variables;
            const key=v.saveId!=null&&v.saveId!==''?'id:'+v.saveId:
                v.startDate&&(v.saveName||v.player?.name)?wireJSON([v.saveName||v.player.name,v.startDate]):null;
            if(!key)throw Error(source.title+' 缺少开局标识');
            if(!groups.has(key))groups.set(key,[]);
            const date=Number(body.details?.data?.date||decoded?.date||source.date)||0;
            const segment={date,seed:state.seed,frames:[],title:source.title,external:!!source.external};
            const a=source.id&&await store.get('attachments',source.id);
            if(a?.mode==='ref'){
                const items=[];
                for(let n=a.tipSeq;n;){
                    check();
                    const item=await pipe.replay(a.sessionId,n);
                    items.push({frame:item.frame,expired:item.row.expired});n=item.row.parentStepId;
                }
                segment.frames.push(...items.reverse());
            }else if(a?.gzChainBytes){
                if(await tools.sha256(a.gzChainBytes)!==a.sha256)throw Error('附件校验失败');
                const chain=await transfer.unpack(a.gzChainBytes);
                segment.external ||= chain.session.external;
                const reader=momentPipeline(host,{get:(_,k)=>chain.rows[k[1]-1]},params,log);
                for(const row of chain.rows){
                    check();
                    segment.frames.push({frame:(await reader.replay(row.sessionId,row.seq)).frame,expired:row.expired});
                }
            }
            for(const frame of history.slice(0,state.index+1))segment.frames.push({frame,expired:state.expired||[]});
            groups.get(key).push(segment);
        }
        const existing=await store.list(),results=[];
        for(const [key,segments] of groups){
            const old=existing.find(s=>s.importedFromSaves&&s.importKey===key);
            if(old&&!await options.confirm?.('刷新 '+old.character+' 的导入链？将用本次选择替换旧步骤和标记。'))continue;
            const sessionId=old?.sessionId||host.crypto.randomUUID(),rows=[],seen=new Set();
            const staged={get:(_,k)=>rows[k[1]-1],write:(_,r)=>rows.push(r)};
            const writer=momentPipeline(host,staged,params,log);
            const order=s=>{
                const v=s.frames.at(-1).frame.variables;
                return [+v.timeStamp||0,+v.turns||s.frames.at(-1).expired.length+s.frames.length,s.date];
            };
            segments.sort((a,b)=>{const x=order(a),y=order(b);return x[0]-y[0]||x[1]-y[1]||x[2]-y[2]});
            const v=segments[0].frames.at(-1).frame.variables;
            const session={sessionId,leaseOwnerId:owner,createdAt:Date.now(),importKey:key,saveId:v.saveId,
                seed:segments[0].seed,character:'导入 · '+(v.saveName||key),baseSeq:1,initialExpired:segments[0].frames[0].expired,
                importedFromSave:true,importedFromSaves:true,external:segments.some(s=>s.external),sourceSaveCount:segments.length};
            for(const [i,seg] of segments.entries()){
                let depth=0;
                const batch=[];
                for(const {frame,expired} of seg.frames){
                    check();
                    const vars=frame.variables;
                    if(vars.saveId!=null&&vars.saveId!==''&&'id:'+vars.saveId!==key)throw Error('存档内开局标识冲突');
                    const hash=await tools.sha256(tools.bytes(wireJSON(encodeIDBRecordGraph([frame.title,vars.timeStamp,frame.pull,vars]))));
                    if(seen.has(hash))continue;
                    seen.add(hash);
                    const seq=seen.size,seconds=Number(vars.timeStamp)||0;
                    const clock=new Date(((Number(vars.startDate)||62135596800)-62135596800+seconds)*1000);
                    const display={...timelineMetadata(host,frame,clock,true,true),importedFromSave:true,
                        sourceSegmentId:String(i+1),sourceSaveTitle:seg.title};
                    const row={sessionId,seq,parentStepId:seq-1||null,lane:0,title:frame.title,pull:frame.pull,expired,
                        depth:++depth,capturedAt:seg.date,sourceSeed:seg.seed,display,day:Math.floor(seconds/86400)+1,gameTime:clock.toISOString().slice(11,16)};
                    batch.push({frame,header:display});
                    writer.add({session,row,frame,nuked:true,forceAnchor:depth===1,interval:params.anchorInterval});
                }
                await writer.flush();
                options.progress?.(i+1,segments.length,'生成差分链');
                if(options.preview&&batch.length)await extract(batch,seg.seed,options);
            }
            check();
            session.headSeq=session.activeSeq=session.persisted=rows.length;
            session.updatedAt=Date.now();
            if(!old)await transfer.insert({session,rows});
            else await store.run(['sessions','steps','stepHeaders'],'readwrite',(table,done,fail)=>{
                const q=table('sessions').get(sessionId);
                q.onsuccess=()=>{
                    if(q.result?.updatedAt!==old.updatedAt)return fail(Error('原链已变化'));
                    table('sessions').put(session);
                    for(const name of ['steps','stepHeaders'])table(name).delete(store.range(sessionId));
                    for(const row of rows){
                        const {display,...body}=row;
                        table('steps').add(body);table('stepHeaders').add(stepHeader(row));
                    }
                };
            });
            results.push(session);
        }
        return results;
    }
    const point=()=>session&&structuredClone(session);
    async function bind(header,s=point()) {
        if(header.protection)last=header;
        if(!s||!backup)return;
        try {
            await pipe.flush();
            await transfer.attach(s,header);
        } catch(e){log('attachment','skipped',{message:e.message})}
    }
    async function resume(header) {
        const current=S.current;
        try {
            const source=await transfer.linked(header.backupId);
            if(!source||current!==S.current||!allowed())return;
            const tree=await loadTree(source),ids=[];
            for(let n=source.activeSeq;n&&ids.length<=S.activeIndex;n=tree.get(n)?.parentStepId)ids.unshift(n);
            if(ids.length!==S.activeIndex+1)return;
            const row=await store.get('steps',[source.sessionId,source.activeSeq]);
            if(row.title!==S.current.title||current!==S.current)return;
            session=timelineTree(source);topology=tree;
            register(ids);
            warm();
        } catch(e){log('attachment','detached',{message:e.message})}
    }
    async function exportFiles(extras,headers,includeSessions,signal,scope) {
        const active=point(), gen=generation, start=extras.length;
        try {
            await pipe.flush();
            const info=await transfer.exportFiles(extras,active,headers,includeSessions,signal,scope);
            if(gen!==generation)throw Error('打包时进度已变化');
            return info;
        } catch(e){
            extras.splice(start);
            signal?.throwIfAborted();
            log('export','chain-failed',{message:e.message});
            throw e;
        }
    }
    async function protect() {
        if(game.start())return;
        const body=game.capture();
        const header={title:'恢复前 · '+S.passage,library:'implicit',protection:true};
        if(backup) {
            const here=point();
            [last]=await backup.store.commit([{header,body}]);
            await bind(last,here);
        } else {
            const backupId=host.crypto.randomUUID();
            await store.run(['attachments'],'readwrite',table=>table('attachments').add({backupId,body,...(session?{sessionId:session.sessionId,tipSeq:session.activeSeq,mode:'ref'}:{})}));
            if(!(await store.get('attachments',backupId))?.body)throw Error('保护档校验失败');
            last={backupId};
        }
        log('protection','verified');
    }
    async function guarded(action) {
        if (extractingPreview||busy||S.variables?.ironmanmode||(!game.start()&&!allowed())) throw Error('当前状态无法恢复');
        busy=true;
        log('restore','start');
        const current=S.current, gen=generation;
        const check=()=>{
            if(current!==S.current||gen!==generation||S.variables?.ironmanmode||(!game.start()&&!allowed()))
                throw Error('游戏状态已变化，请重新选择');
        };
        try {
            await pipe.flush();
            await action(check);
            log('restore','done');
        } catch(e){log('restore','failed',{message:e.message});throw e}
        finally{busy=false}
    }
    async function jump(id,n) {
        await reconnecting?.promise;
        return guarded(async check=>{
            let target=await store.get('sessions',id);
            if (!target||!Number.isInteger(n)||n<1||n>target.headSeq)throw Error('目标步不可用');
            if(target.importedFromSaves||target.leaseOwnerId!==owner) {
                if(await available(target.leaseOwnerId)){
                    target=await store.claim(id,target.leaseOwnerId,owner);
                }else{
                    const copy=await transfer.unpack(await transfer.pack(target));
                    delete copy.session.importedFromSaves;
                    delete copy.session.importKey;
                    copy.session.character='并行副本 · '+(target.character||'进度').replace(/^并行副本 · /,'');
                    target=await transfer.insert(copy);
                    id=target.sessionId;
                }
            }
            const limits=budget(), items=[];
            const row=await store.get('steps',[id,n]);
            if(!row)throw Error('目标已删除');
            const tree=await loadTree(target);
            for(let i=n;i&&items.length<Config.history.maxStates;i=tree.get(i)?.parentStepId){
                const item=pipe.peek(id,i)||await pipe.replay(id,i,limits);
                items.unshift(item);
            }
            log('replay','verified',{count:items.length,bytes:limits.maxBytes,durationMs:Date.now()-limits.start});
            check();
            await protect();
            check();
            const data={history:items.map(revive),index:items.length-1,expired:row.expired.slice(),seed:row.sourceSeed??target.seed,idx:S.qc};
            const full={id:host.SugarCube.Story.domId,state:data,title:row.title,date:row.capturedAt};
            restoring=true;
            try {
                host.SugarCube.Save.onLoad.handlers.forEach(fn=>fn(full));
                S.unmarshalForSave(data);
                session={...target,activeSeq:n,persisted:target.headSeq};
                topology=tree;timelineTree(session);register(items.map(x=>x.row.seq));
                host.SugarCube.Engine.show();
            } finally { restoring=false; }
            warm();
        });
    }
    async function undo() {
        const target=last||backup?.service.protect.last;
        if(!target)throw Error('当前没有可撤回的恢复');
        log('undo','start');
        return guarded(async check=>{
            const record=backup?await backup.store.read(target.backupId):await store.get('attachments',target.backupId);
            if(!record?.body)throw Error('找不到保护档');
            check(); await protect(); check();
            restoring=true;
            try{
                game.restore(record.body);
                session=null;refs=new WeakMap();topology=new Map();hot.clear();generation++;
                await resume(target);
            }finally{restoring=false}
            if(!session)capture();
        });
    }
    // SugarCube restores its own history on reload before the player clicks jump.
    // Keep only this tab's cursor and frame identities, never game variables.
    const reloadKey='ab2-tl-reload';
    let reload, reconnecting;
    try{
        const storage=host.sessionStorage;
        if(storage){
            const saved=storage.getItem(reloadKey);
            storage.removeItem(reloadKey);
            if(saved&&host.performance?.getEntriesByType('navigation')[0]?.type==='reload')
                reload=passiveJSON(saved);
            host.addEventListener('pagehide',()=>{
                try{
                    storage.removeItem(reloadKey);
                    if(!session||!allowed()||busy||pipe.status().pending)return;
                    storage.setItem(reloadKey,wireJSON({
                        id:session.sessionId,owner,head:session.headSeq,index:S.activeIndex,
                        frames:S.history.slice(0,S.activeIndex+1).map(m=>[refs.get(m),m.title,m.pull??null])
                    }));
                }catch{/* Storage disabled: normal capture stays available. */}
            });
        }
    }catch{reload=null}
    async function reconnect(saved,current,gen){
        try{
            const source=await store.get('sessions',saved.id);
            if(!source||source.leaseOwnerId!==saved.owner||source.headSeq!==saved.head||
                source.saveId!==current.variables.saveId||!await available(saved.owner))return;
            const tree=await loadTree(source),ids=saved.frames.map(f=>f[0]);
            if(ids.some((n,i)=>!tree.has(n)||i>0&&tree.get(n).parentStepId!==ids[i-1]))return;
            if(gen!==generation||current!==S.current||!allowed())return;
            const claimed=await store.claim(saved.id,saved.owner,owner);
            if(gen!==generation||current!==S.current||!allowed())return;
            session=timelineTree({...claimed,persisted:claimed.headSeq});topology=tree;
            register(ids);warm();
        }catch(e){log('reload','detached',{message:e.message})}
        finally{
            reconnecting=null;
            if(!session&&gen===generation&&current===S.current&&allowed())safeCapture();
        }
    }
    function safeCapture() {
        if(extractingPreview||restoring)return;
        previewTicket=null;
        if(reconnecting?.current===S.current&&reconnecting)return;
        if(reload&&allowed()){
            const saved=reload;reload=null;
            if(saved.index===S.activeIndex&&Array.isArray(saved.frames)&&saved.frames.length===S.activeIndex+1&&
                S.history.slice(0,S.activeIndex+1).every((m,i)=>saved.frames[i]?.[1]===m.title&&saved.frames[i]?.[2]===(m.pull??null))){
                reconnecting={current:S.current,promise:reconnect(saved,S.current,generation)};
                return;
            }
        }
        try { capture(); } catch(e) { reset(); log('capture','failed',{message:e.message}); }
    }
    host.jQuery(host.document).on(':onloadsave.ab2tl',reset).on(':passagestart.ab2tl',safeCapture);
    safeCapture();
    host.jQuery(host.document).on(':passageend.ab2preview',event=>{
        if(extractingPreview||restoring)return;
        const ticket=previewTicket;previewTicket=null;
        if(!ticket||ticket.generation!==generation||ticket.moment!==S.current)return;
        try{
            const {row}=ticket;
            if(row.sessionId!==session?.sessionId||row.seq!==session.activeSeq||row.title!==S.passage||
               event.passage?.title&&event.passage.title!==row.title)return;
            const cfg=host.AutoBackup2Backup?.settings?.()?.timelineView||
                passiveJSON(host.localStorage.getItem(AB2_CONSTANTS.STORAGE.localKeys.settings)||'{}').timelineView;
            if(cfg?.previewEnabled===false)return;
            const passage=host.document.querySelector('#passages .passage:not(.passage-out):last-child');
            if(!passage||passage.dataset.passage&&passage.dataset.passage!==row.title)return;
            const preview=passageSentence(passage,host,240);
            if(preview)Object.assign(row.display,{preview,previewSource:'当时正文'});
        }catch{log('preview','unavailable')}
    });
    async function removeSession(id,expected){
        if(busy||extractingPreview)throw Error('操作中');
        busy=true;
        try{
            await pipe.flush();
            const source=expected||await store.get('sessions',id);
            if(!source||source.sessionId!==id)throw Error('会话已变化');
            if(await available(source.leaseOwnerId)===false)throw Error('另一个标签页正在使用此时间链，请先关闭该页');
            await store.remove(id,source);
            if(session?.sessionId===id){heat++;reset();pipe.clear()}
        }finally{busy=false}
    }
    async function manage(id,key,patch){
        if(busy)throw Error('操作中');
        busy=true;
        try{
            await pipe.flush();
            const live=id===session?.sessionId;
            const updated=await store.manage(id,key,patch,live?session.activeSeq:null);
            if(live){
                session=updated;topology=await loadTree(session);
                if(patch.remove){heat++;hot.clear();pipe.clear();generation++}
            }
            return updated;
        }finally{busy=false}
    }
    async function usage(scope='all'){
        const list=scope==='activeBranch'?(session?[point()]:[]):await store.list();
        let branches=0,count=0,bytes=0;
        for(const s of list){
            const rows=await store.headers(s.sessionId),map=new Map(rows.map(h=>[h.seq,h]));
            const single=scope==='activeBranch';
            branches+=single?1:Object.keys(s.branches||{0:{}}).length;
            if(single){
                let n=session?.sessionId===s.sessionId?session.activeSeq:s.activeSeq;
                while(n&&map.has(n)){
                    const r=map.get(n);bytes+=r.payloadBytes||0;count++;map.delete(n);n=r.parentStepId??n-1;
                }
            }else for(const r of rows){bytes+=r.payloadBytes||0;count++}
        }
        return list.length+' 个会话 · '+branches+' 条分支 · '+count+' 个节点 · '+(bytes/1048576).toFixed(2)+' MB（压缩）';
    }
    return {removeSession,usage,manage,buildHistory,extract,pack:transfer.pack,standalone,bind,resume,point,exportFiles,importFiles:transfer.importFiles,jump,undo,preheat,warm,cancel:()=>{heat++;hot.clear()},log,store,pipe,params,configure,setDepth,capture,reset,flush:async()=>{await reconnecting?.promise;await pipe.flush()},
        status:()=>({...pipe.status(),lastMs,generation,session:session&&{...session}})};
}

function timelineMetadata(host,frame,date,inherited,passive=false){
    const v=frame.variables;
    let cnTitle=frame.title,scene;
    try{
        scene=(host.SugarCube.Story||host.Story)?.get(frame.title);
        const name=passive?null:scene?.description?.();
        if(typeof name==='string'&&name.trim())cnTitle=name.trim();
    }catch{}
    const text=x=>typeof x==='string'||Number.isFinite(x)?String(x):'';
    const place=timelineScenePlace(scene,text(v.location),text(v.bus),host.SugarCube.setup?.locations);
    const weather=text(v.weather?.name??v.weather);
    const sky={clear:'晴',sunny:'晴',rain:'雨',snow:'雪',cloudy:'多云',storm:'暴雨'};
    const stats=['pain','arousal','tiredness','stress','trauma','control'].map((k,i)=>{
        if(!Number.isFinite(v[k]))return '';
        const max=v[k+'max'];
        return ['痛','兴','疲','压','创','控'][i]+(max>0?Math.round(v[k]*100/max)+'%':Math.round(v[k]));
    }).filter(Boolean).join(' ');
    return {...timelineEnrich({title:frame.title,cnTitle,cnLocation:place},host),inherited,
        gameDate:date.toISOString().slice(0,10).replaceAll('-','/')+' 周'+'日一二三四五六'[date.getUTCDay()],
        combat:v.combat===1,money:Number.isFinite(v.money)?v.money:'',
        envWeather:(v.outside?'室外':'室内')+' '+(sky[weather]||weather),stats,
        clothesAlert:['upper','lower','under_upper','under_lower'].some(k=>{
            const item=v.worn?.[k];
            return item && (item.broken||item.integrity===0||item.name==='naked'||item.missing);
        }),characterInfo:[text(v.saveName),text(v.saveId)&&'#'+text(v.saveId)].filter(Boolean).join(' ')};
}

function previewSlice(text,n){
    const s=String(text||'').trim().normalize('NFC');
    const units=typeof Intl.Segmenter==='function'?new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(s):s;
    let out='',count=0;
    for(const x of units){if(count++>=n)return out+'…';out+=x.segment??x}
    return out;
}
function passageSentence(root,host,n){
    let text='';
    function visit(el){
        if(text.length>=1024)return;
        if(el.nodeType===3){text+=el.textContent.slice(0,1024);return}
        if(el.matches('button,a,nav,aside,style,script,input,textarea,select,[hidden],[aria-hidden=true],[role=button],[id^=ab2-],.passage-out,.macro-link'))return;
        const style=host.getComputedStyle(el);
        if(style.display==='none'||style.visibility==='hidden'||style.opacity==='0'&&!(el===root&&el.matches('.passage-in')))return;
        for(const child of el.childNodes)if(child.nodeType===1||child.nodeType===3)visit(child);
        if(el.matches('br,p,div,li'))text+='\n';
    }
    visit(root);
    return previewSlice(text.trim().match(/^.*?(?:[。！？!?]+|\.(?=\s|$)|\n|$)[”’」』"']*/u)?.[0],n);
}
// A fresh opaque origin owns all runtime objects. No game save adapter,
// persistent storage, host functions or parent DOM references cross the port.
function previewRuntime(port,widgets,helpers){
    const noop=()=>{};
    try{
        window.alert=noop;window.confirm=()=>false;window.prompt=()=>null;
        HTMLMediaElement.prototype.play=async()=>{};
        // Core objects are frozen in the live engine. Only replace bindings
        // in this private engine, before a single passage is evaluated.
        SimpleAudio=UI=Dialog=Save=Engine=new Proxy(noop,{get:(_,key)=>key==='then'?undefined:Engine,apply:()=>undefined});
        window.SugarCube={State,Story,Wikifier,SimpleAudio,UI,Dialog,Save,Engine,setup};
        storage=session={get:()=>null,set:noop,has:()=>false,delete:noop};
        window.StartConfig={debug:false};
        window.ExecutionContext={instance:{callStack:[]}};
        window.StackMacroMeta=class {};
        for(const helper of helpers){
            try{Scripting.evalJavaScript(helper)}catch{}
        }
        Macro.init();
        for(const definition of widgets){
            try{new Wikifier(document.createDocumentFragment(),definition)}catch{}
        }
        port.onmessage=({data:{frame,seed,text}})=>{
            try{
                if(frame.baddies)idb.ekuNnuf(frame.variables,[...frame.baddies]);
                window.mountPreview(frame,seed);
                const seconds=Number(frame.variables.timeStamp)||0;
                const date=new Date(((Number(frame.variables.startDate)||62135596800)-62135596800+seconds)*1000);
                const hour=date.getUTCHours();
                window.Time={hour,minute:date.getUTCMinutes(),monthDay:date.getUTCDate(),
                    dayState:hour>=6&&hour<18?'day':'night',
                    season:['winter','spring','summer','autumn'][Math.floor((date.getUTCMonth()+1)%12/3)]};
                window.Weather=frame.variables.weather||{};
                const root=document.createElement('div');
                root.className='passage';
                const node=document.createElement('tw-passagedata');
                node.textContent=text;
                window.setPreviewPassage(frame.title,new Passage(frame.title,node));
                new Wikifier(root,Story.get(frame.title).text);
                root.querySelectorAll('.error,.error-view,.macro-error,script,style,a,button,input,select,textarea').forEach(el=>el.remove());
                for(const el of root.querySelectorAll('span.red')){
                    if(/^(错误|error)\s*[:：]/i.test(el.textContent.trim()))el.remove();
                }
                document.body.replaceChildren(root);
                const preview=passageSentence(root,window,240);
                port.postMessage({preview});
            }catch(e){port.postMessage({error:String(e.message).slice(0,120)})}
            finally{document.body.replaceChildren()}
        };
        port.postMessage({ready:true});
    }catch(e){port.postMessage({error:String(e.stack)})}
}

async function previewSandbox(host){
    const doc=host.document,lib=doc.getElementById('script-libraries')?.textContent;
    const core=doc.getElementById('script-sugarcube')?.textContent;
    if(!lib||!core?.includes('window.SugarCube={},window.mainStart')||!core.includes('function momentActivate('))
        throw Error('当前引擎不支持隔离渲染');
    const code=core.slice(0,core.indexOf('window.SugarCube={},window.mainStart'))
        // A failed optional submacro must not discard its siblings' text.
        .replace('errList.push(errEl.textContent)','errEl.remove()')
        .replace('function momentActivate(',`window.mountPreview=(f,seed)=>{
            _history=[f];_active=f;_activeIndex=0;_expired=[];_tempVariables={};
            _prng=seed!=null?new PRNG(seed,f.pull||0):null;
        };function momentActivate(`)
        .replace('function _storySetTitle(', 'window.setPreviewPassage=(k,p)=>_passages[k]=p;function _storySetTitle(')+
        previewSlice.toString()+passageSentence.toString()+
        'window.startPreview='+previewRuntime.toString()+';})(window,document,jQuery)}';
    // Select only declarative gameplay helpers. Never start the story, its
    // startup scripts, UI lifecycle or a storage driver.
    const script=doc.getElementById('twine-user-script')?.textContent||'';
    const helpers=script.split(/(?=\/\* twine-user-script #)/).filter(s=>/^\/\* twine-user-script #[^\n]*eventpool\.js"/.test(s));
    for(const name of ['dangerEvent','playerRutMinArousal','hasSharpSenses']){
        const fn=host[name];
        if(typeof fn==='function')helpers.push('window.'+name+'='+Function.prototype.toString.call(fn));
    }
    const rng=script.match(/Macro\.add\("rng",\s*\{[\s\S]*?\n\}\);/);
    if(rng)helpers.push(rng[0]);
    const widgets=[];
    for(const el of doc.querySelectorAll('tw-passagedata[tags~="widget"]')){
        for(const match of el.textContent.matchAll(/<<widget\s+[^>]+>>[\s\S]*?<<\/widget>>/gi))widgets.push(match[0]);
    }
    const iframe=doc.createElement('iframe'),channel=new MessageChannel(),port=channel.port1;
    iframe.hidden=true;iframe.setAttribute('sandbox','allow-scripts');
    iframe.setAttribute('aria-hidden','true');
    iframe.style.cssText='display:none!important';
    const close=()=>{port.close();iframe.remove()};
    function receive(send,ms){
        return new Promise((resolve,reject)=>{
            const timer=setTimeout(()=>{close();reject(Error('隔离渲染超时'))},ms);
            port.onmessage=({data})=>{clearTimeout(timer);resolve(data)};
            try{send()}catch(e){clearTimeout(timer);reject(e)}
        });
    }
    try{
        const init=await receive(()=>{
            iframe.onload=()=>iframe.contentWindow.postMessage({lib,code,widgets,helpers},'*',[channel.port2]);
            iframe.srcdoc=`<!doctype html><html data-init="loading"><head>
                <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
                </head><body><script>
                addEventListener('message',event=>{
                    const port=event.ports[0];
                    try{
                        for(const name of ['localStorage','sessionStorage']){
                            const map=new Map();
                            Object.defineProperty(window,name,{value:{getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,String(v)),removeItem:k=>map.delete(k),clear:()=>map.clear()}});
                        }
                        (0,eval)(event.data.lib);
                        document.documentElement.setAttribute('data-init','loading');
                        (0,eval)(event.data.code);
                        window.startPreview(port,event.data.widgets,event.data.helpers);
                    }catch(e){port.postMessage({error:e.message})}
                },{once:true})
                <\/script></body></html>`;
            doc.body.appendChild(iframe);
        },10000);
        if(!init.ready)throw Error(init.error||'隔离初始化失败');
        return {close,async render(frame,seed){
            if(!iframe.isConnected)throw Error('隔离环境已关闭');
            const text=host.SugarCube.Story.get(frame.title).text;
            const result=await receive(()=>port.postMessage({frame,seed,text}),5000);
            if(result.error)throw Error(result.error);
            return result.preview;
        }};
    }catch(e){close();throw e}
}

async function previewBatch(host,frames,seed,options,create=previewSandbox){
    const sandbox=await create(host);
    let count=0,failed=0,reason='';
    try{
        for await(const {frame,header} of frames){
            if(options.signal?.aborted)throw Error('已取消');
            try{
                const text=await sandbox.render(structuredClone(frame),seed);
                if(!text||typeof text!=='string')throw Error('没有可见正文');
                header.preview=previewSlice(text,240);header.previewSource='重建补齐';
            }catch(e){failed++;reason ||= e.message}
            count++;options.progress?.(count,options.total||frames.length,'正在提取正文描述');
            if(count%8===0)await new Promise(r=>setTimeout(r,0));
        }
        if(options.signal?.aborted)throw Error('已取消');
        return {补齐正文:count-failed,提取失败:failed,首个失败:reason};
    }finally{sandbox.close()}
}


// Snapshot own data without invoking getters, custom serializers or clone hooks.
// Opaque host handles stay in this realm and never enter the renderer.
function previewSnapshot(value,seen=new WeakMap()){
    if(value===null||typeof value!=='object')return value;
    if(seen.has(value))return seen.get(value);
    if(value instanceof Date)return new Date(value.getTime());
    if(ArrayBuffer.isView(value)||value instanceof ArrayBuffer)return structuredClone(value);
    const out=Array.isArray(value)?[]:Object.create(null);
    seen.set(value,out);
    if(value instanceof Map||value instanceof Set)out.entries=previewSnapshot([...value],seen);
    for(const [k,d] of Object.entries(Object.getOwnPropertyDescriptors(value))){
        if('value' in d)out[k]=previewSnapshot(d.value,seen);
    }
    return out;
}
