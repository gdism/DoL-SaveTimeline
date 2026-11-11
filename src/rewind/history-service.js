// Provisional user-confirmed default. Only explicitly configured-pacing jobs consume it.
function createHistoricalPacing(){
    let delayMs=100,generation=0;
    const inspect=()=>ok({delayMs:delayMs,generation:generation,provisionalDefaultMs:100,persisted:false});
    function configure(value){try{let next=100;if(value!==null){const d=Object.getOwnPropertyDescriptors(value||{});if(Reflect.ownKeys(d).length!==1||!d.delayMs||d.delayMs.get||d.delayMs.set||!Number.isSafeInteger(d.delayMs.value)||d.delayMs.value<0||d.delayMs.value>60000)throw Error('Explicit historical delayMs 0..60000 or null reset required');next=d.delayMs.value;}if(next!==delayMs){delayMs=next;generation++;}return inspect();}catch(e){return failure('REQUEST_INVALID','historical-pacing',{reason:e.message});}}
    return Object.freeze({configure:configure,inspect:inspect});
}
// Snapshot explicit finite experiment budgets without invoking caller accessors.
function copyHistoryExtractionBudget(budget){
    const d=Object.getOwnPropertyDescriptors(budget||{}),keys=['maxFrames','maxChars','delayMs','blockedPollMs'];
    if(Reflect.ownKeys(d).some(k=>!keys.includes(k)&&k!=='useConfiguredPacing')||keys.some(k=>!d[k]||d[k].get||d[k].set||!Number.isSafeInteger(d[k].value))||d.useConfiguredPacing&&(d.useConfiguredPacing.get||d.useConfiguredPacing.set||typeof d.useConfiguredPacing.value!=='boolean'))throw Object.assign(Error('Explicit finite historical budgets required'),{code:'REQUEST_INVALID'});
    const b=Object.fromEntries(keys.map(k=>[k,d[k].value]));
    if(b.maxFrames<1||b.maxFrames>10000||b.maxChars<64||b.maxChars>64*1024*1024||b.delayMs<0||b.delayMs>60000||b.blockedPollMs<1||b.blockedPollMs>60000)throw Object.assign(Error('Historical budget outside finite experiment range'),{code:'REQUEST_INVALID'});
    if(d.useConfiguredPacing)b.useConfiguredPacing=d.useConfiguredPacing.value;return b;
}
// Explicit finite historical entry extraction. No active-state references or game writes.
function createHistoryExtractionService(host,getSession,realtimePending,providedRepository,getPolicy,getPacing){
    const schema=createTimelineSchemas(host),moments=createMomentCodec(host),snapshots=createSessionSnapshotCodec(host),bytes=createByteTools(host),jobs=new WeakMap(),owned=new Set();let disposed=false,repository=providedRepository;
    const now=()=>host.performance?.now?.()??Date.now(),repo=()=>repository||(repository=createTimelineRepository(host,createTimelineStore(host)));
    const error=(code,reason)=>failure(code,'historical-entry-extraction',{reason:reason});
    function get(handle){return !disposed&&jobs.get(handle);}
    function entryDelay(ctx){return ctx.budget.useConfiguredPacing?getPacing().delayMs:ctx.budget.delayMs;}
    function clear(ctx){if(ctx.timer!==null){host.clearTimeout(ctx.timer);ctx.timer=null;}}
    function live(ctx){const s=ctx.session.inspect();return !disposed&&!ctx.released&&ctx.processing&&s.ok&&!s.value.disposed&&s.value.ownerId===ctx.ownerId&&host.Config?.saves?.id===ctx.environment?.namespace&&(host.StartConfig?.version||null)===ctx.environment?.gameVersion&&(host.engineVersion||null)===ctx.environment?.engineVersion;}
    function schedule(ctx,delay){if(disposed||ctx.released||!ctx.processing||ctx.busy||ctx.timer!==null||ctx.complete)return;ctx.timer=host.setTimeout(()=>{ctx.timer=null;void pump(ctx);},delay);}
    function blocked(ctx){
        if(!host.Engine?.isIdle?.()){ctx.waitingFor='game';ctx.gameDeferrals++;return true;}
        const s=ctx.session.inspect();if(!s.ok||s.value.disposed){ctx.problem=error('MODULE_DISPOSED','Historical creator owner unavailable');ctx.processing=false;return true;}
        if(s.value.activeMutation){ctx.waitingFor='protected-application';ctx.mutationDeferrals++;return true;}
        if(realtimePending()){ctx.waitingFor='realtime';ctx.realtimeDeferrals++;return true;}
        ctx.waitingFor=null;return false;
    }
    function fail(ctx,r){ctx.problem=r;ctx.processing=false;clear(ctx);}
    async function initialize(ctx,signal){
        if(!ctx.envelope){
            const started=now(),r=ctx.sourceKind==='native-save'?createNativeHistorySource(host).prepare(ctx.sourceWire,ctx.budget):snapshots.inspectHistory(ctx.sourceWire);ctx.envelopeMs=now()-started;if(!r.ok)return r;
            if(r.value.frames.length>ctx.budget.maxFrames)return error('HISTORY_BUDGET_EXCEEDED','Explicit historical frame budget exceeded; input was not truncated');
            ctx.envelope=r.value;if(ctx.sourceKind==='native-save'){ctx.envelope.nativeSource.slot=ctx.nativeSlot;if(ctx.nativeBackup)ctx.envelope.nativeSource.backup=ctx.nativeBackup;}ctx.environment=r.value.environment;ctx.frozenFrames=r.value.frames.length;
        }
        if(!ctx.sourceSha256){const started=now(),input=bytes.bytes(ctx.sourceWire);ctx.inputEncodeMs=now()-started;ctx.sourceSha256=await bytes.sha256(input);}
        if(!ctx.cap.leaseSha256)ctx.cap.leaseSha256=await schema.hash(ctx.secret);
        const source=Object.assign({sourceInstanceId:ctx.sourceInstanceId,generation:1,revision:0},ctx.environment,{identity:'observed-source-unbound'}),createdAt=ctx.createdAt;
        const request={profile:{schemaVersion:ctx.sourceKind==='native-save'?(ctx.nativeBackup?4:3):2,profileId:ctx.profileId,identity:'observed-source-unbound',createdAt:createdAt,source:source,
            historyOrigin:{kind:ctx.sourceKind==='native-save'?'native-save-history-entries':'session-history-entries',snapshotSha256:ctx.sourceSha256,frameCount:ctx.frozenFrames,activeIndex:ctx.envelope.index,expiredTitleCount:ctx.envelope.expiredTitleCount,activeOverlay:'not-imported',nativeReplayContext:ctx.retainedWindow?'retained-window-v1':'unavailable',...(ctx.sourceKind==='native-save'?{nativeSource:ctx.envelope.nativeSource}:{} )}},
            branch:{schemaVersion:1,branchId:ctx.branchId,profileId:ctx.profileId,parentBranchId:null,forkNodeId:null,writerId:ctx.writerId,status:'open',revision:0,headRevision:0,headNodeId:null,headSeq:0,headResultSha256:null,pendingNodeId:null,createdAt:createdAt},
            writer:{schemaVersion:1,writerId:ctx.writerId,profileId:ctx.profileId,branchId:ctx.branchId,ownerId:ctx.ownerId,leaseSha256:ctx.cap.leaseSha256,source:schema.clone(source),epoch:1,status:'active',revision:1,createdAt:createdAt}};
        ctx.source=source;const r=await repo().initialize(request,ctx.cap,{signal:signal,live:()=>live(ctx)});if(r.ok)ctx.initialized=true;else ctx.initializationCommitted=!!r.details?.committed;return r;
    }
    function extract(ctx){
        const started=now();let wire=ctx.envelope.frames[ctx.verified];if(ctx.sourceKind==='native-save'){const encoded=createNativeHistorySource(host).frame(wire,ctx.envelope.random);if(!encoded.ok)return encoded;wire=encoded.value.wire;}const r=moments.decode(wire);ctx.extractionMs.last=now()-started;ctx.extractionMs.max=Math.max(ctx.extractionMs.max,ctx.extractionMs.last);ctx.extractionMs.total+=ctx.extractionMs.last;
        if(!r.ok)return r;const v=r.value,random=ctx.envelope.random;
        if(v.random.enabled!==random.enabled||v.random.seed!==random.seed||ctx.verified===ctx.envelope.index&&(v.moment.title!==ctx.envelope.activePassage||random.enabled&&random.pull<v.random.pull))return error('HISTORY_SOURCE_MISMATCH','Historical entry differs from its declared native source');
        const anchor=decideTimelineAnchor(getPolicy?.(),ctx.anchorState,ctx.verified,ctx.verified===0,false);
        const seq=ctx.verified+1,momentId=host.crypto.randomUUID(),nodeId=host.crypto.randomUUID();ctx.current={request:{nodeId:nodeId,profileId:ctx.profileId,branchId:ctx.branchId,writerId:ctx.writerId,parentNodeId:ctx.lastVerified?.nodeId||null,seq:seq,capturedAt:new Date().toISOString(),source:ctx.source,
            capture:{momentId:momentId,parentMomentId:ctx.lastVerified?.momentId||null,ordinal:seq-1,origin:'historical-entry'},forceAnchor:anchor.force,momentWire:wire,baseWire:ctx.lastWire},prepared:null,state:'extracted',startedAt:now()};
        if(ctx.retainedWindow){
            ctx.current.request.nativeHistory=Object.assign({},ctx.nativeSettings,{qc:ctx.envelope.qc});
            if(seq===1)ctx.current.request.replayContextWire=createDataTools(host.JSON).stringify({format:'ab2-native-replay-context-v1',environment:ctx.environment,native:{prefixFrames:[],futureFrames:[],expired:ctx.envelope.expired,qc:ctx.envelope.qc,maxStates:ctx.nativeSettings.maxStates,maxExpired:ctx.nativeSettings.maxExpired,rootTitle:v.moment.title,rootRandom:v.random}});
        }
        ctx.anchorState=anchor.state;ctx.extracted++;return ok(null);
    }
    async function pump(ctx){
        if(disposed||ctx.released||ctx.busy||!ctx.processing||ctx.complete)return;if(blocked(ctx)){schedule(ctx,ctx.budget.blockedPollMs);return;}
        ctx.busy=true;ctx.unitsStarted++;ctx.controller=new host.AbortController();const signal=ctx.controller.signal,start=now();
        try{
            if(!ctx.initialized){const r=await initialize(ctx,signal);if(!r.ok)fail(ctx,r);return;}
            if(!live(ctx)){fail(ctx,error('ENVIRONMENT_MISMATCH','Historical extraction environment/owner changed'));return;}
            if(!ctx.current){const r=extract(ctx);if(!r.ok){fail(ctx,r);return;}}
            const c=ctx.current;
            if(!c.prepared){const r=await repo().prepare(c.request,ctx.cap,{signal:signal,live:()=>live(ctx)});if(!r.ok){fail(ctx,r);return;}c.prepared=r.value;}
            c.state='pending';const r=await repo().commit(c.prepared,ctx.cap,{signal:signal,live:()=>live(ctx)});
            if(!r.ok){c.state=r.details?.committed?'committed-unverified':'extracted';fail(ctx,r);return;}
            ctx.verified++;ctx.lastWire=c.request.momentWire;ctx.lastVerified={nodeId:r.value.nodeId,seq:c.request.seq,momentId:c.request.capture.momentId,resultSha256:r.value.resultSha256};ctx.current=null;
            ctx.commitMs.last=now()-c.startedAt;ctx.commitMs.max=Math.max(ctx.commitMs.max,ctx.commitMs.last);ctx.commitMs.total+=ctx.commitMs.last;ctx.complete=ctx.verified===ctx.frozenFrames;
            if(ctx.complete)ctx.processing=false;
        }catch(e){fail(ctx,error(e.name==='QuotaExceededError'?'QUOTA_EXCEEDED':e.code||'HISTORY_EXTRACTION_FAILED',e.message));}
        finally{ctx.unitMs.last=now()-start;ctx.unitMs.max=Math.max(ctx.unitMs.max,ctx.unitMs.last);ctx.unitMs.total+=ctx.unitMs.last;ctx.busy=false;ctx.controller=null;if(disposed||ctx.released){ctx.sourceWire=null;ctx.envelope=null;ctx.current=null;ctx.lastWire=null;ctx.secret=null;}else schedule(ctx,entryDelay(ctx));}
    }
    function startWindow(sourceWire,budget){return start(sourceWire,budget,true);}
    function startNativeSave(sourceWire,budget,nativeSlot,nativeBackup){return start(sourceWire,budget,true,'native-save',nativeSlot,nativeBackup);}
    function start(sourceWire,budget,retainedWindow,sourceKind,nativeSlot,nativeBackup){
        if(disposed)return error('MODULE_DISPOSED','History extraction disposed');
        try{
            const nativeSettings=retainedWindow?schema.nativeHistory({maxStates:host.Config?.history?.maxStates,maxExpired:host.Config?.history?.maxExpired===Infinity?null:host.Config?.history?.maxExpired,qc:1}):null;
            budget=copyHistoryExtractionBudget(budget);if(budget.useConfiguredPacing&&typeof getPacing!=='function')return error('ENGINE_UNSUPPORTED','Configured historical pacing unavailable');
            if(typeof sourceWire!=='string'||sourceWire.length>budget.maxChars)return error('HISTORY_BUDGET_EXCEEDED','Immutable input exceeds explicit character budget');
            if(!host.setTimeout||!host.clearTimeout||!host.AbortController)return error('ENGINE_UNSUPPORTED','Cancellable task scheduling unavailable');
            if(owned.size>=4)return error('OPERATION_BUSY','Release an owned finite historical task before starting another');
            const acquired=getSession();if(!acquired.ok)return acquired;const s=acquired.value.inspect();if(!s.ok||s.value.disposed)return error('MODULE_DISPOSED','Historical creator owner unavailable');
            const handle=Object.freeze({historyCapabilityId:host.crypto.randomUUID()}),ctx={nativeBackup:nativeBackup?schema.clone(nativeBackup):null,nativeSlot:nativeSlot?schema.clone(nativeSlot):null,sourceKind:sourceKind||'session',retainedWindow:!!retainedWindow,nativeSettings:nativeSettings,handle:handle,session:acquired.value,ownerId:s.value.ownerId,sourceWire:sourceWire,budget:Object.assign({},budget),profileId:host.crypto.randomUUID(),branchId:host.crypto.randomUUID(),writerId:host.crypto.randomUUID(),sourceInstanceId:host.crypto.randomUUID(),secret:host.crypto.randomUUID()+':'+host.crypto.randomUUID(),createdAt:new Date().toISOString(),environment:null,envelope:null,sourceSha256:null,cap:null,
                timer:null,busy:false,controller:null,processing:true,released:false,complete:false,initialized:false,initializationCommitted:false,problem:null,current:null,lastWire:null,lastVerified:null,frozenFrames:null,extracted:0,verified:0,waitingFor:null,gameDeferrals:0,mutationDeferrals:0,realtimeDeferrals:0,unitsStarted:0,envelopeMs:null,extractionMs:{last:0,max:0,total:0},unitMs:{last:0,max:0,total:0},commitMs:{last:0,max:0,total:0}};
            ctx.cap={writerId:ctx.writerId,ownerId:ctx.ownerId,leaseSha256:null};jobs.set(handle,ctx);owned.add(ctx);schedule(ctx,entryDelay(ctx));
            return ok({history:handle,profileId:ctx.profileId,branchId:ctx.branchId,writerId:ctx.writerId,inputFrozen:true,entryFramesValidated:false,defaultStartup:false});
        }catch(e){return error(e.code||'REQUEST_INVALID',e.message);}
    }
    function inspect(handle){const c=get(handle);if(!c)return error(disposed?'MODULE_DISPOSED':'OPERATION_INVALID','Owned historical extraction capability required');return ok({profileId:c.profileId,branchId:c.branchId,writerId:c.writerId,sourceSha256:c.sourceSha256,inputFormat:c.sourceKind==='native-save'?'dol-native-save-v1':'ab2-native-session-v1',nativeSource:c.envelope?.nativeSource?schema.clone(c.envelope.nativeSource):null,identity:'observed-source-unbound',defaultStartup:false,complete:c.complete,processing:c.processing,inFlight:c.busy,inFlightDurableOutcomeUnconfirmed:c.busy,initialized:c.initialized,initializationCommitted:c.initialized||c.initializationCommitted,
        frozenFrames:c.frozenFrames,extracted:c.extracted,verified:c.verified,remainingFrames:c.frozenFrames===null?null:c.frozenFrames-c.verified,current:c.current?{nodeId:c.current.request.nodeId,seq:c.current.request.seq,state:c.current.state}:null,lastVerified:c.lastVerified?Object.assign({},c.lastVerified):null,problem:c.problem?{code:c.problem.code,phase:c.problem.phase,details:Object.assign({},c.problem.details)}:null,
        waitingFor:c.waitingFor,unitsStarted:c.unitsStarted,deferrals:{game:c.gameDeferrals,protectedApplication:c.mutationDeferrals,realtime:c.realtimeDeferrals},inputLogicalBytes:c.sourceWire.length*2,envelopeMs:c.envelopeMs,inputEncodeMs:c.inputEncodeMs??null,extractionMs:Object.assign({},c.extractionMs),unitMs:Object.assign({},c.unitMs),commitMs:Object.assign({},c.commitMs),budget:Object.assign({},c.budget),effectiveDelayMs:entryDelay(c),configuredPacing:!!c.budget.useConfiguredPacing,nativeReplayContext:c.retainedWindow?'retained-window-v1':'unavailable',activeOverlayImported:false,wholeSessionValidated:false});}
    function cancel(handle){const c=get(handle);if(!c)return error(disposed?'MODULE_DISPOSED':'OPERATION_INVALID','Owned historical extraction capability required');c.processing=false;clear(c);c.controller?.abort();return ok({cancelRequested:true,inFlight:c.busy,frozenInputRetained:true,storedDataDeleted:false});}
    function retry(handle){const c=get(handle);if(!c)return error(disposed?'MODULE_DISPOSED':'OPERATION_INVALID','Owned historical extraction capability required');if(c.busy)return error('OPERATION_BUSY','Previous historical attempt remains in flight');if(c.complete)return ok({complete:true,scheduled:false});c.processing=true;c.problem=null;schedule(c,entryDelay(c));return ok({scheduled:true,sameFrozenInput:true,automaticRetry:false});}
    function readInput(handle){const c=get(handle);return c?ok({wire:c.sourceWire,sourceSha256:c.sourceSha256,storage:'frozen-memory',format:c.sourceKind==='native-save'?'dol-native-save-v1':'ab2-native-session-v1',wholeSessionValidated:false}):error(disposed?'MODULE_DISPOSED':'OPERATION_INVALID','Owned historical extraction capability required');}
    function release(handle){const c=get(handle);if(!c)return error(disposed?'MODULE_DISPOSED':'OPERATION_INVALID','Owned historical extraction capability required');if(c.busy)return error('OPERATION_BUSY','Cancel and observe the historical attempt before releasing it');clear(c);c.processing=false;c.released=true;c.sourceWire=null;c.envelope=null;c.current=null;c.lastWire=null;c.secret=null;jobs.delete(handle);owned.delete(c);return ok({released:true,storedDataDeleted:false});}
    return Object.freeze({refreshPacing:function(){let affected=0;for(const c of owned)if(c.budget.useConfiguredPacing&&c.processing&&!c.busy&&!c.complete){clear(c);schedule(c,entryDelay(c));affected++;}return ok({rescheduled:affected});},start:start,startWindow:startWindow,startNativeSave:startNativeSave,inspect:inspect,cancel:cancel,retry:retry,readInput:readInput,release:release,dispose:function(){if(disposed)return;for(const c of owned){cancel(c.handle);c.released=true;c.sourceWire=null;c.envelope=null;c.lastWire=null;}owned.clear();disposed=true;}});
}
