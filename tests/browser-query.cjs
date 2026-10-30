// Full-library queries over task-owned synthetic backups in a new origin only.
module.exports=async function exerciseQuery(phase,batch){
    const api=window.AutoBackup2Backup,sc=window.SugarCube,stringify=JSON._real_stringify.bind(JSON),el=name=>document.getElementById('ab2-library-'+name);
    function ensure(value,message){if(!value)throw Error(message);}
    async function wait(check){const end=performance.now()+15000;while(!check()&&performance.now()<end)await new Promise(resolve=>setTimeout(resolve,20));ensure(check(),'Query UI operation timed out');}
    const signature=()=>stringify({history:sc.State.history,variables:sc.State.variables,qc:sc.State.qc,index:sc.State.activeIndex});
    async function raw(id,action){
        const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('AutoBackup2.Backup',1);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
        try{return await new Promise((resolve,reject)=>{const tx=db.transaction(['backups'],'readwrite'),store=tx.objectStore('backups');let result;
            tx.oncomplete=()=>resolve(result);tx.onabort=()=>reject(tx.error||Error('Owned metadata transaction aborted'));
            const r=store.get(id);r.onsuccess=()=>{try{const record=r.result;result=action(record);store.put(record);}catch(error){tx.abort();reject(error);}};
        });}finally{db.close();}
    }
    if(phase==='seed'){
        if(batch===0){
            ensure(!(await indexedDB.databases()).some(db=>db.name==='AutoBackup2.Backup'),'Query startup opened backup DB');
            const body=LZString.compressToBase64(stringify({id:sc.Config.saves.id,idx:123,state:{index:1,seed:'owned-query',history:[
                {title:'Start',pull:1,variables:{saveId:224466,value:1}},{title:'Start',pull:2,variables:{saveId:224466,value:2}}
            ]}})),tail={};tail[sc.Story.domId]=body.length;
            const text=body+LZString.compressToBase64(stringify(tail)),sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),n=>n.toString(16).padStart(2,'0')).join('');
            const fixture=window.__ab2Query={text:text,sha:sha,profileId:crypto.randomUUID(),before:signature()};
            const saved=await api.storeNativeSave({requestId:crypto.randomUUID(),text:text,profileRef:{profileId:fixture.profileId},sourceBackend:'import',captureRevision:sha});
            ensure(saved.ok,'Oldest owned matching backup failed');fixture.targetId=saved.value.backupId;
        }
        const fixture=window.__ab2Query;let created=0;
        for(let n=batch*25;n<Math.min(510,(batch+1)*25);n++){
            const saved=await api.storeNativeSave({requestId:crypto.randomUUID(),text:fixture.text,profileRef:null,sourceBackend:'import',captureRevision:fixture.sha});
            ensure(saved.ok,'Owned query filler backup failed');fixture.newestId=saved.value.backupId;created++;
        }
        return {batch:batch,created:created};
    }
    if(phase==='query'){
        const fixture=window.__ab2Query;sc.Dialog.close();for(const id of ['story','ui-bar'])document.getElementById(id).classList.remove('gateBlur');
        document.getElementById('ab2-settings').open=true;el('open').click();await wait(()=>el('refresh')&&!el('refresh').disabled);
        ensure(el('list').querySelectorAll('fieldset').length===100&&!document.getElementById('ab2-library-view-'+fixture.targetId),'Oldest target unexpectedly in ordinary first page');
        el('filter').value=fixture.profileId;el('filter').dispatchEvent(new Event('input'));ensure(el('list').querySelectorAll('fieldset').length===0,'Local filter unexpectedly queried the whole library');
        el('query').click();await wait(()=>!el('query').disabled);
        ensure(el('list').querySelectorAll('fieldset').length===0&&!el('more').disabled&&el('list').textContent.includes('累计扫描 500')&&el('list').textContent.includes('本批为空不表示全库无匹配'),'Empty bounded query was mislabeled as whole-library absence');
        el('more').click();await wait(()=>!el('query').disabled);
        ensure(el('list').querySelectorAll('fieldset').length===1&&el('more').disabled&&el('list').textContent.includes('累计扫描 511'),'Query did not reach the oldest match beyond 500');
        document.getElementById('ab2-library-view-'+fixture.targetId).click();await wait(()=>!el('query').disabled);ensure(el('detail').textContent.includes('正常存档主体已回读'),'Queried detail not independently validated');
        el('filter').value='';el('filter').dispatchEvent(new Event('input'));
        ensure(el('more').disabled&&el('refresh').disabled&&el('list').textContent.includes('仍显示上次结果'),'Changed filters silently reused an old query');
        el('query').click();await wait(()=>!el('query').disabled);
        const found=[];let pages=0;
        do{
            found.push(...Array.from(el('list').querySelectorAll('fieldset'),item=>item.dataset.backupId));pages++;
            if(el('more').disabled)break;el('more').click();await wait(()=>!el('query').disabled);
        }while(pages<7);
        ensure(pages===6&&found.length===511&&new Set(found).size===511&&el('more').disabled,'Full query hit the ordinary 500-display cap or duplicated/skipped records');
        // A corrupt nonmatching record must fail, rather than disappear from a filtered result.
        await raw(fixture.newestId,record=>{record.payloadBytes++;});el('filter').value=fixture.profileId;el('filter').dispatchEvent(new Event('input'));el('query').click();await wait(()=>!el('query').disabled);
        ensure(el('message').textContent.includes('HASH_MISMATCH')&&!el('list').textContent.includes('已遍历到查询末尾'),'Corrupt metadata was silently skipped or declared an empty query');
        await raw(fixture.newestId,record=>{record.payloadBytes--;});el('query').click();await wait(()=>!el('query').disabled);
        const oldRecord=await raw(fixture.newestId,record=>{const snapshot=structuredClone(record);delete record.createdAt;return snapshot;});
        const missingIndex=await api.queryImplicit({limit:100,profileText:fixture.profileId,reason:null});ensure(missingIndex.code==='INDEX_INCOMPLETE','Missing indexed metadata was silently omitted');
        await raw(fixture.newestId,record=>{for(const key of Object.keys(record))delete record[key];Object.assign(record,oldRecord);});
        const first=await api.queryImplicit({limit:1,profileText:'',reason:null});ensure(first.ok&&first.value.nextCursor,'Owned query cursor missing: '+stringify(first));
        const stale=await api.queryImplicit({limit:1,profileText:fixture.profileId,reason:null,cursor:first.value.nextCursor});ensure(stale.code==='QUERY_CHANGED','Changed filter accepted a stale cursor');
        const c=new AbortController();c.abort();const cancelled=await api.queryImplicit({limit:100,profileText:'',reason:null},{signal:c.signal});ensure(cancelled.code==='CANCELLED','Cancelled query returned success');
        el('normal').click();await wait(()=>!el('query').disabled);el('filter').value='';el('filter').dispatchEvent(new Event('input'));
        ensure(el('list').querySelectorAll('fieldset').length===100&&el('normal').hidden,'Return to ordinary paging failed');
        el('filter').value=fixture.profileId;el('filter').dispatchEvent(new Event('input'));el('query').click();await wait(()=>!el('query').disabled);
        el('more').click();await wait(()=>!el('query').disabled);ensure(el('list').querySelectorAll('fieldset').length===1&&el('more').disabled,'Final queried view unavailable for screenshot');
        ensure(signature()===fixture.before&&!(await indexedDB.databases()).some(db=>db.name==='AutoBackup2.Timeline'),'Query changed game or opened TimelineDB');
        return {ownedRecords:511,boundedEmptyScan:500,targetBeyondLoadedPages:true,fullQueryPages:pages,uniqueResults:511,corruptMetadataExplicit:true,missingIndexExplicit:true,changedCursorRejected:true,cancelledQueryRejected:true,ordinaryModeRestored:true,gameUnchanged:true};
    }
    throw Error('Unknown query fixture phase');
};
