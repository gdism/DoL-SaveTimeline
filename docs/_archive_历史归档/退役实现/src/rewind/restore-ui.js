// Selection and cancellation fencing; only the existing protected core may apply game state.
function createTimelineRestoreFlow(host,api,changed){
    let navigationRevision=0,navigationController=null,navigationBusy=false,navigation=null,navigationError=null;
    let phase='idle',selection=null,operationId=null,controller=null,revision=0,disposed=false,result=null,cancelRequested=false,unresolved=false;
    const notify=()=>{if(!disposed)changed?.(inspect());};
    function inspect(){const facts=result?(result.ok?result.value:result.details)||{}:{};return {phase:phase,selection:selection?Object.assign({},selection):null,result:result?Object.assign({},result,{...(result.value?{value:Object.assign({},result.value)}:{}),...(result.details?{details:Object.assign({},result.details)}:{})}):null,cancelRequested:cancelRequested,blocked:unresolved,canPrepare:!!selection&&!disposed&&!['preparing','ready','applying'].includes(phase)&&!unresolved,canApply:phase==='ready'&&!disposed,navigation:{busy:navigationBusy,previous:navigation?.previous?Object.assign({},navigation.previous):null,next:navigation?.next?Object.assign({},navigation.next):null,error:navigationError,canNavigate:!!selection&&!disposed&&!navigationBusy&&phase!=='applying'&&!unresolved}};}
    function stopNavigation(){navigationRevision++;navigationController?.abort();navigationController=null;navigationBusy=false;navigation=null;navigationError=null;}
    async function loadNavigation(selected){
        if(typeof api.readTimelineAdjacentNodes!=='function')return;const token=++navigationRevision,abort=new host.AbortController();navigationController=abort;navigationBusy=true;notify();let r;
        try{r=await api.readTimelineAdjacentNodes({nodeId:selected.nodeId,recordSha256:selected.recordSha256},{signal:abort.signal});}catch(e){r=failure('NAVIGATION_FAILED','restore-navigation',{reason:e.message});}
        if(disposed||token!==navigationRevision||abort.signal.aborted)return;navigationController=null;navigationBusy=false;
        if(r.ok&&(r.value.current?.nodeId!==selected.nodeId||r.value.current?.recordSha256!==selected.recordSha256))r=failure('TARGET_CHANGED','restore-navigation');
        if(r.ok)navigation=r.value;else navigationError={code:r.code,details:r.details||{}};notify();
    }
    function navigate(direction){
        const s=inspect();if(disposed)return failure('MODULE_DISPOSED','restore-navigation');if(!['previous','next'].includes(direction))return failure('REQUEST_INVALID','restore-navigation');
        if(!s.navigation.canNavigate)return failure('OPERATION_BUSY','restore-navigation');const row=navigation?.[direction];return row?select(row):failure('NAVIGATION_BOUNDARY','restore-navigation');
    }
    function release(id){if(id)api.releaseTimelineRestorePreparation(id);}
    function select(row){
        if(disposed)return failure('MODULE_DISPOSED','restore-selection');if(phase==='applying')return failure('OPERATION_BUSY','restore-selection');
        if(row!==null&&(!row?.metadataVerified||typeof row.nodeId!=='string'||typeof row.recordSha256!=='string'||typeof row.resultSha256!=='string'))return failure('REQUEST_INVALID','restore-selection');
        stopNavigation();controller?.abort();controller=null;revision++;release(operationId);operationId=null;if(!unresolved)result=null;cancelRequested=false;
        selection=row?{nodeId:row.nodeId,recordSha256:row.recordSha256,resultSha256:row.resultSha256,seq:row.seq,title:row.title}:null;phase=unresolved?'error':selection?'selected':'idle';notify();if(selection&&!unresolved)void loadNavigation(selection);return ok({selected:!!selection});
    }
    async function prepare(){
        if(!inspect().canPrepare)return failure(disposed?'MODULE_DISPOSED':'OPERATION_BUSY','restore-prepare');
        const token=++revision,selected=selection,abort=new host.AbortController();controller=abort;phase='preparing';result=null;cancelRequested=false;notify();let r;
        try{r=await api.prepareTimelineRestore(selected.nodeId,{signal:abort.signal});}catch(e){r=failure('RESTORE_UI_FAILED','restore-prepare',{reason:e.message});}
        const id=r.ok?r.value.operationId:r.details?.operationId;
        if(disposed||token!==revision||abort.signal.aborted){release(id);return failure('CANCELLED','restore-prepare');}
        controller=null;
        if(r.ok&&(r.value.targetRecordSha256!==selected.recordSha256||r.value.targetResultSha256!==selected.resultSha256)){r=failure('TARGET_CHANGED','restore-prepare',{reason:'Selected record changed; refresh and select it again'});selection=null;}
        if(r.ok){operationId=id;phase='ready';}else{release(id);phase='error';}result=r;notify();return r;
    }
    async function apply(){
        if(!inspect().canApply)return failure(disposed?'MODULE_DISPOSED':'OPERATION_BUSY','restore-apply');
        const id=operationId,abort=new host.AbortController();controller=abort;phase='applying';cancelRequested=false;notify();let r;
        try{r=await api.applyTimelineRestore(id,{signal:abort.signal});}catch(e){r=failure('RECOVERY_PENDING','restore-apply',{reason:e.message,stateApplied:null,applicationAttempted:true});}
        // Application results must remain visible even if cancellation arrived after native apply.
        const facts=r.ok?r.value:r.details||{};unresolved=r.code==='RECOVERY_PENDING'&&(facts.applicationAttempted||facts.stateApplied!==false||facts.pending?.length>0);result=r;phase=r.ok?'done':'error';operationId=null;controller=null;release(id);notify();return r;
    }
    function cancel(){
        if(disposed)return failure('MODULE_DISPOSED','restore-cancel');stopNavigation();if(unresolved||phase==='done')return ok({cancelled:false,resultRetained:true});
        if(phase==='applying'){cancelRequested=true;controller?.abort();notify();return ok({cancelRequested:true,inFlight:true});}
        revision++;controller?.abort();controller=null;release(operationId);operationId=null;phase='cancelled';result=null;cancelRequested=true;notify();return ok({cancelled:true,applicationAttempted:false});
    }
    return Object.freeze({inspect:inspect,select:select,navigate:navigate,prepare:prepare,apply:apply,cancel:cancel,dispose:()=>{if(disposed)return;stopNavigation();if(phase==='applying'){controller?.abort();disposed=true;return;}cancel();disposed=true;}});
}
function installTimelineRestoreUI(host,api){
    const doc=host?.document;if(!doc?.createElement)return {installed:false,dispose:function(){}};
    let root,panel,message,list,confirm,prepare,apply,cancel,refresh,more,back,toggle,previousStep,nextStep,disposed=false,kind='branches',branchId=null,cursor=null,catalogRevision=0,catalogController=null,catalogBusy=false;
    let heatFields={},heatStart,heatRefresh,heatCancel,heatMessage;
    const cleanup=[],flow=createTimelineRestoreFlow(host,api,render),heater=createTimelinePreheatUIFlow(host,api,renderHeat);
    const element=(tag,text,parent)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;parent?.appendChild(n);return n;};
    function listen(n,event,fn){n.addEventListener(event,fn);cleanup.push(()=>n.removeEventListener(event,fn));}
    function button(text,parent,id,fn){const n=element('button',text,parent);n.type='button';n.id=id;if(id)listen(n,'click',fn);else n.onclick=fn;return n;}
    function say(text){if(message&&!disposed)message.textContent=text;}
    function describe(r){const reason=r?.details?.reason;return (r?.code||'UNKNOWN')+(reason?'：'+reason:'');}
    function render(){
        if(!root||disposed)return;const s=flow.inspect();heater.select(s.selection);if(['preparing','ready','applying'].includes(s.phase)&&heater.inspect().status?.processing)heater.cancel();renderHeat();prepare.disabled=!s.canPrepare||catalogBusy;apply.disabled=!s.canApply;confirm.hidden=!s.canApply;cancel.disabled=!['preparing','ready','applying'].includes(s.phase);refresh.disabled=s.phase==='applying';more.disabled=catalogBusy||!cursor||s.phase==='applying';back.disabled=s.phase==='applying';previousStep.disabled=catalogBusy||!s.navigation.canNavigate||!s.navigation.previous;nextStep.disabled=catalogBusy||!s.navigation.canNavigate||!s.navigation.next;
        for(const b of list.querySelectorAll('button')){b.disabled=b.dataset.unavailable==='true'||s.phase==='applying';if(b.dataset.nodeId)b.setAttribute('aria-pressed',String(b.dataset.nodeId===s.selection?.nodeId));}
        const selected=s.selection,step=selected?'第'+selected.seq+'步'+(selected.title?' · '+selected.title:''):'';
        if(s.phase==='preparing')say('正在检查目标并保存当前进度的恢复前副本；尚未恢复。');
        else if(s.phase==='ready'){say('已保存并校验恢复前副本。确定恢复到'+step+'？');}
        else if(s.phase==='applying')say(s.cancelRequested?'已请求取消，正在确认是否已经生效，请等待结果。':'正在恢复并确认结果，请等待。');
        else if(s.phase==='done'){const f=s.result.value;say(f.receiptVerified&&f.recordingContinuationReady?'恢复完成，可以继续游戏。'+(s.cancelRequested?'取消请求到达时恢复已生效。':''):'目标已应用，后续记录尚未就绪；请保留页面并检查原因。'+(f.recordingError?.reason||''));}
        else if(s.phase==='error'){say(s.blocked?'恢复结果未确认；请保留当前页面与恢复前副本，暂不再次恢复。'+describe(s.result):'操作未完成：'+describe(s.result)+'。请检查原因后手动重新准备。');}
        else if(s.phase==='cancelled')say('已取消准备；尚未开始恢复，已保存的恢复前副本仍保留。');
        else if(selected)say('已选择'+step+'。点击“准备恢复”进行检查并保存恢复前副本。'+(s.navigation.busy?'正在读取相邻步骤。':s.navigation.error?'相邻步骤读取失败：'+describe(s.navigation.error)+'。可重新选择或刷新。':''));
    }
    function renderHeat(){
        if(!heatStart||disposed)return;const s=heater.inspect(),f=flow.inspect(),p=s.status?.currentUnit;
        heatStart.disabled=!s.canStart||['preparing','ready','applying'].includes(f.phase)||f.blocked||Object.values(heatFields).some(n=>!n.value);heatRefresh.disabled=!s.status;heatCancel.disabled=!s.status?.processing&&!s.status?.inFlight;
        if(s.problem)heatMessage.textContent='预热未完成：'+describe(s.problem)+'。检查后手动重试。';
        else if(s.obsolete)heatMessage.textContent='旧目标的预热已取消或结束；当前选择尚未预热。';
        else if(s.status?.inFlight||s.status?.processing)heatMessage.textContent='预热中；已读'+s.status.metadataAndBodyReads+'次。'+(p?'已解码'+p.decodedWindowFrames+'/'+(p.totalWindowFrames??'?')+'帧，仍在校验；暂存'+p.stagedEntries+'条、'+p.stagedEncodedBytes+'字节。':'等待空闲或下一单位。');
        else if(s.status?.phase==='complete')heatMessage.textContent='所选窗口预热完成。恢复时仍会重新检查，并等待确认。';
        else if(s.status?.problem)heatMessage.textContent='预热未完成：'+describe(s.status.problem)+'。可调整参数后手动重试。';
        else if(s.status?.phase==='cancelled')heatMessage.textContent='已取消预热。';
        else heatMessage.textContent='填写参数并选择步骤后，可手动预热恢复窗口。';
    }
    async function load(next){
        if(disposed||flow.inspect().phase==='applying')return;flow.select(null);catalogController?.abort();const token=++catalogRevision,abort=new host.AbortController();catalogController=abort;catalogBusy=true;cursor=null;list.replaceChildren();render();say('正在读取已记录步骤…');let r;
        try{r=kind==='branches'?await api.listTimelineBranches({limit:20,cursor:next},{signal:abort.signal}):await api.listTimelineNodes({branchId:branchId,limit:20,cursor:next},{signal:abort.signal});}catch(e){r={ok:false,code:'CATALOG_FAILED',details:{reason:e.message}};}
        if(disposed||token!==catalogRevision||abort.signal.aborted)return;catalogBusy=false;catalogController=null;
        if(!r.ok){say('读取记录失败：'+describe(r));render();return;}cursor=r.value.nextCursor;
        for(const row of r.value.rows){
            if(kind==='branches'){const label=row.metadataVerified?(row.retainedFrames?'历史存档记录':row.parentBranchId?'回溯分支':'游戏记录')+' · '+new Date(row.createdAt).toLocaleString()+' · '+row.headSeq+'步':'不可用的记录来源';const b=button(label,list,'',()=>{if(token!==catalogRevision||catalogBusy)return;branchId=row.branchId;kind='nodes';void load(null);});b.dataset.branchId=row.branchId;b.dataset.unavailable=String(!row.metadataVerified||!row.compatible);}
            else{const b=button('第'+row.seq+'步'+(row.title?' · '+row.title:''),list,'',()=>{if(token===catalogRevision&&!catalogBusy)flow.select(row);});b.dataset.nodeId=row.nodeId;}
        }
        say(r.value.rows.length?'请选择记录来源或步骤。恢复前还会完整检查目标。':'本页没有已发布步骤。'+(cursor?'可继续查看下一页。':'可返回来源或刷新。'));render();
    }
    function open(show){
        if(flow.inspect().phase==='applying'){say('正在确认恢复结果，暂不能关闭；可以请求取消并等待真实结果。');return;}
        if(!show){catalogRevision++;catalogController?.abort();catalogController=null;catalogBusy=false;flow.cancel();heater.select(null);panel.hidden=true;toggle.setAttribute('aria-expanded','false');return;}
        panel.hidden=false;toggle.setAttribute('aria-expanded','true');kind='branches';branchId=null;void load(null);
    }
    function mount(){
        if(disposed||root)return;const parent=doc.getElementById('ui-bar-body');if(!parent||doc.getElementById('ab2-rewind-ui'))return;
        root=element('section',undefined,parent);root.id='ab2-rewind-ui';root.setAttribute('aria-label','AutoBackup 回溯');
        const style=element('style',undefined,root);style.textContent='#ab2-rewind-ui{font:inherit;text-align:left;max-width:100%;overflow-wrap:anywhere}#ab2-rewind-ui *{box-sizing:border-box}#ab2-rewind-ui [hidden]{display:none!important}#ab2-rewind-ui button{font:inherit;white-space:normal;max-width:100%;margin:.2em 0}#ab2-rewind-panel{border:1px solid #555;padding:.5em;max-height:65vh;overflow:auto}#ab2-rewind-list button{display:block}#ab2-rewind-ui :focus-visible{outline:2px solid currentColor}';
        toggle=button('回溯',root,'ab2-rewind-open',()=>open(panel.hidden));toggle.setAttribute('aria-expanded','false');toggle.setAttribute('aria-controls','ab2-rewind-panel');
        panel=element('div',undefined,root);panel.id='ab2-rewind-panel';panel.hidden=true;
        element('p','选择已记录的步骤，准备完成后再确认恢复。来源记录不代表已识别角色，请核对步骤。',panel);
        refresh=button('刷新来源',panel,'ab2-rewind-refresh',()=>{kind='branches';branchId=null;void load(null);});back=button('返回来源',panel,'ab2-rewind-back',()=>{kind='branches';branchId=null;void load(null);});more=button('下一页',panel,'ab2-rewind-more',()=>{if(cursor)void load(cursor);});
        list=element('div',undefined,panel);list.id='ab2-rewind-list';previousStep=button('前一步',panel,'ab2-rewind-previous-step',()=>flow.navigate('previous'));nextStep=button('后一步',panel,'ab2-rewind-next-step',()=>flow.navigate('next'));prepare=button('准备恢复',panel,'ab2-rewind-prepare',()=>{void flow.prepare();});confirm=element('div',undefined,panel);confirm.id='ab2-rewind-confirm';confirm.hidden=true;apply=button('确认恢复到所选步骤',confirm,'ab2-rewind-apply',()=>{void flow.apply();});
        const heat=element('details',undefined,panel);heat.id='ab2-rewind-heat';element('summary','预热恢复窗口',heat);element('p','仅手动启动；参数不预填。进度需手动刷新，预热不会恢复游戏。',heat);
        const heatParams=element('div',undefined,heat);heatParams.id='ab2-preheat-params';
        for(const [key,label,max] of [['maxEntries','缓存条目上限',10000],['maxEncodedBytes','缓存字节上限',1073741824],['maxReads','最多读取次数',1000000],['maxPayloadBytes','正文字节上限',1073741824],['maxMs','重建时限（毫秒）',600000],['delayMs','目标间隔（毫秒）',60000],['blockedPollMs','忙碌重查间隔（毫秒）',60000]]){const lab=element('label',label+' ',heatParams),n=element('input',undefined,lab);n.type='number';n.min='1';n.max=String(max);n.step='1';n.id='ab2-preheat-'+key;n.style.maxWidth='100%';heatFields[key]=n;listen(n,'input',renderHeat);element('br',undefined,heatParams);}
        heatStart=button('预热所选窗口',heat,'ab2-preheat-start',()=>{const q={};for(const [k,n] of Object.entries(heatFields))q[k]=n.value?Number(n.value):null;heater.start(q);});heatRefresh=button('刷新预热进度',heat,'ab2-preheat-refresh',()=>heater.refresh());heatCancel=button('取消预热',heat,'ab2-preheat-cancel',()=>heater.cancel());heatMessage=element('p',undefined,heat);heatMessage.id='ab2-preheat-message';heatMessage.setAttribute('role','status');
        cancel=button('取消准备 / 请求取消恢复',panel,'ab2-rewind-cancel',()=>flow.cancel());button('关闭',panel,'ab2-rewind-close',()=>open(false));message=element('p','尚未选择步骤。',panel);message.id='ab2-rewind-message';message.setAttribute('role','status');message.setAttribute('aria-live','polite');
        listen(root,'keydown',e=>{if(e.key==='Escape'&&!panel.hidden){e.preventDefault();open(false);}});render();
    }
    mount();if(host.jQuery){const target=host.jQuery(doc),event=':storyready.ab2RewindUI';target.on(event,mount);cleanup.push(()=>target.off(event,mount));}
    return {installed:true,inspect:()=>({...flow.inspect(),preheat:heater.inspect()}),dispose:function(){heater.dispose();disposed=true;catalogRevision++;catalogController?.abort();flow.dispose();for(const fn of cleanup)fn();root?.remove();}};
}
