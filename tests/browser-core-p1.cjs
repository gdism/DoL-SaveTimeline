// Observations from real game moments and a task-owned native save, no synthetic State.
module.exports=async function probeCoreP1(realSave){
    const sc=window.SugarCube,State=sc.State,Engine=sc.Engine;
    const stringify=(JSON._real_stringify||JSON.stringify).bind(JSON);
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
        report.eventsBeforeStep=report.events.length;
        try{Engine.play(State.passage);report.afterStep=inspect();}catch(error){report.stepError=error.message;}
        report.eventsBeforeShow=report.events.length;
        try{Engine.show();report.afterShow=inspect();}catch(error){report.showError=error.message;}
        report.nativeStateWire=JSON.stringify(State.marshalForSave(State.history.length,true));
        report.eventSummary=report.events.map(({momentWire,...event},i)=>({...event,nativeMomentChars:momentWire?.length||0,
            sameMomentAsPrevious:i>0&&momentWire===report.events[i-1].momentWire}));
        report.captureCurrent=window.AutoBackup2Backup?.captureNativeSave({historyDepth:'all'});
        if(report.captureCurrent?.ok)report.captureCurrent={ok:true,summary:report.captureCurrent.value.summary};
        report.savedEventWire=stringify(report.events);
        window.__ab2P1Private={nativeStateWire:report.nativeStateWire,savedEventWire:report.savedEventWire};
        report.wires={};
        for(const [key,text] of Object.entries(window.__ab2P1Private)){
            const bytes=new TextEncoder().encode(text),hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
            report.wires[key]={chars:text.length,bytes:bytes.length,sha256:hash};delete report[key];
        }
        delete report.events;
        return report;
    }finally{jq(document).off('.ab2P1');}
};
