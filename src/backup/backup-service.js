function sanitizeArchiveFilename(raw){
    let base=String(raw??'').trim().replace(/[. ]+$/g,'').replace(/(?:\.zip)+$/i,'')
        .replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g,'_').replace(/\.{2,}/g,'_').trim();
    if(/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(base))base='_'+base;
    base=base.slice(0,116).replace(/[\uD800-\uDBFF]$/,'');
    while(new TextEncoder().encode(base).length>248)base=Array.from(base).slice(0,-1).join('');
    return (base.replace(/[. ]+$/g,'').replace(/(?:\.zip)+$/i,'')||'SaveTimeline')+'.zip';
}
// @ts-check
// Zero-DOM backup business coordination service for SaveTimeline (0.5.2+).
// Handles settings/budget governance, category selection, save current, copy native slots,
// export collection/packing, passive file inspection, deduplicated/conflict-safe import,
// protected restore with trust persistence, and independent library maintenance.

/**
 * Normalize category selection from either enum IDs or legacy 0..8 numeric indices.
 * @param {any} raw
 * @param {typeof AB2_CONSTANTS} constants
 * @returns {Set<string>}
 */
function normalizeCategorySelection(raw, constants) {
    const list = constants.CATEGORY_LIST;
    if (!Array.isArray(raw)) {
        return new Set(list.map(item => item.id));
    }
    const byId = new Map(list.map(item => [item.id, item.id]));
    const byIndex = new Map(list.map(item => [item.index, item.id]));
    /** @type {Set<string>} */
    const out = new Set();
    for (const entry of raw) {
        if (typeof entry === 'string' && byId.has(entry)) {
            out.add(entry);
        } else if (Number.isInteger(entry) && byIndex.has(entry)) {
            out.add(/** @type {string} */ (byIndex.get(entry)));
        }
    }
    return out;
}

/**
 * Create a DOM-free backup coordination service.
 * @param {{
 *   host: any,
 *   game: any,
 *   store: any,
 *   log: (stage: string, code: string, detail?: Record<string, any>) => void,
 *   constants?: typeof AB2_CONSTANTS,
 *   protect?: any,
 *   firstExportStore?: any,
 *   archiveFactory?: (budget: { maxEntries: number, maxEntryBytes: number, maxArchiveBytes: number, maxMs: number }) => any,
 *   collectMods?: (extras: any[], signal?: AbortSignal) => Promise<any[]>,
 *   listLogs?: () => Promise<any[]>,
 * }} deps
 */
function createBackupService(deps) {
    const { host, game, store, log } = deps;
    const constants = deps.constants || AB2_CONSTANTS;
    const C = constants.CATEGORIES;
    const LIB = constants.LIBRARIES;
    const STORAGE = constants.STORAGE;
    const BRAND = constants.BRAND;
    const LIMITS = constants.BUDGETS.limits;

    const timeline=()=>host.AutoBackup2Backup?.timeline;
    const protect = deps.protect || createProtection(game, store, log, timeline);
    const firstExportStore = deps.firstExportStore || createFirstExportStore(host);

    const budget = {
        maxEntries: constants.BUDGETS.medium.maxEntries,
        maxEntryBytes: constants.BUDGETS.medium.maxEntryBytes,
        maxArchiveBytes: constants.BUDGETS.medium.maxArchiveBytes,
        maxMs: constants.BUDGETS.medium.maxMs,
    };

    const demoLimits = {
        page: constants.BUDGETS.demo.page,
        bytes: constants.BUDGETS.demo.bytes,
        document: constants.BUDGETS.demo.document,
    };

    const settingKeys = /** @type {const} */ ([
        'maxEntries',
        'maxEntryBytes',
        'maxArchiveBytes',
        'maxMs',
        'page',
        'bytes',
        'document',
    ]);
    const settingLabels = [
        'ZIP 条数',
        '单条字节',
        '单包字节',
        '超时毫秒',
        '早期 Demo 每页条数',
        '单页字节',
        '整文档字节',
    ];
    const settingCeilings = [
        LIMITS.maxEntries,
        LIMITS.maxEntryBytes,
        LIMITS.maxArchiveBytes,
        LIMITS.maxMs,
        LIMITS.demoPage,
        LIMITS.demoBytes,
        LIMITS.demoDocument,
    ];
    const mediumProfile = Object.freeze({
        ...constants.BUDGETS.medium,
        ...constants.BUDGETS.demo,
    });

    /** @type {{ layout?: any, profiles: Record<string, any>, active: string, logging: boolean }} */
    let config = { profiles: {}, active: 'medium', logging: true };
    /** @type {((layout: any) => any) | null} */
    let layoutNormalizer = null;
    /** @type {Array<(nextConfig: any) => void>} */
    const settingsListeners = [];

    const archive = () => (deps.archiveFactory ? deps.archiveFactory(budget) : createArchive(host, budget));

    function getGameId() {
        return host.SugarCube?.Story?.domId || 'default';
    }

    /**
     * @param {any} layout
     * @param {(value: any) => any} [normalizer]
     */
    function normalizeLayoutValue(layout, normalizer) {
        const fn = normalizer || layoutNormalizer;
        return typeof fn === 'function' ? fn(layout) : layout || {};
    }

    /** @param {(value: any) => any} fn */
    function setLayoutNormalizer(fn) {
        layoutNormalizer = fn;
    }

    /** @param {(nextConfig: any) => void} fn */
    function onSettingsChange(fn) {
        settingsListeners.push(fn);
    }

    /**
     * Validate a settings payload and return a clean normalized copy.
     * @param {any} data
     * @param {(value: any) => any} [normalizer]
     */
    function validateSettings(data, normalizer) {
        if (!data || typeof data !== 'object' || !data.profiles || typeof data.profiles !== 'object') {
            throw Error('参数结构无效');
        }
        /** @type {Record<string, any>} */
        const profiles = Object.create(null);
        for (const [name, p] of Object.entries(data.profiles)) {
            if (!name.trim() || name.length > 50 || ['medium', '__proto__', 'constructor', 'prototype'].includes(name)) {
                throw Error('请换一个档名');
            }
            if (!p || typeof p !== 'object') {
                throw Error('参数档内容无效');
            }
            /** @type {Record<string, number>} */
            const clean = {};
            settingKeys.forEach((k, i) => {
                const value = /** @type {Record<string, any>} */ (p)[k];
                if (!Number.isSafeInteger(value) || value < 1 || value > settingCeilings[i]) {
                    throw Error(settingLabels[i] + ' 超出范围');
                }
                clean[k] = value;
            });
            profiles[name] = clean;
        }
        if (data.timeline) for (const [k,v] of Object.entries(data.timeline)) {
            const limits=constants.BUDGETS.timelineLimits;
            if (!Object.hasOwn(limits,k)||!Number.isSafeInteger(v)||v<1||v>limits[k]) throw Error(k+' 超出回溯参数范围');
        }
        if (data.maxStates!==undefined && (!Number.isInteger(data.maxStates)||data.maxStates<2||data.maxStates>100))
            throw Error('原生步数超出范围');
        if (data.active !== 'medium' && !Object.hasOwn(profiles, data.active)) {
            throw Error('找不到所选参数档');
        }
        return {
            exportTimelineScope:data.exportTimelineScope==="activeBranch"?"activeBranch":"all",
            ...(data.timelineView ? {timelineView:structuredClone(data.timelineView)} : {}),
            ...(data.timeline ? {timeline: structuredClone(data.timeline)} : {}),
            ...(data.maxStates ? {maxStates:data.maxStates} : {}),
            layout: normalizeLayoutValue(data.layout, normalizer),
            profiles,
            active: data.active,
            logging: data.logging !== false,
        };
    }

    /**
     * Validate, optionally persist, and apply runtime settings & budgets.
     * @param {any} data
     * @param {{ persist?: boolean, normalizeLayout?: (value: any) => any }} [options]
     */
    function applySettings(data, options = {}) {
        const persist = options.persist !== false;
        const normalized = validateSettings(data, options.normalizeLayout);
        if (persist && host.localStorage) {
            host.localStorage.setItem(STORAGE.localKeys.settings, wireJSON(normalized));
        }
        config = normalized;
        const activeProfile = config.profiles[config.active] || mediumProfile;
        for (const key of Object.keys(budget)) {
            /** @type {Record<string, number>} */ (budget)[key] = activeProfile[key];
        }
        demoLimits.page = activeProfile.page;
        demoLimits.bytes = activeProfile.bytes;
        demoLimits.document = activeProfile.document;
        for (const listener of settingsListeners) {
            listener(getSettings());
        }
        return getSettings();
    }

    /** @param {(value: any) => any} [normalizer] */
    function loadStoredSettings(normalizer) {
        if (normalizer) {
            layoutNormalizer = normalizer;
        }
        try {
            const raw = host.localStorage?.getItem(STORAGE.localKeys.settings);
            return applySettings(raw ? passiveJSON(raw) : config, { persist: false, normalizeLayout: normalizer });
        } catch {
            log('settings', 'invalid');
            return applySettings(config, { persist: false, normalizeLayout: normalizer });
        }
    }

    /**
     * Save only the UI layout portion of runtime settings.
     * @param {any} layout
     * @param {(value: any) => any} [normalizer]
     */
    function saveLayout(layout, normalizer) {
        const next = {
            ...config,
            layout: normalizeLayoutValue(layout, normalizer),
        };
        if (host.localStorage) {
            host.localStorage.setItem(STORAGE.localKeys.settings, wireJSON(next));
        }
        config = next;
        for (const listener of settingsListeners) {
            listener(getSettings());
        }
        return next.layout;
    }

    function getSettings() {
        return structuredClone(config);
    }

    function isLoggingEnabled() {
        return config.logging !== false;
    }

    /**
     * Read persisted category selection (migrating legacy 0..8 arrays transparently).
     * @returns {Set<string>}
     */
    function loadSelection() {
        let raw = null;
        try {
            const text = host.localStorage?.getItem(STORAGE.localKeys.selection);
            raw = text ? passiveJSON(text) : null;
        } catch {
            log('prefs', 'failed');
        }
        return normalizeCategorySelection(raw, constants);
    }

    /** @param {Set<string>} selection */
    function saveSelection(selection) {
        host.localStorage?.setItem(STORAGE.localKeys.selection, wireJSON([...selection]));
    }

    async function readFirstExportRecord() {
        return {
            ok: true,
            value: {
                record: await firstExportStore.read(getGameId()),
            },
        };
    }

    /** @param {'yes' | 'no' | null} value */
    async function writeFirstExportAnswer(value) {
        const gameId = getGameId();
        const before = await firstExportStore.read(gameId);
        const row = value ? { gameId, firstExport: { answer: value } } : null;
        if (!before && row) {
            await firstExportStore.insert(row);
        } else if (before) {
            await firstExportStore.replace(gameId, row, before);
        }
        return row;
    }

    /**
     * Detect duplicate installations or legacy Demo by physical markers only (NEVER version === '1.0.0').
     */
    function detectInstallConflict() {
        const names = host.modUtils?.getModListNameNoAlias?.() || [];
        const hasLegacy =
            Boolean(host[STORAGE.legacyDemo.globalName]) ||
            names.includes(STORAGE.legacyDemo.globalName);
        const autoBackupPackages = names.filter((/** @type {string} */ n) =>
            /^(?:SaveTimeline(?:-(?:backup-only|rewind-only))?|AutoBackup2?-(?:combined|backup-only|rewind-only))$/.test(n),
        );
        return {
            conflict: hasLegacy || autoBackupPackages.length > 1,
            hasLegacy,
            duplicateCount: autoBackupPackages.length,
        };
    }

    /**
     * Read legacy localStorage native slots strictly read-only.
     */
    function readLegacyNativeSlots() {
        /** @type {Array<{ header: { title: string }, read: () => { text: string } }>} */
        const rows = [];
        const gameId = getGameId();
        const raw = host.localStorage?.getItem(gameId + '.saves');
        if (!raw) return rows;
        let parsed;
        try {
            parsed = passiveJSON(raw);
        } catch {
            parsed = passiveJSON(host.LZString.decompressFromUTF16(raw));
        }
        for (const [i, frame] of [parsed.autosave, ...(parsed.slots || [])].entries()) {
            if (!frame) continue;
            const text = host.LZString.compressToBase64(wireJSON(frame));
            rows.push({
                header: { title: '旧式槽 ' + i },
                read: () => ({
                    text: text + host.LZString.compressToBase64(wireJSON({ [gameId]: text.length })),
                }),
            });
        }
        return rows;
    }

    /**
     * Build a store commit row from a captured/read IDB snapshot.
     * @param {any} body
     * @param {string} title
     * @param {string} [library]
     */
    function buildRecordRow(body, title, library = LIB.LOADED) {
        return {
            body,
            header: {
                title,
                library,
                day: body?.saves?.data?.delta?.[0]?.variables?.days,
            },
        };
    }

    /**
     * Capture the current playable session and commit it into the chosen independent library.
     * @param {string} [library]
     * @param {AbortSignal} [signal]
     */
    async function saveCurrent(library = LIB.LOADED, signal) {
        const token = game.token();
        const snapshot = game.capture();
        if (game.token() !== token) {
            throw Error('进度已变化，请重新保存');
        }
        const passage = host.SugarCube?.State?.passage || snapshot.details?.data?.title || '当前进度';
        const point=timeline()?.point();
        const [header] = await store.commit([buildRecordRow(snapshot, passage, library)], signal);
        if(library===LIB.IMPLICIT)await timeline()?.bind(header,point);
        return header;
    }

    /**
     * Copy selected native IndexedDB save slots into the independent loaded library.
     * @param {Iterable<any>} keys
     * @param {AbortSignal} [signal]
     */
    async function copyNativeSlots(keys, signal) {
        const entries = [];
        for (const key of keys) {
            signal?.throwIfAborted();
            const body = await game.slot(key);
            entries.push(buildRecordRow(body, '原生槽 ' + key, LIB.LOADED));
        }
        const headers = await store.commit(entries, signal);
        return { count: entries.length, headers };
    }

    /**
     * Collect selected categories and pack a cross-device archive ZIP.
     * @param {{
     *   all?: boolean,
     *   onlySaved?: boolean,
     *   selection?: Set<string>,
     *   nativeKeys?: Iterable<any>,
     *   signal?: AbortSignal,
     *   progress?: (text: string) => void,
     *   checkChanged?: () => void,
     * }} [options]
     */
    async function packExport(options = {}) {
        const all = options.all !== false;
        const onlySaved = options.onlySaved === true;
        const selection = options.selection || new Set();
        const signal = options.signal;
        const token = game.token();

        /** @type {Array<{ header: any, read: () => any }>} */
        const rows = [];
        /** @type {Record<string, any>} */
        const meta = {};
        /** @type {Array<{ name: string, path: string, bytes: Uint8Array }>} */
        const extras = [];
        const dates = new Map();

        /** @param {string} categoryId */
        const include = categoryId =>
            onlySaved
                ? constants.SAVED_ONLY_CATEGORIES.includes(categoryId)
                : all || selection.has(categoryId);

        if (include(C.CURRENT) && game.allowed()) {
            // Match IndexedDB's structured clone before portable graph encoding.
            const body = structuredClone(game.capture());
            const passage = host.SugarCube?.State?.passage || body.details?.data?.title || '当前进度';
            rows.push({
                header: { title: '当前局 · ' + passage },
                read: () => body,
            });
        } else if (include(C.CURRENT)) {
            meta.skipped = true;
            log('capture', 'skipped', { message: '禁存页或标题页，仅采集已有存档' });
        }

        if (include(C.NATIVE_SLOTS)) {
            const keys = all ? (await game.keys()) || [] : [...(options.nativeKeys || [])];
            for (const key of keys) {
                rows.push({
                    header: { title: '原生槽 ' + key },
                    read: async () => {
                        const body = await game.slot(key);
                        dates.set(key, body.details.data.date);
                        return body;
                    },
                });
            }
            rows.push(...readLegacyNativeSlots());
        }

        const storedList = await store.list();
        for (const h of storedList) {
            const category = h.library === LIB.IMPLICIT ? C.IMPLICIT_LIBRARY : C.LOADED_LIBRARY;
            if (!include(category)) continue;
            rows.push({
                header: h,
                read: async () => {
                    const x = await store.read(h.backupId);
                    if (x.header?.rev !== h.rev) {
                        throw Error('记录有变动，请重选');
                    }
                    return x.body;
                },
            });
        }

        meta.full = all && !onlySaved;
        const filename=sanitizeArchiveFilename(options.filename);
        if(meta.full)meta.archiveName=filename;
        meta.categories = constants.CATEGORY_LIST.filter(item => include(item.id)).map(item => item.label);

        if (include(C.ENVIRONMENT)) {
            meta.environment = {
                game: host.StartConfig?.version,
                engine: String(host.SugarCube?.version ?? ''),
            };
        }
        if (include(C.MODS)) {
            meta.mods = deps.collectMods
                ? await deps.collectMods(extras, signal)
                : await collectPackages(host, extras, log, signal);
        }
        if (include(C.TIMELINE) || include(C.IMPLICIT_LIBRARY)) {
            meta.timeline = await timeline()?.exportFiles(extras,
                storedList.filter(h=>include(C.IMPLICIT_LIBRARY)&&h.library===LIB.IMPLICIT),
                include(C.TIMELINE),signal,options.exportTimelineScope||getSettings().exportTimelineScope) || null;
        }
        if (include(C.SETTINGS)) {
            meta.first = (await firstExportStore.read(getGameId()))?.firstExport?.answer || null;
            meta.settings = getSettings();
        }
        if (include(C.LOGS) && typeof deps.listLogs === 'function') {
            meta.logs = await deps.listLogs();
        }

        const verifyStable = () => {
            options.checkChanged?.();
            if (token !== game.token()) {
                throw Error('选择或进度已变化，请重选');
            }
        };

        const result = await archive().pack(rows, meta, extras, {
            signal,
            progress: options.progress, onProgress: options.onProgress,
            check: verifyStable,
        });

        await game.unchanged(dates);
        signal?.throwIfAborted();
        options.checkChanged?.();
        if (game.token() !== token) {
            throw Error('进度或选择已变化，请重新准备');
        }

        const modCount=extras.filter(x=>!x.kind).length;
        const totalCount = rows.length + extras.length;
        log('export', 'packed', {
            count: totalCount,
            bytes: result.bytes.length,
            message: filename+' 封装存档 ' + rows.length + ' 条，模组 ' + modCount + ' 个',
        });

        return {
            bytes: result.bytes, sha256: result.sha256,
            recordCount: rows.length,
            modCount,
            totalCount,
            skippedCurrent: Boolean(meta.skipped),
            filename,
        };
    }

    /**
     * Passively inspect an external .zip or .save byte array without executing any code.
     * @param {{ name: string, size?: number, bytes: Uint8Array, lastModified?: number, signal?: AbortSignal }} input
     */
    async function inspectFileBytes(input) {
        const size = input.size ?? input.bytes.byteLength;
        if (size > budget.maxArchiveBytes) {
            throw budgetError('maxArchiveBytes', size, budget.maxArchiveBytes, 'ARCHIVE_SIZE_EXCEEDED');
        }
        const isSave = /\.save$/i.test(input.name);
        if (isSave && size > budget.maxEntryBytes) {
            throw budgetError('maxEntryBytes', size, budget.maxEntryBytes, 'ENTRY_SIZE_EXCEEDED');
        }

        let data;
        if (isSave) {
            const sha256 = await createByteTools(host).sha256(input.bytes);
            const item = {
                header: {
                    title: input.name,
                    createdAt: input.lastModified || Date.now(),
                    external: true,
                    sha256,
                },
                read: () => archive().saveFile(input.bytes),
            };
            await item.read();
            data = { items: [item], problems: [], mods: [], meta: null };
        } else {
            data = await archive().inspect(input.bytes, { signal: input.signal });
            if(typeof verifyOwnVersion==='function')await verifyOwnVersion(host,data);
        }

        input.signal?.throwIfAborted();
        log('inspect', 'checked', {
            count: data.items.length + data.mods.length,
            skipped: data.problems.length,
            message: '可选存档 ' + data.items.length + '，模组包 ' + data.mods.length + '，异常 ' + data.problems.length,
        });
        return { ...data, isSave, archiveName:input.name,
            archiveSha256:data.mods.length?await createByteTools(host).sha256(input.bytes):null };
    }

    /**
     * Import selected archive items with exact-hash deduplication and conflict copy creation.
     * Never overwrites existing records or native slots.
     * @param {{
     *   items: Array<{ header: any, read: () => Promise<any> }>,
     *   totalItemsCount: number,
     *   meta?: Record<string, any> | null,
     *   inheritSettings?: boolean,
     *   normalizeLayout?: (value: any) => any,
     *   signal?: AbortSignal,
     * }} options
     */
    async function importRecords(options) {
        const { items, totalItemsCount, meta, inheritSettings, signal } = options;
        /** @type {Array<{ header: any, body: any }>} */
        const rows = [];
        const existing = new Map((await store.list()).map((/** @type {any} */ h) => [h.backupId, h]));
        const ids=new Map(),sourceIds=[];
        let duplicateCount = 0;
        let conflictCount = 0;

        for (const item of items) {
            signal?.throwIfAborted();
            const header = { ...item.header };
            const prior = header.backupId ? existing.get(header.backupId) : undefined;
            if (prior && prior.sha256 === header.sha256) {
                ids.set(header.backupId,header.backupId);
                duplicateCount++;
                log('import-saves', 'duplicate', {
                    target: header.backupId,
                    message: '同 ID 同哈希，保留原记录',
                });
                continue;
            }
            if (prior) {
                conflictCount++;
                delete header.backupId;
                header.title += '（保留副本）';
                log('import-saves', 'conflict', {
                    target: item.header.backupId,
                    message: '同 ID 内容不同，另存副本',
                });
            }
            try {
                sourceIds.push(item.header.backupId);
                rows.push({ header, body: await item.read() });
            } catch (e) {
                const err = /** @type {any} */ (e);
                err.target = header.title;
                throw err;
            }
        }

        const headers = await store.commit(rows, signal);

        let timelineCount=0;
        if(items.length===totalItemsCount && meta?.chainFiles?.length && timeline()){
            headers.forEach((h,i)=>{if(sourceIds[i])ids.set(sourceIds[i],h.backupId)});
            const current=headers.find(h=>h.title.startsWith('当前局 · '));
            timelineCount=await timeline().importFiles(meta.chainFiles,ids,current?.backupId);
        }
        let inheritedSettings = false;
        let needsAskFirstExport = false;
        if (items.length === totalItemsCount && inheritSettings && meta?.full) {
            if (meta.settings) {
                applySettings(meta.settings, {
                    persist: true,
                    normalizeLayout: options.normalizeLayout,
                });
                inheritedSettings = true;
            }
            const inheritedFirst = ['yes', 'no'].includes(meta.first) ? meta.first : null;
            await writeFirstExportAnswer(inheritedFirst);
            if (!inheritedFirst) {
                needsAskFirstExport = true;
            }
        }

        const skippedCount = items.length - rows.length;
        log('import-saves', 'committed', {
            count: rows.length,
            skipped: skippedCount,
            message: '独立库写后核验完成，同 ID 同哈希跳过 ' + skippedCount + ' 条',
        });

        return {
            timelineCount,
            importedCount: rows.length,
            duplicateCount,
            conflictCount,
            skippedCount,
            inheritedSettings,
            needsAskFirstExport,
            headers,
        };
    }

    /**
     * Load a stored record with pre-load protection, trust check, and trustedHash persistence.
     * @param {any} header
     * @param {{
     *   confirmTrust: (recordHeader: any) => boolean | Promise<boolean>,
     *   confirmLocal: (recordHeader: any) => boolean | Promise<boolean>,
     *   signal?: AbortSignal,
     * }} options
     */
    async function loadRecord(header, options) {
        const needsTrust = Boolean(header.external && (!header.sha256 || header.trustedHash !== header.sha256));
        const ok = await protect.load(
            header,
            (/** @type {any} */ h) => (needsTrust ? options.confirmTrust(h) : options.confirmLocal(h)),
            false,
            options.signal,
        );
        if (ok && needsTrust && header.sha256) {
            try {
                await store.commit([{ header: { ...header, trustedHash: header.sha256 }, expected: header.rev }]);
            } catch (e) {
                const err = /** @type {Error} */ (e);
                log('trust', 'not-saved', { message: err.message, target: header.backupId });
            }
        }
        return { ok, needsTrust };
    }

    /** @param {AbortSignal} [signal] */
    async function undoLast(signal) {
        if (!protect.last) {
            throw Error('本页没有待撤回的恢复，可在自动备份库查找保护档');
        }
        return protect.undo(signal);
    }

    /** @param {string} library */
    async function listLibrary(library) {
        const allRows = await store.list();
        return allRows.filter((/** @type {any} */ x) => x.library === library);
    }

    /** @param {any} header */
    async function getRecordBody(header) {
        const r = await store.read(header.backupId);
        if (r.header?.rev !== header.rev) {
            throw Error('记录已变化，请刷新');
        }
        return r.body;
    }

    /**
     * @param {any} header
     * @param {Record<string, any>} fields
     * @param {any} [payload]
     */
    async function updateRecord(header, fields, payload) {
        return store.commit([{ header: { ...header, ...fields }, expected: header.rev, body: payload }]);
    }

    /** @param {any} header */
    async function overwriteRecordWithCurrent(header) {
        return updateRecord(
            header,
            { createdAt: Date.now(), external: false, sha256: null, trustedHash: null },
            game.capture(),
        );
    }

    /**
     * Delete non-pinned independent records while skipping pinned items.
     * @param {any[]} headers
     */
    async function deleteRecords(headers) {
        const pending = headers.filter(h => !h.pin);
        if (!pending.length) {
            throw Error('请先选择未固定的存档');
        }
        await store.commit(pending.map(header => ({ header, expected: header.rev, remove: true })));
        await timeline()?.store?.unlink?.(pending.map(h=>h.backupId));
        const skippedPinnedCount = headers.length - pending.length;
        log('delete', 'removed', {
            count: pending.length,
            skipped: skippedPinnedCount,
            message: '已删除独立记录，跳过星标 ' + skippedPinnedCount + ' 条',
        });
        return { deletedCount: pending.length, skippedPinnedCount };
    }

    /**
     * Export a single independent record into vanilla .save payload.
     * @param {any} header
     * @param {AbortSignal} [signal]
     */
    async function exportSaveRecord(header, signal) {
        const payload = await getRecordBody(header);
        signal?.throwIfAborted();
        return {
            data: payload.bytes || game.exportSave(payload),
            filename: BRAND.files.singleSave,
        };
    }

    /**
     * Pack multiple selected independent records into a lossless ZIP.
     * @param {any[]} headers
     * @param {AbortSignal} [signal]
     */
    async function packSelectedRecords(headers, signal) {
        const chosen = headers.map(h => ({ header: h, read: () => getRecordBody(h) }));
        if (!chosen.length) {
            throw Error('请先选择存档');
        }
        const extras=[],meta={};
        if(timeline())meta.timeline=await timeline().exportFiles(extras,headers,false,signal);
        const result = await archive().pack(chosen, meta, extras, { signal });
        return {
            bytes: result.bytes,
            filename: BRAND.files.selectedZip,
        };
    }

    function createDemoReader() {
        return createDemo(host, store, archive, log, demoLimits);
    }

    return Object.freeze({
        budget,
        demoLimits,
        mediumProfile,
        settingKeys,
        settingLabels,
        protect,
        archive,
        setLayoutNormalizer,
        onSettingsChange,
        validateSettings,
        applySettings,
        loadStoredSettings,
        saveLayout,
        getSettings,
        isLoggingEnabled,
        loadSelection,
        saveSelection,
        readFirstExportRecord,
        writeFirstExportAnswer,
        detectInstallConflict,
        historySources:(keys,headers,legacy=[])=>[
            ...Array.from(keys,key=>({title:'原生槽 '+key,read:()=>game.slot(key)})),
            ...legacy.map(x=>({title:x.header.title,read:x.read})),
            ...Array.from(headers,h=>({title:'备份库 · '+h.title,id:h.backupId,date:h.createdAt,external:h.external,read:()=>getRecordBody(h)}))
        ],
        readLegacyNativeSlots,
        saveCurrent,
        copyNativeSlots,
        packExport,
        inspectFileBytes,
        importRecords,
        loadRecord,
        undoLast,
        listLibrary,
        getRecordBody,
        updateRecord,
        overwriteRecordWithCurrent,
        deleteRecords,
        exportSaveRecord,
        packSelectedRecords,
        createDemoReader,
    });
}
