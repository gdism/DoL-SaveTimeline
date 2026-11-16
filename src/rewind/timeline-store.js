// Only explicit operations open this database. No deletion or adoption of an old writer.
function createTimelineStore(host){
    const name='AutoBackup2.Timeline',tables=['profiles','branches','writers','nodes','payloads','jobs','replayContexts'];
    const stringify=(host.JSON._real_stringify||host.JSON.stringify).bind(host.JSON),same=(a,b)=>stringify(a)===stringify(b);
    function unchanged(a,b,mutable){
        const strip=value=>Object.fromEntries(Object.entries(value).filter(([key])=>!mutable.includes(key)));
        return same(strip(a),strip(b));
    }
    function error(code,message){return Object.assign(new Error(message),{code:code});}
    const keyPath=t=>t==='replayContexts'?'rootNodeId':t==='profiles'?'profileId':t==='branches'?'branchId':t==='writers'?'writerId':'nodeId';
    function requireLayout(db,tx,names){
        if(db.objectStoreNames.length!==names.length||!names.every(t=>db.objectStoreNames.contains(t)))throw error('SCHEMA_UNSUPPORTED','Unknown timeline table layout');
        for(const t of names){const store=tx.objectStore(t);if(store.keyPath!==keyPath(t)||store.autoIncrement||store.indexNames.length!==(t==='nodes'?1:0))throw error('SCHEMA_UNSUPPORTED','Unknown timeline key/index layout');
            if(t==='nodes'&&(!store.indexNames.contains('byBranchSeq')||!store.index('byBranchSeq').unique||stringify(store.index('byBranchSeq').keyPath)!=='["branchId","seq"]'))throw error('SCHEMA_UNSUPPORTED','Unknown timeline node index');}
    }
    function open(){return new Promise((resolve,reject)=>{
        if(!host.indexedDB){reject(error('ENGINE_UNSUPPORTED','Timeline IndexedDB unavailable'));return;}
        const request=host.indexedDB.open(name,2);let blocked=false;
        request.onupgradeneeded=event=>{try{
            const db=request.result;
            if(event.oldVersion===1){
                requireLayout(db,request.transaction,tables.slice(0,6));
                db.createObjectStore('replayContexts',{keyPath:'rootNodeId'});
            }else if(event.oldVersion===0){for(const table of tables){const store=db.createObjectStore(table,{keyPath:table==='replayContexts'?'rootNodeId':table==='profiles'?'profileId':table==='branches'?'branchId':table==='writers'?'writerId':'nodeId'});if(table==='nodes')store.createIndex('byBranchSeq',['branchId','seq'],{unique:true});}}
            else throw error('SCHEMA_UNSUPPORTED','Unknown timeline version');
        }catch(e){request.transaction.abort();reject(e);}};
        request.onerror=()=>reject(request.error);request.onblocked=()=>{blocked=true;reject(error('WRITE_CONFLICT','Timeline database upgrade blocked'));};
        request.onsuccess=()=>{const db=request.result;db.onversionchange=()=>db.close();if(blocked){db.close();return;}try{requireLayout(db,db.transaction(tables,'readonly'),tables);resolve(db);}catch(e){db.close();reject(e);}};
    });}
    async function transaction(mode,signal,action){
        if(signal?.aborted)throw error('CANCELLED','Timeline operation cancelled before transaction');
        const db=await open();return new Promise((resolve,reject)=>{
            let tx,value,explicit;
            try{tx=db.transaction(tables,mode);}catch(e){db.close();reject(e);return;}
            const finish=()=>{signal?.removeEventListener('abort',abort);db.close();};
            const abort=()=>{explicit=error('CANCELLED','Timeline transaction cancelled');try{tx.abort();}catch(_){}};
            tx.oncomplete=()=>{finish();resolve(value);};tx.onabort=()=>{finish();reject(explicit||tx.error||error('WRITE_FAILED','Timeline transaction aborted'));};tx.onerror=()=>{};
            function fail(e){explicit=e;try{tx.abort();}catch(_){finish();reject(e);}}
            function many(items,next){
                const result={};let count=items.length;if(!count){next(result);return;}
                for(const [key,table,id] of items){
                    if(id===null){result[key]=undefined;if(!--count)next(result);continue;}
                    const request=tx.objectStore(table).get(id);request.onsuccess=()=>{try{result[key]=request.result;if(!--count)next(result);}catch(e){fail(e);}};
                }
            }
            signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted){abort();return;}
            try{action({tx:tx,many:many,done:result=>{value=result;},fail:fail});}catch(e){fail(e);}
        });
    }
    const sourceItems=value=>[['profile','profiles',value.profileId],['branch','branches',value.branchId],['writer','writers',value.writerId]];
    const sourceIds=value=>({profileId:value.profile.profileId,branchId:value.branch.branchId,writerId:value.writer.writerId});
    function readSource(ids,signal){return transaction('readonly',signal,t=>t.many(sourceItems(ids),t.done));}
    function readBranch(branchId,signal){return transaction('readonly',signal,t=>t.many([['branch','branches',branchId]],r=>{if(!r.branch){t.done(r);return;}t.many(sourceItems(r.branch),t.done);}));}
    function readBranchPage(afterId,limit,signal){return transaction('readonly',signal,t=>{
        const rows=[],range=afterId===null?null:host.IDBKeyRange.lowerBound(afterId,true),q=t.tx.objectStore('branches').openCursor(range);
        q.onsuccess=()=>{try{const c=q.result;if(!c){t.done({rows:rows,more:false});return;}if(rows.length===limit){t.done({rows:rows,more:true});return;}rows.push(c.value);c.continue();}catch(e){t.fail(e);}};
    });}
    function readNode(nodeId,body,signal){return transaction('readonly',signal,t=>t.many([['node','nodes',nodeId],['job','jobs',nodeId],...(body?[['payload','payloads',nodeId]]:[])],result=>{
        if(!result.node){t.done(result);return;}
        t.many(sourceItems(result.node),context=>t.done(Object.assign(result,context)));
    }));}
    function readNodeAt(branchId,seq,body,signal){return transaction('readonly',signal,t=>{
        const request=t.tx.objectStore('nodes').index('byBranchSeq').get([branchId,seq]);request.onsuccess=()=>{try{
            const node=request.result;if(!node){t.done({});return;}
            t.many(sourceItems(node).concat([['job','jobs',node.nodeId],...(body?[['payload','payloads',node.nodeId]]:[])]),context=>t.done(Object.assign({node:node},context)));
        }catch(error){t.fail(error);}};
    });}
    function readSnapshot(input,options){
        const budget=copyTimelineSnapshotBudget(input),bytes=createByteTools(host),now=()=>host.performance?.now?.()??Date.now();
        return transaction('readonly',options?.signal,t=>{
            const started=now(),rows=Object.fromEntries(tables.map(k=>[k,[]])),counts=Object.fromEntries(tables.map(k=>[k,0]));let count=0,encoded=bytes.bytes(stringify(rows)).length,remaining=tables.length;
            function check(){options?.check?.();if(now()-started>budget.maxMs)throw error('SNAPSHOT_BUDGET_EXCEEDED','Snapshot elapsed budget exceeded');if(count>budget.maxRecords||encoded>budget.maxTableEncodedBytes)throw error('SNAPSHOT_BUDGET_EXCEEDED','Snapshot record or table-byte budget exceeded');}
            check();options?.onFreeze?.();check();const frozenAt=new Date().toISOString();for(const table of tables){const q=t.tx.objectStore(table).openCursor();q.onsuccess=()=>{try{check();const c=q.result;if(!c){if(!--remaining){check();t.done({tables:rows,counts:counts,records:count,tableEncodedBytes:encoded,frozenAt:frozenAt,elapsedMs:Math.max(0,now()-started),atomicSnapshot:true});}return;}if(count>=budget.maxRecords)throw error('SNAPSHOT_BUDGET_EXCEEDED','Snapshot record budget exceeded');const row=c.value;if(typeof row?.wire==='string'&&row.wire.length>budget.maxTableEncodedBytes-encoded)throw error('SNAPSHOT_BUDGET_EXCEEDED','Snapshot body exceeds remaining table-byte budget');const size=bytes.bytes(stringify(row)).length+(counts[table]?1:0);if(encoded+size>budget.maxTableEncodedBytes)throw error('SNAPSHOT_BUDGET_EXCEEDED','Snapshot table-byte budget exceeded');rows[table].push(row);counts[table]++;count++;encoded+=size;check();c.continue();}catch(e){t.fail(e);}};}
        });
    }
    // Exact-record import only. The caller must first verify the complete frozen archive.
    function transferSnapshot(rows,input,options,verifyOnly){
        const budget=copyTimelineSnapshotBudget(input),bytes=createByteTools(host),now=()=>host.performance?.now?.()??Date.now();
        if(!rows||Object.keys(rows).length!==tables.length||tables.some(t=>!Array.isArray(rows[t])))throw error('REQUEST_INVALID','Complete frozen tables required');
        const total=tables.reduce((n,t)=>n+rows[t].length,0);if(total>budget.maxRecords||bytes.bytes(stringify(rows)).length>budget.maxTableEncodedBytes)throw error('SNAPSHOT_BUDGET_EXCEEDED','Import record/table byte limit exceeded');
        return transaction(verifyOnly?'readonly':'readwrite',options?.signal,t=>{
            const started=now();let tableIndex=0,rowIndex=0,added=0,existing=0,checked=0;
            function check(){options?.check?.();if(now()-started>budget.maxMs)throw error('SNAPSHOT_BUDGET_EXCEEDED','Import transaction elapsed budget exceeded');}
            function next(){try{
                check();while(tableIndex<tables.length&&rowIndex===rows[tables[tableIndex]].length){tableIndex++;rowIndex=0;}
                if(tableIndex===tables.length){t.done({records:total,added:added,existing:existing,checked:checked,atomic:true,writerCapabilitiesImported:false});return;}
                const table=tables[tableIndex],row=rows[table][rowIndex++],key=row[keyPath(table)];
                const q=t.tx.objectStore(table).get(key);q.onsuccess=()=>{try{
                    check();const current=q.result;if(current===undefined){if(verifyOnly)throw error('IMPORT_READBACK_FAILED','Imported record missing after commit');t.tx.objectStore(table).add(row);added++;}
                    else{if(stringify(current)!==stringify(row))throw error('IMPORT_CONFLICT','Existing timeline record differs; nothing overwritten');existing++;}
                    checked++;next();
                }catch(e){t.fail(e);}};
            }catch(e){t.fail(e);}}next();
        });
    }
    function readReplayContext(rootNodeId,signal){return transaction('readonly',signal,t=>t.many([['replayContext','replayContexts',rootNodeId]],r=>t.done(r.replayContext)));}
    function requireLive(live){if(live&&!live())throw error('OPERATION_INVALID','Timeline owner/capture no longer active');}
    function requireSource(current,expected,cap,live){
        requireLive(live);
        if(!same(current.profile,expected.profile)||!same(current.branch,expected.branch)||!same(current.writer,expected.writer)||current.branch?.writerId!==cap.writerId||current.writer?.writerId!==cap.writerId||current.writer?.ownerId!==cap.ownerId||current.writer?.leaseSha256!==cap.leaseSha256||current.writer?.status!=='active'||current.branch?.status!=='open')throw error('WRITE_CONFLICT','Timeline writer or source/head version changed');
    }
    function initialize(value,cap,signal,live){return transaction('readwrite',signal,t=>t.many(sourceItems(sourceIds(value)),current=>{
        requireLive(live);
        if(value.writer.writerId!==cap.writerId||value.writer.ownerId!==cap.ownerId||value.writer.leaseSha256!==cap.leaseSha256)throw error('WRITE_CONFLICT','Timeline initialization capability mismatch');
        if(current.profile||current.branch||current.writer){if(!same(current.profile,value.profile)||!same(current.branch,value.branch)||!same(current.writer,value.writer))throw error('WRITE_CONFLICT','Timeline identity collision or partial initialization');t.done({existing:true});return;}
        t.tx.objectStore('profiles').put(value.profile);t.tx.objectStore('branches').put(value.branch);t.tx.objectStore('writers').put(value.writer);t.done({existing:false});
    }));}
    function initializeFork(value,parent,cap,signal,live){return transaction('readwrite',signal,t=>t.many(sourceItems(sourceIds(value)).concat([['parent','nodes',parent.node.nodeId],['parentJob','jobs',parent.node.nodeId],['parentPayload','payloads',parent.node.nodeId]]),current=>{
        requireLive(live);
        if(value.writer.writerId!==cap.writerId||value.writer.ownerId!==cap.ownerId||value.writer.leaseSha256!==cap.leaseSha256||!same(current.profile,value.profile)||!same(current.parent,parent.node)||!same(current.parentJob,parent.job)||!same(current.parentPayload,parent.payload)||current.parentJob?.phase!=='verified')throw error('WRITE_CONFLICT','Fork parent/profile/grant changed');
        if(current.branch||current.writer){if(!same(current.branch,value.branch)||!same(current.writer,value.writer))throw error('WRITE_CONFLICT','Fork identity collision or partial initialization');t.done({existing:true});return;}
        t.tx.objectStore('branches').put(value.branch);t.tx.objectStore('writers').put(value.writer);t.done({existing:false});
    }));}
    const nodeItems=node=>[['node','nodes',node.nodeId],['payload','payloads',node.nodeId],['job','jobs',node.nodeId],['parent','nodes',node.parentNodeId],['parentJob','jobs',node.parentNodeId],['parentPayload','payloads',node.kind==='delta'?node.parentNodeId:null]];
    function requireParent(current,node,parent){
        if(node.parentNodeId===null){if(current.parent||current.parentJob)throw error('WRITE_CONFLICT','Unexpected root dependency');return;}
        if(!current.parent||!current.parentJob||!parent||!same(current.parent,parent.node)||!same(current.parentJob,parent.job)||current.parentJob.phase!=='verified'||current.parent.resultSha256!==node.baseResultSha256)throw error('DEPENDENCY_INVALID','Timeline parent missing, changed or not verified');
        if(node.kind==='delta'&&(!current.parentPayload||!parent.payload||!same(current.parentPayload,parent.payload)))throw error('DEPENDENCY_INVALID','Timeline parent payload changed or disappeared');
    }
    function stage(expected,node,payload,job,pendingBranch,parent,cap,signal,live,replayContext){return transaction('readwrite',signal,t=>t.many(sourceItems(sourceIds(expected)).concat(nodeItems(node),replayContext?[['replayContext','replayContexts',node.nodeId]]:[]),current=>{
        requireSource(current,expected,cap,live);
        if(current.node||current.payload||current.job){
            if(!same(current.node,node)||!same(current.payload,payload)||current.job?.nodeRecordSha256!==node.recordSha256)throw error('WRITE_CONFLICT','Timeline node ID already contains different data');
            if(replayContext&&!same(current.replayContext,replayContext))throw error('WRITE_CONFLICT','Replay context changed or is missing');
            t.done({existing:true});return;
        }
        if(current.branch.pendingNodeId!==null||current.branch.headNodeId!==node.parentNodeId||current.branch.headSeq!==node.seq-1||current.branch.headResultSha256!==node.baseResultSha256||pendingBranch.pendingNodeId!==node.nodeId||pendingBranch.revision!==current.branch.revision+1||!unchanged(pendingBranch,current.branch,['pendingNodeId','revision','recordSha256']))throw error('WRITE_CONFLICT','Timeline head/CAS or pending frontier differs');
        requireParent(current,node,parent);
        if(replayContext){if(node.parentNodeId!==null&&!(node.seq===1&&node.kind==='anchor'&&node.capture.origin==='native-navigation-anchor')||replayContext.rootNodeId!==node.nodeId||current.replayContext)throw error('WRITE_CONFLICT','Replay context root collision');t.tx.objectStore('replayContexts').put(replayContext);}
        t.tx.objectStore('nodes').put(node);t.tx.objectStore('payloads').put(payload);t.tx.objectStore('jobs').put(job);t.tx.objectStore('branches').put(pendingBranch);t.done({existing:false});
    }));}
    function publish(expected,bundle,nextBranch,nextJob,parent,cap,signal,live,replayContext){return transaction('readwrite',signal,t=>t.many(sourceItems(sourceIds(expected)).concat(nodeItems(bundle.node),replayContext?[['replayContext','replayContexts',bundle.node.nodeId]]:[]),current=>{
        requireSource(current,expected,cap,live);const node=bundle.node;
        if(!same(current.node,node)||!same(current.payload,bundle.payload)||!same(current.job,bundle.job)||current.job.phase!=='committed-unverified'||current.branch.pendingNodeId!==node.nodeId||current.branch.headNodeId!==node.parentNodeId||current.branch.headSeq!==node.seq-1)throw error('WRITE_CONFLICT','Timeline staged data or head changed before publication');
        requireParent(current,node,parent);
        if(replayContext&&!same(current.replayContext,replayContext))throw error('WRITE_CONFLICT','Replay context changed before publication');
        if(nextBranch.headNodeId!==node.nodeId||nextBranch.headSeq!==node.seq||nextBranch.headResultSha256!==node.resultSha256||nextBranch.headRevision!==current.branch.headRevision+1||nextBranch.revision!==current.branch.revision+1||nextBranch.pendingNodeId!==null||nextJob.phase!=='verified'||nextJob.nodeId!==node.nodeId||nextJob.nodeRecordSha256!==node.recordSha256||nextJob.revision!==2||!unchanged(nextJob,current.job,['phase','revision','verifiedAt','recordSha256'])||!unchanged(nextBranch,current.branch,['pendingNodeId','headNodeId','headSeq','headResultSha256','headRevision','revision','recordSha256']))throw error('WRITE_CONFLICT','Invalid durable timeline publication');
        t.tx.objectStore('jobs').put(nextJob);t.tx.objectStore('branches').put(nextBranch);t.done({published:true});
    }));}
    function close(expected,nextBranch,nextWriter,cap,signal){return transaction('readwrite',signal,t=>t.many(sourceItems(sourceIds(expected)),current=>{
        requireSource(current,expected,cap,null);
        if(nextBranch.status!=='closed'||nextWriter.status!=='closed'||nextBranch.revision!==current.branch.revision+1||nextWriter.revision!==current.writer.revision+1||!unchanged(nextWriter,current.writer,['status','revision','recordSha256'])||!unchanged(nextBranch,current.branch,['status','revision','recordSha256']))throw error('WRITE_CONFLICT','Invalid timeline closure');
        t.tx.objectStore('writers').put(nextWriter);t.tx.objectStore('branches').put(nextBranch);t.done({closed:true});
    }));}
    return Object.freeze({importSnapshot:(r,b,o)=>transferSnapshot(r,b,o,false),verifyImportedSnapshot:(r,b,o)=>transferSnapshot(r,b,o,true),readSnapshot:readSnapshot,name:name,storage:'indexeddb',readBranch:readBranch,readBranchPage:readBranchPage,readSource:readSource,readNode:readNode,readNodeAt:readNodeAt,readReplayContext:readReplayContext,initialize:initialize,initializeFork:initializeFork,stage:stage,publish:publish,close:close});
}
