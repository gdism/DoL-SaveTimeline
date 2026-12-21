function createCloneFullExportFlow(host, api, ownerDisposed) {
    const data = createDataTools(host.JSON);
    let phase = 'idle', prepared = null, result = null, controller = null, disposed = false;
    const gone = () => disposed || ownerDisposed?.(), listeners = new Set();
    function inspect() { return { phase: gone() ? 'disposed' : phase, active: !!controller, canDownload: !gone() && !controller && !!prepared,
        prepared: prepared ? { filename: prepared.filename, byteCount: prepared.byteCount, sha256: prepared.sha256, completion: prepared.completion,...(prepared.cloneContentExport?.rewindPresence?{rewindPresence:data.nativeData(prepared.cloneContentExport.rewindPresence)}:{}),...(prepared.cloneContentExport?.physicalAttachmentCoverage?{physicalAttachmentCoverage:data.nativeData(prepared.cloneContentExport.physicalAttachmentCoverage)}:{}) } : null,
        result: result ? data.nativeData(result) : null }; }
    function notify() { for (const f of listeners) try { f(inspect()); } catch (_) {} }
    function release() { if (prepared) api.releaseExport(prepared.handle); prepared = null; }
    async function prepare(configuration) {
        if (gone() || controller) return failure(gone() ? 'MODULE_DISPOSED' : 'OPERATION_BUSY', 'prepare-player-full-export');
        let request;
        try {
            const c = data.nativeData(configuration);
            request = copyCloneContentRequest(host, { requestId: host.crypto.randomUUID(), attachmentBudgets: c.budgets.attachmentBudgets,
                liveTimelineBudgets: c.budgets.liveTimelineBudgets, runtimeLogBudget: c.budgets.runtimeLogBudget,
                loadedLibraryBudgets: data.nativeData(c.budgets), loadedArchiveBudget: c.loadedArchiveBudget });
        } catch (e) { result = failure(e.code || 'REQUEST_INVALID', 'prepare-player-full-export', { reason: e.message }); notify(); return result; }
        release(); controller = new host.AbortController(); phase = 'preparing'; result = null; notify();
        let candidate = null;
        try {
            const r = await api.prepareCloneContentExport(request, { signal: controller.signal });
            if (r?.ok) candidate = r.value;
            if (gone() || controller.signal.aborted) throw Object.assign(Error('已取消准备，未请求下载'), { code: 'CANCELLED' });
            if (!r?.ok) { result = r || failure('EXPORT_PREPARATION_FAILED', 'prepare-player-full-export'); phase = 'error'; return result; }
            const q = candidate?.cloneContentExport;
            if (typeof candidate?.handle !== 'string' || !candidate.handle || typeof candidate.filename !== 'string' ||
                    !Number.isSafeInteger(candidate.byteCount) || candidate.byteCount < 1 || !/^[0-9a-f]{64}$/.test(candidate.sha256 || '') ||
                    candidate.completion !== 'complete' || candidate.manifest?.requestId !== request.requestId ||
                    q?.selectionForced !== true || q.pendingLogsIncluded !== true || q.completion !== 'complete' ||
                    !Array.isArray(q.missingItems) || q.missingItems.length)
                throw Object.assign(Error('共用清单完整准备回执尚未核验'), { code: 'EXPORT_PREPARATION_UNVERIFIED' });
            const notices=[];
            const labels={NATIVE_HIDDEN_PROJECTED:'非枚举自有字段',NATIVE_ARRAY_PROJECTED:'数组空位或额外属性',NATIVE_ALIAS_PROJECTED:'共享引用',
                NATIVE_CLASS_PROJECTED:'对象原型及私有状态'};
            for(const warning of r.warnings||[]){
                const code=warning?.code;
                if(typeof code==='string'&&Object.hasOwn(labels,code)&&!notices.includes(labels[code]))notices.push(labels[code]);
            }
            const conversionNotice=notices.length?'注意，普通存档转换可能丢失'+notices.join('、')+'。完整清单不保证原库结构无损。':'';
            prepared = candidate; candidate = null;
            result = ok({ prepared: true, conversionNotice, filename: prepared.filename, byteCount: prepared.byteCount, sha256: prepared.sha256,
                selectionForced: true, completion: 'complete', cloneContentExport: data.nativeData(q), downloadRequested: false, diskConfirmed: false, fullClone: false });
            phase = 'ready'; return result;
        } catch (e) { result = failure(e.code || 'EXPORT_PREPARATION_FAILED', 'prepare-player-full-export', { reason: e.message, ...(typeof e.path === 'string' ? { path: e.path } : {}), downloadRequested: false, diskConfirmed: false }); phase = e.code === 'CANCELLED' ? 'cancelled' : 'error'; return result; }
        finally { if (candidate?.handle) api.releaseExport(candidate.handle); controller = null; notify(); }
    }
    function download() {
        if (!inspect().canDownload) return failure(gone() ? 'MODULE_DISPOSED' : 'OPERATION_BUSY', 'download-player-full-export');
        try {
            const r = api.requestExportDownload(prepared.handle);
            if (!r?.ok) { result = r || failure('DOWNLOAD_FAILED', 'download-player-full-export'); phase = 'error'; }
            else if (r.value?.status !== 'download-requested' || r.value.diskConfirmed !== false || r.value.sha256 !== prepared.sha256)
                { result = failure('DOWNLOAD_RESULT_UNVERIFIED', 'download-player-full-export', { reason: '下载请求回执不符，不能确认磁盘已保存', diskConfirmed: false }); phase = 'error'; }
            else { result = r; phase = 'download-requested'; }
        } catch (e) { result = failure('DOWNLOAD_FAILED', 'download-player-full-export', { reason: String(e.message || e), diskConfirmed: false }); phase = 'error'; }
        notify(); return result;
    }
    function cancel() { controller?.abort(); if (!controller && phase !== 'download-requested') { release(); phase = 'cancelled'; result = null; } notify(); }
    return { prepare, download, cancel, inspect, subscribe(f) { listeners.add(f); return () => listeners.delete(f); },
        dispose() { if (disposed) return; disposed = true; controller?.abort(); release(); listeners.clear(); } };
}
function savedOnlyReason(result) {
    if (!result || result.ok) return null;
    if (result.code === 'CAPTURE_RESTRICTED') return 'current';
    if (result.code === 'REWIND_DATA_UNAVAILABLE' || result.details?.rewindProbeFailed === true) return 'rewind';
    return null;
}
function formatCloneExportFailureDetail(r) {
    const cause = r?.details?.cause;
    const stage = cause?.phase || r?.details?.cloneExportStage || r?.phase;
    const rawPath = r?.details?.path || cause?.path;
    const cleanPath = typeof rawPath === 'string' && rawPath.trim()
        ? rawPath.replace(/[\x00-\x1f\x7f]/g, '?').slice(0, 256) : '';
    const ref = cause?.slotRef || r?.details?.slotRef;
    const slotText = ref && typeof ref.backend === 'string' && typeof ref.id === 'string'
        ? ref.backend + '/' + ref.id : '';
    const frame = Number.isSafeInteger(cause?.frameIndex) ? cause.frameIndex
        : Number.isSafeInteger(r?.details?.frameIndex) ? r.details.frameIndex : null;
    const parts = [];
    if (typeof stage === 'string' && stage) parts.push('阶段：' + stage);
    if (slotText) parts.push('槽位：' + slotText);
    if (frame !== null) parts.push('第 ' + frame + ' 帧');
    if (cleanPath) parts.push('位置：' + cleanPath);
    return parts.length ? '（' + parts.join('；') + '）' : '';
}
function sessionExportFailed(result){
    return result?.ok===false&&result.details?.cause?.phase==='capture-session'&&
        !['CAPTURE_RESTRICTED','CANCELLED','SOURCE_CHANGED','MODULE_DISPOSED'].includes(result.code);
}
function installCloneFullExportUI(host, api, parent, prepareSavedOnly, prepareCurrentOnly) {
    const doc = host.document;
    if (!doc?.createElement || !parent) return { dispose() {} };
    const cleanup = [], flow = createCloneFullExportFlow(host, api);
    let disposed = false, parameters = null, localError = null;
    const el = (tag, text, p) => { const n = doc.createElement(tag); if (text !== undefined) n.textContent = text; p?.appendChild(n); return n; };
    function listen(n, type, fn) { n.addEventListener(type, fn); cleanup.push(() => n.removeEventListener(type, fn)); }
    function button(text, p, id, fn) { const n = el('button', text, p); n.type = 'button'; n.id = 'ab2-full-export-' + id; listen(n, 'click', fn); return n; }
    const root = el('section', undefined, parent), toggle = button('全量导出', root, 'open', () => open(false)), panel = el('div', undefined, root);
    root.id = 'ab2-full-export-root'; panel.id = 'ab2-full-export-panel'; panel.hidden = true; toggle.setAttribute('aria-controls', panel.id); toggle.setAttribute('aria-expanded', 'false');
    el('p', '按共用清单准备：' + backupContentDescription('full') + '。此入口强制全量；缺件或未支持范围明确报告，准备完成后须再次点击下载。', panel);
    const budgetParent = el('div', undefined, panel); budgetParent.id = 'ab2-full-export-budget-host';
    const prepare = button('准备全量导出 / 手动重试', panel, 'prepare', start), download = button('下载已准备的全量包', panel, 'download', () => { localError = null; flow.download(); render(); });
    button('取消准备', panel, 'cancel', () => flow.cancel());
    button('关闭', panel, 'close', () => { if (flow.inspect().active) { flow.cancel(); return; } panel.hidden = true; toggle.setAttribute('aria-expanded', 'false'); toggle.focus(); });
    const message = el('p', undefined, panel); message.id = 'ab2-full-export-message'; message.setAttribute('role', 'status'); message.setAttribute('aria-live', 'polite');
    const savedOnly = button('另行准备缺件 ZIP（仅槽位和隐式存档正文）', panel, 'saved-only', () => {
        const result = flow.inspect().result, reason = savedOnlyReason(result);
        if (!savedOnly.hidden && !disposed && reason) prepareSavedOnly(reason, result.code);
    });
    const currentOnly=button('另行准备当前普通 .save ZIP（不含完整会话和其他内容）',panel,'current-only',()=>{
        if(!disposed&&!currentOnly.hidden&&!flow.inspect().active&&sessionExportFailed(flow.inspect().result))
            prepareCurrentOnly();
    });
    function open(begin) { if (disposed) return; panel.hidden = false; toggle.setAttribute('aria-expanded', 'true'); if (!parameters) parameters = createCloneImportParameterForm(host, budgetParent, true); render(); if (begin) start(); }
    function start() { if (disposed || flow.inspect().active) return; const c = parameters?.read(); if (!c?.ok) { localError = c?.details?.reason || '请先填写本次处理预算'; render(); return; } localError = null; void flow.prepare(c.value.configuration); }
    function render() {
        if (disposed) return;
        const s = flow.inspect(), r = s.result; panel.dataset.phase = s.phase; panel.dataset.active = String(s.active); panel.dataset.resultCode = r?.code || ''; panel.dataset.diskConfirmed = 'false';
        const moduleScope=s.prepared?.rewindPresence?.state==='verified-absent'?' 回溯模块当前未加载；已核验的相关持久数据为空，本包包含备份模块内容。':'';
        prepare.disabled = s.active; download.disabled = !s.canDownload; parameters?.setDisabled(s.active);
        const reason = savedOnlyReason(r);
        currentOnly.hidden=!prepareCurrentOnly||!!localError||s.active||!!reason||!sessionExportFailed(r);
        savedOnly.hidden = !prepareSavedOnly || !!localError || s.active || !reason;
        if (!savedOnly.hidden && reason === 'rewind') message.textContent =
            '全量导出未完成（' + r.code + '）。' + (r.details?.rewindProbeFailed ? '无法核实回溯库范围。' : '有回溯数据或归属不明的记录，请加载兼容回溯模块再手动重试。') +
            '也可另行导出已有槽位和隐式存档正文，不含当前进度、回溯、附件、配置或日志，不能用于完整恢复。';
        else if (!savedOnly.hidden) message.textContent = '全量导出未完成（CAPTURE_RESTRICTED）。当前页面或模式禁止采集进度，请在允许保存时手动重试。也可另行导出已有存档，不含当前会话、附件、配置或日志，不能用于完整克隆。';
        else if (localError) message.textContent = '尚未准备：' + localError + '。补齐后手动重试。';
        else if (s.active) message.textContent = '正在收集并核验完整清单，尚未请求下载。';
        else if (s.phase === 'download-requested') message.textContent = '已向浏览器请求下载，请在下载列表确认文件落盘；模组不能确认磁盘已保存。' + describeClonePhysicalAttachmentCoverage(s.prepared?.physicalAttachmentCoverage)+moduleScope;
        else if (s.phase === 'ready') message.textContent = (r?.value?.conversionNotice||'') + '完整清单已准备并核验：' + s.prepared.filename + '（' + s.prepared.byteCount + '字节）。请点击下载；完整跨设备克隆验收仍未完成。' + describeClonePhysicalAttachmentCoverage(s.prepared?.physicalAttachmentCoverage)+moduleScope;
        else if (!currentOnly.hidden) message.textContent='全量导出失败，完整会话无法采集。'+r.code+' '+
            (r.details?.reason||'')+formatCloneExportFailureDetail(r)+
            '。未自动缩减。可点击另行采集点击时的当前普通档，不含其他选择，不能用于完整克隆。';
        else if (r && !r.ok) message.textContent = '未完成：' + r.code + (r.details?.reason ? '：' + r.details.reason : '') +
            formatCloneExportFailureDetail(r) +
            (r.details?.missingItems?.length ? '；缺件：' + r.details.missingItems.map(v => v.name || v.ref || v.kind || v.code).join('；') : '') + '。未自动缩减或重试；请处理原因后手动重试。';
        else if (s.phase === 'cancelled') message.textContent = '已取消准备，未请求下载；持久数据未删除。';
        else message.textContent = '填写本次处理预算后准备全量内容；下载必须由玩家另行点击。';
    }
    const unsubscribe = flow.subscribe(render); render();
    return { open, dispose() { if (disposed) return; disposed = true; unsubscribe(); flow.dispose(); parameters?.dispose(); for (const fn of cleanup) fn(); root.remove(); } };
}
