// Private recursive validation capabilities. Wire data cannot mint or enlarge a scope.
const loadedArchiveValidationScopes=new WeakSet();
function createLoadedArchiveValidationScope(host,input,existing){
    const issue=(code,reason)=>{throw Object.assign(Error(reason),{code});};
    if(existing!==undefined){if(!existing||!loadedArchiveValidationScopes.has(existing))issue('REQUEST_INVALID','Unknown loaded archive validation scope');existing.check();return existing;}
    const data=createDataTools(host.JSON),v=data.parsePlain(data.stringify(data.nativeData(input)),16384),keys=['maxDepth','maxBytes','maxMs'];
    if(!v||Object.keys(v).length!==3||keys.some(k=>!Object.hasOwn(v,k))||!Number.isSafeInteger(v.maxDepth)||v.maxDepth<1||v.maxDepth>32||!Number.isSafeInteger(v.maxBytes)||v.maxBytes<1||v.maxBytes>1073741824||!Number.isSafeInteger(v.maxMs)||v.maxMs<1||v.maxMs>600000)issue('REQUEST_INVALID','Explicit bounded nested archive depth, bytes and time required');
    const clock=()=>host.performance?.now?.()??Date.now(),started=clock();let depth=0,bytes=0;
    function check(){if(clock()-started>v.maxMs)issue('LOADED_ARCHIVE_BUDGET_EXCEEDED','Nested archive validation elapsed budget exceeded');}
    const scope=Object.freeze({check,enter(size){check();if(!Number.isSafeInteger(size)||size<1||depth+1>v.maxDepth||bytes+size>v.maxBytes)issue('LOADED_ARCHIVE_BUDGET_EXCEEDED','Nested archive depth or cumulative bytes exceeded');depth++;bytes+=size;let left=false;return ()=>{if(!left){left=true;depth--;}};}});
    loadedArchiveValidationScopes.add(scope);return scope;
}
function createLoadedLibraryArchiveVerifier(host){
    return createLoadedSaves(host,{inspectPartialArchive:(input,budget,options)=>createFullArchiveInspector(host).inspectPartial(input,budget,options),inspectFullArchive:(input,budget,options)=>createFullArchiveInspector(host).inspect(input,budget,options)},()=>false);
}
