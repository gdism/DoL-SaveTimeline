// A file is immutable selection data; preparation never authorizes application.
function createNativeRestoreFlow(host,api,changed){
    let selected=null,phase='idle',operationId=null,result=null,controller=null,revision=0,disposed=false,blocked=false,cancelRequested=false;
    const release=id=>{if(id)try{api.releaseSafetyPreparation(id);}catch(_){}},notify=()=>{if(!disposed)try{changed?.(inspect());}catch(_){}};
    function inspect(){return {phase,selection:selected?{name:selected.name,chars:selected.text.length}:null,operationId,result,blocked,cancelRequested,canPrepare:!disposed&&!blocked&&!!selected&&!['preparing','ready','applying'].includes(phase),canApply:!disposed&&!blocked&&phase==='ready'&&!!operationId};}
    function select(text,name){
        if(disposed||blocked||phase==='applying')return failure(disposed?'MODULE_DISPOSED':'OPERATION_BUSY','native-restore-select');
        if(text!==null&&(typeof text!=='string'||!text.length||text.length>8388608||typeof name!=='string'))return failure('REQUEST_INVALID','native-restore-select',{reason:'Expected a native save within the parser text limit'});
        revision++;controller?.abort();controller=null;release(operationId);operationId=null;selected=text===null?null:{text,name};phase=selected?'selected':'idle';result=null;cancelRequested=false;notify();return ok({selected:!!selected});
    }
    async function prepare(){
        if(!inspect().canPrepare)return failure(disposed?'MODULE_DISPOSED':'OPERATION_BUSY','native-restore-prepare');
        const token=++revision,file=selected,abort=new host.AbortController();controller=abort;phase='preparing';result=null;cancelRequested=false;notify();let r;
        try{r=await api.prepareNativeSaveRestore(file.text,{signal:abort.signal});}catch(e){r=failure('PREPARATION_FAILED','native-restore-prepare',{reason:String(e?.message||e),stateApplied:false});}
        const id=r?.value?.operationId||r?.details?.operationId;
        if(disposed||token!==revision||abort.signal.aborted){release(id);return failure('CANCELLED','native-restore-prepare',{stateApplied:false});}
        controller=null;
        if(r?.ok&&!(typeof id==='string'&&id&&r.value.prepared===true&&r.value.preparationTicketCurrent===true&&r.value.safetyReady===true&&r.value.stateApplied===false&&Number.isSafeInteger(r.value.nativeHistoryCount)&&r.value.nativeHistoryCount>0&&/^[0-9a-f]{64}$/.test(r.value.targetNativeSha256||''))){r=failure('PREPARATION_INVALID','native-restore-prepare',{reason:'Verified preparation facts are incomplete',stateApplied:false});}
        result=r;if(r?.ok){operationId=id;phase='ready';}else{release(id);phase='error';}notify();return r;
    }
    async function apply(){
        if(!inspect().canApply)return failure(disposed?'MODULE_DISPOSED':'OPERATION_BUSY','native-restore-apply');
        const id=operationId,abort=new host.AbortController();controller=abort;phase='applying';cancelRequested=false;notify();let r;
        try{r=await api.applySessionRestore(id,{signal:abort.signal});}catch(e){r=failure('RECOVERY_PENDING','native-restore-apply',{reason:String(e?.message||e),operationId:id,stateApplied:null,applicationAttempted:true});}
        if(!r||typeof r.ok!=='boolean')r=failure('RECOVERY_PENDING','native-restore-apply',{operationId:id,stateApplied:null,applicationAttempted:true});
        if(r?.ok&&(r.value?.stateApplied!==true||r.value?.receiptVerified!==true))r=failure('RECOVERY_PENDING','native-restore-apply',{...r.value,operationId:id,reason:'Application receipt is not fully verified',applicationAttempted:true});
        const facts=r?.ok?r.value:r?.details||{};blocked=r?.code==='RECOVERY_PENDING'&&(facts.applicationAttempted||facts.stateApplied!==false||facts.pending?.length>0);result=r;phase=r?.ok?'done':'error';operationId=null;controller=null;release(id);notify();return r;
    }
    function cancel(){
        if(disposed)return failure('MODULE_DISPOSED','native-restore-cancel');
        if(blocked||phase==='done'||phase==='error'&&(result?.details?.applicationAttempted||result?.details?.stateApplied===true))return ok({cancelled:false,resultRetained:true});
        if(phase==='applying'){cancelRequested=true;controller?.abort();notify();return ok({cancelRequested:true,inFlight:true});}
        revision++;controller?.abort();controller=null;release(operationId);operationId=null;phase='cancelled';result=null;cancelRequested=true;notify();return ok({cancelled:true,applicationAttempted:false});
    }
    return Object.freeze({inspect,select,prepare,apply,cancel,dispose:()=>{if(disposed)return;if(phase==='applying')controller?.abort();else cancel();disposed=true;}});
}
function installNativeRestoreUI(host,api,parent){
    const doc=host.document;if(!doc?.createElement||!parent)return {dispose:function(){}};
    let disposed=false,readRevision=0,reading=false;const cleanup=[],flow=createNativeRestoreFlow(host,api,render);
    const element=(tag,text,p)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;p?.appendChild(n);return n;};
    function listen(n,type,fn){n.addEventListener(type,fn);cleanup.push(()=>n.removeEventListener(type,fn));}
    function button(text,p,id,fn){const n=element('button',text,p);n.type='button';n.id=id;listen(n,'click',fn);return n;}
    const root=element('section',undefined,parent),toggle=button('恢复 .save',root,'ab2-native-restore-open',()=>{panel.hidden=false;toggle.setAttribute('aria-expanded','true');render();}),panel=element('div',undefined,root);root.id='ab2-native-restore-root';panel.id='ab2-native-restore-panel';panel.hidden=true;toggle.setAttribute('aria-controls',panel.id);toggle.setAttribute('aria-expanded','false');
    element('p','选择当前游戏版本的正常 .save 文件。先检查并保存恢复前副本，确认后才会替换当前进度。',panel);
    const label=element('label','选择 .save 文件',panel),file=element('input',undefined,label);file.id='ab2-native-restore-file';file.type='file';file.accept='.save,text/plain';
    const prepare=button('校验并准备恢复',panel,'ab2-native-restore-prepare',()=>{void flow.prepare();}),apply=button('确认恢复当前进度',panel,'ab2-native-restore-apply',()=>{void flow.apply();}),cancel=button('取消',panel,'ab2-native-restore-cancel',()=>{readRevision++;reading=false;flow.cancel();render();}),close=button('关闭',panel,'ab2-native-restore-close',()=>{if(flow.inspect().phase==='applying'){flow.cancel();return;}readRevision++;reading=false;flow.cancel();panel.hidden=true;toggle.setAttribute('aria-expanded','false');toggle.focus();});
    const message=element('p',undefined,panel);message.id='ab2-native-restore-message';message.setAttribute('role','status');message.setAttribute('aria-live','polite');
    function render(){
        if(disposed)return;const s=flow.inspect();prepare.disabled=reading||!s.canPrepare;apply.disabled=reading||!s.canApply;apply.hidden=!s.canApply;file.disabled=s.phase==='applying'||s.blocked;cancel.disabled=s.blocked||s.phase==='done';
        panel.dataset.phase=s.phase;panel.dataset.operationId=s.operationId||s.result?.value?.operationId||s.result?.details?.operationId||'';panel.dataset.resultCode=s.result?.code||'';panel.dataset.nativeHistoryCount=String(s.result?.value?.nativeHistoryCount||0);panel.dataset.targetNativeSha256=s.result?.value?.targetNativeSha256||'';panel.dataset.nativeLoadHooksExecuted=String(s.result?.value?.nativeLoadHooksExecuted);panel.dataset.migrationsExecuted=String(s.result?.value?.migrationsExecuted);panel.dataset.stateApplied=String(s.result?.value?.stateApplied??s.result?.details?.stateApplied??'');panel.dataset.receiptVerified=String(s.result?.value?.receiptVerified===true);
        const describe=r=>(r?.code||'UNKNOWN')+(r?.details?.reason?'：'+r.details.reason:'');
        if(reading)message.textContent='正在读取文件，尚未准备或恢复。';
        else if(s.phase==='preparing')message.textContent='正在校验文件并保存恢复前副本，尚未恢复。';
        else if(s.phase==='ready')message.textContent='已校验 '+s.result.value.nativeHistoryCount+' 帧历史并保存恢复前副本。确认后将替换当前进度。';
        else if(s.phase==='applying')message.textContent=s.cancelRequested?'已请求取消，正在确认是否已经生效，请等待真实结果。':'正在恢复并核对结果，请等待。';
        else if(s.phase==='done')message.textContent='恢复完成，结果与回执已校验，可以继续游戏。'+(s.cancelRequested?'取消请求到达时恢复已生效。':'');
        else if(s.phase==='error')message.textContent=s.blocked?'恢复结果尚未确认，请保留页面和恢复前副本，暂不再次恢复。'+describe(s.result):'未完成：'+describe(s.result)+'。请检查原因后手动重新准备。';
        else if(s.phase==='cancelled')message.textContent='已取消准备，尚未开始恢复；已保存的恢复前副本仍保留。';
        else message.textContent=s.selection?'已选择 '+s.selection.name+'，点击校验并准备恢复。':'请选择正常 .save 文件。';
    }
    listen(file,'change',async()=>{
        const token=++readRevision,chosen=file.files?.[0],cleared=flow.select(null);if(!cleared.ok)return;reading=false;
        if(!chosen){render();return;}if(!Number.isSafeInteger(chosen.size)||chosen.size<1||chosen.size>8388608){render();message.textContent='文件超过正常存档解析上限（8 MiB）或为空，未读取或恢复。';return;}
        reading=true;render();try{const text=await chosen.text();if(disposed||token!==readRevision)return;reading=false;const r=flow.select(text,chosen.name);render();if(!r.ok)message.textContent='文件不可用：'+r.code;}catch(e){if(disposed||token!==readRevision)return;reading=false;render();message.textContent='读取文件失败：'+String(e?.message||e);}
    });
    render();return {dispose:()=>{if(disposed)return;disposed=true;readRevision++;flow.dispose();for(const f of cleanup)f();root.remove();}};
}
