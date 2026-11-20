// Admission only: the existing runtime logger owns bounds and explicit persistence.
function createBackupOperationAudit(host,emit){
    const fields=['originalRowsVerified','sourcePacketRecordSha256','sourceArchiveSha256','crossDatabaseAtomic','protectedTargetRetained','importAttempted','persistentActivationWritten','startupEligible','activationRevision','activationSha256','activeSourceRevalidated','effectiveSettingsVerified','realtimeTemporarilyPaused','component','settingsMayHaveChanged','loadedLibraryProtected','loadedLibraryCoverageState','loadedEntriesProtected','loadedSavesVerified','loadedSavesAdded','loadedLibraryAtomic','originalArchiveRetained','sourceAttachmentsRetained','nativeSlotsWritten','committed','stateApplied','normalSaveApplied','writerCapabilitiesImported','attachmentComplete','persistentDataWritten','normalCompletionStateUpdated','alreadyStored','recordsAdded','recordsVerified','existingRecordsVerified','byteCount','wireChars','sha256','archiveSha256','normalBackupId','recordSha256','storedAttachmentVerified','preparedChainVerified','preparedLibraryVerified','backupId','revision','completion','released','diskConfirmed','status','loggingApplied','settingsApplied','rewindSettingsApplied','normalRecordPublished','normalRecordsAdded','normalRecordsVerified','declaredImplicitRecords','normalLibraryAtomic','verifiedEmptySelection','storedAttachmentsVerified','existingExtraRecordsRemoved','stagedOnly','timelineImported','logsImported','eventsVerified','eventsAdded','logBatchAtomic','environmentLedgerChanged','pendingLogsIncluded','scope','storageSha256','operationId','legacySlotsVerified','legacySlotsAdded','legacyContainerAtomic','existingExtraSlotsRemoved','idbSlotsApplied','continuityPublished','writeAttempted','writeOutcomeUncertain','idbSlotsVerified','idbSlotsAdded','nativeTablesAtomic','legacySlotsApplied'];
    let sequence=0,sessionId=null;
    const now=()=>host.performance?.now?.()??Date.now();
    function primitive(object,key){
        if(!object||typeof object!=='object')return undefined;
        const descriptor=Object.getOwnPropertyDescriptor(object,key);
        if(!descriptor||descriptor.get||descriptor.set)return undefined;
        const v=descriptor.value;
        return typeof v==='boolean'||typeof v==='string'&&v.length<=128||typeof v==='number'&&Number.isFinite(v)?v:undefined;
    }
    function event(kind,details){try{emit(kind,details);}catch(_){}}
    function start(operation){if(sessionId===null){try{sessionId=host.crypto.randomUUID();}catch(_){sessionId='unavailable';}}const base={auditSessionId:sessionId,sequence:++sequence,operation},started=now();event('backup-data-operation-started',base);return {base,started};}
    function finish(work,result,thrown){const success=!thrown&&primitive(result,'ok')===true,descriptor=Object.getOwnPropertyDescriptor(result||{},success?'value':'details'),facts=descriptor&&!descriptor.get&&!descriptor.set?descriptor.value:null,summary={};if(!thrown)for(const key of fields){const v=primitive(facts,key);if(v!==undefined)summary[key]=v;}event('backup-data-operation-finished',{...work.base,outcome:thrown?'threw':success?'succeeded':'failed',code:success?null:primitive(result,'code')||(thrown?'UNEXPECTED_ERROR':'UNKNOWN_FAILURE'),elapsedMs:Math.max(0,now()-work.started),facts:summary});}
    async function run(operation,action){const work=start(operation);try{const result=await action();finish(work,result,false);return result;}catch(e){finish(work,e,true);throw e;}}
    function sync(operation,action){const work=start(operation);try{const result=action();finish(work,result,false);return result;}catch(e){finish(work,e,true);throw e;}}
    return Object.freeze({run,sync});
}
