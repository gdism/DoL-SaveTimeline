// A synchronous capture section, not a global patch of SugarCube's frozen Engine/State.
function createCurrentCapture(host, codec, ordinaryFile=false) {
    const known=createKnownGameMethods(host,true), data = createDataTools(host.JSON, known), maxSignatureChars = 32 * 1024 * 1024;
    const owned=ordinaryFile&&typeof ordinaryTokenCodecs!=='undefined'?ordinaryTokenCodecs.get(codec):null;
    const tokenCodec=owned?.host===host?owned:null;
    let selected = null, busy = false, disposed = false;
    function error(code, reason) { const e = new Error(reason); e.code = code; throw e; }
    function ready() {
        if (disposed) error('MODULE_DISPOSED', 'Backup module disposed');
        if (busy) error('CAPTURE_BUSY', 'A synchronous capture is already running');
        if (typeof host.Engine?.isIdle !== 'function') error('ENGINE_UNSUPPORTED', 'Engine idle inspection unavailable');
        if (!host.Engine.isIdle()) error('ENGINE_BUSY', 'Wait until the passage has finished');
        if (!host.crypto?.randomUUID) error('ENGINE_UNSUPPORTED', 'Selection token unavailable');
        if (!host.State?.history?.length) error('ENGINE_NOT_READY', 'No native history');
        if (typeof host.State.marshalForSave !== 'function' || !host.Config?.saves || !host.Story) error('ENGINE_UNSUPPORTED', 'Native save adapter unavailable');
        if (host.State.variables?.ironmanmode || host.State.variables?.replayScene ||
                host.Story.get?.(host.State.passage)?.tags?.includes('nosave')) error('CAPTURE_RESTRICTED', 'Current passage or game mode does not allow this capture');
    }
    function fingerprint() {
        if(tokenCodec)return tokenCodec.signature();
        const state = host.State;
        const input = { id: host.Config.saves.id, domId: host.Story.domId,
            version: host.Config.saves.version, history: state.history, variables: state.variables,
            index: state.activeIndex, expired: state.expired || [], qc: state.qc,
            seed: state.prng?.seed, pull: state.prng?.pull };
        const text=ordinaryFile?data.stringify(projectOrdinarySave(host,known,input).fingerprint):data.signature(input);
        if (text.length > maxSignatureChars) error('CAPTURE_LIMIT', 'Current source signature exceeds 32 Mi characters');
        return text;
    }
    function bound(signature) {
        return { signature: signature, state: host.State, engine: host.Engine, saves: host.Config.saves,
            history: host.State.history, variables: host.State.variables,
            allowed: host.Config.saves.isAllowed, marshal: host.State.marshalForSave };
    }
    function sameSource(record) {
        return record.state === host.State && record.engine === host.Engine && record.saves === host.Config.saves &&
            record.history === host.State.history && record.variables === host.State.variables &&
            record.allowed === host.Config.saves.isAllowed && record.marshal === host.State.marshalForSave;
    }
    function matches(record) {
        return sameSource(record) && (record.signature === null || record.signature === fingerprint());
    }
    function fail(e, phase) { return failure(e.code || 'CAPTURE_FAILED', phase, { reason: e.message, path: e.path || null }); }
    // A listing is never a capture token. Bind the actual source only on Prepare.
    function observe() {
        try {
            ready();
            return ok({ historyCount: host.State.history.length, activeIndex: host.State.activeIndex });
        } catch (e) { return fail(e, 'observe-current'); }
    }
    function inspect() {
        try {
            ready();
            const source = bound(fingerprint()), token = host.crypto.randomUUID();
            selected = Object.assign(source, { token: token });
            return ok({ token: token, historyCount: host.State.history.length, activeIndex: host.State.activeIndex,
                identity: host.Config.saves.id, protection: host.document?.addEventListener ? 'synchronous-input-guard' : 'synchronous-only' });
        } catch (e) { selected = null; return fail(e, 'inspect-current'); }
    }
    function capture(policy, options) {
        const listeners = [], signal = options?.signal;
        const block = event => { event.preventDefault(); event.stopImmediatePropagation(); };
        let acquired = false;
        try {
            ready();
            if (!policy || policy.historyDepth !== 'all') error('CAPTURE_POLICY_REQUIRED', 'Explicit historyDepth: all required');
            if (signal?.aborted) error('CANCELLED', 'Capture cancelled before entry');
            // An unselected ordinary capture has no earlier body to compare. The codec
            // brackets native marshal with full signatures. Bind object identities here.
            const token=policy.token,selectedCodec=token===undefined?null:tokenCodec;
            const source = token === undefined ? bound(ordinaryFile?null:fingerprint()) : selected;
            if (!source || token !== undefined && source.token !== token ||
                !(selectedCodec?sameSource(source):matches(source))) error('SOURCE_CHANGED', 'Refresh and reselect current progress');
            selected = null; busy = true; acquired = true;
            if (host.document?.addEventListener) for (const type of ['click', 'dblclick', 'keydown', 'pointerdown', 'mousedown', 'touchstart', 'submit']) {
                host.document.addEventListener(type, block, { capture: true, passive: false }); listeners.push(type);
            }
            // No await, timer, network, storage or consumer progress callback in this section.
            const result = selectedCodec
                ? selectedCodec.capture(source.signature,()=>host.Engine.isIdle()&&sameSource(source))
                : codec.captureCurrent({ historyDepth: 'all',ordinaryFile });
            if (disposed) error('MODULE_DISPOSED', 'Module disposed during capture');
            if (signal?.aborted) error('CANCELLED', 'Capture cancelled before publication');
            // A selected native codec already checked idle and content together.
            const unchanged=selectedCodec?sameSource(source):host.Engine.isIdle()&&matches(source);
            if (!unchanged) error('SOURCE_CHANGED', 'Current source changed during capture');
            return result;
        } catch (e) { return fail(e, 'capture-current'); }
        finally {
            for (const type of listeners) host.document.removeEventListener(type, block, true);
            if (acquired) busy = false;
        }
    }
    return Object.freeze({ observe, inspect: inspect, capture: capture, dispose: function () { disposed = true; selected = null; } });
}
