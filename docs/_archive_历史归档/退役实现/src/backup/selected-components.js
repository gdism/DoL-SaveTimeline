// Collect optional components without enumerating or broadening selected native slots.
async function collectSelectedBackupComponents(host, api, requestId, keys, logBudget, options) {
    try {
        const data=createDataTools(host.JSON), selected=data.parsePlain(data.stringify(data.nativeData(keys)),65536),
            catalog=backupSelectableComponents(), known=new Map(catalog.map(row=>[row.key,row]));
        if(!Array.isArray(selected)||new Set(selected).size!==selected.length||selected.some(k=>!known.has(k)))
            return failure('REQUEST_INVALID','collect-selected-components',{reason:'Distinct known component choices required'});
        if(!selected.length)return ok({components:{},coverage:null});
        const chosen=selected.map(k=>known.get(k)), modules=kind=>['backup','rewind'].filter(module=>chosen.some(row=>row.kind===kind&&row.module===module)),
            logModules=modules('logs'), request={requestId,native:null,mods:null,logModules,historicalSettings:false,
                configurationModules:modules('runtime'),persistentConfigurationModules:modules('persistent'),missingPolicy:'stop'};
        if(logModules.length)request.runtimeLogBudget=copyRuntimeLogExportBudget(logBudget);
        if(options?.signal?.aborted)return failure('CANCELLED','collect-selected-components');
        const result=await api.collectExportContent(request,{...options,includePendingLogs:true});
        if(options?.signal?.aborted)return failure('CANCELLED','collect-selected-components');
        if(!result?.ok)return result||failure('CONTENT_COLLECTION_FAILED','collect-selected-components');
        const wire=result.value.request, fields=['runtimeLogs','runtimeLogBudget','runtimeConfigurations','persistentRuntimeConfigurations'],
            permitted=['requestId','saves','mods','missingItems','missingPolicy',...fields],
            matches=(key,expected,identity)=>expected.length?Array.isArray(wire[key])&&wire[key].length===expected.length&&wire[key].every((row,i)=>identity(row)===expected[i]):!Object.hasOwn(wire,key);
        const logs=logModules.map(module=>module+'|'+host.Config?.saves?.id);
        if(!wire||wire.requestId!==requestId||!Array.isArray(wire.saves)||wire.saves.length||wire.mods!==null||wire.missingPolicy!=='stop'||
            !Array.isArray(wire.missingItems)||wire.missingItems.length||Object.keys(wire).some(key=>!permitted.includes(key))||
            !matches('runtimeLogs',logs,row=>row.scope)||!matches('runtimeConfigurations',request.configurationModules,row=>row.module)||
            !matches('persistentRuntimeConfigurations',request.persistentConfigurationModules,row=>row.module)||
            (logModules.length ? !wire.runtimeLogs.every(row=>row.pendingIncluded===true)||
                !wire.runtimeLogBudget||Object.keys(wire.runtimeLogBudget).length!==2||
                ['maxEntries','maxBytes'].some(key=>wire.runtimeLogBudget[key]!==request.runtimeLogBudget[key]) : Object.hasOwn(wire,'runtimeLogBudget')))
            return failure('COLLECTION_RECEIPT_INVALID','collect-selected-components',{reason:'Collected component kinds, modules or budgets differ from the exact selection'});
        const components={};
        for(const key of ['runtimeLogs','runtimeLogBudget','runtimeConfigurations','persistentRuntimeConfigurations'])
            if(Object.hasOwn(wire,key))components[key]=wire[key];
        return ok({components,coverage:result.value.coverage},result.warnings);
    } catch(error) {
        return failure(typeof error.code==='string'?error.code:'CONTENT_COLLECTION_FAILED','collect-selected-components',{reason:error.message});
    }
}
