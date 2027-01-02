// @ts-check

/**
 * Create a buffered, sanitized runtime audit logger backed by IndexedDB.
 * Reads across all recorded milestone scopes (e.g. legacy 'backup|M1', 'backup|0.5.2', future M2).
 * @param {any} host
 * @param {() => boolean} enabled
 */
function createAudit(host, enabled) {
    const storage = typeof AB2_CONSTANTS !== 'undefined' ? AB2_CONSTANTS.STORAGE : null;
    const budgetCfg = typeof AB2_CONSTANTS !== 'undefined' ? AB2_CONSTANTS.BUDGETS.audit : null;
    const auditCfg = typeof AB2_CONSTANTS !== 'undefined' ? AB2_CONSTANTS.AUDIT : null;

    const dbName = storage?.databases.runtimeLog || 'AutoBackup2.RuntimeLog';
    const eventsStore = storage?.stores.logEvents || 'events';
    const envStore = storage?.stores.logEnvironments || 'environments';
    const flushIntervalMs = budgetCfg?.flushIntervalMs || 5000;
    const queueMaxEntries = budgetCfg?.queueMaxEntries || 1000;
    const queueMaxBytes = budgetCfg?.queueMaxBytes || 8388608;
    const exportMaxEntries = budgetCfg?.exportMaxEntries || 20000;
    const exportMaxBytes = budgetCfg?.exportMaxBytes || 16777216;
    const moduleName = auditCfg?.module || 'backup';
    const writeScope = auditCfg?.writeScope || 'backup|0.5.2';

    /** @type {Array<{ size: number, row: any }>} */
    const queue = [];
    const enc = new TextEncoder();
    let bytes = 0;
    let gap = 0;
    /** @type {any} */
    let timer;
    /** @type {Promise<void> | null} */
    let writing = null;

    /** @param {string} x */
    const tag = x => (/^[a-z0-9_-]{1,64}$/i.test(x) ? x : 'unknown');

    function schedule() {
        if (!timer && queue.length) {
            timer = setTimeout(() => {
                timer = null;
                flush().catch(() => {});
            }, flushIntervalMs);
        }
    }

    /** @param {unknown} x */
    function clean(x) {
        return String(x ?? '')
            .replace(/(?:\{.*|\[\s*["{].*|\(revive:eval\).*)/g, '[正文已隐藏]')
            .replace(/(?:[A-Z]:[\\/]|file:|content:|https?:|\/(?:home|Users)\/)\S+/gi, '[路径]')
            .replace(/(?:password|token|secret|authorization|bearer|cookie|api[_-]?key)\s*[:= ]\s*\S+/gi, '[已隐藏]')
            .replace(/[A-Za-z0-9+/=]{80,}/g, '[数据]')
            .replace(/[\r\n\t]/g, ' ')
            .slice(0, 400);
    }

    /** @type {Record<string, string>} */
    const reasons = {
        'first.read-error': '读取首次询问答复失败',
        'install.conflict': '检测到重复安装或旧 Demo',
        'prefs.failed': '无法解析自选内容，已使用默认值',
        'settings.invalid': '本机设置无效，恢复默认值',
        'mods.unavailable': '模组原件库不可用，仅记录可取得的包',
        'mods.read-failed': '未能读取此模组原件',
        'demo.duplicate': '同编号同哈希，跳过迁移',
        'demo.conflict': '旧档编号冲突，保留原记录',
        'cloud.success': '手动云请求完成',
        'cloud.cancel': '已取消手动云请求',
        'cloud.failed': '外部服务返回失败',
    };

    let seq = 0;

    /**
     * Record a sanitized step-level audit event.
     * @param {string} stage
     * @param {string} code
     * @param {string} [operationId]
     * @param {Record<string, any>} [detail]
     */
    function log(stage, code, operationId = crypto.randomUUID(), detail = {}) {
        if (!enabled()) return;
        const timestamp = new Date().toISOString();
        /** @type {Record<string, any>} */
        const data = {
            timestamp,
            module: moduleName,
            stage: tag(stage),
            code: tag(code),
            operationId,
            source: detail.source === 'external' ? 'external' : 'local',
            path: clean(detail.path || moduleName + '/' + stage),
            message: clean(detail.message || reasons[stage + '.' + code] || '模块 ' + stage + ' 事件 ' + code),
        };
        for (const k of ['target', 'key', 'profile', 'channel']) {
            if (detail[k] != null) data[k] = clean(detail[k]);
        }
        for (const k of ['durationMs', 'count', 'actual', 'limit', 'bytes', 'skipped', 'confirmed', 'chunks', 'failedChunk']) {
            if (Number.isFinite(detail[k])) data[k] = Math.round(detail[k]);
        }
        const row = {
            id: timestamp + '-' + String(seq++).padStart(9, '0') + '-' + crypto.randomUUID(),
            scope: writeScope,
            createdAt: timestamp,
            data,
        };
        const size = enc.encode(wireJSON(row)).length;
        if (queue.length >= queueMaxEntries || bytes + size > queueMaxBytes) {
            gap++;
            return;
        }
        bytes += size;
        queue.push({ size, row });
        schedule();
    }

    /**
     * Read or write batched events in IndexedDB.
     * Read path intentionally spans all scopes (M1, 0.5.2, future M2) instead of hardcoding 'backup|M1'.
     * @param {Array<{ size: number, row: any }>} [rows]
     * @returns {Promise<any[] | undefined>}
     */
    async function access(rows) {
        const db = await new Promise((ok, no) => {
            const q = host.indexedDB.open(dbName, 1);
            q.onupgradeneeded = () => {
                q.result
                    .createObjectStore(eventsStore, { keyPath: 'id' })
                    .createIndex('scope-time', ['scope', 'createdAt', 'id'], { unique: true });
                q.result.createObjectStore(envStore, { keyPath: 'scope' });
            };
            q.onsuccess = () => ok(q.result);
            q.onerror = () => no(q.error);
        });
        try {
            return await new Promise((ok, no) => {
                const tx = db.transaction(eventsStore, rows ? 'readwrite' : 'readonly');
                const store = tx.objectStore(eventsStore);
                let request;
                if (rows) {
                    for (const { row } of rows) {
                        store.put(row);
                    }
                } else if (typeof store.getAll === 'function') {
                    request = store.getAll(undefined, exportMaxEntries + 1);
                } else {
                    const keyRange = host.IDBKeyRange || (typeof IDBKeyRange !== 'undefined' ? IDBKeyRange : null);
                    const range = keyRange ? keyRange.bound([''], ['\uffff']) : undefined;
                    request = store.index('scope-time').getAll(range, exportMaxEntries + 1);
                }
                tx.oncomplete = () => ok(request?.result);
                tx.onabort = () => no(tx.error);
            });
        } finally {
            db.close();
        }
    }

    /** @returns {Promise<void>} */
    function flush() {
        if (writing) return writing;
        if (!queue.length) return Promise.resolve();
        const batch = queue.slice();
        writing = access(batch)
            .then(() => {
                queue.splice(0, batch.length);
                for (const r of batch) {
                    bytes -= r.size;
                }
                if (gap) {
                    const missed = gap;
                    gap = 0;
                    log('buffer', 'missing-' + missed);
                }
            })
            .finally(() => {
                writing = null;
                schedule();
            });
        return writing;
    }

    /**
     * Flush pending events and export all stored log entries in chronological order.
     * @returns {Promise<any[]>}
     */
    async function list() {
        while (queue.length) {
            await flush();
        }
        const rawRows = ((await access()) || []).filter(
            r => typeof r?.scope === 'string' && r.data && typeof r.data === 'object',
        );
        rawRows.sort((a, b) => {
            const left = String(a?.createdAt || '') + '\u0000' + String(a?.id || '');
            const right = String(b?.createdAt || '') + '\u0000' + String(b?.id || '');
            return left < right ? -1 : left > right ? 1 : 0;
        });
        const entries = rawRows.map(r => r.data);
        if (entries.length > exportMaxEntries) {
            throw budgetError('logEntries', entries.length, exportMaxEntries);
        }
        const size = enc.encode(wireJSON(entries)).length;
        if (size > exportMaxBytes) {
            throw budgetError('logBytes', size, exportMaxBytes);
        }
        return entries;
    }

    return { log, list, flush };
}

/**
 * Manual-only cloud provider registry (zero automatic network requests).
 * @param {(stage: string, code: string, detail?: Record<string, any>) => void} log
 */
function createCloud(log) {
    const providers = new Map();
    /** @type {AbortController | null} */
    let active = null;

    /**
     * @param {string} name
     * @param {'upload' | 'pull'} method
     * @param {any} data
     */
    async function run(name, method, data) {
        if (active || !providers.has(name) || !['upload', 'pull'].includes(method)) {
            throw Error('请检查服务或等待上次操作结束');
        }
        active = new AbortController();
        const signal = active.signal;
        try {
            log('cloud', method, { message: '开始手动云操作 ' + method });
            const result = await Promise.race([
                providers.get(name)[method](data, signal),
                new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true })),
            ]);
            signal.throwIfAborted();
            log('cloud', 'success');
            return result;
        } catch (e) {
            log('cloud', signal.aborted ? 'cancel' : 'failed');
            throw e;
        } finally {
            active = null;
        }
    }

    return {
        /**
         * @param {string} name
         * @param {{ upload: Function, pull: Function }} provider
         */
        register(name, provider) {
            if (providers.has(name) || typeof provider.upload !== 'function' || typeof provider.pull !== 'function') {
                throw Error('服务注册失败');
            }
            providers.set(name, provider);
        },
        run,
        retry: run,
        cancel: () => active?.abort(),
    };
}
