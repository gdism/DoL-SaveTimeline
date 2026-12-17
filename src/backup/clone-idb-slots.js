// Retained unfinished native-slot experiment. Excluded from current builds; see docs/native-slot-deferred-20261119.md.
// Protected IDB participant. A native transaction covers all selected saves/details pairs.
function createCloneIdbSlotImport(host,api,isDisposed,providedStore) {
    const known=createKnownGameMethods(host),data=createDataTools(host.JSON,{encode:known.encode,decode:known.decode}),raw=createDataTools(host.JSON),bytes=createByteTools(host),content=createCloneIdbSlotContent(host);
    const issue=(code,reason)=>{throw Object.assign(Error(reason),{code});},value=r=>{if(!r?.ok)issue(r?.code||'IDB_SLOT_IMPORT_FAILED',r?.details?.reason||'Dependency unavailable');return r.value;};
    const signature=v=>data.stringify(data.nativeData(v)),same=(a,b)=>signature(a)===signature(b),clock=()=>host.performance?.now?.()??Date.now();let busy=false;
    async function importAll(operationId,inputBudgets,options){
        if(busy)return failure('OPERATION_BUSY','import-clone-idb-slots',{stateApplied:false,fullClone:false});busy=true;let committed=false,added=[];
        try{
            const descriptor=Object.getOwnPropertyDescriptor(options||{},'slotBudget');if(!descriptor||descriptor.get||descriptor.set)issue('REQUEST_INVALID','Own data-property slotBudget required');const budgets=raw.parsePlain(raw.stringify(raw.nativeData(inputBudgets)),65536),b=raw.parsePlain(raw.stringify(raw.nativeData(descriptor.value)),65536);
            if(!b||Object.keys(b).length!==3||!['maxSlots','maxEncodedBytes','maxMs'].every(k=>Number.isSafeInteger(b[k])&&b[k]>0)||b.maxSlots>10000||b.maxEncodedBytes>134217728||b.maxMs>600000)issue('REQUEST_INVALID','Explicit native slot count/encoded-byte/time budgets required');
            const document=host.document,name=host.idb?.dbName,environment=[host.Config?.saves?.id,host.StartConfig?.version,host.engineVersion],started=clock();
            function check(){if(isDisposed())issue('MODULE_DISPOSED','IDB import disposed');if(options?.signal?.aborted)issue('CANCELLED','IDB import cancelled');if(clock()-started>b.maxMs)issue('SLOT_BUDGET_EXCEEDED','Native slot elapsed budget exceeded');
                if(document!==host.document||name!==host.idb?.dbName||!same(environment,[host.Config?.saves?.id,host.StartConfig?.version,host.engineVersion]))issue('ENVIRONMENT_MISMATCH','Native slot environment changed');
                if(host.idb?.lock!==false||!host.Engine?.isIdle?.())issue('OPERATION_BUSY','Game/native saving has priority');const p=host.rewindReadPriority;if(p!=null&&(!p.ok||p.value?.version!==1||typeof p.value.realtimeBusy!=='boolean'))issue('PRIORITY_UNAVAILABLE','Known realtime priority required');if(p?.value.realtimeBusy)issue('OPERATION_BUSY','Realtime recording has priority');}
            check();if(environment[1]!==dolTarget.gameVersion||environment[2]!==dolTarget.engineVersion||environment[0]!=='degrees-of-lewdity'||host.Story?.domId!==environment[0]||typeof name!=='string'||!name||name.length>256||typeof host.structuredClone!=='function'||!Number.isSafeInteger(host.Save?.slots?.length))issue('ENGINE_UNSUPPORTED','Audited current native IDB environment required');
            const protection=value(await api.readCloneImportProtection(operationId,budgets,{signal:options?.signal}));check();if(protection.phase!=='protection-ready'||!protection.protectionVerified)issue('CLONE_PROTECTION_INVALID','Verified ready protection required');
            const inspect=v=>api.inspectFullArchive(v,budgets.zipBudget,{signal:options?.signal,attachmentBudgets:budgets.attachmentBudgets,liveTimelineBudgets:budgets.liveTimelineBudgets});
            const source=value(await inspect(protection.sourceBytes));check();const original=value(await inspect(protection.protectionBytes));check();
            if(!source.confirmedCollection?.contentBindingsVerified||!source.compatibility.gameVersion||!source.compatibility.engineVersion||!original.compatibility.gameVersion||!original.compatibility.engineVersion||source.sha256!==protection.header.sourceArchiveSha256||original.sha256!==protection.header.protectionArchiveSha256)issue('CLONE_SOURCE_INCOMPLETE','Matching confirmed source and protected target required');
            const selected=source.saves.filter(s=>s.kind==='slot'&&s.slotRef.backend==='idb'),prior=new Map(original.saves.filter(s=>s.kind==='slot'&&s.slotRef.backend==='idb').map(s=>[Number(s.slotRef.id),s]));
            if(selected.length>b.maxSlots)issue('SLOT_BUDGET_EXCEEDED','Selected native slot count exceeds caller budget');
            // Conservative supported range; no modification of native capacity, layout or UI.
            for(const s of selected)if(!/^(0|[1-9][0-9]{0,3})$/.test(s.slotRef.id)||Number(s.slotRef.id)>host.Save.slots.length)issue('SLOT_OUT_OF_RANGE','Source IDB position exceeds supported current native capacity');
            const store=providedStore||createCloneIdbSlotStore(host,name),current=await store.readAll(options?.signal,check,b);check();
            if(!current||Object.keys(current).length!==2||!['saves','details'].every(k=>Array.isArray(current[k])&&current[k].length<=b.maxSlots))issue('SCHEMA_UNSUPPORTED','Complete native slot tables required');
            const tables={};for(const k of ['saves','details']){tables[k]=new Map();for(const row of current[k]){if(!row||Object.keys(row).length!==2||!Object.hasOwn(row,'data')||!Number.isSafeInteger(row.slot)||row.slot<0||row.slot>9999||tables[k].has(row.slot))issue('SCHEMA_UNSUPPORTED','Invalid/duplicate native slot wrapper');tables[k].set(row.slot,row);}}
            if(tables.saves.size!==tables.details.size||[...tables.saves.keys()].some(k=>!tables.details.has(k)))issue('SLOT_READ_FAILED','Native save/details coverage differs');
            const incoming=new Map(selected.map(s=>[Number(s.slotRef.id),s])),identical=new Set();
            for(const [slot,row] of tables.saves){const detail=tables.details.get(slot),p=prior.get(slot),s=incoming.get(slot);if(!detail.data||Object.hasOwn(detail.data,'state'))issue('SCHEMA_UNSUPPORTED','Invalid native details wrapper');
                const revision=await bytes.sha256(bytes.bytes(signature({envelope:{...detail.data,state:row.data}})));check();
                const read=value(await api.readSlot({backend:'idb',kind:slot===0?'auto':'manual',id:String(slot)}));check();if(read.status!=='readable'||read.revision!==revision)issue('SOURCE_CHANGED','Native slot changed during preflight');
                if(s&&read.sha256===s.sha256){identical.add(slot);continue;}
                if(!p||p.sourceRevision!==revision)issue('SOURCE_CHANGED','Native target differs from original protection');
                if(s)issue('WRITE_CONFLICT','Occupied native slot differs; replacement not authorized');
            }
            for(const [slot] of prior)if(!tables.saves.has(slot))issue('SOURCE_CHANGED','Protected native slot was removed');
            const pairs=[];let encoded=0;for(const s of selected)if(!identical.has(Number(s.slotRef.id))){check();const pair=content.prepare(s.slotRef,s.text);encoded+=bytes.bytes(signature(pair)).length;if(encoded>b.maxEncodedBytes)issue('SLOT_BUDGET_EXCEEDED','Prepared native slot bodies exceed encoded-byte budget');pairs.push(pair);}
            const future={saves:current.saves.concat(pairs.map(p=>p.save)),details:current.details.concat(pairs.map(p=>p.detail))};if(future.saves.length>b.maxSlots||future.details.length>b.maxSlots||Object.values(future).flat().reduce((sum,row)=>sum+bytes.bytes(signature(row)).length,0)>b.maxEncodedBytes)issue('SLOT_BUDGET_EXCEEDED','Combined target native slots exceed caller budget before commit');
            const beforeSha256=await bytes.sha256(bytes.bytes(signature(current)));check();const receipt=await store.addEmptyBatch(current,pairs,options?.signal,check,b);committed=receipt.committed;added=receipt.added;check();
            for(const s of selected){const r=value(await api.readSlot(s.slotRef));check();if(r.status!=='readable'||r.sha256!==s.sha256)issue('SLOT_READ_FAILED','Native slot readback differs from source');}
            const after=await store.readAll(options?.signal,check,b);check();const expected={saves:current.saves.concat(pairs.map(p=>p.save)).sort((a,b)=>a.slot-b.slot),details:current.details.concat(pairs.map(p=>p.detail)).sort((a,b)=>a.slot-b.slot)};
            if(!same(after,expected))issue('SOURCE_CHANGED','Native tables changed after commit/readback');const afterSha256=await bytes.sha256(bytes.bytes(signature(after)));check();
            return ok({operationId,archiveSha256:source.sha256,scope:'all-declared-idb-slots',idbSlotsVerified:selected.length,idbSlotsAdded:added.length,addedSlotIds:added,beforeSha256,afterSha256,
                nativeTablesAtomic:true,committed,persistentDataWritten:committed,alreadyStored:added.length===0,legacySlotsApplied:false,existingExtraSlotsRemoved:false,stateApplied:false,settingsApplied:false,continuityPublished:false,fullClone:false});
        }catch(e){return failure(committed?'RECOVERY_PENDING':e.name==='QuotaExceededError'?'QUOTA_EXCEEDED':typeof e.code==='string'?e.code:'IDB_SLOT_IMPORT_FAILED','import-clone-idb-slots',
            {reason:e.message,cause:e.code||e.name,operationId,committed,persistentDataWritten:committed,addedSlotIds:added,stateApplied:false,settingsApplied:false,fullClone:false});}finally{busy=false;}
    }
    return Object.freeze({importAll});
}
