
function setupTransfer(api){
    const {shell,el,button,check,pack,log,store,prepare,say}=api,s=shell.slots;

    const first=createFirstExportStore(window),gameId=SugarCube.Story.domId;
    const read=()=>first.read(gameId);
    async function answer(value){
        const before=await read();
        const row=value?{gameId,firstExport:{answer:value}}:null;
        if(!before&&row)await first.insert(row);
        else if(before)await first.replace(gameId,row,before);
        document.getElementById('ab2-first-export-panel')?.remove();
    }
    api.readFirstExportRecord=async()=>({ok:true,value:{record:await read()}});
    function banner(id,text){
        const box=el(document.body,'div',text,id);
        box.style.cssText='position:fixed;left:18%;top:8%;max-width:65vw;background:#171717;color:white;z-index:2147483600;padding:12px;border:1px solid #999';
        return box
    }
    async function ask(){
        if(await read()||document.getElementById('ab2-first-export-panel'))return;
        const box=banner('ab2-first-export-panel','是否先进行一次全量备份以保证存档安全？标题页只备份已有存档。');
        button(box,'同意',async signal=>{await answer('yes');await pack(signal)});
        button(box,'导入已有备份',()=>{
            box.remove();document.querySelector('#ui-bar.stowed #ui-bar-toggle')?.click();shell.open('restore');document.getElementById('ab2-import-file').focus()
        });
        for(const label of ['暂不','关闭'])button(box,label,()=>answer('no'));
    }
    ask().catch(()=>log('first','read-error'));
    const names=window.modUtils?.getModListNameNoAlias?.()||[];
    if(window.DolAutoBackup||names.includes('DolAutoBackup')||names.filter(n=>/^AutoBackup2?-(combined|backup-only|rewind-only)$/.test(n)).length>1){
        const box=banner('ab2-install-notices','检测到重复安装或早期 Demo 测试版（旧 DolAutoBackup），请检查安装列表。');
        box.style.top='1%';button(box,'关闭',()=>box.remove());log('install','conflict');
    }
    const titles=['游戏与环境','当前进度','原生槽位','自动备份库','模组清单与本体','回溯库（空）','模组设置','操作日志','已载入存档'];
    const prefs='AutoBackup2.selection';
    let selected;
    try{selected=passiveJSON(localStorage.getItem(prefs))}catch{log('prefs','failed')}
    const selection=api.selection=new Set(selected||titles.keys());
    const advanced=el(s.backupUI,'details');el(advanced,'summary','高级选择');
    const all=check(advanced,'全选'),grid=el(advanced,'div');grid.className='settingsGrid';
    function sync(){
        all.checked=selection.size===titles.length;all.indeterminate=selection.size>0&&!all.checked;
        api.selectionChanged();
    }
    const inputs=titles.map((t,i)=>{
        const c=check(grid,t,selection.has(i));
        c.onchange=()=>{
            if(c.checked)selection.add(i);else selection.delete(i);
            if(i===4&&c.checked){selection.add(0);inputs[0].checked=true;say('已同时勾选环境摘要')}
            if(!i&&!c.checked){selection.delete(4);inputs[4].checked=false}
            sync();localStorage.setItem(prefs,wireJSON([...selection]));
        };return c;
    });
    all.onchange=()=>{const on=all.checked;for(const c of inputs){c.checked=on;c.onchange()}};
    sync();button(advanced,'准备自选 ZIP',signal=>pack(signal,false),'ab2-selected-export');
    const demo=el(s.cloneImport,'details');el(demo,'summary','早期 Demo 测试版（旧 DolAutoBackup）');
    const limits=api.demoLimits={page:10,bytes:16777216,document:67108864};
    setupManagement(api);
    const reader=createDemo(window,store,api.archive,log,limits);
    const area=el(demo,'div');
    async function page(source,after){
        const result=await reader.page(source,after);area.replaceChildren();
        const picked=[];
        for(const r of result.rows)picked.push([check(area,'编号 '+r.x.id,false),r]);
        if(!picked.length)el(area,'p','未发现旧记录');
        else button(area,'迁入勾选项',async signal=>{
            if(!confirm('只追加选中存档，不改变旧库或设置。确认迁入？'))return;
            for(const [c,r] of picked)if(c.checked){
                signal.throwIfAborted();
                try{el(area,'p',r.x.id+' · '+await reader.migrate(r,signal))}
                catch(e){log('demo','failed');el(area,'p',e.message)}
            }
        });
        if(result.more)button(area,'下一页',()=>page(source,result.after));
    }
    for(const source of ['idb','localStorage'])button(demo,'读取 '+source,()=>page(source,0));
    api.legacySlots=()=>{
        const rows=[];
        const raw=localStorage.getItem(gameId+'.saves');
        if(!raw)return rows;
        let x;
        try{x=passiveJSON(raw)}catch{x=passiveJSON(LZString.decompressFromUTF16(raw))}
        for(const [i,f] of [x.autosave,...x.slots].entries())if(f){
            const text=LZString.compressToBase64(wireJSON(f));
            rows.push({header:{title:'旧式槽 '+i},read:()=>({text:text+LZString.compressToBase64(wireJSON({[gameId]:text.length}))})});
        }
        return rows
    };
    api.enrich=async({include,meta,rows,extras,signal,all})=>{
        meta.full=all;meta.categories=titles.filter((_,i)=>include(i));
        if(include(0))meta.environment={game:window.StartConfig?.version,engine:String(SugarCube.version)};
        if(include(2))rows.push(...api.legacySlots());
        if(include(4))meta.mods=await collectPackages(window,extras,log,signal);
        if(include(5))meta.timeline=null;
        if(include(6)){meta.first=(await read())?.firstExport?.answer||null;meta.settings=api.settings?.()}
        if(include(7))meta.logs=await api.logs?.();
    };
    api.report=(data,box)=>{
        for(const m of data.meta?.mods||[]){
            const now=window.modUtils?.getModAndFromInfo(m.name)?.mod?.version;
            if(names[m.order]!==m.name||now!==m.version||m.missing)el(box,'p',m.name+' · '+(m.missing?'仅清单，无独立安装包 ':'')+(now!==m.version?'版本不同或未安装 ':'')+(names[m.order]!==m.name?'顺序不同':''));
        }
        for(const f of data.mods)button(box,'提取 '+f.path,()=>prepare(f.bytes,f.path.split('/').pop()));
    };
    api.inherit=async meta=>{
        if(meta.settings)api.applySettings?.(meta.settings);
        await answer(['yes','no'].includes(meta.first)?meta.first:null);
        if(!meta.first)await ask();
    };
}

