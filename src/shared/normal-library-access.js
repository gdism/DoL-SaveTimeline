// Both persistent databases are shared across game namespaces on this origin.
// Ordinary writers share a short lock; destructive participants must require an exclusive one.
function withNormalLibraryAccess(host,mode,signal,check,action,required=false){
    const issue=(code,message)=>{throw Object.assign(Error(message),{code});};
    const guard=()=>{if(signal?.aborted)issue('CANCELLED','Normal library access cancelled');check?.();};
    guard();if(!['shared','exclusive'].includes(mode)||typeof action!=='function')issue('REQUEST_INVALID','Known normal library lock mode and action required');
    if(typeof host.navigator?.locks?.request!=='function'){
        if(required||mode==='exclusive')issue('COORDINATION_UNAVAILABLE','Normal library dependency lock required');
        return action();
    }
    return host.navigator.locks.request('AutoBackup2.NormalLibrary.dependencies',{mode,ifAvailable:true},lock=>{
        guard();if(!lock)issue('OPERATION_BUSY','Normal backup or attachment dependency update in progress');return action();
    });
}
