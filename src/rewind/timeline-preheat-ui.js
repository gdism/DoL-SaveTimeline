// Selection-owned, explicit-only preheat controls. Never calls any restore application API.
function createTimelinePreheatUIFlow(host,api,notify){
 const schema=createTimelineSchemas(host);let selected=null,jobSelection=null,handle=null,status=null,problem=null,disposed=false;
 const copy=v=>v?schema.clone(v):null,emit=()=>{try{notify?.();}catch(_){}},error=(c,r)=>failure(c,'preheat-ui',{reason:r});
 function inspect(){return {selection:copy(selected),jobSelection:copy(jobSelection),obsolete:!!jobSelection&&(!selected||selected.nodeId!==jobSelection.nodeId||selected.recordSha256!==jobSelection.recordSha256),status:copy(status),problem:copy(problem),canStart:!!selected&&!disposed&&!status?.processing&&!status?.inFlight};}
 function refresh(){if(disposed)return error('MODULE_DISPOSED','Preheat controls disposed');if(!handle)return ok(inspect());const r=api.inspectTimelinePreheat(handle);if(r.ok)status=schema.clone(r.value);else problem={code:r.code,details:r.details||{}};emit();return r;}
 function cancel(){if(!handle)return ok({cancelRequested:false});const r=api.cancelTimelinePreheat(handle);if(!r.ok)problem={code:r.code,details:r.details||{}};refresh();return r;}
 function select(row){if(disposed)return;if((selected?.nodeId||null)===(row?.nodeId||null)&&(selected?.recordSha256||null)===(row?.recordSha256||null))return;cancel();selected=row?{nodeId:row.nodeId,recordSha256:row.recordSha256}:null;emit();}
 function start(input){
  if(disposed)return error('MODULE_DISPOSED','Preheat controls disposed');
  try{
   if(!selected)return error('REQUEST_INVALID','Select a recorded step first');const q=schema.clone(input),keys=['maxEntries','maxEncodedBytes','maxReads','maxPayloadBytes','maxMs','delayMs','blockedPollMs'];if(!q||Object.keys(q).length!==7||keys.some(k=>!Number.isSafeInteger(q[k])||q[k]<1))throw Error('Fill all seven finite positive parameters');
   const budget={reconstructionBudget:copyReconstructionBudget({maxReads:q.maxReads,maxPayloadBytes:q.maxPayloadBytes,maxMs:q.maxMs}),delayMs:q.delayMs,blockedPollMs:q.blockedPollMs},cache={maxEntries:q.maxEntries,maxEncodedBytes:q.maxEncodedBytes};createVerifiedTimelineCache(host).configure(cache);if(q.delayMs>60000||q.blockedPollMs>60000)throw Error('Scheduling parameters exceed range');
   if(handle){const r=refresh();if(!r.ok)return r;if(status.processing||status.inFlight)return error('OPERATION_BUSY','Wait for actual preheat outcome');const released=api.releaseTimelinePreheat(handle);if(!released.ok)return released;handle=null;}
   const r=api.startTimelineWindowPreheat([schema.clone(selected)],budget,{cache:cache});if(!r.ok){problem={code:r.code,details:r.details||{}};emit();return r;}handle=r.value.preheat;jobSelection=copy(selected);problem=null;refresh();return ok({started:true,stateApplied:false});
  }catch(e){problem={code:e.code||'REQUEST_INVALID',details:{reason:e.message}};emit();return error(problem.code,e.message);}
 }
 return {inspect:inspect,select:select,start:start,refresh:refresh,cancel:cancel,dispose:()=>{if(disposed)return;cancel();if(handle&&!status?.inFlight)api.releaseTimelinePreheat(handle);disposed=true;}};
}
