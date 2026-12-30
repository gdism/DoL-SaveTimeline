const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function loadBackupServiceModule() {
    const files = [
        'src/shared/constants.js',
        'src/shared/bytes.js',
        'src/shared/bounded-lz.js',
        'src/shared/zip-store.js',
        'src/shared/graph-codec.js', 'src/backup/current.js',
        'src/backup/idb-record.js',
        'src/backup/clone-protection.js',
        'src/backup/archive.js',
        'src/backup/first-export-store.js',
        'src/backup/legacy-store-reader.js',
        'src/backup/backup-service.js',
    ];
    const code = files.map(f => fs.readFileSync(f, 'utf8')).join('\n');
    // Shadow `document` as undefined to prove backup-service.js has strictly zero DOM dependency.
    return new Function(
        'document',
        code + '\nreturn { AB2_CONSTANTS, normalizeCategorySelection, createBackupService };',
    )(undefined);
}

function createMemoryStore() {
    const map = new Map();
    let seq = 1;
    return {
        async list() {
            return [...map.values()].map(x => ({ ...x.header })).sort((a, b) => b.createdAt - a.createdAt);
        },
        async read(id) {
            const hit = map.get(id);
            return hit ? { header: { ...hit.header }, body: hit.body } : { header: undefined, body: undefined };
        },
        async commit(rows) {
            const committed = [];
            for (const row of rows) {
                const id = row.header?.backupId || 'rec-' + seq++;
                const existing = map.get(id);
                if (row.expected && existing?.header.rev !== row.expected) {
                    throw Error('rev mismatch');
                }
                if (row.remove) {
                    map.delete(id);
                    continue;
                }
                const header = {
                    createdAt: Date.now(),
                    library: 'loaded',
                    ...row.header,
                    backupId: id,
                    rev: 'rev-' + seq++,
                };
                map.set(id, { header, body: row.body ?? existing?.body });
                committed.push(header);
            }
            return committed;
        },
    };
}

function createMemoryStorage() {
    const data = new Map();
    return {
        getItem(k) {
            return data.has(k) ? data.get(k) : null;
        },
        setItem(k, v) {
            data.set(k, String(v));
        },
    };
}

function sampleBody(title, days = 1) {
    return {
        saves: { data: { index: 0, delta: [{ title, variables: { days, saveName: 'PC' } }] } },
        details: { data: { title, date: 1700000000000 + days * 1000 } },
    };
}

test('normalizeCategorySelection migrates legacy 0..8 arrays and preserves enum IDs', () => {
    const { AB2_CONSTANTS, normalizeCategorySelection } = loadBackupServiceModule();
    const C = AB2_CONSTANTS.CATEGORIES;

    const fromLegacy = normalizeCategorySelection([0, 2, 4, 8, 99], AB2_CONSTANTS);
    assert.deepEqual([...fromLegacy], [C.ENVIRONMENT, C.NATIVE_SLOTS, C.MODS, C.LOADED_LIBRARY]);

    const fromEnum = normalizeCategorySelection([C.CURRENT, C.SETTINGS, 'unknown'], AB2_CONSTANTS);
    assert.deepEqual([...fromEnum], [C.CURRENT, C.SETTINGS]);

    const defaultAll = normalizeCategorySelection(null, AB2_CONSTANTS);
    assert.equal(defaultAll.size, 9);
});

test('backup-service runs saveCurrent, copyNativeSlots, packExport, import dedup/conflict, load trust & undo without DOM', async () => {
    const { AB2_CONSTANTS, createBackupService } = loadBackupServiceModule();
    const C = AB2_CONSTANTS.CATEGORIES;
    const store = createMemoryStore();
    const storage = createMemoryStorage();
    const logs = [];
    const restored = [];
    let currentToken = '1/Town/0';
    let firstAnswer = null;

    const game = {
        allowed: () => true,
        start: () => false,
        token: () => currentToken,
        capture: () => sampleBody('Town', 5),
        keys: async () => [1, 2],
        slot: async k => sampleBody('Slot' + k, k),
        unchanged: async () => {},
        restore: body => restored.push(body.details?.data?.title || 'text'),
        exportSave: () => 'EXPORTED_SAVE_TEXT',
    };

    const firstExportStore = {
        read: async () => firstAnswer,
        insert: async row => {
            firstAnswer = row;
        },
        replace: async (_id, row) => {
            firstAnswer = row;
        },
    };

    const host = {
        localStorage: storage,
        SugarCube: { Story: { domId: 'dol' }, State: { passage: 'Town' }, version: '2.36.1+34' },
        StartConfig: { version: '0.5.12.13' },
        TextEncoder: globalThis.TextEncoder,
        TextDecoder: globalThis.TextDecoder,
        crypto: globalThis.crypto,
        Blob: globalThis.Blob,
        CompressionStream: globalThis.CompressionStream,
        DecompressionStream: globalThis.DecompressionStream,
        setTimeout: globalThis.setTimeout,
    };

    const service = createBackupService({
        host,
        game,
        store,
        constants: AB2_CONSTANTS,
        firstExportStore,
        collectMods: async () => [{ name: 'ModA', order: 0, version: '1.0', missing: true, builtin: true }],
        listLogs: async () => [{ stage: 'test', code: 'ok' }],
        log: (stage, code, detail) => logs.push({ stage, code, detail }),
    });

    // 1. saveCurrent
    const saved = await service.saveCurrent();
    assert.equal(saved.title, 'Town');

    // 2. copyNativeSlots
    const copied = await service.copyNativeSlots([1, 2]);
    assert.equal(copied.count, 2);
    assert.equal((await store.list()).length, 3);

    // 3. packExport (saved-only mode uses enum SAVED_ONLY_CATEGORIES, skips current)
    const savedOnlyPack = await service.packExport({ all: true, onlySaved: true });
    assert.equal(savedOnlyPack.filename, 'AutoBackup.zip');
    assert.equal(savedOnlyPack.recordCount, 5); // 2 native slots + 3 stored records, no current session

    const timeline={...AB2_CONSTANTS.BUDGETS.timeline,anchorInterval:11,lowWatermark:3,refillBatch:7};
    service.applySettings({...service.getSettings(),timeline,maxStates:9});
    // 4. Full pack & passive inspect
    const fullPack = await service.packExport({ all: true, onlySaved: false });
    const inspected = await service.inspectFileBytes({
        name: fullPack.filename,
        bytes: fullPack.bytes,
        size: fullPack.bytes.byteLength,
    });
    assert.equal(inspected.isSave, false);
    assert.equal(inspected.meta.full, true);
    assert.deepEqual(inspected.meta.settings.timeline,timeline);
    service.applySettings({...service.getSettings(),timeline:AB2_CONSTANTS.BUDGETS.timeline});
    service.applySettings(inspected.meta.settings);
    assert.deepEqual(service.getSettings().timeline,timeline);
    assert.equal(service.getSettings().maxStates,9);
    assert.throws(()=>service.applySettings({...service.getSettings(),timeline:{anchorInterval:65}}));
    assert.ok(inspected.items.length >= 6);

    // 5. importRecords deduplication (same backupId & same sha256) and conflict copy (same backupId, different sha256)
    await store.commit([
        {
            header: { backupId: 'shared-1', title: 'Original A', sha256: 'hash-same', external: true },
            body: sampleBody('Original A', 2),
        },
        {
            header: { backupId: 'shared-2', title: 'Original B', sha256: 'hash-old', external: true },
            body: sampleBody('Original B', 3),
        },
    ]);

    const importSummary = await service.importRecords({
        items: [
            {
                header: { backupId: 'shared-1', title: 'Duplicate A', sha256: 'hash-same', external: true },
                read: async () => sampleBody('Duplicate A', 2),
            },
            {
                header: { backupId: 'shared-2', title: 'Conflict B', sha256: 'hash-new', external: true },
                read: async () => sampleBody('Conflict B', 4),
            },
        ],
        totalItemsCount: 2,
        meta: { full: true, first: 'yes' },
        inheritSettings: true,
    });

    assert.equal(importSummary.duplicateCount, 1);
    assert.equal(importSummary.conflictCount, 1);
    assert.equal(importSummary.importedCount, 1);
    const listAfterImport = await store.list();
    assert.ok(listAfterImport.some(h => h.backupId === 'shared-2' && h.title === 'Original B'));
    const conflictCopy = listAfterImport.find(h => h.title === 'Conflict B（保留副本）');
    assert.ok(conflictCopy && conflictCopy.backupId !== 'shared-2');

    // 6. loadRecord asks trust confirmation once for external untrusted save, persists trustedHash, and allows undo
    let trustPrompts = 0;
    let localPrompts = 0;
    const firstLoad = await service.loadRecord(conflictCopy, {
        confirmTrust: () => {
            trustPrompts++;
            return true;
        },
        confirmLocal: () => {
            localPrompts++;
            return true;
        },
    });
    assert.equal(firstLoad.ok, true);
    assert.equal(firstLoad.needsTrust, true);
    assert.equal(trustPrompts, 1);
    assert.equal(localPrompts, 0);

    const updatedCopy = (await store.read(conflictCopy.backupId)).header;
    assert.equal(updatedCopy.trustedHash, 'hash-new');

    const secondLoad = await service.loadRecord(updatedCopy, {
        confirmTrust: () => {
            trustPrompts++;
            return true;
        },
        confirmLocal: () => {
            localPrompts++;
            return true;
        },
    });
    assert.equal(secondLoad.ok, true);
    assert.equal(secondLoad.needsTrust, false);
    assert.equal(trustPrompts, 1);
    assert.equal(localPrompts, 1);

    await service.undoLast();
    assert.equal(restored.at(-1), 'Town');

    // 7. deleteRecords skips pinned records
    await service.updateRecord(updatedCopy, { pin: true });
    const pinnedHeader = (await store.read(updatedCopy.backupId)).header;
    const delResult = await service.deleteRecords([pinnedHeader, saved]);
    assert.equal(delResult.deletedCount, 1);
    assert.equal(delResult.skippedPinnedCount, 1);
    assert.ok((await store.read(updatedCopy.backupId)).header);

    // 8. Category enum selection persistence
    service.saveSelection(new Set([C.ENVIRONMENT, C.MODS]));
    assert.deepEqual([...service.loadSelection()], [C.ENVIRONMENT, C.MODS]);
});

test('optional AdvancedBackup.mapping.register announces databases/keys safely and fails soft', () => {
    const constants = new Function(fs.readFileSync('src/shared/constants.js', 'utf8') + '; return AB2_CONSTANTS;')();
    const registerFn = new Function(
        fs.readFileSync('src/shared/constants.js', 'utf8') +
            '\n' +
            fs.readFileSync('src/backup/entry.js', 'utf8').replace(/if\s*\(window\.jQuery[\s\S]*$/, '') +
            '; return registerThirdPartyBackupMapping;',
    )();

    const logs = [];
    const log = (stage, code, detail) => logs.push({ stage, code, detail });

    // Absent third-party host: quiet no-op
    assert.equal(registerFn({}, constants, log), false);
    assert.equal(logs.length, 0);

    // Present third-party host: registers all locked DBs and localStorage keys
    let payload = null;
    const ok = registerFn(
        { AdvancedBackup: { mapping: { register: spec => { payload = spec; } } } },
        constants,
        log,
    );
    assert.equal(ok, true);
    assert.equal(payload.modId, 'DoL-SaveTimeline');
    assert.deepEqual(payload.indexedDB, [
        'AutoBackup2.Backup',
        'AutoBackup2.BackupState',
        'AutoBackup2.RuntimeLog',
        'AutoBackup2.Timeline',
    ]);
    assert.deepEqual(payload.localStorage, [
        'AutoBackup2.RuntimeSettings',
        'AutoBackup2.selection',
        'AutoBackup2.table',
    ]);
    assert.equal(logs.at(-1).code, 'registered');

    // Failing third-party register never throws
    const failOk = registerFn(
        { AdvancedBackup: { mapping: { register: () => { throw Error('third-party error'); } } } },
        constants,
        log,
    );
    assert.equal(failOk, false);
    assert.equal(logs.at(-1).code, 'failed');
});

test('#customOverlay native tab coexistence preserves other mod tabs without mis-hiding or restoring stale selection', () => {
    // Verify switching from an ab2 embedded tab to a third-party mod tab releases ab2-embedded
    // and clears stale ab2Selected without re-selecting vanilla tab over the third-party tab.
    const shellCode = fs.readFileSync("src/shared/tutorial.js","utf8") + fs.readFileSync('src/shared/constants.js', 'utf8') + '\n' + fs.readFileSync('src/backup/ui-shell.js', 'utf8');
    let clickHandler = null;
    const classes = () => {
        const set = new Set();
        return {
            add: (...xs) => xs.forEach(x => x && set.add(x)),
            remove: (...xs) => xs.forEach(x => set.delete(x)),
            contains: x => set.has(x),
            toggle: (x, force) => {
                const on = force === undefined ? !set.has(x) : Boolean(force);
                if (on) set.add(x);
                else set.delete(x);
                return on;
            },
        };
    };

    class Node {
        constructor(tag, id = '') {
            this.tagName = tag.toUpperCase();
            this.nodeType = 1;
            this.id = id;
            this.children = [];
            this.childNodes = this.children;
            this.parentNode = null;
            this.parentElement = null;
            this.dataset = {};
            this.attributes = {};
            this.style = {};
            this.classList = classes();
            this.hidden = false;
            this.isConnected = true;
            this.textContent = '';
        }
        set className(v) {
            this.classList = classes();
            for (const c of String(v || '').split(/\s+/).filter(Boolean)) this.classList.add(c);
        }
        get className() {
            return '';
        }
        appendChild(c) {
            if (c.parentNode) {
                const idx = c.parentNode.children.indexOf(c);
                if (idx >= 0) c.parentNode.children.splice(idx, 1);
            }
            c.parentNode = this;
            c.parentElement = this;
            this.children.push(c);
            return c;
        }
        insertBefore(node, ref) {
            const idx = this.children.indexOf(ref);
            node.parentNode = this;
            node.parentElement = this;
            if (idx >= 0) this.children.splice(idx, 0, node);
            else this.children.push(node);
            return node;
        }
        after(node) {
            if (!this.parentNode) return;
            const idx = this.parentNode.children.indexOf(this);
            if (node.parentNode) {
                const oldIdx = node.parentNode.children.indexOf(node);
                if (oldIdx >= 0) node.parentNode.children.splice(oldIdx, 1);
            }
            node.parentNode = this.parentNode;
            node.parentElement = this.parentNode;
            this.parentNode.children.splice(idx + 1, 0, node);
        }
        replaceChildren(...nodes) {
            this.children.length = 0;
            nodes.forEach(n => this.appendChild(n));
        }
        remove() {
            if (this.parentNode) {
                const idx = this.parentNode.children.indexOf(this);
                if (idx >= 0) this.parentNode.children.splice(idx, 1);
            }
            this.parentNode = null;
            this.parentElement = null;
        }
        setAttribute(k, v) {
            this.attributes[k] = String(v);
        }
        getAttribute(k) {
            return this.attributes[k] ?? null;
        }
        addEventListener() {}
        removeEventListener() {}
        contains(other) {
            let cur = other;
            while (cur) {
                if (cur === this) return true;
                cur = cur.parentNode;
            }
            return false;
        }
        closest(sel) {
            if (sel === '#overlayTabs button' && this.tagName === 'BUTTON' && this.parentNode?.id === 'overlayTabs') {
                return this;
            }
            return null;
        }
        querySelectorAll(sel) {
            const out = [];
            const walk = node => {
                for (const c of node.children || []) {
                    if (c.nodeType !== 1) continue;
                    if (sel === '[data-ab2-page]' && c.dataset.ab2Page) out.push(c);
                    else if (sel === '.ab2-tab' && c.classList.contains('ab2-tab')) out.push(c);
                    walk(c);
                }
            };
            walk(this);
            return out;
        }
        querySelector(sel) {
            return this.querySelectorAll(sel)[0] || null;
        }
    }

    const body = new Node('body');
    const sidebar = new Node('div', 'ui-bar-body');
    body.appendChild(sidebar);

    const overlayTabs = new Node('div', 'overlayTabs');
    const vanillaBtn = new Node('button');
    vanillaBtn.textContent = '存档';
    vanillaBtn.classList.add('tab-selected');
    const thirdPartyBtn = new Node('button');
    thirdPartyBtn.textContent = '其他模组';
    thirdPartyBtn.dataset.otherMod = '1';
    overlayTabs.appendChild(vanillaBtn);
    overlayTabs.appendChild(thirdPartyBtn);

    const overlayContent = new Node('div', 'customOverlayContent');
    body.appendChild(overlayTabs);
    body.appendChild(overlayContent);

    const doc = {
        body,
        hidden: false,
        createElement: tag => new Node(tag),
        createTextNode: text => ({ nodeType: 3, nodeValue: String(text), children: [] }),
        createComment: text => new Node('comment'),
        getElementById(id) {
            const walk = n => {
                if (n.id === id) return n;
                for (const c of n.children || []) {
                    const hit = walk(c);
                    if (hit) return hit;
                }
                return null;
            };
            return walk(body);
        },
        querySelector(sel) {
            if (sel === '#customOverlay:not(.hidden)[data-overlay="saves"] #overlayTabs') return overlayTabs;
            return null;
        },
        addEventListener(type, fn) {
            if (type === 'click') clickHandler = fn;
        },
        removeEventListener() {},
    };

    const host = {
        document: doc,
        MutationObserver: class {
            observe() {}
            disconnect() {}
        },
        setTimeout,
        clearTimeout,
        performance,
    };

    const ctx = vm.createContext({ host, api: { audit: { log() {} }, service: { saveLayout() {} } }, hooks: {} });
    vm.runInContext(shellCode, ctx);
    const shell = vm.runInContext('installAutoBackupShell(host, api, hooks)', ctx);
    shell.configure({ native: ['settings'], first: 'original' });

    const ab2Btn = overlayTabs.querySelector('[data-ab2-page]');
    assert.ok(ab2Btn);
    assert.equal(overlayTabs.children.includes(thirdPartyBtn), true);

    // Activate our embedded tab
    ab2Btn.onclick();
    assert.equal(overlayContent.classList.contains('ab2-embedded'), true);
    assert.equal(ab2Btn.classList.contains('tab-selected'), true);
    assert.equal(vanillaBtn.classList.contains('tab-selected'), false);

    // Click another mod's tab button in #overlayTabs
    thirdPartyBtn.classList.add('tab-selected');
    clickHandler({ target: thirdPartyBtn });

    assert.equal(overlayContent.classList.contains('ab2-embedded'), false);
    assert.equal(ab2Btn.classList.contains('tab-selected'), false);
    assert.equal(vanillaBtn.classList.contains('tab-selected'), false);
    assert.equal(thirdPartyBtn.classList.contains('tab-selected'), true);
    assert.equal(overlayTabs.children.includes(thirdPartyBtn), true);

    shell.dispose();
});
