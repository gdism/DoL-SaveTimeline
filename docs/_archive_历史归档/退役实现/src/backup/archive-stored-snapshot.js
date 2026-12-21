// Container transport for exact physical sidecar snapshots; never publishes a normal record.
function createArchiveStoredAttachmentSnapshot(host){
 const data=createDataTools(host.JSON),bytes=createByteTools(host),codec=createStoredAttachmentSnapshot(host,()=>false),scope='all-physical-sidecar-payload-rows',path='attachments/stored/index.json';
 const issue=(code,message)=>{throw Object.assign(Error(message),{code});},value=r=>{if(!r?.ok)issue(r?.code||'ATTACHMENT_SNAPSHOT_INVALID',r?.details?.reason||'Physical attachment snapshot unavailable');return r.value;};
 const exact=(v,keys)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
 function copy(input){
  const v=data.nativeData(input);if(!exact(v,['wire','budget'])||typeof v.wire!=='string'||!v.wire.length)issue('REQUEST_INVALID','Exact physical snapshot wire and caller budget required');
  const budget=copyTimelineSnapshotBudget(v.budget);if(v.wire.length>budget.maxTableEncodedBytes)issue('ATTACHMENT_SNAPSHOT_BUDGET_EXCEEDED','Physical snapshot input exceeds budget');return {wire:v.wire,budget};
 }
 function context(budget,options){const started=host.performance?.now?.()??Date.now();return ()=>{options?.check?.();if(options?.signal?.aborted)issue('CANCELLED','Physical snapshot container cancelled');if((host.performance?.now?.()??Date.now())-started>budget.maxMs)issue('ATTACHMENT_SNAPSHOT_BUDGET_EXCEEDED','Physical snapshot transport elapsed budget exceeded');};}
 function normalCoverage(proof,originalRecords){
  if(proof?.storageIntegrityVerified!==true||!Array.isArray(proof.snapshot?.rows)||!Array.isArray(originalRecords))issue('ATTACHMENT_COVERAGE_UNVERIFIED','Verified physical snapshot and original normal records required');
  const normals=new Map(),rows=new Map(proof.snapshot.rows.map(r=>[r.backupId,r])),counts={bound:0,staged:0,unbound:0,orphan:0,pendingNormalRecords:0,pendingWithoutSidecar:0};
  for(const item of originalRecords){const n=createArchiveImplicitRecord(host).freeze(item.record);if(item.backupId!==undefined&&item.backupId!==n.backupId||normals.has(n.backupId)||!(n.status==='ready'&&['absent','stored-verified'].includes(n.attachmentState)||n.status==='pending-attachment'&&n.attachmentState==='required-unavailable'))issue('ATTACHMENT_COVERAGE_UNVERIFIED','Known original normal publication state required');normals.set(n.backupId,n);if(n.status==='pending-attachment'){counts.pendingNormalRecords++;if(!rows.has(n.backupId))counts.pendingWithoutSidecar++;}if(n.attachmentState==='stored-verified'&&!rows.has(n.backupId))issue('ATTACHMENT_UNAVAILABLE','Declared complete normal sidecar missing from physical snapshot');}
  for(const row of rows.values()){const n=normals.get(row.backupId);if(!n){counts.orphan++;continue;}if(n.payloadSha256!==row.normalPayloadSha256)issue('ATTACHMENT_COVERAGE_CHANGED','Physical sidecar and original normal payload differ');if(n.attachmentState==='stored-verified'){const ref=n.attachmentRef;if(ref?.attachmentRecordSha256!==row.recordSha256||ref.wireSha256!==row.wireSha256||ref.wireChars!==row.wireChars)issue('ATTACHMENT_COVERAGE_CHANGED','Original completed reference differs from physical sidecar');counts.bound++;}else counts[n.status==='pending-attachment'?'staged':'unbound']++;}
  return {scope,recordSha256:proof.recordSha256,wireSha256:proof.wireSha256,sidecarRows:proof.sidecarRows,localOperationReceiptsExcluded:proof.localOperationReceiptsExcluded,counts};
 }
 async function pack(input,attachments,add,options,originalRecords=[]){
  const selected=copy(input),check=context(selected.budget,options),proof=value(await codec.verify(selected.wire,selected.budget,{signal:options?.signal}));check();
  if(!proof.compatible)issue('ENVIRONMENT_MISMATCH','Physical snapshot production environment differs');
  const snapshot=data.nativeData(proof.snapshot),byId=new Map(attachments.map(a=>[a.backupId,a])),ids=new Set(snapshot.rows.map(r=>r.backupId)),wirePaths=[];
  for(const a of attachments)if(!ids.has(a.backupId))issue('ATTACHMENT_COVERAGE_CHANGED','Physical snapshot omits a selected normal attachment');
  for(const row of snapshot.rows){
   check();const normal=byId.get(row.backupId),wire=row.wire;let bodyPath;
   if(normal){if(normal.wire!==wire||normal.storedRecord?.recordSha256!==row.recordSha256)issue('ATTACHMENT_COVERAGE_CHANGED','Physical snapshot differs from selected normal attachment');bodyPath='attachments/'+row.backupId+'.ab2chain.json';}
   else{bodyPath='attachments/stored/'+row.backupId+'.ab2chain.json';await add(bodyPath,bytes.bytes(wire),{kind:'stored-attachment-body',backupId:row.backupId,formatVersion:'ab2-normal-timeline-attachment-v1'});check();}
   row.wire=null;wirePaths.push(bodyPath);
  }
  const index={format:'ab2-stored-attachment-archive-index-v1',snapshot,wirePaths};await add(path,bytes.bytes(data.stringify(index)),{kind:'stored-attachment-index',formatVersion:index.format});check();
  return {descriptor:{state:'included',scope,path,wireSha256:proof.wireSha256,recordSha256:proof.recordSha256,sidecarRows:proof.sidecarRows,localOperationReceiptsExcluded:proof.localOperationReceiptsExcluded},proof:{...proof,normalCoverage:normalCoverage(proof,originalRecords)}};
 }
 async function unpack(index,descriptor,attachments,bodies,budget,environment,options,originalRecords=[]){
  if(!budget)issue('REQUEST_INVALID','Caller physical snapshot budget required');const frozen=copyTimelineSnapshotBudget(data.nativeData(budget)),check=context(frozen,options);check();
  if(!exact(descriptor,['state','scope','path','wireSha256','recordSha256','sidecarRows','localOperationReceiptsExcluded'])||descriptor.state!=='included'||descriptor.scope!==scope||descriptor.path!==path||!exact(index,['format','snapshot','wirePaths'])||index.format!=='ab2-stored-attachment-archive-index-v1'||!Array.isArray(index.snapshot?.rows)||!Array.isArray(index.wirePaths)||index.wirePaths.length!==index.snapshot.rows.length||index.wirePaths.length>frozen.maxRecords)issue('ARCHIVE_FORMAT_INVALID','Known exact physical snapshot index required');
  const packet=data.nativeData(index.snapshot),seen=new Set(),usedBodies=new Set(),byId=new Map(attachments.map(a=>[a.backupId,a]));
  if(packet.environment?.gameVersion!==environment.gameVersion||packet.environment?.engineVersion!==environment.engineVersion)issue('ARCHIVE_FORMAT_INVALID','Snapshot production environment differs from container');
  let encoded=bytes.bytes(data.stringify(index)).length;
  for(let i=0;i<packet.rows.length;i++){
   check();const row=packet.rows[i],p=index.wirePaths[i],normal=byId.get(row?.backupId),body=bodies.get(row?.backupId);
   if(!row||row.wire!==null||seen.has(row.backupId))issue('ARCHIVE_FORMAT_INVALID','Unique physical row placeholders required');seen.add(row.backupId);
   const expected=normal?'attachments/'+row.backupId+'.ab2chain.json':'attachments/stored/'+row.backupId+'.ab2chain.json';if(p!==expected||normal&&body||!normal&&!body)issue('ARCHIVE_FORMAT_INVALID','Physical attachment path or body reuse differs');
   if(normal){if(normal.storedRecord?.recordSha256!==row.recordSha256)issue('ATTACHMENT_COVERAGE_CHANGED','Physical snapshot storage metadata differs from normal attachment');row.wire=normal.wire;}
   else{row.wire=body.wire;usedBodies.add(row.backupId);}
   if((encoded+=bytes.bytes(row.wire).length)>frozen.maxTableEncodedBytes)issue('ATTACHMENT_SNAPSHOT_BUDGET_EXCEEDED','Physical snapshot reconstructed input exceeds budget');
  }
  if(usedBodies.size!==bodies.size||attachments.some(a=>!seen.has(a.backupId)))issue('ARCHIVE_FORMAT_INVALID','Undeclared physical attachment body or omitted normal attachment');
  const wire=data.stringify(packet),proof=value(await codec.verify(wire,frozen,{signal:options?.signal,expectedWireSha256:descriptor.wireSha256}));check();
  if(proof.recordSha256!==descriptor.recordSha256||proof.sidecarRows!==descriptor.sidecarRows||proof.localOperationReceiptsExcluded!==descriptor.localOperationReceiptsExcluded)issue('HASH_MISMATCH','Physical snapshot descriptor differs');
  return {...proof,wire,normalCoverage:normalCoverage(proof,originalRecords),originalSnapshotReconstructed:true,normalRecordsPublished:false};
 }
 return Object.freeze({copy,pack,unpack,normalCoverage});
}
