function createBackupModule(adapter, services, host) {
    let disposed = false;
    let ui;
    const api = Object.freeze({
        version: '0.1.0-m0',
        status: function () {
            return ok({ module: 'backup', phase: disposed ? 'disposed' : 'm1-content-selection', implemented: ['capability-inspection', 'pure-native-save-capture', 'read-only-slot-reader', 'verified-native-library', 'native-download', 'ordered-mod-collection', 'selected-full-archive', 'advanced-content-selection'] });
        },
        inspectGame: function () {
            return disposed ? failure('MODULE_DISPOSED', 'probe') : adapter.probe();
        },
        captureNativeSave: function (policy) {
            return disposed ? failure('MODULE_DISPOSED', 'capture') : adapter.createSaveCodec().captureCurrent(policy);
        },
        enumerateSlots: function (backends) {
            return disposed ? Promise.resolve(failure('MODULE_DISPOSED', 'enumerate-slots')) : adapter.createSlotReader().enumerate(backends);
        },
        readSlot: function (slotRef, expectedRevision) {
            return disposed ? Promise.resolve(failure('MODULE_DISPOSED', 'read-slot')) : adapter.createSlotReader().read(slotRef, expectedRevision);
        },
        inspectMods: function () { return services.inspectMods(); },
        collectMods: function (request, options) { return services.collectMods(request, options); },
        storeNativeSave: function (request, options) { return services.save(request, options); },
        listImplicit: function (query) { return services.list(query); },
        readImplicit: function (backupId) { return services.read(backupId); },
        prepareNativeExport: function (backupId) { return services.prepare(backupId); },
        requestNativeDownload: function (handle) { return services.download(handle); },
        releaseNativeExport: function (handle) { return services.release(handle); },
        prepareFullExport: function (request, options) { return services.prepareFull(request, options); },
        requestExportDownload: function (handle) { return services.download(handle); },
        releaseExport: function (handle) { return services.release(handle); },
        dispose: function () { disposed = true; ui?.dispose(); services.dispose(); }
    });
    if (host) ui = installBackupUI(host, api);
    return api;
}
