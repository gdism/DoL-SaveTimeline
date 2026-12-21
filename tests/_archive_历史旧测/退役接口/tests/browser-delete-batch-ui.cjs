// DOM actions in the same newly-owned profile as browser-delete-batch.cjs.
module.exports=async function exerciseBatchDeleteUI(phase,previous){
    const api=window.AutoBackup2Backup,sc=window.SugarCube,stringify=JSON._real_stringify.bind(JSON);
    const el=name=>document.getElementById('ab2-library-'+name),ensure=(value,message)=>{if(!value)throw Error(message);};
    async function settled(){const end=performance.now()+10000;while(el('refresh')?.disabled&&performance.now()<end)await new Promise(resolve=>setTimeout(resolve,20));ensure(el('refresh')&&!el('refresh').disabled,'Batch UI timed out');}
    function filter(value){el('filter').value=value;el('filter').dispatchEvent(new Event('input'));}
    if(phase==='finish'){el('batch-keep').click();el('close').click();return {status:'passed',confirmationCancelled:true,closed:true};}
    ensure(phase==='start','Unknown batch UI phase');
    const before=stringify(sc.State.history),source=await api.readImplicit(previous.remaining[0]),profileId=crypto.randomUUID();
    const extra=await api.storeNativeSave({requestId:crypto.randomUUID(),text:source.value.text,profileRef:{profileId:profileId},sourceBackend:'import',captureRevision:source.value.record.payloadSha256});ensure(extra.ok,'Owned filtered UI seed failed');
    const extraId=extra.value.backupId,allIds=previous.remaining.concat(extraId);
    sc.Dialog.close();for(const id of ['story','ui-bar'])document.getElementById(id).classList.remove('gateBlur');
    document.getElementById('ab2-settings').open=true;el('open').click();await settled();
    ensure(el('batch-confirm').hidden&&el('select-all')&&!el('select-all').checked,'Batch UI was not initially explicit');
    el('select-all').click();ensure(el('batch-count').textContent.includes('已选择 5 条'),'Visible select-all did not select exactly 5');
    el('batch-prepare').click();await settled();
    ensure(!el('batch-confirm').hidden&&allIds.every(id=>el('batch-detail').textContent.includes(id))&&el('batch-detail').textContent.includes('不会撤回'),'Batch confirmation scope absent');
    el('batch-keep').click();ensure(el('batch-confirm').hidden&&el('batch-count').textContent.includes('已选择 0 条'),'Keep did not clear intent');
    for(const id of allIds)ensure((await api.readImplicit(id)).ok,'Keeping batch deleted an entry');
    filter(profileId);el('select-all').click();ensure(el('batch-count').textContent.includes('已选择 1 条'),'Filtered select-all included hidden rows');
    el('batch-prepare').click();await settled();ensure(el('batch-detail').textContent.includes(extraId)&&previous.remaining.every(id=>!el('batch-detail').textContent.includes(id)),'Filtered confirmation included hidden rows');
    let changed=await api.setImplicitPinned({backupId:extraId,expectedRevision:1,pinned:true});ensure(changed.ok,'Owned stale UI pin failed');
    changed=await api.setImplicitPinned({backupId:extraId,expectedRevision:2,pinned:false});ensure(changed.ok,'Owned stale UI unpin failed');
    el('batch-confirm').click();await settled();ensure(el('message').textContent.includes('BATCH_DELETE_REJECTED')&&el('batch-result').textContent.includes('未尝试 1')&&(await api.readImplicit(extraId)).ok,'Stale batch confirmation deleted changed source');
    filter('');el('refresh').click();await settled();el('select-'+extraId).click();el('batch-prepare').click();await settled();
    // Changing filters invalidates a prepared confirmation, even if its target stays visible.
    filter(profileId);ensure(el('batch-confirm').hidden&&el('batch-count').textContent.includes('已选择 0 条'),'Filter kept an old deletion confirmation');
    el('select-all').click();el('batch-prepare').click();await settled();el('batch-confirm').click();await settled();
    ensure(el('batch-result').textContent.includes('已核验删除 1')&&!el('list').querySelector('[data-backup-id="'+extraId+'"]'),'Explicit selected UI deletion did not remove its row');
    for(const id of previous.remaining)ensure((await api.readImplicit(id)).ok,'Filtered deletion harmed hidden row');
    filter('');el('refresh').click();await settled();
    const cancellationTargets=previous.remaining.slice(0,2);for(const id of cancellationTargets)el('select-'+id).click();
    el('batch-prepare').click();await settled();const originalPut=IDBObjectStore.prototype.put;let cancelled=false;
    try{
        IDBObjectStore.prototype.put=function(value,...args){const r=originalPut.call(this,value,...args);if(this.name==='requests'&&this.transaction.db.name==='AutoBackup2.Backup'&&value.deletionReceipt&&!cancelled){cancelled=true;this.transaction.addEventListener('complete',()=>el('batch-cancel').click(),{once:true});}return r;};
        el('batch-confirm').click();await settled();
    }finally{IDBObjectStore.prototype.put=originalPut;}
    ensure(cancelled&&el('message').textContent.includes('CANCELLED')&&el('batch-result').textContent.includes('已核验删除 1')&&el('batch-result').textContent.includes('未尝试 1'),'UI cancel did not preserve partial result');
    ensure(!(await api.readImplicit(cancellationTargets[0])).ok&&(await api.readImplicit(cancellationTargets[1])).ok,'UI cancellation affected wrong targets');
    el('refresh').click();await settled();el('select-'+cancellationTargets[1]).click();el('batch-prepare').click();
    el('close').click();el('open').click();await settled();await new Promise(resolve=>setTimeout(resolve,30));
    ensure(el('batch-confirm').hidden&&el('batch-count').textContent.includes('已选择 0 条')&&!el('message').textContent.includes('清单已回读'),'Closed preparation published into a new dialog');
    el('select-all').click();el('batch-prepare').click();await settled();
    ensure(!el('batch-confirm').hidden&&before===stringify(sc.State.history),'Batch narrow confirmation or game state invalid');
    return {status:'passed',visibleOnlySelection:true,explicitScope:true,keepNoDeletion:true,filteredRowsPreserved:true,staleConfirmationRejected:true,
        filterInvalidatesIntent:true,selectedDeletionVerified:true,cancellationShowsPartial:true,closeGuardsLateResult:true,
        remaining:previous.remaining.filter(id=>id!==cancellationTargets[0]),narrowConfirmationCount:previous.remaining.length-1};
};
