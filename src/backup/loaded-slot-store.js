// Editable copies are separate from the immutable imported ZIPs and native game slots.
function createLoadedSlotStore(host) {
    const data = createDataTools(host.JSON), name = 'AutoBackup2.LoadedSlots';
    const error = (code, message) => Object.assign(Error(message), { code });
    async function transaction(mode, signal, check, action) {
        if (signal?.aborted) throw error('CANCELLED', 'Slot operation cancelled'); check?.();
        const db = await new Promise((resolve, reject) => {
            const q = host.indexedDB.open(name, 1); let missing = false, blocked = false;
            q.onupgradeneeded = () => { if (mode === 'readonly') { missing = true; q.transaction.abort(); return; } q.result.createObjectStore('slots', { keyPath: 'slotId' }); };
            q.onerror = e => { if (missing) { e.preventDefault(); resolve(null); } else reject(q.error); };
            q.onblocked = () => { blocked = true; reject(error('WRITE_CONFLICT', 'Editable slot database blocked')); };
            q.onsuccess = () => { const db = q.result; db.onversionchange = () => db.close(); if (blocked) db.close(); else resolve(db); };
        });
        if (!db) return null;
        try { return await new Promise((resolve, reject) => {
            const tx = db.transaction('slots', mode); let result, problem;
            const fail = e => { problem = e; try { tx.abort(); } catch (_) {} }, cancel = () => fail(error('CANCELLED', 'Slot transaction cancelled'));
            tx.oncomplete = () => { signal?.removeEventListener('abort', cancel); resolve(result); };
            tx.onabort = () => { signal?.removeEventListener('abort', cancel); reject(problem || tx.error || error('WRITE_FAILED', 'Slot transaction aborted')); }; tx.onerror = () => {};
            signal?.addEventListener('abort', cancel, { once: true });
            const then = (q, f) => { q.onsuccess = () => { try { check?.(); f(q.result); } catch (e) { fail(e); } }; };
            try {
                const store = tx.objectStore('slots');
                if (db.version !== 1 || db.objectStoreNames.length !== 1 || store.keyPath !== 'slotId' || store.autoIncrement || store.indexNames.length) throw error('SCHEMA_UNSUPPORTED', 'Unknown editable slot schema');
                if (signal?.aborted) throw error('CANCELLED', 'Slot transaction cancelled'); check?.();
                action({ store, then, done: v => result = v });
            } catch (e) { fail(e); }
        }); } finally { db.close(); }
    }
    const read = (id, signal, check) => transaction('readonly', signal, check, t => t.then(t.store.get(id), r => t.done(r || null)));
    const replace = (row, expected, signal, check) => withLoadedLibraryAccess(host,'shared',signal,check,async()=>{
        await verifyLoadedSlotOrigins(host,[row],signal,check);return transaction('readwrite', signal, check, t => t.then(t.store.get(row.slotId), old => {
        if ((old?.recordSha256 ?? null) !== expected) throw error('TARGET_CHANGED', 'Editable slot changed before commit');
        check?.(); t.store.put(row); t.done({ committed: true });
    }));});
    // v1 stores metadata beside the body. Project each cursor value immediately;
    // never accumulate the full rows, stringify their bodies or validate sessions here.
    const listMetadata = (budget, signal, check, project) => transaction('readonly', signal, check, t => {
        const rows = []; let total = 0;
        t.then(t.store.openCursor(), c => {
            if (!c) { t.done(rows); return; }
            if (rows.length >= budget.maxEntries) throw error('LOADED_SLOT_BUDGET_EXCEEDED', 'Editable slot listing exceeded count');
            const row = project(c.value);
            total += new host.TextEncoder().encode(data.stringify(row)).length;
            if (total > budget.maxBytes) throw error('LOADED_SLOT_BUDGET_EXCEEDED', 'Editable slot listing exceeded bytes');
            rows.push(row); c.continue();
        });
    });
    const snapshot = (budget, signal, check) => transaction('readonly', signal, check, t => {
        const rows = []; let total = 0;
        t.then(t.store.openCursor(), c => { if (!c) { t.done(rows); return; }
            total += new host.TextEncoder().encode(data.stringify(c.value)).length;
            if (rows.length >= budget.maxEntries || total > budget.maxBytes) throw error('LOADED_SLOT_BUDGET_EXCEEDED', 'Editable slot snapshot exceeded budget');
            rows.push(c.value); c.continue();
        });
    });
    const importSet = (rows, signal, check) => withLoadedLibraryAccess(host,'shared',signal,check,async()=>{
        await verifyLoadedSlotOrigins(host,rows,signal,check);return transaction('readwrite', signal, check, t => {
        const add = []; let index = 0;
        function next() { if (index === rows.length) { check?.(); for (const row of add) { check?.(); t.store.add(row); } t.done({ added: add.length }); return; }
            const row = rows[index++]; t.then(t.store.get(row.slotId), old => {
                if (old && data.stringify(old) !== data.stringify(row)) throw error('IMPORT_CONFLICT', 'Editable slot collision requires an explicit decision');
                if (!old) add.push(row); next();
            });
        } next();
    });});
    // CAS the complete batch before publishing any row. Deterministic tombstones are retry receipts.
    const deactivateExactBatch = (changes,signal,check,verifyOnly=false) => {
        if(!Array.isArray(changes)||changes.length>4096||new Set(changes.map(c=>c.expected?.slotId)).size!==changes.length||changes.some(c=>!c.expected||!c.replacement||c.expected.slotId!==c.replacement.slotId||c.replacement.status!=='deleted'||c.replacement.nativeText!==null||c.replacement.session!==null))throw error('REQUEST_INVALID','Bound exact rows and inactive replacements required');
        if(!changes.length)return Promise.resolve({changed:0,alreadyInactive:0,atomic:true});
        return withLoadedLibraryAccess(host,'shared',signal,check,()=>transaction(verifyOnly?'readonly':'readwrite',signal,check,t=>{
            const pending=[];let index=0,alreadyInactive=0;
            function next(){if(index===changes.length){check?.();for(const row of pending){check?.();t.store.put(row);}t.done({changed:pending.length,alreadyInactive,atomic:true});return;}
                const item=changes[index++];t.then(t.store.get(item.expected.slotId),actual=>{
                    if(data.stringify(actual)===data.stringify(item.replacement))alreadyInactive++;
                    else if(!verifyOnly&&data.stringify(actual)===data.stringify(item.expected))pending.push(item.replacement);
                    else throw error('TARGET_CHANGED','Protected extra slot changed, disappeared or was recreated; batch unchanged');next();
                });
            }next();
        }));
    };
    return Object.freeze({ read, replace, listMetadata, snapshot, importSet, deactivateExactBatch });
}
