function createBackupStore(host) {
    const name = 'AutoBackup2.Backup', version = 1;
    function problem(code, message) { const e=new Error(message);e.code=code;return e; }
    function open(existingOnly=false) {
        return new Promise((resolve,reject)=>{
            if (!host.indexedDB) return reject(problem('ENGINE_UNSUPPORTED','Backup IndexedDB unavailable'));
            let request;
            try { request=host.indexedDB.open(name,version); } catch(e) { reject(e);return; }
            let blocked=false,missing=false;
            request.onblocked=()=>{blocked=true;reject(problem('WRITE_CONFLICT','Backup database upgrade blocked'));};
            request.onerror=()=>missing&&request.error?.name==='AbortError'?resolve(null):reject(request.error);
            request.onupgradeneeded=event=>{
                if(existingOnly){missing=event.oldVersion===0;request.transaction.abort();return;}
                if(blocked){request.transaction.abort();return;}
                const db=request.result;
                const backups=db.createObjectStore('backups',{keyPath:'backupId'});
                backups.createIndex('createdAtId',['createdAt','backupId']);
                db.createObjectStore('payloads',{keyPath:'payloadId'});
                db.createObjectStore('requests',{keyPath:'requestId'});
            };
            request.onsuccess=()=>{
                const db=request.result;
                db.onversionchange=()=>db.close();
                if(blocked){db.close();return;}
                resolve(db);
            };
        });
    }
    async function transaction(stores,mode,signal,action){
        return mode==='readwrite'?withNormalLibraryAccess(host,'shared',signal,null,()=>transactionUnlocked(stores,mode,signal,action)):transactionUnlocked(stores,mode,signal,action);
    }
    async function transactionUnlocked(stores, mode, signal, action, existingOnly=false) {
        if(signal?.aborted)throw problem('CANCELLED','Cancelled before database operation');
        const db=await open(existingOnly);
        if(!db)return null;
        return new Promise((resolve,reject)=>{
            let tx, result, explicitError;
            try { tx=db.transaction(stores,mode); } catch(e) {db.close();reject(e);return;}
            const abort=()=>{explicitError=problem('CANCELLED','Cancelled during database operation');try{tx.abort();}catch(_){};};
            const finish=()=>{signal?.removeEventListener('abort',abort);db.close();};
            tx.oncomplete=()=>{finish();resolve(result);};
            tx.onabort=()=>{finish();reject(explicitError || tx.error || problem('WRITE_FAILED','Backup transaction aborted'));};
            tx.onerror=()=>{}; // transaction abort is the authoritative failure witness
            function fail(e){explicitError=e;try{tx.abort();}catch(_){finish();reject(e);}}
            function then(request, next){request.onsuccess=()=>{try{next(request.result);}catch(e){fail(e);}};}
            signal?.addEventListener('abort',abort,{once:true});
            if(signal?.aborted){abort();return;}
            try {action({tx:tx,then:then,done:value=>{result=value;},fail:fail});}catch(e){fail(e);}
        });
    }
    function readIn(t,backupId,done){
        t.then(t.tx.objectStore('backups').get(backupId),record=>{
            if(!record){done(null);return;}
            t.then(t.tx.objectStore('payloads').get(record.payloadId),payload=>done({record:record,payload:payload}));
        });
    }
    function read(backupId,signal){return transaction(['backups','payloads'],'readonly',signal,t=>readIn(t,backupId,t.done));}
    // Exact imports never call stage/publish, which intentionally create new metadata.
    function importEqual(a,b){
        if(a===b)return true;
        if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
        const x=Object.getOwnPropertyDescriptors(a),y=Object.getOwnPropertyDescriptors(b),keys=Reflect.ownKeys(x);
        return keys.length===Reflect.ownKeys(y).length&&keys.every(k=>typeof k==='string'&&y[k]&&!x[k].get&&!x[k].set&&!y[k].get&&!y[k].set&&importEqual(x[k].value,y[k].value));
    }
    function importLayout(t){
        const tables=['backups','payloads','requests'];
        if(t.tx.db.objectStoreNames.length!==3||tables.some(k=>!t.tx.db.objectStoreNames.contains(k)))throw problem('SCHEMA_UNSUPPORTED','Exact backup import requires the known three-table schema');
        for(const [name,key]of [['backups','backupId'],['payloads','payloadId'],['requests','requestId']]){
            const store=t.tx.objectStore(name);
            if(store.keyPath!==key||store.autoIncrement||store.indexNames.length!==(name==='backups'?1:0))throw problem('SCHEMA_UNSUPPORTED','Unknown backup import storage layout');
            if(name==='backups'){
                if(!store.indexNames.contains('createdAtId'))throw problem('SCHEMA_UNSUPPORTED','Backup chronological index missing');
                const index=store.index('createdAtId');
                if(!importEqual(index.keyPath,['createdAt','backupId'])||index.unique||index.multiEntry)throw problem('SCHEMA_UNSUPPORTED','Unknown backup chronological index');
            }
        }
    }
    function exactIn(t,snapshot,done){
        importLayout(t);
        t.then(t.tx.objectStore('backups').get(snapshot.record.backupId),record=>
            t.then(t.tx.objectStore('payloads').get(snapshot.payload.payloadId),payload=>
                t.then(t.tx.objectStore('requests').get(snapshot.request.requestId),request=>done({record,payload,request}))));
    }
    function readExact(snapshot,signal){return transaction(['backups','payloads','requests'],'readonly',signal,t=>exactIn(t,snapshot,t.done));}
    function importExact(snapshot,signal,check){
        return transaction(['backups','payloads','requests'],'readwrite',signal,t=>exactIn(t,snapshot,current=>{
            check?.();const present=['record','payload','request'].filter(k=>current[k]!==undefined);
            if(present.length){
                if(present.length!==3||!importEqual(current,snapshot))throw problem('IMPORT_CONFLICT','Existing normal record, payload or request differs or is incomplete; nothing overwritten');
                t.done({alreadyStored:true});return;
            }
            t.tx.objectStore('payloads').add(snapshot.payload);
            t.tx.objectStore('backups').add(snapshot.record);
            t.tx.objectStore('requests').add(snapshot.request);
            t.done({alreadyStored:false});
        }));
    }
    function batchKeys(snapshots){
        if(!Array.isArray(snapshots)||!snapshots.length||snapshots.length>4093)throw problem('REQUEST_INVALID','Finite nonempty normal import batch required');
        for(const [part,key]of [['record','backupId'],['payload','payloadId'],['request','requestId']]){
            const ids=new Set();for(const row of snapshots){const id=row?.[part]?.[key];if(typeof id!=='string'||!id||ids.has(id))throw problem('IMPORT_CONFLICT','Duplicate or missing normal batch identity; shared rows require explicit coordination');ids.add(id);}
        }
    }
    function readBatchIn(t,snapshots,check,done){
        const rows=[];function next(){check?.();if(rows.length===snapshots.length){done(rows);return;}exactIn(t,snapshots[rows.length],row=>{rows.push(row);next();});}next();
    }
    function readExactBatch(snapshots,signal){batchKeys(snapshots);return transaction(['backups','payloads','requests'],'readonly',signal,t=>readBatchIn(t,snapshots,null,t.done));}
    function importExactBatch(snapshots,signal,check){
        batchKeys(snapshots);return transaction(['backups','payloads','requests'],'readwrite',signal,t=>readBatchIn(t,snapshots,check,rows=>{
            const added=[],existing=[];
            for(let i=0;i<rows.length;i++){
                const current=rows[i],present=['record','payload','request'].filter(k=>current[k]!==undefined);
                if(present.length){if(present.length!==3||!importEqual(current,snapshots[i]))throw problem('IMPORT_CONFLICT','Normal batch target differs or is incomplete; entire batch retained');existing.push(snapshots[i].record.backupId);}
                else added.push(snapshots[i].record.backupId);
            }
            check?.();const fresh=new Set(added);
            for(const row of snapshots)if(fresh.has(row.record.backupId)){
                t.tx.objectStore('payloads').add(row.payload);t.tx.objectStore('backups').add(row.record);t.tx.objectStore('requests').add(row.request);
            }
            t.done({alreadyStored:added.length===0,addedBackupIds:added,existingBackupIds:existing});
        }));
    }
    function stage(snapshot,signal){
        return transaction(['backups','payloads','requests'],'readwrite',signal,t=>{
            t.then(t.tx.objectStore('requests').get(snapshot.record.requestId),request=>{
                if(request){
                    if(request.fingerprint!==snapshot.record.requestFingerprint)throw problem('WRITE_CONFLICT','Request already used for different backup content');
                    if(Object.hasOwn(request,'deletionReceipt'))throw problem('BACKUP_DELETED','This request belongs to an explicitly deleted backup');
                    readIn(t,request.backupId,existing=>{
                        if(!existing)throw problem('RECOVERY_PENDING','Request points to missing backup');
                        t.done(existing);
                    });
                }else{
                    t.tx.objectStore('payloads').add(snapshot.payload);
                    t.tx.objectStore('backups').add(snapshot.record);
                    t.tx.objectStore('requests').add({requestId:snapshot.record.requestId,fingerprint:snapshot.record.requestFingerprint,backupId:snapshot.record.backupId});
                    t.done(snapshot);
                }
            });
        });
    }
    function publish(expected,signal){
        return transaction(['backups','payloads'],'readwrite',signal,t=>readIn(t,expected.record.backupId,current=>{
            if(!current || current.record.recordSha256!==expected.record.recordSha256 ||
                current.payload?.text!==expected.payload.text || current.payload?.sha256!==expected.payload.sha256 ||
                current.payload?.byteCount!==expected.payload.byteCount || current.payload?.payloadId!==expected.payload.payloadId) {
                throw problem('WRITE_CONFLICT','Backup changed between verification and publication');
            }
            // Compare every immutable field, not merely the hash label stored beside it.
            const immutable=value=>Object.fromEntries(Object.entries(value).filter(([key])=>!['status','verifiedAt','revision'].includes(key)));
            const stringify=(host.JSON._real_stringify || host.JSON.stringify).bind(host.JSON);
            if(stringify(current.payload)!==stringify(expected.payload))throw problem('WRITE_CONFLICT','Backup payload changed');
            if(stringify(immutable(current.record))!==stringify(immutable(expected.record)))throw problem('WRITE_CONFLICT','Backup metadata changed');
            if(current.record.status==='staged'){
                current.record.status=current.record.attachmentState==='absent'?'ready':'pending-attachment';
                current.record.verifiedAt=new Date().toISOString();current.record.revision=1;
                t.tx.objectStore('backups').put(current.record);
            }else if(!['ready','pending-attachment'].includes(current.record.status))throw problem('RECOVERY_PENDING','Backup status cannot be published');
            t.done(current);
        }));
    }
    function replaceRecord(expected,record,signal,check){
        return transaction(['backups','payloads'],'readwrite',signal,t=>readIn(t,expected.record.backupId,current=>{
            const stringify=(host.JSON._real_stringify || host.JSON.stringify).bind(host.JSON);
            if(!current || stringify(current.record)!==stringify(expected.record) || stringify(current.payload)!==stringify(expected.payload))
                throw problem('WRITE_CONFLICT','Backup changed before metadata update');
            check?.();t.tx.objectStore('backups').put(record);t.done(record);
        }));
    }
    function page(query,signal){
        return transaction(['backups'],'readonly',signal||null,t=>{
            const entries=[];
            const range=query.cursor?host.IDBKeyRange.upperBound(query.cursor,true):null;
            const table=t.tx.objectStore('backups'),index=table.index('createdAtId');
            function scan(){
                const request=index.openCursor(range,'prev');
                request.onsuccess=()=>{
                    try{
                        const cursor=request.result;
                        if(!cursor){t.done({entries:entries,nextCursor:null});return;}
                        if(entries.length===query.limit){t.done({entries:entries,nextCursor:entries[entries.length-1].key});return;}
                        entries.push({key:cursor.key,record:cursor.value});cursor.continue();
                    }catch(e){t.fail(e);}
                };
            }
            if(query.strictIndex)t.then(table.count(),total=>t.then(index.count(),indexed=>{
                if(total!==indexed)throw problem('INDEX_INCOMPLETE','Backup records missing from the chronological index');
                scan();
            }));else scan();
        });
    }
    function references(t,payloadId,exclude,done){
        let count=0,uncertain=false;const request=t.tx.objectStore('backups').openCursor();
        request.onsuccess=()=>{try{
            const cursor=request.result;if(!cursor){done(count,uncertain);return;}
            const record=cursor.value;
            if(!record||typeof record.payloadId!=='string')uncertain=true;
            else if(record.backupId!==exclude&&record.payloadId===payloadId)count++;
            cursor.continue();
        }catch(error){t.fail(error);}};
    }
    function remove(expected,receipt,signal){
        return transaction(['backups','payloads','requests'],'readwrite',signal,t=>readIn(t,expected.record.backupId,current=>{
            const stringify=(host.JSON._real_stringify||host.JSON.stringify).bind(host.JSON);
            if(!current||stringify(current.record)!==stringify(expected.record)||stringify(current.payload)!==stringify(expected.payload))throw problem('WRITE_CONFLICT','Backup changed before deletion');
            t.then(t.tx.objectStore('requests').get(receipt.requestId),request=>{
                if(!request||request.backupId!==receipt.backupId||request.fingerprint!==receipt.requestFingerprint||Object.hasOwn(request,'deletionReceipt'))throw problem('WRITE_CONFLICT','Backup request mapping changed');
                references(t,receipt.payloadId,receipt.backupId,(count,uncertain)=>{
                    t.tx.objectStore('backups').delete(receipt.backupId);
                    if(count===0&&!uncertain)t.tx.objectStore('payloads').delete(receipt.payloadId);
                    t.tx.objectStore('requests').put(Object.assign({},request,{deletionReceipt:receipt}));
                    t.done({deleted:true});
                });
            });
        }));
    }
    function inspectRemoval(requestId){
        return transaction(['backups','payloads','requests'],'readonly',null,t=>{
            t.then(t.tx.objectStore('requests').get(requestId),request=>{
                if(!request?.deletionReceipt){t.done({request:request});return;}
                const receipt=request.deletionReceipt;
                t.then(t.tx.objectStore('backups').get(receipt.backupId),record=>t.then(t.tx.objectStore('payloads').get(receipt.payloadId),payload=>
                    references(t,receipt.payloadId,null,(count,uncertain)=>t.done({request:request,record:record,payload:payload,references:count,uncertainReferences:uncertain}))));
            });
        });
    }
    function legacyReceipt(requestId,signal){
        return transactionUnlocked(['backups','payloads','requests'],'readonly',signal,t=>{
            t.then(t.tx.objectStore('requests').get(requestId),request=>{
                if(!request||request.deletionReceipt){t.done({request});return;}
                readIn(t,request.backupId,snapshot=>t.done({request,snapshot}));
            });
        },true);
    }
    return Object.freeze({legacyReceipt,importExact,readExact,importExactBatch,readExactBatch,stage:stage,read:read,publish:publish,page:page,replaceRecord:replaceRecord,remove:remove,inspectRemoval:inspectRemoval});
}
