module.exports=async function loadedCold(previous){
 const api=window.AutoBackup2Backup,r=window.AutoBackup2Rewind,J=JSON._real_stringify.bind(JSON),pause=ms=>new Promise(f=>setTimeout(f,ms)),ensure=(v,m)=>{if(!v)throw Error(m);};
 for(let n=0;n<2000&&r.inspectReadPriority().value?.realtimeBusy;n++)await pause(10);
 const before=api.captureSessionSnapshot().value.wire;
 for(const s of previous.selected){const read=await api.readLoadedSave({loadedSaveId:s.loadedSaveId,recordSha256:s.recordSha256},previous.budgets);ensure(read.ok&&read.value.nativeSha256===s.nativeSha256&&read.value.entry.entryId===s.entryId&&read.value.sourceArchiveVerified,'Cold loaded-save source differs '+J(read));}
 ensure(J((await api.enumerateSlots(['idb','legacy'])).value.slots)===previous.beforeNativeSlots&&api.captureSessionSnapshot().value.wire===before,'Cold independent reads changed native state');
 const protectionBudgets={...previous.budgets};delete protectionBudgets.loadedSaveBudget;
 const repeat=await api.importLoadedSavesFromCloneProtection(previous.operationId,previous.budgets);ensure(repeat.ok&&repeat.value.alreadyStored,'Cold protected loaded repeat failed '+J(repeat));
 return {status:'passed',persistedSourceZipAndAllEntriesVerified:true,entriesVerified:previous.selected.length,nativeSlotsUnchanged:true,currentSessionUnchanged:true,coldRepeatIdempotent:true,fullClone:false};
};
