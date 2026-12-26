// @ts-check
// Centralized frozen constants for DoL-SaveTimeline (0.5.2+).
// Pure data only: no DOM access, no side effects, no rewind runtime code.

/**
 * Recursively freeze plain objects and arrays so shared constants stay immutable.
 * @template T
 * @param {T} value
 * @returns {Readonly<T>}
 */
function freezeDeep(value) {
    if (value && typeof value === 'object') {
        Object.freeze(value);
        for (const key of Object.keys(value)) {
            freezeDeep(/** @type {Record<string, unknown>} */ (value)[key]);
        }
    }
    return value;
}

const AB2_CATEGORIES = freezeDeep({
    ENVIRONMENT: 'environment',
    CURRENT: 'current',
    NATIVE_SLOTS: 'nativeSlots',
    IMPLICIT_LIBRARY: 'implicitLibrary',
    MODS: 'mods',
    TIMELINE: 'timeline',
    SETTINGS: 'settings',
    LOGS: 'logs',
    LOADED_LIBRARY: 'loadedLibrary',
});

const AB2_CATEGORY_LIST = freezeDeep([
    { id: AB2_CATEGORIES.ENVIRONMENT, index: 0, label: '游戏与环境' },
    { id: AB2_CATEGORIES.CURRENT, index: 1, label: '当前进度' },
    { id: AB2_CATEGORIES.NATIVE_SLOTS, index: 2, label: '原生槽位' },
    { id: AB2_CATEGORIES.IMPLICIT_LIBRARY, index: 3, label: '自动备份库' },
    { id: AB2_CATEGORIES.MODS, index: 4, label: '模组清单与本体' },
    { id: AB2_CATEGORIES.TIMELINE, index: 5, label: '回溯库' },
    { id: AB2_CATEGORIES.SETTINGS, index: 6, label: '模组设置' },
    { id: AB2_CATEGORIES.LOGS, index: 7, label: '操作日志' },
    { id: AB2_CATEGORIES.LOADED_LIBRARY, index: 8, label: '已载入存档' },
]);

/**
 * Single source of truth for brand copy, locked persistence keys,
 * business category enums, budgets, and cross-phase audit settings.
 */
const AB2_CONSTANTS = freezeDeep({
    // Player-facing brand display text, completely decoupled from locked storage keys.
    BRAND: {
        name: 'DoL-SaveTimeline',
        cnName: '存档与时间线',
        displayTitle: 'DoL-SaveTimeline（存档与时间线）',
        timelineStatus: '未加载回溯模块，请使用组合包或回溯独立包',
        timelineNotice: '未加载回溯模块，请使用组合包或回溯独立包。其他页签（全量备份、恢复与导入、备份库等）均可正常使用。',
        files: {
            archiveZip: 'AutoBackup.zip',
            selectedZip: 'AutoBackup-selected.zip',
            singleSave: 'AutoBackup.save',
            runtimeLog: 'AutoBackup.jsonl',
        },
    },

    // Permanently locked storage keys and wire protocol identifiers.
    // NEVER rename these values, or 0.5.1 players will lose access to existing saves.
    STORAGE: {
        databases: {
            backup: 'AutoBackup2.Backup',
            backupState: 'AutoBackup2.BackupState',
            runtimeLog: 'AutoBackup2.RuntimeLog',
            timeline: 'AutoBackup2.Timeline',
        },
        stores: {
            backups: 'backups',
            payloads: 'payloads',
            requests: 'requests',
            firstExports: 'firstExports',
            logEvents: 'events',
            logEnvironments: 'environments',
        },
        localKeys: {
            settings: 'AutoBackup2.RuntimeSettings',
            selection: 'AutoBackup2.selection',
            tablePrefs: 'AutoBackup2.table',
        },
        globals: {
            backup: 'AutoBackup2Backup',
            rewind: 'AutoBackup2Rewind',
        },
        legacyDemo: {
            dbName: 'DoLAutoBackup',
            storeName: 'backups',
            localKey: 'dolAutoBackup.backups.v1',
            globalName: 'DolAutoBackup',
        },
        protocol: {
            archiveFormat: 1,
            timelineKind: 'ab2-timeline-v1',
            recordFormat: 1,
            idbCopyKind: 'ab2-idb-copy-v1',
            saveKind: 'save',
            modKind: 'mod',
            zipFormatVersion: 'zip32-store-utf8-v1',
        },
    },

    CATEGORIES: AB2_CATEGORIES,
    CATEGORY_LIST: AB2_CATEGORY_LIST,
    SAVED_ONLY_CATEGORIES: [
        AB2_CATEGORIES.NATIVE_SLOTS,
        AB2_CATEGORIES.IMPLICIT_LIBRARY,
        AB2_CATEGORIES.LOADED_LIBRARY,
    ],

    LIBRARIES: {
        LOADED: 'loaded',
        IMPLICIT: 'implicit',
    },

    MOD_STATUS: {
        MATCH: 0,
        MISSING: 1,
        VERSION_DIFF: 2,
        ORDER_DIFF: 3,
        LABELS: ['一致', '未安装', '版本不同', '顺序不同'],
    },

    BUDGETS: {
        timeline: {anchorInterval:8, lowWatermark:2, refillBatch:4, cacheFrames:1000,
            cacheBytes:134217728, maxReads:2000, maxBytes:67108864, maxMs:60000, delayMs:80, blockedPollMs:250},
        timelineLimits: {anchorInterval:64, lowWatermark:20, refillBatch:32, cacheFrames:10000,
            cacheBytes:1073741824, maxReads:20000, maxBytes:1073741824, maxMs:600000, delayMs:60000, blockedPollMs:60000},
        medium: {
            maxEntries: 4096,
            maxEntryBytes: 268435456,
            maxArchiveBytes: 536870912,
            maxMs: 120000,
        },
        demo: {
            page: 10,
            bytes: 16777216,
            document: 67108864,
        },
        limits: {
            maxEntries: 65535,
            maxEntryBytes: 1073741824,
            maxArchiveBytes: 1073741824,
            maxMs: 600000,
            demoPage: 1000,
            demoBytes: 1073741824,
            demoDocument: 1073741824,
            zipNameBytes: 1024,
            idbGraphMaxDepth: 128,
            idbGraphDefaultNodes: 1000000,
            idbGraphMaxNodes: 16000000,
            tablePageSizeDefault: 10,
            tablePageSizeMax: 200,
        },
        audit: {
            flushIntervalMs: 5000,
            queueMaxEntries: 1000,
            queueMaxBytes: 8388608,
            exportMaxEntries: 20000,
            exportMaxBytes: 16777216,
        },
    },

    AUDIT: {
        module: 'backup',
        writeScope: 'backup|M2',
        legacyScopes: ['backup|M1'],
        scopePrefix: 'backup|',
    },
});
