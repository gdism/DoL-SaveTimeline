
function installActions(api){
    const {shell,game,store,hooks}=api,s=shell.slots;
    const log=(...args)=>api.audit?.(...args);
    const diagnostics=()=>{
        if(window.modUtils?.getModListNameNoAlias?.().includes('LongerCombat')){
            if(typeof window.TimeHandle==='undefined')log('longercombat','timehandle-unavailable');
            if(typeof window.iMod==='undefined')log('longercombat','imod-unavailable');
        }
    };
    hooks.isBusy=()=>!!running;
    const protect=api.protect=createProtection(game,store,log);
    const budget=api.budget={maxEntries:4096,maxEntryBytes:268435456,maxArchiveBytes:536870912,maxMs:120000};
    const archive=()=>createArchive(window,budget);
    function el(parent,tag,text='',id){
        const n=document.createElement(tag);if(id)n.id=id;
        n.textContent=text;parent.appendChild(n);return n;
    }
    function button(parent,label,fn,id){
        const b=el(parent,'button',label,id);b.type='button';
        const stages={'读取':'load','保存':'replace','预览':'preview','导出 .save':'export','删除':'delete','覆盖':'replace','重命名 / 备注':'rename','☆ 固定':'pin','★ 取消固定':'unpin','迁入勾选项':'migrate','导出所选 ZIP':'selected','激活':'activate','另存为 / 修改':'profile'};
        const stagesById={'ab2-import-commit':'import-saves','ab2-install-mods':'install-mods','ab2-full-export-prepare':'export','ab2-selected-export':'export','ab2-undo':'undo'};
        b.onclick=()=>run(stagesById[id]||id||stages[label]||'action',fn,b.closest('[data-record]')?.dataset.record||b.dataset.target||label);return b;
    }
    function check(parent,label,selected=true){
        const l=el(parent,'label'),c=el(l,'input');c.type='checkbox';c.checked=selected;
        c.dataset.label=label;l.append(' '+label+' ');return c;
    }
    const status=el(document.body,'div','','ab2-operation');
    status.style.cssText='position:fixed;bottom:10px;right:12px;z-index:2147483646;background:#161616;color:white;padding:10px;max-width:75vw;border:1px solid #888';
    status.hidden=true;
    const note=el(status,'span');note.role='status';
    function say(text){note.textContent=text+' ';status.hidden=false}
    let running,download;
    const undo=button(status,'撤回',async()=>{await protect.undo(running.signal);say('已撤回')},'ab2-undo');
    undo.hidden=true;
    const cancel=el(status,'button','取消');cancel.hidden=true;cancel.onclick=()=>{running?.abort();release('cancel')};
    el(status,'button','关闭').onclick=()=>{status.hidden=true};
    function release(reason){
        if(!download)return;
        const {name,started}=download;
        URL.revokeObjectURL(download.url);download.button.remove();download=null;log('download-release',reason,{count:1,target:name,durationMs:performance.now()-started,message:'释放下载链接 · '+({timeout:'请求发出 4 秒后清理',selection:'切换操作',cancel:'取消',exit:'退出',replace:'替换下载'})[reason]});
    }
    function prepare(bytes,name){
        release('replace');
        const t=performance.now();log('download-prepare','start',{target:name,message:'准备下载文件 '+name});
        const url=URL.createObjectURL(new Blob([bytes])),b=el(status,'button','点击下载','ab2-download');
        download={button:b,url,name,started:t};log('download-prepare','ready',{target:name,durationMs:performance.now()-t,count:1,bytes:bytes.byteLength??new Blob([bytes]).size,message:'下载文件已准备'});
        b.onclick=()=>{
            if(!navigator.userActivation?.isActive&&navigator.userActivation){log('download-request','blocked',{target:name,message:'缺少用户点击手势，未请求下载'});say('请直接点击下载按钮');return}
            const a=el(document.body,'a');a.href=url;a.download=name;
            const clickTime=performance.now();log('download-request','start',{target:name,message:'用户点击下载 '+name});
            try{a.click();log('download-request','sent',{target:name,count:1,durationMs:performance.now()-clickTime,message:'浏览器下载请求已发出'});say('已发出下载请求');b.remove();setTimeout(()=>{if(download?.url===url)release('timeout')},4000)}
            catch(e){log('download-request','error',{target:name,message:e.message});say('浏览器拒绝下载，请重试')}
            finally{a.remove()}
        };
        say('已准备就绪 · '+name);
    }
    async function run(stage,fn,target=stage){
        if(running){log('operation','busy',{target,message:'上一步未完成，未启动新操作'});say('请等待当前操作完成或先取消');return}
        const description=({inspect:'校验文件 '+target,'log-export':'汇总本机脱敏日志',load:'读取独立存档',replace:'覆盖独立档',delete:'删除独立档',preview:'只读预览 '+target,export:'导出 '+target})[stage]||target;
        release('selection');const start=performance.now();running=new AbortController();api.operationId=api.pendingId||crypto.randomUUID();api.pendingId=null;api.count=1;
        cancel.hidden=false;say('正在处理…');log(stage,'start',{target,message:'开始处理 '+description});
        try{
            const result=await fn(running.signal);if(result===false)say('已取消');
            if(note.textContent.trim()==='正在处理…')say('处理完成');
            note.append(' '+Math.round(performance.now()-start)+' ms ');log(stage,result===false?'cancelled':'done',{count:result===false?0:api.count,target,durationMs:performance.now()-start,message:result===false?'已取消 '+description:'处理完成 '+description});
        }catch(e){
            const profile=api.settings?.().active;
            const msg=(e.key?'当前档位 '+profile+' · ':'')+(e.target?e.target+' · ':'')+e.message;
            const where=e.stack?.split('\n')[1]?.match(/at ([\w.]+)/)?.[1]||stage;
            log(stage,e.name==='AbortError'?'cancelled':e.code||e.name,{...e,profile,target:e.target||target,path:'backup/'+stage+'/'+where,durationMs:performance.now()-start,message:msg});
            say(e.name==='AbortError'?'已取消':msg||'处理失败，请重试');
        }finally{running=null;cancel.hidden=true;undo.hidden=!protect.last}
    }
    function row(body,title,library='loaded'){
        return {body,header:{title,library,day:body.saves?.data.delta?.[0]?.variables?.days}}
    }
    async function saveCurrent(library){
        const token=game.token(),snapshot=game.capture();
        if(game.token()!==token)throw Error('进度已变化，请重新保存');
        await store.commit([row(snapshot,SugarCube.State.passage,library)],running.signal);
        if(document.querySelector('#ab2-tab-library.tab-selected'))await refresh(library);
    }
    async function load(h){
        diagnostics();
        const needsTrust=h.external&&(!h.sha256||h.trustedHash!==h.sha256);
        const ok=await protect.load(h,()=>needsTrust
            ?api.ask('此存档可能包含游戏或模组原生还原标记，加载效果与游戏原版导入相同。确认来源可信并加载？')
            :!api.prefs.load||api.ask('确认加载？将回到进入该页时的进度。'),false,running.signal);
        if(ok&&needsTrust&&h.sha256){
            try{await store.commit([{header:{...h,trustedHash:h.sha256},expected:h.rev}])}
            catch(e){log('trust','not-saved',{message:e.message,target:h.backupId})}
        }
        if(ok){shell.close();say('已加载 · '+h.title)}else say('已取消加载');
        return ok;
    }
    const panels={loaded:s.loadedPanel,implicit:s.implicitHost};
    let generation=0;
    async function refresh(library='loaded'){
        const request=++generation,rows=(await store.list()).filter(x=>x.library===library);
        if(request!==generation)return;
        const box=panels[library];box.replaceChildren();
        api.table(box,rows,library,()=>refresh(library),()=>saveCurrent(library),load,preview);
    }
    function preview(body,box,h){
        const x=describeSave(body),stamp=x.savedAt||h.createdAt;
        box.querySelector('.ab2-preview')?.remove();
        const panel=el(box,'div');panel.className='ab2-preview';panel.role='status';
        el(panel,'strong',h.title+' · ID '+(x.saveId||h.backupId||'未记录'));
        el(panel,'div','段落 · '+(x.passage||'加载后由游戏解析'));
        el(panel,'div','游戏 · '+x.gameTime);
        el(panel,'div',(x.savedAt?'保存':'文件或入库')+' · '+(stamp?new Date(stamp).toLocaleString():'时间未记录'));
        el(panel,'small',x.marker?'包含 '+x.marker+' 特殊字段，加载后由游戏解析':'未发现原生还原标记');
        log('preview',x.marker?'deferred':'summary',{target:h.backupId||h.title,message:x.marker?x.marker+' 留待游戏加载时解析':'已提取静态表头',count:1});
        panel.scrollIntoView({block:'nearest'});
    }
    el(document.head,'style',`
    :is(#ab2-shell,#ab2-native-overlay-host) .ab2-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(245px,100%),1fr));gap:6px;margin:8px 0}
    :is(#ab2-shell,#ab2-native-overlay-host) .ab2-cards>div{background:#202023;padding:6px;border:1px solid #555}
    :is(#ab2-shell,#ab2-native-overlay-host) .ab2-preview{font-size:14px;line-height:1.5;padding:6px;color:#ddd;background:#12161d;border-left:3px solid #578ad4;clear:both}
    :is(#ab2-shell,#ab2-native-overlay-host) .ab2-actions{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0}
    :is(#ab2-shell,#ab2-native-overlay-host) .ab2-actions button{flex:1 1 210px;padding:10px!important;font-weight:bold;background:#2457a4}
    `);
    const native=el(s.backupUI,'div','','ab2-native-list');
    const chosen=new Set();
    let revision=0;
    api.selectionChanged=()=>{revision++;release('selection')};
    button(s.backupUI,'刷新槽位',slots,'ab2-native-refresh');
    const legacy=el(s.backupUI,'details');el(legacy,'summary','旧式原生槽位（展开读取）');
    const legacyNote=el(legacy,'p');
    legacy.ontoggle=()=>{if(legacy.open)run('legacy-preview',async()=>{
        const data=api.legacySlots();legacyNote.textContent=data.length?data.map(x=>x.header.title).join('、'):'没有旧式存档';
    })};
    async function slots(){
        emergency.hidden=game.allowed();
        const keys=await game.keys()||[];
        native.replaceChildren();chosen.clear();
        for(const key of keys){
            const c=check(native,'原生槽 '+key);chosen.add(key);
            c.onchange=()=>{api.selectionChanged();if(c.checked)chosen.add(key);else chosen.delete(key)};
        }
    }
    hooks.activateLoadedSlots=()=>refresh().catch(()=>say('读取列表失败'));
    hooks.openLibraryInline=()=>refresh('implicit').catch(()=>say('读取列表失败'));
    hooks.refreshQuiet=slots;
    button(s.backupUI,'复制选中槽位',async signal=>{
        const entries=[];
        for(const key of chosen)entries.push(row(await game.slot(key),'原生槽 '+key));
        await store.commit(entries,signal);api.count=entries.length;say('已复制 '+entries.length+' 个槽位');
    },'ab2-copy-slots');
    button(s.backupUI,'备份当前局',()=>saveCurrent('loaded'),'ab2-save-current');
    async function pack(signal,all=true,onlySaved=false){
        const token=game.token(),batch=revision,rows=[],meta={},extras=[],dates=new Map();
        const include=k=>onlySaved?[2,3,8].includes(k):all||api.selection?.has(k);
        if(include(1)&&game.allowed()){
            const body=game.capture();rows.push({header:{title:'当前局 · '+SugarCube.State.passage},read:()=>body});
        }else if(include(1)){meta.skipped=true;log('capture','skipped',{message:'禁存页或标题页，仅采集已有存档'})}
        if(include(2))for(const key of all?await game.keys()||[]:chosen)rows.push({header:{title:'原生槽 '+key},read:async()=>{const body=await game.slot(key);dates.set(key,body.details.data.date);return body}});
        for(const h of await store.list())if(include(h.library==='implicit'?3:8))rows.push({header:h,read:async()=>{
            const x=await store.read(h.backupId);if(x.header.rev!==h.rev)throw Error('记录有变动，请重选');return x.body
        }});
        await api.enrich?.({include,meta,rows,extras,signal,all:all&&!onlySaved});
        const result=await archive().pack(rows,meta,extras,{signal,progress:say,check:()=>{if(batch!==revision||token!==game.token())throw Error('选择或进度已变化，请重选')}});
        await game.unchanged(dates);signal.throwIfAborted();
        if(batch!==revision||game.token()!==token)throw Error('进度或选择已变化，请重新准备');
        api.count=rows.length+extras.length;log('export','packed',{count:api.count,bytes:result.bytes.length,message:'封装存档 '+rows.length+' 条，模组 '+extras.length+' 个'});
        prepare(result.bytes,'AutoBackup.zip');
        note.append(' 共 '+rows.length+' 条存档、'+extras.length+' 个模组文件。');if(meta.skipped)note.append(' 当前页面不允许保存，仅包含已有存档。');
    }
    button(s.fullExport,'准备换机完整备份包',pack,'ab2-full-export-prepare');
    const emergency=button(s.fullExport,'仅备份已有槽位与库（不采集当前局）',signal=>pack(signal,true,true),'ab2-full-export-saved-only');
    emergency.hidden=true;
    const input=el(s.cloneImport,'input','','ab2-import-file');input.type='file';input.accept='.zip,.save';
    const single=el(s.nativeRestore,'input','','ab2-native-restore-file');single.type='file';single.accept='.save';
    button(s.cloneContinuation,'撤回最近一次恢复',async()=>{
        if(!protect.last)throw Error('本页没有待撤回的恢复，可在自动备份库查找保护档');
        await protect.undo(running.signal);say('已撤回')
    },'ab2-clone-undo-apply');
    const results=el(s.cloneImport,'div');
    input.onchange=single.onchange=event=>{
        const element=event.currentTarget,file=element.files[0];element.value='';
        if(running){log('inspect','busy',{message:'上次操作尚未完成，未切换文件'});say('请先取消当前操作再换文件');return}
        release('selection');element.parentNode.appendChild(results);results.replaceChildren();run('inspect',async signal=>{
        if(!file)return;
        if(file.size>budget.maxArchiveBytes)throw budgetError('maxArchiveBytes',file.size,budget.maxArchiveBytes,'ARCHIVE_SIZE_EXCEEDED');
        const isSave=/\.save$/i.test(file.name);
        if(isSave&&file.size>budget.maxEntryBytes)throw budgetError('maxEntryBytes',file.size,budget.maxEntryBytes,'ENTRY_SIZE_EXCEEDED');
        const bytes=new Uint8Array(await file.arrayBuffer());
        const data=isSave?{items:[{header:{title:file.name,createdAt:file.lastModified,external:true,sha256:await createByteTools(window).sha256(bytes)},read:()=>archive().saveFile(bytes)}],problems:[],mods:[]}:await archive().inspect(bytes,{signal});
        if(!data.meta&&isSave)await data.items[0].read();
        signal.throwIfAborted();
        api.count=data.items.length+data.mods.length;log('inspect','checked',{count:api.count,skipped:data.problems.length,message:'可选存档 '+data.items.length+'，模组包 '+data.mods.length+'，异常 '+data.problems.length});
        const selected=new Set(data.items);
        const inherit=data.meta?.full?check(results,'完整导入时继承设置与首载答复',true):null;
        if(data.meta?.settings)try{api.validateSettings(data.meta.settings)}catch{
            if(inherit){inherit.disabled=true;inherit.checked=false}
            el(results,'p','设置不兼容，仍可导入存档');log('settings','rejected',{message:'参数结构不兼容，保留本机设置'})
        }
        const cards=el(results,'div');cards.className='ab2-cards';
        for(const item of [...data.items].sort((a,b)=>Number(/^原生槽 /.test(b.header.title)&&!b.header.backupId)-Number(/^原生槽 /.test(a.header.title)&&!a.header.backupId))){
            const p=el(cards,'div'),c=check(p,(item.header.backupId?'库内 · ':'')+item.header.title);
            c.onchange=()=>c.checked?selected.add(item):selected.delete(item);
            button(p,'预览',async()=>preview(await item.read(),p,item.header)).dataset.target=item.header.title;
        }
        for(const problem of data.problems){log('inspect',problem.code,{...problem,target:problem.path,message:problem.message||'跳过损坏条目 '+problem.code});el(results,'p','跳过损坏条目 '+(problem.path||problem.index)+' · '+(problem.message||problem.code))}
        const actions=el(results,'div');actions.className='ab2-actions';
        button(actions,'一键导入全部存档',async signal=>{
            const rows=[],existing=new Map((await store.list()).map(h=>[h.backupId,h]));
            for(const item of selected){
                signal.throwIfAborted();const header={...item.header},prior=existing.get(header.backupId);
                if(prior&&prior.sha256===header.sha256){log('import-saves','duplicate',{target:header.backupId,message:'同 ID 同哈希，保留原记录'});continue;}
                if(prior){delete header.backupId;header.title+='（保留副本）';log('import-saves','conflict',{target:item.header.backupId,message:'同 ID 内容不同，另存副本'})}
                try{rows.push({header,body:await item.read()})}catch(e){e.target=header.title;throw e}
            }
            await store.commit(rows,signal);
            if(selected.size===data.items.length&&inherit?.checked&&data.meta?.full)await api.inherit?.(data.meta);
            api.count=rows.length;log('import-saves','committed',{count:rows.length,skipped:selected.size-rows.length,message:'独立库写后核验完成，同 ID 同哈希跳过 '+(selected.size-rows.length)+' 条'});
            say('已导入 '+rows.length+' 条，跳过 '+(data.problems.length+selected.size-rows.length)+' 条');
        },'ab2-import-commit');
        showMods(api,data,results,actions);results.appendChild(actions);
        say('验包完成 · '+data.items.length+' 条可选');
    },file?.name)};
    Object.assign(api,{refresh,run,el,check,button,prepare,say,log,pack,archive,release});
    api.ask=message=>{
        const ok=window.confirm(message);
        log('confirm',ok?'accepted':'cancelled',{message:(ok?'确认 · ':'取消 · ')+message});
        return ok;
    };
    api.prompt=(label,value)=>{
        const result=window.prompt(label,value);
        log('prompt',result===null?'cancelled':'accepted',{message:label});
        return result;
    };
    for(const type of ['click','change'])document.addEventListener(type,event=>{
        const n=event.target.closest?.('button,summary,input,select');
        if(!n?.closest('[id^="ab2-"]'))return;
        if(!running){api.pendingId=crypto.randomUUID();api.operationId=api.pendingId}
        const target=n.closest('[data-record]')?.dataset.record||n.dataset.target||n.id||n.dataset.label||n.tagName;
        const label=n.dataset.label||n.textContent||n.id||n.type;
        if(n.type==='file'&&type==='change'){
            const f=n.files[0];log('user','file',{target:f?.name,bytes:f?.size,message:'选择文件 '+f?.name});return;
        }
        const value=type==='change'?(n.type==='checkbox'?n.checked:n.type==='number'||n.tagName==='SELECT'?n.value:'已修改'):'';
        log('user',type,{target,message:(type==='click'?'点击 ':'修改 ')+(n.tagName==='SELECT'?(n.dataset.label||'参数档'):label)+' '+value});
    },true);
    setupTransfer(api);
    diagnostics();
    function hostIssue(event){
        const reason=event.error||event.reason,tag=reason?.target?.tagName;
        const where=reason?.stack?.split('\n')[1]?.match(/at ([\w.]+)/)?.[1];
        const message=tag?'页面资源加载失败 · '+tag:reason?.message||event.message||'宿主未提供异常消息 · '+typeof reason;
        log('host',event.type,{path:'window/'+event.type+'/'+(where||tag||'event'),message,target:tag||reason?.name||'window'});
    }
    window.addEventListener('error',hostIssue);
    window.addEventListener('unhandledrejection',hostIssue);
    window.addEventListener('pagehide',()=>{release('exit');api.flush?.().catch(()=>{})});
}

