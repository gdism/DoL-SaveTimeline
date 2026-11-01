// Observations from real game moments and a task-owned native save, no synthetic State.
module.exports=async function probeCoreP1(realSave,requireMomentCodec,requireSessionSnapshot){
    const sc=window.SugarCube,State=sc.State,Engine=sc.Engine;
    const stringify=(JSON._real_stringify||JSON.stringify).bind(JSON);
    let compared=0;
    function same(a,b,path){
        compared++;
        if(typeof a==='function'||typeof b==='function')return typeof a==='function'&&typeof b==='function'&&/\.(?:iModConfigs|iModVar|iModNpc)\.(?:get|set)$/.test(path);
        if(a===null||b===null||typeof a!=='object'||typeof b!=='object')return Object.is(a,b);
        if(Object.getPrototypeOf(a)!==Object.getPrototypeOf(b))return false;
        if(a instanceof Date)return a.getTime()===b.getTime();
        if(a instanceof RegExp)return a.source===b.source&&a.flags===b.flags&&a.lastIndex===b.lastIndex;
        if(a instanceof Set){const x=[...a],y=[...b];return x.length===y.length&&x.every((v,i)=>same(v,y[i],path+'.set['+i+']'));}
        if(a instanceof Map){const x=[...a],y=[...b];return x.length===y.length&&x.every((v,i)=>same(v[0],y[i][0],path+'.key['+i+']')&&same(v[1],y[i][1],path+'.value['+i+']'));}
        if(Array.isArray(a)&&a.length!==b.length)return false;
        const keys=Object.keys(a);return stringify(keys)===stringify(Object.keys(b))&&keys.every(key=>same(a[key],b[key],path+'.'+key));
    }
    function inventory(value){
        const seen=new WeakMap(),types={},first={},issues=[];
        function visit(v,path,depth){
            const kind=v===null?'null':typeof v!=='object'?typeof v:Object.prototype.toString.call(v);
            types[kind]=(types[kind]||0)+1;if(!first[kind])first[kind]=path;
            if(!v||typeof v!=='object')return;
            if(depth>128){issues.push({path,kind:'depth'});return;}
            if(seen.has(v)){issues.push({path,kind:'shared-or-cycle',first:seen.get(v)});return;}seen.set(v,path);
            if(v instanceof Map){let i=0;for(const [key,item] of v){visit(key,path+'.key['+i+']',depth+1);visit(item,path+'.value['+i+++']',depth+1);}return;}
            if(v instanceof Set){let i=0;for(const item of v)visit(item,path+'.set['+i+++']',depth+1);return;}
            for(const [key,d] of Object.entries(Object.getOwnPropertyDescriptors(v))){
                if(d.get||d.set)issues.push({path:path+'.'+key,kind:'accessor'});else if(d.enumerable)visit(d.value,path+'.'+key,depth+1);
            }
        }
        visit(value,'$',0);return {types,first,issues:issues.slice(0,30),issueCount:issues.length};
    }
    function inspect(){
        const moment=State.history[State.activeIndex],active=State.variables;
        return {passage:State.passage,index:State.activeIndex,length:State.history.length,turns:State.turns,
            momentPull:moment?.pull,prng:State.prng?{seed:State.prng.seed,pull:State.prng.pull}:null,
            moment:inventory(moment),active:inventory(active),momentVariableKeys:Object.keys(moment?.variables||{}).length,activeVariableKeys:Object.keys(active||{}).length,
            nativeWireChars:JSON.stringify(moment).length,activeIsMomentVariables:active===moment?.variables};
    }
    const report={status:'observed',initial:inspect(),events:[],imported:null};
    const refs=new WeakMap();let next=0;
    const observer=event=>{const moment=State.history[State.activeIndex];if(moment&&!refs.has(moment))refs.set(moment,++next);
        report.events.push({event:event.type,index:State.activeIndex,length:State.history.length,turns:State.turns,passage:State.passage,momentRef:moment?refs.get(moment):null,
            momentPull:moment?.pull,prngPull:State.prng?.pull,momentWire:JSON.stringify(moment)});};
    const jq=window.jQuery;for(const event of [':historyupdate',':passageinit',':passagestart',':passagerender',':passagedisplay',':passageend'])jq(document).on(event+'.ab2P1',observer);
    try{
        try{const returned=sc.Save.deserialize(realSave);report.nativeImport={returnedType:typeof returned,returnedFalse:returned===false};report.imported=inspect();}
        catch(error){report.nativeImport={error:error.message,name:error.name};report.afterImportFailure=inspect();}
        let captured,sessionCaptured;
        if(requireSessionSnapshot){
            const api=window.AutoBackup2Rewind||window.AutoBackup2Backup,oldHistory=State.history,oldVariables=State.variables;
            const start=performance.now();sessionCaptured=api.captureSessionSnapshot();const elapsed=performance.now()-start;
            if(!sessionCaptured.ok)throw Error('Complete session capture failed: '+stringify(sessionCaptured));
            const decoded=api.decodeSessionSnapshot(sessionCaptured.value.wire);if(!decoded.ok)throw Error('Complete session decode failed: '+stringify(decoded));
            compared=0;
            if(!same(State.history,decoded.value.nativeState.history,'$.history')||!same(State.variables,decoded.value.active.variables,'$.variables')||!same(State.expired,decoded.value.nativeState.expired,'$.expired')||decoded.value.nativeState.index!==State.activeIndex||decoded.value.nativeState.idx!==State.qc||decoded.value.active.random.pull!==State.prng.pull)throw Error('Complete session typed contents or active position changed');
            if(State.history!==oldHistory||State.variables!==oldVariables)throw Error('Read-only snapshot replaced native references');
            if(window.AutoBackup2Backup&&window.AutoBackup2Rewind){const peer=AutoBackup2Backup.captureSessionSnapshot();if(!peer.ok||peer.value.wire!==sessionCaptured.value.wire)throw Error('Independent modules capture different complete sessions');}
            report.sessionSnapshot={passed:true,captureMs:elapsed,chars:sessionCaptured.value.charCount,historyCount:decoded.value.historyCount,index:decoded.value.nativeState.index,
                futureFrames:decoded.value.historyCount-decoded.value.nativeState.index-1,typedValuesCompared:compared,activeOverlayPreserved:true,randomPositionsPreserved:true,sourceReferencesUnchanged:true};
        }
        if(requireMomentCodec){
            const api=window.AutoBackup2Rewind;if(!api?.captureMoment)throw Error('Moment codec absent');
            const original=State.history[State.activeIndex],marker=original.variables.options.maplebirch.DeadwoodReblooms.LongerCombat;
            const array=original.variables.outfit[3].colors.under_uppercustom;
            if(!Array.isArray(marker)||marker[0]!=='(revive:eval)'||marker[1]!=='(function Object() { [native code] })')throw Error('Real native-code marker runtime shape differs from fixture');
            const before=JSON.stringify(original),start=performance.now();captured=api.captureMoment();const elapsed=performance.now()-start;
            if(!captured.ok)throw Error('Real moment capture failed: '+stringify(captured));
            const decoded=api.decodeMoment(captured.value.wire);if(!decoded.ok)throw Error('Real moment decode failed: '+stringify(decoded));
            const decodedArray=decoded.value.moment.variables.outfit[3].colors.under_uppercustom;
            if(!Array.isArray(decodedArray)||array.length!==decodedArray.length||stringify(Object.keys(array))!==stringify(Object.keys(decodedArray)))throw Error('Real sparse/extended array shape changed');
            compared=0;
            if(!same(original,decoded.value.moment,'$.moment'))throw Error('Real typed values, sparse arrays or named properties changed');
            decoded.value.moment.variables.iModConfigs.set('ab2IndependentTest',7);
            if(decoded.value.moment.variables.iModConfigs.get('ab2IndependentTest')!==7||before!==JSON.stringify(original))throw Error('Decoded helpers or independence failed');
            if(decoded.value.random.seed!==State.prng.seed||decoded.value.random.pull!==original.pull)throw Error('Real random state changed');
            let randomContinuation=null;
            if(typeof PRNG==='function'){
                const a=new PRNG(State.prng.seed,original.pull),b=new PRNG(decoded.value.random.seed,decoded.value.random.pull);
                randomContinuation=Array.from({length:5},()=>a.random()===b.random()).every(Boolean);if(!randomContinuation)throw Error('Independent PRNG continuation mismatch');
            }
            report.momentCodec={passed:true,captureMs:elapsed,chars:captured.value.charCount,literalMarkerPreserved:true,typedValuesEqual:true,comparedValues:compared,
                methodsWork:true,independent:true,randomSeedPullPreserved:true,randomContinuation:randomContinuation,functions:inventory(decoded.value.moment).types.function};
            report.momentCodec.realArray={length:array.length,keys:Object.keys(array),preserved:true};
        }
        report.eventsBeforeStep=report.events.length;
        try{Engine.play(State.passage);report.afterStep=inspect();}catch(error){report.stepError=error.message;}
        if(captured){const old=window.AutoBackup2Rewind.decodeMoment(captured.value.wire);if(!old.ok||old.value.random.pull===State.history[State.activeIndex].pull)throw Error('Captured moment did not remain frozen across a native step');}
        if(sessionCaptured){const old=(window.AutoBackup2Rewind||window.AutoBackup2Backup).decodeSessionSnapshot(sessionCaptured.value.wire);if(!old.ok||old.value.historyCount!==20||old.value.nativeState.index!==16)throw Error('Complete session was truncated or changed after native continuation');}
        report.eventsBeforeShow=report.events.length;
        try{Engine.show();report.afterShow=inspect();}catch(error){report.showError=error.message;}
        report.nativeStateWire=JSON.stringify(State.marshalForSave(State.history.length,true));
        report.eventSummary=report.events.map(({momentWire,...event},i)=>({...event,nativeMomentChars:momentWire?.length||0,
            sameMomentAsPrevious:i>0&&momentWire===report.events[i-1].momentWire}));
        report.captureCurrent=window.AutoBackup2Backup?.captureNativeSave({historyDepth:'all'});
        if(report.captureCurrent?.ok)report.captureCurrent={ok:true,summary:report.captureCurrent.value.summary};
        report.savedEventWire=stringify(report.events);
        window.__ab2P1Private={nativeStateWire:report.nativeStateWire,savedEventWire:report.savedEventWire};
        if(captured)window.__ab2P1Private.capturedMomentWire=captured.value.wire;
        if(sessionCaptured)window.__ab2P1Private.capturedSessionWire=sessionCaptured.value.wire;
        report.wires={};
        for(const [key,text] of Object.entries(window.__ab2P1Private)){
            const bytes=new TextEncoder().encode(text),hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
            report.wires[key]={chars:text.length,bytes:bytes.length,sha256:hash};delete report[key];
        }
        delete report.events;
        return report;
    }finally{jq(document).off('.ab2P1');}
};
