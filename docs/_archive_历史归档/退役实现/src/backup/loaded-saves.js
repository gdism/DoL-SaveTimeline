// Store source packages and declared native bodies separately from native game slots.
function createLoadedSaves(host,api,isDisposed,providedStore,providedEditable){
    const data=createDataTools(host.JSON),bytes=createByteTools(host),issue=(code,reason)=>{throw Object.assign(Error(reason),{code});};
    const sha=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v),uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v),id=v=>typeof v==='string'&&v.length===101&&sha(v.slice(0,64))&&v[64]===':'&&uuid(v.slice(65));
    const value=r=>{if(!r?.ok)issue(r?.code||'LOADED_SAVE_FAILED',r?.details?.reason||'Loaded-save dependency failed');return r.value;};
    let store=providedStore,busy=false;
    const storage=()=>store||(store=createLoadedSaveStore(host));
    function copy(v,max=1048576){return data.parsePlain(data.stringify(data.nativeData(v)),max);}
    function exact(v,keys){const d=Object.getOwnPropertyDescriptors(v||{});if(Reflect.ownKeys(d).length!==keys.length||keys.some(k=>!d[k]||d[k].get||d[k].set))issue('REQUEST_INVALID','Exact own data fields required');return Object.fromEntries(keys.map(k=>[k,d[k].value]));}
    function work(input,options){
        const budgets=copy(input,65536),required=['zipBudget','attachmentBudgets','liveTimelineBudgets','runtimeLogBudget','storageBudget','loadedSaveBudget'];if(!budgets||required.some(k=>!Object.hasOwn(budgets,k))||Object.keys(budgets).some(k=>!required.includes(k)&&k!=='workingSlotBudget'))issue('REQUEST_INVALID','Known complete loaded library budgets required');const slotBudget=Object.hasOwn(budgets,'workingSlotBudget')?copyLoadedSlotBudget(host,budgets.workingSlotBudget):undefined,b=exact(budgets.loadedSaveBudget,['maxEntries','maxBytes','maxMs']);
        for(const [k,max]of [['maxEntries',4096],['maxBytes',1073741824],['maxMs',300000]])if(!Number.isSafeInteger(b[k])||b[k]<1||b[k]>max)issue('REQUEST_INVALID','Explicit finite loaded-save budget required');
        const nestedBudget=options?.loadedArchiveBudget===undefined?null:copy(options.loadedArchiveBudget,16384),nestedScope=options?.loadedArchiveContext!==undefined||nestedBudget!==null?createLoadedArchiveValidationScope(host,nestedBudget,options?.loadedArchiveContext):null;
        const document=host.document,environment=data.stringify([host.Config?.saves?.id,host.StartConfig?.version,host.engineVersion]),started=Date.now();
        function check(){
            if(isDisposed())issue('MODULE_DISPOSED','Loaded-save owner disposed');nestedScope?.check();options?.check?.();if(options?.signal?.aborted)issue('CANCELLED','Loaded-save operation cancelled');
            if(host.document!==document||data.stringify([host.Config?.saves?.id,host.StartConfig?.version,host.engineVersion])!==environment)issue('ENVIRONMENT_MISMATCH','Loaded-save target environment changed');
            if(Date.now()-started>b.maxMs)issue('LOADED_SAVE_BUDGET_EXCEEDED','Loaded-save operation time budget exceeded');
            if(!host.Engine?.isIdle?.())issue('OPERATION_BUSY','Game has priority');const p=host.rewindReadPriority;
            if(p!=null&&(!p.ok||p.value?.version!==1||typeof p.value.realtimeBusy!=='boolean'))issue('PRIORITY_UNAVAILABLE','Known realtime priority required');if(p?.value.realtimeBusy)issue('OPERATION_BUSY','Realtime recording has priority');
        }
        return {budgets,b,slotBudget,check,nestedScope,nestedBudget};
    }
    function inspect(input,o,options){return api.inspectFullArchive(input,o.budgets.zipBudget,{signal:options?.signal,check:o.check,attachmentBudgets:o.budgets.attachmentBudgets,liveTimelineBudgets:o.budgets.liveTimelineBudgets,loadedLibraryBudgets:o.budgets,loadedArchiveContext:o.nestedScope||undefined});}
    const partialFormat='ab2-partial-save-v1';
    async function partialSource(input,o,options){
        const leave=o.nestedScope?.enter(input.length);
        try{
            const source=value(await api.inspectPartialArchive(input,o.budgets.zipBudget,{signal:options?.signal,check:o.check}));
            o.check();
            return {sha256:source.sha256,byteCount:source.byteCount,saves:source.saves,partial:true};
        }finally{leave?.();}
    }
    async function importPartial(input,selection,budgets,options){
        if(busy)return failure('OPERATION_BUSY','import-partial');
        busy=true;
        let committed=false;
        try{
            const q=copy(selection),o=work(budgets,options);o.check();
            if(q?.confirmed!==true||!sha(q.archiveSha256)||!Array.isArray(q.entryIds)||!q.entryIds.length||
                q.entryIds.length>o.b.maxEntries||!q.entryIds.every(uuid)||new Set(q.entryIds).size!==q.entryIds.length)
                issue('REQUEST_INVALID','Confirm an explicit set of verified save IDs');
            if(Object.prototype.toString.call(input)!=='[object Uint8Array]'||input.length>o.b.maxBytes||input.length>o.budgets.zipBudget.maxArchiveBytes)
                issue('LOADED_SAVE_BUDGET_EXCEEDED','Partial package exceeds budget');
            const frozen=new Uint8Array(input),archive=await partialSource(frozen,o,options);
            if(archive.sha256!==q.archiveSha256)issue('SOURCE_CHANGED','Previewed archive changed');
            const wanted=new Set(q.entryIds);
            archive.saves=archive.saves.filter(s=>wanted.has(s.entryId));
            if(archive.saves.length!==wanted.size)issue('LOADED_SAVE_INVALID','Selected save unavailable');
            const {rows}=await entries(archive,o),ids=rows.map(row=>row.loadedSaveId);
            const record={format:'ab2-loaded-archive-v1',archiveSha256:archive.sha256,byteCount:frozen.length,bytes:frozen};
            o.check();
            const saved=await storage().importBundle(record,rows,options?.signal,o.check);
            committed=saved.archiveAdded||saved.addedIds.length>0;o.check();
            const actual=await storage().readBundle(archive.sha256,ids,options?.signal,o.check);
            if(actual?.archive?.format!==record.format||actual.archive.archiveSha256!==archive.sha256||
                actual.archive.byteCount!==frozen.length||!(actual.archive.bytes instanceof Uint8Array)||
                await bytes.sha256(actual.archive.bytes)!==archive.sha256||!sameRows(rows,actual.entries))
                issue('LOADED_SAVE_READBACK_FAILED','Partial readback differs');
            o.check();
            return ok({archiveSha256:archive.sha256,loadedSaveIds:ids,added:saved.addedIds.length,
                partial:true,stateApplied:false,nativeSlotsWritten:false,settingsApplied:false,fullClone:false});
        }catch(e){return failure(committed?'RECOVERY_PENDING':typeof e.code==='string'?e.code:'LOADED_SAVE_IMPORT_FAILED',
            'import-partial',{reason:e.message,committed,stateApplied:false});}finally{busy=false;}
    }
    function sameRows(a,b){return Array.isArray(b)&&data.stringify(a)===data.stringify(b);}
    async function entries(archive,o){
        const rows=[];let total=archive.byteCount;
        if(archive.saves.length>o.b.maxEntries)issue('LOADED_SAVE_BUDGET_EXCEEDED','Declared save count exceeds budget');
        for(const s of archive.saves){
            o.check();if(!uuid(s.entryId)||!sha(s.sha256))issue('LOADED_SAVE_INVALID','Verified native entry identity missing');
            const body={format:archive.partial?partialFormat:'ab2-loaded-save-v1',loadedSaveId:archive.sha256+':'+s.entryId,archiveSha256:archive.sha256,entryId:s.entryId,nativeSha256:s.sha256,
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
        const archive=e.format===partialFormat?await partialSource(a.bytes.slice(),o,options):value(await inspect(a.bytes.slice(),o,options));o.check();
        if(archive.sha256!==a.archiveSha256||(!archive.partial&&(!archive.confirmedCollection?.contentBindingsVerified||!archive.compatibility.gameVersion||!archive.compatibility.engineVersion)))issue('LOADED_SAVE_INVALID','Loaded source archive binding or compatibility differs');
        if(archive.partial)archive.saves=archive.saves.filter(s=>s.entryId===e.entryId);
        const expected=(await entries(archive,o)).rows.find(r=>r.loadedSaveId===e.loadedSaveId);o.check();
        if(!expected||data.stringify(expected)!==data.stringify(e))issue('LOADED_SAVE_INVALID','Stored entry differs from original source mapping');
        const save=archive.saves.find(s=>s.entryId===e.entryId);return {archive,save,entry:expected};
    }
    async function importAll(operationId,input,options){
        if(busy)return failure('OPERATION_BUSY','import-loaded-saves',{stateApplied:false,fullClone:false});busy=true;let committed=false,archiveSha256=null,addedIds=[];
        try{
            if(!uuid(operationId))issue('REQUEST_INVALID','Ready protection operation UUID required');const o=work(input,options);o.check();
            const protectionBudgets={...o.budgets};delete protectionBudgets.loadedSaveBudget;delete protectionBudgets.workingSlotBudget;if(o.nestedBudget){protectionBudgets.loadedLibraryBudgets=copy(o.budgets,65536);protectionBudgets.loadedArchiveBudget=copy(o.nestedBudget,16384);}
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
        return ok({entry:copy(verified.entry),text:verified.save.text,archiveSha256:verified.archive.sha256,nativeSha256:verified.entry.nativeSha256,sourceArchiveVerified:true,partialSource:!!verified.archive.partial,sourceAttachmentsRetained:!verified.archive.partial,currentSession:verified.save.kind==='current'&&verified.archive.currentSession?{...verified.archive.currentSession}:null,nativeSlotsWritten:false,stateApplied:false,fullClone:false});
    }catch(e){return failure(typeof e.code==='string'?e.code:'LOADED_SAVE_READ_FAILED','read-loaded-save',{reason:e.message,persistentDataWritten:false,stateApplied:false,fullClone:false});}}
    async function list(query,input,options){try{
        const q=exact(query,['after','limit']);if(q.after!==null&&!id(q.after)||!Number.isSafeInteger(q.limit)||q.limit<1||q.limit>50)issue('REQUEST_INVALID','Explicit loaded-save cursor and page size 1..50 required');
        const o=work(input,options);o.check();const page=await storage().list(q,options?.signal,o.check);o.check();
        // List metadata is an observation, not authority to restore. Read revalidates the entire source.
        const rows=copy(page.rows,1048576);if(rows.length>o.b.maxEntries||bytes.bytes(data.stringify(rows)).length>o.b.maxBytes)issue('LOADED_SAVE_BUDGET_EXCEEDED','List metadata exceeds budget');for(const r of rows)if(!id(r.loadedSaveId)||r.archiveSha256!==r.loadedSaveId.slice(0,64)||!sha(r.recordSha256))issue('LOADED_SAVE_INVALID','Malformed stored list metadata');
        return ok({entries:rows,hasMore:page.hasMore,after:rows.at(-1)?.loadedSaveId||q.after,metadataOnly:true,sourceArchiveVerified:false,stateApplied:false,fullClone:false});
    }catch(e){return failure(typeof e.code==='string'?e.code:'LOADED_SAVE_READ_FAILED','list-loaded-saves',{reason:e.message,persistentDataWritten:false,stateApplied:false,fullClone:false});}}
    const sorted=rows=>rows.slice().sort((a,b)=>a.loadedSaveId<b.loadedSaveId?-1:a.loadedSaveId>b.loadedSaveId?1:0);
    function wireLimit(o){const n=o.budgets.zipBudget?.maxEntryBytes;if(!Number.isSafeInteger(n)||n<1||n>134217728)issue('REQUEST_INVALID','Explicit ZIP entry byte budget required for loaded-library transport');return n;}
    async function validateSet(set,o,options){
        if(!Array.isArray(set?.archives)||!Array.isArray(set?.entries)||set.archives.length>o.b.maxEntries||set.entries.length>o.b.maxEntries)issue('LOADED_LIBRARY_INVALID','Finite whole loaded library required');
        const known=new Set(),expected=[];let total=0;
        for(const a of set.archives){
            o.check();if(!a||Object.keys(a).length!==4||a.format!=='ab2-loaded-archive-v1'||!sha(a.archiveSha256)||known.has(a.archiveSha256)||!(a.bytes instanceof Uint8Array)||a.byteCount!==a.bytes.length)issue('LOADED_LIBRARY_INVALID','Unknown or duplicate loaded source archive');
            known.add(a.archiveSha256);total+=a.bytes.length;if(total>o.b.maxBytes)issue('LOADED_SAVE_BUDGET_EXCEEDED','Whole loaded library source bytes exceeded');
            const partialRows=set.entries.filter(e=>e?.archiveSha256===a.archiveSha256&&e.format===partialFormat);
            if(partialRows.length){
                const archive=await partialSource(a.bytes,o,options);
                if(archive.sha256!==a.archiveSha256)issue('LOADED_LIBRARY_INVALID','Partial archive hash differs');
                const selected=new Set(partialRows.map(e=>e.entryId));
                archive.saves=archive.saves.filter(v=>selected.has(v.entryId));
                expected.push(...(await entries(archive,o)).rows);
                continue;
            }
            const archive=value(await inspect(a.bytes,o,options));o.check();if(archive.sha256!==a.archiveSha256||archive.byteCount!==a.bytes.length||!archive.confirmedCollection?.contentBindingsVerified||!archive.compatibility.gameVersion||!archive.compatibility.engineVersion)issue('LOADED_LIBRARY_INVALID','Whole loaded library source proof or compatibility differs');
            const part=await entries(archive,o);expected.push(...part.rows);if(expected.length>o.b.maxEntries)issue('LOADED_SAVE_BUDGET_EXCEEDED','Whole loaded library entry count exceeded');
        }
        const canonical=sorted(expected);for(const r of canonical)total+=bytes.bytes(data.stringify(r)).length;
        if(total>o.b.maxBytes)issue('LOADED_SAVE_BUDGET_EXCEEDED','Whole loaded library metadata bytes exceeded');
        if(data.stringify(canonical)!==data.stringify(set.entries))issue('LOADED_LIBRARY_INVALID','Whole loaded library has missing, extra or changed entry mappings');
        return {archives:set.archives,entries:canonical,totalBytes:total};
    }
    async function encodeArchive(a,o){const chunks=[];for(let n=0;n<a.bytes.length;n+=32768){o.check();chunks.push(String.fromCharCode(...a.bytes.subarray(n,n+32768)));if(host.setTimeout&&n%262144===0)await new Promise(r=>host.setTimeout(r,0));}o.check();return {archiveSha256:a.archiveSha256,byteCount:a.byteCount,base64:host.btoa(chunks.join(''))};}
    async function editablePresence(o){if(providedEditable){const result=await providedEditable.presence();o.check();return result;}if(providedStore)return false;if(typeof host.indexedDB?.databases!=='function'){const present=await probeKnownDatabase(host,'AutoBackup2.LoadedSlots');o.check();return present;}const rows=await host.indexedDB.databases();o.check();return rows.some(r=>r.name==='AutoBackup2.LoadedSlots');}
    const editable=()=>providedEditable?.service||createLoadedSlots(host,api,isDisposed);
    async function snapshot(input,options){try{
        const o=work(input,options);o.check();const hasSlots=await editablePresence(o);const slots=hasSlots?await editable().snapshot(o.slotBudget,options):null,slotsFrozenAt=slots===null?null:new Date().toISOString();const limit=wireLimit(o),set=await storage().snapshot(o.b,options?.signal,o.check),snapshotFrozenAt=new Date().toISOString();o.check();const checked=await validateSet(set,o,options),archives=[];
        for(const a of checked.archives){archives.push(await encodeArchive(a,o));o.check();}
        if(slots!==null)await editable().validateRows(slots,o.slotBudget,checked.entries,options);
        const body={format:slots===null?'ab2-loaded-library-v1':'ab2-loaded-library-v2',environment:{namespace:host.Config.saves.id,gameVersion:host.StartConfig.version,engineVersion:host.engineVersion},snapshotFrozenAt,scope:'all-retained-loaded-archives-and-entries',archives,entries:checked.entries,totalBytes:checked.totalBytes,...(slots===null?{}:{slots,slotsFrozenAt})};
        const recordSha256=await bytes.sha256(bytes.bytes(data.stringify(body)));o.check();const wire=data.stringify({...body,recordSha256}),encoded=bytes.bytes(wire);if(encoded.length>limit)issue('LOADED_SAVE_BUDGET_EXCEEDED','Loaded library transport entry byte limit exceeded');
        const wireSha256=await bytes.sha256(encoded);o.check();return ok({format:body.format,slotCount:slots?.length||0,wire,wireSha256,recordSha256,archiveCount:archives.length,entryCount:checked.entries.length,byteCount:encoded.length,totalSourceAndMetadataBytes:checked.totalBytes,snapshotAtomic:slots===null,archivesAndEntriesSnapshotAtomic:true,editableSlotsSnapshotAtomic:slots!==null,crossDatabaseAtomic:false,sourceArchivesVerified:true,persistentDataWritten:false,stateApplied:false,fullClone:false});
    }catch(e){return failure(typeof e.code==='string'?e.code:'LOADED_LIBRARY_SNAPSHOT_FAILED','prepare-loaded-library-snapshot',{reason:e.message,persistentDataWritten:false,stateApplied:false,fullClone:false});}}
    async function decodeSnapshot(wire,input,options){
        const o=work(input,options);o.check();const limit=wireLimit(o);if(typeof wire!=='string'||!wire.length||wire.length>limit||bytes.bytes(wire).length>limit)issue('LOADED_SAVE_BUDGET_EXCEEDED','Loaded library transport exceeds explicit entry byte budget');
        // Only the v2 slot bodies carry inert native/session wire strings. Never use a reviver.
        const parsed=data.parse(wire);let v;if(parsed?.format==='ab2-loaded-library-v2'){
            data.validateNativeTree(parsed);
            const metadata={...parsed,slots:Array.isArray(parsed.slots)?parsed.slots.map(row=>({...row,title:null,nativeText:null,session:row?.session?{...row.session,wire:null}:row?.session})):parsed.slots};
            data.parsePlain(data.stringify(metadata),limit);v=parsed;
        }else v=data.parsePlain(wire,limit);
        exact(v,['format','environment','snapshotFrozenAt','scope','archives','entries','totalBytes','recordSha256',...(v?.format==='ab2-loaded-library-v2'?['slots','slotsFrozenAt']:[])]);
        if(!['ab2-loaded-library-v1','ab2-loaded-library-v2'].includes(v.format)||v.scope!=='all-retained-loaded-archives-and-entries'||!sha(v.recordSha256)||typeof v.snapshotFrozenAt!=='string'||!Number.isFinite(Date.parse(v.snapshotFrozenAt))||new Date(v.snapshotFrozenAt).toISOString()!==v.snapshotFrozenAt)issue('LOADED_LIBRARY_INVALID','Unknown loaded library transport format');
        const environment=exact(v.environment,['namespace','gameVersion','engineVersion']);if(data.stringify(environment)!==data.stringify({namespace:host.Config.saves.id,gameVersion:host.StartConfig.version,engineVersion:host.engineVersion}))issue('ENVIRONMENT_MISMATCH','Loaded library transport environment differs');
        const {recordSha256,...body}=v;if(await bytes.sha256(bytes.bytes(data.stringify(body)))!==recordSha256)issue('HASH_MISMATCH','Loaded library transport checksum differs');o.check();
        if(!Array.isArray(v.archives)||v.archives.length>o.b.maxEntries||!Array.isArray(v.entries)||v.entries.length>o.b.maxEntries)issue('LOADED_SAVE_BUDGET_EXCEEDED','Loaded library transport counts exceeded');
        let total=0;const archives=[];for(const row of v.archives){
            exact(row,['archiveSha256','byteCount','base64']);if(!sha(row.archiveSha256)||!Number.isSafeInteger(row.byteCount)||row.byteCount<1||typeof row.base64!=='string'||row.base64.length!==4*Math.ceil(row.byteCount/3)||!/^[A-Za-z0-9+/]*={0,2}$/.test(row.base64))issue('LOADED_LIBRARY_INVALID','Noncanonical source ZIP encoding');
            total+=row.byteCount;if(total>o.b.maxBytes)issue('LOADED_SAVE_BUDGET_EXCEEDED','Loaded library decoded bytes exceeded');o.check();const binary=host.atob(row.base64);if(binary.length!==row.byteCount||host.btoa(binary)!==row.base64)issue('LOADED_LIBRARY_INVALID','Noncanonical source ZIP padding');
            archives.push({format:'ab2-loaded-archive-v1',archiveSha256:row.archiveSha256,byteCount:row.byteCount,bytes:Uint8Array.from(binary,c=>c.charCodeAt(0))});
        }
        const set=await validateSet({archives,entries:v.entries},o,options);o.check();if(set.totalBytes!==v.totalBytes)issue('LOADED_LIBRARY_INVALID','Loaded library transport byte accounting differs');
        if(v.format==='ab2-loaded-library-v2'&&!Array.isArray(v.slots))issue('LOADED_LIBRARY_INVALID','Editable slot array required');const slots=v.format==='ab2-loaded-library-v2'?v.slots:null;if(slots!==null){if(typeof v.slotsFrozenAt!=='string'||!Number.isFinite(Date.parse(v.slotsFrozenAt))||new Date(v.slotsFrozenAt).toISOString()!==v.slotsFrozenAt)issue('LOADED_LIBRARY_INVALID','Editable slot freeze time invalid');await editable().validateRows(slots,o.slotBudget,set.entries,options);}return {o,set,slots,format:v.format,recordSha256,wireSha256:await bytes.sha256(bytes.bytes(wire))};
    }
    async function verifySnapshot(wire,input,options){try{const r=await decodeSnapshot(wire,input,options);r.o.check();return ok({format:r.format,slotCount:r.slots?.length||0,recordSha256:r.recordSha256,wireSha256:r.wireSha256,archiveCount:r.set.archives.length,entryCount:r.set.entries.length,sourceArchivesVerified:true,persistentDataWritten:false,stateApplied:false,fullClone:false});}catch(e){return failure(typeof e.code==='string'?e.code:'LOADED_LIBRARY_INVALID','verify-loaded-library-snapshot',{reason:e.message,persistentDataWritten:false,stateApplied:false,fullClone:false});}}
    async function importSnapshot(wire,selection,input,options){
        if(busy)return failure('OPERATION_BUSY','import-loaded-library-snapshot',{stateApplied:false,fullClone:false});busy=true;let committed=false,added=0;
        try{
            const selected=exact(selection,['wireSha256']);if(!sha(selected.wireSha256))issue('REQUEST_INVALID','Exact loaded library wire digest required');
            const r=await decodeSnapshot(wire,input,options);r.o.check();if(r.wireSha256!==selected.wireSha256)issue('SOURCE_CHANGED','Selected loaded library transport changed');
            const result=await storage().importSet(r.set.archives,r.set.entries,options?.signal,r.o.check);committed=result.archivesAdded>0||result.addedIds.length>0;added=result.addedIds.length;r.o.check();
            for(const a of r.set.archives){const wanted=r.set.entries.filter(e=>e.archiveSha256===a.archiveSha256),actual=await storage().readBundle(a.archiveSha256,wanted.map(e=>e.loadedSaveId),options?.signal,r.o.check);r.o.check();if(!actual?.archive||actual.archive.format!==a.format||actual.archive.archiveSha256!==a.archiveSha256||actual.archive.byteCount!==a.byteCount||!(actual.archive.bytes instanceof Uint8Array)||actual.archive.bytes.length!==a.byteCount||await bytes.sha256(actual.archive.bytes)!==a.archiveSha256||data.stringify(actual.entries)!==data.stringify(wanted))issue('LOADED_SAVE_READBACK_FAILED','Imported whole loaded library readback differs');}
            if(r.slots!==null){const received=await editable().importRows(r.slots,r.o.slotBudget,r.set.entries,options);committed=committed||received.committed;}r.o.check();return ok({slotCount:r.slots?.length||0,editableSlotsVerified:r.slots?.length||0,componentTransactionsVerified:true,wireSha256:r.wireSha256,recordSha256:r.recordSha256,loadedSavesVerified:r.set.entries.length,loadedSavesAdded:added,archivesVerified:r.set.archives.length,loadedLibraryAtomic:r.slots===null,committed,persistentDataWritten:committed,alreadyStored:!committed,nativeSlotsWritten:false,stateApplied:false,fullClone:false});
        }catch(e){committed=committed||e.committed===true;return failure(committed?'RECOVERY_PENDING':e.name==='QuotaExceededError'?'QUOTA_EXCEEDED':typeof e.code==='string'?e.code:'LOADED_LIBRARY_IMPORT_FAILED','import-loaded-library-snapshot',{reason:e.message,committed,persistentDataWritten:committed,loadedSavesAdded:added,stateApplied:false,fullClone:false});}finally{busy=false;}
    }
    async function presence(options){try{
        const document=host.document,environment=data.stringify([host.Config?.saves?.id,host.StartConfig?.version,host.engineVersion]);
        const check=()=>{if(isDisposed())issue('MODULE_DISPOSED','Loaded presence owner disposed');if(options?.signal?.aborted)issue('CANCELLED','Loaded presence cancelled');if(document!==host.document||data.stringify([host.Config?.saves?.id,host.StartConfig?.version,host.engineVersion])!==environment)issue('ENVIRONMENT_MISMATCH','Loaded presence environment changed');};check();
        if(typeof host.indexedDB?.databases!=='function'){
            const saves=await probeKnownDatabase(host,'AutoBackup2.LoadedSaves');check();
            const slots=await probeKnownDatabase(host,'AutoBackup2.LoadedSlots');check();
            return ok({exists:saves||slots,metadataOnly:true,databaseOpened:saves||slots,persistentDataWritten:false,stateApplied:false});
        }
        const databases=await host.indexedDB.databases();check();
        if(!Array.isArray(databases))issue('ENGINE_UNSUPPORTED','Unknown database presence result');return ok({exists:databases.some(v=>v.name==='AutoBackup2.LoadedSaves'||v.name==='AutoBackup2.LoadedSlots'),metadataOnly:true,databaseOpened:false,persistentDataWritten:false,stateApplied:false});
    }catch(e){return failure(typeof e.code==='string'?e.code:'LOADED_LIBRARY_PRESENCE_FAILED','inspect-loaded-library-presence',{reason:e.message,persistentDataWritten:false,stateApplied:false});}}
    async function prepareRestore(selection,input,options){
        let operationId=null;
        try{
            const selected=exact(selection,['loadedSaveId','recordSha256']),o=work(input,options);o.check();
            const loaded=value(await read(selected,o.budgets,options));o.check();
            const complete=loaded.currentSession;const prepared=complete?await api.prepareSessionRestore(complete.wire,{signal:options?.signal}):await api.prepareNativeSaveRestore(loaded.text,{signal:options?.signal});
            if(!prepared?.ok)return prepared;
            operationId=prepared.value.operationId;if(!uuid(operationId))issue('LOADED_SAVE_INVALID','Protected preparation identity missing');o.check();
            if(complete?prepared.value.targetSha256!==complete.sessionSha256:prepared.value.targetNativeSha256!==loaded.nativeSha256)issue('LOADED_SAVE_INVALID','Protected target differs from selected native body');
            return ok({...prepared.value,loadedSaveId:selected.loadedSaveId,loadedRecordSha256:selected.recordSha256,archiveSha256:loaded.archiveSha256,archiveNativeSha256:loaded.nativeSha256,sourceArchiveVerified:true,currentSessionIncluded:!!complete,currentSessionSha256:complete?.sessionSha256||null,currentProgressScope:complete?'complete-current-session':'native-history-only',nativeSlotsWritten:false,settingsApplied:false,attachmentsApplied:false,fullClone:false},[...(prepared.warnings||[]),...(!complete&&loaded.entry.kind==='current'?[{code:'CURRENT_ACTIVE_OVERLAY_NOT_INCLUDED',reason:'Legacy current entry has only native history'}]:[])]);
        }catch(e){
            let released=null;if(operationId)try{released=api.releaseSafetyPreparation(operationId);}catch(_){}
            return failure(typeof e.code==='string'?e.code:'LOADED_SAVE_PREPARE_FAILED','prepare-loaded-save-restore',{reason:e.message,operationId,preparationReleased:released?.ok===true,releaseCode:released?.ok?null:released?.code||null,storedCopyDeleted:false,persistentDataWritten:!!operationId,stateApplied:false,fullClone:false});
        }
    }
    return Object.freeze({importPartial,importAll,read,list,prepareRestore,snapshot,verifySnapshot,importSnapshot,presence});
}
