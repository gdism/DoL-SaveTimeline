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
function createFailureLogHelpers(){
    const safeParts=new Set([
        'envelope','state','delta','history','moment','variables','active','metadata','baddies',
        'random','expired','mapKey','mapValue','set','slots','autosave',
        'options','outfit','worn','wardrobe','colors','under_uppercustom',
        'NPCName','NPCList','npc','player','body','clothing','feats','plants','farm','children',
        'shop','combat','enemy','location','passage','saveId','saveName',
        'iModConfigs','iModVar','iModNpc','maplebirch','DeadwoodReblooms','LongerCombat',
        'modData','mods','mod','config','settings','data','items','list','cache','type','id','name','value','get','set'
    ]);
    const safeCodes=new Set([
        'CODEC_UNSUPPORTED_TYPE','SLOT_READ_FAILED','SOURCE_CHANGED','ENGINE_UNSUPPORTED','ENGINE_NOT_READY','ENGINE_BUSY',
        'SAVE_FORMAT_INVALID','NATIVE_LOAD_RESTRICTED','IDB_COPY_FAILED','MISSING_CONTENT','CAPTURE_RESTRICTED','CAPTURE_FAILED',
        'CAPTURE_BUSY','CAPTURE_LIMIT','SESSION_FORMAT_INVALID','MOMENT_FORMAT_INVALID','ARCHIVE_LIMIT','SAVE_EXPANSION_LIMIT',
        'REWIND_DATA_UNAVAILABLE','COLLECTION_FAILED','CONTENT_COLLECTION_FAILED','CLONE_CONTENT_EXPORT_FAILED',
        'MOD_PACKAGE_UNAVAILABLE','ATTACHMENT_UNAVAILABLE','ATTACHMENT_COVERAGE_CHANGED','ATTACHMENT_COVERAGE_UNSUPPORTED',
        'ATTACHMENT_COVERAGE_UNAVAILABLE','LOADED_LIBRARY_BUDGET_REQUIRED','PERSISTENT_SETTINGS_UNAVAILABLE',
        'CURRENT_SESSION_UNAVAILABLE','LOG_PENDING_UNAVAILABLE','LOG_EXPORT_LIMIT','OPERATION_BUSY','COLLECTION_BUSY',
        'ENVIRONMENT_MISMATCH','CANCELLED'
    ]);
    const safePhases=new Set([
        'read-slot','enumerate-slots','list-slot-details','verify-native','encode-native','encode','decode','copy-idb-records',
        'capture-session','encode-moment','decode-moment','inspect-current','capture-current','capture',
        'collect-all-native','collect-export-content','prepare-clone-content-export','prepare-full-export'
    ]);
    const safeCloneStages=new Set([
        'request','collect-confirmed-content','collect-loaded-library','check-physical-attachment-coverage','build-confirmed-content'
    ]);
    function shortHash(text){
        let h=0x811c9dc5;
        for(let i=0;i<text.length;i++){h^=text.charCodeAt(i);h=Math.imul(h,0x01000193)>>>0;}
        return h.toString(16).padStart(8,'0').slice(0,6);
    }
    function pathOf(text){
        if(typeof text!=='string'||!text.startsWith('$'))return null;
        const src=text.slice(1,257);
        let pos=0,out='$',count=0;
        while(pos<src.length&&count<16){
            if(src[pos]==='.'){
                pos++;
                const start=pos;
                while(pos<src.length&&src[pos]!=='.'&&src[pos]!=='[')pos++;
                const name=src.slice(start,pos);
                if(!name)continue;
                count++;
                out+=safeParts.has(name)?'.'+name:'.*#'+shortHash(name);
            }else if(src[pos]==='['){
                if(src[pos+1]==="'"){
                    const end=src.indexOf("']",pos+2);
                    const raw=end===-1?src.slice(pos+2):src.slice(pos+2,end);
                    pos=end===-1?src.length:end+2;
                    count++;
                    out+=safeParts.has(raw)?'.'+raw:'.*#'+shortHash(raw);
                }else{
                    const end=src.indexOf(']',pos+1);
                    const idx=end===-1?src.slice(pos+1):src.slice(pos+1,end);
                    pos=end===-1?src.length:end+1;
                    if(/^\d{1,5}$/.test(idx))out+='['+idx+']';
                    else{count++;out+='.*#'+shortHash(idx);}
                }
            }else{
                const nextDot=src.indexOf('.',pos),nextBr=src.indexOf('[',pos);
                const end=nextDot===-1?(nextBr===-1?src.length:nextBr):(nextBr===-1?nextDot:Math.min(nextDot,nextBr));
                const raw=src.slice(pos,end);
                pos=end;
                count++;
                out+=safeParts.has(raw)?'.'+raw:'.*#'+shortHash(raw);
            }
        }
        return out;
    }
    function sanitizeRef(ref){
        const backend=ref?.backend;
        if(!['idb','legacy'].includes(backend))return null;
        const slot=ref.kind==='auto'?'auto':typeof ref.id==='string'&&/^\d{1,4}$/.test(ref.id)?ref.id:'unknown';
        return {backend,slot};
    }
    function classify(stage,error){
        const cause=error.details?.cause||error;
        const details=cause.details||cause;
        const code=safeCodes.has(cause.code)?cause.code:safeCodes.has(error.code)?error.code:'OTHER';
        const phase=safePhases.has(cause.phase)?cause.phase:safePhases.has(error.phase)?error.phase:stage;
        const cloneExportStage=safeCloneStages.has(error.details?.cloneExportStage)?error.details.cloneExportStage:null;
        const path=pathOf(details.path||error.details?.path);
        const frameRaw=details.frameIndex??error.details?.frameIndex;
        const frameIndex=Number.isSafeInteger(frameRaw)&&frameRaw>=0&&frameRaw<100000?frameRaw:null;
        const reason=String(details.reason||error.details?.reason||'');
        const category=/baddies/i.test(reason)?'baddies':
            /prototype/i.test(reason)?'prototype':
            /marker|reviv/i.test(reason)?'marker':
            /array/i.test(reason)?'array':
            /accessor/i.test(reason)?'accessor':
            /cycle|cyclic|shared reference/i.test(reason)?'reference':
            /function/i.test(reason)?'function':
            /symbol/i.test(reason)?'symbol':
            /reserved/i.test(reason)?'reserved-key':
            /nesting|depth|limit|expansion/i.test(reason)?'limit':code;
        const ref=sanitizeRef(details.slotRef||error.details?.slotRef);
        return {phase,code,category,path,cloneExportStage,frameIndex,ref};
    }
    return {classify,sanitizeRef};
}

function createSlotFailureReporter(emit){
    const previous=new Map(),{classify,sanitizeRef}=createFailureLogHelpers();
    function row(stage,ref,error){
        const cleanRef=sanitizeRef(ref);
        if(!cleanRef)return;
        const {backend,slot}=cleanRef;
        const key=stage+'|'+backend+'|'+slot;
        if(!error){previous.delete(key);return;}
        const info=classify(stage,error);
        const signature=[info.phase,info.code,info.category,info.path||'',info.frameIndex??''].join('|');
        if(previous.get(key)===signature)return;
        const payload={stage,backend,slot,phase:info.phase,code:info.code,category:info.category,path:info.path};
        if(info.frameIndex!==null)payload.frameIndex=info.frameIndex;
        const result=emit('backup-slot-failed',payload);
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

function createExportFailureReporter(emit){
    const previous=new Map(),{classify}=createFailureLogHelpers();
    return function report(stage,result,options){
        try{
            const key=String(stage||'export');
            if(!result||result.ok||result.code==='MODULE_DISPOSED'){if(result?.ok)previous.delete(key);return result;}
            const info=classify(key,result);
            const signature=[info.phase,info.cloneExportStage||'',info.code,info.category,info.path||'',info.frameIndex??'',info.ref?.backend||'',info.ref?.slot||''].join('|');
            if(options?.deduplicate&&previous.get(key)===signature)return result;
            const payload={stage:key,phase:info.phase,code:info.code,category:info.category,path:info.path};
            if(info.cloneExportStage)payload.cloneExportStage=info.cloneExportStage;
            if(info.frameIndex!==null)payload.frameIndex=info.frameIndex;
            if(info.ref){payload.backend=info.ref.backend;payload.slot=info.ref.slot;}
            const written=emit('backup-export-failed',payload);
            if(options?.deduplicate&&written?.ok){
                if(previous.size>=256&&!previous.has(key))previous.delete(previous.keys().next().value);
                previous.set(key,signature);
            }
        }catch{ /* Logging must not affect collection. */ }
        return result;
    };
}
