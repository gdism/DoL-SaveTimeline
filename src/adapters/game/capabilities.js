// @ts-check

/**
 * Capability probe adapter for SugarCube / DoL save host interfaces.
 * @param {any} host
 */
function createGameAdapter(host) {
    function probe() {
        const state = host.State;
        /** @type {string[]} */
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
            missing,
            gameVersion: (host.StartConfig && host.StartConfig.version) || null,
            engineVersion: host.engineVersion || null,
            format: 'dol-native-save-v1',
            backend: idb && idb.active ? 'idb' : slots && typeof slots.get === 'function' ? 'legacy' : 'none',
            ready: Boolean(state && Array.isArray(state.history) && state.history.length > 0),
        });
    }

    return Object.freeze({
        probe,
        createSaveCodec() {
            return createNativeSaveCodec(host);
        },
        /** @param {any} options */
        createSlotReader(options) {
            return createSlotReader(host, options?.passiveLegacy === true, options?.readPair, options?.readKeys);
        },
    });
}
