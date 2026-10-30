function installImplicitManager(host, api, parent) {
    const doc=host.document,settings=doc.createElement('details');settings.id='ab2-settings';parent.appendChild(settings);
    function node(tag,text,container){const item=doc.createElement(tag);if(text!==undefined)item.textContent=text;container?.appendChild(item);return item;}
    node('summary','AutoBackup 设置',settings);
    const openButton=node('button','隐式备份管理',settings);openButton.type='button';openButton.id='ab2-library-open';
    const style=node('style',undefined,settings);
    style.textContent='#ab2-library-dialog{font:inherit;color:#eee;background:#222;border:1px solid #888;max-width:96vw;width:48em;max-height:85vh;overflow:auto;overflow-wrap:anywhere;box-sizing:border-box}#ab2-library-dialog *{box-sizing:border-box}#ab2-library-dialog button,#ab2-library-dialog input,#ab2-library-dialog select{font:inherit;max-width:100%}#ab2-library-dialog fieldset{min-width:0;margin:.5em 0}#ab2-library-dialog button{margin:.2em;white-space:normal}#ab2-library-dialog label{display:block}#ab2-library-dialog pre{white-space:pre-wrap;overflow-wrap:anywhere}#ab2-library-dialog::backdrop{background:#0009}';
    let dialog,message,list,detail,refreshButton,moreButton,pinButton,prepareButton,downloadButton,filter,reasonFilter;
    let entries=[],cursor=null,record=null,prepared=null,busy=false,disposed=false,generation=0,controller=null;
    function say(text){if(message)message.textContent=text;}
    function describe(result){return result.code+(result.details?.reason?'：'+result.details.reason:'');}
    const statusText=value=>({ready:'正常主体已验证','pending-attachment':'正常主体已验证，链附件待补',staged:'暂存，尚未发布',invalid:'元数据校验失败'}[value]||'未知状态');
    const chainText=value=>({absent:'无回溯附件','required-unavailable':'等待回溯链附件'}[value]||'附件状态未知');
    const reasonText=value=>value==='manual'?'手动备份':'未知原因';
    function release(){if(prepared)api.releaseNativeExport(prepared.handle);prepared=null;}
    function alive(ticket){return !disposed&&dialog?.open&&ticket===generation;}
    function close(){++generation;controller?.abort();controller=null;busy=false;release();record=null;entries=[];cursor=null;dialog?.close();dialog?.remove();dialog=null;openButton.focus();}
    function button(text,container,id,action){const item=node('button',text,container);item.type='button';item.id=id;item.onclick=action;return item;}
    function controls(){
        if(!dialog)return;
        refreshButton.disabled=busy;moreButton.disabled=busy||!cursor||entries.length>=500;
        pinButton.disabled=busy||!record;prepareButton.disabled=busy||!record;downloadButton.disabled=busy||!prepared;
        pinButton.textContent=record?.pinned?'取消固定':'固定此条目';
    }
    function renderList(){
        if(!list)return;list.replaceChildren();
        const wanted=filter.value.trim(),reason=reasonFilter.value;
        const shown=entries.filter(entry=>(!wanted||(entry.profileRef?.profileId||'').includes(wanted))&&(!reason||entry.reason===reason));
        node('p','已加载 '+entries.length+' 条，本页筛选显示 '+shown.length+' 条；仅筛选已加载页面。'+(entries.length>=500?'已达本页500条技术上限；全库筛选仍待实现。':''),list);
        for(const entry of shown){
            const item=node('fieldset',undefined,list);item.dataset.backupId=entry.backupId;
            node('legend',(entry.createdAt||'时间未知')+' · '+entry.backupId,item);
            node('p','角色：'+(entry.profileRef?.profileId||'未绑定')+'；原因：'+reasonText(entry.reason)+'；大小：'+(entry.payloadBytes??'?')+' 字节',item);
            node('p','状态：'+statusText(entry.status)+'；'+chainText(entry.attachmentState)+'；'+(entry.pinned?'已固定':'未固定')+'；条目版本：'+(entry.revision??'?')+'；正文待回读验证',item);
            const view=button('查看详情',item,'ab2-library-view-'+entry.backupId,()=>{void inspect(entry.backupId);});view.disabled=busy;
        }
        controls();
    }
    function showRecord(value){
        record=value;detail.textContent=value?[
            '详情：正常存档主体已回读并通过格式/哈希检查',value.backupId,
            '时间：'+value.createdAt,'角色：'+(value.profileRef?.profileId||'未绑定'),'原因：'+reasonText(value.reason),
            '大小：'+value.payloadBytes+' 字节；历史：'+value.historyCount+' 帧；版本：'+value.revision,
            '状态：'+statusText(value.status)+'；'+chainText(value.attachmentState)+'；'+(value.pinned?'已固定':'未固定'),
            '正文 SHA-256：'+value.payloadSha256,
            value.status==='pending-attachment'?'链附件待补；此处只导出正常存档主体。':'正常主体独立，不依赖回溯模块。'
        ].join('\n'):'请选择条目并回读详情。';controls();
    }
    function start(){if(busy||!dialog?.open||disposed)return null;busy=true;controller=new host.AbortController();const ticket=++generation;renderList();controls();return ticket;}
    function finish(ticket){if(alive(ticket)){busy=false;controller=null;renderList();controls();}}
    async function load(append){
        const ticket=start();if(ticket===null)return;
        release();showRecord(null);if(!append){entries=[];cursor=null;renderList();}say('正在读取隐式备份列表。');
        try{
            const result=await api.listImplicit({limit:100,cursor:append?cursor:null});if(!alive(ticket))return;
            if(!result.ok){say('列表读取失败：'+describe(result));return;}
            const known=new Set(entries.map(entry=>entry.backupId));
            entries=entries.concat(result.value.entries.filter(entry=>!known.has(entry.backupId))).slice(0,500);cursor=result.value.nextCursor;
            say('列表已读取；正文有效性请在详情中回读确认。');
        }catch(e){if(alive(ticket))say('列表读取失败：'+e.message);}finally{finish(ticket);}
    }
    async function inspect(id){
        const ticket=start();if(ticket===null)return;release();showRecord(null);say('正在回读条目。');
        try{const result=await api.readImplicit(id);if(!alive(ticket))return;
            if(!result.ok){say('条目回读失败：'+describe(result));return;}showRecord(result.value.record);say('正常存档主体已验证；未执行恢复。');
        }catch(e){if(alive(ticket))say('条目回读失败：'+e.message);}finally{finish(ticket);}
    }
    async function pin(){
        if(!record)return;const ticket=start();if(ticket===null)return;release();
        try{const result=await api.setImplicitPinned({backupId:record.backupId,expectedRevision:record.revision,pinned:!record.pinned},{signal:controller.signal});if(!alive(ticket))return;
            if(!result.ok){showRecord(null);say('固定状态更新失败，请重新读取详情：'+describe(result));return;}
            showRecord(result.value);entries=entries.map(entry=>entry.backupId===record.backupId?Object.assign({},entry,{pinned:record.pinned,revision:record.revision}):entry);
            say((record.pinned?'已固定':'已取消固定')+'，元数据提交后已回读确认。');
        }catch(e){if(alive(ticket)){showRecord(null);say('固定状态更新失败：'+e.message);}}finally{finish(ticket);}
    }
    async function prepare(){
        if(!record)return;const ticket=start();if(ticket===null)return;release();say('正在重新验证并准备正常存档。');
        try{const result=await api.prepareNativeExport(record.backupId);
            if(!alive(ticket)){if(result.ok)api.releaseNativeExport(result.value.handle);return;}
            if(!result.ok){say('导出准备失败：'+describe(result));return;}prepared=result.value;say('正常 .save 已准备，实际 '+prepared.byteCount+' 字节；请再点击下载，尚未请求落盘。');
        }catch(e){if(alive(ticket))say('导出准备失败：'+e.message);}finally{finish(ticket);}
    }
    function open(){
        if(disposed||dialog?.open)return;
        dialog=node('dialog',undefined,doc.body);dialog.id='ab2-library-dialog';dialog.setAttribute('aria-labelledby','ab2-library-title');
        if(typeof dialog.showModal!=='function'){dialog.remove();dialog=null;node('p','当前浏览器不支持管理页所需的独立对话框。',settings);return;}
        node('h2','隐式备份管理',dialog).id='ab2-library-title';
        button('关闭',dialog,'ab2-library-close',close);
        message=node('p','',dialog);message.id='ab2-library-message';message.setAttribute('role','status');message.setAttribute('aria-live','polite');
        const profileLabel=node('label','角色ID（仅筛选已加载条目）',dialog);filter=node('input',undefined,profileLabel);filter.type='search';filter.id='ab2-library-filter';filter.oninput=renderList;
        const reasonLabel=node('label','原因（仅筛选已加载条目）',dialog);reasonFilter=node('select',undefined,reasonLabel);reasonFilter.id='ab2-library-reason';
        node('option','全部原因',reasonFilter).value='';node('option','手动记录',reasonFilter).value='manual';reasonFilter.onchange=renderList;
        refreshButton=button('刷新列表',dialog,'ab2-library-refresh',()=>{void load(false);});moreButton=button('下一页',dialog,'ab2-library-more',()=>{void load(true);});
        list=node('div',undefined,dialog);list.id='ab2-library-list';detail=node('pre',undefined,dialog);detail.id='ab2-library-detail';
        pinButton=button('固定此条目',dialog,'ab2-library-pin',()=>{void pin();});prepareButton=button('准备正常存档导出',dialog,'ab2-library-prepare',()=>{void prepare();});
        downloadButton=button('下载正常 .save',dialog,'ab2-library-download',()=>{
            if(!prepared)return;const result=api.requestNativeDownload(prepared.handle);say(result.ok?'已请求浏览器下载 '+result.value.filename+'；请在下载列表确认落盘。':'下载请求失败：'+describe(result));
        });
        node('p','恢复、删除和自动保留尚未实现；本页不修改原生槽位。',dialog);
        dialog.oncancel=event=>{event.preventDefault();close();};dialog.onclose=()=>{if(dialog&&!dialog.open)close();};dialog.showModal();showRecord(null);void load(false);
    }
    openButton.onclick=open;
    return {dispose:function(){disposed=true;close();settings.remove();}};
}
