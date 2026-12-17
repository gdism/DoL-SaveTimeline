// Immutable parent/child intent before current-session application; not a completion journal.
function createCloneSessionPlan(host,api,isDisposed,providedStore){
 const data=createDataTools(host.JSON),bytes=createByteTools(host),copy=v=>data.nativeData(v),same=(a,b)=>data.stringify(a)===data.stringify(b),hash=v=>bytes.sha256(bytes.bytes(data.stringify(v))),issue=(code,reason)=>{throw Object.assign(Error(reason),{code});},value=r=>{if(!r?.ok)issue(r?.code||'CLONE_PLAN_FAILED',r?.details?.reason||'Plan dependency failed');return r.value;},sha=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v),uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v),env=()=>({namespace:host.Config?.saves?.id,gameVersion:host.StartConfig?.version,engineVersion:host.engineVersion});let store=providedStore,busy=false;
 const storage=()=>store||(store=createCloneDataStore(host,'workflow'));
 async function verify(bundle,id){const p=copy(bundle?.head),keys=['format','operationId','parentProtectionId','parentHeaderSha256','sourceArchiveSha256','sourceSessionSha256','childSafetySha256','environment','createdAt','revision','recordSha256'];if(!p||Object.keys(p).length!==keys.length||keys.some(k=>!Object.hasOwn(p,k))||p.format!=='ab2-clone-session-plan-v1'||p.operationId!==id||!uuid(id)||!uuid(p.parentProtectionId)||p.revision!==0||bundle.event!==null||!same(p.environment,env())||typeof p.createdAt!=='string'||!Number.isFinite(Date.parse(p.createdAt))||new Date(p.createdAt).toISOString()!==p.createdAt||!keys.filter(k=>k.endsWith('Sha256')).every(k=>sha(p[k])))issue('CLONE_PLAN_INVALID','Unknown session plan or environment');const {recordSha256,...body}=p;if(await hash(body)!==recordSha256)issue('HASH_MISMATCH','Session plan checksum differs');return p;}
 async function inspect(id){try{if(isDisposed())issue('MODULE_DISPOSED','Clone plan owner disposed');const plan=await verify(await storage().read(id),id),job=value(await api.inspectRecoveryJob(id)).job;if(job.operationId!==id||job.module!=='backup'||job.copySha256!==plan.childSafetySha256||job.application&&job.application.targetSha256!==plan.sourceSessionSha256)issue('CLONE_PLAN_INVALID','Child recovery no longer matches frozen plan');return ok({plan,childPhase:job.phase,childReceiptVerified:true,stateApplied:job.phase==='application-applied',currentStateRevalidated:false,wholeCloneComplete:false,persistentDataWritten:false});}catch(e){return failure(e.code||'CLONE_PLAN_READ_FAILED','inspect-clone-session-plan',{reason:e.message,stateApplied:false,wholeCloneComplete:false});}}
 async function prepare(parent,budgets,options){if(busy)return failure('OPERATION_BUSY','prepare-clone-session-plan');busy=true;let child=null,written=false;try{const b=copy(budgets),nested=copy(options?.loadedArchiveBudget),document=host.document,environment=env(),check=()=>{if(isDisposed())issue('MODULE_DISPOSED','Clone plan owner disposed');if(options?.signal?.aborted)issue('CANCELLED','Clone plan preparation cancelled');if(host.document!==document||!same(environment,env()))issue('ENVIRONMENT_MISMATCH','Clone plan owner environment changed');};if(!uuid(parent))issue('REQUEST_INVALID','Full protection UUID required');check();const pb={...b,loadedLibraryBudgets:copy(b),loadedArchiveBudget:nested};delete pb.loadedSaveBudget;delete pb.workingSlotBudget;const protectedCopy=value(await api.readCloneImportProtection(parent,pb,{signal:options?.signal}));check();if(protectedCopy.phase!=='protection-ready'||!protectedCopy.protectionVerified)issue('CLONE_PROTECTION_INVALID','Ready complete protection required');const source=value(await api.inspectFullArchive(protectedCopy.sourceBytes,b.zipBudget,{signal:options?.signal,attachmentBudgets:b.attachmentBudgets,liveTimelineBudgets:b.liveTimelineBudgets,loadedLibraryBudgets:copy(b),loadedArchiveBudget:nested}));check();if(source.sha256!==protectedCopy.header.sourceArchiveSha256||!source.currentSession?.nativeHistoryBindingVerified||!source.confirmedCollection?.currentSessionIncluded||!source.confirmedCollection.contentBindingsVerified)issue('CLONE_SOURCE_INCOMPLETE','Confirmed complete source current required');const prepared=value(await api.prepareSessionRestore(source.currentSession.wire,{signal:options?.signal}));child=prepared.operationId;check();if(prepared.targetSha256!==source.currentSession.sessionSha256)issue('HASH_MISMATCH','Prepared child target differs');const safety=value(await api.readSafetyCopy(child));check();if(!safety.usable||safety.job.phase!=='safety-ready'||safety.job.operationId!==child||safety.copy.payloadSha256!==safety.job.copySha256)issue('CLONE_PLAN_INVALID','Verified complete child safety required');const body={format:'ab2-clone-session-plan-v1',operationId:child,parentProtectionId:parent,parentHeaderSha256:protectedCopy.header.recordSha256,sourceArchiveSha256:source.sha256,sourceSessionSha256:source.currentSession.sessionSha256,childSafetySha256:safety.copy.payloadSha256,environment,createdAt:new Date().toISOString(),revision:0},plan={...body,recordSha256:await hash(body)};check();await storage().append(null,plan,null);written=true;const actual=await verify(await storage().read(child),child);if(!same(actual,plan))issue('CLONE_PLAN_INVALID','Written plan readback differs');check();return ok({...prepared,parentProtectionId:parent,planSha256:plan.recordSha256,currentSessionIncluded:true,planVerified:true,planWritten:true,stateApplied:false,wholeCloneComplete:false});}catch(e){if(child)api.releaseSafetyPreparation(child);return failure(written?'RECOVERY_PENDING':e.code||'CLONE_PLAN_FAILED','prepare-clone-session-plan',{reason:e.message,operationId:child,planWritten:written,preparedOperationReleased:!!child,stateApplied:false,wholeCloneComplete:false});}finally{busy=false;}}
 return Object.freeze({prepare,inspect});
}

// An explicit undo restores only the session protected immediately before the child applied.
// It is itself a new protected restore; it never reverses library or settings transactions.
async function prepareCloneSessionUndo(api,workflowId,options){
    const signal=options?.signal;
    let childId=null,preparedId=null;
    function fail(code,reason){throw Object.assign(Error(reason),{code});}
    function check(){if(signal?.aborted)fail('CANCELLED','Session undo cancelled');}
    function take(r){if(!r.ok)fail(r.code,r.details?.reason||r.code);return r.value;}
    try{
        check();
        const {head}=take(await api.inspectCloneWorkflow(workflowId));check();
        if(head.operationId!==workflowId||head.phase!=='state-verified'||!head.childOperationId)
            fail('CLONE_NOT_COMPLETE','Only a verified completed import can be undone');
        childId=head.childOperationId;
        const child=take(await api.inspectCloneSessionApplication(childId));check();
        const plan=child.plan;
        if(!child.childReceiptVerified||child.stateApplied!==true||plan.operationId!==childId||
            plan.parentProtectionId!==head.request.protectionId||plan.sourceArchiveSha256!==head.sourceArchiveSha256||
            !head.parentHeaderSha256||plan.parentHeaderSha256!==head.parentHeaderSha256||
            !head.sourceSessionSha256||plan.sourceSessionSha256!==head.sourceSessionSha256)
            fail('CLONE_PLAN_INVALID','Applied session does not belong to this import');
        const {copy}=take(await api.readSafetyCopy(childId,options));check();
        if(copy.operationId!==childId||copy.module!=='backup'||copy.payloadSha256!==plan.childSafetySha256)
            fail('HASH_MISMATCH','Original session protection differs');
        const result=await api.prepareSessionRestore(copy.wire,options);
        if(!result.ok){
            const id=result.details?.operationId;
            if(id&&id!==childId&&id!==workflowId)api.releaseSafetyPreparation(id);
            return failure(result.code,'prepare-clone-session-undo',{...result.details,workflowId,childId,stateApplied:false});
        }
        const prepared=result.value;
        preparedId=prepared.operationId;check();
        if(!preparedId||!prepared.prepared||!prepared.safetyReady||prepared.stateApplied!==false||
            prepared.targetSha256!==plan.childSafetySha256)fail('CLONE_PARTICIPANT_UNVERIFIED','New session protection not verified');
        return ok({workflowId,childId,operationId:preparedId,targetSha256:prepared.targetSha256,
            scope:'current-session-only',stateApplied:false,safetyReady:true});
    }catch(error){
        if(preparedId)api.releaseSafetyPreparation(preparedId);
        return failure(error.code||'CLONE_UNDO_PREPARE_FAILED','prepare-clone-session-undo',
            {workflowId,childId,operationId:preparedId,stateApplied:false,reason:error.message});
    }
}
