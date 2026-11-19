// Shared forced selection for user export and recovery-before-clone protection.
function copyCloneContentSelection(host,request){
 const data=createDataTools(host.JSON),v=data.parsePlain(data.stringify(data.nativeData(request)),65536),keys=['requestId','attachmentBudgets','liveTimelineBudgets','runtimeLogBudget'];
 if(!v||Object.keys(v).length!==keys.length||keys.some(k=>!Object.hasOwn(v,k)))throw Object.assign(Error('Explicit clone export ID and component budgets required'),{code:'REQUEST_INVALID'});
 return {requestId:v.requestId,native:{includeCurrent:true,includeImplicitRecords:true,includeStoredAttachments:true,attachmentBudgets:v.attachmentBudgets},mods:{packages:true,names:'all'},logModules:['backup','rewind'],historicalSettings:true,configurationModules:['backup','rewind'],liveTimelineBudgets:v.liveTimelineBudgets,runtimeLogBudget:v.runtimeLogBudget,missingPolicy:'stop'};
}
// One forced shared-content selection. This does not grant complete clone/import authority.
function createCloneContentExport(host,api,isDisposed){
 let busy=false;
 const required=Object.freeze(['environment','current-progress','all-game-slots','all-implicit-backups-and-stored-attachments','all-mod-metadata-and-available-packages','whole-live-timeline','module-settings','durable-operation-logs']);
 async function prepare(request,options){
  if(busy)return failure('OPERATION_BUSY','prepare-clone-content-export',{fullClone:false});busy=true;let stage='request',prepared=null;
  function check(){if(isDisposed())throw Object.assign(Error('Clone export disposed'),{code:'MODULE_DISPOSED'});if(options?.signal?.aborted)throw Object.assign(Error('Clone export cancelled'),{code:'CANCELLED'});}
  try{
   check();const selection=copyCloneContentSelection(host,request);
   stage='collect-confirmed-content';const collected=await api.collectExportContent(selection,options);check();
   if(!collected.ok)return {...collected,details:{...collected.details,cloneExportStage:stage,requiredCategories:required,partialFallbackUsed:false,fullClone:false}};
   stage='build-confirmed-content';prepared=await api.prepareFullExport({...collected.value.request,confirmedCollection:createConfirmedCollectionReceipt(host).fromCollection(collected.value.coverage)},options);check();
   if(!prepared.ok)return {...prepared,details:{...prepared.details,cloneExportStage:stage,requiredCategories:required,partialFallbackUsed:false,fullClone:false}};
   return ok({...prepared.value,cloneContentExport:{requiredCategories:required,selectionForced:true,nativeCoverage:collected.value.coverage.native,configurationModules:['backup','rewind'],logModules:['backup','rewind'],liveTimelineIncluded:collected.value.coverage.latestLiveTimelineIncluded,continuityState:prepared.value.manifest.continuity.state,completion:prepared.value.manifest.completion,missingItems:prepared.value.manifest.missingItems,pendingLogsIncluded:false,consistency:'per-source-bookend-and-component-snapshots',fullClone:false,completeCloneImportImplemented:false,limitations:['Pending operation-log details are not included by the durable log exporter','Unified protected import, slot/log publication and configuration/continuity activation remain incomplete']}},[...(collected.warnings||[]),...(prepared.warnings||[])]);
  }catch(e){if(prepared?.ok)api.releaseExport(prepared.value.handle);return failure(e.code||'CLONE_CONTENT_EXPORT_FAILED','prepare-clone-content-export',{reason:e.message,cloneExportStage:stage,requiredCategories:required,partialFallbackUsed:false,fullClone:false});}
  finally{busy=false;}
 }
 return Object.freeze({prepare});
}
