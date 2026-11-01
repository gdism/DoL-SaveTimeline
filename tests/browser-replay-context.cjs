// Pure root-context codec, actual native frames and fixed task-owned save fixture.
module.exports=async function probeReplayContext(realSave){
 const api=window.AutoBackup2Rewind,sc=window.SugarCube,ensure=(v,m)=>{if(!v)throw Error(m);},parse=JSON._real_parse.bind(JSON),text=JSON._real_stringify.bind(JSON);
 if(!api){ensure(!window.AutoBackup2Backup.captureReplayContext,'Backup-only enabled rewind context API');return {status:'passed',rewindAbsent:true};}
 sc.Engine.play('Start2');for(let i=0;i<4;i++)sc.Engine.play('Orphanage Intro');sc.State.goTo(3);sc.Engine.show();
 for(let i=0;i<100&&!sc.State.variables.weatherObj?.starSeed;i++)await new Promise(resolve=>setTimeout(resolve,20));
 ensure(sc.State.variables.weatherObj?.starSeed&&!document.querySelector('#passages .error'),'Healthy context fixture failed');
 const reports=[];
 function probe(label){
  const state=sc.State,history=state.history,active=state.variables,before=api.captureSessionSnapshot();ensure(before.ok,'Readonly complete reference capture failed '+text(before));
  const reference=parse(before.value.wire),root=api.captureMoment();ensure(root.ok,'Root moment unavailable');let t=performance.now();const captured=api.captureReplayContext(root.value.wire),captureMs=performance.now()-t;
  ensure(captured.ok,'Root context capture failed '+text(captured));t=performance.now();const decoded=api.decodeReplayContext(captured.value.wire,root.value.wire),decodeMs=performance.now()-t;ensure(decoded.ok,'Root context decode failed '+text(decoded));
  const raw=parse(captured.value.wire),n=raw.native;ensure(n.prefixFrames.length===state.activeIndex&&n.futureFrames.length===state.history.length-state.activeIndex-1,'Context frame count differs');
  ensure(n.prefixFrames.every((wire,i)=>wire===reference.native.frames[i])&&n.futureFrames.every((wire,i)=>wire===reference.native.frames[state.activeIndex+1+i]),'Context did not preserve exact typed frames');
  ensure(text(n.expired)===text(reference.native.expired)&&n.qc===reference.native.qc&&n.maxStates===sc.Config.history.maxStates&&n.maxExpired===(sc.Config.history.maxExpired===Infinity?null:sc.Config.history.maxExpired),'Context lost native settings or expired titles');
  ensure(!Object.hasOwn(n,'rootWire')&&!Object.hasOwn(n,'rootMoment')&&!captured.value.rootSlotIncluded,'Root slot was duplicated in the context payload');
  ensure(history===state.history&&active===state.variables&&api.captureSessionSnapshot().value.wire===before.value.wire,'Pure context codec changed game state/references');
  reports.push({label:label,historyCount:history.length,index:state.activeIndex,prefixFrames:n.prefixFrames.length,futureFrames:n.futureFrames.length,expiredTitles:n.expired.length,
   wireChars:captured.value.charCount,captureMs,decodeMs,exactTypedFrameWires:true,nativeSettingsPreserved:true,rootSlotExcluded:true,rootFullShaBindingStillRequiresContainer:true,readonly:true,
   nativeErrors:[...document.querySelectorAll('#passages .error')].map(e=>e.textContent)});
 }
 probe('healthy-native-5');
 let nativeImportError=null;try{sc.Save.deserialize(realSave);}catch(e){nativeImportError=e.message;}
 ensure(sc.State.history.length===20&&sc.State.activeIndex===16,'Fixed 20-frame save did not load its reviewed native shape');probe('legacy-20-readonly-not-healthy-restore');
 ensure(!(await indexedDB.databases()).some(db=>db.name.startsWith('AutoBackup2.')),'Pure context codec opened mod storage');
 return {status:'passed',cases:reports,nativeImportError,modStorageUnopened:true,scope:'Pure root context only; legacy native input already has errors; not persisted context, protected timeline restore or performance acceptance'};
};
