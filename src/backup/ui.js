// @ts-check

/**
 * Bind UI controls, feedback banners, two-step user-gesture downloads,
 * and delegate all core backup business flows to api.service.
 * Never mutates the top-level api namespace with ad-hoc properties.
 * @param {any} api
 */
function installActions(api) {
    const { shell, game, service, hooks, audit, constants } = api;
    const s = shell.slots;
    const log = audit.log;
    const LIB = constants.LIBRARIES;

    const diagnostics = () => {
        if (window.modUtils?.getModListNameNoAlias?.().includes('LongerCombat')) {
            if (typeof window.TimeHandle === 'undefined') {
                log('longercombat', 'timehandle-unavailable');
            }
            if (typeof window.iMod === 'undefined') {
                log('longercombat', 'imod-unavailable');
            }
        }
    };

    /** @type {AbortController | null} */
    let running = null;
    /** @type {{ button: HTMLElement, timer?: number, name: string, started: number, exportId?: string } | null} */
    let download = null;
    /** @type {HTMLElement | null} */
    let verifyBox = null;
    /** @type {string | null} */
    let pendingId = null;
    let operationCount = 1;
    let revision = 0;
    let generation = 0;

    hooks.isBusy = () => Boolean(running);

    /**
     * @param {HTMLElement} parent
     * @param {string} tag
     * @param {string} [text]
     * @param {string} [id]
     */
    function el(parent, tag, text = '', id) {
        const n = document.createElement(tag);
        if (id) n.id = id;
        n.textContent = text;
        parent.appendChild(n);
        return n;
    }

    /**
     * @param {HTMLElement} parent
     * @param {string} label
     * @param {(signal: AbortSignal) => any} fn
     * @param {string} [id]
     */
    function button(parent, label, fn, id) {
        const b = /** @type {HTMLButtonElement} */ (el(parent, 'button', label, id));
        b.type = 'button';
        /** @type {Record<string, string>} */
        const stages = {
            '读取': 'load',
            '保存': 'replace',
            '预览': 'preview',
            '导出 .save': 'export',
            '删除': 'delete',
            '覆盖': 'replace',
            '重命名 / 备注': 'rename',
            '☆ 固定': 'pin',
            '★ 取消固定': 'unpin',
            '迁入勾选项': 'migrate',
            '导出所选 ZIP': 'selected',
            '激活': 'activate',
            '另存为 / 修改': 'profile',
        };
        /** @type {Record<string, string>} */
        const stagesById = {
            'ab2-import-commit': 'import-saves',
            'ab2-install-mods': 'install-mods',
            'ab2-full-export-prepare': 'export',
            'ab2-selected-export': 'export',
            'ab2-undo': 'undo',
        };
        b.onclick = () => {
            const recordHost = /** @type {HTMLElement | null} */ (b.closest('[data-record]'));
            const stage = (id && stagesById[id]) || id || stages[label] || 'action';
            const target = recordHost?.dataset.record || b.dataset.target || label;
            return run(stage, fn, target);
        };
        return b;
    }

    /**
     * @param {HTMLElement} parent
     * @param {string} label
     * @param {boolean} [selected]
     */
    function check(parent, label, selected = true) {
        const l = el(parent, 'label');
        const c = /** @type {HTMLInputElement} */ (el(l, 'input'));
        c.type = 'checkbox';
        c.checked = selected;
        c.dataset.label = label;
        l.append(' ' + label + ' ');
        return c;
    }

    const status = el(document.body, 'div', '', 'ab2-operation');
    status.style.cssText =
        'position:fixed;bottom:10px;right:12px;z-index:2147483646;background:var(--850,#111);color:var(--000,#eee);border:1px solid var(--150,#777);border-radius:0;padding:16px;' +
        'padding:10px;max-width:85vw;max-height:55vh;overflow:auto;overflow-wrap:anywhere';
    status.hidden = true;
    const note = el(status, 'span');
    note.role = 'status';

    /** @param {string} text */
    function say(text) {
        note.textContent = text + ' ';
        status.hidden = false;
    }
    hooks.say = say;

    const undo = button(
        status,
        '撤回',
        async signal => {
            await service.undoLast(signal);
            say('已撤回');
        },
        'ab2-undo',
    );
    undo.hidden = true;

    const cancel = /** @type {HTMLButtonElement} */ (el(status, 'button', '取消'));
    cancel.hidden = true;
    cancel.onclick = () => {
        running?.abort();
        release('cancel');
    };
    el(status, 'button', '关闭').onclick = () => {
        clearVerify();
        release('cancel');
        status.hidden = true;
    };

    function clearVerify() {
        if (verifyBox) {
            verifyBox.remove();
            verifyBox = null;
        }
    }

    /** @param {'complete' | 'timeout' | 'selection' | 'cancel' | 'exit' | 'replace'} reason */
    function release(reason) {
        if (reason !== 'complete') clearVerify();
        if (!download) return;
        const { name, started, exportId } = download;
        window.clearTimeout(download.timer);
        download.button.remove();
        download = null;
        /** @type {Record<string, string>} */
        const labels = {
            complete: '写入完成',
            timeout: '保存面板超时清理',
            selection: '切换操作',
            cancel: '取消',
            exit: '退出',
            replace: '替换下载',
        };
        const detail = {
            count: 1,
            target: name,
            durationMs: performance.now() - started,
            message: '释放下载链接 · ' + labels[reason],
        };
        if (audit.exportLog && exportId) {
            audit.exportLog('download-release', reason, exportId, detail);
        } else {
            log('download-release', reason, detail);
        }
    }

    /**
     * Mount a lightweight post-save verification control after releasing the large Blob.
     * @param {string} name
     * @param {number} expectedSize
     * @param {string | null} expectedSha256
     * @param {string} exportId
     */
    function mountVerify(name, expectedSize, expectedSha256, exportId) {
        clearVerify();
        const vbox = el(status, 'div', '', 'ab2-verify-box');
        verifyBox = vbox;
        const vprog = /** @type {HTMLProgressElement} */ (el(vbox, 'progress', '', 'ab2-verify-progress'));
        vprog.hidden = true;
        vprog.style.cssText = 'display:block;width:100%;margin:4px 0';
        const vinput = /** @type {HTMLInputElement} */ (el(vbox, 'input', '', 'ab2-verify-file'));
        vinput.type = 'file';
        vinput.style.display = 'none';
        const vbtn = /** @type {HTMLButtonElement} */ (el(vbox, 'button', '验证已保存文件', 'ab2-verify-saved'));
        vbtn.type = 'button';
        if (!expectedSha256) {
            el(vbox, 'small', '（预期摘要暂不可用，仅可核对文件大小）');
        }
        vbtn.onclick = () => {
            vinput.value = '';
            vinput.click();
        };
        vinput.onchange = async () => {
            const file = vinput.files?.[0] || null;
            vinput.value = '';
            const vStart = performance.now();
            vbtn.disabled = true;
            vprog.hidden = false;
            vprog.removeAttribute('value');
            try {
                const res = await ab2VerifySavedFile(file, { size: expectedSize, sha256: expectedSha256, name }, (done, total) => {
                    vprog.max = total;
                    vprog.value = done;
                    const pct = total ? Math.floor((done / total) * 100) : 100;
                    say('正在校验文件 · ' + ab2FormatBytes(done) + ' / ' + ab2FormatBytes(total) + ' · ' + pct + '%');
                });
                say(res.message);
                const detail = {
                    target: name,
                    bytes: expectedSize,
                    actual: res.actualSize,
                    durationMs: performance.now() - vStart,
                    message: res.message,
                };
                if (audit.exportLog) {
                    audit.exportLog('download-verify', res.status, exportId, detail);
                } else {
                    log('download-verify', res.status, detail);
                }
            } finally {
                vbtn.disabled = false;
                vprog.hidden = true;
            }
        };
    }

    /**
     * Prepare a Blob for synchronous download inside the player's next click gesture.
     * @param {BlobPart} bytes
     * @param {string} name
     * @param {{ sha256?: string | null }} [options]
     */
    function prepare(bytes, name, options = {}) {
        release('replace');
        clearVerify();
        const exportId = crypto.randomUUID();
        const elog = (stage, code, detail = {}) =>
            audit.exportLog ? audit.exportLog(stage, code, exportId, detail) : log(stage, code, detail);
        const started = performance.now();
        elog('download-prepare', 'start', { target: name, message: '准备下载文件 ' + name });
        const blob = new Blob([bytes], { type: ab2FileType(name) });
        if (!blob.size) {
            elog('download-prepare', 'empty', { target: name, bytes: 0, message: '文件为空，已阻止保存' });
            say('文件为空，已阻止保存 · ' + name);
            return;
        }
        const hashPromise = options.sha256
            ? Promise.resolve(options.sha256)
            : (typeof ab2HashBlob === 'function' ? ab2HashBlob(blob).catch(() => null) : Promise.resolve(null));
        const box = el(status, 'div');
        const progressWrap = el(box, 'div');
        progressWrap.hidden = true;
        const progressBar = /** @type {HTMLProgressElement} */ (el(progressWrap, 'progress', '', 'ab2-save-progress'));
        progressBar.style.cssText = 'display:block;width:100%;margin:4px 0';
        const stageNote = el(progressWrap, 'div', '', 'ab2-save-stage');
        const b = /** @type {HTMLButtonElement} */ (el(box, 'button', window.cordova?.plugins?.saveDialog ? '选择位置保存' : '点击下载', 'ab2-download'));
        const item = { button: box, name, started, exportId, timer: undefined };
        download = item;
        const update = text => { if (download === item) say(text); };
        const expire = () => {
            item.timer = window.setTimeout(() => {
                if (download === item) {
                    release('timeout');
                    say('保存面板已过期，若需重试请重新导出 · ' + name);
                }
            }, 300000);
        };
        const attempt = async (fn, initialChannel = '') => {
            if (download !== item || b.disabled) return;
            window.clearTimeout(item.timer);
            b.disabled = true;
            /** @type {number | undefined} */
            let writeTimer;
            let writeStart = 0;
            let lastLoggedPct = -1;
            let lastConfirmed = 0;
            let totalChunks = 0;
            let channel = initialChannel;
            const clickStart = performance.now();
            const stopTimer = () => {
                if (writeTimer !== undefined) {
                    window.clearInterval(writeTimer);
                    writeTimer = undefined;
                }
            };
            /** @param {any} ev */
            const onProgress = ev => {
                if (download !== item || !ev || typeof ev !== 'object') return;
                if (ev.channel) channel = ev.channel;
                if (ev.chunks) totalChunks = ev.chunks;
                if (Number.isFinite(ev.confirmed)) lastConfirmed = ev.confirmed;
                if (ev.stage === 'staging') {
                    progressWrap.hidden = false;
                    progressBar.removeAttribute('value');
                    stageNote.textContent = '正在准备系统暂存…';
                    elog('download-stage', 'staging', { target: name, channel, bytes: blob.size, chunks: totalChunks });
                } else if (ev.stage === 'staging-skipped') {
                    elog('download-stage', 'staging-skipped', { target: name, channel, bytes: blob.size, chunks: totalChunks });
                } else if (ev.stage === 'picker') {
                    progressWrap.hidden = false;
                    progressBar.removeAttribute('value');
                    stageNote.textContent = '请在系统窗口选择保存位置…';
                    elog('download-stage', 'picker', { target: name, channel, bytes: blob.size });
                } else if (ev.stage === 'transfer') {
                    stopTimer();
                    const pct = ev.total ? Math.min(100, Math.floor((ev.confirmed / ev.total) * 100)) : 0;
                    progressWrap.hidden = false;
                    progressBar.max = ev.total;
                    progressBar.value = ev.confirmed;
                    stageNote.textContent = '正在传输到安卓 · ' + ab2FormatBytes(ev.confirmed) + ' / ' + ab2FormatBytes(ev.total) + ' · ' + pct + '%';
                    if ((pct === 100 && lastLoggedPct < 100) || pct - lastLoggedPct >= 25) {
                        lastLoggedPct = pct;
                        elog('download-progress', 'transfer', {
                            target: name,
                            channel,
                            bytes: ev.total,
                            confirmed: ev.confirmed,
                            chunks: totalChunks,
                        });
                    }
                } else if (ev.stage === 'writing' || ev.stage === 'plugin') {
                    stopTimer();
                    writeStart = performance.now();
                    progressWrap.hidden = false;
                    progressBar.removeAttribute('value');
                    const tick = () => {
                        const sec = Math.max(0, Math.floor((performance.now() - writeStart) / 1000));
                        stageNote.textContent = (ev.stage === 'writing' ? '等待系统完成保存' : '正在通过系统插件保存') + ' · 已用 ' + sec + ' 秒';
                    };
                    tick();
                    writeTimer = window.setInterval(tick, 1000);
                    elog('download-stage', ev.stage, {
                        target: name,
                        channel,
                        bytes: blob.size,
                        confirmed: lastConfirmed || undefined,
                        chunks: totalChunks || undefined,
                    });
                } else if (ev.stage === 'interrupted') {
                    stopTimer();
                    stageNote.textContent = '传输中断，保存状态未知';
                    elog('download-stage', 'interrupted', {
                        target: name,
                        channel,
                        bytes: blob.size,
                        confirmed: ev.confirmed,
                        chunks: totalChunks,
                        failedChunk: ev.failedChunk,
                    });
                }
            };
            try {
                const result = await fn(onProgress);
                stopTimer();
                elog('download-request', result || 'busy', {
                    target: name,
                    channel: channel || undefined,
                    bytes: blob.size,
                    confirmed: lastConfirmed || undefined,
                    chunks: totalChunks || undefined,
                    durationMs: performance.now() - clickStart,
                });
                if (download !== item) return;
                if (result === 'saved') {
                    const expectedSha256 = await hashPromise;
                    if (download !== item) return;
                    const expectedSize = blob.size;
                    release('complete');
                    mountVerify(name, expectedSize, expectedSha256, exportId);
                } else if (result === 'unknown') {
                    const expectedSha256 = await hashPromise;
                    if (download !== item) return;
                    mountVerify(name, blob.size, expectedSha256, exportId);
                    b.textContent = '重试保存';
                    expire();
                } else {
                    b.textContent = '重试保存';
                    expire();
                }
            } finally {
                stopTimer();
                b.disabled = false;
            }
        };
        b.onclick = () => attempt(onProgress => ab2SaveFile(window, blob, name, update, onProgress));
        if (/Android/i.test(navigator.userAgent) && navigator.share && navigator.canShare && window.File) {
            try {
                const files = [new File([blob], name, { type: blob.type })];
                if (navigator.canShare({ files })) {
                    el(box, 'button', '系统分享').onclick = () => attempt(async () => {
                        try {
                            await navigator.share({ files });
                            update('已交给所选应用，请在该应用中确认 · ' + name);
                            return 'sent';
                        } catch (e) {
                            const err = /** @type {any} */ (e);
                            update(err?.name === 'AbortError' ? '已取消分享' : '分享失败，请重试保存');
                            return 'cancelled';
                        }
                    }, 'web-share');
                }
            } catch {}
        }
        elog('download-prepare', 'ready', { target: name, count: 1, bytes: blob.size });
        say('已准备就绪 · ' + name + ' · ' + ab2FormatBytes(blob.size));
    }

    /**
     * Run a serialized user-triggered operation with progress, cancel support, and audit logging.
     * @param {string} stage
     * @param {(signal: AbortSignal) => any} fn
     * @param {string} [target]
     */
    async function run(stage, fn, target = stage) {
        if (running) {
            log('operation', 'busy', { target, message: '上一步未完成，未启动新操作' });
            say('请等待当前操作完成或先取消');
            return;
        }
        /** @type {Record<string, string>} */
        const descriptions = {
            inspect: '校验文件 ' + target,
            'log-export': '汇总本机脱敏日志',
            load: '读取独立存档',
            replace: '覆盖独立档',
            delete: '删除独立档',
            preview: '只读预览 ' + target,
            export: '导出 ' + target,
        };
        const description = descriptions[stage] || target;
        release('selection');
        const start = performance.now();
        running = new AbortController();
        audit.setOperationId(pendingId || crypto.randomUUID());
        pendingId = null;
        operationCount = 1;
        cancel.hidden = false;
        say('正在处理…');
        log(stage, 'start', { target, message: '开始处理 ' + description });

        try {
            const result = await fn(running.signal);
            if (result === false) {
                say('已取消');
            }
            if (note.textContent.trim() === '正在处理…') {
                say('处理完成');
            }
            note.append(' ' + Math.round(performance.now() - start) + ' ms ');
            log(stage, result === false ? 'cancelled' : 'done', {
                count: result === false ? 0 : operationCount,
                target,
                durationMs: performance.now() - start,
                message: (result === false ? '已取消 ' : '处理完成 ') + description,
            });
        } catch (e) {
            const err = /** @type {any} */ (e);
            const profile = service.getSettings().active;
            const msg = (err.key ? '当前档位 ' + profile + ' · ' : '') + (err.target ? err.target + ' · ' : '') + err.message;
            const where = err.stack?.split('\n')[1]?.match(/at ([\w.]+)/)?.[1] || stage;
            log(stage, err.name === 'AbortError' ? 'cancelled' : err.code || err.name, {
                ...err,
                profile,
                target: err.target || target,
                path: 'backup/' + stage + '/' + where,
                durationMs: performance.now() - start,
                message: msg,
            });
            say(err.name === 'AbortError' ? '已取消' : msg || '处理失败，请重试');
        } finally {
            running = null;
            cancel.hidden = true;
            undo.hidden = !service.protect.last;
        }
    }

    /** @param {string} message */
    function ask(message) {
        const ok = window.confirm(message);
        log('confirm', ok ? 'accepted' : 'cancelled', { message: (ok ? '确认 · ' : '取消 · ') + message });
        return ok;
    }

    /**
     * @param {string} label
     * @param {string} [value]
     */
    function prompt(label, value) {
        const result = window.prompt(label, value);
        log('prompt', result === null ? 'cancelled' : 'accepted', { message: label });
        return result;
    }

    /**
     * @param {string} library
     * @param {AbortSignal} [signal]
     */
    async function saveCurrent(library, signal) {
        await service.saveCurrent(library, signal || running?.signal);
        if (document.querySelector('#ab2-tab-library.tab-selected')) {
            await refresh(library);
        }
    }

    /** @param {any} h */
    async function load(h) {
        diagnostics();
        const { ok } = await service.loadRecord(h, {
            signal: running?.signal,
            confirmTrust: () =>
                ask('此存档可能包含游戏或模组原生还原标记，加载效果与游戏原版导入相同。确认来源可信并加载？'),
            confirmLocal: () => !ctx.prefs.load || ask('确认加载？将回到进入该页时的进度。'),
        });
        if (ok) {
            shell.close();
            say('已加载 · ' + h.title);
        } else {
            say('已取消加载');
        }
        return ok;
    }

    /** @type {Record<string, HTMLElement>} */
    const panels = {
        [LIB.LOADED]: s.loadedPanel,
        [LIB.IMPLICIT]: s.implicitHost,
    };

    /** @param {string} [library] */
    async function refresh(library = LIB.LOADED) {
        const request = ++generation;
        const rows = await service.listLibrary(library);
        if (request !== generation) return;
        const box = panels[library];
        box.replaceChildren();
        ctx.table(
            box,
            rows,
            library,
            () => refresh(library),
            (/** @type {AbortSignal} */ signal) => saveCurrent(library, signal),
            load,
            preview,
        );
    }

    /**
     * Render passive static summary preview for an inspected or stored record.
     * @param {any} body
     * @param {HTMLElement} box
     * @param {any} h
     */
    function preview(body, box, h) {
        const x = describeSave(body);
        const stamp = x.savedAt || h.createdAt;
        box.querySelector('.ab2-preview')?.remove();
        const panel = el(box, 'div');
        panel.className = 'ab2-preview';
        panel.role = 'status';
        el(panel, 'strong', h.title + ' · ID ' + (x.saveId || h.backupId || '未记录'));
        el(panel, 'div', '段落 · ' + (x.passage || '加载后由游戏解析'));
        el(panel, 'div', '游戏 · ' + x.gameTime);
        el(panel, 'div', (x.savedAt ? '保存' : '文件或入库') + ' · ' + (stamp ? new Date(stamp).toLocaleString() : '时间未记录'));
        el(panel, 'small', x.marker ? '包含 ' + x.marker + ' 特殊字段，加载后由游戏解析' : '未发现原生还原标记');
        log('preview', x.marker ? 'deferred' : 'summary', {
            target: h.backupId || h.title,
            message: x.marker ? x.marker + ' 留待游戏加载时解析' : '已提取静态表头',
            count: 1,
        });
        panel.scrollIntoView({ block: 'nearest' });
    }

    el(
        document.head,
        'style',
        `
    :is(#ab2-shell,#ab2-native-overlay-host) .ab2-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(245px,100%),1fr));gap:6px;margin:8px 0}
    :is(#ab2-shell,#ab2-native-overlay-host) .ab2-cards>div{background:#202023;padding:6px;border:1px solid #555}
    :is(#ab2-shell,#ab2-native-overlay-host) .ab2-preview{font-size:14px;line-height:1.5;padding:6px;color:#ddd;background:var(--850,#111);border-left:2px solid var(--600,#444);clear:both}
    :is(#ab2-shell,#ab2-native-overlay-host) .ab2-actions{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0}
    :is(#ab2-shell,#ab2-native-overlay-host) .ab2-actions button{flex:1 1 210px;padding:10px!important;font-weight:bold;background:#2457a4}
    `,
    );

    const native = el(s.backupUI, 'div', '', 'ab2-native-list');
    const chosen = new Set();

    function selectionChanged() {
        revision++;
        release('selection');
    }

    button(s.backupUI, '刷新槽位', slots, 'ab2-native-refresh');

    if(typeof mountTimeline==='function')button(s.backupUI,'对已选存档生成回溯差分链',async()=>say(await api.timeline.generate(service.historySources(chosen,[]))),'ab2-native-history');
    const legacy = el(s.backupUI, 'details');
    el(legacy, 'summary', '旧式原生槽位（展开读取）');
    const legacyNote = el(legacy, 'p');
    legacy.ontoggle = () => {
        if (/** @type {HTMLDetailsElement} */ (legacy).open) {
            run('legacy-preview', async () => {
                const data = service.readLegacyNativeSlots();
                legacyNote.textContent = data.length
                    ? data.map((/** @type {any} */ x) => x.header.title).join('、')
                    : '没有旧式存档';
            });
        }
    };

    async function slots() {
        emergency.hidden = game.allowed();
        const keys = (await game.keys()) || [];
        native.replaceChildren();
        chosen.clear();
        for (const key of keys) {
            const c = check(native, '原生槽 ' + key);
            chosen.add(key);
            c.onchange = () => {
                selectionChanged();
                if (c.checked) chosen.add(key);
                else chosen.delete(key);
            };
        }
    }

    hooks.activateLoadedSlots = () => refresh(LIB.LOADED).catch(() => say('读取列表失败'));
    hooks.openLibraryInline = () => refresh(LIB.IMPLICIT).catch(() => say('读取列表失败'));
    hooks.refreshQuiet = slots;

    button(
        s.backupUI,
        '复制选中槽位',
        async signal => {
            const res = await service.copyNativeSlots(chosen, signal);
            operationCount = res.count;
            say('已复制 ' + res.count + ' 个槽位');
        },
        'ab2-copy-slots',
    );
    button(s.backupUI, '备份当前局', signal => saveCurrent(LIB.LOADED, signal), 'ab2-save-current');

    /**
     * @param {AbortSignal} signal
     * @param {boolean} [all]
     * @param {boolean} [onlySaved]
     */
    async function pack(signal, all = true, onlySaved = false) {
        const batch = revision;
        const result = await service.packExport({
            all,
            onlySaved,
            selection: ctx.selection,
            nativeKeys: chosen,
            filename: archiveName.value,
            signal,
            progress: say,
            onProgress: p => {
                if (p?.phase === 'zip-checksums') {
                    say('正在计算归档校验 · ' + p.completed + ' / ' + p.total);
                }
            },
            checkChanged: () => {
                if (batch !== revision) {
                    throw Error('选择或进度已变化，请重选');
                }
            },
        });
        operationCount = result.totalCount;
        prepare(result.bytes, result.filename, { sha256: result.sha256 });
        note.append(' 共 ' + result.recordCount + ' 条存档、' + result.modCount + ' 个模组文件。');
        if (result.skippedCurrent) {
            note.append(' 当前页面不允许保存，仅包含已有存档。');
        }
    }

    const nameLabel=el(s.fullExport,'label','备份包名称 ');
    const archiveName=el(nameLabel,'input','','ab2-export-filename');
    archiveName.type='text';archiveName.placeholder='SaveTimeline';
    el(nameLabel,'span','.zip');
    archiveName.oninput=selectionChanged;
    button(s.fullExport,'恢复默认名',()=>{archiveName.value='';selectionChanged()},'ab2-default-name');
    button(s.fullExport, '准备换机完整备份包', pack, 'ab2-full-export-prepare');
    const emergency = button(
        s.fullExport,
        '仅备份已有槽位与库（不采集当前局）',
        signal => pack(signal, true, true),
        'ab2-full-export-saved-only',
    );
    emergency.hidden = true;

    const input = /** @type {HTMLInputElement} */ (el(s.cloneImport, 'input', '', 'ab2-import-file'));
    input.type = 'file';
    input.accept = '.zip,.save';
    const single = /** @type {HTMLInputElement} */ (el(s.nativeRestore, 'input', '', 'ab2-native-restore-file'));
    single.type = 'file';
    single.accept = '.save';

    button(
        s.cloneContinuation,
        '撤回最近一次恢复',
        async signal => {
            await service.undoLast(signal);
            say('已撤回');
        },
        'ab2-clone-undo-apply',
    );

    const results = el(s.cloneImport, 'div');

    /** @type {any} */
    const ctx = {
        el,
        button,
        check,
        say,
        prepare,
        release,
        run,
        ask,
        prompt,
        refresh,
        pack,
        selectionChanged,
        setCount(/** @type {number} */ n) {
            operationCount = n;
        },
        prefs: { replace: false, load: false, remove: true, size: constants.BUDGETS.limits.tablePageSizeDefault },
        table: null,
        selection: null,
        askFirstExport: null,
    };

    input.onchange = single.onchange = event => {
        const element = /** @type {HTMLInputElement} */ (event.currentTarget);
        const file = element.files?.[0];
        element.value = '';
        if (running) {
            log('inspect', 'busy', { message: '上次操作尚未完成，未切换文件' });
            say('请先取消当前操作再换文件');
            return;
        }
        release('selection');
        element.parentNode?.appendChild(results);
        results.replaceChildren();

        run(
            'inspect',
            async signal => {
                if (!file) return;
                const bytes = new Uint8Array(await file.arrayBuffer());
                const data = await service.inspectFileBytes({
                    name: file.name,
                    size: file.size,
                    bytes,
                    lastModified: file.lastModified,
                    signal,
                });
                operationCount = data.items.length + data.mods.length;

                const selected = new Set(data.items);
                const inherit = data.meta?.full ? check(results, '完整导入时继承设置与首载答复', true) : null;
                if (data.meta?.settings) {
                    try {
                        service.validateSettings(data.meta.settings, shell.normalizeLayout);
                    } catch {
                        if (inherit) {
                            inherit.disabled = true;
                            inherit.checked = false;
                        }
                        el(results, 'p', '设置不兼容，仍可导入存档');
                        log('settings', 'rejected', { message: '参数结构不兼容，保留本机设置' });
                    }
                }

                const cards = el(results, 'div');
                cards.className = 'ab2-cards';
                const sortedItems = [...data.items].sort(
                    (a, b) =>
                        Number(/^原生槽 /.test(b.header.title) && !b.header.backupId) -
                        Number(/^原生槽 /.test(a.header.title) && !a.header.backupId),
                );
                for (const item of sortedItems) {
                    const p = el(cards, 'div');
                    const c = check(p, (item.header.backupId ? '库内 · ' : '') + item.header.title);
                    c.onchange = () => {
                        if (c.checked) selected.add(item);
                        else selected.delete(item);
                    };
                    const previewBtn = button(p, '预览', async () => preview(await item.read(), p, item.header));
                    previewBtn.dataset.target = item.header.title;
                }

                for (const problem of data.problems) {
                    log('inspect', problem.code, {
                        ...problem,
                        target: problem.path,
                        message: problem.message || '跳过损坏条目 ' + problem.code,
                    });
                    el(results, 'p', '跳过损坏条目 ' + (problem.path || problem.index) + ' · ' + (problem.message || problem.code));
                }

                const actions = el(results, 'div');
                actions.className = 'ab2-actions';
                button(
                    actions,
                    '一键导入全部存档',
                    async importSignal => {
                        const summary = await service.importRecords({
                            items: [...selected],
                            totalItemsCount: data.items.length,
                            meta: data.meta,
                            inheritSettings: Boolean(inherit?.checked),
                            normalizeLayout: shell.normalizeLayout,
                            signal: importSignal,
                        });
                        if (summary.needsAskFirstExport) {
                            await ctx.askFirstExport?.();
                        }
                        operationCount = summary.importedCount;
                        say('已导入 ' + summary.importedCount + ' 份存档' + (summary.timelineCount>0?'、'+summary.timelineCount+' 条时间线记录':'') + '，跳过 ' + (data.problems.length + summary.skippedCount) + ' 条');
                    },
                    'ab2-import-commit',
                );

                showMods(api, ctx, data, results, actions);
                results.appendChild(actions);
                say('验包完成 · ' + data.items.length + ' 条可选');
            },
            file?.name,
        );
    };

    for (const type of /** @type {const} */ (['click', 'change'])) {
        document.addEventListener(
            type,
            event => {
                const targetEl = /** @type {HTMLElement | null} */ (event.target);
                const n = /** @type {any} */ (targetEl?.closest?.('button,summary,input,select'));
                if (!n?.closest('[id^="ab2-"]')) return;
                if (!running) {
                    pendingId = crypto.randomUUID();
                    audit.setOperationId(pendingId);
                }
                const recordHost = n.closest('[data-record]');
                const target = recordHost?.dataset.record || n.dataset.target || n.id || n.dataset.label || n.tagName;
                const label = n.dataset.label || n.textContent || n.id || n.type;
                if (n.type === 'file' && type === 'change') {
                    const f = n.files[0];
                    log('user', 'file', { target: f?.name, bytes: f?.size, message: '选择文件 ' + f?.name });
                    return;
                }
                const value =
                    type === 'change'
                        ? n.type === 'checkbox'
                            ? n.checked
                            : n.type === 'number' || n.tagName === 'SELECT'
                                ? n.value
                                : '已修改'
                        : '';
                log('user', type, {
                    target,
                    message: (type === 'click' ? '点击 ' : '修改 ') + (n.tagName === 'SELECT' ? n.dataset.label || '参数档' : label) + ' ' + value,
                });
            },
            true,
        );
    }

    setupTransfer(api, ctx);
    diagnostics();

    /** @param {any} event */
    function hostIssue(event) {
        const reason = event.error || event.reason;
        const tag = reason?.target?.tagName;
        const where = reason?.stack?.split('\n')[1]?.match(/at ([\w.]+)/)?.[1];
        const message = tag
            ? '页面资源加载失败 · ' + tag
            : reason?.message || event.message || '宿主未提供异常消息 · ' + typeof reason;
        log('host', event.type, {
            path: 'window/' + event.type + '/' + (where || tag || 'event'),
            message,
            target: tag || reason?.name || 'window',
        });
    }

    window.addEventListener('error', hostIssue);
    window.addEventListener('unhandledrejection', hostIssue);
    window.addEventListener('pagehide', () => {
        release('exit');
        audit.flush().catch(() => {});
    });
}
