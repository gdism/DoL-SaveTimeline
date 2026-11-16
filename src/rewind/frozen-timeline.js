// Read-only view of explicit snapshot bytes. Never opens a database or adopts a writer.
function createFrozenTimelineService(host,isDisposed,isRealtimeBusy){
    const raw=createDataTools(host.JSON),schema=createTimelineSchemas(host),bytes=createByteTools(host),views=new WeakMap(),owned=new Set(),tables=['profiles','branches','writers','nodes','payloads','jobs','replayContexts'];let disposed=false;
    const error=(code,reason)=>{throw Object.assign(Error(reason),{code});},now=()=>host.performance?.now?.()??Date.now(),env=()=>raw.stringify({namespace:host.Config?.saves?.id,gameVersion:host.StartConfig?.version||null,engineVersion:host.engineVersion||null});
    function fields(v,keys){if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==keys.length||Object.keys(v).some(k=>!keys.includes(k)))error('SNAPSHOT_FORMAT_INVALID','Unexpected frozen snapshot fields');}
    function check(c,signal){if(disposed||isDisposed())error('MODULE_DISPOSED','Frozen reader disposed');if(signal?.aborted)error('CANCELLED','Frozen read cancelled');if(c&&!owned.has(c))error('OPERATION_INVALID','Frozen reader released');if(c&&env()!==c.environment)error('ENVIRONMENT_MISMATCH','Frozen reader environment changed');if(typeof host.Engine?.isIdle!=='function')error('ENGINE_NOT_READY','Game readiness unavailable');if(!host.Engine.isIdle()||isRealtimeBusy())error('OPERATION_BUSY','Game and realtime recording have priority');}
    const fail=(e,phase)=>failure(typeof e.code==='string'?e.code:'SNAPSHOT_FORMAT_INVALID',phase,{reason:e.message,stateApplied:false,persistentDataWritten:false,partialResultReturned:false});
    function open(wire,input,options){
        try{
            const budget=copyTimelineSnapshotBudget(input),started=now();check(null,options?.signal);
            function bounded(){check(null,options?.signal);if(now()-started>budget.maxMs)error('SNAPSHOT_BUDGET_EXCEEDED','Frozen container processing time exceeded');}
            // Envelope allowance is separate from the exact table-byte budget, never unbounded.
            if(typeof wire!=='string'||wire.length>budget.maxTableEncodedBytes+8192||bytes.bytes(wire).length>budget.maxTableEncodedBytes+8192)error('SNAPSHOT_BUDGET_EXCEEDED','Frozen container input too large');
            const value=raw.parse(wire);raw.validateNativeTree(value);bounded();
            fields(value,['tables','counts','records','tableEncodedBytes','frozenAt','elapsedMs','atomicSnapshot','format','verified','completeness','stateApplied','writerCapabilitiesIncluded','budget']);
            if(value.format!=='ab2-timeline-table-snapshot-v1'||value.verified!==false||value.completeness!=='not-evaluated'||value.atomicSnapshot!==true||value.stateApplied!==false||value.writerCapabilitiesIncluded!==false||typeof value.frozenAt!=='string'||!Number.isFinite(Date.parse(value.frozenAt))||new Date(value.frozenAt).toISOString()!==value.frozenAt||!Number.isFinite(value.elapsedMs)||value.elapsedMs<0)error('SNAPSHOT_FORMAT_INVALID','Unknown or misrepresented frozen snapshot');
            copyTimelineSnapshotBudget(value.budget);fields(value.tables,tables);fields(value.counts,tables);
            const maps=Object.fromEntries(tables.map(t=>[t,new Map()])),bySeq=new Map(),counts={};let records=0;
            for(const table of tables){
                const rows=value.tables[table];if(!Array.isArray(rows)||Object.keys(rows).length!==rows.length||value.counts[table]!==rows.length)error('SNAPSHOT_FORMAT_INVALID','Frozen table shape/count differs');counts[table]=rows.length;
                const key=table==='profiles'?'profileId':table==='branches'?'branchId':table==='writers'?'writerId':table==='replayContexts'?'rootNodeId':'nodeId';
                for(const row of rows){bounded();if(++records>budget.maxRecords)error('SNAPSHOT_BUDGET_EXCEEDED','Frozen record budget exceeded');if(!row||typeof row!=='object'||Array.isArray(row))error('SNAPSHOT_FORMAT_INVALID','Frozen row malformed');schema.id(row[key]);if(maps[table].has(row[key]))error('SNAPSHOT_FORMAT_INVALID','Duplicate frozen record identity');maps[table].set(row[key],row);
                    if(table==='nodes'){schema.id(row.branchId);if(!Number.isSafeInteger(row.seq)||row.seq<1)error('SNAPSHOT_FORMAT_INVALID','Frozen branch sequence malformed');const index=row.branchId+':'+row.seq;if(bySeq.has(index))error('SNAPSHOT_FORMAT_INVALID','Duplicate frozen branch sequence');bySeq.set(index,row);}
                }
            }
            const encoded=bytes.bytes(raw.stringify(value.tables)).length;if(encoded>budget.maxTableEncodedBytes)error('SNAPSHOT_BUDGET_EXCEEDED','Frozen table bytes exceeded');if(records!==value.records||encoded!==value.tableEncodedBytes)error('SNAPSHOT_FORMAT_INVALID','Frozen container totals differ');bounded();
            const c={maps,bySeq,counts,records,encoded,environment:env(),frozenAt:value.frozenAt,repository:null},source=ids=>({profile:maps.profiles.get(ids.profileId),branch:maps.branches.get(ids.branchId),writer:maps.writers.get(ids.writerId)});
            function node(row,body){return row?{node:row,job:maps.jobs.get(row.nodeId),...(body?{payload:maps.payloads.get(row.nodeId)}:{}),...source(row)}:{};}
            const driver={storage:'frozen-snapshot-memory',readSource:async ids=>source(ids),readNode:async(id,body)=>node(maps.nodes.get(id),body),readNodeAt:async(id,seq,body)=>node(bySeq.get(id+':'+seq),body),readReplayContext:async id=>maps.replayContexts.get(id)};
            c.auditRepository=meter=>createTimelineRepository(host,{...driver,readSource:async ids=>{meter();return source(ids);},readNode:async(id,body)=>{meter(body?maps.payloads.get(id)?.wire:null);return node(maps.nodes.get(id),body);},readNodeAt:async(id,seq,body)=>{const n=bySeq.get(id+':'+seq);meter(body?maps.payloads.get(n?.nodeId)?.wire:null);return node(n,body);},readReplayContext:async id=>{const r=maps.replayContexts.get(id);meter(r?.wire);return r;}});
            c.repository=createTimelineRepository(host,driver);const handle=Object.freeze({frozenTimelineReader:true});views.set(handle,c);owned.add(c);return ok({reader:handle,counts:{...counts},records,tableEncodedBytes:encoded,frozenAt:c.frozenAt,containerChecked:true,allClosuresVerified:false,stateApplied:false,writerAdopted:false,persistentDataWritten:false});
        }catch(e){return fail(e,'open-frozen-timeline');}
    }
    async function read(handle,nodeId,options,windowMode){
        try{const c=views.get(handle);check(c,options?.signal);if(!c)error('OPERATION_INVALID','Owned frozen reader required');schema.id(nodeId);const budget=copyReconstructionBudget(options?.budget),opts={budget,signal:options?.signal,traceLimit:options?.traceLimit??1000,live:()=>{check(c,options?.signal);return true;}};
            const r=await (windowMode?c.repository.readReplayWindow(nodeId,opts):c.repository.reconstruct(nodeId,opts));check(c,options?.signal);if(r.ok)Object.assign(r.value,{storage:'frozen-snapshot-memory',stateApplied:false,persistentDataWritten:false,writerAdopted:false,allClosuresVerified:false});return r;
        }catch(e){return fail(e,windowMode?'read-frozen-timeline-window':'read-frozen-timeline-node');}
    }
    async function audit(handle,options){
        let reads=0,payloadBytes=0,verifiedNodes=0,verifiedContexts=0,verifiedWindows=0,started=now(),budget;
        const metrics=()=>({metadataAndBodyReads:reads,payloadBytes,verifiedNodes,verifiedContexts,verifiedWindows,elapsedMs:Math.max(0,now()-started),budget:budget?{...budget}:null});
        try{
            const c=views.get(handle);check(c,options?.signal);if(!c)error('OPERATION_INVALID','Owned frozen reader required');budget=copyReconstructionBudget(options?.budget);
            const frontierWire=options?.recordingFrontierWire;
            function current(){check(c,options?.signal);if(now()-started>budget.maxMs)error('RECONSTRUCTION_BUDGET_EXCEEDED','Whole frozen audit elapsed budget exhausted');}
            function meter(wire){current();if(reads>=budget.maxReads)error('RECONSTRUCTION_BUDGET_EXCEEDED','Whole frozen audit read budget exhausted');if(typeof wire==='string'){if(wire.length>budget.maxPayloadBytes-payloadBytes)error('RECONSTRUCTION_BUDGET_EXCEEDED','Whole frozen audit payload budget exhausted');const length=bytes.bytes(wire).length;if(length>budget.maxPayloadBytes-payloadBytes)error('RECONSTRUCTION_BUDGET_EXCEEDED','Whole frozen audit payload budget exhausted');payloadBytes+=length;}reads++;}
            const maps=c.maps,counts=new Map(),repository=c.auditRepository(meter),opts={budget,signal:options?.signal,traceLimit:0,live:()=>{current();return true;}},requireOk=r=>{if(!r.ok)error(r.code,r.details?.reason||r.code);return r.value;};
            for(const [table,kind] of [['profiles','profile'],['branches','branch'],['writers','writer'],['nodes','node'],['jobs','job']])for(const row of maps[table].values()){meter();await schema.check(kind,row);current();}
            for(const w of maps.writers.values()){current();const p=maps.profiles.get(w.profileId),b=maps.branches.get(w.branchId);if(!p||!b)error('DEPENDENCY_INVALID','Frozen writer source missing');schema.context(p,b,w,false);}
            for(const b of maps.branches.values()){current();const p=maps.profiles.get(b.profileId),w=maps.writers.get(b.writerId);if(!p||!w)error('DEPENDENCY_INVALID','Frozen branch source missing');schema.context(p,b,w,true);if(b.pendingNodeId!==null)error('SNAPSHOT_INCOMPLETE','Frozen branch has unpublished work');counts.set(b.branchId,0);if(b.parentBranchId!==null){const parent=maps.branches.get(b.parentBranchId),fork=maps.nodes.get(b.forkNodeId);if(!parent||!fork||parent.profileId!==b.profileId||fork.branchId!==parent.branchId||fork.profileId!==b.profileId)error('DEPENDENCY_INVALID','Frozen branch fork missing or foreign');}}
            const coveredBranches=new Set(),usedProfiles=new Set();for(const b of maps.branches.values()){usedProfiles.add(b.profileId);let next=b;const path=new Set();while(next&&!coveredBranches.has(next.branchId)){meter();if(path.has(next.branchId))error('DEPENDENCY_INVALID','Frozen branch ancestry cycle');path.add(next.branchId);next=next.parentBranchId===null?null:maps.branches.get(next.parentBranchId);}for(const id of path)coveredBranches.add(id);}for(const p of maps.profiles.keys())if(!usedProfiles.has(p))error('DEPENDENCY_INVALID','Frozen profile has no branch');
            if(maps.payloads.size!==maps.nodes.size||maps.jobs.size!==maps.nodes.size)error('DEPENDENCY_INVALID','Frozen node/body/receipt set differs');
            for(const table of ['payloads','jobs'])for(const id of maps[table].keys())if(!maps.nodes.has(id))error('DEPENDENCY_INVALID','Orphan frozen body or receipt');
            for(const n of maps.nodes.values()){current();const b=maps.branches.get(n.branchId),j=maps.jobs.get(n.nodeId);if(!b||n.seq>b.headSeq||j?.phase!=='verified')error('SNAPSHOT_INCOMPLETE','Frozen node exceeds published branch coverage');counts.set(n.branchId,(counts.get(n.branchId)||0)+1);if(n.parentNodeId!==null){const p=maps.nodes.get(n.parentNodeId);if(!p)error('DEPENDENCY_INVALID','Frozen durable ancestor missing');schema.parent(n,p,b);}requireOk(await repository.reconstruct(n.nodeId,opts));verifiedNodes++;}
            for(const r of maps.replayContexts.values()){current();requireOk(await repository.readReplayContext(r.rootNodeId,opts));verifiedContexts++;}
            for(const b of maps.branches.values()){current();if(counts.get(b.branchId)!==b.headSeq)error('DEPENDENCY_INVALID','Frozen branch has a sequence gap');if(b.headNodeId!==null){const n=maps.nodes.get(b.headNodeId);if(!n||n.resultSha256!==b.headResultSha256||b.headSeq>0&&(n.branchId!==b.branchId||n.seq!==b.headSeq))error('DEPENDENCY_INVALID','Frozen branch head differs');requireOk(await repository.readReplayWindow(b.headNodeId,opts));verifiedWindows++;}}
            let frontierProof={recordingFrontierCoverageVerified:false};
            if(frontierWire!==undefined){
                if(typeof frontierWire!=='string'||frontierWire.length>budget.maxPayloadBytes)error('RECONSTRUCTION_BUDGET_EXCEEDED','Recording frontier input exceeds payload budget');
                meter(frontierWire);const f=raw.parse(frontierWire);raw.validateNativeTree(f);current();
                fields(f,['format','cutoffAt','queues','pendingNodes','allOwnedQueuesIncluded','persistentTimelinesIncluded','attachmentComplete','recordingPaused']);
                if(f.format!=='ab2-recording-frontier-v1'||typeof f.cutoffAt!=='string'||!Number.isFinite(Date.parse(f.cutoffAt))||new Date(f.cutoffAt).toISOString()!==f.cutoffAt||Date.parse(f.cutoffAt)>Date.parse(c.frozenAt)||!Array.isArray(f.queues)||!Number.isSafeInteger(f.pendingNodes)||f.pendingNodes<0||f.allOwnedQueuesIncluded!==true||f.persistentTimelinesIncluded!==false||f.attachmentComplete!==false||f.recordingPaused!==false)error('SNAPSHOT_FORMAT_INVALID','Invalid recording frontier claims or cutoff order');
                const branchIds=new Set(),pendingIds=new Set();let pendingCount=0,capturedCount=0,laterNodes=0;
                for(const q of f.queues){
                    meter();fields(q,['profileId','branchId','writerId','captured','verifiedAtCutoff','initializedAtCutoff','headNodeId','headSeq','pendingNodes','capturing','processing','problemCode']);
                    for(const key of ['profileId','branchId','writerId'])schema.id(q[key]);
                    if(branchIds.has(q.branchId)||!Number.isSafeInteger(q.captured)||q.captured<0||!Number.isSafeInteger(q.verifiedAtCutoff)||q.verifiedAtCutoff<0||q.verifiedAtCutoff>q.captured||!Array.isArray(q.pendingNodes)||q.pendingNodes.length!==q.captured-q.verifiedAtCutoff||!['initializedAtCutoff','capturing','processing'].every(k=>typeof q[k]==='boolean')||q.problemCode!==null&&typeof q.problemCode!=='string')error('SNAPSHOT_FORMAT_INVALID','Invalid recording queue frontier');
                    branchIds.add(q.branchId);capturedCount+=q.captured;const branch=maps.branches.get(q.branchId);
                    if(!branch||branch.profileId!==q.profileId||branch.writerId!==q.writerId)error('SNAPSHOT_INCOMPLETE','Recording frontier source missing or mismatched');
                    if(q.captured===0){if(q.headNodeId!==null||q.headSeq!==null)error('SNAPSHOT_FORMAT_INVALID','Empty recording frontier has a capture head');}
                    else{schema.id(q.headNodeId);const head=maps.nodes.get(q.headNodeId);if(q.headSeq!==q.captured||!head||head.seq!==q.headSeq||head.branchId!==q.branchId||head.profileId!==q.profileId)error('SNAPSHOT_INCOMPLETE','Recording cutoff head missing or mismatched');}
                    for(let i=0;i<q.pendingNodes.length;i++){meter();const n=q.pendingNodes[i];fields(n,['nodeId','seq']);schema.id(n.nodeId);const row=maps.nodes.get(n.nodeId);if(pendingIds.has(n.nodeId)||n.seq!==q.verifiedAtCutoff+i+1||!row||row.seq!==n.seq||row.branchId!==q.branchId||row.profileId!==q.profileId)error('SNAPSHOT_INCOMPLETE','Captured cutoff node missing, duplicated or mismatched');pendingIds.add(n.nodeId);pendingCount++;}
                    if(q.pendingNodes.length&&q.pendingNodes.at(-1).nodeId!==q.headNodeId)error('SNAPSHOT_FORMAT_INVALID','Pending frontier does not end at cutoff head');
                    laterNodes+=Math.max(0,branch.headSeq-q.captured);
                }
                if(pendingCount!==f.pendingNodes)error('SNAPSHOT_FORMAT_INVALID','Recording frontier pending total differs');
                const frontierSha256=await schema.hash(frontierWire);current();frontierProof={recordingFrontierCoverageVerified:true,recordingFrontierSha256:frontierSha256,recordingCutoffAt:f.cutoffAt,recordingQueues:f.queues.length,recordingCaptures:capturedCount,recordingPendingAtCutoff:pendingCount,laterNodesInOwnedBranches:laterNodes,sourceAuthenticated:false,coverageScope:'supplied-owned-producer-frontier'};
            }
            current();return ok({...metrics(),...frontierProof,allFrozenRecordsVerified:true,cutoffCoverageVerified:false,attachmentComplete:false,stateApplied:false,persistentDataWritten:false,writerAdopted:false});
        }catch(e){const r=fail(e,'audit-frozen-timeline');Object.assign(r.details,metrics(),{allFrozenRecordsVerified:false,attachmentComplete:false});return r;}
    }
    function release(handle){try{if(disposed||isDisposed())error('MODULE_DISPOSED','Frozen reader disposed');const c=views.get(handle);if(!c)error('OPERATION_INVALID','Owned frozen reader required');views.delete(handle);owned.delete(c);for(const m of Object.values(c.maps))m.clear();c.bySeq.clear();return ok({released:true,persistentDataDeleted:false});}catch(e){return fail(e,'release-frozen-timeline');}}
    function dispose(){disposed=true;for(const c of owned){for(const m of Object.values(c.maps))m.clear();c.bySeq.clear();}owned.clear();}
    return Object.freeze({open,readNode:(h,n,o)=>read(h,n,o,false),readWindow:(h,n,o)=>read(h,n,o,true),audit,release,dispose});
}
