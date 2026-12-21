// A separate consent for original ZIP bundles. A receipt lookup never executes a removal.
function installCloneLoadedArchiveExtrasUI(host,parent,api,flow,perform,clearConsent,prefix,parameters) {
    if(typeof api.inspectCloneLoadedArchiveExtras!=='function'||typeof api.removeCloneLoadedArchiveExtras!=='function')return {render(){},cancel(){},dispose(){}};
    const data=createDataTools(host.JSON),doc=host.document,maxPlans=parameters?.maxPlans??2000;
    if(!Number.isSafeInteger(maxPlans)||maxPlans<1||maxPlans>20000)throw Error('Invalid original archive UI plan budget');
    const el=(tag,text,parent)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;parent?.appendChild(n);return n;};
    const root=el('details',undefined,parent);root.id=prefix+'-archive-extras';el('summary','核对额外原包及以前的移除操作',root);
    el('p','这里只处理以前导入的原 ZIP 和对应来源映射。仍被存档或删除标记引用的原包保留；完整后台原件始终保留，其他额外记录另行处理。',root);
    const readButton=el('button','读取原包依赖和移除回执',root);readButton.type='button';readButton.id=root.id+'-read';
    const status=el('p',undefined,root);status.id=root.id+'-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');
    const label=el('label','选择要执行的分项：',root),select=el('select',undefined,label);select.id=root.id+'-plan';
    const ack=el('input',undefined,el('label','我确认只处理所选原包整组；保留完整后台原件，不移除仍被引用或后来重新导入的记录',root));ack.type='checkbox';ack.id=root.id+'-confirm';
    const applyButton=el('button','执行所选原包分项核验',root);applyButton.type='button';applyButton.id=root.id+'-apply';
    const sha=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v),integer=v=>Number.isSafeInteger(v)&&v>=0,key=s=>data.stringify({operationId:s.operationId,protectionId:s.protectionId,sourceArchiveSha256:s.sourceArchiveSha256,admissionBudgets:s.admissionBudgets});
    const valid=s=>!!s.operationId&&!!s.protectionId&&!!s.admissionBudgets?.budgets&&!!s.admissionBudgets?.loadedArchiveBudget;
    let disposed=false,controller=null,context=null,preview=null,result=null,activity='read',externalBusy=false,choices=new Map();
    function reset(){preview=null;result=null;choices=new Map();ack.checked=false;select.value='';for(const child of Array.from(select.children))child.remove();el('option','请先读取并选择分项',select).value='';}
    function cancel(){controller?.abort();}
    function canApply(s){return result?.ok&&!result.verified&&s.phase==='complete'&&!!preview&&choices.has(select.value);}
    function render(active){if(disposed)return;externalBusy=!!active;const s=flow.inspect();if(context!==null&&context!==key(s)){cancel();reset();context=null;}
        readButton.disabled=externalBusy||!!controller||!valid(s);select.disabled=externalBusy||!!controller||!preview||s.phase!=='complete'||!!result?.verified;ack.disabled=externalBusy||!!controller||!canApply(s);applyButton.disabled=ack.disabled||!ack.checked;
        root.dataset.phase=controller?activity==='read'?'reading':'applying':result?.ok?'complete':result?'error':'idle';
        if(controller)status.textContent=controller.signal.aborted?'已请求取消，等待真实结果；后台原件和回执保留。':activity==='read'?'正在核对完整保护、当前来源引用和以前的原子回执；尚未移除。':'正在重新核验所选原包及旧回执，不恢复当前进度。';
        else if(result?.verified)status.textContent='已核验所选 '+result.archives+' 组原包及 '+result.entries+' 条来源映射处于缺席状态；本次移除 '+result.changed+' 组。完整后台原件保留，其他 C 尚未处理。'+(result.lateCancel?'取消到达时本分项已完成，以核验结果为准。':'');
        else if(result?.ok)status.textContent='可进入移除检查：'+preview.eligible+' 组；仍被引用：'+preview.retained+' 组；已变化：'+preview.changed+' 组；当前缺席：'+preview.absent+' 组；以前的原子回执：'+preview.receipts+' 份。缺席观察不代表执行已核验。完成导入后另行选择并确认。';
        else if(result)status.textContent='未完成：'+result.code+(result.reason?'：'+result.reason:'')+'。后台原件和回执保留，请手动重读后重新选择；不会自动重试。';
        else status.textContent=valid(s)?'尚未核对；读取不会恢复或移除。':'请先完成保护准备或查看已有导入操作。';
    }
    async function read(){let own;try{
        const s=flow.inspect();if(disposed||controller||!valid(s))return failure('OPERATION_BUSY','clone-archive-extra-ui');reset();context=key(s);activity='read';own=controller=new host.AbortController();render(externalBusy);
        const c=data.nativeData(s.admissionBudgets),reply=await api.inspectCloneLoadedArchiveExtras(s.protectionId,c.budgets,{signal:own.signal,loadedArchiveBudget:c.loadedArchiveBudget,includeRemovalReceipts:true});
        if(disposed||own.signal.aborted||context!==key(flow.inspect()))return failure('CANCELLED','clone-archive-extra-ui');
        if(!reply?.ok){result={ok:false,code:reply?.code||'CLONE_INVENTORY_FAILED',reason:reply?.details?.reason||''};return reply;}
        const v=reply.value,invalid=()=>{throw Object.assign(Error('原包清单或回执与当前完整保护不一致'),{code:'CLONE_PARTICIPANT_UNVERIFIED'});};
        if(v?.format!=='ab2-clone-loaded-archive-plan-v1'||v.operationId!==s.protectionId||v.sourceArchiveSha256!==s.sourceArchiveSha256||!sha(v.headerSha256)||!sha(v.targetArchiveSha256)||v.currentObserved!==true||v.crossDatabaseAtomic!==false||v.removalAuthorized!==false||v.recordsRemoved!==0||v.persistentDataWritten!==false||v.stateApplied!==false||v.fullClone!==false||v.removalReceiptsIncluded!==true||v.receiptReadIsExecutionVerification!==false||!Array.isArray(v.bundles)||!Array.isArray(v.removalReceipts)||v.bundles.length>4096||v.removalReceipts.length>maxPlans)invalid();
        const bundles=new Map(),counts={eligible:0,'retained-dependency':0,'target-changed':0,'already-absent':0};
        for(const row of v.bundles){if(!sha(row.archiveSha256)||bundles.has(row.archiveSha256)||!Object.hasOwn(counts,row.status)||!Array.isArray(row.entryIds)||row.entryIds.length>4096||new Set(row.entryIds).size!==row.entryIds.length)invalid();bundles.set(row.archiveSha256,row);counts[row.status]++;}
        const eligible=v.bundles.filter(row=>row.status==='eligible'),newIds=eligible.map(row=>row.archiveSha256).sort();
        if(newIds.length)choices.set('new',{archiveSha256s:newIds,entryCount:eligible.reduce((n,r)=>n+r.entryIds.length,0),removalId:null});
        for(const row of v.removalReceipts){if(!sha(row.removalId)||!sha(row.receiptSha256)||choices.has(row.removalId)||row.frozenSelectionVerified!==true||!Array.isArray(row.archiveSha256s)||!row.archiveSha256s.length||new Set(row.archiveSha256s).size!==row.archiveSha256s.length||row.archiveSha256s.some(id=>!bundles.has(id))||!integer(row.entryCount)||row.entryCount!==row.archiveSha256s.reduce((n,id)=>n+bundles.get(id).entryIds.length,0)||!['absent-observed','dependency-retained','present-or-changed'].includes(row.currentObservation))invalid();choices.set(row.removalId,{archiveSha256s:row.archiveSha256s.slice().sort(),entryCount:row.entryCount,removalId:row.removalId,observation:row.currentObservation});}
        if(choices.size>maxPlans)throw Object.assign(Error('原包操作列表超过界面容量，请通过可调接口读取'),{code:'CLONE_UI_BUDGET_EXCEEDED'});
        for(const child of Array.from(select.children))child.remove();el('option','请选择分项',select).value='';
        if(newIds.length)el('option','移除当前无引用的额外原包（'+newIds.length+' 组）',select).value='new';
        let index=0;const words={'absent-observed':'库中已缺席，等待核验','dependency-retained':'目前仍有来源引用','present-or-changed':'目前存在或已变化'};
        for(const [id,row] of choices)if(id!=='new')el('option','核验以前的移除操作 '+(++index)+'（'+row.archiveSha256s.length+' 组；'+words[row.observation]+'）',select).value=id;
        select.value='';preview={headerSha256:v.headerSha256,sourceArchiveSha256:v.sourceArchiveSha256,eligible:counts.eligible,retained:counts['retained-dependency'],changed:counts['target-changed'],absent:counts['already-absent'],receipts:v.removalReceipts.length};result={ok:true};return ok({archiveExtraPreviewVerified:true,recordsRemoved:0,stateApplied:false});
    }catch(e){reset();if(!disposed)result={ok:false,code:e.code||'CLONE_INVENTORY_FAILED',reason:String(e.message)};return failure(e.code||'CLONE_INVENTORY_FAILED','clone-archive-extra-ui',{reason:e.message,stateApplied:false});}
    finally{if(controller===own)controller=null;if(!disposed)render(false);}}
    async function apply(){let own;try{
        const s=flow.inspect(),chosen=choices.get(select.value);if(disposed||controller||!canApply(s)||context!==key(s))return failure('OPERATION_BUSY','clone-archive-extra-ui');
        const selected=data.nativeData(chosen),binding={headerSha256:preview.headerSha256,sourceArchiveSha256:preview.sourceArchiveSha256};activity='apply';own=controller=new host.AbortController();render(externalBusy);
        const c=data.nativeData(s.admissionBudgets),reply=await api.removeCloneLoadedArchiveExtras(s.protectionId,{...binding,extraRecords:'remove',scope:'loaded-original-archives',archiveSha256s:selected.archiveSha256s},c.budgets,{signal:own.signal,loadedArchiveBudget:c.loadedArchiveBudget});
        if(disposed||context!==key(flow.inspect()))return reply;
        if(!reply?.ok){reset();result={ok:false,code:reply?.code||'CLONE_EXTRA_REMOVAL_FAILED',reason:reply?.details?.reason||''};return reply;}
        const v=reply.value;
        if(v?.scope!=='loaded-original-archive-bundles-only'||v.operationId!==s.protectionId||v.protectionHeaderSha256!==binding.headerSha256||!sha(v.removalId)||selected.removalId&&selected.removalId!==v.removalId||v.phase!=='verified'||v.protectedOriginalsRetained!==true||v.atomicRemovalReceiptVerified!==true||v.stateApplied!==false||v.settingsApplied!==false||v.nativeSlotsWritten!==false||v.allTargetExtrasRemoved!==false||v.fullClone!==false||v.crossDatabaseAtomic!==false||v.selectedArchives!==selected.archiveSha256s.length||v.selectedEntries!==selected.entryCount||!(v.alreadyRemoved===true&&v.archiveRowsRemovedThisAttempt===0&&v.entryRowsRemovedThisAttempt===0||v.alreadyRemoved===false&&v.archiveRowsRemovedThisAttempt===selected.archiveSha256s.length&&v.entryRowsRemovedThisAttempt===selected.entryCount))throw Object.assign(Error('原包分项执行结果未核验'),{code:'CLONE_PARTICIPANT_UNVERIFIED'});
        result={ok:true,verified:true,archives:v.selectedArchives,entries:v.selectedEntries,changed:v.archiveRowsRemovedThisAttempt,lateCancel:own.signal.aborted};ack.checked=false;return reply;
    }catch(e){reset();if(!disposed)result={ok:false,code:e.code||'CLONE_EXTRA_REMOVAL_FAILED',reason:String(e.message)};return failure(e.code||'CLONE_EXTRA_REMOVAL_FAILED','clone-archive-extra-ui',{reason:e.message,stateApplied:false,persistentDataWritten:null});}
    finally{if(controller===own)controller=null;if(!disposed)render(false);}}
    const readClick=()=>{if(disposed||externalBusy||controller)return;ack.checked=false;clearConsent();void perform(read);},selectionChanged=()=>{ack.checked=false;render(externalBusy);},ackChanged=()=>render(externalBusy),applyClick=()=>{if(externalBusy||!ack.checked||!canApply(flow.inspect())||controller)return;ack.checked=false;clearConsent();void perform(apply);};
    readButton.addEventListener('click',readClick);select.addEventListener('change',selectionChanged);ack.addEventListener('change',ackChanged);applyButton.addEventListener('click',applyClick);reset();render(false);
    return {render,cancel,dispose(){disposed=true;cancel();readButton.removeEventListener('click',readClick);select.removeEventListener('change',selectionChanged);ack.removeEventListener('change',ackChanged);applyButton.removeEventListener('click',applyClick);root.remove();}};
}
