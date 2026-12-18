// A readonly lookup is separate from explicit continuation of a durable clone operation.
function installCloneContinuationUI(host, api, parent) {
    const doc = host.document;
    if (!doc?.createElement || !parent || typeof api.createCloneTransfer !== 'function') return { dispose() {} };
    const cleanup = [], flow = api.createCloneTransfer();
    let disposed = false, busy = false, localError = null, displayedBudget = null;
    const element = (tag, text, p) => { const n = doc.createElement(tag); if (text !== undefined) n.textContent = text; p?.appendChild(n); return n; };
    function listen(n, event, fn) { n.addEventListener(event, fn); cleanup.push(() => n.removeEventListener(event, fn)); }
    function button(text, p, id, fn) { const n = element('button', text, p); n.id = 'ab2-clone-' + id; n.type = 'button'; listen(n, 'click', fn); return n; }
    const root = element('section', undefined, parent); root.id = 'ab2-clone-root';
    const toggle = button('接续全量导入', root, 'open', () => { panel.hidden = false; toggle.setAttribute('aria-expanded', 'true'); render(); identifier.focus(); });
    const panel = element('div', undefined, root); panel.id = 'ab2-clone-panel'; panel.hidden = true;
    toggle.setAttribute('aria-controls', panel.id); toggle.setAttribute('aria-expanded', 'false');
    element('p', '输入此前导入结果中的操作编号，查看本浏览器保存的导入记录。查看不会开始恢复；来源包、恢复前保护和原回执继续保留。', panel);
    const label = element('label', '导入操作编号', panel), identifier = element('input', undefined, label);
    identifier.id = 'ab2-clone-operation'; identifier.type = 'text'; identifier.maxLength = 36; identifier.autocomplete = 'off';
    const lookup = button('查看导入记录', panel, 'lookup', () => { void perform(() => flow.resume(identifier.value.trim())); });
    const identity = element('p', undefined, panel); identity.id = 'ab2-clone-identity';
    const pendingMessage=element('p',undefined,panel);pendingMessage.id='ab2-clone-pending-result';
    const pendingButton=button('只读查询未确认的恢复操作',panel,'pending',async()=>{
        if(busy||disposed)return;
        busy=true;ack.checked=false;undoAck.checked=false;render();
        try{
            const response=await api.inspectPendingRecovery();
            if(!response.ok){pendingMessage.textContent='查询失败。'+describe(response);return;}
            const rows=response.value.pending;
            pendingMessage.textContent=rows.length?'以下操作的应用结果未确认，请保留保护副本，勿重复执行。'+
                rows.map(row=>row.module+' / '+row.phase+' / '+row.operationId).join('；'):
                '当前游戏的已知恢复库没有待核验操作。这不证明所有导入都已完成。';
        }catch(error){pendingMessage.textContent='查询失败。'+error.message;}
        finally{busy=false;render();}
    });
    pendingButton.hidden=!api.inspectPendingRecovery;
    const undoBox=element('div',undefined,panel);
    element('p','撤回只恢复本次导入应用前的游戏会话。已导入的存档库、设置和日志保留，原生槽位不改写。会先保护你现在的进度。',undoBox);
    let undo=null,undoController=null;
    const prepareUndo=button('准备撤回当前会话',undoBox,'undo-prepare',()=>void runUndo(false));
    const undoLabel=element('label',undefined,undoBox),undoAck=element('input',undefined,undoLabel);
    undoAck.id='ab2-clone-undo-confirm';undoAck.type='checkbox';
    element('span','我确认离开现在的进度，恢复导入前的会话',undoLabel);
    const applyUndo=button('确认撤回当前会话',undoBox,'undo-apply',()=>void runUndo(true));
    const undoMessage=element('p',undefined,undoBox);undoMessage.id='ab2-clone-undo-message';
    listen(undoAck,'change',render);
    function releaseUndo(){
        undoAck.checked=false;
        if(undo){api.releaseSafetyPreparation(undo.operationId);undo=null;}
    }
    async function runUndo(applying){
        if(disposed||busy||undoController||undoBox.hidden||(applying&&(!undo||!undoAck.checked)))return;
        busy=true;undoAck.checked=false;undoController=new host.AbortController();
        const options={signal:undoController.signal},id=flow.inspect().operationId;
        undoMessage.textContent=applying?'正在撤回当前会话。':'正在核验原回执并保护当前进度。';render();
        try{
            const r=await (applying?api.applySessionRestore(undo.operationId,options):api.prepareCloneSessionUndo(id,options));
            if(!applying&&r.ok){
                undo=r.value;
                if(disposed||options.signal.aborted){releaseUndo();undoMessage.textContent='已取消准备。';return;}
                undoMessage.textContent='当前进度已保护，尚未撤回。保护编号 '+undo.operationId;
            }else{
                const ref=undo?.operationId||r.details?.operationId||'尚未生成';
                const pendingIds=r.details?.pending?.map(row=>row.operationId).join('、');
                const verified=applying&&r.ok&&r.value.stateApplied===true&&r.value.receiptVerified===true&&r.value.targetSha256===undo.targetSha256;
                const outcome=r.details?.compensationVerified?'已核验补偿，当前会话已恢复到撤回操作前。':
                    r.details?.stateApplied===false&&!r.details?.applicationAttempted?'本次没有应用会话。':
                    '当前会话结果待核验，请勿重放，重启后可查询未确认的恢复操作。';
                undoMessage.textContent=(verified?'已核验会话撤回。其他库和配置保留。':
                    '撤回未完成。'+describe(r)+'。'+outcome+'原导入的库和设置不随本次撤回改变。')+
                    ' 原导入编号 '+id+'，本次操作编号 '+ref+(pendingIds?'。待核验编号 '+pendingIds:'');
            }
        }catch(e){undoMessage.textContent='结果待核验，操作编号 '+(undo?.operationId||id)+'。'+e.message;}
        finally{if(applying)releaseUndo();busy=false;undoController=null;render();}
    }
    const ackLabel = element('label', undefined, panel), ack = element('input', undefined, ackLabel);
    ack.id = 'ab2-clone-confirm'; ack.type = 'checkbox';
    element('span', '我确认继续此导入：核验并接收来源内容、恢复尚未应用的当前进度和配置。已确认应用的旧进度不会重放；原生存档槽不改写，mod不会自动安装。', ackLabel);
    const apply = button('确认继续导入', panel, 'apply', () => { if (ack.checked && flow.inspect().canApply) void perform(() => flow.apply()); });
    const reprepare = button('重新准备尚未应用的当前进度', panel, 'reprepare', () => { if (flow.inspect().canReprepare) void perform(() => flow.reprepare()); });
    element('p', '重新准备会保存新的恢复前副本，不会开始应用。已应用或结果不确定时会拒绝；准备成功后仍需再次确认。', panel);
    const budgetBox = element('details', undefined, panel); budgetBox.id = 'ab2-clone-exec-budget-host'; element('summary', '调整本次执行预算', budgetBox);
    element('p', '只修改此操作的执行限制，不改变来源、保护包、历史记录或其他组件预算，也不会自动继续。保存后须重新确认。', budgetBox);
    function budgetField(label, name, max) {
        const n = element('input', undefined, element('label', label, budgetBox)); n.id = 'ab2-clone-budget-' + name;
        n.type = 'number'; n.min = '1'; n.max = String(max); n.step = '1'; return n;
    }
    const steps = budgetField('协调步骤上限（不是游戏步数，1—8192）', 'steps', 8192);
    const milliseconds = budgetField('整次执行耗时上限（毫秒，最多3600000；600000为10分钟）', 'ms', 3600000);
    const idle = budgetField('游戏忙后重查间隔（毫秒，1—60000）', 'idle', 60000);
    const revise = button('只保存执行预算', budgetBox, 'budget-save', () => {
        const fields = [steps, milliseconds, idle], values = fields.map(n => /^[1-9][0-9]*$/.test(n.value.trim()) ? Number(n.value) : NaN);
        if (!values.every((v, i) => Number.isSafeInteger(v) && v <= Number(fields[i].max))) { localError = 'REQUEST_INVALID：请填写范围内的正整数执行预算'; ack.checked = false; render(); return; }
        void perform(() => flow.reviseExecutionBudget({ maxSteps: values[0], maxMs: values[1], idlePollMs: values[2] }));
    });
    const admissionEditor = installCloneAdmissionBudgetEditor(host,panel,flow,perform,()=>{ack.checked=false;localError=null;render();});
    const inventoryView = installCloneTargetInventoryUI(host,panel,api,flow,perform,()=>{ack.checked=false;localError=null;render();},'ab2-clone');
    const cancel = button('请求取消当前操作', panel, 'cancel', () => { ack.checked = false; inventoryView.cancel(); undoController?.abort();flow.cancel(); render(); });
    const close = button('关闭', panel, 'close', hide);
    const message = element('p', undefined, panel); message.id = 'ab2-clone-message'; message.setAttribute('role', 'status'); message.setAttribute('aria-live', 'polite');
    function hide() {
        if(undoController){undoController.abort();return;}
        if(undo){releaseUndo();undoMessage.textContent='撤回准备已取消，保护副本保留。';render();}
        ack.checked = false;
        inventoryView.cancel();
        if (busy || flow.inspect().active) { flow.cancel(); render(); return; }
        panel.hidden = true; toggle.setAttribute('aria-expanded', 'false'); toggle.focus();
    }
    function describe(r) { return (r?.code || 'UNKNOWN') + (r?.details?.reason ? '：' + r.details.reason : ''); }
    async function perform(fn) {
        if (disposed || busy) return;
        busy = true; ack.checked = false; localError = null; render();
        try { const r = await fn(); if (!r?.ok) localError = describe(r); }
        catch (e) { localError = '操作结果未确认：' + String(e?.message || e); }
        finally { busy = false; render(); }
    }
    function render() {
        if (disposed) return;
        const s = flow.inspect(), active = busy || s.active, r = s.result, facts = r?.ok ? r.value || {} : r?.details || {};
        pendingButton.disabled=active;
        undoBox.hidden=!['verified-history','complete'].includes(s.phase)||!api.prepareCloneSessionUndo;
        prepareUndo.disabled=active||!!undo;undoAck.disabled=active||!undo;
        applyUndo.disabled=active||!undo||!undoAck.checked;
        panel.dataset.phase = s.phase; panel.dataset.operationId = s.operationId || '';
        panel.dataset.resultCode = r?.code || ''; panel.dataset.active = String(active);
        panel.dataset.coreVerified = String(facts.coreParticipantsVerified === true);
        panel.dataset.continuityPublished = String(facts.continuityPublished === true);
        panel.dataset.fullClone = 'false';
        const b = s.executionBudget, key = b ? [b.maxSteps, b.maxMs, b.idlePollMs].join(':') : null;
        if (key && key !== displayedBudget) { [steps.value, milliseconds.value, idle.value] = [b.maxSteps, b.maxMs, b.idlePollMs].map(String); displayedBudget = key; }
        const canRevise = !!s.operationId && ['ready', 'pending'].includes(s.phase);
        for (const n of [steps, milliseconds, idle]) n.disabled = active || !canRevise;
        revise.disabled = active || !canRevise;
        admissionEditor.render(s,active);
        inventoryView.render(active);
        identifier.disabled = active || !!s.operationId; lookup.disabled = active || !!s.operationId || !identifier.value.trim();
        ack.disabled = active || !s.canApply; apply.disabled = active || !s.canApply || !ack.checked;
        reprepare.disabled = active || !s.canReprepare; cancel.disabled = !active; close.disabled = false;
        identity.textContent = s.operationId ? '操作编号：' + s.operationId + '；保护副本编号：' + (s.protectionId || '尚未取得') : '';
        if(s.environmentReport&&s.canApply)identity.textContent+='。核对时的环境。'+describeCloneEnvironment(s.environmentReport);
        if (active) message.textContent = s.cancelRequested ? '已请求取消，正在等待真实结果；可能已有部分内容生效。' :
            s.phase === 'inspecting' ? '正在读取已有记录，尚未执行恢复。' : '正在核验或接续导入，请等待结果。';
        else if (localError) message.textContent = '未完成：' + localError + '。保留原数据、保护包和回执；检查原因后手动操作。';
        else if(s.phase==='verified-history')message.textContent='导入历史回执已完成。不会重放原导入，可单独准备会话撤回。';
        else if (s.phase === 'complete') message.textContent = '本次支持范围内的导入已完成并核验，可以继续游戏。原生槽位未改写、mod未安装；完整跨设备克隆验收仍未完成。' +
            describeClonePhysicalAttachmentCoverage(facts.cloneCoverage?.physicalAttachmentCoverage) +
            (facts.needsFirstExportInquiry ? '来源缺首载询问记录，仍需按规则重新询问；本入口未自动导出。' : '') +
            (s.cancelRequested ? '取消请求到达时操作已完成，以此真实结果为准。' : '');
        else if (r?.ok && typeof facts.componentBudgetRevised==='boolean') message.textContent='本组预算已保存并核验，尚未继续恢复。请重新确认后手动继续。';
        else if (r?.ok && facts.executionBudget) message.textContent = '执行预算已保存并核验，尚未继续恢复。请重新确认后手动继续。';
        else if (s.operationId) message.textContent = s.result?.value?.historicalReceiptOnly || s.result?.value?.head ?
            '已读取历史回执；它不证明当前内容仍相同。勾选确认并继续后才会重新核验和执行。' :
            '操作记录已保留。确认继续会重新核验；重新准备本身不会恢复。';
        else message.textContent = '请输入已有导入的操作编号。本入口不读取新文件，也不会自动恢复。';
    }
    listen(identifier, 'input', () => { localError = null; ack.checked = false; render(); });
    listen(ack, 'change', render);
    for (const n of [steps, milliseconds, idle]) listen(n, 'input', () => { ack.checked = false; localError = null; render(); });
    listen(root, 'keydown', event => { if (event.key === 'Escape' && !panel.hidden) { event.preventDefault(); event.stopPropagation(); hide(); } });
    const unsubscribe = flow.subscribe(render);
    render();
    return { dispose() { if (disposed) return; disposed = true; undoController?.abort();if(!undoController)releaseUndo();unsubscribe(); admissionEditor.dispose(); inventoryView.dispose(); flow.dispose(); for (const fn of cleanup) fn(); root.remove(); } };
}
