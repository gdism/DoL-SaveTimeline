function createGameAdapter(host) {
    function probe() {
        const state = host.State;
        const missing = [];
        if (!state || typeof state.marshalForSave !== 'function') missing.push('State.marshalForSave');
        if (!state || typeof state.deltaEncode !== 'function') missing.push('State.deltaEncode');
        if (!state || typeof state.deltaDecode !== 'function') missing.push('State.deltaDecode');
        if (!host.Config || !host.Config.saves || !host.Story) missing.push('save identity');
        if (!host.LZString || typeof host.LZString.compressToBase64 !== 'function') missing.push('LZString');
        const idb = host.idb;
        const slots = host.Save && host.Save.slots;
        return ok({
            compatible: missing.length === 0,
            missing: missing,
            gameVersion: host.StartConfig && host.StartConfig.version || null,
            engineVersion: host.engineVersion || null,
            format: 'dol-native-save-v1',
            backend: idb && idb.active ? 'idb' : slots && typeof slots.get === 'function' ? 'legacy' : 'none',
            ready: !!(state && Array.isArray(state.history) && state.history.length > 0)
        });
    }
    return Object.freeze({
        probe: probe,
        createSaveCodec: function () { return createNativeSaveCodec(host); },
        createSlotReader: function (options) { return createSlotReader(host,options?.passiveLegacy===true,options?.readPair,options?.readKeys); }
    });
}
