// Exact observed source location/revision; never a character identity or writer capability.
function copyHistoricalSourceSelection(host,input){
    const schema=createTimelineSchemas(host),v=schema.clone(input),sha=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x),bad=()=>{throw Object.assign(Error('Exact historical slot or normal-backup selection required'),{code:'REQUEST_INVALID'});};
    const fields=(x,keys)=>x&&Object.keys(x).length===keys.length&&Object.keys(x).every(k=>keys.includes(k));
    if(v?.kind==='slot'&&fields(v,['kind','slotRef','revision'])&&sha(v.revision)){
        const r=v.slotRef;if(!fields(r,['backend','kind','id'])||!['idb','legacy'].includes(r.backend)||typeof r.id!=='string')bad();
        const legacyAuto=r.backend==='legacy'&&r.kind==='auto'&&r.id==='auto',n=Number(r.id);
        if(!legacyAuto&&(!Number.isSafeInteger(n)||n<0||n>=10000||String(n)!==r.id||r.kind!==(r.backend==='idb'&&n===0?'auto':'manual')))bad();
        return {kind:'slot',slotRef:{backend:r.backend,kind:r.kind,id:r.id},revision:v.revision};
    }
    if(v?.kind==='implicit'&&fields(v,['kind','selection'])){
        const b=v.selection;if(!fields(b,['backupId','recordSha256','payloadSha256','revision'])||!sha(b.recordSha256)||!sha(b.payloadSha256)||!Number.isSafeInteger(b.revision)||b.revision<1)bad();schema.id(b.backupId);
        return {kind:'implicit',selection:{backupId:b.backupId,recordSha256:b.recordSha256,payloadSha256:b.payloadSha256,revision:b.revision}};
    }bad();
}
function copyReconstructionBudget(value){return createHistoricalParameters({JSON}).reconstruction(value);}
// Confirmed defaults; fresh owned objects keep caller configuration independent.
function defaultTimelinePolicy(){return {everySteps:8,reconstructionBudget:{maxReads:2000,maxPayloadBytes:64*1024*1024,maxMs:60000}};}
// Explicit null disables read limits without changing the anchor interval.
function copyTimelinePolicy(value){
    if(value===null)return null;
    const d=Object.getOwnPropertyDescriptors(value||{}),keys=['everySteps','reconstructionBudget'];
    if(Reflect.ownKeys(d).length!==2||keys.some(k=>!d[k]||d[k].get||d[k].set)||!Number.isSafeInteger(d.everySteps.value)||d.everySteps.value<1||d.everySteps.value>10000)throw Object.assign(Error('Explicit anchor interval and a budget or null required'),{code:'REQUEST_INVALID'});
    const budget=d.reconstructionBudget.value===null?null:copyReconstructionBudget(d.reconstructionBudget.value);
    if(budget&&budget.maxReads<2*d.everySteps.value+1)throw Object.assign(Error('Read budget cannot cover one full anchor interval on an unbranched path'),{code:'REQUEST_INVALID'});
    return {everySteps:d.everySteps.value,reconstructionBudget:budget};
}
function decideTimelineAnchor(policy,state,ordinal,root,explicit){
    const active=policy?.value,force=root||explicit||!!active&&(!state||state.generation!==policy.generation||ordinal-state.ordinal>=active.everySteps);
    return {force:force,state:force?{ordinal:ordinal,generation:policy?.generation??0}:state};
}
// User-confirmed live-module cache defaults; temporary offline readers remain opt-in.
function defaultVerifiedTimelineCacheLimits(){return {maxEntries:1000,maxEncodedBytes:134217728};}
function resolveVerifiedTimelineCacheLimits(input){if(input===null)return null;const d=Object.getOwnPropertyDescriptors(input===undefined?{}:input),v=defaultVerifiedTimelineCacheLimits();if(Reflect.ownKeys(d).some(k=>!['maxEntries','maxEncodedBytes'].includes(k)||d[k].get||d[k].set))throw Object.assign(Error('Known plain cache limit overrides required'),{code:'REQUEST_INVALID'});for(const k of Object.keys(v))if(Object.hasOwn(d,k))v[k]=d[k].value;if(!Number.isSafeInteger(v.maxEntries)||v.maxEntries<1||v.maxEntries>10000||!Number.isSafeInteger(v.maxEncodedBytes)||v.maxEncodedBytes<1||v.maxEncodedBytes>1073741824)throw Object.assign(Error('Finite verified-cache limits required'),{code:'REQUEST_INVALID'});return v;}
// Contains only independently reconstructed, published strings and their immutable closure proof.
function createVerifiedTimelineCache(host){
    const raw=createDataTools(host.JSON),bytes=createByteTools(host),entries=new Map();let limits=null,size=0,hits=0,misses=0,released=0,oversized=0,generation=0;
    function remove(id){const entry=entries.get(id);if(!entry)return;size-=entry.size;entries.delete(id);released++;}
    function trim(){while(limits&&(entries.size>limits.maxEntries||size>limits.maxEncodedBytes))remove(entries.keys().next().value);}
    function inspect(){return {generation:generation,enabled:!!limits,limits:limits?Object.assign({},limits):null,entries:entries.size,encodedBytes:size,hits:hits,misses:misses,released:released,oversized:oversized,persistentDataDeleted:false,pendingInputsAffected:false};}
    function configure(value){
        if(value===null){generation++;for(const id of entries.keys())remove(id);limits=null;return inspect();}
        const d=Object.getOwnPropertyDescriptors(value||{}),keys=['maxEntries','maxEncodedBytes'];
        if(Reflect.ownKeys(d).length!==2||keys.some(k=>!d[k]||d[k].get||d[k].set||!Number.isSafeInteger(d[k].value))||d.maxEntries.value<1||d.maxEntries.value>10000||d.maxEncodedBytes.value<1||d.maxEncodedBytes.value>1073741824)throw Object.assign(Error('Explicit finite verified-cache count and encoded-byte limits required'),{code:'REQUEST_INVALID'});
        generation++;limits=Object.fromEntries(keys.map(k=>[k,d[k].value]));trim();return inspect();
    }
    function publish(values,expectedGeneration,check){
        if(!limits||generation!==expectedGeneration)return false;
        const candidate=new Map(entries),bound={...limits};let nextSize=size,nextReleased=0,nextOversized=0;
        function drop(id){const old=candidate.get(id);if(old){nextSize-=old.size;candidate.delete(id);nextReleased++;}}
        for(const value of values){const count=bytes.bytes(raw.stringify(value)).length;drop(value.nodeId);if(count>bound.maxEncodedBytes){nextOversized++;continue;}candidate.set(value.nodeId,{value:value,size:count});nextSize+=count;while(candidate.size>bound.maxEntries||nextSize>bound.maxEncodedBytes)drop(candidate.keys().next().value);}
        check?.();if(generation!==expectedGeneration)return false;
        entries.clear();for(const [id,entry] of candidate)entries.set(id,entry);size=nextSize;released+=nextReleased;oversized+=nextOversized;return true;
    }
    return {publish:publish,values:()=>[...entries.values()].map(e=>e.value),configure:configure,inspect:inspect,clear:()=>{generation++;for(const id of entries.keys())remove(id);return inspect();},enabled:()=>!!limits,remove:remove,
        get:function(id){if(!limits)return null;const entry=entries.get(id);if(!entry){misses++;return null;}entries.delete(id);entries.set(id,entry);return entry.value;},
        hit:()=>hits++,put:function(value){if(!limits)return;const count=bytes.bytes(raw.stringify(value)).length;remove(value.nodeId);if(count>limits.maxEncodedBytes){oversized++;return;}entries.set(value.nodeId,{value:value,size:count});size+=count;trim();}};
}
// Stage immutable data, verify its captured result, then publish the durable head.
function createTimelineRepository(host,store){
    const schema=createTimelineSchemas(host),bytes=createByteTools(host),moments=createMomentCodec(host),deltas=createMomentDeltaCodec(host),replay=createReplayContextCodec(host),maxChars=32*1024*1024,verifiedCache=createVerifiedTimelineCache(host),catalogCursors=new WeakMap();
    const withoutHash=value=>Object.fromEntries(Object.entries(value).filter(([key])=>key!=='recordSha256'));
    function cancelled(options){if(options?.signal?.aborted)schema.issue('Timeline operation cancelled','CANCELLED');if(options?.live&&!options.live())schema.issue('Timeline writer no longer active','OPERATION_INVALID');}
    function fail(error,phase,nodeId,committed,published){return failure(error.name==='QuotaExceededError'?'QUOTA_EXCEEDED':typeof error.code==='string'?error.code:'TIMELINE_STORAGE_FAILED',phase,{nodeId:nodeId||null,committed:!!committed,publicationCommitted:!!published,verified:false,reason:error.message});}
    function capCheck(context,cap){
        if(context.branch.writerId!==cap.writerId||context.writer.writerId!==cap.writerId||context.writer.ownerId!==cap.ownerId||context.writer.leaseSha256!==cap.leaseSha256||context.branch.status!=='open'||context.writer.status!=='active')schema.issue('Timeline writer capability is not current','WRITE_CONFLICT');
    }
    async function context(input,current){
        if(!input?.profile||!input.branch||!input.writer)schema.issue('Timeline source metadata incomplete','RECOVERY_PENDING');
        const profile=await schema.check('profile',input.profile),branch=await schema.check('branch',input.branch),writer=await schema.check('writer',input.writer);schema.context(profile,branch,writer,!!current);return {profile:profile,branch:branch,writer:writer};
    }
    async function bundle(input,body,requireVerified){
        if(!input?.node||!input.job)schema.issue('Timeline node/header receipt missing','NODE_UNAVAILABLE');
        const ctx=await context(input,false),node=await schema.check('node',input.node),job=await schema.check('job',input.job);schema.bindNode(node,job,ctx.profile,ctx.branch,ctx.writer);
        if(requireVerified&&job.phase!=='verified')schema.issue('Timeline node committed but not published','NODE_NOT_VERIFIED');
        const result=Object.assign(ctx,{node:node,job:job});
        if(body){
            const payload=input.payload;if(!payload||Object.keys(payload).length!==4||payload.nodeId!==node.nodeId||payload.payloadSha256!==node.payloadSha256||payload.payloadBytes!==node.payloadBytes||typeof payload.wire!=='string'||payload.wire.length>maxChars)schema.issue('Timeline payload record missing or malformed','HASH_MISMATCH');
            const encoded=bytes.bytes(payload.wire);if(encoded.length!==node.payloadBytes||await bytes.sha256(encoded)!==node.payloadSha256)schema.issue('Timeline payload checksum mismatch','HASH_MISMATCH');result.payload=payload;
        }
        return result;
    }
    async function readSource(ids,options){return context(await store.readSource(ids,options?.signal),true);}
    async function load(nodeId,body,requireVerified,options){schema.id(nodeId);return bundle(await store.readNode(nodeId,body,options?.signal),body,requireVerified);}
    function replayRoot(node){return node.parentNodeId===null||node.seq===1&&node.kind==='anchor'&&node.capture.origin==='native-navigation-anchor';}
    async function verifyReplayContext(record,root,rootWire){
        if(!record)schema.issue('Root replay context was not captured for this timeline','REPLAY_CONTEXT_UNAVAILABLE');
        const fields=['schemaVersion','rootNodeId','profileId','branchId','writerId','source','rootResultSha256','rootRecordSha256','format','payloadBytes','payloadSha256','capturedAt','wire','recordSha256'];
        if(Object.keys(record).length!==fields.length||Object.keys(record).some(k=>!fields.includes(k))||record.schemaVersion!==1||record.format!==replay.format||!replayRoot(root)||record.rootNodeId!==root.nodeId||record.profileId!==root.profileId||record.branchId!==root.branchId||record.writerId!==root.writerId||record.rootResultSha256!==root.resultSha256||record.rootRecordSha256!==root.recordSha256||record.capturedAt!==root.capturedAt)schema.issue('Replay context belongs to another root','REPLAY_ROOT_MISMATCH');
        schema.source(record.source);if(Object.keys(root.source).some(key=>record.source[key]!==root.source[key]))schema.issue('Replay context source differs from root','REPLAY_ROOT_MISMATCH');
        if(typeof record.wire!=='string'||record.wire.length>64*1024*1024||!Number.isSafeInteger(record.payloadBytes)||record.payloadBytes<1)schema.issue('Replay context body malformed','HASH_MISMATCH');
        const {wire,recordSha256,...metadata}=record,payload=bytes.bytes(wire);
        if(await schema.hash(metadata)!==recordSha256||payload.length!==record.payloadBytes||await bytes.sha256(payload)!==record.payloadSha256||await schema.hash(rootWire)!==record.rootResultSha256)schema.issue('Replay context or root checksum differs','HASH_MISMATCH');
        const decoded=replay.decode(wire,rootWire);if(!decoded.ok)schema.issue(decoded.details?.reason||decoded.code,decoded.code);
        if(root.schemaVersion===2&&(root.title!==decoded.value.rootTitle||root.nativeHistory.maxStates!==decoded.value.maxStates||root.nativeHistory.maxExpired!==(decoded.value.maxExpired===Infinity?null:decoded.value.maxExpired)||root.nativeHistory.qc!==decoded.value.qc))schema.issue('Replay root native history settings differ','REPLAY_ROOT_MISMATCH');
        if(['namespace','gameVersion','engineVersion'].some(k=>decoded.value.environment[k]!==root.source[k]))schema.issue('Replay environment differs from root','ENVIRONMENT_MISMATCH');return decoded.value;
    }
    async function initialize(request,capability,options){
        let committed=false;
        try{
            const frozen=schema.clone(request),cap=schema.clone(capability);cancelled(options);
            const profile=await schema.seal(frozen.profile),branch=await schema.seal(frozen.branch),writer=await schema.seal(frozen.writer),records=await context({profile:profile,branch:branch,writer:writer},true);capCheck(records,cap);
            if(branch.parentBranchId!==null||branch.forkNodeId!==null||branch.headNodeId!==null||branch.headSeq!==0||branch.pendingNodeId!==null||branch.revision!==0||writer.epoch!==1||writer.revision!==1||profile.createdAt!==branch.createdAt||profile.createdAt!==writer.createdAt||new Set([profile.profileId,branch.branchId,writer.writerId]).size!==3)schema.issue('New sources must begin as independent unbound roots');
            cancelled(options);const staged=await store.initialize(records,cap,options?.signal,options?.live);committed=true;
            const verified=await readSource({profileId:profile.profileId,branchId:branch.branchId,writerId:writer.writerId},options);if(verified.profile.recordSha256!==profile.recordSha256||verified.branch.recordSha256!==branch.recordSha256||verified.writer.recordSha256!==writer.recordSha256)schema.issue('Timeline initialization readback changed','WRITE_CONFLICT');
            return ok({context:verified,committed:true,verified:true,existing:staged.existing});
        }catch(error){return fail(error,'initialize-timeline-source',null,committed,false);}
    }
    async function initializeFork(request,capability,options){
        let committed=false;
        try{
            const {baseWire,...input}=request,frozen=schema.clone(input),cap=schema.clone(capability);cancelled(options);
            if(typeof baseWire!=='string'||baseWire.length>maxChars)schema.issue('Frozen restored parent wire required','REQUEST_INVALID');
            const parent=await load(frozen.parentNodeId,true,true,options),proof=await reconstruct(frozen.parentNodeId,{signal:options?.signal,live:options?.live,traceLimit:0});
            if(!proof.ok)schema.issue(proof.details?.reason||proof.code,proof.code);
            if(parent.node.recordSha256!==frozen.parentRecordSha256||parent.node.resultSha256!==frozen.parentResultSha256||proof.value.wire!==baseWire||await schema.hash(baseWire)!==parent.node.resultSha256)schema.issue('Fork target differs from the verified restored parent','DEPENDENCY_INVALID');
            const profile=parent.profile,branch=await schema.seal(frozen.branch),writer=await schema.seal(frozen.writer),value=await context({profile:profile,branch:branch,writer:writer},true);capCheck(value,cap);
            if(branch.parentBranchId!==parent.node.branchId||branch.forkNodeId!==parent.node.nodeId||branch.headNodeId!==parent.node.nodeId||branch.headSeq!==0||branch.headRevision!==0||branch.revision!==0||branch.headResultSha256!==parent.node.resultSha256||branch.pendingNodeId!==null||writer.epoch!==1||writer.revision!==1||branch.createdAt!==writer.createdAt||new Set([branch.branchId,writer.writerId,parent.node.branchId,parent.node.nodeId,profile.profileId]).size!==5)schema.issue('Invalid fresh fork head or creator grant','REQUEST_INVALID');
            if(['namespace','gameVersion','engineVersion'].some(k=>writer.source[k]!==parent.node.source[k]))schema.issue('Fork crosses an unsupported environment','ENVIRONMENT_MISMATCH');
            cancelled(options);const staged=await store.initializeFork(value,{node:parent.node,job:parent.job,payload:parent.payload},cap,options?.signal,options?.live);committed=true;
            const verified=await readSource({profileId:profile.profileId,branchId:branch.branchId,writerId:writer.writerId},options);
            if(verified.profile.recordSha256!==profile.recordSha256||verified.branch.recordSha256!==branch.recordSha256||verified.writer.recordSha256!==writer.recordSha256)schema.issue('Fork initialization readback changed','WRITE_CONFLICT');
            return ok({context:verified,committed:true,verified:true,existing:staged.existing,parentDependencyVerifiedAtInitialization:true});
        }catch(e){return fail(e,'initialize-timeline-fork',request?.parentNodeId,committed,false);}
    }
    function freezeRequest(request){
        const names=['nodeId','profileId','branchId','writerId','parentNodeId','seq','capturedAt','source','capture','forceAnchor','momentWire','baseWire'],descriptors=Object.getOwnPropertyDescriptors(request||{});
        if(names.some(key=>!Object.hasOwn(descriptors,key))||Object.keys(descriptors).some(key=>!names.includes(key)&&!['replayContextWire','nativeHistory'].includes(key))||Object.values(descriptors).some(d=>d.get||d.set))schema.issue('Explicit frozen timeline capture required','REQUEST_INVALID');
        const {momentWire,baseWire,replayContextWire=null,...metadata}=request,copy=schema.clone(metadata);
        if(typeof momentWire!=='string'||momentWire.length>maxChars||!(baseWire===null||typeof baseWire==='string'&&baseWire.length<=maxChars)||typeof copy.forceAnchor!=='boolean')schema.issue('Frozen complete moment strings required','REQUEST_INVALID');
        if(replayContextWire!==null&&(typeof replayContextWire!=='string'||replayContextWire.length>64*1024*1024))schema.issue('Frozen replay context must be an independent string','REQUEST_INVALID');
        return Object.assign(copy,{momentWire:momentWire,baseWire:baseWire,replayContextWire:replayContextWire});
    }
    async function prepare(request,capability,options){
        try{
            const frozen=freezeRequest(request),cap=schema.clone(capability);cancelled(options);
            const decoded=moments.decode(frozen.momentWire);if(!decoded.ok)schema.issue(decoded.details?.reason||decoded.code,decoded.code);
            const ctx=await readSource(frozen,options);capCheck(ctx,cap);if(!schema.sameSource(frozen.source,ctx.writer.source))schema.issue('Capture belongs to another source epoch','SOURCE_CHANGED');
            const kind=frozen.parentNodeId===null||frozen.forceAnchor?'anchor':'delta',parent=frozen.parentNodeId===null?null:await load(frozen.parentNodeId,kind==='delta',true,options);
            if(parent){if(typeof frozen.baseWire!=='string'||await schema.hash(frozen.baseWire)!==parent.node.resultSha256)schema.issue('Frozen parent result does not match its durable identity','DEPENDENCY_INVALID');}
            else if(frozen.baseWire!==null)schema.issue('Root anchor cannot have a hidden base','DEPENDENCY_INVALID');
            let wire=frozen.momentWire;
            if(kind==='delta'){const encoded=deltas.create(frozen.baseWire,frozen.momentWire);if(!encoded.ok)schema.issue(encoded.details?.reason||encoded.code,encoded.code);wire=encoded.value.wire;}
            const encoded=bytes.bytes(wire),payloadSha256=await bytes.sha256(encoded),resultSha256=await schema.hash(frozen.momentWire);
            if(frozen.nativeHistory)schema.nativeHistory(frozen.nativeHistory);
            const node=await schema.seal({schemaVersion:frozen.nativeHistory?2:1,...(frozen.nativeHistory?{title:decoded.value.moment.title,nativeHistory:frozen.nativeHistory}:{}),nodeId:frozen.nodeId,profileId:frozen.profileId,branchId:frozen.branchId,writerId:frozen.writerId,parentNodeId:frozen.parentNodeId,seq:frozen.seq,kind:kind,
                anchorNodeId:kind==='anchor'?frozen.nodeId:parent.node.anchorNodeId,depth:kind==='anchor'?0:parent.node.depth+1,baseResultSha256:parent?parent.node.resultSha256:null,resultSha256:resultSha256,
                payloadFormat:kind==='anchor'?'ab2-typed-moment-v1':deltas.format,payloadSha256:payloadSha256,payloadBytes:encoded.length,capturedAt:frozen.capturedAt,source:frozen.source,capture:frozen.capture});
            await schema.check('node',node);if(parent)schema.parent(node,parent.node,ctx.branch);
            const payload={nodeId:node.nodeId,wire:wire,payloadSha256:payloadSha256,payloadBytes:encoded.length},job=await schema.seal({schemaVersion:1,nodeId:node.nodeId,nodeRecordSha256:node.recordSha256,payloadSha256:payloadSha256,resultSha256:resultSha256,phase:'committed-unverified',revision:1,createdAt:node.capturedAt,verifiedAt:null});
            let replayContext=null;
            if(frozen.replayContextWire!==null){
                if(!replayRoot(node))schema.issue('Replay root context cannot be attached to a non-root','REPLAY_ROOT_MISMATCH');
                const contextBytes=bytes.bytes(frozen.replayContextWire),metadata={schemaVersion:1,rootNodeId:node.nodeId,profileId:node.profileId,branchId:node.branchId,writerId:node.writerId,source:schema.clone(node.source),rootResultSha256:node.resultSha256,rootRecordSha256:node.recordSha256,format:replay.format,payloadBytes:contextBytes.length,payloadSha256:await bytes.sha256(contextBytes),capturedAt:node.capturedAt};
                replayContext=Object.assign(metadata,{wire:frozen.replayContextWire,recordSha256:await schema.hash(metadata)});await verifyReplayContext(replayContext,node,frozen.momentWire);
            }
            await schema.check('job',job);cancelled(options);return ok({node:node,payload:payload,job:job,parent:parent?{node:parent.node,job:parent.job,...(parent.payload?{payload:parent.payload}:{})}:null,baseWire:frozen.baseWire,resultWire:frozen.momentWire,replayContext:replayContext});
        }catch(error){return fail(error,'prepare-timeline-node',request?.nodeId,false,false);}
    }
    async function verifyCaptured(value,prepared){
        if(value.node.recordSha256!==prepared.node.recordSha256||value.payload.wire!==prepared.payload.wire)schema.issue('Stored timeline capture differs from the frozen request','WRITE_CONFLICT');
        let wire=value.payload.wire;
        if(value.node.kind==='delta'){
            if(await schema.hash(prepared.baseWire)!==value.node.baseResultSha256)schema.issue('Captured base checksum changed','DEPENDENCY_INVALID');
            const result=deltas.apply(prepared.baseWire,wire);if(!result.ok)schema.issue(result.details?.reason||result.code,result.code);wire=result.value.wire;
        }
        const decoded=moments.decode(wire);if(!decoded.ok)schema.issue(decoded.details?.reason||decoded.code,decoded.code);
        if(value.node.schemaVersion===2&&decoded.value.moment.title!==value.node.title)schema.issue('Captured passage title differs from node metadata','HASH_MISMATCH');
        if(wire!==prepared.resultWire||await schema.hash(wire)!==value.node.resultSha256)schema.issue('Stored timeline delta did not reconstruct its exact captured result','HASH_MISMATCH');
    }
    function receipt(value,existing){return {nodeId:value.node.nodeId,profileId:value.node.profileId,branchId:value.node.branchId,writerId:value.node.writerId,seq:value.node.seq,kind:value.node.kind,
        anchorNodeId:value.node.anchorNodeId,depth:value.node.depth,resultSha256:value.node.resultSha256,payloadSha256:value.node.payloadSha256,payloadBytes:value.node.payloadBytes,
        committed:true,verified:true,dependencyClosureVerifiedAtCommit:true,existing:!!existing,durableHeadNodeId:value.branch.headNodeId,headRevision:value.branch.headRevision,identity:'observed-source-unbound'};}
    async function commit(prepared,capability,options){
        let committed=false,published=false;
        try{
            const cap=schema.clone(capability);cancelled(options);const expected=await readSource(prepared.node,options);capCheck(expected,cap);
            const pendingBranch=await schema.seal(Object.assign(withoutHash(expected.branch),{pendingNodeId:prepared.node.nodeId,revision:expected.branch.revision+1}));await schema.check('branch',pendingBranch);
            cancelled(options);const staged=await store.stage(expected,prepared.node,prepared.payload,prepared.job,pendingBranch,prepared.parent,cap,options?.signal,options?.live,prepared.replayContext);committed=true;
            // Once the body commits, read it even if cancellation/disposal arrived; report real committed facts.
            let verified=await load(prepared.node.nodeId,true,false,null);published=verified.job.phase==='verified';
            if(verified.node.kind==='delta'){
                const parent=await reconstruct(verified.node.parentNodeId,{signal:options?.signal,live:options?.live,traceLimit:0});
                if(!parent.ok)schema.issue('Stored parent dependency closure unavailable: '+parent.details?.reason,parent.code);
                if(parent.value.wire!==prepared.baseWire||parent.value.resultSha256!==verified.node.baseResultSha256)schema.issue('Stored parent closure differs from the frozen capture base','DEPENDENCY_INVALID');
            }
            await verifyCaptured(verified,prepared);
            if(prepared.replayContext){const context=await store.readReplayContext(verified.node.nodeId);await verifyReplayContext(context,verified.node,prepared.resultWire);if(context.recordSha256!==prepared.replayContext.recordSha256||context.wire!==prepared.replayContext.wire)schema.issue('Stored replay context differs from captured root','WRITE_CONFLICT');}
            if(!published){
                cancelled(options);const nextBranch=await schema.seal(Object.assign(withoutHash(verified.branch),{pendingNodeId:null,headNodeId:verified.node.nodeId,headSeq:verified.node.seq,headResultSha256:verified.node.resultSha256,headRevision:verified.branch.headRevision+1,revision:verified.branch.revision+1}));
                const nextJob=await schema.seal(Object.assign(withoutHash(verified.job),{phase:'verified',revision:2,verifiedAt:new Date().toISOString()}));await schema.check('branch',nextBranch);await schema.check('job',nextJob);
                cancelled(options);await store.publish({profile:verified.profile,branch:verified.branch,writer:verified.writer},verified,nextBranch,nextJob,prepared.parent,cap,options?.signal,options?.live,prepared.replayContext);published=true;
                verified=await load(prepared.node.nodeId,true,true,null);await verifyCaptured(verified,prepared);
            }
            if(prepared.replayContext){const context=await store.readReplayContext(verified.node.nodeId);await verifyReplayContext(context,verified.node,prepared.resultWire);if(context.recordSha256!==prepared.replayContext.recordSha256||context.wire!==prepared.replayContext.wire)schema.issue('Replay context changed after publication','WRITE_CONFLICT');}
            return ok(Object.assign(receipt(verified,staged.existing),{replayContextVerified:!!prepared.replayContext}),options?.signal?.aborted?[{code:'CANCEL_AFTER_PUBLISH',reason:'Timeline node already published and independently verified'}]:[]);
        }catch(error){return fail(error,'commit-timeline-node',prepared?.node?.nodeId,committed,published);}
    }
    async function inspect(nodeId,options){try{const value=await load(nodeId,false,false,options);return ok({node:value.node,job:value.job,committed:true,verifiedAtCommit:value.job.phase==='verified',payloadRead:false,identity:'observed-source-unbound'});}catch(error){return fail(error,'inspect-timeline-node',nodeId,false,false);}}
    // One window owns one counter across its headers, context and nested node closures.
    function readAccount(options){
        const budget=options?.budget===undefined?null:copyReconstructionBudget(options.budget),now=()=>host.performance?.now?.()??Date.now(),start=now();let reads=0,bodies=0,contexts=0,size=0,exceeded=null;
        const metrics=()=>({metadataAndBodyReads:reads,bodyReads:bodies,contextBodyReads:contexts,payloadBytes:size,elapsedMs:Math.max(0,now()-start),budget:budget?Object.assign({},budget):null,budgetExceeded:exceeded});
        function report(){try{options?.onProgress?.(metrics());}catch(_){}}
        function check(kind,extra){cancelled(options);if(!budget)return;if(now()-start>budget.maxMs){exceeded='elapsed';schema.issue('Explicit reconstruction budget exhausted','RECONSTRUCTION_BUDGET_EXCEEDED');}if(kind==='reads'&&reads+(extra||0)>budget.maxReads||kind==='bytes'&&size+(extra||0)>budget.maxPayloadBytes){exceeded=kind==='reads'?'reads':'payload-bytes';schema.issue('Explicit reconstruction budget exhausted','RECONSTRUCTION_BUDGET_EXCEEDED');}}
        return {budget:budget,check:check,beforeRead:function(){check('reads',1);reads++;report();},body:function(bytes,context){if(context)contexts++;else bodies++;size+=bytes;report();check('bytes');},metrics:metrics};
    }
    async function reconstruct(nodeId,options,account,stageCache){
        let reads=0,bodyReads=0,payloadBytes=0,budget=null,budgetExceeded=null;const trace=[],proof=[];let cached=null,collectProof=false;const cacheGeneration=verifiedCache.inspect().generation,cacheCurrent=()=>verifiedCache.inspect().generation===cacheGeneration;const traceLimit=options?.traceLimit??1000,now=()=>host.performance?.now?.()??Date.now(),started=now();
        const metrics=()=>({metadataAndBodyReads:reads,bodyReads:bodyReads,payloadBytes:payloadBytes,elapsedMs:Math.max(0,now()-started),budget:budget?Object.assign({},budget):null,budgetExceeded:budgetExceeded,cacheUsed:false});
        function checkBudget(kind,additional){if(account)return account.check(kind,additional);cancelled(options);if(!budget)return;if(now()-started>budget.maxMs){budgetExceeded='elapsed';schema.issue('Explicit reconstruction budget exhausted','RECONSTRUCTION_BUDGET_EXCEEDED');}if(kind==='reads'&&reads+(additional||0)>budget.maxReads||kind==='bytes'&&payloadBytes+(additional||0)>budget.maxPayloadBytes){budgetExceeded=kind==='reads'?'reads':'payload-bytes';schema.issue('Explicit reconstruction budget exhausted','RECONSTRUCTION_BUDGET_EXCEEDED');}}
        function beforeRead(){if(account){account.beforeRead();reads++;return;}checkBudget('time');checkBudget('reads',1);reads++;}
        async function readNode(id,body,declaredBytes){if(body)checkBudget('bytes',declaredBytes||0);beforeRead();const v=await load(id,body,true,options);if(body){bodyReads++;payloadBytes+=v.node.payloadBytes;account?.body(v.node.payloadBytes);checkBudget('bytes');}checkBudget('time');return v;}
        try{
            if(account)budget=account.budget;else if(options?.budget!==undefined)budget=copyReconstructionBudget(options.budget);
            if(!Number.isSafeInteger(traceLimit)||traceLimit<0||traceLimit>10000)schema.issue('Invalid diagnostic trace limit','REQUEST_INVALID');
            cancelled(options);collectProof=verifiedCache.enabled();cached=verifiedCache.get(nodeId);const target=await readNode(nodeId,false),wanted=target.node;
            if(wanted.source.namespace!==host.Config?.saves?.id||wanted.source.gameVersion!==(host.StartConfig?.version||null)||wanted.source.engineVersion!==(host.engineVersion||null))schema.issue('Timeline codec environment differs','ENVIRONMENT_MISMATCH');
            const anchor=await readNode(wanted.anchorNodeId,false);
            if(anchor.node.kind!=='anchor'||anchor.node.profileId!==wanted.profileId)schema.issue('Declared independent anchor invalid','DEPENDENCY_INVALID');
            const segments=[{branch:target.branch,toSeq:wanted.seq,lastNodeId:wanted.nodeId}],seen=new Set();let current=target;
            while(current.branch.branchId!==anchor.node.branchId){
                cancelled(options);if(seen.has(current.branch.branchId)||!current.branch.parentBranchId||!current.branch.forkNodeId)schema.issue('Branch ancestor cycle or missing fork','DEPENDENCY_INVALID');seen.add(current.branch.branchId);
                const fork=await readNode(current.branch.forkNodeId,false);
                if(fork.node.profileId!==wanted.profileId||fork.node.branchId!==current.branch.parentBranchId)schema.issue('Fork belongs to another profile/branch','DEPENDENCY_INVALID');
                segments.push({branch:fork.branch,toSeq:fork.node.seq,lastNodeId:fork.node.nodeId});current=fork;
            }
            segments.reverse();if(segments[0].toSeq<anchor.node.seq)schema.issue('Anchor follows the selected target','DEPENDENCY_INVALID');
            let value=await readNode(anchor.node.nodeId,true,anchor.node.payloadBytes);
            if(value.node.recordSha256!==anchor.node.recordSha256)schema.issue('Anchor changed during reconstruction','WRITE_CONFLICT');
            let wire=cached?cached.wire:value.payload.wire,previous=value.node;if(!cached){const first=moments.decode(wire);if(!first.ok)schema.issue(first.details?.reason||first.code,first.code);if(await schema.hash(wire)!==previous.resultSha256)schema.issue('Anchor result checksum mismatch','HASH_MISMATCH');}
            function observe(node,via){if(cached){const expected=cached.proof[proof.length];if(!expected||expected.nodeId!==node.nodeId||expected.recordSha256!==node.recordSha256)schema.issue('Cached immutable closure differs from current persistent records','CACHE_STALE');}if(collectProof||cached)proof.push({nodeId:node.nodeId,recordSha256:node.recordSha256});if(trace.length<traceLimit)trace.push({nodeId:node.nodeId,kind:node.kind,seq:node.seq,via:via,storage:store.storage,resultSha256:node.resultSha256});}
            observe(previous,'node-id');
            for(let segmentIndex=0;segmentIndex<segments.length;segmentIndex++){
                const segment=segments[segmentIndex],from=segmentIndex===0?previous.seq+1:1;
                for(let seq=from;seq<=segment.toSeq;seq++){
                    checkBudget('time');if(budget){beforeRead();const metadata=await bundle(await store.readNodeAt(segment.branch.branchId,seq,false,options?.signal),false,true);value=await readNode(metadata.node.nodeId,true,metadata.node.payloadBytes);if(value.node.recordSha256!==metadata.node.recordSha256)schema.issue('Node changed after budget preflight','WRITE_CONFLICT');}else{beforeRead();value=await bundle(await store.readNodeAt(segment.branch.branchId,seq,true,options?.signal),true,true);bodyReads++;payloadBytes+=value.node.payloadBytes;account?.body(value.node.payloadBytes);}checkBudget('time');
                    if(value.node.branchId!==segment.branch.branchId||value.node.seq!==seq||value.node.kind!=='delta'||value.node.anchorNodeId!==wanted.anchorNodeId)schema.issue('Indexed delta interval or anchor differs','DEPENDENCY_INVALID');
                    schema.parent(value.node,previous,value.branch);
                    if(!cached){const applied=deltas.apply(wire,value.payload.wire);if(!applied.ok)schema.issue(applied.details?.reason||applied.code,applied.code);wire=applied.value.wire;if(await schema.hash(wire)!==value.node.resultSha256)schema.issue('Delta result checksum mismatch','HASH_MISMATCH');}previous=value.node;observe(previous,'branch-seq-index');checkBudget('time');
                }
                if(previous.nodeId!==segment.lastNodeId)schema.issue('Indexed branch interval ended at another node','DEPENDENCY_INVALID');
            }
            if(previous.nodeId!==wanted.nodeId||previous.recordSha256!==wanted.recordSha256||await schema.hash(wire)!==wanted.resultSha256)schema.issue('Target changed during reconstruction','WRITE_CONFLICT');
            if(cached&&cached.proof.length!==proof.length)schema.issue('Cached dependency closure length changed','CACHE_STALE');
            const decoded=moments.decode(wire);if(!decoded.ok)schema.issue(decoded.details?.reason||decoded.code,decoded.code);checkBudget('time');
            if(cached&&cacheCurrent())verifiedCache.hit();else if(!cached&&cacheCurrent()&&collectProof&&proof.length===bodyReads)(stageCache||verifiedCache.put)({nodeId:nodeId,wire:wire,proof:proof});checkBudget('time');
            return ok({node:wanted,wire:wire,decoded:decoded.value,resultSha256:wanted.resultSha256,dependencyClosureVerified:true,...metrics(),trace:trace,traceTruncated:bodyReads>trace.length,cacheUsed:!!cached,deltaApplications:cached?0:Math.max(0,bodyReads-1),identity:'observed-source-unbound'});
        }catch(error){if(cached&&cacheCurrent()&&!['CANCELLED','RECONSTRUCTION_BUDGET_EXCEEDED'].includes(error.code))verifiedCache.remove(nodeId);const result=fail(error,'reconstruct-timeline-node',nodeId,false,false);Object.assign(result.details,{...metrics(),trace:trace});return result;}
    }
    async function preheatNode(query,options,windowMode){
        let account,staged,verifiedFrames=1,stage='target',decodedFrames=0,totalFrames=null;
        function report(m){try{options?.onProgress?.({...m,stage:stage,decodedWindowFrames:decodedFrames,totalWindowFrames:totalFrames,stagedEntries:staged?.inspect().entries||0,stagedEncodedBytes:staged?.inspect().encodedBytes||0,provisional:true});}catch(_){}}
        try{
            const q=schema.clone(query);if(!q||Object.keys(q).length!==2||!Object.hasOwn(q,'nodeId')||typeof q.recordSha256!=='string'||!/^[0-9a-f]{64}$/.test(q.recordSha256))schema.issue('Exact preheat selection required','REQUEST_INVALID');schema.id(q.nodeId);
            const opts={signal:options?.signal,live:options?.live,budget:copyReconstructionBudget(options?.budget),onProgress:report,onWindowProgress:p=>{decodedFrames=p.decoded;totalFrames=p.total;report(account.metrics());}},env=catalogEnvironment(),cache=verifiedCache.inspect();
            if(!cache.enabled)schema.issue('Explicit bounded verified cache required','CACHE_DISABLED');account=readAccount(opts);catalogCurrent(env,opts);staged=createVerifiedTimelineCache(host);staged.configure(cache.limits);
            const stageEntry=e=>{staged.put(e);report(account.metrics());};
            const r=await reconstruct(q.nodeId,opts,account,stageEntry);if(!r.ok){Object.assign(r.details,account.metrics());return r;}
            if(r.value.node.recordSha256!==q.recordSha256)schema.issue('Preheat selection changed','TARGET_CHANGED');
            if(windowMode){stage='window';const w=await readReplayWindow(q.nodeId,opts,account,stageEntry);if(!w.ok){Object.assign(w.details,account.metrics());return w;}if(w.value.target.recordSha256!==q.recordSha256)schema.issue('Window selection changed','TARGET_CHANGED');verifiedFrames=w.value.frameSources.length;}
            catalogCurrent(env,opts);account.check('time');
            if(verifiedCache.inspect().generation!==cache.generation)schema.issue('Cache configuration changed during preheat','PREHEAT_INVALIDATED');
            if(!verifiedCache.publish(staged.values(),cache.generation,()=>account.check('time')))schema.issue('Cache changed before atomic preheat publication','PREHEAT_INVALIDATED');
            return ok({nodeId:q.nodeId,recordSha256:q.recordSha256,resultSha256:r.value.resultSha256,nodeVerified:true,windowVerified:!!windowMode,verifiedFrames:verifiedFrames,stagedCache:staged.inspect(),cacheUsed:r.value.cacheUsed,deltaApplications:r.value.deltaApplications,stateApplied:false,...account.metrics()});
        }catch(e){const r=fail(e,'preheat-timeline-node',null,false,false);Object.assign(r.details,account?.metrics()||{},{stateApplied:false});return r;}
    }
    async function close(ids,capability,options){
        let committed=false;
        try{
            const cap=schema.clone(capability),expected=await readSource(ids,options);
            if(expected.branch.status==='closed'&&expected.writer.status==='closed'&&expected.writer.ownerId===cap.ownerId&&expected.writer.leaseSha256===cap.leaseSha256)return ok({closed:true,existing:true});
            capCheck(expected,cap);const branch=await schema.seal(Object.assign(withoutHash(expected.branch),{status:'closed',revision:expected.branch.revision+1})),writer=await schema.seal(Object.assign(withoutHash(expected.writer),{status:'closed',revision:expected.writer.revision+1}));
            await store.close(expected,branch,writer,cap,options?.signal);committed=true;const verified=await readSource(ids,null);
            if(verified.branch.recordSha256!==branch.recordSha256||verified.writer.recordSha256!==writer.recordSha256)schema.issue('Writer close readback changed','WRITE_CONFLICT');return ok({closed:true,committed:true,pendingNodeId:verified.branch.pendingNodeId});
        }catch(error){return fail(error,'close-timeline-writer',null,committed,false);}
    }
    function catalogQuery(query,kind){
        const d=Object.getOwnPropertyDescriptors(query||{}),keys=kind==='nodes'?['branchId','limit','cursor']:['limit','cursor'];
        if(Reflect.ownKeys(d).some(k=>!keys.includes(k))||Object.values(d).some(v=>v.get||v.set)||!Number.isSafeInteger(d.limit?.value)||d.limit.value<1||d.limit.value>50)schema.issue('Explicit bounded metadata page required','REQUEST_INVALID');
        const q={limit:d.limit.value,cursor:d.cursor?.value??null};if(kind==='nodes'){q.branchId=d.branchId?.value;schema.id(q.branchId);}
        if(q.cursor!==null){const state=catalogCursors.get(q.cursor);if(!state||state.kind!==kind||state.limit!==q.limit||kind==='nodes'&&state.branchId!==q.branchId)schema.issue('Owned cursor with the original query required','REQUEST_INVALID');q.state=state;}
        return q;
    }
    function catalogEnvironment(){const e={namespace:host.Config?.saves?.id,gameVersion:host.StartConfig?.version||null,engineVersion:host.engineVersion||null};if(typeof e.namespace!=='string'||!e.namespace)schema.issue('Current game namespace unavailable','ENGINE_NOT_READY');return e;}
    function catalogCurrent(e,options){cancelled(options);const current=catalogEnvironment();if(Object.keys(e).some(k=>e[k]!==current[k]))schema.issue('Catalog environment changed','ENVIRONMENT_MISMATCH');}
    function catalogCursor(state){const cursor=Object.freeze({timelinePage:true});catalogCursors.set(cursor,state);return cursor;}
    async function listBranches(query,options){
        try{
            const q=catalogQuery(query,'branches'),env=q.state?.environment||catalogEnvironment();catalogCurrent(env,options);
            const page=await store.readBranchPage(q.state?.afterId||null,q.limit,options?.signal),rows=[];let excluded=0;
            for(const raw of page.rows){catalogCurrent(env,options);schema.id(raw.branchId);try{const ctx=await context(await store.readBranch(raw.branchId,options?.signal),true);if(ctx.profile.source.namespace!==env.namespace){excluded++;continue;}const compatible=ctx.writer.source.gameVersion===env.gameVersion&&ctx.writer.source.engineVersion===env.engineVersion;
                    rows.push({branchId:ctx.branch.branchId,profileId:ctx.profile.profileId,parentBranchId:ctx.branch.parentBranchId,forkNodeId:ctx.branch.forkNodeId,headNodeId:ctx.branch.headNodeId,headSeq:ctx.branch.headSeq,pendingNodeId:ctx.branch.pendingNodeId,status:ctx.branch.status,createdAt:ctx.branch.createdAt,sourceKind:ctx.profile.historyOrigin?.kind||'observed-native-entries',retainedFrames:ctx.profile.historyOrigin?.frameCount||null,metadataVerified:true,payloadRead:false,restorationVerified:false,compatible:compatible,code:compatible?null:'ENVIRONMENT_MISMATCH',identity:'observed-source-unbound'});
                }catch(e){if(e.code==='CANCELLED')throw e;rows.push({branchId:raw.branchId,metadataVerified:false,payloadRead:false,restorationVerified:false,compatible:false,code:e.code||'TIMELINE_STORAGE_FAILED'});}}
            catalogCurrent(env,options);return ok({rows:rows,scanned:page.rows.length,excludedOtherNamespaces:excluded,nextCursor:page.more?catalogCursor({kind:'branches',limit:q.limit,afterId:page.rows.at(-1).branchId,environment:env}):null,payloadRead:false,atomicSnapshot:false});
        }catch(e){return fail(e,'list-timeline-branches',null,false,false);}
    }
    function historySourceMatches(profile,selection){
        const o=profile.historyOrigin,n=o?.nativeSource;if(!o||profile.schemaVersion<3||o.kind!=='native-save-history-entries'||!n)return false;
        if(selection.kind==='slot'){const r=n.slot,w=selection.slotRef;return profile.schemaVersion===3&&r&&r.backend===w.backend&&r.kind===w.kind&&r.id===w.id&&r.revision===selection.revision;}
        const b=n.backup,w=selection.selection;return profile.schemaVersion===4&&n.slot===null&&b&&['backupId','recordSha256','payloadSha256','revision'].every(k=>b[k]===w[k])&&o.snapshotSha256===w.payloadSha256;
    }
    async function listHistorySources(input,query,options){
        try{
            const selection=copyHistoricalSourceSelection(host,input),key=JSON.stringify(selection),q=catalogQuery(query,'historical-sources'),env=q.state?.environment||catalogEnvironment();
            if(q.state&&q.state.selectionKey!==key)schema.issue('Cursor belongs to another source selection','REQUEST_INVALID');catalogCurrent(env,options);
            const page=await store.readBranchPage(q.state?.afterId||null,q.limit,options?.signal),rows=[],unavailable=[];let excluded=0;
            for(const raw of page.rows){catalogCurrent(env,options);schema.id(raw.branchId);try{
                const ctx=await context(await store.readBranch(raw.branchId,options?.signal),true);if(ctx.profile.source.namespace!==env.namespace){excluded++;continue;}
                if(ctx.branch.parentBranchId!==null||!historySourceMatches(ctx.profile,selection))continue;
                const o=ctx.profile.historyOrigin,compatible=ctx.writer.source.gameVersion===env.gameVersion&&ctx.writer.source.engineVersion===env.engineVersion;
                rows.push({branchId:ctx.branch.branchId,profileId:ctx.profile.profileId,profileRecordSha256:ctx.profile.recordSha256,headNodeId:ctx.branch.headNodeId,headSeq:ctx.branch.headSeq,pendingNodeId:ctx.branch.pendingNodeId,sourceSha256:o.snapshotSha256,frozenFrames:o.frameCount,retainedWindow:o.nativeReplayContext==='retained-window-v1',compatible:compatible,code:compatible?null:'ENVIRONMENT_MISMATCH',metadataVerified:true,payloadRead:false,coverageVerified:false,sourceIdentityAuthenticated:false});
            }catch(e){if(e.code==='CANCELLED')throw e;unavailable.push({branchId:raw.branchId,code:e.code||'TIMELINE_STORAGE_FAILED'});}}
            catalogCurrent(env,options);return ok({rows:rows,unavailable:unavailable,scanned:page.rows.length,excludedOtherNamespaces:excluded,selection:selection,nextCursor:page.more?catalogCursor({kind:'historical-sources',limit:q.limit,afterId:page.rows.at(-1).branchId,environment:env,selectionKey:key}):null,payloadRead:false,coverageVerified:false,atomicSnapshot:false});
        }catch(e){return fail(e,'list-historical-source-records',null,false,false);}
    }
    async function verifyHistorySource(input,branchId,options){
        let account;
        try{
            const selection=copyHistoricalSourceSelection(host,input),budget=copyReconstructionBudget(options?.budget),opts={signal:options?.signal,budget:budget},env=catalogEnvironment();schema.id(branchId);catalogCurrent(env,opts);account=readAccount(opts);
            account.beforeRead();const ctx=await context(await store.readBranch(branchId,opts.signal),true);account.check('time');
            if(['namespace','gameVersion','engineVersion'].some(k=>ctx.writer.source[k]!==env[k]))schema.issue('Historical source environment differs','ENVIRONMENT_MISMATCH');
            if(ctx.branch.parentBranchId!==null||!historySourceMatches(ctx.profile,selection))schema.issue('Historical branch belongs to another exact source selection','SOURCE_CHANGED');
            const o=ctx.profile.historyOrigin;
            if(o.nativeReplayContext!=='retained-window-v1'||ctx.branch.headSeq!==o.frameCount||!ctx.branch.headNodeId||ctx.branch.pendingNodeId!==null)schema.issue('Historical source is not a fully published retained window','HISTORY_COVERAGE_INCOMPLETE');
            account.beforeRead();const head=await bundle(await store.readNodeAt(branchId,o.frameCount,false,opts.signal),false,true);account.check('time');
            if(head.node.nodeId!==ctx.branch.headNodeId||head.node.resultSha256!==ctx.branch.headResultSha256||head.node.profileId!==ctx.profile.profileId||head.node.capture.origin!=='historical-entry')schema.issue('Historical verified head differs','WRITE_CONFLICT');
            const window=await readReplayWindow(head.node.nodeId,opts,account);if(!window.ok)return window;
            if(window.value.nativeState.history.length!==o.frameCount||window.value.target.recordSha256!==head.node.recordSha256)schema.issue('Historical retained frame coverage differs','DEPENDENCY_INVALID');
            account.beforeRead();const after=await context(await store.readBranch(branchId,opts.signal),true);account.check('time');catalogCurrent(env,opts);
            if(after.profile.recordSha256!==ctx.profile.recordSha256||after.branch.recordSha256!==ctx.branch.recordSha256)schema.issue('Historical source changed during verification','WRITE_CONFLICT');
            return ok({selection:selection,profileId:ctx.profile.profileId,branchId:branchId,profileRecordSha256:ctx.profile.recordSha256,branchRecordSha256:ctx.branch.recordSha256,sourceSha256:o.snapshotSha256,verified:o.frameCount,frozenFrames:o.frameCount,lastVerified:{nodeId:head.node.nodeId,seq:head.node.seq,momentId:head.node.capture.momentId,resultSha256:head.node.resultSha256},rootNodeId:window.value.rootNodeId,rootContextSha256:window.value.rootContextSha256,coverageVerified:true,sourceIdentityAuthenticated:false,writerAdopted:false,stateApplied:false,...account.metrics()});
        }catch(e){const r=fail(e,'verify-historical-source-record',null,false,false);Object.assign(r.details,account?.metrics()||{},{stateApplied:false});return r;}
    }
    async function listNodes(query,options){
        try{
            const q=catalogQuery(query,'nodes'),env=q.state?.environment||catalogEnvironment();catalogCurrent(env,options);const ctx=await context(await store.readBranch(q.branchId,options?.signal),true);
            if(['namespace','gameVersion','engineVersion'].some(k=>ctx.writer.source[k]!==env[k]))schema.issue('Branch belongs to another game environment','ENVIRONMENT_MISMATCH');
            const head=ctx.branch.headNodeId?await load(ctx.branch.headNodeId,false,true,options):null;
            if(ctx.branch.headSeq>0&&(!head||head.node.branchId!==q.branchId||head.node.seq!==ctx.branch.headSeq||head.node.resultSha256!==ctx.branch.headResultSha256))schema.issue('Verified head metadata differs from branch','WRITE_CONFLICT');
            const state=q.state||{kind:'nodes',limit:q.limit,branchId:q.branchId,profileId:ctx.profile.profileId,writerId:ctx.writer.writerId,source:schema.clone(ctx.writer.source),headSeq:ctx.branch.headSeq,headNodeId:head?.node.nodeId||null,headRecordSha256:head?.node.recordSha256||null,afterSeq:0,environment:env};
            if(ctx.branch.profileId!==state.profileId||ctx.branch.writerId!==state.writerId||!schema.sameSource(ctx.writer.source,state.source)||ctx.branch.headSeq<state.headSeq)schema.issue('Frozen branch identity or verified prefix changed','WRITE_CONFLICT');
            if(state.headNodeId){const frozen=await load(state.headNodeId,false,true,options);if(frozen.node.recordSha256!==state.headRecordSha256)schema.issue('Frozen prefix head changed','WRITE_CONFLICT');}
            const rows=[],last=Math.min(state.headSeq,state.afterSeq+q.limit);
            for(let seq=state.afterSeq+1;seq<=last;seq++){catalogCurrent(env,options);const value=await bundle(await store.readNodeAt(q.branchId,seq,false,options?.signal),false,true),n=value.node;if(n.branchId!==q.branchId||n.seq!==seq||n.profileId!==state.profileId||n.writerId!==state.writerId||!schema.sameSource(n.source,state.source))schema.issue('Recorded step index or identity differs','DEPENDENCY_INVALID');rows.push({nodeId:n.nodeId,branchId:n.branchId,profileId:n.profileId,seq:n.seq,title:n.schemaVersion===2?n.title:null,capturedAt:n.capturedAt,recordSha256:n.recordSha256,resultSha256:n.resultSha256,kind:n.kind,metadataVerified:true,verifiedAtCommit:true,payloadRead:false,restorationVerified:false});}
            catalogCurrent(env,options);return ok({rows:rows,nextCursor:last<state.headSeq?catalogCursor(Object.assign({},state,{afterSeq:last})):null,frozenThroughSeq:state.headSeq,headAdvanced:ctx.branch.headSeq>state.headSeq,payloadRead:false,restorationVerified:false});
        }catch(e){return fail(e,'list-timeline-nodes',null,false,false);}
    }
    // Fixed-size metadata lookup. Branch boundaries are explicit; this never infers a neighbouring role/path.
    async function adjacentNodes(query,options){
        try{
            const q=schema.clone(query);if(!q||Object.keys(q).length!==2||!Object.hasOwn(q,'nodeId')||!Object.hasOwn(q,'recordSha256')||typeof q.recordSha256!=='string'||!/^[0-9a-f]{64}$/.test(q.recordSha256))schema.issue('Selected node and metadata checksum required','REQUEST_INVALID');schema.id(q.nodeId);
            const env=catalogEnvironment();catalogCurrent(env,options);const selected=await load(q.nodeId,false,true,options),n=selected.node,b=selected.branch;
            if(n.recordSha256!==q.recordSha256)schema.issue('Selected step changed; refresh before navigating','TARGET_CHANGED');
            if(['namespace','gameVersion','engineVersion'].some(k=>n.source[k]!==env[k]))schema.issue('Selected step belongs to another environment','ENVIRONMENT_MISMATCH');
            if(n.seq>b.headSeq)schema.issue('Selected step is outside the published prefix','NODE_NOT_VERIFIED');
            const head=b.headNodeId===n.nodeId?selected:await load(b.headNodeId,false,true,options);
            if(head.node.branchId!==b.branchId||head.node.seq!==b.headSeq||head.node.resultSha256!==b.headResultSha256)schema.issue('Published head differs','WRITE_CONFLICT');
            const values=[];for(const seq of [n.seq-1,n.seq,n.seq+1]){
                if(seq<1||seq>b.headSeq){values.push(null);continue;}catalogCurrent(env,options);
                const v=seq===n.seq?selected:await bundle(await store.readNodeAt(b.branchId,seq,false,options?.signal),false,true),x=v.node;
                if(x.branchId!==b.branchId||x.seq!==seq||x.profileId!==n.profileId||x.writerId!==n.writerId||!schema.sameSource(x.source,n.source))schema.issue('Adjacent step identity/index differs','DEPENDENCY_INVALID');values.push(v);
            }
            if(values[0]&&n.parentNodeId!==values[0].node.nodeId||values[2]&&values[2].node.parentNodeId!==n.nodeId)schema.issue('Adjacent parent link differs','DEPENDENCY_INVALID');
            for(const v of [...values.filter(Boolean),head]){catalogCurrent(env,options);const again=await load(v.node.nodeId,false,true,options);if(again.node.recordSha256!==v.node.recordSha256)schema.issue('Navigation metadata changed during lookup','WRITE_CONFLICT');}
            catalogCurrent(env,options);
            const row=v=>v?{nodeId:v.node.nodeId,branchId:v.node.branchId,profileId:v.node.profileId,seq:v.node.seq,title:v.node.schemaVersion===2?v.node.title:null,capturedAt:v.node.capturedAt,recordSha256:v.node.recordSha256,resultSha256:v.node.resultSha256,kind:v.node.kind,metadataVerified:true,payloadRead:false,restorationVerified:false}:null;
            return ok({previous:row(values[0]),current:row(values[1]),next:row(values[2]),frozenThroughSeq:b.headSeq,parentBoundary:b.parentBranchId?{branchId:b.parentBranchId,forkNodeId:b.forkNodeId}:null,branchBoundaryCrossed:false,payloadRead:false,restorationVerified:false,atomicSnapshot:false});
        }catch(e){return fail(e,'adjacent-timeline-nodes',null,false,false);}
    }
    async function readReplayContext(rootNodeId,options){try{cancelled(options);const root=await load(rootNodeId,true,true,options),record=await store.readReplayContext(rootNodeId),decoded=await verifyReplayContext(record,root.node,root.payload.wire);cancelled(options);return ok({root:root.node,context:decoded,wire:record.wire,payloadSha256:record.payloadSha256,rootResultSha256:record.rootResultSha256,verified:true,identity:'observed-source-unbound'});}catch(e){return fail(e,'read-timeline-replay-context',rootNodeId,false,false);}}
    async function readReplayWindow(nodeId,options,sharedAccount,stageCache){
        let headerReads=0,account,staged;const cache=verifiedCache.inspect(),sink=stageCache||(e=>staged?.put(e)),segments=[],bodies=[];
        async function nodeRead(id,body,declaredBytes){if(body)account.check('bytes',declaredBytes||0);account.beforeRead();const value=await load(id,body,true,options);if(body)account.body(value.node.payloadBytes);account.check('time');return value;}
        async function indexedRead(branchId,seq){account.beforeRead();const value=await bundle(await store.readNodeAt(branchId,seq,false,options?.signal),false,true);account.check('time');return value;}
        const metrics=()=>account?.metrics()||{metadataAndBodyReads:0,bodyReads:0,contextBodyReads:0,payloadBytes:0,budget:null,budgetExceeded:null};
        try{
            account=sharedAccount||readAccount(options);cancelled(options);if(!stageCache&&cache.enabled){staged=createVerifiedTimelineCache(host);staged.configure(cache.limits);}const target=await nodeRead(nodeId,false);headerReads++;let end=target;const branches=new Set();
            function environment(node){if(['namespace','gameVersion','engineVersion'].some(k=>node.source[k]!==target.node.source[k]))schema.issue('Replay lineage crosses an unsupported environment','ENVIRONMENT_MISMATCH');}
            for(;;){
                cancelled(options);if(branches.has(end.node.branchId))schema.issue('Replay branch cycle','DEPENDENCY_INVALID');branches.add(end.node.branchId);environment(end.node);
                const first=end.node.seq===1?end:await indexedRead(end.node.branchId,1);if(end.node.seq!==1)headerReads++;
                if(first.node.seq!==1||first.node.branchId!==end.node.branchId||first.node.profileId!==target.node.profileId)schema.issue('Replay branch beginning unavailable','DEPENDENCY_INVALID');
                segments.push({branch:first.branch,toSeq:end.node.seq,lastNodeId:end.node.nodeId,first:first});
                if(replayRoot(first.node)){
                    // A navigation anchor resets the native window, not the durable ancestry.
                    if(first.node.parentNodeId!==null){const parent=await nodeRead(first.node.parentNodeId,false);headerReads++;schema.parent(first.node,parent.node,first.branch);}
                    break;
                }
                const parent=await nodeRead(first.node.parentNodeId,false);headerReads++;schema.parent(first.node,parent.node,first.branch);end=parent;
            }
            segments.reverse();const rootId=segments[0].first.node.nodeId,root=await nodeRead(rootId,true,segments[0].first.node.payloadBytes);account.beforeRead();const record=await store.readReplayContext(rootId,options?.signal);account.check('time');const context=await verifyReplayContext(record,root.node,root.payload.wire);account.body(record.payloadBytes,true);
            const raw=createDataTools(host.JSON),rawContext=raw.parse(record.wire),rootMoment=moments.decode(root.payload.wire);if(!rootMoment.ok)schema.issue(rootMoment.details?.reason||rootMoment.code,rootMoment.code);
            let history=context.prefixFrames.map((frame,i)=>({title:frame.title,wire:rawContext.native.prefixFrames[i],storage:'root-context'}));
            history.push({title:rootMoment.value.moment.title,wire:root.payload.wire,nodeId:rootId,storage:'indexeddb-root'});let index=history.length-1;
            history.push(...context.futureFrames.map((frame,i)=>({title:frame.title,wire:rawContext.native.futureFrames[i],storage:'root-context-future'})));
            let expired=[...context.expired],qc=context.qc,previous=root.node;
            const retained=root.profile.historyOrigin?.nativeReplayContext==='retained-window-v1'&&root.node.capture.origin==='historical-entry';
            if(retained){
                const origin=root.profile.historyOrigin,segment=segments[0];
                if(root.node.schemaVersion!==2||context.prefixFrames.length||context.futureFrames.length||context.expired.length!==origin.expiredTitleCount||segment.toSeq>origin.frameCount)schema.issue('Retained historical window binding differs','REPLAY_ROOT_MISMATCH');
                history=[];let predecessor=null,selected=null;
                for(let seq=1;seq<=origin.frameCount;seq++){
                    cancelled(options);const value=seq===1?root:await indexedRead(segment.branch.branchId,seq);if(seq!==1)headerReads++;
                    const node=value.node;environment(node);
                    if(node.schemaVersion!==2||node.seq!==seq||node.branchId!==root.node.branchId||node.profileId!==root.node.profileId||node.capture.origin!=='historical-entry'||!schema.sameSource(node.source,root.node.source)||raw.stringify(node.nativeHistory)!==raw.stringify(root.node.nativeHistory))schema.issue('Retained historical entry or settings differ','DEPENDENCY_INVALID');
                    if(predecessor)schema.parent(node,predecessor,value.branch);
                    history.push({title:node.title,nodeId:node.nodeId,storage:'indexeddb-retained-history'});predecessor=node;if(seq===segment.toSeq)selected=node;
                }
                if(!selected||selected.nodeId!==segment.lastNodeId)schema.issue('Historical activation target is not in the retained source','DEPENDENCY_INVALID');
                index=segment.toSeq-1;previous=selected;
            }
            for(let segmentIndex=0;segmentIndex<segments.length;segmentIndex++){
                const segment=segments[segmentIndex];
                for(let seq=segmentIndex===0?(retained?segment.toSeq+1:2):1;seq<=segment.toSeq;seq++){
                    cancelled(options);const value=await indexedRead(segment.branch.branchId,seq);headerReads++;const node=value.node;environment(node);
                    if(node.seq!==seq||node.branchId!==segment.branch.branchId)schema.issue('Replay node interval differs or cycles','DEPENDENCY_INVALID');schema.parent(node,previous,value.branch);
                    if(node.schemaVersion!==2)schema.issue('Historical node lacks captured per-step native history settings','REPLAY_STEP_CONTEXT_UNAVAILABLE');
                    const settings=node.nativeHistory;history=history.slice(0,index+1);history.push({title:node.title,nodeId:node.nodeId,storage:'indexeddb-node'});
                    while(history.length>settings.maxStates){const removed=history.shift();if(settings.maxExpired!==0)expired.push(removed.title);if(settings.maxExpired!==null&&expired.length>settings.maxExpired)expired.splice(0,expired.length-settings.maxExpired);}
                    index=history.length-1;qc=settings.qc;previous=node;
                }
                if(previous.nodeId!==segment.lastNodeId)schema.issue('Replay branch ended at another node','DEPENDENCY_INVALID');
            }
            if(previous.nodeId!==target.node.nodeId||previous.recordSha256!==target.node.recordSha256)schema.issue('Replay target changed during metadata reconstruction','WRITE_CONFLICT');
            try{options?.onWindowProgress?.({decoded:0,total:history.length});}catch(_){}
            const decodedFrames=[],frameSources=[];let targetMoment=null,targetWire=null;
            for(const frame of history){
                account.check('time');let wire=frame.wire,decoded;
                if(wire){const parsed=moments.decode(wire);if(!parsed.ok)schema.issue(parsed.details?.reason||parsed.code,parsed.code);decoded=parsed.value;}
                else{const result=await reconstruct(frame.nodeId,{signal:options?.signal,live:options?.live,traceLimit:0},account,sink);if(!result.ok)schema.issue(result.details?.reason||result.code,result.code);wire=result.value.wire;decoded=result.value.decoded;bodies.push({nodeId:frame.nodeId,bodyReads:result.value.bodyReads});}
                if(decoded.moment.title!==frame.title)schema.issue('Replay window title differs from captured metadata','HASH_MISMATCH');
                if(frame.nodeId===nodeId){targetMoment=decoded;targetWire=wire;}decodedFrames.push(decoded.moment);frameSources.push({nodeId:frame.nodeId||null,storage:frame.storage});try{options?.onWindowProgress?.({decoded:decodedFrames.length,total:history.length});}catch(_){}
            }
            if(!targetMoment||await schema.hash(targetWire)!==target.node.resultSha256)schema.issue('Replay window does not contain the exact selected target','HASH_MISMATCH');
            const frames=[];for(const moment of decodedFrames){account.check('time');const encoded=moments.encode(moment,{enabled:targetMoment.random.enabled,seed:targetMoment.random.seed,pull:targetMoment.random.enabled?Object.getOwnPropertyDescriptor(moment,'pull')?.value:null});if(!encoded.ok)schema.issue(encoded.details?.reason||encoded.code,encoded.code);frames.push(encoded.value.wire);}
            if(frames[index]!==targetWire)schema.issue('Replay selected moment changed during canonical window encoding','HASH_MISMATCH');
            const env={namespace:target.node.source.namespace,gameVersion:target.node.source.gameVersion,engineVersion:target.node.source.engineVersion};
            if(env.namespace!==host.Config?.saves?.id||env.gameVersion!==(host.StartConfig?.version||null)||env.engineVersion!==(host.engineVersion||null))schema.issue('Current environment differs from replay window','ENVIRONMENT_MISMATCH');
            const artifact={format:'ab2-native-entry-window-v1',environment:env,native:{frames:frames,index:index,expired:expired,qc:qc},target:{nodeId:target.node.nodeId,profileId:target.node.profileId,branchId:target.node.branchId,recordSha256:target.node.recordSha256,resultSha256:target.node.resultSha256,rootNodeId:rootId,rootContextSha256:record.payloadSha256}};
            const wire=raw.stringify(artifact);if(wire.length>64*1024*1024)schema.issue('Native replay window exceeds parser limit','REPLAY_WINDOW_LIMIT');account.check('time');
            const nativeState={history:decodedFrames,index:index,expired:expired,idx:qc};if(targetMoment.random.enabled)nativeState.seed=targetMoment.random.seed;
            if(staged)verifiedCache.publish(staged.values(),cache.generation,()=>account.check('time'));
            return ok({format:artifact.format,wire:wire,nativeState:nativeState,random:targetMoment.random,environment:env,target:target.node,rootNodeId:rootId,rootContextSha256:record.payloadSha256,
                ...metrics(),frameSources:frameSources,replaySemantics:retained?(segments.length>1?'retained-window-then-observed-entries':'retained-window-activation'):'observed-native-entry',headerReads:headerReads,frameBodyReconstructions:bodies,rootBodyRead:true,contextBodyRead:true,cacheUsed:false,identity:'observed-source-unbound',stateApplied:false});
        }catch(e){const result=fail(e,'read-native-replay-window',nodeId,false,false);Object.assign(result.details,{...metrics(),headerReads:headerReads,frameBodyReconstructions:bodies,stateApplied:false});return result;}
    }
    return Object.freeze({preheatWindow:(q,o)=>preheatNode(q,o,true),preheatNode:preheatNode,adjacentNodes:adjacentNodes,verifyHistorySource:verifyHistorySource,listHistorySources:listHistorySources,listBranches:listBranches,listNodes:listNodes,configureCache:verifiedCache.configure,inspectCache:verifiedCache.inspect,clearCache:verifiedCache.clear,initialize:initialize,initializeFork:initializeFork,prepare:prepare,commit:commit,inspect:inspect,reconstruct:reconstruct,close:close,readSource:readSource,readReplayContext:readReplayContext,readReplayWindow:readReplayWindow});
}
