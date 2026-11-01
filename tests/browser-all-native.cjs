// New check-game profile only: native-slot fixtures plus a synthetic 125-moment current source.
module.exports=async function exerciseAllNative(phase,batch,mode){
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
            const f=window.__ab2AllNative={text:source.value.text,revision:source.value.revision,ids:[],beforeSlots:await nativeSlots(),onSave:0,onLoad:0};
            f.saved=()=>f.onSave++;f.loaded=()=>f.onLoad++;sc.Save.onSave.add(f.saved);sc.Save.onLoad.add(f.loaded);
        }
        const f=window.__ab2AllNative;
        for(let n=batch*20;n<Math.min(105,(batch+1)*20);n++){
            const result=await api.storeNativeSave({requestId:crypto.randomUUID(),text:f.text,profileRef:null,sourceBackend:'idb',
                sourceSlotRef:{backend:'idb',kind:'manual',id:'1'},captureRevision:f.revision});
            ensure(result.ok,'Owned all-native implicit seed failed');f.ids.push(result.value.backupId);
        }
        return {status:'passed',count:f.ids.length};
    }
    ensure(phase==='collect','Unknown all-native phase');const f=window.__ab2AllNative;
    ensure(f.ids.length===105,'Owned multi-page seed incomplete');
    const pre=new AbortController();pre.abort();ensure((await api.collectAllNativeSaves({includeCurrent:true},{signal:pre.signal})).code==='CANCELLED','Aborted collector captured');
    const pending=api.collectAllNativeSaves({includeCurrent:true});
    sc.State.history[124].variables.value=98765;sc.State.variables.value=98765;const afterMutation=signature();
    const collected=await pending;ensure(collected.ok,'Real all-native collection failed: '+stringify(collected));
    ensure(collected.value.counts.current===1&&collected.value.counts.slots===3&&collected.value.counts.implicit===105&&collected.value.saves.length===109,'Whole native source collection was truncated');
    const current=collected.value.saves.find(save=>save.kind==='current'),native=JSON.parse(LZString.decompressFromBase64(current.text));
    ensure(native.state.history.length===125&&native.state.history[124].variables.value===124,'Current source was truncated or recaptured after an await');
    ensure(new Set(collected.value.saves.filter(save=>save.kind==='implicit').map(save=>save.backupId)).size===105,'All-native implicit sources duplicated');
    if(mode==='combined')ensure(collected.warnings.some(w=>w.code==='CHAIN_ATTACHMENT_NOT_INCLUDED'),'Combined source was falsely reported as complete with chain');
    const originalUrl=URL.createObjectURL;let blob,prepared,archiveBytes;
    try{
        URL.createObjectURL=function(value){blob=value;return originalUrl.call(this,value);};
        prepared=await api.prepareFullExport({requestId:crypto.randomUUID(),saves:collected.value.saves,mods:null,missingPolicy:'stop'});
        ensure(prepared.ok&&blob,'All-native archive failed');archiveBytes=Array.from(new Uint8Array(await blob.arrayBuffer()));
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
    sc.Save.onSave.delete(f.saved);sc.Save.onLoad.delete(f.loaded);
    api.dispose();ensure((await api.collectAllNativeSaves({includeCurrent:false})).code==='MODULE_DISPOSED','Disposed collector remained callable');
    return {status:'passed',counts:collected.value.counts,currentHistoryCount:125,frozenBeforeAwait:true,allImplicitUnique:true,
        bookendChangeRejected:true,cancellationVerified:true,slotsUnchanged:true,gameUnchanged:true,nativeCallbacks:0,
        pendingChainExplicit:mode==='combined',archiveBytes:archiveBytes,archiveSha256:prepared.value.sha256};
};
