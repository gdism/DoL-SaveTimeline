// Historical events are imported exactly; current environment observation state stays local.
function createFullArchiveLogImport(host,isDisposed,inspect,providedStore){
 const data=createDataTools(host.JSON);let store=providedStore;
 const environment=()=>data.stringify({namespace:host.Config?.saves?.id,gameVersion:host.StartConfig?.version,engineVersion:host.engineVersion}),issue=(code,reason)=>{throw Object.assign(Error(reason),{code});};
 function equal(a,b){if(a===b)return true;if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;const x=Object.keys(a),y=Object.keys(b);return x.length===y.length&&x.every(k=>Object.hasOwn(b,k)&&equal(a[k],b[k]));}
 async function importAll(input,selection,budget,options){
  let committed=false,archiveSha256=null,added=[],total=0;
  try{
   const d=Object.getOwnPropertyDescriptors(selection||{});if(Reflect.ownKeys(d).length!==1||!d.archiveSha256||d.archiveSha256.get||d.archiveSha256.set||typeof d.archiveSha256.value!=='string'||!/^[0-9a-f]{64}$/.test(d.archiveSha256.value))issue('REQUEST_INVALID','Exact archive checksum required');
   archiveSha256=d.archiveSha256.value;const before=environment(),limits=copyRuntimeLogExportBudget(options?.logBudget);
   const check=()=>{if(isDisposed())issue('MODULE_DISPOSED','Log import owner disposed');if(options?.signal?.aborted)issue('CANCELLED','Log import cancelled');if(environment()!==before)issue('ENVIRONMENT_MISMATCH','Log import environment changed');const p=host.rewindReadPriority;if(p!=null&&(!p.ok||p.value?.version!==1||typeof p.value.realtimeBusy!=='boolean'))issue('PRIORITY_UNAVAILABLE','Known realtime priority required');if(!host.Engine?.isIdle?.()||p?.value.realtimeBusy)issue('OPERATION_BUSY','Game and realtime recording have priority');};
   check();const read=await inspect(input,budget,{signal:options?.signal,attachmentBudgets:options?.attachmentBudgets,liveTimelineBudgets:options?.liveTimelineBudgets,loadedLibraryBudgets:options?.loadedLibraryBudgets,loadedArchiveBudget:options?.loadedArchiveBudget,check});check();if(!read.ok)return read;
   const archive=read.value;if(archive.sha256!==archiveSha256)issue('SOURCE_CHANGED','Selected archive changed');if(!archive.compatibility.gameVersion||!archive.compatibility.engineVersion)issue('ENVIRONMENT_MISMATCH','Compatible archive environment required');
   const packets=archive.runtimeLogs,rows=[],seen=new Set(),sourcePending=[];let byteCount=0;
   for(const packet of packets){
    byteCount+=packet.byteCount;if(total+packet.entries>limits.maxEntries||byteCount>limits.maxBytes)issue('LOG_EXPORT_LIMIT','Combined declared logs exceed caller admission budget');
    sourcePending.push({module:packet.scope.split('|')[0],atStart:packet.pendingEventsAtStart,atFinish:packet.pendingEventsAtFinish,included:packet.pendingIncluded===true,...(packet.pendingCutoff?{cutoff:data.nativeData(packet.pendingCutoff)}:{})});
    for(const line of packet.text===''?[]:packet.text.slice(0,-1).split('\n')){check();const row=data.parsePlain(line,65536);if(seen.has(row.id))issue('LOG_CONTENT_INVALID','Duplicate event identity across module packets');seen.add(row.id);rows.push(row);total++;if(total%32===0)await new Promise(resolve=>host.setTimeout(resolve,0));}
   }
   if(rows.length){store=store||createRuntimeLogStore(host);const result=await store.importEvents(rows,options?.signal,check);added=result.addedEventIds;committed=added.length>0;check();const actual=await store.readEvents(rows.map(r=>r.id),options?.signal,check);check();if(!equal(actual,rows))issue('LOG_IMPORT_READBACK_FAILED','Imported original log batch readback differs');}
   return ok({archiveSha256,logsImported:true,eventsVerified:total,eventsAdded:added.length,addedEventIds:added.slice(),alreadyStored:added.length===0,verifiedEmptySelection:total===0,committed,persistentDataWritten:committed,logBatchAtomic:true,environmentLedgerChanged:false,pendingLogsIncluded:packets.length>0&&packets.every(p=>p.pendingIncluded===true),missingDetailCountersApplied:false,sourcePending,scope:'all-declared-operation-log-events',sourceAuthenticated:false,stateApplied:false,settingsApplied:false,fullClone:false});
  }catch(e){return failure(committed?'RECOVERY_PENDING':e.name==='QuotaExceededError'?'QUOTA_EXCEEDED':typeof e.code==='string'?e.code:'LOG_IMPORT_FAILED','import-original-operation-logs',{reason:e.message,cause:e.code||e.name,archiveSha256,eventsAdded:added.length,addedEventIds:added.slice(),committed,persistentDataWritten:committed,logBatchAtomic:true,environmentLedgerChanged:false,stateApplied:false,settingsApplied:false,fullClone:false});}
 }
 return Object.freeze({importAll});
}
