// Independent imported-save storage. Never opens the game's native databases.
function createLoadedSaveStore(host){
    const name='AutoBackup2.LoadedSaves',data=createDataTools(host.JSON),error=(code,reason)=>Object.assign(Error(reason),{code});
    function equal(a,b){return data.stringify(a)===data.stringify(b);}
    function equalArchive(a,b){if(!a||!b||a.format!==b.format||a.archiveSha256!==b.archiveSha256||a.byteCount!==b.byteCount||!(a.bytes instanceof Uint8Array)||a.bytes.length!==b.bytes.length)return false;for(let i=0;i<a.bytes.length;i++)if(a.bytes[i]!==b.bytes[i])return false;return true;}
    function open(){return new Promise((resolve,reject)=>{
        if(!host.indexedDB)return reject(error('ENGINE_UNSUPPORTED','Independent loaded-save IndexedDB unavailable'));
        const q=host.indexedDB.open(name,1);let blocked=false;
        q.onupgradeneeded=()=>{q.result.createObjectStore('archives',{keyPath:'archiveSha256'});q.result.createObjectStore('entries',{keyPath:'loadedSaveId'});};
        q.onerror=()=>reject(q.error);q.onblocked=()=>{blocked=true;reject(error('WRITE_CONFLICT','Independent loaded-save upgrade blocked'));};
        q.onsuccess=()=>{const db=q.result;db.onversionchange=()=>db.close();if(blocked){db.close();return;}resolve(db);};
    });}
    async function transaction(mode,signal,check,action){
        if(signal?.aborted)throw error('CANCELLED','Loaded-save transaction cancelled');check?.();const db=await open();
        try{return await new Promise((resolve,reject)=>{
            const tx=db.transaction(['archives','entries'],mode);let result,problem;
            const abort=e=>{problem=e;try{tx.abort();}catch(_){}},cancel=()=>abort(error('CANCELLED','Loaded-save transaction cancelled'));
            const finish=()=>signal?.removeEventListener('abort',cancel);
            tx.oncomplete=()=>{finish();resolve(result);};tx.onabort=()=>{finish();reject(problem||tx.error||error('WRITE_FAILED','Loaded-save transaction aborted'));};tx.onerror=()=>{};
            signal?.addEventListener('abort',cancel,{once:true});
            const then=(q,next)=>{q.onsuccess=()=>{try{check?.();next(q.result);}catch(e){abort(e);}};};
            try{
                if(db.version!==1||db.objectStoreNames.length!==2||[['archives','archiveSha256'],['entries','loadedSaveId']].some(([k,key])=>{const s=tx.objectStore(k);return s.keyPath!==key||s.autoIncrement||s.indexNames.length;}))throw error('SCHEMA_UNSUPPORTED','Unknown loaded-save schema');
                if(signal?.aborted)throw error('CANCELLED','Loaded-save transaction cancelled');check?.();action({tx,then,fail:abort,done:v=>result=v});
            }catch(e){abort(e);}
        });}finally{db.close();}
    }
    function importSet(sourceArchives,entries,signal,check){return withLoadedLibraryAccess(host,'shared',signal,check,()=>transaction('readwrite',signal,check,t=>{
        const archives=t.tx.objectStore('archives'),store=t.tx.objectStore('entries'),known=new Set(),newArchives=[],newEntries=[];let n=0;
        function scanArchives(){
            if(n===sourceArchives.length){n=0;scanEntries();return;}
            const a=sourceArchives[n++];t.then(archives.get(a.archiveSha256),prior=>{
                if(prior&&!equalArchive(prior,a))throw error('IMPORT_CONFLICT','Stored source archive differs');
                if(prior)known.add(a.archiveSha256);else newArchives.push(a);scanArchives();
            });
        }
        function scanEntries(){
            if(n===entries.length){
                check?.();for(const a of newArchives){check?.();archives.add(a);}for(const row of newEntries){check?.();store.add(row);}
                t.done({archivesAdded:newArchives.length,archiveAdded:newArchives.length>0,addedIds:newEntries.map(v=>v.loadedSaveId)});return;
            }
            const row=entries[n++];t.then(store.get(row.loadedSaveId),old=>{
                if(old&&!equal(old,row))throw error('IMPORT_CONFLICT','Loaded-save entry differs; replacement is not implicit');
                if(old&&!known.has(row.archiveSha256))throw error('IMPORT_CONFLICT','Loaded-save entry has no original archive');
                if(!old)newEntries.push(row);scanEntries();
            });
        }scanArchives();
    }));}
    function importBundle(archive,entries,signal,check){return importSet([archive],entries,signal,check);}
    function read(id,signal,check){return transaction('readonly',signal,check,t=>t.then(t.tx.objectStore('entries').get(id),entry=>{
        if(!entry){t.done(null);return;}t.then(t.tx.objectStore('archives').get(entry.archiveSha256),archive=>t.done({entry,archive}));
    }));}
    function readOrigin(id,signal,check){return transaction('readonly',signal,check,t=>t.then(t.tx.objectStore('entries').get(id),entry=>{
        if(!entry){t.done(null);return;}t.then(t.tx.objectStore('archives').getKey(entry.archiveSha256),key=>t.done({entry,archivePresent:key===entry.archiveSha256}));
    }));}
    function readBundle(archiveSha256,ids,signal,check){return transaction('readonly',signal,check,t=>t.then(t.tx.objectStore('archives').get(archiveSha256),archive=>{
        const entries=[];let n=0;function next(){if(n===ids.length){t.done({archive,entries});return;}t.then(t.tx.objectStore('entries').get(ids[n++]),row=>{entries.push(row);next();});}next();
    }));}
    function list(query,signal,check){return transaction('readonly',signal,check,t=>{
        const rows=[],range=query.after?host.IDBKeyRange.lowerBound(query.after,true):undefined;
        t.then(t.tx.objectStore('entries').openCursor(range),c=>{
            if(!c){t.done({rows,hasMore:false});return;}
            if(rows.length===query.limit){t.done({rows,hasMore:true});return;}rows.push(c.value);c.continue();
        });
    });}
    function snapshot(budget,signal,check){return transaction('readonly',signal,check,t=>{
        const archives=[],entries=[];let total=0;
        const q=t.tx.objectStore('archives').openCursor();t.then(q,c=>{
            if(!c){scanEntries();return;}const a=c.value;
            if(archives.length>=budget.maxEntries||!(a.bytes instanceof Uint8Array))throw error('LOADED_SAVE_BUDGET_EXCEEDED','Loaded archive snapshot count or body invalid');
            total+=a.bytes.length;if(total>budget.maxBytes)throw error('LOADED_SAVE_BUDGET_EXCEEDED','Loaded archive snapshot bytes exceeded');archives.push(a);c.continue();
        });
        function scanEntries(){t.then(t.tx.objectStore('entries').openCursor(),c=>{
            if(!c){t.done({archives,entries,totalBytes:total});return;}
            total+=new host.TextEncoder().encode(data.stringify(c.value)).length;
            if(entries.length>=budget.maxEntries||total>budget.maxBytes)throw error('LOADED_SAVE_BUDGET_EXCEEDED','Loaded entry snapshot budget exceeded');entries.push(c.value);c.continue();
        });}
    });}
    return Object.freeze({importBundle,importSet,read,readOrigin,readBundle,list,snapshot});
}
