const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const BYTES_SRC = fs.readFileSync(path.join(ROOT, 'src/shared/bytes.js'), 'utf8');
const FILE_SAVE_SRC = fs.readFileSync(path.join(ROOT, 'src/shared/file-save.js'), 'utf8');
const AUDIT_SRC = fs.readFileSync(path.join(ROOT, 'src/backup/operation-audit.js'), 'utf8');

const MIB = 1048576;

function sha256Hex(buf) {
    return crypto.createHash('sha256').update(buf).digest('hex');
}

function makePatternBytes(size, seed = 17) {
    const out = new Uint8Array(size);
    for (let i = 0; i < size; i++) {
        out[i] = (i * 31 + seed + ((i >>> 8) * 13)) & 0xff;
    }
    return out;
}

function loadBytes() {
    return Function(BYTES_SRC + '\nreturn { createByteTools, portableSha256, ab2FormatBytes, ab2HashBlob };')();
}

function loadFileSave(customDoc) {
    const hasCustomDoc = arguments.length > 0;
    const fn = Function(
        'document',
        BYTES_SRC + '\n' + FILE_SAVE_SRC + '\nreturn { ab2FileType, ab2Bridge, ab2Transfer, ab2SaveFile, ab2VerifySavedFile, ab2HashBlob, ab2FormatBytes };',
    );
    return fn(hasCustomDoc ? customDoc : undefined);
}

function makeMockDocument() {
    const listeners = new Map();
    return {
        listeners,
        addEventListener(type, fn, capture) {
            if (!listeners.has(type)) listeners.set(type, []);
            listeners.get(type).push({ fn, capture: Boolean(capture) });
        },
        emit(type, event) {
            for (const entry of listeners.get(type) || []) {
                entry.fn(event);
            }
        },
    };
}

function createBridgeHost(options = {}) {
    const {
        platformId = 'android',
        pluginVersion = '2.0.1',
        uri = 'content://com.android.providers.downloads/document/42',
        keepImpl,
        getImpl,
        clearImpl,
        locateImpl,
        addChunkImpl,
        saveFileImpl,
        dialogSaveFileImpl,
    } = options;

    const calls = [];
    const chunksReceived = [];
    let stagedBlob = null;

    const dialog = {
        async saveFile(blob, name) {
            calls.push(['dialog.saveFile', blob, name]);
            if (dialogSaveFileImpl) return dialogSaveFileImpl(blob, name);
            return uri;
        },
    };

    const keeper = {
        async keep(blob) {
            calls.push(['keep', blob.size]);
            if (keepImpl) return keepImpl(blob);
            stagedBlob = blob;
        },
        async get() {
            calls.push(['get']);
            if (getImpl) return getImpl(stagedBlob);
            return stagedBlob;
        },
        async clear() {
            calls.push(['clear']);
            if (clearImpl) return clearImpl();
            stagedBlob = null;
        },
    };

    const exec = (ok, no, service, action, args) => {
        if (service !== 'SaveDialog') {
            no(new Error('unexpected service: ' + service));
            return;
        }
        Promise.resolve().then(async () => {
            if (action === 'locateFile') {
                calls.push(['locateFile', args[0], args[1]]);
                if (locateImpl) return locateImpl(args[0], args[1]);
                return uri;
            }
            if (action === 'addChunk') {
                const part = args[0];
                calls.push(['addChunk', part.byteLength]);
                chunksReceived.push(new Uint8Array(part.slice(0)));
                if (addChunkImpl) return addChunkImpl(part, chunksReceived.length);
                return true;
            }
            if (action === 'saveFile') {
                calls.push(['saveFile', args[0]]);
                if (saveFileImpl) return saveFileImpl(args[0]);
                return true;
            }
            throw new Error('unexpected action: ' + action);
        }).then(ok, no);
    };

    const modules = {
        'cordova/plugin_list': { metadata: { 'cordova-plugin-save-dialog': pluginVersion } },
        'cordova-plugin-save-dialog.SaveDialog': dialog,
        'cordova-plugin-save-dialog.BlobKeeper': keeper,
        'cordova/exec': exec,
    };

    const host = {
        cordova: {
            platformId,
            plugins: { saveDialog: dialog },
            require(id) {
                if (!(id in modules)) throw new Error('missing module: ' + id);
                return modules[id];
            },
        },
    };

    return { host, calls, chunksReceived, dialog, keeper };
}

function concatUint8(parts) {
    const total = parts.reduce((n, p) => n + p.byteLength, 0);
    const out = new Uint8Array(total);
    let offset = 0;
    for (const p of parts) {
        out.set(p, offset);
        offset += p.byteLength;
    }
    return out;
}

function createMemoryIndexedDB() {
    const stores = new Map();
    const open = () => {
        const req = {};
        queueMicrotask(() => {
            const db = {
                objectStoreNames: { contains: name => stores.has(name) },
                createObjectStore(name) {
                    const data = new Map();
                    stores.set(name, data);
                    return {
                        createIndex() {
                            return {};
                        },
                    };
                },
                transaction(storeName) {
                    const tx = {
                        oncomplete: null,
                        onabort: null,
                        error: null,
                        objectStore() {
                            const map = stores.get(storeName) || new Map();
                            if (!stores.has(storeName)) stores.set(storeName, map);
                            return {
                                put(row) {
                                    map.set(row.id, structuredClone(row));
                                },
                                getAll(_range, limit) {
                                    const all = Array.from(map.values());
                                    const result = typeof limit === 'number' ? all.slice(0, limit) : all;
                                    return { result };
                                },
                            };
                        },
                    };
                    queueMicrotask(() => tx.oncomplete?.());
                    return tx;
                },
                close() {},
            };
            if (stores.size === 0) {
                req.result = db;
                req.onupgradeneeded?.();
            }
            req.result = db;
            req.onsuccess?.();
        });
        return req;
    };
    return { open };
}

function loadAudit(enabled = true) {
    const host = { indexedDB: createMemoryIndexedDB() };
    const fn = Function(
        'wireJSON',
        'budgetError',
        AUDIT_SRC + '\nreturn createAudit;',
    );
    const createAudit = fn(
        JSON.stringify,
        (key, actual, limit) => Object.assign(new Error(`${key}: ${actual} > ${limit}`), { key, actual, limit }),
    );
    return createAudit(host, () => enabled);
}

// 1. ab2HashBlob incremental SHA-256
test('ab2HashBlob matches crypto SHA-256 for 0, 63, 64, and 65 bytes', async () => {
    const { ab2HashBlob } = loadBytes();
    for (const size of [0, 63, 64, 65]) {
        const raw = makePatternBytes(size, 7);
        const blob = new Blob([raw]);
        const progress = [];
        const actual = await ab2HashBlob(blob, {
            chunkSize: 64,
            onProgress: (done, total) => progress.push([done, total]),
        });
        assert.equal(actual, sha256Hex(raw), `size=${size}`);
        assert.ok(progress.length >= 1, `progress emitted for size=${size}`);
        assert.deepEqual(progress[progress.length - 1], [size, size]);
    }
});

test('ab2HashBlob matches crypto SHA-256 for multi-chunk sizes with monotonic progress', async () => {
    const { ab2HashBlob } = loadBytes();
    for (const size of [127, 128, 129, 256, 300]) {
        const raw = makePatternBytes(size, 23);
        const blob = new Blob([raw]);
        const progress = [];
        const actual = await ab2HashBlob(blob, {
            chunkSize: 128,
            onProgress: (done, total) => progress.push([done, total]),
        });
        assert.equal(actual, sha256Hex(raw), `size=${size}`);
        assert.equal(progress.length, Math.ceil(size / 128));
        let prev = -1;
        for (const [done, total] of progress) {
            assert.equal(total, size);
            assert.ok(done > prev, `progress should strictly increase (${prev} -> ${done})`);
            assert.ok(done <= size);
            prev = done;
        }
        assert.equal(prev, size);
    }
});

test('ab2HashBlob throws AbortError when pre-aborted or aborted mid-stream', async () => {
    const { ab2HashBlob } = loadBytes();
    const raw = makePatternBytes(300, 9);
    const blob = new Blob([raw]);

    const preAborted = new AbortController();
    preAborted.abort();
    await assert.rejects(
        () => ab2HashBlob(blob, { chunkSize: 128, signal: preAborted.signal }),
        err => err.name === 'AbortError',
    );

    const midStream = new AbortController();
    let seen = 0;
    await assert.rejects(
        () => ab2HashBlob(blob, {
            chunkSize: 128,
            signal: midStream.signal,
            onProgress() {
                seen++;
                if (seen === 1) midStream.abort();
            },
        }),
        err => err.name === 'AbortError',
    );
    assert.equal(seen, 1);
});

// 2. Android Cordova SaveDialog 2.0.1 bridge
test('Android bridge transfers exact bytes around 1 MiB boundaries with strict order and progress', async () => {
    const sizes = [MIB - 1, MIB, MIB + 1, 2 * MIB, 2 * MIB + 37];
    for (const size of sizes) {
        const { ab2SaveFile, ab2FileType } = loadFileSave();
        const raw = makePatternBytes(size, size & 0xff);
        const blob = new Blob([raw], { type: ab2FileType('backup.zip') });
        const events = [];
        const notes = [];
        const uri = `content://example/doc/${size}`;
        const expectedChunks = Math.ceil(size / MIB);
        let saveSawWriting = false;

        const { host, calls, chunksReceived } = createBridgeHost({
            uri,
            saveFileImpl: async passedUri => {
                assert.equal(passedUri, uri);
                saveSawWriting = events.some(e => e.stage === 'writing');
                return true;
            },
        });

        const status = await ab2SaveFile(host, blob, 'backup.zip', m => notes.push(m), e => events.push(e));
        assert.equal(status, 'saved', `size=${size}`);
        assert.equal(saveSawWriting, true, `writing stage emitted before saveFile resolved for size=${size}`);

        const expectedOrder = [
            'keep',
            'get',
            'locateFile',
            ...Array(expectedChunks).fill('addChunk'),
            'saveFile',
            'clear',
        ];
        assert.deepEqual(calls.map(c => c[0]), expectedOrder, `call order for size=${size}`);
        assert.deepEqual(calls[calls.length - 2], ['saveFile', uri]);
        assert.equal(calls[2][1], 'application/zip');
        assert.equal(calls[2][2], 'backup.zip');

        const transferred = concatUint8(chunksReceived);
        assert.equal(sha256Hex(transferred), sha256Hex(raw), `transferred bytes mismatch for size=${size}`);

        assert.equal(events[0].stage, 'staging');
        assert.equal(events[1].stage, 'picker');
        const transfers = events.filter(e => e.stage === 'transfer');
        assert.equal(transfers.length, expectedChunks);
        let lastConfirmed = 0;
        transfers.forEach((ev, idx) => {
            assert.equal(ev.channel, 'android-bridge');
            assert.equal(ev.chunks, expectedChunks);
            assert.equal(ev.chunk, idx + 1);
            assert.equal(ev.total, size);
            assert.ok(ev.confirmed > lastConfirmed);
            lastConfirmed = ev.confirmed;
        });
        assert.equal(lastConfirmed, size);

        const writingIdx = events.findIndex(e => e.stage === 'writing');
        const lastTransferIdx = events.map(e => e.stage).lastIndexOf('transfer');
        const doneIdx = events.findIndex(e => e.stage === 'done');
        assert.ok(writingIdx > lastTransferIdx);
        assert.ok(doneIdx > writingIdx);
        assert.equal(events[writingIdx].confirmed, size);
        assert.equal(events[writingIdx].chunks, expectedChunks);
        assert.equal(events[doneIdx].channel, 'android-bridge');
        assert.equal(events[doneIdx].confirmed, size);
        assert.ok(notes.every(n => !/content:\/\//.test(n)));
    }
});

test('0-byte Blob is blocked immediately with error and never calls Cordova', async () => {
    const { ab2SaveFile } = loadFileSave();
    const { host, calls } = createBridgeHost();
    const notes = [];
    const status = await ab2SaveFile(host, new Blob([]), 'empty.zip', m => notes.push(m));
    assert.equal(status, 'error');
    assert.equal(calls.length, 0);
    assert.match(notes[0], /空/);
});

// 3. Error, cancellation, concurrency, and lifecycle isolation
test('Cancel during locateFile (error or empty URI) does not lock subsequent saves', async () => {
    const { ab2SaveFile } = loadFileSave();
    const data = new Blob([makePatternBytes(64, 3)], { type: 'application/zip' });

    const cancelReject = createBridgeHost({
        locateImpl: async () => { throw new Error('The dialog has been cancelled'); },
    });
    assert.equal(await ab2SaveFile(cancelReject.host, data, 'a.zip', () => {}), 'cancelled');

    const cancelEmpty = createBridgeHost({
        locateImpl: async () => '',
    });
    assert.equal(await ab2SaveFile(cancelEmpty.host, data, 'a.zip', () => {}), 'cancelled');

    const ok = createBridgeHost();
    assert.equal(await ab2SaveFile(ok.host, data, 'a.zip', () => {}), 'saved');
});

test('Chunk failure on chunk 2 emits interrupted, clears BlobKeeper, and locks subsequent saves', async () => {
    for (const mode of ['false-return', 'reject']) {
        const { ab2SaveFile } = loadFileSave();
        const data = new Blob([makePatternBytes(MIB + 250, 5)], { type: 'application/zip' });
        const events = [];
        const { host, calls } = createBridgeHost({
            addChunkImpl: async (_part, idx) => {
                if (idx === 2) {
                    if (mode === 'false-return') return false;
                    throw new Error('bridge disconnected');
                }
                return true;
            },
        });

        const status = await ab2SaveFile(host, data, 'big.zip', () => {}, e => events.push(e));
        assert.equal(status, 'unknown', `mode=${mode}`);
        const interrupted = events.find(e => e.stage === 'interrupted');
        assert.ok(interrupted, `interrupted event missing for mode=${mode}`);
        assert.equal(interrupted.failedChunk, 2);
        assert.equal(interrupted.confirmed, MIB);
        assert.equal(interrupted.chunks, 2);
        assert.ok(calls.some(c => c[0] === 'clear'), `BlobKeeper clear not called for mode=${mode}`);

        const retry = createBridgeHost();
        const retryStatus = await ab2SaveFile(retry.host, data, 'big.zip', () => {});
        assert.equal(retryStatus, 'unknown', `subsequent save should be blocked for mode=${mode}`);
        assert.equal(retry.calls.length, 0, `no native call should run after interruption for mode=${mode}`);
    }
});

test('Final saveFile returning false or rejecting locks ab2Interrupted and returns unknown', async () => {
    for (const mode of ['false-return', 'reject']) {
        const { ab2SaveFile } = loadFileSave();
        const data = new Blob([makePatternBytes(512, 11)], { type: 'application/zip' });
        const events = [];
        const { host, calls } = createBridgeHost({
            saveFileImpl: async () => {
                if (mode === 'false-return') return false;
                throw new Error('write error');
            },
        });

        const status = await ab2SaveFile(host, data, 'final.zip', () => {}, e => events.push(e));
        assert.equal(status, 'unknown', `mode=${mode}`);
        const interrupted = events.find(e => e.stage === 'interrupted');
        assert.ok(interrupted);
        assert.equal(interrupted.confirmed, 512);
        assert.equal(interrupted.failedChunk, undefined);
        assert.ok(calls.some(c => c[0] === 'clear'));

        const second = createBridgeHost();
        assert.equal(await ab2SaveFile(second.host, data, 'final.zip', () => {}), 'unknown');
        assert.equal(second.calls.length, 0);
    }
});

test('Concurrent save call returns busy and does not start a second native call', async () => {
    const { ab2SaveFile } = loadFileSave();
    const data = new Blob([makePatternBytes(256, 13)], { type: 'application/zip' });
    let releaseLocate;
    const { host, calls } = createBridgeHost({
        locateImpl: () => new Promise(resolve => { releaseLocate = resolve; }),
    });

    const notes = [];
    const first = ab2SaveFile(host, data, 'first.zip', m => notes.push(m));
    while (!releaseLocate) await new Promise(r => setTimeout(r, 0));

    const busyStatus = await ab2SaveFile(host, data, 'second.zip', m => notes.push(m));
    assert.equal(busyStatus, 'busy');
    assert.equal(calls.filter(c => c[0] === 'locateFile').length, 1);

    releaseLocate('content://example/first');
    assert.equal(await first, 'saved');
});

test('Staging failure (keep throws or get wrong size) clears keeper, emits staging-skipped, and finishes save', async () => {
    for (const mode of ['keep-throws', 'wrong-size']) {
        const { ab2SaveFile } = loadFileSave();
        const data = new Blob([makePatternBytes(100, 19)], { type: 'application/zip' });
        const events = [];
        const { host, calls } = createBridgeHost({
            keepImpl: mode === 'keep-throws' ? async () => { throw new Error('quota'); } : undefined,
            getImpl: mode === 'wrong-size' ? async () => ({ size: 12 }) : undefined,
        });

        const status = await ab2SaveFile(host, data, 'staged.zip', () => {}, e => events.push(e));
        assert.equal(status, 'saved', `mode=${mode}`);
        assert.ok(events.some(e => e.stage === 'staging-skipped'), `staging-skipped missing for mode=${mode}`);
        assert.ok(events.some(e => e.stage === 'done'));

        const names = calls.map(c => c[0]);
        const locateIdx = names.indexOf('locateFile');
        assert.ok(names.slice(0, locateIdx).includes('clear'), `clear called after staging failure for mode=${mode}`);
        assert.ok(names.indexOf('addChunk') > locateIdx);
        assert.ok(names.indexOf('saveFile') > names.indexOf('addChunk'));
        assert.equal(names[names.length - 1], 'clear');
    }
});

test('resume event for SaveDialog sets ab2Interrupted and blocks duplicate replay', async () => {
    const doc = makeMockDocument();
    const { ab2SaveFile } = loadFileSave(doc);
    const data = new Blob([makePatternBytes(128, 29)], { type: 'application/zip' });

    // Unrelated plugin resume must not lock saves.
    doc.emit('resume', { pendingResult: { pluginServiceName: 'Camera' } });
    const first = createBridgeHost();
    assert.equal(await ab2SaveFile(first.host, data, 'ok.zip', () => {}), 'saved');

    // SaveDialog resume locks ab2Interrupted.
    doc.emit('resume', { pendingResult: { pluginServiceName: 'SaveDialog' } });
    const second = createBridgeHost();
    assert.equal(await ab2SaveFile(second.host, data, 'dup.zip', () => {}), 'unknown');
    assert.equal(second.calls.length, 0);
});

// 4. Fallback & non-bridge paths
test('Cordova plugin version mismatch or non-Android platform falls back to dialog.saveFile without fake transfer progress', async () => {
    const cases = [
        { platformId: 'android', pluginVersion: '2.0.0' },
        { platformId: 'ios', pluginVersion: '2.0.1' },
    ];
    for (const cfg of cases) {
        const { ab2SaveFile } = loadFileSave();
        const data = new Blob([makePatternBytes(2048, 31)], { type: 'application/zip' });
        const events = [];
        const { host, calls } = createBridgeHost(cfg);
        const status = await ab2SaveFile(host, data, 'fallback.zip', () => {}, e => events.push(e));
        assert.equal(status, 'saved');
        assert.deepEqual(calls.map(c => c[0]), ['dialog.saveFile']);
        assert.equal(events[0].stage, 'plugin');
        assert.equal(events[0].channel, 'cordova-plugin');
        assert.equal(events.some(e => e.stage === 'transfer'), false);
        assert.equal(events[1].stage, 'done');
        assert.equal(events[1].channel, 'cordova-plugin');
        assert.equal(events[1].confirmed, undefined);
    }
});

test('Android showSaveFilePicker emits picker, writing, and done on file-picker channel', async () => {
    const { ab2SaveFile } = loadFileSave();
    const events = [];
    const ops = [];
    const host = {
        navigator: { userAgent: 'Mozilla/5.0 Android' },
        showSaveFilePicker: async () => ({
            name: 'picked.zip',
            createWritable: async () => ({
                write: async b => ops.push(['write', b.size]),
                close: async () => ops.push(['close']),
            }),
        }),
    };
    const status = await ab2SaveFile(host, new Blob(['hello']), 'a.zip', () => {}, e => events.push(e));
    assert.equal(status, 'saved');
    assert.deepEqual(ops, [['write', 5], ['close']]);
    assert.deepEqual(events.map(e => [e.stage, e.channel]), [
        ['picker', 'file-picker'],
        ['writing', 'file-picker'],
        ['done', 'file-picker'],
    ]);
});

test('Browser download link emits browser channel and returns sent', async () => {
    const { ab2SaveFile } = loadFileSave();
    const events = [];
    const anchor = { click() { this.clicked = true; }, remove() {} };
    let revokeTimer;
    let revoked;
    const host = {
        document: { createElement: () => anchor, body: { appendChild() {} } },
        URL: { createObjectURL: () => 'blob:v134', revokeObjectURL: u => { revoked = u; } },
        setTimeout: fn => { revokeTimer = fn; },
    };
    const status = await ab2SaveFile(host, new Blob(['hello']), 'a.zip', () => {}, e => events.push(e));
    assert.equal(status, 'sent');
    assert.equal(anchor.clicked, true);
    assert.deepEqual(events.map(e => [e.stage, e.channel]), [['browser', 'browser-link']]);
    revokeTimer();
    assert.equal(revoked, 'blob:v134');
});

// 5. Post-save readback verification
test('ab2VerifySavedFile handles cancelled, empty, size-mismatch, hash-mismatch, verified, size-only, and read-error', async () => {
    const { ab2VerifySavedFile } = loadFileSave();
    const raw = makePatternBytes(256, 41);
    const expectedHash = sha256Hex(raw);
    const expected = { size: raw.byteLength, sha256: expectedHash };

    const cancelled = await ab2VerifySavedFile(null, expected);
    assert.equal(cancelled.status, 'cancelled');

    const empty = await ab2VerifySavedFile(new Blob([]), expected);
    assert.equal(empty.status, 'empty');
    assert.match(empty.message, /0 字节|空/);
    assert.match(empty.message, /保留原存档/);

    const truncated = await ab2VerifySavedFile(new Blob([raw.subarray(0, 100)]), expected);
    assert.equal(truncated.status, 'size-mismatch');
    assert.equal(truncated.expectedSize, 256);
    assert.equal(truncated.actualSize, 100);
    assert.match(truncated.message, /256/);
    assert.match(truncated.message, /100/);

    const flipped = raw.slice();
    flipped[10] ^= 0x01;
    const hashMismatch = await ab2VerifySavedFile(new Blob([flipped]), expected);
    assert.equal(hashMismatch.status, 'hash-mismatch');
    assert.equal(hashMismatch.sha256, sha256Hex(flipped));

    const verified = await ab2VerifySavedFile(new Blob([raw]), expected);
    assert.equal(verified.status, 'verified');
    assert.equal(verified.sha256, expectedHash);

    const sizeOnly = await ab2VerifySavedFile(new Blob([raw]), { size: raw.byteLength });
    assert.equal(sizeOnly.status, 'size-only');

    const unreadable = {
        size: raw.byteLength,
        slice() {
            return {
                async arrayBuffer() {
                    throw new Error('EACCES');
                },
            };
        },
    };
    const readError = await ab2VerifySavedFile(unreadable, expected);
    assert.equal(readError.status, 'read-error');
});

// 6. Audit logger whitelist & sanitization
test('operation-audit preserves whitelisted save fields and drops unknown fields', async () => {
    const audit = loadAudit(true);
    audit.log('save', 'transfer-failed', 'op-1', {
        channel: 'android-bridge',
        confirmed: 1048576.4,
        chunks: 3,
        failedChunk: 2,
        bytes: 2100000,
        actual: 1048576,
        message: 'chunk failed',
        extraSecretField: 'must-not-appear',
        uri: 'content://private/doc/99',
    });
    const entries = await audit.list();
    assert.equal(entries.length, 1);
    const e = entries[0];
    assert.equal(e.channel, 'android-bridge');
    assert.equal(e.confirmed, 1048576);
    assert.equal(e.chunks, 3);
    assert.equal(e.failedChunk, 2);
    assert.equal(e.bytes, 2100000);
    assert.equal(e.actual, 1048576);
    assert.equal('extraSecretField' in e, false);
    assert.equal('uri' in e, false);
});

test('operation-audit strips content:// URIs, file paths, and secrets from messages', async () => {
    const audit = loadAudit(true);
    audit.log('save', 'error', 'op-2', {
        message: 'failed content://com.android.providers.downloads/document/42 C:\\Users\\K\\secret.zip file:///tmp/a token=supersecret123',
        path: 'content://com.android.providers.downloads/document/99',
    });
    const entries = await audit.list();
    assert.equal(entries.length, 1);
    const e = entries[0];
    assert.doesNotMatch(e.message, /content:\/\//i);
    assert.doesNotMatch(e.message, /C:\\Users\\K/i);
    assert.doesNotMatch(e.message, /file:\/\//i);
    assert.doesNotMatch(e.message, /supersecret123/);
    assert.doesNotMatch(e.path, /content:\/\//i);
});
