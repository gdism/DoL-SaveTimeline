function createBackupModule(adapter) {
    let disposed = false;
    return Object.freeze({
        version: '0.1.0-m0',
        status: function () {
            return ok({ module: 'backup', phase: disposed ? 'disposed' : 'm0-interface-check', implemented: ['capability-inspection', 'pure-native-save-capture'] });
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
        dispose: function () { disposed = true; }
    });
}
