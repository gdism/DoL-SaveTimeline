// Confirmed admission defaults for explicitly requested JSONL/full-backup collection.
// These are not retention limits and never enable, flush or delete diagnostics.
function defaultRuntimeLogExportBudget(){return {maxEntries:20000,maxBytes:16*1024*1024};}
function copyRuntimeLogExportBudget(input){
    const keys=['maxEntries','maxBytes'],bad=()=>{throw Object.assign(Error('Finite log export entries and UTF-8 bytes required'),{code:'REQUEST_INVALID'});};
    if(input!==undefined&&(input===null||typeof input!=='object'||Array.isArray(input)))bad();
    const d=Object.getOwnPropertyDescriptors(input===undefined?{}:input),b=defaultRuntimeLogExportBudget();
    if(Reflect.ownKeys(d).some(k=>!keys.includes(k)))bad();
    for(const k of keys){if(d[k]){if(d[k].get||d[k].set||!Number.isSafeInteger(d[k].value))bad();b[k]=d[k].value;}}
    if(b.maxEntries<1||b.maxEntries>20000||b.maxBytes<1||b.maxBytes>16777216)bad();return b;
}
// Append-only, module-owned diagnostic metadata. Never a restore authority or a game save.
function createRuntimeLogStore(host){
    const data=createDataTools(host.JSON),copy=v=>data.parsePlain(data.stringify(data.nativeData(v)),65536);
    const same=(a,b)=>data.stringify(a)===data.stringify(b);
    function check(r){const keys=['schemaVersion','id','scope','createdAt','kind','environment','details'];if(!r||Object.keys(r).length!==keys.length||Object.keys(r).some(k=>!keys.includes(k))||r.schemaVersion!==1||typeof r.id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(r.id)||typeof r.scope!=='string'||!(/^(backup|rewind)\|.+$/).test(r.scope)||typeof r.createdAt!=='string'||!Number.isFinite(Date.parse(r.createdAt))||new Date(r.createdAt).toISOString()!==r.createdAt||typeof r.kind!=='string'||!r.environment||!r.details)throw Object.assign(Error('Unsupported diagnostic record'),{code:'LOG_FORMAT_UNSUPPORTED'});return r;}
    function open(){return new Promise((resolve,reject)=>{if(!host.indexedDB)return reject(Object.assign(Error('Diagnostic IndexedDB unavailable'),{code:'ENGINE_UNSUPPORTED'}));const q=host.indexedDB.open('AutoBackup2.RuntimeLog',1);q.onupgradeneeded=()=>{const db=q.result;if(!db.objectStoreNames.contains('events')){const s=db.createObjectStore('events',{keyPath:'id'});s.createIndex('scope-time',['scope','createdAt','id'],{unique:true});}if(!db.objectStoreNames.contains('environments'))db.createObjectStore('environments',{keyPath:'scope'});};q.onerror=()=>reject(q.error);q.onblocked=()=>reject(Object.assign(Error('Diagnostic store upgrade blocked'),{code:'LOG_STORE_BLOCKED'}));q.onsuccess=()=>resolve(q.result);});}
    async function append(input,signal){
        const row=check(copy(input)),transition={...copy(row),id:host.crypto.randomUUID(),kind:'environment-observed',details:{before:null,after:copy(row.environment)}};const db=await open();
        try{return await new Promise((resolve,reject)=>{if(signal?.aborted){reject(Object.assign(Error('Cancelled before diagnostic write'),{code:'CANCELLED'}));return;}const tx=db.transaction(['events','environments'],'readwrite'),events=tx.objectStore('events'),meta=tx.objectStore('environments');let outcome,problem;
            const abort=e=>{problem=e;try{tx.abort();}catch(_){}};const cancel=()=>abort(Object.assign(Error('Diagnostic write cancelled'),{code:'CANCELLED'}));signal?.addEventListener('abort',cancel,{once:true});
            const q=events.get(row.id);q.onsuccess=()=>{try{if(q.result){check(q.result);if(!same(q.result,row))throw Object.assign(Error('Diagnostic ID collision'),{code:'WRITE_CONFLICT'});outcome={record:row,transition:null,existing:true};return;}const m=meta.get(row.scope);m.onsuccess=()=>{try{const old=m.result;if(old&&(old.schemaVersion!==1||!old.environment))throw Object.assign(Error('Unsupported diagnostic environment'),{code:'LOG_FORMAT_UNSUPPORTED'});let changed=!old||!same(old.environment,row.environment);if(changed){transition.kind=old?'environment-changed':'environment-observed';transition.details.before=old?copy(old.environment):null;events.add(transition);meta.put({schemaVersion:1,scope:row.scope,environment:copy(row.environment)});}events.add(row);outcome={record:row,transition:changed?transition:null,existing:false};}catch(e){abort(e);}};}catch(e){abort(e);}};
            tx.oncomplete=()=>{signal?.removeEventListener('abort',cancel);resolve(outcome);};tx.onabort=()=>{signal?.removeEventListener('abort',cancel);reject(problem||tx.error||Error('Diagnostic transaction aborted'));};
        });}finally{db.close();}
    }
    async function read(id){const db=await open();try{return await new Promise((resolve,reject)=>{const tx=db.transaction(['events'],'readonly'),q=tx.objectStore('events').get(id);let result,problem;q.onsuccess=()=>{try{result=q.result?check(copy(q.result)):null;}catch(e){problem=e;tx.abort();}};tx.oncomplete=()=>resolve(result);tx.onabort=()=>reject(problem||tx.error);q.onerror=()=>reject(q.error);});}finally{db.close();}}
    async function page(scope,query){const q=copy(query);if(!q||Object.keys(q).some(k=>!['limit','cursor'].includes(k))||!Number.isSafeInteger(q.limit)||q.limit<1||q.limit>100||q.cursor!=null&&(!Array.isArray(q.cursor)||q.cursor.length!==2||q.cursor.some(x=>typeof x!=='string')))throw Object.assign(Error('Explicit log page limit 1..100 and optional cursor required'),{code:'REQUEST_INVALID'});const db=await open();try{return await new Promise((resolve,reject)=>{const tx=db.transaction(['events'],'readonly'),range=q.cursor?host.IDBKeyRange.bound([scope,...q.cursor],[scope,[]],true,false):host.IDBKeyRange.bound([scope],[scope,[]]),rows=[];let next=null,problem;const c=tx.objectStore('events').index('scope-time').openCursor(range);c.onsuccess=()=>{const v=c.result;if(!v)return;try{if(rows.length===q.limit){const last=rows.at(-1);next=[last.createdAt,last.id];return;}const row=check(copy(v.value));if(row.scope!==scope)throw Error('Log scope mismatch');rows.push(row);v.continue();}catch(e){problem=e;tx.abort();}};tx.oncomplete=()=>resolve({entries:rows,nextCursor:next});tx.onabort=()=>reject(problem||tx.error);});}finally{db.close();}}
    // A single readonly transaction is the snapshot boundary; pagination is not used for export.
    async function collect(scope,input,signal,live){
        const budget=copyRuntimeLogExportBudget(input),bytes=createByteTools(host),issue=(code,reason)=>{throw Object.assign(Error(reason),{code:code});};
        const guard=()=>{if(signal?.aborted)issue('CANCELLED','Log preparation cancelled');live?.();};guard();const db=await open();
        try{guard();return await new Promise((resolve,reject)=>{
            const tx=db.transaction('events','readonly'),table=tx.objectStore('events'),lines=[];let entries=0,size=0,problem,total,indexed;
            const abort=e=>{problem=e;try{tx.abort();}catch(_){}},cancel=()=>abort(Object.assign(Error('Log preparation cancelled'),{code:'CANCELLED'}));
            tx.oncomplete=()=>{signal?.removeEventListener('abort',cancel);resolve({text:lines.join(''),entries:entries,byteCount:size,indexCoverageVerified:true,durableSnapshot:true});};
            tx.onabort=()=>{signal?.removeEventListener('abort',cancel);reject(problem||tx.error||Error('Log preparation aborted'));};signal?.addEventListener('abort',cancel,{once:true});
            try{
                guard();if(!table.indexNames.contains('scope-time'))issue('INDEX_INCOMPLETE','Diagnostic index missing');const index=table.index('scope-time');if(table.keyPath!=='id'||!index.unique||data.stringify(index.keyPath)!==data.stringify(['scope','createdAt','id']))issue('LOG_FORMAT_UNSUPPORTED','Unknown diagnostic index format');
                function scan(){if(total===undefined||indexed===undefined)return;try{guard();if(total!==indexed)issue('INDEX_INCOMPLETE','Diagnostic index omits records');const q=index.openCursor(host.IDBKeyRange.bound([scope],[scope,[]]));
                    q.onsuccess=()=>{try{guard();const cursor=q.result;if(!cursor)return;const row=check(copy(cursor.value));if(row.scope!==scope||scope.slice(scope.indexOf('|')+1)!==row.environment.namespace)issue('LOG_FORMAT_UNSUPPORTED','Diagnostic source binding differs');const line=data.stringify(row)+'\n',length=bytes.bytes(line).length;if(entries+1>budget.maxEntries||size+length>budget.maxBytes)issue('LOG_EXPORT_LIMIT','Explicit log preparation budget exceeded');lines.push(line);entries++;size+=length;cursor.continue();}catch(e){abort(e);}};
                }catch(e){abort(e);}}
                const a=table.count(),b=index.count();a.onsuccess=()=>{total=a.result;scan();};b.onsuccess=()=>{indexed=b.result;scan();};
            }catch(e){abort(e);}
        });}finally{db.close();}
    }
    function exactEqual(a,b){if(a===b)return true;if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;const x=Object.getOwnPropertyDescriptors(a),y=Object.getOwnPropertyDescriptors(b),keys=Reflect.ownKeys(x);return keys.length===Reflect.ownKeys(y).length&&keys.every(k=>typeof k==='string'&&y[k]&&!x[k].get&&!x[k].set&&!y[k].get&&!y[k].set&&exactEqual(x[k].value,y[k].value));}
    function importLayout(tx){
        const db=tx.db,events=tx.objectStore('events'),meta=tx.objectStore('environments'),index=events.indexNames.contains('scope-time')?events.index('scope-time'):null;
        if(db.objectStoreNames.length!==2||events.keyPath!=='id'||events.autoIncrement||events.indexNames.length!==1||!index||!index.unique||index.multiEntry||!exactEqual(index.keyPath,['scope','createdAt','id'])||meta.keyPath!=='scope'||meta.autoIncrement||meta.indexNames.length)throw Object.assign(Error('Unknown runtime log import layout'),{code:'LOG_FORMAT_UNSUPPORTED'});
    }
    async function eventTransaction(mode,signal,live,action){
        const guard=()=>{if(signal?.aborted)throw Object.assign(Error('Log import cancelled'),{code:'CANCELLED'});live?.();};guard();const db=await open();
        try{guard();return await new Promise((resolve,reject)=>{
            const tx=db.transaction(['events','environments'],mode);let result,problem;
            const abort=e=>{problem=e;try{tx.abort();}catch(_){}},cancel=()=>abort(Object.assign(Error('Log import cancelled'),{code:'CANCELLED'}));
            tx.oncomplete=()=>{signal?.removeEventListener('abort',cancel);resolve(result);};tx.onabort=()=>{signal?.removeEventListener('abort',cancel);reject(problem||tx.error||Error('Log import transaction aborted'));};signal?.addEventListener('abort',cancel,{once:true});
            try{importLayout(tx);guard();action(tx,guard,v=>result=v,abort);}catch(e){abort(e);}
        });}finally{db.close();}
    }
    function readEvents(ids,signal,live){
        if(!Array.isArray(ids)||!ids.length||ids.length>20000||new Set(ids).size!==ids.length)throw Object.assign(Error('Finite distinct log identities required'),{code:'REQUEST_INVALID'});
        return eventTransaction('readonly',signal,live,(tx,guard,done,abort)=>{const rows=[];function next(){try{guard();if(rows.length===ids.length){done(rows);return;}const q=tx.objectStore('events').get(ids[rows.length]);q.onsuccess=()=>{try{rows.push(q.result?check(copy(q.result)):null);next();}catch(e){abort(e);}};}catch(e){abort(e);}}next();});
    }
    async function importEvents(input,signal,live){
        if(!Array.isArray(input)||!input.length||input.length>20000)throw Object.assign(Error('Finite nonempty log batch required'),{code:'REQUEST_INVALID'});
        const rows=[],ids=new Set(),bytes=createByteTools(host);let encodedBytes=0;
        for(let i=0;i<input.length;i++){
            if(signal?.aborted)throw Object.assign(Error('Log import cancelled'),{code:'CANCELLED'});live?.();const row=check(copy(input[i]));
            if(ids.has(row.id)||row.scope.split('|').slice(1).join('|')!==host.Config?.saves?.id||row.environment.namespace!==host.Config?.saves?.id)throw Object.assign(Error('Duplicate or foreign log batch identity'),{code:'LOG_CONTENT_INVALID'});
            ids.add(row.id);encodedBytes+=bytes.bytes(data.stringify(row)+'\n').length;if(encodedBytes>16777216)throw Object.assign(Error('Log import byte limit exceeded'),{code:'LOG_EXPORT_LIMIT'});rows.push(row);
            if(i%32===31)await new Promise(resolve=>host.setTimeout(resolve,0));
        }
        return eventTransaction('readwrite',signal,live,(tx,guard,done,abort)=>{const fresh=[],existing=[];let observed=0;
            function next(){try{guard();if(observed===rows.length){for(const row of fresh)tx.objectStore('events').add(row);done({addedEventIds:fresh.map(r=>r.id),existingEvents:existing.length});return;}const row=rows[observed++],q=tx.objectStore('events').get(row.id);q.onsuccess=()=>{try{if(q.result){if(!exactEqual(q.result,row))throw Object.assign(Error('Original diagnostic ID has different content; batch unchanged'),{code:'IMPORT_CONFLICT'});existing.push(row.id);}else fresh.push(row);next();}catch(e){abort(e);}};}catch(e){abort(e);}}next();
        });
    }
    return Object.freeze({append:append,read:read,page:page,collect:collect,importEvents,readEvents});
}
