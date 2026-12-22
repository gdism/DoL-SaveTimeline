
function setupManagement(api){
    const {shell,button,check,el,store,game,log,say,prepare}=api,s=shell.slots;
    const key='AutoBackup2.RuntimeSettings',medium={...api.budget,page:10,bytes:16777216,document:67108864};
    const labels=['ZIP 条数','单条字节','单包字节','超时毫秒','早期 Demo 每页条数','单页字节','整文档字节'];
    const keys=Object.keys(medium);
    let config={profiles:{},active:'medium',logging:true};
    function validate(data){
        const profiles=Object.create(null);
        for(const [name,p] of Object.entries(data.profiles)){
            if(!name.trim()||name.length>50||['medium','__proto__','constructor','prototype'].includes(name))throw Error('请换一个档名');
            profiles[name]={};
            keys.forEach((k,i)=>{
                if(!Number.isSafeInteger(p[k])||p[k]<1||p[k]>[65535,1073741824,1073741824,600000,1000,1073741824,1073741824][i])throw Error(labels[i]+' 超出范围');
                profiles[name][k]=p[k];
            });
        }
        if(data.active!=='medium'&&!Object.hasOwn(profiles,data.active))throw Error('找不到所选参数档');
        return {layout:shell.normalizeLayout(data.layout),profiles,active:data.active,logging:data.logging!==false}
    }
    const audit=createAudit(window,()=>config.logging);
    api.audit=(stage,code,d)=>audit.log(stage,code,api.operationId,d);
    api.flush=audit.flush;
    api.logs=audit.list;api.cloud=createCloud(log);
    api.settings=()=>structuredClone(config);
    const box=s.budgetFullExport,select=el(box,'select'),fields=keys.map((k,i)=>{
        const label=el(box,'p',labels[i]+' '),field=el(label,'input');field.dataset.label=k;field.type='number';field.min=1;return field;
    });
    const toggle=check(s.budgetLog,'记录操作并每 5 秒刷写');
    const activeLabel=el(box,'p');
    function display(){
        const p=config.profiles[select.value]||medium;
        fields.forEach((x,i)=>{x.value=p[keys[i]];x.disabled=false});
    }
    function apply(d,persist=true){
        const c=validate(d);
        if(persist)localStorage.setItem(key,wireJSON(c));
        config=c;shell.configure(c.layout);const p=config.profiles[config.active]||medium;
        for(const k of Object.keys(api.budget))api.budget[k]=p[k];
        Object.assign(api.demoLimits,{page:p.page,bytes:p.bytes,document:p.document});
        toggle.checked=config.logging;
        select.replaceChildren();
        for(const name of ['medium',...Object.keys(config.profiles)])el(select,'option',name).value=name;
        select.value=config.active;display();activeLabel.textContent='当前生效 · '+config.active+'（重启后保留）';
    }
    api.saveLayout=layout=>{
        const next={...config,layout:shell.normalizeLayout(layout)};
        localStorage.setItem(key,wireJSON(next));
        config=next;
        shell.configure(next.layout);
    };
    api.validateSettings=validate;
    api.applySettings=apply;select.onchange=()=>{display();log('profile','selected',{profile:select.value,message:'查看参数档 '+select.value})};
    toggle.onchange=()=>apply({...config,logging:toggle.checked});
    try{apply(passiveJSON(localStorage.getItem(key))||config,false)}catch{apply(config,false);log('settings','invalid')}
    button(box,'另存为 / 修改',()=>{
        const name=api.prompt('输入档名，使用原名可修改自定义档',select.value==='medium'?'':select.value);
        if(!name)return;
        if(Object.hasOwn(config.profiles,name)&&!api.ask('覆盖此自定义档？'))return;
        const profile=Object.fromEntries(keys.map((k,i)=>[k,Number(fields[i].value)]));
        apply({...config,profiles:{...config.profiles,[name]:profile}});
        log('profile','saved',{profile:name,message:'自定义档保存 '+keys.map(k=>k+'='+profile[k]).join(' ')});
        select.value=name;display();say('已保存 · '+name+'，点击激活切换');
    });
    button(box,'激活',()=>{apply({...config,active:select.value});log('profile','activated',{profile:config.active,message:'已激活 '+config.active})});
    document.getElementById('ab2-export-log').onclick=()=>api.run('log-export',async()=>{
        const rows=await audit.list();
        prepare(rows.map(r=>wireJSON(r)+'\n').join(''),'AutoBackup.jsonl');
    });

    const prefsKey='AutoBackup2.table';
    const prefs=api.prefs={replace:false,load:false,remove:true,size:10};
    try{
        const p=passiveJSON(localStorage.getItem(prefsKey));
        for(const k of ['replace','load','remove'])if(typeof p?.[k]==='boolean')prefs[k]=p[k];
        if(Number.isInteger(p?.size)&&p.size>=1&&p.size<=200)prefs.size=p.size;
    }catch(e){log('table','defaults',{message:e.message})}
    const persist=()=>localStorage.setItem(prefsKey,wireJSON(prefs));
    el(document.head,'style',`
    :is(#ab2-shell,#ab2-native-overlay-host) .ab2-table{width:100%;table-layout:fixed;border-collapse:collapse;font-size:14px;line-height:1.35;margin:5px 0}
    :is(#ab2-shell,#ab2-native-overlay-host) .ab2-table :is(td,th){padding:4px 3px;text-align:left;border-bottom:1px solid #555;vertical-align:middle}
    :is(#ab2-shell,#ab2-native-overlay-host) .ab2-table label{display:inline-flex;margin:0 3px;vertical-align:middle}
    :is(#ab2-shell,#ab2-native-overlay-host) .ab2-table th{background:#303030;color:#ddd}
    :is(#ab2-shell,#ab2-native-overlay-host) .ab2-table tr:hover{background:#222}
    :is(#ab2-shell,#ab2-native-overlay-host) .ab2-table button,:is(#ab2-shell,#ab2-native-overlay-host) .ab2-footer button{padding:3px 6px!important;margin:1px;font:inherit;line-height:1.35;background:#383838;border:1px solid #666;color:white;min-width:0}
    :is(#ab2-shell,#ab2-native-overlay-host) button.ab2-blue{background:#235aae;border-color:#527dd3}
    :is(#ab2-shell,#ab2-native-overlay-host) button.ab2-red{background:#a0222b;border-color:#d15357}
    :is(#ab2-shell,#ab2-native-overlay-host) button.ab2-light{background:transparent;color:#b1cae9;border-color:transparent;padding:2px!important;font-size:13px}
    :is(#ab2-shell,#ab2-native-overlay-host) button.ab2-star{color:#ffcf57;background:transparent;border:0;padding:0!important}
    :is(#ab2-shell,#ab2-native-overlay-host) .ab2-table button:hover,:is(#ab2-shell,#ab2-native-overlay-host) .ab2-footer button:hover{filter:brightness(1.4);text-decoration:underline}
    :is(#ab2-shell,#ab2-native-overlay-host) .ab2-table button:disabled,:is(#ab2-shell,#ab2-native-overlay-host) .ab2-footer button:disabled{opacity:.45;cursor:default}
    :is(#ab2-shell,#ab2-native-overlay-host) .ab2-clip{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
    :is(#ab2-shell,#ab2-native-overlay-host) .ab2-end{float:right;margin-left:4px}
    :is(#ab2-shell,#ab2-native-overlay-host) .ab2-footer{display:flex;align-items:center;gap:4px;flex-wrap:wrap;font-size:14px;margin:6px 0}
    :is(#ab2-shell,#ab2-native-overlay-host) .ab2-footer input[type=number]{width:4em;min-width:0;text-align:center}
    :is(#ab2-shell,#ab2-native-overlay-host) .ab2-table .ab2-latest{color:#67e883}
    :is(#ab2-shell,#ab2-native-overlay-host) .ab2-table .ab2-clock{color:#ffa0cf}
    @media(max-width:1000px){:is(#ab2-shell,#ab2-native-overlay-host) .ab2-table{min-width:710px}}
    `);
    const pages={loaded:1,implicit:1};
    api.table=(box,rows,library,refresh,save,load,preview)=>{
        const loaded=library==='loaded',can=game.allowed(),selected=new Set();
        const tool=(parent,label,fn,cls='',id)=>{
            const b=button(parent,label,fn,id);b.className=cls;return b;
        };
        if(!can)el(box,'div','当前页面不可新建或覆盖进度，已有独立槽仍可读取或导出。').style.color='#ff7070';
        const bar=el(box,'div');bar.className='ab2-footer';
        const query=el(bar,'input');query.placeholder='标题、备注、天数、日期';query.type='search';query.dataset.label='筛选';
        button(bar,'刷新',refresh,'ab2-'+library+'-refresh');
        const scroll=el(box,'div');scroll.style.overflowX='auto';
        const table=el(scroll,'table');table.className='ab2-table';
        const top=el(el(table,'thead'),'tr');
        for(const [name,width] of [['#',78],['保存/加载',116],['ID/名称',119],['描述',0]]){
            const th=el(top,'th',name);if(width)th.style.width=width+'px';
        }
        const body=el(table,'tbody'),stamp=h=>h.savedAt||h.createdAt;
        const latest=rows.reduce((a,b)=>!a||stamp(b)>stamp(a)?b:a,null);
        async function remove(items){
            const pending=items.filter(h=>!h.pin);
            if(!pending.length)throw Error('请先选择未固定的存档');
            if((prefs.remove||pending.some(h=>h.protection))&&!api.ask('确认删除 '+pending.length+' 条独立记录？星标项会保留。'))return false;
            await store.commit(pending.map(header=>({header,expected:header.rev,remove:true})));
            log('delete','removed',{count:pending.length,skipped:items.length-pending.length,message:'已删除独立记录，跳过星标 '+(items.length-pending.length)+' 条'});
            await refresh();
        }
        async function get(h){
            const r=await store.read(h.backupId);
            if(r.header?.rev!==h.rev)throw Error('记录已变化，请刷新');
            return r.body;
        }
        const bottom=el(box,'div');bottom.className='ab2-footer';
        tool(bottom,loaded?'新建独立存档':'保存当前进度',save,'',loaded?'ab2-loaded-new':'ab2-library-save').disabled=!can;
        tool(bottom,'另存为…',async signal=>{
            const chosen=[...selected].map(h=>({header:h,read:()=>get(h)}));
            if(!chosen.length)throw Error('请先选择存档');
            prepare((await api.archive().pack(chosen,{},[],{signal})).bytes,'AutoBackup-selected.zip');
        },'',loaded?'ab2-selected-save':'ab2-implicit-selected-save').title='导出所选无损 ZIP';
        if(loaded)tool(bottom,'读取外部文件…',()=>{
            shell.open('restore');document.getElementById('ab2-native-restore-file').click();
        }).title='选择 .save 导入独立库';
        tool(bottom,'删除所选',()=>remove([...selected]),'ab2-red','ab2-'+library+'-delete').style.marginLeft='auto';
        tool(bottom,'全部删除（跳过固定项）',()=>remove(rows),'ab2-red');
        const pager=el(box,'div','页数：');pager.className='ab2-footer';
        const prev=tool(pager,'<',()=>go(pages[library]-1),'ab2-blue','ab2-'+library+'-prev');
        function number(label,value,max){
            const n=el(pager,'input');n.type='number';n.min=1;n.max=max;n.value=value;n.dataset.label=label;return n;
        }
        const num=number('页码',1,1),next=tool(pager,'>',()=>go(pages[library]+1),'ab2-blue','ab2-'+library+'-next');
        const total=el(pager,'span');pager.append(' 每页存档个数：');
        const size=number('每页存档个数',prefs.size,200);
        num.onchange=()=>go(+num.value);
        size.onchange=()=>{prefs.size=Math.min(200,Math.max(1,Math.trunc(+size.value)));size.value=prefs.size;persist();go(1)};
        const switches=el(box,'div','操作时需要确认：');switches.className='ab2-footer';
        for(const [k,label] of [['replace','覆盖'],['load','读取'],['remove','删除']]){
            const c=check(switches,label,prefs[k]);c.id=(loaded?'ab2-confirm-':'ab2-implicit-confirm-')+k;
            c.onchange=()=>{prefs[k]=c.checked;persist()};
        }
        function go(n){
            const filtered=rows.filter(h=>[h.title,h.note,h.day,h.passage,h.character,h.saveId,new Date(stamp(h)).toLocaleString()].join(' ').includes(query.value));
            const count=Math.max(1,Math.ceil(filtered.length/prefs.size));
            const page=pages[library]=Math.min(count,Math.max(1,Math.trunc(n)));
            log('pagination','render',{count:filtered.length,target:library,message:'第 '+page+' / '+count+' 页，每页 '+prefs.size+' 条'});
            num.value=page;num.max=count;prev.disabled=page===1;next.disabled=page===count;
            total.textContent='共 '+count+' 页 · '+filtered.length+' 条';
            body.replaceChildren();
            const first=(page-1)*prefs.size;
            for(const h of filtered.slice(first,first+prefs.size)){
                const tr=el(body,'tr');tr.dataset.record=h.backupId;
                async function update(fields,payload){
                    await store.commit([{header:{...h,...fields},expected:h.rev,body:payload}]);await refresh();
                }
                const slot=el(tr,'td',String(rows.indexOf(h)+1));
                const pick=check(slot,'',selected.has(h));pick.dataset.label='选择独立档';
                pick.onchange=()=>pick.checked?selected.add(h):selected.delete(h);
                tool(slot,h.pin?'★':'☆',()=>update({pin:!h.pin}),'ab2-star').title=h.pin?'取消固定':'固定';
                const pair=el(tr,'td');
                if(loaded)tool(pair,'保存',()=>{
                    if((prefs.replace||h.pin)&&!api.ask('用当前进度覆盖此独立槽？'))return false;
                    return update({createdAt:Date.now(),external:false,sha256:null,trustedHash:null},game.capture());
                }).disabled=!can;
                tool(pair,'读取',()=>load(h),'ab2-blue');
                const name=el(tr,'td');
                const rename=tool(name,h.note||h.character||h.saveId||h.backupId.slice(0,8),()=>{
                    const note=api.prompt('修改存档名称或备注',h.note||h.character||'');
                    return note===null?false:update({note:note.slice(0,120)});
                },'ab2-light ab2-clip');
                rename.dataset.label='重命名';rename.title='点击重命名 · '+h.backupId;
                el(name,'small',h.saveId||h.backupId.slice(0,8)).className='ab2-clip';
                const desc=el(tr,'td'),end=el(desc,'span');end.className='ab2-end';
                tool(end,'预览',async()=>preview(await get(h),desc,h),'ab2-light');
                tool(end,'导出 .save',async signal=>{
                    if(!api.ask('原版 .save 会压平复杂数组属性和共享引用。无损换机请使用 ZIP。继续？'))return false;
                    const payload=await get(h);signal.throwIfAborted();
                    prepare(payload.bytes||game.exportSave(payload),'AutoBackup.save');
                },'ab2-light');
                tool(end,'删除',()=>remove([h]),'ab2-red').disabled=!!h.pin;
                const text=[h.title,!h.title.endsWith(h.passage||'')?h.passage:''].filter(Boolean).join(' · ');
                const title=el(desc,'span',text);title.title=text;title.className='ab2-clip';
                const date=el(desc,'span',new Date(stamp(h)).toLocaleString());
                if(h===latest)date.className='ab2-latest';
                el(desc,'span',' ('+(h.gameTime||'旧档，请预览')+')').className='ab2-clock';
            }
        }
        query.onchange=()=>{selected.clear();go(1)};
        go(pages[library]);
    };
}
