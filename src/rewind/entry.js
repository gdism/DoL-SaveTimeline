function createRewindModule(adapter,host) {
    let disposed = false;
    const momentCodec=host?createMomentCodec(host):null;
    const deltaCodec=host?createMomentDeltaCodec(host):null;
    const replayContextCodec=host?createReplayContextCodec(host):null;
    let operations,recoveryService,timelineService,recorder,entryRecoveryService;
    const snapshotCodec=host?createSessionSnapshotCodec(host):null;
    function session(){if(disposed)return failure('MODULE_DISPOSED','operation-session');if(!operations?.ok)operations=acquireOperationSession(host||{},'rewind');return operations;}
    function recovery(){if(!recoveryService)recoveryService=createRecoveryService(host,'rewind',snapshotCodec,session);return recoveryService;}
    function timeline(){if(!timelineService)timelineService=createTimelineService(host||{JSON:JSON},session,()=>recovery().pending());return timelineService;}
    function recording(){if(!recorder)recorder=createTimelineRecorder(host||{},timeline(),session);return recorder;}
    function entryRecovery(){if(!entryRecoveryService)entryRecoveryService=createRecoveryService(host,'rewind',snapshotCodec,session,undefined,createNativeEntryApplication(host,snapshotCodec));return entryRecoveryService;}
    async function prepareTimelineRestore(nodeId,options){
        if(disposed)return failure('MODULE_DISPOSED','prepare-timeline-restore');const window=await timeline().readReplayWindow(nodeId,options);if(!window.ok)return window;
        if(disposed||options?.signal?.aborted)return failure(disposed?'MODULE_DISPOSED':'CANCELLED','prepare-timeline-restore');return entryRecovery().prepareRestore(window.value.wire,options);
    }
    return Object.freeze({
        version: '0.1.0-m0',
        status: function () {
            return ok({ module: 'rewind', phase: disposed ? 'disposed' : 'p3-explicit-native-step-producer', implemented: ['capability-inspection','explicit-single-moment-codec','complete-session-snapshot','explicit-protected-session-restore','pure-native-moment-delta','explicit-timeline-source-and-capture','verified-timeline-storage','explicitly-started-automatic-native-step-recording'] });
        },
        inspectGame: function () {
            return disposed ? failure('MODULE_DISPOSED', 'probe') : adapter.probe();
        },
        captureMoment: function(){return disposed?failure('MODULE_DISPOSED','capture-moment'):momentCodec?momentCodec.capture():failure('ENGINE_UNSUPPORTED','capture-moment');},
        decodeMoment: function(wire){return disposed?failure('MODULE_DISPOSED','decode-moment'):momentCodec?momentCodec.decode(wire):failure('ENGINE_UNSUPPORTED','decode-moment');},
        createMomentDelta: function(baseWire,targetWire){return disposed?failure('MODULE_DISPOSED','create-moment-delta'):deltaCodec?deltaCodec.create(baseWire,targetWire):failure('ENGINE_UNSUPPORTED','create-moment-delta');},
        applyMomentDelta: function(baseWire,deltaWire){return disposed?failure('MODULE_DISPOSED','apply-moment-delta'):deltaCodec?deltaCodec.apply(baseWire,deltaWire):failure('ENGINE_UNSUPPORTED','apply-moment-delta');},
        captureReplayContext: function(rootWire){return disposed?failure('MODULE_DISPOSED','capture-replay-context'):replayContextCodec?replayContextCodec.capture(rootWire):failure('ENGINE_UNSUPPORTED','capture-replay-context');},
        decodeReplayContext: function(wire,rootWire){return disposed?failure('MODULE_DISPOSED','decode-replay-context'):replayContextCodec?replayContextCodec.decode(wire,rootWire):failure('ENGINE_UNSUPPORTED','decode-replay-context');},
        createTimelineSource: function(options){return disposed?failure('MODULE_DISPOSED','create-timeline-source'):timeline().create(options);},
        initializeTimelineSource: function(writer,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','initialize-timeline-source')):timeline().initialize(writer,options);},
        captureTimelineMoment: function(writer,options){return disposed?failure('MODULE_DISPOSED','capture-timeline-moment'):timeline().capture(writer,options);},
        appendTimelineCapture: function(writer,capture,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','append-timeline-capture')):timeline().append(writer,capture,options);},
        inspectTimelineSource: function(writer,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','inspect-timeline-source')):timeline().inspectSource(writer,options);},
        inspectTimelineNode: function(nodeId,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','inspect-timeline-node')):timeline().inspectNode(nodeId,options);},
        readTimelineNode: function(nodeId,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','read-timeline-node')):timeline().reconstruct(nodeId,options);},
        readTimelineReplayContext: function(rootNodeId,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','read-timeline-replay-context')):timeline().readReplayContext(rootNodeId,options);},
        readTimelineReplayWindow: function(nodeId,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','read-native-replay-window')):timeline().readReplayWindow(nodeId,options);},
        prepareTimelineRestore: prepareTimelineRestore,
        applyTimelineRestore: function(operationId,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','apply-timeline-restore')):entryRecovery().applyRestore(operationId,options);},
        retryTimelineRestorePreparation: function(operationId,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','retry-timeline-restore')):entryRecovery().retry(operationId,options);},
        releaseTimelineRestorePreparation: function(operationId){return disposed?failure('MODULE_DISPOSED','release-timeline-restore'):entryRecovery().release(operationId);},
        readCapturedTimelineMoment: function(writer,capture,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','read-captured-timeline-moment')):timeline().readCapture(writer,capture,options);},
        closeTimelineWriter: function(writer,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','close-timeline-writer')):timeline().close(writer,options);},
        startTimelineRecording: function(){return disposed?failure('MODULE_DISPOSED','timeline-recording'):recording().start();},
        inspectTimelineRecording: function(handle){return disposed?failure('MODULE_DISPOSED','timeline-recording'):recording().inspect(handle);},
        cancelTimelineRecording: function(handle){return disposed?failure('MODULE_DISPOSED','timeline-recording'):recording().cancel(handle);},
        retryTimelineRecording: function(handle){return disposed?failure('MODULE_DISPOSED','timeline-recording'):recording().retry(handle);},
        readPendingTimelineCapture: function(handle,nodeId,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','timeline-recording')):recording().readPending(handle,nodeId,options);},
        inspectCoordination: function(){const s=session();return s.ok?s.value.inspect():s;},
        captureSessionSnapshot: function(){return disposed?failure('MODULE_DISPOSED','capture-session'):snapshotCodec?snapshotCodec.capture():failure('ENGINE_UNSUPPORTED','capture-session');},
        decodeSessionSnapshot: function(wire){return disposed?failure('MODULE_DISPOSED','decode-session'):snapshotCodec?snapshotCodec.decode(wire):failure('ENGINE_UNSUPPORTED','decode-session');},
        prepareSessionRestore: function(wire,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','prepare-session-restore')):recovery().prepareRestore(wire,options);},
        applySessionRestore: function(operationId,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','apply-session-restore')):recovery().applyRestore(operationId,options);},
        inspectPendingRecovery: function(){return disposed?Promise.resolve(failure('MODULE_DISPOSED','inspect-pending-recovery')):recovery().pending();},
        prepareSafetyCopy: function(options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','prepare-safety-copy')):recovery().prepare(options);},
        retrySafetyCopy: function(operationId,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','retry-safety-copy')):recovery().retry(operationId,options);},
        readSafetyCopy: function(operationId,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','read-safety-copy')):recovery().read(operationId,options);},
        inspectRecoveryJob: function(operationId){return disposed?Promise.resolve(failure('MODULE_DISPOSED','inspect-recovery-job')):recovery().inspect(operationId);},
        releaseSafetyPreparation: function(operationId){return disposed?failure('MODULE_DISPOSED','release-safety-preparation'):recovery().release(operationId);},
        dispose: function () { disposed = true; recorder?.dispose(); timelineService?.dispose(); entryRecoveryService?.dispose(); recoveryService?.dispose(); operations?.value?.dispose(); }
    });
}
