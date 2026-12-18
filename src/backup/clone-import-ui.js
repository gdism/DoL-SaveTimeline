// A file read never authorizes restoration. Late reads cannot replace a newer selection.
function createCloneFileReader(host, flow, limit, changed) {
    let revision = 0, reading = false, disposed = false, result = null;
    const notify = () => { if (!disposed) changed?.(); };
    const inspect = () => ({ reading, result });
    async function select(file) {
        const s = flow.inspect();
        if (disposed || s.active || s.operationId) return failure(disposed ? 'MODULE_DISPOSED' : 'OPERATION_BUSY', 'read-clone-file');
        const token = ++revision; reading = false; result = null;
        const cleared = flow.select(null); if (!cleared.ok) return cleared;
        if (!file) { notify(); return cleared; }
        try {
            const max = limit();
            if (!Number.isSafeInteger(max) || max < 1 || max > 134217728 || !Number.isSafeInteger(file.size) || file.size < 1 ||
                    file.size > max || typeof file.name !== 'string' || !file.name.trim() || file.name.length > 512 || typeof file.arrayBuffer !== 'function')
                throw Object.assign(Error('文件为空、超出读取预算或不可读取'), { code: 'REQUEST_INVALID' });
            reading = true; notify();
            const buffer = await file.arrayBuffer();
            if (disposed || token !== revision) return failure('CANCELLED', 'read-clone-file');
            if (Object.prototype.toString.call(buffer) !== '[object ArrayBuffer]' || buffer.byteLength !== file.size || buffer.byteLength > max)
                throw Object.assign(Error('读取字节与已选文件大小不一致'), { code: 'FILE_READ_FAILED' });
            result = flow.select(new Uint8Array(buffer), file.name);
        } catch (e) {
            if (disposed || token !== revision) return failure('CANCELLED', 'read-clone-file');
            result = failure(e.code || 'FILE_READ_FAILED', 'read-clone-file', { reason: String(e.message || e) });
        } finally { if (!disposed && token === revision) { reading = false; notify(); } }
        return result;
    }
    function cancel() { revision++; reading = false; result = null; if (!flow.inspect().active && !flow.inspect().operationId) flow.select(null); notify(); }
    return { select, inspect, cancel, dispose() { disposed = true; revision++; reading = false; } };
}
function createCloneImportParameterForm(host, parent, exportMode = false) {
    const doc = host.document, d = cloneTransferDefaults(), fields = [], MiB = 1048576;
    const el = (tag, text, p) => { const n = doc.createElement(tag); if (text !== undefined) n.textContent = text; p?.appendChild(n); return n; };
    const root = el('details', undefined, parent); el('summary', exportMode ? '本次全量导出处理预算' : '本次导入预算', root);
    el('p', '已填写可修改的处理预算；确认适合本次操作后可直接使用。字节预算不等于实际内存；超限明确报告未完成，不截断或删除。这里不会修改持久设置。', root);
    function group(title) { const box = el('details', undefined, root); el('summary', title, box); return box; }
    function field(p, path, title, max, scale = 1, value) {
        const label = el('label', title, p), n = el('input', undefined, label);
        if (exportMode && (path === 'maxFileBytes' || path.startsWith('executionBudget.') || path.startsWith('budgets.storageBudget.'))) label.hidden = true;
        n.type = 'number'; n.min = String(1 / scale); n.max = String(max / scale); n.step = 'any'; n.value = value === undefined ? '' : String(value / scale);
        n.dataset.cloneBudget = path; n.dataset.cloneBudgetScale = String(scale); if (value === undefined) n.placeholder = '本次填写，无正式默认';
        const f = { n, path: path.split('.'), title, max, scale }; fields.push(f); return f;
    }
    const base = group('文件、包校验、保护和执行');
    const fileLimit = field(base, 'maxFileBytes', '所选文件上限（MiB）', 134217728, MiB, d.maxFileBytes);
    field(base, 'budgets.zipBudget.maxEntries', '包内文件条目上限', 4096, 1, d.zipMaxEntries);
    field(base, 'budgets.zipBudget.maxArchiveBytes', '每次校验的整个ZIP上限（MiB）', 134217728, MiB, d.zipMaxArchiveBytes);
    field(base, 'budgets.zipBudget.maxEntryBytes', '包内单条目上限（MiB）', 134217728, MiB, d.zipMaxEntryBytes);
    field(base, 'budgets.zipBudget.maxMs', '每次完整包校验耗时（秒）', 600000, 1000, d.zipMaxMs);
    field(base, 'budgets.storageBudget.maxBytes', '恢复前保护合计编码内容（MiB）', 536870912, MiB, d.protectionMaxBytes);
    field(base, 'budgets.storageBudget.maxMs', '恢复前保护准备耗时（秒）', 600000, 1000, d.protectionMaxMs);
    field(base, 'executionBudget.maxSteps', '协调步骤上限（不是游戏步数）', 8192, 1, d.executionMaxSteps);
    field(base, 'executionBudget.maxMs', '确认后整次执行耗时（秒）', 3600000, 1000, d.executionMaxMs);
    field(base, 'executionBudget.idlePollMs', '游戏忙后重查间隔（毫秒）', 60000, 1, d.executionIdlePollMs);
    const logs = group('接收日志');
    field(logs, 'budgets.runtimeLogBudget.maxEntries', '日志条数', 20000, 1, d.runtimeLogMaxEntries);
    field(logs, 'budgets.runtimeLogBudget.maxBytes', '日志UTF-8正文合计（MiB）', 16777216, MiB, d.runtimeLogMaxBytes);
    const loaded = group('独立已载入存档库');
    field(loaded, 'budgets.loadedSaveBudget.maxEntries', '本次独立条目数量', 4096, 1, d.loadedSaveMaxEntries);
    field(loaded, 'budgets.loadedSaveBudget.maxBytes', '独立库存档原包累计编码字节（MiB）', 1073741824, MiB, d.loadedSaveMaxBytes);
    field(loaded, 'budgets.loadedSaveBudget.maxMs', '独立库接收耗时（秒）', 300000, 1000, d.loadedSaveMaxMs);
    const working = group('可编辑已载入槽位（已确认默认，可为本次修改）'), workingDefaults=loadedSlotBudgetDefaults();
    const optional = [field(working,'budgets.workingSlotBudget.maxEntries','可编辑槽记录数（含删除标记）',4096,1,workingDefaults.maxEntries),field(working,'budgets.workingSlotBudget.maxBytes','可编辑槽正文及元数据编码合计（MiB）',134217728,MiB,workingDefaults.maxBytes),field(working,'budgets.workingSlotBudget.maxMs','可编辑槽核验耗时（秒）',300000,1000,workingDefaults.maxMs)];
    for(const f of optional)f.optional=true;
    const nested = group('已载入存档所带原包的逐层核验');
    field(nested, 'loadedArchiveBudget.maxDepth', '原包嵌套深度', 32, 1, d.loadedArchiveMaxDepth);
    field(nested, 'loadedArchiveBudget.maxBytes', '嵌套核验累计ZIP字节（MiB）', 1073741824, MiB, d.loadedArchiveMaxBytes);
    field(nested, 'loadedArchiveBudget.maxMs', '嵌套核验累计耗时（秒）', 600000, 1000, d.loadedArchiveMaxMs);
    for (const [key, title, binding] of [['attachmentBudgets', '存档所附完整回溯链', true], ['liveTimelineBudgets', '当前整个回溯库', false]]) {
        const box = group(title), prefix = 'budgets.' + key + '.', liveDefaults=liveTimelineOperationDefaults(), snapshotDefaults=binding?attachmentSnapshotDefaults():liveDefaults.snapshot, auditDefaults=binding?attachmentAuditDefaults():liveDefaults.audit, compressionDefaults=binding?attachmentCompressionDefaults():liveDefaults.compression;
        field(box, prefix + 'snapshot.maxRecords', '冻结清单记录数', 1000000,1,snapshotDefaults.maxRecords);
        field(box, prefix + 'snapshot.maxTableEncodedBytes', '冻结各表累计编码字节（MiB）', 1073741824, MiB,snapshotDefaults.maxTableEncodedBytes);
        field(box, prefix + 'snapshot.maxMs', '冻结耗时（秒）', 600000, 1000,snapshotDefaults.maxMs);
        field(box, prefix + 'frontier.maxQueues', '待写队列数', 100000, 1, binding?attachmentFrontierDefaults().maxQueues:liveDefaults.frontier.maxQueues);
        field(box, prefix + 'frontier.maxPendingNodes', '待写节点数', 1000000, 1, binding?attachmentFrontierDefaults().maxPendingNodes:liveDefaults.frontier.maxPendingNodes);
        field(box, prefix + 'frontier.maxMs', '待写记录截止核验耗时（秒）', 600000, 1000, binding?attachmentFrontierDefaults().maxMs:liveDefaults.frontier.maxMs);
        field(box, prefix + 'audit.maxReads', '完整链审核读取次数', 1000000, 1, auditDefaults.maxReads);
        field(box, prefix + 'audit.maxPayloadBytes', '完整链审核累计正文（MiB）', 1073741824, MiB, auditDefaults.maxPayloadBytes);
        field(box, prefix + 'audit.maxMs', '完整链审核耗时（秒）', 600000, 1000, auditDefaults.maxMs);
        field(box, prefix + 'compression.maxExpandedBytes', '解压后内容字节（MiB）', 1073741824, MiB, compressionDefaults.maxExpandedBytes);
        field(box, prefix + 'compression.maxCompressedBytes', '压缩内容字节（MiB）', 1073741824, MiB, compressionDefaults.maxCompressedBytes);
        field(box, prefix + 'compression.maxMs', '链压缩或解压耗时（秒）', 600000, 1000, compressionDefaults.maxMs);
        if (binding) {
            const d=attachmentBindingDefaults();
            field(box, prefix + 'binding.maxNormalChars', '关联正常存档文本字符数', 8388608,1,d.maxNormalChars);
            field(box, prefix + 'binding.maxChainChars', '关联回溯链文本字符数', 1073741824,1,d.maxChainChars);
            field(box, prefix + 'binding.maxMs', '主体与附件绑定核验耗时（秒）', 600000, 1000,d.maxMs);
        }
        field(box, prefix + 'envelope.maxChars', '完整链封装文本字符数', 1073741824,1,binding?attachmentEnvelopeDefaults().maxChars:liveDefaults.envelope.maxChars);
        field(box, prefix + 'envelope.maxMs', '该链或库完整处理耗时（秒）', 600000, 1000,binding?attachmentEnvelopeDefaults().maxMs:liveDefaults.envelope.maxMs);
    }
    function number(f) {
        const text = f.n.value.trim(), value = /^(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)$/.test(text) ? Number(text) * f.scale : NaN;
        if (!Number.isSafeInteger(value) || value < 1 || value > f.max) throw Object.assign(Error('请填写范围内的预算：' + f.title), { code: 'REQUEST_INVALID' });
        return value;
    }
    function read(partialMode) {
        try { const result = {}; for (const f of fields) {
            if(['preview','receive'].includes(partialMode)&&f.path[0]!=='maxFileBytes'&&
                !(f.path[0]==='budgets'&&f.path[1]==='zipBudget')&&
                !(partialMode==='receive'&&(f.path[0]==='loadedArchiveBudget'||f.path[1]==='loadedSaveBudget')))continue;
             if(f.optional&&!optional.some(v=>v.n.value.trim()!==''))continue; let o = result; for (const key of f.path.slice(0, -1)) o = o[key] || (o[key] = {}); o[f.path.at(-1)] = number(f); } return ok({ configuration: result }); }
        catch (e) { return failure(e.code || 'REQUEST_INVALID', 'clone-import-parameters', { reason: e.message }); }
    }
    return { read, fileLimit: () => number(fileLimit), setDisabled(value) { for (const f of fields) f.n.disabled = value; }, dispose() { root.remove(); } };
}
function installCloneImportUI(host, api, parent) {
    const doc = host.document;
    if (!doc?.createElement || !parent || typeof api.createCloneTransfer !== 'function') return { dispose() {} };
    const cleanup = [], el = (tag, text, p) => { const n = doc.createElement(tag); if (text !== undefined) n.textContent = text; p?.appendChild(n); return n; };
    let disposed = false, busy = false, previewing = false, localError = null, reader, unsubscribe, parameters = null;
    const flow = api.createCloneTransfer();
    const root = el('section', undefined, parent); root.id = 'ab2-import-root';
    function listen(n, type, fn) { n.addEventListener(type, fn); cleanup.push(() => n.removeEventListener(type, fn)); }
    function button(text, p, id, fn) { const n = el('button', text, p); n.type = 'button'; n.id = 'ab2-import-' + id; listen(n, 'click', fn); return n; }
    const toggle = button('导入全量 ZIP', root, 'open', () => open(false));
    function open(noFocus) { if (disposed) return; panel.hidden = false; toggle.setAttribute('aria-expanded', 'true'); if (!parameters) parameters = createCloneImportParameterForm(host, budgetParent); render(); if (noFocus !== true) file.focus(); }
    const panel = el('div', undefined, root); panel.id = 'ab2-import-panel'; panel.hidden = true; toggle.setAttribute('aria-controls', panel.id); toggle.setAttribute('aria-expanded', 'false');
    el('p', '先选择来源包并校验、保存目标完整保护；确认后才接收来源内容和恢复当前进度。存档进入独立“已载入存档”库，原生槽位不覆盖，mod不自动安装。', panel);
    const file = el('input', undefined, el('label', '选择全量ZIP', panel)); file.type = 'file'; file.accept = '.zip,application/zip'; file.id = 'ab2-import-file';
    let partialController=null,partialSelection=null,partialRows=null;
    const partialPreview=button('仅导入可用存档（先检查）',panel,'partial-preview',()=>partial(false));
    const partialMessage=el('p','',panel);
    partialMessage.id='ab2-import-partial-result';
    const partialCommit=button('确认将勾选项加入已载入存档',panel,'partial-confirm',()=>partial(true));
    function clearPartial(){
        partialSelection=null;partialRows?.remove();partialRows=null;
        partialMessage.textContent='';partialCommit.hidden=true;partialCommit.disabled=true;
    }
    clearPartial();
    function partial(commit){
        if(busy||disposed||flow.inspect().operationId||!flow.inspect().selection)return;
        const selected=file.files?.[0],p=parameters.read(commit?'receive':'preview');
        if(!p.ok){localError=describe(p);render();return;}
        const config=p.value.configuration;
        const ids=partialSelection?.boxes.filter(b=>b.checked).map(b=>b.value);
        if(!selected||commit&&!ids?.length)return;
        if(!commit)clearPartial();
        const controller=partialController=new host.AbortController();
        void perform(async()=>{
            try{
                if(commit){
                    const defaults=api.createCloneTransfer();
                    try{
                        const ready=defaults.configure({budgets:{},executionBudget:{}});
                        if(!ready.ok)return ready;
                        config.budgets={...defaults.inspect().admissionBudgets.budgets,...config.budgets};
                    }finally{defaults.dispose();}
                }
                if(selected.size>config.maxFileBytes)return failure('REQUEST_INVALID','partial-file');
                const bytes=new Uint8Array(await selected.arrayBuffer());
                if(disposed||controller.signal.aborted||selected!==file.files?.[0]||bytes.length!==selected.size)
                    return failure('CANCELLED','partial-file');
                const options={signal:controller.signal,loadedArchiveBudget:config.loadedArchiveBudget};
                if(commit){
                    const result=await api.importPartialSaves(bytes,{confirmed:true,archiveSha256:partialSelection.sha,entryIds:ids},config.budgets,options);
                    if(result.ok&&!disposed){
                        clearPartial();
                        partialMessage.textContent='已核验 '+ids.length+' 份，新增 '+result.value.added+' 份。请在已载入存档中另行读档。当前进度和设置未改变。';
                    }
                    return result;
                }
                const result=await api.inspectPartialArchive(bytes,config.budgets.zipBudget,options);
                if(!result.ok||disposed||controller.signal.aborted)return result;
                const v=result.value;
                partialMessage.textContent='可接收 '+v.saves.length+' 份，问题 '+v.problems.length+' 项，清单缺项 '+v.missingItems.length+' 项。未验证实际加载。原包将一并保存，不恢复设置或当前进度。';
                partialRows=el('div',undefined,panel);
                for(const item of [...v.problems,...v.missingItems].slice(0,50))
                    el('p',String(item?.path||item?.ref||'未识别条目')+' '+String(item?.code||'未知问题'),partialRows);
                const boxes=[];
                partialSelection={sha:v.sha256,boxes};
                for(const item of v.saves){
                    const label=item.kind==='slot'?'槽位 '+item.slotRef.backend+' '+item.slotRef.id:item.kind==='implicit'?'隐式备份 '+item.backupId:'当前进度副本';
                    const box=el('input',undefined,el('label',label+' ',partialRows));
                    box.type='checkbox';box.value=item.entryId;boxes.push(box);
                }
                partialCommit.hidden=!boxes.length;
                return result;
            }finally{partialController=null;}
        });
    }
    const preview = button('只读预览 ZIP', panel, 'preview', () => {
        if (preview.disabled || busy || disposed) return;
        previewText.textContent = '';
        const c = parameters.read();
        if (!c.ok) { localError = describe(c); render(); return; }
        clearPartial();
        const configured = flow.configure(c.value.configuration);
        if (!configured.ok) { localError = describe(configured); render(); return; }
        void perform(async () => {
            previewing = true; render();
            let r;
            try { r = await flow.preview(); }
            finally { previewing = false; }
            if (r.ok && !disposed) {
                const v = r.value;
                previewText.textContent = '只读核验通过。槽位 ' + v.slots + ' 份，隐式存档 ' + v.implicit +
                    ' 份，当前进度' + (v.current ? '已收录' : '未收录') + '。' +
                    (v.completion === 'partial' ? '缺件包，缺项 ' + v.missing + ' 项，不能完整恢复。' : '是否可完整恢复还需核对目标保护。') +
                    '未写入或恢复。'+describeCloneEnvironment(v.environment);
            }
            return r;
        });
    });
    const previewText = el('p', undefined, panel);
    previewText.id = 'ab2-import-preview-result';
    previewText.setAttribute('role','status');
    const extras = el('select', undefined, el('label', '目标中包外额外记录', panel)); extras.id = 'ab2-import-extras';
    for (const [value, text, disabled] of [['', '请选择处理方式', false], ['keep', '保留额外记录，先完整保护目标', false], ['remove', '不保留额外记录（暂不支持，不能选择）', true]]) { const n = el('option', text, extras); n.value = value; n.disabled = disabled; } extras.value = '';
    const collision = el('input', undefined, el('label', '同ID内容不同时停止，不覆盖现有记录', panel)); collision.type = 'checkbox'; collision.id = 'ab2-import-collision';
    const budgetParent = el('div', undefined, panel); budgetParent.id = 'ab2-import-budget-host';
    const prepare = button('校验并保存恢复前保护', panel, 'prepare', () => {
        if (disposed || busy || extras.value !== 'keep' || !collision.checked) return;
        const c = parameters.read(); if (!c.ok) { localError = describe(c); render(); return; }
        clearPartial();
        const configured = flow.configure(c.value.configuration); if (!configured.ok) { localError = describe(configured); render(); return; }
        void perform(() => flow.prepare({ extraRecords: 'keep', collisionPolicy: 'reject-different' }));
    });
    const ack = el('input', undefined, el('label', '我已核对来源，确认接收内容并恢复当前进度及配置', panel)); ack.id = 'ab2-import-confirm'; ack.type = 'checkbox';
    const apply = button('确认导入并恢复', panel, 'apply', () => { if (ack.checked && flow.inspect().canApply) void perform(() => flow.apply()); });
    const inventoryView = installCloneTargetInventoryUI(host,panel,api,flow,perform,()=>{ack.checked=false;localError=null;render();},'ab2-import');
    const cancel = button('请求取消', panel, 'cancel', () => { ack.checked = false; inventoryView.cancel(); if(partialController){partialController.abort();clearPartial();}else if(partialSelection)clearPartial();else if (reader.inspect().reading) reader.cancel(); else flow.cancel(); render(); });
    button('关闭', panel, 'close', hide);
    const identity = el('p', undefined, panel); identity.id = 'ab2-import-identity';
    const scope = el('p', undefined, panel); scope.id = 'ab2-import-scope';
    const message = el('p', undefined, panel); message.id = 'ab2-import-message'; message.setAttribute('role', 'status'); message.setAttribute('aria-live', 'polite');
    function describe(r) {
        if (r?.code === 'CAPTURE_RESTRICTED' && r.details?.cloneProtectionStage === 'collect-target')
            return '当前页面或模式禁止保存，无法完整保护本机进度。请在允许保存的页面重新准备。仍可只读预览 ZIP（CAPTURE_RESTRICTED）';
        const missing = r?.details?.missingItems, text = (r?.code || 'UNKNOWN') + (r?.details?.reason ? '：' + r.details.reason : '');
        return text + (Array.isArray(missing) && missing.length ? '；缺件：' + missing.slice(0, 50).map(v =>
            [v?.name, v?.ref, v?.kind, v?.code].filter(x => typeof x === 'string').join(' / ')).join('；') + (missing.length > 50 ? '；其余见保留的完整操作结果' : '') : '');
    }
    function hide() { if(partialController){partialController.abort();clearPartial();return;}clearPartial(); previewText.textContent = ''; ack.checked = false; inventoryView.cancel(); if (busy || flow.inspect().active) { flow.cancel(); render(); return; } reader.cancel(); if (!flow.inspect().operationId) file.value = ''; panel.hidden = true; toggle.setAttribute('aria-expanded', 'false'); toggle.focus(); }
    async function perform(fn) { if (disposed || busy) return; busy = true; localError = null; ack.checked = false; render(); try { const r = await fn(); if (!r?.ok) localError = describe(r); } catch (e) { localError = '结果未确认：' + String(e?.message || e); } finally { busy = false; render(); } }
    function render() {
        if (disposed || !flow || !reader) return;
        const s = flow.inspect(), reading = reader.inspect(), active = busy || s.active || reading.reading, r = s.result, facts = r?.ok ? r.value || {} : r?.details || {};
        inventoryView.render(active);
        panel.dataset.phase = reading.reading ? 'reading' : s.phase; panel.dataset.operationId = s.operationId || ''; panel.dataset.protectionId = s.protectionId || '';
        panel.dataset.active = String(active); panel.dataset.resultCode = r?.code || ''; panel.dataset.coreVerified = String(facts.coreParticipantsVerified === true); panel.dataset.continuityPublished = String(facts.continuityPublished === true); panel.dataset.fullClone = 'false';
        const coverage = facts.cloneCoverage;
        scope.textContent = coverage?.format === 'ab2-clone-coverage-v1' ? '已归档正常存档 ' + coverage.counts.nativeSaveEntriesArchived +
            ' 份；来源独立库 ' + (coverage.sourceLoadedLibrary === 'included' ? coverage.counts.sourceLoadedLibraryEntries + ' 条；独立可变槽位 ' + (coverage.counts.sourceEditableSlots ?? '未声明') + ' 条（含删除标记）' : '未声明，不能认定为空') +
            '；日志 ' + coverage.counts.logEvents + ' 条；保留mod包 ' + coverage.counts.modPackagesRetained +
            ' 个；来源警告 ' + coverage.sourceWarningCount + ' 项、缺件 ' + coverage.sourceMissingItemCount +
            ' 项。导入阶段保留目标额外记录；后续分项操作结果见下方。只应用已实现模块参数；各参与者分别核验，不保证全局同一冻结时点。' +
            describeClonePhysicalAttachmentCoverage(coverage.physicalAttachmentCoverage) + coverage.sourceSessionLogRejectionCounters.map(v => ' ' + v.module + ' 来源未记录日志详情计数：' + (v.rejectedEvents === null ? '未提供' : v.rejectedEvents) + '。').join('') : '';
        file.disabled = active || !!s.operationId; extras.disabled = active || !!s.operationId; collision.disabled = active || !!s.operationId; parameters?.setDisabled(active || !!s.operationId);
        if(s.operationId||!s.selection)clearPartial();
        partialPreview.disabled=active||!!s.operationId||!s.selection;
        partialCommit.disabled=active||!partialSelection?.boxes.some(b=>b.checked);
        if(partialSelection)for(const box of partialSelection.boxes)box.disabled=active;
        preview.disabled = active || !!s.operationId || !s.selection;
        if (!s.selection || s.operationId) previewText.textContent = '';
        prepare.disabled = active || !!s.operationId || !s.selection || extras.value !== 'keep' || !collision.checked;
        ack.disabled = active || !s.canApply; apply.disabled = active || !s.canApply || !ack.checked; cancel.disabled = !active && !!s.operationId;
        identity.textContent = '操作编号：' + (s.operationId || '尚未准备') + '；保护副本：' + (s.protectionId || '尚未取得');
        if(s.environmentReport&&s.canApply)identity.textContent+='。核对时的环境。'+describeCloneEnvironment(s.environmentReport);
        if (reading.reading) message.textContent = '正在读取已选文件，尚未准备或恢复。';
        else if (previewing) message.textContent = s.cancelRequested ? '正在取消只读预览。' : '正在只读核验 ZIP，不会保存保护或恢复游戏。';
        else if (s.active || busy) message.textContent = s.cancelRequested ? '已请求取消，等待真实结果，可能已有部分内容生效。' : '正在校验、保存保护或恢复，请等待结果。';
        else if (localError || reading.result && !reading.result.ok) message.textContent = '未完成：' + (localError || describe(reading.result)) + '。原数据与已保存保护保留，请处理原因后手动重试。';
        else if (s.phase === 'complete') message.textContent = '本次支持范围内的导入已完成并核验，可以继续游戏。原生槽位未改写、mod未安装，完整克隆验收仍未完成。' + (facts.needsFirstExportInquiry ? '来源缺首载记录，仍需按规则询问；本入口未自动导出。' : '') + (s.cancelRequested ? '取消到达时已完成，以真实结果为准。' : '');
        else if (s.phase === 'ready') message.textContent = '来源已校验，目标完整保护已保存，尚未恢复。请核对后单独勾选确认。'+(s.environmentReport?'准备时的环境对照见操作编号下方。':'当前回执没有环境对照，请自行核对。');
        else if (s.operationId) message.textContent = '操作未完成，数据、保护包和回执保留；可明确重试，或用“接续全量导入”按编号检查与调整执行预算。';
        else message.textContent = s.selection ? '已选择 ' + s.selection.name + '；核对处理预算并明确额外记录处理后再准备。' : '请选择完整ZIP；缺件或未支持内容会明确报告，不会自动缩减。';
    }
    reader = createCloneFileReader(host, flow, () => parameters?.fileLimit() ?? cloneTransferDefaults().maxFileBytes, render); unsubscribe = flow.subscribe(render);
    listen(panel,'change',e=>{if(partialSelection?.boxes.includes(e.target))render();});
    listen(file, 'change', () => { partialController?.abort();clearPartial();previewText.textContent = ''; ack.checked = false; localError = null; void reader.select(file.files?.[0] || null); });
    for (const n of [extras, collision, ack]) listen(n, 'change', () => { if (n !== ack) ack.checked = false; render(); });
    listen(root, 'keydown', e => { if (e.key === 'Escape' && !panel.hidden) { e.preventDefault(); e.stopPropagation(); hide(); } });
    render();
    return { open, dispose() { if (disposed) return; disposed = true; partialController?.abort(); unsubscribe(); inventoryView.dispose(); reader.dispose(); flow.dispose(); parameters?.dispose(); for (const fn of cleanup) fn(); root.remove(); } };
}

function describeCloneEnvironment(report){
    if(!report)return '';
    const lines=report.versions.map((item,i)=>['游戏','引擎','加载器'][i]+'（来源 → 当前）'+
        (item.source||'未知')+' → '+(item.current||'未知')+(item.match===false?'，版本不同':''));
    const show=(label,items)=>{if(items.length)lines.push(label+' '+items.slice(0,8).map(x=>x.slice(0,100)).join('、')+
        (items.length>8?' 等共 '+items.length+' 个':''));};
    if(!report.sourceKnown)lines.push('包内没有模组清单，无法比较');
    if(!report.targetKnown)lines.push('当前加载清单不可读取，无法比较');
    show('当前未加载',report.sourceOnly);show('仅当前加载',report.targetOnly);
    show('版本不同',report.different.map(m=>m.name+' '+m.source+' → '+m.current));
    show('版本未知',report.unknown);
    if(report.orderChanged)lines.push('共同模组的相对加载顺序不同');
    if(report.sourceKnown){
        lines.push('包中已重新打包的模组本体 '+report.packages.repacked.length+' 个');
        show('导出时未选择本体',report.packages['not-selected']);
        show('来源无法取得本体',report.packages.unavailable);
        show('来源接口不支持提取本体',report.packages['incompatible-api']);
    }
    lines.push('原包可保留。游戏或引擎版本不符会阻止完整恢复。模组差异可能影响读档和续玩，请核对后再恢复。加载清单不保证功能正常，不自动安装或重排模组');
    if(report.logStatus&&report.logStatus!=='queued')lines.push('环境对照日志未入队（'+report.logStatus+'）');
    return lines.join('。')+'。';
}
