// A scoped selection of protected original ZIP bundles, never global C deletion.
function createCloneLoadedArchiveExtras(host, api, isDisposed, providedStore) {
    const data=createDataTools(host.JSON),bytes=createByteTools(host),copy=v=>data.nativeData(v),clock=()=>host.performance?.now?.()??Date.now();
    const issue=(code,message)=>{throw Object.assign(Error(message),{code});},code=e=>typeof e?.code==='string'&&e.code?e.code:e?.name&&e.name!=='Error'?e.name:'CLONE_EXTRA_REMOVAL_FAILED';
    const sha=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v),uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
    const value=r=>{if(!r?.ok)issue(r?.code||'CLONE_EXTRA_REMOVAL_FAILED',r?.details?.reason||'Original archive removal participant refused');return r.value;};
    const base={scope:'loaded-original-archive-bundles-only',nativeSlotsWritten:false,stateApplied:false,settingsApplied:false,allTargetExtrasRemoved:false,fullClone:false,crossDatabaseAtomic:false};
    let store=providedStore;const storage=()=>store||(store=createLoadedSaveStore(host));
    async function run(id,input,inputBudgets,options) {
        let attempted=false,committed=false,schemaChanged=false,removalId=null,receipt=null,result=null;
        try {
            const chosen=copy(input),b=copy(inputBudgets),keys=['zipBudget','attachmentBudgets','liveTimelineBudgets','runtimeLogBudget','loadedSaveBudget','workingSlotBudget','storageBudget'];
            if(!uuid(id)||!chosen||Object.keys(chosen).length!==5||!sha(chosen.headerSha256)||!sha(chosen.sourceArchiveSha256)||chosen.extraRecords!=='remove'||chosen.scope!=='loaded-original-archives'||!Array.isArray(chosen.archiveSha256s)||!chosen.archiveSha256s.length||chosen.archiveSha256s.length>4096||chosen.archiveSha256s.some(v=>!sha(v))||new Set(chosen.archiveSha256s).size!==chosen.archiveSha256s.length)issue('REQUEST_INVALID','Explicit protected original archive bundle selection required');
            chosen.archiveSha256s.sort();
            if(!b||Object.keys(b).length!==keys.length||keys.some(k=>!Object.hasOwn(b,k)))issue('REQUEST_INVALID','Complete clone component budgets required');
            for(const key of keys)copyCloneAdmissionBudgetPatch(host,{[key]:b[key]});
            const nested=copy(options?.loadedArchiveBudget);copyCloneAdmissionBudgetPatch(host,{loadedArchiveBudget:nested});
            const document=host.document,environment=data.stringify([host.Config?.saves?.id,host.StartConfig?.version,host.engineVersion]),started=clock();
            const check=()=>{
                if(isDisposed())issue('MODULE_DISPOSED','Original removal owner disposed');if(options?.signal?.aborted)issue('CANCELLED','Original removal cancelled');
                if(document!==host.document||environment!==data.stringify([host.Config?.saves?.id,host.StartConfig?.version,host.engineVersion]))issue('ENVIRONMENT_MISMATCH','Original removal environment changed');
                if(clock()-started>b.loadedSaveBudget.maxMs)issue('LOADED_SAVE_BUDGET_EXCEEDED','Original removal attempt time exceeded');
                const p=host.rewindReadPriority;if(p!=null&&(!p.ok||p.value?.version!==1||typeof p.value.realtimeBusy!=='boolean'))issue('PRIORITY_UNAVAILABLE','Known realtime priority required');
                if(!host.Engine?.isIdle?.()||p?.value.realtimeBusy)issue('OPERATION_BUSY','Game and realtime recording have priority');
            };
            check();const pb={...b,loadedLibraryBudgets:data.nativeData(b),loadedArchiveBudget:nested};delete pb.loadedSaveBudget;delete pb.workingSlotBudget;
            const p=value(await api.readCloneImportProtection(id,pb,{signal:options?.signal,includeVerifiedArchives:true}));check();const h=p.header;
            if(p.operationId!==id||p.phase!=='protection-ready'||p.protectionVerified!==true||h.recordSha256!==chosen.headerSha256||h.sourceArchiveSha256!==chosen.sourceArchiveSha256)issue('CLONE_PROTECTION_INVALID','Original complete protection or selected source changed');
            const inspect=async raw=>{const a=value(await api.inspectFullArchive(raw,b.zipBudget,{signal:options?.signal,attachmentBudgets:b.attachmentBudgets,liveTimelineBudgets:b.liveTimelineBudgets,loadedLibraryBudgets:data.nativeData(b),loadedArchiveBudget:nested}));check();if(a.contentVerified!==true)issue('CLONE_PROTECTION_INVALID','Content-verified frozen archive required');return a;};
            const {source,target}=await cloneProtectionArchives(p,inspect,check);
            if(source.sha256!==h.sourceArchiveSha256||target.sha256!==h.protectionArchiveSha256||source.confirmedCollection?.contentBindingsVerified!==true)issue('CLONE_PROTECTION_INVALID','Protected archive identities differ');
            const loaded=a=>{if(!a.loadedLibrary)issue('CLONE_EXTRA_SCOPE_UNDECLARED','Explicit frozen loaded library required');const v=data.parse(a.loadedLibrary.wire);data.validateNativeTree(v);if(v.format!=='ab2-loaded-library-v2'||v.recordSha256!==a.loadedLibrary.recordSha256||!Array.isArray(v.archives)||!Array.isArray(v.entries)||!Array.isArray(v.slots))issue('CLONE_EXTRA_SCOPE_UNDECLARED','Verified v2 editable slot scope required');return v;};
            const s=loaded(source),t=loaded(target),retained=new Set([source.sha256,...s.archives.map(a=>a.archiveSha256)]),selected=new Set(chosen.archiveSha256s);
            if(chosen.archiveSha256s.some(id=>retained.has(id)||!t.archives.some(a=>a.archiveSha256===id)))issue('REQUEST_INVALID','Only protected target-only original archive groups can be selected');
            const sourceEntries=new Map(s.entries.map(e=>[e.loadedSaveId,e]));
            if(t.entries.some(e=>sourceEntries.has(e.loadedSaveId)&&data.stringify(sourceEntries.get(e.loadedSaveId))!==data.stringify(e)))issue('IMPORT_CONFLICT','Same-ID original mapping conflict requires a separate decision');
            const entries=copy(t.entries.filter(e=>selected.has(e.archiveSha256))),archives=[];let total=bytes.bytes(data.stringify(entries)).length;
            if(entries.length>b.loadedSaveBudget.maxEntries||selected.size>b.loadedSaveBudget.maxEntries)issue('LOADED_SAVE_BUDGET_EXCEEDED','Selected original bundle count exceeded');
            for(const a of t.archives.filter(a=>selected.has(a.archiveSha256))) {
                check();total+=a.byteCount;if(total>b.loadedSaveBudget.maxBytes)issue('LOADED_SAVE_BUDGET_EXCEEDED','Selected original bundle bytes exceeded');
                const raw=Uint8Array.from(host.atob(a.base64),c=>c.charCodeAt(0));check();if(raw.length!==a.byteCount||await bytes.sha256(raw)!==a.archiveSha256)issue('HASH_MISMATCH','Protected original ZIP bytes differ');
                archives.push({format:'ab2-loaded-archive-v1',archiveSha256:a.archiveSha256,byteCount:a.byteCount,bytes:raw});
            }
            const body={format:'ab2-loaded-archive-removal-v1',protectionId:id,headerSha256:h.recordSha256,sourceArchiveSha256:h.sourceArchiveSha256,targetLibrarySha256:target.loadedLibrary.recordSha256,archiveSha256s:chosen.archiveSha256s,entryIds:entries.map(e=>e.loadedSaveId).sort()};
            removalId=await bytes.sha256(bytes.bytes(data.stringify(body)));const receiptBody={...body,removalId};receipt={...receiptBody,receiptSha256:await bytes.sha256(bytes.bytes(data.stringify(receiptBody)))};check();
            const readSlots=async()=>{const current=value(await api.listLoadedSlotOverrides(b.workingSlotBudget,{signal:options?.signal}));check();return current.entries;};
            const plan={archives,entries,receipt};attempted=true;
            result=await storage().removeExactBundles(plan,b.loadedSaveBudget,options?.signal,check,readSlots);schemaChanged=result?.schemaChanged===true;
            if(result?.atomic!==true||result.receiptVerified!==true||!Number.isSafeInteger(result.removedArchives)||!Number.isSafeInteger(result.removedEntries))issue('CLONE_PARTICIPANT_UNVERIFIED','Atomic original removal receipt required');
            committed=result.removedArchives>0;check();
            const actual=await storage().removeExactBundles(plan,b.loadedSaveBudget,options?.signal,check,readSlots,true);schemaChanged||=actual?.schemaChanged===true;
            if(actual?.atomic!==true||actual.receiptVerified!==true||actual.alreadyRemoved!==true||actual.removedArchives!==0||actual.removedEntries!==0)issue('IMPORT_READBACK_FAILED','Atomic original removal readback differs');check();
            return ok({...base,operationId:id,removalId,phase:'verified',protectedOriginalsRetained:true,protectionHeaderSha256:h.recordSha256,selectedArchives:archives.length,selectedEntries:entries.length,archiveRowsRemovedThisAttempt:result.removedArchives,entryRowsRemovedThisAttempt:result.removedEntries,alreadyRemoved:result.alreadyRemoved,atomicRemovalReceiptVerified:true,schemaChanged,persistentDataWritten:committed||schemaChanged});
        }catch(e){schemaChanged||=e.schemaChanged===true;return failure(attempted?'RECOVERY_PENDING':e.name==='QuotaExceededError'?'QUOTA_EXCEEDED':code(e),'remove-clone-loaded-archive-extras',{...base,reason:e.message,cause:code(e),operationId:id,removalId,protectedOriginalsRetained:receipt!==null,archiveRowsMayHaveChanged:attempted,archiveRowsRemovedThisAttempt:committed?result.removedArchives:null,schemaChanged,persistentDataWritten:committed||schemaChanged});}
    }
    return Object.freeze({run});
}
