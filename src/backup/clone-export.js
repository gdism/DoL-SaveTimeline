// Shared forced selection for user export and recovery-before-clone protection.
function copyCloneContentRequest(host,request){
 const data=createDataTools(host.JSON),v=data.parsePlain(data.stringify(data.nativeData(request)),65536),keys=['requestId','attachmentBudgets','liveTimelineBudgets','runtimeLogBudget'],extra=['loadedLibraryBudgets','loadedArchiveBudget'];
 if(!v||keys.some(k=>!Object.hasOwn(v,k))||Object.keys(v).some(k=>!keys.includes(k)&&!extra.includes(k))||Object.hasOwn(v,extra[0])!==Object.hasOwn(v,extra[1]))throw Object.assign(Error('Explicit clone export ID and paired component/nested loaded-library budgets required'),{code:'REQUEST_INVALID'});return v;
}
function copyCloneContentSelection(host,request,rewindPresence){const v=copyCloneContentRequest(host,request);
 const selection={requestId:v.requestId,native:{includeCurrent:true,includeCurrentSession:true,includeImplicitRecords:true,includeStoredAttachments:true,includePhysicalAttachments:true,attachmentBudgets:v.attachmentBudgets},mods:{packages:true,names:'all'},logModules:['backup','rewind'],historicalSettings:true,configurationModules:['backup','rewind'],persistentConfigurationModules:['backup','rewind'],liveTimelineBudgets:v.liveTimelineBudgets,runtimeLogBudget:v.runtimeLogBudget,missingPolicy:'stop'};
 if(rewindPresence){
  selection.logModules=['backup'];selection.configurationModules=['backup'];selection.persistentConfigurationModules=['backup'];
  selection.historicalSettings=false;delete selection.liveTimelineBudgets;
 }
 return selection;
}
// Only a compatible provider absence plus a real persistence inspection may reduce the selection.
async function prepareCloneContentPlan(host,api,request,options){
 const data=createDataTools(host.JSON),issue=(code,reason)=>{throw Object.assign(Error(reason),{code});};
 function provider(){return api.inspectConnectedRewindExport();}
 // Older internal adapters retain their established full selection.
 if(typeof api.inspectConnectedRewindExport!=='function')return {selection:copyCloneContentSelection(host,request),rewindPresence:null,verify:async()=>{}};
 const selected=provider();
 if(selected.ok)return {selection:copyCloneContentSelection(host,request),rewindPresence:null,verify:async()=>{}};
 if(selected.code!=='REWIND_EXPORT_UNAVAILABLE')issue(selected.code,selected.details?.reason||'Rewind export provider inspection failed');
 async function inspect(){
  const connected=provider();
  if(connected.ok)issue('SOURCE_CHANGED','Rewind provider appeared after full-content selection');
  if(connected.code!=='REWIND_EXPORT_UNAVAILABLE')issue(connected.code,connected.details?.reason||'Rewind provider changed');
  const result=await api.inspectRewindPersistentPresence({signal:options?.signal});
  if(!result.ok)issue(result.code,result.details?.reason||'Rewind persistence inspection failed');
  const after=provider();
  if(after.ok)issue('SOURCE_CHANGED','Rewind provider appeared during persistence inspection');
  if(after.code!=='REWIND_EXPORT_UNAVAILABLE')issue(after.code,after.details?.reason||'Rewind provider changed during persistence inspection');
  if(result.value.state!=='verified-absent')issue('REWIND_DATA_UNAVAILABLE','Rewind is not loaded but persistent timeline, log or settings data remains; load a compatible module to include it');
  return result.value;
 }
 const presence=await inspect(),signature=p=>data.stringify({...p,inspectedAt:null,ranges:p.ranges.map(({database,state})=>({database,state}))});
 const verify=async()=>{const current=await inspect();if(signature(current)!==signature(presence))issue('SOURCE_CHANGED','Rewind persistence changed during full-content collection');};
 return {selection:copyCloneContentSelection(host,request,presence),rewindPresence:presence,verify};
}
function clonePlanCoverage(coverage,plan){
 if(!plan.rewindPresence)return coverage;
 const own=v=>Array.isArray(v)&&v.length===1&&v[0]==='backup';
 if(!own(coverage.configurationModules)||!own(coverage.logModules)||!own(coverage.persistentConfigurationModules)||
     coverage.latestLiveTimelineIncluded!==false||coverage.historicalSettings!==null)
  throw Object.assign(Error('Selected module coverage differs from the inspected plan'),{code:'COLLECTION_RECEIPT_INVALID'});
 return {...coverage,persistentSettingsIncluded:true,rewindPresence:plan.rewindPresence};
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
// v12 carries completed normal references only. Refuse other physical payloads until
// their standalone snapshot is integrated into the full container and coordinator.
async function checkCloneStoredAttachmentCoverage(host,api,request,budget,options,check){
 const issue=(code,message,facts)=>{throw Object.assign(Error(message),{code,storedAttachmentCoverage:facts});},sha=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v),integer=v=>Number.isSafeInteger(v)&&v>=0,bytes=createByteTools(host);
 check();if(typeof api.inspectStoredTimelineAttachmentInventory!=='function')issue('ATTACHMENT_COVERAGE_UNAVAILABLE','Complete physical attachment inventory unavailable');
 const result=await api.inspectStoredTimelineAttachmentInventory(budget,{signal:options?.signal});check();if(!result?.ok)issue(result?.code||'ATTACHMENT_COVERAGE_UNAVAILABLE',result?.details?.reason||'Physical attachment inventory failed');
 const v=result.value,c=v?.counts,classes=['bound','staged','unbound','orphan','conflict'],keys=[...classes,'localReceipts','localImportReceipts','missingDeclared'];
 if(v?.format!=='ab2-stored-attachment-inventory-v1'||v.scope!=='all-physical-sidecar-rows'||v.normalMetadataBookendChecked!==true||v.attachmentSnapshotAtomic!==true||v.persistentDataWritten!==false||v.stateApplied!==false||!c||keys.some(k=>!integer(c[k]))||!integer(v.physicalRowsObserved)||!Array.isArray(v.entries)||!Array.isArray(v.missingDeclaredAttachments)||v.physicalRowsObserved!==v.entries.length+c.localReceipts||c.localImportReceipts>c.localReceipts||v.missingDeclaredAttachments.length!==c.missingDeclared||classes.some(k=>v.entries.filter(e=>e.classification===k).length!==c[k])||classes.reduce((n,k)=>n+c[k],0)!==v.entries.length)issue('ATTACHMENT_COVERAGE_UNVERIFIED','Known complete physical attachment inventory required');
 const facts={scope:v.scope,physicalRowsObserved:v.physicalRowsObserved,counts:{...c},localManagementReceiptsIncluded:false,crossDatabaseAtomic:false};
 if(request.storedAttachmentSnapshot){
  const selected=createArchiveStoredAttachmentSnapshot(host).copy(request.storedAttachmentSnapshot),r=await createStoredAttachmentSnapshot(host,()=>false).verify(selected.wire,selected.budget,{signal:options?.signal});check();if(!r.ok)issue(r.code,r.details?.reason||'Physical snapshot verification failed',facts);const proof=r.value;if(!proof.compatible)issue('ENVIRONMENT_MISMATCH','Physical snapshot production environment differs',facts);
  const normalRecords=request.implicitRecords??[],normalMap=new Map(normalRecords.map(n=>[n.backupId,n.record])),rows=new Map(proof.snapshot.rows.map(r=>[r.backupId,r])),coverage=createArchiveStoredAttachmentSnapshot(host).normalCoverage(proof,normalRecords);
  if(c.conflict||c.missingDeclared||rows.size!==v.entries.length||['bound','staged','unbound','orphan'].some(k=>c[k]!==coverage.counts[k]))issue('ATTACHMENT_COVERAGE_CHANGED','Physical snapshot coverage changed after collection',facts);
  for(const e of v.entries){const row=rows.get(e.backupId),normal=normalMap.get(e.backupId);if(!row||['recordSha256','wireSha256','wireChars','normalPayloadSha256'].some(k=>e[k]!==row[k])||e.normalPresent!==!!normal||normal&&e.normalRecordSha256!==normal.recordSha256||e.storageIntegrityVerified!==true)issue('ATTACHMENT_COVERAGE_CHANGED','Frozen physical snapshot no longer matches observed source',facts);}
  return {...facts,completePhysicalPayloadCoverageChecked:true,physicalSnapshotIncluded:true,physicalSnapshotWireSha256:proof.wireSha256,publicationCounts:coverage.counts};
 }
 if(['staged','unbound','orphan','conflict','missingDeclared'].some(k=>c[k]))issue('ATTACHMENT_COVERAGE_UNSUPPORTED','Full ZIP does not yet carry every physical attachment; original rows retained',facts);
 const attachments=request.timelineAttachments??[],normals=request.implicitRecords??[];
 if(!Array.isArray(attachments)||!Array.isArray(normals)||attachments.length!==v.entries.length||new Set(attachments.map(a=>a.backupId)).size!==attachments.length||new Set(v.entries.map(e=>e.backupId)).size!==v.entries.length)issue('ATTACHMENT_COVERAGE_CHANGED','Collected attachments differ from complete physical inventory',facts);
 for(const e of v.entries){
  check();const a=attachments.find(a=>a.backupId===e.backupId),matches=normals.filter(n=>n.backupId===e.backupId),n=matches[0]?.record,m=a?.storedRecord;
  if(e.classification!=='bound'||e.storageIntegrityVerified!==true||e.normalPresent!==true||!['recordSha256','wireSha256','normalPayloadSha256','normalRecordSha256'].every(k=>sha(e[k]))||!integer(e.wireChars)||!e.wireChars||!a||typeof a.wire!=='string'||a.wire.length!==e.wireChars||!m||m.backupId!==e.backupId||m.recordSha256!==e.recordSha256||m.wireSha256!==e.wireSha256||m.normalPayloadSha256!==e.normalPayloadSha256||m.wireChars!==e.wireChars||matches.length!==1||n?.backupId!==e.backupId||n.recordSha256!==e.normalRecordSha256||n.payloadSha256!==e.normalPayloadSha256||n.attachmentState!=='stored-verified'||n.attachmentRef?.attachmentRecordSha256!==e.recordSha256||n.attachmentRef?.wireSha256!==e.wireSha256||n.attachmentRef?.wireChars!==e.wireChars)issue('ATTACHMENT_COVERAGE_CHANGED','Collected normal/attachment binding differs from physical inventory',facts);
  if(await bytes.sha256(bytes.bytes(a.wire))!==e.wireSha256)issue('ATTACHMENT_COVERAGE_CHANGED','Collected attachment bytes differ from physical inventory',facts);check();
 }
 return {...facts,completePhysicalPayloadCoverageChecked:true};
}
// One forced shared-content selection. This does not grant complete clone/import authority.
function createCloneContentExport(host,api,isDisposed){
 let busy=false;
 const required=Object.freeze(['environment','current-progress','all-game-slots','all-implicit-backups-and-stored-attachments','all-mod-metadata-and-available-packages','whole-live-timeline','module-settings','durable-and-frozen-pending-operation-logs','independent-loaded-save-library']);
 async function prepare(request,options){
  if(busy)return failure('OPERATION_BUSY','prepare-clone-content-export',{fullClone:false});busy=true;let stage='request',prepared=null;
  function check(){if(isDisposed())throw Object.assign(Error('Clone export disposed'),{code:'MODULE_DISPOSED'});if(options?.signal?.aborted)throw Object.assign(Error('Clone export cancelled'),{code:'CANCELLED'});}
  try{
   check();const frozen=copyCloneContentRequest(host,request),plan=await prepareCloneContentPlan(host,api,frozen,options),selection=plan.selection;check();
   stage='collect-confirmed-content';const collected=await api.collectExportContent(selection,{...options,includePendingLogs:true});check();
   if(!collected.ok)return {...collected,details:{...collected.details,cloneExportStage:stage,requiredCategories:required,partialFallbackUsed:false,fullClone:false}};
   const coverage=clonePlanCoverage(collected.value.coverage,plan);
   if(coverage.persistentSettingsIncluded!==true)throw Object.assign(Error('Full collection requires saved settings and activation records'),{code:'PERSISTENT_SETTINGS_UNAVAILABLE'});
   if(collected.value.coverage.currentSessionIncluded!==true)throw Object.assign(Error('Full collection requires complete current active session'),{code:'CURRENT_SESSION_UNAVAILABLE'});
   if(collected.value.coverage.pendingLogsIncluded!==true)throw Object.assign(Error('Full collection requires frozen pending log details'),{code:'LOG_PENDING_UNAVAILABLE'});stage='collect-loaded-library';const loaded=await collectCloneLoadedLibrary(api,frozen,options);check();if(!loaded.ok)return {...loaded,details:{...loaded.details,cloneExportStage:stage,requiredCategories:required,partialFallbackUsed:false,fullClone:false}};
   if(!collected.value.request.storedAttachmentSnapshot||!collected.value.coverage.physicalAttachmentCoverage)throw Object.assign(Error('Full collection requires every physical attachment and original publication state'),{code:'ATTACHMENT_COVERAGE_UNAVAILABLE'});
   stage='check-physical-attachment-coverage';const attachmentCoverage=await checkCloneStoredAttachmentCoverage(host,api,collected.value.request,frozen.attachmentBudgets.snapshot,options,check);
   await plan.verify();check();stage='build-confirmed-content';prepared=await api.prepareFullExport({...collected.value.request,...(loaded.value.selection?{loadedLibrary:loaded.value.selection}:{}),confirmedCollection:createConfirmedCollectionReceipt(host).fromCollection(coverage)},options);check();
   if(!prepared.ok)return {...prepared,details:{...prepared.details,cloneExportStage:stage,requiredCategories:required,partialFallbackUsed:false,fullClone:false}};
   await plan.verify();check();
   return ok({...prepared.value,cloneContentExport:{requiredCategories:required,selectionForced:true,physicalAttachmentCoverage:collected.value.coverage.physicalAttachmentCoverage,storedAttachmentCoverage:attachmentCoverage,nativeCoverage:collected.value.coverage.native,loadedLibraryCoverage:loaded.value.coverage,configurationModules:coverage.configurationModules,logModules:coverage.logModules,...(plan.rewindPresence?{rewindPresence:plan.rewindPresence}:{}),liveTimelineIncluded:coverage.latestLiveTimelineIncluded,continuityState:prepared.value.manifest.continuity.state,completion:prepared.value.manifest.completion,missingItems:prepared.value.manifest.missingItems,pendingLogsIncluded:true,consistency:'per-source-bookend-and-component-snapshots',fullClone:false,completeCloneImportImplemented:false,limitations:['Native saves are archived in the independent loaded-save library; native slot writeback is deferred','Mod packages remain in the archive and are not automatically installed','Only currently implemented module settings are supported','Target-extra removal and the complete player interface remain incomplete']}},[...(collected.warnings||[]),...(prepared.warnings||[])]);
  }catch(e){if(prepared?.ok)api.releaseExport(prepared.value.handle);return failure(e.code||'CLONE_CONTENT_EXPORT_FAILED','prepare-clone-content-export',{reason:e.message,cloneExportStage:stage,requiredCategories:required,...(e.storedAttachmentCoverage?{storedAttachmentCoverage:e.storedAttachmentCoverage}:{}),partialFallbackUsed:false,fullClone:false});}
  finally{busy=false;}
 }
 return Object.freeze({prepare});
}
