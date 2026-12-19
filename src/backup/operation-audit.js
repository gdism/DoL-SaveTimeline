// Admission only: the existing runtime logger owns bounds and explicit persistence.
function createBackupOperationAudit(host,emit){
    const fields=['releaseReason','downloadRequested','heldMs','atomicImportReceiptVerified','receiptSha256','slotId','componentBudgetRevised','slotCount','editableSlotsVerified','componentTransactionsVerified','executionBudgetRevised','needsFirstExportInquiry','sourceRecordIncluded','continuityAttempted','startupConfigurationRevalidated','coreParticipantsVerified','currentAppliedThisAttempt','historicalCurrentApplicationVerified','journalWritten','journalRevision','attempt','cause','stage','originalRowsVerified','sourcePacketRecordSha256','sourceArchiveSha256','crossDatabaseAtomic','protectedTargetRetained','importAttempted','persistentActivationWritten','startupEligible','activationRevision','activationSha256','activeSourceRevalidated','effectiveSettingsVerified','realtimeTemporarilyPaused','component','settingsMayHaveChanged','loadedLibraryProtected','loadedLibraryCoverageState','loadedEntriesProtected','loadedSavesVerified','loadedSavesAdded','loadedLibraryAtomic','originalArchiveRetained','sourceAttachmentsRetained','nativeSlotsWritten','committed','stateApplied','normalSaveApplied','writerCapabilitiesImported','attachmentComplete','persistentDataWritten','normalCompletionStateUpdated','alreadyStored','recordsAdded','recordsVerified','existingRecordsVerified','byteCount','wireChars','sha256','archiveSha256','normalBackupId','recordSha256','storedAttachmentVerified','preparedChainVerified','preparedLibraryVerified','backupId','revision','completion','released','diskConfirmed','status','loggingApplied','settingsApplied','rewindSettingsApplied','normalRecordPublished','normalRecordsAdded','normalRecordsVerified','declaredImplicitRecords','normalLibraryAtomic','verifiedEmptySelection','storedAttachmentsVerified','existingExtraRecordsRemoved','stagedOnly','timelineImported','logsImported','eventsVerified','eventsAdded','logBatchAtomic','environmentLedgerChanged','pendingLogsIncluded','scope','storageSha256','operationId','legacySlotsVerified','legacySlotsAdded','legacyContainerAtomic','existingExtraSlotsRemoved','idbSlotsApplied','continuityPublished','writeAttempted','writeOutcomeUncertain','idbSlotsVerified','idbSlotsAdded','nativeTablesAtomic','legacySlotsApplied'];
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

// Never send a message, dynamic mod key or source body to the runtime log.
function createSlotFailureReporter(emit){
    const previous=new Map();
    const safeParts=new Set(['envelope','state','delta','history','variables','options','maplebirch',
        'DeadwoodReblooms','LongerCombat','outfit','colors','under_uppercustom','metadata','baddies']);
    function pathOf(text){
        if(typeof text!=='string'||!text.startsWith('$'))return null;
        return '$'+text.slice(1,257).split('.').slice(1,17).map(part=>{
            const m=/^([A-Za-z_]+)((?:\[\d{1,5}\])*)$/.exec(part);
            return m&&safeParts.has(m[1])?'.'+m[1]+m[2]:'.*';
        }).join('');
    }
    function row(stage,ref,error){
        const backend=ref?.backend;
        if(!['idb','legacy'].includes(backend))return;
        const slot=ref.kind==='auto'?'auto':typeof ref.id==='string'&&/^\d{1,4}$/.test(ref.id)?ref.id:'unknown';
        const key=stage+'|'+backend+'|'+slot;
        if(!error){previous.delete(key);return;}
        const cause=error.details?.cause||error;
        const details=cause.details||cause;
        const code=['CODEC_UNSUPPORTED_TYPE','SLOT_READ_FAILED','SOURCE_CHANGED','ENGINE_UNSUPPORTED',
            'SAVE_FORMAT_INVALID','NATIVE_LOAD_RESTRICTED','IDB_COPY_FAILED'].includes(cause.code)?cause.code:'OTHER';
        const phase=['read-slot','enumerate-slots','list-slot-details','verify-native','encode-native',
            'decode','copy-idb-records'].includes(cause.phase)?cause.phase:stage;
        const path=pathOf(details.path||error.details?.path);
        const reason=String(details.reason||'');
        const category=/marker|reviv/i.test(reason)?'marker':/array/i.test(reason)?'array':
            /accessor/i.test(reason)?'accessor':/cycle|cyclic|shared reference/i.test(reason)?'reference':code;
        const signature=[phase,code,category,path].join('|');
        if(previous.get(key)===signature)return;
        const result=emit('backup-slot-failed',{stage,backend,slot,phase,code,category,path});
        if(result?.ok){
            if(previous.size>=2048&&!previous.has(key))previous.delete(previous.keys().next().value);
            previous.set(key,signature);
        }
    }
    return function report(stage,result,ref){
        try{
            if(ref)row(stage,ref,result.ok?null:result);
            else if(result.ok){
                for(const b of result.value.backends)row(stage,{backend:b.backend},b.error);
                for(const s of result.value.slots)row(stage,s.slotRef,s.error);
            }
        }catch{ /* Logging must not affect collection. */ }
        return result;
    };
}
