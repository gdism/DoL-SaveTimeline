// No storage or default policy. Only choices made against this inventory survive refresh.
function createBackupSelection() {
    let items = [], selected = new Set();
    function replace(next) {
        const previous = new Map(items.map(item => [item.key, item]));
        selected = new Set(next.filter(item => item.available && selected.has(item.key) &&
            previous.get(item.key)?.revision === item.revision).map(item => item.key));
        items = next.slice();
        for(const item of items)if(item.requires&&!selected.has(item.requires))selected.delete(item.key);
        if (!selected.has('mod-info')) for (const item of items) if (item.group === 'mods') selected.delete(item.key);
    }
    function choose(key, value) {
        const item = items.find(item => item.key === key);
        if (!item?.available) return false;
        if(value&&item.requires&&!choose(item.requires,true))return false;
        if (value) selected.add(key); else {
            selected.delete(key);
            for(const child of items)if(child.requires===key)selected.delete(child.key);
        }
        if (value && item.group === 'mods') selected.add('mod-info');
        if (key === 'mod-info' && !value) for (const body of items) if (body.group === 'mods') selected.delete(body.key);
        return true;
    }
    function state(group) {
        const available = items.filter(item => item.available && (!group || item.group === group));
        const count = available.filter(item => selected.has(item.key)).length;
        return { disabled: !available.length, checked: !!available.length && count === available.length,
            indeterminate: count > 0 && count < available.length, count: count, total: available.length };
    }
    return Object.freeze({
        replace: replace, choose: choose, state: state,
        chooseAll: function (value, group) { for (const item of items) if (!group || item.group === group) choose(item.key, value); },
        items: () => items.slice(), has: key => selected.has(key),
        snapshot: () => items.filter(item => item.available && selected.has(item.key)).map(item => Object.assign({}, item,
            item.slotRef ? { slotRef: Object.assign({}, item.slotRef) } : {}))
    });
}

function enumerateBackupChoices(api){
    const backends=['idb','legacy'];
    return typeof api.enumerateSlotRevisions==='function'?
        api.enumerateSlotRevisions(backends):api.enumerateSlots(backends);
}
async function verifySelectedSlotRevisions(api,saves,signal){
    const selected=saves.filter(s=>s.kind==='slot');
    if(!selected.length)return true;
    if(typeof api.checkSlotRevision==='function'){
        for(const s of selected){
            if(signal?.aborted||!s.sourceRevision)return false;
            const checked=await api.checkSlotRevision(s.slotRef,s.sourceRevision);
            if(!checked.ok||checked.value.status!=='observed'||checked.value.revision!==s.sourceRevision)return false;
        }
        return !signal?.aborted;
    }
    const result=await enumerateBackupChoices(api);
    if(!result.ok)return false;
    const key=ref=>JSON.stringify([ref.backend,ref.kind,ref.id]);
    const slots=new Map(result.value.slots.map(row=>[key(row.slotRef),row]));
    return selected.every(s=>{
        const row=slots.get(key(s.slotRef));
        return row?.status===(typeof api.enumerateSlotRevisions==='function'?'observed':'readable')&&!!s.sourceRevision&&row.revision===s.sourceRevision;
    });
}

function advancedAdmission(api){
    const flow=api.createCloneTransfer();
    try{
        const result=flow.configure({budgets:{},executionBudget:{}});
        if(!result.ok)throw Error(result.code);
        return flow.inspect().admissionBudgets;
    }finally{flow.dispose();}
}
function implicitChoiceRevision(r){
    return JSON.stringify([r.backupId,r.status,r.revision,r.recordSha256,r.payloadSha256,r.attachmentState]);
}
async function selectedFrozenAttachment(host,api,record,budgets,signal){
    if(record.status!=='ready'||record.attachmentState!=='stored-verified')throw Error('ATTACHMENT_UNAVAILABLE');
    const binding=Object.fromEntries(['backupId','recordSha256','payloadSha256','revision'].map(k=>[k,record[k]]));
    const result=await api.readStoredTimelineAttachment(binding,budgets,{signal});
    if(!result.ok)throw Error(result.code);
    const a=result.value;
    if(!a.storedPreparedChainVerified||!a.immutable||typeof a.wire!=='string'||!a.wire)throw Error('ATTACHMENT_UNAVAILABLE');
    const storedRecord=createStoredAttachmentRecord(host).freeze({...a.record,recordSha256:a.recordSha256});
    return {backupId:record.backupId,wire:a.wire,budgets:createDataTools(host.JSON).nativeData(budgets),storedRecord};
}

async function selectedLiveLibrary(api,budgets,signal){
    const capture=await api.prepareConnectedLiveTimelineArchive(budgets,{signal});
    if(signal.aborted)throw Error('CANCELLED');
    if(!capture.ok)throw Error(capture.code);
    const wire=capture.value.wire;
    const proof=await api.verifyLiveTimelineArchive(wire,budgets,{signal});
    if(!proof.ok)throw Error(proof.code);
    if(proof.value.preparedLibraryVerified!==true||proof.value.scope!=='all-persisted-timelines-all-branches')
        throw Error('LIVE_TIMELINE_FORMAT_INVALID');
    return {wire,budgets:createDataTools(JSON).nativeData(budgets)};
}

function needsIDBOriginal(result){
    return result.warnings?.some(w=>['NATIVE_HIDDEN_PROJECTED','NATIVE_ARRAY_PROJECTED','NATIVE_CLASS_PROJECTED','NATIVE_ALIAS_PROJECTED'].includes(w.code));
}
async function preserveFailedIDBChoices(api,items,signal,missingItems){
    const ids=items.map(item=>Number(item.slotRef.id));
    const result=await api.prepareIDBRecordCopy(ids,signal,items.map(item=>item.revision),Array.isArray(missingItems));
    if(!result.ok)throw Error(result.details?.reason||result.code||'IDB_COPY_FAILED');
    const {omitted=[],ids:kept}=result.value;
    if(omitted.length){
        const gaps=new Set(omitted.map(m=>m.id));
        const expected=ids.filter(id=>!gaps.has(id));
        if(!Array.isArray(missingItems)||!Array.isArray(kept)||gaps.size!==omitted.length||
            kept.length+gaps.size!==ids.length||expected.length!==kept.length||expected.some((id,i)=>kept[i]!==id))
            throw Error('IDB_COPY_FAILED');
        for(const {id,code} of omitted)
            missingItems.push({kind:'idb-original',ref:'idb:'+id,code});
        if(!kept.length)return undefined;
    }
    if(!result.value.graphVerified)throw Error('IDB_COPY_FAILED');
    return result.value.blob.text();
}

async function recheckAdvancedHandle(api,saves,handle,signal,current,original,legacyCopy){
    let keep=false,released=false,cause='source-recheck';
    function release(){
        if(!released){released=true;api.releaseExport(handle,signal.aborted?'cancel':cause);}
    }
    signal.addEventListener('abort',release,{once:true});
    try{
        if(legacyCopy&&!signal.aborted){
            cause='legacy-recheck';
            const checked=await api.prepareLegacyTextCopy({signal});
            if(!checked.ok||await checked.value.blob.text()!==legacyCopy)return false;
        }
        if(original&&!signal.aborted){
            cause='original-recheck';
            const checked=await api.checkIDBRecordCopy(original.ids,original.sha256,signal);
            if(!checked.ok)return false;
        }
        cause='source-recheck';
        if(signal.aborted||!await verifySelectedSlotRevisions(api,saves,signal))return false;
        cause='obsolete';
        keep=!signal.aborted&&current();
        return keep;
    }finally{
        signal.removeEventListener('abort',release);
        if(!keep)release();
    }
}
