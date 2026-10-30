// Only check-game's fresh profile/random origin and synthetic native history.
module.exports=async function exerciseManual(phase,mode,previous){
    const api=window.AutoBackup2Backup,sc=window.SugarCube,el=name=>document.getElementById('ab2-library-'+name);
    const stringify=JSON._real_stringify.bind(JSON),expected=mode==='combined'?'pending-attachment':'ready';
    function ensure(value,message){if(!value)throw Error(message);}
    async function wait(check){const end=performance.now()+12000;while(!check()&&performance.now()<end)await new Promise(resolve=>setTimeout(resolve,20));ensure(check(),'Manual UI operation timed out');}
    const signature=()=>stringify({history:sc.State.history,variables:sc.State.variables,index:sc.State.activeIndex,qc:sc.State.qc,expired:sc.State.expired,seed:sc.State.prng.seed,pull:sc.State.prng.pull});
    const slots=async()=>stringify({saves:await idb.getAllSaves(),details:await idb.getSaveDetails(),legacy:sc.storage.get('saves')});
    async function read(id,value){
        const result=await api.readImplicit(id);ensure(result.ok,'Saved manual record unreadable');
        const native=JSON.parse(LZString.decompressFromBase64(result.value.text));
        ensure(result.value.record.status===expected&&result.value.record.sourceBackend==='current'&&result.value.record.profileRef===null,'Manual identity/attachment status incorrect');
        ensure(native.state.history.length===125&&native.state.history[124].variables.value===value,'Manual capture was truncated or recaptured');
        return result;
    }
    if(phase==='saved'){
        ensure(!api.inspectManualImplicit().value.pending,'Startup created a manual request');
        ensure(!(await indexedDB.databases()).some(db=>db.name==='AutoBackup2.Backup'),'Startup opened backup DB');
        const name='AutoBackupOwnedManual',element=document.createElement('tw-passagedata');element.setAttribute('tags','');element.textContent='Owned inert manual fixture';
        ensure(sc.Story.add(new (sc.Story.get('Start').constructor)(name,element)),'Owned passage not registered');
        const history=Array.from({length:125},(_,n)=>({title:name,pull:n+1,variables:{saveId:112233,saveName:'Owned manual',value:n,ironmanmode:false}}));
        sc.State.unmarshalForSave({history:history,index:124,idx:1,seed:'owned-manual-seed',expired:['owned-manual-expired']});
        sc.Dialog.close();for(const id of ['story','ui-bar'])document.getElementById(id).classList.remove('gateBlur');
        const fixture=window.__ab2Manual={beforeSlots:await slots(),onSave:0,onLoad:0};
        fixture.saved=()=>fixture.onSave++;fixture.loaded=()=>fixture.onLoad++;sc.Save.onSave.add(fixture.saved);sc.Save.onLoad.add(fixture.loaded);
        document.getElementById('ab2-settings').open=true;el('open').click();await wait(()=>el('refresh')&&!el('refresh').disabled);
        ensure(!el('save').disabled,'Current implicit action unavailable for owned idle history');
        el('save').click();el('save').click();
        // The first click has already captured all 125 moments synchronously.
        sc.State.history[124].variables.value=999;sc.State.variables.value=999;fixture.afterMutation=signature();
        await wait(()=>!el('refresh').disabled&&!api.inspectManualImplicit().value.busy);
        const list=await api.listImplicit({limit:100});ensure(list.ok&&list.value.entries.length===1,'Double click duplicated a manual backup');
        const first=await read(list.value.entries[0].backupId,124);fixture.firstId=first.value.record.backupId;
        ensure(el('detail').textContent.includes(fixture.firstId)&&el('message').textContent.includes('回读验证'),'Manual UI did not verify/show saved record');
        ensure(signature()===fixture.afterMutation&&await slots()===fixture.beforeSlots&&fixture.onSave===0&&fixture.onLoad===0,'Manual save changed game/native slots or ran native callbacks');
        if(expected==='pending-attachment')ensure(el('message').textContent.includes('链附件待补'),'Combined save claimed full attachment completion');
        el('prepare').click();await wait(()=>!el('refresh').disabled&&!el('download').disabled);
        return {backupId:fixture.firstId,filename:fixture.firstId+'.save',sha256:first.value.record.payloadSha256,byteCount:first.value.record.payloadBytes,historyCount:125,doubleClickOneRecord:true,sourceBackend:'current',profileRef:null,status:expected};
    }
    if(phase==='retry'){
        const fixture=window.__ab2Manual;ensure(el('message').textContent.includes('已请求浏览器下载'),'Manual .save download was not requested');
        async function cancelHash(reopenEarly){
            const original=crypto.subtle.digest;let release,held=false;const gate=new Promise(resolve=>{release=resolve;});
            crypto.subtle.digest=function(...args){if(held)return original.apply(this,args);held=true;return gate.then(()=>original.apply(this,args));};
            try{el('save').click();ensure(api.inspectManualImplicit().value.busy,'Hash fixture did not pause manual work');el('close').click();
                if(reopenEarly){el('open').click();await wait(()=>el('refresh')&&!el('refresh').disabled);ensure(el('save').disabled&&el('retry').disabled,'Reopen allowed competing work before cancellation settled');}
                release();await wait(()=>!api.inspectManualImplicit().value.busy);if(reopenEarly)await wait(()=>!el('retry').disabled);}
            finally{release();crypto.subtle.digest=original;}
            const pending=api.inspectManualImplicit();ensure(pending.ok&&pending.value.pending,'Cancelled frozen request was lost');return pending.value.requestId;
        }
        const requestId=await cancelHash(true);ensure(el('dialog')?.open,'Manager did not reopen while cancelling');
        sc.State.history[124].variables.value=1000;sc.State.variables.value=1000;const beforeRetry=signature();
        el('open').click();await wait(()=>el('refresh')&&!el('refresh').disabled);
        ensure(el('save').disabled&&!el('retry').disabled&&el('manual-status').textContent.includes(requestId),'Reopen lost retry state or allowed a replacement capture');
        el('retry').click();await wait(()=>!el('refresh').disabled&&!api.inspectManualImplicit().value.busy);
        const list=await api.listImplicit({limit:100});ensure(list.ok&&list.value.entries.length===2,'Retry did not create exactly one additional backup');
        const secondId=list.value.entries.find(entry=>entry.backupId!==fixture.firstId).backupId,second=await read(secondId,999);
        ensure(second.value.record.requestId===requestId&&signature()===beforeRetry,'Retry changed request identity or live game');
        const abandonedRequest=await cancelHash();el('open').click();await wait(()=>el('refresh')&&!el('refresh').disabled);
        el('abandon').click();ensure(!api.inspectManualImplicit().value.pending&&el('retry').hidden&&!el('save').disabled,'Abandon did not release only the pending request');
        const after=await api.listImplicit({limit:100});ensure(after.value.entries.length===2,'Abandon removed published backups');
        ensure(await slots()===fixture.beforeSlots&&fixture.onSave===0&&fixture.onLoad===0,'Retry/abandon changed native slots or ran callbacks');
        ensure(!(await indexedDB.databases()).some(db=>db.name==='AutoBackup2.Timeline'),'Manual backup opened TimelineDB');
        sc.Save.onSave.delete(fixture.saved);sc.Save.onLoad.delete(fixture.loaded);
        return {firstId:fixture.firstId,secondId:secondId,secondSha256:second.value.record.payloadSha256,requestId:requestId,abandonedRequest:abandonedRequest,closedHashNoPublish:true,reopenedBeforeCancelSettled:true,retrySameFrozenHistory:true,abandonDeletedNothing:true,nativeSlotsUnchanged:true,nativeCallbacks:0,timelineDBAbsent:true};
    }
    if(phase==='resume'){
        ensure(!api.inspectManualImplicit().value.pending,'Reload invented an in-memory pending job');
        await read(previous.firstId,124);const second=await read(previous.secondId,999);
        ensure(second.value.record.payloadSha256===previous.secondSha256,'Reload changed persisted manual bytes');
        const list=await api.listImplicit({limit:100});ensure(list.value.entries.length===2,'Reload lost or duplicated manual records');
        return {persistedRecords:2,hashPreserved:true,volatileRetryScopeExplicit:true};
    }
    throw Error('Unknown manual fixture phase');
};
