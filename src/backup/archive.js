// @ts-check
// Read scalar delta patches only. Never revive game objects during inspection.

/**
 * Extract lightweight display metadata from save state/details without executing any revivers.
 * @param {Record<string, any>} [state]
 * @param {Record<string, any>} [details]
 * @param {boolean} [markers]
 */
function saveSummary(state = {}, details = {}, markers = false) {
    const frames = state.history || state.delta || [];
    const end = state.index || 0;

    /** @param {any} x */
    const scalar = x => (typeof x === 'string' || Number.isFinite(x) ? String(x).slice(0, 180) : '');

    /** @param {string} key */
    function field(key) {
        for (let i = end; i >= 0; i--) {
            const f = frames[i];
            const v = key === 'title' ? f : f?.variables;
            if (!v || !Object.hasOwn(v, key)) continue;
            const x = v[key];
            return state.delta && i ? (x?.[0] === 2 ? x[1] : undefined) : x;
        }
        return undefined;
    }

    const seconds = field('timeStamp');
    const base = field('startDate');
    const day = Number.isFinite(seconds) ? Math.floor(seconds / 86400) + 1 : field('days');
    let gameTime = Number.isFinite(day) ? '第 ' + day + ' 天' : '时间未记录';
    if (Number.isFinite(seconds) && Number.isFinite(base)) {
        const d = new Date((base + seconds - 62135596800) * 1000);
        if (Number.isFinite(d.getTime())) {
            gameTime =
                d.getUTCFullYear() +
                '/' +
                (d.getUTCMonth() + 1) +
                '/' +
                d.getUTCDate() +
                ' ' +
                d.toISOString().slice(11, 16) +
                ' 星期' +
                '日一二三四五六'[d.getUTCDay()];
        }
    }

    const m = details.metadata;
    return {
        gameTime,
        day: Number.isFinite(day) ? day : null,
        passage: scalar(field('title')) || scalar(details.title),
        character: scalar(m?.saveName) || scalar(field('saveName')),
        saveId: scalar(m?.saveId) || scalar(field('saveId')),
        savedAt: Number.isFinite(details.date) ? details.date : null,
        marker: markers
            ? '(revive:*)'
            : frames.some((/** @type {any} */ f) => f?.baddies)
                ? 'state.delta[].baddies'
                : '',
    };
}

/**
 * Describe a stored save payload (IDB record or .save wrapper) without executing code.
 * @param {any} body
 */
function describeSave(body) {
    return body.info || saveSummary(body.saves?.data, body.details?.data, body.markers);
}

/**
 * Gzip-compress or decompress an encoded graph buffer with an output byte limit.
 * @param {Uint8Array} bytes
 * @param {boolean} unpack
 * @param {number} limit
 * @returns {Promise<Uint8Array>}
 */
async function graphStream(bytes, unpack, limit) {
    const stream = unpack ? new DecompressionStream('gzip') : new CompressionStream('gzip');
    const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
    let n = 0;
    /** @type {Uint8Array[]} */
    const parts = [];
    for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        if ((n += value.length) > limit) {
            await reader.cancel();
            throw budgetError('maxEntryBytes', n, limit);
        }
        parts.push(value);
    }
    return new Uint8Array(await new Blob(parts).arrayBuffer());
}

/**
 * Cross-device lossless archive packer and passive inspector (archiveFormat: 1).
 * @param {any} host
 * @param {{ maxEntries: number, maxEntryBytes: number, maxArchiveBytes: number, maxMs: number }} budget
 */
function createArchive(host, budget) {
    const protocol = typeof AB2_CONSTANTS !== 'undefined' ? AB2_CONSTANTS.STORAGE.protocol : null;
    const libraries = typeof AB2_CONSTANTS !== 'undefined' ? AB2_CONSTANTS.LIBRARIES : null;
    const limitsCfg = typeof AB2_CONSTANTS !== 'undefined' ? AB2_CONSTANTS.BUDGETS.limits : null;

    const archiveFormat = protocol?.archiveFormat ?? 1;
    const idbCopyKind = protocol?.idbCopyKind || 'ab2-idb-copy-v1';
    const saveKind = protocol?.saveKind || 'save';
    const modKind = protocol?.modKind || 'mod';
    const loadedLibrary = libraries?.LOADED || 'loaded';
    const implicitLibrary = libraries?.IMPLICIT || 'implicit';
    const graphMaxNodes = limitsCfg?.idbGraphMaxNodes || 16000000;

    const zip = createZipStore(host, budget);
    const tools = createByteTools(host);
    /** @param {Uint8Array} b */
    const decode = b => new TextDecoder('utf-8', { fatal: true }).decode(b);
    /** @param {any} x */
    const encode = x => tools.bytes(wireJSON(x));
    const next = () => new Promise(r => setTimeout(r, 0));

    /**
     * Passively decode and validate a standalone .save file without running revivers.
     * @param {Uint8Array} bytes
     */
    function saveFile(bytes) {
        const text = decode(bytes);
        const raw = decodeNativeBase64(text.trim(), budget.maxEntryBytes);
        const x = passiveJSON(raw);
        const frames = x?.state?.delta || x?.state?.history;
        if (
            !x?.id ||
            !Array.isArray(frames) ||
            !frames.length ||
            !Number.isInteger(x.state.index) ||
            x.state.index < 0 ||
            x.state.index >= frames.length
        ) {
            throw Error('无法识别存档');
        }
        const hasMarkers = raw.includes('(revive:');
        return {
            text,
            bytes,
            info: saveSummary(x.state, x, hasMarkers),
            summary: frames[0]?.title || '加载后由游戏解析',
            markers: hasMarkers,
        };
    }

    /**
     * Pack records, metadata, and optional mod files into a single archiveFormat: 1 ZIP.
     * @param {Array<{ header: any, read: () => any }>} rows
     * @param {Record<string, any>} [meta]
     * @param {Array<{ path: string, bytes: Uint8Array, name: string }>} [extras]
     * @param {{ signal?: AbortSignal, progress?: (text: string) => void, check?: () => void }} [options]
     */
    async function pack(rows, meta = {}, extras = [], options = {}) {
        /** @type {Array<{ path: string, bytes: Uint8Array }>} */
        const files = [];
        /** @type {Array<Record<string, any>>} */
        const entries = [];
        const started = Date.now();

        function check() {
            options.signal?.throwIfAborted();
            options.check?.();
            if (Date.now() - started > budget.maxMs) {
                throw budgetError('maxMs', Date.now() - started, budget.maxMs);
            }
        }

        /**
         * @param {string} path
         * @param {Uint8Array} bytes
         * @param {Record<string, any>} info
         */
        async function add(path, bytes, info) {
            check();
            if (bytes.length > budget.maxEntryBytes) {
                throw budgetError('maxEntryBytes', bytes.length, budget.maxEntryBytes);
            }
            if (files.length + 2 > budget.maxEntries) {
                throw budgetError('maxEntries', files.length + 2, budget.maxEntries);
            }
            files.push({ path, bytes });
            entries.push({ ...info, path, sha256: await tools.sha256(bytes) });
            options.progress?.(path);
            await next();
        }

        for (const row of rows) {
            check();
            const body = await row.read();
            const isTextSave = typeof body.text === 'string';
            const bytes = isTextSave
                ? body.bytes || tools.bytes(body.text)
                : await graphStream(
                      encode(encodeIDBRecordGraph(body, graphMaxNodes)),
                      false,
                      budget.maxEntryBytes,
                  );
            await add(
                'records/' + entries.length + (isTextSave ? '.save' : '.json.gz'),
                bytes,
                { kind: isTextSave ? saveKind : idbCopyKind, header: row.header },
            );
        }

        for (const item of extras) {
            await add(item.path, item.bytes, { kind: modKind, name: item.name });
        }

        files.push({
            path: 'manifest.json',
            bytes: encode({ archiveFormat, meta, entries }),
        });

        const result = await zip.build(files, { ...options, check });
        check();
        return result;
    }

    /**
     * Passively inspect an archiveFormat: 1 ZIP or a plain ZIP containing .save files.
     * @param {Uint8Array} input
     * @param {{ signal?: AbortSignal, check?: () => void }} [options]
     */
    async function inspect(input, options = {}) {
        const result = await zip.readPartial(input, budget, options);
        const files = new Map(result.files.map((/** @type {any} */ f) => [f.path, f]));
        const manifest = files.get('manifest.json');
        /** @type {Array<{ header: any, read: () => Promise<any> }>} */
        const items = [];
        /** @type {Array<any>} */
        const mods = [];
        const problems = result.problems;
        let json;

        if (manifest) {
            try {
                json = passiveJSON(decode(manifest.bytes));
            } catch {
                problems.push({ path: 'manifest.json', code: 'INVALID_MANIFEST' });
            }
        }

        if (json?.archiveFormat !== archiveFormat) {
            for (const f of files.values()) {
                if (!/\.save$/i.test(f.path)) continue;
                try {
                    const body = saveFile(f.bytes);
                    items.push({
                        header: { title: f.path, external: true, sha256: f.sha256 },
                        read: async () => body,
                    });
                } catch (e) {
                    const err = /** @type {any} */ (e);
                    problems.push({ path: f.path, code: err.code || 'INVALID_SAVE', message: err.message });
                }
                await next();
            }
            return { items, mods, problems, meta: null };
        }

        const over = problems.find((/** @type {any} */ p) => p.key);
        if (over) {
            throw Object.assign(Error(over.message), over);
        }
        if (!Array.isArray(json.entries) || json.entries.length !== files.size - 1 || problems.length) {
            throw Error('备份包不完整');
        }

        files.delete('manifest.json');
        for (const e of json.entries) {
            const f = files.get(e.path);
            if (!f || f.sha256 !== e.sha256) {
                throw Error('条目缺失或校验失败');
            }
            files.delete(e.path);
            if (e.kind === modKind) {
                mods.push({ ...f, name: e.name });
                continue;
            }
            if (![saveKind, idbCopyKind].includes(e.kind)) {
                throw Error('未知存档格式');
            }
            const h = e.header;
            /** @type {Record<string, any>} */
            const header = {
                title: String(h.title).slice(0, 256),
                library: h.library === implicitLibrary ? implicitLibrary : loadedLibrary,
                external: true,
                sha256: f.sha256,
                pin: h.pin === true,
                protection: h.protection === true,
                note: String(h.note || '').slice(0, 512),
            };
            if (Number.isFinite(h.createdAt)) {
                header.createdAt = h.createdAt;
            }
            if (typeof h.backupId === 'string' && h.backupId.length <= 128) {
                header.backupId = h.backupId;
            }
            items.push({
                header,
                read: async () => {
                    if (e.kind === saveKind) {
                        return saveFile(f.bytes);
                    }
                    const data = await graphStream(f.bytes, true, budget.maxEntryBytes);
                    const text = decode(data);
                    const body = reconstructOwnIDBGraph(passiveJSON(text));
                    const state = body?.saves?.data;
                    const frames = state?.delta || state?.history;
                    if (
                        !Object.hasOwn(body, 'saves') ||
                        !Object.hasOwn(body, 'details') ||
                        !body?.details?.data ||
                        !Array.isArray(frames) ||
                        !Number.isInteger(state.index) ||
                        state.index < 0 ||
                        state.index >= frames.length
                    ) {
                        throw Error('存档结构不完整');
                    }
                    return {
                        saves: body.saves,
                        details: body.details,
                        markers: text.includes('(revive:'),
                    };
                },
            });
        }

        return { items, mods, problems, meta: json.meta };
    }

    return { pack, inspect, saveFile };
}
