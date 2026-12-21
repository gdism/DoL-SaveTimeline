// Real native game and IndexedDB; each execution uses a new owned browser profile.
module.exports=async function exerciseSessionRestore(phase,previous,mode){
    const sc=window.SugarCube,State=sc.State,Engine=sc.Engine,api=window.AutoBackup2Rewind||window.AutoBackup2Backup;
    const moduleName=window.AutoBackup2Rewind?'rewind':'backup',dbName=moduleName==='rewind'?'AutoBackup2.RewindRecovery':'AutoBackup2.BackupRecovery';
    const ensure=(v,m)=>{if(!v)throw Error(m);},text=JSON._real_stringify.bind(JSON),cap=()=>{const r=api.captureSessionSnapshot();ensure(r.ok,'Capture failed '+text(r));return r.value.wire;};
    const ready=async target=>{const r=await api.prepareSessionRestore(target);ensure(r.ok,'Prepare failed '+text(r));return r.value;};
    if(phase==='resume'){
        const before=cap(),copy=await api.readSafetyCopy(previous.pendingOperationId),pending=await api.inspectPendingRecovery();
        ensure(copy.ok&&copy.value.usable&&pending.ok&&pending.value.pending.some(p=>p.operationId===previous.pendingOperationId),'Persisted uncertain operation or full protection missing');
        const refused=await api.prepareSessionRestore(copy.value.copy.wire);ensure(refused.code==='RECOVERY_PENDING','Reload adopted or bypassed an uncertain operation');
        if(window.AutoBackup2Backup&&window.AutoBackup2Rewind){const peer=await AutoBackup2Backup.prepareSessionRestore(copy.value.copy.wire);ensure(peer.code==='RECOVERY_PENDING','Combined peer bypassed persisted uncertainty');}
        ensure(before===cap(),'Reload guard restored or changed the new document');
        if(previous.successOperationId){const receipt=await api.inspectRecoveryJob(previous.successOperationId);ensure(receipt.ok&&receipt.value.job.phase==='application-applied','Verified applied receipt missing after reload');}
        if(moduleName==='rewind'&&!window.AutoBackup2Backup)ensure(!(await indexedDB.databases()).some(d=>d.name==='AutoBackup2.BackupRecovery'),'Rewind-only created a backup recovery library');
        return {status:'passed',pendingSurvivesReload:true,independentProtectionReadable:true,dependentRestoreRefused:true,combinedPeerFenced:true,noAutomaticRestore:true};
    }
    ensure(phase==='start','Unknown restore test phase');
    Engine.play('Start2');for(let i=0;i<4;i++)Engine.play('Orphanage Intro');State.goTo(3);Engine.show();
    ensure(document.querySelectorAll('#passages .error').length===0,'Fresh real native source not healthy');
    // Native deferred sky setup initializes a visual seed; wait for it rather than inventing data or comparing an earlier source time.
    for(let i=0;i<100&&!State.variables.weatherObj?.starSeed;i++)await new Promise(resolve=>setTimeout(resolve,20));
    ensure(State.variables.weatherObj?.starSeed&&Engine.isIdle(),'Native deferred weather initialization did not settle');
    const target=cap();Engine.play(State.passage);const expectedContinuation=cap();State.variables.ab2RestoreCurrentOnly=41;const changed=cap();
    const prepared=await ready(target),safe=await api.readSafetyCopy(prepared.operationId);
    if(!(safe.ok&&safe.value.copy.wire===changed&&safe.value.decoded.historyCount===5)){
        const wire=safe.value?.copy?.wire||'',index=[...changed].findIndex((c,i)=>c!==wire[i]);
        throw Error('Protection current comparison: '+text({ok:safe.ok,code:safe.code,same:wire===changed,charsBefore:changed.length,charsCopy:wire.length,historyCount:safe.value?.decoded?.historyCount,index:safe.value?.decoded?.nativeState?.index,testField:safe.value?.decoded?.active?.variables?.ab2RestoreCurrentOnly,differenceAt:index,before:changed.slice(Math.max(0,index-100),index+180),copy:wire.slice(Math.max(0,index-100),index+180)}));
    }
    let saveCount=0,loadCount=0;const save=()=>saveCount++,load=()=>loadCount++;sc.Save.onSave.add(save);sc.Save.onLoad.add(load);
    const originalPut=IDBObjectStore.prototype.put;
    try{
        if(mode==='receipt'){
            let interrupted=false,result;
            try{IDBObjectStore.prototype.put=function(value,...args){const r=originalPut.call(this,value,...args);if(this.transaction.db.name===dbName&&this.name==='jobs'&&value.phase==='application-applied'&&!interrupted){interrupted=true;this.transaction.abort();}return r;};result=await api.applySessionRestore(prepared.operationId);}
            finally{IDBObjectStore.prototype.put=originalPut;}
            ensure(interrupted&&result.code==='RECOVERY_PENDING'&&result.details.stateApplied===true&&!result.details.receiptVerified&&cap()===target,'Aborted applied receipt hid known application facts');
            State.variables.ab2NewerAfterReceipt=77;await Promise.resolve();ensure(State.variables.ab2NewerAfterReceipt===77,'Receipt failure rolled back newer progress');
            ensure((await api.inspectRecoveryJob(prepared.operationId)).value.job.phase==='application-armed','Interrupted receipt lost persisted intent');
            ensure((await api.readSafetyCopy(prepared.operationId)).value.usable,'Receipt failure lost independent protection');
            return {status:'passed',mode:mode,pendingOperationId:prepared.operationId,realReceiptAbort:true,verifiedStateApplied:true,durableSuccessNotClaimed:true,newerProgressPreserved:true};
        }
        const applied=await api.applySessionRestore(prepared.operationId);ensure(applied.ok&&applied.value.stateApplied&&applied.value.receiptVerified&&cap()===target,'Actual guarded restore did not recover the complete target');
        Engine.play(State.passage);ensure(cap()===expectedContinuation,'Restored random state/native continuation differs from the native control');
        const undo=await ready(safe.value.copy.wire),undone=await api.applySessionRestore(undo.operationId);ensure(undone.ok&&cap()===changed,'Explicit undo was not restored under new protection');
        const stale=await ready(target);State.variables.ab2InPlaceAfterProtection=91;const newer=cap(),refused=await api.applySessionRestore(stale.operationId);
        ensure(refused.code==='SOURCE_CHANGED'&&!refused.details.applicationAttempted&&cap()===newer,'Final K2 check missed an unreported in-place mutation');
        const moving=await ready(target);let moved=false,moveResult;
        try{IDBObjectStore.prototype.put=function(value,...args){const r=originalPut.call(this,value,...args);if(this.transaction.db.name===dbName&&this.name==='jobs'&&value.phase==='application-armed'&&!moved){moved=true;this.transaction.addEventListener('complete',()=>Engine.play(State.passage),{once:true});}return r;};moveResult=await api.applySessionRestore(moving.operationId);}
        finally{IDBObjectStore.prototype.put=originalPut;}
        ensure(moved&&moveResult.code==='SOURCE_CHANGED'&&!moveResult.details.applicationAttempted,'Native movement during durable arm was overwritten');
        const cancellation=await ready(target),controller=new AbortController();let late=false,cancelResult;
        try{IDBObjectStore.prototype.put=function(value,...args){const r=originalPut.call(this,value,...args);if(this.transaction.db.name===dbName&&this.name==='jobs'&&value.phase==='application-armed'&&!late){late=true;this.transaction.addEventListener('complete',()=>controller.abort(),{once:true});}return r;};cancelResult=await api.applySessionRestore(cancellation.operationId,{signal:controller.signal});}
        finally{IDBObjectStore.prototype.put=originalPut;}
        ensure(late&&cancelResult.code==='CANCELLED'&&!cancelResult.details.applicationAttempted,'Cancel after arm entered mutation');
        const compensation=[];
        for(const event of [':passageinit',':passageend']){
            const before=cap(),p=await ready(target);let thrown=false;
            window.jQuery(document).on(event+'.ab2RestoreFault',()=>{if(!thrown){thrown=true;throw Error('Owned single native '+event+' failure');}});
            let r;try{r=await api.applySessionRestore(p.operationId);}finally{window.jQuery(document).off('.ab2RestoreFault');}
            ensure(thrown&&r.code==='APPLICATION_FAILED'&&r.details.compensationVerified&&r.details.receiptVerified&&cap()===before&&Engine.isIdle(),'Native '+event+' failure did not verify complete compensation: '+text(r));compensation.push(event);
        }
        const beforeUncertain=cap(),uncertain=await ready(target);let failures=0;
        window.jQuery(document).on(':passageinit.ab2RestoreFault',()=>{failures++;throw Error('Owned application/compensation failure');});
        let result;try{result=await api.applySessionRestore(uncertain.operationId);}finally{window.jQuery(document).off('.ab2RestoreFault');}
        ensure(failures===2&&result.code==='RECOVERY_PENDING'&&result.details.stateApplied===null&&!result.details.compensationVerified,'Double failure claimed known game state');
        const stored=await api.readSafetyCopy(uncertain.operationId);ensure(stored.ok&&stored.value.usable&&stored.value.copy.wire===beforeUncertain,'Uncertainty lost the complete pre-operation state');
        ensure((await api.prepareSessionRestore(target)).code==='RECOVERY_PENDING','Uncertainty did not block dependent restoration');
        ensure(saveCount===0&&loadCount===0,'Unexpected native save/load callback in selected restore control');
        return {status:'passed',mode:mode,successOperationId:prepared.operationId,pendingOperationId:uncertain.operationId,completeTargetEqual:true,nativeContinuationEqual:true,explicitUndoProtected:true,
            finalInPlaceChangeRefused:true,nativeMovementDuringArmRefused:true,cancelAfterArmRefused:true,compensationVerifiedAt:compensation,compensationFailureRetained:true,fullProtectionReadable:true,nativeSaveCallbacks:saveCount,nativeLoadCallbacks:loadCount};
    }finally{IDBObjectStore.prototype.put=originalPut;window.jQuery(document).off('.ab2RestoreFault');sc.Save.onSave.delete(save);sc.Save.onLoad.delete(load);}
};
