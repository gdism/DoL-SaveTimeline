// Real native events and Web Locks in an owned isolated document only.
module.exports=async function exerciseOperationCoordinator(){
    const key=Symbol.for('AutoBackup2.operation-coordinator.v1'),ensure=(value,message)=>{if(!value)throw Error(message);};
    const modules=[window.AutoBackup2Backup,window.AutoBackup2Rewind].filter(Boolean),sc=window.SugarCube;
    ensure(!document[key],'Coordinator was created automatically before explicit use');
    const inspected=modules.map(api=>api.inspectCoordination());ensure(inspected.every(r=>r.ok&&r.value.mutationMode==='web-locks'),'Real Web Locks unavailable');
    ensure(new Set(inspected.map(r=>r.value.source.sourceInstanceId)).size===1,'Same document module sources differ');
    if(modules.length===2)ensure(inspected[0].value.ownerId!==inspected[1].value.ownerId,'Modules share an owner');
    const manager=document[key],a=manager.acquire('owned-test-a'),b=manager.acquire('owned-test-b');
    const stringify=JSON._real_stringify.bind(JSON),signature=()=>JSON.stringify(sc.State.variables);let mutations=0;
    const prepared=a.prepare('restore-current'),old=b.prepare('restore-current'),before=signature();
    const applied=await a.apply(prepared.value.ticket,before,signature,()=>{mutations++;sc.State.variables.ab2CoordProbe=1;delete sc.State.variables.ab2CoordProbe;return 'owned';});
    ensure(applied.ok&&mutations===1&&before===signature(),'Synchronous real lock application failed');
    ensure(b.check(old.value.ticket).code==='SOURCE_CHANGED','Applied state did not fence old preparation');
    const lockName='AutoBackup2.game.'+a.inspect().value.source.namespace;let release,ready;
    const held=new Promise(resolve=>ready=resolve),hold=navigator.locks.request(lockName,()=>new Promise(resolve=>{release=resolve;ready();}));
    await held;
    try{const busy=await b.apply(b.prepare('restore-current').value.ticket,signature(),signature,()=>mutations++);ensure(busy.code==='OPERATION_BUSY'&&mutations===1,'Busy real lock applied game state');}
    finally{release();await hold;}
    const stale=a.prepare('restore-current');sc.Engine.show();
    ensure(a.check(stale.value.ticket).code==='SOURCE_CHANGED','Native redraw did not invalidate preparation');
    const changed=await a.apply(a.prepare('restore-current').value.ticket,'different',signature,()=>mutations++);ensure(changed.code==='SOURCE_CHANGED'&&mutations===1,'Final source mismatch applied');
    const failed=await a.apply(a.prepare('restore-current').value.ticket,signature(),signature,()=>{throw Error('owned simulated application failure');});
    ensure(failed.code==='RECOVERY_PENDING'&&b.prepare('restore-current').code==='RECOVERY_PENDING','Uncertain application did not fence peers');
    a.dispose();b.dispose();for(const api of modules)api.dispose();
    const restarted=manager.acquire('owned-reacquire');ensure(restarted.prepare('restore-current').code==='RECOVERY_PENDING','Disposal erased uncertainty');
    ensure(restarted.inspect().ok,'Recovery pending blocked read-only diagnostics');restarted.dispose();
    return {status:'passed',realWebLock:true,sharedSource:true,distinctOwners:true,opaqueTickets:true,synchronousApply:true,
        busyNoMutation:true,nativeEventInvalidation:true,finalSourceMismatchRejected:true,uncertaintyFencesPeers:true,
        uncertaintySurvivesReacquire:true,diagnosticsRemainAvailable:true,mutationCalls:mutations};
};
