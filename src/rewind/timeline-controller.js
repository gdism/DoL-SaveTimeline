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
    function add(moment,n,index) {
        const frame = {...moment,variables:copyEntry(moment.variables)};
        const cut = n<=session.headSeq;
        refs.set(moment,n);
        session.headSeq=session.activeSeq=n;
        const v=frame.variables, seconds=Number(v.timeStamp)||0;
        const clock = new Date(((Number(v.startDate)||62135596800)-62135596800+seconds)*1000);
        const expired = Array.from(S.expired||[]);
        const row = {sessionId:session.sessionId,seq:n,parentStepId:n===1?null:n-1,lane:0,
            linkedBackupId:null,badgeKind:null,mark:'',link:'',title:frame.title,pull:frame.pull,
            expiredAdded:expired.at(-1)??null,expired,depth:index+1,capturedAt:Date.now(),
            day:Math.floor(seconds/86400)+1,gameTime:clock.toISOString().slice(11,16)};
        row.display=timelineMetadata(host,frame,clock,n===1 && S.history.length>1);
        if(index===S.activeIndex)previewTicket={row,moment,generation};
        pipe.add({row,session,frame,cut,interval:params.anchorInterval});
    }
    function reset() { if(restoring)return; hot.clear(); generation++; refs=new WeakMap(); session=null; }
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
            session.activeSeq=refs.get(current);
            return;
        }
        generation++;
        const prev=refs.get(S.history[i-1]);
        if (prev) {hot.clear();add(current,prev+1,i);}
        else {
            reset();
            session={sessionId:host.crypto.randomUUID(),leaseOwnerId:owner,createdAt:Date.now(),
                seed:S.prng?.seed,saveId:current.variables.saveId,character:current.variables.saveName,
                baseSeq:1,initialExpired:[...(S.expired||[])],headSeq:0,activeSeq:0,persisted:0};
            for (let j=0;j<=i;j++) add(S.history[j],j+1,j);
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
    function register(first) {
        refs=new WeakMap();
        S.history.forEach((m,i)=>refs.set(m,first+i));
        session.activeSeq=first+S.activeIndex;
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
        for (let n=first-1;n>=Math.max(1,first-params.refillBatch);n--) {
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
        for(let n=first-1;n>=Math.max(1,first-params.refillBatch);n--){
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
        if (exact && exact.length>=extra.length && S.expired.length===100 && first===item.row.seq-item.row.depth+1)
            expired.splice(0,expired.length,...exact.slice(0,-extra.length));
        S.unmarshalForSave({history,index,expired,seed:session.seed,idx:S.qc});
        register(first-extra.length);
        log('refill','done',{count:extra.length});
        warm();
        return true;
    }
    function boundary() {
        const button=host.document?.getElementById?.('history-backward');
        if (button && allowed() && S.activeIndex===0 && earliest()>1) button.disabled=false;
    }
    host.jQuery(host.document).on(':enginego.ab2tl',e=>{
        if (!e.succeded||e.offset>=0||!allowed()||busy) return;
        try {
            if(S.activeIndex<=params.lowWatermark) {
                if(!refill()) queueMicrotask(warm);
            }
        } catch(err){ log('refill','failed',{message:err.message}); }
    }).on(':historyupdate.ab2tl :passageend.ab2tl',()=>queueMicrotask(boundary));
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
    const point=()=>session&&{...session};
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
            const first=source.activeSeq-S.activeIndex;
            if(first<1)return;
            const row=await store.get('steps',[source.sessionId,source.activeSeq]);
            if(row.title!==S.current.title||current!==S.current)return;
            session=source;
            register(first);
            warm();
        } catch(e){log('attachment','detached',{message:e.message})}
    }
    async function exportFiles(extras,headers,includeSessions,signal) {
        const active=point(), gen=generation, start=extras.length;
        try {
            await pipe.flush();
            const info=await transfer.exportFiles(extras,active,headers,includeSessions,signal);
            if(gen!==generation)throw Error('打包时进度已变化');
            return info;
        } catch(e){
            extras.splice(start);
            signal?.throwIfAborted();
            log('export','chain-skipped',{message:e.message});
            return {count:0,skipped:true};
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
            await store.run(['attachments'],'readwrite',table=>table('attachments').add({backupId,body}));
            if(!(await store.get('attachments',backupId))?.body)throw Error('保护档校验失败');
            last={backupId};
        }
        log('protection','verified');
    }
    async function guarded(action) {
        if (busy||S.variables?.ironmanmode||(!game.start()&&!allowed())) throw Error('当前状态无法恢复');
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
        return guarded(async check=>{
            let target=await store.get('sessions',id);
            if (!target||!Number.isInteger(n)||n<1||n>target.headSeq)throw Error('目标步不可用');
            if(target.leaseOwnerId!==owner) {
                // Retain the read-only source when another tab may still be using it.
                target=await transfer.insert(await transfer.unpack(await transfer.pack(target)));
                id=target.sessionId;
            }
            const limits=budget(), items=[];
            const row=await store.get('steps',[id,n]);
            const first=Math.max(1,n-Math.min(Config.history.maxStates,row.depth)+1);
            for(let i=n;i>=first;i--) {
                const item=pipe.peek(id,i)||await pipe.replay(id,i,limits);
                items.unshift(item);
            }
            log('replay','verified',{count:items.length,bytes:limits.maxBytes,durationMs:Date.now()-limits.start});
            check();
            await protect();
            check();
            const data={history:items.map(revive),index:n-first,expired:row.expired.slice(),seed:target.seed,idx:S.qc};
            const full={id:host.SugarCube.Story.domId,state:data,title:row.title,date:row.capturedAt};
            restoring=true;
            try {
                host.SugarCube.Save.onLoad.handlers.forEach(fn=>fn(full));
                S.unmarshalForSave(data);
                session={...target,activeSeq:n,persisted:target.headSeq};
                register(first);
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
            game.restore(record.body);
            if(backup)await resume(target);
        });
    }
    function safeCapture() {
        previewTicket=null;
        try { capture(); } catch(e) { reset(); log('capture','failed',{message:e.message}); }
    }
    host.jQuery(host.document).on(':onloadsave.ab2tl',reset).on(':passagestart.ab2tl',safeCapture);
    safeCapture();
    host.jQuery(host.document).on(':passageend.ab2preview',event=>{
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
    return {standalone,bind,resume,point,exportFiles,importFiles:transfer.importFiles,jump,undo,preheat,warm,cancel:()=>{heat++;hot.clear()},log,store,pipe,params,configure,setDepth,capture,reset,flush:pipe.flush,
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
