function createFirstExportState(host, store) {
    const data = createDataTools(host.JSON), codec = createContinuityCodec(host), bytes = createByteTools(host);
    function issue(code, message) { const error = new Error(message); error.code = code; throw error; }
    function cancelled(signal) { if (signal?.aborted) issue('CANCELLED', 'First-export operation cancelled'); }
    function gameId() {
        const id = host.Config?.saves?.id;
        if (typeof id !== 'string' || !id.trim() || id.length > 128) issue('ENGINE_UNSUPPORTED', 'Game save namespace unavailable');
        return id;
    }
    function text(record) {
        const first = record.firstExport;
        return data.stringify({ formatVersion: 1, gameId: record.gameId, firstExport: {
            answer: first.answer, answeredAt: first.answeredAt, modVersion: first.modVersion, saveMechanism: first.saveMechanism
        } });
    }
    const hash = value => bytes.sha256(bytes.bytes(value));
    function fail(error, phase, committed) {
        const code = error.name === 'QuotaExceededError' ? 'QUOTA_EXCEEDED' : typeof error.code === 'string' ? error.code : 'FIRST_EXPORT_STORAGE_FAILED';
        return failure(code, phase, { reason: error.message, committed: !!committed });
    }
    async function validate(row, id) {
        const value = data.parsePlain(data.stringify(data.nativeData(row)), 32768);
        if (!value || Array.isArray(value) || Object.keys(value).length !== 4 ||
                Object.keys(value).some(key => !['gameId', 'schemaVersion', 'text', 'sha256'].includes(key)) ||
                value.schemaVersion !== 1 || value.gameId !== id || typeof value.text !== 'string' ||
                value.text.length > 16384 || typeof value.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(value.sha256))
            issue('SCHEMA_UNSUPPORTED', 'Invalid stored first-export record');
        if (await hash(value.text) !== value.sha256) issue('HASH_MISMATCH', 'First-export checksum mismatch');
        const record = codec.freeze(data.parsePlain(value.text, 16384));
        if (record.gameId !== id || text(record) !== value.text) issue('SCHEMA_UNSUPPORTED', 'Noncanonical first-export record');
        return { state: 'recorded', record: record, revision: value.sha256 };
    }
    async function read(options) {
        try {
            cancelled(options?.signal); const id = gameId(), row = await store.read(id, options?.signal);
            cancelled(options?.signal);
            if (row === undefined) return ok({ state: 'unrecorded', record: null, revision: null });
            const result = await validate(row, id); cancelled(options?.signal); return ok(result);
        } catch (error) { return fail(error, 'read-first-export', false); }
    }
    async function remember(record, options) {
        let committed = false;
        try {
            cancelled(options?.signal);
            // Freeze before the first await, including the caller's actual UI outcome and timestamp.
            const id = gameId(), frozen = codec.freeze(record), body = text(frozen), sha256 = await hash(body);
            cancelled(options?.signal);
            const result = await store.insert({ gameId: id, schemaVersion: 1, text: body, sha256: sha256 }, options?.signal);
            committed = result.created;
            const stored = await validate(result.row, id);
            // Verification after commit intentionally cannot be cancelled into a false "nothing saved" result.
            const verified = await validate(await store.read(id), id);
            if (verified.revision !== stored.revision) issue('WRITE_CONFLICT', 'First-export record changed before verification');
            const warnings = [];
            if (options?.signal?.aborted) warnings.push({ code: 'CANCEL_TOO_LATE', reason: 'Existing committed record verified' });
            return ok(Object.assign({ created: result.created }, verified), warnings);
        } catch (error) { return fail(error, 'record-first-export', committed); }
    }
    // Private clone participant: caller must supply the original protected target record.
    async function replace(record, expected, options) {
        let committed = false;
        try {
            cancelled(options?.signal);
            const id = gameId(), frozen = record === null ? null : codec.freeze(record),
                old = expected === null ? null : codec.freeze(expected);
            async function row(value) {
                if (value === null) return null;
                const body = text(value);
                return { gameId: id, schemaVersion: 1, text: body, sha256: await hash(body) };
            }
            const candidate = await row(frozen), baseline = await row(old);
            cancelled(options?.signal); options?.check?.();
            const current = await store.read(id, options?.signal);
            if (current !== undefined) await validate(current, id);
            const equal = (a, b) => a == null ? b == null : b != null && a.text === b.text && a.sha256 === b.sha256;
            if (!equal(current, candidate) && !equal(current, baseline))
                issue('WRITE_CONFLICT', 'First-export record differs from source and protected target');
            cancelled(options?.signal); options?.check?.();
            const result = await store.replace(id, candidate, baseline, options?.signal, options?.check);
            committed = result.committed === true;
            // A late cancellation cannot erase a completed metadata transaction.
            const actual = await store.read(id);
            if (actual !== undefined) await validate(actual, id);
            if (!equal(actual, candidate)) issue('WRITE_CONFLICT', 'First-export replacement readback differs');
            const warnings = options?.signal?.aborted ? [{ code: 'CANCEL_TOO_LATE', reason: 'Committed first-export state verified' }] : [];
            return ok({ committed, alreadyStored: !committed, continuityPublished: true,
                needsFirstExportInquiry: frozen === null, sourceRecordIncluded: frozen !== null,
                state: frozen === null ? 'unrecorded' : 'recorded', record: frozen,
                revision: candidate?.sha256 ?? null }, warnings);
        } catch (error) { return fail(error, 'replace-first-export', committed); }
    }
    return Object.freeze({ read: read, remember: remember, replace: replace });
}
