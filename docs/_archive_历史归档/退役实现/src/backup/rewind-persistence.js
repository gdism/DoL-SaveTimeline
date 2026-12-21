// Verify ownership and wire bindings without applying or replaying foreign saves.
async function foreignTimelineOnly(host, rows, namespace, guard) {
    if (!rows.profiles.size || !rows.branches.size || !rows.writers.size) return false;
    const schema = createTimelineSchemas(host);
    const { profiles, branches, writers, nodes, jobs, payloads, replayContexts } = rows;
    const linked = new Set(), bytes = createByteTools(host);
    async function validWire(row) {
        if (typeof row?.wire !== 'string' || !row.wire) return false;
        const encoded=bytes.bytes(row.wire);
        return encoded.length===row.payloadBytes && await bytes.sha256(encoded)===row.payloadSha256;
    }
    try {
        for (const [kind,table] of [['profile',profiles],['branch',branches],['writer',writers],['node',nodes],['job',jobs]]) {
            for (const row of table.values()) {
                guard();
                await schema.check(kind,row);
                if (row.source?.namespace === namespace) return false;
            }
        }
        for (const b of branches.values()) {
            schema.context(profiles.get(b.profileId), b, writers.get(b.writerId), true);
            linked.add(b.profileId);
            if (b.parentBranchId && branches.get(b.parentBranchId)?.profileId !== b.profileId) return false;
            for (const id of [b.headNodeId,b.pendingNodeId,b.forkNodeId])
                if (id && nodes.get(id)?.profileId !== b.profileId) return false;
        }
        if (linked.size !== profiles.size || jobs.size !== nodes.size || payloads.size !== nodes.size) return false;
        for (const w of writers.values()) schema.context(profiles.get(w.profileId),branches.get(w.branchId),w,false);
        for (const n of nodes.values()) {
            guard();
            const b = branches.get(n.branchId);
            schema.bindNode(n,jobs.get(n.nodeId),profiles.get(n.profileId),b,writers.get(n.writerId));
            const payload=payloads.get(n.nodeId);
            if (payload?.nodeId!==n.nodeId || Object.keys(payload).length!==4 ||
                payload.payloadSha256!==n.payloadSha256 || payload.payloadBytes!==n.payloadBytes ||
                nodes.get(n.anchorNodeId)?.profileId !== n.profileId || !await validWire(payload)) return false;
            if (n.parentNodeId) schema.parent(n,nodes.get(n.parentNodeId),b);
        }
        for (const meta of replayContexts.values()) {
            guard();
            const { recordSha256,wire,...body } = meta, n = nodes.get(meta.rootNodeId);
            if (!n || n.kind!=='anchor' || n.parentNodeId && !(n.seq===1 && n.capture.origin==='native-navigation-anchor') ||
                meta.capturedAt!==n.capturedAt || meta.schemaVersion !== 1 || meta.profileId !== n.profileId ||
                meta.branchId !== n.branchId || meta.writerId !== n.writerId || !schema.sameSource(meta.source,n.source) ||
                meta.rootRecordSha256 !== n.recordSha256 || meta.rootResultSha256 !== n.resultSha256 ||
                await schema.hash(body) !== recordSha256 || !await validWire(meta)) return false;
            schema.source(meta.source);
            const replay=createReplayContextCodec(host), root=payloads.get(n.nodeId).wire;
            if (meta.format!==replay.format || await schema.hash(root)!==n.resultSha256) return false;
            const decoded=replay.decode(wire,root);
            if (!decoded.ok || ['namespace','gameVersion','engineVersion'].some(k=>decoded.value.environment[k]!==n.source[k])) return false;
        }
        return true;
    } catch (_) { guard(); return false; }
}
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
            const rows = Object.fromEntries(timeline.map(t=>[t,new Map()]));
            let uncertain=false, count=0, chars=0;
            const timelineRange=await database('AutoBackup2.Timeline',2,timelineLayout,(tx,mark,guard,fail)=>{
                for (const table of timeline) {
                    const store=tx.objectStore(table);
                    const request=store.openCursor();
                    request.onsuccess=()=>{
                        try {
                            guard();
                            const cursor=request.result;
                            if (!cursor || uncertain) return;
                            mark(true);
                            if (++count>100000) { uncertain=true; return; }
                            const row=cursor.value;
                            if (row.source?.namespace===namespace || (chars+=stringify(row).length)>32*1024*1024) {
                                uncertain=true; return;
                            }
                            rows[table].set(cursor.primaryKey,row);
                            cursor.continue();
                        } catch(e){ fail(e); }
                    };
                }
            });
            const foreign = timelineRange.state==='present' && !uncertain &&
                await foreignTimelineOnly(host,rows,namespace,check);
            check();
            if (foreign) {
                timelineRange.state='verified-absent';
                timelineRange.reason='only-foreign-namespaces';
            }
            ranges.push(timelineRange);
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
                timelineScope:foreign?'verified-foreign-excluded':'all-rows-conservative',logAndSettingsScope:'current-namespace-rewind'});
        } catch (error) {
            return failure(typeof error.code === 'string' && error.code ? error.code : 'PRESENCE_READ_FAILED','inspect-rewind-persistence',
                {reason:error.message,causeName:error.name || null,persistentDataWritten:false,state:'unknown'});
        }
    }
    return Object.freeze({inspect});
}
