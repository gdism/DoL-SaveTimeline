// One explicit manual action; no startup work and no inferred timeline identity.
function createManualCurrentBackup(host, current, services, ordinary=current) {
    const bytes = createByteTools(host);
    let job = null, busy = false, disposed = false, controller = null;
    const unavailable = () => failure('MODULE_DISPOSED', 'manual-current');
    function rejected() {
        if (disposed) return unavailable();
        if (busy) return failure('MANUAL_BACKUP_BUSY', 'manual-current');
        return null;
    }
    function status() {
        return disposed ? unavailable() : ok({ busy: busy, pending: !!job,
            requestId: job?.requestId || null, capturedAt: job?.capturedAt || null,
            phase: job?.phase || 'idle' });
    }
    async function execute(options) {
        const target = job;
        const forward = () => controller?.abort();
        try {
            controller = new host.AbortController();
            options?.signal?.addEventListener('abort', forward, { once: true });
            if (options?.signal?.aborted) forward();
            const signal = controller.signal;
            if (signal.aborted) return failure('CANCELLED', 'manual-current', { requestId: target.requestId });
            target.phase = 'hashing';
            if (!target.sha256) target.sha256 = await bytes.sha256(bytes.bytes(target.text));
            if (signal.aborted || disposed) return failure(disposed ? 'MODULE_DISPOSED' : 'CANCELLED', 'manual-current', { requestId: target.requestId });
            target.phase = 'saving';
            const result = await services.save({ requestId: target.requestId, text: target.text,
                profileRef: null, sourceBackend: 'current', captureRevision: target.sha256, capturedAt: target.capturedAt }, { signal: signal });
            // The repository distinguishes an aborted write from a verified commit.
            // Do not turn a commit into "nothing saved" just because the page closed.
            if (result.ok) {
                job = null;
                return {...result,warnings:[...(result.warnings||[]),...target.warnings]};
            }
            return Object.assign({}, result, { details: Object.assign({}, result.details, { requestId: target.requestId }) });
        } catch (error) {
            return failure(error.code || 'MANUAL_BACKUP_FAILED', 'manual-current', { reason: error.message, requestId: target.requestId });
        } finally {
            options?.signal?.removeEventListener('abort', forward);
            controller = null; busy = false;
            if (job) job.phase = 'retry-required';
            if (disposed) job = null;
        }
    }
    function save(policy, options) {
        const error = rejected(); if (error) return Promise.resolve(error);
        if (job) return Promise.resolve(failure('MANUAL_RETRY_REQUIRED', 'manual-current', { requestId: job.requestId }));
        if (!host.AbortController || !host.crypto?.randomUUID) return Promise.resolve(failure('ENGINE_UNSUPPORTED', 'manual-current'));
        busy = true;
        try {
            // Capture before the first await; subsequent game steps cannot alter this body.
            const capturedAt = new Date().toISOString();
            // Explicit tokens remain bound to the original inspection API.
            const capture=policy?.token===undefined?ordinary:current;
            const captured = capture.capture(policy, options);
            if (!captured.ok) { busy = false; return Promise.resolve(captured); }
            job = { requestId: host.crypto.randomUUID(), text: captured.value.text, warnings:captured.warnings||[],
                capturedAt: capturedAt, phase: 'captured', sha256: null };
            return execute(options);
        } catch (error) {
            busy = false;
            return Promise.resolve(failure('MANUAL_BACKUP_FAILED', 'manual-current', { reason: error.message }));
        }
    }
    function retry(options) {
        const error = rejected(); if (error) return Promise.resolve(error);
        if (!job) return Promise.resolve(failure('MANUAL_NOT_PENDING', 'manual-current'));
        busy = true; return execute(options);
    }
    function abandon() {
        const error = rejected(); if (error) return error;
        const requestId = job?.requestId || null; job = null;
        return ok({ requestId: requestId, storedDataRemoved: false });
    }
    return Object.freeze({ save: save, retry: retry, abandon: abandon, status: status,
        dispose: function () { disposed = true; controller?.abort(); if (!busy) job = null; } });
}
