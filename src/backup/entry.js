function createBackupModule(adapter, services, host, options) {
    let disposed = false;
    let persistentRuntimeReplacement,persistentRuntimeCapture,runtimeConfigurationStartup,runtimeActivation,runtimeApplication,ui,nativeCollection,contentCollection,cloneExport,cloneProtection,cloneLoadedExtras,loadedSaves,cloneDataImport,clonePersistentImport,cloneEffectiveImport,cloneSessionPlan,cloneWorkflow,editableSlots;
    const cloneRewindProvider=options?.cloneRewind||(()=>null);
    const rewindExports=host?createRewindExportBridge(host).client:null;
    let operations,recoveryService,nativeRecoveryService;
    const snapshotCodec=host?createSessionSnapshotCodec(host):null;
    function session(){if(disposed)return failure('MODULE_DISPOSED','operation-session');if(!operations?.ok)operations=acquireOperationSession(host||{},'backup');return operations;}
    function recovery(){if(!recoveryService)recoveryService=createRecoveryService(host,'backup',snapshotCodec,session);return recoveryService;}
    function nativeRecovery(){
        if(!nativeRecoveryService)nativeRecoveryService=createRecoveryService(host,'backup',snapshotCodec,session,undefined,createNativeFileApplication(host,snapshotCodec));
        return nativeRecoveryService;
    }
    function recoveryFor(operationId){return nativeRecoveryService?.ownsPrepared(operationId)?nativeRecoveryService:recovery();}
    function backupSlotReader(){
        const options={passiveLegacy:true};
        try{
            const name=host?.idb?.dbName;
            if(name&&host.indexedDB){
                options.readPair=id=>readBackupSlotPair(host,id,name);
                options.readKeys=()=>readBackupSlotKeys(host,true,name);
            }
        }catch{ /* A restricted IDB host must not prevent legacy access. */ }
        return adapter.createSlotReader(options);
    }
    const ordinaryCurrent=host?createCurrentCapture(host,adapter.createSaveCodec(),true):null;
    const current = host ? createCurrentCapture(host, adapter.createSaveCodec()) : null;
    const manual = host ? createManualCurrentBackup(host, current, services, ordinaryCurrent) : null;
    const upgradePolicy = host ? createFirstExportUpgradePolicy(host, options?.firstExportUpgradePolicy) : null;
    function runtimeStartup(){return runtimeConfigurationStartup||(runtimeConfigurationStartup=createRuntimeConfigurationStartup(host||{},api,()=>disposed,d=>services.recordRuntimeConfigurationStartup(d)));}
    function activeRuntime(){return runtimeActivation||(runtimeActivation=createRuntimeConfigurationActivation(host||{},'backup',()=>services.runtimeSettingsSnapshot(),api,()=>disposed));}
    function slots(){return editableSlots||(editableSlots=createLoadedSlots(host||{},api,()=>disposed));}
    function workflow(){return cloneWorkflow||(cloneWorkflow=createCloneWorkflow(host||{},api,()=>disposed,undefined,
        (record,expected,options)=>services.replaceFirstExport(record,expected,options)));}
    function reportExport(stage,result,options){return services.reportExportResult?services.reportExportResult(stage,result,options):result;}
    const api = Object.freeze({
        version: '0.1.0-m0',
        status: function () {
            return ok({ module: 'backup', phase: disposed ? 'disposed' : 'm1-manual-implicit', implemented: ['capability-inspection', 'pure-native-save-capture', 'read-only-slot-reader', 'verified-native-library', 'native-download', 'ordered-mod-collection', 'selected-full-archive', 'advanced-content-selection', 'guarded-current-capture', 'manual-current-implicit'] });
        },
        enableRuntimeConfigurationStartup:()=>runtimeStartup().enable(),
        inspectRuntimeConfigurationStartup:()=>runtimeStartup().inspect(),
        retryRuntimeConfigurationStartup:()=>runtimeStartup().retry(),
        replacePersistentRuntimeConfiguration:(source,target,options)=>services.auditCloneOperation('replacePersistentRuntimeConfiguration',()=>(persistentRuntimeReplacement||(persistentRuntimeReplacement=createPersistentRuntimeConfigurationReplacement(host||{},'backup',()=>services.runtimeConfigurationStorage(),()=>activeRuntime(),()=>disposed))).replace(source,target,options)),
        capturePersistentRuntimeConfiguration:options=>(persistentRuntimeCapture||(persistentRuntimeCapture=createPersistentRuntimeConfigurationCapture(host||{},'backup',o=>services.snapshotRuntimeConfiguration(o),o=>activeRuntime().snapshot(o),()=>disposed))).capture(options),
        captureConnectedPersistentRuntimeConfiguration:options=>disposed?Promise.resolve(failure('MODULE_DISPOSED','persistent-runtime-configuration')):createRuntimeConfigurationBridge(host||{},'persistent').client.capturePersistentRuntimeConfiguration(options),
        readActiveRuntimeConfiguration:options=>activeRuntime().read(options),
        persistActiveRuntimeConfiguration:(record,expected,options)=>services.auditCloneOperation('persistActiveRuntimeConfiguration',()=>activeRuntime().persist(record,expected,options)),
        adoptActiveRuntimeConfiguration:options=>services.auditCloneOperation('adoptActiveRuntimeConfiguration',()=>activeRuntime().adopt(options)),
        applyRuntimeConfiguration:(record,options)=>services.auditCloneOperation('applyRuntimeConfiguration',()=>(runtimeApplication||(runtimeApplication=createRuntimeConfigurationApplication(host||{},'backup',()=>services.runtimeSettingsSnapshot(),api,()=>disposed))).apply(record,options)),
        applyRuntimeLoggingConfiguration:(record,options)=>services.applyRuntimeLoggingConfiguration(record,options),
        readRuntimeConfiguration:options=>services.readRuntimeConfiguration(options),
        saveRuntimeConfiguration:(record,expected,options)=>services.saveRuntimeConfiguration(record,expected,options),
        captureRuntimeConfiguration:options=>services.captureRuntimeConfiguration(options),
        enableAutomaticRuntimeLogging:()=>services.enableAutomaticRuntimeLogging(),
        configureAutomaticRuntimeLogging:input=>services.configureAutomaticRuntimeLogging(input),
        inspectAutomaticRuntimeLogging:()=>services.inspectAutomaticRuntimeLogging(),
        configureRuntimeLogBuffer:budget=>services.configureRuntimeLogBuffer(budget),
        enableRuntimeDiagnostics:budget=>services.enableRuntimeDiagnostics(budget),
        recordRuntimeSnapshot:()=>services.recordRuntimeSnapshot(),
        inspectRuntimeDiagnostics:()=>services.inspectRuntimeDiagnostics(),
        flushRuntimeDiagnostics:options=>services.flushRuntimeDiagnostics(options),
        prepareRuntimeLogJSONL:(budget,options)=>services.prepareRuntimeLogJSONL(budget,options),
        readRuntimeLogPage:query=>services.readRuntimeLogPage(query),
        inspectConnectedRewindExport: () => disposed ? failure('MODULE_DISPOSED','rewind-export-bridge') :
            rewindExports ? rewindExports.inspect() : failure('ENGINE_UNSUPPORTED','rewind-export-bridge'),
        inspectRewindPersistentPresence: options => disposed ? Promise.resolve(failure('MODULE_DISPOSED','inspect-rewind-persistence')) :
            host ? createRewindPersistenceProbe(host).inspect(options) : Promise.resolve(failure('ENGINE_UNSUPPORTED','inspect-rewind-persistence')),
        inspectGame: function () {
            return disposed ? failure('MODULE_DISPOSED', 'probe') : adapter.probe();
        },
        inspectCoordination: function(){const s=session();return s.ok?s.value.inspect():s;},
        captureSessionSnapshot: function(){return disposed?failure('MODULE_DISPOSED','capture-session'):reportExport('capture-session',snapshotCodec?snapshotCodec.capture():failure('ENGINE_UNSUPPORTED','capture-session'));},
        decodeSessionSnapshot: function(wire){return disposed?failure('MODULE_DISPOSED','decode-session'):snapshotCodec?snapshotCodec.decode(wire):failure('ENGINE_UNSUPPORTED','decode-session');},
        prepareNativeSaveRestore: async function(text,options){
            if(disposed)return failure('MODULE_DISPOSED','prepare-native-save-restore');
            if(!host||!snapshotCodec)return failure('ENGINE_UNSUPPORTED','prepare-native-save-restore');
            return nativeRecovery().prepareRestore(text,options);
        },
        prepareSessionRestore: function(wire,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','prepare-session-restore')):recovery().prepareRestore(wire,options);},
        applySessionRestore: function(operationId,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','apply-session-restore')):recoveryFor(operationId).applyRestore(operationId,options);},
        inspectPendingRecovery: function(){return disposed?Promise.resolve(failure('MODULE_DISPOSED','inspect-pending-recovery')):recovery().pending();},
        prepareSafetyCopy: function(options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','prepare-safety-copy')):recovery().prepare(options);},
        retrySafetyCopy: function(operationId,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','retry-safety-copy')):recoveryFor(operationId).retry(operationId,options);},
        readSafetyCopy: function(operationId,options){return disposed?Promise.resolve(failure('MODULE_DISPOSED','read-safety-copy')):recovery().read(operationId,options);},
        inspectRecoveryJob: function(operationId){return disposed?Promise.resolve(failure('MODULE_DISPOSED','inspect-recovery-job')):recovery().inspect(operationId);},
        releaseSafetyPreparation: function(operationId){return disposed?failure('MODULE_DISPOSED','release-safety-preparation'):recoveryFor(operationId).release(operationId);},
        inspectFirstExportUpgrade: function (context) {
            return disposed ? failure('MODULE_DISPOSED', 'first-export-upgrade') : upgradePolicy ? upgradePolicy.inspect(context) : failure('ENGINE_UNSUPPORTED', 'first-export-upgrade');
        },
        readFirstExportRecord: function (options) { return services.readFirstExport(options); },
        subscribeFirstExportState: listener => services.subscribeFirstExportState(listener),
        recordFirstExportOutcome: function (record, options) { return services.recordFirstExport(record, options); },
        verifyLiveTimelineArchive:(wire,budget,options)=>services.verifyLiveTimeline(wire,budget,options),
        captureConnectedRuntimeConfiguration:options=>disposed?Promise.resolve(failure('MODULE_DISPOSED','runtime-configuration-bridge')):createRuntimeConfigurationBridge(host||{}).client.captureRuntimeConfiguration(options),
        captureConnectedHistoricalConfiguration:options=>disposed?Promise.resolve(failure('MODULE_DISPOSED','rewind-export-bridge')):rewindExports?rewindExports.captureHistoricalConfiguration(options):Promise.resolve(failure('REWIND_EXPORT_UNAVAILABLE','rewind-export-bridge')),
        prepareConnectedLiveTimelineArchive:(budget,options)=>disposed?Promise.resolve(failure('MODULE_DISPOSED','live-timeline-bridge')):createLiveTimelineBridge(host||{}).client.prepareLiveTimelineArchive(budget,options),
        prepareConnectedRuntimeLogJSONL:(budget,options)=>disposed?Promise.resolve(failure('MODULE_DISPOSED','rewind-export-bridge')):rewindExports?rewindExports.prepareRuntimeLogJSONL(budget,options):Promise.resolve(failure('REWIND_EXPORT_UNAVAILABLE','rewind-export-bridge')),
        importIdbSlotsFromCloneProtection:()=>Promise.resolve(failure(disposed?'MODULE_DISPOSED':'FEATURE_DEFERRED','import-clone-idb-slots',{reason:'Native slot writes are deferred; imported saves use their separate library',persistentDataWritten:false,stateApplied:false,fullClone:false})),
        importLegacySlotsFromCloneProtection:()=>Promise.resolve(failure(disposed?'MODULE_DISPOSED':'FEATURE_DEFERRED','import-clone-legacy-slots',{reason:'Native slot writes are deferred; imported saves use their separate library',persistentDataWritten:false,stateApplied:false,fullClone:false})),
        importPartialSaves:(input,selection,budgets,options)=>(loadedSaves||(loadedSaves=createLoadedSaves(host||{},api,()=>disposed))).importPartial(input,selection,budgets,options),
        importLoadedSavesFromCloneProtection:(operationId,budgets,options)=>services.auditCloneOperation('importLoadedSaves',()=>(loadedSaves||(loadedSaves=createLoadedSaves(host||{},api,()=>disposed))).importAll(operationId,budgets,options)),
        inspectLoadedLibraryPresence:options=>(loadedSaves||(loadedSaves=createLoadedSaves(host||{},api,()=>disposed))).presence(options),
        prepareLoadedLibrarySnapshot:(budgets,options)=>(loadedSaves||(loadedSaves=createLoadedSaves(host||{},api,()=>disposed))).snapshot(budgets,options),
        verifyLoadedLibrarySnapshot:(wire,budgets,options)=>(loadedSaves||(loadedSaves=createLoadedSaves(host||{},api,()=>disposed))).verifySnapshot(wire,budgets,options),
        importLoadedLibrarySnapshot:(wire,selection,budgets,options)=>services.auditCloneOperation('importLoadedLibrarySnapshot',()=>(loadedSaves||(loadedSaves=createLoadedSaves(host||{},api,()=>disposed))).importSnapshot(wire,selection,budgets,options)),
        prepareLoadedSaveRestore:(selection,budgets,options)=>services.auditCloneOperation('prepareLoadedSaveRestore',()=>(loadedSaves||(loadedSaves=createLoadedSaves(host||{},api,()=>disposed))).prepareRestore(selection,budgets,options)),
        saveLoadedSlot:(selection,title,budget,components,options)=>services.auditCloneOperation('saveLoadedSlot',()=>slots().save(selection,title,budget,components,options)),
        deleteLoadedSlot:(selection,budget,components,options)=>services.auditCloneOperation('deleteLoadedSlot',()=>slots().remove(selection,budget,components,options)),
        prepareLoadedSlotRestore:(selection,budget,components,options)=>services.auditCloneOperation('prepareLoadedSlotRestore',()=>slots().prepareRestore(selection,budget,components,options)),
        readLoadedSlot:(selection,budget,components,options)=>slots().read(selection,budget,components,options),
        listLoadedSlotOverrides:async(budget,options)=>{try{const entries=await slots().listMetadata(budget,options);return ok({entries,metadataOnly:true,bodiesVerified:false,stateApplied:false});}catch(e){return failure(e.code||'LOADED_SLOT_LIST_FAILED','list-loaded-slot-overrides',{reason:e.message,persistentDataWritten:false,stateApplied:false});}},
        readLoadedSave:(selection,budgets,options)=>(loadedSaves||(loadedSaves=createLoadedSaves(host||{},api,()=>disposed))).read(selection,budgets,options),
        listLoadedSaves:(query,budgets,options)=>(loadedSaves||(loadedSaves=createLoadedSaves(host||{},api,()=>disposed))).list(query,budgets,options),
        createCloneTransfer:()=>createCloneTransferFlow(host||{},api,()=>disposed,d=>services.recordCloneEnvironment(d)),
        prepareCloneWorkflow:(request,options)=>workflow().prepare(request,options),
        reprepareCloneWorkflowCurrent:(id,options)=>services.auditCloneOperation('reprepareCloneWorkflowCurrent',()=>workflow().reprepare(id,options)),
        reviseCloneWorkflowAdmissionBudget:(id,patch,options)=>services.auditCloneOperation('reviseCloneWorkflowAdmissionBudget',()=>workflow().reviseAdmission(id,patch,options)),
        reviseCloneWorkflowExecutionBudget:(id,budget,options)=>services.auditCloneOperation('reviseCloneWorkflowExecutionBudget',()=>workflow().revise(id,budget,options)),
        runCloneWorkflow:(id,options)=>services.auditCloneOperation('runCloneWorkflow',async()=>{const r=await workflow().run(id,options);if(r?.ok&&r.value?.phase==='state-verified'&&r.value.coreParticipantsVerified===true&&r.value.continuityPublished===true)services.notifyFirstExportState?.(r);return r;}),
        inspectCloneWorkflow:id=>workflow().inspect(id),
        prepareCloneSessionApplication:(id,budgets,options)=>(cloneSessionPlan||(cloneSessionPlan=createCloneSessionPlan(host||{},api,()=>disposed))).prepare(id,budgets,options),
        prepareCloneSessionUndo:(id,options)=>disposed?Promise.resolve(failure('MODULE_DISPOSED','prepare-clone-session-undo')):prepareCloneSessionUndo(api,id,options),
        inspectCloneSessionApplication:id=>(cloneSessionPlan||(cloneSessionPlan=createCloneSessionPlan(host||{},api,()=>disposed))).inspect(id),
        applyRuntimeConfigurationsFromCloneProtection:(id,selection,budgets,options)=>services.auditCloneOperation('applyCloneEffectiveSettings',()=>(cloneEffectiveImport||(cloneEffectiveImport=createClonePersistentSettingsImport(host||{},api,cloneRewindProvider,()=>disposed,'effective'))).run(id,selection,budgets,options)),
        importPersistentRuntimeConfigurationsFromCloneProtection:(id,selection,budgets,options)=>services.auditCloneOperation('importClonePersistentSettings',()=>(clonePersistentImport||(clonePersistentImport=createClonePersistentSettingsImport(host||{},api,cloneRewindProvider,()=>disposed))).run(id,selection,budgets,options)),
        importCloneDataLibraries:(id,budgets,policy,options)=>(cloneDataImport||(cloneDataImport=createCloneDataImport(host||{},api,cloneRewindProvider,()=>disposed))).run(id,budgets,policy,options),
        inspectCloneDataImport:id=>(cloneDataImport||(cloneDataImport=createCloneDataImport(host||{},api,cloneRewindProvider,()=>disposed))).inspect(id),
        prepareCloneImportProtection:(input,selection,budgets,options)=>(cloneProtection||(cloneProtection=createCloneImportProtection(host||{},api,()=>disposed))).prepare(input,selection,budgets,options),
        readCloneImportProtection:(operationId,budgets,options)=>(cloneProtection||(cloneProtection=createCloneImportProtection(host||{},api,()=>disposed))).read(operationId,budgets,options),
        inspectCloneTargetExtras:(operationId,budgets,options)=>(cloneProtection||(cloneProtection=createCloneImportProtection(host||{},api,()=>disposed))).inventory(operationId,budgets,options),
        inspectCloneNormalExtras:(operationId,budgets,options)=>createCloneNormalExtraInspection(host||{},api,()=>disposed).inspect(operationId,budgets,options),
        inspectCloneNormalRemovalReceipts:(operationId,budgets,options)=>createCloneNormalRemovalReceipts(host||{},api,()=>disposed).inspect(operationId,budgets,options),
        inspectStoredTimelineAttachmentInventory:(budget,options)=>createStoredAttachmentInventory(host||{},()=>disposed).inspect(budget,options),
        prepareStoredTimelineAttachmentSnapshot:(budget,options)=>createStoredAttachmentSnapshot(host||{},()=>disposed).prepare(budget,options),
        verifyStoredTimelineAttachmentSnapshot:(wire,budget,options)=>createStoredAttachmentSnapshot(host||{},()=>disposed).verify(wire,budget,options),
        importStoredTimelineAttachmentSnapshot:(wire,selection,budget,options)=>services.auditCloneOperation('importStoredTimelineAttachmentSnapshot',()=>createStoredAttachmentImport(host||{},()=>disposed).run(wire,selection,budget,options)),
        removeCloneNativeOnlyNormalExtras:(operationId,selection,budgets,options)=>services.auditCloneOperation('removeCloneNativeOnlyNormalExtras',()=>createCloneNativeNormalExtras(host||{},api,()=>disposed).run(operationId,selection,budgets,options)),
        removeCloneNormalPairExtras:(operationId,selection,budgets,options)=>services.auditCloneOperation('removeCloneNormalPairExtras',()=>createCloneNormalPairExtras(host||{},api,()=>disposed).run(operationId,selection,budgets,options)),
        inspectCloneTimelineExtras:(operationId,budgets,options)=>createCloneTimelineExtraInspection(host||{},api,()=>disposed).inspect(operationId,budgets,options),
        inspectCloneLoadedArchiveExtras:(operationId,budgets,options)=>createCloneLoadedArchiveInspection(host||{},api,()=>disposed).inspect(operationId,budgets,options),
        removeCloneLoadedArchiveExtras:(operationId,selection,budgets,options)=>services.auditCloneOperation('removeCloneLoadedArchiveExtras',()=>createCloneLoadedArchiveExtras(host||{},api,()=>disposed).run(operationId,selection,budgets,options)),
        removeCloneLoadedSlotExtras:(operationId,selection,budgets,options)=>services.auditCloneOperation('removeCloneLoadedSlotExtras',()=>(cloneLoadedExtras||(cloneLoadedExtras=createCloneLoadedSlotExtras(host||{},api,()=>disposed))).run(operationId,selection,budgets,options)),
        prepareCloneContentExport:(request,options)=>(cloneExport||(cloneExport=createCloneContentExport(host||{},api,()=>disposed))).prepare(request,options).then(r=>reportExport('clone-export',r)),
        collectExportContent:(request,options)=>disposed?Promise.resolve(failure('MODULE_DISPOSED','collect-export-content')):!host?Promise.resolve(failure('ENGINE_UNSUPPORTED','collect-export-content')):(contentCollection||(contentCollection=createExportContentCollector(host,api))).collect(request,options),
        collectAllNativeSaves: function (policy, options) { return nativeCollection ? nativeCollection.collect(policy, options).then(r=>reportExport('all-native',r)) : Promise.resolve(failure('ENGINE_UNSUPPORTED','collect-all-native')); },
        observeOrdinaryCurrent:()=>ordinaryCurrent?ordinaryCurrent.observe():failure('ENGINE_UNSUPPORTED','observe-current'),
        inspectOrdinaryCurrent:()=>reportExport('inspect-ordinary-current',ordinaryCurrent?ordinaryCurrent.inspect():failure('ENGINE_UNSUPPORTED','inspect-current'),{deduplicate:true}),
        captureOrdinaryCurrent:(policy,options)=>reportExport('capture-ordinary-current',ordinaryCurrent?ordinaryCurrent.capture(policy,options):failure('ENGINE_UNSUPPORTED','capture-current')),
        inspectCurrentProgress: function () {
            return disposed ? failure('MODULE_DISPOSED', 'inspect-current') : reportExport('inspect-current', current ? current.inspect() : failure('ENGINE_UNSUPPORTED', 'inspect-current'), {deduplicate:true});
        },
        captureNativeSave: function (policy, options) {
            return disposed ? failure('MODULE_DISPOSED', 'capture') : reportExport('capture-current', current ? current.capture(policy, options) : adapter.createSaveCodec().captureCurrent(policy));
        },
        prepareLegacyTextCopy:options=>disposed?Promise.resolve(failure('MODULE_DISPOSED','copy-legacy-text')):prepareLegacyTextCopy(host,options),
        prepareOriginalFile:(file,options)=>disposed?Promise.resolve(failure('MODULE_DISPOSED','copy-original')):prepareOriginalFile(host,file,options),
        checkIDBRecordCopy:(ids,sha,signal)=>disposed?Promise.resolve(failure('MODULE_DISPOSED','recheck-idb-originals')):checkIDBRecordCopy(host,ids,sha,signal),
        prepareIDBRecordCopy:(ids,signal,listed,allowOmissions)=>disposed?Promise.resolve(failure('MODULE_DISPOSED','copy-idb-records')):prepareIDBRecordCopy(host,ids,signal,listed,allowOmissions),
        listBackupChoices:(options)=>disposed?Promise.resolve(failure('MODULE_DISPOSED','list-backup-choices')):backupSlotReader().listChoices(()=>readBackupSlotKeys(host),options).then(r=>services.reportSlotResult('listing',r)),
        checkSlotRevision:(ref,expected)=>disposed?Promise.resolve(failure('MODULE_DISPOSED','check-slot-revision')):
            backupSlotReader().readRevision(ref,expected).then(r=>services.reportSlotResult('revision',r,ref)),
        readListedSlot:(ref,listed)=>disposed?Promise.resolve(failure('MODULE_DISPOSED','read-listed-slot')):backupSlotReader().readListed(ref,listed).then(r=>services.reportSlotResult('selected',r,ref)),
        enumerateSlotRevisions: backends => disposed ? Promise.resolve(failure('MODULE_DISPOSED','enumerate-slot-revisions')) :
            backupSlotReader().enumerateRevisions(backends).then(r=>services.reportSlotResult('inventory',r)),
        enumerateSlots: function (backends) {
            return disposed ? Promise.resolve(failure('MODULE_DISPOSED', 'enumerate-slots')) : backupSlotReader().enumerate(backends).then(r=>services.reportSlotResult('enumerate',r));
        },
        readSlot: function (slotRef, expectedRevision) {
            return disposed ? Promise.resolve(failure('MODULE_DISPOSED', 'read-slot')) : backupSlotReader().read(slotRef, expectedRevision).then(r=>services.reportSlotResult('read',r,slotRef));
        },
        inspectMods: function () { return services.inspectMods(); },
        collectMods: function (request, options) { return services.collectMods(request, options); },
        storeNativeSave: function (request, options) { return services.save(request, options); },
        saveCurrentImplicit: function (policy, options) { return manual ? manual.save(policy, options) : Promise.resolve(failure('ENGINE_UNSUPPORTED', 'manual-current')); },
        retryCurrentImplicit: function (options) { return manual ? manual.retry(options) : Promise.resolve(failure('ENGINE_UNSUPPORTED', 'manual-current')); },
        inspectManualImplicit: function () { return manual ? manual.status() : failure('ENGINE_UNSUPPORTED', 'manual-current'); },
        abandonCurrentImplicit: function () { return manual ? manual.abandon() : failure('ENGINE_UNSUPPORTED', 'manual-current'); },
        listImplicit: function (query) { return services.list(query); },
        queryImplicit: function (request, options) { return services.query(request, options); },
        readImplicit: function (backupId,options) { return services.read(backupId,options); },
        setImplicitPinned: function (request, options) { return services.pin(request, options); },
        deleteImplicit: function (request, options) { return services.remove(request, options); },
        deleteImplicitBatch: function (request, options) { return services.removeBatch(request, options); },
        prepareNativeExport: function (backupId) { return services.prepare(backupId); },
        requestNativeDownload: function (handle) { return services.download(handle); },
        releaseNativeExport: function (handle) { return services.release(handle); },
        importRuntimeLogsFromArchive:(input,selection,budget,options)=>services.importRuntimeLogs(input,selection,budget,options),
        importAllImplicitRecordsFromArchive:(input,selection,budget,options)=>services.importNormalLibrary(input,selection,budget,options),
        importImplicitRecordFromArchive:(input,selection,budget,options)=>services.importNormalRecord(input,selection,budget,options),
        importStoredTimelineAttachmentFromArchive:(input,selection,budget,options)=>services.importStoredAttachment(input,selection,budget,options),
        prepareFullArchiveNativeRestore: function(input,selection,budget,options){return createFullArchiveNativeRestore(host||{},()=>disposed,(v,b,o)=>services.inspectFull(v,b,o),(t,o)=>api.prepareNativeSaveRestore(t,o),(w,o)=>api.prepareSessionRestore(w,o)).prepare(input,selection,budget,options);},
        verifyPortableTimelineAttachment:(wire,normal,budgets,options)=>services.verifyTimelineAttachment(wire,normal,budgets,options),
        readStoredTimelineAttachment:(selection,budgets,options)=>services.readStoredAttachment(selection,budgets,options),
        inspectPartialArchive:(input,budget,options)=>services.inspectPartial(input,budget,options),
        extractExternalOriginal:(input,budget,options)=>services.inspectFull(input,budget,options,true),
        inspectFullArchive: function(input,budget,options){return services.inspectFull(input,budget,options);},
        inspectLegacyMigration:(query,options)=>createLegacyBackupReader(host||{},()=>disposed).migrate(query,true,services,options,true),
        migrateLegacyBackup:(query,confirmed,options)=>createLegacyBackupReader(host||{},()=>disposed).migrate(query,confirmed,services,options),
        inspectLegacyBackupBody:(query,options)=>createLegacyBackupReader(host||{},()=>disposed).inspectBody(query,options),
        rereadLegacyBackup:(query,options)=>createLegacyBackupReader(host||{},()=>disposed).reread(query,options),
        readLegacyBackupPage:(query,options)=>createLegacyBackupReader(host||{},()=>disposed).page(query,options),
        prepareFullExport: function (request, options) { return services.prepareFull(request, options); },
        requestExportDownload: function (handle) { return services.download(handle); },
        releaseExport: function (handle,cause) { return services.release(handle,cause); },
        dispose: function () { runtimeConfigurationStartup?.dispose();runtimeActivation?.dispose();disposed = true; recoveryService?.dispose(); nativeRecoveryService?.dispose(); operations?.value?.dispose(); contentCollection?.dispose(); nativeCollection?.dispose(); current?.dispose(); ordinaryCurrent?.dispose(); manual?.dispose(); ui?.dispose(); services.dispose(); }
    });
    if (host) { nativeCollection = createAllNativeCollector(host, api); ui = installBackupUI(host, api); }
    return api;
}
