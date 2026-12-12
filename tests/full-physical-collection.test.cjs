const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{setup:base}=require('./archive-normal-fixture.cjs');
function setup(){const e=base();for(const f of ['src/backup/stored-attachment-snapshot.js','src/backup/archive-stored-snapshot.js','src/backup/all-native.js','src/backup/collection-receipt.js'])e.evaluate(fs.readFileSync(f,'utf8'));e.evaluate(`var sourceRecord,physicalRows,sourceMode,sideReads=0,physicalFault={},physicalBudget={maxRecords:100,maxTableEncodedBytes:4000000,maxMs:120000};
async function initialize(mode='bound'){
 await normalSource(true);host.engineVersion='2.36.1+34';host.StartConfig.version='0.5.12.13';sourceMode=mode;sourceRecord=cloneImport(request.implicitRecords[0].record);physicalRows=[cloneImport(sideRow)];
 if(['staged','pending-empty'].includes(mode)){sourceRecord.status='pending-attachment';sourceRecord.attachmentState='required-unavailable';delete sourceRecord.attachmentRef;}
 if(mode==='unbound'){sourceRecord.attachmentState='absent';delete sourceRecord.attachmentRef;}
 sourceRecord.recordSha256=await createByteTools(host).sha256(new host.TextEncoder().encode(dataTools.stringify(Object.fromEntries(Object.entries(sourceRecord).filter(([k])=>!['status','verifiedAt','revision','recordSha256'].includes(k))))));
 if(mode==='pending-empty'||mode==='missing')physicalRows=[];
 if(mode==='conflict'){physicalRows[0].normalPayloadSha256='f'.repeat(64);physicalRows[0].recordSha256=await createByteTools(host).sha256(new host.TextEncoder().encode(dataTools.stringify(Object.fromEntries(Object.entries(physicalRows[0]).filter(([k])=>!['wire','recordSha256'].includes(k))))));}
}
var physicalApi={enumerateSlots:async()=>ok({backends:[{backend:'idb',status:'available'},{backend:'legacy',status:'available'}],slots:[]}),queryImplicit:async()=>ok({entries:sourceMode==='orphan'?[]:[cloneImport(sourceRecord)],exhausted:true,nextCursor:null}),readImplicit:async()=>ok({record:cloneImport(sourceRecord),text:normal}),readStoredTimelineAttachment:async()=>{sideReads++;const {wire,...record}=cloneImport(sideRow);return ok({storedPreparedChainVerified:true,immutable:true,record,recordSha256:record.recordSha256,wire});},prepareStoredTimelineAttachmentSnapshot:async()=>{const inventory={capture:async()=>ok({format:'ab2-stored-attachment-inventory-v1',scope:'all-physical-sidecar-rows',normalMetadataBookendChecked:true,attachmentSnapshotAtomic:true,persistentDataWritten:false,stateApplied:false,frozenRows:cloneImport(physicalRows),physicalRowsObserved:physicalRows.length,counts:{localReceipts:0}})};const result=await createStoredAttachmentSnapshot(host,()=>false,inventory).prepare(physicalBudget);physicalFault.afterSnapshot?.();return result;}};
async function collect(){return createAllNativeCollector(host,physicalApi).collect({includeCurrent:false,includeImplicitRecords:true,includeStoredAttachments:true,includePhysicalAttachments:true,attachmentBudgets:{...B,snapshot:cloneImport(physicalBudget)}});}
async function receiptParts(result){const v=result.value,coverage={persistentSettingsIncluded:true,currentSessionIncluded:true,physicalAttachmentCoverage:v.physicalAttachmentCoverage,native:{scope:'all-native-saves',consistency:'bookend-checked',counts:{current:1,slots:0,implicit:v.implicitRecords.length},attachmentCoverage:'stored-implicit-attachments'},configurationModules:['backup','rewind'],logModules:['backup','rewind'],historicalSettings:'historical-runtime-only',latestLiveTimelineIncluded:true,modsCollectedDuringPreparation:true,pendingLogsIncluded:true},receipt=createConfirmedCollectionReceipt(host),c=receipt.fromCollection(coverage),normalEntries=v.saves.map(s=>({kind:'implicit-save',backupId:s.backupId,nativeOnly:s.nativeOnly})),sideEntries=v.timelineAttachments.map(s=>({backupId:s.backupId,storedRecord:s.storedRecord})),p=await createStoredAttachmentSnapshot(host,()=>false).verify(v.storedAttachmentSnapshot.wire,physicalBudget);if(!p.ok)throw Error(dataTools.stringify(p));const m={packageVersion:13,requestId:host.crypto.randomUUID(),environment:{},completion:'complete',missingItems:[],coverage:{scope:'selected-content',fullClone:false},selection:{mods:{packages:true,names:'all'},runtimeConfigurations:['backup','rewind'],runtimeLogs:['backup','rewind'],historicalSettings:true,liveTimeline:true,currentSession:true,persistentRuntimeConfigurations:['backup','rewind'],storedAttachmentSnapshot:true},entries:[{kind:'current-save'},{kind:'current-session'},{kind:'persistent-runtime-configuration'},{kind:'persistent-runtime-configuration'},...normalEntries],implicitRecords:{entries:v.implicitRecords},timelineAttachments:{entries:sideEntries},liveTimeline:{state:'included',scope:'all-persisted-timelines-all-branches'},runtimeConfigurations:{state:'included'},runtimeLogs:{state:'included'},historicalSettings:{state:'included'},currentSession:{state:'included'},persistentRuntimeConfigurations:{state:'included',scope:'stored-snapshot-and-activation'},storedAttachmentSnapshot:{...c.physicalAttachments}};delete m.storedAttachmentSnapshot.counts;return {receipt,c,m,records:v.implicitRecords,proof:p.value,logs:['backup','rewind'].map(k=>({scope:k+'|dol',pendingIncluded:true,format:'ab2-runtime-log-jsonl-v2'}))};}
`);return e;}
test('full native collection preserves bound staged unbound orphan and pending-without-sidecar original states',async()=>{for(const mode of ['bound','staged','unbound','orphan','pending-empty']){const e=setup();e.context.mode=mode;const r=await e.run(async function(){await initialize(mode);const before=dataTools.stringify({sourceRecord,physicalRows}),result=await collect();return {result,sideReads,unchanged:before===dataTools.stringify({sourceRecord,physicalRows}),state:sourceRecord.status};});assert.equal(r.result.ok,true,mode+JSON.stringify(r));assert.equal(r.unchanged,true);assert.equal(r.sideReads,mode==='bound'?1:0);assert.equal(r.result.value.storedAttachmentSnapshot.wire.length>0,true);const c=r.result.value.physicalAttachmentCoverage.counts;if(mode==='pending-empty'){assert.equal(c.pendingNormalRecords,1);assert.equal(c.pendingWithoutSidecar,1);}else assert.equal(c[mode],1);if(mode==='staged')assert.equal(r.result.value.implicitRecords[0].record.status,'pending-attachment');}});
test('declared-complete missing sidecar and payload conflict refuse complete capture without changing source',async()=>{for(const mode of ['missing','conflict']){const e=setup();e.context.mode=mode;const r=await e.run(async function(){await initialize(mode);const before=dataTools.stringify({sourceRecord,physicalRows}),result=await collect();return {result,unchanged:before===dataTools.stringify({sourceRecord,physicalRows})};});assert.equal(r.result.ok,false);assert.equal(r.result.code,mode==='missing'?'ATTACHMENT_UNAVAILABLE':'ATTACHMENT_COVERAGE_CHANGED');assert.equal(r.unchanged,true);}});
test('normal revision changed after physical freeze refuses the source bookend instead of mixing snapshots',async()=>{const e=setup(),r=await e.run(async function(){await initialize('staged');physicalFault.afterSnapshot=()=>sourceRecord.revision++;return collect();});assert.equal(r.code,'SOURCE_CHANGED');});
test('v5 collection receipt independently binds exact physical classification and preserves pending publication',async()=>{for(const mode of ['bound','staged','unbound','orphan','pending-empty']){const e=setup();e.context.mode=mode;const r=await e.run(async function(){await initialize(mode);const collected=await collect(),p=await receiptParts(collected),built=await p.receipt.build(p.m,p.c,p.records,p.logs,p.proof),verified=await p.receipt.verify(p.m,built,p.records,p.logs,p.proof);return {verified,collection:built.collection};});assert.equal(r.collection.format,'ab2-confirmed-content-collection-v5');assert.equal(r.verified.physicalAttachmentsIncluded,true);assert.equal(r.verified.contentBindingsVerified,true);assert.equal(r.verified.fullGameClone,false);if(mode==='staged')assert.equal(r.collection.physicalAttachments.counts.pendingNormalRecords,1);}});
test('rehashed v5 cannot lie about snapshot identity classification or original pending state',async()=>{for(const mode of ['count','digest','publication','missing-proof','wrong-version']){const e=setup();e.context.mode=mode;const r=await e.run(async function(){await initialize('staged');const p=await receiptParts(await collect());if(mode==='count'){p.c.physicalAttachments.counts.staged=0;p.c.physicalAttachments.counts.orphan=1;p.c.physicalAttachments.counts.pendingWithoutSidecar=1;}if(mode==='digest')p.c.physicalAttachments.recordSha256='e'.repeat(64);if(mode==='publication'){p.records=cloneImport(p.records);p.records[0].record.status='ready';}if(mode==='wrong-version')p.m.packageVersion=12;try{await p.receipt.build(p.m,p.c,p.records,p.logs,mode==='missing-proof'?null:p.proof);return null;}catch(e){return e.code;}});assert.ok(['COLLECTION_RECEIPT_INVALID','ATTACHMENT_COVERAGE_UNVERIFIED'].includes(r),mode+String(r));}});

test('v6 binds backup-only content to explicit rewind absence without weakening v5',async()=>{
 const e=setup();
 const r=await e.run(async function(){
  await initialize('pending-empty');
  const p=await receiptParts(await collect()),namespace=host.Config.saves.id;
  const presence={namespace,scope:'rewind|'+namespace,state:'verified-absent',
   ranges:['AutoBackup2.Timeline','AutoBackup2.RuntimeLog','AutoBackup2.RuntimeSettings','AutoBackup2.ActiveRuntimeSettings']
    .map(database=>({database,state:'verified-absent',reason:'known-layout-inspected'})),
   consistency:'per-database-readonly-transactions',inspectedAt:'2026-12-04T00:00:00.000Z',
   persistentDataWritten:false,sourceAuthenticated:false,timelineScope:'all-rows-conservative',
   logAndSettingsScope:'current-namespace-rewind'};
  p.c.format='ab2-confirmed-content-collection-v6';p.c.rewindPresence=presence;
  for(const k of ['runtimeConfigurations','runtimeLogs','persistentRuntimeConfigurations'])p.m.selection[k]=['backup'];
  delete p.m.selection.historicalSettings;delete p.m.selection.liveTimeline;
  p.m.historicalSettings=null;p.m.liveTimeline=null;
  p.m.entries.splice(p.m.entries.findIndex(e=>e.kind==='persistent-runtime-configuration'),1);
  p.logs=p.logs.slice(0,1).map(p=>({...p,scope:'backup|'+namespace}));
  const built=await p.receipt.build(p.m,p.c,p.records,p.logs,p.proof);
  const verified=await p.receipt.verify(p.m,built,p.records,p.logs,p.proof);
  const changes=[
   c=>c.rewindPresence.state='present',
   c=>c.rewindPresence.ranges.pop(),
   c=>c.rewindPresence.ranges[0].state='unknown',
   c=>c.rewindPresence.sourceAuthenticated=true,
   c=>c.rewindPresence.namespace='other',
   c=>c.format='ab2-confirmed-content-collection-v5'
  ],rejected=[];
  for(const change of changes){
   const c=cloneImport(p.c);change(c);
   try{await p.receipt.build(p.m,c,p.records,p.logs,p.proof);rejected.push(false);}catch(error){rejected.push(error.code==='COLLECTION_RECEIPT_INVALID');}
  }
  const foreign=cloneImport(p.c);foreign.rewindPresence.namespace='other';foreign.rewindPresence.scope='rewind|other';
  try{await p.receipt.build(p.m,foreign,p.records,[{...p.logs[0],scope:'backup|other'}],p.proof);rejected.push(false);}
  catch(error){rejected.push(error.code==='COLLECTION_RECEIPT_INVALID');}
  const m=cloneImport(p.m);m.selection.liveTimeline=true;
  try{await p.receipt.build(m,p.c,p.records,p.logs,p.proof);rejected.push(false);}catch(error){rejected.push(error.code==='COLLECTION_RECEIPT_INVALID');}
  const produced=p.receipt.fromCollection({rewindPresence:presence,native:p.c.native,
   physicalAttachmentCoverage:p.c.physicalAttachments,currentSessionIncluded:true,persistentSettingsIncluded:true,
   persistentConfigurationModules:['backup'],configurationModules:['backup'],logModules:['backup'],
   historicalSettings:null,latestLiveTimelineIncluded:false,modsCollectedDuringPreparation:true,pendingLogsIncluded:true});
  return {verified,rejected,produced};
 });
 assert.equal(r.verified.contentBindingsVerified,true);
 assert.equal(r.verified.rewindPresence.state,'verified-absent');
 assert.equal(r.verified.sourceAuthenticated,false);
 assert.equal(r.produced.format,'ab2-confirmed-content-collection-v6');
 assert.ok(r.rejected.every(Boolean),JSON.stringify(r.rejected));
});

test('v6 backup-only receipt survives real archive build and inspection without opening player databases',async()=>{
 const e=setup();
 for(const f of ['src/adapters/loader/mods.js','src/shared/session-snapshot.js','src/backup/native-session.js',
  'src/backup/current-session.js','src/shared/runtime-configuration.js','src/shared/runtime-configuration-storage.js',
  'src/shared/persistent-runtime-configuration.js'])e.evaluate(fs.readFileSync(f,'utf8'));
 const r=await e.run(async function(){
  await initialize('orphan');physicalRows=[];host.State=realState;realState.create('first');
  const collected=await collect(),v=collected.value,environment={namespace:host.Config.saves.id,gameVersion:host.StartConfig.version,engineVersion:host.engineVersion};
  const current=createNativeSaveCodec(host).captureCurrent({historyDepth:'all'});if(!current.ok)throw Error(dataTools.stringify(current));
  const session=createSessionSnapshotCodec(host).capture();if(!session.ok)throw Error(dataTools.stringify(session));
  const persistent=await createPersistentRuntimeConfigurationCodec(host).seal('backup',null,null);
  const config=await createRuntimeConfigurationRecord(host).capture('backup',{logging:{enabled:true,automatic:true,intervalMs:5000,
   sharedLimits:{maxEvents:1000,maxBytes:8388608},localLimits:{maxEvents:1000,maxBytes:8388608},usesSharedLimits:true},rewind:null},environment);
  const logs=(await emptyLogs()).map(p=>({...p,format:'ab2-runtime-log-jsonl-v2',durableSnapshot:false,pendingIncluded:true,
   pendingCutoff:{capturedAt:'2026-12-04T00:00:00.000Z',pendingEntries:0,pendingBytes:0,rejectedEvents:0,unreportedRejectedEvents:0}}));
  const presence={namespace:environment.namespace,scope:'rewind|'+environment.namespace,state:'verified-absent',
   ranges:['AutoBackup2.Timeline','AutoBackup2.RuntimeLog','AutoBackup2.RuntimeSettings','AutoBackup2.ActiveRuntimeSettings'].map(database=>({database,state:'verified-absent',reason:'database-not-present'})),
   consistency:'per-database-readonly-transactions',inspectedAt:'2026-12-04T00:00:00.000Z',persistentDataWritten:false,sourceAuthenticated:false,
   timelineScope:'all-rows-conservative',logAndSettingsScope:'current-namespace-rewind'};
  const receipt=createConfirmedCollectionReceipt(host).fromCollection({rewindPresence:presence,
   native:{scope:'all-native-saves',consistency:'bookend-checked',counts:{current:1,slots:0,implicit:0},attachmentCoverage:'stored-implicit-attachments'},
   physicalAttachmentCoverage:v.physicalAttachmentCoverage,currentSessionIncluded:true,persistentSettingsIncluded:true,
   persistentConfigurationModules:['backup'],configurationModules:['backup'],logModules:['backup'],historicalSettings:null,
   latestLiveTimelineIncluded:false,modsCollectedDuringPreparation:true,pendingLogsIncluded:true});
  host.modUtils={version:'test',getModListNameNoAlias:()=>[],getModAndFromInfo:()=>null};
  const hash=await createByteTools(host).sha256(new host.TextEncoder().encode(current.value.text));
  const request={requestId:host.crypto.randomUUID(),saves:[{kind:'current',text:current.value.text}],mods:{packages:true,names:'all'},missingPolicy:'stop',
   currentSession:{wire:session.value.wire,nativeSha256:hash,capturedAt:'2026-12-04T00:00:00.000Z'},
   persistentRuntimeConfigurations:[{module:'backup',wire:persistent.wire}],runtimeConfigurations:[config],runtimeLogs:logs,
   storedAttachmentSnapshot:v.storedAttachmentSnapshot,confirmedCollection:receipt};
  const built=await builder.build(request);
  if(!built.ok)return {built};
  const read=await inspector.inspect(built.value.bytes,BB,{attachmentBudgets:{...B,snapshot:physicalBudget}});
  const other=JSON.parse(JSON.stringify(receipt));
  other.rewindPresence.timelineScope='verified-foreign-excluded';
  const mismatch=await builder.build({...request,confirmedCollection:other});
  other.rewindPresence.ranges[0].reason='only-foreign-namespaces';
  const second=await builder.build({...request,confirmedCollection:other});
  const imported=second.ok?await inspector.inspect(second.value.bytes,BB,{attachmentBudgets:{...B,snapshot:physicalBudget}}):second;
  return {built,read,dbCalls,mismatch,imported};
 });
 assert.equal(r.mismatch.ok,false);
 assert.equal(r.imported.ok,true,JSON.stringify(r.imported.code));
 assert.equal(r.imported.value.confirmedCollection.rewindPresence.timelineScope,'verified-foreign-excluded');
 assert.equal(r.built.ok,true,JSON.stringify(r.built));
 assert.equal(r.read.ok,true,JSON.stringify(r.read));
 assert.equal(r.read.value.confirmedCollection.rewindPresence.state,'verified-absent');
 assert.equal(r.read.value.manifest.packageVersion,13);
 assert.equal(r.read.value.runtimeConfigurations.length,1);
 assert.equal(r.dbCalls,0);
});
