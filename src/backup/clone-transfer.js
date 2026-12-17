// A player action coordinator. Selecting or preparing a file never authorizes application.
function cloneTransferDefaults() { return Object.freeze({ maxFileBytes: 134217728, protectionMaxBytes: 536870912, protectionMaxMs: 300000, executionMaxMs: 600000, executionMaxSteps: 200, executionIdlePollMs: 100, zipMaxEntries: 4096, zipMaxArchiveBytes: 134217728, zipMaxEntryBytes: 134217728, zipMaxMs: 120000, runtimeLogMaxEntries: 20000, runtimeLogMaxBytes: 16777216, loadedSaveMaxEntries: 4096, loadedSaveMaxBytes: 268435456, loadedSaveMaxMs: 120000, loadedArchiveMaxDepth: 8, loadedArchiveMaxBytes: 268435456, loadedArchiveMaxMs: 120000 }); }
function createCloneTransferFlow(host, api, ownerDisposed, recordEnvironment) {
    const data = createDataTools(host.JSON), bytes = createByteTools(host);
    const defaults = cloneTransferDefaults();
    const listeners = new Set(), uuid = v => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
    let environmentReport=null;
    let configuration = null, selected = null, phase = 'idle', operationId = null, protectionId = null,
        sourceArchiveSha256 = null, retainedExecutionBudget = null, retainedAdmissionBudgets = null, result = null, controller = null, cancelRequested = false, disposed = false;
    const gone = () => disposed || ownerDisposed?.();
    function issue(code, reason) { throw Object.assign(Error(reason), { code }); }
    function value(r) { if (!r?.ok) throw Object.assign(Error(r?.details?.reason || 'Clone participant failed'), { code: r?.code || 'CLONE_TRANSFER_FAILED', response: r }); return r.value; }
    function inspect() {
        const active = !!controller;
        return { phase: gone() ? 'disposed' : phase, active, cancelRequested, operationId, protectionId, sourceArchiveSha256,
            environmentReport:environmentReport?data.nativeData(environmentReport):null,
            selection: selected ? { name: selected.name, byteCount: selected.bytes.length } : null,
            configured: !!configuration, maxFileBytes: configuration?.maxFileBytes ?? defaults.maxFileBytes,
            protectionStorageBudget: configuration ? data.nativeData(configuration.budgets.storageBudget) : null,
            admissionBudgets: configuration ? data.nativeData({budgets:configuration.budgets,loadedArchiveBudget:configuration.loadedArchiveBudget}) : retainedAdmissionBudgets ? data.nativeData(retainedAdmissionBudgets) : null,
            executionBudget: configuration ? data.nativeData(configuration.executionBudget) : retainedExecutionBudget ? data.nativeData(retainedExecutionBudget) : null,
            canPrepare: !gone() && !active && !!configuration && !!selected && !operationId,
            canApply: !gone() && !active && !!operationId && ['ready', 'pending'].includes(phase),
            canReprepare: !gone() && !active && !!operationId && phase === 'pending',
            result: result === null ? null : data.nativeData(result) };
    }
    function notify() { for (const listener of listeners) try { listener(inspect()); } catch (_) {} }
    function check() { if (gone()) issue('MODULE_DISPOSED', 'Clone transfer owner disposed'); if (controller?.signal.aborted) issue('CANCELLED', 'Clone transfer cancelled'); }
    function failed(e, stage) { return e.response || failure(e.code || 'CLONE_TRANSFER_FAILED', stage, { reason: e.message, operationId, protectionId, stateApplied: false, fullClone: false }); }
    function configure(input) {
        try {
            if (gone()) issue('MODULE_DISPOSED', 'Clone transfer owner disposed');
            if (controller || operationId) issue('OPERATION_BUSY', 'Existing transfer must retain its frozen request');
            const c = data.nativeData(input), required = ['budgets', 'executionBudget'];
            if (!c || required.some(k => !Object.hasOwn(c, k)) || Object.keys(c).some(k => !required.includes(k) && !['maxFileBytes', 'loadedArchiveBudget'].includes(k)))
                issue('REQUEST_INVALID', 'Explicit component, nested and execution budgets required');
            const object = v => v && typeof v === 'object' && !Array.isArray(v);
            if (!Object.hasOwn(c, 'loadedArchiveBudget')) c.loadedArchiveBudget = {};
            const componentKeys = ['zipBudget', 'attachmentBudgets', 'liveTimelineBudgets', 'runtimeLogBudget', 'loadedSaveBudget', 'workingSlotBudget'];
            if (!object(c.budgets) || !object(c.loadedArchiveBudget) || !object(c.executionBudget) ||
                    Object.keys(c.budgets).some(k => !componentKeys.includes(k) && k !== 'storageBudget'))
                issue('REQUEST_INVALID', 'Explicit remaining component and nested budgets required');
            c.budgets.attachmentBudgets=copyAttachmentBudgets(c.budgets.attachmentBudgets);
            c.budgets.liveTimelineBudgets=copyLiveTimelineOperationBudgets(c.budgets.liveTimelineBudgets);
            const nested = c.loadedArchiveBudget, nestedDefaults = { maxDepth: defaults.loadedArchiveMaxDepth, maxBytes: defaults.loadedArchiveMaxBytes, maxMs: defaults.loadedArchiveMaxMs };
            if (Object.keys(nested).some(k => !Object.hasOwn(nestedDefaults, k))) issue('REQUEST_INVALID', 'Known nested archive budget fields required');
            for (const [key, fallback] of Object.entries(nestedDefaults)) if (!Object.hasOwn(nested, key)) nested[key] = fallback;
            for (const [key, max] of Object.entries({ maxDepth: 32, maxBytes: 1073741824, maxMs: 600000 }))
                if (!Number.isSafeInteger(nested[key]) || nested[key] < 1 || nested[key] > max) issue('REQUEST_INVALID', 'Nested archive budget exceeds supported limits');
            c.budgets.workingSlotBudget = copyLoadedSlotBudget(host,c.budgets.workingSlotBudget);
            if (!Object.hasOwn(c, 'maxFileBytes')) c.maxFileBytes = defaults.maxFileBytes;
            if (!Object.hasOwn(c.budgets, 'storageBudget')) c.budgets.storageBudget = {};
            const storage = c.budgets.storageBudget, execution = c.executionBudget;
            if (!object(storage) || Object.keys(storage).some(k => !['maxBytes', 'maxMs'].includes(k)) ||
                    Object.keys(execution).some(k => !['maxSteps', 'maxMs', 'idlePollMs'].includes(k)))
                issue('REQUEST_INVALID', 'Known protection and execution fields required');
            if (!Object.hasOwn(storage, 'maxBytes')) storage.maxBytes = defaults.protectionMaxBytes;
            if (!Object.hasOwn(storage, 'maxMs')) storage.maxMs = defaults.protectionMaxMs;
            if (!Object.hasOwn(execution, 'maxMs')) execution.maxMs = defaults.executionMaxMs;
            if (!Object.hasOwn(execution, 'maxSteps')) execution.maxSteps = defaults.executionMaxSteps;
            if (!Object.hasOwn(execution, 'idlePollMs')) execution.idlePollMs = defaults.executionIdlePollMs;
            if (!Object.hasOwn(c.budgets, 'runtimeLogBudget')) c.budgets.runtimeLogBudget = {};
            const logs = c.budgets.runtimeLogBudget;
            if (!object(logs) || Object.keys(logs).some(k => !['maxEntries', 'maxBytes'].includes(k))) issue('REQUEST_INVALID', 'Known log admission budget required');
            if (!Object.hasOwn(logs, 'maxEntries')) logs.maxEntries = defaults.runtimeLogMaxEntries;
            if (!Object.hasOwn(logs, 'maxBytes')) logs.maxBytes = defaults.runtimeLogMaxBytes;
            if (!Number.isSafeInteger(logs.maxEntries) || logs.maxEntries < 1 || logs.maxEntries > 20000 ||
                    !Number.isSafeInteger(logs.maxBytes) || logs.maxBytes < 1 || logs.maxBytes > 16777216)
                issue('REQUEST_INVALID', 'Log admission budget exceeds supported limits');
            if (!Object.hasOwn(c.budgets, 'loadedSaveBudget')) c.budgets.loadedSaveBudget = {};
            const loaded = c.budgets.loadedSaveBudget, loadedDefaults = { maxEntries: defaults.loadedSaveMaxEntries, maxBytes: defaults.loadedSaveMaxBytes, maxMs: defaults.loadedSaveMaxMs };
            if (!object(loaded) || Object.keys(loaded).some(k => !Object.hasOwn(loadedDefaults, k))) issue('REQUEST_INVALID', 'Known independent library admission budget required');
            for (const [key, fallback] of Object.entries(loadedDefaults)) if (!Object.hasOwn(loaded, key)) loaded[key] = fallback;
            for (const [key, max] of Object.entries({ maxEntries: 4096, maxBytes: 1073741824, maxMs: 300000 }))
                if (!Number.isSafeInteger(loaded[key]) || loaded[key] < 1 || loaded[key] > max) issue('REQUEST_INVALID', 'Independent library admission budget exceeds supported limits');
            if (!Object.hasOwn(c.budgets, 'zipBudget')) c.budgets.zipBudget = {};
            if (!object(c.budgets.zipBudget)) issue('REQUEST_INVALID', 'A ZIP parsing budget object is required');
            const zip = c.budgets.zipBudget, zipDefaults = { maxEntries: defaults.zipMaxEntries, maxArchiveBytes: defaults.zipMaxArchiveBytes, maxEntryBytes: defaults.zipMaxEntryBytes, maxMs: defaults.zipMaxMs };
            if (Object.keys(zip).some(k => !Object.hasOwn(zipDefaults, k))) issue('REQUEST_INVALID', 'Known ZIP budget fields required');
            for (const [key, fallback] of Object.entries(zipDefaults)) if (!Object.hasOwn(zip, key)) zip[key] = fallback;
            for (const [key, max] of Object.entries({ maxEntries: 4096, maxArchiveBytes: 134217728, maxEntryBytes: 134217728, maxMs: 600000 }))
                if (!Number.isSafeInteger(zip[key]) || zip[key] < 1 || zip[key] > max) issue('REQUEST_INVALID', 'ZIP budget exceeds supported limits');
            if (!Number.isSafeInteger(storage.maxBytes) || storage.maxBytes < 1 || storage.maxBytes > 536870912 ||
                    !Number.isSafeInteger(storage.maxMs) || storage.maxMs < 1 || storage.maxMs > 600000 ||
                    !Number.isSafeInteger(execution.maxMs) || execution.maxMs < 1 || execution.maxMs > 3600000 ||
                    !Number.isSafeInteger(execution.maxSteps) || execution.maxSteps < 1 || execution.maxSteps > 8192 ||
                    !Number.isSafeInteger(execution.idlePollMs) || execution.idlePollMs < 1 || execution.idlePollMs > 60000)
                issue('REQUEST_INVALID', 'Protection/execution values exceed supported limits');
            if (!Number.isSafeInteger(c.maxFileBytes) || c.maxFileBytes < 1 || c.maxFileBytes > 134217728 ||
                    data.stringify(c).length > 65536 || selected && selected.bytes.length > c.maxFileBytes)
                issue('REQUEST_INVALID', 'File budget exceeds the ZIP technical limit or selected file');
            configuration = c; notify(); return ok({ configured: true, maxFileBytes: c.maxFileBytes });
        } catch (e) { return failed(e, 'configure-clone-transfer'); }
    }
    function select(input, name) {
        try {
            if (gone()) issue('MODULE_DISPOSED', 'Clone transfer owner disposed');
            if (controller || operationId) issue('OPERATION_BUSY', 'An existing prepared workflow must not be replaced silently');
            if (input !== null && (Object.prototype.toString.call(input) !== '[object Uint8Array]' || !input.length ||
                    input.length > (configuration?.maxFileBytes ?? defaults.maxFileBytes) || typeof name !== 'string' || !name.trim() || name.length > 512))
                issue('REQUEST_INVALID', 'A named ZIP within the configured file limit is required');
            selected = input === null ? null : { bytes: new Uint8Array(input), name };
            environmentReport=null; protectionId = null; sourceArchiveSha256 = null; result = null; phase = selected ? 'selected' : 'idle'; cancelRequested = false;
            notify(); return ok({ selected: !!selected, byteCount: selected?.bytes.length || 0 });
        } catch (e) { return failed(e, 'select-clone-transfer'); }
    }
    async function preview() {
        if (!inspect().canPrepare) return failure('OPERATION_BUSY','preview-clone');
        const c = configuration, b = c.budgets, file = selected;
        controller = new host.AbortController();
        const signal = controller.signal;
        cancelRequested = false;
        try {
            notify();
            const checked = await api.inspectFullArchive(file.bytes, b.zipBudget, {
                signal, attachmentBudgets:b.attachmentBudgets, liveTimelineBudgets:b.liveTimelineBudgets,
                loadedLibraryBudgets:b, loadedArchiveBudget:c.loadedArchiveBudget
            });
            if (gone() || signal.aborted) return failure('CANCELLED','preview-clone');
            if (!checked.ok) return checked;
            const m = checked.value.manifest;
            let target;
            try{target=await api.inspectMods?.();}catch(_){target=null;}
            if(gone()||signal.aborted)return failure('CANCELLED','preview-clone');
            const environment=compareCloneEnvironment(host,checked.value,target?.ok?target.value:null);
            return ok({ environment,completion:m.completion, missing:m.missingItems.length,
                current:m.entries.some(e=>e.kind==='current-save'),
                slots:m.entries.filter(e=>e.kind==='slot-save').length,
                implicit:m.entries.filter(e=>e.kind==='implicit-save').length });
        } catch (e) { return failure(signal.aborted?'CANCELLED':'PREVIEW_FAILED','preview-clone',{reason:e.message}); }
        finally { controller = null; notify(); }
    }
    async function prepare(policy) {
        if (!inspect().canPrepare) return failure(gone() ? 'MODULE_DISPOSED' : 'OPERATION_BUSY', 'prepare-clone-transfer');
        try {
            const p = data.nativeData(policy);
            if (!p || Object.keys(p).length !== 2 || p.extraRecords !== 'keep' || p.collisionPolicy !== 'reject-different')
                issue('FEATURE_DEFERRED', 'An explicit supported keep/reject-different choice is required; removal remains deferred');
            controller = new host.AbortController(); cancelRequested = false; phase = 'preparing'; result = null; notify();
            const c = configuration, file = selected, options = { signal: controller.signal };
            check(); sourceArchiveSha256 = await bytes.sha256(file.bytes); check();
            const b = { ...data.nativeData(c.budgets), loadedLibraryBudgets: data.nativeData(c.budgets),
                loadedArchiveBudget: data.nativeData(c.loadedArchiveBudget) }; delete b.loadedSaveBudget;delete b.workingSlotBudget;
            const protectedResult = await api.prepareCloneImportProtection(file.bytes, { archiveSha256: sourceArchiveSha256 }, b, options);
            protectionId = protectedResult?.value?.operationId || protectedResult?.details?.operationId || null;
            const protectedValue = value(protectedResult);
            if (!uuid(protectionId) || protectedValue.phase !== 'protection-ready' || protectedValue.supportedTargetContentProtected !== true ||
                    protectedValue.sourceArchiveSha256 !== sourceArchiveSha256 || protectedValue.stateApplied !== false)
                issue('CLONE_PARTICIPANT_UNVERIFIED', 'Ready protection receipt differs');
            check();
            const prepared = await api.prepareCloneWorkflow({ protectionId, budgets: c.budgets, policy: p,
                loadedArchiveBudget: c.loadedArchiveBudget, executionBudget: c.executionBudget }, options);
            operationId = prepared?.value?.operationId || prepared?.details?.operationId || null;
            const v = value(prepared);
            if (!uuid(operationId) || v.phase !== 'prepared' || v.journalWritten !== true || v.stateApplied !== false)
                issue('CLONE_PARTICIPANT_UNVERIFIED', 'Workflow preparation receipt differs');
            // A late cancellation retains the actual durable preparation, without starting application.
            environmentReport=protectedValue.environmentReport?data.nativeData(protectedValue.environmentReport):null;
            logEnvironment();
            result = prepared; phase = 'ready'; return prepared;
        } catch (e) { result = failed(e, 'prepare-clone-transfer'); phase = operationId ? 'pending' : 'error'; return result; }
        finally { controller = null; notify(); }
    }
    function logEnvironment(){
            if(environmentReport&&recordEnvironment){
                const e=environmentReport;
                try{
                    const logged=recordEnvironment({operationId,sourceArchiveSha256,
                        sourceRevision:e.sourceRevision,targetRevision:e.targetRevision,orderChanged:e.orderChanged,
                        versions:e.versions.map(v=>({key:v.key,source:v.source?.slice(0,100)||null,current:v.current?.slice(0,100)||null,match:v.match})),
                        counts:Object.fromEntries(['sourceOnly','targetOnly','different','unknown'].map(k=>[k,e.sourceKnown&&e.targetKnown?e[k].length:null])),
                        packages:Object.fromEntries(Object.entries(e.packages).map(([k,v])=>[k,e.sourceKnown?v.length:null]))});
                    e.logStatus=logged?.ok&&logged.value?.queued?'queued':logged?.code||'LOG_UNAVAILABLE';
                }catch(_){e.logStatus='LOG_UNAVAILABLE';}
            }
    }
    async function currentMods(){
        let result;
        try{result=await api.inspectMods();}catch(_){}
        check();
        return result?.ok?result.value:null;
    }
    async function refreshEnvironment(){
        const c=configuration||retainedAdmissionBudgets;
        const budgets={...data.nativeData(c.budgets),loadedLibraryBudgets:data.nativeData(c.budgets),
            loadedArchiveBudget:data.nativeData(c.loadedArchiveBudget)};
        delete budgets.loadedSaveBudget;delete budgets.workingSlotBudget;
        const protection=value(await api.readCloneImportProtection(protectionId,budgets,
            {includeVerifiedArchives:true,signal:controller.signal}));
        check();
        const source=protection.verifiedArchives?.source;
        if(!protection.protectionVerified||protection.operationId!==protectionId||!source?.contentVerified||
            source.sha256!==sourceArchiveSha256)issue('CLONE_PARTICIPANT_UNVERIFIED','Protected source identity differs');
        environmentReport=compareCloneEnvironment(host,source,await currentMods());
    }
    async function resume(id) {
        if (gone() || controller || operationId || !uuid(id)) return failure(gone() ? 'MODULE_DISPOSED' : 'REQUEST_INVALID', 'resume-clone-transfer');
        controller = new host.AbortController(); cancelRequested = false; phase = 'inspecting'; notify();
        try {
            const r = await api.inspectCloneWorkflow(id), h = value(r).head; check();
            if (h.operationId !== id || !uuid(h.request?.protectionId)) issue('CLONE_WORKFLOW_INVALID', 'Workflow identity differs');
            operationId = id; protectionId = h.request.protectionId; sourceArchiveSha256 = h.sourceArchiveSha256;
            environmentReport=null;selected = null; configuration = null; retainedAdmissionBudgets = data.nativeData({budgets:h.request.budgets||{},loadedArchiveBudget:h.request.loadedArchiveBudget||{}}); retainedExecutionBudget = h.request.executionBudget ? data.nativeData(h.request.executionBudget) : null; phase = h.phase==='state-verified'?'verified-history':'pending'; result = r;
            if(phase==='pending'&&api.readCloneImportProtection&&api.inspectMods){
                try{await refreshEnvironment();}catch(e){
                    result=failed(e,'resume-environment');return result;
                }
            }
            return ok({ operationId, protectionId, sourceArchiveSha256, historicalReceiptOnly: true, stateApplied: false, fullClone: false });
        } catch (e) { result = failed(e, 'resume-clone-transfer'); phase = 'error'; return result; }
        finally { controller = null; notify(); }
    }
    async function act(reprepare) {
        const s = inspect();
        if (reprepare ? !s.canReprepare : !s.canApply) return failure(gone() ? 'MODULE_DISPOSED' : 'OPERATION_BUSY', 'apply-clone-transfer');
        controller = new host.AbortController(); cancelRequested = false; phase = reprepare ? 'repreparing' : 'applying'; notify();
        try {
            if(api.readCloneImportProtection&&api.inspectMods){
                const previous=environmentReport;
                const mods=await currentMods();
                const changed=!previous||previous.targetRevision!==(mods?.revision||null)||
                    previous.versions[0].current!==(host.StartConfig?.version||null)||
                    previous.versions[1].current!==(host.engineVersion||null);
                if(changed){
                    await refreshEnvironment();
                    logEnvironment();
                    result=failure('ENVIRONMENT_CHANGED','apply-clone-transfer',{reason:'环境对照已更新，本次未继续执行。请核对后重新确认'+(s.phase==='pending'?'，之前的应用状态仍以回执为准':''),
                        operationId,protectionId,applicationAttempted:false,stateApplied:s.phase==='pending'?null:false});
                    phase=s.phase;
                    return result;
                }
                if(!previous.logStatus)logEnvironment();
            }
            const r = await (reprepare ? api.reprepareCloneWorkflowCurrent(operationId, { signal: controller.signal }) :
                api.runCloneWorkflow(operationId, { signal: controller.signal })), v = value(r);
            if (v.operationId !== operationId || (reprepare ? v.newCurrentPreparationVerified !== true || v.stateApplied !== false :
                    v.coreParticipantsVerified !== true || v.continuityPublished !== true || v.phase !== 'state-verified'))
                issue('CLONE_PARTICIPANT_UNVERIFIED', 'Transfer completion receipt differs; retain the workflow for inspection');
            result = r; phase = reprepare ? 'ready' : 'complete'; return r;
        } catch (e) { result = e.response || failure('RECOVERY_PENDING', 'apply-clone-transfer', { reason: e.message, operationId, stateApplied: null, fullClone: false }); phase = 'pending'; return result; }
        finally { controller = null; notify(); }
    }
    async function reviseExecutionBudget(input) {
        const s = inspect();
        if (gone() || controller || !operationId || !['ready', 'pending'].includes(phase))
            return failure(gone() ? 'MODULE_DISPOSED' : 'OPERATION_BUSY', 'revise-clone-transfer-budget');
        let budget;
        try { budget = data.nativeData(input); } catch (e) { return failed(e, 'revise-clone-transfer-budget'); }
        controller = new host.AbortController(); cancelRequested = false; phase = 'revising-budget'; notify();
        try {
            const r = await api.reviseCloneWorkflowExecutionBudget(operationId, budget, { signal: controller.signal }), v = value(r);
            if (v.operationId !== operationId || v.stateApplied !== false || v.settingsApplied !== false ||
                    !v.executionBudget || !['maxSteps', 'maxMs', 'idlePollMs'].every(k => v.executionBudget[k] === budget[k]))
                issue('CLONE_PARTICIPANT_UNVERIFIED', 'Budget revision receipt differs');
            if (configuration) configuration.executionBudget = data.nativeData(v.executionBudget);
            retainedExecutionBudget = data.nativeData(v.executionBudget);
            result = r; phase = 'pending'; return r;
        } catch (e) { result = e.response || failure('RECOVERY_PENDING', 'revise-clone-transfer-budget', { reason: e.message, operationId, stateApplied: false }); phase = 'pending'; return result; }
        finally { controller = null; notify(); }
    }
    async function reviseAdmissionBudget(input) {
        if (gone() || controller || !operationId || !['ready', 'pending'].includes(phase)) return failure(gone() ? 'MODULE_DISPOSED' : 'OPERATION_BUSY', 'revise-clone-transfer-admission');
        let patch, change;
        try { patch = data.nativeData(input); change = copyCloneAdmissionBudgetPatch(host, patch); } catch (e) { return failed(e, 'revise-clone-transfer-admission'); }
        controller = new host.AbortController(); cancelRequested = false; phase = 'revising-admission-budget'; notify();
        try {
            const r = await api.reviseCloneWorkflowAdmissionBudget(operationId, patch, {signal:controller.signal}), v = value(r);
            if (v.operationId !== operationId || v.stateApplied !== false || v.settingsApplied !== false || v.component !== change.component ||
                    typeof v.componentBudgetRevised !== 'boolean' || data.stringify(v.budget) !== data.stringify(change.budget))
                issue('CLONE_PARTICIPANT_UNVERIFIED', 'Admission budget revision receipt differs');
            const c = configuration || retainedAdmissionBudgets;
            if (change.component === 'loadedArchiveBudget') c.loadedArchiveBudget = data.nativeData(v.budget); else c.budgets[change.component] = data.nativeData(v.budget);
            result = r; phase = 'pending'; return r;
        } catch (e) { result = e.response || failure('RECOVERY_PENDING', 'revise-clone-transfer-admission', {reason:e.message,cause:e.code||e.name,operationId,stateApplied:false}); phase = 'pending'; return result; }
        finally { controller = null; notify(); }
    }
    function cancel() {
        if (gone()) return failure('MODULE_DISPOSED', 'cancel-clone-transfer');
        cancelRequested = true; controller?.abort();
        if (!controller && phase === 'ready') phase = 'pending';
        notify(); return ok({ cancelRequested: true, inFlight: !!controller, operationId, protectionId, durableCopiesRetained: true });
    }
    return Object.freeze({ configure, select, preview, prepare, resume, reviseExecutionBudget, reviseAdmissionBudget, apply: () => act(false), reprepare: () => act(true), cancel, inspect,
        subscribe: listener => { if (typeof listener !== 'function' || gone()) return () => {}; listeners.add(listener); return () => listeners.delete(listener); },
        dispose: () => { if (disposed) return; controller?.abort(); disposed = true; selected = null; notify(); listeners.clear(); } });
}

// Compare loader observations only. Neither metadata nor a repacked ZIP proves runtime equivalence.
function compareCloneEnvironment(host,archive,target){
    const env=archive.manifest.environment||{},src=archive.modManifest?.entries,dst=target?.entries;
    const versions=['gameVersion','engineVersion','loaderVersion'].map((key,i)=>{
        const source=env[key]||null,current=[host.StartConfig?.version,host.engineVersion,target?.loaderVersion][i]||null;
        return {key,source,current,match:!source||!current||[source,current].includes('unknown')?null:source===current};
    });
    const origin=new Map((src||[]).map(m=>[m.name,m])),loaded=new Map((dst||[]).map(m=>[m.name,m]));
    const common=(list,other)=>(list||[]).filter(m=>other.has(m.name)).map(m=>m.name);
    const sourceOrder=common(src,loaded),targetOrder=common(dst,origin);
    const result={versions,sourceRevision:archive.modManifest?.revision||null,targetRevision:target?.revision||null,sourceKnown:!!src,targetKnown:!!dst,sourceOnly:[],targetOnly:[],different:[],unknown:[],
        orderChanged:src&&dst?sourceOrder.some((name,i)=>name!==targetOrder[i]):null,
        packages:{repacked:[],unavailable:[],'incompatible-api':[],'not-selected':[]}};
    for(const m of src||[]){
        result.packages[m.packageStatus]?.push(m.name);
        if(!dst)continue;
        const item=loaded.get(m.name);
        if(!item)result.sourceOnly.push(m.name);
        else if(!m.version||!item.version||[m.version,item.version].includes('unknown'))result.unknown.push(m.name);
        else if(m.version!==item.version)result.different.push({name:m.name,source:m.version,current:item.version});
    }
    if(src&&dst)result.targetOnly=dst.filter(m=>!origin.has(m.name)).map(m=>m.name);
    return result;
}
