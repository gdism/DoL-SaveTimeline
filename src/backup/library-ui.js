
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
        return {profiles,active:data.active,logging:data.logging!==false}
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
        config=c;const p=config.profiles[config.active]||medium;
        for(const k of Object.keys(api.budget))api.budget[k]=p[k];
        Object.assign(api.demoLimits,{page:p.page,bytes:p.bytes,document:p.document});
        toggle.checked=config.logging;
        select.replaceChildren();
        for(const name of ['medium',...Object.keys(config.profiles)])el(select,'option',name).value=name;
        select.value=config.active;display();activeLabel.textContent='当前生效 · '+config.active+'（重启后保留）';
    }
    api.validateSettings=validate;
    api.applySettings=apply;select.onchange=display;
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
    button(box,'激活',()=>apply({...config,active:select.value}));
    document.getElementById('ab2-export-log').onclick=()=>api.run('log-export',async()=>{
        const rows=await audit.list();
        prepare(rows.map(r=>wireJSON(r)+'\n').join(''),'AutoBackup.jsonl');
    });
    async function remove(rows,refresh){
        if(!rows.length||!api.ask('确认删除 '+rows.length+' 条独立记录？'))return log('delete','cancelled');
        if(rows.some(h=>h.pin||h.protection)&&!api.ask('包含星标或保护记录，删除后无法撤回。仍要删除？'))return log('delete','protected');
        log('delete','confirmed');await store.commit(rows.map(header=>({header,expected:header.rev,remove:true})));await refresh();
    }
    api.page=(box,list,rows,render,refresh)=>{
        const tools=el(box,'div');box.insertBefore(tools,list);
        const query=el(tools,'input');query.placeholder='标题、备注、天数、日期';
        let page=0;const selected=new Set();
        function draw(){
            list.replaceChildren();selected.clear();
            const results=rows.filter(h=>[h.title,h.note,h.day,new Date(h.createdAt).toLocaleString()].join(' ').includes(query.value));
            for(const h of results.slice(page*10,page*10+10)){
                const c=check(list,'选择',false);c.onchange=()=>c.checked?selected.add(h):selected.delete(h);
                render(h)
            }
            if(page)button(list,'上一页',()=>{page--;draw()});
            if((page+1)*10<results.length)button(list,'下一页',()=>{page++;draw()});
        }
        query.oninput=()=>{page=0;draw()};
        button(tools,'删除所选',()=>remove([...selected],refresh),'ab2-'+(box===s.loadedPanel?'loaded':'implicit')+'-delete');
        button(tools,'导出所选 ZIP',async signal=>{
            const rows=[...selected].map(h=>({header:h,read:async()=>{const r=await store.read(h.backupId);if(r.header.rev!==h.rev)throw Error('选择已变化');return r.body}}));
            if(!rows.length)throw Error('请先选择存档');
            prepare((await api.archive().pack(rows,{},[],{signal})).bytes,'AutoBackup-selected.zip');
        });
        draw();
    };
    api.manage=(box,h,refresh)=>{
        async function change(fields,body){
            await store.commit([{header:{...h,...fields},expected:h.rev,body}]);await refresh()
        }
        if(h.note)el(box,'span',h.note);
        button(box,h.pin?'★ 取消固定':'☆ 固定',()=>change({pin:!h.pin}));
        button(box,'重命名 / 备注',()=>{
            const title=prompt('存档名称',h.title);if(!title)return;
            const note=prompt('备注',h.note||'');if(note!==null)return change({title,note});
        });
        if(h.library==='loaded')button(box,'覆盖',()=>{
            if(api.ask(h.pin?'这是星标档，仍要覆盖？':'用当前局覆盖此独立档？'))return change({external:false,sha256:null,createdAt:Date.now()},game.capture())
        });
        button(box,'删除',()=>remove([h],refresh));
    };
}

