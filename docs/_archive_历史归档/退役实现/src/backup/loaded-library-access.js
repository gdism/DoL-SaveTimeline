// These databases are shared across game namespaces, so their dependency lock is too.
function withLoadedLibraryAccess(host, mode, signal, check, action, required = false) {
    const issue = (code, message) => {throw Object.assign(Error(message), {code});};
    const guard = () => {if (signal?.aborted) issue('CANCELLED', 'Loaded library access cancelled');check?.();};
    guard();
    if (typeof host.navigator?.locks?.request !== 'function') {
        if (required) issue('COORDINATION_UNAVAILABLE', 'Loaded library dependency lock required');
        return action(); // Existing non-removal operations remain usable without Web Locks.
    }
    return host.navigator.locks.request('AutoBackup2.LoadedLibrary.dependencies', {mode,ifAvailable:true}, lock => {
        guard();if (!lock) issue('OPERATION_BUSY', 'Loaded library dependency update in progress');return action();
    });
}

async function verifyLoadedSlotOrigins(host, rows, signal, check) {
    const origins = new Map();
    for (const row of rows) if (row.origin) {
        const old = origins.get(row.origin.loadedSaveId);
        if (old && old !== row.origin.recordSha256) throw Object.assign(Error('Conflicting slot origins'), {code:'IMPORT_CONFLICT'});
        origins.set(row.origin.loadedSaveId, row.origin.recordSha256);
    }
    if (!origins.size) return;
    // Caller holds the shared lock until the slot transaction completes.
    const store = createLoadedSaveStore(host);
    for (const [id, expected] of origins) {
        check?.();const actual = await store.readOrigin(id, signal, check);check?.();
        if (!actual?.archivePresent || actual.entry?.recordSha256 !== expected) throw Object.assign(Error('Editable slot origin changed before commit'), {code:'TARGET_CHANGED'});
    }
}
