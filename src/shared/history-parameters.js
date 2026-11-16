// Shared pure validation. No storage, timers, defaults or activation.
function createHistoricalParameters(host){
function copyHistoryExtractionBudget(budget){
    const d=Object.getOwnPropertyDescriptors(budget||{}),keys=['maxFrames','maxChars','delayMs','blockedPollMs'];
    if(Reflect.ownKeys(d).some(k=>!keys.includes(k)&&k!=='useConfiguredPacing')||keys.some(k=>!d[k]||d[k].get||d[k].set||!Number.isSafeInteger(d[k].value))||d.useConfiguredPacing&&(d.useConfiguredPacing.get||d.useConfiguredPacing.set||typeof d.useConfiguredPacing.value!=='boolean'))throw Object.assign(Error('Explicit finite historical budgets required'),{code:'REQUEST_INVALID'});
    const b=Object.fromEntries(keys.map(k=>[k,d[k].value]));
    if(b.maxFrames<1||b.maxFrames>10000||b.maxChars<64||b.maxChars>64*1024*1024||b.delayMs<0||b.delayMs>60000||b.blockedPollMs<1||b.blockedPollMs>60000)throw Object.assign(Error('Historical budget outside finite experiment range'),{code:'REQUEST_INVALID'});
    if(d.useConfiguredPacing)b.useConfiguredPacing=d.useConfiguredPacing.value;return b;
}
function copyReconstructionBudget(value){
    const d=Object.getOwnPropertyDescriptors(value||{}),keys=['maxReads','maxPayloadBytes','maxMs'];if(Reflect.ownKeys(d).length!==3||keys.some(k=>!d[k]||d[k].get||d[k].set||!Number.isSafeInteger(d[k].value)))throw Object.assign(Error('Explicit finite reconstruction budget required'),{code:'REQUEST_INVALID'});const b=Object.fromEntries(keys.map(k=>[k,d[k].value]));if(b.maxReads<1||b.maxReads>1000000||b.maxPayloadBytes<1||b.maxPayloadBytes>1073741824||b.maxMs<1||b.maxMs>600000)throw Object.assign(Error('Reconstruction budget outside finite experiment range'),{code:'REQUEST_INVALID'});return b;
}
function copyHistoricalBackgroundConfig(host,input){
    const data=createDataTools(host.JSON),v=data.parsePlain(data.stringify(data.nativeData(input)),65536),fields=(o,keys)=>o&&Object.keys(o).length===keys.length&&Object.keys(o).every(k=>keys.includes(k)),integer=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
    const bad=()=>{throw Object.assign(Error('Explicit historical scope, inventory/extraction/reuse budgets and pollMs required'),{code:'REQUEST_INVALID'});};
    if(!fields(v,['request','budget']))bad();const r=v.request,b=v.budget;
    if(!fields(r,['backends','includeImplicit'])||!Array.isArray(r.backends)||new Set(r.backends).size!==r.backends.length||r.backends.some(x=>!['idb','legacy'].includes(x))||typeof r.includeImplicit!=='boolean'||!r.backends.length&&!r.includeImplicit)bad();
    if(!fields(b,['inventory','extraction','reuse','pollMs'])||!integer(b.pollMs,1,60000))bad();
    const i=b.inventory,e=b.extraction,u=b.reuse;
    if(!fields(i,['maxCandidates','pageSize','delayMs'])||!integer(i.maxCandidates,1,20000)||!integer(i.pageSize,1,100)||!integer(i.delayMs,1,60000))bad();
    if(!fields(e,['batchSize','batchBudget','delayMs'])||!integer(e.batchSize,1,100)||!integer(e.delayMs,1,60000))bad();
    const q=e.batchBudget;if(!fields(q,['maxSources','entryBudget','pollMs'])||!integer(q.maxSources,e.batchSize,100)||!integer(q.pollMs,1,60000))bad();q.entryBudget=copyHistoryExtractionBudget(q.entryBudget);q.entryBudget.useConfiguredPacing=true;
    if(!fields(u,['pageSize','maxPages','reconstructionBudget'])||!integer(u.pageSize,1,50)||!integer(u.maxPages,1,20000))bad();u.reconstructionBudget=copyReconstructionBudget(u.reconstructionBudget);return v;
}
return Object.freeze({extraction:copyHistoryExtractionBudget,reconstruction:copyReconstructionBudget,background:input=>copyHistoricalBackgroundConfig(host,input)});
}
