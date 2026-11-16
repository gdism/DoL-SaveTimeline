// No configure/enable call before observing the real default startup and cold results.
module.exports=async function defaultHistorical(phase,previous){
 const api=window.AutoBackup2Rewind,backup=window.AutoBackup2Backup,sc=window.SugarCube,ensure=(v,m)=>{if(!v)throw Error(m);},text=JSON._real_stringify.bind(JSON),pause=ms=>new Promise(r=>setTimeout(r,ms));
 if(!api)return {status:'passed',rewindAbsent:true,restartRequired:false};
 const S=sc.State,E=sc.Engine,initial=api.inspectAutomaticHistoricalExtraction();
 ensure(initial.ok&&initial.value.enabled&&!initial.value.hasExplicitParameters&&initial.value.parameterSource==='confirmed-defaults'&&initial.value.missingParameters.length===0,'Default configuration was not active '+text(initial));
 const b=initial.value.parameters.budget;ensure(b.inventory.maxCandidates===5000&&b.inventory.pageSize===10&&b.inventory.delayMs===10&&b.extraction.batchSize===1&&b.extraction.delayMs===100&&b.extraction.batchBudget.entryBudget.useConfiguredPacing&&b.reuse.pageSize===50&&b.reuse.maxPages===100&&b.reuse.reconstructionBudget.maxReads===20000&&b.reuse.reconstructionBudget.maxPayloadBytes===268435456&&b.reuse.reconstructionBudget.maxMs===120000,'Confirmed default budgets differ');
 E.play('Start2');for(let i=0;i<4;i++)E.play('Orphanage Intro');for(let i=0;i<100&&!S.variables.weatherObj?.starSeed;i++)await pause(20);
 async function finished(){for(let i=0;i<16000;i++){const s=api.inspectAutomaticHistoricalExtraction();ensure(s.ok,'Default inspection unavailable');if(['failed','complete'].includes(s.value.phase)&&!s.value.current?.inFlight)return s.value;await pause(10);}throw Error('Default startup timeout');}
 async function stable(){for(let i=0;i<4000;i++){const q=api.inspectAutomaticTimelineRecording().value;ensure(!q.problem,'Realtime recording failed '+text(q));if(!api.inspectReadPriority().value.realtimeBusy)return;await pause(10);}throw Error('Realtime did not settle');}
 await stable();const done=await finished();
 if(!backup){ensure(done.phase==='failed'&&done.problem?.code==='INVENTORY_INCOMPLETE','Absent implicit provider was hidden '+text(done));}
 else ensure(done.phase==='complete','Combined default extraction failed '+text(done));
 if(phase==='start'){
  ensure(E.isIdle()&&!document.querySelector('#passages .error'),'Healthy source unavailable');ensure(await idb.saveState(1,'Owned zero-config idb')===true&&sc.Save.slots.save(0,'Owned zero-config legacy')===true,'Native fixtures failed');
  if(backup)for(let i=0;i<3;i++)ensure((await backup.storeNativeSave({requestId:crypto.randomUUID(),text:sc.Save.serialize(),profileRef:null,sourceBackend:'current',captureRevision:'b'.repeat(64)})).ok,'Implicit fixture failed');
  return {status:'passed',restartRequired:true,zeroConfigurationStartupObserved:true,defaultParameterSource:done.parameterSource,initialPhase:done.phase,standaloneImplicitUnavailable:!backup,expectedColdSources:backup?5:2};
 }
 if(!backup){
  // Preserve explicit failed coverage; the independent module can still process its readable native sources.
  api.cancelAutomaticHistoricalExtraction();ensure(api.releaseAutomaticHistoricalExtraction().ok,'Failed default release refused');ensure(api.configureAutomaticHistoricalExtraction({request:{backends:['idb','legacy'],includeImplicit:false},budget:{}}).ok,'Explicit native-only scope refused');ensure(api.enableAutomaticHistoricalExtraction().ok,'Native-only background refused');
 }
 const extracted=backup?done:await finished();ensure(extracted.phase==='complete'&&extracted.current.current.completedSources===previous.expectedColdSources&&extracted.current.current.newlyExtractedSources===previous.expectedColdSources,'Cold default source extraction differs '+text(extracted));
 const h=extracted.background,receipts=[];let offset=0;do{const p=api.readHistoricalBackgroundReceipts(h,{offset,limit:10});ensure(p.ok,'Default receipts failed');receipts.push(...p.value.entries);offset=p.value.nextOffset;}while(offset!==null);
 for(const row of receipts){const r=await api.readTimelineReplayWindow(row.receipt.lastVerified.nodeId);ensure(r.ok&&r.value.nativeState.history.length===row.receipt.verified,'Cold native window was not independently readable '+text(r));}
 ensure(api.releaseAutomaticHistoricalExtraction().ok&&api.retryAutomaticHistoricalExtraction().ok,'Manual next observation refused');const reused=await finished();ensure(reused.phase==='complete'&&reused.current.current.reusedSources===previous.expectedColdSources&&reused.current.current.newlyExtractedSources===0,'Default frozen parameters did not reuse prior chains '+text(reused));
 return {status:'passed',zeroConfigurationColdExtraction:!!backup,standaloneMissingProviderExplicit:!backup,standaloneExplicitNativeExtraction:!backup,verifiedSources:receipts.length,verifiedEntries:extracted.current.current.verifiedEntries,allWindowsReadable:true,nextObservationReusedAll:true,scope:'Combined zero-config full readable scope; standalone absent implicit provider remains an explicit coverage gap, native-only override verified'};
};
