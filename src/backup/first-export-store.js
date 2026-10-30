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
    async function transact(gameId, candidate, signal) {
        if (signal?.aborted) throw problem('CANCELLED', 'First-export operation cancelled');
        const db = await open();
        return new Promise((resolve, reject) => {
            let tx, result, explicitError;
            try { tx = db.transaction(['firstExports'], candidate ? 'readwrite' : 'readonly'); }
            catch (error) { db.close(); reject(error); return; }
            const abort = () => { explicitError = problem('CANCELLED', 'First-export operation cancelled'); try { tx.abort(); } catch (_) {} };
            const finish = () => { signal?.removeEventListener('abort', abort); db.close(); };
            tx.oncomplete = () => { finish(); resolve(result); };
            tx.onabort = () => { finish(); reject(explicitError || tx.error || problem('WRITE_FAILED', 'First-export transaction aborted')); };
            tx.onerror = () => {};
            signal?.addEventListener('abort', abort, { once: true });
            if (signal?.aborted) { abort(); return; }
            try {
                const table = tx.objectStore('firstExports'), request = table.get(gameId);
                request.onsuccess = () => {
                    try {
                        const row = request.result;
                        if (candidate && row === undefined) {
                            table.add(candidate); result = { created: true, row: candidate };
                        } else result = candidate ? { created: false, row: row } : row;
                    } catch (error) { explicitError = error; tx.abort(); }
                };
            } catch (error) { explicitError = error; tx.abort(); }
        });
    }
    return Object.freeze({
        read: (gameId, signal) => transact(gameId, null, signal),
        insert: (row, signal) => transact(row.gameId, row, signal)
    });
}
