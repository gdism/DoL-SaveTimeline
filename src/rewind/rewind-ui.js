function timelineWindow(rows,scroll) {
    const start=Math.max(0,Math.min(rows.length-44,Math.floor(scroll/142)-16));
    return rows.slice(start,start+44);
}
function installTimelineUI(host,t) {
    const doc=host.document, backup=host.AutoBackup2Backup;
    const make=(parent,tag,text,id)=>{
        const el=doc.createElement(tag);
        if(id)el.id='ab2-'+id;
        if(text!==undefined)el.textContent=text;
        parent.appendChild(el);
        return el;
    };
    const root=make(doc.body,'section',undefined,'rewind-ui');
    const notice=make(root,'p','打开时间线可查看最近进度');
    function button(parent,text,id,fn) {
        const el=make(parent,'button',text,id);
        el.type='button';
        el.onclick=async()=>{
            const start=performance.now();
            t.log(id,'click');
            try {await fn(); t.log(id,'done',{durationMs:performance.now()-start});}
            catch(e){notice.textContent=e.message;t.log(id,'failed',{message:e.message});}
        };
        return el;
    }
    button(root,'🛡️ 一键撤回上次远跳/恢复','rewind-undo',async()=>{await t.undo();await refresh()});
    button(root,'刷新 / 重试写入','rewind-refresh',()=>refresh());
    const sessions=make(root,'select');
    sessions.setAttribute('aria-label','存档时间线');
    const view=make(root,'div',undefined,'timeline-scroll');
    view.style.cssText='overflow-x:auto;margin:14px 0;background:#111;border-block:1px solid #444';
    const lane=make(view,'div');
    lane.className='ab2-tl-lane';
    lane.dataset.lane='0';
    lane.style.cssText='position:relative;height:108px';
    make(doc.head,'style',`
    .ab2-tl-lane button{position:absolute;top:10px;width:116px;height:86px;background:#202124;color:#ddd;border:1px solid #777;padding:5px}
    .ab2-tl-lane button:not(:first-child)::before{content:"";position:absolute;top:50%;left:-27px;width:26px;border-top:1px solid #999}
    .ab2-tl-lane button.future{opacity:.64}
    .ab2-tl-lane button.future::before{border-top-style:dashed}
    .ab2-tl-lane button.current{border:2px solid #59acff;color:#8ccaff}
    .ab2-tl-lane button.selected{outline:1px solid #f8cc79;outline-offset:3px}
    .ab2-tl-lane span{display:block;white-space:nowrap;text-overflow:ellipsis;overflow:hidden;font-size:14px;line-height:23px}
    #ab2-rewind-ui select{max-width:100%}
    #ab2-preheat-params label{display:flex;justify-content:space-between;gap:10px;margin:5px}
    #ab2-preheat-params input{width:10em}
    `);
    const query=make(root,'input');
    query.placeholder='段落、D3 或 #20';
    const detail=make(root,'p');
    let rows=[],active=0,selected=0,prepared,request=0;
    function render(){
        lane.replaceChildren();
        for(const r of timelineWindow(rows,view.scrollLeft)){
            const b=button(lane,undefined,'moment-'+r.seq,()=>focus(r.seq));
            b.style.left=(r.seq-1)*142+10+'px';
            b.className=(r.seq===active?'current':r.seq>active?'future':'')+(r.seq===selected?' selected':'');
            b.title=r.title;
            make(b,'span','#'+r.seq+(r.seq===active?' ◉':'')+(r.kind==='anchor'?' ⚓':'')+
                (r.badgeKind==='protection'?' 🛡️':r.badgeKind==='snapshot'?' 📌':''));
            make(b,'span',r.title);
            make(b,'span','D'+r.day+' '+r.gameTime).style.color='#ffafd4';
        }
    }
    let scrollTimer;
    view.onscroll=()=>{
        render();
        clearTimeout(scrollTimer);
        scrollTimer=setTimeout(()=>t.log('scroll','settled',{count:Math.floor(view.scrollLeft/142)}),150);
    };
    view.onwheel=e=>{if(view.scrollWidth>view.clientWidth&&e.deltaY){view.scrollLeft+=e.deltaY;e.preventDefault()}};
    function focus(n){
        prepared=null; apply.disabled=true;
        selected=Math.max(1,Math.min(rows.length,n));
        const r=rows[selected-1];
        detail.textContent=r?'#'+selected+' · '+r.title+' · D'+r.day+' '+r.gameTime:'暂无已落盘步骤';
        view.scrollLeft=(selected-1)*142-view.clientWidth/2+68;
        render();
    }
    async function refresh(id) {
        const ticket=++request;
        t.log('panel','refresh');
        const status=t.status();
        notice.textContent='已捕获 '+(status.session?.headSeq||0)+' · 待写 '+status.pending+' · 已校验 '+(status.session?.persisted||0);
        await t.flush();
        const list=await t.store.list();
        if(ticket!==request)return;
        const live=t.status().session;
        const s=list.find(x=>x.sessionId===(id||live?.sessionId))||list[0];
        const data=s?await t.store.headers(s.sessionId):[];
        if(ticket!==request)return;
        sessions.replaceChildren();
        for(const x of list)make(sessions,'option',(x.character||'进度')+' · '+new Date(x.updatedAt).toLocaleString()+' · '+x.headSeq+' 步').value=x.sessionId;
        if(s)sessions.value=s.sessionId;
        active=s&&s.sessionId===live?.sessionId?live.activeSeq:s?.activeSeq||0;
        rows=data;
        lane.style.width=rows.length*142+'px';
        focus(active);
        notice.textContent='当前 #'+active+' · 已校验 '+rows.length+' 步 · 待写 '+t.status().pending+(s?.external?' · 外部来源，仅恢复可信内容':'');
        t.warm();
    }
    sessions.onchange=()=>{t.log('session','select');refresh(sessions.value).catch(e=>notice.textContent=e.message)};
    button(root,'搜索','rewind-search',()=>{
        const q=query.value.trim().toLowerCase();
        const hit=rows.find(r=>/^#?\d+$/.test(q)?r.seq===Number(q.replace('#','')):/^d\d+$/.test(q)?q==='d'+r.day:r.title.toLowerCase().includes(q));
        if(!hit)throw Error('没有找到该步');
        focus(hit.seq);
    });
    button(root,'◉ 当前步','rewind-home',()=>focus(active));
    button(root,'前一步','rewind-previous-step',()=>focus(selected-1));
    button(root,'后一步','rewind-next-step',()=>focus(selected+1));
    button(root,'准备恢复','rewind-prepare',()=>{
        if(!rows.length)throw Error('请先选择目标步');
        prepared={id:sessions.value,n:selected,gen:t.status().generation};
        apply.disabled=false;
        notice.textContent='将恢复到 #'+selected+'，先保护当前进度。外部链可能执行游戏还原代码，请确认来源可信。';
    });
    const apply=button(root,'确认恢复到此步','rewind-apply',async()=>{
        apply.disabled=true;
        if(!prepared||prepared.gen!==t.status().generation||prepared.id!==sessions.value)throw Error('状态已变化，请重新准备');
        await t.jump(prepared.id,prepared.n);
        await refresh();
    });
    apply.disabled=true;
    const heat=make(root,'div',undefined,'rewind-heat');
    button(heat,'开始预热','preheat-start',()=>t.preheat());
    button(heat,'预热状态','preheat-refresh',()=>notice.textContent='缓存 '+t.status().cached+' 帧');
    button(heat,'取消预热','preheat-cancel',()=>t.cancel());
    const box=make(root,'details',undefined,'preheat-params');
    make(box,'summary','回溯参数 · 10 项');
    const inputs={}, labels=['锚点间隔','补帧余量','单次补帧','缓存帧数','缓存字节','重建读取数','重建字节','重建毫秒','预热间隔 ms','忙时等待 ms'];
    const msg=make(box,'p');
    Object.keys(t.params).forEach((k,i)=>{
        const input=inputs[k]=make(make(box,'label',labels[i]),'input',k);
        input.type='number';input.min=1;input.max=AB2_CONSTANTS.BUDGETS.timelineLimits[k];
        input.onchange=()=>t.log('setting','edit',{message:k});
    });
    const depthBox=make(root,'label','原生历史步数（2～100）');
    const depth=make(depthBox,'input',undefined,'native-depth');
    depth.type='number';depth.min=2;depth.max=100;
    const key=AB2_CONSTANTS.STORAGE.localKeys.settings;
    const settings=()=>backup?backup.settings():passiveJSON(host.localStorage.getItem(key)||'{}');
    function sync(cfg){
        t.configure({...AB2_CONSTANTS.BUDGETS.timeline,...cfg.timeline});
        for(const k in inputs)inputs[k].value=t.params[k];
        if(cfg.maxStates&&!host.SugarCube.State.variables?.ironmanmode)t.setDepth(cfg.maxStates);
        depth.value=host.SugarCube.Config.history.maxStates;
    }
    function save(patch){
        const cfg={profiles:{},active:'medium',...settings(),...patch};
        if(backup)backup.applySettings(cfg,true);
        else {sync(cfg);host.localStorage.setItem(key,wireJSON(cfg))}
    }
    depth.onchange=()=>{
        try{t.setDepth(+depth.value);save({maxStates:+depth.value});t.log('depth','saved')}
        catch(e){depth.value=host.SugarCube.Config.history.maxStates;host.alert(e.message)}
    };
    button(box,'保存参数','rewind-save',()=>{
        try {const timeline=Object.fromEntries(Object.entries(inputs).map(([k,v])=>[k,+v.value]));
            t.configure(timeline);save({timeline});msg.textContent='已保存';}
        catch(e){msg.textContent=e.message;throw e}
    });
    button(box,'重置为 medium','rewind-reset',()=>{save({timeline:AB2_CONSTANTS.BUDGETS.timeline});msg.textContent='已重置'});
    try{sync(settings())}catch(e){msg.textContent=e.message}
    t.depthBox=depthBox;
    t.refresh=()=>refresh().catch(e=>notice.textContent=e.message);
    if(backup){
        backup.service.onSettingsChange(sync);
        backup.shell.relocate();
        backup.shell.configure(backup.settings().layout);
    }else{
        const panel=make(doc.body,'dialog');
        panel.style.cssText='background:#181818;color:#eee;width:min(90vw,900px)';
        panel.appendChild(root);
        let preparedURL;
        const download=button(panel,'准备运行日志','rewind-log',async()=>{
            if(preparedURL){
                const a=make(panel,'a');
                a.download='AutoBackup.jsonl';a.href=preparedURL;a.click();a.remove();
                const url=preparedURL;preparedURL=null;setTimeout(()=>URL.revokeObjectURL(url),30000);
                download.textContent='准备运行日志';return;
            }
            const data=(await t.standalone.list()).map(r=>wireJSON(r)+'\n');
            preparedURL=URL.createObjectURL(new Blob(data,{type:'application/x-ndjson'}));
            download.textContent='点击下载';
        });
        button(panel,'关闭','rewind-close',()=>panel.close());
        const launch=button(doc.body,'时间线','rewind-launch',()=>{panel.showModal();return refresh()});
        launch.style.cssText='position:fixed;bottom:12px;right:12px;z-index:9999';
    }
}
