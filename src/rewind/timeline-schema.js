// Immutable metadata and integrity checks. UUIDs/checksums never authenticate a character.
function createTimelineSchemas(host){
    const data=createDataTools(host.JSON),bytes=createByteTools(host),uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,sha=/^[0-9a-f]{64}$/;
    function issue(reason,code){throw Object.assign(new Error(reason),{code:code||'TIMELINE_SCHEMA_UNSUPPORTED'});}
    function fields(value,expected){if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==expected.length||Object.keys(value).some(key=>!expected.includes(key)))issue('Unexpected timeline metadata fields');}
    function id(value){if(typeof value!=='string'||!uuid.test(value))issue('Full timeline UUID required');return value;}
    function digest(value){if(typeof value!=='string'||!sha.test(value))issue('Timeline SHA-256 required');return value;}
    function integer(value,min){if(!Number.isSafeInteger(value)||value<(min||0))issue('Invalid timeline integer');return value;}
    function timestamp(value){if(typeof value!=='string'||!Number.isFinite(Date.parse(value))||new Date(value).toISOString()!==value)issue('Canonical timeline timestamp required');return value;}
    const clone=value=>data.parsePlain(data.stringify(data.nativeData(value)),65536);
    const hash=value=>bytes.sha256(bytes.bytes(typeof value==='string'?value:data.stringify(value)));
    function source(value){
        fields(value,['sourceInstanceId','generation','revision','namespace','gameVersion','engineVersion','identity']);id(value.sourceInstanceId);integer(value.generation,1);integer(value.revision);
        if(typeof value.namespace!=='string'||!value.namespace||value.namespace.length>128||value.identity!=='observed-source-unbound'||![null,'string'].includes(value.gameVersion===null?null:typeof value.gameVersion)||![null,'string'].includes(value.engineVersion===null?null:typeof value.engineVersion))issue('Invalid isolated timeline source');return value;
    }
    function sameSource(a,b){return ['sourceInstanceId','generation','namespace','gameVersion','engineVersion','identity'].every(key=>a[key]===b[key]);}
    function nativeHistory(value){
        fields(value,['maxStates','maxExpired','qc']);integer(value.maxStates,1);
        if(value.maxStates>10000||!(value.maxExpired===null||Number.isSafeInteger(value.maxExpired)&&value.maxExpired>=0)||!['number','string','boolean'].includes(typeof value.qc)||typeof value.qc==='number'&&!Number.isFinite(value.qc))issue('Invalid captured native history settings');return value;
    }
    async function seal(value){const body=clone(value);if(Object.hasOwn(body,'recordSha256'))issue('Already sealed timeline metadata');return Object.assign(body,{recordSha256:await hash(body)});}
    async function check(kind,input){
        const value=clone(input),common=['schemaVersion','recordSha256'];if(value?.schemaVersion!==1&&!(['node','profile'].includes(kind)&&value?.schemaVersion===2)&&!(kind==='profile'&&[3,4].includes(value?.schemaVersion)))issue('Unknown timeline schema');
        if(kind==='profile'){
            fields(value,common.concat(['profileId','identity','createdAt','source'],value.schemaVersion>=2?['historyOrigin']:[]));id(value.profileId);source(value.source);timestamp(value.createdAt);
            if(value.identity!=='observed-source-unbound')issue('Unconfirmed profile cannot be reported as authenticated');
            if(value.schemaVersion>=2){const o=value.historyOrigin;fields(o,['kind','snapshotSha256','frameCount','activeIndex','expiredTitleCount','activeOverlay','nativeReplayContext'].concat(value.schemaVersion>=3?['nativeSource']:[]));digest(o.snapshotSha256);integer(o.frameCount,1);integer(o.activeIndex);integer(o.expiredTitleCount);
                if(o.kind!==(value.schemaVersion>=3?'native-save-history-entries':'session-history-entries')||o.frameCount>10000||o.activeIndex>=o.frameCount||o.activeOverlay!=='not-imported'||!['unavailable','retained-window-v1'].includes(o.nativeReplayContext))issue('Invalid isolated history provenance');
                if(value.schemaVersion>=3){fields(o.nativeSource,['format','versionEvidence','sourceEngineVersion','slot'].concat(value.schemaVersion===4?['backup']:[]));
                    if(value.schemaVersion===4){const b=o.nativeSource.backup;fields(b,['backupId','recordSha256','payloadSha256','revision']);id(b.backupId);digest(b.recordSha256);digest(b.payloadSha256);integer(b.revision,1);if(o.nativeSource.slot!==null||b.payloadSha256!==o.snapshotSha256)issue('Implicit backup source digest/slot binding differs');}if(o.nativeSource.format!=='dol-native-save-v1'||o.nativeSource.versionEvidence!=='state.loadedVersion'||o.nativeSource.sourceEngineVersion!==null)issue('Unknown native history source provenance');
                    if(o.nativeSource.slot!==null){const s=o.nativeSource.slot;fields(s,['backend','kind','id','revision']);digest(s.revision);if(!['idb','legacy'].includes(s.backend)||typeof s.id!=='string')issue('Invalid native source slot');const legacyAuto=s.backend==='legacy'&&s.kind==='auto'&&s.id==='auto';if(!legacyAuto){const n=Number(s.id);integer(n);if(n>=10000||String(n)!==s.id||s.kind!==(s.backend==='idb'&&n===0?'auto':'manual'))issue('Native source slot kind/id differs');}}}}
        }else if(kind==='branch'){
            fields(value,common.concat(['branchId','profileId','parentBranchId','forkNodeId','writerId','status','revision','headRevision','headNodeId','headSeq','headResultSha256','pendingNodeId','createdAt']));
            id(value.branchId);id(value.profileId);id(value.writerId);timestamp(value.createdAt);integer(value.revision);integer(value.headRevision);integer(value.headSeq);
            if(!['open','closed'].includes(value.status)||value.headRevision!==value.headSeq)issue('Invalid branch status/revision');
            if(value.parentBranchId===null){if(value.forkNodeId!==null)issue('Root branch cannot declare a fork');}else{id(value.parentBranchId);id(value.forkNodeId);if(value.parentBranchId===value.branchId)issue('Branch cannot fork from itself');}
            if(value.headNodeId===null){if(value.headSeq!==0||value.headResultSha256!==null||value.forkNodeId!==null)issue('Invalid empty branch head');}
            else {id(value.headNodeId);digest(value.headResultSha256);if(value.headSeq===0&&value.headNodeId!==value.forkNodeId)issue('Initial fork head differs');}
            if(value.pendingNodeId!==null)id(value.pendingNodeId);
        }else if(kind==='writer'){
            fields(value,common.concat(['writerId','profileId','branchId','ownerId','leaseSha256','source','epoch','status','revision','createdAt']));
            for(const name of ['writerId','profileId','branchId','ownerId'])id(value[name]);digest(value.leaseSha256);source(value.source);integer(value.epoch,1);integer(value.revision,1);timestamp(value.createdAt);
            if(!['active','closed'].includes(value.status))issue('Unknown writer status');
        }else if(kind==='node'){
            fields(value,common.concat(['nodeId','profileId','branchId','writerId','parentNodeId','seq','kind','anchorNodeId','depth','baseResultSha256','resultSha256','payloadFormat','payloadSha256','payloadBytes','capturedAt','source','capture'],value.schemaVersion===2?['title','nativeHistory']:[]));
            if(value.schemaVersion===2){if(typeof value.title!=='string')issue('Native passage title required');nativeHistory(value.nativeHistory);}
            for(const name of ['nodeId','profileId','branchId','writerId','anchorNodeId'])id(value[name]);integer(value.seq,1);integer(value.depth);integer(value.payloadBytes,1);digest(value.resultSha256);digest(value.payloadSha256);timestamp(value.capturedAt);source(value.source);
            if(value.parentNodeId===null){if(value.seq!==1||value.kind!=='anchor'||value.baseResultSha256!==null)issue('Root node requires an independent anchor');}
            else {id(value.parentNodeId);digest(value.baseResultSha256);if(value.parentNodeId===value.nodeId)issue('Node cannot depend on itself');}
            if(value.kind==='anchor'){if(value.depth!==0||value.anchorNodeId!==value.nodeId||value.payloadFormat!=='ab2-typed-moment-v1'||value.payloadSha256!==value.resultSha256)issue('Invalid anchor metadata');}
            else if(value.kind!=='delta'||value.depth<1||value.anchorNodeId===value.nodeId||!value.parentNodeId||value.payloadFormat!=='ab2-native-delta-v1')issue('Invalid delta metadata');
            fields(value.capture,['momentId','parentMomentId','ordinal','origin']);id(value.capture.momentId);integer(value.capture.ordinal);
            if(value.capture.ordinal!==value.seq-1||!['observed-native-entry','historical-entry','restored-anchor','native-navigation-anchor'].includes(value.capture.origin))issue('Capture ordinal/origin differs from branch order');
            if(value.capture.origin==='native-navigation-anchor'&&(value.seq!==1||value.kind!=='anchor'||value.parentNodeId===null))issue('Navigation context requires a fresh fork anchor');
            if(value.parentNodeId===null){if(value.capture.parentMomentId!==null)issue('Root capture has no parent moment');}else id(value.capture.parentMomentId);
        }else if(kind==='job'){
            fields(value,common.concat(['nodeId','nodeRecordSha256','payloadSha256','resultSha256','phase','revision','createdAt','verifiedAt']));id(value.nodeId);digest(value.nodeRecordSha256);digest(value.payloadSha256);digest(value.resultSha256);timestamp(value.createdAt);
            if(value.phase==='committed-unverified'){if(value.revision!==1||value.verifiedAt!==null)issue('Unverified node cannot claim publication');}
            else if(value.phase!=='verified'||value.revision!==2)issue('Unknown timeline publication state');else timestamp(value.verifiedAt);
        }else issue('Unknown timeline record kind');
        const {recordSha256,...body}=value;digest(recordSha256);if(await hash(body)!==recordSha256)issue('Timeline metadata checksum mismatch','HASH_MISMATCH');return value;
    }
    function context(profile,branch,writer,current){
        if(profile.profileId!==branch.profileId||writer.profileId!==profile.profileId||writer.branchId!==branch.branchId||writer.source.namespace!==profile.source.namespace||current&&branch.writerId!==writer.writerId)issue('Timeline profile/branch/writer binding mismatch','WRITE_CONFLICT');
    }
    function bindNode(node,job,profile,branch,writer){
        context(profile,branch,writer,false);
        if(node.profileId!==profile.profileId||node.branchId!==branch.branchId||node.writerId!==writer.writerId||!sameSource(node.source,writer.source)||job.nodeId!==node.nodeId||job.nodeRecordSha256!==node.recordSha256||job.payloadSha256!==node.payloadSha256||job.resultSha256!==node.resultSha256||job.createdAt!==node.capturedAt)issue('Timeline node binding mismatch','WRITE_CONFLICT');
    }
    function parent(child,parent,branch){
        if(child.parentNodeId!==parent.nodeId||child.profileId!==parent.profileId||child.baseResultSha256!==parent.resultSha256||child.capture.parentMomentId!==parent.capture.momentId)issue('Timeline parent/base binding mismatch','DEPENDENCY_INVALID');
        if(child.branchId===parent.branchId){if(child.seq!==parent.seq+1||!sameSource(child.source,parent.source))issue('Branch capture order or source epoch differs','DEPENDENCY_INVALID');}
        else if(child.seq!==1||branch.parentBranchId!==parent.branchId||branch.forkNodeId!==parent.nodeId)issue('Unapproved cross-branch dependency','DEPENDENCY_INVALID');
        if(child.kind==='delta'&&(child.anchorNodeId!==parent.anchorNodeId||child.depth!==parent.depth+1))issue('Delta anchor/depth binding mismatch','DEPENDENCY_INVALID');
    }
    return Object.freeze({clone:clone,hash:hash,seal:seal,check:check,source:source,sameSource:sameSource,id:id,issue:issue,context:context,bindNode:bindNode,parent:parent,nativeHistory:nativeHistory});
}
