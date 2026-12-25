// @ts-check

/**
 * Construct a structured budget-exceeded error with human-readable actual vs. limit numbers.
 * @param {string} key
 * @param {number} actual
 * @param {number} limit
 * @param {string} [code]
 * @returns {Error & { code: string, key: string, actual: number, limit: number }}
 */
function budgetError(key, actual, limit, code = 'ZIP_BUDGET_EXCEEDED') {
    /** @param {number} n */
    const display = n =>
        /bytes/i.test(key)
            ? n + ' 字节 (' + (n / 1048576).toFixed(2) + ' MiB)'
            : n + (key === 'maxMs' ? ' 毫秒' : '');
    return Object.assign(
        Error(key + ' 实测 ' + display(actual) + '，超过上限 ' + display(limit) + '，超出 ' + display(actual - limit)),
        { code, key, actual, limit },
    );
}

/**
 * ZIP32 STORE writer and strict/partial ZIP reader (supporting STORE & DEFLATE on partial read).
 * @param {any} host
 * @param {Partial<{ maxEntries: number, maxArchiveBytes: number, maxEntryBytes: number, maxMs: number }>} [budget]
 */
function createZipStore(host, budget = {}) {
    const budgetsCfg = typeof AB2_CONSTANTS !== 'undefined' ? AB2_CONSTANTS.BUDGETS : null;
    const protocolCfg = typeof AB2_CONSTANTS !== 'undefined' ? AB2_CONSTANTS.STORAGE.protocol : null;

    const defaultEntries = budgetsCfg?.medium.maxEntries || 4096;
    const defaultArchiveBytes = budgetsCfg?.medium.maxArchiveBytes || 512 * 1024 * 1024;
    const defaultNameBytes = budgetsCfg?.limits.zipNameBytes || 1024;
    const ceilingMaxMs = budgetsCfg?.limits.maxMs || 600000;
    const ceilingEntryBytes = budgetsCfg?.limits.maxEntryBytes || 1073741824;
    const zipFormatVersion = protocolCfg?.zipFormatVersion || 'zip32-store-utf8-v1';

    const byteTools = createByteTools(host);
    const limits = Object.freeze({
        entries: budget.maxEntries || defaultEntries,
        totalBytes: budget.maxArchiveBytes || defaultArchiveBytes,
        nameBytes: defaultNameBytes,
    });

    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
        let value = n;
        for (let k = 0; k < 8; k++) {
            value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
        }
        table[n] = value >>> 0;
    }

    /**
     * @param {string} code
     * @param {string} message
     * @returns {never}
     */
    function issue(code, message) {
        const e = /** @type {Error & { code?: string }} */ (new Error(message));
        e.code = code;
        throw e;
    }

    /** @param {AbortSignal | undefined} signal */
    function cancelled(signal) {
        if (signal?.aborted) {
            issue('CANCELLED', 'ZIP creation cancelled');
        }
    }

    /** @param {string} path */
    function pathBytes(path) {
        if (
            typeof path !== 'string' ||
            !path ||
            /[\\:\x00-\x1f\x7f]/.test(path) ||
            path.startsWith('/') ||
            path.split('/').some(part => !part || part === '.' || part === '..')
        ) {
            issue('ZIP_PATH_INVALID', 'Unsafe ZIP entry path');
        }
        const name = byteTools.bytes(path);
        if (name.length > limits.nameBytes) {
            issue('ZIP_LIMIT', 'ZIP path too long');
        }
        return name;
    }

    /** @param {any} value */
    function independentBytes(value) {
        if (Object.prototype.toString.call(value) !== '[object Uint8Array]') {
            issue('ZIP_INPUT_INVALID', 'Independent Uint8Array required');
        }
        return new Uint8Array(value);
    }

    function task() {
        if (typeof host.setTimeout !== 'function') {
            issue('ENGINE_UNSUPPORTED', 'Event-loop yielding unavailable');
        }
        return new Promise(resolve => host.setTimeout(resolve, 0));
    }

    /**
     * @param {Array<{ path: string, bytes: Uint8Array }>} input
     * @param {{ signal?: AbortSignal, check?: () => void, onProgress?: (p: any) => void }} [options]
     */
    async function build(input, options) {
        const signal = options?.signal;
        const check = () => {
            cancelled(signal);
            options?.check?.();
        };
        check();
        if (!Array.isArray(input) || !input.length || input.length > limits.entries) {
            issue('ZIP_LIMIT', 'Invalid ZIP entry count');
        }
        /** @type {Array<{ path: string, name: Uint8Array, bytes: Uint8Array, crc?: number, offset?: number }>} */
        const entries = [];
        const seen = new Set();
        let total = 22;

        // Freeze every entry before the first await; caller mutations cannot change this request.
        for (const item of input) {
            const name = pathBytes(item.path);
            if (seen.has(item.path)) {
                issue('ZIP_PATH_INVALID', 'Duplicate ZIP path');
            }
            seen.add(item.path);
            if (Object.prototype.toString.call(item.bytes) !== '[object Uint8Array]') {
                issue('ZIP_INPUT_INVALID', 'ZIP bytes required');
            }
            total += 76 + name.length * 2 + item.bytes.length;
            if (total > limits.totalBytes) {
                throw budgetError('maxArchiveBytes', total, limits.totalBytes);
            }
            entries.push({ path: item.path, name, bytes: independentBytes(item.bytes) });
        }

        for (let n = 0; n < entries.length; n++) {
            const entry = entries[n];
            let crc = 0xffffffff;
            for (let start = 0; start < entry.bytes.length; start += 262144) {
                check();
                const end = Math.min(start + 262144, entry.bytes.length);
                for (let i = start; i < end; i++) {
                    crc = table[(crc ^ entry.bytes[i]) & 255] ^ (crc >>> 8);
                }
                await task();
            }
            entry.crc = (crc ^ 0xffffffff) >>> 0;
            options?.onProgress?.({
                phase: 'zip-checksums',
                completed: n + 1,
                total: entries.length,
                byteCount: entry.bytes.length,
            });
        }

        check();
        const output = new Uint8Array(total);
        const view = new DataView(output.buffer);
        let offset = 0;
        /** @param {number} at @param {number} v */
        const u16 = (at, v) => view.setUint16(at, v, true);
        /** @param {number} at @param {number} v */
        const u32 = (at, v) => view.setUint32(at, v, true);

        for (const entry of entries) {
            check();
            entry.offset = offset;
            u32(offset, 0x04034b50);
            u16(offset + 4, 20);
            u16(offset + 6, 0x800);
            u16(offset + 8, 0);
            u16(offset + 10, 0);
            u16(offset + 12, 33);
            u32(offset + 14, /** @type {number} */ (entry.crc));
            u32(offset + 18, entry.bytes.length);
            u32(offset + 22, entry.bytes.length);
            u16(offset + 26, entry.name.length);
            u16(offset + 28, 0);
            output.set(entry.name, offset + 30);
            offset += 30 + entry.name.length;
            for (let start = 0; start < entry.bytes.length; start += 1048576) {
                check();
                const end = Math.min(start + 1048576, entry.bytes.length);
                output.set(entry.bytes.subarray(start, end), offset);
                offset += end - start;
                await task();
            }
        }

        const centralOffset = offset;
        for (const entry of entries) {
            u32(offset, 0x02014b50);
            u16(offset + 4, 20);
            u16(offset + 6, 20);
            u16(offset + 8, 0x800);
            u16(offset + 10, 0);
            u16(offset + 12, 0);
            u16(offset + 14, 33);
            u32(offset + 16, /** @type {number} */ (entry.crc));
            u32(offset + 20, entry.bytes.length);
            u32(offset + 24, entry.bytes.length);
            u16(offset + 28, entry.name.length);
            u16(offset + 30, 0);
            u16(offset + 32, 0);
            u16(offset + 34, 0);
            u16(offset + 36, 0);
            u32(offset + 38, 0);
            u32(offset + 42, /** @type {number} */ (entry.offset));
            output.set(entry.name, offset + 46);
            offset += 46 + entry.name.length;
        }

        const centralSize = offset - centralOffset;
        u32(offset, 0x06054b50);
        u16(offset + 4, 0);
        u16(offset + 6, 0);
        u16(offset + 8, entries.length);
        u16(offset + 10, entries.length);
        u32(offset + 12, centralSize);
        u32(offset + 16, centralOffset);
        u16(offset + 20, 0);

        check();
        const sha256 = await byteTools.sha256(output);
        check();
        return {
            bytes: output,
            entryCount: entries.length,
            byteCount: output.length,
            sha256,
            formatVersion: zipFormatVersion,
        };
    }

    /**
     * Read strict STORE ZIP or partial STORE/DEFLATE ZIP. No extraction, execution, or persistence.
     * @param {Uint8Array} input
     * @param {Record<string, any>} inputBudget
     * @param {{ signal?: AbortSignal, check?: () => void }} [options]
     * @param {boolean} [partial]
     */
    async function decode(input, inputBudget, options, partial) {
        const d = Object.getOwnPropertyDescriptors(inputBudget || {});
        const keys = ['maxEntries', 'maxArchiveBytes', 'maxEntryBytes', 'maxMs'];
        const badBudget =
            Reflect.ownKeys(d).length !== 4 ||
            keys.some(k => {
                const desc = d[k];
                const cap =
                    k === 'maxEntries'
                        ? limits.entries
                        : k === 'maxMs'
                            ? ceilingMaxMs
                            : k === 'maxEntryBytes'
                                ? ceilingEntryBytes
                                : limits.totalBytes;
                return !desc || desc.get || desc.set || !Number.isSafeInteger(desc.value) || desc.value < 1 || desc.value > cap;
            });
        if (badBudget) {
            issue('ZIP_BUDGET_INVALID', 'Explicit finite ZIP read budgets required');
        }

        const b = Object.fromEntries(keys.map(k => [k, d[k].value]));
        const now = () => host.performance?.now?.() ?? Date.now();
        const started = now();
        const check = () => {
            cancelled(options?.signal);
            options?.check?.();
            if (now() - started > b.maxMs) {
                throw budgetError('maxMs', Math.ceil(now() - started), b.maxMs);
            }
        };

        check();
        if (Object.prototype.toString.call(input) !== '[object Uint8Array]' || input.length < 22) {
            issue('ZIP_FORMAT_INVALID', 'ZIP 头不完整');
        }
        if (input.length > b.maxArchiveBytes) {
            throw budgetError('maxArchiveBytes', input.length, b.maxArchiveBytes);
        }

        const bytes = new Uint8Array(input);
        const view = new DataView(bytes.buffer);
        const end = bytes.length - 22;
        /** @param {number} p */
        const u16 = p => {
            if (p < 0 || p + 2 > bytes.length) {
                issue('ZIP_FORMAT_INVALID', 'Truncated ZIP header');
            }
            return view.getUint16(p, true);
        };
        /** @param {number} p */
        const u32 = p => {
            if (p < 0 || p + 4 > bytes.length) {
                issue('ZIP_FORMAT_INVALID', 'Truncated ZIP header');
            }
            return view.getUint32(p, true);
        };

        if (
            u32(end) !== 0x06054b50 ||
            u16(end + 4) !== 0 ||
            u16(end + 6) !== 0 ||
            u16(end + 8) !== u16(end + 10) ||
            u16(end + 20) !== 0
        ) {
            issue('ZIP_FORMAT_INVALID', 'Only exact single-disk ZIP32 STORE supported');
        }

        const count = u16(end + 10);
        const central = u32(end + 16);
        const centralSize = u32(end + 12);
        if (count < 1 || count > b.maxEntries) {
            throw budgetError('maxEntries', count, b.maxEntries);
        }
        if (central + centralSize !== end) {
            issue('ZIP_FORMAT_INVALID', 'ZIP directory extent differs');
        }
        if (!host.TextDecoder || typeof host.setTimeout !== 'function') {
            issue('ENGINE_UNSUPPORTED', 'Strict UTF-8 decoding and task yielding required');
        }

        const decoder = new host.TextDecoder('utf-8', { fatal: true });
        /** @type {Array<{ path: string, bytes: Uint8Array, sha256: string }>} */
        const files = [];
        const seen = new Set();
        let offset = central;
        let localOffset = 0;

        /** @param {Uint8Array} body */
        async function crc(body) {
            let value = 0xffffffff;
            for (let start = 0; start < body.length; start += 262144) {
                check();
                const stop = Math.min(start + 262144, body.length);
                for (let i = start; i < stop; i++) {
                    value = table[(value ^ body[i]) & 255] ^ (value >>> 8);
                }
                await task();
            }
            check();
            return (value ^ 0xffffffff) >>> 0;
        }

        if (partial) {
            /** @type {any[]} */
            const rows = [];
            const duplicates = new Set();
            /** @type {any[]} */
            const problems = [];
            const names = new host.TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
            let consumed = 0;

            for (let index = 0; index < count; index++) {
                check();
                if (offset + 46 > end || u32(offset) !== 0x02014b50 || u16(offset + 34) !== 0) {
                    issue('ZIP_FORMAT_INVALID', 'Invalid directory entry');
                }
                const name = u16(offset + 28);
                const extra = u16(offset + 30);
                const comment = u16(offset + 32);
                const next = offset + 46 + name + extra + comment;
                if (next > end) {
                    issue('ZIP_FORMAT_INVALID', 'Invalid directory extent');
                }
                const raw = bytes.subarray(offset + 46, offset + 46 + name);
                const flags = u16(offset + 8);
                let path;
                let directory;
                try {
                    if (!name || name > limits.nameBytes || (!(flags & 2048) && raw.some(c => c >= 128))) {
                        throw Error();
                    }
                    path = names.decode(raw);
                    directory = path.endsWith('/');
                    pathBytes(directory ? path.slice(0, -1) : path);
                } catch (_) {
                    problems.push({ index, code: 'ZIP_PATH_INVALID' });
                    rows.push({ invalid: true, local: u32(offset + 42) });
                    offset = next;
                    continue;
                }
                if (seen.has(path)) {
                    duplicates.add(path);
                }
                seen.add(path);
                rows.push({
                    path,
                    directory,
                    raw,
                    flags,
                    method: u16(offset + 10),
                    packed: u32(offset + 20),
                    size: u32(offset + 24),
                    expected: u32(offset + 16),
                    local: u32(offset + 42),
                });
                offset = next;
            }

            if (offset !== end) {
                issue('ZIP_FORMAT_INVALID', 'Directory size mismatch');
            }
            rows.sort((a, c) => a.local - c.local);

            for (const [i, row] of rows.entries()) {
                check();
                if (row.invalid) continue;
                const { path, directory, raw, flags, method, packed, size, expected, local } = row;
                const stop = rows[i + 1]?.local ?? central;
                /** @param {string} code */
                const reject = code => problems.push({ path, code });
                if (duplicates.has(path)) {
                    reject('ZIP_DUPLICATE');
                    continue;
                }
                if (
                    local + 30 > stop ||
                    stop > central ||
                    u32(local) !== 0x04034b50 ||
                    u16(local + 6) !== flags ||
                    u16(local + 8) !== method ||
                    u16(local + 26) !== raw.length ||
                    !raw.every((/** @type {number} */ v, /** @type {number} */ n) => bytes[local + 30 + n] === v)
                ) {
                    reject('ZIP_FORMAT_INVALID');
                    continue;
                }
                const start = local + 30 + raw.length + u16(local + 28);
                if (
                    start + packed > stop ||
                    u32(local + 14) !== expected ||
                    u32(local + 18) !== packed ||
                    u32(local + 22) !== size
                ) {
                    reject('ZIP_FORMAT_INVALID');
                    continue;
                }
                if (![0, 8].includes(method) || (flags & ~(method === 8 ? 2054 : 2048))) {
                    reject('ZIP_UNSUPPORTED');
                    continue;
                }
                if (size > b.maxEntryBytes || size > b.maxArchiveBytes - consumed) {
                    const e =
                        size > b.maxEntryBytes
                            ? budgetError('maxEntryBytes', size, b.maxEntryBytes)
                            : budgetError('maxArchiveBytes', consumed + size, b.maxArchiveBytes);
                    problems.push({ path, ...e, message: e.message });
                    continue;
                }
                // JML and IndexedDB consume the entire backing buffer, including out-of-view bytes.
                const inputBody = bytes.slice(start, start + packed);
                let body = inputBody;
                if (method === 8) {
                    if (!host.Blob || !host.DecompressionStream) {
                        reject('ENGINE_UNSUPPORTED');
                        continue;
                    }
                    let stream;
                    try {
                        stream = new host.Blob([inputBody])
                            .stream()
                            .pipeThrough(new host.DecompressionStream('deflate-raw'))
                            .getReader();
                    } catch (_) {
                        reject('ENGINE_UNSUPPORTED');
                        continue;
                    }
                    /** @type {Uint8Array[]} */
                    const chunks = [];
                    let length = 0;
                    let broken = false;
                    try {
                        for (;;) {
                            check();
                            let part;
                            try {
                                part = await stream.read();
                            } catch (_) {
                                broken = true;
                                break;
                            }
                            if (part.done) break;
                            length += part.value.length;
                            consumed += part.value.length;
                            if (consumed > b.maxArchiveBytes) {
                                throw budgetError('maxArchiveBytes', consumed, b.maxArchiveBytes);
                            }
                            if (length > b.maxEntryBytes || length > size) {
                                broken = true;
                                break;
                            }
                            chunks.push(part.value);
                        }
                    } finally {
                        await stream.cancel().catch(() => {});
                        check();
                    }
                    if (broken || length !== size) {
                        reject(length > b.maxEntryBytes ? 'ZIP_BUDGET_EXCEEDED' : 'ZIP_FORMAT_INVALID');
                        continue;
                    }
                    body = new Uint8Array(size);
                    let at = 0;
                    for (const chunk of chunks) {
                        body.set(chunk, at);
                        at += chunk.length;
                    }
                } else {
                    if (packed !== size) {
                        reject('ZIP_FORMAT_INVALID');
                        continue;
                    }
                    consumed += size;
                }
                if ((await crc(body)) !== expected) {
                    reject('HASH_MISMATCH');
                    continue;
                }
                if (directory) {
                    if (size) {
                        reject('ZIP_FORMAT_INVALID');
                    }
                    continue;
                }
                files.push({ path, bytes: body, sha256: await byteTools.sha256(body) });
            }

            const sha256 = await byteTools.sha256(bytes);
            check();
            return {
                files,
                problems,
                sha256,
                entryCount: count,
                expandedBytes: consumed,
                sourceAuthenticated: false,
                persistentDataWritten: false,
            };
        }

        for (let index = 0; index < count; index++) {
            check();
            if (
                offset + 46 > end ||
                u32(offset) !== 0x02014b50 ||
                u16(offset + 4) !== 20 ||
                u16(offset + 6) !== 20 ||
                u16(offset + 8) !== 0x800 ||
                u16(offset + 10) !== 0 ||
                u16(offset + 30) !== 0 ||
                u16(offset + 32) !== 0 ||
                u16(offset + 34) !== 0 ||
                u16(offset + 36) !== 0 ||
                u32(offset + 38) !== 0
            ) {
                issue('ZIP_FORMAT_INVALID', 'Unsupported ZIP entry flags/layout');
            }
            const size = u32(offset + 24);
            const nameLength = u16(offset + 28);
            const local = u32(offset + 42);
            const expectedCrc = u32(offset + 16);
            if (size > b.maxEntryBytes) {
                throw budgetError('maxEntryBytes', size, b.maxEntryBytes);
            }
            if (
                size !== u32(offset + 20) ||
                nameLength < 1 ||
                nameLength > limits.nameBytes ||
                offset + 46 + nameLength > end ||
                local !== localOffset ||
                local + 30 > central
            ) {
                issue('ZIP_FORMAT_INVALID', 'ZIP entry size/path/offset differs');
            }
            let path;
            try {
                path = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
            } catch (_) {
                issue('ZIP_FORMAT_INVALID', 'ZIP path is not strict UTF-8');
            }
            pathBytes(path);
            if (seen.has(path)) {
                issue('ZIP_FORMAT_INVALID', 'Duplicate ZIP path');
            }
            seen.add(path);
            if (
                u32(local) !== 0x04034b50 ||
                u16(local + 4) !== 20 ||
                u16(local + 6) !== 0x800 ||
                u16(local + 8) !== 0 ||
                u32(local + 14) !== expectedCrc ||
                u32(local + 18) !== size ||
                u32(local + 22) !== size ||
                u16(local + 26) !== nameLength ||
                u16(local + 28) !== 0 ||
                u16(local + 10) !== u16(offset + 12) ||
                u16(local + 12) !== u16(offset + 14)
            ) {
                issue('ZIP_FORMAT_INVALID', 'ZIP local/central headers differ');
            }
            const start = local + 30 + nameLength;
            const finish = start + size;
            if (
                finish > central ||
                !bytes.subarray(local + 30, start).every((v, i) => v === bytes[offset + 46 + i])
            ) {
                issue('ZIP_FORMAT_INVALID', 'ZIP entry boundaries differ');
            }
            const body = bytes.subarray(start, finish);
            if ((await crc(body)) !== expectedCrc) {
                issue('HASH_MISMATCH', 'ZIP CRC mismatch');
            }
            const sha256 = await byteTools.sha256(body);
            check();
            files.push({ path, bytes: body, sha256 });
            localOffset = finish;
            offset += 46 + nameLength;
        }

        if (offset !== end || localOffset !== central) {
            issue('ZIP_FORMAT_INVALID', 'Unexpected ZIP directory extent');
        }
        const sha256 = await byteTools.sha256(bytes);
        check();
        return {
            files,
            sha256,
            byteCount: bytes.length,
            entryCount: count,
            formatVersion: zipFormatVersion,
            sourceAuthenticated: false,
            persistentDataWritten: false,
        };
    }

    return Object.freeze({
        build,
        /**
         * @param {Uint8Array} input
         * @param {Record<string, any>} b
         * @param {{ signal?: AbortSignal, check?: () => void }} [o]
         */
        read: (input, b, o) => decode(input, b, o, false),
        /**
         * @param {Uint8Array} input
         * @param {Record<string, any>} b
         * @param {{ signal?: AbortSignal, check?: () => void }} [o]
         */
        readPartial: (input, b, o) => decode(input, b, o, true),
        pathBytes,
        limits,
    });
}
