module.exports=async function exerciseFullArchive(){
    const api=window.AutoBackup2Backup,sc=window.SugarCube,stringify=JSON._real_stringify.bind(JSON);
    function ensure(value,reason){if(!value)throw new Error(reason);}
    const signature=()=>stringify({history:sc.State.history,variables:sc.State.variables,index:sc.State.activeIndex,qc:sc.State.qc,expired:sc.State.expired,seed:sc.State.prng.seed,pull:sc.State.prng.pull});
    const before=signature(),rawBefore=stringify({idb:await idb.getAllSaves(),details:await idb.getSaveDetails(),legacy:sc.storage.get('saves')});
    const idbRef={backend:'idb',kind:'manual',id:'1'},legacyRef={backend:'legacy',kind:'auto',id:'auto'};
    const idbSave=await api.readSlot(idbRef),legacySave=await api.readSlot(legacyRef);
    ensure(idbSave.ok&&legacySave.ok,'Owned source slot freeze failed');
    const hidden=await api.storeNativeSave({requestId:crypto.randomUUID(),text:idbSave.value.text,profileRef:null,sourceBackend:'idb',sourceSlotRef:idbRef,captureRevision:idbSave.value.revision});
    ensure(hidden.ok,'Owned implicit fixture creation failed');
    const implicit=await api.readImplicit(hidden.value.backupId);ensure(implicit.ok,'Owned implicit fixture verification failed');
    const request={requestId:crypto.randomUUID(),saves:[
        {kind:'slot',text:idbSave.value.text,slotRef:idbRef,sourceRevision:idbSave.value.revision},
        {kind:'slot',text:legacySave.value.text,slotRef:legacyRef,sourceRevision:legacySave.value.revision},
        {kind:'implicit',text:implicit.value.text,backupId:hidden.value.backupId,nativeOnly:true}
    ],mods:{packages:true,names:['AutoBackup2-Owned-Fixture-Z','AutoBackup2-Owned-Fixture-A']},missingPolicy:'stop'};
    const stopped=await api.prepareFullExport(request);ensure(stopped.code==='MOD_PACKAGE_UNAVAILABLE','Full archive silently accepted GC body');
    const complete=await api.prepareFullExport(Object.assign({},request,{requestId:crypto.randomUUID(),mods:{packages:true,names:['AutoBackup2-Owned-Fixture-A']}}));
    ensure(complete.ok&&complete.value.completion==='complete','Complete selected scope failed');api.releaseExport(complete.value.handle);
    const controller=new AbortController();
    const cancelled=await api.prepareFullExport(Object.assign({},request,{requestId:crypto.randomUUID(),mods:null}),{signal:controller.signal,onProgress:()=>controller.abort()});
    ensure(cancelled.code==='CANCELLED','Cancelled archive published');
    request.missingPolicy='explicit-partial';const prepared=await api.prepareFullExport(request);
    ensure(prepared.ok&&prepared.value.completion==='partial','Explicit partial archive failed: '+stringify(prepared));
    ensure(prepared.value.manifest.entries.filter(e=>e.path.endsWith('.save')).length===3,'Independent save entries missing');
    ensure(prepared.value.manifest.missingItems.some(e=>e.ref==='AutoBackup2-Owned-Fixture-Z'),'Missing mod not declared');
    ensure(!stringify(prepared.value.manifest.selection).includes('text'),'Save body leaked into selection metadata');
    const background=api.requestExportDownload(prepared.value.handle);ensure(background.code==='USER_ACTION_REQUIRED','Archive background download accepted');
    const button=document.createElement('button');button.id='ab2-owned-archive-download';button.textContent='Owned full ZIP download';
    Object.assign(button.style,{position:'fixed',left:'20px',top:'90px',width:'240px',height:'60px',zIndex:'2147483647'});
    button.onclick=()=>{window.__ab2ArchiveDownloadReceipt=api.requestExportDownload(prepared.value.handle);};document.body.appendChild(button);
    window.__ab2ArchiveDownloadHandle=prepared.value.handle;
    const rawAfter=stringify({idb:await idb.getAllSaves(),details:await idb.getSaveDetails(),legacy:sc.storage.get('saves')});
    ensure(before===signature()&&rawBefore===rawAfter,'Archive pipeline changed game/slot state');
    return {status:'passed',filename:prepared.value.filename,sha256:prepared.value.sha256,byteCount:prepared.value.byteCount,
        manifestSha256:prepared.value.manifestSha256,manifest:prepared.value.manifest,completeSelectionPassed:true,
        missingStopped:true,cancelled:true,backgroundBlocked:true,gameAndSlotsUnchanged:true,implicitStatus:hidden.value.status};
};
