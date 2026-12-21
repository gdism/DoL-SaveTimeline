// Explicit source/capture capabilities. The observer tracks identity only; it is not an automatic recorder.
function createTimelineService(host,getSession,pendingGuard,providedRepository,getPolicy){
    const schema=createTimelineSchemas(host),moments=createMomentCodec(host),writers=new WeakMap(),captures=new WeakMap(),contexts=new Set(),controllers=new Set(),verifiedListeners=new Set();let disposed=false,repository=providedRepository;
    const repo=()=>repository||(repository=createTimelineRepository(host,createTimelineStore(host)));
    const now=()=>host.performance?.now?.()??Date.now();
    function issue(code,reason){throw Object.assign(new Error(reason),{code:code});}
    function failureFrom(error,phase){return failure(error.code||'TIMELINE_OPERATION_FAILED',phase,{reason:error.message});}
    function replayPreparation(ctx){const p=ctx.replayContextPreparation;return p?Object.assign({},p,{details:p.details?Object.assign({},p.details):null}):null;}
    function context(writer,closed){const value=writers.get(writer);if(!value||disposed||!closed&&!value.live)issue(disposed?'MODULE_DISPOSED':'OPERATION_INVALID','Owned timeline writer capability required');return value;}
    function current(ctx){const inspected=ctx.session.inspect();return inspected.ok&&!inspected.value.disposed&&!inspected.value.recoveryPending&&schema.sameSource(inspected.value.source,ctx.source);}
    function writable(ctx){
        if(!ctx.sealed)return current(ctx);const s=ctx.session.inspect();
        return s.ok&&!s.value.disposed&&s.value.ownerId===ctx.ownerId&&['namespace','gameVersion','engineVersion'].every(k=>s.value.source[k]===ctx.source[k]);
    }
    function live(ctx){return !disposed&&ctx.live&&writable(ctx);}
    function detach(ctx){if(ctx.namespace)host.jQuery(host.document).off(ctx.namespace);}
    function stop(ctx,code,reason){ctx.admission=false;ctx.stopReason={code:code,reason:reason};detach(ctx);}
    function currentMoment(){
        const state=host.State,history=state?.history,index=state?.activeIndex,descriptor=Array.isArray(history)&&Number.isSafeInteger(index)?Object.getOwnPropertyDescriptor(history,String(index)):null;
        if(!descriptor||descriptor.get||descriptor.set||!descriptor.value||typeof descriptor.value!=='object')issue('SOURCE_SHAPE_UNSUPPORTED','Native moment data descriptor unavailable');return descriptor.value;
    }
    function observe(ctx,event){
        if(!ctx.live||!ctx.admission)return;
        try{
            if(ctx.session.inspect().value?.activeMutation)return;
            if(!current(ctx)){stop(ctx,'SOURCE_CHANGED','Timeline admission closed after source epoch or recovery state changed');return;}
            const moment=currentMoment(),known=ctx.seen.get(moment);
            if(event.type==='passageinit'){ctx.entering=true;ctx.beginParent=known||null;return;}
            if(event.type==='passageend'){ctx.entering=false;return;}
            if(known){ctx.lastObserved=known;return;}
            if(!ctx.entering||!ctx.beginParent){stop(ctx,'SOURCE_CHANGED','Unseen activation outside the reviewed native create boundary');return;}
            const state=host.State,index=state.activeIndex,previous=index>0?Object.getOwnPropertyDescriptor(state.history,String(index-1)):null;
            if(index>0&&(!previous||previous.get||previous.set||ctx.seen.get(previous.value)?.momentId!==ctx.beginParent.momentId)){stop(ctx,'CAPTURE_GAP','Native predecessor does not match the observed passage entry');return;}
            const info={momentId:host.crypto.randomUUID(),parentMomentId:ctx.beginParent.momentId,ordinal:++ctx.nativeOrdinal,existing:false};ctx.seen.set(moment,info);ctx.lastObserved=info;
        }catch(error){stop(ctx,error.code||'SOURCE_OBSERVATION_FAILED',error.message);}
    }
    function descriptor(request){return {capture:request.handle,nodeId:request.request.nodeId,seq:request.request.seq,momentId:request.request.capture.momentId,
        capturedAt:request.request.capturedAt,charCount:request.request.momentWire?.length??request.charCount,captureMs:request.captureMs,status:request.status};}
    function capture(writer,options){
        try{
            const ctx=context(writer);if(!ctx.admission)return failure(ctx.stopReason?.code||'SOURCE_CHANGED','capture-timeline-moment',ctx.stopReason);
            if(ctx.session.inspect().value?.activeMutation)return failure('OPERATION_BUSY','capture-timeline-moment');
            if(!current(ctx)){stop(ctx,'SOURCE_CHANGED','Current source differs from the isolated writer');return failure('SOURCE_CHANGED','capture-timeline-moment');}
            const settings=Object.getOwnPropertyDescriptors(options||{});if(Object.keys(settings).some(key=>key!=='anchor')||Object.values(settings).some(d=>d.get||d.set)||settings.anchor&&typeof settings.anchor.value!=='boolean')issue('REQUEST_INVALID','Explicit boolean anchor option required');
            const moment=currentMoment(),info=ctx.seen.get(moment);if(!info)issue('SOURCE_OBSERVATION_FAILED','Current native moment was not observed');
            if(info.virtualForkHead&&ctx.captureCount===0)return ok({virtualHead:true,capture:null,nodeId:ctx.forkTarget.node.nodeId,seq:0,status:'restored-parent',verifiedAtRestore:true,charCount:ctx.lastCapture.request.momentWire.length,captureMs:0});
            const existing=ctx.nativeCaptures.get(moment);
            if(existing&&ctx.lastCapture?.handle===existing)return ok(descriptor(captures.get(existing)));
            if(info.existing||existing){stop(ctx,'BRANCH_REQUIRED','Native rewind/future activation requires an explicit fork');return failure('BRANCH_REQUIRED','capture-timeline-moment',{momentId:info.momentId});}
            if(info.ordinal!==ctx.captureCount){stop(ctx,'CAPTURE_GAP','An intermediate native moment was not independently captured');return failure('CAPTURE_GAP','capture-timeline-moment',{lastCapturedSeq:ctx.captureCount,observedOrdinal:info.ordinal});}
            if(ctx.lastCapture&&info.parentMomentId!==ctx.lastCapture.request.capture.momentId){stop(ctx,'BRANCH_REQUIRED','Native predecessor differs from the captured branch head');return failure('BRANCH_REQUIRED','capture-timeline-moment',{momentId:info.momentId});}
            const start=now(),result=moments.capture();if(!result.ok){stop(ctx,result.code,result.details?.reason||'Moment capture failed');return result;}
            const nativeHistory=schema.nativeHistory({maxStates:host.Config?.history?.maxStates,maxExpired:host.Config?.history?.maxExpired===Infinity?null:host.Config?.history?.maxExpired,qc:host.State.qc});
            const inspected=ctx.session.inspect();if(!inspected.ok||!schema.sameSource(inspected.value.source,ctx.source))issue('SOURCE_CHANGED','Source changed during synchronous moment capture');
            const handle=Object.freeze({captureId:host.crypto.randomUUID()}),previous=ctx.lastCapture;
            const anchor=decideTimelineAnchor(getPolicy?.(),ctx.anchorState,ctx.captureCount,!previous,settings.anchor?.value===true);
            const request={nodeId:host.crypto.randomUUID(),profileId:ctx.profileId,branchId:ctx.branchId,writerId:ctx.writerId,parentNodeId:previous?previous.request.nodeId:null,seq:ctx.captureCount+1,
                capturedAt:new Date().toISOString(),source:schema.clone(inspected.value.source),capture:{momentId:info.momentId,parentMomentId:previous?previous.request.capture.momentId:null,ordinal:info.ordinal,origin:'observed-native-entry'},
                forceAnchor:anchor.force,momentWire:result.value.wire,baseWire:previous?previous.request.momentWire:null,nativeHistory:nativeHistory};
            if(previous&&typeof request.baseWire!=='string')issue('CAPTURE_BASE_UNAVAILABLE','Previous independent moment no longer retained');
            const value={ctx:ctx,handle:handle,request:request,charCount:result.value.charCount,captureMs:now()-start,status:'captured',busy:false,prepared:null,receipt:null};
            captures.set(handle,value);ctx.nativeCaptures.set(moment,handle);ctx.pending.add(value);ctx.lastCapture=value;ctx.captureCount++;ctx.anchorState=anchor.state;
            if(previous?.receipt){previous.request.momentWire=null;previous.request.baseWire=null;previous.prepared=null;}
            return ok(descriptor(value));
        }catch(error){return failureFrom(error,'capture-timeline-moment');}
    }
    function create(options){
        let ctx;
        try{
            const settings=Object.getOwnPropertyDescriptors(options||{});if(Object.keys(settings).some(k=>k!=='captureReplayContext')||Object.values(settings).some(d=>d.get||d.set)||settings.captureReplayContext&&typeof settings.captureReplayContext.value!=='boolean')issue('REQUEST_INVALID','Explicit replay context option required');
            if(disposed)issue('MODULE_DISPOSED','Timeline module disposed');
            if(!host.document||typeof host.jQuery!=='function'||typeof host.crypto?.randomUUID!=='function')issue('ENGINE_UNSUPPORTED','Native source observation unavailable');
            const acquired=getSession();if(!acquired.ok)return acquired;const inspected=acquired.value.inspect();if(!inspected.ok)return inspected;
            if(inspected.value.activeMutation)return failure('OPERATION_BUSY','create-timeline-source');
            if(inspected.value.recoveryPending)return failure('RECOVERY_PENDING','create-timeline-source',inspected.value.recoveryPending);
            const source=schema.clone(inspected.value.source);schema.source(source);schema.id(inspected.value.ownerId);
            const history=host.State?.history;if(!Array.isArray(history)||!history.length||history.length>10000)issue('ENGINE_NOT_READY','Native source history unavailable');
            const writer=Object.freeze({writerCapabilityId:host.crypto.randomUUID()}),profileId=host.crypto.randomUUID(),branchId=host.crypto.randomUUID(),writerId=host.crypto.randomUUID(),createdAt=new Date().toISOString();
            ctx={handle:writer,session:acquired.value,ownerId:inspected.value.ownerId,source:source,profileId:profileId,branchId:branchId,writerId:writerId,createdAt:createdAt,
                secret:host.crypto.randomUUID()+':'+host.crypto.randomUUID(),cap:null,live:true,admission:true,stopReason:null,seen:new WeakMap(),nativeCaptures:new WeakMap(),nativeOrdinal:0,
                entering:false,beginParent:null,lastObserved:null,lastCapture:null,captureCount:0,lastCommittedSeq:0,lastVerifiedSeq:0,pending:new Set(),initialized:false,initializing:false,sourceMayExist:false};
            const seen=new WeakSet();for(let index=0;index<history.length;index++){
                const d=Object.getOwnPropertyDescriptor(history,String(index));if(!d||d.get||d.set||!d.value||typeof d.value!=='object'||seen.has(d.value))issue('SOURCE_SHAPE_UNSUPPORTED','Native source history has holes, accessors or duplicate moments');seen.add(d.value);
                ctx.seen.set(d.value,{momentId:host.crypto.randomUUID(),parentMomentId:null,ordinal:null,existing:true});
            }
            const moment=currentMoment(),initial=ctx.seen.get(moment);if(!initial)issue('SOURCE_SHAPE_UNSUPPORTED','Current source moment not in native history');initial.ordinal=0;initial.existing=false;ctx.lastObserved=initial;
            ctx.namespace='.ab2Timeline'+writerId.replace(/-/g,'');host.jQuery(host.document).on(':passageinit'+ctx.namespace,e=>observe(ctx,{type:'passageinit'})).on(':historyupdate'+ctx.namespace,e=>observe(ctx,{type:'historyupdate'})).on(':passageend'+ctx.namespace,e=>observe(ctx,{type:'passageend'}));
            writers.set(writer,ctx);contexts.add(ctx);const initialCapture=capture(writer,{anchor:true});if(!initialCapture.ok){ctx.live=false;detach(ctx);contexts.delete(ctx);return initialCapture;}
            ctx.replayContextPreparation=null;
            if(settings.captureReplayContext?.value){const started=now(),captured=createReplayContextCodec(host).capture(ctx.lastCapture.request.momentWire);ctx.replayContextPreparation={ok:captured.ok,captureMs:now()-started,charCount:captured.ok?captured.value.charCount:0,code:captured.ok?null:captured.code,details:captured.ok?null:captured.details};if(captured.ok)ctx.lastCapture.request.replayContextWire=captured.value.wire;}
            return ok({writer:writer,profileId:profileId,branchId:branchId,writerId:writerId,identity:'observed-source-unbound',initialized:false,initialCapture:initialCapture.value,replayContextPreparation:replayPreparation(ctx)});
        }catch(error){if(ctx){ctx.live=false;detach(ctx);contexts.delete(ctx);}return failureFrom(error,'create-timeline-source');}
    }
    // Private module hook only: called after verified native apply, in that same stack.
    function createRestoredFork(parent,baseWire,operationId){
        let ctx;
        try{
            if(disposed)issue('MODULE_DISPOSED','Timeline module disposed');const acquired=getSession();if(!acquired.ok)return acquired;const inspected=acquired.value.inspect();if(!inspected.ok)return inspected;
            const active=inspected.value.activeMutation;if(!active||active.operationId!==operationId||active.ownerId!==inspected.value.ownerId||inspected.value.recoveryPending)issue('OPERATION_INVALID','Owned verified synchronous restore observation required');
            schema.id(parent.nodeId);schema.id(parent.profileId);schema.id(parent.branchId);schema.id(parent.capture.momentId);schema.source(parent.source);
            const nativeMoment=currentMoment(),actual=moments.capture();if(!actual.ok)return actual;if(actual.value.wire!==baseWire)issue('SOURCE_CHANGED','Restored native entry differs from the selected parent');
            const source=schema.clone(inspected.value.source);if(['namespace','gameVersion','engineVersion'].some(k=>source[k]!==parent.source[k]))issue('ENVIRONMENT_MISMATCH','Restored fork environment differs');
            const history=host.State?.history;if(!Array.isArray(history)||!history.length||history.length>10000)issue('ENGINE_NOT_READY','Restored history unavailable');
            const writer=Object.freeze({writerCapabilityId:host.crypto.randomUUID()}),branchId=host.crypto.randomUUID(),writerId=host.crypto.randomUUID(),createdAt=new Date().toISOString();
            ctx={handle:writer,session:acquired.value,ownerId:inspected.value.ownerId,source:source,profileId:parent.profileId,branchId:branchId,writerId:writerId,createdAt:createdAt,
                secret:host.crypto.randomUUID()+':'+host.crypto.randomUUID(),cap:null,live:true,admission:true,stopReason:null,seen:new WeakMap(),nativeCaptures:new WeakMap(),nativeOrdinal:-1,
                entering:false,beginParent:null,lastObserved:null,captureCount:0,lastCommittedSeq:0,lastVerifiedSeq:0,pending:new Set(),initialized:false,initializing:false,sourceMayExist:false,replayContextPreparation:null,
                forkTarget:{node:schema.clone(parent),baseWire:baseWire},lastCapture:{handle:null,request:{nodeId:parent.nodeId,profileId:parent.profileId,branchId:parent.branchId,writerId:parent.writerId,capture:{momentId:parent.capture.momentId},momentWire:baseWire,baseWire:null},receipt:{verified:true,resultSha256:parent.resultSha256},status:'verified'}};
            const seen=new WeakSet();for(let i=0;i<history.length;i++){const d=Object.getOwnPropertyDescriptor(history,String(i));if(!d||d.get||d.set||!d.value||typeof d.value!=='object'||seen.has(d.value))issue('SOURCE_SHAPE_UNSUPPORTED','Restored history shape unsupported');seen.add(d.value);ctx.seen.set(d.value,{momentId:host.crypto.randomUUID(),parentMomentId:null,ordinal:null,existing:true});}
            ctx.virtualParent=ctx.lastCapture;ctx.virtualParent.ctx=ctx;
            const initial=ctx.seen.get(currentMoment());if(!initial)issue('SOURCE_SHAPE_UNSUPPORTED','Restored current moment missing');initial.momentId=parent.capture.momentId;initial.ordinal=-1;initial.virtualForkHead=true;ctx.lastObserved=initial;
            ctx.namespace='.ab2Timeline'+writerId.replace(/-/g,'');host.jQuery(host.document).on(':passageinit'+ctx.namespace,()=>observe(ctx,{type:'passageinit'})).on(':historyupdate'+ctx.namespace,()=>observe(ctx,{type:'historyupdate'})).on(':passageend'+ctx.namespace,()=>observe(ctx,{type:'passageend'}));
            const final=acquired.value.inspect();if(!final.ok||final.value.source.revision!==source.revision||!schema.sameSource(final.value.source,source)||currentMoment()!==nativeMoment)issue('SOURCE_CHANGED','Native source changed while installing the fork observer');
            writers.set(writer,ctx);contexts.add(ctx);return ok({writer:writer,profileId:parent.profileId,branchId:branchId,writerId:writerId,initialized:false,forkNodeId:parent.nodeId,parentBranchId:parent.branchId,parentCharCount:baseWire.length,identity:'observed-source-unbound'});
        }catch(e){if(ctx){ctx.live=false;detach(ctx);contexts.delete(ctx);}return failureFrom(e,'create-restored-timeline-fork');}
    }
    // Known native object ownership is required; equal wires or external node IDs cannot select a parent.
    function createObservedFork(parentWriter){
        let created;
        try{
            const parentCtx=context(parentWriter),state=parentCtx.session.inspect();
            if(!state.ok)return state;
            if(state.value.activeMutation||state.value.recoveryPending)issue(state.value.recoveryPending?'RECOVERY_PENDING':'PROTECTED_MUTATION','Native navigation cannot cross protected application');
            if(!current(parentCtx))issue('SOURCE_CHANGED','Navigation parent belongs to another observed source');
            const native=currentMoment(),parent=captures.get(parentCtx.nativeCaptures.get(native))||(parentCtx.seen.get(native)?.virtualForkHead?parentCtx.virtualParent:null);
            if(!parent||parent.ctx!==parentCtx)issue('CAPTURE_UNAVAILABLE','Current native object has no owned capture in this recording');
            created=create({captureReplayContext:true});if(!created.ok)return created;
            const ctx=context(created.value.writer),initial=ctx.lastCapture;
            if(!ctx.replayContextPreparation?.ok)issue(ctx.replayContextPreparation?.code||'REPLAY_CONTEXT_UNAVAILABLE','Navigation-time native window could not be captured');
            if(typeof parent.request.momentWire==='string'&&initial.request.momentWire!==parent.request.momentWire)issue('SOURCE_CHANGED','Native target differs from its owned frozen entry');
            ctx.profileId=parentCtx.profileId;initial.request.profileId=ctx.profileId;
            initial.request.parentNodeId=parent.request.nodeId;initial.request.capture.parentMomentId=parent.request.capture.momentId;
            initial.request.capture.origin='native-navigation-anchor';initial.request.baseWire=initial.request.momentWire;
            ctx.forkTarget={node:{nodeId:parent.request.nodeId,branchId:parent.request.branchId},baseWire:initial.request.momentWire,observedParent:parent};
            const sealed=seal(parentWriter);if(!sealed.ok)issue(sealed.code,'Original recording could not be sealed');
            return ok(Object.assign({},created.value,{profileId:ctx.profileId,forkNodeId:parent.request.nodeId,parentBranchId:parent.request.branchId,navigationAnchor:true,initializationAnchorIsNativeStep:false}));
        }catch(e){if(created?.ok){const ctx=writers.get(created.value.writer);ctx.live=false;ctx.admission=false;detach(ctx);contexts.delete(ctx);}return failureFrom(e,'create-observed-timeline-fork');}
    }
    function currentCapture(writer){
        try{const ctx=context(writer);if(!current(ctx))return ok({known:false});const handle=ctx.nativeCaptures.get(currentMoment()),value=captures.get(handle);return ok({known:!!value||!!ctx.seen.get(currentMoment())?.virtualForkHead,isHead:!!value&&value===ctx.lastCapture,virtualHead:!!ctx.seen.get(currentMoment())?.virtualForkHead&&ctx.captureCount===0});}
        catch(e){return failureFrom(e,'inspect-current-native-capture');}
    }
    function inspectDependency(writer){
        try{const ctx=context(writer,true),parent=!ctx.initialized&&ctx.forkTarget?.observedParent;return ok({waiting:!!parent&&parent.receipt?.verified!==true,parentNodeId:parent?parent.request.nodeId:null,parentStatus:parent?parent.status:null,verified:!!parent&&parent.receipt?.verified===true});}
        catch(e){return failureFrom(e,'inspect-timeline-dependency');}
    }
    function onVerified(listener){verifiedListeners.add(listener);return ()=>verifiedListeners.delete(listener);}
    function notifyVerified(){for(const listener of verifiedListeners){try{listener();}catch(e){/* Notification cannot turn a verified commit into a failed one. */}}}
    function checkMutationReadiness(){
        if(disposed)return failure('MODULE_DISPOSED','check-timeline-mutation');const pending=[];
        for(const ctx of contexts)if(!ctx.sealed&&ctx.live&&current(ctx)&&(ctx.pending.size||ctx.initializing))pending.push({branchId:ctx.branchId,pending:ctx.pending.size,initializing:ctx.initializing});
        return pending.length?failure('TIMELINE_PENDING','check-timeline-mutation',{pending:pending,reason:'Current source captures must finish before changing its epoch'}):ok({ready:true});
    }
    function releaseSealedHead(ctx){
        if(!ctx.sealed||!ctx.initialized||ctx.pending.size||ctx.lastCapture?.receipt?.verified!==true)return;
        const head=ctx.lastCapture;head.request.momentWire=null;head.request.baseWire=null;head.request.replayContextWire=null;head.prepared=null;
    }
    function seal(writer){
        try{const ctx=context(writer);if(!ctx.sealed){ctx.sealed=true;ctx.sealedThroughSeq=ctx.captureCount;ctx.sealedCaptures=new Set(ctx.pending);ctx.admission=false;ctx.stopReason={code:'SOURCE_SEALED',reason:'Only the original fixed capture batch may finish'};detach(ctx);}
            releaseSealedHead(ctx);return ok({sealed:true,profileId:ctx.profileId,branchId:ctx.branchId,writerId:ctx.writerId,sealedThroughSeq:ctx.sealedThroughSeq,pendingCaptures:ctx.pending.size,sourceMatchesCurrent:current(ctx),newCapturesAllowed:false,storedDataDeleted:false});
        }catch(e){return failureFrom(e,'seal-timeline-source');}
    }
    async function controlled(options,action){
        if(disposed)return failure('MODULE_DISPOSED','timeline-operation');if(!host.AbortController)return failure('ENGINE_UNSUPPORTED','timeline-operation');
        const controller=new host.AbortController(),forward=()=>controller.abort();controllers.add(controller);
        try{options?.signal?.addEventListener('abort',forward,{once:true});if(options?.signal?.aborted)forward();if(controller.signal.aborted)return failure('CANCELLED','timeline-operation');return await action(controller.signal);}
        catch(error){return failureFrom(error,'timeline-operation');}
        finally{controllers.delete(controller);options?.signal?.removeEventListener('abort',forward);}
    }
    async function guard(ctx){if(ctx.sealed)return ok({independentFrozenBatch:true});const result=await pendingGuard();if(!result.ok)return result;return result.value.pending.length?failure('RECOVERY_PENDING','timeline-write',{pending:result.value.pending}):ok(null);}
    function initialize(writer,options){return controlled(options,async signal=>{
        const ctx=context(writer);if(!writable(ctx))return failure('SOURCE_CHANGED','initialize-timeline-source');if(ctx.initialized)return ok({profileId:ctx.profileId,branchId:ctx.branchId,writerId:ctx.writerId,initialized:true,existing:true});
        if(ctx.initializing)return failure('OPERATION_BUSY','initialize-timeline-source');ctx.initializing=true;
        try{
            const ready=await guard(ctx);if(!ready.ok)return ready;if(!ctx.cap)ctx.cap={writerId:ctx.writerId,ownerId:ctx.ownerId,leaseSha256:await schema.hash(ctx.secret)};
            const request={profile:{schemaVersion:1,profileId:ctx.profileId,identity:'observed-source-unbound',createdAt:ctx.createdAt,source:ctx.source},
                branch:{schemaVersion:1,branchId:ctx.branchId,profileId:ctx.profileId,parentBranchId:null,forkNodeId:null,writerId:ctx.writerId,status:'open',revision:0,headRevision:0,headNodeId:null,headSeq:0,headResultSha256:null,pendingNodeId:null,createdAt:ctx.createdAt},
                writer:{schemaVersion:1,writerId:ctx.writerId,profileId:ctx.profileId,branchId:ctx.branchId,ownerId:ctx.ownerId,leaseSha256:ctx.cap.leaseSha256,source:schema.clone(ctx.source),epoch:1,status:'active',revision:1,createdAt:ctx.createdAt}};
            if(ctx.forkTarget?.observedParent){
                const original=ctx.forkTarget.observedParent;if(original.receipt?.verified!==true)return failure('DEPENDENCY_PENDING','initialize-observed-fork',{parentNodeId:original.request.nodeId,parentStatus:original.status,committed:false,verified:false});
                const proof=await repo().reconstruct(original.request.nodeId,{signal:signal,live:()=>live(ctx),traceLimit:0});
                if(!proof.ok)return proof;
                const node=proof.value.node;
                if(original.receipt?.verified!==true||proof.value.wire!==ctx.forkTarget.baseWire||node.resultSha256!==original.receipt.resultSha256||node.profileId!==ctx.profileId||node.branchId!==original.request.branchId||node.writerId!==original.request.writerId||node.capture.momentId!==original.request.capture.momentId)return failure('DEPENDENCY_INVALID','initialize-observed-fork',{reason:'Navigation target differs from its verified owned parent'});
                ctx.forkTarget.node=schema.clone(node);
            }
            const result=ctx.forkTarget?await repo().initializeFork({parentNodeId:ctx.forkTarget.node.nodeId,parentRecordSha256:ctx.forkTarget.node.recordSha256,parentResultSha256:ctx.forkTarget.node.resultSha256,baseWire:ctx.forkTarget.baseWire,
                branch:Object.assign({},request.branch,{parentBranchId:ctx.forkTarget.node.branchId,forkNodeId:ctx.forkTarget.node.nodeId,headNodeId:ctx.forkTarget.node.nodeId,headResultSha256:ctx.forkTarget.node.resultSha256}),writer:request.writer},ctx.cap,{signal:signal,live:()=>live(ctx)}):await repo().initialize(request,ctx.cap,{signal:signal,live:()=>live(ctx)});
            if(result.ok||result.details?.committed)ctx.sourceMayExist=true;
            if(result.ok){ctx.initialized=true;if(ctx.forkTarget){ctx.forkTarget.baseWire=null;ctx.forkTarget.observedParent=null;}releaseSealedHead(ctx);const facts={profileId:ctx.profileId,branchId:ctx.branchId,writerId:ctx.writerId,initialized:true,committed:true,verified:true,existing:result.value.existing};if(disposed||!ctx.live||!writable(ctx))return failure(disposed?'MODULE_DISPOSED':!ctx.live?'OPERATION_INVALID':'SOURCE_CHANGED','initialize-timeline-source',facts);return ok(facts);}return result;
        }finally{ctx.initializing=false;}
    });}
    function append(writer,handle,options){return controlled(options,async signal=>{
        const ctx=context(writer),request=captures.get(handle);if(!request||request.ctx!==ctx)return failure('OPERATION_INVALID','append-timeline-capture');
        if(!writable(ctx))return failure('SOURCE_CHANGED','append-timeline-capture');if(ctx.sealed&&!request.receipt&&!ctx.sealedCaptures.has(request))return failure('OPERATION_INVALID','append-timeline-capture');if(!ctx.initialized)return failure('SOURCE_NOT_INITIALIZED','append-timeline-capture');if(request.receipt)return ok(Object.assign({},request.receipt,{existing:true}));
        if(request.busy)return failure('OPERATION_BUSY','append-timeline-capture');request.busy=true;request.status='pending';
        try{
            const ready=await guard(ctx);if(!ready.ok){request.status='captured';return ready;}
            if(!request.prepared){const prepared=await repo().prepare(request.request,ctx.cap,{signal:signal,live:()=>live(ctx)});if(!prepared.ok){request.status='captured';return prepared;}request.prepared=prepared.value;}
            const result=await repo().commit(request.prepared,ctx.cap,{signal:signal,live:()=>live(ctx)});
            if(result.ok){request.receipt=result.value;request.status='verified';ctx.lastCommittedSeq=Math.max(ctx.lastCommittedSeq,request.request.seq);ctx.lastVerifiedSeq=Math.max(ctx.lastVerifiedSeq,request.request.seq);ctx.pending.delete(request);if(ctx.sealed)ctx.sealedCaptures.delete(request);request.prepared=null;request.request.baseWire=null;request.request.replayContextWire=null;if(ctx.lastCapture!==request)request.request.momentWire=null;releaseSealedHead(ctx);notifyVerified();if(disposed||!ctx.live||!writable(ctx))return failure(disposed?'MODULE_DISPOSED':!ctx.live?'OPERATION_INVALID':'SOURCE_CHANGED','append-timeline-capture',Object.assign({},result.value,{sourceMatchesCurrent:false}));if(ctx.sealed)Object.assign(result.value,{sealedBatch:true,sourceMatchesCurrent:current(ctx),sealedThroughSeq:ctx.sealedThroughSeq});return result;}
            request.status=result.details.committed?'committed-unverified':'captured';if(result.details.committed)ctx.lastCommittedSeq=Math.max(ctx.lastCommittedSeq,request.request.seq);return result;
        }finally{request.busy=false;}
    });}
    function inspectSource(writer,options){return controlled(options,async signal=>{
        const ctx=context(writer,true),value={profileId:ctx.profileId,branchId:ctx.branchId,writerId:ctx.writerId,identity:'observed-source-unbound',initialized:ctx.initialized,initializationCommitted:ctx.sourceMayExist,initializationInFlight:ctx.initializing,admissionOpen:ctx.admission,writerLive:ctx.live,
            sourceMatchesCurrent:current(ctx),sealedBatch:!!ctx.sealed,sealedThroughSeq:ctx.sealedThroughSeq??null,captured:ctx.captureCount,lastCommittedSeq:ctx.lastCommittedSeq,lastVerifiedSeq:ctx.lastVerifiedSeq,stopReason:ctx.stopReason,
            pending:[...ctx.pending].map(r=>({nodeId:r.request.nodeId,seq:r.request.seq,status:r.status})),replayContextPreparation:replayPreparation(ctx),payloadRead:false,automaticRecorder:false};
        if(ctx.initialized||ctx.sourceMayExist){const durable=await repo().readSource({profileId:ctx.profileId,branchId:ctx.branchId,writerId:ctx.writerId},{signal:signal});value.durableBranch=durable.branch;value.persistedWriterStatus=durable.writer.status;}return ok(value);
    });}
    function readCapture(writer,handle,options){return controlled(options,async signal=>{
        const ctx=context(writer,true),request=captures.get(handle);if(!request||request.ctx!==ctx)return failure('OPERATION_INVALID','read-captured-timeline-moment');
        if(typeof request.request.momentWire==='string')return ok({wire:request.request.momentWire,nodeId:request.request.nodeId,status:request.status,committed:!!request.receipt||request.status==='committed-unverified',verified:!!request.receipt,storage:'captured-memory'});
        return request.receipt?repo().reconstruct(request.request.nodeId,{signal:signal}):failure('CAPTURE_UNAVAILABLE','read-captured-timeline-moment');
    });}
    function close(writer,options){return controlled(options,async signal=>{
        const ctx=context(writer,true);ctx.live=false;ctx.admission=false;detach(ctx);
        if(ctx.initializing)return failure('RECOVERY_PENDING','close-timeline-writer',{closedLocally:true,initializationInFlight:true,persistedSource:'unknown',storedDataDeleted:false});
        if(!ctx.initialized&&!ctx.sourceMayExist){ctx.secret=null;return ok({closed:true,persistedSource:false,pendingCaptures:ctx.pending.size,storedDataDeleted:false});}
        const result=await repo().close({profileId:ctx.profileId,branchId:ctx.branchId,writerId:ctx.writerId},ctx.cap,{signal:signal});
        if(result.ok){ctx.secret=null;if(ctx.lastCapture?.receipt){ctx.lastCapture.request.momentWire=null;ctx.lastCapture.request.baseWire=null;}if(!ctx.pending.size)contexts.delete(ctx);return ok(Object.assign({},result.value,{pendingCaptures:ctx.pending.size,storedDataDeleted:false}));}return result;
    });}
    return Object.freeze({preheatWindow:(q,o)=>controlled(o,signal=>repo().preheatWindow(q,{signal:signal,live:o?.live,budget:o?.budget,onProgress:o?.onProgress})),preheatNode:(q,o)=>controlled(o,signal=>repo().preheatNode(q,{signal:signal,live:o?.live,budget:o?.budget,onProgress:o?.onProgress})),adjacentNodes:(q,o)=>controlled(o,signal=>repo().adjacentNodes(q,{signal:signal})),verifyHistorySource:(s,id,o)=>controlled(o,signal=>repo().verifyHistorySource(s,id,{signal:signal,budget:o?.budget})),listHistorySources:(s,q,o)=>controlled(o,signal=>repo().listHistorySources(s,q,{signal:signal})),listBranches:(q,o)=>controlled(o,signal=>repo().listBranches(q,{signal:signal})),listNodes:(q,o)=>controlled(o,signal=>repo().listNodes(q,{signal:signal})),configureCache:value=>repo().configureCache(value),inspectCache:()=>repo().inspectCache(),clearCache:()=>repo().clearCache(),create:create,createRestoredFork:createRestoredFork,createObservedFork:createObservedFork,currentCapture:currentCapture,inspectDependency:inspectDependency,onVerified:onVerified,checkMutationReadiness:checkMutationReadiness,seal:seal,initialize:initialize,capture:capture,append:append,inspectSource:inspectSource,readCapture:readCapture,close:close,
        inspectNode:(nodeId,options)=>controlled(options,signal=>repo().inspect(nodeId,{signal:signal})),
        reconstruct:(nodeId,options)=>controlled(options,signal=>repo().reconstruct(nodeId,{signal:signal,traceLimit:options?.traceLimit,budget:options?.budget})),
        readReplayContext:(nodeId,options)=>controlled(options,signal=>repo().readReplayContext(nodeId,{signal:signal})),
        readReplayWindow:(nodeId,options)=>controlled(options,signal=>repo().readReplayWindow(nodeId,{signal:signal,budget:options?.budget})),
        dispose:function(){disposed=true;repository?.clearCache?.();verifiedListeners.clear();for(const controller of controllers)controller.abort();for(const ctx of contexts){ctx.live=false;ctx.admission=false;detach(ctx);for(const request of ctx.pending){request.request.momentWire=null;request.request.baseWire=null;request.request.replayContextWire=null;request.prepared=null;}if(ctx.lastCapture){ctx.lastCapture.request.momentWire=null;ctx.lastCapture.request.baseWire=null;ctx.lastCapture.request.replayContextWire=null;}if(ctx.forkTarget){ctx.forkTarget.baseWire=null;ctx.forkTarget.observedParent=null;}ctx.secret=null;}contexts.clear();}});
}
