function createRewindModule(adapter,host,options) {
    let persistentRuntimeReplacement,persistentRuntimePublication,persistentRuntimeCapture,runtimeConfigurationStartup,runtimeActivation,runtimeApplication,automaticRuntimeApplication,historicalRuntimeApplication,policyApplication,cacheApplication,loggingApplication,runtimeSettings,liveTimelinePublication,liveTimelineService,runtimeConfigurationPublication,exportPublication,automaticLogs,runtimeConfiguration;
    let disposed = false,timelinePolicy=defaultTimelinePolicy(),timelinePolicyGeneration=0;
    const momentCodec=host?createMomentCodec(host):null;
    const deltaCodec=host?createMomentDeltaCodec(host):null;
    const replayContextCodec=host?createReplayContextCodec(host):null;
    let configurationApplication,configurationService,preheatService,restoreUIService,historicalPacingService,historicalBackgroundService,automaticHistoricalService;
    let normalTimelineCompletionService,storedTimelineDownloadsService,storedNormalTimelineArchiveService,timelineArchiveImportService,normalTimelineArchiveService,timelineAttachmentPersistenceService,timelineAttachmentService,normalChainBindingService,timelineCompressionService,frozenTimelineService,timelineSnapshotService,operations,recoveryService,timelineService,recorder,entryRecoveryService,historyService,startupService,historySlotService,historyBackupService,historyBatchService,historyInventoryService,historyInventoryExtractionService,runtimeDiagnosticsService;
    const restoreReferences=new Map(),restoreForks=new Map();
    const snapshotCodec=host?createSessionSnapshotCodec(host):null;
    function runtimeFacts(){const r=startupService?.inspect(),a=r?.ok?r.value:null,c=a?.currentRecording,q=a?.queues?.totals;return {phase:a?.phase||'not-started',enabled:!!a?.enabled,problemCode:a?.problem?.code||null,profileId:c?.profileId||null,branchId:c?.branchId||null,captured:q?.captured||0,pending:q?.pending||0,verified:q?.verified||0,inFlight:!!q?.inFlightQueues,realtimeBusy:!!recorder?.hasPendingWork(),currentQueueOldestPendingAgeMs:c?.oldestPendingAgeMs||0,queueRanges:(a?.queues?.rows||[]).slice(0,10).map(row=>({profileId:row.profileId,branchId:row.branchId,pending:row.pending,firstPending:row.firstPending,lastPending:row.lastPending,lastVerified:row.lastVerified,problemCode:row.problem?.code||null})),queueRangesOmitted:Math.max(0,(q?.queues||0)-10),pendingLogicalInputBytes:q?.pendingLogicalInputUtf16Bytes||0,lastAvailable:c?.lastVerified||null,captureMs:c?.captureMs||null,commitMs:c?.commitMs||null,historical:historicalFacts()};}
    function historicalFacts(){const s=automaticHistoricalService?.inspect().value,c=s?.current,v=c?.current;return {phase:s?.phase||'inactive',enabled:!!s?.enabled,hasExplicitParameters:!!s?.hasExplicitParameters,missingParameters:s?.missingParameters||[],parameters:s?.parameters||null,problemCode:s?.problem?.code||null,processing:!!c?.processing,inFlight:!!c?.inFlight,observedSources:c?.inventoryObservation?.observed??v?.observed??0,completedSources:v?.completedSources||0,verifiedEntries:v?.verifiedEntries||0,reusedSources:v?.reusedSources||0,delayMs:historicalPacingService?.inspect().value.delayMs??100};}
    function autoLogs(){return automaticLogs||(automaticLogs=createAutomaticRuntimeLogging(host||{},runtimeDiagnostics,'rewind'));}
    function runtimeDiagnostics(){if(!runtimeDiagnosticsService)runtimeDiagnosticsService=createRuntimeDiagnostics(host||{},runtimeFacts);return runtimeDiagnosticsService;}
    function diagnosticEvent(kind,details){try{runtimeDiagnosticsService?.record(kind,details);}catch(_){}}
    const timelineOperationAudit=createTimelineOperationAudit(host||{},diagnosticEvent);
    function session(){if(disposed)return failure('MODULE_DISPOSED','operation-session');if(!operations?.ok)operations=acquireOperationSession(host||{},'rewind');return operations;}
    function recovery(){if(!recoveryService)recoveryService=createRecoveryService(host,'rewind',snapshotCodec,session);return recoveryService;}
    function timeline(){if(!timelineService){timelineService=createTimelineService(host||{JSON:JSON},session,()=>recovery().pending(),undefined,()=>({value:timelinePolicy,generation:timelinePolicyGeneration}));timelineService.configureCache(defaultVerifiedTimelineCacheLimits());}return timelineService;}
    function recording(){if(!recorder)recorder=createTimelineRecorder(host||{},timeline(),session,diagnosticEvent);return recorder;}
    function startup(){if(!startupService)startupService=createTimelineStartup(host||{},recording,diagnosticEvent);return startupService;}
    function historicalPacing(){return historicalPacingService||(historicalPacingService=createHistoricalPacing());}
    function histories(){if(!historyService)historyService=createHistoryExtractionService(host||{},session,()=>!!recorder?.hasPendingWork(),undefined,()=>({value:timelinePolicy,generation:timelinePolicyGeneration}),()=>historicalPacing().inspect().value);return historyService;}
    function normalCompletion(){return normalTimelineCompletionService||(normalTimelineCompletionService=createNormalTimelineCompletion(host||{},()=>disposed,()=>!!recorder?.hasPendingWork(),session,{copyBudgets:b=>timelineAttachments().copyBudgets(b),readStored:(s,b,o)=>attachmentPersistence().read(s,b,o),completeNormal:options?.historicalBackups?.completeAttachment}));}
    function timelineDownloads(){return storedTimelineDownloadsService||(storedTimelineDownloadsService=createStoredTimelineDownloads(host||{},(s,b,z,o)=>storedTimelineArchive().build(s,b,z,o)));}
    function storedTimelineArchive(){return storedNormalTimelineArchiveService||(storedNormalTimelineArchiveService=createStoredNormalTimelineArchive(host||{},()=>disposed,()=>!!recorder?.hasPendingWork(),session,{copyBudgets:b=>timelineAttachments().copyBudgets(b),readStored:(s,b,o)=>attachmentPersistence().read(s,b,o),readNormal:options?.historicalBackups?.read?(id,o)=>options.historicalBackups.read(id,o):undefined,build:(w,n,b,z,o)=>timelineArchive().build(w,n,b,z,o)}));}
    function timelineImporter(){return timelineArchiveImportService||(timelineArchiveImportService=createTimelineArchiveImport(host||{},()=>disposed,()=>!!recorder?.hasPendingWork(),session,{copyBudgets:b=>timelineAttachments().copyBudgets(b),inspect:(v,b,z,o)=>timelineArchive().inspect(v,b,z,o),verifyLive:(w,b,o)=>liveTimeline().verify(w,b,o),decode:(w,b,o)=>timelineCompression().decode(w,b,o)}));}
    function timelineArchive(){return normalTimelineArchiveService||(normalTimelineArchiveService=createNormalTimelineArchive(host||{},()=>disposed,()=>!!recorder?.hasPendingWork(),timelineAttachments()));}
    function attachmentPersistence(){return timelineAttachmentPersistenceService||(timelineAttachmentPersistenceService=createTimelineAttachmentPersistence(host||{},()=>disposed,()=>!!recorder?.hasPendingWork(),{copyBudgets:b=>timelineAttachments().copyBudgets(b),verify:(w,n,b,o)=>timelineAttachments().verify(w,n,b,o),readNormal:options?.historicalBackups?.read?(id,o)=>options.historicalBackups.read(id,o):undefined}));}
    function storedRuntime(){return runtimeSettings||(runtimeSettings=createRuntimeConfigurationStorage(host||{},'rewind',()=>disposed));}
    function liveTimeline(){return liveTimelineService||(liveTimelineService=createLiveTimelineArchive(host||{},()=>disposed,()=>!!recorder?.hasPendingWork(),{captureCutoff:(b,f,o)=>timelineSnapshots().captureCutoff(b,f,o),open:(...a)=>frozenTimelines().open(...a),audit:(...a)=>frozenTimelines().audit(...a),release:r=>frozenTimelines().release(r),encode:(...a)=>timelineCompression().encode(...a),decode:(...a)=>timelineCompression().decode(...a)}));}
    function timelineAttachments(){return timelineAttachmentService||(timelineAttachmentService=createTimelineAttachment(host||{},()=>disposed,()=>!!recorder?.hasPendingWork(),{
        captureCutoff:(b,f,o)=>timelineSnapshots().captureCutoff(b,f,o),open:(w,b,o)=>frozenTimelines().open(w,b,o),audit:(r,o)=>frozenTimelines().audit(r,o),release:r=>frozenTimelines().release(r),
        encode:(w,b,o)=>timelineCompression().encode(w,b,o),decode:(w,b,o)=>timelineCompression().decode(w,b,o),prepareBinding:(s,w,b,o)=>normalChainBindings().prepare(s,w,b,o),verifyBinding:(w,n,c,b,o)=>normalChainBindings().verify(w,n,c,b,o)}));}
    function normalChainBindings(){return normalChainBindingService||(normalChainBindingService=createNormalChainBinding(host||{},()=>disposed,()=>!!recorder?.hasPendingWork(),options?.historicalBackups?.read?(id,o)=>options.historicalBackups.read(id,o):undefined));}
    function timelineCompression(){return timelineCompressionService||(timelineCompressionService=createTimelineCompression(host||{},()=>disposed,()=>!!recorder?.hasPendingWork()));}
    function frozenTimelines(){return frozenTimelineService||(frozenTimelineService=createFrozenTimelineService(host||{},()=>disposed,()=>!!recorder?.hasPendingWork()));}
    function timelineSnapshots(){return timelineSnapshotService||(timelineSnapshotService=createTimelineSnapshotService(host||{},session,()=>!!recorder?.hasPendingWork(),undefined,budget=>{const r=recording().captureFrontier(budget);if(!r.ok)return r;try{return ok(r.value.snapshot);}finally{recording().releaseFrontier(r.value.frontier);}}));}
    function historyBackups(){if(!historyBackupService)historyBackupService=createHistoryBackupSource(host||{},()=>disposed,histories,options?.historicalBackups);return historyBackupService;}
    function historySlots(){if(!historySlotService)historySlotService=createHistorySlotSource(host||{},()=>disposed,histories);return historySlotService;}
    function historyBatches(){if(!historyBatchService)historyBatchService=createHistoryBatch(host||{},()=>disposed,session,histories,{slot:(s,b,o)=>historySlots().start(s.slotRef,s.revision,b,o),implicit:(s,b,o)=>historyBackups().start(s.selection,b,o)},()=>!!recorder?.hasPendingWork());return historyBatchService;}
    function inventories(){if(!historyInventoryService)historyInventoryService=createHistoryInventory(host||{},()=>disposed,session,()=>!!recorder?.hasPendingWork(),historyBackups);return historyInventoryService;}
    function inventoryExtractions(){if(!historyInventoryExtractionService)historyInventoryExtractionService=createHistoryInventoryExtraction(host||{},()=>disposed,session,inventories,historyBatches,()=>!!recorder?.hasPendingWork(),timeline,(s,b,o)=>s.kind==='slot'?historySlots().verify(s.slotRef,s.revision,b,o):historyBackups().verify(s.selection,b,o));return historyInventoryExtractionService;}
    function historicalBackground(){if(!historicalBackgroundService)historicalBackgroundService=createHistoricalBackground(host||{},()=>disposed,session,inventories,inventoryExtractions,()=>!!recorder?.hasPendingWork(),diagnosticEvent);return historicalBackgroundService;}
    function configurationApplier(){return configurationApplication||(configurationApplication=createHistoricalConfigurationApplication(host||{},()=>disposed,options=>configurations().read(options),apiForRestoreUI,session,diagnosticEvent));}
    function configurations(){return configurationService||(configurationService=createHistoricalConfiguration(host||{},()=>disposed,()=>({historicalDelayMs:historicalPacing().inspect().value.delayMs,automaticHistoricalParameters:automaticHistorical().inspect().value.parameters}),session,undefined,diagnosticEvent));}
    function preheats(){return preheatService||(preheatService=createTimelinePreheat(host||{},()=>disposed,session,timeline,()=>!!recorder?.hasPendingWork(),diagnosticEvent));}
    function automaticHistorical(){if(!automaticHistoricalService)automaticHistoricalService=createHistoricalBackgroundStartup(host||{},()=>disposed,historicalBackground,diagnosticEvent);return automaticHistoricalService;}
    function entryRecovery(){if(!entryRecoveryService)entryRecoveryService=createRecoveryService(host,'rewind',snapshotCodec,session,undefined,createNativeEntryApplication(host,snapshotCodec),{
        beforeFinalCheck:()=>timeline().checkMutationReadiness(),
        afterVerifiedApply:info=>{const ref=restoreReferences.get(info.operationId);if(!ref)return failure('OPERATION_INVALID','observe-restored-fork');const observed=recording().forkFromRestore(ref.node,ref.entryWire,info.operationId);if(observed.ok)restoreForks.set(info.operationId,observed.value.recording);return observed;}
    });return entryRecoveryService;}
    async function prepareTimelineRestore(nodeId,options){
        if(disposed)return failure('MODULE_DISPOSED','prepare-timeline-restore');const window=await timeline().readReplayWindow(nodeId,options);if(!window.ok)return window;
        if(disposed||options?.signal?.aborted)return failure(disposed?'MODULE_DISPOSED':'CANCELLED','prepare-timeline-restore');const prepared=await entryRecovery().prepareRestore(window.value.wire,options),operationId=prepared.ok?prepared.value.operationId:prepared.details?.operationId;
        if(prepared.ok)Object.assign(prepared.value,{targetRecordSha256:window.value.target.recordSha256,targetResultSha256:window.value.target.resultSha256});
        if(operationId&&!disposed){const artifact=createDataTools(host.JSON).parse(window.value.wire);restoreReferences.set(operationId,{node:window.value.target,entryWire:artifact.native.frames[artifact.native.index]});}return prepared;
    }
    async function applyTimelineRestore(operationId,options){
        if(disposed)return failure('MODULE_DISPOSED','apply-timeline-restore');const result=await entryRecovery().applyRestore(operationId,options),facts=result.ok?result.value:result.details;
        if(!result.ok&&!Object.hasOwn(facts,'applicationAttempted'))return result;
        const fork=restoreForks.get(operationId);restoreReferences.delete(operationId);restoreForks.delete(operationId);
        if(!fork)return result;
        facts.recording=fork;
        if(!result.ok||!facts.receiptVerified){recording().cancel(fork);facts.forkPublicationHeld=true;facts.recordingCaptureReady=false;return result;}
        const activated=await recording().activateRestoredFork(fork);
        if(activated.ok)Object.assign(facts,activated.value);
        else{facts.recordingContinuationReady=false;facts.branchCreated=false;facts.branchInitializationCommitted=!!activated.details?.committed;facts.recordingCaptureReady=!!recording().inspect(fork).value?.capturing;facts.recordingError={code:activated.code,reason:activated.details?.reason||'Fork initialization unverified'};result.warnings.push({code:'FORK_INITIALIZATION_PENDING',reason:activated.details?.reason||activated.code});}
        return result;
    }
    function configureTimelineCache(value){
        if(disposed)return failure('MODULE_DISPOSED','timeline-cache');
        try{if(!host?.Engine?.isIdle?.())return failure('ENGINE_NOT_IDLE','timeline-cache');const acquired=session();if(!acquired.ok)return acquired;const state=acquired.value.inspect();if(!state.ok)return state;if(state.value.activeMutation||state.value.recoveryPending)return failure(state.value.recoveryPending?'RECOVERY_PENDING':'OPERATION_BUSY','timeline-cache');const configured=timeline().configureCache(resolveVerifiedTimelineCacheLimits(value));diagnosticEvent('timeline-cache-changed',configured);return ok(configured);}catch(e){return failure(e.code||'REQUEST_INVALID','timeline-cache',{reason:e.message});}
    }
    function historicalRuntimeState(){const owner=session();if(!owner.ok)throw Object.assign(Error(owner.details?.reason||owner.code),{code:owner.code});const state=owner.value.inspect();if(!state.ok)throw Object.assign(Error(state.details?.reason||state.code),{code:state.code});const p=historicalPacing().inspect().value,a=automaticHistorical().inspect().value;return {settings:{historicalDelayMs:p.delayMs,automaticHistoricalParameters:a.parameters},pacingGeneration:p.generation,enabled:a.enabled,phase:a.phase,backgroundPresent:!!a.background,ownerId:state.value.ownerId,ownerDisposed:!!state.value.disposed,activeMutation:!!state.value.activeMutation,recoveryPending:!!state.value.recoveryPending};}
    function runtimeSettingsSnapshot(){const a=autoLogs().inspect().value,h=automaticHistorical().inspect().value;return {logging:{...runtimeDiagnostics().configuration(),automatic:a.enabled,intervalMs:a.intervalMs},rewind:{historical:{historicalDelayMs:historicalPacing().inspect().value.delayMs,automaticHistoricalParameters:h.parameters},timelinePolicy:copyTimelinePolicy(timelinePolicy),verifiedCache:timelineService?timelineService.inspectCache().limits:defaultVerifiedTimelineCacheLimits(),automaticRecording:!!startupService?.inspect().value?.enabled,automaticHistorical:!!h.enabled}};}
    function automaticRuntimeState(){const owner=session();if(!owner.ok)throw Object.assign(Error(owner.code),{code:owner.code});const state=owner.value.inspect();if(!state.ok)throw Object.assign(Error(state.code),{code:state.code});const s=startupService?.inspect().value,h=automaticHistorical().inspect().value;return {automaticRecording:!!s?.enabled,automaticHistorical:!!h.enabled,recordingPhase:s?.phase||'inactive',historicalPhase:h.phase,historicalInFlight:!!h.current?.inFlight,queues:recorder?.inspectOwnedWork()||{pending:0,inFlight:0,uninitialized:0,heldForReceipt:0},ownerId:state.value.ownerId,ownerDisposed:!!state.value.disposed,activeMutation:!!state.value.activeMutation,recoveryPending:!!state.value.recoveryPending};}
    function applyAutomaticRuntimeFlags(flags){
        let historicalBackgroundReleased=false,recordingRestarted=false;const h=automaticHistorical().inspect().value;
        if(!flags.automaticHistorical){if(h.enabled){const stopped=automaticHistorical().cancel();if(!stopped.ok)return stopped;}if(h.background||h.phase==='cancelled'){const released=automaticHistorical().release();if(!released.ok)return released;historicalBackgroundReleased=true;}}
        else if(!h.enabled){if(h.background||h.phase==='cancelled'){const released=automaticHistorical().release();if(!released.ok)return released;historicalBackgroundReleased=true;}const started=automaticHistorical().enable();if(!started.ok)return started;}
        const s=startupService?.inspect().value;
        if(!flags.automaticRecording&&s?.enabled){const stopped=startupService.cancel();if(!stopped.ok)return stopped;}
        else if(flags.automaticRecording&&!s?.enabled){if(startupService&&s.phase==='cancelled'){startupService.dispose();startupService=null;recordingRestarted=true;}const started=startup().enable();if(!started.ok)return started;}
        const after=automaticRuntimeState();return ok({historicalBackgroundReleased,recordingRestarted,recordingPhase:after.recordingPhase,historicalPhase:after.historicalPhase,storedDataDeleted:false});
    }
    function applyHistoricalRuntimeParameters(input){const configured=apiForRestoreUI.configureAutomaticHistoricalExtraction(input.automaticHistoricalParameters);if(!configured.ok)return configured;const paced=apiForRestoreUI.configureHistoricalPacing({delayMs:input.historicalDelayMs});if(!paced.ok)return paced;return ok({historicalDelayMs:paced.value.delayMs,automaticParametersConfigured:input.automaticHistoricalParameters!==null});}
    function inspectTimelinePolicy(){return disposed?failure('MODULE_DISPOSED','timeline-policy'):ok({policy:copyTimelinePolicy(timelinePolicy),generation:timelinePolicyGeneration,defaultEnabled:true,defaultPolicy:defaultTimelinePolicy(),reconstructionBudgetConfirmed:!!timelinePolicy?.reconstructionBudget,scope:'Future captures and public node reads only; window total and commit budgets remain separate'});}
    function configureTimelinePolicy(value){
        if(disposed)return failure('MODULE_DISPOSED','timeline-policy');
        try{
            const frozen=copyTimelinePolicy(value);if(!host?.Engine?.isIdle?.())return failure('ENGINE_NOT_IDLE','timeline-policy');
            const acquired=session();if(!acquired.ok)return acquired;const state=acquired.value.inspect();if(!state.ok)return state;
            if(state.value.activeMutation||state.value.recoveryPending)return failure(state.value.recoveryPending?'RECOVERY_PENDING':'OPERATION_BUSY','timeline-policy');
            timelinePolicy=frozen;timelinePolicyGeneration++;diagnosticEvent('timeline-policy-changed',{generation:timelinePolicyGeneration,policy:copyTimelinePolicy(frozen),affects:'future-captures-and-public-node-reads'});return inspectTimelinePolicy();
        }catch(e){return failure(e.code||'REQUEST_INVALID','timeline-policy',{reason:e.message});}
    }
    function runtimeStartup(){return runtimeConfigurationStartup||(runtimeConfigurationStartup=createRuntimeConfigurationStartup(host||{},apiForRestoreUI,()=>disposed,d=>diagnosticEvent('runtime-configuration-startup',d)));}
    function activeRuntime(){return runtimeActivation||(runtimeActivation=createRuntimeConfigurationActivation(host||{},'rewind',runtimeSettingsSnapshot,apiForRestoreUI,()=>disposed));}
    const apiForRestoreUI=Object.freeze({
        version: '0.1.0-m0',
        inspectReadPriority: function(){return disposed?failure('MODULE_DISPOSED','inspect-read-priority'):ok({version:1,realtimeBusy:!!recorder?.hasPendingWork()});},
        status: function () {
            return ok({ module: 'rewind', phase: disposed ? 'disposed' : 'p3-default-recording-with-source-controller', implemented: ['capability-inspection','explicit-single-moment-codec','complete-session-snapshot','explicit-protected-session-restore','pure-native-moment-delta','explicit-timeline-source-and-capture','verified-timeline-storage','explicitly-started-automatic-native-step-recording','protected-native-entry-restore','verified-restored-fork','explicit-finite-history-entry-extraction','explicit-native-boundary-recording-start','owned-native-navigation-fork','unpublished-parent-dependency','explicitly-activated-source-controller','default-event-driven-native-recording','owned-queue-diagnostics-and-explicit-retry','retained-historical-window','explicit-native-save-history-source','revision-bound-native-slot-history-source','optional-verified-implicit-backup-history-source','explicit-finite-historical-source-batches'] });
        },
        configureTimelineCache:configureTimelineCache,
        inspectTimelineCache:()=>disposed?failure('MODULE_DISPOSED','timeline-cache'):ok(timeline().inspectCache()),
        clearTimelineCache:()=>disposed?failure('MODULE_DISPOSED','timeline-cache'):ok(timeline().clearCache()),
        configureTimelinePolicy:configureTimelinePolicy,
        inspectTimelinePolicy:inspectTimelinePolicy,
        enableRuntimeConfigurationStartup:()=>runtimeStartup().enable(),
        inspectRuntimeConfigurationStartup:()=>runtimeStartup().inspect(),
        retryRuntimeConfigurationStartup:()=>runtimeStartup().retry(),
        replacePersistentRuntimeConfiguration:(source,target,options)=>timelineOperationAudit.run('replacePersistentRuntimeConfiguration',()=>(persistentRuntimeReplacement||(persistentRuntimeReplacement=createPersistentRuntimeConfigurationReplacement(host||{},'rewind',storedRuntime,()=>activeRuntime(),()=>disposed))).replace(source,target,options)),
        capturePersistentRuntimeConfiguration:options=>(persistentRuntimeCapture||(persistentRuntimeCapture=createPersistentRuntimeConfigurationCapture(host||{},'rewind',o=>storedRuntime().snapshot(o),o=>activeRuntime().snapshot(o),()=>disposed))).capture(options),
        readActiveRuntimeConfiguration:options=>activeRuntime().read(options),
        persistActiveRuntimeConfiguration:(record,expected,options)=>timelineOperationAudit.run('persistActiveRuntimeConfiguration',()=>activeRuntime().persist(record,expected,options)),
        adoptActiveRuntimeConfiguration:options=>timelineOperationAudit.run('adoptActiveRuntimeConfiguration',()=>activeRuntime().adopt(options)),
        applyRuntimeConfiguration:(record,options)=>timelineOperationAudit.run('applyRuntimeConfiguration',()=>(runtimeApplication||(runtimeApplication=createRuntimeConfigurationApplication(host||{},'rewind',runtimeSettingsSnapshot,apiForRestoreUI,()=>disposed))).apply(record,options)),
        applyRuntimeAutomaticConfiguration:(record,options)=>timelineOperationAudit.run('applyRuntimeAutomaticConfiguration',()=>(automaticRuntimeApplication||(automaticRuntimeApplication=createRuntimeAutomaticApplication(host||{},automaticRuntimeState,applyAutomaticRuntimeFlags,()=>disposed))).apply(record,options)),
        applyRuntimeHistoricalConfiguration:(record,options)=>timelineOperationAudit.run('applyRuntimeHistoricalConfiguration',()=>(historicalRuntimeApplication||(historicalRuntimeApplication=createRuntimeHistoricalApplication(host||{},historicalRuntimeState,applyHistoricalRuntimeParameters,()=>disposed))).apply(record,options)),
        applyRuntimeTimelinePolicyConfiguration:(record,options)=>timelineOperationAudit.run('applyRuntimeTimelinePolicyConfiguration',()=>(policyApplication||(policyApplication=createRuntimeTimelinePolicyApplication(host||{},()=>({policy:copyTimelinePolicy(timelinePolicy),generation:timelinePolicyGeneration}),configureTimelinePolicy,()=>disposed))).apply(record,options)),
        applyRuntimeVerifiedCacheConfiguration:(record,options)=>timelineOperationAudit.run('applyRuntimeVerifiedCacheConfiguration',()=>(cacheApplication||(cacheApplication=createRuntimeVerifiedCacheApplication(host||{},()=>timelineService?timelineService.inspectCache().limits:defaultVerifiedTimelineCacheLimits(),configureTimelineCache,()=>disposed))).apply(record,options)),
        applyRuntimeLoggingConfiguration:(record,options)=>timelineOperationAudit.run('applyRuntimeLoggingConfiguration',()=>(loggingApplication||(loggingApplication=createRuntimeLoggingApplication(host||{},'rewind',()=>({...runtimeDiagnostics().configuration(),automatic:autoLogs().inspect().value.enabled,intervalMs:autoLogs().inspect().value.intervalMs}),input=>autoLogs().applySettings(input),()=>disposed))).apply(record,options)),
        readRuntimeConfiguration:options=>timelineOperationAudit.run('readRuntimeConfiguration',()=>storedRuntime().read(options)),
        saveRuntimeConfiguration:(record,expected,options)=>timelineOperationAudit.run('saveRuntimeConfiguration',()=>storedRuntime().save(record,expected,options)),
        captureRuntimeConfiguration:options=>disposed?Promise.resolve(failure('MODULE_DISPOSED','runtime-configuration')):(runtimeConfiguration||(runtimeConfiguration=createRuntimeConfigurationCapture(host,'rewind',runtimeSettingsSnapshot,()=>disposed))).capture(options),
        enableAutomaticRuntimeLogging:()=>disposed?failure('MODULE_DISPOSED','runtime-diagnostics'):autoLogs().enable(),
        configureAutomaticRuntimeLogging:input=>disposed?failure('MODULE_DISPOSED','runtime-diagnostics'):autoLogs().configure(input),
        inspectAutomaticRuntimeLogging:()=>disposed?failure('MODULE_DISPOSED','runtime-diagnostics'):autoLogs().inspect(),
        configureRuntimeLogBuffer:budget=>disposed?failure('MODULE_DISPOSED','runtime-diagnostics'):runtimeDiagnostics().configureShared(budget),
        enableRuntimeDiagnostics: function(budget){return disposed?failure('MODULE_DISPOSED','runtime-diagnostics'):runtimeDiagnostics().enable(budget);},
        recordRuntimeSnapshot: function(){return disposed?failure('MODULE_DISPOSED','runtime-diagnostics'):runtimeDiagnostics().snapshot();},
        inspectRuntimeDiagnostics: function(){return disposed?failure('MODULE_DISPOSED','runtime-diagnostics'):runtimeDiagnostics().inspect();},
        flushRuntimeDiagnostics: function(options){return disposed?failure('MODULE_DISPOSED','runtime-diagnostics'):runtimeDiagnostics().flush(options);},
        prepareRuntimeLogJSONL:function(budget,options){return disposed?failure('MODULE_DISPOSED','runtime-diagnostics'):runtimeDiagnostics().prepare(budget,options);},
        readRuntimeLogPage: function(query){return disposed?failure('MODULE_DISPOSED','runtime-diagnostics'):runtimeDiagnostics().page(query);},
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
        inspectRestoreUI:()=>disposed?failure('MODULE_DISPOSED','restore-ui'):ok({installed:!!restoreUIService?.installed,...(restoreUIService?.inspect?.()||{})}),
        installRestoreUI:function(){if(disposed)return failure('MODULE_DISPOSED','restore-ui');if(!restoreUIService)restoreUIService=installTimelineRestoreUI(host,apiForRestoreUI);return ok({installed:restoreUIService.installed});},
        verifyHistoricalSourceRecord:(selection,branchId,options)=>disposed?Promise.resolve(failure('MODULE_DISPOSED','historical-source-records')):timeline().verifyHistorySource(selection,branchId,options),
        listHistoricalSourceRecords:(selection,query,options)=>disposed?Promise.resolve(failure('MODULE_DISPOSED','historical-source-records')):timeline().listHistorySources(selection,query,options),
        startTimelineWindowPreheat:(targets,budget,options)=>disposed?failure('MODULE_DISPOSED','timeline-preheat'):preheats().start(targets,budget,'window',options),
        startTimelinePreheat:(targets,budget)=>disposed?failure('MODULE_DISPOSED','timeline-preheat'):preheats().start(targets,budget),
        inspectTimelinePreheat:handle=>disposed?failure('MODULE_DISPOSED','timeline-preheat'):preheats().inspect(handle),
        cancelTimelinePreheat:handle=>disposed?failure('MODULE_DISPOSED','timeline-preheat'):preheats().cancel(handle),
        releaseTimelinePreheat:handle=>disposed?failure('MODULE_DISPOSED','timeline-preheat'):preheats().release(handle),
        readTimelineAdjacentNodes:(query,options)=>disposed?Promise.resolve(failure('MODULE_DISPOSED','timeline-navigation')):timeline().adjacentNodes(query,options),
        listTimelineBranches:(query,options)=>disposed?Promise.resolve(failure('MODULE_DISPOSED','timeline-catalog')):timeline().listBranches(query,options),
        listTimelineNodes:(query,options)=>disposed?Promise.resolve(failure('MODULE_DISPOSED','timeline-catalog')):timeline().listNodes(query,options),
        inspectTimelineNode: function(nodeId,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','inspect-timeline-node')):timeline().inspectNode(nodeId,options);},
        prepareNormalChainBinding: function(selection,chainWire,budget,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','prepare-normal-chain-binding')):normalChainBindings().prepare(selection,chainWire,budget,options);},
        verifyNormalChainBinding: function(bindingWire,normalText,chainWire,budget,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','verify-normal-chain-binding')):normalChainBindings().verify(bindingWire,normalText,chainWire,budget,options);},
        encodeTimelineSnapshot: function(wire,budget,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','encode-timeline-gzip')):timelineCompression().encode(wire,budget,options);},
        decodeTimelineSnapshot: function(wire,budget,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','decode-timeline-gzip')):timelineCompression().decode(wire,budget,options);},
        openFrozenTimelineSnapshot: function(wire,budget,options){return disposed?failure('MODULE_DISPOSED','open-frozen-timeline'):frozenTimelines().open(wire,budget,options);},
        readFrozenTimelineNode: function(reader,nodeId,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','read-frozen-timeline-node')):frozenTimelines().readNode(reader,nodeId,options);},
        readFrozenTimelineWindow: function(reader,nodeId,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','read-frozen-timeline-window')):frozenTimelines().readWindow(reader,nodeId,options);},
        auditFrozenTimelineSnapshot: function(reader,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','audit-frozen-timeline')):frozenTimelines().audit(reader,options);},
        releaseFrozenTimelineSnapshot: function(reader){return disposed?failure('MODULE_DISPOSED','release-frozen-timeline'):frozenTimelines().release(reader);},
        importLiveTimelineArchive:(wire,budgets,policy,options)=>disposed?Promise.resolve(failure('MODULE_DISPOSED','import-live-timeline')):timelineOperationAudit.run('importLiveTimelineArchive',()=>timelineImporter().importLive(wire,budgets,policy,options)),
        importTimelineFromNormalArchive: function(bytes,budgets,archiveBudget,policy,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','import-timeline-from-normal-archive')):timelineOperationAudit.run('importTimelineFromNormalArchive',()=>timelineImporter().importArchive(bytes,budgets,archiveBudget,policy,options));},
        completeNormalTimelineAttachment: function(selection,budgets,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','complete-normal-timeline-attachment')):timelineOperationAudit.run('completeNormalTimelineAttachment',()=>normalCompletion().complete(selection,budgets,options));},
        prepareStoredTimelineDownload: function(selection,budgets,archiveBudget,downloadBudget,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','prepare-stored-timeline-download')):timelineOperationAudit.run('prepareStoredTimelineDownload',()=>timelineDownloads().prepare(selection,budgets,archiveBudget,downloadBudget,options));},
        requestStoredTimelineDownload: function(handle){if(disposed)return failure('MODULE_DISPOSED','request-stored-timeline-download');const r=timelineDownloads().download(handle);diagnosticEvent('timeline-download-request',{ok:r.ok,code:r.ok?null:r.code,downloadRequested:!!r.value?.downloadRequested,diskConfirmed:false});return r;},
        releaseStoredTimelineDownload: function(handle){return disposed?failure('MODULE_DISPOSED','release-stored-timeline-download'):timelineDownloads().release(handle);},
        inspectStoredTimelineDownloads: function(){return disposed?failure('MODULE_DISPOSED','inspect-stored-timeline-downloads'):timelineDownloads().inspect();},
        buildStoredNormalTimelineArchive: function(selection,budgets,archiveBudget,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','build-stored-normal-timeline-archive')):timelineOperationAudit.run('buildStoredNormalTimelineArchive',()=>storedTimelineArchive().build(selection,budgets,archiveBudget,options));},
        buildNormalTimelineArchive: function(wire,normalText,budgets,archiveBudget,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','build-normal-timeline-archive')):timelineOperationAudit.run('buildNormalTimelineArchive',()=>timelineArchive().build(wire,normalText,budgets,archiveBudget,options));},
        inspectNormalTimelineArchive: function(bytes,budgets,archiveBudget,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','inspect-normal-timeline-archive')):timelineOperationAudit.run('inspectNormalTimelineArchive',()=>timelineArchive().inspect(bytes,budgets,archiveBudget,options));},
        persistNormalTimelineAttachment: function(selection,wire,budgets,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','persist-normal-timeline-attachment')):timelineOperationAudit.run('persistNormalTimelineAttachment',()=>attachmentPersistence().persist(selection,wire,budgets,options));},
        readNormalTimelineAttachment: function(selection,budgets,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','read-normal-timeline-attachment')):timelineOperationAudit.run('readNormalTimelineAttachment',()=>attachmentPersistence().read(selection,budgets,options));},
        prepareNormalTimelineAttachment: function(selection,budgets,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','prepare-normal-timeline-attachment')):timelineOperationAudit.run('prepareNormalTimelineAttachment',()=>timelineAttachments().prepare(selection,budgets,options));},
        verifyNormalTimelineAttachment: function(wire,normalText,budgets,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','verify-normal-timeline-attachment')):timelineOperationAudit.run('verifyNormalTimelineAttachment',()=>timelineAttachments().verify(wire,normalText,budgets,options));},
        prepareLiveTimelineArchive:(budget,options)=>disposed?Promise.resolve(failure('MODULE_DISPOSED','prepare-live-timeline')):timelineOperationAudit.run('prepareLiveTimelineArchive',()=>liveTimeline().prepare(budget,options)),
        verifyLiveTimelineArchive:(wire,budget,options)=>disposed?Promise.resolve(failure('MODULE_DISPOSED','verify-live-timeline')):timelineOperationAudit.run('verifyLiveTimelineArchive',()=>liveTimeline().verify(wire,budget,options)),
        captureTimelineAttachmentCutoff: function(snapshotBudget,frontierBudget,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','capture-timeline-attachment-cutoff')):timelineOperationAudit.run('captureTimelineAttachmentCutoff',()=>timelineSnapshots().captureCutoff(snapshotBudget,frontierBudget,options));},
        captureTimelineTableSnapshot: function(budget,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','capture-timeline-table-snapshot')):timelineOperationAudit.run('captureTimelineTableSnapshot',()=>timelineSnapshots().capture(budget,options));},
        readTimelineNode: function(nodeId,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','read-timeline-node')):timeline().reconstruct(nodeId,Object.assign({},options,{budget:options?.budget===undefined?(timelinePolicy?.reconstructionBudget??undefined):options.budget}));},
        readTimelineReplayContext: function(rootNodeId,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','read-timeline-replay-context')):timeline().readReplayContext(rootNodeId,options);},
        readTimelineReplayWindow: function(nodeId,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','read-native-replay-window')):timeline().readReplayWindow(nodeId,options);},
        prepareTimelineRestore: prepareTimelineRestore,
        applyTimelineRestore: applyTimelineRestore,
        retryTimelineRestorePreparation: function(operationId,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','retry-timeline-restore')):entryRecovery().retry(operationId,options);},
        releaseTimelineRestorePreparation: function(operationId){if(disposed)return failure('MODULE_DISPOSED','release-timeline-restore');const result=entryRecovery().release(operationId);if(result.ok)restoreReferences.delete(operationId);return result;},
        readCapturedTimelineMoment: function(writer,capture,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','read-captured-timeline-moment')):timeline().readCapture(writer,capture,options);},
        closeTimelineWriter: function(writer,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','close-timeline-writer')):timeline().close(writer,options);},
        sealTimelineSource: function(writer){return disposed?failure('MODULE_DISPOSED','seal-timeline-source'):timeline().seal(writer);},
        enableAutomaticTimelineRecording: function(){return disposed?failure('MODULE_DISPOSED','automatic-timeline-start'):startup().enable();},
        inspectAutomaticTimelineRecording: function(){return disposed?failure('MODULE_DISPOSED','automatic-timeline-start'):startup().inspect();},
        retryAutomaticTimelineQueue: function(handle){return disposed?failure('MODULE_DISPOSED','automatic-timeline-start'):startup().retryQueue(handle);},
        cancelAutomaticTimelineRecording: function(){return disposed?failure('MODULE_DISPOSED','automatic-timeline-start'):startup().cancel();},
        armTimelineSourceController: function(){return disposed?failure('MODULE_DISPOSED','source-controller'):recording().armSourceController();},
        startTimelineSourceController: function(){return disposed?failure('MODULE_DISPOSED','source-controller'):recording().startSourceController();},
        inspectTimelineSourceController: function(handle){return disposed?failure('MODULE_DISPOSED','source-controller'):recording().inspectSourceController(handle);},
        cancelTimelineSourceController: function(handle){return disposed?failure('MODULE_DISPOSED','source-controller'):recording().cancelSourceController(handle);},
        armTimelineRecording: function(){return disposed?failure('MODULE_DISPOSED','timeline-recording'):recording().armNativeStart();},
        inspectTimelineRecordingStart: function(handle){return disposed?failure('MODULE_DISPOSED','timeline-recording'):recording().inspectNativeStart(handle);},
        cancelTimelineRecordingStart: function(handle){return disposed?failure('MODULE_DISPOSED','timeline-recording'):recording().cancelNativeStart(handle);},
        startTimelineRecording: function(){return disposed?failure('MODULE_DISPOSED','timeline-recording'):recording().start();},
        forkTimelineRecordingAtCurrentEntry: function(handle){return disposed?failure('MODULE_DISPOSED','timeline-recording'):recording().forkAtCurrent(handle);},
        captureTimelineRecordingFrontier: function(budget){return disposed?failure('MODULE_DISPOSED','timeline-recording-frontier'):recording().captureFrontier(budget);},
        inspectTimelineRecordingFrontier: function(frontier){return disposed?failure('MODULE_DISPOSED','timeline-recording-frontier'):recording().inspectFrontier(frontier);},
        releaseTimelineRecordingFrontier: function(frontier){return disposed?failure('MODULE_DISPOSED','timeline-recording-frontier'):recording().releaseFrontier(frontier);},
        inspectTimelineRecording: function(handle){return disposed?failure('MODULE_DISPOSED','timeline-recording'):recording().inspect(handle);},
        cancelTimelineRecording: function(handle){return disposed?failure('MODULE_DISPOSED','timeline-recording'):recording().cancel(handle);},
        sealTimelineRecording: function(handle){return disposed?failure('MODULE_DISPOSED','timeline-recording'):recording().seal(handle);},
        retryTimelineRecording: function(handle){return disposed?failure('MODULE_DISPOSED','timeline-recording'):recording().retry(handle);},
        readPendingTimelineCapture: function(handle,nodeId,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','timeline-recording')):recording().readPending(handle,nodeId,options);},
        applyHistoricalConfiguration:(expected,options)=>disposed?Promise.resolve(failure('MODULE_DISPOSED','apply-historical-configuration')):configurationApplier().apply(expected,options),
        saveHistoricalConfiguration:(expected,options)=>disposed?Promise.resolve(failure('MODULE_DISPOSED','historical-configuration')):configurations().save(expected,options),
        captureHistoricalConfiguration:options=>disposed?Promise.resolve(failure('MODULE_DISPOSED','historical-configuration')):configurations().capture(options),
        readHistoricalConfiguration:options=>disposed?Promise.resolve(failure('MODULE_DISPOSED','historical-configuration')):configurations().read(options),
        configureAutomaticHistoricalExtraction:value=>disposed?failure('MODULE_DISPOSED','automatic-historical'):automaticHistorical().configure(value),
        enableAutomaticHistoricalExtraction:()=>disposed?failure('MODULE_DISPOSED','automatic-historical'):automaticHistorical().enable(),
        inspectAutomaticHistoricalExtraction:()=>disposed?failure('MODULE_DISPOSED','automatic-historical'):automaticHistorical().inspect(),
        cancelAutomaticHistoricalExtraction:()=>disposed?failure('MODULE_DISPOSED','automatic-historical'):automaticHistorical().cancel(),
        retryAutomaticHistoricalExtraction:()=>disposed?failure('MODULE_DISPOSED','automatic-historical'):automaticHistorical().retry(),
        releaseAutomaticHistoricalExtraction:()=>disposed?failure('MODULE_DISPOSED','automatic-historical'):automaticHistorical().release(),
        startHistoricalBackground:(request,budget)=>disposed?failure('MODULE_DISPOSED','historical-background'):historicalBackground().start(request,budget),
        inspectHistoricalBackground:handle=>disposed?failure('MODULE_DISPOSED','historical-background'):historicalBackground().inspect(handle),
        cancelHistoricalBackground:handle=>disposed?failure('MODULE_DISPOSED','historical-background'):historicalBackground().cancel(handle),
        retryHistoricalBackground:handle=>disposed?failure('MODULE_DISPOSED','historical-background'):historicalBackground().retry(handle),
        readHistoricalBackgroundReceipts:(handle,query)=>disposed?failure('MODULE_DISPOSED','historical-background'):historicalBackground().receipts(handle,query),
        releaseHistoricalBackground:handle=>disposed?failure('MODULE_DISPOSED','historical-background'):historicalBackground().release(handle),
        inspectHistoricalPacing:()=>disposed?failure('MODULE_DISPOSED','historical-pacing'):historicalPacing().inspect(),
        configureHistoricalPacing:function(value){if(disposed)return failure('MODULE_DISPOSED','historical-pacing');const r=historicalPacing().configure(value);if(r.ok){r.value.rescheduled=historyService?.refreshPacing().value.rescheduled||0;diagnosticEvent('historical-pacing',r.value);}return r;},
        startInventoryHistoryExtraction: function(inventory,budget,reuse){return disposed?failure('MODULE_DISPOSED','inventory-history-extraction'):inventoryExtractions().start(inventory,budget,reuse);},
        inspectInventoryHistoryExtraction: function(handle){return disposed?failure('MODULE_DISPOSED','inventory-history-extraction'):inventoryExtractions().inspect(handle);},
        readInventoryHistoryReceipts: function(handle,query){return disposed?failure('MODULE_DISPOSED','inventory-history-extraction'):inventoryExtractions().receipts(handle,query);},
        cancelInventoryHistoryExtraction: function(handle){return disposed?failure('MODULE_DISPOSED','inventory-history-extraction'):inventoryExtractions().cancel(handle);},
        retryInventoryHistoryExtraction: function(handle){return disposed?failure('MODULE_DISPOSED','inventory-history-extraction'):inventoryExtractions().retry(handle);},
        releaseInventoryHistoryExtraction: function(handle){return disposed?failure('MODULE_DISPOSED','inventory-history-extraction'):inventoryExtractions().release(handle);},
        startHistoricalInventory: function(request,budget){return disposed?failure('MODULE_DISPOSED','historical-inventory'):inventories().start(request,budget);},
        inspectHistoricalInventory: function(handle){return disposed?failure('MODULE_DISPOSED','historical-inventory'):inventories().inspect(handle);},
        readHistoricalInventoryPage: function(handle,query){return disposed?failure('MODULE_DISPOSED','historical-inventory'):inventories().page(handle,query);},
        compareHistoricalInventories: function(before,after,query){return disposed?failure('MODULE_DISPOSED','historical-inventory'):inventories().compare(before,after,query);},
        cancelHistoricalInventory: function(handle){return disposed?failure('MODULE_DISPOSED','historical-inventory'):inventories().cancel(handle);},
        releaseHistoricalInventory: function(handle){return disposed?failure('MODULE_DISPOSED','historical-inventory'):inventories().release(handle);},
        startHistoricalBatch: function(sources,budget){return disposed?failure('MODULE_DISPOSED','historical-batch'):historyBatches().start(sources,budget);},
        inspectHistoricalBatch: function(handle){return disposed?failure('MODULE_DISPOSED','historical-batch'):historyBatches().inspect(handle);},
        cancelHistoricalBatch: function(handle){return disposed?failure('MODULE_DISPOSED','historical-batch'):historyBatches().cancel(handle);},
        retryHistoricalBatch: function(handle){return disposed?failure('MODULE_DISPOSED','historical-batch'):historyBatches().retry(handle);},
        releaseHistoricalBatch: function(handle){return disposed?failure('MODULE_DISPOSED','historical-batch'):historyBatches().release(handle);},
        listHistoricalBackups: function(query,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','historical-backup-source')):historyBackups().list(query,options);},
        startImplicitHistoryExtraction: function(selection,budget,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','historical-backup-source')):historyBackups().start(selection,budget,options);},
        enumerateHistoricalSlots: function(backends){return disposed?Promise.resolve(failure('MODULE_DISPOSED','historical-slot-source')):historySlots().enumerate(backends);},
        startSlotHistoryExtraction: function(slotRef,revision,budget,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','historical-slot-source')):historySlots().start(slotRef,revision,budget,options);},
        startNativeSaveHistoryExtraction: function(text,budget){return disposed?failure('MODULE_DISPOSED','native-save-history-extraction'):histories().startNativeSave(text,budget);},
        startHistoricalWindowExtraction: function(wire,budget){return disposed?failure('MODULE_DISPOSED','historical-entry-extraction'):histories().startWindow(wire,budget);},
        startHistoryExtraction: function(wire,budget){return disposed?failure('MODULE_DISPOSED','historical-entry-extraction'):histories().start(wire,budget);},
        inspectHistoryExtraction: function(handle){return disposed?failure('MODULE_DISPOSED','historical-entry-extraction'):histories().inspect(handle);},
        cancelHistoryExtraction: function(handle){return disposed?failure('MODULE_DISPOSED','historical-entry-extraction'):histories().cancel(handle);},
        retryHistoryExtraction: function(handle){return disposed?failure('MODULE_DISPOSED','historical-entry-extraction'):histories().retry(handle);},
        readHistoryExtractionInput: function(handle){return disposed?failure('MODULE_DISPOSED','historical-entry-extraction'):histories().readInput(handle);},
        releaseHistoryExtraction: function(handle){return disposed?failure('MODULE_DISPOSED','historical-entry-extraction'):histories().release(handle);},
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
        dispose: function () { persistentRuntimePublication?.dispose();runtimeConfigurationStartup?.dispose();runtimeActivation?.dispose();runtimeSettings?.dispose();liveTimelinePublication?.dispose();liveTimelineService?.dispose();automaticLogs?.dispose();runtimeConfigurationPublication?.dispose();exportPublication?.dispose();normalTimelineCompletionService?.dispose();storedTimelineDownloadsService?.dispose();storedNormalTimelineArchiveService?.dispose();timelineArchiveImportService?.dispose();normalTimelineArchiveService?.dispose();timelineAttachmentPersistenceService?.dispose();timelineAttachmentService?.dispose();normalChainBindingService?.dispose();timelineCompressionService?.dispose();frozenTimelineService?.dispose();timelineSnapshotService?.dispose();restoreUIService?.dispose();configurationApplication?.dispose();configurationService?.dispose();preheatService?.dispose();automaticHistoricalService?.dispose();historicalBackgroundService?.dispose();runtimeDiagnosticsService?.dispose();historyInventoryExtractionService?.dispose();historyInventoryService?.dispose();historyBatchService?.dispose(); disposed = true;startupService?.dispose(); restoreReferences.clear();restoreForks.clear();historyService?.dispose();recorder?.dispose(); timelineService?.dispose(); entryRecoveryService?.dispose(); recoveryService?.dispose(); operations?.value?.dispose(); }
    });
    if(host){const published=createRewindExportBridge(host).publish({version:1,isLive:()=>!disposed,captureHistoricalConfiguration:(_input,options)=>apiForRestoreUI.captureHistoricalConfiguration(options),prepareRuntimeLogJSONL:(budget,options)=>apiForRestoreUI.prepareRuntimeLogJSONL(budget,options)});if(published.ok)exportPublication=published.value;}
    if(host){const published=createRuntimeConfigurationBridge(host).publish({version:1,isLive:()=>!disposed,captureRuntimeConfiguration:(_input,options)=>apiForRestoreUI.captureRuntimeConfiguration(options)});if(published.ok)runtimeConfigurationPublication=published.value;}
    if(host){const published=createLiveTimelineBridge(host).publish({version:1,isLive:()=>!disposed,prepareLiveTimelineArchive:(budget,options)=>apiForRestoreUI.prepareLiveTimelineArchive(budget,options)});if(published.ok)liveTimelinePublication=published.value;}
    if(host){const p=createRuntimeConfigurationBridge(host,'persistent').publish({version:1,isLive:()=>!disposed,capturePersistentRuntimeConfiguration:(_input,o)=>apiForRestoreUI.capturePersistentRuntimeConfiguration(o)});if(p.ok)persistentRuntimePublication=p.value;}
    return apiForRestoreUI;
}
