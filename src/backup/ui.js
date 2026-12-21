function installBackupUI(host, api) {
    const doc = host.document;
    if (!doc?.createElement) return { dispose: function () {} };
    const model = createBackupSelection(), cleanup = [];
    let root, panel, list, all, main, advanced, refresh, more, cancel, partial, message, summary, allNative, componentBudget, logEntryLimit, logByteLimit;
    let busy = false, disposed = false, generation = 0, controller, prepared, retryRequest, cursor = null, manager, nativeRestore, cloneContinuation, cloneImport, cloneFullExport, firstExportInquiry, loadedSlotsUI, shell;
    let recordButton,recordCopy,external,currentOnlyButton,withoutSessionButton;
    let inventory = [], notices = [], showEmptyLegacy = false;
    function originalFileControls(parent){
        const box=element('details',undefined,parent);
        element('summary','外部原件、普通 ZIP 与旧式存档原文本',box);
        element('p','仅核对原始字节，不解析、不导入。原件与清单需分别下载。请自行确认文件已落盘。',box);
        const label=element('label','选择 .save 或 ZIP（最多 128 MiB）',box);
        const input=element('input',undefined,label);
        input.type='file';input.id='ab2-original-file';input.accept='.save,.zip';
        const status=element('p','尚未选择文件。',box);
        status.setAttribute('role','status');status.style.overflowWrap='anywhere';status.id='ab2-original-status';
        const copy=button('下载原件',box,'ab2-original-download',()=>download(false));
        const manifest=button('下载核对清单',box,'ab2-original-manifest',()=>download(true));
        const include=checkbox('普通 ZIP 同时保留这个 .save（自选或全部正常存档，可单独勾选，不随克隆导出）',box);
        include.id='ab2-original-include';
        let active,ready;
        function selectExternal(value){
            if(external===value)return;
            external=value;
            if(disposed||!partial)return;
            if(busy&&controller)stop();else changed();
            say(value?'已选择外部原件，仅保存原始字节，不会加入可读档列表。':'已取消原件选择，旧准备包已作废。');
        }
        listen(include,'change',()=>{
            if(include.disabled||!ready||input.files?.[0]!==ready.file)include.checked=false;
            selectExternal(include.checked?ready.value:undefined);
        });
        function reset(){
            active?.abort();active=null;ready=null;
            copy.disabled=manifest.disabled=include.disabled=true;
            include.checked=false;selectExternal(undefined);
        }
        function download(info){
            if(!ready||input.files?.[0]!==ready.file)return;
            downloadItem(ready.value,info,status);
        }
        function downloadItem(item,info,status){
            try{
                const link=doc.createElement('a');
                link.download=item.filename+(info?'.json':'');
                const url=host.URL.createObjectURL(info?item.manifest:item.blob);
                try{link.href=url;link.click();}
                finally{host.setTimeout(()=>host.URL.revokeObjectURL(url),4000);}
            }catch{status.textContent='下载请求失败，请检查浏览器设置后重试。';}
        }
        button('清除选择',box,'ab2-original-clear',()=>{
            reset();input.value='';status.textContent='已清除选择。';
        });
        reset();cleanup.push(reset);
        listen(input,'change',()=>prepareCopy(false));
        if(api.prepareLegacyTextCopy){
            button('准备全部旧式槽位原文本',box,'ab2-original-legacy',()=>{
                input.value='';return prepareCopy(true);
            });
            element('p','包含当前游戏 legacy 存储中的全部槽位，独立 JSON，不能直接读档。摘要针对封装后的文件。',box);
        }
        if(api.extractExternalOriginal){
            const label=element('label','从本机普通 ZIP 提取外部 .save（完整验包，不导入）',box);
            const zip=element('input',undefined,label);
            zip.type='file';zip.accept='.zip';zip.id='ab2-original-zip';
            const note=element('p','',box);
            note.id='ab2-original-extract-status';note.setAttribute('role','status');
            let read,extracted;
            const save=button('下载已验原件',box,'ab2-original-extract',()=>{
                if(extracted&&zip.files?.[0]===extracted.file)downloadItem(extracted.value,false,note);
            });
            function clear(){
                read?.abort();read=null;extracted=null;save.disabled=true;
            }
            clear();cleanup.push(clear);
            button('取消提取并清除',box,'ab2-original-extract-clear',()=>{
                clear();zip.value='';note.textContent='已清除提取选择。';
            });
            listen(zip,'change',async()=>{
                clear();
                const file=zip.files?.[0];
                if(!file){note.textContent='';return;}
                const op=read=new host.AbortController();
                const current=()=>!disposed&&op===read&&file===zip.files?.[0];
                note.textContent='正在完整核验 ZIP…';
                try{
                    const {budgets,loadedArchiveBudget}=advancedAdmission(api);
                    const size=Object.getOwnPropertyDescriptor(host.Blob.prototype,'size').get.call(file);
                    if(size>budgets.zipBudget.maxArchiveBytes)throw Error('超出 ZIP 验包容量');
                    const bytes=new Uint8Array(await host.Blob.prototype.arrayBuffer.call(file));
                    if(!current())return;
                    if(bytes.length!==size)throw Error('文件长度已变化');
                    const result=await api.extractExternalOriginal(bytes,budgets.zipBudget,{
                        signal:op.signal,attachmentBudgets:budgets.attachmentBudgets,
                        liveTimelineBudgets:budgets.liveTimelineBudgets,loadedLibraryBudgets:budgets,loadedArchiveBudget
                    });
                    if(!current())return;
                    if(!result.ok){note.textContent='无法提取原件。'+describe(result);return;}
                    const {receipt}=result.value;
                    extracted={file,value:result.value};save.disabled=false;
                    note.textContent=receipt.name+' · '+receipt.byteCount+' 字节 · SHA-256 '+receipt.sha256+
                        '。仅核对包内字节，未验证来源或可读性。';
                }catch(e){if(current())note.textContent='无法提取原件。'+e.message;}
            });
        }
        async function prepareCopy(legacy){
            reset();
            const file=input.files?.[0];
            if(!legacy&&!file){status.textContent='尚未选择文件。';return;}
            const op=active=new host.AbortController();
            status.textContent='正在核对文件字节…';
            const r=legacy?await api.prepareLegacyTextCopy({signal:op.signal}):
                await api.prepareOriginalFile(file,{signal:op.signal});
            if(disposed||op!==active||file!==input.files?.[0])return;
            if(!r.ok){status.textContent='未能留存原件。'+describe(r);return;}
            ready={file,value:r.value};
            copy.disabled=manifest.disabled=false;
            const receipt=r.value.receipt;
            const saveFile=!legacy&&/\.save$/i.test(receipt.name);
            include.disabled=!saveFile||receipt.byteCount>96*1024*1024;
            status.textContent=(legacy?'全部旧式槽位原文本已核对':receipt.byteCount?'原件副本已核对':'注意，所选文件为空')+' · '+receipt.byteCount+
                ' 字节 · SHA-256 '+receipt.sha256+'。尚未验证是否可读档。'+
                (saveFile?'普通 ZIP 所有内容合计上限 96 MiB，超出时请单独下载。':'');
        }
    }
    function plainReason(raw) {
        const text = String(raw || '').trim();
        if (!text) return '暂不可用';
        if (text.includes('CAPTURE_RESTRICTED')) return '当前页面或模式禁止保存（如标题页、禁存页或铁人模式）';
        if (text.includes('CODEC_UNSUPPORTED_TYPE')) return '含不兼容的模组自定义数据，无法安全保存（并非存档损坏）';
        if (text.includes('REWIND_EXPORT_UNAVAILABLE')) return '当前未启用回溯模块';
        if (text.includes('MOD_METADATA_UNAVAILABLE')) return '模组信息暂不可读取';
        if (text === 'empty') return '空槽位';
        if (text === 'unreadable' || text.includes('SLOT_READ_FAILED')) return '暂无法读取';
        return text;
    }
    function element(tag, text, parent) {
        const node = doc.createElement(tag); if (text !== undefined) node.textContent = text;
        if (parent) parent.appendChild(node); return node;
    }
    function listen(node, type, fn) { node.addEventListener(type, fn); cleanup.push(() => node.removeEventListener(type, fn)); }
    function button(text, parent, id, fn) {
        const node = element('button', text, parent); node.type = 'button'; node.id = id;
        listen(node, 'click', fn); return node;
    }
    function say(text) { if (!disposed) message.textContent = text; }
    function describe(result) {
        const missing = result.details?.missingItems;
        const cause = result.details?.cause;
        const rawPath = result.details?.path || cause?.path;
        const cleanPath = typeof rawPath === 'string' && rawPath.trim()
            ? rawPath.replace(/[\x00-\x1f\x7f]/g, '?').slice(0, 256) : '';
        const stage = cause?.phase || result.details?.cloneExportStage || result.phase;
        const frame = Number.isSafeInteger(cause?.frameIndex) ? cause.frameIndex
            : Number.isSafeInteger(result.details?.frameIndex) ? result.details.frameIndex : null;
        const extra = [stage ? '阶段：' + stage : '', frame !== null ? '第 ' + frame + ' 帧' : '', cleanPath ? '位置：' + cleanPath : ''].filter(Boolean);
        return result.code + (missing?.length ? '：' + missing.map(item => (item.name || item.ref || item.kind) + ' [' + item.code + ']').join('；') :
            result.details?.reason ? '：' + result.details.reason : '') + (extra.length ? '（' + extra.join('；') + '）' : '');
    }
    function release(cause) { recordCopy=null; if (prepared) api.releaseExport(prepared.handle,cause); prepared = null; }
    function invalidate(cause='selection') { release(cause); retryRequest = null; partial.hidden = true; currentOnlyButton.hidden=withoutSessionButton.hidden=true; }
    function checkbox(text, parent) {
        const label = element('label', undefined, parent), input = element('input', undefined, label);
        input.type = 'checkbox'; element('span', text, label); return input;
    }
    function applyState(input, state) { input.checked = state.checked; input.indeterminate = state.indeterminate; input.disabled = busy || state.disabled; }
    function changed() {
        const pending=!!retryRequest;
        invalidate();render();
        if(pending)say('选择已更改，原缺件请求已作废，请重新准备。');
    }
    function group(title, groupName) {
        const details = element('details', undefined, list), header = element('summary', undefined, details);
        details.dataset.group = groupName;
        element('span', title, header);
        const toggle = checkbox('选择此组全部可用项', details); toggle.dataset.group = groupName;
        applyState(toggle, model.state(groupName));
        toggle.onchange = () => { model.chooseAll(toggle.checked, groupName); changed(); };
        return details;
    }
    function render() {
        if (!root || disposed) return;
        const expanded = new Set(Array.from(list.querySelectorAll('details[open]')).map(node => node.dataset.group));
        const focused = doc.activeElement, focusKey = focused?.dataset.key, focusGroup = focused?.dataset.group;
        const scrollTop = panel.scrollTop;
        list.replaceChildren();
        const currentGroup = element('div', undefined, list); currentGroup.dataset.group = 'current';
        element('div', '现在这一局', currentGroup).className = 'card-title';
        if (!inventory.some(item => item.group === 'current')) checkbox('当前进度（请刷新来源检查可用性）', currentGroup).disabled = true;
        const groups = { current: currentGroup, slots: group('已有游戏存档 · 选择存档位', 'slots'), implicit: group('自动备份 · 仅正常存档主体', 'implicit') };
        element('p', '全量共用清单：' + backupContentDescription('full') + '。首载由首次询问发起，强制全量；上方按项选择只导出勾选范围。', list);
        groups.attachments = group('已冻结历史附件（同时选择对应自动备份，不补写旧附件）','attachments');
        groups.libraries = group('独立库（按准备时可读范围收集）','libraries');
        groups.session = currentGroup;
        groups.info = list;
        groups.components = group('AutoBackup 配置与操作日志 · 按模块选择', 'components');
        groups.mods = group('可取得的模组本体 · 选择与详情', 'mods');
        let hiddenLegacyEmpty = 0;
        for (const item of model.items()) {
            if (!showEmptyLegacy && item.group === 'slots' && item.slotRef?.backend === 'legacy' && item.slotStatus === 'empty') {
                hiddenLegacyEmpty++;
                continue;
            }
            const row = checkbox(item.label + (item.available ? '' : ' · 不可用：' + plainReason(item.reason)), groups[item.group]);
            for (const warning of item.slotWarnings || []) {
                if (['NATIVE_HIDDEN_PROJECTED','NATIVE_ARRAY_PROJECTED','NATIVE_ALIAS_PROJECTED','NATIVE_CLASS_PROJECTED','NATIVE_SLOT_MARKER_PRESERVED'].includes(warning.code))
                    element('small', warning.reason + ' ' + warning.path, groups.slots);
            }
            if (!item.available && item.slotFailure) {
                const {code, details} = item.slotFailure;
                const info = [code, details?.reason, details?.path || details?.cause?.path].filter(Boolean).join(' · ');
                const note = element('small', info, groups[item.group]);
                note.style.overflowWrap = 'anywhere';
            }
            row.dataset.key = item.key; row.checked = model.has(item.key); row.disabled = busy || !item.available;
            row.onchange = () => {
                model.choose(item.key, row.checked); changed();
                if (item.key === 'mod-info' && !row.checked) say('已取消 mod 信息及本体；本体导出必须附带对应清单。');
            };
        }
        if (hiddenLegacyEmpty > 0 || (showEmptyLegacy && inventory.some(item => item.group === 'slots' && item.slotRef?.backend === 'legacy' && item.slotStatus === 'empty'))) {
            const note = element('p', hiddenLegacyEmpty > 0 ? '另有 ' + hiddenLegacyEmpty + ' 个旧存档接口（legacy）的空位已隐藏。 ' : '已展开旧存档接口（legacy）的空位。 ', groups.slots);
            note.className = 'ab2-legacy-empty-note';
            const toggleLegacy = element('button', showEmptyLegacy ? '收起空位' : '展开核看', note);
            toggleLegacy.type = 'button'; toggleLegacy.id = 'ab2-toggle-legacy-empty';
            toggleLegacy.onclick = () => { showEmptyLegacy = !showEmptyLegacy; render(); };
        }
        if (!inventory.some(item => item.group === 'slots' && !(item.slotRef?.backend === 'legacy' && item.slotStatus === 'empty')) && !hiddenLegacyEmpty) element('p', '尚无已枚举的可用存档位。点击刷新读取来源。', groups.slots);
        if (!inventory.some(item => item.group === 'implicit')) element('p', '尚无已枚举的自动备份。', groups.implicit);
        element('p', '本体在准备时逐项核验；可能已被加载器释放。可取得内容会重新打包，并非原 ZIP 字节。', groups.mods);
        element('p', '当前运行配置与已保存配置/激活记录分别选择，仅支持已实现的AutoBackup参数。当前回溯库和旧备份冻结附件分开选择；按项选择不代表完整克隆。日志预算在下方可修改。', list);
        element('p', '环境版本信息随包包含，属于必要清单。' + backupContentDescription('selected'), list);
        for (const note of notices) element('p', note, list);
        applyState(all, model.state());
        const selected = model.snapshot();
        const knownBytes = selected.reduce((total, item) => total + (item.byteCount || 0), 0);
        const counts = prepared?.nativeCounts;
        summary.textContent = counts ? '已准备 ' + (counts.current + counts.slots + counts.implicit) + ' 份正常存档：当前 ' + counts.current + ' / 槽位 ' + counts.slots + ' / 隐式 ' + counts.implicit +
            '；ZIP 实际 ' + prepared.byteCount + ' 字节。原勾选保持不变，修改选择会取消这个已准备包。' :
            '已选 ' + selected.length + ' 项；已知存档主体约 ' + knownBytes + ' 字节（未计入大小待定的槽位及清单、mod 与 ZIP 开销）。';
        if(prepared?.currentOnly)summary.textContent='仅当前普通 .save。未包含完整会话、外部原件和其他勾选项，不能用于完整克隆。';
        else if(external)summary.textContent+=' 另选外部原件 '+external.receipt.name+'（'+external.receipt.byteCount+' 字节）。';
        if(recordButton){
            recordButton.disabled=busy||!selected.some(v=>v.slotRef?.backend==='idb');
            recordButton.textContent=recordCopy?'下载 IDB 结构副本':'另存勾选的 IDB 结构副本';
        }
        main.disabled = busy || (!prepared && !selected.length && !external);
        main.textContent = prepared ? '下载 ZIP' : '备份';
        main.title = prepared ? '点击请求浏览器下载准备好的 ZIP' : !selected.length && !external ? '请展开高级内容并选择可导出主体' : '准备本次所选内容的 ZIP';
        refresh.disabled = busy; more.disabled = busy || !cursor; cancel.hidden = !busy;
        advanced.disabled = false; partial.disabled = busy;
        allNative.disabled = busy;
        if(logEntryLimit){logEntryLimit.disabled=busy;logByteLimit.disabled=busy;}
        for (const details of list.querySelectorAll('details')) details.open = expanded.has(details.dataset.group);
        const restoreFocus = Array.from(list.querySelectorAll('input')).find(node =>
            focusKey ? node.dataset.key === focusKey : focusGroup ? node.dataset.group === focusGroup : false);
        if (restoreFocus && !restoreFocus.disabled) restoreFocus.focus({ preventScroll: true });
        panel.scrollTop = scrollTop;
        shell?.afterBackupRender?.();
    }
    function open(value) {
        panel.hidden = !value; advanced.setAttribute('aria-expanded', String(value));
        if (value) (all.disabled ? refresh : all).focus(); else advanced.focus();
    }
    async function refreshSources(append, quiet = false) {
        if (busy || disposed) return;
        if (quiet && (recordCopy || prepared || retryRequest || !currentOnlyButton.hidden)) return;
        if (!quiet) invalidate('refresh');
        busy = true; const token = ++generation; render();
        if (!quiet) say('正在枚举来源；不会创建备份。');
        try {
            if (append) {
                const page = await api.listImplicit({ limit: 100, cursor: cursor });
                if (token !== generation || disposed) return;
                if (!page.ok) { say('读取下一页失败：' + describe(page)); return; }
                addImplicit(page.value.entries); cursor = page.value.nextCursor;
            } else {
                const results = await Promise.allSettled([api.listBackupChoices({metadataOnly:quiet}), api.listImplicit({ limit: 100 }), api.inspectMods(), api.observeOrdinaryCurrent()]);
                if (token !== generation || disposed) return;
                const priorLegacy = quiet ? inventory.filter(item => item.slotRef?.backend === 'legacy') : [];
                inventory = []; notices = []; cursor = null;
                const values = results.map((result, index) => result.status === 'fulfilled' ? result.value :
                    failure('SOURCE_READ_FAILED', 'ui-refresh', { reason: ['槽位', '隐式库', 'mod', '当前进度'][index] + '：' + String(result.reason?.message || result.reason) }));
                const [slots, hidden, mods, current] = values;
                inventory.push({ key: 'current', group: 'current', label: '当前进度' + (current.ok ? ' · 准备时采集全部原生历史 ' + current.value.historyCount + ' 帧' : ''),
                    available: current.ok, reason: current.ok ? '' : describe(current), revision: current.ok ? current.value.token : null,
                    slotFailure: current.ok ? null : current });
                inventory.push({key:'current-session',group:'session',requires:'current',label:'当前完整会话（同时勾选当前进度）',
                    available:current.ok&&typeof api.captureSessionSnapshot==='function',reason:'当前会话不可用',revision:current.ok?current.value.token:null});
                if (slots.ok) {
                    for(const backend of slots.value.backends||[]){
                        if(backend.backend==='legacy' && backend.status==='deferred'){
                            inventory.push(...priorLegacy);
                            notices.push('旧式槽位需手动点击“刷新来源”读取。本次未重新检查，准备时会核对所选版本。');
                        }
                        if(backend.status==='failed')notices.push(backend.backend+' 列表读取失败：'+describe(backend.error));
                        if(backend.metadataOnly)notices.push((backend.keysChecked?'IDB 已核对正文位置。':'IDB 未核对正文位置，仅显示有详情的位置。')+'准备时读取当时的正文并核验，普通档不保留所有原库结构。');
                    }
                    for (const item of slots.value.slots) inventory.push({ key: 'slot:' + item.slotRef.backend + ':' + item.slotRef.kind + ':' + item.slotRef.id,
                        group: 'slots', label: item.slotRef.backend + ' / ' + item.slotRef.kind + ' / ' + item.slotRef.id + (item.missing?' · 缺'+item.missing+'，可另存结构副本':item.metadataOnly?' · 正文待核验':''), metadataOnly:item.metadataOnly, missingPart:item.missing,
                        available: item.status === (typeof api.enumerateSlotRevisions==='function'?'observed':'readable'), reason: item.error?.code || item.status, slotRef: Object.assign({}, item.slotRef),
                        revision: item.revision, byteCount: item.byteCount, slotStatus: item.status, slotFailure: item.error, slotWarnings: item.warnings });
                } else notices.push('槽位枚举失败：' + describe(slots));
                if (hidden.ok) { addImplicit(hidden.value.entries); cursor = hidden.value.nextCursor; }
                else notices.push('隐式库读取失败：' + describe(hidden));
                if (mods.ok) {
                    inventory.push({ key: 'mod-info', group: 'info', label: 'mod 信息（完整实际加载顺序）', available: true, revision: mods.value.revision });
                    for (const item of mods.value.entries) inventory.push({ key: 'mod:' + item.name, group: 'mods', name: item.name,
                        label: (item.order + 1) + '. ' + item.name + ' / ' + (item.version || '版本未知') + ' / ' + item.source + ' · 本体待读取',
                        available: item.metadataStatus === 'available', reason: 'MOD_METADATA_UNAVAILABLE', revision: mods.value.revision });
                } else notices.push('mod 信息读取失败：' + describe(mods));
            }
            if(!append) {
                const connected=api.inspectConnectedRewindExport(), revision='selected-components-v1';
                inventory.push({key:'loaded-library',group:'libraries',label:'已载入存档库（含来源原件、可变槽位与删除标记）',
                    available:typeof api.prepareLoadedLibrarySnapshot==='function',reason:'独立库接口不可用',revision});
                inventory.push({key:'live-library',group:'libraries',label:'当前完整回溯库（全部已持久化时间线与分支）',
                    available:connected.ok,reason:connected.code,revision});
                for(const row of backupSelectableComponents())inventory.push({...row,group:'components',
                    available:row.module==='backup'||connected.ok,reason:row.module==='backup'?'':connected.code,revision});
            }
            const before = model.snapshot().length; model.replace(inventory);
            if (!quiet || model.snapshot().length < before) {
                say('来源已刷新，未自动勾选新增项。' + (model.snapshot().length < before ? '已取消不可用或版本标记改变的选择，请核对。' : ''));
            }
        } catch (error) { if (token === generation && !quiet) say('来源读取失败：' + error.message); }
        finally { if (token === generation && !disposed) { busy = false; render(); } }
    }
    function addImplicit(entries) {
        const known = new Set(inventory.map(item => item.key));
        for (const item of entries) if (!known.has('implicit:' + item.backupId)) {
            const available = ['ready', 'pending-attachment'].includes(item.status);
            inventory.push({ key: 'implicit:' + item.backupId, group: 'implicit', backupId: item.backupId,
                label: item.createdAt + ' / ' + item.backupId + (item.status === 'pending-attachment' ? ' · 待补链，仅导出正常主体' : ''),
                available: available, reason: item.status, revision: implicitChoiceRevision(item), byteCount: item.payloadBytes });
            if(available&&item.attachmentState!=='absent')inventory.push({
                key:'attachment:'+item.backupId,requires:'implicit:'+item.backupId,group:'attachments',
                label:item.backupId+' · 冻结附件',available:item.status==='ready'&&item.attachmentState==='stored-verified',
                reason:'附件尚未就绪',revision:implicitChoiceRevision(item)});
        }
    }
    function prepareWithoutSession(){
        if(disposed||busy||withoutSessionButton.hidden)return;
        // Never reuse a failed request. Check dependencies before changing the
        // selection, then take the same fresh capture/revision path as Prepare.
        if(!model.has('current')||!model.has('current-session')||
           model.snapshot().some(i=>i.requires==='current-session'||(i.requires&&!model.has(i.requires))||
                (i.group==='mods'&&!model.has('mod-info')))||!model.choose('current-session',false)){
            invalidate();render();say('选择或依赖已变化，请刷新并重新选择。');return;
        }
        invalidate();
        void prepare(false,false);
    }
    function prepareCurrentOnly(){
        if(disposed)return;
        if(busy){say('正在处理其他操作，请稍后再试。');return;}
        // Begin before opening the shell: its quiet refresh must not replace this request.
        void prepare(false,false,null,true);
        message.focus();message.scrollIntoView?.({block:'center'});
    }
    async function prepare(usePartial, collectAll, savedOnly = null, currentOnly=false) {
        if (busy || disposed) return;
        const selected=currentOnly?[{key:'current',group:'current'}]:model.snapshot();
        if (usePartial&&!retryRequest)return;
        if (!collectAll && !selected.length && !external && !usePartial) return;
        const originalSelection=external&&!savedOnly&&!currentOnly?{externalOriginal:external.blob}:{};
        if (!collectAll && selected.filter(item => ['current', 'slots', 'implicit'].includes(item.group)).length > 4093) {
            say('本次超过技术上限：最多选择 4093 份正常存档，且仍受总字节限制。请缩小范围。'); return;
        }
        busy = true; controller = new host.AbortController(); const signal = controller.signal, token = ++generation;
        currentOnlyButton.hidden=withoutSessionButton.hidden=true;
        if (!usePartial) { retryRequest = null; partial.hidden = true; }
        release('reprepare'); render(); say('正在读取并核验所选内容；各槽位分别核对 revision，不是跨来源同一瞬间的快照。');
        try {
            if(currentOnly)shell?.open?.('backup');
            // Keep display-only loss details beside the pending request, never in the ZIP input.
            let request, collected;
            const slotWarnings=new Set(retryRequest?.warnings);
            const sourceCodes=new Set(retryRequest?.codes);
            function offerPartial(pending,text){
                retryRequest={request:pending,warnings:[...slotWarnings],codes:[...sourceCodes]};
                partial.hidden=false;
                say(text+(slotWarnings.size?' '+[...slotWarnings].join('；'):'')+
                    (sourceCodes.size?' 警告：'+[...sourceCodes].join('；'):''));
            }
            const describeGap=m=>m.ref+(m.kind==='idb-original'?' 结构副本未保留（'+
                (m.code==='IDB_RESIZABLE_BUFFER'?'可变长度缓冲区':'类型无法无损编码')+'）':'')+' ['+m.code+']';
            if (collectAll) {
                const result = await api.collectAllNativeSaves({ includeCurrent: !savedOnly, preserveOriginals:true }, { signal: signal, onProgress: progress => {
                    if (!signal.aborted && token === generation) say('正在收集全部正常存档：' + progress.completed + ' / ' + progress.total + '；完成后会复核来源变化。');
                } });
                if (signal.aborted || disposed || token !== generation) return;
                if (!result.ok) { say('全部正常存档收集失败，未准备截断包：' + describe(result)); return; }
                if (savedOnly && !result.value.saves.length && !result.value.idbCopy && !result.value.legacyCopy) { say('当前没有可独立导出的槽位或隐式存档。'+(result.value.missingItems||[]).map(describeGap).join('；')); return; }
                collected = result;
                for(const w of result.warnings||[]){
                    if(w.code)sourceCodes.add(w.code);
                    if(w.code?.startsWith('NATIVE_'))
                        slotWarnings.add((w.source==='current'?'当前进度':w.source||'存档')+' '+(w.reason||w.code)+' '+(w.path||''));
                }
                request = { ...originalSelection, requestId: host.crypto.randomUUID(), saves: result.value.saves, mods: null, missingPolicy: 'stop' };
                if (savedOnly) {
                    request.missingPolicy = 'explicit-partial';
                    request.missingItems = [savedOnly];
                    if (savedOnly.kind === 'rewind') request.missingItems.push({ kind: 'current', ref: 'current', code: 'NOT_SELECTED' });
                }
                if(result.value.idbCopy)request.idbCopy=result.value.idbCopy;
                if(result.value.missingItems?.length){
                    const pending={...request,
                        ...(result.value.legacyCopy?{legacyCopy:result.value.legacyCopy}:{}),
                        missingItems:[...(request.missingItems||[]),...result.value.missingItems]};
                    offerPartial(pending,'普通档或原件有缺项。'+result.value.missingItems.map(describeGap).join('；')+
                        (result.value.idbCopy?'。已保留可无损编码的 IDB 结构副本。':'')+
                        (result.value.legacyCopy?'。将收录全部旧式槽位的原始存储文本。':'')+
                        '原件不能直接加载。请确认是否导出缺件包。');
                    return;
                }
            } else if (usePartial && retryRequest) request = Object.assign({}, retryRequest.request, { missingPolicy: 'explicit-partial' });
            else {
                const saves = [], missingItems = [], failedIDB = []; let textChars = 0;
                function retainSave(save) {
                    textChars += save.text.length;
                    if (textChars > 64 * 1024 * 1024) throw new Error('ARCHIVE_LIMIT：所选存档累计超过 64 Mi 字符，请缩小范围');
                    saves.push(save);
                }
                const current = selected.find(item => item.group === 'current');
                const attachments=new Set(selected.filter(i=>i.group==='attachments').map(i=>i.requires));
                const timelineAttachments=[],implicitRecords=[];
                const live=selected.some(i=>i.key==='live-library');
                const loaded=selected.some(i=>i.key==='loaded-library');
                const admission=attachments.size||live||loaded?advancedAdmission(api):null;
                let currentSession;
                if (current) {
                    const capturedAt=new Date().toISOString();
                    const session=selected.some(i=>i.key==='current-session')?api.captureSessionSnapshot():null;
                    if(session&&!session.ok){
                        currentOnlyButton.hidden=session.phase!=='capture-session'||!api.captureOrdinaryCurrent||
                            ['CAPTURE_RESTRICTED','CANCELLED','SOURCE_CHANGED','MODULE_DISPOSED'].includes(session.code);
                        withoutSessionButton.hidden=currentOnlyButton.hidden;
                        say('完整会话采集失败：'+describe(session)+(currentOnlyButton.hidden?'':'。未自动缩减。可仅取消完整会话并重新准备其余选择，或单独备份当前普通档。两种操作都会重新采集当前进度，均不能用于完整克隆。'));
                        return;
                    }
                    const captured = (api.captureOrdinaryCurrent||api.captureNativeSave)({ historyDepth: 'all' }, { signal: signal });
                    if (!captured.ok) { say('当前进度采集失败，请刷新并重新选择：' + describe(captured)); return; }
                    for(const w of captured.warnings||[])slotWarnings.add('当前进度 '+(w.reason||w.code)+' '+(w.path||''));
                    retainSave({ kind: 'current', text: captured.value.text });
                    if(session){
                        const bytes=createByteTools(host);
                        currentSession={wire:session.value.wire,capturedAt,nativeSha256:await bytes.sha256(bytes.bytes(captured.value.text))};
                    }
                }
                for (const item of selected) {
                    if (signal.aborted || disposed) return;
                    if (item.group === 'slots') {
                        const result = item.missingPart ? failure('SLOT_INCOMPLETE','prepare-slot',{reason:'缺'+item.missingPart}) :
                            item.metadataOnly ? await api.readListedSlot(item.slotRef,item.revision) :
                            await api.readSlot(item.slotRef, item.revision);
                        if (signal.aborted || disposed || token !== generation) return;
                        if (!result.ok) {
                            if (['SOURCE_CHANGED','CANCELLED','MODULE_DISPOSED'].includes(result.code)) { say('槽位读取失败，请刷新并重新选择：' + item.label + ' [' + describe(result) + ']'); return; }
                            const info=[result.code,result.details?.reason,result.details?.path].filter(Boolean).join(' · ');
                            slotWarnings.add(item.label.split(' · ')[0]+' 读取失败 '+info);
                            const idb=item.slotRef.backend==='idb';
                            if(idb)failedIDB.push(item);
                            missingItems.push({ kind: 'slot', ref: idb?'idb:'+item.slotRef.id:item.label, code: result.code }); continue;
                        }
                        if(!result.value.revision||(!item.metadataOnly&&result.value.revision!==item.revision)){invalidate();say('槽位已变更，请刷新后重试。');return;}
                        for(const w of result.warnings||[]){
                            if(w.code?.startsWith('NATIVE_'))slotWarnings.add(item.label.split(' · ')[0]+' '+(w.reason||w.code)+' '+(w.path||''));
                        }
                        if(item.slotRef.backend==='idb'&&item.metadataOnly&&needsIDBOriginal(result))failedIDB.push(item);
                        retainSave({ kind: 'slot', text: result.value.text, slotRef: Object.assign({}, item.slotRef), sourceRevision: result.value.revision });
                    } else if (item.group === 'implicit') {
                        const result = await api.readImplicit(item.backupId);
                        if (signal.aborted || disposed || token !== generation) return;
                        if(!result.ok&&(attachments.has(item.key)||['SOURCE_CHANGED','CANCELLED','MODULE_DISPOSED'].includes(result.code)))throw Error(result.code);
                        if (!result.ok) { missingItems.push({ kind: 'implicit', ref: item.backupId, code: result.code }); continue; }
                        const record=result.value.record,withSide=attachments.has(item.key);
                        if(!record||implicitChoiceRevision(record)!==item.revision)throw Error('隐式备份有变动，请刷新后重试');
                        if(attachments.size){
                            const frozen=createArchiveImplicitRecord(host).freeze(record);
                            if(withSide)timelineAttachments.push(await selectedFrozenAttachment(host,api,frozen,admission.budgets.attachmentBudgets,signal));
                            implicitRecords.push({backupId:item.backupId,record:frozen});
                        }
                        retainSave({kind:'implicit',text:result.value.text,backupId:item.backupId,nativeOnly:!withSide,
                            sourceRevision:record.payloadSha256,profileRef:record.profileRef?{profileId:record.profileRef.profileId}:null});
                    }
                }
                const info = selected.find(item => item.key === 'mod-info');
                request = { ...originalSelection, ...(currentOnly?{continuity:null}:{}), requestId: host.crypto.randomUUID(), saves: saves, mods: info ? { packages: selected.some(item => item.group === 'mods'),
                    names: selected.filter(item => item.group === 'mods').map(item => item.name), expectedRevision: info.revision } : null, missingPolicy: 'stop', missingItems: missingItems };
                if(failedIDB.length){
                    const copy=await preserveFailedIDBChoices(api,failedIDB,signal,missingItems);
                    if(copy){
                        request.idbCopy=copy;
                        slotWarnings.add('可无损编码的 IDB 记录另附在 originals/idb.json，不能直接读档。');
                    }
                    if(signal.aborted||disposed||token!==generation)return;
                }
                if(live)request.liveTimeline=await selectedLiveLibrary(api,admission.budgets.liveTimelineBudgets,signal);
                if(signal.aborted||disposed||token!==generation)return;
                if(loaded){
                    const library=await collectCloneLoadedLibrary(api,{loadedLibraryBudgets:admission.budgets,
                        loadedArchiveBudget:admission.loadedArchiveBudget},{signal});
                    if(signal.aborted||disposed||token!==generation)return;
                    if(!library.ok){say('已载入存档库收集失败：'+describe(library));return;}
                    request.loadedLibrary=library.value.selection;
                }
                if(timelineAttachments.length)Object.assign(request,{timelineAttachments,implicitRecords});
                if(currentSession)request.currentSession=currentSession;
                const componentKeys=selected.filter(item=>item.group==='components').map(item=>item.key);
                if(componentKeys.length) {
                    const components=await collectSelectedBackupComponents(host,api,request.requestId,componentKeys,
                        {maxEntries:Number(logEntryLimit.value),maxBytes:Number(logByteLimit.value)},{signal});
                    if(signal.aborted||disposed||token!==generation)return;
                    if(!components.ok){say('所选配置或日志收集失败，未缩减范围：'+describe(components));return;}
                    Object.assign(request,components.value.components);
                }
                if (missingItems.length) {
                    offerPartial(request,'所选存档有缺项，请取消或明确接受缺件包：' + missingItems.map(describeGap).join('；')); return;
                }
            }
            if (signal.aborted || disposed) return;
            const result = await api.prepareFullExport(request, { signal: signal, onProgress: progress => {
                if (!signal.aborted) say('正在准备：' + progress.phase + '；已完成 ' + (progress.completed ?? '?') + ' / ' + (progress.total ?? '?') + ' 项；已处理 ' + (progress.byteCount ?? '?') + ' 字节。');
            } });
            if (signal.aborted || token !== generation || disposed) { if (result.ok) api.releaseExport(result.value.handle,'obsolete'); return; }
            if (!result.ok) {
                const reason='准备失败：'+describe(result);
                if (!currentOnly && result.details?.missingItems?.length && ['MOD_PACKAGE_UNAVAILABLE', 'MISSING_CONTENT'].includes(result.code)) {
                    offerPartial(request,reason);
                }else say(reason+(usePartial?' '+[...slotWarnings].join('；'):''));
                return;
            }
            // The collector's bookend check predates ZIP creation. Every ordinary
            // publication must recheck its exact sources after the asynchronous build.
            {
                const manifest=result.value.manifest;
                const original=request.idbCopy?{ids:manifest?.selection?.idbOriginals,
                    sha256:manifest?.entries?.find(e=>e.kind==='idb-originals')?.sourceRevision}:null;
                const unchanged=await recheckAdvancedHandle(api,request.saves,result.value.handle,signal,()=>token===generation&&!disposed,original,request.legacyCopy);
                if(!unchanged){
                    if(!signal.aborted&&token===generation&&!disposed){invalidate();say('准备期间槽位已变更或无法复核，请刷新并重新选择。');}
                    return;
                }
                if(signal.aborted||token!==generation||disposed){api.releaseExport(result.value.handle,'obsolete');return;}
            }
            if(currentOnly){
                const {manifest:m,completion}=result.value;
                if(completion!=='complete'||m?.completion!=='complete'||m.requestId!==request.requestId||m.packageVersion!==1||
                   m.coverage?.fullClone!==false||m.entries?.length!==1||m.entries[0]?.kind!=='current-save'||
                   m.selection?.saves?.length!==1||m.selection.saves[0]?.kind!=='current'||
                   m.selection.mods!==null||m.continuity?.state!=='not-provided'||m.missingItems?.length!==0){
                    api.releaseExport(result.value.handle,'coverage');
                    say('当前普通档包范围无法核验，未提供下载。');return;
                }
            }
            const counts = collected?.value.counts;
            if (savedOnly) {
                const manifest = result.value.manifest, gap = manifest?.missingItems;
                if (manifest?.completion !== 'partial' || gap?.length !== request.missingItems.length ||
                    request.missingItems.some((item,i) => item.code !== gap[i]?.code || item.kind !== gap[i]?.kind || item.ref !== gap[i]?.ref) || !Array.isArray(manifest.entries) ||
                    manifest.entries.filter(e => e.kind === 'slot-save').length !== counts.slots ||
                    manifest.entries.filter(e => e.kind === 'implicit-save').length !== counts.implicit) {
                    api.releaseExport(result.value.handle,'coverage');
                    say('已有存档未全部通过核验，未提供下载。请在高级备份中逐项检查。');
                    return;
                }
            }
            if(request.externalOriginal)slotWarnings.add('外部 .save 已按原始字节单独收录，不能直接读档。');
            if(request.legacyCopy)slotWarnings.add('originals/legacy.json 包含全部旧式槽位原文本，不能直接读档。');
            if(request.idbCopy)slotWarnings.add('originals/idb.json 只保留结构副本，不能直接读档。');
            prepared = Object.assign({}, result.value, {currentOnly}, counts ? { nativeCounts: counts } : {}); retryRequest = null; partial.hidden = true;
            const warningCodes = [...new Set([...(result.warnings||[]).map(w=>w.code),...sourceCodes])];
            say((currentOnly?'当前普通 .save ZIP 已准备。不含完整会话或其他内容，不能用于完整克隆。':counts ? (savedOnly ? '缺件包已准备，不含当前进度。当前 ' : '全部正常存档已准备：当前 ') + counts.current + ' / 槽位 ' + counts.slots + ' / 隐式 ' + counts.implicit + '；不含 mod、设置、日志或回溯链。' :
                prepared.completion === 'partial' ? '缺件包已准备，manifest 列明缺项。' : '所选范围已准备。') +
                '实际 ' + prepared.byteCount + ' 字节。请点击“下载 ZIP”；尚未请求下载。' +
                (warningCodes.includes('IMPLICIT_ATTACHMENT_NOT_INCLUDED')?'有隐式主体未附对应链，不能据此整组恢复到原备份库。':'')+
                (slotWarnings.size ? [...slotWarnings].join('；') : '')+
                (warningCodes.length ? '警告：' + warningCodes.join('；') : ''));
        } catch (error) { if (!signal.aborted) say('准备失败：' + error.message); }
        finally { if (token === generation && !disposed) { busy = false; controller = null; render(); } }
    }
    function stop() { ++generation; controller?.abort(); controller = null; busy = false; invalidate('cancel'); render(); say('已取消；未发布的包不可下载。'); }
    function mount() {
        if (disposed || root) return;
        const container = doc.getElementById('ui-bar-body'); if (!container) return;
        root = element('section', undefined, container); root.id = 'ab2-backup-ui'; root.setAttribute('aria-label', 'AutoBackup 备份');
        const style = element('style', undefined, root);
        style.textContent = '#ab2-backup-ui{font:inherit;text-align:left;max-width:100%;overflow-wrap:anywhere}#ab2-backup-ui *{box-sizing:border-box}#ab2-backup-ui [hidden]{display:none!important}#ab2-backup-ui button{font:inherit;white-space:normal;max-width:100%;margin:.2em 0}#ab2-backup-ui label{display:flex;align-items:flex-start;gap:.4em;padding:.25em 0}#ab2-backup-ui input{flex:0 0 auto;margin:.3em 0}#ab2-backup-ui details{border:1px solid #555;padding:.3em;margin:.4em 0}#ab2-backup-ui p{font-size:.9em;margin:.5em 0}#ab2-backup-panel{border:1px solid #555;padding:.5em;margin:.4em 0;max-height:65vh;overflow:auto}#ab2-backup-ui .ab2-actions{display:flex;gap:.25em}#ab2-backup-ui .ab2-actions>button:first-child{flex:1}#ab2-backup-ui :focus-visible{outline:2px solid currentColor;outline-offset:2px}';
        const actions = element('div', undefined, root); actions.className = 'ab2-actions';
        main = button('备份', actions, 'ab2-backup-main', () => {
            if (!prepared) { void prepare(false); return; }
            const result = api.requestExportDownload(prepared.handle);
            say(result.ok ? '已向浏览器请求下载 ' + result.value.filename + '；请在下载列表确认落盘。' : '下载请求失败：' + describe(result));
        });
        advanced = button('▾', actions, 'ab2-backup-advanced', () => open(panel.hidden));
        advanced.setAttribute('aria-label', '高级备份内容'); advanced.setAttribute('aria-expanded', 'false'); advanced.setAttribute('aria-controls', 'ab2-backup-panel');
        panel = element('div', undefined, root); panel.id = 'ab2-backup-panel'; panel.hidden = true;
        element('p', '请为本次备份选择内容。默认勾选和跨次记忆策略待确认；本界面不写入选择设置。', panel);
        all = checkbox('全选可用内容', panel); all.id = 'ab2-backup-all'; all.onchange = () => { model.chooseAll(all.checked); changed(); };
        refresh = button('刷新来源', panel, 'ab2-backup-refresh', () => { void refreshSources(false); });
        if(api.prepareOriginalFile)originalFileControls(panel);
        if(api.prepareIDBRecordCopy){
            recordButton=button('另存勾选的 IDB 结构副本',panel,'ab2-idb-copy',async()=>{
                if(busy||disposed)return;
                if(recordCopy){
                    const link=doc.createElement('a'),url=host.URL.createObjectURL(recordCopy.blob);
                    link.download='AutoBackup-IDB-'+recordCopy.sha256.slice(0,16)+'.json';
                    link.href=url;
                    try{link.click();say('已请求下载结构副本，请确认文件已落盘。');}
                    finally{host.setTimeout(()=>host.URL.revokeObjectURL(url),4000);}
                    return;
                }
                const chosen=model.snapshot().filter(v=>v.slotRef?.backend==='idb');
                const ids=chosen.map(v=>Number(v.slotRef.id));
                invalidate('copy');busy=true;const token=++generation;controller=new host.AbortController();render();
                try{
                    const result=await api.prepareIDBRecordCopy(ids,controller.signal,chosen.map(v=>v.revision));
                    if(disposed||token!==generation||controller.signal.aborted)return;
                    if(!result.ok){say(describe(result));return;}
                    recordCopy=result.value;
                    const warning=recordCopy.missing?.map(v=>v.id+' 号缺'+v.part).join('、');
                    say((warning?'仅保留现有部分，'+warning+'。':'')+'已核对 IDB 槽位 '+ids.join('、')+' 的结构副本。再次点击下载。此文件不能直接读档。');
                }finally{if(token===generation&&!disposed){busy=false;controller=null;render();}}
            });
            element('p','仅另存准备时的 IDB 存档和详情，保留数组附加属性及引用关系。独立 JSON 供留存，暂不支持导入。',panel);
        }
        allNative = button('备份全部正常存档', panel, 'ab2-backup-all-native', () => { void prepare(false, true); });
        element('p', '此入口收集' + backupContentDescription('native-bodies') + '。完成后仍需点击下载；按项选择仍使用上方“备份”。', panel);
        more = button('更多隐式备份', panel, 'ab2-backup-more', () => { void refreshSources(true); });
        componentBudget=element('details',undefined,panel);componentBudget.id='ab2-backup-log-budget';element('summary','本次所选日志合计预算（可修改）',componentBudget);
        const defaults=defaultRuntimeLogExportBudget();
        function logLimit(title,id,value,max){
            const label=element('label',title,componentBudget),input=element('input',undefined,label);
            label.style.flexWrap='wrap';input.style.width='8em';input.style.maxWidth='100%';
            input.id='ab2-backup-'+id;input.type='number';input.min='1';input.max=String(max);input.step='1';input.value=String(value);
            listen(input,'input',()=>{invalidate('limits');render();});return input;
        }
        logEntryLimit=logLimit('日志条数上限','log-max-entries',defaults.maxEntries,20000);
        logByteLimit=logLimit('日志UTF-8编码字节上限','log-max-bytes',defaults.maxBytes,16777216);
        element('p','两个模块合计；超限不截断，不删除日志。仅影响本次准备，不修改持久设置。',componentBudget);
        list = element('div', undefined, panel); list.id = 'ab2-backup-list'; summary = element('p', undefined, root); summary.id = 'ab2-backup-summary';
        message = element('p', '尚未选择内容。展开高级内容并刷新来源后选择。', root); message.id = 'ab2-backup-message'; message.setAttribute('role', 'status'); message.setAttribute('aria-live', 'polite');
        cancel = button('取消准备', root, 'ab2-backup-cancel', stop);
        partial = button('导出当前可取得内容（缺件包）', root, 'ab2-backup-partial', () => { void prepare(true); }); partial.hidden = true;
        withoutSessionButton=button('仅取消完整会话，重新准备其余勾选内容',root,'ab2-backup-without-session',prepareWithoutSession);
        withoutSessionButton.hidden=true;
        currentOnlyButton=button('另行准备当前普通 .save ZIP（不含完整会话和其他内容）',root,'ab2-backup-current-only',()=>{
            if(!currentOnlyButton.hidden)prepareCurrentOnly();
        });
        currentOnlyButton.hidden=true;
        listen(root, 'keydown', event => { if (event.key === 'Escape' && !panel.hidden) { event.preventDefault(); open(false); } });
        render();
        manager = installImplicitManager(host, api, root);
        nativeRestore = installNativeRestoreUI(host, api, root);
        cloneContinuation = installCloneContinuationUI(host, api, root);
        cloneImport = installCloneImportUI(host, api, root);
        cloneFullExport = installCloneFullExportUI(host, api, root, (kind, code) => {
            shell?.open?.('backup');
            if (busy) { message.focus(); return; }
            void prepare(false, true, { kind, ref: kind, code });
            message.tabIndex = -1;
            message.focus();
            message.scrollIntoView?.({ block: 'center' });
        },api.captureOrdinaryCurrent?prepareCurrentOnly:undefined);
        loadedSlotsUI = installLoadedSlotsUI(host, api, root);
        function openFromInquiry(exporting) {
            if (shell) {
                shell.open(exporting ? 'backup' : 'restore');
            } else {
                const bar = doc.getElementById('ui-bar');
                if (bar?.classList?.contains('stowed')) doc.getElementById('ui-bar-toggle')?.click();
            }
            if (exporting) cloneFullExport.open(true);
            else cloneImport.open();
            const target = doc.getElementById(exporting ? 'ab2-full-export-message' : 'ab2-import-file');
            if (!target) return;
            if (exporting) target.tabIndex = -1;
            target.focus();
            target.scrollIntoView?.({ block: 'center' });
        }
        firstExportInquiry = installFirstExportUI(host, api, doc.body, { export: () => openFromInquiry(true), import: () => openFromInquiry(false) });
        if (typeof installAutoBackupShell === 'function') {
            shell = installAutoBackupShell(host, api, {
                refreshQuiet: () => refreshSources(false, true),
                isBusy: () => busy || !!recordCopy || !!prepared || !!retryRequest || !currentOnlyButton.hidden,
                openLibraryInline: container => manager?.openInline?.(container),
                closeLibraryInline: () => manager?.closeInline?.(),
                ensureLoadedParams: () => loadedSlotsUI?.ensureParameters?.(),
                activateLoadedSlots: () => loadedSlotsUI?.activateInPage?.(),
                deactivateLoadedSlots: () => loadedSlotsUI?.deactivateInPage?.(),
                openCloneFullExport: () => cloneFullExport?.open?.(false),
                openCloneImport: () => cloneImport?.open?.(true),
                refreshFirstExport: () => firstExportInquiry?.refresh?.(),
                expandBackupPanel: () => { if (panel.hidden) open(true); }
            });
        }
    }
    mount();
    if (host.jQuery) { const target = host.jQuery(doc), event = ':storyready.ab2BackupUI'; target.on(event, mount); cleanup.push(() => target.off(event, mount)); }
    return { dispose: function () { disposed = true; ++generation; controller?.abort(); shell?.dispose(); manager?.dispose(); nativeRestore?.dispose(); cloneContinuation?.dispose(); cloneImport?.dispose(); cloneFullExport?.dispose(); firstExportInquiry?.dispose(); loadedSlotsUI?.dispose(); release('dispose'); for (const fn of cleanup) fn(); root?.remove(); } };
}
