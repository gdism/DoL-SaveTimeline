// Same-document preparation fencing, shared by independently packaged modules.
// Source UUIDs identify observed instances, never authenticated characters/lineages.
function acquireOperationSession(host,moduleName){
    const key=Symbol.for('AutoBackup2.operation-coordinator.v1'),doc=host.document;
    if(!doc||typeof host.crypto?.randomUUID!=='function')return failure('ENGINE_UNSUPPORTED','operation-session');
    let manager=doc[key];
    if(manager&&(!Object.isFrozen(manager)||manager.version!==1||typeof manager.acquire!=='function'))return failure('COORDINATOR_INCOMPATIBLE','operation-session');
    if(!manager){
        const owners=new Set(),tickets=new WeakMap(),fullRestoreListeners=new Set();let sourceId=host.crypto.randomUUID(),generation=1,revision=0,last=null,uncertain=null,activeMutation=null;
        function stamp(){const state=host.State;return {history:state?.history,moment:state?.history?.[state.activeIndex],index:state?.activeIndex,
            namespace:host.Config?.saves?.id,gameVersion:host.StartConfig?.version||null,engineVersion:host.engineVersion||null};}
        function fresh(){
            const now=stamp();
            if(last){
                if(now.history!==last.history||now.namespace!==last.namespace||now.gameVersion!==last.gameVersion||now.engineVersion!==last.engineVersion){sourceId=host.crypto.randomUUID();generation++;revision++;}
                else if(now.moment!==last.moment||now.index!==last.index)revision++;
            }
            last=now;return now;
        }
        const changed=()=>{fresh();revision++;};
        function scope(){const now=fresh();return {sourceInstanceId:sourceId,generation:generation,revision:revision,namespace:now.namespace||null,
            gameVersion:now.gameVersion,engineVersion:now.engineVersion,identity:'observed-source-unbound'};}
        function acquire(name){
            if(!owners.size)host.jQuery?.(doc).on(':historyupdate.ab2Operation :passageinit.ab2Operation :passageend.ab2Operation',changed);
            const owner={id:host.crypto.randomUUID(),module:name};owners.add(owner);let disposed=false;
            function live(){return !disposed&&owners.has(owner);}
            function onFullRestore(listener){if(!live()||typeof listener!=='function')return null;const item={owner,listener};fullRestoreListeners.add(item);return ()=>fullRestoreListeners.delete(item);}
            function notifyFullRestore(items,event){let accepted=0;const problems=[];for(const item of items){if(!owners.has(item.owner)||!fullRestoreListeners.has(item))continue;try{const r=item.listener(Object.freeze(event));if(r&&typeof r.then==='function'){r.catch?.(()=>{});throw Error('Synchronous restore observer required');}if(!r?.ok)problems.push({code:r?.code||'RESTORE_OBSERVATION_FAILED'});else accepted++;}catch(e){problems.push({code:e.code||'RESTORE_OBSERVATION_FAILED',reason:e.message});}}return {observers:accepted+problems.length,accepted,problems};}
            function settleFullRestore(ticket,verified){const entry=tickets.get(ticket);if(!live()||!entry||entry.owner!==owner||!entry.fullRestore||verified!==true||activeMutation||uncertain)return failure('OPERATION_INVALID','settle-complete-restore');if(entry.fullRestore.settled)return ok(entry.fullRestore.result);entry.fullRestore.settled=true;const result=notifyFullRestore(entry.fullRestore.listeners,{phase:'verified',operationId:ticket.operationId,source:Object.freeze(scope())});entry.fullRestore.result=result;return ok(result);}
            function lockRequest(){
                const locks=host.navigator?.locks;
                return typeof locks?.request==='function'?locks.request.bind(locks):null;
            }
            function lockMode(){
                try{return lockRequest()?'web-locks':'unsupported';}
                catch{return 'unsupported';}
            }
            function inspect(){return ok({ownerId:owner.id,disposed:!live(),source:scope(),mutationMode:lockMode(),activeMutation:activeMutation?Object.assign({},activeMutation):null,recoveryPending:uncertain?{operationId:uncertain.operationId,reason:uncertain.reason}:null});}
            function prepare(kind){
                if(!live())return failure('MODULE_DISPOSED','prepare-operation');
                if(activeMutation)return failure('OPERATION_BUSY','prepare-operation',{operationId:activeMutation.operationId});
                if(uncertain)return failure('RECOVERY_PENDING','prepare-operation',{operationId:uncertain.operationId});
                if(kind!=='restore-current')return failure('REQUEST_INVALID','prepare-operation');
                const current=scope();if(!last.history?.length||!last.moment||typeof current.namespace!=='string')return failure('ENGINE_NOT_READY','prepare-operation');
                const ticket=Object.freeze({operationId:host.crypto.randomUUID()});tickets.set(ticket,{owner:owner,scope:current,done:false});
                return ok({ticket:ticket,source:Object.freeze(current)});
            }
            function check(ticket){
                const entry=tickets.get(ticket);if(!live()||!entry||entry.owner!==owner||entry.done)return failure('OPERATION_INVALID','check-operation');
                if(activeMutation)return failure('OPERATION_BUSY','check-operation',{operationId:activeMutation.operationId});
                const current=scope();if(entry.scope.sourceInstanceId!==current.sourceInstanceId||entry.scope.generation!==current.generation||entry.scope.revision!==current.revision)return failure('SOURCE_CHANGED','check-operation');
                if(uncertain)return failure('RECOVERY_PENDING','check-operation',{operationId:uncertain.operationId});
                return ok(current);
            }
            async function apply(ticket,expectedSignature,readSignature,mutate,options){
                const first=check(ticket);if(!first.ok)return first;
                if(typeof expectedSignature!=='string'||typeof readSignature!=='function'||typeof mutate!=='function')return failure('REQUEST_INVALID','apply-operation');

                let attempted=false;
                try{
                    const request=lockRequest();
                    if(!request)return failure('ENGINE_UNSUPPORTED','apply-operation',{applicationAttempted:false,reason:'Web Locks unavailable; cross-tab state change refused'});
                    return await request('AutoBackup2.game.'+first.value.namespace,{mode:'exclusive',ifAvailable:true},lock=>{
                    if(!lock)return failure('OPERATION_BUSY','apply-operation');
                    const current=check(ticket);if(!current.ok)return current;
                    if(options?.signal?.aborted)return failure('CANCELLED','apply-operation');
                    const actual=readSignature();if(typeof actual!=='string')return failure('SOURCE_CHECK_INVALID','apply-operation',{reason:'Source check must finish synchronously'});
                    const afterRead=check(ticket);if(!afterRead.ok)return afterRead;
                    if(actual!==expectedSignature)return failure('SOURCE_CHANGED','apply-operation');
                    if(options?.signal?.aborted)return failure('CANCELLED','apply-operation');
                    attempted=true;tickets.get(ticket).done=true;
                    activeMutation={operationId:ticket.operationId,ownerId:owner.id,module:owner.module};
                    try{
                        const value=mutate();
                        if(value&&typeof value.then==='function'){value.catch?.(()=>{});throw Error('State application returned asynchronous work');}
                        fresh();revision++;const source=scope();let completeRestoreObservation;
                        if(options?.completeRestore===true&&value?.outcome==='applied'){
                            // State has been synchronously verified. Capture the new source before yielding to receipt IO.
                            activeMutation=null;const listeners=[...fullRestoreListeners];tickets.get(ticket).fullRestore={listeners,settled:false};
                            completeRestoreObservation=notifyFullRestore(listeners,{phase:'applied',operationId:ticket.operationId,source:Object.freeze({...source})});
                        }
                        return ok({operationId:ticket.operationId,value:value,source:source,...(completeRestoreObservation?{completeRestoreObservation}:{})});
                    }catch(error){fresh();revision++;uncertain={operationId:ticket.operationId,reason:error.message,owner:owner};return failure('RECOVERY_PENDING','apply-operation',{operationId:ticket.operationId,applicationAttempted:true,reason:error.message});}
                    finally{activeMutation=null;}
                });}
                catch(error){if(attempted&&!uncertain){fresh();revision++;uncertain={operationId:ticket.operationId,reason:error.message,owner:owner};}return failure(attempted?'RECOVERY_PENDING':options?.signal?.aborted?'CANCELLED':'OPERATION_LOCK_FAILED','apply-operation',{operationId:ticket?.operationId,applicationAttempted:attempted,reason:error.message});}
            }
            function markUncertain(ticket,reason){const entry=tickets.get(ticket);if(!live()||!entry||entry.owner!==owner||uncertain&&uncertain.operationId!==ticket.operationId)return failure('OPERATION_INVALID','mark-recovery-pending');entry.done=true;uncertain={operationId:ticket.operationId,reason:String(reason||'Recovery outcome unverified'),owner:owner};return failure('RECOVERY_PENDING','mark-recovery-pending',{operationId:ticket.operationId});}
            function cancel(ticket){const entry=tickets.get(ticket);if(!live()||!entry||entry.owner!==owner||entry.done)return failure('OPERATION_INVALID','cancel-operation');entry.done=true;return ok({cancelled:true,operationId:ticket.operationId});}
            return Object.freeze({inspect:inspect,onFullRestore,settleFullRestore,prepare:prepare,check:check,apply:apply,cancel:cancel,markUncertain:markUncertain,dispose:function(){disposed=true;for(const item of fullRestoreListeners)if(item.owner===owner)fullRestoreListeners.delete(item);owners.delete(owner);if(!owners.size)host.jQuery?.(doc).off('.ab2Operation');}});
        }
        manager=Object.freeze({version:1,acquire:acquire});Object.defineProperty(doc,key,{value:manager,configurable:true});
    }
    return ok(manager.acquire(moduleName));
}
