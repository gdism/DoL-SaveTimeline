function loadedSlotBudgetDefaults(){return Object.freeze({maxEntries:4096,maxBytes:134217728,maxMs:120000});}
function copyLoadedSlotBudget(host, input) {
    const b = createDataTools(host.JSON).nativeData(input===undefined?{}:input), spec = { maxEntries: 4096, maxBytes: 134217728, maxMs: 300000 };
    if (!b || Array.isArray(b) || Object.keys(b).some(k => !Object.hasOwn(spec, k)) ||
            Object.entries(b).some(([k, v]) => !Number.isSafeInteger(v) || v < 1 || v > spec[k]))
        throw Object.assign(Error('Known finite editable slot budgets required'), { code: 'REQUEST_INVALID' });
    return {...loadedSlotBudgetDefaults(),...b};
}
function createLoadedSlots(host, api, isDisposed, providedStore) {
    const data = createDataTools(host.JSON), bytes = createByteTools(host), sessions = createArchiveCurrentSession(host);
    const issue = (code, reason) => { throw Object.assign(Error(reason), { code }); }, value = r => { if (!r?.ok) issue(r?.code || 'LOADED_SLOT_FAILED', r?.details?.reason || 'Slot dependency failed'); return r.value; };
    const uuid = v => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v), sha = v => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
    const importedId = v => typeof v === 'string' && v.length === 101 && sha(v.slice(0, 64)) && v[64] === ':' && uuid(v.slice(65)), id = v => uuid(v) || importedId(v);
    const env = () => ({ namespace: host.Config?.saves?.id, gameVersion: host.StartConfig?.version, engineVersion: host.engineVersion });
    const same = (a, b) => data.stringify(a) === data.stringify(b), copy = v => data.nativeData(v), hash = v => bytes.sha256(bytes.bytes(data.stringify(v)));
    let store = providedStore, busy = false; const storage = () => store || (store = createLoadedSlotStore(host));
    function work(input, options) { const budget = copyLoadedSlotBudget(host, input), environment = env(), document = host.document, start = Date.now();
        const check = () => { if (isDisposed()) issue('MODULE_DISPOSED', 'Editable slot owner disposed'); if (options?.signal?.aborted) issue('CANCELLED', 'Slot operation cancelled');
            if (host.document !== document || !same(env(), environment)) issue('ENVIRONMENT_MISMATCH', 'Editable slot environment changed');
            if (Date.now() - start > budget.maxMs) issue('LOADED_SLOT_BUDGET_EXCEEDED', 'Editable slot time budget exceeded');
            const p = host.rewindReadPriority; if (p != null && (!p.ok || p.value?.version !== 1 || typeof p.value.realtimeBusy !== 'boolean')) issue('PRIORITY_UNAVAILABLE', 'Known realtime priority required');
            if (!host.Engine?.isIdle?.() || p?.value.realtimeBusy) issue('OPERATION_BUSY', 'Game and realtime work have priority'); };
        check(); return { budget, check, options, environment };
    }
    function sized(row, w) { const text = data.stringify(row); if (text.length > w.budget.maxBytes || bytes.bytes(text).length > w.budget.maxBytes) issue('LOADED_SLOT_BUDGET_EXCEEDED', 'Editable slot encoded bytes exceeded'); }
    function validateMetadata(r, w, keys) {
        if (!r || Object.keys(r).length !== keys.length || keys.some(k => !Object.hasOwn(r, k)) || r.format !== 'ab2-loaded-slot-v1' || !id(r.slotId) || !Number.isSafeInteger(r.revision) || r.revision < 1 ||
                !['saved', 'deleted'].includes(r.status) || !same(r.environment, w.environment) || typeof r.updatedAt !== 'string' || !Number.isFinite(Date.parse(r.updatedAt)) || new Date(r.updatedAt).toISOString() !== r.updatedAt ||
                typeof r.title !== 'string' || r.title.length > 256 || !sha(r.recordSha256)) issue('LOADED_SLOT_INVALID', 'Unknown editable slot row');
        if (r.origin !== null && (!importedId(r.origin.loadedSaveId) || r.origin.loadedSaveId !== r.slotId || !sha(r.origin.recordSha256) || Object.keys(r.origin).length !== 2) || importedId(r.slotId) !== (r.origin !== null)) issue('LOADED_SLOT_INVALID', 'Editable slot source binding differs');
    }
    async function listMetadata(input, options) {
        const w=work(input,options);
        const rows=await storage().listMetadata(w.budget,options?.signal,w.check,row=>{
            const {format,slotId,revision,status,origin,environment,updatedAt,title,recordSha256}=row;
            const info={format,slotId,revision,status,origin,environment,updatedAt,title,recordSha256};
            validateMetadata(info,w,Object.keys(info));
            return {slotId,revision,status,origin,updatedAt,title,recordSha256};
        });
        w.check();
        return rows||[];
    }
    async function validate(row, w) {
        w.check(); const r = copy(row); sized(r, w); const keys = ['format', 'slotId', 'revision', 'status', 'origin', 'environment', 'updatedAt', 'title', 'nativeText', 'session', 'recordSha256'];
        validateMetadata(r, w, keys);
        const { recordSha256, ...body } = r; if (await hash(body) !== recordSha256) issue('HASH_MISMATCH', 'Editable slot checksum differs'); w.check();
        if (r.status === 'deleted') { if (r.nativeText !== null || r.session !== null) issue('LOADED_SLOT_INVALID', 'Deleted slot must not expose an active body'); }
        else { if (typeof r.nativeText !== 'string' || !r.nativeText.length || r.nativeText.length > 8388608) issue('LOADED_SLOT_INVALID', 'Bound native body required'); await sessions.verify(r.session, r.nativeText, {signal:w.options?.signal,check:w.check}); }
        w.check(); return r;
    }
    function selection(input) { const s = copy(input); if (!s || Object.keys(s).length !== 2 || !id(s.slotId) || s.recordSha256 !== null && !sha(s.recordSha256)) issue('REQUEST_INVALID', 'Exact slot ID and observed digest required'); return s; }
    async function baseline(s, w, componentBudgets, options) {
        const stored = await storage().read(s.slotId, options?.signal, w.check); w.check();
        if (stored) { const row = await validate(stored, w); if (row.recordSha256 !== s.recordSha256) issue('TARGET_CHANGED', 'Selected editable slot changed'); if(row.origin){value(await api.readLoadedSave(row.origin,componentBudgets,options));w.check();} return { row, expected: row.recordSha256, origin: row.origin }; }
        if (importedId(s.slotId)) { const source = value(await api.readLoadedSave({loadedSaveId:s.slotId,recordSha256:s.recordSha256},componentBudgets,options)); w.check(); return { row:null,expected:null,origin:{loadedSaveId:s.slotId,recordSha256:s.recordSha256},source }; }
        if (s.recordSha256 !== null) issue('TARGET_CHANGED', 'Selected local slot no longer exists'); return {row:null,expected:null,origin:null};
    }
    async function mutate(kind, input, title, budget, componentBudgets, options) {
        if (busy) return failure('OPERATION_BUSY', 'write-loaded-slot'); busy = true; let committed = false, slotId = null;
        try { const s = selection(input); slotId = s.slotId; const w = work(budget, options), components = componentBudgets === undefined ? undefined : copy(componentBudgets), o = {signal:options?.signal,...(options?.loadedArchiveBudget ? {loadedArchiveBudget:copy(options.loadedArchiveBudget)} : {})};
            if (typeof title !== 'string' || title.length > 256) issue('REQUEST_INVALID', 'Bounded slot title required');
            // Freeze both representations before the first await; later gameplay cannot alter this save.
            const capturedAt = new Date().toISOString(), native = kind === 'save' ? value(api.captureNativeSave({historyDepth:'all'})).text : null,
                wire = kind === 'save' ? value(api.captureSessionSnapshot()).wire : null;
            if (kind === 'save' && (typeof native !== 'string' || typeof wire !== 'string' || native.length + wire.length > w.budget.maxBytes)) issue('LOADED_SLOT_BUDGET_EXCEEDED', 'Captured slot exceeds encoded budget');
            const old = await baseline(s, w, components, o); w.check(); if (kind === 'delete' && !old.row && !old.source) issue('LOADED_SLOT_EMPTY', 'Slot is already empty');
            const session = kind === 'save' ? {wire,nativeSha256:await bytes.sha256(bytes.bytes(native)),capturedAt} : null;
            const body = {format:'ab2-loaded-slot-v1',slotId,revision:(old.row?.revision || 0)+1,status:kind === 'save' ? 'saved' : 'deleted',origin:old.origin,environment:w.environment,updatedAt:capturedAt,title,nativeText:native,session};
            const row = {...body,recordSha256:await hash(body)}; await validate(row,w); w.check(); await storage().replace(row,old.expected,options?.signal,w.check); committed = true;
            // A committed result must not become a false nothing-written cancellation.
            const actual = await storage().read(slotId); if (!same(actual,row)) issue('LOADED_SLOT_READBACK_FAILED', 'Committed editable slot readback differs');
            return ok({slotId,recordSha256:row.recordSha256,revision:row.revision,status:row.status,committed:true,persistentDataWritten:true,nativeSlotsWritten:false,stateApplied:false,originalArchiveRetained:true,fullClone:false},options?.signal?.aborted?[{code:'CANCEL_TOO_LATE',reason:'Committed slot readback verified'}]:[]);
        } catch(e) { return failure(committed?'RECOVERY_PENDING':e.name==='QuotaExceededError'?'QUOTA_EXCEEDED':e.code||'LOADED_SLOT_WRITE_FAILED','write-loaded-slot',{reason:e.message,cause:e.code||e.name,slotId,committed,persistentDataWritten:committed,nativeSlotsWritten:false,stateApplied:false,fullClone:false}); } finally { busy = false; }
    }
    async function read(input,budget,componentBudgets,options) { try { const s=selection(input),w=work(budget,options),components=componentBudgets===undefined?undefined:copy(componentBudgets),o={signal:options?.signal,...(options?.loadedArchiveBudget?{loadedArchiveBudget:copy(options.loadedArchiveBudget)}:{})},old=await baseline(s,w,components,o);w.check();
        if(old.row?.status==='deleted'||!old.row&&!old.source)issue('LOADED_SLOT_EMPTY','Selected slot is empty');
        return ok({slotId:s.slotId,recordSha256:old.row?.recordSha256||s.recordSha256,revision:old.row?.revision||0,title:old.row?.title||'',text:old.row?.nativeText||old.source.text,
            currentSession:old.row?{...old.row.session,sessionSha256:await bytes.sha256(bytes.bytes(old.row.session.wire))}:old.source.currentSession,nativeSlotsWritten:false,stateApplied:false,fullClone:false});
    }catch(e){return failure(e.code||'LOADED_SLOT_READ_FAILED','read-loaded-slot',{reason:e.message,stateApplied:false,persistentDataWritten:false});}}
    async function snapshot(input,options) { const w=work(input,options),rows=(await storage().snapshot(w.budget,options?.signal,w.check))||[];for(const row of rows)await validate(row,w);w.check();return rows; }
    async function importRows(rows,input,originEntries,options) { const w=work(input,options);if(!Array.isArray(rows)||rows.length>w.budget.maxEntries)issue('LOADED_SLOT_BUDGET_EXCEEDED','Editable slot count exceeded');let total=0;const ids=new Set();
        for(const row of rows){await validate(row,w);if(ids.has(row.slotId))issue('LOADED_SLOT_INVALID','Duplicate editable slot');ids.add(row.slotId);total+=bytes.bytes(data.stringify(row)).length;if(total>w.budget.maxBytes)issue('LOADED_SLOT_BUDGET_EXCEEDED','Editable slot total bytes exceeded');if(row.origin&&!originEntries.some(e=>e.loadedSaveId===row.origin.loadedSaveId&&e.recordSha256===row.origin.recordSha256))issue('LOADED_SLOT_INVALID','Editable slot original mapping missing');}
        w.check();return {w,rows}; }
    async function prepareRestore(input,budget,components,options){let operationId=null;try{
        const s=selection(input),w=work(budget,options),c=components===undefined?undefined:copy(components),o={signal:options?.signal,...(options?.loadedArchiveBudget?{loadedArchiveBudget:copy(options.loadedArchiveBudget)}:{})};
        const loaded=value(await read(s,w.budget,c,o));w.check();const complete=loaded.currentSession,prepared=complete?await api.prepareSessionRestore(complete.wire,{signal:options?.signal}):await api.prepareNativeSaveRestore(loaded.text,{signal:options?.signal});if(!prepared?.ok)return prepared;operationId=prepared.value.operationId;w.check();
        if(!uuid(operationId)||(complete?prepared.value.targetSha256!==complete.sessionSha256:prepared.value.targetNativeSha256!==await bytes.sha256(bytes.bytes(loaded.text))))issue('LOADED_SLOT_INVALID','Protected editable slot target differs');
        return ok({...prepared.value,slotId:s.slotId,loadedSlotRecordSha256:s.recordSha256,currentProgressScope:complete?'complete-current-session':'native-history-only',nativeSlotsWritten:false,settingsApplied:false,fullClone:false});
    }catch(e){let release=null;if(operationId)try{release=api.releaseSafetyPreparation(operationId);}catch(_){}return failure(e.code||'LOADED_SLOT_PREPARE_FAILED','prepare-loaded-slot-restore',{reason:e.message,operationId,preparationReleased:release?.ok===true,storedCopyDeleted:false,persistentDataWritten:!!operationId,stateApplied:false,fullClone:false});}}
    return Object.freeze({save:(s,title,b,c,o)=>mutate('save',s,title,b,c,o),remove:(s,b,c,o)=>mutate('delete',s,'',b,c,o),read,listMetadata,snapshot,prepareRestore,validateRows:importRows,
        importRows:async(rows,b,origins,o)=>{let committed=false;try{const v=await importRows(rows,b,origins,o);const saved=await storage().importSet(v.rows,o?.signal,v.w.check);committed=saved.added>0;for(const row of v.rows)if(!same(await storage().read(row.slotId),row))issue('LOADED_SLOT_READBACK_FAILED','Imported editable slot readback differs');return {...saved,committed};}catch(e){e.committed=committed;throw e;}}});
}
