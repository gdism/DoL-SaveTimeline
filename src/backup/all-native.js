// Explicit collection of normal .save bodies; never an assertion of full-clone coverage.
function createAllNativeCollector(host, api) {
    const data=createDataTools(host.JSON), sha=/^[0-9a-f]{64}$/, uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
    let active=null,disposed=false;
    function issue(code,reason,cause){const error=new Error(reason);error.code=code;error.cause=cause;throw error;}
    function check(signal){if(signal.aborted)issue('CANCELLED','Normal-save collection cancelled');}
    function value(result){if(!result?.ok)issue(typeof result?.code==='string'?result.code:'SOURCE_READ_FAILED',result?.details?.reason||'Normal-save source unavailable',sourceFailureDetails(result));return result.value;}
    const slotKey=ref=>ref.backend+':'+ref.kind+':'+ref.id;
    function compare(a,b){return a<b?-1:a>b?1:0;}
    async function collect(policy,options){
        if(disposed)return failure('MODULE_DISPOSED','collect-all-native');
        if(active)return failure('COLLECTION_BUSY','collect-all-native');
        let controller,forward;
        try{
            const input=data.parsePlain(data.stringify(data.nativeData(policy)),4096);
            if(!input||Array.isArray(input)||Object.keys(input).some(k=>!['preserveOriginals','includeCurrent','includeCurrentSession','includeImplicitRecords','includeStoredAttachments','includePhysicalAttachments','attachmentBudgets'].includes(k))||typeof input.includeCurrent!=='boolean'||
                    ['includeCurrentSession','includeImplicitRecords','includeStoredAttachments','includePhysicalAttachments'].some(k=>Object.hasOwn(input,k)&&typeof input[k]!=='boolean')||
                    Object.hasOwn(input,'attachmentBudgets')&&!input.includeStoredAttachments)issue('REQUEST_INVALID','Explicit current/metadata/attachment selection required');
            const preserve=input.preserveOriginals===true;
            if(Object.hasOwn(input,'preserveOriginals')&&(!preserve||Object.keys(input).some(k=>!['includeCurrent','preserveOriginals'].includes(k))))
                issue('REQUEST_INVALID','Only ordinary backup may offer preservation-only copies');
            const failedIDB=[],projectedIDB=[],missingItems=[];
            if(input.includePhysicalAttachments&&(!input.includeImplicitRecords||!input.includeStoredAttachments))issue('REQUEST_INVALID','Physical snapshot requires normal metadata and stored attachment selection');
            if(input.includeCurrentSession&&!input.includeCurrent)issue('REQUEST_INVALID','Complete current session requires current native body');let currentSession=null;
            let attachmentBudgets=null;
            if(input.includeStoredAttachments){const reader=createPortableTimelineVerifier(host);try{attachmentBudgets=reader.copyBudgets(input.attachmentBudgets);}finally{reader.dispose();}}
            if(!host.AbortController)issue('ENGINE_UNSUPPORTED','Cancellation unavailable');
            controller=new host.AbortController();active=controller;
            forward=()=>controller.abort();options?.signal?.addEventListener('abort',forward,{once:true});
            if(options?.signal?.aborted)controller.abort();const signal=controller.signal;
            check(signal);
            const saves=[],warnings=[],implicitRecords=[],timelineAttachments=[];let chars=0,attachmentChars=0,storedAttachmentSnapshot=null,physicalAttachmentCoverage=null;
            const recordCodec=input.includeImplicitRecords||input.includeStoredAttachments?createArchiveImplicitRecord(host):null;
            function freezeTree(value){if(value&&typeof value==='object'){Object.values(value).forEach(freezeTree);Object.freeze(value);}return value;}
            function retain(save){
                if(typeof save.text!=='string')issue('SOURCE_READ_FAILED','Normal-save text missing');
                if(save.text.length>8*1024*1024||chars+save.text.length>64*1024*1024||saves.length>=4093)issue('ARCHIVE_LIMIT','Normal-save collection exceeds current archive capacity');
                chars+=save.text.length;
                if(save.slotRef)Object.freeze(save.slotRef);
                if(save.profileRef)Object.freeze(save.profileRef);
                saves.push(Object.freeze(save));
            }
            // A real current capture is completed synchronously, before any source enumeration awaits.
            if(input.includeCurrent){
                const capturedAt=new Date().toISOString(),session=input.includeCurrentSession?value(api.captureSessionSnapshot()):null;
                const ordinary=!input.includeCurrentSession&&api.inspectOrdinaryCurrent&&api.captureOrdinaryCurrent;
                const policy={historyDepth:'all'};
                if(!ordinary||!preserve)policy.token=value(ordinary?api.inspectOrdinaryCurrent():api.inspectCurrentProgress()).token;
                const result=ordinary?api.captureOrdinaryCurrent(policy,{signal}):api.captureNativeSave(policy,{signal});
                retain({kind:'current',text:value(result).text});
                for(const w of result.warnings||[])warnings.push({...w,source:'current'});
                if(session)currentSession={wire:session.wire,capturedAt,nativeSha256:await createByteTools(host).sha256(createByteTools(host).bytes(value(result).text))};
            }
            async function scan(){
                check(signal);
                const revisions=typeof api.enumerateSlotRevisions==='function';
                const slots=value(await (preserve?api.listBackupChoices():revisions?api.enumerateSlotRevisions(['idb','legacy']):api.enumerateSlots(['idb','legacy'])));
                check(signal);
                if(preserve&&!slots.backends?.some(b=>b.backend==='idb'&&b.keysChecked===true))
                    issue('MISSING_CONTENT','Cannot verify every IDB source position');
                if(!Array.isArray(slots.backends)||!Array.isArray(slots.slots))issue('MISSING_CONTENT','Invalid native backend inventory');
                let legacyFailure=null;
                for (const backend of ['idb','legacy']) {
                    const rows=slots.backends.filter(item=>item.backend===backend);
                    if(preserve&&backend==='legacy'&&rows.length===1&&rows[0].status==='failed'&&rows[0].error?.code!=='SOURCE_CHANGED'){
                        legacyFailure=rows[0].error?.code||'SLOT_READ_FAILED';
                        continue;
                    }
                    if (rows.length!==1 || rows[0].status!=='available')
                        issue('MISSING_CONTENT','Native backend '+backend+' could not be enumerated',sourceFailureDetails(rows[0]?.error));
                }
                const native=[],implicit=[],known=new Set(),cursors=new Set();let cursor=null;
                for(const item of slots.slots){
                    if(item.status==='empty')continue;
                    if(preserve&&item.slotRef?.backend==='legacy'&&item.status==='failed'&&item.error?.code!=='SOURCE_CHANGED'){
                        legacyFailure=item.error?.code||'SLOT_READ_FAILED';
                        continue;
                    }
                    if(preserve&&item.slotRef?.backend==='idb'){
                        const ref=item.slotRef,key=slotKey(ref);
                        if(item.status!=='observed'||!item.metadataOnly||typeof item.revision!=='string'||known.has(key))
                            issue('SOURCE_READ_FAILED','Unverified or duplicate IDB listing');
                        known.add(key);
                        native.push({slotRef:{...ref},listed:item.revision,missing:item.missing||null});
                        continue;
                    }
                    if(item.status!==(revisions?'observed':'readable')){ const cause=sourceFailureDetails(item.error); cause.slotRef={...item.slotRef}; issue('MISSING_CONTENT','Unreadable native slot '+item.slotRef.backend+'/'+item.slotRef.id+' at '+(cause.phase||'read-slot')+(cause.path?' '+cause.path:'')+': '+(cause.reason||cause.code||'Read failed'),cause); }
                    const ref=item.slotRef;
                    if(!ref||!['idb','legacy'].includes(ref.backend)||!['manual','auto'].includes(ref.kind)||typeof ref.id!=='string'||!sha.test(item.revision))issue('SOURCE_READ_FAILED','Invalid native slot inventory');
                    const key=slotKey(ref);if(known.has(key))issue('SOURCE_READ_FAILED','Duplicate native slot source');known.add(key);
                    native.push({slotRef:{backend:ref.backend,kind:ref.kind,id:ref.id},revision:item.revision});
                }
                function capacity(){if(native.length+implicit.length+Number(input.includeCurrent)>4093)issue('ARCHIVE_LIMIT','All normal saves exceed the 4093-save ZIP capacity; no truncated collection returned');}
                capacity();
                do{
                    check(signal);
                    const page=value(await api.queryImplicit({limit:100,cursor:cursor,profileText:'',reason:null},{signal:signal}));check(signal);
                    if(!Array.isArray(page.entries)||typeof page.exhausted!=='boolean'||page.exhausted!==(page.nextCursor===null))issue('SOURCE_READ_FAILED','Incomplete implicit query page');
                    for(const item of page.entries){
                        if(!uuid.test(item.backupId)||known.has(item.backupId)||!sha.test(item.recordSha256)||!sha.test(item.payloadSha256)||!Number.isSafeInteger(item.revision)||item.revision<1)issue('SOURCE_READ_FAILED','Invalid or duplicate implicit source');
                        if(!['ready','pending-attachment'].includes(item.status))issue('RECOVERY_PENDING','An implicit source is not published');
                        known.add(item.backupId);implicit.push({backupId:item.backupId,revision:item.revision,status:item.status,
                            recordSha256:item.recordSha256,payloadSha256:item.payloadSha256});capacity();
                    }
                    cursor=page.nextCursor;
                    if(cursor!==null){
                        const key=data.stringify(cursor);if(cursors.has(key))issue('SOURCE_READ_FAILED','Implicit query cursor did not advance');cursors.add(key);
                    }
                }while(cursor!==null);
                native.sort((a,b)=>compare(slotKey(a.slotRef),slotKey(b.slotRef)));
                implicit.sort((a,b)=>compare(a.backupId,b.backupId));
                return {slots:native,implicit:implicit,legacyFailure};
            }
            const initial=await scan();
            let legacyFailure=initial.legacyFailure,legacyCopy,failedLegacy=0;
            let completed=saves.length,total=Number(input.includeCurrent)+initial.slots.length+initial.implicit.length;
            for(const item of initial.slots){
                const result=item.missing?failure('SLOT_INCOMPLETE','collect-all-native'):
                    item.listed!==undefined?await api.readListedSlot(item.slotRef,item.listed):await api.readSlot(item.slotRef,item.revision);
                check(signal);
                if(preserve&&item.slotRef.backend==='legacy'&&!result.ok&&!['SOURCE_CHANGED','CANCELLED','MODULE_DISPOSED'].includes(result.code)){
                    legacyFailure=result.code;failedLegacy++;
                    options?.onProgress?.({phase:'collecting-native-saves',completed:++completed,total});
                    continue;
                }
                if(item.listed!==undefined&&!result.ok&&!['SOURCE_CHANGED','CANCELLED','MODULE_DISPOSED'].includes(result.code)){
                    failedIDB.push({slotRef:item.slotRef,revision:item.listed});
                    missingItems.push({kind:'slot',ref:'idb:'+item.slotRef.id,code:result.code});
                    options?.onProgress?.({phase:'collecting-native-saves',completed:++completed,total});
                    continue;
                }
                const source=value(result);
                if(item.listed!==undefined&&needsIDBOriginal(result))
                    projectedIDB.push({slotRef:item.slotRef,revision:item.listed});
                if(!sha.test(source.revision)||item.listed===undefined&&source.revision!==item.revision)
                    issue('SOURCE_CHANGED','Native slot changed during collection');
                retain({kind:'slot',text:source.text,slotRef:{...item.slotRef},sourceRevision:source.revision});
                for(const w of result.warnings||[])warnings.push({...w,source:slotKey(item.slotRef)});
                options?.onProgress?.({phase:'collecting-native-saves',completed:++completed,total:total});check(signal);
            }
            for(const item of initial.implicit){
                const result=await api.readImplicit(item.backupId,{signal:signal});check(signal);const source=value(result),record=source.record;
                if(!record||record.backupId!==item.backupId||record.recordSha256!==item.recordSha256||record.payloadSha256!==item.payloadSha256||
                        record.revision!==item.revision||record.status!==item.status)issue('SOURCE_CHANGED','Implicit source changed during collection');
                // readImplicit has already verified the original repository record/body. Preserve
                // that exact record, detached from the provider, rather than reconstructing metadata.
                const originalRecord=recordCodec?recordCodec.freeze(record):null;
                let included=false;
                if(input.includeStoredAttachments&&record.attachmentState!=='absent'&&!(input.includePhysicalAttachments&&record.status==='pending-attachment')){
                    const selected=Object.fromEntries(['backupId','recordSha256','payloadSha256','revision'].map(k=>[k,originalRecord[k]]));
                    const stored=value(await api.readStoredTimelineAttachment(selected,attachmentBudgets,{signal:signal}));check(signal);
                    if(!stored.storedPreparedChainVerified||!stored.immutable||typeof stored.wire!=='string'||!stored.wire.length)issue('ATTACHMENT_UNAVAILABLE','Verified immutable stored attachment required');
                    if((attachmentChars+=stored.wire.length)>96*1024*1024)issue('ARCHIVE_LIMIT','Frozen attachment text exceeds current archive capacity');
                    const storedRecord=createStoredAttachmentRecord(host).freeze({...stored.record,recordSha256:stored.recordSha256});
                    timelineAttachments.push(freezeTree({backupId:item.backupId,wire:stored.wire,budgets:data.nativeData(attachmentBudgets),storedRecord}));included=true;
                }
                retain({kind:'implicit',text:source.text,backupId:item.backupId,nativeOnly:!included,sourceRevision:item.payloadSha256,
                    profileRef:record.profileRef?{profileId:record.profileRef.profileId}:null});
                if(recordCodec)implicitRecords.push(freezeTree({backupId:item.backupId,record:originalRecord}));
                if(!input.includePhysicalAttachments&&!included&&(item.status==='pending-attachment'||record.attachmentState==='stored-verified'))warnings.push({code:'CHAIN_ATTACHMENT_NOT_INCLUDED',backupId:item.backupId});
                warnings.push(...(result.warnings||[]));options?.onProgress?.({phase:'collecting-native-saves',completed:++completed,total:total});check(signal);
            }
            if(input.includePhysicalAttachments){
                if(typeof api.prepareStoredTimelineAttachmentSnapshot!=='function')issue('ATTACHMENT_COVERAGE_UNAVAILABLE','Complete physical attachment snapshot unavailable');
                const frozen=value(await api.prepareStoredTimelineAttachmentSnapshot(attachmentBudgets.snapshot,{signal}));check(signal);const verified=value(await createStoredAttachmentSnapshot(host,()=>disposed).verify(frozen.wire,attachmentBudgets.snapshot,{signal,expectedWireSha256:frozen.wireSha256}));check(signal);if(!verified.compatible)issue('ENVIRONMENT_MISMATCH','Physical snapshot production environment differs');
                storedAttachmentSnapshot=freezeTree({wire:frozen.wire,budget:data.nativeData(attachmentBudgets.snapshot)});physicalAttachmentCoverage=freezeTree(createArchiveStoredAttachmentSnapshot(host).normalCoverage(verified,implicitRecords));
            }
            if(legacyFailure){
                const copy=value(await api.prepareLegacyTextCopy({signal}));
                legacyCopy=await copy.blob.text();check(signal);
                missingItems.push({kind:'legacy',ref:'saves',code:legacyFailure});
            }
            let idbCopy;
            if(failedIDB.length||projectedIDB.length){
                idbCopy=await preserveFailedIDBChoices(api,[...failedIDB,...projectedIDB],signal,missingItems);
                check(signal);
            }
            const final=await scan();check(signal);
            if(data.stringify(initial)!==data.stringify(final))issue('SOURCE_CHANGED','Normal-save source inventory changed; collect again explicitly');
            if(preserve&&!await verifySelectedSlotRevisions(api,saves.filter(s=>s.slotRef?.backend==='idb'),signal))
                issue(signal.aborted?'CANCELLED':'SOURCE_CHANGED','IDB content changed during collection');
            check(signal);
            return ok({scope:missingItems.length?(idbCopy||legacyCopy?'partial-native-with-originals':'partial-native'):idbCopy?'native-with-originals':'all-native-saves',
                ...(idbCopy?{idbCopy}:{}),...(legacyCopy?{legacyCopy}:{}),...(missingItems.length?{missingItems}:{}),saves:Object.freeze(saves),...(currentSession?{currentSession:Object.freeze(currentSession)}:{}),...(recordCodec?{implicitRecords:Object.freeze(implicitRecords)}:{}),
                ...(input.includeStoredAttachments?{timelineAttachments:Object.freeze(timelineAttachments),attachmentCoverage:'stored-implicit-attachments'}:{}),
                ...(storedAttachmentSnapshot?{storedAttachmentSnapshot,physicalAttachmentCoverage}:{}),
                counts:{current:Number(input.includeCurrent),slots:initial.slots.length-failedIDB.length-failedLegacy,implicit:initial.implicit.length},
                consistency:'bookend-checked',nativeOnly:!legacyCopy&&!idbCopy&&timelineAttachments.length===0},warnings);
        }catch(error){const path=typeof error.cause?.path==='string'?error.cause.path:typeof error.path==='string'?error.path:null;return failure(typeof error.code==='string'?error.code:'COLLECTION_FAILED','collect-all-native',{reason:error.message,...(path?{path}:{}),...(error.cause?{cause:error.cause}:{})});}
        finally{if(controller){options?.signal?.removeEventListener('abort',forward);if(active===controller)active=null;}}
    }
    return Object.freeze({collect:collect,dispose:function(){disposed=true;active?.abort();}});
}
