// Portable, readonly JSONL contents. A checksum does not authenticate a durable origin.
function createArchiveLogContent(host){
    const data=createDataTools(host.JSON),bytes=createByteTools(host),keys=['format','mimeType','scope','text','entries','byteCount','sha256','durableSnapshot','indexCoverageVerified','pendingIncluded','pendingEventsAtStart','pendingEventsAtFinish','downloadRequested','fullClone'];
    const issue=(code,reason)=>{throw Object.assign(Error(reason),{code});},integer=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max,sha=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v),uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v),utc=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
    function freeze(input){
        const v=data.nativeData(input);if(!v||Object.keys(v).length!==keys.length||Object.keys(v).some(k=>!keys.includes(k))||v.format!=='ab2-runtime-log-jsonl-v1'||v.mimeType!=='application/x-ndjson;charset=utf-8'||typeof v.text!=='string'||v.text.length>16777216||!integer(v.entries,0,20000)||!integer(v.byteCount,0,16777216)||!sha(v.sha256)||v.durableSnapshot!==true||v.indexCoverageVerified!==true||v.pendingIncluded!==false||v.downloadRequested!==false||v.fullClone!==false||!integer(v.pendingEventsAtStart,0,Number.MAX_SAFE_INTEGER)||!integer(v.pendingEventsAtFinish,0,Number.MAX_SAFE_INTEGER))issue('LOG_CONTENT_INVALID','Exact bounded prepared JSONL contents required');
        if(typeof host.Config?.saves?.id!=='string'||!host.Config.saves.id||!['backup|','rewind|'].some(prefix=>v.scope===prefix+host.Config.saves.id))issue('GAME_MISMATCH','Diagnostic namespace differs');return v;
    }
    async function verify(input,options){
        const v=freeze(input),scope=v.scope,guard=()=>{if(options?.signal?.aborted)issue('CANCELLED','Log content check cancelled');options?.check?.();if(!['backup|','rewind|'].some(prefix=>scope===prefix+host.Config?.saves?.id))issue('ENVIRONMENT_MISMATCH','Diagnostic namespace changed');if(typeof host.Engine?.isIdle==='function'&&!host.Engine.isIdle())issue('OPERATION_BUSY','Game has priority over log content checks');const p=host.rewindReadPriority;if(p!=null&&(!p.ok||p.value?.version!==1||typeof p.value.realtimeBusy!=='boolean'))issue('PRIORITY_UNAVAILABLE','Known readonly priority protocol required');if(p?.value.realtimeBusy)issue('OPERATION_BUSY','Realtime has priority over log content checks');};guard();
        const encoded=bytes.bytes(v.text);if(encoded.length!==v.byteCount||await bytes.sha256(encoded)!==v.sha256)issue('HASH_MISMATCH','JSONL bytes or checksum differ');guard();
        if(v.text!==''&&!v.text.endsWith('\n'))issue('LOG_CONTENT_INVALID','JSONL must end at a complete line');
        const lines=v.text===''?[]:v.text.slice(0,-1).split('\n');if(lines.length!==v.entries)issue('LOG_CONTENT_INVALID','JSONL entry count differs');const seen=new Set();let previous=null;
        for(let i=0;i<lines.length;i++){
            guard();const r=data.parsePlain(lines[i],65536),required=['schemaVersion','id','scope','createdAt','kind','environment','details'],envKeys=['namespace','gameVersion','engineVersion','userAgent','language','platform','origin','protocol'];
            if(!r||Array.isArray(r)||Object.keys(r).length!==required.length||Object.keys(r).some(k=>!required.includes(k))||r.schemaVersion!==1||!uuid(r.id)||r.scope!==scope||!utc(r.createdAt)||typeof r.kind!=='string'||!r.kind||r.kind.length>4096||!r.details||typeof r.details!=='object'||!r.environment||Array.isArray(r.environment)||r.environment.namespace!==host.Config.saves.id||Object.keys(r.environment).some(k=>!envKeys.includes(k))||Object.entries(r.environment).some(([k,x])=>x!==null&&(typeof x!=='string'||x.length>4096)))issue('LOG_CONTENT_INVALID','Unknown diagnostic record or source binding');
            const order=r.createdAt+'|'+r.id;if(seen.has(r.id)||previous!==null&&order<=previous)issue('LOG_CONTENT_INVALID','Duplicate or unordered diagnostic records');seen.add(r.id);previous=order;
            if(i%32===31){if(typeof host.setTimeout!=='function')issue('ENGINE_UNSUPPORTED','Yielding log validation unavailable');await new Promise(resolve=>host.setTimeout(resolve,0));}
        }
        guard();return {content:v,recordsVerified:true,sourceAuthenticated:false,durableOriginAuthenticated:false,pendingExcluded:v.pendingEventsAtStart>0||v.pendingEventsAtFinish>0};
    }
    return Object.freeze({freeze,verify});
}

// One full-export admission budget across known module packets, never one budget per module.
function createArchiveLogSet(host){
 const codec=createArchiveLogContent(host),issue=(code,reason)=>{throw Object.assign(Error(reason),{code});};
 function freeze(input,budget){if(!Array.isArray(input)||input.length<1||input.length>2)issue('REQUEST_INVALID','One or two known module log packets required');const packets=input.map(v=>codec.freeze(v)),modules=packets.map(p=>p.scope.split('|')[0]);if(new Set(modules).size!==modules.length)issue('REQUEST_INVALID','Duplicate module log packets');const b=copyRuntimeLogExportBudget(budget),entries=packets.reduce((n,p)=>n+p.entries,0),byteCount=packets.reduce((n,p)=>n+p.byteCount,0);if(entries>b.maxEntries||byteCount>b.maxBytes)issue('LOG_EXPORT_LIMIT','Combined module logs exceed full-export budget');return {packets,budget:b,entries,byteCount};}
 async function verify(input,budget,options){const set=freeze(input,budget),checked=[];for(const p of set.packets)checked.push(await codec.verify(p,options));return {...set,checked};}
 return Object.freeze({freeze,verify});
}
