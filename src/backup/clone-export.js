// Shared forced selection for user export and recovery-before-clone protection.
function copyCloneContentRequest(host,request){
 const data=createDataTools(host.JSON),v=data.parsePlain(data.stringify(data.nativeData(request)),65536),keys=['requestId','attachmentBudgets','liveTimelineBudgets','runtimeLogBudget'],extra=['loadedLibraryBudgets','loadedArchiveBudget'];
 if(!v||keys.some(k=>!Object.hasOwn(v,k))||Object.keys(v).some(k=>!keys.includes(k)&&!extra.includes(k))||Object.hasOwn(v,extra[0])!==Object.hasOwn(v,extra[1]))throw Object.assign(Error('Explicit clone export ID and paired component/nested loaded-library budgets required'),{code:'REQUEST_INVALID'});return v;
}
function copyCloneContentSelection(host,request){const v=copyCloneContentRequest(host,request);
 return {requestId:v.requestId,native:{includeCurrent:true,includeCurrentSession:true,includeImplicitRecords:true,includeStoredAttachments:true,attachmentBudgets:v.attachmentBudgets},mods:{packages:true,names:'all'},logModules:['backup','rewind'],historicalSettings:true,configurationModules:['backup','rewind'],persistentConfigurationModules:['backup','rewind'],liveTimelineBudgets:v.liveTimelineBudgets,runtimeLogBudget:v.runtimeLogBudget,missingPolicy:'stop'};
}
async function collectCloneLoadedLibrary(api,request,options){
 if(Object.hasOwn(request,'loadedLibraryBudgets')){
  const r=await api.prepareLoadedLibrarySnapshot(request.loadedLibraryBudgets,{signal:options?.signal,loadedArchiveBudget:request.loadedArchiveBudget});if(!r.ok)return r;const v=r.value;
  return ok({selection:{wire:v.wire,budgets:request.loadedLibraryBudgets,validationBudget:request.loadedArchiveBudget},coverage:{state:'included',scope:'all-retained-loaded-archives-and-entries',recordSha256:v.recordSha256,wireSha256:v.wireSha256,archiveCount:v.archiveCount,entryCount:v.entryCount}});
 }
 const r=await api.inspectLoadedLibraryPresence(options);if(!r.ok)return r;
 if(r.value.exists)return failure('LOADED_LIBRARY_BUDGET_REQUIRED','collect-clone-loaded-library',{reason:'Independent loaded-save library exists; explicit component and nested budgets required',persistentDataWritten:false,partialFallbackUsed:false,fullClone:false});
 return ok({selection:null,coverage:{state:'verified-not-present'}});
}
// One forced shared-content selection. This does not grant complete clone/import authority.
function createCloneContentExport(host,api,isDisposed){
 let busy=false;
 const required=Object.freeze(['environment','current-progress','all-game-slots','all-implicit-backups-and-stored-attachments','all-mod-metadata-and-available-packages','whole-live-timeline','module-settings','durable-and-frozen-pending-operation-logs','independent-loaded-save-library']);
 async function prepare(request,options){
  if(busy)return failure('OPERATION_BUSY','prepare-clone-content-export',{fullClone:false});busy=true;let stage='request',prepared=null;
  function check(){if(isDisposed())throw Object.assign(Error('Clone export disposed'),{code:'MODULE_DISPOSED'});if(options?.signal?.aborted)throw Object.assign(Error('Clone export cancelled'),{code:'CANCELLED'});}
  try{
   check();const frozen=copyCloneContentRequest(host,request),selection=copyCloneContentSelection(host,frozen);
   stage='collect-confirmed-content';const collected=await api.collectExportContent(selection,{...options,includePendingLogs:true});check();
   if(!collected.ok)return {...collected,details:{...collected.details,cloneExportStage:stage,requiredCategories:required,partialFallbackUsed:false,fullClone:false}};
   if(collected.value.coverage.persistentSettingsIncluded!==true)throw Object.assign(Error('Full collection requires saved settings and activation records'),{code:'PERSISTENT_SETTINGS_UNAVAILABLE'});
   if(collected.value.coverage.currentSessionIncluded!==true)throw Object.assign(Error('Full collection requires complete current active session'),{code:'CURRENT_SESSION_UNAVAILABLE'});
   if(collected.value.coverage.pendingLogsIncluded!==true)throw Object.assign(Error('Full collection requires frozen pending log details'),{code:'LOG_PENDING_UNAVAILABLE'});stage='collect-loaded-library';const loaded=await collectCloneLoadedLibrary(api,frozen,options);check();if(!loaded.ok)return {...loaded,details:{...loaded.details,cloneExportStage:stage,requiredCategories:required,partialFallbackUsed:false,fullClone:false}};
   stage='build-confirmed-content';prepared=await api.prepareFullExport({...collected.value.request,...(loaded.value.selection?{loadedLibrary:loaded.value.selection}:{}),confirmedCollection:createConfirmedCollectionReceipt(host).fromCollection(collected.value.coverage)},options);check();
   if(!prepared.ok)return {...prepared,details:{...prepared.details,cloneExportStage:stage,requiredCategories:required,partialFallbackUsed:false,fullClone:false}};
   return ok({...prepared.value,cloneContentExport:{requiredCategories:required,selectionForced:true,nativeCoverage:collected.value.coverage.native,loadedLibraryCoverage:loaded.value.coverage,configurationModules:['backup','rewind'],logModules:['backup','rewind'],liveTimelineIncluded:collected.value.coverage.latestLiveTimelineIncluded,continuityState:prepared.value.manifest.continuity.state,completion:prepared.value.manifest.completion,missingItems:prepared.value.manifest.missingItems,pendingLogsIncluded:true,consistency:'per-source-bookend-and-component-snapshots',fullClone:false,completeCloneImportImplemented:false,limitations:['Native saves are archived in the independent loaded-save library; native slot writeback is deferred','Mod packages remain in the archive and are not automatically installed','Only currently implemented module settings are supported','Target-extra removal and the complete player interface remain incomplete']}},[...(collected.warnings||[]),...(prepared.warnings||[])]);
  }catch(e){if(prepared?.ok)api.releaseExport(prepared.value.handle);return failure(e.code||'CLONE_CONTENT_EXPORT_FAILED','prepare-clone-content-export',{reason:e.message,cloneExportStage:stage,requiredCategories:required,partialFallbackUsed:false,fullClone:false});}
  finally{busy=false;}
 }
 return Object.freeze({prepare});
}
