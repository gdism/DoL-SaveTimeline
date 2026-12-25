// @ts-check

/**
 * Read-only paginated reader and idempotent migrator for legacy Demo (old DolAutoBackup).
 * Identifies legacy data strictly by physical database/key names, NEVER by version === '1.0.0'.
 * @param {any} host
 * @param {any} store
 * @param {() => any} archive
 * @param {(stage: string, code: string, detail?: Record<string, any>) => void} log
 * @param {{ page: number, bytes: number, document: number }} limits
 */
function createDemo(host, store, archive, log, limits) {
    const legacy = typeof AB2_CONSTANTS !== 'undefined' ? AB2_CONSTANTS.STORAGE.legacyDemo : null;
    const libraries = typeof AB2_CONSTANTS !== 'undefined' ? AB2_CONSTANTS.LIBRARIES : null;
    const legacyDbName = legacy?.dbName || 'DoLAutoBackup';
    const legacyStoreName = legacy?.storeName || 'backups';
    const legacyLocalKey = legacy?.localKey || 'dolAutoBackup.backups.v1';
    const implicitLibrary = libraries?.IMPLICIT || 'implicit';

    const tools = createByteTools(host);

    /**
     * @param {'idb' | 'localStorage'} source
     * @param {number} [after]
     * @param {boolean} [exact]
     */
    async function page(source, after = 0, exact = false) {
        /** @type {Array<{ x: any, bytes?: Uint8Array, source: string, sha?: string }>} */
        const rows = [];
        let used = 0;
        let more = false;
        /** @type {any} */
        let reason;

        /** @param {any} x */
        const size = x => tools.bytes(wireJSON(x));

        /** @param {any} x */
        function take(x) {
            if (!Number.isSafeInteger(x.id) || x.id <= 0) {
                throw Error('旧库记录编号无效');
            }
            const bytes = size(x);
            if (rows.length >= limits.page || used + bytes.length > limits.bytes) {
                if (!rows.length) {
                    throw budgetError('bytes', bytes.length, limits.bytes, 'DEMO_SIZE_EXCEEDED');
                }
                more = true;
                return false;
            }
            used += bytes.length;
            rows.push({ x, bytes, source });
            return true;
        }

        if (source === 'localStorage') {
            const raw = host.localStorage.getItem(legacyLocalKey) || '[]';
            const rawLength = tools.bytes(raw).length;
            if (rawLength > limits.document) {
                throw budgetError('document', rawLength, limits.document, 'DEMO_SIZE_EXCEEDED');
            }
            const data = passiveJSON(raw);
            const ids = new Set();
            for (const x of data.sort((/** @type {any} */ a, /** @type {any} */ b) => a.id - b.id)) {
                if (ids.has(x.id)) {
                    throw Error('旧库编号重复');
                }
                ids.add(x.id);
                if ((exact ? x.id === after : x.id > after) && !take(x)) {
                    break;
                }
            }
        } else {
            if (
                host.indexedDB.databases &&
                !(await host.indexedDB.databases()).some((/** @type {any} */ x) => x.name === legacyDbName)
            ) {
                return { rows, more };
            }
            const db = await openExistingSlotDatabase(host, legacyDbName);
            try {
                await new Promise((ok, no) => {
                    const tx = db.transaction(legacyStoreName, 'readonly');
                    tx.oncomplete = ok;
                    tx.onabort = () => no(reason || tx.error);
                    const range = exact ? IDBKeyRange.only(after) : IDBKeyRange.lowerBound(after, true);
                    const q = tx.objectStore(legacyStoreName).openCursor(range);
                    q.onsuccess = () => {
                        try {
                            const c = q.result;
                            if (!c) return;
                            if (c.value.id !== c.key) {
                                throw Error('旧库记录与编号不符');
                            }
                            if (take(c.value)) {
                                c.continue();
                            }
                        } catch (e) {
                            reason = e;
                            tx.abort();
                        }
                    };
                });
            } finally {
                db.close();
            }
        }

        for (const r of rows) {
            r.sha = await tools.sha256(/** @type {Uint8Array} */ (r.bytes));
            delete r.bytes;
        }
        return { rows, more, after: rows.at(-1)?.x.id };
    }

    /**
     * @param {{ source: 'idb' | 'localStorage', x: any, sha?: string }} row
     * @param {AbortSignal} [signal]
     */
    async function migrate(row, signal) {
        const { source, x, sha } = row;
        const fresh = (await page(source, x.id, true)).rows[0];
        if (!fresh || fresh.sha !== sha) {
            throw Error('旧库已变化，请重新查看');
        }
        const bytes = tools.bytes(fresh.x.text);
        const digest = await tools.sha256(bytes);
        const body = archive().saveFile(bytes);
        const backupId = 'demo-' + x.id;
        const previous = await store.read(backupId);
        if (previous.header) {
            if (previous.header.sha256 === digest) {
                log('demo', 'duplicate');
                return '已跳过重复记录';
            }
            log('demo', 'conflict');
            throw Error('编号相同，内容不同，已保留原记录');
        }
        await store.commit(
            [
                {
                    header: {
                        backupId,
                        sha256: digest,
                        title: '早期 Demo · ' + x.id,
                        external: true,
                        library: implicitLibrary,
                    },
                    body,
                },
            ],
            signal,
        );
        if ((await store.read(backupId)).body?.text !== fresh.x.text) {
            throw Error('迁入后核对失败');
        }
        return '迁入成功';
    }

    return { page, migrate };
}
