function createBackupRepository(host, store, attachmentState) {
    const data=createDataTools(host.JSON), byteTools=createByteTools(host), validator=createNativeSaveValidator(host);
    const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
    const digestPattern=/^[0-9a-f]{64}$/;
    function issue(code,message){const e=new Error(message);e.code=code;throw e;}
    function captureTime(value,code){if(typeof value!=='string'||!Number.isFinite(Date.parse(value))||new Date(value).toISOString()!==value)issue(code,'Invalid capture timestamp');}
    function uuid(value){if(typeof value!=='string'||!uuidPattern.test(value))issue('REQUEST_INVALID','Full UUID required');return value;}
    function cancelled(signal){if(signal?.aborted)issue('CANCELLED','Cancelled before publication');}
    function plain(value){return data.parsePlain(data.stringify(data.nativeData(value)),9*1024*1024);}
    function immutable(record){return Object.fromEntries(Object.entries(record).filter(([key])=>!['status','verifiedAt','revision','recordSha256'].includes(key)));}
    const hash=value=>byteTools.sha256(byteTools.bytes(typeof value==='string'?value:data.stringify(value)));
    function fail(e,phase,backupId){
        const code=e.name==='QuotaExceededError'?'QUOTA_EXCEEDED':typeof e.code==='string'?e.code:'BACKUP_STORAGE_FAILED';
        return failure(code,phase,{reason:e.message,backupId:backupId||null});
    }
    function freezeRequest(request){
        const value=plain(request);
        const keys=['requestId','text','profileRef','sourceBackend','sourceSlotRef','captureRevision','capturedAt'];
        if(!value || Object.keys(value).some(k=>!keys.includes(k)))issue('REQUEST_INVALID','Unsupported backup request field');
        uuid(value.requestId);
        if(typeof value.text!=='string')issue('REQUEST_INVALID','Native save text required');
        if(value.profileRef!==null){
            if(!value.profileRef || Object.keys(value.profileRef).some(k=>k!=='profileId'))issue('REQUEST_INVALID','Explicit profile reference or null required');
            uuid(value.profileRef.profileId);
        }
        if(!['current','idb','legacy','import'].includes(value.sourceBackend))issue('REQUEST_INVALID','Explicit source backend required');
        if(typeof value.captureRevision!=='string'||!digestPattern.test(value.captureRevision))issue('REQUEST_INVALID','Source revision SHA-256 required');
        if(['idb','legacy'].includes(value.sourceBackend)){
            const ref=value.sourceSlotRef;
            if(!ref || Object.keys(ref).some(k=>!['backend','kind','id'].includes(k)) || ref.backend!==value.sourceBackend ||
                !['auto','manual'].includes(ref.kind)||typeof ref.id!=='string'||ref.id.length>64)issue('REQUEST_INVALID','Source slot reference required');
            const numeric=/^(0|[1-9][0-9]{0,3})$/.test(ref.id);
            if(ref.backend==='idb' ? !numeric || ref.kind!==(ref.id==='0'?'auto':'manual') :
                ref.kind==='auto'?ref.id!=='auto':!numeric)issue('REQUEST_INVALID','Invalid backend-specific source slot');
        }else if(value.sourceSlotRef!==undefined)issue('REQUEST_INVALID','Unexpected source slot reference');
        if(Object.hasOwn(value,'capturedAt')){captureTime(value.capturedAt,'REQUEST_INVALID');if(value.sourceBackend!=='current')issue('REQUEST_INVALID','Capture timestamp requires an explicit current capture');}
        return value;
    }
    function checkAttachmentRef(ref,backupId,payloadSha256){
        const keys=['format','backupId','normalPayloadSha256','wireSha256','wireChars','attachmentRecordSha256'];
        if(!ref||Object.keys(ref).length!==keys.length||keys.some(k=>!Object.hasOwn(ref,k))||ref.format!=='ab2-normal-timeline-completion-v1'||ref.backupId!==backupId||ref.normalPayloadSha256!==payloadSha256||!['wireSha256','attachmentRecordSha256'].every(k=>typeof ref[k]==='string'&&digestPattern.test(ref[k]))||!Number.isSafeInteger(ref.wireChars)||ref.wireChars<1||ref.wireChars>134217728)issue('SCHEMA_UNSUPPORTED','Invalid immutable attachment completion reference');
    }
    // Private combined-module route. The caller supplies the reference only after full sidecar verification.
    async function completeAttachment(inputSelection,inputRef,options){
        let committed=false,backupId;
        try{
            const signal=options?.signal,selected=plain(inputSelection),ref=plain(inputRef),keys=['backupId','recordSha256','payloadSha256','revision'];
            if(!selected||Object.keys(selected).length!==4||keys.some(k=>!Object.hasOwn(selected,k)))issue('REQUEST_INVALID','Exact normal selection required');
            backupId=uuid(selected.backupId);if(!Number.isSafeInteger(selected.revision)||selected.revision<1||!['recordSha256','payloadSha256'].every(k=>typeof selected[k]==='string'&&digestPattern.test(selected[k])))issue('REQUEST_INVALID','Invalid completion selection');
            checkAttachmentRef(ref,backupId,selected.payloadSha256);cancelled(signal);options?.check?.();
            const current=await validate(await store.read(backupId,signal),signal);options?.check?.();
            if(keys.some(k=>current.record[k]!==selected[k]))issue('SOURCE_CHANGED','Refresh the normal backup selection before completion');
            if(current.record.attachmentState==='stored-verified'){
                if(data.stringify(current.record.attachmentRef)!==data.stringify(ref))issue('ATTACHMENT_IMMUTABLE','Completed attachment reference cannot be replaced');
                return ok({record:current.record,alreadyComplete:true,committed:false,persistentDataWritten:false});
            }
            if(current.record.status!=='pending-attachment'||current.record.attachmentState!=='required-unavailable')issue('REQUEST_INVALID','This normal backup does not require a chain attachment');
            if(selected.revision===Number.MAX_SAFE_INTEGER)issue('WRITE_CONFLICT','Revision counter exhausted');
            const next={...current.record,attachmentState:'stored-verified',attachmentRef:ref,status:'ready',revision:selected.revision+1};
            next.recordSha256=await hash(immutable(next));cancelled(signal);options?.check?.();
            await store.replaceRecord(current,next,signal,options?.check);committed=true;
            // Verify committed facts even if cancellation arrives after the transaction.
            const after=await validate(await store.read(backupId));
            if(data.stringify(after.record)!==data.stringify(next)||after.payload.text!==current.payload.text)issue('WRITE_CONFLICT','Normal completion changed before readback');
            cancelled(signal);options?.check?.();return ok({record:after.record,alreadyComplete:false,committed:true,persistentDataWritten:true});
        }catch(e){return failure(committed?'RECOVERY_PENDING':e.name==='QuotaExceededError'?'QUOTA_EXCEEDED':typeof e.code==='string'?e.code:'BACKUP_STORAGE_FAILED','complete-normal-attachment',{reason:e.message,cause:e.code||e.name,backupId:backupId||null,committed,normalCompletionStateUpdated:committed});}
    }
    async function validate(snapshot,signal){
        cancelled(signal);
        if(!snapshot?.record || !snapshot.payload)issue('RECOVERY_PENDING','Backup record or payload missing');
        const record=plain(snapshot.record), payload=plain(snapshot.payload);
        uuid(record.backupId);uuid(record.payloadId);uuid(record.requestId);
        if(record.schemaVersion!==1 || record.payloadId!==payload.payloadId || record.reason!=='manual' ||
            !['staged','ready','pending-attachment'].includes(record.status)||
            !['absent','required-unavailable','stored-verified'].includes(record.attachmentState)||
            record.status==='ready'&&!['absent','stored-verified'].includes(record.attachmentState)||
            record.status==='pending-attachment'&&record.attachmentState!=='required-unavailable'||
            typeof record.createdAt!=='string'||!Number.isFinite(Date.parse(record.createdAt))||typeof record.pinned!=='boolean')issue('SCHEMA_UNSUPPORTED','Invalid backup schema/state');
        if(record.attachmentState==='stored-verified'){if(record.status!=='ready')issue('SCHEMA_UNSUPPORTED','Completed attachment requires published native body');checkAttachmentRef(record.attachmentRef,record.backupId,record.payloadSha256);}else if(Object.hasOwn(record,'attachmentRef'))issue('SCHEMA_UNSUPPORTED','Unexpected attachment completion reference');
        if(record.status==='staged' ? record.revision!==0 || record.verifiedAt!==undefined :
            !Number.isSafeInteger(record.revision) || record.revision<1 || typeof record.verifiedAt!=='string' || !Number.isFinite(Date.parse(record.verifiedAt)))issue('SCHEMA_UNSUPPORTED','Invalid publication revision');
        if(Object.hasOwn(record,'capturedAt')){captureTime(record.capturedAt,'SCHEMA_UNSUPPORTED');if(record.sourceBackend!=='current')issue('SCHEMA_UNSUPPORTED','Capture timestamp source mismatch');}
        if(await hash(immutable(record))!==record.recordSha256)issue('HASH_MISMATCH','Backup metadata checksum mismatch');
        cancelled(signal);const checked=validator.verify(payload.text);
        if(!checked.ok)issue(checked.code,checked.details.reason);
        const content=byteTools.bytes(payload.text), sha=await byteTools.sha256(content);
        cancelled(signal);if(sha!==payload.sha256 || sha!==record.payloadSha256 || content.length!==payload.byteCount || content.length!==record.payloadBytes ||
            payload.formatVersion!=='dol-native-save-v1' || record.nativeFormatVersion!==payload.formatVersion ||
            record.historyCount!==checked.value.summary.historyCount || record.activeIndex!==checked.value.summary.activeIndex)issue('HASH_MISMATCH','Native save payload or summary mismatch');
        return {record:record,payload:payload,warnings:checked.warnings};
    }
    async function save(request,options){
        const signal=options?.signal;
        let backupId,committed=false;
        try{
            cancelled(signal);
            const input=freezeRequest(request);
            const checked=validator.verify(input.text);
            if(!checked.ok)return checked;
            const bytes=byteTools.bytes(input.text), sha=await byteTools.sha256(bytes);
            const sourceSlotRef=input.sourceSlotRef?{backend:input.sourceSlotRef.backend,kind:input.sourceSlotRef.kind,id:input.sourceSlotRef.id}:null;
            const fingerprint=await hash({requestId:input.requestId,payloadSha256:sha,profileRef:input.profileRef,
                sourceBackend:input.sourceBackend,sourceSlotRef:sourceSlotRef,captureRevision:input.captureRevision,attachmentState:attachmentState,...(Object.hasOwn(input,'capturedAt')?{capturedAt:input.capturedAt}:{})});
            cancelled(signal);
            if(typeof host.crypto?.randomUUID!=='function')issue('ENGINE_UNSUPPORTED','UUID generator unavailable');
            const payloadId=host.crypto.randomUUID(),candidateBackupId=host.crypto.randomUUID();
            const record={backupId:candidateBackupId,schemaVersion:1,requestId:input.requestId,requestFingerprint:fingerprint,
                createdAt:new Date().toISOString(),reason:'manual',profileRef:input.profileRef,
                payloadId:payloadId,nativeFormatVersion:'dol-native-save-v1',payloadSha256:sha,payloadBytes:bytes.length,
                historyCount:checked.value.summary.historyCount,activeIndex:checked.value.summary.activeIndex,
                sourceBackend:input.sourceBackend,pinned:false,captureRevision:input.captureRevision,
                attachmentState:attachmentState,status:'staged',revision:0};
            if(Object.hasOwn(input,'capturedAt'))record.capturedAt=input.capturedAt;
            if(input.sourceSlotRef)record.sourceSlotRef=input.sourceSlotRef;
            record.recordSha256=await hash(immutable(record));
            const snapshot=await store.stage({record:record,payload:{payloadId:payloadId,text:input.text,sha256:sha,byteCount:bytes.length,formatVersion:'dol-native-save-v1'}},signal);
            backupId=snapshot.record.backupId;
            // Read what actually committed, not the objects passed to the transaction.
            const verified=await validate(await store.read(backupId));
            if(verified.record.requestFingerprint!==fingerprint)issue('WRITE_CONFLICT','Request content changed');
            cancelled(signal);
            await store.publish(verified,signal);committed=true;
            const published=await validate(await store.read(backupId));
            if(!['ready','pending-attachment'].includes(published.record.status))issue('RECOVERY_PENDING','Publication not confirmed');
            const warnings=published.warnings.slice();
            if(published.record.status==='pending-attachment')warnings.push({code:'ATTACHMENT_INCOMPLETE',reason:'Native save preserved; timeline attachment not available'});
            if(published.record.attachmentState==='stored-verified')warnings.push({code:'ATTACHMENT_READ_REQUIRED',reason:'Native body verified; completion reference requires separate sidecar verification'});
            if(signal?.aborted)warnings.push({code:'CANCEL_AFTER_COMMIT',reason:'Publication already committed and verified'});
            return ok(published.record,warnings);
        }catch(e){
            if(committed)return failure('RECOVERY_PENDING','save-implicit',{backupId:backupId,committed:true,cause:e.code||e.name,reason:e.message});
            return fail(e,'save-implicit',backupId);
        }
    }
    async function read(backupId,options){
        try{
            const signal=options?.signal;cancelled(signal);uuid(backupId);
            const stored=await store.read(backupId,signal);cancelled(signal);
            const verified=await validate(stored,signal);cancelled(signal);
            if(verified.record.backupId!==backupId)issue('HASH_MISMATCH','Backup identity mismatch');
            if(verified.record.status==='staged')issue('RECOVERY_PENDING','Staged backup not published; retry original request explicitly');
            const warnings=verified.warnings.slice();if(verified.record.attachmentState==='stored-verified')warnings.push({code:'ATTACHMENT_READ_REQUIRED',reason:'Completion reference recorded; verify the frozen sidecar before claiming a complete pair'});
            return ok({record:verified.record,text:verified.payload.text},warnings);
        }catch(e){return fail(e,'read-implicit',backupId);}
    }
    async function list(query,options){
        try{
            const input=plain(query);
            if(!input || Object.keys(input).some(k=>!['limit','cursor'].includes(k)) || !Number.isInteger(input.limit)||input.limit<1||input.limit>100)issue('REQUEST_INVALID','Explicit page limit must be 1..100');
            if(input.cursor!==undefined&&input.cursor!==null && (!Array.isArray(input.cursor)||input.cursor.length!==2||typeof input.cursor[0]!=='string'||!uuidPattern.test(input.cursor[1])))issue('REQUEST_INVALID','Invalid backup cursor');
            cancelled(options?.signal);const page=await store.page(Object.assign({},input,{strictIndex:options?.strictIndex===true}),options?.signal);cancelled(options?.signal);
            const entries=[];
            for(const entry of page.entries){
                const record=plain(entry.record);
                const intact=await hash(immutable(record))===record.recordSha256;
                entries.push(intact?{backupId:record.backupId,createdAt:record.createdAt,status:record.status,
                    recordSha256:record.recordSha256,payloadSha256:record.payloadSha256,
                    profileRef:record.profileRef,historyCount:record.historyCount,payloadBytes:record.payloadBytes,
                    reason:record.reason,pinned:record.pinned,revision:record.revision,sourceBackend:record.sourceBackend,
                    attachmentState:record.attachmentState,verification:'read-required'}:
                    {backupId:record.backupId,status:'invalid',verification:'metadata-check-failed'});
            }
            return ok({entries:entries,nextCursor:page.nextCursor});
        }catch(e){return fail(e,'list-implicit');}
    }
    async function query(request,options){
        const signal=options?.signal;
        try{
            cancelled(signal);
            const input=plain(request);
            if(!input||Object.keys(input).some(key=>!['limit','cursor','profileText','reason'].includes(key))||
                !Number.isInteger(input.limit)||input.limit<1||input.limit>100||typeof input.profileText!=='string'||
                !/^[0-9a-f-]{0,36}$/i.test(input.profileText)||!['manual',null].includes(input.reason))issue('REQUEST_INVALID','Explicit limit, profile ID substring and reason required');
            const filters={profileText:input.profileText.toLowerCase(),reason:input.reason},filterSha256=await hash(filters);
            let after=null;
            if(input.cursor!==undefined&&input.cursor!==null){
                const cursor=input.cursor;
                if(!cursor||Array.isArray(cursor)||Object.keys(cursor).some(key=>!['after','filterSha256'].includes(key))||
                    !Array.isArray(cursor.after)||cursor.after.length!==2||typeof cursor.after[0]!=='string'||!uuidPattern.test(cursor.after[1])||
                    typeof cursor.filterSha256!=='string'||!digestPattern.test(cursor.filterSha256))issue('REQUEST_INVALID','Invalid query cursor');
                if(cursor.filterSha256!==filterSha256)issue('QUERY_CHANGED','Restart the query after changing filters');
                after=cursor.after;
            }
            const entries=[];let scannedCount=0,next=null;
            while(scannedCount<500){
                cancelled(signal);
                const page=await store.page({limit:Math.min(100,500-scannedCount),cursor:after,strictIndex:true},signal);
                cancelled(signal);
                for(let n=0;n<page.entries.length;n++){
                    const item=page.entries[n],record=plain(item.record);scannedCount++;
                    if(await hash(immutable(record))!==record.recordSha256)issue('HASH_MISMATCH','Query encountered corrupt backup metadata: '+record.backupId);
                    if(!uuidPattern.test(record.backupId)||record.schemaVersion!==1||record.reason!=='manual'||typeof record.createdAt!=='string'||!Number.isFinite(Date.parse(record.createdAt))||
                        record.profileRef!==null&&(!record.profileRef||!uuidPattern.test(record.profileRef.profileId)))issue('QUERY_UNSUPPORTED_RECORD','Query encountered unsupported backup metadata');
                    cancelled(signal);after=item.key;
                    if((!filters.profileText||(record.profileRef?.profileId||'').includes(filters.profileText))&&(!filters.reason||record.reason===filters.reason)){
                        entries.push({backupId:record.backupId,createdAt:record.createdAt,status:record.status,profileRef:record.profileRef,
                            recordSha256:record.recordSha256,payloadSha256:record.payloadSha256,
                            historyCount:record.historyCount,payloadBytes:record.payloadBytes,reason:record.reason,pinned:record.pinned,
                            revision:record.revision,sourceBackend:record.sourceBackend,attachmentState:record.attachmentState,verification:'read-required'});
                    }
                    if(entries.length===input.limit){
                        next=n+1<page.entries.length||page.nextCursor?{after:after,filterSha256:filterSha256}:null;
                        return ok({entries:entries,nextCursor:next,scannedCount:scannedCount,filters:filters,exhausted:next===null});
                    }
                }
                if(!page.nextCursor)return ok({entries:entries,nextCursor:null,scannedCount:scannedCount,filters:filters,exhausted:true});
                after=page.nextCursor;
            }
            next={after:after,filterSha256:filterSha256};
            return ok({entries:entries,nextCursor:next,scannedCount:scannedCount,filters:filters,exhausted:false});
        }catch(e){return fail(e,'query-implicit');}
    }
    async function pin(request,options){
        const signal=options?.signal;let backupId,committed=false;
        try{
            const input=plain(request);
            if(!input||Object.keys(input).some(key=>!['backupId','expectedRevision','pinned'].includes(key))||typeof input.pinned!=='boolean'||
                !Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<1)issue('REQUEST_INVALID','Explicit backupId, revision and pinned boolean required');
            backupId=uuid(input.backupId);cancelled(signal);
            const verified=await validate(await store.read(backupId));
            if(verified.record.backupId!==backupId)issue('HASH_MISMATCH','Backup identity mismatch');
            if(verified.record.status==='staged')issue('RECOVERY_PENDING','Unpublished backup cannot be pinned');
            if(verified.record.revision!==input.expectedRevision)issue('WRITE_CONFLICT','Refresh backup details before changing pinned state');
            cancelled(signal);
            if(verified.record.pinned===input.pinned)return ok(verified.record,verified.warnings);
            if(input.expectedRevision===Number.MAX_SAFE_INTEGER)issue('WRITE_CONFLICT','Revision counter exhausted');
            const next=Object.assign({},verified.record,{pinned:input.pinned,revision:input.expectedRevision+1});
            next.recordSha256=await hash(immutable(next));cancelled(signal);
            await store.replaceRecord(verified,next,signal);committed=true;
            const after=await validate(await store.read(backupId));
            if(data.stringify(after.record)!==data.stringify(next))issue('WRITE_CONFLICT','Backup changed after pinned update');
            const warnings=after.warnings.slice();
            if(signal?.aborted)warnings.push({code:'CANCEL_AFTER_COMMIT',reason:'Pinned update already committed and verified'});
            return ok(after.record,warnings);
        }catch(e){
            if(committed)return failure('RECOVERY_PENDING','pin-implicit',{backupId:backupId,committed:true,cause:e.code||e.name,reason:e.message});
            return fail(e,'pin-implicit',backupId);
        }
    }
    async function verifyRemoval(raw,input){
        if(!raw?.request?.deletionReceipt)issue('BACKUP_NOT_FOUND','No verified deletion receipt for this request');
        const receipt=plain(raw.request.deletionReceipt),keys=['schemaVersion','backupId','requestId','expectedRevision','recordSha256','payloadId','payloadSha256','requestFingerprint','deletedAt','receiptSha256'];
        if(!receipt||Object.keys(receipt).length!==keys.length||Object.keys(receipt).some(key=>!keys.includes(key))||receipt.schemaVersion!==1||
                receipt.backupId!==input.backupId||receipt.requestId!==input.requestId||receipt.expectedRevision!==input.expectedRevision||receipt.recordSha256!==input.expectedRecordSha256||
                typeof receipt.payloadId!=='string'||!uuidPattern.test(receipt.payloadId)||!['recordSha256','payloadSha256','requestFingerprint','receiptSha256'].every(key=>typeof receipt[key]==='string'&&digestPattern.test(receipt[key]))||
                typeof receipt.deletedAt!=='string'||!Number.isFinite(Date.parse(receipt.deletedAt)))issue('SCHEMA_UNSUPPORTED','Invalid deletion receipt');
        const {receiptSha256,...body}=receipt;
        if(await hash(body)!==receiptSha256)issue('HASH_MISMATCH','Deletion receipt checksum mismatch');
        if(raw.request.fingerprint!==receipt.requestFingerprint||raw.request.backupId!==receipt.backupId||raw.record!==undefined&&raw.record!==null)issue('WRITE_CONFLICT','Deletion publication not confirmed');
        if(!Number.isSafeInteger(raw.references)||raw.references<0||typeof raw.uncertainReferences!=='boolean')issue('SCHEMA_UNSUPPORTED','Deletion reference check missing');
        const retained=raw.payload!==undefined&&raw.payload!==null;
        if(retained){
            if(!raw.references&&!raw.uncertainReferences)issue('RECOVERY_PENDING','Unreferenced payload was not removed');
            const payload=plain(raw.payload);
            if(payload.payloadId!==receipt.payloadId||payload.sha256!==receipt.payloadSha256||typeof payload.text!=='string'||await hash(payload.text)!==receipt.payloadSha256)issue('HASH_MISMATCH','Retained shared payload changed');
        }else if(raw.references||raw.uncertainReferences)issue('RECOVERY_PENDING','Referenced payload missing after deletion');
        return {backupId:input.backupId,deleted:true,payloadRemoved:!retained,sharedOrUncertainPayloadRetained:retained,receipt:receipt};
    }
    function freezeRemoval(request){
        const input=plain(request);
        if(!input||Object.keys(input).length!==4||Object.keys(input).some(key=>!['backupId','expectedRevision','requestId','expectedRecordSha256'].includes(key))||!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<1||typeof input.expectedRecordSha256!=='string'||!digestPattern.test(input.expectedRecordSha256))issue('REQUEST_INVALID','Explicit backup ID, source request ID, revision and record SHA-256 required');
        uuid(input.backupId);uuid(input.requestId);return input;
    }
    async function removalSource(input,signal){
        cancelled(signal);const snapshot=await store.read(input.backupId);cancelled(signal);
        if(!snapshot)return {alreadyDeleted:true,value:await verifyRemoval(await store.inspectRemoval(input.requestId),input)};
        const verified=await validate(snapshot),record=verified.record;
        if(record.backupId!==input.backupId||record.requestId!==input.requestId||record.revision!==input.expectedRevision||record.recordSha256!==input.expectedRecordSha256)issue('WRITE_CONFLICT','Refresh details before deleting this backup');
        if(record.status==='staged')issue('RECOVERY_PENDING','Unpublished backup cannot be deleted here');
        if(record.pinned)issue('BACKUP_PINNED','Unpin this backup explicitly before deleting it');
        const known=['backupId','schemaVersion','requestId','requestFingerprint','createdAt','reason','profileRef','payloadId','nativeFormatVersion','payloadSha256','payloadBytes','historyCount','activeIndex','sourceBackend','pinned','captureRevision','attachmentState','status','verifiedAt','revision','recordSha256','sourceSlotRef','capturedAt'];
        if(Object.keys(record).some(key=>!known.includes(key)))issue('DELETE_UNSUPPORTED','Backup has protection or attachment fields not supported by this delete path');
        return {alreadyDeleted:false,verified:verified};
    }
    async function remove(request,options){
        const signal=options?.signal;let backupId,committed=false;
        try{
            const input=freezeRemoval(request);backupId=input.backupId;
            const source=await removalSource(input,signal);
            if(source.alreadyDeleted)return ok(Object.assign({alreadyDeleted:true},source.value));
            const verified=source.verified,record=verified.record;
            const receipt={schemaVersion:1,backupId:backupId,requestId:record.requestId,expectedRevision:record.revision,recordSha256:record.recordSha256,
                payloadId:record.payloadId,payloadSha256:record.payloadSha256,requestFingerprint:record.requestFingerprint,deletedAt:new Date().toISOString()};
            receipt.receiptSha256=await hash(receipt);cancelled(signal);
            await store.remove(verified,receipt,signal);committed=true;
            const result=await verifyRemoval(await store.inspectRemoval(input.requestId),input);
            const warnings=[];
            if(result.sharedOrUncertainPayloadRetained)warnings.push({code:'PAYLOAD_RETAINED',reason:'Other or uncertain references prevent payload cleanup'});
            if(signal?.aborted)warnings.push({code:'CANCEL_AFTER_COMMIT',reason:'Deletion already committed and verified'});
            return ok(Object.assign({alreadyDeleted:false},result),warnings);
        }catch(error){
            if(committed)return failure('RECOVERY_PENDING','delete-implicit',{backupId:backupId,committed:true,cause:error.code||error.name,reason:error.message});
            return fail(error,'delete-implicit',backupId);
        }
    }
    async function removeBatch(request,options){
        const signal=options?.signal;let summary;
        try{
            const input=plain(request);
            if(!input||Object.keys(input).length!==1||!Array.isArray(input.items)||input.items.length<1||input.items.length>100)issue('REQUEST_INVALID','Explicit batch of 1 to 100 deletion intents required');
            const items=input.items.map(freezeRemoval),ids=new Set(),requests=new Set();
            for(const item of items){if(ids.has(item.backupId)||requests.has(item.requestId))issue('REQUEST_INVALID','Duplicate backup or save request in deletion batch');ids.add(item.backupId);requests.add(item.requestId);}
            summary={total:items.length,verifiedDeleted:0,failed:0,committedUnverified:0,unattempted:items.length,
                outcomes:items.map(item=>({backupId:item.backupId,status:'unattempted',result:null}))};
            for(let i=0;i<items.length;i++){
                try{await removalSource(items[i],signal);cancelled(signal);}
                catch(error){return failure(error.code==='CANCELLED'?'CANCELLED':'BATCH_DELETE_REJECTED','delete-implicit-batch',{stage:'preflight',index:i,cause:error.code||error.name,reason:error.message,summary:summary});}
            }
            for(let i=0;i<items.length;i++){
                if(signal?.aborted)return failure('CANCELLED','delete-implicit-batch',{stage:'execute',summary:summary});
                const result=await remove(items[i],{signal:signal}),row=summary.outcomes[i];row.result=result;summary.unattempted--;
                if(result.ok){row.status='deleted';summary.verifiedDeleted++;}
                else{
                    row.status=result.details?.committed?'committed-unverified':'failed';
                    if(result.details?.committed)summary.committedUnverified++;else summary.failed++;
                    return failure('BATCH_DELETE_INCOMPLETE','delete-implicit-batch',{stage:'execute',index:i,cause:result.code,summary:summary});
                }
            }
            return ok(summary,signal?.aborted?[{code:'CANCEL_AFTER_COMMIT',reason:'All batch entries already deleted and verified'}]:[]);
        }catch(error){return failure(typeof error.code==='string'?error.code:'BACKUP_STORAGE_FAILED','delete-implicit-batch',{reason:error.message,summary:summary});}
    }
    async function inspectLegacyRequest(requestId,options){
        try{
            uuid(requestId);cancelled(options?.signal);
            const {request,snapshot}=await store.legacyReceipt(requestId,options?.signal)||{};
            cancelled(options?.signal);
            if(!request)return ok(null);
            if(request.deletionReceipt||request.requestId!==requestId)issue('WRITE_CONFLICT','Migration request removed or changed');
            const {record}=await validate(snapshot,options?.signal);
            if(record.requestId!==requestId||record.backupId!==request.backupId||record.requestFingerprint!==request.fingerprint||
                record.sourceBackend!=='import')issue('WRITE_CONFLICT','Migration request differs from stored backup');
            return ok(record);
        }catch(e){return fail(e,'inspect-legacy-request');}
    }
    return Object.freeze({inspectLegacyRequest,completeAttachment:completeAttachment,save:save,read:read,list:list,query:query,pin:pin,remove:remove,removeBatch:removeBatch});
}
