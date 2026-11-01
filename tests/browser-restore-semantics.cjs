// Restore semantics experiment in an owned game profile, not an admitted mutation API.
module.exports=async function probeRestoreSemantics(realSave,freshNative){
    const sc=window.SugarCube,State=sc.State,Engine=sc.Engine,api=window.AutoBackup2Rewind||window.AutoBackup2Backup;
    const ensure=(v,m)=>{if(!v)throw Error(m);},stringify=JSON._real_stringify.bind(JSON);
    const cap=()=>{const r=api.captureSessionSnapshot();ensure(r.ok,'Session unavailable: '+stringify(r));return r.value.wire;};
    const decode=wire=>{const r=api.decodeSessionSnapshot(wire);ensure(r.ok,'Session decode failed');return r.value;};
    const differences=[];let count=0;
    function same(a,b,path){
        count++;
        if(typeof a==='function'||typeof b==='function')return typeof a==='function'&&typeof b==='function'&&/\.(?:iModConfigs|iModVar|iModNpc)\.(?:get|set)$/.test(path);
        if(a===null||b===null||typeof a!=='object'||typeof b!=='object'){if(!Object.is(a,b)&&differences.length<15)differences.push(path);return Object.is(a,b);}
        if(Object.getPrototypeOf(a)!==Object.getPrototypeOf(b)){if(differences.length<15)differences.push(path+'.prototype');return false;}
        if(a instanceof Date){if(a.getTime()!==b.getTime()&&differences.length<15)differences.push(path+'.date');return a.getTime()===b.getTime();}
        if(a instanceof RegExp)return a.source===b.source&&a.flags===b.flags&&a.lastIndex===b.lastIndex;
        if(a instanceof Set){const x=[...a],y=[...b];return x.length===y.length&&x.every((v,i)=>same(v,y[i],path+'.set['+i+']'));}
        if(a instanceof Map){const x=[...a],y=[...b];return x.length===y.length&&x.every((v,i)=>same(v[0],y[i][0],path+'.key['+i+']')&&same(v[1],y[i][1],path+'.value['+i+']'));}
        if(Array.isArray(a)&&a.length!==b.length){if(differences.length<15)differences.push(path+'.length');return false;}
        const keys=Object.keys(a),other=Object.keys(b);if(stringify(keys)!==stringify(other)){if(differences.length<15)differences.push(path+'.keys');return false;}
        let equal=true;for(const key of keys)if(!same(a[key],b[key],path+'.'+key))equal=false;return equal;
    }
    if(freshNative){Engine.play('Start2');for(let i=0;i<4;i++)Engine.play('Orphanage Intro');State.goTo(3);Engine.show();}
    else {sc.Save.deserialize(realSave);ensure(State.history.length===20&&State.activeIndex===16,'Real initial state differs');}
    if(freshNative){const initial=api.captureSessionSnapshot();if(!initial.ok){const value=State.history[0]?.variables?.carried?.over_upper,proto=value&&Object.getPrototypeOf(value),ctor=proto?.constructor;
        return {status:'unsupported-input',capture:initial,shape:{tag:Object.prototype.toString.call(value),keys:value&&Reflect.ownKeys(value),protoKeys:proto&&Reflect.ownKeys(proto),constructor:ctor?.name,constructorSource:typeof ctor==='function'?Function.prototype.toString.call(ctor).slice(0,7000):null},errors:[...document.querySelectorAll('#passages .error')].map(e=>e.textContent)};}}
    const snapshot=cap(),expected=decode(snapshot),originalText=document.getElementById('passages').textContent;
    const normalized=text=>text.replace(/Play Time: \d+:\d+:\d+/g,'Play Time: <wall-clock>');
    const initialErrors=[...document.querySelectorAll('#passages .error')].map(e=>e.textContent);
    const difference=(a,b)=>{let i=0;while(i<Math.min(a.length,b.length)&&a[i]===b[i])i++;return {at:i,aLength:a.length,bLength:b.length,a:a.slice(Math.max(0,i-80),i+180),b:b.slice(Math.max(0,i-80),i+180)};};
    let onSave=0,onLoad=0;const saving=()=>onSave++,loading=()=>onLoad++,events=[];
    sc.Save.onSave.add(saving);sc.Save.onLoad.add(loading);
    const event=e=>events.push(e.type);window.jQuery(document).on(':historyupdate.ab2Semantics :passageinit.ab2Semantics :passagestart.ab2Semantics :passagerender.ab2Semantics :passagedisplay.ab2Semantics :passageend.ab2Semantics',event);
    function restore(wire){const target=decode(wire);State.unmarshalForSave(target.nativeState);Engine.show();const renderText=document.getElementById('passages').textContent,renderPull=State.prng.pull;
        State.active.variables=target.active.variables;if(target.active.random.enabled)State.prng.pull=target.active.random.pull;
        return {wire:cap(),renderText:renderText,renderPull:renderPull,errors:[...document.querySelectorAll('#passages .error')].map(e=>e.textContent)};}
    try{
        const restored=restore(snapshot),after=decode(restored.wire);const exact=restored.wire===snapshot;
        const typed=same(expected.nativeState,after.nativeState,'$.native')&&same(expected.active,after.active,'$.active');
        const restoreEvents=events.splice(0),restoreCounts={onSave:onSave,onLoad:onLoad};
        ensure(exact&&typed,'Native restore + overlay differs: '+stringify({qcBefore:expected.nativeState.idx,qcAfter:after.nativeState.idx,differences:differences}));
        Engine.play(State.passage);const continuation=cap(),continued=decode(continuation),continuedText=document.getElementById('passages').textContent;
        const repeatedRestore=restore(snapshot);Engine.play(State.passage);const repeated=decode(cap());differences.length=0;
        const repeat=same(continued.nativeState,repeated.nativeState,'$.continued.native')&&same(continued.active,repeated.active,'$.continued.active');
        const finalErrors=[...document.querySelectorAll('#passages .error')].map(e=>e.textContent);
        if(freshNative)ensure(initialErrors.length===0&&restored.errors.length===0&&repeatedRestore.errors.length===0&&finalErrors.length===0&&repeat&&normalized(restored.renderText)===normalized(repeatedRestore.renderText)&&normalized(continuedText)===normalized(document.getElementById('passages').textContent),'Fresh native restore/render/continuation failed');
        return {status:'passed',exactCompleteSession:exact,typedStateEqual:typed,typedValuesCompared:count,qc:expected.nativeState.idx,
            historyCount:expected.historyCount,index:expected.nativeState.index,futureFrames:expected.historyCount-expected.nativeState.index-1,renderedTextSame:restored.renderText===originalText,
            entryPull:expected.nativeState.history[expected.nativeState.index].pull,restoredPull:expected.active.random.pull,renderPull:restored.renderPull,
            freshNative:!!freshNative,normalizedRedrawSame:normalized(restored.renderText)===normalized(repeatedRestore.renderText),normalizedContinuationTextSame:normalized(continuedText)===normalized(document.getElementById('passages').textContent),
            restoreEvents:restoreEvents,restoreCallbacks:restoreCounts,continuationSame:repeat,continuationDifferences:differences,
            continuedIndex:continued.nativeState.index,continuedHistory:continued.historyCount,continuedTextSame:continuedText===document.getElementById('passages').textContent,
            initialErrors:initialErrors,restoreErrors:restored.errors,repeatRestoreErrors:repeatedRestore.errors,
            nativeRedrawTextSame:restored.renderText===repeatedRestore.renderText,initialRedrawTextDifference:difference(originalText,restored.renderText),
            redrawRepeatDifference:difference(restored.renderText,repeatedRestore.renderText),continuationTextDifference:difference(continuedText,document.getElementById('passages').textContent),
            errors:[...document.querySelectorAll('#passages .error')].map(e=>e.textContent),limitation:'Full state overlay with native entry redraw; DOM interactions and external callback effects are not serialized'};
    }finally{window.jQuery(document).off('.ab2Semantics');sc.Save.onSave.delete(saving);sc.Save.onLoad.delete(loading);}
};
