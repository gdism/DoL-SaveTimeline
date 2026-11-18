// One selected native body becomes a protected current-progress preparation, never a full clone.
function createFullArchiveNativeRestore(host,isDisposed,inspect,prepareNative){
    const sha=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v),uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
    function selection(value){const d=Object.getOwnPropertyDescriptors(value||{}),keys=['archiveSha256','entryId','nativeSha256'];if(Reflect.ownKeys(d).length!==3||keys.some(k=>!d[k]||d[k].get||d[k].set)||!sha(d.archiveSha256.value)||!uuid(d.entryId.value)||!sha(d.nativeSha256.value))throw Object.assign(Error('Exact archive SHA, native entry UUID and native SHA required'),{code:'REQUEST_INVALID'});return Object.fromEntries(keys.map(k=>[k,d[k].value]));}
    function check(options){if(isDisposed())throw Object.assign(Error('Archive restore disposed'),{code:'MODULE_DISPOSED'});if(options?.signal?.aborted)throw Object.assign(Error('Archive restore cancelled'),{code:'CANCELLED'});}
    async function prepare(input,chosen,budget,options){try{
        check(options);const selected=selection(chosen),r=await inspect(input,budget,{signal:options?.signal,attachmentBudgets:options?.attachmentBudgets,liveTimelineBudgets:options?.liveTimelineBudgets});check(options);if(!r.ok)return r;const archive=r.value;
        if(archive.sha256!==selected.archiveSha256)return failure('SOURCE_CHANGED','prepare-archive-native-restore',{reason:'Selected archive bytes changed',stateApplied:false});
        const normal=archive.saves.find(s=>s.entryId===selected.entryId);if(!normal||normal.sha256!==selected.nativeSha256)return failure('TARGET_CHANGED','prepare-archive-native-restore',{reason:'Selected native entry is missing or changed',stateApplied:false});
        if(!archive.compatibility.gameVersion||!archive.compatibility.engineVersion)return failure('ENVIRONMENT_MISMATCH','prepare-archive-native-restore',{reason:'Recorded archive game or engine differs',stateApplied:false});
        const prepared=await prepareNative(normal.text,{signal:options?.signal});if(!prepared.ok)return prepared;
        return ok({...prepared.value,archiveSha256:archive.sha256,archiveEntryId:normal.entryId,archiveNativeSha256:normal.sha256,archiveCompletion:archive.manifest.completion,archiveCompatibility:{...archive.compatibility},fullGameClone:false,settingsApplied:false,modsInstalled:false,slotsWritten:false,continuityApplied:false,attachmentsApplied:false},[...(r.warnings||[]),...(prepared.warnings||[]),...(archive.manifest.completion==='partial'?[{code:'ARCHIVE_PARTIAL',reason:'Only the selected native body is prepared; container missing items remain'}]:[])]);
    }catch(e){return failure(typeof e.code==='string'?e.code:'ARCHIVE_RESTORE_FAILED','prepare-archive-native-restore',{reason:String(e?.message||e),stateApplied:false});}}
    return Object.freeze({prepare});
}
