// Frozen protection inventory only. No live-store reads, removal authority or source authentication.
function createCloneTargetInventory(host,providedDecoder){
 const data=createDataTools(host.JSON),bytes=createByteTools(host),clock=()=>host.performance?.now?.()??Date.now();
 const issue=(code,reason)=>{throw Object.assign(Error(reason),{code});},sha=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
 const defaults=()=>({maxRecords:200000,maxTableEncodedBytes:268435456,maxMs:120000});
 async function compare(source,target,binding,input,options){
  const budget=copyTimelineSnapshotBudget(input===undefined?defaults():input),started=clock(),groups=[];let rows=0,encodedBytes=0,decoder;
  function check(){options?.check?.();if(options?.signal?.aborted)issue('CANCELLED','Frozen inventory cancelled');if(clock()-started>budget.maxMs)issue('CLONE_INVENTORY_BUDGET_EXCEEDED','Frozen inventory elapsed budget exceeded');}
  function canonical(v){if(v===null||typeof v!=='object')return v;if(Array.isArray(v))return v.map(canonical);return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])]));}
  check();if(!source?.contentVerified||!target?.contentVerified||!source.confirmedCollection?.contentBindingsVerified||!sha(binding?.headerSha256)||source.sha256!==binding.sourceArchiveSha256||target.sha256!==binding.targetArchiveSha256)issue('CLONE_PROTECTION_INCOMPLETE','Inventory requires two verified archives bound to a ready protection');
  async function collect(values,key,exactEncoding){
   const result=new Map();for(const row of values){check();if(++rows>budget.maxRecords)issue('CLONE_INVENTORY_BUDGET_EXCEEDED','Frozen inventory row budget exceeded');const id=row?.[key];if(typeof id!=='string'||!id||result.has(id))issue('CLONE_INVENTORY_INVALID','Missing or duplicate frozen inventory identity');
    const text=data.stringify(exactEncoding?row:canonical(row)),raw=bytes.bytes(text);encodedBytes+=raw.length;if(encodedBytes>budget.maxTableEncodedBytes)issue('CLONE_INVENTORY_BUDGET_EXCEEDED','Frozen inventory encoded-row budget exceeded');const digest=await bytes.sha256(raw);check();result.set(id,digest);if(rows%32===0)await new Promise(resolve=>host.setTimeout(resolve,0));
   }return result;
  }
  async function group(name,sourceRows,targetRows,key,extra){
   const a=sourceRows===null?null:await collect(sourceRows,key,extra?.exactEncoding===true),b=targetRows===null?null:await collect(targetRows,key,extra?.exactEncoding===true),entries=[],counts={sourceOnly:0,targetOnly:0,identical:0,conflict:0,unclassified:0};
   for(const id of [...new Set([...(a?.keys()||[]),...(b?.keys()||[])])].sort()){
    check();const s=a?.get(id)||null,t=b?.get(id)||null,status=!a||!b||extra?.sourceComplete===false||extra?.targetComplete===false?'unclassified':s&&t?s===t?'identical':'conflict':s?'sourceOnly':'targetOnly';counts[status]++;entries.push({id,status,sourceSha256:s,targetSha256:t});
   }
   groups.push({name,sourceScope:a?extra?.sourceComplete===false?'partially-declared':'declared':'not-declared',targetScope:b?extra?.targetComplete===false?'partially-declared':'declared':'not-declared',comparison:extra?.exactEncoding?'exact-serialization':'structural-content',eligibleForFutureRemoval:extra?.excluded!==true&&a!==null&&b!==null&&extra?.sourceComplete!==false&&extra?.targetComplete!==false,counts,entries});
  }
  async function timeline(archive){
   if(!archive.liveTimeline)return null;check();const envelope=data.parsePlain(archive.liveTimeline.wire,archive.liveTimeline.wire.length);if(envelope.recordSha256!==archive.liveTimeline.recordSha256)issue('CLONE_INVENTORY_INVALID','Verified live-library binding differs');
   decoder=decoder||(providedDecoder||createTimelineCompression(host,()=>false,()=>{check();const p=host.rewindReadPriority;return !!p?.value?.realtimeBusy;}));const result=await decoder.decode(envelope.chainWire,options?.liveTimelineBudgets?.compression,{signal:options?.signal});if(!result?.ok)issue(result?.code||'CLONE_INVENTORY_INVALID',result?.details?.reason||'Timeline inventory decode failed');check();const snapshot=data.parse(result.value.snapshotWire),tables=['profiles','branches','writers','nodes','payloads','jobs','replayContexts'];if(snapshot.format!=='ab2-timeline-table-snapshot-v1'||!snapshot.tables||Object.keys(snapshot.tables).length!==tables.length||tables.some(k=>!Array.isArray(snapshot.tables[k])))issue('CLONE_INVENTORY_INVALID','Complete verified timeline tables required');return snapshot.tables;
  }
  function loaded(archive){if(!archive.loadedLibrary)return null;const wire=archive.loadedLibrary.wire,v=data.parse(wire);data.validateNativeTree(v);if(v.recordSha256!==archive.loadedLibrary.recordSha256||!['ab2-loaded-library-v1','ab2-loaded-library-v2'].includes(v.format))issue('CLONE_INVENTORY_INVALID','Verified loaded-library binding differs');return v;}
  function logs(archive){return archive.runtimeLogs.length?archive.runtimeLogs.flatMap(packet=>packet.text===''?[]:packet.text.trimEnd().split('\n').map(line=>data.parsePlain(line,65536))):null;}
  try{
   await group('implicit-records',source.implicitRecords.map(v=>v.record),target.implicitRecords.map(v=>v.record),'backupId');
   const sides=a=>a.timelineAttachments.map(v=>{if(!v.storedRecord)issue('CLONE_INVENTORY_INVALID','Stored attachment identity required');return v.storedRecord;});await group('stored-attachments',sides(source),sides(target),'backupId');
   const sl=loaded(source),tl=loaded(target),sourceArchives=sl?.archives.map(a=>({archiveSha256:a.archiveSha256,byteCount:a.byteCount}))??null,sourceEntries=sl?sl.entries.slice():null;
   const nativeAdmission=!!sl&&Number.isSafeInteger(source.byteCount)&&source.byteCount>0;
   if(nativeAdmission){
    sourceArchives.push({archiveSha256:source.sha256,byteCount:source.byteCount});
    // Same immutable mapping schema as loaded-saves.entries(); compatibility is tested against it.
    for(const s of source.saves){
     check();if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s.entryId)||!sha(s.sha256)||typeof s.text!=='string')issue('CLONE_INVENTORY_INVALID','Known source native entry identity required');
     const body={format:'ab2-loaded-save-v1',loadedSaveId:source.sha256+':'+s.entryId,archiveSha256:source.sha256,entryId:s.entryId,nativeSha256:s.sha256,kind:s.kind,slotRef:s.slotRef||null,backupId:s.backupId||null,sourceRevision:s.sourceRevision||null,nativeBytes:bytes.bytes(s.text).length};
     sourceEntries.push({...data.nativeData(body),recordSha256:await bytes.sha256(bytes.bytes(data.stringify(body)))});check();
    }
   }
   await group('loaded-archives',sourceArchives,tl?.archives.map(a=>({archiveSha256:a.archiveSha256,byteCount:a.byteCount}))??null,'archiveSha256');
   await group('loaded-entries',sourceEntries,tl?.entries??null,'loadedSaveId');await group('loaded-slots',sl?.format==='ab2-loaded-library-v2'?sl.slots:null,tl?.format==='ab2-loaded-library-v2'?tl.slots:null,'slotId');
   // The actual store has one global event ID key across both module scopes.
   await group('runtime-logs',logs(source),logs(target),'id',{excluded:true,sourceComplete:source.runtimeLogs.length===2,targetComplete:target.runtimeLogs.length===2});
   const st=await timeline(source),tt=await timeline(target),keys={profiles:'profileId',branches:'branchId',writers:'writerId',nodes:'nodeId',payloads:'nodeId',jobs:'nodeId',replayContexts:'rootNodeId'};
   for(const [name,key]of Object.entries(keys))await group('timeline.'+name,st?.[name]??null,tt?.[name]??null,key,{exactEncoding:true});
   const native=a=>a.saves.filter(s=>s.kind==='slot').map(s=>({slotIdentity:data.stringify(canonical(s.slotRef)),nativeSha256:s.sha256}));await group('native-slots',native(source),native(target),'slotIdentity',{excluded:true});check();
   return {format:'ab2-clone-target-inventory-v1',...binding,scope:'frozen-source-and-target-protection',groups,rowsChecked:rows,encodedRowBytes:encodedBytes,budget,sourceNativeAdmissionIncluded:nativeAdmission,sourceNativeAdmissionEntries:nativeAdmission?source.saves.length:0,liveStateRevalidated:false,removalAuthorized:false,recordsRemoved:0,stateApplied:false,persistentDataWritten:false,sourceAuthenticated:false,fullClone:false,limitations:['FROZEN_PROTECTION_ONLY','CURRENT_PROGRESS_AND_CONFIGURATION_HANDLED_SEPARATELY','NATIVE_SLOTS_EXCLUDED','OPERATION_LOGS_RETAINED_FOR_DIAGNOSIS','LIVE_DEPENDENCIES_AND_CURRENT_ROWS_REQUIRE_REVALIDATION']};
  }finally{if(decoder&&!providedDecoder)decoder.dispose();}
 }
 return Object.freeze({compare,defaults});
}
