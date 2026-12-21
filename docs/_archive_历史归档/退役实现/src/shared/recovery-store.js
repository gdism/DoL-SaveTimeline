function createRecoveryStore(host,moduleName){
    const names={backup:'AutoBackup2.BackupRecovery',rewind:'AutoBackup2.RewindRecovery'},name=names[moduleName];
    if(!name)throw Error('Unknown recovery owner module');
    function error(code,message){return Object.assign(new Error(message),{code:code});}
    function open(){return new Promise((resolve,reject)=>{
        if(!host.indexedDB){reject(error('ENGINE_UNSUPPORTED','Recovery IndexedDB unavailable'));return;}
        const request=host.indexedDB.open(name,1);let blocked=false;
        request.onupgradeneeded=()=>{request.result.createObjectStore('copies',{keyPath:'operationId'});request.result.createObjectStore('jobs',{keyPath:'operationId'});};
        request.onerror=()=>reject(request.error);request.onblocked=()=>{blocked=true;reject(error('WRITE_CONFLICT','Recovery database upgrade blocked'));};
        request.onsuccess=()=>{const db=request.result;db.onversionchange=()=>db.close();if(blocked){db.close();return;}
            if(!['copies','jobs'].every(table=>db.objectStoreNames.contains(table))){db.close();reject(error('SCHEMA_UNSUPPORTED','Recovery tables unavailable'));return;}resolve(db);};
    });}
    async function transaction(mode,signal,action){
        if(signal?.aborted)throw error('CANCELLED','Recovery operation cancelled before transaction');
        const db=await open();return new Promise((resolve,reject)=>{
            let tx,value,explicit;
            try{tx=db.transaction(['copies','jobs'],mode);}catch(e){db.close();reject(e);return;}
            const abort=()=>{explicit=error('CANCELLED','Recovery transaction cancelled');try{tx.abort();}catch(_){}};
            const finish=()=>{signal?.removeEventListener('abort',abort);db.close();};
            tx.oncomplete=()=>{finish();resolve(value);};tx.onabort=()=>{finish();reject(explicit||tx.error||error('WRITE_FAILED','Recovery transaction aborted'));};tx.onerror=()=>{};
            function fail(e){explicit=e;try{tx.abort();}catch(_){finish();reject(e);}}
            function then(request,next){request.onsuccess=()=>{try{next(request.result);}catch(e){fail(e);}};}
            signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted){abort();return;}
            try{action({tx:tx,then:then,done:result=>{value=result;},fail:fail});}catch(e){fail(e);}
        });
    }
    function bundle(t,id,done){t.then(t.tx.objectStore('copies').get(id),copy=>t.then(t.tx.objectStore('jobs').get(id),job=>done({copy:copy,job:job})));}
    function read(id){return transaction('readonly',null,t=>bundle(t,id,t.done));}
    function job(id){return transaction('readonly',null,t=>t.then(t.tx.objectStore('jobs').get(id),t.done));}
    function stage(copy,job,signal){return transaction('readwrite',signal,t=>bundle(t,copy.operationId,current=>{
        if(current.copy||current.job){
            if(!current.copy||!current.job||current.copy.recordSha256!==copy.recordSha256||current.copy.wire!==copy.wire)throw error('WRITE_CONFLICT','Recovery operation ID already has different data');
            t.done({existing:true});return;
        }
        t.tx.objectStore('copies').put(copy);t.tx.objectStore('jobs').put(job);t.done({existing:false});
    }));}
    function publish(expected,nextJob){return transaction('readwrite',null,t=>bundle(t,expected.copy.operationId,current=>{
        const stringify=(host.JSON._real_stringify||host.JSON.stringify).bind(host.JSON);
        const header=copy=>Object.fromEntries(Object.entries(copy).filter(([key])=>key!=='wire'));
        if(!current.copy||!current.job||current.copy.wire!==expected.copy.wire||stringify(header(current.copy))!==stringify(header(expected.copy))||stringify(current.job)!==stringify(expected.job))throw error('WRITE_CONFLICT','Recovery data changed before publication');
        t.tx.objectStore('jobs').put(nextJob);t.done({published:true});
    }));}
    function listJobs(){return transaction('readonly',null,t=>{
        const rows=[],request=t.tx.objectStore('jobs').openCursor();request.onsuccess=()=>{try{const cursor=request.result;if(!cursor){t.done(rows);return;}rows.push(cursor.value);cursor.continue();}catch(error){t.fail(error);}};
    });}
    return Object.freeze({name:name,read:read,job:job,stage:stage,publish:publish,listJobs:listJobs});
}
