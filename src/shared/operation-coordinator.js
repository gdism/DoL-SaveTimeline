// Same-document preparation fencing, shared by independently packaged modules.
// Source UUIDs identify observed instances, never authenticated characters/lineages.
function acquireOperationSession(host,moduleName){
    const key=Symbol.for('AutoBackup2.operation-coordinator.v1'),doc=host.document;
    if(!doc||typeof host.crypto?.randomUUID!=='function')return failure('ENGINE_UNSUPPORTED','operation-session');
    let manager=doc[key];
    if(manager&&(!Object.isFrozen(manager)||manager.version!==1||typeof manager.acquire!=='function'))return failure('COORDINATOR_INCOMPATIBLE','operation-session');
    if(!manager){
        const owners=new Set(),tickets=new WeakMap();let sourceId=host.crypto.randomUUID(),generation=1,revision=0,last=null,uncertain=null,activeMutation=null;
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
            function inspect(){return ok({ownerId:owner.id,disposed:!live(),source:scope(),mutationMode:typeof host.navigator?.locks?.request==='function'?'web-locks':'unsupported',activeMutation:activeMutation?Object.assign({},activeMutation):null,recoveryPending:uncertain?{operationId:uncertain.operationId,reason:uncertain.reason}:null});}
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
                const locks=host.navigator?.locks;if(typeof locks?.request!=='function')return failure('ENGINE_UNSUPPORTED','apply-operation',{reason:'Web Locks unavailable; dangerous modification refused'});
                let attempted=false;
                try{return await locks.request('AutoBackup2.game.'+first.value.namespace,{mode:'exclusive',ifAvailable:true},lock=>{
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
                        fresh();revision++;return ok({operationId:ticket.operationId,value:value,source:scope()});
                    }catch(error){fresh();revision++;uncertain={operationId:ticket.operationId,reason:error.message,owner:owner};return failure('RECOVERY_PENDING','apply-operation',{operationId:ticket.operationId,applicationAttempted:true,reason:error.message});}
                    finally{activeMutation=null;}
                });}
                catch(error){if(attempted&&!uncertain){fresh();revision++;uncertain={operationId:ticket.operationId,reason:error.message,owner:owner};}return failure(attempted?'RECOVERY_PENDING':options?.signal?.aborted?'CANCELLED':'OPERATION_LOCK_FAILED','apply-operation',{operationId:ticket?.operationId,applicationAttempted:attempted,reason:error.message});}
            }
            function markUncertain(ticket,reason){const entry=tickets.get(ticket);if(!live()||!entry||entry.owner!==owner||uncertain&&uncertain.operationId!==ticket.operationId)return failure('OPERATION_INVALID','mark-recovery-pending');entry.done=true;uncertain={operationId:ticket.operationId,reason:String(reason||'Recovery outcome unverified'),owner:owner};return failure('RECOVERY_PENDING','mark-recovery-pending',{operationId:ticket.operationId});}
            function cancel(ticket){const entry=tickets.get(ticket);if(!live()||!entry||entry.owner!==owner||entry.done)return failure('OPERATION_INVALID','cancel-operation');entry.done=true;return ok({cancelled:true,operationId:ticket.operationId});}
            return Object.freeze({inspect:inspect,prepare:prepare,check:check,apply:apply,cancel:cancel,markUncertain:markUncertain,dispose:function(){disposed=true;owners.delete(owner);if(!owners.size)host.jQuery?.(doc).off('.ab2Operation');}});
        }
        manager=Object.freeze({version:1,acquire:acquire});Object.defineProperty(doc,key,{value:manager,configurable:true});
    }
    return ok(manager.acquire(moduleName));
}
