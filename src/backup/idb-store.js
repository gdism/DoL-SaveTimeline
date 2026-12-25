// @ts-check

/**
 * Independent IndexedDB backup store backed by locked database 'AutoBackup2.Backup'.
 * @param {any} host
 */
function createBackupStore(host) {
    const storage = typeof AB2_CONSTANTS !== 'undefined' ? AB2_CONSTANTS.STORAGE : null;
    const libraries = typeof AB2_CONSTANTS !== 'undefined' ? AB2_CONSTANTS.LIBRARIES : null;

    const name = storage?.databases.backup || 'AutoBackup2.Backup';
    const backupsStore = storage?.stores.backups || 'backups';
    const payloadsStore = storage?.stores.payloads || 'payloads';
    const requestsStore = storage?.stores.requests || 'requests';
    const recordFormat = storage?.protocol.recordFormat ?? 1;
    const defaultLibrary = libraries?.LOADED || 'loaded';

    /** @returns {Promise<IDBDatabase>} */
    function open() {
        return new Promise((ok, no) => {
            const q = host.indexedDB.open(name, 1);
            q.onupgradeneeded = () => {
                const db = q.result;
                db.createObjectStore(backupsStore, { keyPath: 'backupId' })
                    .createIndex('createdAtId', ['createdAt', 'backupId']);
                db.createObjectStore(payloadsStore, { keyPath: 'payloadId' });
                db.createObjectStore(requestsStore, { keyPath: 'requestId' });
            };
            q.onerror = () => no(q.error);
            q.onblocked = () => no(Error('请关闭其他标签再重试'));
            q.onsuccess = () => ok(q.result);
        });
    }

    /**
     * @template T
     * @param {boolean} write
     * @param {(backups: IDBObjectStore, payloads: IDBObjectStore, abort: (err: Error) => void, tx: IDBTransaction) => (() => T) | void} run
     * @returns {Promise<T>}
     */
    async function transaction(write, run) {
        const db = await open();
        try {
            return await new Promise((ok, no) => {
                const t = db.transaction([backupsStore, payloadsStore], write ? 'readwrite' : 'readonly');
                /** @type {(() => T) | void} */
                let result;
                /** @type {Error | undefined} */
                let reason;
                t.onabort = () => no(reason || t.error || Error('备份事务中断'));
                t.oncomplete = () => ok(/** @type {T} */ (result?.()));
                /** @param {Error} e */
                function abort(e) {
                    reason = e;
                    t.abort();
                }
                try {
                    result = run(t.objectStore(backupsStore), t.objectStore(payloadsStore), abort, t);
                } catch (e) {
                    abort(/** @type {Error} */ (e));
                }
            });
        } finally {
            db.close();
        }
    }

    /** @returns {Promise<any[]>} */
    function list() {
        return transaction(false, b => {
            const q = b.getAll();
            return () => q.result
                .filter(h => h.format === recordFormat)
                .sort((a, c) => c.createdAt - a.createdAt);
        });
    }

    /**
     * @param {string} id
     * @returns {Promise<{ header: any, body: any }>}
     */
    function read(id) {
        return transaction(false, (b, p) => {
            const h = b.get(id);
            const r = p.get(id);
            return () => ({ header: h.result, body: r.result?.body });
        });
    }

    /**
     * @param {Array<Record<string, any>>} rows
     * @param {AbortSignal} [signal]
     * @returns {Promise<any[]>}
     */
    async function commit(rows, signal) {
        const write = () => writeRows(rows, signal);
        if (!host.navigator?.locks?.request) {
            return write();
        }
        return host.navigator.locks.request(
            name,
            { mode: 'exclusive', ...(signal ? { signal } : {}) },
            write,
        );
    }

    /**
     * @param {Array<Record<string, any>>} rows
     * @param {AbortSignal} [signal]
     * @returns {Promise<any[]>}
     */
    async function writeRows(rows, signal) {
        const ids = new Set();
        const changes = rows.map(row => {
            const backupId = row.header?.backupId || crypto.randomUUID();
            if (ids.has(backupId)) {
                throw Error('包含重复记录');
            }
            ids.add(backupId);
            return {
                ...row,
                head: {
                    createdAt: Date.now(),
                    library: defaultLibrary,
                    ...row.header,
                    ...(row.body ? describeSave(row.body) : {}),
                    format: recordFormat,
                    backupId,
                    rev: crypto.randomUUID(),
                },
            };
        });

        signal?.throwIfAborted();
        await transaction(true, (b, p, abort, t) => {
            signal?.throwIfAborted();
            const stop = () => abort(Error('已取消'));
            signal?.addEventListener('abort', stop, { once: true });
            t.addEventListener('complete', () => signal?.removeEventListener('abort', stop));
            t.addEventListener('abort', () => signal?.removeEventListener('abort', stop));
            for (const { head, body, remove, expected } of changes) {
                const id = head.backupId;
                const q = b.get(id);
                q.onsuccess = () => {
                    try {
                        if (expected ? q.result?.rev !== expected : q.result !== undefined) {
                            throw Error('记录已变化或同名，请刷新后重试');
                        }
                        if (remove) {
                            b.delete(id);
                            p.delete(id);
                            return;
                        }
                        b.put(head);
                        if (body) {
                            p.put({ payloadId: id, body, rev: head.rev });
                        } else if (!expected) {
                            throw Error('缺少存档');
                        }
                    } catch (e) {
                        abort(/** @type {Error} */ (e));
                    }
                };
            }
        });

        await transaction(false, (b, p, abort) => {
            for (const { head, body, remove } of changes) {
                const q = b.get(head.backupId);
                q.onsuccess = () => {
                    if (remove ? q.result : q.result?.rev !== head.rev) {
                        abort(Error('写后核验失败'));
                    }
                };
                if (body) {
                    const k = p.getKey(head.backupId);
                    k.onsuccess = () => {
                        if (!k.result) {
                            abort(Error('存档正文未写入'));
                        }
                    };
                }
            }
        });

        return changes.map(x => x.head);
    }

    return { list, read, commit };
}
