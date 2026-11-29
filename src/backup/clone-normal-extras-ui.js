// Independent consent for protected normal backups; receipt lookup does not execute a removal.
function installCloneNormalExtrasUI(host,parent,api,flow,perform,clearConsent,prefix,parameters) {
    if(['inspectCloneNormalExtras','inspectCloneNormalRemovalReceipts','removeCloneNativeOnlyNormalExtras','removeCloneNormalPairExtras'].some(k=>typeof api[k]!=='function'))return {render(){},cancel(){},dispose(){}};
    const data=createDataTools(host.JSON),doc=host.document,maxPlans=parameters?.maxPlans??2000;
    if(!Number.isSafeInteger(maxPlans)||maxPlans<1||maxPlans>20000)throw Error('Invalid normal UI plan capacity');
    const el=(tag,text,parent)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;parent?.appendChild(n);return n;};
    const root=el('details',undefined,parent);root.id=prefix+'-normal-extras';el('summary','核对额外隐式备份和以前的移除操作',root);
    el('p','这里只处理未固定的完整隐式备份，以及已经与它配对保存的链附件。未绑定或暂存附件保持；完整后台原件保留。当前游戏和原生槽位不改写。',root);
    const readButton=el('button','读取备份差异和移除回执',root);readButton.type='button';readButton.id=root.id+'-read';
    const status=el('p',undefined,root);status.id=root.id+'-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');
    const select=el('select',undefined,el('label','选择要执行的分项：',root));select.id=root.id+'-plan';
    const ack=el('input',undefined,el('label','我确认只处理所选完整隐式备份分项；保留完整后台原件和其他记录',root));ack.type='checkbox';ack.id=root.id+'-confirm';
    const applyButton=el('button','执行所选隐式备份分项核验',root);applyButton.type='button';applyButton.id=root.id+'-apply';
    const sha=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v),uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
    const integer=v=>Number.isSafeInteger(v)&&v>=0,key=s=>data.stringify({operationId:s.operationId,protectionId:s.protectionId,sourceArchiveSha256:s.sourceArchiveSha256,admissionBudgets:s.admissionBudgets});
    const valid=s=>!!s.operationId&&!!s.protectionId&&!!s.admissionBudgets?.budgets&&!!s.admissionBudgets?.loadedArchiveBudget;
    const invalid=(stage='execution-result')=>{throw Object.assign(Error('隐式备份清单或回执与当前完整保护不一致（'+stage+'）'),{code:'CLONE_PARTICIPANT_UNVERIFIED'});};
    let disposed=false,controller=null,context=null,result=null,preview=null,externalBusy=false,activity='read',choices=new Map();
    function reset(){result=null;preview=null;choices=new Map();ack.checked=false;select.value='';for(const n of Array.from(select.children))n.remove();el('option','请先读取并选择分项',select).value='';}
    function cancel(){controller?.abort();}
    function canApply(s){return result?.ok&&!result.verified&&s.phase==='complete'&&!!preview&&choices.has(select.value);}
    function render(active){if(disposed)return;externalBusy=!!active;const s=flow.inspect();if(context!==null&&context!==key(s)){cancel();reset();context=null;}
        readButton.disabled=externalBusy||!!controller||!valid(s);select.disabled=externalBusy||!!controller||!preview||s.phase!=='complete'||!!result?.verified;ack.disabled=externalBusy||!!controller||!canApply(s);applyButton.disabled=ack.disabled||!ack.checked;
        root.dataset.phase=controller?activity==='read'?'reading':'applying':result?.ok?'complete':result?'error':'idle';
        if(controller)status.textContent=controller.signal.aborted?'已请求取消，等待真实结果；原件和回执保留。':activity==='read'?'正在重新核对完整保护、当前备份及已有回执；尚未移除。':'正在重新核验所选分项；正常主体与附件可能分阶段完成。';
        else if(result?.verified)status.textContent='已核验所选 '+result.selected+' 条隐式备份的移除结果；本次移除正常记录 '+result.normals+' 条、附件 '+result.sides+' 条。完整后台原件保留，其他 C 尚未处理。'+(result.lateCancel?'取消到达时本分项已完成，以核验结果为准。':'');
        else if(result?.ok)status.textContent='可检查的分项 '+choices.size+' 份；既有回执 '+preview.receipts+' 份。'+(preview.inventoryProblem?'当前完整备份清单未完成：'+preview.inventoryProblem+'。仍可选择已验证的旧操作续接，执行时重新核对。':'固定、依赖保留、已变化及缺席记录不会列入新的移除选择。')+' 导入完成后另行选择并确认；回执存在不代表当前可移除。';
        else if(result)status.textContent='未完成：'+result.code+(result.reason?'：'+result.reason:'')+'。原件和已提交回执保留，请手动重读后重新选择；不会自动重试。';
        else status.textContent=valid(s)?'尚未核对；读取不会恢复或移除。':'请先完成保护准备，或查看已有导入操作。';
    }
    async function read(){let own;try{
        const s=flow.inspect();if(disposed||controller||!valid(s))return failure('OPERATION_BUSY','clone-normal-extra-ui');reset();context=key(s);activity='read';own=controller=new host.AbortController();render(externalBusy);
        const c=data.nativeData(s.admissionBudgets),o={signal:own.signal,loadedArchiveBudget:c.loadedArchiveBudget};
        const reply=await api.inspectCloneNormalRemovalReceipts(s.protectionId,c.budgets,o);
        if(disposed||own.signal.aborted||context!==key(flow.inspect()))return failure('CANCELLED','clone-normal-extra-ui');
        if(!reply?.ok){result={ok:false,code:reply?.code||'CLONE_INVENTORY_FAILED',reason:reply?.details?.reason||''};return reply;}
        const v=reply.value;
        if(v?.format!=='ab2-clone-normal-removal-receipt-query-v1'||v.operationId!==s.protectionId||!sha(v.protectionHeaderSha256)||v.removalAuthorized!==false||v.currentStateRevalidated!==false||v.receiptReadIsExecutionVerification!==false||v.recordsRemoved!==0||v.persistentDataWritten!==false||v.stateApplied!==false||v.nativeSlotsWritten!==false||v.crossDatabaseAtomic!==false||v.fullClone!==false||!Array.isArray(v.operations)||v.operations.length>maxPlans)invalid('receipt-query');
        for(const row of v.operations){
            const selection=row.selection,pair=row.kind==='normal-backup-pairs';
            if(!sha(row.removalId)||!sha(row.groupReceiptSha256)||choices.has(row.removalId)||row.frozenSelectionVerified!==true||!['normal-backup-pairs','native-only-normal-backups'].includes(row.kind)||!selection||Object.keys(selection).length!==5||selection.scope!==row.kind||selection.headerSha256!==v.protectionHeaderSha256||selection.sourceArchiveSha256!==s.sourceArchiveSha256||selection.extraRecords!=='remove'||!Array.isArray(selection.backupIds)||!selection.backupIds.length||selection.backupIds.length>4093||selection.backupIds.some(id=>!uuid(id))||new Set(selection.backupIds).size!==selection.backupIds.length||typeof row.normalReceiptVerified!=='boolean'||typeof row.sideReceiptVerified!=='boolean'||!(pair?row.normalReceiptVerified||row.sideReceiptVerified:row.normalReceiptVerified&&!row.sideReceiptVerified))invalid('receipt-selection');
            const expected=!pair?'normal-receipt-present':row.normalReceiptVerified&&row.sideReceiptVerified?'both-receipts-present':row.sideReceiptVerified?'side-receipt-present':'normal-receipt-present-side-unobserved';if(row.receiptState!==expected)invalid('receipt-stage');
            choices.set(row.removalId,{selection:data.nativeData(selection),removalId:row.removalId,label:expected==='side-receipt-present'?'续接附件已提交的操作':pair?'核验以前的成对操作':'核验以前的正常备份操作'});
        }
        const current=await api.inspectCloneNormalExtras(s.protectionId,c.budgets,o);
        if(disposed||own.signal.aborted||context!==key(flow.inspect()))return failure('CANCELLED','clone-normal-extra-ui');
        let inventoryProblem=null;
        if(current?.ok){
            const a=current.value;if(a?.format!=='ab2-clone-normal-extra-plan-v1'||a.operationId!==s.protectionId||a.headerSha256!==v.protectionHeaderSha256||a.sourceArchiveSha256!==s.sourceArchiveSha256||a.currentObserved!==true||a.removalAuthorized!==false||a.recordsRemoved!==0||a.persistentDataWritten!==false||a.stateApplied!==false||a.crossDatabaseAtomic!==false||a.fullClone!==false||!Array.isArray(a.bundles)||a.bundles.length>4093)invalid('current-inventory');
            const native=[],paired=[],seen=new Set();for(const row of a.bundles){if(!uuid(row.backupId)||seen.has(row.backupId)||!['eligible','retained-policy','retained-dependency','target-changed','already-absent'].includes(row.status)||!(row.attachmentRecordSha256===null||sha(row.attachmentRecordSha256)))invalid('current-row');seen.add(row.backupId);if(row.status==='eligible')(row.attachmentRecordSha256===null?native:paired).push(row.backupId);}
            for(const [name,ids,label]of [['native-only-normal-backups',native,'移除当前可检查的无附件正常备份'],['normal-backup-pairs',paired,'移除当前可检查的完整正常备份及附件']])if(ids.length)choices.set('new-'+name,{selection:{headerSha256:a.headerSha256,sourceArchiveSha256:a.sourceArchiveSha256,extraRecords:'remove',scope:name,backupIds:ids.sort()},removalId:null,label});
        }else inventoryProblem=String(current?.code||'CLONE_INVENTORY_FAILED');
        if(choices.size>maxPlans)throw Object.assign(Error('分项列表超过界面容量，请使用可调接口读取'),{code:'CLONE_UI_BUDGET_EXCEEDED'});
        for(const child of Array.from(select.children))child.remove();el('option','请选择分项',select).value='';let n=0;for(const [id,row]of choices)el('option',row.label+' '+(++n)+'（'+row.selection.backupIds.length+' 条）',select).value=id;select.value='';
        preview={receipts:v.operations.length,inventoryProblem};result={ok:true};return ok({normalExtraPreviewVerified:true,recordsRemoved:0,stateApplied:false});
    }catch(e){reset();if(!disposed)result={ok:false,code:e.code||'CLONE_INVENTORY_FAILED',reason:String(e.message)};return failure(e.code||'CLONE_INVENTORY_FAILED','clone-normal-extra-ui',{reason:e.message,stateApplied:false});}
    finally{if(controller===own)controller=null;if(!disposed)render(false);}}
    async function apply(){let own;try{
        const s=flow.inspect(),chosen=choices.get(select.value);if(disposed||controller||!canApply(s)||context!==key(s))return failure('OPERATION_BUSY','clone-normal-extra-ui');
        const selected=data.nativeData(chosen),pair=selected.selection.scope==='normal-backup-pairs',count=selected.selection.backupIds.length;activity='apply';own=controller=new host.AbortController();render(externalBusy);
        const c=data.nativeData(s.admissionBudgets),method=pair?'removeCloneNormalPairExtras':'removeCloneNativeOnlyNormalExtras',reply=await api[method](s.protectionId,selected.selection,c.budgets,{signal:own.signal,loadedArchiveBudget:c.loadedArchiveBudget});
        if(disposed||context!==key(flow.inspect()))return reply;
        if(!reply?.ok){reset();result={ok:false,code:reply?.code||'CLONE_EXTRA_REMOVAL_FAILED',reason:reply?.details?.reason||reply?.details?.cause||''};return reply;}
        const v=reply.value,sides=pair?v?.attachmentsRemovedThisAttempt:0;
        if(v?.scope!==(pair?'normal-backups-with-stored-attachments-only':'native-only-normal-backups-only')||v.operationId!==s.protectionId||v.protectionHeaderSha256!==selected.selection.headerSha256||!sha(v.removalId)||selected.removalId&&selected.removalId!==v.removalId||v.protectedOriginalsRetained!==true||v.stateApplied!==false||v.nativeSlotsWritten!==false||v.settingsApplied!==false||v.allTargetExtrasRemoved!==false||v.crossDatabaseAtomic!==false||v.fullClone!==false||!(pair?v.phase==='verified'&&v.atomicSidecarReceiptVerified===true&&v.atomicNormalReceiptVerified===true:v.atomicRemovalReceiptVerified===true)||![0,count].includes(v.normalRowsRemovedThisAttempt)||![0,count].includes(sides)||!integer(v.payloadRowsRemovedThisAttempt)||v.payloadRowsRemovedThisAttempt>count||typeof v.alreadyRemoved!=='boolean'||v.alreadyRemoved!==(v.normalRowsRemovedThisAttempt===0&&sides===0))invalid();
        result={ok:true,verified:true,selected:count,normals:v.normalRowsRemovedThisAttempt,sides,lateCancel:own.signal.aborted};ack.checked=false;return reply;
    }catch(e){reset();if(!disposed)result={ok:false,code:e.code||'CLONE_EXTRA_REMOVAL_FAILED',reason:String(e.message)};return failure(e.code||'CLONE_EXTRA_REMOVAL_FAILED','clone-normal-extra-ui',{reason:e.message,stateApplied:false,persistentDataWritten:null});}
    finally{if(controller===own)controller=null;if(!disposed)render(false);}}
    const readClick=()=>{if(disposed||externalBusy||controller)return;ack.checked=false;clearConsent();void perform(read);},changed=()=>{ack.checked=false;render(externalBusy);},ackChanged=()=>render(externalBusy),applyClick=()=>{if(disposed||externalBusy||controller||!ack.checked||!canApply(flow.inspect()))return;ack.checked=false;clearConsent();void perform(apply);};
    readButton.addEventListener('click',readClick);select.addEventListener('change',changed);ack.addEventListener('change',ackChanged);applyButton.addEventListener('click',applyClick);reset();render(false);
    return {render,cancel,dispose(){disposed=true;cancel();readButton.removeEventListener('click',readClick);select.removeEventListener('change',changed);ack.removeEventListener('change',ackChanged);applyButton.removeEventListener('click',applyClick);root.remove();}};
}
