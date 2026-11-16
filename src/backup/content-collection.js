// Shared selected-content collection, not a full-game clone admission.
function createExportContentCollector(host,api){
    const data=createDataTools(host.JSON);let active=null,disposed=false;
    const issue=(code,reason)=>{throw Object.assign(Error(reason),{code});},value=r=>{if(!r?.ok)issue(r?.code||'CONTENT_UNAVAILABLE',r?.details?.reason||'Selected content unavailable');return r.value;};
    const env=()=>data.stringify({namespace:host.Config?.saves?.id,gameVersion:host.StartConfig?.version||null,engineVersion:host.engineVersion||null});
    function freezeTree(v){if(v&&typeof v==='object'){Object.values(v).forEach(freezeTree);Object.freeze(v);}return v;}
    async function collect(request,options){
        if(disposed)return failure('MODULE_DISPOSED','collect-export-content');if(active)return failure('COLLECTION_BUSY','collect-export-content');let controller,forward;
        try{
            const input=data.parsePlain(data.stringify(data.nativeData(request)),65536),required=['requestId','native','mods','logModules','historicalSettings','missingPolicy'];
            if(!input||Array.isArray(input)||required.some(k=>!Object.hasOwn(input,k))||Object.keys(input).some(k=>!required.includes(k)&&k!=='runtimeLogBudget')||
                    input.native!==null&&(typeof input.native!=='object'||Array.isArray(input.native))||typeof input.historicalSettings!=='boolean'||!Array.isArray(input.logModules)||input.logModules.length>2||
                    new Set(input.logModules).size!==input.logModules.length||input.logModules.some(k=>!['backup','rewind'].includes(k)))issue('REQUEST_INVALID','Exact selected export sources required');
            const archive=createFullArchive(host),output=archive.freeze({requestId:input.requestId,saves:[],mods:input.mods,missingPolicy:input.missingPolicy});
            if(!input.logModules.length&&Object.hasOwn(input,'runtimeLogBudget'))issue('REQUEST_INVALID','Log budget requires selected modules');
            const budget=input.logModules.length?copyRuntimeLogExportBudget(input.runtimeLogBudget):null,environment=env(),document=host.document;
            if(!host.AbortController)issue('ENGINE_UNSUPPORTED','Cancellation unavailable');controller=new host.AbortController();active=controller;forward=()=>controller.abort();options?.signal?.addEventListener('abort',forward,{once:true});if(options?.signal?.aborted)forward();
            function check(){if(disposed)issue('MODULE_DISPOSED','Content collector disposed');if(controller.signal.aborted)issue('CANCELLED','Content collection cancelled');if(env()!==environment||host.document!==document)issue('ENVIRONMENT_MISMATCH','Content environment changed');if(typeof host.Engine?.isIdle==='function'&&!host.Engine.isIdle())issue('OPERATION_BUSY','Game has priority');const p=host.rewindReadPriority;if(p!=null&&(!p.ok||p.value?.version!==1||typeof p.value.realtimeBusy!=='boolean'))issue('PRIORITY_UNAVAILABLE','Known priority protocol required');if(p?.value.realtimeBusy)issue('OPERATION_BUSY','Realtime recording has priority');}
            check();const warnings=[];let native=null,settings=null;
            // Invoke first: its real current capture finishes synchronously before the first await.
            if(input.native!==null){const r=await api.collectAllNativeSaves(input.native,{signal:controller.signal,onProgress:options?.onProgress});check();native=value(r);output.saves=native.saves;if(native.implicitRecords?.length)output.implicitRecords=native.implicitRecords;if(native.timelineAttachments?.length)output.timelineAttachments=native.timelineAttachments;warnings.push(...(r.warnings||[]));}
            if(input.historicalSettings){check();const r=await api.captureConnectedHistoricalConfiguration({signal:controller.signal});check();settings=value(r);if(!settings?.record||settings.coverage!=='historical-runtime-only')issue('SETTINGS_FORMAT_UNSUPPORTED','Selected current settings missing or unknown');output.historicalSettings=settings.record;warnings.push(...(r.warnings||[]));}
            const packets=[];let entries=0,encodedBytes=0;
            for(const module of input.logModules){
                check();const remaining={maxEntries:Math.max(1,budget.maxEntries-entries),maxBytes:Math.max(1,budget.maxBytes-encodedBytes)},r=await (module==='backup'?api.prepareRuntimeLogJSONL(remaining,{signal:controller.signal}):api.prepareConnectedRuntimeLogJSONL(remaining,{signal:controller.signal}));check();const packet=value(r);
                if(packet.scope!==module+'|'+host.Config?.saves?.id)issue('ENVIRONMENT_MISMATCH','Selected log module differs');packets.push(packet);
                const set=createArchiveLogSet(host).freeze(packets,budget);entries=set.entries;encodedBytes=set.byteCount;warnings.push(...(r.warnings||[]));
            }
            if(packets.length){output.runtimeLogs=packets;output.runtimeLogBudget=budget;}
            check();const result=archive.freeze(output);check();if(!result.saves.length&&result.mods===null&&!result.runtimeLogs&&!result.historicalSettings)issue('EMPTY_SELECTION','No selected exportable content');
            return ok(freezeTree({request:result,coverage:{scope:'selected-content',fullClone:false,native:native?{scope:native.scope,consistency:native.consistency,counts:native.counts,attachmentCoverage:native.attachmentCoverage||null}:null,historicalSettings:settings?.coverage||null,logModules:input.logModules,pendingLogsIncluded:false,modsCollectedDuringPreparation:input.mods!==null,latestLiveTimelineIncluded:false},logTotals:{entries,byteCount:encodedBytes}}),warnings);
        }catch(e){return failure(e.code||'CONTENT_COLLECTION_FAILED','collect-export-content',{reason:e.message});}
        finally{if(controller){options?.signal?.removeEventListener('abort',forward);if(active===controller)active=null;}}
    }
    return Object.freeze({collect,dispose:()=>{disposed=true;active?.abort();}});
}
