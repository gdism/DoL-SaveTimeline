// Presence only. Never request a version or allow creation of an empty database.
async function probeKnownDatabase(host,name){
    if(!['AutoBackup2.LoadedSaves','AutoBackup2.LoadedSlots','AutoBackup2.BackupRecovery','AutoBackup2.RewindRecovery'].includes(name))
        throw Error('Unknown database');
    const idb=host.indexedDB;
    if(typeof idb?.open!=='function')throw Object.assign(Error('IndexedDB unavailable'),{code:'ENGINE_UNSUPPORTED'});
    return new Promise((resolve,reject)=>{
        const request=idb.open(name);
        let missing=false,upgrading=false;
        request.onblocked=()=>reject(Error('Database probe blocked: '+name));
        request.onupgradeneeded=event=>{
            upgrading=true;
            try{request.transaction.abort();missing=event.oldVersion===0;}
            catch(error){reject(error);}
        };
        request.onerror=event=>{
            if(missing&&request.error?.name==='AbortError'){
                event.preventDefault();resolve(false);
            }else reject(request.error||Error('Database probe failed: '+name));
        };
        request.onsuccess=()=>{
            request.result.close();
            if(upgrading)reject(Error('Unexpected database upgrade: '+name));
            else resolve(true);
        };
    });
}
