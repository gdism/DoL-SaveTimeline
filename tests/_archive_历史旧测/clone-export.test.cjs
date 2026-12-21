const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');const {timelineFixture}=require('./timeline-fixture.cjs');
function setup(){const e=timelineFixture();e.evaluate(require('./clone-attachment-coverage-fixture.cjs').toString());e.evaluate(require('./clone-attachment-coverage-fixture.cjs').emptySnapshot.toString());for(const f of ['src/backup/stored-attachment-snapshot.js','src/backup/archive-stored-snapshot.js'])e.evaluate(fs.readFileSync(f,'utf8'));e.evaluate(fs.readFileSync('src/backup/collection-receipt.js','utf8'));e.evaluate(fs.readFileSync('src/backup/content-catalog.js','utf8'));e.evaluate(fs.readFileSync('src/backup/clone-export.js','utf8'));e.evaluate(`var dead=false,chosen=null,released=[],builds=0,mode=null,hook=null,plan={requestId:host.crypto.randomUUID(),attachmentBudgets:{marker:'attachments'},liveTimelineBudgets:{marker:'live'},runtimeLogBudget:{maxEntries:20000,maxBytes:16777216}},api={inspectStoredTimelineAttachmentInventory:async()=>ok(emptyStoredAttachmentInventory()),inspectLoadedLibraryPresence:async()=>ok({exists:false}),collectExportContent:async request=>{chosen=request;if(hook)await hook();if(mode==='collect')return failure('ATTACHMENT_UNAVAILABLE','collect',{missingItems:[{kind:'attachment',ref:'one',code:'missing'}]});const physical=await emptyClonePhysicalSnapshot(host);return ok({request:{tag:'collected',storedAttachmentSnapshot:physical.selection},coverage:{physicalAttachmentCoverage:physical.coverage,persistentSettingsIncluded:true,currentSessionIncluded:true,native:{scope:'all-native-saves',consistency:'bookend-checked',counts:{current:1,slots:0,implicit:0},attachmentCoverage:'stored-implicit-attachments'},historicalSettings:'historical-runtime-only',configurationModules:['backup','rewind'],logModules:['backup','rewind'],pendingLogsIncluded:true,modsCollectedDuringPreparation:true,latestLiveTimelineIncluded:true}},[{code:'SOURCE_NOTICE'}]);},prepareFullExport:async request=>{builds++;if(mode==='build')return failure('MOD_PACKAGE_UNAVAILABLE','build',{missingItems:[{kind:'mod-package',ref:'one',code:'unavailable'}]});if(mode==='dispose')dead=true;return ok({handle:'export-handle',manifest:{completion:'complete',missingItems:[],continuity:{state:'not-provided'}}});},releaseExport:handle=>{released.push(handle);return ok({released:true});}},exporter=createCloneContentExport(host,api,()=>dead);`);return e;}
test('one shared forced selection includes all native metadata/attachments, mods, settings, logs and live library without full-clone claim',async()=>{const e=setup(),r=await e.run(async function(){const pending=exporter.prepare(plan);plan.runtimeLogBudget.maxEntries=1;const result=await pending;return {result,chosen,builds};});assert.equal(r.result.ok,true);assert.equal(r.chosen.native.includeCurrent,true);assert.equal(r.chosen.native.includeImplicitRecords,true);assert.equal(r.chosen.native.includeStoredAttachments,true);assert.equal(r.chosen.mods.packages,true);assert.equal(r.chosen.mods.names,'all');assert.deepEqual(Array.from(r.chosen.logModules),['backup','rewind']);assert.deepEqual(Array.from(r.chosen.configurationModules),['backup','rewind']);assert.equal(r.chosen.historicalSettings,true);assert.equal(r.chosen.missingPolicy,'stop');assert.equal(r.chosen.runtimeLogBudget.maxEntries,20000);assert.equal(r.result.value.cloneContentExport.fullClone,false);assert.equal(r.result.value.cloneContentExport.completeCloneImportImplemented,false);assert.equal(r.result.value.cloneContentExport.pendingLogsIncluded,true);assert.equal(r.result.value.cloneContentExport.requiredCategories.length,9);assert.equal(r.builds,1);});
test('missing collection or mod body propagates original reason/list and never rebuilds an explicit-partial fallback',async()=>{for(const action of ['collect','build']){const e=setup();e.context.action=action;const r=await e.run(async function(){mode=action;return {result:await exporter.prepare(plan),builds};});assert.equal(r.result.code,action==='collect'?'ATTACHMENT_UNAVAILABLE':'MOD_PACKAGE_UNAVAILABLE');assert.equal(r.result.details.partialFallbackUsed,false);assert.equal(r.result.details.missingItems.length,1);assert.equal(r.builds,action==='collect'?0:1);}});
test('preabort, unknown fields/getters and simultaneous preparations expose no late export',async()=>{const e=setup(),r=await e.run(async function(){const c=new host.AbortController();c.abort();const cancel=await exporter.prepare(plan,{signal:c.signal}),unknown=await exporter.prepare({...plan,missingPolicy:'explicit-partial'});let gets=0;const getter=await exporter.prepare({...plan,get runtimeLogBudget(){gets++;return {};}}),pending=exporter.prepare(plan),busy=await exporter.prepare(plan);return {cancel,unknown,getter,busy,first:await pending,gets,builds};});assert.equal(r.cancel.code,'CANCELLED');assert.equal(r.unknown.code,'REQUEST_INVALID');assert.equal(r.getter.ok,false);assert.equal(r.gets,0);assert.equal(r.busy.code,'OPERATION_BUSY');assert.equal(r.first.ok,true);assert.equal(r.builds,1);});
test('late cancellation avoids build and disposal after preparation releases retained export once',async()=>{for(const action of ['cancel','dispose']){const e=setup();e.context.action=action;const r=await e.run(async function(){const c=new host.AbortController();if(action==='cancel')hook=async()=>c.abort();else mode='dispose';return {result:await exporter.prepare(plan,{signal:c.signal}),builds,released};});assert.equal(r.result.code,action==='cancel'?'CANCELLED':'MODULE_DISPOSED');assert.equal(r.builds,action==='cancel'?0:1);assert.deepEqual(Array.from(r.released),action==='cancel'?[]:['export-handle']);}});

test('an existing independent library without explicit budgets refuses rather than publishing a smaller full selection',async()=>{const e=setup(),r=await e.run(async function(){api.inspectLoadedLibraryPresence=async()=>ok({exists:true});return {result:await exporter.prepare(plan),builds};});assert.equal(r.result.code,'LOADED_LIBRARY_BUDGET_REQUIRED');assert.equal(r.result.details.partialFallbackUsed,false);assert.equal(r.result.details.cloneExportStage,'collect-loaded-library');assert.equal(r.builds,0);});
test('explicit loaded snapshot selection and recursive budgets freeze with the common content request',async()=>{const e=setup(),r=await e.run(async function(){plan.loadedLibraryBudgets={marker:'original'};plan.loadedArchiveBudget={maxDepth:8,maxBytes:1000000,maxMs:1000};let observed,builtRequest;api.prepareLoadedLibrarySnapshot=async(b,o)=>{observed={b,o};return ok({wire:'owned-wire',recordSha256:'a'.repeat(64),wireSha256:'b'.repeat(64),archiveCount:1,entryCount:7});};api.prepareFullExport=async request=>{builtRequest=request;return ok({handle:'owned',manifest:{completion:'complete',missingItems:[],continuity:{state:'not-provided'}}});};const pending=exporter.prepare(plan);plan.loadedLibraryBudgets.marker='changed';plan.loadedArchiveBudget.maxDepth=1;const result=await pending;return {result,observed,builtRequest};});assert.equal(r.result.ok,true,JSON.stringify(r.result));assert.equal(r.observed.b.marker,'original');assert.equal(r.observed.o.loadedArchiveBudget.maxDepth,8);assert.equal(r.builtRequest.loadedLibrary.wire,'owned-wire');assert.equal(r.result.value.cloneContentExport.loadedLibraryCoverage.entryCount,7);});

test('forced full export refuses uncarried physical rows before ZIP preparation with explicit counts',async()=>{const e=setup(),r=await e.run(async function(){api.inspectStoredTimelineAttachmentInventory=async()=>{const v=emptyStoredAttachmentInventory();v.entries=[{classification:'orphan'}];v.counts.orphan=1;v.physicalRowsObserved=1;return ok(v);};return {result:await exporter.prepare(plan),builds};});assert.equal(r.result.code,'ATTACHMENT_COVERAGE_CHANGED');assert.equal(r.result.details.cloneExportStage,'check-physical-attachment-coverage');assert.equal(r.result.details.storedAttachmentCoverage.counts.orphan,1);assert.equal(r.result.details.partialFallbackUsed,false);assert.equal(r.builds,0);});

function absentPresence(namespace){
 return {namespace,scope:'rewind|'+namespace,state:'verified-absent',
  ranges:['AutoBackup2.Timeline','AutoBackup2.RuntimeLog','AutoBackup2.RuntimeSettings','AutoBackup2.ActiveRuntimeSettings']
   .map(database=>({database,state:'verified-absent',reason:'database-not-present'})),
  consistency:'per-database-readonly-transactions',inspectedAt:'2026-12-04T00:00:00.000Z',persistentDataWritten:false,
  sourceAuthenticated:false,timelineScope:'all-rows-conservative',logAndSettingsScope:'current-namespace-rewind'};
}
test('provider absent and persistence verified empty selects backup-only v6 and checks both bookends',async()=>{
 const e=setup();e.evaluate(absentPresence.toString());
 const r=await e.run(async function(){
  let inspections=0;api.inspectConnectedRewindExport=()=>failure('REWIND_EXPORT_UNAVAILABLE','inspect');
  api.inspectRewindPersistentPresence=async()=>{inspections++;return ok(absentPresence(host.Config.saves.id));};
  const original=api.collectExportContent;
  api.collectExportContent=async request=>{const r=await original(request);Object.assign(r.value.coverage,{
   configurationModules:['backup'],persistentConfigurationModules:['backup'],logModules:['backup'],
   persistentSettingsIncluded:false,historicalSettings:null,latestLiveTimelineIncluded:false});return r;};
  let builtCollection;
  api.prepareFullExport=async request=>{builds++;builtCollection=request.confirmedCollection;return ok({handle:'h',manifest:{completion:'complete',missingItems:[],continuity:{state:'not-provided'}}});};
  return {result:await exporter.prepare(plan),chosen,inspections,get collection(){return builtCollection;}};
 });
 assert.equal(r.result.ok,true,JSON.stringify(r.result));
 assert.equal(r.collection.format,'ab2-confirmed-content-collection-v6');
 assert.equal(r.inspections,3);
 assert.deepEqual(Array.from(r.chosen.configurationModules),['backup']);
 assert.equal(r.chosen.historicalSettings,false);
 assert.equal(Object.hasOwn(r.chosen,'liveTimelineBudgets'),false);
});
test('missing provider never turns retained data read errors or changing absence into partial success',async()=>{
 for(const fault of ['present','error','changed','provider']){
  const e=setup();e.evaluate(absentPresence.toString());e.context.probeFault=fault;
  const r=await e.run(async function(){
   let calls=0;api.inspectConnectedRewindExport=()=>probeFault==='provider'&&calls>0?ok({available:true}):failure('REWIND_EXPORT_UNAVAILABLE','inspect');
   api.inspectRewindPersistentPresence=async()=>{calls++;if(probeFault==='error')return failure('PRESENCE_BLOCKED','probe');
    const p=absentPresence(host.Config.saves.id);if(probeFault==='present'||probeFault==='changed'&&calls>1)p.state='present';return ok(p);};
   const original=api.collectExportContent;api.collectExportContent=async request=>{const r=await original(request);
    Object.assign(r.value.coverage,{configurationModules:['backup'],persistentConfigurationModules:['backup'],logModules:['backup'],
    historicalSettings:null,latestLiveTimelineIncluded:false});return r;};
   return {result:await exporter.prepare(plan),builds};
  });
  assert.equal(r.result.ok,false,fault);assert.equal(r.builds,0,fault);
  if(fault==='error')assert.equal(r.result.details.rewindProbeFailed,true);
 }
});

test('provider appearing inside the final probe rejects and releases the prepared handle once',async()=>{
 const e=setup();e.evaluate(absentPresence.toString());
 const r=await e.run(async function(){
  let probes=0,available=false;
  api.inspectConnectedRewindExport=()=>available?ok({available:true}):failure('REWIND_EXPORT_UNAVAILABLE','inspect');
  api.inspectRewindPersistentPresence=async()=>{if(++probes===3)available=true;return ok(absentPresence(host.Config.saves.id));};
  const original=api.collectExportContent;api.collectExportContent=async request=>{const r=await original(request);
   Object.assign(r.value.coverage,{configurationModules:['backup'],persistentConfigurationModules:['backup'],logModules:['backup'],
   historicalSettings:null,latestLiveTimelineIncluded:false});return r;};
  return {result:await exporter.prepare(plan),builds,released};
 });
 assert.equal(r.result.code,'SOURCE_CHANGED');
 assert.equal(r.builds,1);
 assert.deepEqual(Array.from(r.released),['export-handle']);
});
