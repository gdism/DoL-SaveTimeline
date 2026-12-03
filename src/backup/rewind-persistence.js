// Presence evidence only. Never creates/upgrades storage or authorizes deletion.
function createRewindPersistenceProbe(host) {
    const stringify = (host.JSON._real_stringify || host.JSON.stringify).bind(host.JSON);
    const timeline = ['profiles','branches','writers','nodes','payloads','jobs','replayContexts'];
    const issue = (code, reason) => Object.assign(new Error(reason), {code});
    async function inspect(options) {
        const started = Date.now(), maxMs = options?.maxMs === undefined ? 120000 : options.maxMs;
        const namespace = host.Config?.saves?.id, scope = 'rewind|' + namespace;
        let environment;
        function check() {
            if (options?.signal?.aborted) throw issue('CANCELLED','Presence inspection cancelled');
            if (Date.now() - started >= maxMs) throw issue('PRESENCE_BUDGET_EXCEEDED','Presence inspection timed out');
            if (namespace !== host.Config?.saves?.id) throw issue('SOURCE_CHANGED','Game namespace changed during presence inspection');
            if (environment !== stringify([host.StartConfig?.version,host.engineVersion]))
                throw issue('SOURCE_CHANGED','Game environment changed during presence inspection');
        }
        function database(name, version, layouts, read) {
            return new Promise((resolve, reject) => {
                let request, db, tx, settled = false, missing = false, value;
                const finish = (error, result) => {
                    if (settled) return;
                    settled = true;
                    host.clearTimeout(timer);
                    options?.signal?.removeEventListener('abort', cancel);
                    if (error && tx) { try { tx.abort(); } catch (_) {} }
                    db?.close();
                    error ? reject(error) : resolve(result);
                };
                const cancel = () => finish(issue('CANCELLED','Presence inspection cancelled'));
                const timer = host.setTimeout(() => finish(issue('PRESENCE_BUDGET_EXCEEDED','Presence inspection timed out')),
                    Math.max(1,maxMs - (Date.now() - started)));
                options?.signal?.addEventListener('abort', cancel, {once:true});
                try {
                    check();
                    // Omitting the version avoids upgrading an existing old database.
                    request = host.indexedDB.open(name);
                    request.onupgradeneeded = event => {
                        missing = event.oldVersion === 0;
                        request.transaction.abort();
                    };
                    request.onblocked = () => finish(issue('PRESENCE_BLOCKED','Presence database is blocked: ' + name));
                    request.onerror = () => {
                        if (missing && request.error?.name === 'AbortError') {
                            try { check(); finish(null,{database:name,state:'verified-absent',reason:'database-not-present'}); }
                            catch (error) { finish(error); }
                        } else finish(request.error || issue('PRESENCE_READ_FAILED','Cannot inspect ' + name));
                    };
                    request.onsuccess = () => {
                        db = request.result;
                        if (settled) { db.close(); return; }
                        try {
                            check();
                            const names = Object.keys(layouts);
                            if (db.version !== version || db.objectStoreNames.length !== names.length ||
                                    names.some(table => !db.objectStoreNames.contains(table)))
                                throw issue('SCHEMA_UNSUPPORTED','Unknown presence layout: ' + name);
                            tx = db.transaction(names,'readonly');
                            db.onversionchange = () => finish(issue('SOURCE_CHANGED','Presence schema changed: ' + name));
                            tx.oncomplete = () => {
                                try { check(); finish(null,{database:name,state:value ? 'present' : 'verified-absent',reason:'known-layout-inspected'}); }
                                catch (error) { finish(error); }
                            };
                            tx.onabort = () => finish(tx.error || issue('PRESENCE_READ_FAILED','Presence transaction aborted: ' + name));
                            tx.onerror = () => {};
                            for (const table of names) {
                                const store = tx.objectStore(table), layout = layouts[table], indexes = layout.indexes || {};
                                if (store.keyPath !== layout.keyPath || store.autoIncrement || store.indexNames.length !== Object.keys(indexes).length)
                                    throw issue('SCHEMA_UNSUPPORTED','Unknown presence table: ' + name + '/' + table);
                                for (const [indexName,keyPath] of Object.entries(indexes)) {
                                    if (!store.indexNames.contains(indexName)) throw issue('SCHEMA_UNSUPPORTED','Missing presence index');
                                    const index = store.index(indexName);
                                    if (!index.unique || index.multiEntry || stringify(index.keyPath) !== stringify(keyPath))
                                        throw issue('SCHEMA_UNSUPPORTED','Unknown presence index');
                                }
                            }
                            read(tx, found => { check(); value = !!value || found; }, check, error => finish(error));
                        } catch (error) { finish(error); }
                    };
                } catch (error) { finish(error); }
            });
        }
        try {
            if (!Number.isSafeInteger(maxMs) || maxMs < 1 || maxMs > 600000)
                throw issue('REQUEST_INVALID','Presence duration must be 1 to 600000 milliseconds');
            if (typeof namespace !== 'string' || !namespace)
                throw issue('ENGINE_NOT_READY','Game namespace required for presence inspection');
            if (!host.indexedDB || !host.IDBKeyRange || !host.setTimeout || !host.clearTimeout)
                throw issue('ENGINE_UNSUPPORTED','Presence inspection requires IndexedDB, key ranges and timers');
            environment = stringify([host.StartConfig?.version,host.engineVersion]);
            const ranges = [];
            const timelineLayout = Object.fromEntries(timeline.map(table => [table,{
                keyPath:table === 'profiles' ? 'profileId' : table === 'branches' ? 'branchId' :
                    table === 'writers' ? 'writerId' : table === 'replayContexts' ? 'rootNodeId' : 'nodeId',
                ...(table === 'nodes' ? {indexes:{byBranchSeq:['branchId','seq']}} : {})
            }]));
            ranges.push(await database('AutoBackup2.Timeline',2,timelineLayout,(tx, mark, guard, fail) => {
                // Any row is retained as presence, including foreign or unbound orphan data.
                for (const table of timeline) {
                    const request = tx.objectStore(table).openKeyCursor();
                    request.onsuccess = () => { try { guard(); mark(request.result !== null); } catch (e) { fail(e); } };
                }
            }));
            ranges.push(await database('AutoBackup2.RuntimeLog',1,{
                events:{keyPath:'id',indexes:{'scope-time':['scope','createdAt','id']}},
                environments:{keyPath:'scope'}
            },(tx, mark, guard, fail) => {
                const events = tx.objectStore('events'), index = events.index('scope-time');
                const total = events.count(), indexed = index.count();
                const verifyIndex = () => {
                    if (total.readyState === 'done' && indexed.readyState === 'done' && total.result !== indexed.result)
                        fail(issue('INDEX_INCOMPLETE','Diagnostic records are missing from the scope index'));
                };
                total.onsuccess = indexed.onsuccess = verifyIndex;
                const event = index.openKeyCursor(
                    host.IDBKeyRange.bound([scope],[scope,[]]));
                event.onsuccess = () => { try { guard(); mark(event.result !== null); } catch (e) { fail(e); } };
                const env = tx.objectStore('environments').getKey(scope);
                env.onsuccess = () => { try { guard(); mark(env.result !== undefined); } catch (e) { fail(e); } };
            }));
            for (const name of ['AutoBackup2.RuntimeSettings','AutoBackup2.ActiveRuntimeSettings'])
                ranges.push(await database(name,1,{configurations:{keyPath:'scope'}},(tx, mark, guard, fail) => {
                    const request = tx.objectStore('configurations').getKey(scope);
                    request.onsuccess = () => { try { guard(); mark(request.result !== undefined); } catch (e) { fail(e); } };
                }));
            check();
            return ok({namespace,scope,state:ranges.some(row => row.state === 'present') ? 'present' : 'verified-absent',
                ranges,consistency:'per-database-readonly-transactions',inspectedAt:new Date().toISOString(),persistentDataWritten:false,sourceAuthenticated:false,
                timelineScope:'all-rows-conservative',logAndSettingsScope:'current-namespace-rewind'});
        } catch (error) {
            return failure(typeof error.code === 'string' && error.code ? error.code : 'PRESENCE_READ_FAILED','inspect-rewind-persistence',
                {reason:error.message,causeName:error.name || null,persistentDataWritten:false,state:'unknown'});
        }
    }
    return Object.freeze({inspect});
}
