// Owned by the backup module. Lazy and separate from native saves and TimelineDB.
function createFirstExportStore(host) {
    function problem(code, message) { const error = new Error(message); error.code = code; return error; }
    function open() {
        return new Promise((resolve, reject) => {
            if (!host.indexedDB) return reject(problem('ENGINE_UNSUPPORTED', 'First-export IndexedDB unavailable'));
            let request, blocked = false;
            try { request = host.indexedDB.open('AutoBackup2.BackupState', 1); }
            catch (error) { reject(error); return; }
            request.onblocked = () => { blocked = true; reject(problem('WRITE_CONFLICT', 'First-export database upgrade blocked')); };
            request.onerror = () => reject(request.error);
            request.onupgradeneeded = () => request.result.createObjectStore('firstExports', { keyPath: 'gameId' });
            request.onsuccess = () => {
                const db = request.result; db.onversionchange = () => db.close();
                if (blocked) { db.close(); return; }
                resolve(db);
            };
        });
    }
    async function transact(gameId, candidate, signal, replacement) {
        if (signal?.aborted) throw problem('CANCELLED', 'First-export operation cancelled');
        const db = await open();
        return new Promise((resolve, reject) => {
            let tx, result, explicitError;
            try { tx = db.transaction(['firstExports'], candidate || replacement ? 'readwrite' : 'readonly'); }
            catch (error) { db.close(); reject(error); return; }
            const abort = () => { explicitError = problem('CANCELLED', 'First-export operation cancelled'); try { tx.abort(); } catch (_) {} };
            const finish = () => { signal?.removeEventListener('abort', abort); db.close(); };
            tx.oncomplete = () => { finish(); resolve(result); };
            tx.onabort = () => { finish(); reject(explicitError || tx.error || problem('WRITE_FAILED', 'First-export transaction aborted')); };
            tx.onerror = () => {};
            signal?.addEventListener('abort', abort, { once: true });
            if (signal?.aborted) { abort(); return; }
            try {
                const table = tx.objectStore('firstExports');
                if (replacement && (db.version !== 1 || db.objectStoreNames.length !== 1 ||
                        table.keyPath !== 'gameId' || table.autoIncrement || table.indexNames.length !== 0))
                    throw problem('SCHEMA_UNSUPPORTED', 'Unknown first-export storage layout');
                const request = table.get(gameId);
                request.onsuccess = () => {
                    try {
                        const row = request.result;
                        if (replacement) {
                            const equal = (a, b) => a == null ? b == null : b != null &&
                                a.firstExport && b.firstExport ? a.gameId===b.gameId && a.firstExport.answer===b.firstExport.answer : b!=null && Object.keys(a).length === 4 && Object.keys(b).length === 4 &&
                                ['gameId','schemaVersion','text','sha256'].every(key => a[key] === b[key]);
                            replacement.check?.();
                            if (equal(row, candidate)) result = { committed: false };
                            else {
                                if (!equal(row, replacement.expected))
                                    throw problem('WRITE_CONFLICT', 'First-export record changed before commit');
                                if (candidate === null) table.delete(gameId); else table.put(candidate);
                                result = { committed: true };
                            }
                        } else if (candidate && row === undefined) {
                            table.add(candidate); result = { created: true, row: candidate };
                        } else result = candidate ? { created: false, row: row } : row;
                    } catch (error) { explicitError = error; tx.abort(); }
                };
            } catch (error) { explicitError = error; tx.abort(); }
        });
    }
    return Object.freeze({
        read: (gameId, signal) => transact(gameId, null, signal),
        insert: (row, signal) => transact(row.gameId, row, signal),
        replace: (gameId, row, expected, signal, check) => transact(gameId, row, signal, { expected, check })
    });
}
