// Metadata only crosses the process boundary. Read every body from durable storage.
module.exports=async function coldModSlots(expected){
 const a=window.AutoBackup2Backup,r=window.AutoBackup2Rewind,sc=window.SugarCube;
 const stage=name=>window.__ab2EntryRestoreProgress={stage:name,at:performance.now()};
 const take=q=>{if(!q?.ok)throw Error(code(q?.code)||'Cold operation failed');return q.value;};
 async function idle(){
  for(let n=0;n<900;n++){
   if(sc.Engine.isIdle()&&(!r||(!take(r.inspectReadPriority()).realtimeBusy&&
      take(r.inspectAutomaticTimelineRecording()).queues.allCapturedVerified)))return;
   await new Promise(resolve=>setTimeout(resolve,50));
  }
  throw Error('Cold process did not become idle');
 }
 if(location.href!==expected.url||Object.hasOwn(window,'__ab2ModExecuted')||
    Object.hasOwn(window,'__ab2PhysicalCloneInput'))throw Error('Expected a fresh same-origin document');
 window.__ab2ModExecuted=0;
 const flow=a.createCloneTransfer();take(flow.configure({budgets:{},executionBudget:{}}));
 const cfg=flow.inspect().admissionBudgets,b=cfg.budgets,o={loadedArchiveBudget:cfg.loadedArchiveBudget};
 flow.dispose();
 async function checkNative(){
  take(await a.checkIDBRecordCopy([1,2,4],expected.idbSha));
  const legacy=take(await a.prepareLegacyTextCopy());
  if(legacy.receipt.sha256!==expected.legacySha||window.__ab2ModExecuted!==0)
   throw Error('Native fixture changed or untrusted expression ran');
 }
 stage('cold-inventory');await idle();await checkNative();
 const page=take(await a.listLoadedSaves({after:null,limit:50},b,o));
 if(page.hasMore||page.entries.length!==4||expected.rows.length!==3||
    !page.entries.some(row=>row.archiveSha256===expected.mixedSha&&row.slotRef?.id==='2'))
  throw Error('Cold independent library inventory differs');
 const selections=new Map();
 for(const wanted of expected.rows){
  const row=page.entries.find(item=>item.loadedSaveId===wanted.loadedSaveId);
  if(!row||row.slotRef?.backend!=='idb'||row.slotRef.id!==wanted.id||
     row.archiveSha256!==expected.sha||row.recordSha256!==wanted.recordSha256)
   throw Error('Cold stored record binding differs');
  const ref={loadedSaveId:row.loadedSaveId,recordSha256:row.recordSha256};
  const body=take(await a.readLoadedSave(ref,b,o));
  if(!body.sourceArchiveVerified||body.archiveSha256!==expected.sha||body.nativeSha256!==wanted.nativeSha256||
     body.currentSession||body.stateApplied!==false||body.nativeSlotsWritten!==false)
   throw Error('Cold source archive or body changed');
  selections.set(wanted.id,ref);
 }
 if(!['1','2','4'].every(id=>selections.has(id)))throw Error('Missing cold slot');
 stage('cold-protect');
 sc.Engine.play('Start2');sc.Engine.play('Orphanage Intro');await idle();
 stage('cold-passive-control');
 let before=take(a.captureSessionSnapshot()).wire;
 const passiveControl={windows:[],stable:false};
 function code(v){return typeof v==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(v)?v:null;}
 const count=()=>Number.isSafeInteger(window.__ab2ModExecuted)?window.__ab2ModExecuted:'invalid';
 function compare(q){
  const same=q?.ok===true&&q.value.wire===before;
  const result={same,captureCode:code(q?.code)};
  if(q?.ok&&!same){
   // Only compare opaque sections locally. No values, paths or wire fragments in evidence.
   const parse=JSON._real_parse,encode=JSON._real_stringify;
   const l=parse(before),v=parse(q.value.wire);
   for(const [group,fields] of [['native',['frames','expired','index','qc']],['active',['variablesWire','passage','random']]])
    for(const field of fields)result[field+'Same']=encode(l[group][field])===encode(v[group][field]);
   result.environmentSame=encode(l.environment)===encode(v.environment);
   result.beforeFrames=l.native.frames.length;result.afterFrames=v.native.frames.length;
  }
  return result;
 }
 function fail(label,facts){
  facts={passiveControl,...facts};
  window.__ab2EntryRestoreProgress={stage:label,at:performance.now(),facts};
  throw Error(label+' '+JSON._real_stringify(facts));
 }
 // Passive control only: up to 10 intervals of at least 700 ms, no restore
 // calls. Two consecutive unchanged samples are required before the single trial.
 let stableIntervals=0;
 for(let n=0;n<10;n++){
  await new Promise(resolve=>setTimeout(resolve,700));
  const sample=a.captureSessionSnapshot();
  if(!sample.ok||count()!==0)fail('cold-control-failed',{captured:sample.ok===true,expressionUntouched:count()===0});
  const diff=compare(sample);
  const flags=Object.fromEntries(Object.entries(diff).filter(([,value])=>typeof value==='boolean'));
  flags.idle=sc.Engine.isIdle()&&(!r||(!take(r.inspectReadPriority()).realtimeBusy&&
    take(r.inspectAutomaticTimelineRecording()).queues.allCapturedVerified));
  passiveControl.windows.push(flags);
  stableIntervals=diff.same&&flags.idle?stableIntervals+1:0;
  before=sample.value.wire;
  if(stableIntervals===2){passiveControl.stable=true;break;}
 }
 if(!passiveControl.stable)fail('cold-control-unstable',{});
 window.__ab2EntryRestoreProgress={stage:'cold-expression-trial',at:performance.now(),passiveControl};
 const beforeCalls=count(),began=performance.now();
 const blocked=await a.prepareLoadedSaveRestore(selections.get('1'),b,o);
 const refusal={ok:blocked?.ok===true,code:code(blocked?.code),phase:code(blocked?.phase),
  stateApplied:blocked?.details?.stateApplied===false?false:null,beforeCalls,afterCalls:count(),
  elapsedMs:performance.now()-began,session:compare(a.captureSessionSnapshot())};
 if(blocked?.ok!==false||blocked.code!=='NATIVE_LOAD_RESTRICTED'||!refusal.session.same||
    beforeCalls!==0||window.__ab2ModExecuted!==0)fail('cold-expression-check',refusal);
 stage('cold-protect-slot-2');
 const prepared=await a.prepareLoadedSaveRestore(selections.get('2'),b,o);
 const ready=prepared?.value;
 const protection={ok:prepared?.ok===true,code:code(prepared?.code),phase:code(prepared?.phase),
  safetyReady:ready?.safetyReady===true,prepared:ready?.prepared===true,ticket:ready?.preparationTicketCurrent===true,
  notApplied:ready?.stateApplied===false,native:ready?.kind==='native-save-restore',
  targetMatches:ready?.targetNativeSha256===expected.rows.find(s=>s.id==='2').nativeSha256,
  archiveMatches:ready?.archiveSha256===expected.sha,session:compare(a.captureSessionSnapshot()),calls:count()};
 if(!protection.ok||!protection.safetyReady||!protection.prepared||!protection.ticket||
    !protection.notApplied||!protection.native||!protection.targetMatches||!protection.archiveMatches||
    !protection.session.same||protection.calls!==0)fail('cold-protection-check',{refusal,protection});
 stage('cold-apply');
 take(await a.applySessionRestore(ready.operationId));await idle();
 const vars=sc.State.history[0].variables,probe=vars.ab2ModProbe;
 if(probe?.a?.value!==2||probe?.b?.value!==2||vars.outfit[3].colors.under_uppercustom[1]!=='green')
  throw Error('Cold native slot 2 body mismatch');
 stage('cold-continue');
 // State.index(n) reads a frame. State.create discards forward history,
 // appends the new moment, trims the head, then sets activeIndex=size-1.
 const state=sc.State,prior=state.history.slice(),index=state.activeIndex,cap=sc.Config.history.maxStates;
 const key='ab2ColdContinuationProbe',sentinel=crypto.randomUUID(),live=state.variables;
 if(!Number.isSafeInteger(cap)||cap<1||index<0||index>=prior.length||
    state.index(index)!==prior[index]||Object.hasOwn(live,key)||prior.some(f=>Object.hasOwn(f.variables,key)))
  fail('cold-continuation-precondition',{cap,index,size:prior.length});
 const trim=Math.max(0,index+2-cap),retained=prior.slice(trim,index+1);
 let continuation,latest;
 Object.defineProperty(live,key,{value:sentinel,enumerable:true,writable:true,configurable:true});
 try{
  sc.Engine.play('Orphanage Intro');
  latest=state.index(state.activeIndex);
  continuation={cap,beforeIndex:index,beforeSize:prior.length,afterIndex:state.activeIndex,
   afterSize:state.history.length,expectedTrim:trim,forwardDiscarded:prior.length-index-1,
   expectedSize:retained.length+1,expectedIndex:retained.length,
   newFrame:!!latest&&!prior.includes(latest)&&latest===state.history.at(-1),
   retainedInOrder:retained.every((f,i)=>state.history[i]===f),
   copiedSentinel:latest?.variables?.[key]===sentinel,
   liveSentinel:state.variables[key]===sentinel,
   targetFrame:latest?.title==='Orphanage Intro',targetPassage:state.passage==='Orphanage Intro'};
 }finally{
  // Remove only this test's unique field before yielding or exporting.
  for(const obj of new Set([live,state.variables,...state.history.map(f=>f.variables)]))
   if(Object.getOwnPropertyDescriptor(obj,key)?.value===sentinel)delete obj[key];
 }
 await idle();
 continuation.stillCurrent=state.index(state.activeIndex)===latest&&state.activeIndex===continuation.expectedIndex&&
  state.history.length===continuation.expectedSize&&state.passage==='Orphanage Intro';
 continuation.probeRemoved=!Object.hasOwn(state.variables,key)&&!state.history.some(f=>Object.hasOwn(f.variables,key));
 if(continuation.afterIndex!==continuation.expectedIndex||continuation.afterSize!==continuation.expectedSize||
    !continuation.newFrame||!continuation.retainedInOrder||!continuation.copiedSentinel||!continuation.liveSentinel||
    !continuation.targetFrame||!continuation.targetPassage||!continuation.stillCurrent||!continuation.probeRemoved)
  fail('cold-continuation-check',{continuation});
 stage('cold-reexport');
 const normal=take(a.captureOrdinaryCurrent({historyDepth:'all'}));
 if(normal.summary.historyCount!==sc.State.history.length)throw Error('Cold current capture truncated');
 const snapshot=take(await a.prepareLoadedLibrarySnapshot(b,o));
 const check=take(await a.verifyLoadedLibrarySnapshot(snapshot.wire,b,o));
 if(!check.sourceArchivesVerified||check.wireSha256!==snapshot.wireSha256||check.entryCount!==4||check.archiveCount!==2)
  throw Error('Cold independent library re-export differs');
 await checkNative();
 return {status:'passed',passiveControl,refusal,protection,continuation,archiveSha256:expected.sha,sourceArchivesVerified:true,entryCount:check.entryCount,
  archiveCount:check.archiveCount,reexportSha256:check.wireSha256,restoredId:2,blockedId:1,blockedCode:blocked.code,
  targetNativeSha256:ready.targetNativeSha256,operationId:ready.operationId,safetyReady:true,continued:true,
  currentHistoryCount:normal.summary.historyCount,nativeIdsChecked:[1,2,4],idbSha256:expected.idbSha,
  legacySha256:expected.legacySha,expressionCalls:window.__ab2ModExecuted};
};
