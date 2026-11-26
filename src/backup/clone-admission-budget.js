// An explicit revision changes one known resource budget, never source, policy or progress.
function copyCloneAdmissionBudgetPatch(host, input) {
    const data = createDataTools(host.JSON), patch = data.nativeData(input);
    const specs = {
        zipBudget: { maxEntries: 4096, maxArchiveBytes: 134217728, maxEntryBytes: 134217728, maxMs: 600000 },
        runtimeLogBudget: { maxEntries: 20000, maxBytes: 16777216 },
        loadedSaveBudget: { maxEntries: 4096, maxBytes: 1073741824, maxMs: 300000 },
        loadedArchiveBudget: { maxDepth: 32, maxBytes: 1073741824, maxMs: 600000 },
        workingSlotBudget: { maxEntries: 4096, maxBytes: 134217728, maxMs: 300000 },
        storageBudget: { maxBytes: 536870912, maxMs: 600000 }
    };
    const bad = () => { throw Object.assign(Error('One complete known admission budget with bounded integer values required'), { code: 'REQUEST_INVALID' }); };
    if (!patch || Array.isArray(patch) || Object.keys(patch).length !== 1) bad();
    const name = Object.keys(patch)[0], spec = specs[name], b = patch[name];
    if (!Object.hasOwn(specs, name) || !b || Array.isArray(b) || typeof b !== 'object' ||
            Object.keys(b).length !== Object.keys(spec).length || Object.keys(b).some(k => !Object.hasOwn(spec, k))) bad();
    for (const [key, max] of Object.entries(spec)) if (!Number.isSafeInteger(b[key]) || b[key] < 1 || b[key] > max) bad();
    return { component: name, budget: b };
}
