// One protected legacy participant. No IDB slots, game application or conflict replacement.
function createCloneLegacySlotImport(host,api,isDisposed) {
    const known=createKnownGameMethods(host),data=createDataTools(host.JSON,{encode:known.encode,decode:known.decode}),native=createNativeSaveCodec(host);
    const bytes=createByteTools(host),value=r=>{if(!r?.ok)throw Object.assign(Error(r?.details?.reason||r?.code||'Dependency failed'),{code:r?.code||'LEGACY_IMPORT_FAILED'});return r.value;};
    const issue=(code,reason)=>{throw Object.assign(Error(reason),{code});};let busy=false;
    const same=(a,b)=>data.stringify(a)===data.stringify(b),key=r=>r.kind+':'+r.id,signature=v=>data.stringify(data.nativeData(v));
    async function importAll(operationId,budgets,options) {
        if(busy)return failure('OPERATION_BUSY','import-clone-legacy-slots',{stateApplied:false,fullClone:false});
        busy=true;let attempted=false,committed=false,beforeWire=null,afterWire=null,added=[];
        try{
            const rawData=createDataTools(host.JSON);budgets=rawData.parsePlain(rawData.stringify(rawData.nativeData(budgets)),65536);
            const document=host.document,environment=[host.Config?.saves?.id,host.StartConfig?.version,host.engineVersion],storage=host.storage;
            function check(){if(isDisposed())issue('MODULE_DISPOSED','Legacy import disposed');if(options?.signal?.aborted)issue('CANCELLED','Legacy import cancelled');
                if(document!==host.document||storage!==host.storage||!same(environment,[host.Config?.saves?.id,host.StartConfig?.version,host.engineVersion]))issue('ENVIRONMENT_MISMATCH','Legacy target environment changed');
                if(!host.Engine?.isIdle?.())issue('OPERATION_BUSY','Game has priority');const p=host.rewindReadPriority;if(p!=null&&(!p.ok||p.value?.version!==1||typeof p.value.realtimeBusy!=='boolean'))issue('PRIORITY_UNAVAILABLE','Known realtime priority required');if(p?.value.realtimeBusy)issue('OPERATION_BUSY','Realtime recording has priority');}
            check();
            if(environment[1]!==dolTarget.gameVersion||environment[2]!==dolTarget.engineVersion||host.Story?.domId!=='degrees-of-lewdity'||environment[0]!==host.Story.domId||
                    !storage||storage.name==='cookie'||typeof storage.get!=='function'||typeof storage.set!=='function'||
                    !Number.isSafeInteger(host.Save?.slots?.length)||host.Save.slots.length<0||host.Save.slots.length>10000)
                issue('ENGINE_UNSUPPORTED','Audited non-split legacy storage and current game/engine required');
            const protection=value(await api.readCloneImportProtection(operationId,budgets,options));check();
            if(protection.phase!=='protection-ready'||!protection.protectionVerified)issue('CLONE_PROTECTION_INVALID','Verified ready protection required');
            const inspect=b=>api.inspectFullArchive(b,budgets.zipBudget,{signal:options?.signal,attachmentBudgets:budgets.attachmentBudgets,liveTimelineBudgets:budgets.liveTimelineBudgets});
            const source=value(await inspect(protection.sourceBytes));check();const original=value(await inspect(protection.protectionBytes));check();
            if(!source.confirmedCollection?.contentBindingsVerified||!source.compatibility.gameVersion||!source.compatibility.engineVersion||
                    !original.compatibility.gameVersion||!original.compatibility.engineVersion||source.sha256!==protection.header.sourceArchiveSha256||original.sha256!==protection.header.protectionArchiveSha256)
                issue('CLONE_SOURCE_INCOMPLETE','Known confirmed collection and matching protected archives required');
            const selected=source.saves.filter(s=>s.kind==='slot'&&s.slotRef.backend==='legacy'),protectedSlots=original.saves.filter(s=>s.kind==='slot'&&s.slotRef.backend==='legacy');
            const length=host.Save.slots.length,raw=storage.get('saves');beforeWire=signature(raw);
            const target=raw===null?{autosave:null,slots:Array(length).fill(null)}:data.fromNativeData(data.nativeData(raw));
            if(!target||Object.keys(target).length!==2||!Object.hasOwn(target,'autosave')||!Array.isArray(target.slots)||target.slots.length!==length||target.autosave===undefined||target.slots.some(v=>v===undefined))issue('SCHEMA_UNSUPPORTED','Unknown legacy saves container; no slot expansion allowed');
            const enumeration=value(await api.enumerateSlots(['legacy']));check();
            if(enumeration.backends.length!==1||enumeration.backends[0].status!=='available'||enumeration.slots.some(s=>!['empty','readable'].includes(s.status)))issue('SLOT_READ_FAILED','Complete readable legacy inventory required');
            const current=new Map(enumeration.slots.map(s=>[key(s.slotRef),s])),prior=new Map(protectedSlots.map(s=>[key(s.slotRef),s])),incoming=new Map(selected.map(s=>[key(s.slotRef),s]));
            if(current.size!==length+1)issue('SCHEMA_UNSUPPORTED','Expected all configured manual positions and legacy autosave');
            for(const s of selected){if(s.slotRef.kind==='manual'&&Number(s.slotRef.id)>=length)issue('SLOT_OUT_OF_RANGE','Source slot exceeds current native capacity');if(!current.has(key(s.slotRef)))issue('SLOT_OUT_OF_RANGE','Source slot unavailable');}
            // Existing target content must still match protection, or this operation's exact source.
            for(const [k,row] of current){const p=prior.get(k),s=incoming.get(k);if(row.status==='empty'){if(p)issue('SOURCE_CHANGED','Protected target slot was removed');continue;}
                if(p&&row.revision===p.sourceRevision)continue;
                if(s&&row.sha256===s.sha256)continue;
                issue('SOURCE_CHANGED','Target slot changed since protection');}
            for(const [k] of prior)if(!current.has(k))issue('SOURCE_CHANGED','Protected target position unavailable');
            for(const s of selected){const row=current.get(key(s.slotRef));if(row.status==='readable'){
                    if(row.sha256!==s.sha256)issue('WRITE_CONFLICT','Occupied legacy slot differs; replacement not authorized');continue;}
                const decoded=value(native.decode(s.text,host.Config.saves.id,host.Story.domId));if(!decoded.typedSupported||!decoded.envelope)issue('CODEC_UNSUPPORTED_TYPE','Native revival cannot safely be stored without evaluation');
                if(s.slotRef.kind==='auto')target.autosave=decoded.envelope;else target.slots[Number(s.slotRef.id)]=decoded.envelope;added.push({...s.slotRef});}
            const targetData=data.nativeData(target);afterWire=added.length?data.stringify(targetData):beforeWire;
            const beforeSha256=await bytes.sha256(bytes.bytes(beforeWire)),afterSha256=await bytes.sha256(bytes.bytes(afterWire));check();
            if(signature(storage.get('saves'))!==beforeWire)issue('SOURCE_CHANGED','Legacy container changed during preparation');
            if(added.length){
                // Final compare and one synchronous storage write: no asynchronous gap, hooks or load.
                check();attempted=true;const accepted=storage.set('saves',data.fromNativeData(targetData));
                const actual=signature(storage.get('saves'));committed=actual===afterWire;
                if(!committed)issue(actual===beforeWire?(accepted===false?'QUOTA_EXCEEDED':'SLOT_WRITE_FAILED'):'RECOVERY_PENDING','Legacy write result did not match prepared container');
            }
            check();for(const s of selected){const r=value(await api.readSlot(s.slotRef));check();if(r.status!=='readable'||r.sha256!==s.sha256)issue('SLOT_READ_FAILED','Imported legacy slot failed native readback');}
            if(added.length&&signature(storage.get('saves'))!==afterWire)issue('SOURCE_CHANGED','Legacy container changed after commit');
            return ok({operationId,archiveSha256:source.sha256,scope:'all-declared-legacy-slots',legacySlotsVerified:selected.length,legacySlotsAdded:added.length,addedSlotRefs:added,
                beforeSha256,afterSha256,legacyContainerAtomic:true,committed,persistentDataWritten:committed,alreadyStored:added.length===0,existingExtraSlotsRemoved:false,
                idbSlotsApplied:false,stateApplied:false,settingsApplied:false,continuityPublished:false,fullClone:false});
        }catch(e){let unchanged=false;if(attempted&&!committed)try{unchanged=signature(host.storage.get('saves'))===beforeWire;}catch(_){}
            const pending=committed||attempted&&!unchanged;return failure(pending?'RECOVERY_PENDING':e.name==='QuotaExceededError'?'QUOTA_EXCEEDED':typeof e.code==='string'?e.code:'LEGACY_IMPORT_FAILED','import-clone-legacy-slots',
                {reason:e.message,cause:e.code||e.name,operationId,writeAttempted:attempted,committed,persistentDataWritten:committed,writeOutcomeUncertain:pending&&!committed,addedSlotRefs:committed?added:[],stateApplied:false,settingsApplied:false,fullClone:false});
        }finally{busy=false;}
    }
    return Object.freeze({importAll});
}
