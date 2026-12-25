// @ts-check

/**
 * Collect installed mod metadata and available standalone .zip / .modpack bytes from ModLoader.
 * @param {any} host
 * @param {Array<{ name: string, path: string, bytes: Uint8Array }>} extras
 * @param {(stage: string, code: string, detail?: Record<string, any>) => void} log
 * @param {AbortSignal} [signal]
 */
async function collectPackages(host, extras, log, signal) {
    const u = host.modUtils;
    const loader = u.getModLoader().modIndexDBLoader;
    const cls = loader.constructor;
    const list = u.getModListNameNoAlias();
    /** @type {Array<Record<string, any>>} */
    const mods = [];
    let db;

    try {
        db = await openExistingSlotDatabase(host, cls.dbName || 'ModLoader_IndexDBLoader');
    } catch {
        log('mods', 'unavailable');
    }

    try {
        for (const [order, name] of list.entries()) {
            signal?.throwIfAborted();
            /** @type {Record<string, any>} */
            const entry = {
                name,
                order,
                version: u.getModAndFromInfo(name)?.mod?.version || '未知',
            };
            mods.push(entry);

            let bytes = loader.modList
                .find((/** @type {any} */ r) => r.modInfo?.name === name)
                ?.getZipFile?.()?.modPackBuffer;

            if (!bytes && db) {
                try {
                    const storeName = cls.storeName || 'ModLoader_IndexDBLoader';
                    const prefix = cls.modDataIndexDBZipPrefix || 'modDataIndexDBZip';
                    bytes = await new Promise((ok, no) => {
                        const q = db.transaction(storeName).objectStore(storeName).get(prefix + ':' + name);
                        q.onsuccess = () => ok(q.result);
                        q.onerror = () => no(q.error);
                    });
                    if (typeof bytes === 'string') {
                        bytes = Uint8Array.from(atob(bytes), c => c.charCodeAt(0));
                    }
                    if (bytes instanceof ArrayBuffer) {
                        bytes = new Uint8Array(bytes);
                    }
                    if (bytes instanceof Blob) {
                        bytes = new Uint8Array(await bytes.arrayBuffer());
                    }
                } catch (e) {
                    const err = /** @type {Error} */ (e);
                    log('mods', 'read-failed', { target: name, message: err.message });
                }
            }

            if (bytes instanceof Uint8Array) {
                const pack = new TextDecoder().decode(bytes.subarray(0, 16)) === 'JeremieModLoader';
                if (pack || (bytes[0] === 80 && bytes[1] === 75)) {
                    entry.path = 'mods/' + packageName(name, extras.length + 1, pack);
                    extras.push({ name, path: entry.path, bytes });
                    continue;
                }
            }

            entry.missing = true;
            entry.builtin = !loader.modList.some((/** @type {any} */ r) => r.modInfo?.name === name);
        }
    } finally {
        db?.close();
    }

    log('mods', 'collected', {
        count: extras.length,
        message: '已收集独立包 ' + extras.length + ' 个，清单共 ' + mods.length + ' 个',
    });
    return mods;
}

/**
 * Build a safe, ordered filename for an exported mod archive.
 * @param {string} name
 * @param {number} index
 * @param {boolean} pack
 * @returns {string}
 */
function packageName(name, index, pack) {
    const clean = name
        .replace(/[<>:"/\\|?*\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, '_')
        .trim()
        .slice(0, 160)
        .replace(/[. ]+$/, '');
    return String(index).padStart(2, '0') + '_' + (clean || 'Mod') + (pack ? '.modpack' : '.zip');
}

/**
 * Compare archive mod manifest entries against currently installed mods.
 * Splits missing vs. version-mismatch counts cleanly.
 * @param {any} data
 * @param {any} u
 */
function compareMods(data, u) {
    const statusEnum = typeof AB2_CONSTANTS !== 'undefined'
        ? AB2_CONSTANTS.MOD_STATUS
        : { MATCH: 0, MISSING: 1, VERSION_DIFF: 2, ORDER_DIFF: 3 };

    const names = u.getModListNameNoAlias();
    const files = new Map(data.mods.map((/** @type {any} */ f) => [f.path, f]));
    const seen = new Set();
    const counts = [0, 0, 0, 0];
    let n = 0;

    const rows = (data.meta?.mods || [])
        .slice()
        .sort((/** @type {any} */ a, /** @type {any} */ b) => a.order - b.order)
        .map((/** @type {any} */ m, /** @type {number} */ i) => {
            const { name, version, path } = m;
            if (typeof name !== 'string' || !name.trim() || seen.has(name) || m.order !== i) {
                throw Error('模组名称或顺序无效');
            }
            seen.add(name);
            const file = files.get(path);
            const builtin = m.builtin ?? (m.missing && !path);
            if (path && (!file || file.name !== name || !/^mods\/[^/]+\.(zip|modpack)$/i.test(path))) {
                throw Error('模组清单与文件不匹配 · ' + name);
            }
            files.delete(path);
            const now = u.getModAndFromInfo(name)?.mod?.version;
            const status = !names.includes(name)
                ? statusEnum.MISSING
                : now !== version
                    ? statusEnum.VERSION_DIFF
                    : names[i] !== name
                        ? statusEnum.ORDER_DIFF
                        : statusEnum.MATCH;
            counts[status]++;
            const pack = /\.modpack$/i.test(path || '');
            return {
                name,
                version,
                now,
                status,
                file,
                builtin,
                pack,
                filename: file && packageName(name, ++n, pack),
            };
        });

    if (files.size) {
        throw Error('存在未列明的模组包');
    }
    return { rows, counts };
}

/**
 * Sequentially install missing or version-mismatched mods in exact source order after confirmation.
 * @param {any} host
 * @param {any[]} rows
 * @param {AbortSignal} signal
 * @param {(stage: string, code: string, detail?: Record<string, any>) => void} log
 * @param {(text: string) => void} say
 * @param {(message: string) => boolean} ask
 */
async function installOrdered(host, rows, signal, log, say, ask) {
    const versionDiffStatus = typeof AB2_CONSTANTS !== 'undefined'
        ? AB2_CONSTANTS.MOD_STATUS.VERSION_DIFF
        : 2;

    const u = host.modUtils;
    const c = u.getModLoadController();
    const initial = await c.listModIndexDB();
    const external = rows.filter(r => r.file);
    const want = external.map(r => r.name);
    const plan = external.filter(r => !initial.includes(r.name) || r.status === versionDiffStatus);
    const extra = initial.filter((/** @type {string} */ n) => !want.includes(n));
    const ordered = want.concat(extra);
    /**
     * @param {string[]} a
     * @param {string[]} b
     */
    const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

    if (!plan.length && same(initial, ordered)) {
        say('顺序已一致，若刚安装请刷新页面生效');
        return log('install-mods', 'unchanged', { count: external.length });
    }

    const confirmText =
        '仅安装可信来源。按源顺序安装或更新 ' +
        plan.length +
        ' 个包，同名更新会替换原包，并同步加载顺序，保留包外模组。遇到框架前置需刷新后重选同一包续装。确认按顺序安装？';
    if (!ask(confirmText)) {
        return false;
    }

    let current = initial;
    let added = 0;

    for (const r of plan) {
        signal.throwIfAborted();
        const { name, file, pack } = r;
        const started = performance.now();
        if (pack && (!host.maplebirch || typeof u.parseModPack !== 'function')) {
            const msg =
                '已写入 ' +
                added +
                ' 个包。请刷新激活 maplebirch，再选同一 ZIP 点击「一键按顺序加载全部 Mod」续装剩余 ' +
                (plan.length - added) +
                ' 个包。';
            say(msg);
            log('install-mods', 'refresh', { target: name, count: added, message: msg });
            return;
        }
        try {
            const bytes =
                file.bytes.byteOffset || file.bytes.byteLength !== file.bytes.buffer.byteLength
                    ? file.bytes.slice()
                    : file.bytes;
            const boot = pack ? await u.parseModPack(bytes) : await c.checkModZipFileIndexDB(bytes);
            if (boot?.name !== name || (pack && !boot.fileMeta?.['boot.json'])) {
                throw Error('包身份核验失败');
            }
            if (!same(current, await c.listModIndexDB())) {
                throw Error('安装列表发生变化，请刷新');
            }
            signal.throwIfAborted();
            await c.addModIndexDB(name, bytes);
            current = await c.listModIndexDB();
            if (!current.includes(name)) {
                throw Error('未能在安装列表中回读');
            }
            added++;
            log('install-mods', 'installed', {
                target: name,
                count: added,
                durationMs: performance.now() - started,
                message: '已写入并回读 ' + r.filename,
            });
        } catch (e) {
            const err = /** @type {any} */ (e);
            err.target = name;
            throw err;
        }
    }

    signal.throwIfAborted();
    if (!same(current, await c.listModIndexDB()) || !same([...ordered].sort(), [...current].sort())) {
        throw Error('安装列表发生变化，请刷新');
    }
    if (!same(current, ordered)) {
        await c.overwriteModIndexDBModList(ordered);
    }
    if (!same(ordered, await c.listModIndexDB())) {
        throw Error('模组顺序回读不一致');
    }

    const msg =
        '顺序已核对，已写入 ' +
        added +
        ' 个包，跳过 ' +
        (external.length - added) +
        ' 个。请刷新页面使全部 Mod 生效。';
    say(msg);
    log('install-mods', 'verified', { message: msg, count: added });
}

/**
 * Render collapsed mod comparison summary, details toggle, and ordered installer button.
 * @param {any} api
 * @param {any} ctx
 * @param {any} data
 * @param {HTMLElement} box
 * @param {HTMLElement} actions
 */
function showMods(api, ctx, data, box, actions) {
    const { el, button, say, prepare, ask, setCount } = ctx;
    const log = api.audit.log;
    const modStatus = api.constants.MOD_STATUS;

    if (!data.meta?.mods?.length) return;
    const { rows, counts } = compareMods(data, window.modUtils);
    const built = rows.filter((/** @type {any} */ r) => r.builtin).length;
    const labels = modStatus.LABELS;
    const summary =
        '共 ' +
        rows.length +
        ' 个 Mod（玩家外部 Mod ' +
        (rows.length - built) +
        ' 个，游戏自带内置 ' +
        built +
        ' 个）' +
        labels.map((l, i) => l + ' ' + counts[i]).join(' · ');

    el(box, 'strong', summary);
    log('inspect', 'mods', { message: summary, count: rows.length });

    const controls = el(box, 'div');
    const toggle = button(
        controls,
        '展开 Mod 详情',
        () => {
            list.hidden = !list.hidden;
            more.hidden = list.hidden;
            toggle.textContent = (list.hidden ? '展开' : '收起') + ' Mod 详情';
        },
        'ab2-details',
    );
    const more = button(
        controls,
        '显示游戏自带 Mod（' + built + '）',
        () => {
            const hide = more.textContent.startsWith('隐藏');
            for (const n of list.querySelectorAll('[data-builtin]')) {
                /** @type {HTMLElement} */ (n).hidden = hide;
            }
            more.textContent = (hide ? '显示' : '隐藏') + '游戏自带 Mod（' + built + '）';
        },
        'ab2-builtins',
    );
    const list = el(box, 'div', '', 'ab2-mod-list');
    more.hidden = list.hidden = true;

    for (const r of rows) {
        const diffSuffix = r.status === modStatus.VERSION_DIFF ? '（本机 ' + r.now + '）' : '';
        const p = el(list, 'div', r.name + ' ' + r.version + ' · ' + labels[r.status] + diffSuffix + ' ');
        if (r.builtin) {
            p.dataset.builtin = '1';
            p.hidden = true;
        }
        if (r.file) {
            button(p, '提取 ' + r.filename, () => prepare(r.file.bytes, r.filename));
        } else {
            p.append(r.builtin ? '内置，无独立包' : '未取得安装包');
        }
    }

    const installBtn = button(
        actions,
        '一键按顺序加载全部 Mod',
        (/** @type {AbortSignal} */ signal) => {
            setCount(0);
            return installOrdered(
                window,
                rows,
                signal,
                (stage, code, detail) => {
                    if (detail?.count != null) {
                        setCount(detail.count);
                    }
                    log(stage, code, detail);
                },
                say,
                ask,
            );
        },
        'ab2-install-mods',
    );
    installBtn.disabled = !data.mods.length;
}
