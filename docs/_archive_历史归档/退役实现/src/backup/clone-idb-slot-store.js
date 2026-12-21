// Retained unfinished native-slot experiment. Excluded from current builds; see docs/native-slot-deferred-20261119.md.
// Audited game DB v1, two-table CAS. Never creates/upgrades a native database.
function createCloneIdbSlotStore(host,name) {
    const known=createKnownGameMethods(host),data=createDataTools(host.JSON,{encode:known.encode,decode:known.decode});
    const error=(code,reason)=>Object.assign(Error(reason),{code}),signature=v=>data.stringify(data.nativeData(v));
    function layout(db,tx){if(db.version!==1||db.objectStoreNames.length!==2||!['saves','details'].every(k=>db.objectStoreNames.contains(k)))throw error('SCHEMA_UNSUPPORTED','Unknown native IDB tables/version');
        for(const k of ['saves','details']){const s=tx.objectStore(k);if(s.keyPath!=='slot'||s.autoIncrement||s.indexNames.length)throw error('SCHEMA_UNSUPPORTED','Unknown native IDB keys/indexes');}}
    function open(){return new Promise((resolve,reject)=>{let refused=false;const q=host.indexedDB.open(name);
        q.onupgradeneeded=()=>{refused=true;q.transaction.abort();reject(error('SCHEMA_UNSUPPORTED','Native database must already exist'));};
        q.onblocked=()=>{refused=true;reject(error('WRITE_CONFLICT','Native IDB open blocked'));};q.onerror=()=>reject(q.error);
        q.onsuccess=()=>{const db=q.result;db.onversionchange=()=>db.close();if(refused){db.close();return;}try{layout(db,db.transaction(['saves','details'],'readonly'));resolve(db);}catch(e){db.close();reject(e);}};});}
    async function transaction(mode,signal,check,action){check();if(signal?.aborted)throw error('CANCELLED','Native slot transaction cancelled');const db=await open();
        return new Promise((resolve,reject)=>{let tx,result,explicit;const finish=()=>{signal?.removeEventListener('abort',cancel);db.close();},cancel=()=>{explicit=error('CANCELLED','Native slot transaction cancelled');try{tx.abort();}catch(_){}};
            try{check();tx=db.transaction(['saves','details'],mode);layout(db,tx);}catch(e){db.close();reject(e);return;}
            const fail=e=>{explicit=e;try{tx.abort();}catch(_){}};signal?.addEventListener('abort',cancel,{once:true});
            tx.oncomplete=()=>{finish();resolve(result);};tx.onabort=()=>{finish();reject(explicit||tx.error||error('IDB_SLOT_WRITE_FAILED','Native slot transaction aborted'));};tx.onerror=()=>{};
            try{action(tx,v=>result=v,fail);}catch(e){fail(e);}});}
    function snapshot(tx,budget,check,done,fail){
        const rows={saves:[],details:[]};let completed=0,encodedBytes=0;const encoder=new host.TextEncoder();
        for(const k of ['saves','details']){const q=tx.objectStore(k).openCursor();q.onsuccess=()=>{try{check();const c=q.result;if(!c){if(++completed===2)done(rows);return;}
            if(rows[k].length>=budget.maxSlots)throw error('SLOT_BUDGET_EXCEEDED','Native slot count exceeds caller budget');
            encodedBytes+=encoder.encode(signature(c.value)).length;if(encodedBytes>budget.maxEncodedBytes)throw error('SLOT_BUDGET_EXCEEDED','Native slot encoded bytes exceed caller budget');
            rows[k].push(c.value);c.continue();}catch(e){fail(e);}};}
    }
    function readAll(signal,check,budget){return transaction('readonly',signal,check,(tx,done,fail)=>snapshot(tx,budget,check,done,fail));}
    function addEmptyBatch(expected,pairs,signal,check,budget){return transaction('readwrite',signal,check,(tx,done,fail)=>snapshot(tx,budget,check,rows=>{try{
        if(signature(rows)!==signature(expected))throw error('SOURCE_CHANGED','Native IDB contents changed before atomic slot write');
        for(const pair of pairs)if(rows.saves.some(r=>r.slot===pair.save.slot)||rows.details.some(r=>r.slot===pair.save.slot))throw error('WRITE_CONFLICT','Native target slot is occupied');
        for(const pair of pairs){tx.objectStore('saves').add(pair.save);tx.objectStore('details').add(pair.detail);}done({committed:pairs.length>0,added:pairs.map(p=>p.save.slot)});
    }catch(e){fail(e);}},fail));}
    return Object.freeze({readAll,addEmptyBatch});
}
