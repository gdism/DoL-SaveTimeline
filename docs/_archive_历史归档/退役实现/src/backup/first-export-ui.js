// Only an actual answer creates a first-export outcome. Merely opening/importing does not.
function installFirstExportUI(host, api, parent, actions) {
    const doc = host.document;
    if (!doc?.createElement || !parent || typeof api.readFirstExportRecord !== 'function') return { dispose() {} };
    let disposed = false, busy = false, refreshNeeded = false, visible = false, error = null, pendingAnswer = null;
    const cleanup = [], root = doc.createElement('section'); parent.appendChild(root);
    root.id = 'ab2-first-export-panel'; root.hidden = true; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'false');
    root.setAttribute('aria-label', '首载全量导出');
    root.setAttribute('style', 'position:fixed;top:15%;left:20%;width:60%;max-height:70vh;overflow:auto;z-index:10000;background:#222;color:#eee;border:1px solid #aaa;padding:1em');
    const question = doc.createElement('p'); question.textContent = '是否先进行一次全量备份以保证存档安全？'; root.appendChild(question);
    function button(text, id, fn) { const n = doc.createElement('button'); n.type = 'button'; n.textContent = text; n.id = 'ab2-first-export-' + id; root.appendChild(n); n.addEventListener('click', fn); cleanup.push(() => n.removeEventListener('click', fn)); return n; }
    const yes = button('先进行全量备份', 'yes', () => void answer('accepted'));
    const no = button('暂不备份', 'no', () => void answer('declined'));
    const imported = button('导入已有全量备份', 'import', () => { if (!busy && !disposed) { actions.import?.(); visible = false; render(); } });
    const close = button('关闭', 'close', () => void answer('dismissed'));
    const retry = button('手动重试', 'retry', () => { if (pendingAnswer) void answer(pendingAnswer); else void refresh(); });
    const message = doc.createElement('p'); message.id = 'ab2-first-export-message'; message.setAttribute('role', 'status'); root.appendChild(message);
    function render() {
        if (disposed) return;
        root.hidden = !visible; root.dataset.active = String(busy); root.dataset.resultCode = error?.code || '';
        for (const n of [yes, no, imported, close, retry]) n.disabled = busy;
        retry.hidden = !error;
        message.textContent = error ? '未完成：' + error.code + (error.details?.reason ? '：' + error.details.reason : '') + '。请手动重试；尚未自动备份。' : busy ? '正在核对并保存询问记录。' : '也可稍后通过“全量导出”手动备份。';
    }
    async function refresh() {
        if (disposed) return;
        if (busy) { refreshNeeded = true; return; }
        busy = true; error = null; render();
        try {
            const r = await api.readFirstExportRecord();
            if (disposed) return;
            if (!r?.ok) { error = r || failure('FIRST_EXPORT_READ_FAILED', 'first-export-ui'); visible = true; }
            else if (r.value?.state === 'unrecorded' && r.value.record === null) visible = true;
            else if (r.value?.state === 'recorded' && r.value.record?.gameId === host.Config?.saves?.id) { visible = false; pendingAnswer = null; }
            else { visible = true; error = failure('FIRST_EXPORT_STATE_UNVERIFIED', 'first-export-ui'); }
        } catch (e) { visible = true; error = failure('FIRST_EXPORT_READ_FAILED', 'first-export-ui', { reason: String(e.message || e) }); }
        finally { busy = false; render(); if (refreshNeeded && !disposed) { refreshNeeded = false; void refresh(); } }
    }
    async function answer(choice) {
        if (disposed || busy || !visible) return;
        busy = true; pendingAnswer = choice; error = null; render();
        try {
            const r = await api.recordFirstExportOutcome({ formatVersion: 1, gameId: host.Config?.saves?.id,
                firstExport: { answer: choice, answeredAt: new Date().toISOString(), modVersion: api.version, saveMechanism: null } });
            if (disposed) return;
            if (!r?.ok) { error = r || failure('FIRST_EXPORT_WRITE_FAILED', 'first-export-ui'); return; }
            if (r.value?.state !== 'recorded' || r.value.record?.gameId !== host.Config?.saves?.id || typeof r.value.created !== 'boolean') {
                error = failure('FIRST_EXPORT_STATE_UNVERIFIED', 'first-export-ui'); return;
            }
            visible = false; pendingAnswer = null;
            // An existing record won a concurrent write: do not invent a new accepted outcome.
            if (choice === 'accepted' && r.value.created && r.value.record.firstExport?.answer === 'accepted') actions.export?.();
        } catch (e) { error = failure('FIRST_EXPORT_WRITE_FAILED', 'first-export-ui', { reason: String(e.message || e) }); }
        finally { busy = false; render(); if (refreshNeeded && !disposed) { refreshNeeded = false; void refresh(); } }
    }
    const off = api.subscribeFirstExportState?.(() => void refresh());
    const keydown = e => { if (e.key === 'Escape' && !root.hidden) { e.preventDefault(); e.stopPropagation(); void answer('dismissed'); } };
    root.addEventListener('keydown', keydown); cleanup.push(() => root.removeEventListener('keydown', keydown));
    void refresh();
    return { refresh, dispose() { if (disposed) return; disposed = true; off?.(); for (const f of cleanup) f(); root.remove(); } };
}
