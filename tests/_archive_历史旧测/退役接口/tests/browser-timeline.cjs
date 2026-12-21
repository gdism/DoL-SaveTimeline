// Actual native steps, IndexedDB faults and process-restart reconstruction.
module.exports=async function exerciseTimeline(phase,previous){
    const api=window.AutoBackup2Rewind,ensure=(v,m)=>{if(!v)throw Error(m);},rawStringify=JSON._real_stringify.bind(JSON),sc=window.SugarCube;
    const name='AutoBackup2.Timeline',tables=['profiles','branches','writers','nodes','payloads','jobs','replayContexts'];
    const hash=async wire=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(wire))),n=>n.toString(16).padStart(2,'0')).join('');
    async function raw(table,id,action){
        const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(name);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
        try{return await new Promise((resolve,reject)=>{const tx=db.transaction([table],action?'readwrite':'readonly'),store=tx.objectStore(table);let result;
            tx.oncomplete=()=>resolve(result);tx.onabort=()=>reject(tx.error||Error('Owned timeline fixture transaction aborted'));
            const r=id===null?store.getAll():store.get(id);r.onsuccess=()=>{try{result=r.result;if(action)action(result,store);}catch(error){tx.abort();reject(error);}};
        });}finally{db.close();}
    }
    if(!api){ensure(window.AutoBackup2Backup.createTimelineSource===undefined&&!(await indexedDB.databases()).some(db=>db.name===name),'Backup-only enabled TimelineDB');return {status:'passed',restartRequired:false,rewindAbsent:true};}
    if(phase==='resume'){
        ensure(window.__ab2TimelineCacheProbe===undefined,'Old JavaScript document still active');
        const history=sc.State.history,active=sc.State.variables,beforeMoment=api.captureMoment();ensure(beforeMoment.ok,'New game moment unavailable');
        const originalGet=IDBObjectStore.prototype.get,originalIndex=IDBIndex.prototype.get,payloadReads=[],indexReads=[];let reconstructed;
        try{
            IDBObjectStore.prototype.get=function(key){if(this.transaction.db.name===name&&this.name==='payloads')payloadReads.push(key);return originalGet.call(this,key);};
            IDBIndex.prototype.get=function(key){if(this.objectStore.transaction.db.name===name&&this.name==='byBranchSeq')indexReads.push(Array.isArray(key)?[...key]:key);return originalIndex.call(this,key);};
            reconstructed=await api.readTimelineNode(previous.targetNodeId);
        }finally{IDBObjectStore.prototype.get=originalGet;IDBIndex.prototype.get=originalIndex;}
        ensure(reconstructed.ok&&reconstructed.value.dependencyClosureVerified&&!reconstructed.value.cacheUsed,'Restart could not reconstruct persistent dependency closure: '+rawStringify(reconstructed));
        const value=reconstructed.value;ensure(await hash(value.wire)===previous.targetSha256&&value.resultSha256===previous.targetSha256,'Restart reconstructed another complete moment');
        ensure(value.bodyReads===3&&value.trace.length===3&&value.trace[0].kind==='anchor'&&value.trace.slice(1).every(row=>row.kind==='delta'&&row.via==='branch-seq-index'),'Target did not require anchor and both persistent deltas');
        ensure(rawStringify(payloadReads)===rawStringify(value.trace.map(row=>row.nodeId))&&indexReads.length===2,'Claimed reconstruction trace differs from actual IndexedDB reads');
        ensure((await raw('nodes',previous.targetNodeId)).kind==='delta'&&(await raw('payloads',previous.targetNodeId)).wire!==value.wire,'Target has a direct full snapshot shortcut');
        const allHeaders=await raw('nodes',null),anchorIds=new Set(allHeaders.filter(row=>row.kind==='anchor').map(row=>row.nodeId));
        for(const table of ['profiles','branches','writers','nodes','jobs'])ensure((await raw(table,null)).every(row=>!Object.hasOwn(row,'wire')),'A metadata table stored a hidden full body');
        const anchorPayloads=(await raw('payloads',null)).filter(row=>anchorIds.has(row.nodeId));
        for(const body of anchorPayloads)ensure(await hash(body.wire)!==previous.targetSha256,'Target complete body was stored as another anchor cache');
        const contextRows=await raw('replayContexts',null);for(const row of contextRows){const value=JSON._real_parse(row.wire);for(const wire of [...value.native.prefixFrames,...value.native.futureFrames])ensure(await hash(wire)!==previous.targetSha256,'Target body hidden in a replay context frame');}
        const context=await api.readTimelineReplayContext(previous.rootNodeId);ensure(context.ok&&context.value.payloadSha256===previous.replayContextSha256,'Persistent root context missing after process restart');
        const oldWriter=await api.initializeTimelineSource(previous.writer),oldCapture=await api.appendTimelineCapture(previous.writer,previous.capture);
        ensure(oldWriter.code==='OPERATION_INVALID'&&oldCapture.code==='OPERATION_INVALID','Restart adopted an old writer or capture from copied IDs');
        let metadataReads=0;try{IDBObjectStore.prototype.get=function(key){if(this.transaction.db.name===name&&this.name==='payloads')metadataReads++;return originalGet.call(this,key);};const inspected=await api.inspectTimelineNode(previous.targetNodeId);ensure(inspected.ok&&inspected.value.payloadRead===false&&inspected.value.verifiedAtCommit,'Metadata inspection failed');}
        finally{IDBObjectStore.prototype.get=originalGet;}
        ensure(metadataReads===0,'Metadata inspection read a full payload');
        ensure(history===sc.State.history&&active===sc.State.variables&&api.captureMoment().value.wire===beforeMoment.value.wire,'Readonly reconstruction changed the native game moment or references');
        const fresh=api.createTimelineSource();ensure(fresh.ok&&fresh.value.profileId!==previous.profileId&&fresh.value.writerId!==previous.writerId&&!fresh.value.initialized,'New owner silently joined the old unbound profile');
        await api.closeTimelineWriter(fresh.value.writer);api.dispose();
        return {status:'passed',cacheFreePersistentReconstruction:true,actualPayloadReads:payloadReads,actualIndexReads:indexReads,trace:value.trace,bodyReads:value.bodyReads,targetSha256:value.resultSha256,
            oldWriterNotAdopted:true,newSourceIsolated:true,metadataReadsNoBody:true,targetIsDelta:true,noTargetFullBodyCache:true,nativeReferencesUnchanged:true,identity:'observed-source-unbound'};
    }
    ensure(phase==='start','Unknown timeline phase');ensure(!(await indexedDB.databases()).some(db=>db.name===name),'Timeline library opened at startup');
    sc.Engine.play('Start2');for(let i=0;i<4;i++)sc.Engine.play('Orphanage Intro');sc.State.goTo(3);sc.Engine.show();
    for(let i=0;i<100&&!sc.State.variables.weatherObj?.starSeed;i++)await new Promise(resolve=>setTimeout(resolve,20));
    ensure(sc.State.variables.weatherObj?.starSeed&&document.querySelectorAll('#passages .error').length===0,'Current native source not healthy');
    const source=api.createTimelineSource({captureReplayContext:true});ensure(source.ok&&!source.value.initialized,'Source did not synchronously fix the initial moment');const writer=source.value.writer,captures=[source.value.initialCapture],captureMs=[source.value.initialCapture.captureMs];
    ensure(!(await indexedDB.databases()).some(db=>db.name===name),'Source capture created storage before explicit initialization');
    ensure((await api.appendTimelineCapture(writer,captures[0].capture)).code==='SOURCE_NOT_INITIALIZED','Uninitialized source published a node');
    const originalPut=IDBObjectStore.prototype.put,originalTransaction=IDBDatabase.prototype.transaction;let initializationAborted=false,initializing;
    try{
        IDBObjectStore.prototype.put=function(value,...args){const r=originalPut.call(this,value,...args);if(this.transaction.db.name===name&&this.name==='profiles'&&!initializationAborted){initializationAborted=true;this.transaction.abort();}return r;};
        initializing=api.initializeTimelineSource(writer);
        // Every intermediate moment is independent before the first asynchronous source write completes.
        for(let i=1;i<=12;i++){sc.Engine.play(sc.State.passage);const captured=api.captureTimelineMoment(writer,{anchor:i===4||i===8});ensure(captured.ok,'Native moment admission failed: '+rawStringify(captured));captures.push(captured.value);captureMs.push(captured.value.captureMs);}
        const failed=await initializing;ensure(initializationAborted&&!failed.ok&&!failed.details.committed,'Initialization abort claimed a committed source');
    }finally{IDBObjectStore.prototype.put=originalPut;}
    for(const table of tables)ensure((await raw(table,null)).length===0,'Initialization abort left partial '+table);
    const initialized=await api.initializeTimelineSource(writer);ensure(initialized.ok&&initialized.value.verified,'Explicit same-source initialization retry failed');
    const expected=[];for(const captured of captures){const frozen=await api.readCapturedTimelineMoment(writer,captured.capture);ensure(frozen.ok,'Independent captured moment lost');expected.push(await hash(frozen.value.wire));}
    const state=await api.inspectTimelineSource(writer),{recordSha256,...branchBody}=state.value.durableBranch;branchBody.revision++;const bumped=Object.assign({},branchBody,{recordSha256:await hash(rawStringify(branchBody))});let drifted=false,conflicted;
    try{
        IDBDatabase.prototype.transaction=function(stores,mode,...args){
            if(this.name===name&&mode==='readwrite'&&!drifted){drifted=true;const tx=originalTransaction.call(this,['branches'],'readwrite');tx.objectStore('branches').put(bumped);}
            return originalTransaction.call(this,stores,mode,...args);
        };
        conflicted=await api.appendTimelineCapture(writer,captures[0].capture);
    }finally{IDBDatabase.prototype.transaction=originalTransaction;}
    ensure(drifted&&conflicted.code==='WRITE_CONFLICT'&&!conflicted.details.committed&&(await raw('nodes',null)).length===0,'Real head revision/CAS drift was overwritten');
    const receipts=[],commitMs=[];let nodeAbort=false,publishAbort=false,cancelled=false,ancestorRejected=false;
    for(let i=0;i<captures.length;i++){
        const capture=captures[i];
        if(i===1){
            let result;try{IDBObjectStore.prototype.put=function(value,...args){const r=originalPut.call(this,value,...args);if(this.transaction.db.name===name&&this.name==='payloads'&&!nodeAbort){nodeAbort=true;this.transaction.abort();}return r;};result=await api.appendTimelineCapture(writer,capture.capture);}
            finally{IDBObjectStore.prototype.put=originalPut;}
            const info=await api.inspectTimelineSource(writer);ensure(nodeAbort&&!result.ok&&!result.details.committed&&info.value.durableBranch.headSeq===1&&info.value.durableBranch.pendingNodeId===null&&(await raw('nodes',null)).length===1&&(await raw('payloads',null)).length===1&&(await raw('jobs',null)).length===1,'Node transaction abort left a partial frontier');
        }
        if(i===2){
            let result;try{IDBObjectStore.prototype.put=function(value,...args){const r=originalPut.call(this,value,...args);if(this.transaction.db.name===name&&this.name==='jobs'&&value.phase==='verified'&&value.nodeId===capture.nodeId&&!publishAbort){publishAbort=true;this.transaction.abort();}return r;};result=await api.appendTimelineCapture(writer,capture.capture);}
            finally{IDBObjectStore.prototype.put=originalPut;}
            const info=await api.inspectTimelineSource(writer),unavailable=await api.readTimelineNode(capture.nodeId);ensure(publishAbort&&!result.ok&&result.details.committed&&!result.details.publicationCommitted&&info.value.durableBranch.headSeq===2&&info.value.durableBranch.pendingNodeId===capture.nodeId&&unavailable.code==='NODE_NOT_VERIFIED','Failed publication became a normal target');
        }
        if(i===3){
            const controller=new AbortController();let result;try{IDBObjectStore.prototype.put=function(value,...args){const r=originalPut.call(this,value,...args);if(this.transaction.db.name===name&&this.name==='payloads'&&value.nodeId===capture.nodeId&&!cancelled){cancelled=true;this.transaction.addEventListener('complete',()=>controller.abort(),{once:true});}return r;};result=await api.appendTimelineCapture(writer,capture.capture,{signal:controller.signal});}
            finally{IDBObjectStore.prototype.put=originalPut;}
            ensure(cancelled&&result.code==='CANCELLED'&&result.details.committed&&!(await api.readTimelineNode(capture.nodeId)).ok,'Late cancellation hid or published the staged node');
        }
        if(i===10){
            const anchorId=receipts[8].nodeId,original=await raw('payloads',anchorId);await raw('payloads',anchorId,(row,table)=>table.put(Object.assign({},row,{wire:row.wire+' '})));
            const result=await api.appendTimelineCapture(writer,capture.capture),state=await api.inspectTimelineSource(writer);
            ancestorRejected=result.code==='HASH_MISMATCH'&&result.details.committed&&!result.details.publicationCommitted&&state.value.durableBranch.headSeq===10&&state.value.durableBranch.pendingNodeId===capture.nodeId;
            ensure(ancestorRejected,'New descendant was published against a currently damaged dependency closure');await raw('payloads',anchorId,(row,table)=>table.put(original));
        }
        const start=performance.now(),appended=await api.appendTimelineCapture(writer,capture.capture);commitMs.push(performance.now()-start);
        ensure(appended.ok&&appended.value.verified&&appended.value.resultSha256===expected[i],'Captured intermediate node '+(i+1)+' failed verified publication: '+rawStringify(appended));receipts.push(appended.value);
    }
    const final=await api.inspectTimelineSource(writer);ensure(final.value.captured===13&&final.value.lastCommittedSeq===13&&final.value.lastVerifiedSeq===13&&final.value.pending.length===0&&final.value.durableBranch.headSeq===13,'Captured/committed/verified frontiers differ');
    ensure((await raw('nodes',null)).length===13&&(await raw('payloads',null)).length===13&&(await raw('jobs',null)).length===13,'Retry duplicated or omitted intermediate nodes');
    const history=sc.State.history,active=sc.State.variables,before=api.captureSessionSnapshot();ensure(before.ok,'Readonly native comparison unavailable');
    for(let i=0;i<receipts.length;i++){const result=await api.readTimelineNode(receipts[i].nodeId);ensure(result.ok&&await hash(result.value.wire)===expected[i],'Persisted intermediate target '+(i+1)+' differs');}
    ensure(history===sc.State.history&&active===sc.State.variables&&api.captureSessionSnapshot().value.wire===before.value.wire,'Timeline IO changed current native state');
    const badId=receipts[1].nodeId,original=await raw('payloads',badId);await raw('payloads',badId,(value,table)=>table.put(Object.assign({},value,{wire:value.wire+' '})));
    ensure((await api.readTimelineNode(receipts[2].nodeId)).code==='HASH_MISMATCH','Bad dependency was silently accepted');
    ensure((await api.readTimelineNode(receipts[7].nodeId)).ok,'One bad dependency invalidated a later independent anchor');await raw('payloads',badId,(value,table)=>table.put(original));
    const second=api.createTimelineSource();ensure(second.ok&&second.value.profileId!==source.value.profileId,'Same source/save ID/content was automatically merged');
    ensure((await api.initializeTimelineSource({...writer})).code==='OPERATION_INVALID'&&(await api.appendTimelineCapture(second.value.writer,captures[0].capture)).code==='OPERATION_INVALID','Copied IDs or another writer claimed a capture');
    ensure((await api.initializeTimelineSource(second.value.writer)).ok,'Second isolated source failed');const secondReceipt=await api.appendTimelineCapture(second.value.writer,second.value.initialCapture.capture);
    ensure(secondReceipt.ok&&secondReceipt.value.resultSha256===expected[12],'Same observed moment was not independently isolated');await api.closeTimelineWriter(second.value.writer);
    const gap=api.createTimelineSource();ensure(gap.ok,'Gap source failed');sc.Engine.play(sc.State.passage);sc.Engine.play(sc.State.passage);ensure(api.captureTimelineMoment(gap.value.writer).code==='CAPTURE_GAP','Missed native intermediate was hidden');await api.closeTimelineWriter(gap.value.writer);
    const fork=api.createTimelineSource();ensure(fork.ok,'Fork source failed');sc.State.goTo(sc.State.activeIndex-1);sc.Engine.show();ensure(api.captureTimelineMoment(fork.value.writer).code==='BRANCH_REQUIRED','Native old-frame activation was appended as normal continuation');await api.closeTimelineWriter(fork.value.writer);
    const current=api.captureSessionSnapshot();ensure(current.ok,'Current source comparison unavailable');const native=JSON._real_parse(current.value.wire);
    for(const wire of native.native.frames)ensure(await hash(wire)!==expected[2],'Selected persistent target still available as a native full frame shortcut');
    const summary={status:'passed',restartRequired:true,profileId:source.value.profileId,writerId:source.value.writerId,writer:writer,capture:captures[2].capture,targetNodeId:receipts[2].nodeId,targetSha256:expected[2],rootNodeId:receipts[0].nodeId,replayContextSha256:(await raw('replayContexts',receipts[0].nodeId)).payloadSha256,anchorNodeIds:receipts.filter(r=>r.kind==='anchor').map(r=>r.nodeId),
        nativeFramesRetained:sc.State.history.length,captured:13,committed:13,verified:13,initializationAtomicAbort:true,headCASConflict:true,nodeAtomicAbort:true,publishAbortStaysUnverified:true,cancelAfterStageKeepsFacts:true,
        everyIntermediateExact:true,ancestorDamageRefusedBeforePublication:ancestorRejected,independentAnchorUnaffected:true,identicalContentProfilesIsolated:true,forgedWriterRefused:true,gapRefused:true,forkRequired:true,sourceReferencesUnchanged:true,captureMs:captureMs,commitMs:commitMs,
        automaticRecorder:false,payloadRows:(await raw('payloads',null)).length,identity:'observed-source-unbound'};
    window.__ab2TimelineCacheProbe=true;api.dispose();ensure((await api.readTimelineNode(summary.targetNodeId)).code==='MODULE_DISPOSED','Disposed reader still active');return summary;
};
