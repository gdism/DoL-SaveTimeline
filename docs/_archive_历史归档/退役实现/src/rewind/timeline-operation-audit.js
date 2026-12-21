// Admission only: the existing runtime logger owns bounds and explicit persistence.
function createTimelineOperationAudit(host,emit){
    const fields=['originalRowsVerified','sourcePacketRecordSha256','sourceArchiveSha256','crossDatabaseAtomic','protectedTargetRetained','importAttempted','persistentActivationWritten','startupEligible','activationRevision','activationSha256','activeSourceRevalidated','effectiveSettingsVerified','realtimeTemporarilyPaused','component','settingsMayHaveChanged','committed','stateApplied','normalSaveApplied','writerCapabilitiesImported','attachmentComplete','persistentDataWritten','normalCompletionStateUpdated','alreadyStored','recordsAdded','recordsVerified','existingRecordsVerified','byteCount','wireChars','sha256','archiveSha256','normalBackupId','recordSha256','storedAttachmentVerified','preparedChainVerified','preparedLibraryVerified','loggingApplied','automaticFlagsApplied','automaticFlagApplicationAttempted','flagsMayHaveChanged','automaticRecording','automaticHistorical','recordingRestarted','historicalBackgroundReleased','historicalParametersApplied','historicalParametersApplicationAttempted','parametersMayHaveChanged','backgroundStarted','timelinePolicyApplied','timelinePolicyApplicationAttempted','policyMayHaveChanged','generation','verifiedCacheApplied','verifiedCacheApplicationAttempted','cacheEvictionMayHaveOccurred','settingsApplied','rewindSettingsApplied','normalRecordPublished','stagedOnly','timelineImported','scope','storageSha256','revision'];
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
    async function run(operation,action){
        if(sessionId===null){try{sessionId=host.crypto.randomUUID();}catch(_){sessionId='unavailable';}}
        const started=now(),base={auditSessionId:sessionId,sequence:++sequence,operation};
        event('timeline-data-operation-started',base);
        try{
            const result=await action(),success=primitive(result,'ok')===true;
            const descriptor=Object.getOwnPropertyDescriptor(result||{},success?'value':'details');
            const facts=descriptor&&!descriptor.get&&!descriptor.set?descriptor.value:null,summary={};
            for(const key of fields){const v=primitive(facts,key);if(v!==undefined)summary[key]=v;}
            event('timeline-data-operation-finished',{...base,outcome:success?'succeeded':'failed',code:success?null:primitive(result,'code')||'UNKNOWN_FAILURE',elapsedMs:Math.max(0,now()-started),facts:summary});
            return result;
        }catch(e){
            event('timeline-data-operation-finished',{...base,outcome:'threw',code:primitive(e,'code')||'UNEXPECTED_ERROR',elapsedMs:Math.max(0,now()-started),facts:{}});
            throw e;
        }
    }
    return Object.freeze({run});
}
