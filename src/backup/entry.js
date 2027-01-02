// @ts-check

/**
 * Optionally announce SaveTimeline's locked databases and localStorage keys
 * to compatible third-party backup frameworks (zero mandatory dependency).
 * @param {any} host
 * @param {typeof AB2_CONSTANTS} constants
 * @param {(stage: string, code: string, detail?: Record<string, any>) => void} log
 * @returns {boolean}
 */
function registerThirdPartyBackupMapping(host, constants, log) {
    const register = host?.AdvancedBackup?.mapping?.register;
    if (typeof register !== 'function') {
        return false;
    }
    try {
        register({
            modId: constants.BRAND.name,
            modName: constants.BRAND.displayTitle,
            indexedDB: Object.values(constants.STORAGE.databases),
            localStorage: Object.values(constants.STORAGE.localKeys),
        });
        log('mapping', 'registered', {
            target: 'AdvancedBackup',
            message: '已向第三方备份框架申报数据归属',
        });
        return true;
    } catch (error) {
        const err = /** @type {Error} */ (error);
        log('mapping', 'failed', {
            target: 'AdvancedBackup',
            message: String(err?.message || err),
        });
        return false;
    }
}

/**
 * Assemble the fixed layered public API namespace for SaveTimeline:
 * { constants, game, store, service, shell, hooks, audit, timeline: null }.
 */
function mountBackup() {
    const constants = AB2_CONSTANTS;
    const backupGlobal = constants.STORAGE.globals.backup;
    const rewindGlobal = constants.STORAGE.globals.rewind;

    if(window[backupGlobal]){
        // An older installed profile may have mounted before this restore shell.
        if(!window[backupGlobal].service.historySources && window.modUtils?.getModListNameNoAlias?.().includes(RESTORE_SHELL))
            setTimeout(()=>detectFullRestore(window,window[backupGlobal]).catch(e=>console.error('[FullRestore]',e)),0);
        return;
    }
    if (!window.SugarCube?.State || !document.querySelector('#ui-bar-body')) {
        return;
    }

    try {
        const game = createCurrent(window);
        const store = createBackupStore(window);
        /** @type {Record<string, any>} */
        const hooks = {};

        let operationId = crypto.randomUUID();
        let loggingEnabled = true;

        const rawAudit = createAudit(window, () => loggingEnabled);
        /**
         * @param {string} stage
         * @param {string} code
         * @param {Record<string, any>} [detail]
         */
        const auditLog = (stage, code, detail) => rawAudit.log(stage, code, operationId, detail);
        const cloud = createCloud(auditLog);

        const audit = Object.freeze({
            log: auditLog, exportLog: rawAudit.log,
            list: rawAudit.list,
            flush: rawAudit.flush,
            cloud,
            /** @param {string} id */
            setOperationId(id) {
                operationId = id;
            },
            getOperationId() {
                return operationId;
            },
        });

        const service = createBackupService({
            host: window,
            game,
            store,
            log: auditLog,
            constants,
            listLogs: rawAudit.list,
        });

        service.onSettingsChange(next => {
            loggingEnabled = next.logging !== false;
        });

        /**
         * Fixed layered API contract. No module may attach ad-hoc properties via Object.assign(api, ...).
         * `timeline` is filled only by a separately bundled timeline controller.
         */
        const api = {
            constants,
            game,
            store,
            service,
            /** @type {any} */
            shell: null,
            hooks,
            audit,
            /** @type {any} */
            timeline: null,

            // Explicit backward-compatible delegates for 0.5.1 regression scripts and callers.
            get budget() {
                return service.budget;
            },
            settings() {
                return service.getSettings();
            },
            /**
             * @param {any} data
             * @param {boolean} [persist]
             */
            applySettings(data, persist) {
                return service.applySettings(data, {
                    persist,
                    normalizeLayout: api.shell.normalizeLayout,
                });
            },
            readFirstExportRecord() {
                return service.readFirstExportRecord();
            },
        };

        api.shell = installAutoBackupShell(window, api, hooks);
        service.setLayoutNormalizer(api.shell.normalizeLayout);
        service.onSettingsChange(next => {
            api.shell.configure(next.layout);
        });

        window[backupGlobal] = api;
        installActions(api);
        setTimeout(()=>detectFullRestore(window,api).catch(e=>console.error('[FullRestore]',e)),0);
        registerThirdPartyBackupMapping(window, constants, auditLog);

        if (window[rewindGlobal]) {
            api.shell.slots.rewindAbsent.textContent = constants.BRAND.timelineStatus;
        }
    } catch (e) {
        const err = /** @type {Error} */ (e);
        window.abBootError = err.stack;
        console.error(err);
    }
}

if (window.jQuery) {
    window.jQuery(document).one(':storyready.ab2', mountBackup);
}
window.addEventListener('load', mountBackup, { once: true });
mountBackup();
