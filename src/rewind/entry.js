function createRewindModule(adapter,host) {
    let disposed = false;
    const momentCodec=host?createMomentCodec(host):null;
    let operations;
    const snapshotCodec=host?createSessionSnapshotCodec(host):null;
    return Object.freeze({
        version: '0.1.0-m0',
        status: function () {
            return ok({ module: 'rewind', phase: disposed ? 'disposed' : 'p1-moment-codec', implemented: ['capability-inspection','explicit-single-moment-codec'] });
        },
        inspectGame: function () {
            return disposed ? failure('MODULE_DISPOSED', 'probe') : adapter.probe();
        },
        captureMoment: function(){return disposed?failure('MODULE_DISPOSED','capture-moment'):momentCodec?momentCodec.capture():failure('ENGINE_UNSUPPORTED','capture-moment');},
        decodeMoment: function(wire){return disposed?failure('MODULE_DISPOSED','decode-moment'):momentCodec?momentCodec.decode(wire):failure('ENGINE_UNSUPPORTED','decode-moment');},
        inspectCoordination: function(){if(disposed)return failure('MODULE_DISPOSED','operation-session');if(!operations?.ok)operations=acquireOperationSession(host||{},'rewind');return operations.ok?operations.value.inspect():operations;},
        captureSessionSnapshot: function(){return disposed?failure('MODULE_DISPOSED','capture-session'):snapshotCodec?snapshotCodec.capture():failure('ENGINE_UNSUPPORTED','capture-session');},
        decodeSessionSnapshot: function(wire){return disposed?failure('MODULE_DISPOSED','decode-session'):snapshotCodec?snapshotCodec.decode(wire):failure('ENGINE_UNSUPPORTED','decode-session');},
        dispose: function () { disposed = true; operations?.value?.dispose(); }
    });
}
