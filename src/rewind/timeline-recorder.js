// Explicitly started native-step producer. Product startup/fork policy is separate.
function createTimelineRecorder(host,timeline,getSession){
    const records=new WeakMap(),owned=new Set();let disposed=false;
    const now=()=>host.performance?.now?.()??Date.now();
    function error(code,reason){return failure(code,'timeline-recording',{reason:reason});}
    function get(handle){return !disposed&&records.get(handle);}
    function pending(ctx){return ctx.queue.length-ctx.head;}
    function clearTimer(ctx){if(ctx.timer!==null){host.clearTimeout(ctx.timer);ctx.timer=null;}}
    function detach(ctx){host.jQuery(host.document).off(ctx.namespace);}
    function queueWakeOnly(ctx){detach(ctx);host.jQuery(host.document).on(':passageend'+ctx.namespace,()=>schedule(ctx));}
    function block(ctx,result,admission){ctx.problem={code:result.code,phase:result.phase,details:result.details||{}};ctx.processing=false;if(admission){ctx.capturing=false;detach(ctx);}clearTimer(ctx);wakeSealed();}
    function currentWork(){return [...owned].some(ctx=>!ctx.sealed&&(ctx.busy||ctx.processing&&(pending(ctx)>0||ctx.restoredFork&&ctx.receiptVerified&&!ctx.initialized)));}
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
        finally{ctx.busy=false;ctx.controller=null;schedule(ctx);wakeSealed();}
    }
    function start(){
        if(disposed)return error('MODULE_DISPOSED','Recorder disposed');
        if(typeof host.setTimeout!=='function'||typeof host.clearTimeout!=='function'||!host.AbortController||!host.Engine?.isIdle?.())return error('ENGINE_NOT_READY','Idle native engine and cancellable task scheduling required');
        if([...owned].some(ctx=>!ctx.sealed&&(ctx.capturing||ctx.processing||ctx.busy)))return error('OPERATION_BUSY','One active automatic producer per module');
        const session=getSession();if(!session.ok)return session;
        const startedAt=now(),created=timeline.create({captureReplayContext:true});if(!created.ok)return created;
        const handle=Object.freeze({recordingCapabilityId:host.crypto.randomUUID()}),value=created.value;
        const ctx={handle:handle,writer:value.writer,profileId:value.profileId,branchId:value.branchId,writerId:value.writerId,session:session.value,namespace:'.ab2Recorder'+handle.recordingCapabilityId.replace(/-/g,''),
            capturing:true,processing:true,busy:false,initialized:false,timer:null,controller:null,problem:null,waitingForEngine:false,queue:[],head:0,captured:0,verified:0,lastVerified:null,firstVerified:null,
            lastCapture:null,lastCharCount:0,targetBytes:0,inputBytes:0,peakPending:0,peakTargetBytes:0,rootContextBytes:2*(value.replayContextPreparation?.charCount||0),startMs:now()-startedAt,replayContextPreparation:value.replayContextPreparation,captureMs:{last:0,max:0,total:0},commitMs:{last:0,max:0,total:0}};
        try{
            enqueue(ctx,value.initialCapture);
            host.jQuery(host.document).on(':historyupdate'+ctx.namespace,()=>onHistory(ctx)).on(':passageend'+ctx.namespace,()=>schedule(ctx));
            records.set(handle,ctx);owned.add(ctx);schedule(ctx);
            return ok({recording:handle,writer:value.writer,profileId:value.profileId,branchId:value.branchId,writerId:value.writerId,initialNodeId:value.initialCapture.nodeId,automaticNativeSteps:true,defaultStartup:false});
        }catch(e){ctx.capturing=false;ctx.processing=false;clearTimer(ctx);detach(ctx);void timeline.close(ctx.writer);return error(e.code||'RECORDING_START_FAILED',e.message);}
    }
    function forkFromRestore(parent,baseWire,operationId){
        if(disposed)return error('MODULE_DISPOSED','Recorder disposed');
        if([...owned].some(ctx=>!ctx.sealed&&(ctx.capturing||ctx.busy)))return error('OPERATION_BUSY','Previous producer must leave mutation admission first');
        const session=getSession();if(!session.ok)return session;const startedAt=now(),created=timeline.createRestoredFork(parent,baseWire,operationId);if(!created.ok)return created;const value=created.value;
        const handle=Object.freeze({recordingCapabilityId:host.crypto.randomUUID()}),ctx={handle:handle,writer:value.writer,profileId:value.profileId,branchId:value.branchId,writerId:value.writerId,session:session.value,namespace:'.ab2Recorder'+handle.recordingCapabilityId.replace(/-/g,''),
            capturing:true,processing:false,busy:false,initialized:false,timer:null,controller:null,problem:null,waitingForEngine:false,queue:[],head:0,captured:0,verified:0,lastVerified:null,firstVerified:null,
            lastCapture:null,lastCharCount:value.parentCharCount,targetBytes:0,inputBytes:0,peakPending:0,peakTargetBytes:0,rootContextBytes:0,startMs:now()-startedAt,replayContextPreparation:null,captureMs:{last:0,max:0,total:0},commitMs:{last:0,max:0,total:0},restoredFork:true,receiptVerified:false,forkNodeId:value.forkNodeId,parentBranchId:value.parentBranchId};
        try{host.jQuery(host.document).on(':historyupdate'+ctx.namespace,()=>onHistory(ctx)).on(':passageend'+ctx.namespace,()=>schedule(ctx));records.set(handle,ctx);owned.add(ctx);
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
            capturing:ctx.capturing,processing:ctx.processing,inFlight:ctx.busy,initialized:ctx.initialized,waitingForEngine:ctx.waitingForEngine,sealedBatch:!!ctx.sealed,waitingForRealtime:!!ctx.waitingForRealtime,restoredFork:!!ctx.restoredFork,publicationHeldForReceipt:!!ctx.restoredFork&&!ctx.receiptVerified,forkNodeId:ctx.forkNodeId||null,parentBranchId:ctx.parentBranchId||null,startMs:ctx.startMs,replayContextPreparation:ctx.replayContextPreparation?Object.assign({},ctx.replayContextPreparation,{details:ctx.replayContextPreparation.details?Object.assign({},ctx.replayContextPreparation.details):null}):null,problem:ctx.problem?{code:ctx.problem.code,phase:ctx.problem.phase,details:Object.assign({},ctx.problem.details)}:null,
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
        if(ctx.restoredFork&&!ctx.receiptVerified)return error('RECOVERY_PENDING','Fork publication is held for an unverified restore receipt');
        // Only the original frozen queue resumes. Missing game steps are never fabricated.
        if(!ctx.capturing)queueWakeOnly(ctx);
        ctx.processing=true;ctx.problem=null;schedule(ctx);return ok({scheduled:true,pending:pending(ctx),capturing:ctx.capturing,automaticRetry:false});
    }
    function readPending(handle,nodeId,options){
        const ctx=get(handle);if(!ctx)return Promise.resolve(error(disposed?'MODULE_DISPOSED':'OPERATION_INVALID','Owned recording capability required'));
        const item=ctx.queue.slice(ctx.head).find(row=>row.descriptor.nodeId===nodeId);
        return item?timeline.readCapture(ctx.writer,item.descriptor.capture,options):Promise.resolve(error('CAPTURE_UNAVAILABLE','Node not in this pending queue; use persistent node reconstruction for verified history'));
    }
    function hasPendingWork(){return !disposed&&[...owned].some(ctx=>ctx.busy||ctx.processing&&(pending(ctx)>0||ctx.restoredFork&&ctx.receiptVerified&&!ctx.initialized));}
    return Object.freeze({start:start,forkFromRestore:forkFromRestore,activateRestoredFork:activateRestoredFork,hasPendingWork:hasPendingWork,inspect:inspect,seal:seal,cancel:cancel,retry:retry,readPending:readPending,dispose:function(){
        if(disposed)return;for(const ctx of owned){ctx.capturing=false;ctx.processing=false;detach(ctx);clearTimer(ctx);ctx.controller?.abort();ctx.queue=[];ctx.head=0;ctx.lastCapture=null;}owned.clear();disposed=true;
    }});
}
