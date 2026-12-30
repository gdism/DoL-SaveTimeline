// @ts-check

/**
 * Set up first-export banner, install conflict notice, 9-category selection UI,
 * and legacy Demo migration panel. Uses enum IDs from AB2_CONSTANTS instead of 0..8 indices.
 * @param {any} api
 * @param {any} ctx
 */
function setupTransfer(api, ctx) {
    const { shell, service, constants, audit } = api;
    const { el, button, check, pack, say, ask, setCount, selectionChanged } = ctx;
    const log = audit.log;
    const s = shell.slots;
    const C = constants.CATEGORIES;

    /**
     * @param {string} id
     * @param {string} text
     */
    function banner(id, text) {
        const box = el(document.body, 'div', '', id);
        el(box,'strong',text).style.cssText='display:block;background:var(--800,#222);color:var(--000,#eee);border-bottom:1px solid var(--600,#444);margin:-16px -16px 14px;padding:8px 16px;font-size:1.12em;text-align:center';
        box.style.cssText =
            'position:fixed;left:18%;top:8%;max-width:65vw;background:var(--850,#111);color:var(--000,#eee);border:1px solid var(--150,#777);border-radius:0;padding:16px;' +
            'z-index:2147483600;box-shadow:0 0 0 100vmax #0008';
        return box;
    }

    /** @param {'yes' | 'no' | null} value */
    async function answer(value) {
        await service.writeFirstExportAnswer(value);
        document.getElementById('ab2-first-export-panel')?.remove();
    }

    async function askFirstExport() {
        const current = await service.readFirstExportRecord();
        if (current.value?.record || document.getElementById('ab2-first-export-panel')) {
            return;
        }
        const box = banner(
            'ab2-first-export-panel',
            '是否先进行一次全量备份以保证存档安全？标题页只备份已有存档。',
        );
        button(box, '同意', async (/** @type {AbortSignal} */ signal) => {
            await answer('yes');
            await pack(signal);
        });
        button(box, '导入已有备份', () => {
            box.remove();
            /** @type {HTMLElement | null} */ (document.querySelector('#ui-bar.stowed #ui-bar-toggle'))?.click();
            shell.open('restore');
            document.getElementById('ab2-import-file')?.focus();
        });
        for (const label of ['暂不', '关闭']) {
            button(box, label, () => answer('no'));
        }
    }

    ctx.askFirstExport = askFirstExport;
    askFirstExport().catch(() => log('first', 'read-error'));

    const conflict = service.detectInstallConflict();
    if (conflict.conflict) {
        const box = banner(
            'ab2-install-notices',
            '检测到重复安装或早期 Demo 测试版（旧 DolAutoBackup），请检查安装列表。',
        );
        box.style.top = '1%';
        button(box, '关闭', () => box.remove());
        log('install', 'conflict');
    }

    const selection = service.loadSelection();
    ctx.selection = selection;

    const advanced = el(s.backupUI, 'details');
    el(advanced, 'summary', '高级选择');
    const allCheckbox = check(advanced, '全选');
    const grid = el(advanced, 'div');
    grid.className = 'ab2-export-options';

    function syncTriState() {
        allCheckbox.checked = selection.size === constants.CATEGORY_LIST.length;
        allCheckbox.indeterminate = selection.size > 0 && !allCheckbox.checked;
        selectionChanged();
    }

    /** @type {Map<string, HTMLInputElement>} */
    const inputsById = new Map();
    const inputs = constants.CATEGORY_LIST.map((/** @type {{ id: string, label: string }} */ category) => {
        const checkbox = check(grid, category.label, selection.has(category.id));
        if(category.id===C.TIMELINE&&typeof mountTimeline==='function'){
            const scope=el(grid,'select','','ab2-export-scope'),summary=el(s.fullExport,'p','','ab2-export-usage');
            el(scope,'option','导出全部分支').value='all';
            el(scope,'option','仅导出当前主分支').value='activeBranch';
            scope.value=service.getSettings().exportTimelineScope||'all';
            const update=async()=>{
                const value=scope.value;
                const info=await api.timeline?.usage(value);
                if(scope.value===value)summary.textContent=info||'';
            };
            scope.onchange=()=>{
                service.applySettings({...service.getSettings(),exportTimelineScope:scope.value},{normalizeLayout:shell.normalizeLayout});
                selectionChanged();update();
            };
            advanced.addEventListener('toggle',update);
            s.fullExport.addEventListener('pointerenter',update);
        }
        inputsById.set(category.id, checkbox);
        checkbox.onchange = () => {
            if (checkbox.checked) {
                selection.add(category.id);
            } else {
                selection.delete(category.id);
            }
            if (category.id === C.MODS && checkbox.checked) {
                selection.add(C.ENVIRONMENT);
                const envInput = inputsById.get(C.ENVIRONMENT);
                if (envInput) envInput.checked = true;
                say('已同时勾选环境摘要');
            }
            if (category.id === C.ENVIRONMENT && !checkbox.checked) {
                selection.delete(C.MODS);
                const modsInput = inputsById.get(C.MODS);
                if (modsInput) modsInput.checked = false;
            }
            syncTriState();
            service.saveSelection(selection);
        };
        return checkbox;
    });

    allCheckbox.onchange = () => {
        const on = allCheckbox.checked;
        for (const checkbox of inputs) {
            checkbox.checked = on;
            checkbox.onchange?.(new Event('change'));
        }
    };
    syncTriState();
    button(advanced, '准备自选 ZIP', (/** @type {AbortSignal} */ signal) => pack(signal, false), 'ab2-selected-export');

    const demo = el(s.budgetLog, 'details');
    el(demo, 'summary', '迁移早期 Demo 测试版（旧 DolAutoBackup）');
    setupManagement(api, ctx);

    const reader = service.createDemoReader();
    const area = el(demo, 'div');

    /**
     * @param {'idb' | 'localStorage'} source
     * @param {number} after
     */
    async function page(source, after) {
        const result = await reader.page(source, after);
        area.replaceChildren();
        /** @type {Array<[HTMLInputElement, any]>} */
        const picked = [];
        for (const r of result.rows) {
            picked.push([check(area, '编号 ' + r.x.id, false), r]);
        }
        if (!picked.length) {
            el(area, 'p', '未发现旧记录');
        } else {
            button(
                area,
                '迁入勾选项',
                async (/** @type {AbortSignal} */ signal) => {
                    if (!ask('只追加选中存档，不改变旧库或设置。确认迁入？')) return;
                    let migrated = 0;
                    setCount(0);
                    for (const [checkbox, row] of picked) {
                        if (!checkbox.checked) continue;
                        signal.throwIfAborted();
                        try {
                            const status = await reader.migrate(row, signal);
                            migrated++;
                            setCount(migrated);
                            log('legacy-migrate', 'record', {
                                target: row.x.id,
                                message: source + ' · ' + status,
                            });
                            el(area, 'p', row.x.id + ' · ' + status);
                        } catch (e) {
                            const err = /** @type {any} */ (e);
                            log('legacy-migrate', err.code || err.name, {
                                ...err,
                                target: row.x.id,
                                message: err.message,
                            });
                            el(area, 'p', err.message);
                        }
                    }
                },
                'legacy-migrate',
            );
        }
        if (result.more) {
            button(area, '下一页', () => page(source, result.after));
        }
    }

    for (const source of /** @type {const} */ (['idb', 'localStorage'])) {
        button(demo, '读取 ' + source, () => page(source, 0));
    }
}
