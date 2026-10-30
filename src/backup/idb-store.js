function createBackupStore(host) {
    const name = 'AutoBackup2.Backup', version = 1;
    function problem(code, message) { const e=new Error(message);e.code=code;return e; }
    function open() {
        return new Promise((resolve,reject)=>{
            if (!host.indexedDB) return reject(problem('ENGINE_UNSUPPORTED','Backup IndexedDB unavailable'));
            let request;
            try { request=host.indexedDB.open(name,version); } catch(e) { reject(e);return; }
            let blocked=false;
            request.onblocked=()=>{blocked=true;reject(problem('WRITE_CONFLICT','Backup database upgrade blocked'));};
            request.onerror=()=>reject(request.error);
            request.onupgradeneeded=()=>{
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
    async function transaction(stores, mode, signal, action) {
        if(signal?.aborted)throw problem('CANCELLED','Cancelled before database operation');
        const db=await open();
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
    function read(backupId){return transaction(['backups','payloads'],'readonly',null,t=>readIn(t,backupId,t.done));}
    function stage(snapshot,signal){
        return transaction(['backups','payloads','requests'],'readwrite',signal,t=>{
            t.then(t.tx.objectStore('requests').get(snapshot.record.requestId),request=>{
                if(request){
                    if(request.fingerprint!==snapshot.record.requestFingerprint)throw problem('WRITE_CONFLICT','Request already used for different backup content');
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
    function replaceRecord(expected,record,signal){
        return transaction(['backups','payloads'],'readwrite',signal,t=>readIn(t,expected.record.backupId,current=>{
            const stringify=(host.JSON._real_stringify || host.JSON.stringify).bind(host.JSON);
            if(!current || stringify(current.record)!==stringify(expected.record) || stringify(current.payload)!==stringify(expected.payload))
                throw problem('WRITE_CONFLICT','Backup changed before metadata update');
            t.tx.objectStore('backups').put(record);t.done(record);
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
    return Object.freeze({stage:stage,read:read,publish:publish,page:page,replaceRecord:replaceRecord});
}
