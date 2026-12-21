// Native entry replay semantics only, in the runner's disposable game profile.
// This probe is not a protected product restore API or the K4 milestone.
module.exports=async function probeEntryReplay(){
 const sc=window.SugarCube,api=window.AutoBackup2Rewind,ensure=(v,m)=>{if(!v)throw Error(m);},text=JSON._real_stringify.bind(JSON),parse=JSON._real_parse.bind(JSON);
 if(!api)return {status:'passed',rewindAbsent:true};
 const S=sc.State,E=sc.Engine,cap=()=>{const r=api.captureSessionSnapshot();ensure(r.ok,'Complete session capture failed');return r.value.wire;};
 E.play('Start2');for(let i=0;i<4;i++)E.play('Orphanage Intro');S.goTo(3);E.show();
 for(let i=0;i<100&&!S.variables.weatherObj?.starSeed;i++)await new Promise(resolve=>setTimeout(resolve,20));
 ensure(S.variables.weatherObj?.starSeed&&E.isIdle()&&!document.querySelector('#passages .error'),'Unhealthy real native input');
 const root=parse(cap()),producer=api.startTimelineRecording();ensure(producer.ok,'Producer could not start');const h=producer.value.recording;
 let entryControl,entries=0;
 window.jQuery(document).on(':historyupdate.ab2EntryControl',()=>{entries++;if(entries===7)entryControl=cap();});
 try{for(let i=0;i<12;i++)E.play(S.passage);}finally{window.jQuery(document).off('.ab2EntryControl');}
 const before=api.inspectTimelineRecording(h).value,nodeIds=before.pendingNodes.map(row=>row.nodeId);ensure(before.captured===13&&entryControl,'Entry target was not observed');
 for(let i=0;i<5000;i++){const s=api.inspectTimelineRecording(h).value;if(!s.pending&&!s.inFlight)break;ensure(!s.problem,'Producer failed '+text(s.problem));await new Promise(resolve=>setTimeout(resolve,10));}
 const ready=api.inspectTimelineRecording(h).value;ensure(ready.verified===13,'Finite native producer did not drain');api.cancelTimelineRecording(h);
 const targetIndex=7,target=await api.readTimelineNode(nodeIds[targetIndex]);ensure(target.ok&&target.value.node.kind==='delta'&&target.value.bodyReads===8,'Target did not use persistent anchor plus deltas');
 const decodedEntry=api.decodeSessionSnapshot(entryControl);ensure(decodedEntry.ok,'Native entry control decode failed');const expected=decodedEntry.value.nativeState;
 const initialPrefix=root.native.frames.slice(0,root.native.index).map(wire=>api.decodeMoment(wire).value.moment.title),all=[],frames=[];
 for(let i=0;i<=targetIndex;i++){const r=await api.readTimelineNode(nodeIds[i]);ensure(r.ok,'Persistent ancestor unavailable '+i);const d=api.decodeMoment(r.value.wire);ensure(d.ok,'Persistent ancestor type invalid');all.push(d.value);if(i>=targetIndex-4)frames.push(d.value.moment);}
 const expired=[...root.native.expired,...initialPrefix,...all.slice(0,targetIndex-4).map(v=>v.moment.title)],native={history:frames,index:frames.length-1,expired:expired,idx:root.native.qc};
 if(all[targetIndex].random.enabled)native.seed=all[targetIndex].random.seed;
 ensure(frames.length===5&&text(native.expired)===text(expected.expired)&&expected.history.length===5,'Rebuilt prelude/window differs from native control');
 const normalized=t=>t.replace(/Play Time: \d+:\d+:\d+/g,'Play Time: <wall-clock>');
 function redraw(value){S.unmarshalForSave(value);E.show();ensure(E.isIdle()&&!document.querySelector('#passages .error'),'Native entry redraw failed');return {wire:cap(),text:normalized(document.getElementById('passages').textContent),turns:S.turns,passages:[...S.passages],pull:S.prng.pull};}
 const control=redraw(expected);E.play(S.passage);const continuation=cap(),continuedText=normalized(document.getElementById('passages').textContent);
 const replay=redraw(native);ensure(replay.wire===control.wire&&replay.text===control.text&&replay.turns===control.turns&&text(replay.passages)===text(control.passages),'Rebuilt native entry/window render differs from independent full native control');
 E.play(S.passage);ensure(cap()===continuation&&normalized(document.getElementById('passages').textContent)===continuedText,'Rebuilt target continuation or random state differs');
 const after=parse(control.wire),entry=parse(entryControl),entryNotActive=entry.active.variablesWire!==after.active.variablesWire||entry.active.random.pull!==after.active.random.pull;
 ensure(entryNotActive,'Probe did not distinguish entry from post-render active state');
 const isolated={history:[api.decodeMoment(target.value.wire).value.moment],index:0,expired:[],idx:1};if(all[targetIndex].random.enabled)isolated.seed=all[targetIndex].random.seed;
 S.unmarshalForSave(isolated);const isolatedTurns=S.turns,isolatedPassages=[...S.passages];ensure(isolatedTurns!==control.turns&&isolatedPassages.length!==control.passages.length,'Missing context was silently equivalent');
 redraw(expected);
 return {status:'passed',targetNodeId:nodeIds[targetIndex],targetSeq:8,targetKind:'delta',nativeCap:5,captured:13,verified:13,persistentTargetBodyReads:target.value.bodyReads,
  rebuiltWindowFrames:frames.length,expiredTitles:expired.length,initialPrefixTitles:initialPrefix.length,nativeTurns:control.turns,isolatedTurns:isolatedTurns,
  fullNativeWindowEqual:true,postRenderActiveEqual:true,renderTextEqual:true,randomPullEqual:true,continuationEqual:true,entryIsNotPostRenderActive:entryNotActive,
  isolatedMomentLosesContext:true,scope:'Owned native semantics probe only; no protected timeline restore API, replay context persistence or branch/fork implementation'};
};
