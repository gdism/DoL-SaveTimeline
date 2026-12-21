// Reviewed full-session semantics; only called inside the final synchronous mutation boundary.
function createNativeSessionApplication(host,codec){
    function issue(code,message){throw Object.assign(new Error(message),{code:code});}
    function prepare(wire){
        if(host?.engineVersion!==dolTarget.engineVersion||host?.StartConfig?.version!==dolTarget.gameVersion)return failure('ENGINE_UNSUPPORTED','prepare-session-restore',{reason:'Native application semantics not reviewed for this version'});
        const decoded=codec.decode(wire);if(!decoded.ok)return decoded;
        if(typeof host.State?.unmarshalForSave!=='function'||typeof host.Engine?.show!=='function'||typeof host.Engine?.isIdle!=='function'||!host.Engine.isIdle())return failure('ENGINE_NOT_READY','prepare-session-restore');
        if(decoded.value.nativeState.idx!==1||host.State.qc!==1)return failure('SESSION_QC_UNSUPPORTED','prepare-session-restore',{reason:'Only the reviewed native QC=1 path can be applied'});
        if(decoded.value.nativeState.history.some(moment=>!host.Story?.has?.(moment.title)))return failure('TARGET_PASSAGE_MISSING','prepare-session-restore');
        if(decoded.value.active.random.enabled!==!!host.State.prng?.isEnabled?.())return failure('PRNG_MODE_MISMATCH','prepare-session-restore');
        return decoded;
    }
    function apply(decoded,compensating){
        if(!compensating&&!host.Engine.isIdle())issue('ENGINE_NOT_READY','Native engine not idle');
        host.State.unmarshalForSave(decoded.nativeState);host.Engine.show();
        if(!host.Engine.isIdle()||host.State.passage!==decoded.active.passage||host.document?.querySelectorAll?.('#passages .error').length)issue('RESTORE_RENDER_FAILED','Native redraw failed or rendered an error');
        host.State.active.variables=decoded.active.variables;if(decoded.active.random.enabled)host.State.prng.pull=decoded.active.random.pull;
    }
    return Object.freeze({prepare:prepare,apply:apply});
}
function createRecoveryService(host,moduleName,snapshotCodec,getSession,providedRepository,providedApplication,hooks){
    let repository=providedRepository,disposed=false;const prepared=new Map(),controllers=new Set(),maxPrepared=4,application=providedApplication||createNativeSessionApplication(host,snapshotCodec),nativeEntry=application.kind==='native-entry',nativeSave=application.kind==='native-save',separateResult=nativeEntry||nativeSave;
    function repo(){if(!repository)repository=createRecoveryRepository(host,createRecoveryStore(host,moduleName),snapshotCodec,moduleName);return repository;}
    function unavailable(phase){return failure('MODULE_DISPOSED',phase);}
    async function controlled(options,action){
        if(disposed)return unavailable('recovery-operation');if(!host?.AbortController)return failure('ENGINE_UNSUPPORTED','recovery-operation');
        const controller=new host.AbortController(),forward=()=>controller.abort();controllers.add(controller);
        try{options?.signal?.addEventListener('abort',forward,{once:true});if(options?.signal?.aborted)forward();return await action(controller.signal);}
        catch(error){return failure(error.code||'RECOVERY_OPERATION_FAILED','recovery-operation',{reason:error.message});}
        finally{controllers.delete(controller);options?.signal?.removeEventListener('abort',forward);}
    }
    async function save(entry,signal){
        if(entry.busy)return failure('OPERATION_BUSY','prepare-safety-copy',{operationId:entry.request.operationId});
        const fresh=entry.session.check(entry.ticket);if(!fresh.ok)return fresh;
        if(signal.aborted)return failure('CANCELLED','prepare-safety-copy',{operationId:entry.request.operationId});
        entry.busy=true;
        try{
            const result=await repo().save(entry.request,{signal:signal});if(!result.ok)return result;
            const details=Object.assign({},result.value,{stateApplied:false});entry.saved=details;
            if(disposed)return failure('MODULE_DISPOSED','prepare-safety-copy',Object.assign({committed:true},details));
            if(signal.aborted)return failure('CANCELLED','prepare-safety-copy',Object.assign({committed:true},details));
            const current=entry.session.check(entry.ticket);if(!current.ok)return failure(current.code,'prepare-safety-copy',Object.assign({committed:true},details));
            return ok(Object.assign({prepared:true,preparationTicketCurrent:true},details),result.warnings);
        }finally{entry.busy=false;}
    }
    async function begin(signal,target){
        if(signal.aborted)return failure('CANCELLED','prepare-safety-copy');
        if(prepared.size>=maxPrepared)return failure('PREPARATION_LIMIT','prepare-safety-copy',{reason:'Release an earlier in-memory preparation first; stored copies are retained'});
        const acquired=getSession();if(!acquired.ok)return acquired;const session=acquired.value,plan=session.prepare('restore-current');if(!plan.ok)return plan;
        if(target){
            if((!providedApplication||nativeEntry||nativeSave)&&host.State.qc!==1){session.cancel(plan.value.ticket);return failure('SESSION_QC_UNSUPPORTED','prepare-session-restore');}
            const environment=target.decoded.environment,current=plan.value.source;
            if(['namespace','gameVersion','engineVersion'].some(key=>environment?.[key]!==current[key])){session.cancel(plan.value.ticket);return failure('ENVIRONMENT_MISMATCH','prepare-session-restore');}
            if(host.Engine?.isIdle&&!host.Engine.isIdle()){session.cancel(plan.value.ticket);return failure('ENGINE_NOT_READY','prepare-session-restore');}
            const random=target.decoded.active?.random||target.decoded.random;
            if(typeof random?.enabled==='boolean'&&random.enabled!==!!host.State.prng?.isEnabled?.()){session.cancel(plan.value.ticket);return failure('PRNG_MODE_MISMATCH','prepare-session-restore');}
        }
        const capturedAt=new Date().toISOString(),capture=snapshotCodec.capture();if(!capture.ok){session.cancel(plan.value.ticket);return capture;}
        const inspected=session.inspect();if(!inspected.ok){session.cancel(plan.value.ticket);return inspected;}
        const request={operationId:plan.value.ticket.operationId,source:Object.assign({ownerId:inspected.value.ownerId},plan.value.source),capturedAt:capturedAt,wire:capture.value.wire};
        const entry={request:request,ticket:plan.value.ticket,session:session,busy:false,saved:null,target:target||null};prepared.set(request.operationId,entry);
        const result=await save(entry,signal);if(result.ok&&target)Object.assign(result.value,{kind:nativeEntry?'timeline-entry-restore':nativeSave?'native-save-restore':'session-restore',targetSha256:target.sha256,...(nativeSave?{targetNativeSha256:target.sha256,nativeHistoryCount:target.decoded.historyCount,nativeLoadHooksExecuted:false,migrationsExecuted:false}:{}),...(nativeEntry?{targetNodeId:target.decoded.reference.nodeId}:{})});return result;
    }
    function prepare(options){return controlled(options,signal=>begin(signal,null));}
    async function pending(){
        if(providedRepository)return repo().pending?repo().pending(host.Config?.saves?.id):ok({pending:[],payloadRead:false});
        try{
            const existing=typeof host.indexedDB?.databases==='function'?await host.indexedDB.databases():undefined,pending=[];
            for(const name of ['backup','rewind']){
                const dbName=name==='backup'?'AutoBackup2.BackupRecovery':'AutoBackup2.RewindRecovery';
                if(!(existing===undefined?await probeKnownDatabase(host,dbName):existing.some(db=>db.name===dbName)))continue;
                const repository=name===moduleName?repo():createRecoveryRepository(host,createRecoveryStore(host,name),snapshotCodec,name),result=await repository.pending(host.Config?.saves?.id);
                if(!result.ok)return result;pending.push(...result.value.pending);
            }
            return ok({pending:pending,payloadRead:false,scope:'known-recovery-modules',multiTabLease:false});
        }catch(error){return failure('RECOVERY_STORAGE_FAILED','inspect-pending-recovery',{reason:error.message});}
    }
    function prepareRestore(wire,options){return controlled(options,async signal=>{
        if(signal.aborted)return failure('CANCELLED','prepare-session-restore');
        if(nativeSave&&typeof application.compensate!=='function')return failure('ENGINE_UNSUPPORTED','prepare-native-save',{reason:'Native save application requires an independent full-session compensation method'});
        const owner=getSession();if(!owner.ok)return owner;const local=owner.value.inspect().value.recoveryPending;if(local)return failure('RECOVERY_PENDING','prepare-session-restore',local);
        const target=application.prepare(wire);if(!target.ok)return target;
        if(nativeSave&&target.value.loadRestricted)return failure('NATIVE_LOAD_RESTRICTED','prepare-native-save',
            {reason:'存档含未核验的还原表达式，可保留备份，不能安全加载。',stateApplied:false});
        const frozenWire=wire,bytes=createByteTools(host),sha256=await bytes.sha256(bytes.bytes(frozenWire));
        if(nativeEntry&&await bytes.sha256(bytes.bytes(target.value.selectedWire))!==target.value.reference.resultSha256)return failure('HASH_MISMATCH','prepare-native-entry',{reason:'Entry wire does not match its selected node result SHA'});
        const guard=await pending();
        if(!guard.ok)return guard;if(guard.value.pending.length)return failure('RECOVERY_PENDING','prepare-session-restore',{pending:guard.value.pending,stateApplied:false});
        // Capture the current session after target preparation; game remains unlocked while awaiting.
        return begin(signal,{wire:frozenWire,sha256:sha256,decoded:target.value});
    });}
    function applyRestore(operationId,options){return controlled(options,async signal=>{
        const entry=prepared.get(operationId);if(!entry?.target||!entry.saved)return failure('OPERATION_INVALID','apply-session-restore');
        if(entry.busy)return failure('OPERATION_BUSY','apply-session-restore');
        const checked=entry.session.check(entry.ticket);if(!checked.ok)return checked;if(signal.aborted)return failure('CANCELLED','apply-session-restore');
        entry.busy=true;let armed=false;
        try{
            const guard=await pending();if(!guard.ok)return guard;if(guard.value.pending.length)return failure('RECOVERY_PENDING','apply-session-restore',{pending:guard.value.pending,stateApplied:false});
            const arm=await repo().arm(operationId,entry.target.sha256,nativeEntry?entry.target.decoded.reference:nativeSave?{targetKind:'native-save',nativeSha256:entry.target.sha256}:undefined);
            if(!arm.ok){if(arm.details?.committed){entry.session.markUncertain(entry.ticket,'Application arm was committed but not verified');prepared.delete(operationId);}return failure(arm.code,arm.phase,Object.assign({},arm.details,{safetyReady:true,stateApplied:false,applicationAttempted:false}));}
            armed=true;
            if(arm.value.copy.wire!==entry.request.wire||arm.value.copy.recordSha256!==entry.saved.recordSha256||arm.value.copy.capturedAt!==entry.request.capturedAt||Object.keys(entry.request.source).some(key=>arm.value.copy.source[key]!==entry.request.source[key])){entry.session.markUncertain(entry.ticket,'Protection copy no longer belongs to the prepared operation');return failure('RECOVERY_PENDING','apply-session-restore',{operationId:operationId,applicationAttempted:false,stateApplied:false});}
            const source=()=>{if(host.Engine?.isIdle&&!host.Engine.isIdle())throw Object.assign(Error('Native engine not idle at final comparison'),{code:'ENGINE_NOT_READY'});const r=snapshotCodec.capture();if(!r.ok)throw Object.assign(Error(r.details?.reason||r.code),{code:r.code});return r.value.wire;};
            let readinessFailure=null,currentSessionCompensated=false;
            const readFinal=()=>{if(hooks?.beforeFinalCheck){const ready=hooks.beforeFinalCheck();if(!ready.ok){readinessFailure=ready;throw Object.assign(Error(ready.details?.reason||ready.code),{code:ready.code});}}return source();};
            const applied=await entry.session.apply(entry.ticket,entry.request.wire,readFinal,()=>{
                try{
                    const mutation=application.apply(entry.target.decoded);if(nativeSave&&mutation&&typeof mutation.then==='function'){mutation.catch?.(()=>{});throw Error('Native save application must be synchronous');}if(nativeSave&&mutation?.nativeLoadCompleted!==true)throw Error('Native load completion was not verified');const resultWire=source();if(!separateResult&&resultWire!==entry.target.wire)throw Object.assign(Error('Applied complete session differs from the verified target'),{code:'RESTORE_VERIFY_FAILED'});
                    let observation=null;
                    if(nativeEntry&&hooks?.afterVerifiedApply){try{observation=hooks.afterVerifiedApply({operationId:operationId,reference:entry.target.decoded.reference,resultWire:resultWire});if(observation&&typeof observation.then==='function'){observation.catch?.(()=>{});throw Error('Restore observation must be synchronous');}}catch(e){observation={ok:false,code:e.code||'RESTORE_OBSERVATION_FAILED',details:{reason:e.message}};}}
                    return separateResult?{outcome:'applied',resultWire:resultWire,observation:observation,...(nativeSave?{nativeLoadFacts:mutation}:{})}:{outcome:'applied'};
                }
                catch(error){
                    // No await/user input gap: compensate this same synchronous application attempt only.
                    try{const compensate=application.compensate||application.apply;const compensation=compensate(arm.value.decoded,true);if(nativeSave&&compensation&&typeof compensation.then==='function'){compensation.catch?.(()=>{});throw Error('Native save compensation must be synchronous');}if(source()!==entry.request.wire)throw Error('Full protection copy compensation mismatch');currentSessionCompensated=true;}
                    catch(compensation){throw Error('Application failed: '+error.message+'; compensation unverified: '+compensation.message);}
                    if(nativeSave)return {outcome:'pending',problem:{code:'NATIVE_SAVE_EFFECTS_UNCERTAIN',reason:'Current session compensation verified; native load external effects remain unknown: '+error.message}};
                    return {outcome:'compensated',problem:{code:typeof error.code==='string'?error.code:'APPLICATION_FAILED',reason:error.message}};
                }
            },{signal:signal,completeRestore:!nativeEntry});
            const outcome=applied.ok?applied.value.value.outcome:applied.details?.applicationAttempted?'pending':'refused';
            const problem=applied.ok?applied.value.value.problem:{code:readinessFailure?.code||applied.code,reason:readinessFailure?.details?.reason||applied.details?.reason||'Application refused before mutation'};
            const facts={operationId:operationId,safetyReady:true,applicationAttempted:applied.ok||!!applied.details?.applicationAttempted,stateApplied:outcome==='applied'?true:outcome==='pending'?null:false,compensationVerified:outcome==='compensated',targetSha256:entry.target.sha256,...(nativeSave?{targetKind:'native-save',nativeSha256:entry.target.sha256,currentSessionCompensationVerified:currentSessionCompensated,externalEffectsVerified:false}:{}),...(nativeEntry?{targetKind:'native-entry',targetNodeId:entry.target.decoded.reference.nodeId,targetEntrySha256:entry.target.decoded.reference.resultSha256,recordingContinuationReady:false,branchCreated:false}:{})};
            if(nativeSave&&outcome==='applied'){facts.nativeLoadCompleted=true;facts.nativeLoadHooksExecuted=applied.value.value.nativeLoadFacts?.nativeLoadHooksExecuted===true;}
            const observation=applied.ok?applied.value.value.observation:null;
            if(nativeEntry&&observation&&!observation.ok)facts.recordingError={code:observation.code,reason:observation.details?.reason||'Post-restore recording observer unavailable'};
            let resultSha256;
            if(separateResult&&outcome==='applied'){
                try{const bytes=createByteTools(host);resultSha256=await bytes.sha256(bytes.bytes(applied.value.value.resultWire));}
                catch(e){entry.session.markUncertain(entry.ticket,'Applied entry complete result hash unavailable');return failure('RECOVERY_PENDING','hash-entry-result',Object.assign(facts,{receiptVerified:false,resultHashError:e.message}));}
            }
            const receipt=await repo().settle(operationId,entry.target.sha256,outcome,problem,resultSha256);facts.receiptVerified=receipt.ok;
            if(!nativeEntry&&outcome==='applied'){
                const observed=applied.value.completeRestoreObservation;
                const continuation=receipt.ok&&observed?entry.session.settleFullRestore(entry.ticket,true):null;
                facts.recordingCaptureReady=!!observed&&observed.observers>0&&!observed.problems.length;
                facts.recordingContinuationReady=facts.recordingCaptureReady&&continuation?.ok===true&&continuation.value.accepted>0&&continuation.value.accepted===observed.accepted&&!continuation.value.problems.length;
                facts.recordingPublicationHeld=!receipt.ok&&facts.recordingCaptureReady;
                if(observed?.problems.length||continuation&&!continuation.ok||continuation?.value.problems.length||observed?.accepted>0&&receipt.ok&&!facts.recordingContinuationReady)facts.recordingError={code:'COMPLETE_RESTORE_RECORDING_PENDING'};
            }
            // The complete result was verified synchronously, before receipt I/O.
            // Native rendering and player actions remain free to advance it afterwards.
            if(outcome==='applied')Object.assign(facts,{appliedSnapshotSha256:separateResult?resultSha256:entry.target.sha256,verificationPoint:'synchronous-complete-session'});
            if(separateResult)facts.resultSha256=outcome==='applied'?resultSha256:outcome==='compensated'?entry.saved.payloadSha256:null;
            if(!receipt.ok){entry.session.markUncertain(entry.ticket,'Application outcome receipt unverified');return failure('RECOVERY_PENDING','apply-session-restore',Object.assign(facts,{receiptError:receipt.code}));}
            if(outcome==='pending'){if(nativeSave)entry.session.markUncertain(entry.ticket,'Native save external effects remain unverified');return failure('RECOVERY_PENDING','apply-session-restore',facts);}
            if(outcome==='compensated')return failure('APPLICATION_FAILED','apply-session-restore',Object.assign(facts,{reason:problem.reason}));
            if(outcome==='refused')return failure(readinessFailure?.code||applied.code,'apply-session-restore',Object.assign(facts,readinessFailure?{reason:readinessFailure.details?.reason,pending:readinessFailure.details?.pending}:{}));
            return ok(facts,signal.aborted?[{code:'CANCEL_AFTER_APPLY',reason:'Verified application already occurred; no late rollback was attempted'}]:[]);
        }finally{entry.busy=false;if(armed)prepared.delete(operationId);}
    });}
    function retry(operationId,options){return controlled(options,signal=>{const entry=prepared.get(operationId);return entry?save(entry,signal):failure('OPERATION_INVALID','retry-safety-copy');});}
    function release(operationId){
        if(disposed)return unavailable('release-safety-preparation');const entry=prepared.get(operationId);if(!entry)return failure('OPERATION_INVALID','release-safety-preparation');
        if(entry.busy)return failure('OPERATION_BUSY','release-safety-preparation');entry.session.cancel(entry.ticket);prepared.delete(operationId);return ok({released:true,storedCopyDeleted:false,operationId:operationId});
    }
    function read(operationId,options){return controlled(options,async signal=>{
        if(signal.aborted)return failure('CANCELLED','read-safety-copy');const result=await repo().read(operationId);
        return signal.aborted?failure('CANCELLED','read-safety-copy'):disposed?unavailable('read-safety-copy'):result;
    });}
    function inspect(operationId){return disposed?Promise.resolve(unavailable('inspect-recovery-job')):repo().inspect(operationId);}
    return Object.freeze({ownsPrepared:operationId=>prepared.has(operationId),prepare:prepare,retry:retry,release:release,read:read,inspect:inspect,prepareRestore:prepareRestore,applyRestore:applyRestore,pending:()=>disposed?Promise.resolve(unavailable('inspect-pending-recovery')):pending(),
        dispose:function(){disposed=true;for(const c of controllers)c.abort();for(const entry of prepared.values())entry.session.cancel(entry.ticket);prepared.clear();}});
}
