// An explicit revision changes one known resource budget, never source, policy or progress.
function cloneAdmissionBudgetLimits() {
    const chain = {
        snapshot: { maxRecords: 1000000, maxTableEncodedBytes: 1073741824, maxMs: 600000 },
        frontier: { maxQueues: 100000, maxPendingNodes: 1000000, maxMs: 600000 },
        audit: { maxReads: 1000000, maxPayloadBytes: 1073741824, maxMs: 600000 },
        compression: { maxExpandedBytes: 1073741824, maxCompressedBytes: 1073741824, maxMs: 600000 },
        envelope: { maxChars: 1073741824, maxMs: 600000 }
    };
    return {
        attachmentBudgets: { ...chain, binding: { maxNormalChars: 8388608, maxChainChars: 1073741824, maxMs: 600000 } },
        liveTimelineBudgets: chain,
        zipBudget: { maxEntries: 4096, maxArchiveBytes: 134217728, maxEntryBytes: 134217728, maxMs: 600000 },
        runtimeLogBudget: { maxEntries: 20000, maxBytes: 16777216 },
        loadedSaveBudget: { maxEntries: 4096, maxBytes: 1073741824, maxMs: 300000 },
        loadedArchiveBudget: { maxDepth: 32, maxBytes: 1073741824, maxMs: 600000 },
        workingSlotBudget: { maxEntries: 4096, maxBytes: 134217728, maxMs: 300000 },
        storageBudget: { maxBytes: 536870912, maxMs: 600000 }
    };
}
function copyCloneAdmissionBudgetPatch(host, input) {
    const data = createDataTools(host.JSON), patch = data.nativeData(input), specs = cloneAdmissionBudgetLimits();
    const bad = () => { throw Object.assign(Error('One complete known admission budget with bounded integer values required'), { code: 'REQUEST_INVALID' }); };
    if (!patch || Array.isArray(patch) || Object.keys(patch).length !== 1) bad();
    const name = Object.keys(patch)[0], spec = specs[name], b = patch[name];
    function validate(value, limits) {
        if (!value || Array.isArray(value) || typeof value !== 'object' ||
                Object.keys(value).length !== Object.keys(limits).length || Object.keys(value).some(k => !Object.hasOwn(limits, k))) bad();
        for (const [key, max] of Object.entries(limits)) {
            if (typeof max === 'object') validate(value[key], max);
            else if (!Number.isSafeInteger(value[key]) || value[key] < 1 || value[key] > max) bad();
        }
    }
    if (!Object.hasOwn(specs, name)) bad();
    validate(b, spec);
    return { component: name, budget: b };
}
