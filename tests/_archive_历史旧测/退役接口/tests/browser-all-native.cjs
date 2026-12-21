// New check-game profile only: native-slot fixtures plus a synthetic 125-moment current source.
module.exports=async function exerciseAllNative(phase,batch,mode,total=105,includeRecords=false){
    const api=window.AutoBackup2Backup,sc=window.SugarCube,stringify=JSON._real_stringify.bind(JSON);
    const ensure=(value,reason)=>{if(!value)throw Error(reason);};
    const signature=()=>stringify({history:sc.State.history,variables:sc.State.variables,index:sc.State.activeIndex,qc:sc.State.qc,seed:sc.State.prng.seed,pull:sc.State.prng.pull});
    const nativeSlots=async()=>stringify({saves:await idb.getAllSaves(),details:await idb.getSaveDetails(),legacy:sc.storage.get('saves')});
    if(phase==='seed'){
        if(batch===0){
            ensure(!(await indexedDB.databases()).some(db=>db.name==='AutoBackup2.Backup'),'Collector startup opened the library');
            const passage='AutoBackupOwnedAllNative',element=document.createElement('tw-passagedata');element.setAttribute('tags','');element.textContent='Owned inert source';
            ensure(sc.Story.add(new (sc.Story.get('Start').constructor)(passage,element)),'Owned all-native passage registration failed');
            sc.State.unmarshalForSave({history:Array.from({length:125},(_,n)=>({title:passage,pull:n+1,variables:{saveId:998877,value:n,ironmanmode:false}})),index:124,idx:1,seed:'owned-all-native',expired:[]});
            const source=await api.readSlot({backend:'idb',kind:'manual',id:'1'});ensure(source.ok,'Owned source slot unavailable');
            const f=window.__ab2AllNative={text:source.value.text,revision:source.value.revision,ids:[],total:total,beforeSlots:await nativeSlots(),onSave:0,onLoad:0};
            f.saved=()=>f.onSave++;f.loaded=()=>f.onLoad++;sc.Save.onSave.add(f.saved);sc.Save.onLoad.add(f.loaded);
        }
        const f=window.__ab2AllNative;
        for(let n=batch*20;n<Math.min(total,(batch+1)*20);n++){
            const result=await api.storeNativeSave({requestId:crypto.randomUUID(),text:f.text,profileRef:null,sourceBackend:'idb',
                sourceSlotRef:{backend:'idb',kind:'manual',id:'1'},captureRevision:f.revision});
            ensure(result.ok,'Owned all-native implicit seed failed');f.ids.push(result.value.backupId);
        }
        return {status:'passed',count:f.ids.length};
    }
    const f=window.__ab2AllNative;
    if(phase==='dispose'){
        sc.Save.onSave.delete(f.saved);sc.Save.onLoad.delete(f.loaded);api.dispose();
        ensure((await api.collectAllNativeSaves({includeCurrent:false})).code==='MODULE_DISPOSED','Disposed collector remained callable');
        ensure(!document.getElementById('ab2-backup-ui'),'Collector dispose retained UI');
        return {status:'passed',disposed:true};
    }
    if(phase==='ui-selected'||phase==='ui-all'){
        const el=name=>document.getElementById('ab2-backup-'+name);
        async function settled(){const end=performance.now()+14000;while(el('all-native').disabled&&performance.now()<end)await new Promise(resolve=>setTimeout(resolve,20));ensure(!el('all-native').disabled,'All-native UI operation timed out');}
        if(phase==='ui-selected'){
            const age=localStorage.getItem('verifiedAge');sc.Dialog.close();
            for(const id of ['story','ui-bar'])document.getElementById(id).classList.remove('gateBlur');
            const p=document.createElement('p');p.textContent='Owned all-native UI fixture';document.getElementById('passages').replaceChildren(p);
            if(document.getElementById('ui-bar').classList.contains('stowed'))document.getElementById('ui-bar-toggle').click();
            ensure(localStorage.getItem('verifiedAge')===age,'Fixture scene changed age state');
            if(el('panel').hidden)el('advanced').click();
            ensure(el('main').disabled,'Fixture unexpectedly began with a selected item');
            el('all-native').click();ensure(el('all-native').disabled,'All-native double entry was not guarded');el('cancel').click();
            ensure(el('message').textContent.includes('已取消')&&el('main').textContent==='备份','UI cancellation published a partial handle');
            el('refresh').click();await settled();
            const input=Array.from(el('panel').querySelectorAll('input[data-key]')).find(input=>input.dataset.key==='slot:idb:manual:1');
            ensure(input&&!input.disabled,'Original selected-slot control disappeared');input.click();el('main').click();await settled();
            ensure(el('main').textContent==='下载 ZIP'&&!el('main').disabled&&el('message').textContent.includes('所选范围已准备'),'Original selected-scope export regressed');
            return {status:'passed',selectedNative:1,cancelledAllPublishedNothing:true,selectedScopePreserved:true};
        }
        const previousChoice=el('panel').querySelector('input[data-key]:checked');if(previousChoice)previousChoice.click();
        ensure(el('main').disabled,'Clearing the old one-item choice did not release its package');
        sc.State.history[124].variables.value=124;sc.State.variables.value=124;
        el('all-native').click();sc.State.history[124].variables.value=55555;sc.State.variables.value=55555;f.uiSignature=signature();
        await settled();
        ensure(el('main').textContent==='下载 ZIP'&&!el('main').disabled&&el('message').textContent.includes('隐式 '+f.total),'All-native UI truncated or failed: '+el('message').textContent);
        ensure(el('summary').textContent.includes('已准备 '+(f.total+4)+' 份正常存档'),'Prepared summary still describes the previous selected scope');
        ensure(el('message').textContent.includes('仅正常主体')&&el('partial').hidden,'All-native UI falsely claimed full clone or offered a truncated partial');
        return {status:'passed',implicit:f.total,normalSaves:f.total+4,scopeExplicit:true,frozenAtClick:true,message:el('message').textContent};
    }
    if(phase==='ui-downloaded'){
        ensure(document.getElementById('ab2-backup-message').textContent.includes('请在下载列表确认落盘'),'UI falsely confirmed disk success');
        ensure(signature()===f.uiSignature&&await nativeSlots()===f.beforeSlots&&f.onSave===0&&f.onLoad===0,'All-native UI changed game/native slots or ran save/load callbacks');
        return {status:'passed',gameAndSlotsUnchanged:true,nativeCallbacks:0,diskConfirmedByProduct:false};
    }
    ensure(phase==='collect','Unknown all-native phase');
    ensure(f.ids.length===f.total,'Owned multi-page seed incomplete');
    const pre=new AbortController();pre.abort();ensure((await api.collectAllNativeSaves({includeCurrent:true},{signal:pre.signal})).code==='CANCELLED','Aborted collector captured');
    let pinned;
    if(includeRecords){const before=await api.readImplicit(f.ids[0]);ensure(before.ok,'Normal record unavailable before pin');const pin=await api.setImplicitPinned({backupId:before.value.record.backupId,expectedRevision:before.value.record.revision,pinned:true});ensure(pin.ok,'Owned metadata pin failed: '+stringify(pin));pinned=(await api.readImplicit(f.ids[0])).value.record;}
    const pending=api.collectAllNativeSaves({includeCurrent:true,...(includeRecords?{includeImplicitRecords:true}:{})});
    sc.State.history[124].variables.value=98765;sc.State.variables.value=98765;const afterMutation=signature();
    const collected=await pending;ensure(collected.ok,'Real all-native collection failed: '+stringify(collected));
    ensure(collected.value.counts.current===1&&collected.value.counts.slots===3&&collected.value.counts.implicit===f.total&&collected.value.saves.length===f.total+4,'Whole native source collection was truncated');
    const current=collected.value.saves.find(save=>save.kind==='current'),native=JSON.parse(LZString.decompressFromBase64(current.text));
    ensure(native.state.history.length===125&&native.state.history[124].variables.value===124,'Current source was truncated or recaptured after an await');
    ensure(new Set(collected.value.saves.filter(save=>save.kind==='implicit').map(save=>save.backupId)).size===f.total,'All-native implicit sources duplicated');
    if(mode==='combined')ensure(collected.warnings.some(w=>w.code==='CHAIN_ATTACHMENT_NOT_INCLUDED'),'Combined source was falsely reported as complete with chain');
    if(includeRecords){ensure(collected.value.implicitRecords.length===f.total&&collected.value.implicitRecords.every(v=>Object.isFrozen(v)&&Object.isFrozen(v.record)),'Exact metadata not frozen/complete');ensure(stringify(collected.value.implicitRecords.find(v=>v.backupId===pinned.backupId).record)===stringify(pinned),'Pinned metadata was reconstructed or changed');}
    const originalUrl=URL.createObjectURL;let blob,prepared,archiveBytes;
    try{
        URL.createObjectURL=function(value){blob=value;return originalUrl.call(this,value);};
        prepared=await api.prepareFullExport({requestId:crypto.randomUUID(),saves:collected.value.saves,...(includeRecords?{implicitRecords:collected.value.implicitRecords}:{}),mods:null,missingPolicy:'stop'});
        ensure(prepared.ok&&blob,'All-native archive failed');archiveBytes=Array.from(new Uint8Array(await blob.arrayBuffer()));
        if(includeRecords){const inspected=await api.inspectFullArchive(Uint8Array.from(archiveBytes),{maxEntries:4096,maxArchiveBytes:134217728,maxEntryBytes:134217728,maxMs:60000});ensure(inspected.ok&&inspected.value.implicitRecords.length===f.total,'Collected v5 cannot be inspected');ensure(stringify(inspected.value.implicitRecords.find(v=>v.record.backupId===pinned.backupId).record)===stringify(pinned),'ZIP lost latest metadata');}
    }finally{URL.createObjectURL=originalUrl;if(prepared?.ok)api.releaseExport(prepared.value.handle);}
    const legacy=sc.storage.get('saves');let changed=false;
    try{
        const result=await api.collectAllNativeSaves({includeCurrent:false},{onProgress(progress){
            if(progress.completed===progress.total){const next=sc.storage.get('saves');next.autosave.title+=' owned change';ensure(sc.storage.set('saves',next),'Owned source change failed');changed=true;}
        }});
        ensure(changed&&result.code==='SOURCE_CHANGED','Final source changes were not rejected');
    }finally{ensure(sc.storage.set('saves',legacy),'Owned legacy fixture restore failed');}
    const during=new AbortController();
    ensure((await api.collectAllNativeSaves({includeCurrent:false},{signal:during.signal,onProgress:()=>during.abort()})).code==='CANCELLED','Read-time cancellation returned a partial success');
    ensure(signature()===afterMutation&&await nativeSlots()===f.beforeSlots&&f.onSave===0&&f.onLoad===0,'All-native collector changed game/slots or called native save/load hooks');
    return {status:'passed',counts:collected.value.counts,currentHistoryCount:125,frozenBeforeAwait:true,allImplicitUnique:true,
        bookendChangeRejected:true,cancellationVerified:true,slotsUnchanged:true,gameUnchanged:true,nativeCallbacks:0,
        pendingChainExplicit:mode==='combined',...(includeRecords?{implicitRecords:f.total,pinnedRecord:pinned}:{}),archiveBytes:archiveBytes,archiveSha256:prepared.value.sha256};
};
