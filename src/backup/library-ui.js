// @ts-check

/**
 * Set up budget profiles panel, runtime log export, and vanilla-style 4-column library table UI.
 * All settings persistence and record mutations go through api.service.
 * @param {any} api
 * @param {any} ctx
 */
function setupManagement(api, ctx) {
    const { shell, game, service, audit, constants } = api;
    const { button, check, el, say, prepare, ask, prompt, run } = ctx;
    const log = audit.log;
    const s = shell.slots;
    const keys = service.settingKeys;
    const labels = service.settingLabels;
    const medium = service.mediumProfile;

    const box = s.budgetFullExport;
    const select = el(box, 'select');
    const fields = keys.map((/** @type {string} */ k, /** @type {number} */ i) => {
        const label = el(box, 'p', labels[i] + ' ');
        const field = el(label, 'input');
        field.dataset.label = k;
        field.type = 'number';
        field.min = '1';
        return field;
    });

    const toggle = check(s.budgetLog, '记录操作并每 5 秒刷写');
    const activeLabel = el(box, 'p');

    function display() {
        const current = service.getSettings();
        const profile = current.profiles[select.value] || medium;
        fields.forEach((/** @type {HTMLInputElement} */ input, /** @type {number} */ i) => {
            input.value = String(profile[keys[i]]);
            input.disabled = false;
        });
    }

    /** @param {any} currentConfig */
    function renderSettingsControls(currentConfig) {
        toggle.checked = currentConfig.logging;
        select.replaceChildren();
        for (const name of ['medium', ...Object.keys(currentConfig.profiles)]) {
            el(select, 'option', name).value = name;
        }
        select.value = currentConfig.active;
        display();
        activeLabel.textContent = '当前生效 · ' + currentConfig.active + '（重启后保留）';
    }

    service.onSettingsChange(renderSettingsControls);

    select.onchange = () => {
        display();
        log('profile', 'selected', { profile: select.value, message: '查看参数档 ' + select.value });
    };
    toggle.onchange = () => {
        const current = service.getSettings();
        service.applySettings(
            { ...current, logging: toggle.checked },
            { persist: true, normalizeLayout: shell.normalizeLayout },
        );
    };

    service.loadStoredSettings(shell.normalizeLayout);

    button(box, '另存为 / 修改', () => {
        const current = service.getSettings();
        const name = prompt('输入档名，使用原名可修改自定义档', select.value === 'medium' ? '' : select.value);
        if (!name) return;
        if (Object.hasOwn(current.profiles, name) && !ask('覆盖此自定义档？')) return;
        const profile = Object.fromEntries(
            keys.map((/** @type {string} */ k, /** @type {number} */ i) => [k, Number(fields[i].value)]),
        );
        service.applySettings(
            { ...current, profiles: { ...current.profiles, [name]: profile } },
            { persist: true, normalizeLayout: shell.normalizeLayout },
        );
        log('profile', 'saved', {
            profile: name,
            message: '自定义档保存 ' + keys.map((/** @type {string} */ k) => k + '=' + profile[k]).join(' '),
        });
        select.value = name;
        display();
        say('已保存 · ' + name + '，点击激活切换');
    });

    button(box, '激活', () => {
        const current = service.getSettings();
        const updated = service.applySettings(
            { ...current, active: select.value },
            { persist: true, normalizeLayout: shell.normalizeLayout },
        );
        log('profile', 'activated', { profile: updated.active, message: '已激活 ' + updated.active });
    });

    const logExportBtn = document.getElementById('ab2-export-log');
    if (logExportBtn) {
        logExportBtn.onclick = () =>
            run('log-export', async () => {
                const rows = await audit.list();
                prepare(rows.map((/** @type {any} */ r) => wireJSON(r) + '\n').join(''), constants.BRAND.files.runtimeLog);
            });
    }

    const prefsKey = constants.STORAGE.localKeys.tablePrefs;
    const defaultPageSize = constants.BUDGETS.limits.tablePageSizeDefault;
    const maxPageSize = constants.BUDGETS.limits.tablePageSizeMax;
    const prefs = (ctx.prefs = { replace: false, load: false, remove: true, size: defaultPageSize });

    try {
        const parsed = passiveJSON(localStorage.getItem(prefsKey));
        for (const k of /** @type {const} */ (['replace', 'load', 'remove'])) {
            if (typeof parsed?.[k] === 'boolean') {
                prefs[k] = parsed[k];
            }
        }
        if (Number.isInteger(parsed?.size) && parsed.size >= 1 && parsed.size <= maxPageSize) {
            prefs.size = parsed.size;
        }
    } catch (e) {
        const err = /** @type {Error} */ (e);
        log('table', 'defaults', { message: err.message });
    }

    const persistPrefs = () => localStorage.setItem(prefsKey, wireJSON(prefs));

    el(
        document.head,
        'style',
        `
    :is(#ab2-shell,#ab2-native-overlay-host) .ab2-table{width:100%;table-layout:fixed;border-collapse:collapse;font-size:14px;line-height:1.35;margin:5px 0}
    :is(#ab2-shell,#ab2-native-overlay-host) .ab2-table :is(td,th){padding:4px 3px;text-align:left;border-bottom:1px solid #555;vertical-align:middle}
    :is(#ab2-shell,#ab2-native-overlay-host) .ab2-table label{display:inline-flex;margin:0 3px;vertical-align:middle}
    :is(#ab2-shell,#ab2-native-overlay-host) .ab2-table th{background:#303030;color:#ddd}
    :is(#ab2-shell,#ab2-native-overlay-host) .ab2-table tr:hover{background:#222}
    :is(#ab2-shell,#ab2-native-overlay-host) .ab2-table button,:is(#ab2-shell,#ab2-native-overlay-host) .ab2-footer button{padding:3px 6px!important;margin:1px;font:inherit;line-height:1.35;background:#383838;border:1px solid #666;color:white;min-width:0}
    :is(#ab2-shell,#ab2-native-overlay-host) button.ab2-blue{background:#235aae;border-color:#527dd3}
    :is(#ab2-shell,#ab2-native-overlay-host) button.ab2-red{background:#a0222b;border-color:#d15357}
    :is(#ab2-shell,#ab2-native-overlay-host) button.ab2-light{background:transparent;color:#b1cae9;border-color:transparent;padding:2px!important;font-size:13px}
    :is(#ab2-shell,#ab2-native-overlay-host) button.ab2-star{color:#ffcf57;background:transparent;border:0;padding:0!important}
    :is(#ab2-shell,#ab2-native-overlay-host) .ab2-table button:hover,:is(#ab2-shell,#ab2-native-overlay-host) .ab2-footer button:hover{filter:brightness(1.4);text-decoration:underline}
    :is(#ab2-shell,#ab2-native-overlay-host) .ab2-table button:disabled,:is(#ab2-shell,#ab2-native-overlay-host) .ab2-footer button:disabled{opacity:.45;cursor:default}
    :is(#ab2-shell,#ab2-native-overlay-host) .ab2-clip{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
    :is(#ab2-shell,#ab2-native-overlay-host) .ab2-end{float:right;margin-left:4px}
    :is(#ab2-shell,#ab2-native-overlay-host) .ab2-footer{display:flex;align-items:center;gap:4px;flex-wrap:wrap;font-size:14px;margin:6px 0}
    :is(#ab2-shell,#ab2-native-overlay-host) .ab2-footer input[type=number]{width:4em;min-width:0;text-align:center}
    :is(#ab2-shell,#ab2-native-overlay-host) .ab2-table .ab2-latest{color:#67e883}
    :is(#ab2-shell,#ab2-native-overlay-host) .ab2-table .ab2-clock{color:#ffa0cf}
    @media(max-width:1000px){:is(#ab2-shell,#ab2-native-overlay-host) .ab2-table{min-width:710px}}
    `,
    );

    /** @type {Record<string, number>} */
    const pages = {
        [constants.LIBRARIES.LOADED]: 1,
        [constants.LIBRARIES.IMPLICIT]: 1,
    };

    /**
     * Render the 4-column independent library table with pagination and confirmation switches.
     * @param {HTMLElement} container
     * @param {any[]} rows
     * @param {string} library
     * @param {() => Promise<void>} refresh
     * @param {(signal?: AbortSignal) => Promise<void>} save
     * @param {(h: any) => Promise<boolean>} load
     * @param {(body: any, targetBox: HTMLElement, h: any) => void} preview
     */
    ctx.table = (container, rows, library, refresh, save, load, preview) => {
        const loaded = library === constants.LIBRARIES.LOADED;
        const canSave = game.allowed();
        const selected = new Set();

        /**
         * @param {HTMLElement} parent
         * @param {string} label
         * @param {Function} fn
         * @param {string} [cls]
         * @param {string} [id]
         */
        const tool = (parent, label, fn, cls = '', id) => {
            const b = button(parent, label, fn, id);
            b.className = cls;
            return b;
        };

        if (!canSave) {
            el(container, 'div', '当前页面不可新建或覆盖进度，已有独立槽仍可读取或导出。').style.color = '#ff7070';
        }

        const bar = el(container, 'div');
        bar.className = 'ab2-footer';
        const query = el(bar, 'input');
        query.placeholder = '标题、备注、天数、日期';
        query.type = 'search';
        query.dataset.label = '筛选';
        button(bar, '刷新', refresh, 'ab2-' + library + '-refresh');

        const scroll = el(container, 'div');
        scroll.style.overflowX = 'auto';
        const table = el(scroll, 'table');
        table.className = 'ab2-table';
        const top = el(el(table, 'thead'), 'tr');
        for (const [name, width] of /** @type {Array<[string, number]>} */ ([
            ['#', 78],
            ['保存/加载', 116],
            ['ID/名称', 119],
            ['描述', 0],
        ])) {
            const th = el(top, 'th', name);
            if (width) th.style.width = width + 'px';
        }

        const body = el(table, 'tbody');
        /** @param {any} h */
        const stamp = h => h.savedAt || h.createdAt;
        const latest = rows.reduce((a, b) => (!a || stamp(b) > stamp(a) ? b : a), null);

        /** @param {any[]} items */
        async function remove(items) {
            const pending = items.filter(h => !h.pin);
            if (!pending.length) {
                throw Error('请先选择未固定的存档');
            }
            if ((prefs.remove || pending.some(h => h.protection)) && !ask('确认删除 ' + pending.length + ' 条独立记录？星标项会保留。')) {
                return false;
            }
            await service.deleteRecords(items);
            await refresh();
        }

        const bottom = el(container, 'div');
        bottom.className = 'ab2-footer';
        tool(bottom, loaded ? '新建独立存档' : '保存当前进度', save, '', loaded ? 'ab2-loaded-new' : 'ab2-library-save').disabled = !canSave;
        const saveSelectedBtn = tool(
            bottom,
            '另存为…',
            async (/** @type {AbortSignal} */ signal) => {
                const res = await service.packSelectedRecords([...selected], signal);
                prepare(res.bytes, res.filename, { sha256: res.sha256 });
            },
            '',
            loaded ? 'ab2-selected-save' : 'ab2-implicit-selected-save',
        );
        saveSelectedBtn.title = '导出所选无损 ZIP';

        if (loaded) {
            const importBtn = tool(bottom, '读取外部文件…', () => {
                shell.open('restore');
                document.getElementById('ab2-native-restore-file')?.click();
            });
            importBtn.title = '选择 .save 导入独立库';
        }

        if(typeof mountTimeline==='function')tool(bottom,'对已选存档生成回溯差分链',async()=>say(await api.timeline.generate(service.historySources([],selected))));
        const deleteSelectedBtn = tool(bottom, '删除所选', () => remove([...selected]), 'ab2-red', 'ab2-' + library + '-delete');
        deleteSelectedBtn.style.marginLeft = 'auto';
        tool(bottom, '全部删除（跳过固定项）', () => remove(rows), 'ab2-red');

        const pager = el(container, 'div', '页数：');
        pager.className = 'ab2-footer';
        const prev = tool(pager, '<', () => go(pages[library] - 1), 'ab2-blue', 'ab2-' + library + '-prev');

        /**
         * @param {string} label
         * @param {number} value
         * @param {number} max
         */
        function numberInput(label, value, max) {
            const n = el(pager, 'input');
            n.type = 'number';
            n.min = '1';
            n.max = String(max);
            n.value = String(value);
            n.dataset.label = label;
            return n;
        }

        const num = numberInput('页码', 1, 1);
        const next = tool(pager, '>', () => go(pages[library] + 1), 'ab2-blue', 'ab2-' + library + '-next');
        const total = el(pager, 'span');
        pager.append(' 每页存档个数：');
        const size = numberInput('每页存档个数', prefs.size, maxPageSize);

        num.onchange = () => go(+num.value);
        size.onchange = () => {
            prefs.size = Math.min(maxPageSize, Math.max(1, Math.trunc(+size.value)));
            size.value = String(prefs.size);
            persistPrefs();
            go(1);
        };

        const switches = el(container, 'div', '操作时需要确认：');
        switches.className = 'ab2-footer';
        for (const [k, label] of /** @type {Array<['replace' | 'load' | 'remove', string]>} */ ([
            ['replace', '覆盖'],
            ['load', '读取'],
            ['remove', '删除'],
        ])) {
            const c = check(switches, label, prefs[k]);
            c.id = (loaded ? 'ab2-confirm-' : 'ab2-implicit-confirm-') + k;
            c.onchange = () => {
                prefs[k] = c.checked;
                persistPrefs();
            };
        }

        /** @param {number} n */
        function go(n) {
            const filtered = rows.filter(h =>
                [h.title, h.note, h.day, h.passage, h.character, h.saveId, new Date(stamp(h)).toLocaleString()]
                    .join(' ')
                    .includes(query.value),
            );
            const count = Math.max(1, Math.ceil(filtered.length / prefs.size));
            const page = (pages[library] = Math.min(count, Math.max(1, Math.trunc(n))));
            log('pagination', 'render', {
                count: filtered.length,
                target: library,
                message: '第 ' + page + ' / ' + count + ' 页，每页 ' + prefs.size + ' 条',
            });
            num.value = String(page);
            num.max = String(count);
            prev.disabled = page === 1;
            next.disabled = page === count;
            total.textContent = '共 ' + count + ' 页 · ' + filtered.length + ' 条';
            body.replaceChildren();

            const first = (page - 1) * prefs.size;
            for (const h of filtered.slice(first, first + prefs.size)) {
                const tr = el(body, 'tr');
                tr.dataset.record = h.backupId;

                /**
                 * @param {Record<string, any>} fields
                 * @param {any} [payload]
                 */
                async function update(fields, payload) {
                    await service.updateRecord(h, fields, payload);
                    await refresh();
                }

                const slot = el(tr, 'td', String(rows.indexOf(h) + 1));
                const pick = check(slot, '', selected.has(h));
                pick.dataset.label = '选择独立档';
                pick.onchange = () => {
                    if (pick.checked) selected.add(h);
                    else selected.delete(h);
                };
                const starBtn = tool(slot, h.pin ? '★' : '☆', () => update({ pin: !h.pin }), 'ab2-star');
                starBtn.title = h.pin ? '取消固定' : '固定';

                const pair = el(tr, 'td');
                if (loaded) {
                    const overwriteBtn = tool(pair, '保存', async () => {
                        if ((prefs.replace || h.pin) && !ask('用当前进度覆盖此独立槽？')) return false;
                        await service.overwriteRecordWithCurrent(h);
                        await refresh();
                    });
                    overwriteBtn.disabled = !canSave;
                }
                tool(pair, '读取', () => load(h), 'ab2-blue');

                const nameCell = el(tr, 'td');
                const rename = tool(
                    nameCell,
                    h.note || h.character || h.saveId || h.backupId.slice(0, 8),
                    () => {
                        const note = prompt('修改存档名称或备注', h.note || h.character || '');
                        return note === null ? false : update({ note: note.slice(0, 120) });
                    },
                    'ab2-light ab2-clip',
                );
                rename.dataset.label = '重命名';
                rename.title = '点击重命名 · ' + h.backupId;
                el(nameCell, 'small', h.saveId || h.backupId.slice(0, 8)).className = 'ab2-clip';

                const desc = el(tr, 'td');
                const end = el(desc, 'span');
                end.className = 'ab2-end';
                tool(end, '预览', async () => preview(await service.getRecordBody(h), desc, h), 'ab2-light');
                tool(
                    end,
                    '导出 .save',
                    async (/** @type {AbortSignal} */ signal) => {
                        if (!ask('原版 .save 会压平复杂数组属性和共享引用。无损换机请使用 ZIP。继续？')) {
                            return false;
                        }
                        const res = await service.exportSaveRecord(h, signal);
                        prepare(res.data, res.filename);
                    },
                    'ab2-light',
                );
                tool(end, '删除', () => remove([h]), 'ab2-red').disabled = Boolean(h.pin);

                const text = [h.title, !h.title.endsWith(h.passage || '') ? h.passage : ''].filter(Boolean).join(' · ');
                const title = el(desc, 'span', text);
                title.title = text;
                title.className = 'ab2-clip';

                const date = el(desc, 'span', new Date(stamp(h)).toLocaleString());
                if (h === latest) {
                    date.className = 'ab2-latest';
                }
                el(desc, 'span', ' (' + (h.gameTime || '旧档，请预览') + ')').className = 'ab2-clock';
            }
        }

        query.onchange = () => {
            selected.clear();
            go(1);
        };
        go(pages[library]);
    };
}
