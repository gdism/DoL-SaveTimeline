// Independent imported-save storage. Never opens the game's native databases.
function createLoadedSaveStore(host){
    const name='AutoBackup2.LoadedSaves',data=createDataTools(host.JSON),error=(code,reason)=>Object.assign(Error(reason),{code});
    function equal(a,b){return data.stringify(a)===data.stringify(b);}
    function equalArchive(a,b){if(!a||!b||a.format!==b.format||a.archiveSha256!==b.archiveSha256||a.byteCount!==b.byteCount||!(a.bytes instanceof Uint8Array)||a.bytes.length!==b.bytes.length)return false;for(let i=0;i<a.bytes.length;i++)if(a.bytes[i]!==b.bytes[i])return false;return true;}
    function layout(db,tx){
        const keys=[['archives','archiveSha256'],['entries','loadedSaveId'],...(db.version===2?[['removals','removalId']]:[])];
        if(![1,2].includes(db.version)||db.objectStoreNames.length!==keys.length||keys.some(([k,key])=>{if(!db.objectStoreNames.contains(k))return true;const s=tx.objectStore(k);return s.keyPath!==key||s.autoIncrement||s.indexNames.length;}))throw error('SCHEMA_UNSUPPORTED','Unknown loaded-save schema');
    }
    function open(version){return new Promise((resolve,reject)=>{
        if(!host.indexedDB)return reject(error('ENGINE_UNSUPPORTED','Independent loaded-save IndexedDB unavailable'));
        const q=version?host.indexedDB.open(name,version):host.indexedDB.open(name);let blocked=false,upgraded=false,created=false,problem;
        q.onupgradeneeded=e=>{try{
            const db=q.result;
            if(e.oldVersion===0){created=true;db.createObjectStore('archives',{keyPath:'archiveSha256'});db.createObjectStore('entries',{keyPath:'loadedSaveId'});}
            else if(e.oldVersion!==1||db.objectStoreNames.length!==2||[['archives','archiveSha256'],['entries','loadedSaveId']].some(([k,key])=>{if(!db.objectStoreNames.contains(k))return true;const s=q.transaction.objectStore(k);return s.keyPath!==key||s.autoIncrement||s.indexNames.length;}))throw error('SCHEMA_UNSUPPORTED','Unknown loaded-save upgrade source');
            if(db.version===2)db.createObjectStore('removals',{keyPath:'removalId'});upgraded=e.oldVersion!==0&&db.version===2;
        }catch(e){problem=e;q.transaction.abort();}};
        q.onerror=()=>reject(problem||q.error);q.onblocked=()=>{blocked=true;reject(error('WRITE_CONFLICT','Independent loaded-save upgrade blocked'));};
        q.onsuccess=()=>{const db=q.result;db.onversionchange=()=>db.close();if(blocked){db.close();return;}resolve({db,schemaChanged:upgraded||created&&version===2});};
    });}
    async function transaction(mode,signal,check,action,removal=false){
        if(signal?.aborted)throw error('CANCELLED','Loaded-save transaction cancelled');check?.();const {db,schemaChanged}=await open(removal&&mode==='readwrite'?2:undefined);
        try{return await new Promise((resolve,reject)=>{
            const tx=db.transaction([...db.objectStoreNames],mode);let result,problem;
            const abort=e=>{problem=e;try{tx.abort();}catch(_){}},cancel=()=>abort(error('CANCELLED','Loaded-save transaction cancelled'));
            const finish=()=>signal?.removeEventListener('abort',cancel);
            tx.oncomplete=()=>{finish();resolve(removal?{...result,schemaChanged}:result);};tx.onabort=()=>{finish();reject(problem||tx.error||error('WRITE_FAILED','Loaded-save transaction aborted'));};tx.onerror=()=>{};
            signal?.addEventListener('abort',cancel,{once:true});
            const then=(q,next)=>{q.onsuccess=()=>{try{check?.();next(q.result);}catch(e){abort(e);}};};
            try{
                layout(db,tx);if(removal&&db.version!==2)throw error('REMOVAL_RECEIPT_MISSING','Loaded archive removal receipt unavailable');
                if(signal?.aborted)throw error('CANCELLED','Loaded-save transaction cancelled');check?.();action({tx,then,fail:abort,done:v=>result=v});
            }catch(e){abort(e);}
        });}catch(e){if(schemaChanged)e.schemaChanged=true;throw e;}finally{db.close();}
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
    function listRemovalReceipts(protectionId,budget,signal,check){return transaction('readonly',signal,check,t=>{
        const rows=[];let scanned=0,encoded=0;
        if(!t.tx.objectStoreNames.contains('removals')){t.done({rows,scanned,encodedBytes:encoded});return;}
        t.then(t.tx.objectStore('removals').openCursor(),cursor=>{
            if(!cursor){t.done({rows,scanned,encodedBytes:encoded});return;}
            if(++scanned>budget.maxRecords||(encoded+=new host.TextEncoder().encode(data.stringify(cursor.value)).length)>budget.maxTableEncodedBytes)throw error('CLONE_INVENTORY_BUDGET_EXCEEDED','Atomic removal receipt scan budget exceeded');
            if(cursor.value?.protectionId===protectionId)rows.push(cursor.value);cursor.continue();
        });
    });}
    // Receipt publication and all deletions commit together. A receipt never permits deleting a reimport.
    async function removeExactBundles(plan,budget,signal,check,readSlots,verifyOnly=false){
        const {archives,entries,receipt}=plan||{};
        if(!Array.isArray(archives)||!archives.length||archives.length>budget.maxEntries||!Array.isArray(entries)||entries.length>budget.maxEntries||typeof receipt?.removalId!=='string'||typeof readSlots!=='function')throw error('REQUEST_INVALID','Bound original bundle set and receipt required');
        const expectedArchives=new Map(archives.map(a=>[a.archiveSha256,a])),expectedEntries=new Map(entries.map(e=>[e.loadedSaveId,e]));
        if(expectedArchives.size!==archives.length||expectedEntries.size!==entries.length||entries.some(e=>!expectedArchives.has(e.archiveSha256)))throw error('REQUEST_INVALID','Complete unique archive groups required');
        return withLoadedLibraryAccess(host,'exclusive',signal,check,async()=>{
            const slots=await readSlots();check?.();
            if(!Array.isArray(slots))throw error('CLONE_PARTICIPANT_UNVERIFIED','Verified current slot scope required');
            if(slots.some(s=>s.origin&&expectedArchives.has(s.origin.loadedSaveId.slice(0,64))))throw error('DEPENDENCY_RETAINED','A current editable slot or deletion marker still requires an original archive');
            return transaction(verifyOnly?'readonly':'readwrite',signal,check,t=>{
                const originals=t.tx.objectStore('archives'),mappings=t.tx.objectStore('entries'),receipts=t.tx.objectStore('removals');
                let prior,seen=0,encoded=0,index=0;const present=new Set(),observed=new Set();
                t.then(receipts.get(receipt.removalId),old=>{prior=old;if(old&&!equal(old,receipt))throw error('REMOVAL_RECEIPT_INVALID','Atomic removal receipt belongs to another frozen plan');if(verifyOnly&&!old)throw error('REMOVAL_RECEIPT_MISSING','Atomic removal receipt missing');nextArchive();});
                function nextArchive(){
                    if(index===archives.length){scanMappings();return;}const expected=archives[index++];
                    t.then(originals.get(expected.archiveSha256),actual=>{if(actual){present.add(expected.archiveSha256);if(prior||!equalArchive(actual,expected))throw error('TARGET_CHANGED','Original archive changed or was imported again after removal');}else if(!prior)throw error('TARGET_CHANGED','Original archive disappeared without this removal receipt');nextArchive();});
                }
                function scanMappings(){t.then(mappings.openCursor(),cursor=>{
                    if(cursor){const row=cursor.value;if(++seen>budget.maxEntries||(encoded+=new host.TextEncoder().encode(data.stringify(row)).length)>budget.maxBytes)throw error('LOADED_SAVE_BUDGET_EXCEEDED','Current mapping scan exceeds removal budget');
                        if(expectedArchives.has(row.archiveSha256)||expectedEntries.has(row.loadedSaveId)){if(prior||!equal(expectedEntries.get(row.loadedSaveId),row))throw error('TARGET_CHANGED','Original mapping changed, was added, or was imported again');observed.add(row.loadedSaveId);}cursor.continue();return;}
                    if(prior){t.done({removedArchives:0,removedEntries:0,alreadyRemoved:true,receiptVerified:true,atomic:true});return;}
                    if(present.size!==expectedArchives.size||observed.size!==expectedEntries.size)throw error('TARGET_CHANGED','Original archive mapping set is incomplete');
                    check?.();for(const row of entries){check?.();mappings.delete(row.loadedSaveId);}for(const row of archives){check?.();originals.delete(row.archiveSha256);}check?.();receipts.add(receipt);
                    t.done({removedArchives:archives.length,removedEntries:entries.length,alreadyRemoved:false,receiptVerified:true,atomic:true});
                });}
            },true);
        },true);
    }
    return Object.freeze({importBundle,importSet,read,readOrigin,readBundle,list,snapshot,listRemovalReceipts,removeExactBundles});
}
