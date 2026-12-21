// Controlled synthetic records in the runner's fresh, task-owned origin only.
module.exports=async function exerciseRepository(phase,previous,mode){
    const api=window.AutoBackup2Backup,sc=window.SugarCube;
    const stringify=JSON._real_stringify.bind(JSON);
    function ensure(value,reason){if(!value)throw new Error(reason);}
    const stateSig=()=>stringify({history:sc.State.history,variables:sc.State.variables,qc:sc.State.qc,index:sc.State.activeIndex,seed:sc.State.prng.seed,pull:sc.State.prng.pull});
    const hash=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),n=>n.toString(16).padStart(2,'0')).join('');
    function fixture(){
        const body=LZString.compressToBase64(stringify({id:sc.Config.saves.id,idx:123,state:{index:1,seed:'owned-test',history:[
            {title:'Start',pull:1,variables:{saveId:54321,value:1}},
            {title:'Start',pull:2,variables:{saveId:54321,value:2,at:['(revive:date)','2020-01-01T00:00:00.000Z']}}
        ]}}));
        const tail={};tail[sc.Story.domId]=body.length;return body+LZString.compressToBase64(stringify(tail));
    }
    const text=fixture(),sha=await hash(text),before=stateSig();
    function input(requestId){return {requestId:requestId,text:text,profileRef:null,sourceBackend:'import',captureRevision:sha};}
    async function raw(action){
        const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('AutoBackup2.Backup',1);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
        try{return await new Promise((resolve,reject)=>{
            const tx=db.transaction(['backups','payloads','requests'],'readwrite');let result;
            tx.oncomplete=()=>resolve(result);tx.onabort=()=>reject(tx.error||new Error('fixture transaction aborted'));
            action(tx,value=>{result=value;});
        });}finally{db.close();}
    }
    if(phase==='start'){
        const beforeDatabases=await indexedDB.databases();
        ensure(!beforeDatabases.some(d=>d.name==='AutoBackup2.Backup'),'Backup database unexpectedly created on startup');
        const requestId=crypto.randomUUID();
        const pair=await Promise.all([api.storeNativeSave(input(requestId)),api.storeNativeSave(input(requestId))]);
        ensure(pair.every(r=>r.ok),'Concurrent same-request writes failed: '+stringify(pair));
        ensure(pair[0].value.backupId===pair[1].value.backupId,'Duplicate record created by concurrent retry');
        const expectedStatus=mode==='combined'?'pending-attachment':'ready';
        ensure(pair[0].value.status===expectedStatus,'Incorrect attachment completion state');
        const conflict=await api.storeNativeSave(Object.assign(input(requestId),{captureRevision:'b'.repeat(64)}));
        ensure(!conflict.ok&&conflict.code==='WRITE_CONFLICT','Different request content did not conflict');
        const secondRequestId=crypto.randomUUID(),second=await api.storeNativeSave(input(secondRequestId));
        ensure(second.ok,'Second independent save failed');
        const page1=await api.listImplicit({limit:1});
        ensure(page1.ok&&page1.value.entries.length===1&&page1.value.nextCursor,'First page not bounded');
        const page2=await api.listImplicit({limit:1,cursor:page1.value.nextCursor});
        ensure(page2.ok&&page2.value.entries.length===1&&!page2.value.nextCursor&&page1.value.entries[0].backupId!==page2.value.entries[0].backupId,'Second page/cursor invalid');
        // Abort the actual production stage transaction after its first queued add.
        const originalAdd=IDBObjectStore.prototype.add;
        let interrupted=false;
        IDBObjectStore.prototype.add=function(value,...rest){
            const request=originalAdd.call(this,value,...rest);
            if(this.transaction.db.name==='AutoBackup2.Backup'&&this.name==='payloads'&&!interrupted){interrupted=true;this.transaction.abort();}
            return request;
        };
        let aborted;
        try{aborted=await api.storeNativeSave(input(crypto.randomUUID()));}finally{IDBObjectStore.prototype.add=originalAdd;}
        ensure(interrupted&&!aborted.ok,'Injected real transaction abort not observed');
        const counts=await raw((tx,done)=>{
            const result={};for(const store of ['backups','payloads','requests']){const r=tx.objectStore(store).count();r.onsuccess=()=>{result[store]=r.result;done(result);};}
        });
        ensure(counts.backups===2&&counts.payloads===2&&counts.requests===2,'Aborted transaction left partial entries');
        const read=await api.readImplicit(pair[0].value.backupId);
        ensure(read.ok&&read.value.text===text,'Stored .save round trip mismatch');
        const payloadId=pair[0].value.payloadId;
        await raw((tx)=>{const s=tx.objectStore('payloads'),r=s.get(payloadId);r.onsuccess=()=>{const p=r.result;p.text+='AAAA';s.put(p);};});
        const corrupted=await api.readImplicit(pair[0].value.backupId);
        const exportCorrupted=await api.prepareNativeExport(pair[0].value.backupId);
        ensure(!corrupted.ok&&!exportCorrupted.ok,'Corrupt payload was returned/exported');
        await raw((tx)=>{const s=tx.objectStore('payloads'),r=s.get(payloadId);r.onsuccess=()=>{const p=r.result;p.text=text;s.put(p);};});
        // Seed the exact persisted state left by interruption between stage and publication.
        await raw((tx)=>{const s=tx.objectStore('backups'),r=s.get(second.value.backupId);r.onsuccess=()=>{const b=r.result;b.status='staged';b.revision=0;delete b.verifiedAt;s.put(b);};});
        const stagedRead=await api.readImplicit(second.value.backupId);
        ensure(stagedRead.code==='RECOVERY_PENDING','Staged record exposed as usable');
        const prepared=await api.prepareNativeExport(pair[0].value.backupId);
        ensure(prepared.ok,'Prepare valid native export failed');
        const blocked=api.requestNativeDownload(prepared.value.handle);
        ensure(blocked.code==='USER_ACTION_REQUIRED','Background download unexpectedly accepted');
        const button=document.createElement('button');button.id='ab2-owned-download';button.textContent='Owned test download';
        Object.assign(button.style,{position:'fixed',left:'20px',top:'20px',width:'220px',height:'60px',zIndex:'2147483647'});
        button.onclick=()=>{
            if(mode!=='combined'){
                window.__ab2DownloadReceipt=api.requestNativeDownload(prepared.value.handle);
                return;
            }
            const prior=Object.getOwnPropertyDescriptor(navigator,'userActivation');
            Object.defineProperty(navigator,'userActivation',{configurable:true,value:undefined});
            try { window.__ab2DownloadReceipt=api.requestNativeDownload(prepared.value.handle); }
            finally {
                if(prior)Object.defineProperty(navigator,'userActivation',prior);
                else delete navigator.userActivation;
            }
        };document.body.appendChild(button);
        window.__ab2DownloadHandle=prepared.value.handle;
        ensure(before===stateSig(),'Repository operations mutated game state');
        const databasesAfter=await indexedDB.databases();
        const timelineVersion=list=>list.find(d=>d.name==='AutoBackup2.Timeline')?.version;
        const priorTimeline=timelineVersion(beforeDatabases);
        ensure(mode==='combined'||priorTimeline===undefined,'Unexpected preexisting TimelineDB in backup-only');
        ensure(timelineVersion(databasesAfter)===priorTimeline,'TimelineDB presence or version changed during repository test');
        return {status:'passed',priorTimeline:priorTimeline??null,requestId:requestId,backupId:pair[0].value.backupId,secondRequestId:secondRequestId,secondBackupId:second.value.backupId,
            expectedStatus:expectedStatus,sha256:sha,byteCount:new TextEncoder().encode(text).length,filename:prepared.value.filename,
            concurrency:'single-record',abortCounts:counts,corruptReadRejected:true,corruptExportRejected:true,stagedReadRejected:true,gameUnchanged:true};
    }
    if(phase==='resume'){
        const staged=await api.listImplicit({limit:10});
        ensure(staged.ok&&staged.value.entries.find(e=>e.backupId===previous.secondBackupId)?.status==='staged','Reload automatically published or lost staged entry');
        const original=await api.readImplicit(previous.backupId);
        ensure(original.ok&&await hash(original.value.text)===previous.sha256,'Published payload did not survive reload');
        const resumed=await api.storeNativeSave(input(previous.secondRequestId));
        ensure(resumed.ok&&resumed.value.backupId===previous.secondBackupId&&resumed.value.status===previous.expectedStatus,'Explicit staged retry did not reuse original');
        const final=await api.listImplicit({limit:10});
        ensure(final.ok&&final.value.entries.length===2,'Retry/reload duplicated backup');
        ensure(before===stateSig(),'Resume mutated game state');
        return {status:'passed',sameBackupId:resumed.value.backupId,publishedState:resumed.value.status,total:2,noAutomaticReplay:true,gameUnchanged:true};
    }
    throw new Error('Unknown repository test phase');
};
