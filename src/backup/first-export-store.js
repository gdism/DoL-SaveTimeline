// @ts-check
// Owned by the backup module. Lazy and separate from native saves and TimelineDB.

/**
 * First-export prompt state store backed by locked database 'AutoBackup2.BackupState'.
 * @param {any} host
 */
function createFirstExportStore(host) {
    const storage = typeof AB2_CONSTANTS !== 'undefined' ? AB2_CONSTANTS.STORAGE : null;
    const dbName = storage?.databases.backupState || 'AutoBackup2.BackupState';
    const storeName = storage?.stores.firstExports || 'firstExports';

    /**
     * @param {string} code
     * @param {string} message
     */
    function problem(code, message) {
        const error = /** @type {Error & { code?: string }} */ (new Error(message));
        error.code = code;
        return error;
    }

    /** @returns {Promise<IDBDatabase>} */
    function open() {
        return new Promise((resolve, reject) => {
            if (!host.indexedDB) {
                return reject(problem('ENGINE_UNSUPPORTED', 'First-export IndexedDB unavailable'));
            }
            let request;
            let blocked = false;
            try {
                request = host.indexedDB.open(dbName, 1);
            } catch (error) {
                reject(error);
                return;
            }
            request.onblocked = () => {
                blocked = true;
                reject(problem('WRITE_CONFLICT', 'First-export database upgrade blocked'));
            };
            request.onerror = () => reject(request.error);
            request.onupgradeneeded = () => {
                request.result.createObjectStore(storeName, { keyPath: 'gameId' });
            };
            request.onsuccess = () => {
                const db = request.result;
                db.onversionchange = () => db.close();
                if (blocked) {
                    db.close();
                    return;
                }
                resolve(db);
            };
        });
    }

    /**
     * @param {string} gameId
     * @param {any} candidate
     * @param {AbortSignal} [signal]
     * @param {{ expected: any, check?: () => void }} [replacement]
     * @returns {Promise<any>}
     */
    async function transact(gameId, candidate, signal, replacement) {
        if (signal?.aborted) {
            throw problem('CANCELLED', 'First-export operation cancelled');
        }
        const db = await open();
        return new Promise((resolve, reject) => {
            let tx;
            let result;
            /** @type {any} */
            let explicitError;
            try {
                tx = db.transaction([storeName], candidate || replacement ? 'readwrite' : 'readonly');
            } catch (error) {
                db.close();
                reject(error);
                return;
            }
            const abort = () => {
                explicitError = problem('CANCELLED', 'First-export operation cancelled');
                try {
                    tx.abort();
                } catch (_) {}
            };
            const finish = () => {
                signal?.removeEventListener('abort', abort);
                db.close();
            };
            tx.oncomplete = () => {
                finish();
                resolve(result);
            };
            tx.onabort = () => {
                finish();
                reject(explicitError || tx.error || problem('WRITE_FAILED', 'First-export transaction aborted'));
            };
            tx.onerror = () => {};
            signal?.addEventListener('abort', abort, { once: true });
            if (signal?.aborted) {
                abort();
                return;
            }
            try {
                const table = tx.objectStore(storeName);
                if (
                    replacement &&
                    (db.version !== 1 ||
                        db.objectStoreNames.length !== 1 ||
                        table.keyPath !== 'gameId' ||
                        table.autoIncrement ||
                        table.indexNames.length !== 0)
                ) {
                    throw problem('SCHEMA_UNSUPPORTED', 'Unknown first-export storage layout');
                }
                const request = table.get(gameId);
                request.onsuccess = () => {
                    try {
                        const row = request.result;
                        if (replacement) {
                            /**
                             * @param {any} a
                             * @param {any} b
                             */
                            const equal = (a, b) => (a == null
                                ? b == null
                                : b != null && a.firstExport && b.firstExport
                                    ? a.gameId === b.gameId && a.firstExport.answer === b.firstExport.answer
                                    : b != null &&
                                      Object.keys(a).length === 4 &&
                                      Object.keys(b).length === 4 &&
                                      ['gameId', 'schemaVersion', 'text', 'sha256'].every(key => a[key] === b[key]));
                            replacement.check?.();
                            if (equal(row, candidate)) {
                                result = { committed: false };
                            } else {
                                if (!equal(row, replacement.expected)) {
                                    throw problem('WRITE_CONFLICT', 'First-export record changed before commit');
                                }
                                if (candidate === null) {
                                    table.delete(gameId);
                                } else {
                                    table.put(candidate);
                                }
                                result = { committed: true };
                            }
                        } else if (candidate && row === undefined) {
                            table.add(candidate);
                            result = { created: true, row: candidate };
                        } else {
                            result = candidate ? { created: false, row } : row;
                        }
                    } catch (error) {
                        explicitError = error;
                        tx.abort();
                    }
                };
            } catch (error) {
                explicitError = error;
                tx.abort();
            }
        });
    }

    return Object.freeze({
        /** @param {string} gameId @param {AbortSignal} [signal] */
        read: (gameId, signal) => transact(gameId, null, signal),
        /** @param {{ gameId: string, firstExport?: any }} row @param {AbortSignal} [signal] */
        insert: (row, signal) => transact(row.gameId, row, signal),
        /**
         * @param {string} gameId
         * @param {any} row
         * @param {any} expected
         * @param {AbortSignal} [signal]
         * @param {() => void} [check]
         */
        replace: (gameId, row, expected, signal, check) => transact(gameId, row, signal, { expected, check }),
    });
}
