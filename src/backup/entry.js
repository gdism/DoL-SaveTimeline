function createBackupModule(adapter) {
    let disposed = false;
    return Object.freeze({
        version: '0.1.0-m0',
        status: function () {
            return ok({ module: 'backup', phase: disposed ? 'disposed' : 'm0-interface-check', implemented: ['capability-inspection'] });
        },
        inspectGame: function () {
            return disposed ? failure('MODULE_DISPOSED', 'probe') : adapter.probe();
        },
        dispose: function () { disposed = true; }
    });
}
