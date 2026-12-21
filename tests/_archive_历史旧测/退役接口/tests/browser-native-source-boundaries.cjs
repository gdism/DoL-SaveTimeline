// Read-only native boundary evidence in the runner's disposable game profile.
// No wrapper, automatic producer, source adoption, or product restore is installed.
module.exports=async function nativeSourceBoundaries(){
 const api=window.AutoBackup2Rewind,sc=window.SugarCube,ensure=(v,m)=>{if(!v)throw Error(m);};
 if(!api)return {status:'passed',rewindAbsent:true};
 const S=sc.State,E=sc.Engine,$=window.jQuery,ids=new WeakMap(),seen=new WeakSet(),events=[];let serial=0,phase='prepare';
 const id=x=>{if(!ids.has(x))ids.set(x,++serial);return ids.get(x);};
 function snapshot(){const c=api.inspectCoordination();ensure(c.ok,'Source coordinator unavailable');return {historyId:id(S.history),momentId:id(S.history[S.activeIndex]),index:S.activeIndex,length:S.history.length,sourceInstanceId:c.value.source.sourceInstanceId,generation:c.value.source.generation,revision:c.value.source.revision};}
 function current(){return S.history[S.activeIndex];}
 function wire(){const r=api.captureMoment();ensure(r.ok,'Native entry capture unavailable');return r.value.wire;}
 const descriptor=(object,key)=>{const d=Object.getOwnPropertyDescriptor(object,key);return {own:!!d,callable:typeof object[key]==='function',writable:d?.writable??null,configurable:d?.configurable??null,getter:!!d?.get};};
 E.play('Start2');for(let i=0;i<4;i++)E.play('Orphanage Intro');S.goTo(3);E.show();
 for(let i=0;i<100&&!S.variables.weatherObj?.starSeed;i++)await new Promise(r=>setTimeout(r,20));
 ensure(S.variables.weatherObj?.starSeed&&E.isIdle()&&!document.querySelector('#passages .error'),'Unhealthy native boundary fixture');
 ensure(sc.Config.history.maxStates===5,'Probe requires the reviewed native five-frame cap');
 const initial=snapshot(),descriptors={stateGoTo:descriptor(S,'goTo'),stateUnmarshal:descriptor(S,'unmarshalForSave'),enginePlay:descriptor(E,'play'),engineBackward:descriptor(E,'backward'),engineForward:descriptor(E,'forward'),engineShow:descriptor(E,'show')};seen.add(current());
 $(document).on(':historyupdate.ab2NativeBoundary :passageinit.ab2NativeBoundary :passageend.ab2NativeBoundary',event=>{
  events.push(Object.assign({phase,event:String(event.type).replace(/^:/,''),knownMomentBeforeEvent:seen.has(current()),engineIdle:E.isIdle()},snapshot()));seen.add(current());
 });
 try{
  const steps=[];for(let i=0;i<3;i++){phase='play-'+i;E.play(S.passage);steps.push(snapshot());}
  ensure(steps.every(s=>s.historyId===initial.historyId&&s.sourceInstanceId===initial.sourceInstanceId)&&new Set(steps.map(s=>s.momentId)).size===3,'Ordinary native play changed source or reused an entry identity');
  ensure(steps[1].index===steps[2].index&&steps[1].momentId!==steps[2].momentId,'Native cap did not distinguish equal indices from distinct steps');
  phase='show-only';const beforeShow=snapshot();E.show();const afterShow=snapshot();ensure(beforeShow.historyId===afterShow.historyId&&beforeShow.momentId===afterShow.momentId&&beforeShow.sourceInstanceId===afterShow.sourceInstanceId&&!events.some(e=>e.phase===phase&&e.event==='historyupdate'),'Redraw unexpectedly created a native step');
  phase='known-backward';const forwardTarget=current(),backTarget=S.history[S.activeIndex-1];ensure(seen.has(backTarget),'Back target was not actually observed');E.backward();const backward=snapshot();ensure(current()===backTarget&&backward.historyId===initial.historyId&&backward.sourceInstanceId===initial.sourceInstanceId,'Native backward did not activate the same observed entry');
  phase='known-forward';E.forward();const forward=snapshot();ensure(current()===forwardTarget&&forward.historyId===initial.historyId&&forward.sourceInstanceId===initial.sourceInstanceId,'Native forward did not activate the observed future');
  phase='same-value-unmarshal';const entryBefore=wire(),oldHistory=S.history,oldMoment=current(),native=S.marshalForSave();S.unmarshalForSave(native);const replacement=snapshot();ensure(S.history!==oldHistory&&current()!==oldMoment&&replacement.sourceInstanceId!==initial.sourceInstanceId&&wire()===entryBefore,'Same-value native replacement did not preserve payload while changing instance');E.show();
  ensure(E.isIdle()&&!document.querySelector('#passages .error'),'Native boundary probe produced a game error');
  return {status:'passed',gameVersion:window.StartConfig?.version||null,engineVersion:sc.version.toString(),nativeCap:5,initial,steps,beforeShow,afterShow,backward,forward,replacement,descriptors,events,
   distinctStepsAtEqualIndex:true,redrawDoesNotCreateStep:true,knownNavigationKeepsHistoryAndMomentIdentity:true,sameValueReplacementChangesSource:true,sameEntryWireAcrossReplacement:true,
   noNativeWrappers:true,noAutomaticProducer:true,noPersistentSourceAdoption:true,scope:'Observed identities only; no character authentication, slot/file load-hook audit, automatic source controller or default startup'};
 }finally{$(document).off('.ab2NativeBoundary');}
};
