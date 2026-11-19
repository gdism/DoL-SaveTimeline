// Store source packages and declared native bodies separately from native game slots.
function createLoadedSaves(host,api,isDisposed,providedStore){
    const data=createDataTools(host.JSON),bytes=createByteTools(host),issue=(code,reason)=>{throw Object.assign(Error(reason),{code});};
    const sha=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v),uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v),id=v=>typeof v==='string'&&v.length===101&&sha(v.slice(0,64))&&v[64]===':'&&uuid(v.slice(65));
    const value=r=>{if(!r?.ok)issue(r?.code||'LOADED_SAVE_FAILED',r?.details?.reason||'Loaded-save dependency failed');return r.value;};
    let store=providedStore,busy=false;
    const storage=()=>store||(store=createLoadedSaveStore(host));
    function copy(v,max=1048576){return data.parsePlain(data.stringify(data.nativeData(v)),max);}
    function exact(v,keys){const d=Object.getOwnPropertyDescriptors(v||{});if(Reflect.ownKeys(d).length!==keys.length||keys.some(k=>!d[k]||d[k].get||d[k].set))issue('REQUEST_INVALID','Exact own data fields required');return Object.fromEntries(keys.map(k=>[k,d[k].value]));}
    function work(input,options){
        const budgets=exact(copy(input,65536),['zipBudget','attachmentBudgets','liveTimelineBudgets','runtimeLogBudget','storageBudget','loadedSaveBudget']),b=exact(budgets.loadedSaveBudget,['maxEntries','maxBytes','maxMs']);
        for(const [k,max]of [['maxEntries',4096],['maxBytes',1073741824],['maxMs',300000]])if(!Number.isSafeInteger(b[k])||b[k]<1||b[k]>max)issue('REQUEST_INVALID','Explicit finite loaded-save budget required');
        const document=host.document,environment=data.stringify([host.Config?.saves?.id,host.StartConfig?.version,host.engineVersion]),started=Date.now();
        function check(){
            if(isDisposed())issue('MODULE_DISPOSED','Loaded-save owner disposed');if(options?.signal?.aborted)issue('CANCELLED','Loaded-save operation cancelled');
            if(host.document!==document||data.stringify([host.Config?.saves?.id,host.StartConfig?.version,host.engineVersion])!==environment)issue('ENVIRONMENT_MISMATCH','Loaded-save target environment changed');
            if(Date.now()-started>b.maxMs)issue('LOADED_SAVE_BUDGET_EXCEEDED','Loaded-save operation time budget exceeded');
            if(!host.Engine?.isIdle?.())issue('OPERATION_BUSY','Game has priority');const p=host.rewindReadPriority;
            if(p!=null&&(!p.ok||p.value?.version!==1||typeof p.value.realtimeBusy!=='boolean'))issue('PRIORITY_UNAVAILABLE','Known realtime priority required');if(p?.value.realtimeBusy)issue('OPERATION_BUSY','Realtime recording has priority');
        }
        return {budgets,b,check};
    }
    function inspect(input,o,options){return api.inspectFullArchive(input,o.budgets.zipBudget,{signal:options?.signal,check:o.check,attachmentBudgets:o.budgets.attachmentBudgets,liveTimelineBudgets:o.budgets.liveTimelineBudgets});}
    async function entries(archive,o){
        const rows=[];let total=archive.byteCount;
        if(archive.saves.length>o.b.maxEntries)issue('LOADED_SAVE_BUDGET_EXCEEDED','Declared save count exceeds budget');
        for(const s of archive.saves){
            o.check();if(!uuid(s.entryId)||!sha(s.sha256))issue('LOADED_SAVE_INVALID','Verified native entry identity missing');
            const body={format:'ab2-loaded-save-v1',loadedSaveId:archive.sha256+':'+s.entryId,archiveSha256:archive.sha256,entryId:s.entryId,nativeSha256:s.sha256,
                kind:s.kind,slotRef:s.slotRef||null,backupId:s.backupId||null,sourceRevision:s.sourceRevision||null,nativeBytes:bytes.bytes(s.text).length};
            const row={...copy(body),recordSha256:await bytes.sha256(bytes.bytes(data.stringify(body)))};o.check();
            total+=bytes.bytes(data.stringify(row)).length;if(total>o.b.maxBytes)issue('LOADED_SAVE_BUDGET_EXCEEDED','Source archive and metadata exceed storage budget');rows.push(row);
        }
        if(total>o.b.maxBytes)issue('LOADED_SAVE_BUDGET_EXCEEDED','Source archive exceeds storage budget');
        if(new Set(rows.map(r=>r.loadedSaveId)).size!==rows.length)issue('LOADED_SAVE_INVALID','Duplicate loaded-save identity');
        return {rows,total};
    }
    async function verify(bundle,o,options){
        if(!bundle?.entry||!bundle?.archive)issue('LOADED_SAVE_MISSING','Loaded-save entry or source archive unavailable');
        const a=bundle.archive,e=bundle.entry;
        if(a.format!=='ab2-loaded-archive-v1'||!sha(a.archiveSha256)||!(a.bytes instanceof Uint8Array)||a.byteCount!==a.bytes.length||a.byteCount>o.b.maxBytes)issue('LOADED_SAVE_INVALID','Unknown or oversized source archive');
        const archive=value(await inspect(a.bytes.slice(),o,options));o.check();
        if(archive.sha256!==a.archiveSha256||!archive.confirmedCollection?.contentBindingsVerified||!archive.compatibility.gameVersion||!archive.compatibility.engineVersion)issue('LOADED_SAVE_INVALID','Loaded source archive binding or compatibility differs');
        const expected=(await entries(archive,o)).rows.find(r=>r.loadedSaveId===e.loadedSaveId);o.check();
        if(!expected||data.stringify(expected)!==data.stringify(e))issue('LOADED_SAVE_INVALID','Stored entry differs from original source mapping');
        const save=archive.saves.find(s=>s.entryId===e.entryId);return {archive,save,entry:expected};
    }
    async function importAll(operationId,input,options){
        if(busy)return failure('OPERATION_BUSY','import-loaded-saves',{stateApplied:false,fullClone:false});busy=true;let committed=false,archiveSha256=null,addedIds=[];
        try{
            if(!uuid(operationId))issue('REQUEST_INVALID','Ready protection operation UUID required');const o=work(input,options);o.check();
            const protectionBudgets={...o.budgets};delete protectionBudgets.loadedSaveBudget;
            const protection=value(await api.readCloneImportProtection(operationId,protectionBudgets,options));o.check();
            if(protection.phase!=='protection-ready'||!protection.protectionVerified)issue('CLONE_PROTECTION_INVALID','Verified ready protection required');
            const frozen=protection.sourceBytes.slice(),archive=value(await inspect(frozen,o,options));o.check();archiveSha256=archive.sha256;
            if(!archive.confirmedCollection?.contentBindingsVerified||!archive.compatibility.gameVersion||!archive.compatibility.engineVersion||archive.sha256!==protection.header.sourceArchiveSha256)issue('CLONE_SOURCE_INCOMPLETE','Compatible confirmed collection with protected source identity required');
            const prepared=await entries(archive,o);o.check();
            const record={format:'ab2-loaded-archive-v1',archiveSha256,byteCount:frozen.length,bytes:frozen};
            if(archive.byteCount!==frozen.length)issue('LOADED_SAVE_INVALID','Verified source byte count differs');
            const saved=await storage().importBundle(record,prepared.rows,options?.signal,o.check);committed=saved.archiveAdded||saved.addedIds.length>0;addedIds=saved.addedIds;o.check();
            const actual=await storage().readBundle(archiveSha256,prepared.rows.map(v=>v.loadedSaveId),options?.signal,o.check);o.check();
            if(!actual?.archive||actual.archive.format!==record.format||actual.archive.archiveSha256!==archiveSha256||actual.archive.byteCount!==frozen.length||!(actual.archive.bytes instanceof Uint8Array)||actual.archive.bytes.length!==frozen.length||await bytes.sha256(actual.archive.bytes)!==archiveSha256||data.stringify(actual.entries)!==data.stringify(prepared.rows))issue('LOADED_SAVE_READBACK_FAILED','Committed source archive or entry set differs');o.check();
            return ok({operationId,archiveSha256,loadedSavesVerified:prepared.rows.length,loadedSavesAdded:addedIds.length,loadedSaveIds:prepared.rows.map(r=>r.loadedSaveId),loadedLibraryAtomic:true,originalArchiveRetained:true,sourceAttachmentsRetained:true,alreadyStored:!committed,committed,persistentDataWritten:committed,nativeSlotsWritten:false,stateApplied:false,settingsApplied:false,fullClone:false});
        }catch(e){return failure(committed?'RECOVERY_PENDING':e.name==='QuotaExceededError'?'QUOTA_EXCEEDED':typeof e.code==='string'?e.code:'LOADED_SAVE_IMPORT_FAILED','import-loaded-saves',{reason:e.message,cause:e.code||e.name,operationId,archiveSha256,committed,persistentDataWritten:committed,loadedSavesAdded:addedIds.length,nativeSlotsWritten:false,stateApplied:false,fullClone:false});}finally{busy=false;}
    }
    async function read(selection,input,options){try{
        const selected=exact(selection,['loadedSaveId','recordSha256']);if(!id(selected.loadedSaveId)||!sha(selected.recordSha256))issue('REQUEST_INVALID','Exact loaded-save identity and observed record digest required');
        const o=work(input,options);o.check();const bundle=await storage().read(selected.loadedSaveId,options?.signal,o.check);o.check();
        if(bundle?.entry?.recordSha256!==selected.recordSha256)issue('TARGET_CHANGED','Selected loaded save changed');const verified=await verify(bundle,o,options);o.check();
        return ok({entry:copy(verified.entry),text:verified.save.text,archiveSha256:verified.archive.sha256,nativeSha256:verified.entry.nativeSha256,sourceArchiveVerified:true,sourceAttachmentsRetained:true,nativeSlotsWritten:false,stateApplied:false,fullClone:false});
    }catch(e){return failure(typeof e.code==='string'?e.code:'LOADED_SAVE_READ_FAILED','read-loaded-save',{reason:e.message,persistentDataWritten:false,stateApplied:false,fullClone:false});}}
    async function list(query,input,options){try{
        const q=exact(query,['after','limit']);if(q.after!==null&&!id(q.after)||!Number.isSafeInteger(q.limit)||q.limit<1||q.limit>50)issue('REQUEST_INVALID','Explicit loaded-save cursor and page size 1..50 required');
        const o=work(input,options);o.check();const page=await storage().list(q,options?.signal,o.check);o.check();
        // List metadata is an observation, not authority to restore. Read revalidates the entire source.
        const rows=copy(page.rows,1048576);if(rows.length>o.b.maxEntries||bytes.bytes(data.stringify(rows)).length>o.b.maxBytes)issue('LOADED_SAVE_BUDGET_EXCEEDED','List metadata exceeds budget');for(const r of rows)if(!id(r.loadedSaveId)||r.archiveSha256!==r.loadedSaveId.slice(0,64)||!sha(r.recordSha256))issue('LOADED_SAVE_INVALID','Malformed stored list metadata');
        return ok({entries:rows,hasMore:page.hasMore,after:rows.at(-1)?.loadedSaveId||q.after,metadataOnly:true,sourceArchiveVerified:false,stateApplied:false,fullClone:false});
    }catch(e){return failure(typeof e.code==='string'?e.code:'LOADED_SAVE_READ_FAILED','list-loaded-saves',{reason:e.message,persistentDataWritten:false,stateApplied:false,fullClone:false});}}
    async function prepareRestore(selection,input,options){
        let operationId=null;
        try{
            const selected=exact(selection,['loadedSaveId','recordSha256']),o=work(input,options);o.check();
            const loaded=value(await read(selected,o.budgets,options));o.check();
            const prepared=await api.prepareNativeSaveRestore(loaded.text,{signal:options?.signal});
            if(!prepared?.ok)return prepared;
            operationId=prepared.value.operationId;if(!uuid(operationId))issue('LOADED_SAVE_INVALID','Protected preparation identity missing');o.check();
            if(prepared.value.targetNativeSha256!==loaded.nativeSha256)issue('LOADED_SAVE_INVALID','Protected target differs from selected native body');
            return ok({...prepared.value,loadedSaveId:selected.loadedSaveId,loadedRecordSha256:selected.recordSha256,archiveSha256:loaded.archiveSha256,archiveNativeSha256:loaded.nativeSha256,sourceArchiveVerified:true,nativeSlotsWritten:false,settingsApplied:false,attachmentsApplied:false,fullClone:false},prepared.warnings);
        }catch(e){
            let released=null;if(operationId)try{released=api.releaseSafetyPreparation(operationId);}catch(_){}
            return failure(typeof e.code==='string'?e.code:'LOADED_SAVE_PREPARE_FAILED','prepare-loaded-save-restore',{reason:e.message,operationId,preparationReleased:released?.ok===true,releaseCode:released?.ok?null:released?.code||null,storedCopyDeleted:false,persistentDataWritten:!!operationId,stateApplied:false,fullClone:false});
        }
    }
    return Object.freeze({importAll,read,list,prepareRestore});
}
