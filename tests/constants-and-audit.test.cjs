const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const constantsSrc = fs.readFileSync('src/shared/constants.js', 'utf8');
const AB2_CONSTANTS = new Function(constantsSrc + '; return AB2_CONSTANTS;')();

test('AB2_CONSTANTS is deeply frozen and keeps storage keys locked while decoupling brand copy', () => {
    assert.equal(Object.isFrozen(AB2_CONSTANTS), true);
    assert.equal(Object.isFrozen(AB2_CONSTANTS.BRAND), true);
    assert.equal(Object.isFrozen(AB2_CONSTANTS.STORAGE), true);
    assert.equal(Object.isFrozen(AB2_CONSTANTS.STORAGE.databases), true);
    assert.equal(Object.isFrozen(AB2_CONSTANTS.STORAGE.localKeys), true);
    assert.equal(Object.isFrozen(AB2_CONSTANTS.CATEGORIES), true);
    assert.equal(Object.isFrozen(AB2_CONSTANTS.CATEGORY_LIST), true);
    assert.equal(Object.isFrozen(AB2_CONSTANTS.BUDGETS.medium), true);

    assert.equal(AB2_CONSTANTS.BRAND.name, 'DoL-SaveTimeline');
    assert.equal(AB2_CONSTANTS.BRAND.cnName, '存档与时间线');
    assert.equal(AB2_CONSTANTS.BRAND.displayTitle, 'DoL-SaveTimeline（存档与时间线）');

    // Locked storage keys must remain unchanged for 0.5.1 backward compatibility.
    assert.equal(AB2_CONSTANTS.STORAGE.databases.backup, 'AutoBackup2.Backup');
    assert.equal(AB2_CONSTANTS.STORAGE.databases.backupState, 'AutoBackup2.BackupState');
    assert.equal(AB2_CONSTANTS.STORAGE.databases.runtimeLog, 'AutoBackup2.RuntimeLog');
    assert.equal(AB2_CONSTANTS.STORAGE.databases.timeline, 'AutoBackup2.Timeline');
    assert.equal(AB2_CONSTANTS.STORAGE.localKeys.settings, 'AutoBackup2.RuntimeSettings');
    assert.equal(AB2_CONSTANTS.STORAGE.localKeys.selection, 'AutoBackup2.selection');
    assert.equal(AB2_CONSTANTS.STORAGE.localKeys.tablePrefs, 'AutoBackup2.table');
    assert.equal(AB2_CONSTANTS.STORAGE.globals.backup, 'AutoBackup2Backup');
    assert.equal(AB2_CONSTANTS.STORAGE.globals.rewind, 'AutoBackup2Rewind');
    assert.equal(AB2_CONSTANTS.STORAGE.protocol.archiveFormat, 1);
    assert.equal(AB2_CONSTANTS.STORAGE.protocol.idbCopyKind, 'ab2-idb-copy-v1');
    assert.equal(AB2_CONSTANTS.STORAGE.legacyDemo.dbName, 'DoLAutoBackup');
    assert.equal(AB2_CONSTANTS.STORAGE.legacyDemo.localKey, 'dolAutoBackup.backups.v1');

    // 9 named category enums replace raw 0..8 numeric indices.
    assert.equal(AB2_CONSTANTS.CATEGORY_LIST.length, 9);
    assert.deepEqual(
        AB2_CONSTANTS.SAVED_ONLY_CATEGORIES,
        [
            AB2_CONSTANTS.CATEGORIES.NATIVE_SLOTS,
            AB2_CONSTANTS.CATEGORIES.IMPLICIT_LIBRARY,
            AB2_CONSTANTS.CATEGORIES.LOADED_LIBRARY,
        ],
    );
});

test('build report puts constants.js in COMMON without any rewind code and src has no Object.assign(api, ...)', () => {
    const version = require('../package.json').version;
    const report = JSON.parse(fs.readFileSync(path.join('build', process.env.AB_BUILD||version, 'build-report.json'), 'utf8'));
    const byProfile = Object.fromEntries(report.map(r => [r.profile, r]));

    for (const profile of ['backup-only', 'rewind-only', 'combined']) {
        assert.equal(byProfile[profile].sources[0], 'src/shared/constants.js');
    }
    assert.equal(byProfile['backup-only'].sources.some(s => s.includes('rewind') || s.includes('pending')), false);
    assert.equal(byProfile['backup-only'].sources.includes('src/backup/backup-service.js'), true);

    const walk = dir => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) walk(full);
            else if (entry.name.endsWith('.js')) {
                const text = fs.readFileSync(full, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
                assert.doesNotMatch(text, /Object\.assign\(\s*api\s*,/, full + ' must not mutate api via Object.assign');
            }
        }
    };
    walk('src');
});

test('operation-audit reads across historical backup|M1, current 0.5.2, and future M2 scopes in chronological order', async () => {
    const createAudit = new Function(
        ['shared/constants', 'shared/zip-store', 'shared/graph-codec','backup/current', 'backup/operation-audit']
            .map(n => fs.readFileSync('src/' + n + '.js', 'utf8'))
            .join('\n') + '; return createAudit;',
    )();

    const storedRows = [
        {
            id: '2026-10-25T00:00:00.000Z-legacy-proto',
            scope: 'proto',
            createdAt: '2026-10-25T00:00:00.000Z',
            // Historical prototype row without `.data` must be skipped cleanly instead of emitting undefined.
        },
        {
            id: '2026-12-22T08:00:00.000Z-000000001-a',
            scope: 'backup|M1',
            createdAt: '2026-12-22T08:00:00.000Z',
            data: { stage: 'legacy-m1', code: 'done', message: 'M1 entry' },
        },
        {
            id: '2099-12-26T10:00:00.000Z-000000001-c',
            scope: 'timeline|M2',
            createdAt: '2099-12-26T10:00:00.000Z',
            data: { stage: 'rewind', code: 'done', message: 'Future M2 entry' },
        },
    ];

    const indexedDB = {
        open(name) {
            assert.equal(name, 'AutoBackup2.RuntimeLog');
            const q = {
                result: {
                    close() {},
                    transaction(_storeName, mode) {
                        const tx = {
                            objectStore() {
                                return {
                                    put(row) {
                                        storedRows.push(row);
                                    },
                                    getAll(_query, count) {
                                        assert.equal(count, 20001);
                                        return { result: storedRows.slice() };
                                    },
                                };
                            },
                        };
                        queueMicrotask(() => tx.oncomplete());
                        return tx;
                    },
                },
            };
            queueMicrotask(() => q.onsuccess());
            return q;
        },
    };

    const audit = createAudit({ indexedDB }, () => true);
    audit.log('export', 'done', 'op-052', { message: 'Current 0.5.2 entry' });
    const exported = await audit.list();

    assert.equal(exported.length, 3);
    assert.deepEqual(
        exported.map(e => e.stage),
        ['legacy-m1', 'export', 'rewind'],
    );
    assert.equal(storedRows.some(r => r.scope === AB2_CONSTANTS.AUDIT.writeScope), true);
});
