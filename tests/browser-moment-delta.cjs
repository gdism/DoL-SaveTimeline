// Pure delta observation on real native steps, no TimelineDB/recorder claim.
module.exports=async function exerciseMomentDelta(){
    const api=window.AutoBackup2Rewind,ensure=(v,m)=>{if(!v)throw Error(m);},sc=window.SugarCube,State=sc.State,Engine=sc.Engine;
    if(!api){ensure(window.AutoBackup2Backup.createMomentDelta===undefined,'Backup-only started rewind delta capability');return {status:'passed',absentRewindRemainsAbsent:true};}
    Engine.play('Start2');for(let i=0;i<3;i++)Engine.play('Orphanage Intro');
    for(let i=0;i<100&&!State.variables.weatherObj?.starSeed;i++)await new Promise(resolve=>setTimeout(resolve,20));
    ensure(State.variables.weatherObj?.starSeed&&document.querySelectorAll('#passages .error').length===0,'Real native delta input not healthy');
    const capture=()=>{const r=api.captureMoment();ensure(r.ok,'Moment capture failed');return r.value.wire;},wires=[capture()],captureMs=[];
    for(let i=0;i<12;i++){Engine.play(State.passage);const start=performance.now();wires.push(capture());captureMs.push(performance.now()-start);}
    const history=State.history,active=State.variables,before=api.captureSessionSnapshot();ensure(before.ok,'Complete readonly comparison failed');
    const deltas=[],deltaMs=[],applyMs=[];let rebuilt=wires[0];
    for(let i=1;i<wires.length;i++){
        let start=performance.now();const delta=api.createMomentDelta(wires[i-1],wires[i]);deltaMs.push(performance.now()-start);ensure(delta.ok,'Real native delta failed: '+JSON._real_stringify(delta));
        deltas.push(delta.value);start=performance.now();const applied=api.applyMomentDelta(rebuilt,delta.value.wire);applyMs.push(performance.now()-start);
        ensure(applied.ok&&applied.value.wire===wires[i],'Native intermediate step '+i+' did not reconstruct exactly');rebuilt=applied.value.wire;
    }
    const raw=JSON._real_parse(wires[0]);raw.moment.variables.ab2DeltaOrder={z:1,a:2};const orderBase=JSON._real_stringify(raw);delete raw.moment.variables.ab2DeltaOrder.z;raw.moment.variables.ab2DeltaOrder.z=1;const target=JSON._real_stringify(raw),ordered=api.createMomentDelta(orderBase,target);
    ensure(ordered.ok&&ordered.value.orderRepairs>0&&api.applyMomentDelta(orderBase,ordered.value.wire).value.wire===target,'Object insertion order was flattened');
    const malformed=api.applyMomentDelta(wires[0],'{"format":"ab2-native-delta-v1","patch":{"moment":[3,"2026-11-02"]},"orders":[]}');ensure(!malformed.ok,'Unreviewed CopyDate raw operation accepted');
    const decoded=api.decodeMoment(rebuilt);ensure(decoded.ok&&decoded.value.random.pull===State.history[State.activeIndex].pull,'Typed random state differs from actual native moment');
    ensure(history===State.history&&active===State.variables&&api.captureSessionSnapshot().value.wire===before.value.wire,'Pure delta changed the current game state');
    ensure(!(await indexedDB.databases()).some(db=>db.name.startsWith('AutoBackup2.')),'Pure delta opened mod storage');
    const result={status:'passed',nativeCheckpoints:wires.length,deltas:deltas.length,everyIntermediateExact:true,orderRepairs:ordered.value.orderRepairs,
        nativeHistoryRetained:State.history.length,firstMomentChars:wires[0].length,lastMomentChars:rebuilt.length,deltaChars:deltas.map(v=>v.charCount),captureMs:captureMs,deltaMs:deltaMs,applyMs:applyMs,
        sourceReferencesUnchanged:true,noStorageOpened:true,invalidOpRefused:true,recorder:false,persistentChain:false,cacheFreePersistentReconstruction:false};
    api.dispose();ensure(api.createMomentDelta(wires[0],wires[1]).code==='MODULE_DISPOSED','Disposed delta API still active');return result;
};
