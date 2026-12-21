module.exports=async function exerciseLibrary(phase,batch){
    const api=window.AutoBackup2Backup,sc=window.SugarCube,stringify=JSON._real_stringify.bind(JSON);
    const el=name=>document.getElementById('ab2-library-'+name);
    function ensure(value,message){if(!value)throw Error(message);}
    async function wait(check){const end=performance.now()+8000;while(!check()&&performance.now()<end)await new Promise(resolve=>setTimeout(resolve,20));ensure(check(),'Library UI operation timed out');}
    const signature=()=>stringify({history:sc.State.history,variables:sc.State.variables,index:sc.State.activeIndex,qc:sc.State.qc});
    if(phase==='seed'){
        if(batch===0){
            ensure(document.getElementById('ab2-settings')?.contains(el('open'))&&!document.getElementById('ab2-settings').open&&!el('dialog'),'Manager is not a lazy second-level entry');
            const list=await api.listImplicit({limit:100}),read=await api.readImplicit(list.value.entries[0].backupId);ensure(read.ok,'Owned seed source missing');
            window.__ab2LibraryFixture={text:read.value.text,sha:read.value.record.payloadSha256,profileId:crypto.randomUUID(),before:signature()};
        }
        const fixture=window.__ab2LibraryFixture;
        for(let n=batch*25;n<(batch+1)*25;n++){
            const saved=await api.storeNativeSave({requestId:crypto.randomUUID(),text:fixture.text,profileRef:n%2?null:{profileId:fixture.profileId},sourceBackend:'import',captureRevision:fixture.sha});
            ensure(saved.ok,'Owned paginated fixture write failed');
        }
        return {batch:batch,created:25};
    }
    if(phase==='page'){
        const fixture=window.__ab2LibraryFixture;
        const create=URL.createObjectURL.bind(URL),revoke=URL.revokeObjectURL.bind(URL),active=new Set();let created=0;
        URL.createObjectURL=blob=>{const url=create(blob);active.add(url);created++;return url;};
        URL.revokeObjectURL=url=>{active.delete(url);return revoke(url);};
        window.__ab2LibraryURLs={active:active,count:()=>created,restore:()=>{URL.createObjectURL=create;URL.revokeObjectURL=revoke;}};
        sc.Dialog.close();for(const id of ['story','ui-bar'])document.getElementById(id).classList.remove('gateBlur');
        document.getElementById('ab2-settings').open=true;el('open').click();await wait(()=>el('refresh')&&!el('refresh').disabled);
        ensure(el('dialog').open&&el('list').querySelectorAll('fieldset').length===100&&!el('more').disabled,'First page or next page invalid');
        el('more').click();await wait(()=>!el('refresh').disabled);ensure(el('list').querySelectorAll('fieldset').length===102&&el('more').disabled,'Pagination duplicated or omitted records');
        el('filter').value=fixture.profileId;el('filter').dispatchEvent(new Event('input'));
        ensure(el('list').querySelectorAll('fieldset').length===50,'Loaded-page profile filter mismatch');
        el('reason').value='manual';el('reason').dispatchEvent(new Event('change'));ensure(el('list').querySelectorAll('fieldset').length===50,'Reason filter mismatch');
        const id=el('list').querySelector('fieldset').dataset.backupId;
        const view=()=>document.getElementById('ab2-library-view-'+id).click();view();await wait(()=>!el('refresh').disabled);
        ensure(el('detail').textContent.includes('正常存档主体已回读')&&!el('pin').disabled,'Detail did not verify body');
        el('pin').click();await wait(()=>!el('refresh').disabled);ensure(el('pin').textContent==='取消固定','UI pin did not persist');
        const external=await api.setImplicitPinned({backupId:id,expectedRevision:2,pinned:false});ensure(external.ok,'Owned concurrent update failed');
        el('pin').click();await wait(()=>!el('refresh').disabled);ensure(el('message').textContent.includes('WRITE_CONFLICT')&&el('pin').disabled,'UI overwrote stale details');
        view();await wait(()=>!el('refresh').disabled);el('pin').click();await wait(()=>!el('refresh').disabled);
        ensure(el('pin').textContent==='取消固定','UI did not recover after details refresh');
        // Close while preparation is pending: late object URLs must be released.
        const count=created;el('prepare').click();el('close').click();
        await wait(()=>created>count&&active.size===0);ensure(!el('dialog'),'Closed manager remained mounted');
        el('open').click();await wait(()=>el('refresh')&&!el('refresh').disabled);
        const current=document.getElementById('ab2-library-view-'+id);ensure(current,'Pinned selected record not on fresh first page');current.click();await wait(()=>!el('refresh').disabled);
        el('prepare').click();await wait(()=>!el('refresh').disabled&&!el('download').disabled);
        ensure(active.size===1,'Prepared handle not retained exactly once');
        const read=await api.readImplicit(id);ensure(read.ok&&read.value.record.pinned,'UI final fixed state missing');
        ensure(fixture.before===signature(),'Management UI changed native state');
        window.__ab2LibrarySelected=id;
        return {status:'passed',backupId:id,filename:id+'.save',sha256:read.value.record.payloadSha256,byteCount:read.value.record.payloadBytes,
            pageSize:100,total:102,filtered:50,staleDetailsRejected:true,lateURLReleased:true,pinVerified:true,gameUnchanged:true};
    }
    if(phase==='downloaded'){
        ensure(el('message').textContent.includes('已请求浏览器下载')&&el('message').textContent.includes('确认落盘'),'Manager claimed disk success or no download');
        el('close').click();ensure(window.__ab2LibraryURLs.active.size===0,'Closing manager leaked URL');
        window.__ab2LibraryURLs.restore();ensure(window.__ab2LibraryFixture.before===signature(),'Download changed native state');
        return {status:'passed',releasedOnClose:true,gameUnchanged:true};
    }
    throw Error('Unknown library phase');
};
