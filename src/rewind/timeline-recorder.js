// Shared finite limits, frozen before asynchronous cutoff storage begins.
// Explicitly started native-step producer. Product startup/fork policy is separate.
function createTimelineRecorder(host,timeline,getSession,notify){
    const emit=(kind,details)=>{try{notify?.(kind,details);}catch(_){}};
    const frontiers=new WeakMap();
    const records=new WeakMap(),owned=new Set(),nativeStarts=new WeakMap(),sourceControllers=new WeakMap();let disposed=false,activeNativeStart=null,activeSourceController=null,unsubscribeFullRestore=null;const completeRestores=new Map();
    const now=()=>host.performance?.now?.()??Date.now();
    function error(code,reason){return failure(code,'timeline-recording',{reason:reason});}
    function get(handle){return !disposed&&records.get(handle);}
    function pending(ctx){return ctx.queue.length-ctx.head;}
    function clearTimer(ctx){if(ctx.timer!==null){host.clearTimeout(ctx.timer);ctx.timer=null;}}
    function detach(ctx){host.jQuery(host.document).off(ctx.namespace);}
    function queueWakeOnly(ctx){detach(ctx);host.jQuery(host.document).on(':passageend'+ctx.namespace,()=>schedule(ctx));}
    function block(ctx,result,admission){emit('recording-failed',{code:result.code,phase:result.phase,profileId:ctx.profileId,branchId:ctx.branchId,captured:ctx.captured,verified:ctx.verified,pending:pending(ctx),pendingLogicalInputBytes:ctx.inputBytes,oldestPendingAgeMs:pending(ctx)?Math.max(0,now()-ctx.queue[ctx.head].queuedAt):0,lastAvailable:ctx.lastVerified});if(admission){ctx.processingBeforeAdmissionStop=ctx.processing;if(!ctx.processing&&ctx.problem)ctx.processingFailure=ctx.problem;}ctx.problem={code:result.code,phase:result.phase,details:result.details||{}};ctx.processing=false;if(admission){ctx.capturing=false;detach(ctx);}clearTimer(ctx);wakeSealed();}
    const unsubscribeVerified=timeline.onVerified(()=>{for(const ctx of owned)if(ctx.waitingForParent)schedule(ctx);});
    function dependencyWaiting(ctx){const r=timeline.inspectDependency(ctx.writer);return r.ok&&r.value.waiting;}
    function currentWork(){return [...owned].some(ctx=>!ctx.sealed&&(ctx.busy||ctx.processing&&!dependencyWaiting(ctx)&&(pending(ctx)>0||ctx.restoredFork&&ctx.receiptVerified&&!ctx.initialized)));}
    function wakeSealed(){if(!currentWork())for(const ctx of owned)if(ctx.sealed&&ctx.waitingForRealtime){ctx.waitingForRealtime=false;schedule(ctx);}}
    function coordination(ctx){const r=ctx.session.inspect();return r.ok?r.value:null;}
    function enqueue(ctx,descriptor){
        if(ctx.lastCapture===descriptor.capture)return;
        const targetBytes=descriptor.charCount*2,baseBytes=ctx.lastCharCount*2;
        ctx.queue.push({descriptor:descriptor,queuedAt:now(),targetBytes:targetBytes,inputBytes:targetBytes+baseBytes+(descriptor.seq===1?ctx.rootContextBytes:0),state:'captured'});
        ctx.lastCapture=descriptor.capture;ctx.lastCharCount=descriptor.charCount;
        ctx.captured++;ctx.targetBytes+=targetBytes;ctx.inputBytes+=targetBytes+baseBytes+(descriptor.seq===1?ctx.rootContextBytes:0);
        ctx.captureMs.last=descriptor.captureMs;ctx.captureMs.max=Math.max(ctx.captureMs.max,descriptor.captureMs);ctx.captureMs.total+=descriptor.captureMs;
        ctx.peakPending=Math.max(ctx.peakPending,pending(ctx));ctx.peakTargetBytes=Math.max(ctx.peakTargetBytes,ctx.targetBytes);
    }
    function schedule(ctx){
        if(disposed||!ctx.processing||ctx.busy||ctx.timer!==null||!pending(ctx)&&!(ctx.restoredFork&&ctx.receiptVerified&&!ctx.initialized))return;
        ctx.waitingForParent=dependencyWaiting(ctx);if(ctx.waitingForParent){wakeSealed();return;}
        if(ctx.sealed&&currentWork()){ctx.waitingForRealtime=true;return;}
        ctx.timer=host.setTimeout(()=>{ctx.timer=null;void pump(ctx);},0);
    }
    function onHistory(ctx){
        if(!ctx.capturing||disposed)return;
        try{
            const s=coordination(ctx);
            if(!s||s.activeMutation){block(ctx,error('PROTECTED_MUTATION','Protected application events are not player steps; explicit new source/fork required'),true);return;}
            if(s.recoveryPending){block(ctx,error('RECOVERY_PENDING','Current application outcome is unverified'),true);return;}
            const result=timeline.capture(ctx.writer);
            if(!result.ok){block(ctx,result,true);return;}
            if(result.value.virtualHead)return;
            enqueue(ctx,result.value);schedule(ctx);
        }catch(e){block(ctx,error(e.code||'CAPTURE_FAILED',e.message),true);}
    }
    async function pump(ctx){
        if(disposed||ctx.busy||!ctx.processing||!pending(ctx)&&!(ctx.restoredFork&&ctx.receiptVerified&&!ctx.initialized))return;
        ctx.waitingForParent=dependencyWaiting(ctx);if(ctx.waitingForParent){wakeSealed();return;}
        if(ctx.sealed&&currentWork()){ctx.waitingForRealtime=true;return;}
        // Timer tasks yield to the completed native play stack. Never spin while playing.
        if(!host.Engine?.isIdle?.()){ctx.waitingForEngine=true;return;}
        const s=coordination(ctx);
        if(!s||!ctx.sealed&&(s.activeMutation||s.recoveryPending)){block(ctx,error(s?.recoveryPending?'RECOVERY_PENDING':'OPERATION_BUSY','Recording cannot publish through protected/uncertain application'),!!s?.activeMutation);return;}
        ctx.waitingForEngine=false;ctx.busy=true;ctx.controller=new host.AbortController();const signal=ctx.controller.signal;
        const item=ctx.queue[ctx.head],start=now();if(item)item.state='pending';
        try{
            if(!ctx.initialized){
                const initialized=await timeline.initialize(ctx.writer,{signal:signal});
                if(!initialized.ok){if(item)item.state='captured';block(ctx,initialized,false);return;}ctx.initialized=true;
            }
            if(!item)return;
            if(signal.aborted||!ctx.processing||disposed){item.state='captured';return;}
            const result=await timeline.append(ctx.writer,item.descriptor.capture,{signal:signal});
            const verified=result.ok?result.value:result.details?.verified===true?result.details:null;
            if(verified){
                item.state='verified';ctx.verified++;ctx.lastVerified={nodeId:verified.nodeId,seq:item.descriptor.seq,resultSha256:verified.resultSha256};
                if(!ctx.firstVerified)ctx.firstVerified=Object.assign({},ctx.lastVerified);
                ctx.targetBytes-=item.targetBytes;ctx.inputBytes-=item.inputBytes;
                ctx.queue[ctx.head++]=null;
                // Queue compaction is representation-only; never deletes unverified captures.
                if(ctx.head>1024){ctx.queue=ctx.queue.slice(ctx.head);ctx.head=0;}
                ctx.commitMs.last=now()-start;ctx.commitMs.max=Math.max(ctx.commitMs.max,ctx.commitMs.last);ctx.commitMs.total+=ctx.commitMs.last;
                if(!result.ok)block(ctx,result,false);
            }else{
                item.state=result.details?.committed?'committed-unverified':'captured';block(ctx,result,false);
            }
        }catch(e){block(ctx,error(e.code||'RECORDING_WRITE_FAILED',e.message),false);}
        finally{ctx.busy=false;ctx.controller=null;schedule(ctx);wakeSealed();if(typeof notifyRuntimeConfigurationIdle==='function')notifyRuntimeConfigurationIdle(host);}
    }
    function begin(requireIdle,parentCtx){
        if(disposed)return error('MODULE_DISPOSED','Recorder disposed');
        if(typeof host.setTimeout!=='function'||typeof host.clearTimeout!=='function'||!host.AbortController||typeof host.Engine?.isIdle!=='function'||requireIdle&&!host.Engine.isIdle())return error('ENGINE_NOT_READY','Idle native engine and cancellable task scheduling required');
        if([...owned].some(ctx=>ctx!==parentCtx&&!ctx.sealed&&(ctx.capturing||ctx.processing||ctx.busy)))return error('OPERATION_BUSY','One active automatic producer per module');
        const session=getSession();if(!session.ok)return session;
        const startedAt=now(),created=parentCtx?timeline.createObservedFork(parentCtx.writer):timeline.create({captureReplayContext:true});if(!created.ok)return created;
        if(parentCtx){const resume=parentCtx.processingBeforeAdmissionStop&&parentCtx.problem?.code==='BRANCH_REQUIRED',sealed=seal(parentCtx.handle);if(!sealed.ok)return sealed;if(resume){parentCtx.processing=true;parentCtx.problem=null;schedule(parentCtx);}}
        const handle=Object.freeze({recordingCapabilityId:host.crypto.randomUUID()}),value=created.value;
        const ctx={handle:handle,writer:value.writer,profileId:value.profileId,branchId:value.branchId,writerId:value.writerId,session:session.value,namespace:'.ab2Recorder'+handle.recordingCapabilityId.replace(/-/g,''),
            navigationAnchor:!!value.navigationAnchor,forkNodeId:value.forkNodeId||null,parentBranchId:value.parentBranchId||null,capturing:true,processing:true,busy:false,initialized:false,timer:null,controller:null,problem:null,waitingForEngine:false,queue:[],head:0,captured:0,verified:0,lastVerified:null,firstVerified:null,
            lastCapture:null,lastCharCount:0,targetBytes:0,inputBytes:0,peakPending:0,peakTargetBytes:0,rootContextBytes:2*(value.replayContextPreparation?.charCount||0),startMs:now()-startedAt,replayContextPreparation:value.replayContextPreparation,captureMs:{last:0,max:0,total:0},commitMs:{last:0,max:0,total:0}};
        try{
            enqueue(ctx,value.initialCapture);
            host.jQuery(host.document).on(':historyupdate'+ctx.namespace,()=>onHistory(ctx)).on(':passageend'+ctx.namespace,()=>schedule(ctx));
            records.set(handle,ctx);owned.add(ctx);schedule(ctx);emit('recording-started',{profileId:ctx.profileId,branchId:ctx.branchId,nodeId:value.initialCapture.nodeId});
            return ok({recording:handle,writer:value.writer,profileId:value.profileId,branchId:value.branchId,writerId:value.writerId,initialNodeId:value.initialCapture.nodeId,forkNodeId:value.forkNodeId||null,parentBranchId:value.parentBranchId||null,navigationAnchor:!!value.navigationAnchor,automaticNativeSteps:true,defaultStartup:false});
        }catch(e){ctx.capturing=false;ctx.processing=false;clearTimer(ctx);detach(ctx);void timeline.close(ctx.writer);return error(e.code||'RECORDING_START_FAILED',e.message);}
    }
    function start(){
        if(activeSourceController)return error('OPERATION_BUSY','Automatic source controller already owns recording');
        if(activeNativeStart)return error('OPERATION_BUSY','An owned native-boundary start is already waiting');
        return begin(true);
    }
    function forkAtCurrent(handle){
        const ctx=get(handle);if(!ctx)return error(disposed?'MODULE_DISPOSED':'OPERATION_INVALID','Owned navigation parent recording required');
        if(activeSourceController)return error('OPERATION_BUSY','Automatic source controller owns navigation');
        if(activeNativeStart)return error('OPERATION_BUSY','Native start already waiting');
        return begin(true,ctx);
    }
    function controllerProblem(ctrl,result){
        ctrl.phase='failed';ctrl.problem={code:result.code,phase:result.phase,details:result.details||{}};host.jQuery(host.document).off(ctrl.namespace);
    }
    function sealTransition(ctx){
        const resume=ctx.processing||ctx.processingBeforeAdmissionStop&&['BRANCH_REQUIRED','SOURCE_CHANGED'].includes(ctx.problem?.code),result=seal(ctx.handle);
        if(!result.ok)return result;
        if(resume){ctx.processing=true;ctx.problem=null;schedule(ctx);}else if(ctx.processingFailure)ctx.problem=ctx.processingFailure;
        return result;
    }
    function adoptController(ctrl,value,kind){
        const previous=get(ctrl.current);
        if(['owned-verified-restore-fork','owned-complete-restore-source'].includes(kind)&&previous?.sealed&&!previous.busy&&!pending(previous)&&previous.verified===previous.captured&&previous.problem?.code==='PROTECTED_MUTATION')previous.problem=null;
        ctrl.current=value.recording;ctrl.recordings.push(value.recording);ctrl.last=nativeView();ctrl.phase='watching';ctrl.problem=null;ctrl.transitions++;ctrl.lastTransition=kind;
        // Always run after the newly installed service observer and capture producer.
        host.jQuery(host.document).off(ctrl.namespace).on(':historyupdate'+ctrl.namespace,()=>sourceHistory(ctrl));
    }
    function sourceHistory(ctrl){
        if(disposed||activeSourceController!==ctrl||!['watching','protected'].includes(ctrl.phase))return;
        try{
            const ctx=get(ctrl.current),s=ctx&&coordination(ctx);if(!ctx||!s){controllerProblem(ctrl,error('OPERATION_INVALID','Controller producer unavailable'));return;}
            if(s.activeMutation){const sealed=sealTransition(ctx);if(!sealed.ok){controllerProblem(ctrl,sealed);return;}ctrl.phase='protected';ctrl.lastTransition='protected-application-held';return;}
            if(s.recoveryPending){controllerProblem(ctrl,error('RECOVERY_PENDING','Uncertain application cannot select a new source'));return;}
            if(ctrl.phase==='protected')return; // Only the owned verified-apply hook may adopt its fork.
            const view=nativeView();if(!view.moment)return;
            if(view.history===ctrl.last.history&&view.moment===ctrl.last.moment)return;
            if(['namespace','gameVersion','engineVersion'].some(k=>ctrl.environment[k]!==s.source[k])){controllerProblem(ctrl,error('ENVIRONMENT_MISMATCH','Controller cannot rotate across game environments'));return;}
            const current=timeline.currentCapture(ctx.writer);
            if(ctx.capturing&&current.ok&&(current.value.isHead||current.value.virtualHead)){ctrl.last=view;return;}
            if(ctx.sealed||!ctx.capturing&&!ctx.problem){ctrl.phase='cancelled';host.jQuery(host.document).off(ctrl.namespace);return;}
            if(!['BRANCH_REQUIRED','SOURCE_CHANGED'].includes(ctx.problem?.code)){controllerProblem(ctrl,error(ctx.problem?.code||'CAPTURE_GAP','Native boundary was not accepted by the owned producer'));return;}
            if(view.history===ctrl.last.history&&ctx.problem?.code==='SOURCE_CHANGED'){controllerProblem(ctrl,error('SOURCE_CHANGED','Unseen activation outside a native create boundary cannot be rotated as a load'));return;}
            if((ctx.restoredFork||ctx.completeRestore)&&!ctx.receiptVerified){controllerProblem(ctrl,error('RECOVERY_PENDING','Navigation or source replacement during unverified restore receipt requires explicit recovery'));return;}
            let parent=null;
            if(view.history===ctrl.last.history){
                for(const candidate of [...owned].reverse()){
                    const found=timeline.currentCapture(candidate.writer);if(found.ok&&found.value.known){parent=candidate;break;}
                }
            }
            const sealed=sealTransition(ctx);if(!sealed.ok){controllerProblem(ctrl,sealed);return;}
            const next=begin(false,parent);if(!next.ok){controllerProblem(ctrl,next);return;}
            adoptController(ctrl,next.value,parent?'known-native-navigation':'independent-observed-source');
        }catch(e){controllerProblem(ctrl,error(e.code||'SOURCE_CONTROLLER_FAILED',e.message));}
    }
    function startSourceController(){
        if(disposed)return error('MODULE_DISPOSED','Recorder disposed');
        if(activeSourceController||activeNativeStart)return error('OPERATION_BUSY','A source controller or native start already owns admission');
        const started=begin(true);if(!started.ok)return started;return attachSourceController(started.value);
    }
    function startSourceControllerAtNativeBoundary(){
        if(activeSourceController||activeNativeStart)return error('OPERATION_BUSY','Native admission already owned');
        const started=begin(false);return started.ok?attachSourceController(started.value):started;
    }
    function completeRestoreNotification(event){
        if(disposed)return error('MODULE_DISPOSED','Restore observer disposed');
        if(event.phase==='verified'){
            const ctx=completeRestores.get(event.operationId);if(!ctx)return ok({skipped:true});
            const state=coordination(ctx);if(!state||state.activeMutation||state.recoveryPending)return error('RECOVERY_PENDING','Complete restore publication remains held');
            ctx.receiptVerified=true;ctx.processing=true;completeRestores.delete(event.operationId);schedule(ctx);return ok({recordingContinuationReady:true});
        }
        if(event.phase!=='applied')return error('REQUEST_INVALID','Unknown complete restore observation');
        const ctrl=activeSourceController;if(!ctrl||!['watching','protected'].includes(ctrl.phase))return error('OPERATION_INVALID','Active source controller required');
        const previous=get(ctrl.current),state=previous&&coordination(previous);if(!state||state.activeMutation||state.recoveryPending||JSON.stringify(state.source)!==JSON.stringify(event.source))return error('SOURCE_CHANGED','Complete restore source observation differs');
        const sealed=sealTransition(previous);if(!sealed.ok)return sealed;
        const started=begin(true);if(!started.ok)return started;const ctx=get(started.value.recording);
        ctx.completeRestore=true;ctx.receiptVerified=false;ctx.processing=false;clearTimer(ctx);completeRestores.set(event.operationId,ctx);
        adoptController(ctrl,started.value,'owned-complete-restore-source');return ok({recordingCaptureReady:true,publicationHeldForReceipt:true});
    }
    function attachSourceController(value){
        const handle=Object.freeze({sourceControllerCapabilityId:host.crypto.randomUUID()}),ctx=get(value.recording),s=coordination(ctx);
        const ctrl={handle:handle,namespace:'.ab2Sources'+handle.sourceControllerCapabilityId.replace(/-/g,''),phase:'starting',problem:null,environment:s.source,current:null,last:null,recordings:[],transitions:-1,lastTransition:null};
        sourceControllers.set(handle,ctrl);activeSourceController=ctrl;adoptController(ctrl,value,'initial-observed-source');
        if(!unsubscribeFullRestore&&typeof ctx.session.onFullRestore==='function')unsubscribeFullRestore=ctx.session.onFullRestore(completeRestoreNotification);
        return ok({controller:handle,recording:value.recording,writer:value.writer,profileId:value.profileId,branchId:value.branchId,initialNodeId:value.initialNodeId,phase:ctrl.phase,defaultStartup:false,automaticSourceSwitching:true});
    }
    function inspectSourceController(handle){
        const ctrl=!disposed&&sourceControllers.get(handle);if(!ctrl)return error(disposed?'MODULE_DISPOSED':'OPERATION_INVALID','Owned source controller capability required');
        return ok({phase:ctrl.phase,problem:ctrl.problem?{code:ctrl.problem.code,phase:ctrl.problem.phase,details:Object.assign({},ctrl.problem.details)}:null,recording:ctrl.current,transitions:ctrl.transitions,lastTransition:ctrl.lastTransition,
            recordings:ctrl.recordings.slice(0,1000),recordingsOmitted:Math.max(0,ctrl.recordings.length-1000),defaultStartup:false,automaticSourceSwitching:true,unknownIdentity:'observed-source-unbound',protectedApplicationRequiresOwnedHandoff:true});
    }
    function inspectControllerQueues(handle){
        const ctrl=!disposed&&sourceControllers.get(handle);if(!ctrl)return error(disposed?'MODULE_DISPOSED':'OPERATION_INVALID','Owned source controller capability required');
        const rows=[],totals={queues:ctrl.recordings.length,captured:0,pending:0,verified:0,inFlightQueues:0,problemQueues:0,pausedPendingQueues:0,waitingForParentQueues:0,heldForReceiptQueues:0,uninitializedQueues:0,pendingTargetUtf16Bytes:0,pendingLogicalInputUtf16Bytes:0,committedUnverifiedObserved:0,committedUnverifiedComplete:true};
        for(const recording of ctrl.recordings){
            const ctx=get(recording),count=pending(ctx),first=ctx.queue[ctx.head],last=count?ctx.queue.at(-1):null,waiting=dependencyWaiting(ctx);let committed=0;
            for(let i=ctx.head;i<Math.min(ctx.queue.length,ctx.head+1000);i++)if(ctx.queue[i].state==='committed-unverified')committed++;
            totals.captured+=ctx.captured;totals.pending+=count;totals.verified+=ctx.verified;totals.inFlightQueues+=Number(ctx.busy);totals.problemQueues+=Number(!!ctx.problem);totals.pausedPendingQueues+=Number(count>0&&!ctx.processing&&!ctx.busy);totals.waitingForParentQueues+=Number(waiting);totals.heldForReceiptQueues+=Number(!!(ctx.restoredFork||ctx.completeRestore)&&!ctx.receiptVerified);totals.uninitializedQueues+=Number(!ctx.initialized);totals.pendingTargetUtf16Bytes+=ctx.targetBytes;totals.pendingLogicalInputUtf16Bytes+=ctx.inputBytes;totals.committedUnverifiedObserved+=committed;totals.committedUnverifiedComplete=totals.committedUnverifiedComplete&&count<=1000&&!ctx.busy;
            if(rows.length<100)rows.push({recording:recording,profileId:ctx.profileId,branchId:ctx.branchId,captured:ctx.captured,pending:count,verified:ctx.verified,capturing:ctx.capturing,processing:ctx.processing,inFlight:ctx.busy,sealed:!!ctx.sealed,initialized:ctx.initialized,waitingForParent:waiting,publicationHeldForReceipt:!!(ctx.restoredFork||ctx.completeRestore)&&!ctx.receiptVerified,
                firstPending:first?{nodeId:first.descriptor.nodeId,seq:first.descriptor.seq,state:first.state}:null,lastPending:last?{nodeId:last.descriptor.nodeId,seq:last.descriptor.seq,state:last.state}:null,lastVerified:ctx.lastVerified?Object.assign({},ctx.lastVerified):null,problem:ctx.problem?{code:ctx.problem.code,phase:ctx.problem.phase,details:Object.assign({},ctx.problem.details)}:null});
        }
        const status=ctrl.phase==='failed'||totals.problemQueues?'needs-attention':totals.heldForReceiptQueues?'waiting-for-receipt':totals.pausedPendingQueues?'paused':totals.pending||totals.inFlightQueues||totals.uninitializedQueues?'working':'captured-data-verified';
        return ok({status:status,totals:totals,rows:rows,rowsOmitted:Math.max(0,totals.queues-rows.length),allCapturedVerified:totals.pending===0&&totals.inFlightQueues===0&&totals.uninitializedQueues===0,controllerPhase:ctrl.phase,payloadRead:false,observation:'Last verified receipts and current in-memory queue facts; not a fresh durable audit or complete history claim',automaticRetry:false});
    }
    function retryControllerQueue(handle,recording){
        const ctrl=!disposed&&sourceControllers.get(handle);if(!ctrl||!ctrl.recordings.includes(recording))return error(disposed?'MODULE_DISPOSED':'OPERATION_INVALID','Actual owned controller queue capability required');
        const ctx=get(recording);if(ctx.busy)return error('OPERATION_BUSY','Original queue write still in flight');
        if(!pending(ctx)&&ctx.initialized)return ok({scheduled:false,alreadyVerified:true,capturing:ctx.capturing,storedDataDeleted:false});
        if(!ctx.capturing&&!ctx.sealed){const sealed=seal(recording);if(!sealed.ok)return sealed;}
        return retry(recording);
    }
    function cancelSourceController(handle){
        const ctrl=!disposed&&sourceControllers.get(handle);if(!ctrl)return error(disposed?'MODULE_DISPOSED':'OPERATION_INVALID','Owned source controller capability required');
        host.jQuery(host.document).off(ctrl.namespace);ctrl.phase='cancelled';ctrl.last=null;if(activeSourceController===ctrl)activeSourceController=null;
        for(const recording of ctrl.recordings)cancel(recording);
        return ok({cancelRequested:true,recordings:ctrl.recordings.length,storedDataDeleted:false,latePublicationMayAlreadyHaveOccurred:ctrl.recordings.some(h=>get(h)?.busy)});
    }
    function nativeView(){
        const state=host.State,history=state?.history,index=state?.activeIndex;
        if(history==null||Array.isArray(history)&&!history.length)return {history:history,moment:null,index:index};
        if(!Array.isArray(history)||!Number.isSafeInteger(index)||index<0||index>=history.length)throw Object.assign(Error('Native current entry unavailable'),{code:'SOURCE_SHAPE_UNSUPPORTED'});
        const d=Object.getOwnPropertyDescriptor(history,String(index));
        if(!d||d.get||d.set||!d.value||typeof d.value!=='object')throw Object.assign(Error('Native moment must be an own data property'),{code:'SOURCE_SHAPE_UNSUPPORTED'});
        return {history:history,moment:d.value,index:index};
    }
    function finishNativeStart(ctx,phase,problem){
        host.jQuery(host.document).off(ctx.namespace);if(activeNativeStart===ctx)activeNativeStart=null;
        ctx.phase=phase;ctx.problem=problem?{code:problem.code,phase:problem.phase,details:problem.details||{}}:null;
        // Waiting is the only phase that needs to retain native object references.
        ctx.initial=null;ctx.entry=null;if(['failed','cancelled'].includes(phase))ctx.onStarted=null;
    }
    function armNativeStart(){return armNativeStartInternal(null);}
    function armSourceController(){return armNativeStartInternal(attachSourceController);}
    function armNativeStartInternal(onStarted){
        if(disposed)return error('MODULE_DISPOSED','Recorder disposed');
        if(activeSourceController||activeNativeStart||[...owned].some(ctx=>!ctx.sealed&&(ctx.capturing||ctx.processing||ctx.busy)))return error('OPERATION_BUSY','An automatic producer or native start is already active');
        if(!host.document||typeof host.jQuery!=='function'||typeof host.crypto?.randomUUID!=='function'||typeof host.Engine?.isIdle!=='function')return error('ENGINE_NOT_READY','Native event observation required');
        let ctx;
        try{
            const initial=nativeView(),session=getSession();if(!session.ok)return session;const current=session.value.inspect();if(!current.ok)return current;
            if(current.value.activeMutation||current.value.recoveryPending)return error(current.value.recoveryPending?'RECOVERY_PENDING':'PROTECTED_MUTATION','Protected current source cannot arm a new producer');
            const handle=Object.freeze({nativeStartCapabilityId:host.crypto.randomUUID()});
            ctx={handle:handle,session:session.value,namespace:'.ab2NativeStart'+handle.nativeStartCapabilityId.replace(/-/g,''),phase:'waiting',problem:null,initial:initial,entry:null,entering:false,source:current.value.source,result:null,boundaryKind:null,onStarted:onStarted,sourceController:null};
            const fail=result=>finishNativeStart(ctx,'failed',result);
            function history(){
                if(disposed||ctx.phase!=='waiting')return;
                try{
                    const state=ctx.session.inspect();if(!state.ok){fail(state);return;}
                    if(state.value.activeMutation||state.value.recoveryPending){fail(error(state.value.recoveryPending?'RECOVERY_PENDING':'PROTECTED_MUTATION','Protected application events are not a new player source'));return;}
                    const view=nativeView(),initial=ctx.initial;
                    if(!view.moment||view.history===initial.history&&view.moment===initial.moment)return;
                    if(initial.moment&&['namespace','gameVersion','engineVersion'].some(k=>ctx.source[k]!==state.value.source[k])){fail(error('SOURCE_CHANGED','Game environment changed while waiting for a native entry'));return;}
                    if(view.history===initial.history&&ctx.entering){
                        const prior=view.index>0?Object.getOwnPropertyDescriptor(view.history,String(view.index-1)):null;
                        if(!ctx.entry||ctx.entry.history!==initial.history||ctx.entry.moment!==initial.moment||view.index>0&&(!prior||prior.get||prior.set||prior.value!==ctx.entry.moment)){fail(error('CAPTURE_GAP','Native predecessor differs from the observed passage entry'));return;}
                    }
                    ctx.boundaryKind=view.history!==initial.history?'observed-source-replacement':ctx.entering?'observed-new-native-entry':'observed-native-activation';
                    const source=state.value.source;finishNativeStart(ctx,'starting',null);
                    // Private same-stack entry only. No public caller-supplied idle bypass.
                    const started=begin(false);if(!started.ok){fail(started);return;}ctx.result=started.value;
                    const after=ctx.session.inspect(),last=nativeView();
                    if(!after.ok||last.history!==view.history||last.moment!==view.moment||after.value.source.sourceInstanceId!==source.sourceInstanceId||after.value.source.revision!==source.revision){cancel(started.value.recording);fail(error('SOURCE_CHANGED','Native entry changed during synchronous start'));return;}
                    if(ctx.onStarted){const attached=ctx.onStarted(started.value);if(!attached.ok){cancel(started.value.recording);fail(attached);return;}ctx.sourceController=attached.value.controller;}
                    ctx.onStarted=null;ctx.phase='recording';
                }catch(e){if(ctx.sourceController)cancelSourceController(ctx.sourceController);else if(ctx.result)cancel(ctx.result.recording);fail(error(e.code||'RECORDING_START_FAILED',e.message));}
            }
            host.jQuery(host.document).on(':passageinit'+ctx.namespace,()=>{if(ctx.phase!=='waiting')return;try{ctx.entry=nativeView();ctx.entering=true;}catch(e){fail(error(e.code||'RECORDING_START_FAILED',e.message));}})
                .on(':historyupdate'+ctx.namespace,history).on(':passageend'+ctx.namespace,()=>{ctx.entering=false;ctx.entry=null;});
            nativeStarts.set(handle,ctx);activeNativeStart=ctx;
            return ok({start:handle,phase:'waiting',defaultStartup:false,recording:null});
        }catch(e){if(ctx)finishNativeStart(ctx,'failed',error(e.code||'RECORDING_START_FAILED',e.message));return error(e.code||'RECORDING_START_FAILED',e.message);}
    }
    function inspectNativeStart(handle){
        const ctx=!disposed&&nativeStarts.get(handle);if(!ctx)return error(disposed?'MODULE_DISPOSED':'OPERATION_INVALID','Owned native start capability required');
        return ok({phase:ctx.phase,problem:ctx.problem?{code:ctx.problem.code,phase:ctx.problem.phase,details:Object.assign({},ctx.problem.details)}:null,boundaryKind:ctx.boundaryKind,recording:ctx.result?.recording||null,writer:ctx.result?.writer||null,profileId:ctx.result?.profileId||null,branchId:ctx.result?.branchId||null,
            initialNodeId:ctx.result?.initialNodeId||null,controller:ctx.sourceController,defaultStartup:false,automaticSourceSwitching:!!ctx.sourceController||!!ctx.onStarted,captureRequiresActualReferenceChange:true});
    }
    function cancelNativeStart(handle){
        const ctx=!disposed&&nativeStarts.get(handle);if(!ctx)return error(disposed?'MODULE_DISPOSED':'OPERATION_INVALID','Owned native start capability required');
        if(ctx.sourceController){const result=cancelSourceController(ctx.sourceController);if(!result.ok)return result;}
        else if(ctx.result){const result=cancel(ctx.result.recording);if(!result.ok)return result;}
        finishNativeStart(ctx,'cancelled',null);return ok({cancelled:true,recording:ctx.result?.recording||null,storedDataDeleted:false});
    }
    function forkFromRestore(parent,baseWire,operationId){
        if(disposed)return error('MODULE_DISPOSED','Recorder disposed');
        if([...owned].some(ctx=>!ctx.sealed&&(ctx.capturing||ctx.busy)))return error('OPERATION_BUSY','Previous producer must leave mutation admission first');
        const session=getSession();if(!session.ok)return session;const startedAt=now(),created=timeline.createRestoredFork(parent,baseWire,operationId);if(!created.ok)return created;const value=created.value;
        const handle=Object.freeze({recordingCapabilityId:host.crypto.randomUUID()}),ctx={handle:handle,writer:value.writer,profileId:value.profileId,branchId:value.branchId,writerId:value.writerId,session:session.value,namespace:'.ab2Recorder'+handle.recordingCapabilityId.replace(/-/g,''),
            capturing:true,processing:false,busy:false,initialized:false,timer:null,controller:null,problem:null,waitingForEngine:false,queue:[],head:0,captured:0,verified:0,lastVerified:null,firstVerified:null,
            lastCapture:null,lastCharCount:value.parentCharCount,targetBytes:0,inputBytes:0,peakPending:0,peakTargetBytes:0,rootContextBytes:0,startMs:now()-startedAt,replayContextPreparation:null,captureMs:{last:0,max:0,total:0},commitMs:{last:0,max:0,total:0},restoredFork:true,receiptVerified:false,forkNodeId:value.forkNodeId,parentBranchId:value.parentBranchId};
        try{host.jQuery(host.document).on(':historyupdate'+ctx.namespace,()=>onHistory(ctx)).on(':passageend'+ctx.namespace,()=>schedule(ctx));records.set(handle,ctx);owned.add(ctx);
            if(activeSourceController?.phase==='protected')adoptController(activeSourceController,{recording:handle},'owned-verified-restore-fork');
            return ok({recording:handle,writer:value.writer,profileId:value.profileId,branchId:value.branchId,writerId:value.writerId,forkNodeId:value.forkNodeId,parentBranchId:value.parentBranchId,captureReady:true,publicationHeldForReceipt:true});
        }catch(e){ctx.capturing=false;ctx.processing=false;detach(ctx);void timeline.close(ctx.writer);return error(e.code||'RECORDING_START_FAILED',e.message);}
    }
    async function activateRestoredFork(handle){
        const ctx=get(handle);if(!ctx?.restoredFork)return error(disposed?'MODULE_DISPOSED':'OPERATION_INVALID','Owned restored fork required');if(ctx.busy)return error('OPERATION_BUSY','Fork activation in flight');
        ctx.receiptVerified=true;ctx.busy=true;ctx.controller=new host.AbortController();
        try{const initialized=await timeline.initialize(ctx.writer,{signal:ctx.controller.signal});if(!initialized.ok){block(ctx,initialized,false);return initialized;}ctx.initialized=true;ctx.processing=true;return ok({branchCreated:true,recordingCaptureReady:ctx.capturing,recordingContinuationReady:ctx.capturing,branchId:ctx.branchId,profileId:ctx.profileId,writerId:ctx.writerId,forkNodeId:ctx.forkNodeId,recording:handle,writer:ctx.writer,pendingCaptures:pending(ctx)});}
        catch(e){const result=error(e.code||'FORK_ACTIVATION_FAILED',e.message);block(ctx,result,false);return result;}
        finally{ctx.busy=false;ctx.controller=null;schedule(ctx);wakeSealed();}
    }
    function inspect(handle){
        const ctx=get(handle);if(!ctx)return error(disposed?'MODULE_DISPOSED':'OPERATION_INVALID','Owned recording capability required');
        const count=pending(ctx),items=ctx.queue.slice(ctx.head,ctx.head+1000),committed=items.filter(item=>item.state==='committed-unverified').length;
        return ok({profileId:ctx.profileId,branchId:ctx.branchId,writerId:ctx.writerId,identity:'observed-source-unbound',automaticNativeSteps:true,defaultStartup:false,
            capturing:ctx.capturing,processing:ctx.processing,inFlight:ctx.busy,initialized:ctx.initialized,waitingForEngine:ctx.waitingForEngine,sealedBatch:!!ctx.sealed,waitingForRealtime:!!ctx.waitingForRealtime,waitingForParent:dependencyWaiting(ctx),parentDependency:timeline.inspectDependency(ctx.writer).value||null,restoredFork:!!ctx.restoredFork,navigationAnchor:!!ctx.navigationAnchor,initializationAnchors:ctx.navigationAnchor?1:0,publicationHeldForReceipt:!!(ctx.restoredFork||ctx.completeRestore)&&!ctx.receiptVerified,forkNodeId:ctx.forkNodeId||null,parentBranchId:ctx.parentBranchId||null,startMs:ctx.startMs,replayContextPreparation:ctx.replayContextPreparation?Object.assign({},ctx.replayContextPreparation,{details:ctx.replayContextPreparation.details?Object.assign({},ctx.replayContextPreparation.details):null}):null,problem:ctx.problem?{code:ctx.problem.code,phase:ctx.problem.phase,details:Object.assign({},ctx.problem.details)}:null,
            captured:ctx.captured,pending:count,verified:ctx.verified,committedUnverified:committed,committedUnverifiedComplete:count<=1000&&!ctx.busy,
            inFlightDurableOutcomeUnconfirmed:ctx.busy,pendingStateMeaning:'last observed fact; in-flight durable outcome may be unknown',
            firstVerified:ctx.firstVerified?Object.assign({},ctx.firstVerified):null,lastVerified:ctx.lastVerified?Object.assign({},ctx.lastVerified):null,
            pendingTargetUtf16Bytes:ctx.targetBytes,pendingLogicalInputUtf16Bytes:ctx.inputBytes,oldestPendingAgeMs:count?Math.max(0,now()-ctx.queue[ctx.head].queuedAt):0,
            peakPending:ctx.peakPending,peakPendingTargetUtf16Bytes:ctx.peakTargetBytes,captureMs:Object.assign({},ctx.captureMs),commitMs:Object.assign({},ctx.commitMs),
            pendingNodes:items.map(item=>({nodeId:item.descriptor.nodeId,seq:item.descriptor.seq,state:item.state})),pendingNodesOmitted:Math.max(0,count-items.length),
            memoryMetric:'logical UTF-16 string input bytes; not JS heap or stored bytes',uncommittedCaptureMemoryOnly:true,verifiedRequiresFullReadback:true});
    }
    function cancel(handle){
        const ctx=get(handle);if(!ctx)return error(disposed?'MODULE_DISPOSED':'OPERATION_INVALID','Owned recording capability required');
        emit('recording-cancelled',{profileId:ctx.profileId,branchId:ctx.branchId,pending:pending(ctx),lastAvailable:ctx.lastVerified});
        ctx.capturing=false;ctx.processing=false;detach(ctx);clearTimer(ctx);ctx.controller?.abort();
        wakeSealed();return ok({cancelRequested:true,inFlight:ctx.busy,capturing:false,pending:pending(ctx),storedDataDeleted:false,latePublicationMayAlreadyHaveOccurred:ctx.busy});
    }
    function seal(handle){
        const ctx=get(handle);if(!ctx)return error(disposed?'MODULE_DISPOSED':'OPERATION_INVALID','Owned recording capability required');const result=timeline.seal(ctx.writer);if(!result.ok)return result;
        ctx.capturing=false;ctx.sealed=true;queueWakeOnly(ctx);schedule(ctx);wakeSealed();return ok(Object.assign({},result.value,{recording:handle,processing:ctx.processing,inFlight:ctx.busy,automaticRetry:false}));
    }
    function retry(handle){
        const ctx=get(handle);if(!ctx)return error(disposed?'MODULE_DISPOSED':'OPERATION_INVALID','Owned recording capability required');
        if(ctx.busy)return error('OPERATION_BUSY','Previous attempt still in flight');
        if((ctx.restoredFork||ctx.completeRestore)&&!ctx.receiptVerified)return error('RECOVERY_PENDING','Fork publication is held for an unverified restore receipt');
        emit('recording-retry',{profileId:ctx.profileId,branchId:ctx.branchId,pending:pending(ctx),lastAvailable:ctx.lastVerified});
        // Only the original frozen queue resumes. Missing game steps are never fabricated.
        if(!ctx.capturing)queueWakeOnly(ctx);
        ctx.processing=true;ctx.problem=null;schedule(ctx);return ok({scheduled:true,pending:pending(ctx),capturing:ctx.capturing,automaticRetry:false});
    }
    function readPending(handle,nodeId,options){
        const ctx=get(handle);if(!ctx)return Promise.resolve(error(disposed?'MODULE_DISPOSED':'OPERATION_INVALID','Owned recording capability required'));
        const item=ctx.queue.slice(ctx.head).find(row=>row.descriptor.nodeId===nodeId);
        return item?timeline.readCapture(ctx.writer,item.descriptor.capture,options):Promise.resolve(error('CAPTURE_UNAVAILABLE','Node not in this pending queue; use persistent node reconstruction for verified history'));
    }
    // A point-in-time fence for this module's producers, not a claim about all persistent timelines.
    function captureFrontier(input){
        try{
            if(disposed)return error('MODULE_DISPOSED','Recorder disposed');
            const b=copyTimelineRecordingFrontierBudget(input);
            if(!host.Engine?.isIdle?.())return error('ENGINE_BUSY','Game has priority');
            const acquired=getSession();if(!acquired.ok)return acquired;const state=acquired.value.inspect();if(!state.ok)return state;
            if(state.value.recoveryPending||state.value.activeMutation)return error(state.value.recoveryPending?'RECOVERY_PENDING':'OPERATION_BUSY','Protected application prevents frontier capture');
            const start=now(),cutoffAt=new Date().toISOString();let total=0;
            const check=()=>{if(now()-start>b.maxMs)throw Object.assign(Error('Frontier elapsed budget exceeded'),{code:'SNAPSHOT_BUDGET_EXCEEDED'});};
            if(owned.size>b.maxQueues)return error('SNAPSHOT_BUDGET_EXCEEDED','Frontier queue count exceeds budget');
            for(const ctx of owned){check();total+=pending(ctx);if(total>b.maxPendingNodes)return error('SNAPSHOT_BUDGET_EXCEEDED','Frontier pending node count exceeds budget');}
            const references=[],rows=[];
            for(const ctx of owned){
                check();const nodes=[];for(let i=ctx.head;i<ctx.queue.length;i++){check();const v=ctx.queue[i].descriptor;nodes.push(Object.freeze({nodeId:v.nodeId,seq:v.seq}));}
                const head=nodes.at(-1)||ctx.lastVerified;
                rows.push(Object.freeze({profileId:ctx.profileId,branchId:ctx.branchId,writerId:ctx.writerId,captured:ctx.captured,verifiedAtCutoff:ctx.verified,
                    initializedAtCutoff:ctx.initialized,headNodeId:head?.nodeId||null,headSeq:head?.seq||null,pendingNodes:Object.freeze(nodes),
                    capturing:ctx.capturing,processing:ctx.processing,problemCode:ctx.problem?.code||null}));
                references.push({ctx:ctx,captured:ctx.captured});
            }
            check();const frontier=Object.freeze({frontierCapabilityId:host.crypto.randomUUID()}),value=Object.freeze({format:'ab2-recording-frontier-v1',cutoffAt:cutoffAt,
                queues:Object.freeze(rows),pendingNodes:total,allOwnedQueuesIncluded:true,persistentTimelinesIncluded:false,attachmentComplete:false,recordingPaused:false});
            frontiers.set(frontier,{references:references,value:value});return ok({frontier:frontier,snapshot:value});
        }catch(e){return error(e.code||'FRONTIER_CAPTURE_FAILED',e.message);}
    }
    function inspectFrontier(frontier){
        const value=!disposed&&frontiers.get(frontier);if(!value)return error(disposed?'MODULE_DISPOSED':'OPERATION_INVALID','Owned frontier capability required');
        const rows=value.references.map(({ctx,captured})=>({profileId:ctx.profileId,branchId:ctx.branchId,capturedAtCutoff:captured,
            verifiedThroughCutoff:Math.min(captured,ctx.verified),remainingAtCutoff:Math.max(0,captured-ctx.verified),initialized:ctx.initialized,
            problemCode:ctx.problem?.code||null,processing:ctx.processing}));
        return ok({cutoffAt:value.value.cutoffAt,queues:rows,allCapturedDurable:rows.every(v=>!v.remainingAtCutoff&&v.initialized),
            laterCapturesIncluded:false,persistentTimelinesIncluded:false,attachmentComplete:false,recordingPaused:false});
    }
    function releaseFrontier(frontier){if(disposed)return error('MODULE_DISPOSED','Recorder disposed');return frontiers.delete(frontier)?ok({released:true,recordingPaused:false}):error('OPERATION_INVALID','Owned frontier capability required');}
    function hasPendingWork(){return !disposed&&[...owned].some(ctx=>ctx.busy||ctx.processing&&(pending(ctx)>0||ctx.restoredFork&&ctx.receiptVerified&&!ctx.initialized));}
    function inspectOwnedWork(){const totals={pending:0,inFlight:0,uninitialized:0,heldForReceipt:0};for(const ctx of owned){totals.pending+=pending(ctx);totals.inFlight+=Number(!!ctx.busy);totals.uninitialized+=Number(!ctx.initialized);totals.heldForReceipt+=Number(!!(ctx.restoredFork||ctx.completeRestore)&&!ctx.receiptVerified);}return totals;}
    return Object.freeze({inspectOwnedWork:inspectOwnedWork,captureFrontier:captureFrontier,inspectFrontier:inspectFrontier,releaseFrontier:releaseFrontier,start:start,startSourceController:startSourceController,startSourceControllerAtNativeBoundary:startSourceControllerAtNativeBoundary,inspectSourceController:inspectSourceController,inspectControllerQueues:inspectControllerQueues,retryControllerQueue:retryControllerQueue,cancelSourceController:cancelSourceController,forkAtCurrent:forkAtCurrent,armNativeStart:armNativeStart,armSourceController:armSourceController,inspectNativeStart:inspectNativeStart,cancelNativeStart:cancelNativeStart,forkFromRestore:forkFromRestore,activateRestoredFork:activateRestoredFork,hasPendingWork:hasPendingWork,inspect:inspect,seal:seal,cancel:cancel,retry:retry,readPending:readPending,dispose:function(){
        if(disposed)return;unsubscribeFullRestore?.();completeRestores.clear();if(activeSourceController)cancelSourceController(activeSourceController.handle);unsubscribeVerified();if(activeNativeStart)finishNativeStart(activeNativeStart,'cancelled',null);for(const ctx of owned){ctx.capturing=false;ctx.processing=false;detach(ctx);clearTimer(ctx);ctx.controller?.abort();ctx.queue=[];ctx.head=0;ctx.lastCapture=null;}owned.clear();disposed=true;
    }});
}
