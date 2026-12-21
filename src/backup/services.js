function createBackupServices(host, mode) {
    let logImporter,normalImporter,attachmentImporter,loggingApplication,runtimeSettings,liveVerifier,repository,firstExportState,providerPublication,runtimeConfiguration,automaticLogs,diagnostics,portableVerifier,storedReader,disposed=false;
    function storedRuntime(){return runtimeSettings||(runtimeSettings=createRuntimeConfigurationStorage(host,'backup',()=>disposed));}
    function portable(){return portableVerifier||(portableVerifier=createPortableTimelineVerifier(host));}
    function stored(){
        if(storedReader)return storedReader;
        const verifier=portable(),driver=createTimelineAttachmentStore(host);
        // Only the existing store's read method is passed through. No persistence API is published.
        const readOnly=Object.freeze({read:driver.read});
        return storedReader=createTimelineAttachmentPersistence(host,()=>disposed,()=>{
            const p=host.rewindReadPriority;if(p==null)return false;
            if(!p.ok||p.value?.version!==1||typeof p.value.realtimeBusy!=='boolean')throw Object.assign(Error('Unknown readonly priority protocol'),{code:'PRIORITY_UNAVAILABLE'});
            return p.value.realtimeBusy;
        },{copyBudgets:verifier.copyBudgets,verify:verifier.verify,readNormal:(id,o)=>repo().read(id,o)},readOnly);
    }
    function diagnosticFacts(){const p=host.rewindReadPriority,valid=p==null||p.ok&&p.value?.version===1&&typeof p.value.realtimeBusy==='boolean';return {module:'backup',mode,activeOperations:controllers.size,inFlight:controllers.size>0,preparedExports:exports.size,realtimeBusy:!valid||!!p?.value.realtimeBusy,priorityUnavailable:!valid};}
    function runtimeSettingsSnapshot(){const a=autoLogs().inspect().value;return {logging:{...logs().configuration(),automatic:a.enabled,intervalMs:a.intervalMs},rewind:null};}
    function autoLogs(){return automaticLogs||(automaticLogs=createAutomaticRuntimeLogging(host,logs,'backup'));}
    function logs(){return diagnostics||(diagnostics=createRuntimeDiagnostics(host,diagnosticFacts,undefined,'backup'));}
    const audit=createBackupOperationAudit(host,(kind,details)=>{if(diagnostics)diagnostics.record(kind,details);});
    const exports=new Map(),controllers=new Set(),maxExports=4,firstExportListeners=new Set();
    function firstExportChanged(r){if(r?.ok&&!disposed)for(const f of firstExportListeners)try{f();}catch(_){}return r;}
    function repo(){
        if(!repository)repository=createBackupRepository(host,createBackupStore(host),mode==='combined'?'required-unavailable':'absent');
        return repository;
    }
    function firstExport(){
        if(!firstExportState)firstExportState=createFirstExportState(host,createFirstExportStore(host));
        return firstExportState;
    }
    function unavailable(phase){return failure('MODULE_DISPOSED',phase);}
    async function controlled(phase,options,action){
        if(disposed)return unavailable(phase);
        if(!host.AbortController)return failure('ENGINE_UNSUPPORTED',phase,{reason:'Cancellation controller unavailable'});
        const controller=new host.AbortController(),forward=()=>controller.abort();controllers.add(controller);
        try{
            options?.signal?.addEventListener('abort',forward,{once:true});if(options?.signal?.aborted)forward();
            return await action(controller.signal);
        }catch(e){return failure(typeof e.code==='string'?e.code:'BACKUP_OPERATION_FAILED',phase,{reason:e.message});}
        finally{controllers.delete(controller);options?.signal?.removeEventListener('abort',forward);}
    }
    const releaseCauses=new Set(['selection','refresh','cancel','reprepare','dispose','limits','copy',
        'source-recheck','original-recheck','legacy-recheck','obsolete','coverage']);
    function release(handle,cause){
        const item=exports.get(handle);
        if(!item)return failure('EXPORT_HANDLE_INVALID','release-export');
        const facts={releaseReason:releaseCauses.has(cause)?cause:'caller',downloadRequested:item.downloadRequested,
            heldMs:Math.max(0,Date.now()-item.retainedAt)};
        try{host.URL.revokeObjectURL(item.url);return ok({released:true,...facts});}
        catch(e){return failure('EXPORT_RELEASE_FAILED','release-export',{...facts,reason:e.message});}
        finally{exports.delete(handle);}
    }
    function retain(payload,metadata,mime){
        if(disposed)return unavailable('prepare-export');
        if(exports.size>=maxExports)return failure('EXPORT_LIMIT','prepare-export',{reason:'Release an existing export first'});
        if(!host.Blob||!host.URL?.createObjectURL||!host.document)return failure('ENGINE_UNSUPPORTED','prepare-export',{reason:'Browser download unavailable'});
        const handle=host.crypto.randomUUID(),blob=new host.Blob([payload],{type:mime});
        const item=Object.assign({url:host.URL.createObjectURL(blob),downloadRequested:false,retainedAt:Date.now()},metadata);exports.set(handle,item);
        return ok(Object.assign({handle:handle},metadata));
    }
    async function prepare(backupId){
        try{
        if(disposed)return unavailable('prepare-export');
        if(exports.size>=maxExports)return failure('EXPORT_LIMIT','prepare-export',{reason:'Release an existing export first'});
        const result=await repo().read(backupId);
        if(!result.ok)return result;
        if(disposed)return unavailable('prepare-export');
        // Recheck after asynchronous reads so concurrent preparations remain bounded.
        if(exports.size>=maxExports)return failure('EXPORT_LIMIT','prepare-export');
        if(!host.Blob || !host.URL?.createObjectURL || !host.document)return failure('ENGINE_UNSUPPORTED','prepare-export',{reason:'Browser download unavailable; verified text remains readable'});
        const retained=retain(result.value.text,{filename:backupId+'.save',sha256:result.value.record.payloadSha256,byteCount:result.value.record.payloadBytes},'text/plain;charset=utf-8');
        if(retained.ok)retained.warnings=result.warnings;
        return retained;
        }catch(e){return failure('EXPORT_PREPARE_FAILED','prepare-export',{reason:e.message});}
    }
    function download(handle){
        if(disposed)return unavailable('request-download');
        const item=exports.get(handle);
        if(!item)return failure('EXPORT_HANDLE_INVALID','request-download');
        if(host.navigator?.userActivation?.isActive === false)return failure('USER_ACTION_REQUIRED','request-download',{reason:'Click the export control after preparation'});
        let anchor;
        try{
            anchor=host.document.createElement('a');anchor.href=item.url;anchor.download=item.filename;anchor.hidden=true;
            host.document.body.appendChild(anchor);anchor.click();item.downloadRequested=true;
            return ok({status:'download-requested',diskConfirmed:false,filename:item.filename,sha256:item.sha256,byteCount:item.byteCount,completion:item.completion});
        }catch(e){return failure('DOWNLOAD_REQUEST_FAILED','request-download',{reason:e.message});}
        finally{anchor?.remove();}
    }
    const core={
        runtimeSettingsSnapshot,
        runtimeConfigurationStorage:()=>storedRuntime(),
        snapshotRuntimeConfiguration:options=>storedRuntime().snapshot(options),
        recordCloneEnvironment:details=>logs().record('clone-environment-checked',details),
        recordRuntimeConfigurationStartup:details=>{try{logs().record('runtime-configuration-startup',details);}catch(_){}},
        applyRuntimeLoggingConfiguration:(record,options)=>(loggingApplication||(loggingApplication=createRuntimeLoggingApplication(host,'backup',()=>({...logs().configuration(),automatic:autoLogs().inspect().value.enabled,intervalMs:autoLogs().inspect().value.intervalMs}),input=>autoLogs().applySettings(input),()=>disposed))).apply(record,options),
        readRuntimeConfiguration:options=>storedRuntime().read(options),
        saveRuntimeConfiguration:(record,expected,options)=>storedRuntime().save(record,expected,options),
        captureRuntimeConfiguration:options=>disposed?Promise.resolve(unavailable('runtime-configuration')):(runtimeConfiguration||(runtimeConfiguration=createRuntimeConfigurationCapture(host,'backup',runtimeSettingsSnapshot,()=>disposed))).capture(options),
        enableAutomaticRuntimeLogging:()=>disposed?unavailable('runtime-diagnostics'):autoLogs().enable(),
        configureAutomaticRuntimeLogging:input=>disposed?unavailable('runtime-diagnostics'):autoLogs().configure(input),
        inspectAutomaticRuntimeLogging:()=>disposed?unavailable('runtime-diagnostics'):autoLogs().inspect(),
        configureRuntimeLogBuffer:budget=>disposed?unavailable('runtime-diagnostics'):logs().configureShared(budget),
        enableRuntimeDiagnostics:budget=>disposed?unavailable('runtime-diagnostics'):logs().enable(budget),
        recordRuntimeSnapshot:()=>disposed?unavailable('runtime-diagnostics'):logs().snapshot(),
        inspectRuntimeDiagnostics:()=>disposed?unavailable('runtime-diagnostics'):logs().inspect(),
        flushRuntimeDiagnostics:options=>disposed?Promise.resolve(unavailable('runtime-diagnostics')):logs().flush(options),
        prepareRuntimeLogJSONL:(budget,options)=>disposed?Promise.resolve(unavailable('runtime-diagnostics')):logs().prepare(budget,options),
        readRuntimeLogPage:query=>disposed?Promise.resolve(unavailable('runtime-diagnostics')):logs().page(query),
        publishHistoricalProvider:function(){
            if(disposed)return unavailable('publish-historical-provider');if(providerPublication)return ok({published:true,version:1});
            const r=createHistoricalBackupBridge(host).publish({version:1,isLive:()=>!disposed,list:(q,o)=>controlled('list-historical-metadata',o,signal=>repo().list(q,{strictIndex:true,signal:signal})),read:(id,o)=>controlled('read-implicit',o,signal=>repo().read(id,{signal:signal}))});
            if(!r.ok)return r;providerPublication=r.value;return ok({published:true,version:1});
        },
        inspectLegacyRequest:(id,options)=>controlled('inspect-legacy-request',options,signal=>repo().inspectLegacyRequest(id,{signal})),
        save:async function(request,options){
            if(disposed)return unavailable('save-implicit');
            if(!host.AbortController)return failure('ENGINE_UNSUPPORTED','save-implicit',{reason:'Cancellation controller unavailable'});
            const controller=new host.AbortController(),forward=()=>controller.abort();
            controllers.add(controller);
            try{
                options?.signal?.addEventListener('abort',forward,{once:true});
                if(options?.signal?.aborted)forward();
                return await repo().save(request,{signal:controller.signal});
            }catch(e){return failure('BACKUP_STORAGE_FAILED','save-implicit',{reason:e.message});}
            finally{controllers.delete(controller);options?.signal?.removeEventListener('abort',forward);}
        },
        completeAttachment:(selection,ref,options)=>controlled('complete-normal-attachment',options,signal=>repo().completeAttachment(selection,ref,{signal,check:options?.check})),
        read:(backupId,options)=>controlled('read-implicit',options,signal=>repo().read(backupId,{signal:signal})),
        readFirstExport:options=>controlled('read-first-export',options,signal=>firstExport().read({signal:signal})),
        replaceFirstExport:(record,expected,options)=>controlled('replace-first-export',options,signal=>firstExport().replace(record,expected,{signal,check:options?.check})),
        recordFirstExport:(record,options)=>controlled('record-first-export',options,signal=>firstExport().remember(record,{signal:signal})).then(firstExportChanged),
        notifyFirstExportState:firstExportChanged,
        subscribeFirstExportState:listener=>{if(disposed||typeof listener!=='function')return ()=>{};firstExportListeners.add(listener);return ()=>firstExportListeners.delete(listener);},
        listHistorical:(query,options)=>controlled('list-historical-metadata',options,signal=>repo().list(query,{strictIndex:true,signal:signal})),
        list:query=>disposed?Promise.resolve(unavailable('list-implicit')):repo().list(query),
        query:(request,options)=>controlled('query-implicit',options,signal=>repo().query(request,{signal:signal})),
        pin:(request,options)=>controlled('pin-implicit',options,signal=>repo().pin(request,{signal:signal})),
        remove:(request,options)=>controlled('delete-implicit',options,signal=>repo().remove(request,{signal:signal})),
        removeBatch:(request,options)=>controlled('delete-implicit-batch',options,signal=>repo().removeBatch(request,{signal:signal})),
        inspectMods:()=>disposed?Promise.resolve(unavailable('inspect-mods')):createModCollector(host).inspect(),
        collectMods:(request,options)=>controlled('collect-mods',options,signal=>createModCollector(host).collect(request,{signal:signal,onProgress:options?.onProgress})),
        verifyLiveTimeline:(wire,budget,options)=>controlled('verify-live-timeline',options,signal=>(liveVerifier||(liveVerifier=createLiveTimelineArchive(host,()=>disposed,()=>{const p=host.rewindReadPriority;if(p!=null&&(!p.ok||p.value?.version!==1||typeof p.value.realtimeBusy!=='boolean'))throw Object.assign(Error('Known readonly priority protocol required'),{code:'PRIORITY_UNAVAILABLE'});return !!p?.value.realtimeBusy;}))).verify(wire,budget,{signal})),
        verifyTimelineAttachment:(wire,normal,budgets,options)=>controlled('verify-portable-timeline',options,signal=>portable().verify(wire,normal,budgets,{signal})),
        readStoredAttachment:(selection,budgets,options)=>controlled('read-stored-timeline-attachment',options,signal=>stored().read(selection,budgets,{signal})),
        importRuntimeLogs:(input,selection,budget,options)=>controlled('import-original-operation-logs',options,signal=>(logImporter||(logImporter=createFullArchiveLogImport(host,()=>disposed,(v,b,o)=>createFullArchiveInspector(host).inspect(v,b,o)))).importAll(input,selection,budget,{signal,attachmentBudgets:options?.attachmentBudgets,liveTimelineBudgets:options?.liveTimelineBudgets,loadedLibraryBudgets:options?.loadedLibraryBudgets,loadedArchiveBudget:options?.loadedArchiveBudget,logBudget:options?.logBudget})),
        importNormalLibrary:(input,selection,budget,options)=>controlled('import-original-normal-library',options,signal=>(normalImporter||(normalImporter=createFullArchiveNormalImport(host,()=>disposed,(v,b,o)=>createFullArchiveInspector(host).inspect(v,b,o)))).importAll(input,selection,budget,{signal,attachmentBudgets:options?.attachmentBudgets,liveTimelineBudgets:options?.liveTimelineBudgets,loadedLibraryBudgets:options?.loadedLibraryBudgets,loadedArchiveBudget:options?.loadedArchiveBudget})),
        importNormalRecord:(input,selection,budget,options)=>controlled('import-original-normal-record',options,signal=>(normalImporter||(normalImporter=createFullArchiveNormalImport(host,()=>disposed,(v,b,o)=>createFullArchiveInspector(host).inspect(v,b,o)))).importSelected(input,selection,budget,{signal,attachmentBudgets:options?.attachmentBudgets,liveTimelineBudgets:options?.liveTimelineBudgets,loadedLibraryBudgets:options?.loadedLibraryBudgets,loadedArchiveBudget:options?.loadedArchiveBudget})),
        importStoredAttachment:(input,selection,budget,options)=>controlled('import-stored-timeline-attachment',options,signal=>(attachmentImporter||(attachmentImporter=createFullArchiveStoredAttachmentImport(host,()=>disposed,(v,b,o)=>createFullArchiveInspector(host).inspect(v,b,o)))).importSelected(input,selection,budget,{signal,attachmentBudgets:options?.attachmentBudgets,liveTimelineBudgets:options?.liveTimelineBudgets,loadedLibraryBudgets:options?.loadedLibraryBudgets,loadedArchiveBudget:options?.loadedArchiveBudget})),
        inspectPartial:(input,budget,options)=>controlled('inspect-partial-archive',options,signal=>createFullArchiveInspector(host).inspectPartial(input,budget,{signal,check:options?.check})),
        inspectFull:(input,budget,options,extract=false)=>controlled('inspect-full-archive',options,signal=>createFullArchiveInspector(host).inspect(input,budget,{signal,attachmentBudgets:options?.attachmentBudgets,storedAttachmentBudget:options?.storedAttachmentBudget,liveTimelineBudgets:options?.liveTimelineBudgets,loadedLibraryBudgets:options?.loadedLibraryBudgets,loadedArchiveContext:options?.loadedArchiveContext,loadedArchiveBudget:options?.loadedArchiveBudget,check:()=>{if(disposed)throw Object.assign(Error('Inspector disposed'),{code:'MODULE_DISPOSED'});options?.check?.();}},extract)),
        prepareFull:(request,options)=>controlled('prepare-full-export',options,async signal=>{
            if(signal.aborted)return failure('CANCELLED','prepare-full-export');
            // Preserve the frozen request guarantee before reading any persistent state.
            const archive=createFullArchive(host),input=archive.freeze(request);
            if(!Object.hasOwn(input,'continuity')){
                const state=await firstExport().read({signal:signal});
                if(!state.ok)return state;
                input.continuity=state.value.record;
            }
            const built=await archive.build(input,{signal:signal,onProgress:options?.onProgress});
            if(!built.ok)return built;
            if(signal.aborted)return failure('CANCELLED','prepare-full-export');
            const result=retain(built.value.bytes,{filename:built.value.filename,sha256:built.value.sha256,byteCount:built.value.byteCount,completion:built.value.manifest.completion},'application/zip');
            if(result.ok){result.value.manifest=built.value.manifest;result.value.manifestSha256=built.value.manifestSha256;result.warnings=built.warnings;}
            return result;
        }),
        reportSlotResult:createSlotFailureReporter((kind,details)=>diagnostics?.record(kind,details)),
        reportExportResult:createExportFailureReporter((kind,details)=>diagnostics?.record(kind,details)),
        auditCloneOperation:(operation,action)=>audit.run(operation,action),
        prepare:prepare,download:download,release:release,
        dispose:function(){disposed=true;firstExportListeners.clear();runtimeSettings?.dispose();liveVerifier?.dispose();automaticLogs?.dispose();diagnostics?.dispose();storedReader?.dispose();portableVerifier?.dispose();providerPublication?.dispose();for(const controller of controllers)controller.abort();for(const handle of exports.keys())release(handle);}
    };
    const audited=['importRuntimeLogs','importNormalLibrary','importNormalRecord','importStoredAttachment','applyRuntimeLoggingConfiguration','readRuntimeConfiguration','saveRuntimeConfiguration','save','completeAttachment','read','readFirstExport','recordFirstExport','query','pin','remove','removeBatch','collectMods','verifyTimelineAttachment','verifyLiveTimeline','readStoredAttachment','inspectFull','prepareFull','prepare'];
    for(const name of audited){const action=core[name];core[name]=(...args)=>audit.run(name,()=>action(...args));}
    // Download and release stay synchronous: preserve the user-activation boundary.
    for(const name of ['download','release']){const action=core[name];core[name]=(...args)=>audit.sync(name,()=>action(...args));}
    return Object.freeze(core);
}
