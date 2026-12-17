// Source contract: AutoBackup 1.0.0. Never invokes the old mod's storage or pruning code.
function createLegacyBackupReader(host,isDisposed) {
    const data=createDataTools(host.JSON),bytes=createByteTools(host),
        issue=(code,reason)=>Object.assign(new Error(reason),{code});
    function limits(input) {
        const q=data.parsePlain(data.stringify(data.nativeData(input)),4096),allowed=['backend','after','limit','maxBytes','maxDocumentBytes','maxMs'];
        if(!q||Object.keys(q).some(k=>!allowed.includes(k))||!['idb','localStorage'].includes(q.backend))
            throw issue('REQUEST_INVALID','Explicit legacy backend required');
        const v={after:null,limit:10,maxDocumentBytes:16*1024*1024,maxBytes:16*1024*1024,maxMs:120000,...q};
        if(v.after!==null&&(!Number.isSafeInteger(v.after)||v.after<1)||
            !Number.isSafeInteger(v.limit)||v.limit<1||v.limit>100||
            !Number.isSafeInteger(v.maxBytes)||v.maxBytes<1||v.maxBytes>64*1024*1024||
            !Number.isSafeInteger(v.maxDocumentBytes)||v.maxDocumentBytes<1||v.maxDocumentBytes>64*1024*1024||
            !Number.isSafeInteger(v.maxMs)||v.maxMs<1||v.maxMs>600000)
            throw issue('REQUEST_INVALID','Finite legacy page, encoded bytes and time budgets required');
        return v;
    }
    async function read(input,options,exact) {
        let q,used=0;
        const started=Date.now(),environment=data.stringify([host.Config?.saves?.id,host.StartConfig?.version,host.engineVersion]);
        function check() {
            if(isDisposed())throw issue('MODULE_DISPOSED','Legacy reader disposed');
            if(options?.signal?.aborted)throw issue('CANCELLED','Legacy read cancelled');
            if(Date.now()-started>=q.maxMs)throw issue('LEGACY_READ_BUDGET_EXCEEDED','Legacy read timed out');
            if(data.stringify([host.Config?.saves?.id,host.StartConfig?.version,host.engineVersion])!==environment)
                throw issue('SOURCE_CHANGED','Legacy inspection environment changed');
            if(!host.Engine?.isIdle?.())throw issue('OPERATION_BUSY','Game has priority');
            const p=host.rewindReadPriority;
            if(p!=null&&(!p.ok||p.value?.version!==1||typeof p.value.realtimeBusy!=='boolean'))
                throw issue('PRIORITY_UNAVAILABLE','Known realtime priority required');
            if(p?.value.realtimeBusy)throw issue('OPERATION_BUSY','Realtime recording has priority');
        }
        function append(rows,id,value){
            try{rows.push(classify(id,value));return true;}
            catch(e){
                if(e.code!=='LEGACY_READ_BUDGET_EXCEEDED')throw e;
                if(rows.length)return false;
                throw Object.assign(e,{recordId:id});
            }
        }
        function classify(key,value) {
            if(!Number.isSafeInteger(key)||key<1)throw issue('LEGACY_RECORD_INVALID','Legacy primary key is not a positive timestamp');
            const bad=reason=>{
                const result={id:key,status:'invalid',code:'LEGACY_RECORD_INVALID',reason,nativeBodyVerified:false},size=bytes.bytes(data.stringify(result)).length;
                if(size>q.maxBytes-used)throw issue('LEGACY_READ_BUDGET_EXCEEDED','Legacy page diagnostics exceed byte budget');
                used+=size;return result;
            };
            const keys=['id','ts','days','passage','saveName','size','app','mode','text'],d=Object.getOwnPropertyDescriptors(value||{});
            if(Reflect.ownKeys(d).length!==keys.length||keys.some(k=>!d[k]||!Object.hasOwn(d[k],'value')))
                return bad('Unknown legacy record fields');
            const r=Object.fromEntries(keys.map(k=>[k,d[k].value]));
            if(r.id!==key||!Number.isSafeInteger(r.ts)||r.ts<1||r.app!=='1.0.0'||r.mode!=='implicit'||
                r.days!==null&&!Number.isSafeInteger(r.days)||typeof r.passage!=='string'||r.passage.length>4096||
                typeof r.saveName!=='string'||r.saveName.length>4096||typeof r.text!=='string'||!r.text.length||
                r.size!==r.text.length)return bad('Unknown legacy record values');
            if(r.text.length>q.maxBytes-used)throw issue('LEGACY_READ_BUDGET_EXCEEDED','Legacy page text exceeds byte budget');
            const encoded=bytes.bytes(data.stringify(r)).length;
            if(encoded>q.maxBytes-used)throw issue('LEGACY_READ_BUDGET_EXCEEDED','Legacy page encoded bytes exceeded');
            used+=encoded;
            return {id:key,status:'observed',record:r,nativeBodyVerified:false};
        }
        function database() { return new Promise((resolve,reject)=>{
            let request,db,tx,settled=false,missing=false,problem,rows=[],hasMore=false;
            const finish=(error,value)=>{
                if(settled)return;settled=true;host.clearTimeout(timer);options?.signal?.removeEventListener('abort',cancel);
                if(error&&tx)try{tx.abort();}catch(_){}db?.close();error?reject(error):resolve(value);
            };
            const cancel=()=>finish(issue('CANCELLED','Legacy read cancelled'));
            const timer=host.setTimeout(()=>finish(issue('LEGACY_READ_BUDGET_EXCEEDED','Legacy database timed out')),Math.max(1,q.maxMs-(Date.now()-started)));
            options?.signal?.addEventListener('abort',cancel,{once:true});
            try {
                check();if(!host.indexedDB?.open)throw issue('ENGINE_UNSUPPORTED','Legacy IndexedDB unavailable');
                request=host.indexedDB.open('DoLAutoBackup');
                request.onupgradeneeded=event=>{missing=event.oldVersion===0;request.transaction.abort();};
                request.onerror=()=>{
                    if(missing&&request.error?.name==='AbortError'){try{check();finish(null,{rows:[],hasMore:false,sourcePresent:false});}catch(e){finish(e);}}
                    else finish(problem||request.error||issue('LEGACY_READ_FAILED','Legacy open failed'));
                };
                request.onblocked=()=>finish(issue('LEGACY_READ_BLOCKED','Legacy database blocked'));
                request.onsuccess=()=>{
                    db=request.result;if(settled){db.close();return;}db.onversionchange=()=>db.close();
                    try{
                        check();if(db.version!==1||db.objectStoreNames.length!==1||!db.objectStoreNames.contains('backups'))
                            throw issue('SCHEMA_UNSUPPORTED','Unknown legacy database layout');
                        tx=db.transaction(['backups'],'readonly');const store=tx.objectStore('backups');
                        if(store.keyPath!=='id'||store.autoIncrement||store.indexNames.length)
                            throw issue('SCHEMA_UNSUPPORTED','Unknown legacy backup store');
                        tx.oncomplete=()=>finish(null,{rows,hasMore,sourcePresent:true});
                        tx.onabort=()=>finish(problem||tx.error||issue('LEGACY_READ_FAILED','Legacy transaction aborted'));tx.onerror=()=>{};
                        const range=exact?host.IDBKeyRange.only(exact):q.after===null?undefined:host.IDBKeyRange.lowerBound(q.after,true),cursor=store.openCursor(range);
                        cursor.onerror=()=>{problem=cursor.error||issue('LEGACY_READ_FAILED','Legacy cursor failed');finish(problem);};
                        cursor.onsuccess=()=>{
                            try{check();const c=cursor.result;if(!c)return;if(rows.length===q.limit){hasMore=true;return;}
                                if(append(rows,c.primaryKey,c.value))c.continue();else hasMore=true;
                            }catch(e){problem=e;finish(e);}
                        };
                    }catch(e){finish(e);}
                };
            }catch(e){finish(e);}
        });}
        function local() {
            if(typeof host.localStorage?.getItem!=='function')throw issue('ENGINE_UNSUPPORTED','Legacy localStorage unavailable');
            const raw=host.localStorage.getItem('dolAutoBackup.backups.v1');check();
            if(raw===null)return {rows:[],hasMore:false,sourcePresent:false};
            if(typeof raw!=='string'||raw.length>q.maxDocumentBytes||bytes.bytes(raw).length>q.maxDocumentBytes)
                throw issue('LEGACY_READ_BUDGET_EXCEEDED','Whole legacy localStorage document exceeds byte budget');
            // Raw parser never revives code; .save text is opaque data, including literal markers.
            const all=data.parse(raw);
            if(!Array.isArray(all))throw issue('LEGACY_RECORD_INVALID','Legacy localStorage is not an array');
            const ids=new Set(),ordered=all.map(row=>{
                check();
                const id=Object.getOwnPropertyDescriptor(row||{},'id')?.value;
                if(!Number.isSafeInteger(id)||id<1||ids.has(id))throw issue('LEGACY_RECORD_INVALID','Unknown or duplicate legacy localStorage identity');
                ids.add(id);return {id,row};
            }).sort((a,b)=>a.id-b.id).filter(row=>exact?row.id===exact:q.after===null||row.id>q.after);
            const rows=[];
            for(const {id,row} of ordered.slice(0,q.limit)){check();if(!append(rows,id,row))break;}
            return {rows,hasMore:ordered.length>rows.length,sourcePresent:true};
        }
        try {
            q=limits(input);check();const result=q.backend==='idb'?await database():local();check();
            for(const row of result.rows)if(row.status==='observed'){
                row.recordSha256=await bytes.sha256(bytes.bytes(data.stringify(row.record)));check();
                row.nativeSha256=await bytes.sha256(bytes.bytes(row.record.text));check();
            }
            return ok({format:'ab1-readonly-page-v1',sourceVersion:'1.0.0',backend:q.backend,sourcePresent:result.sourcePresent,
                entries:result.rows,hasMore:result.hasMore,after:result.rows.at(-1)?.id??q.after,pageEncodedBytes:used,
                byteAccounting:'raw-observed-records-and-invalid-diagnostics-before-digest-envelope',
                sourceNamespace:null,nativeBodiesVerified:false,sourceDeleted:false,persistentDataWritten:false,stateApplied:false,
                consistency:'one-backend-page-observation',migrationCompleted:false});
        }catch(error){return failure(typeof error.code==='string'?error.code:'LEGACY_READ_FAILED','read-legacy-backups',
            {reason:error.message,recordId:error.recordId??null,causeName:error.name||null,backend:q?.backend||null,persistentDataWritten:false,stateApplied:false,migrationCompleted:false});}
    }
    async function reread(input,options){
        try{
            const {id,recordSha256,nativeSha256,...query}=data.parsePlain(data.stringify(data.nativeData(input)),4096);
            if(!Number.isSafeInteger(id)||id<1||[recordSha256,nativeSha256].some(v=>typeof v!=='string'||!/^[a-f0-9]{64}$/.test(v))||
                Object.hasOwn(query,'after')||Object.hasOwn(query,'limit'))throw issue('REQUEST_INVALID','Exact legacy identity required');
            const result=await read({...query,limit:1},options,id);
            if(!result.ok)return result;
            const row=result.value.entries[0];
            if(row?.id!==id||row.status!=='observed'||row.recordSha256!==recordSha256||row.nativeSha256!==nativeSha256)
                throw issue('SOURCE_CHANGED','Legacy record changed or disappeared; refresh the observation');
            return ok({backend:query.backend,entry:row,nativeBodiesVerified:false,migrationCompleted:false});
        }catch(e){return failure(e.code||'REQUEST_INVALID','reread-legacy-backup',{reason:e.message,persistentDataWritten:false});}
    }
    async function inspectBody(input,options,accept){
        const observed=await reread(input,options);
        if(!observed.ok)return observed;
        const {backend,entry}=observed.value;
        const facts={backend,id:entry.id,recordSha256:entry.recordSha256,nativeSha256:entry.nativeSha256,
            observed:true,parsed:false,admissible:false,sourceVersion:null,migrationCompleted:false};
        const checked=createNativeSaveValidator(host).verify(entry.record.text);
        if(!checked.ok)return ok({...facts,problem:{code:checked.code,phase:checked.phase,details:checked.details}});
        const envelope=checked.value.normalizedNativeEnvelope||checked.value.nativeEnvelope;
        const version=envelope.state.loadedVersion;
        facts.parsed=true;
        facts.sourceVersion=typeof version==='string'?version:null;
        if(version!==dolTarget.gameVersion||host.StartConfig?.version!==version||!host.Config?.saves?.id||!host.Story?.domId)
            return ok({...facts,problem:{code:'ENVIRONMENT_MISMATCH',reason:'Missing or unsupported game identity or version'}});
        if(accept)return accept(facts,entry.record.text);
        return ok({...facts,admissible:true,problem:null,summary:checked.value.summary},checked.warnings);
    }
    async function migrate(input,confirmed,services,options,preview=false){
        if(confirmed!==true)return failure('CONFIRMATION_REQUIRED','migrate-legacy-backup');
        try{
            const result=await inspectBody(input,options,async(facts,text)=>{
                const digest=await bytes.sha256(bytes.bytes('ab1-migration-v1:'+facts.backend+':'+facts.id));
                const requestId=[digest.slice(0,8),digest.slice(8,12),'8'+digest.slice(13,16),'a'+digest.slice(17,20),digest.slice(20,32)].join('-');
                if(isDisposed()||options?.signal?.aborted)return failure('CANCELLED','migrate-legacy-backup');
                async function receipt(){
                    const found=await services.inspectLegacyRequest(requestId,options);
                    if(!found.ok)return found;
                    const record=found.value;
                    if(record&&(record.captureRevision!==facts.recordSha256||record.payloadSha256!==facts.nativeSha256))
                        return failure('WRITE_CONFLICT','migrate-legacy-backup',{reason:'Legacy revision differs from existing migration'});
                    const published=!!record&&record.status!=='staged';
                    return ok({...facts,admissible:true,requestId,backupId:record?.backupId??null,
                        status:record?.status??'not-written',sourceDeleted:false,nativeBodyMigrated:published,
                        targetRecordSha256:record?.recordSha256??null});
                }
                const before=await receipt();
                if(!before.ok||preview||before.value.nativeBodyMigrated)return before;
                if(isDisposed()||options?.signal?.aborted)return failure('CANCELLED','migrate-legacy-backup');
                const saved=await services.save({requestId,text,profileRef:null,sourceBackend:'import',
                    captureRevision:facts.recordSha256},options);
                if(!saved.ok)return saved;
                const after=await receipt();
                if(!after.ok||!after.value.nativeBodyMigrated||after.value.backupId!==saved.value.backupId)
                    return failure('RECOVERY_PENDING','migrate-legacy-backup',{requestId,backupId:saved.value.backupId,committed:true,cause:after.code});
                return ok(after.value,saved.warnings);
            });
            if(result.ok&&!result.value.admissible)return failure('LEGACY_BODY_REJECTED','migrate-legacy-backup',result.value);
            return result;
        }catch(e){return failure(e.code||'LEGACY_MIGRATION_FAILED','migrate-legacy-backup',{reason:e.message});}
    }
    return Object.freeze({migrate,inspectBody:(input,options)=>inspectBody(input,options),page:(input,options)=>read(input,options),reread});
}
