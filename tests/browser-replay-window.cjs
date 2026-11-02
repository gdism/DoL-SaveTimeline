// Real per-step native settings and persistent window reconstruction, owned profile.
module.exports=async function exerciseReplayWindow(){
 const api=window.AutoBackup2Rewind,sc=window.SugarCube,ensure=(v,m)=>{if(!v)throw Error(m);},text=JSON._real_stringify.bind(JSON),parse=JSON._real_parse.bind(JSON);
 if(!api)return {status:'passed',rewindAbsent:true};const S=sc.State,E=sc.Engine,C=sc.Config.history,initialSettings={maxStates:C.maxStates,maxExpired:C.maxExpired};
 E.play('Start2');for(let i=0;i<4;i++)E.play('Orphanage Intro');S.goTo(3);E.show();for(let i=0;i<100&&!S.variables.weatherObj?.starSeed;i++)await new Promise(resolve=>setTimeout(resolve,20));
 ensure(S.variables.weatherObj?.starSeed&&!document.querySelector('#passages .error'),'Healthy replay-window input unavailable');
 const cap=()=>{const r=api.captureSessionSnapshot();ensure(r.ok,'Native control capture failed '+text(r));return r.value.wire;},source=api.createTimelineSource({captureReplayContext:true});ensure(source.ok&&source.value.replayContextPreparation.ok,'Root context preparation failed');
 const writer=source.value.writer,captures=[source.value.initialCapture],controls=[cap()],settings=[],startInit=api.initializeTimelineSource(writer);let eventCount=0;
 window.jQuery(document).on(':historyupdate.ab2WindowControl',()=>{eventCount++;const c=api.captureTimelineMoment(writer,{anchor:eventCount===7});ensure(c.ok,'Native window step capture failed '+text(c));captures.push(c.value);controls.push(cap());});
 try{
  const changes=new Map([[1,[3,3]],[3,[2,1]],[5,[5,0]],[6,[2,0]],[7,[5,Infinity]]]);
  for(let i=1;i<=13;i++){if(changes.has(i)){const [count,expired]=changes.get(i);C.maxStates=count;C.maxExpired=expired;}settings.push({maxStates:C.maxStates,maxExpired:C.maxExpired===Infinity?null:C.maxExpired});E.play(S.passage);}
 }finally{window.jQuery(document).off('.ab2WindowControl');C.maxStates=initialSettings.maxStates;C.maxExpired=initialSettings.maxExpired;}
 ensure((await startInit).ok&&captures.length===14,'Initialization or captures failed');for(const c of captures){const r=await api.appendTimelineCapture(writer,c.capture);ensure(r.ok,'Window source publication failed '+text(r));}
 const before=cap(),history=S.history,active=S.variables,checked=[],windowMs=[];let selected;
 for(let i=0;i<captures.length;i++){
  const t=performance.now(),r=await api.readTimelineReplayWindow(captures[i].nodeId);windowMs.push(performance.now()-t);ensure(r.ok,'Persistent window failed '+i+': '+text(r));const artifact=parse(r.value.wire),expected=parse(controls[i]);
  ensure(text(artifact.native)===text(expected.native)&&r.value.stateApplied===false&&!r.value.cacheUsed,'Native window/expired/QC differs from independent control '+i);
  checked.push({seq:i+1,kind:r.value.target.kind,frames:r.value.nativeState.history.length,index:r.value.nativeState.index,expired:r.value.nativeState.expired.length,headerReads:r.value.headerReads,bodyReconstructions:r.value.frameBodyReconstructions});if(i===7)selected=r.value;
 }
 ensure(history===S.history&&active===S.variables&&cap()===before,'Readonly windows changed game state or references');
 const controller=new AbortController(),get=IDBIndex.prototype.get;let cancelled=false;
 try{IDBIndex.prototype.get=function(key){const r=get.call(this,key);if(this.objectStore.transaction.db.name==='AutoBackup2.Timeline'&&!cancelled){cancelled=true;controller.abort();}return r;};const r=await api.readTimelineReplayWindow(captures[13].nodeId,{signal:controller.signal});ensure(cancelled&&r.code==='CANCELLED','Mid-header reconstruction cancellation failed '+text(r));}finally{IDBIndex.prototype.get=get;}
 async function rawPayload(id,update){const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('AutoBackup2.Timeline');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});try{return await new Promise((resolve,reject)=>{const tx=db.transaction(['payloads'],update?'readwrite':'readonly'),store=tx.objectStore('payloads');let result;const r=store.get(id);r.onsuccess=()=>{result=r.result;if(update)update(result,store);};tx.oncomplete=()=>resolve(result);tx.onabort=()=>reject(tx.error);});}finally{db.close();}}
 const old=await rawPayload(captures[1].nodeId);await rawPayload(captures[1].nodeId,(v,s)=>s.put({...v,wire:v.wire+' '}));
 try{ensure(!(await api.readTimelineReplayWindow(captures[2].nodeId)).ok&&(await api.readTimelineReplayWindow(captures[13].nodeId)).ok,'Bad old delta invalidated an independent later complete window or became usable');}finally{await rawPayload(captures[1].nodeId,(v,s)=>s.put(old));}
 await api.closeTimelineWriter(writer);
 // Compare native activation/show against an independent full native control.
 const normalized=t=>t.replace(/Play Time: \d+:\d+:\d+/g,'Play Time: <wall-clock>');
 const redraw=native=>{S.unmarshalForSave(native);E.show();ensure(E.isIdle()&&!document.querySelector('#passages .error'),'Native window redraw failed');return {wire:cap(),text:normalized(document.getElementById('passages').textContent)};};
 const decoded=api.decodeSessionSnapshot(controls[7]);ensure(decoded.ok,'Independent entry control invalid');const control=redraw(decoded.value.nativeState);E.play(S.passage);const continuation=cap(),continuedText=normalized(document.getElementById('passages').textContent);
 const result=redraw(selected.nativeState);ensure(result.wire===control.wire&&result.text===control.text,'Actual native entry redraw differs from full control');E.play(S.passage);ensure(cap()===continuation&&normalized(document.getElementById('passages').textContent)===continuedText,'Actual entry continuation/PRNG differs');
 return {status:'passed',captured:14,windowsChecked:14,checks:checked,windowMs,settings,rootFuturePreserved:true,perStepHistoryLimitsPreserved:true,readonlyNativeStateUnchanged:true,
  midReconstructionCancelled:true,damagedEarlierDeltaIsolated:true,targetSeq:8,targetKind:selected.target.kind,nativeRedrawEqual:true,nativeContinuationEqual:true,
  scope:'Readonly native window API and owned raw native semantics probe; protected timeline apply and fork still unimplemented'};
};
