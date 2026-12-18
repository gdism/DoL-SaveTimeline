function installImplicitManager(host, api, parent) {
    const doc=host.document,settings=doc.createElement('details');settings.id='ab2-settings';parent.appendChild(settings);
    function node(tag,text,container){const item=doc.createElement(tag);if(text!==undefined)item.textContent=text;container?.appendChild(item);return item;}
    node('summary','AutoBackup 设置',settings);
    const openButton=node('button','隐式备份管理',settings);openButton.type='button';openButton.id='ab2-library-open';
    const style=node('style',undefined,settings);
    style.textContent='#ab2-library-dialog{font:inherit;color:#eee;background:#222;border:1px solid #888;max-width:96vw;width:48em;max-height:85vh;overflow:auto;overflow-wrap:anywhere;box-sizing:border-box}#ab2-library-dialog *{box-sizing:border-box}#ab2-library-dialog button,#ab2-library-dialog input,#ab2-library-dialog select{font:inherit;max-width:100%}#ab2-library-dialog fieldset{min-width:0;margin:.5em 0}#ab2-library-dialog button{margin:.2em;white-space:normal}#ab2-library-dialog label{display:block}#ab2-library-dialog pre{white-space:pre-wrap;overflow-wrap:anywhere}#ab2-library-dialog::backdrop{background:#0009}';
    let dialog,inlineMode=false,inlineOpen=false,message,list,detail,refreshButton,moreButton,pinButton,prepareButton,downloadButton,filter,reasonFilter,saveButton,retryButton,abandonButton,manualMessage,queryButton,normalButton,deleteButton,confirmDeleteButton,keepButton,deleteDetail;
    let entries=[],cursor=null,record=null,prepared=null,busy=false,disposed=false,generation=0,controller=null;
    let queryMode=false,queryDirty=false,queryFilters=null,queryScanned=0,queryLoaded=false;
    let deleteIntent=null;
    let batchPrepareButton,batchConfirmButton,batchKeepButton,batchCancelButton,batchSelectAll,batchCount,batchDetail,batchResult,batchIntent=null,batchRunning=false;
    const selected=new Map();
    function say(text){if(message)message.textContent=text;}
    function describe(result){return result.code+(result.details?.reason?'：'+result.details.reason:'');}
    const statusText=value=>({ready:'正常主体已验证','pending-attachment':'正常主体已验证，链附件待补',staged:'暂存，尚未发布',invalid:'元数据校验失败'}[value]||'未知状态');
    const chainText=value=>({absent:'无回溯附件','required-unavailable':'等待回溯链附件','stored-verified':'附件完成记录已保存，完整性须回读核验'}[value]||'附件状态未知');
    const reasonText=value=>value==='manual'?'手动备份':'未知原因';
    function release(){if(prepared)api.releaseNativeExport(prepared.handle);prepared=null;}
    function isOpen(){return inlineMode?inlineOpen:!!dialog?.open;}
    function alive(ticket){return !disposed&&isOpen()&&ticket===generation;}
    function close(skipFocus){++generation;controller?.abort();controller=null;busy=false;batchRunning=false;selected.clear();batchIntent=null;release();record=null;deleteIntent=null;entries=[];cursor=null;queryMode=false;queryDirty=false;queryFilters=null;queryScanned=0;queryLoaded=false;if(dialog&&!inlineMode&&typeof dialog.close==='function')dialog.close();dialog?.remove();dialog=null;inlineOpen=false;inlineMode=false;if(!skipFocus)openButton.focus?.();}
    function clearDelete(){deleteIntent=null;if(deleteDetail)deleteDetail.textContent='';if(confirmDeleteButton)confirmDeleteButton.hidden=true;if(keepButton)keepButton.hidden=true;}
    function clearBatch(clearSelection=true){batchIntent=null;if(clearSelection){selected.clear();for(const check of list?.querySelectorAll('input[type=checkbox]')||[])check.checked=false;}if(batchDetail)batchDetail.textContent='';if(batchConfirmButton)batchConfirmButton.hidden=true;if(batchKeepButton)batchKeepButton.hidden=true;}
    function shownEntries(){const wanted=filter.value.trim(),reason=reasonFilter.value;return queryMode?entries:entries.filter(entry=>(!wanted||(entry.profileRef?.profileId||'').includes(wanted))&&(!reason||entry.reason===reason));}
    function selectable(entry){return entry.attachmentState!=='stored-verified'&&entry.pinned===false&&entry.reason==='manual'&&['ready','pending-attachment'].includes(entry.status)&&typeof entry.recordSha256==='string'&&Number.isSafeInteger(entry.revision)&&entry.revision>0;}
    function button(text,container,id,action){const item=node('button',text,container);item.type='button';item.id=id;item.onclick=action;return item;}
    function controls(){
        if(!dialog)return;
        const manual=api.inspectManualImplicit(),state=manual.ok?manual.value:null;
        const available=!!host.State?.history?.length&&typeof host.Engine?.isIdle==='function'&&host.Engine.isIdle()&&
            !host.State.variables?.ironmanmode&&!host.State.variables?.replayScene&&!host.Story?.get?.(host.State.passage)?.tags?.includes('nosave');
        saveButton.disabled=busy||!state||state.busy||state.pending||!available;
        retryButton.disabled=busy||!state?.pending||state.busy;abandonButton.disabled=retryButton.disabled;
        retryButton.hidden=!state?.pending;abandonButton.hidden=!state?.pending;
        manualMessage.textContent=state?.pending?'当前请求 '+state.requestId+'；采集时间 '+state.capturedAt+'。'+(state.busy?'正在处理。':'重试复用这次已采集的数据，不会改成最新进度。'):
            '保存点击时的完整原生历史，仅写本mod隐式库。'+(!available?'当前进度不可采集，请等待游戏空闲或切换至允许保存的状态。':'');
        filter.disabled=busy;reasonFilter.disabled=busy;queryButton.disabled=busy;normalButton.disabled=busy;normalButton.hidden=!queryMode;
        refreshButton.disabled=busy||queryDirty;moreButton.disabled=busy||queryDirty||!cursor||!queryMode&&entries.length>=500;
        moreButton.textContent=queryMode?'下一批':'下一页';
        pinButton.disabled=busy||!record;prepareButton.disabled=busy||!record;downloadButton.disabled=busy||!prepared;
        pinButton.textContent=record?.pinned?'取消固定':'固定此条目';
        deleteButton.disabled=busy||!record||record.pinned;
        confirmDeleteButton.disabled=busy||!deleteIntent;keepButton.disabled=busy;
        const eligible=shownEntries().filter(selectable),chosen=eligible.filter(entry=>selected.has(entry.backupId)).length;
        batchSelectAll.disabled=busy||queryDirty||!eligible.length||eligible.length>100;batchSelectAll.checked=!!eligible.length&&chosen===eligible.length;batchSelectAll.indeterminate=chosen>0&&chosen<eligible.length;
        batchCount.textContent='已选择 '+selected.size+' 条；仅限当前可见条目，每批最多100条。'+(eligible.length>100?'可选条目超过100条，请逐项选择或缩小筛选范围。':'');
        batchPrepareButton.disabled=busy||queryDirty||!selected.size;batchConfirmButton.disabled=busy||!batchIntent;batchKeepButton.disabled=busy;
        batchCancelButton.hidden=!batchRunning;batchCancelButton.disabled=!batchRunning||!!controller?.signal.aborted;
    }
    function renderList(){
        if(!list)return;list.replaceChildren();
        const shown=shownEntries();
        node('p',queryMode?'全库查询：累计扫描 '+queryScanned+' 条；本批匹配 '+shown.length+' 条。'+(queryDirty?'条件或数据已变化，仍显示上次结果；请重新查询。':!queryLoaded?'尚未取得本批查询结果，不能据此判断全库是否有匹配。':cursor?'后面仍有数据，请点下一批继续；本批为空不表示全库无匹配。':'已遍历到查询末尾。'):
            '已加载 '+entries.length+' 条，本页筛选显示 '+shown.length+' 条；仅筛选已加载页面。'+(entries.length>=500?'已达普通列表500条显示上限，可使用全库查询。':''),list);
        for(const entry of shown){
            const item=node('fieldset',undefined,list);item.dataset.backupId=entry.backupId;
            node('legend',(entry.createdAt||'时间未知')+' · '+entry.backupId,item);
            node('p','角色：'+(entry.profileRef?.profileId||'未绑定')+'；原因：'+reasonText(entry.reason)+'；大小：'+(entry.payloadBytes??'?')+' 字节',item);
            node('p','状态：'+statusText(entry.status)+'；'+chainText(entry.attachmentState)+'；'+(entry.pinned?'已固定':'未固定')+'；条目版本：'+(entry.revision??'?')+'；正文待回读验证',item);
            const label=node('label','批量选择此条目',item),check=node('input',undefined,label);check.type='checkbox';check.id='ab2-library-select-'+entry.backupId;
            check.checked=selected.has(entry.backupId);check.disabled=busy||queryDirty||!selectable(entry);
            check.onchange=()=>{
                if(busy)return;clearBatch(false);clearDelete();
                if(check.checked){if(selected.size>=100){check.checked=false;say('每批最多100条，请先减少选择。');}else selected.set(entry.backupId,Object.assign({},entry));}
                else selected.delete(entry.backupId);controls();
            };
            const view=button('查看详情',item,'ab2-library-view-'+entry.backupId,()=>{void inspect(entry.backupId);});view.disabled=busy;
        }
        controls();
    }
    function showRecord(value){
        clearDelete();record=value;detail.textContent=value?[
            '详情：正常存档主体已回读并通过格式/哈希检查',value.backupId,
            '时间：'+value.createdAt,'角色：'+(value.profileRef?.profileId||'未绑定'),'原因：'+reasonText(value.reason),
            '大小：'+value.payloadBytes+' 字节；历史：'+value.historyCount+' 帧；版本：'+value.revision,
            '状态：'+statusText(value.status)+'；'+chainText(value.attachmentState)+'；'+(value.pinned?'已固定':'未固定'),
            '正文 SHA-256：'+value.payloadSha256,
            value.status==='pending-attachment'?'链附件待补；此处只导出正常存档主体。':'正常主体独立，不依赖回溯模块。'
        ].join('\n'):'请选择条目并回读详情。';controls();
    }
    function start(){if(busy||!isOpen()||disposed)return null;busy=true;controller=new host.AbortController();const ticket=++generation;renderList();controls();return ticket;}
    function finish(ticket){if(alive(ticket)){busy=false;controller=null;renderList();controls();}}
    async function load(append){
        const ticket=start();if(ticket===null)return;
        clearBatch();
        if(queryMode){queryLoaded=false;if(!append)queryScanned=0;}
        release();showRecord(null);if(!append){entries=[];cursor=null;renderList();}say('正在读取隐式备份列表。');
        try{
            const result=queryMode?await api.queryImplicit(Object.assign({limit:100,cursor:append?cursor:null},queryFilters),{signal:controller.signal}):
                await api.listImplicit({limit:100,cursor:append?cursor:null});if(!alive(ticket))return;
            if(!result.ok){say('列表读取失败：'+describe(result));return;}
            if(queryMode){entries=result.value.entries;queryScanned=(append?queryScanned:0)+result.value.scannedCount;queryLoaded=true;}
            else{const known=new Set(entries.map(entry=>entry.backupId));entries=entries.concat(result.value.entries.filter(entry=>!known.has(entry.backupId))).slice(0,500);}
            cursor=result.value.nextCursor;
            say((queryMode?'全库查询批次已读取；各批读取时核验，不是全库同一时刻的快照。':'列表已读取；')+'正文有效性请在详情中回读确认。');
        }catch(e){if(alive(ticket))say('列表读取失败：'+e.message);}finally{finish(ticket);}
    }
    async function inspect(id){
        const ticket=start();if(ticket===null)return;clearBatch();release();showRecord(null);say('正在回读条目。');
        try{const result=await api.readImplicit(id);if(!alive(ticket))return;
            if(!result.ok){say('条目回读失败：'+describe(result));return;}showRecord(result.value.record);say('正常存档主体已验证；未执行恢复。');
        }catch(e){if(alive(ticket))say('条目回读失败：'+e.message);}finally{finish(ticket);}
    }
    async function pin(){
        if(!record)return;const ticket=start();if(ticket===null)return;clearBatch();clearDelete();release();
        try{const result=await api.setImplicitPinned({backupId:record.backupId,expectedRevision:record.revision,pinned:!record.pinned},{signal:controller.signal});if(!alive(ticket))return;
            if(!result.ok){showRecord(null);say('固定状态更新失败，请重新读取详情：'+describe(result));return;}
            showRecord(result.value);entries=entries.map(entry=>entry.backupId===record.backupId?Object.assign({},entry,{pinned:record.pinned,revision:record.revision,recordSha256:record.recordSha256}):entry);
            say((record.pinned?'已固定':'已取消固定')+'，元数据提交后已回读确认。');
        }catch(e){if(alive(ticket)){showRecord(null);say('固定状态更新失败：'+e.message);}}finally{finish(ticket);}
    }
    async function prepare(){
        if(!record)return;const ticket=start();if(ticket===null)return;clearBatch();clearDelete();release();say('正在重新验证并准备正常存档。');
        try{const result=await api.prepareNativeExport(record.backupId);
            if(!alive(ticket)){if(result.ok)api.releaseNativeExport(result.value.handle);return;}
            if(!result.ok){say('导出准备失败：'+describe(result));return;}prepared=result.value;say('正常 .save 已准备，实际 '+prepared.byteCount+' 字节；请再点击下载，尚未请求落盘。');
        }catch(e){if(alive(ticket))say('导出准备失败：'+e.message);}finally{finish(ticket);}
    }
    function askDelete(){
        if(busy||!record||record.pinned)return;
        clearBatch();
        deleteIntent=Object.freeze({backupId:record.backupId,expectedRevision:record.revision,requestId:record.requestId,expectedRecordSha256:record.recordSha256});
        deleteDetail.textContent='确认删除这份隐式备份？此操作不能撤回。\n'+record.backupId+'\n时间：'+record.createdAt+'；大小：'+record.payloadBytes+' 字节；条目版本：'+record.revision;
        confirmDeleteButton.hidden=false;keepButton.hidden=false;controls();confirmDeleteButton.focus();
    }
    async function remove(){
        if(!deleteIntent)return;const input=deleteIntent,ticket=start();if(ticket===null)return;clearDelete();release();say('正在核对条目版本并删除。');
        try{
            const result=await api.deleteImplicit(input,{signal:controller.signal});if(!alive(ticket))return;
            if(!result.ok){showRecord(null);say('删除未确认完成，请重新读取列表/详情：'+describe(result)+(result.details?.committed?'；事务已经提交，但回读未确认，不能据此认为没有删除。':''));return;}
            entries=entries.filter(entry=>entry.backupId!==input.backupId);if(queryMode)queryDirty=true;showRecord(null);
            say('条目已删除并回读确认。'+(result.value.payloadRemoved?'无其他引用的正常主体已回收。':'正常主体仍有其他或不确定引用，已保留。')+
                (queryMode?'请重新查询更新全库结果。':'')+(result.warnings?.length?'提示：'+result.warnings.map(item=>item.reason?item.reason+' '+(item.path||''):item.code).join('；'):''));
        }catch(error){if(alive(ticket)){showRecord(null);say('删除异常，请刷新核对实际结果：'+error.message);}}
        finally{finish(ticket);}
    }
    async function prepareBatch(){
        if(!selected.size)return;const chosen=Array.from(selected.values()),ticket=start();if(ticket===null)return;
        clearBatch(false);release();showRecord(null);batchResult.textContent='';batchRunning=true;controls();say('正在回读所选条目；尚未删除。');
        const signal=controller.signal;
        try{
            const rows=[],items=[];let bytes=0;
            for(const entry of chosen){
                if(signal.aborted){say('已取消准备，未发出批量删除。');return;}
                const read=await api.readImplicit(entry.backupId);if(!alive(ticket))return;
                if(signal.aborted){say('已取消准备，未发出批量删除。');return;}
                if(!read.ok){say('所选条目回读失败，未发出删除：'+describe(read));return;}
                const value=read.value.record;
                if(!selectable(value)||value.revision!==entry.revision||value.recordSha256!==entry.recordSha256){say('所选条目已变化，请刷新后重新选择；未发出删除。');return;}
                items.push(Object.freeze({backupId:value.backupId,requestId:value.requestId,expectedRevision:value.revision,expectedRecordSha256:value.recordSha256}));
                bytes+=value.payloadBytes;rows.push(value.backupId+'\n时间：'+value.createdAt+'；大小：'+value.payloadBytes+' 字节；版本：'+value.revision);
            }
            batchIntent=Object.freeze({items:Object.freeze(items)});
            batchDetail.textContent='确认删除以下 '+items.length+' 条隐式备份？此操作不能撤回。\n正常主体合计 '+bytes+' 字节；共享正文可能保留。\n逐项执行，失败或取消即停止，已删除项不会撤回。\n\n'+rows.join('\n\n');
            batchConfirmButton.hidden=false;batchKeepButton.hidden=false;say('删除清单已回读，请核对范围后确认。');batchConfirmButton.focus();
        }catch(error){if(alive(ticket))say('准备批量删除失败，未发出删除：'+error.message);}
        finally{if(alive(ticket))batchRunning=false;finish(ticket);}
    }
    async function removeBatch(){
        if(!batchIntent)return;const input=batchIntent,ticket=start();if(ticket===null)return;
        clearBatch();release();showRecord(null);batchRunning=true;controls();batchResult.textContent='';say('正在核验并逐项删除；取消不会撤回已删除项。');
        try{
            const result=await api.deleteImplicitBatch(input,{signal:controller.signal});if(!alive(ticket))return;
            const summary=result.ok?result.value:result.details?.summary;
            if(summary){
                const removed=new Set(summary.outcomes.filter(row=>row.status==='deleted').map(row=>row.backupId));
                entries=entries.filter(entry=>!removed.has(entry.backupId));if(queryMode)queryDirty=true;
                const labels={deleted:'已核验删除',failed:'未确认删除', 'committed-unverified':'已提交但未确认',unattempted:'本批未尝试'};
                batchResult.textContent='本批 '+summary.total+' 条：已核验删除 '+summary.verifiedDeleted+'；失败 '+summary.failed+'；已提交未确认 '+summary.committedUnverified+'；未尝试 '+summary.unattempted+'。\n'+summary.outcomes.map(row=>row.backupId+'：'+labels[row.status]+(row.result&&!row.result.ok?'（'+describe(row.result)+'）':'')+(row.result?.warnings?.length?'；'+row.result.warnings.map(w=>w.code).join('；'):'')).join('\n');
            }
            say((result.ok?'本批条目均已删除并核验。':'批量删除已停止：'+describe(result)+(result.details?.cause?'；原因：'+result.details.cause:''))+'请核对逐项结果；刷新列表后可重新选择。'+(queryMode?'全库查询需重新执行。':''));
        }catch(error){if(alive(ticket))say('批量删除异常，请刷新核对实际结果，不能认为已回滚：'+error.message);}
        finally{if(alive(ticket))batchRunning=false;finish(ticket);}
    }
    async function saveCurrent(retry){
        const ticket=start();if(ticket===null)return;clearBatch();release();showRecord(null);say(retry?'正在重试上次已采集的进度。':'正在采集当前进度并写入隐式库。');
        try{
            const options={signal:controller.signal};
            const result=await (retry?api.retryCurrentImplicit(options):api.saveCurrentImplicit({historyDepth:'all'},options));
            if(!alive(ticket))return;
            if(!result.ok){const pending=api.inspectManualImplicit();say('隐式保存未确认完成：'+describe(result)+(result.details?.backupId?'；条目 '+result.details.backupId:'')+
                (pending.ok&&pending.value.pending?'。待重试请求会保留至本模块卸载；放弃请求不会删除已写数据。':'。未建立可重试请求，请核对当前进度的可保存状态。'));return;}
            const saved=result.value;if(queryMode)queryDirty=true;else entries=[saved].concat(entries.filter(entry=>entry.backupId!==saved.backupId)).slice(0,500);
            showRecord(saved);
            say((saved.status==='pending-attachment'?'正常存档主体已保存并回读验证；链附件待补，不能称为完整含链备份。':'完整正常存档已保存并回读验证。')+
                '未修改原生槽位，尚未请求下载。'+(queryMode?'请重新查询以更新列表。':'')+(result.warnings?.length?'提示：'+result.warnings.map(item=>item.reason?item.reason+' '+(item.path||''):item.code).join('；'):''));
        }catch(e){if(alive(ticket))say('隐式保存异常：'+e.message+'。请检查待重试请求和列表，不能据此认定没有写入。');}
        finally{finish(ticket);if(!disposed&&isOpen())controls();}
    }
    function populate(hostBox,isInline){
        const title=node('h2','隐式备份管理',hostBox);title.id='ab2-library-title';if(isInline)title.hidden=true;
        const closeBtn=button('关闭',hostBox,'ab2-library-close',()=>close(isInline));if(isInline)closeBtn.hidden=true;
        message=node('p','',hostBox);message.id='ab2-library-message';message.setAttribute('role','status');message.setAttribute('aria-live','polite');
        manualMessage=node('p','',hostBox);manualMessage.id='ab2-library-manual-status';
        saveButton=button('保存当前进度到隐式库',hostBox,'ab2-library-save',()=>{void saveCurrent(false);});
        retryButton=button('重试上次隐式保存',hostBox,'ab2-library-retry',()=>{void saveCurrent(true);});
        abandonButton=button('放弃重试请求（不删除已写数据）',hostBox,'ab2-library-abandon',()=>{
            const result=api.abandonCurrentImplicit();say(result.ok?'已放弃内存中的重试请求；未删除任何已写数据，仍可刷新列表核对。':'无法放弃：'+describe(result));controls();
        });
        node('p','本次不绑定未经核验的角色ID；组合包只保存正常主体，链附件仍待补。关闭页面会请求取消，但已提交的数据不会撤回。',hostBox);
        function filtersChanged(){clearBatch();clearDelete();if(queryMode)queryDirty=true;renderList();}
        const profileLabel=node('label','角色ID（子串；点击全库查询应用到全库）',hostBox);filter=node('input',undefined,profileLabel);filter.type='search';filter.id='ab2-library-filter';filter.maxLength=36;filter.oninput=filtersChanged;
        const reasonLabel=node('label','原因',hostBox);reasonFilter=node('select',undefined,reasonLabel);reasonFilter.id='ab2-library-reason';
        node('option','全部原因',reasonFilter).value='';node('option','手动记录',reasonFilter).value='manual';reasonFilter.onchange=filtersChanged;
        queryButton=button('按条件查询全库',hostBox,'ab2-library-query',()=>{
            if(busy)return;queryMode=true;queryDirty=false;queryScanned=0;queryFilters={profileText:filter.value.trim(),reason:reasonFilter.value||null};void load(false);
        });
        normalButton=button('返回普通列表',hostBox,'ab2-library-normal',()=>{if(busy)return;queryMode=false;queryDirty=false;queryFilters=null;queryScanned=0;void load(false);});
        refreshButton=button('刷新列表',hostBox,'ab2-library-refresh',()=>{void load(false);});moreButton=button('下一页',hostBox,'ab2-library-more',()=>{void load(true);});
        const batchGroup=node('fieldset',undefined,hostBox);node('legend','批量删除',batchGroup);
        const allLabel=node('label','全选当前可见且未固定的条目',batchGroup);batchSelectAll=node('input',undefined,allLabel);batchSelectAll.type='checkbox';batchSelectAll.id='ab2-library-select-all';
        batchSelectAll.onchange=()=>{if(busy)return;const checked=batchSelectAll.checked;clearBatch();clearDelete();if(checked)for(const entry of shownEntries().filter(selectable))selected.set(entry.backupId,Object.assign({},entry));renderList();};
        batchCount=node('p','',batchGroup);batchCount.id='ab2-library-batch-count';
        batchPrepareButton=button('核对所选删除清单',batchGroup,'ab2-library-batch-prepare',()=>{void prepareBatch();});
        batchDetail=node('pre','',batchGroup);batchDetail.id='ab2-library-batch-detail';
        batchConfirmButton=button('确认批量删除',batchGroup,'ab2-library-batch-confirm',()=>{void removeBatch();});
        batchKeepButton=button('保留所选条目',batchGroup,'ab2-library-batch-keep',()=>{clearBatch();renderList();say('已保留所选条目，未发出批量删除。');});
        batchCancelButton=button('取消后续处理',batchGroup,'ab2-library-batch-cancel',()=>{if(!batchRunning)return;controller?.abort();say('已请求取消；正在核对实际结果，已删除项不会撤回。');controls();});
        batchResult=node('pre','',batchGroup);batchResult.id='ab2-library-batch-result';batchResult.setAttribute('role','status');batchResult.setAttribute('aria-live','polite');clearBatch();
        list=node('div',undefined,hostBox);list.id='ab2-library-list';detail=node('pre',undefined,hostBox);detail.id='ab2-library-detail';
        pinButton=button('固定此条目',hostBox,'ab2-library-pin',()=>{void pin();});prepareButton=button('准备正常存档导出',hostBox,'ab2-library-prepare',()=>{void prepare();});
        downloadButton=button('下载正常 .save',hostBox,'ab2-library-download',()=>{
            if(!prepared)return;const result=api.requestNativeDownload(prepared.handle);say(result.ok?'已请求浏览器下载 '+result.value.filename+'；请在下载列表确认落盘。':'下载请求失败：'+describe(result));
        });
        deleteButton=button('删除此条目',hostBox,'ab2-library-delete',askDelete);
        deleteDetail=node('pre','',hostBox);deleteDetail.id='ab2-library-delete-detail';
        confirmDeleteButton=button('确认删除',hostBox,'ab2-library-delete-confirm',()=>{void remove();});
        keepButton=button('保留此条目',hostBox,'ab2-library-delete-keep',()=>{clearDelete();say('已保留此条目，未发出删除请求。');controls();});
        node('p','单项和批量删除处理未固定的手动正常主体；固定条目可先取消固定。批量只包含明确勾选的可见条目，取消不撤回已删项。恢复、完整链删除和自动保留尚未实现；本页不修改原生槽位。',hostBox);
    }
    function open(){
        if(disposed||isOpen())return;
        inlineMode=false;inlineOpen=false;
        dialog=node('dialog',undefined,doc.body);dialog.id='ab2-library-dialog';dialog.setAttribute('aria-labelledby','ab2-library-title');
        if(typeof dialog.showModal!=='function'){dialog.remove();dialog=null;node('p','当前浏览器不支持管理页所需的独立对话框。',settings);return;}
        populate(dialog,false);
        dialog.oncancel=event=>{event.preventDefault();close(false);};dialog.onclose=()=>{if(dialog&&!dialog.open)close(false);};dialog.showModal();showRecord(null);void load(false);
    }
    function openInline(container){
        if(disposed||!container)return;
        if(inlineMode&&inlineOpen&&dialog&&dialog.parentNode===container){controls();return;}
        if(dialog)close(true);
        inlineMode=true;inlineOpen=true;
        dialog=node('div',undefined,container);dialog.id='ab2-library-dialog';dialog.setAttribute('data-inline','true');dialog.setAttribute('aria-labelledby','ab2-library-title');
        populate(dialog,true);
        showRecord(null);void load(false);
    }
    function closeInline(){if(inlineMode&&dialog)close(true);}
    openButton.onclick=open;
    return {openInline,closeInline,dispose:function(){disposed=true;close(true);settings.remove();}};
}
