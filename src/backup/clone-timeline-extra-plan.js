// Offline dependency observations only; no storage mutation or writer adoption.
function createCloneTimelineExtraPlan(host,isDisposed,isRealtimeBusy) {
    const data=createDataTools(host.JSON),bytes=createByteTools(host),clock=()=>host.performance?.now?.()??Date.now();
    const keys={profiles:'profileId',branches:'branchId',writers:'writerId',nodes:'nodeId',payloads:'nodeId',jobs:'nodeId',replayContexts:'rootNodeId'};
    const issue=(code,message)=>{throw Object.assign(Error(message),{code});},unwrap=r=>{if(!r?.ok)issue(r?.code||'DEPENDENCY_INVALID',r?.details?.reason||'Snapshot dependency validation refused');return r.value;};
    async function compare(sourceWire,targetWire,currentWire,frontierWire,input,options) {
        const supplied=data.nativeData(input);
        if(!supplied||Object.keys(supplied).length!==4||!['snapshot','audit','frontier','graph'].every(k=>Object.hasOwn(supplied,k)))issue('REQUEST_INVALID','Complete snapshot, audit, frontier and graph budgets required');
        const budget={snapshot:copyTimelineSnapshotBudget(supplied.snapshot),audit:copyReconstructionBudget(supplied.audit),frontier:copyTimelineRecordingFrontierBudget(supplied.frontier),graph:supplied.graph};
        if(!budget.graph||Object.keys(budget.graph).length!==1||!Number.isSafeInteger(budget.graph.maxEdges)||budget.graph.maxEdges<1||budget.graph.maxEdges>10000000)issue('REQUEST_INVALID','Explicit graph edge budget required');
        const start=clock(),document=host.document,environment=data.stringify([host.Config?.saves?.id,host.StartConfig?.version,host.engineVersion]);
        let totalRows=0,totalBytes=0,reads=0,payloadBytes=0,edges=0,steps=0;
        const check=()=>{options?.check?.();if(isDisposed())issue('MODULE_DISPOSED','Timeline dependency planner disposed');if(options?.signal?.aborted)issue('CANCELLED','Timeline dependency planning cancelled');if(document!==host.document||environment!==data.stringify([host.Config?.saves?.id,host.StartConfig?.version,host.engineVersion]))issue('ENVIRONMENT_MISMATCH','Timeline dependency planner environment changed');if(clock()-start>budget.audit.maxMs)issue('RECONSTRUCTION_BUDGET_EXCEEDED','Cumulative timeline dependency processing time exceeded');if(!host.Engine?.isIdle?.()||isRealtimeBusy())issue('OPERATION_BUSY','Game and realtime recording have priority');};
        const yieldWork=async()=>{check();if(++steps%128===0){await new Promise(resolve=>host.setTimeout(resolve,0));check();}};
        const frozen=createFrozenTimelineService(host,isDisposed,isRealtimeBusy);
        try {
            check();if(typeof frontierWire!=='string')issue('SNAPSHOT_INCOMPLETE','Explicit complete owned recording frontier required');
            const frontierStarted=clock();
            if(frontierWire.length>budget.audit.maxPayloadBytes||bytes.bytes(frontierWire).length>budget.audit.maxPayloadBytes)issue('RECONSTRUCTION_BUDGET_EXCEEDED','Owned frontier exceeds cumulative audit byte budget');
            const frontier=data.parse(frontierWire);data.validateNativeTree(frontier);
            if(frontier?.format!=='ab2-recording-frontier-v1'||frontier.allOwnedQueuesIncluded!==true||!Array.isArray(frontier.queues)||frontier.queues.length>budget.frontier.maxQueues||!Number.isSafeInteger(frontier.pendingNodes)||frontier.pendingNodes<0||frontier.pendingNodes>budget.frontier.maxPendingNodes)issue('SNAPSHOT_INCOMPLETE','Complete bounded owned queue frontier required');
            if(clock()-frontierStarted>budget.frontier.maxMs)issue('SNAPSHOT_BUDGET_EXCEEDED','Owned frontier parsing time exceeded');
            async function verified(wire,withFrontier) {
                check();const opened=unwrap(frozen.open(wire,budget.snapshot,{signal:options?.signal}));
                totalRows+=opened.records;totalBytes+=opened.tableEncodedBytes;
                if(totalRows>budget.snapshot.maxRecords||totalBytes>budget.snapshot.maxTableEncodedBytes)issue('SNAPSHOT_BUDGET_EXCEEDED','Three snapshot inventories exceed cumulative budget');
                if((reads>=budget.audit.maxReads||payloadBytes>=budget.audit.maxPayloadBytes)&&(opened.records||withFrontier))issue('RECONSTRUCTION_BUDGET_EXCEEDED','Cumulative snapshot audit budget exhausted');
                const remaining={maxReads:Math.max(1,budget.audit.maxReads-reads),maxPayloadBytes:Math.max(1,budget.audit.maxPayloadBytes-payloadBytes),maxMs:Math.max(1,budget.audit.maxMs-Math.floor(clock()-start))};
                const proof=unwrap(await frozen.audit(opened.reader,{budget:remaining,signal:options?.signal,...(withFrontier?{recordingFrontierWire:frontierWire}:{})}));
                reads+=proof.metadataAndBodyReads;payloadBytes+=proof.payloadBytes;
                if(proof.allFrozenRecordsVerified!==true||withFrontier&&proof.recordingFrontierCoverageVerified!==true)issue('CLONE_PARTICIPANT_UNVERIFIED','Complete snapshot audit required');
                const snapshot=data.parse(wire);data.validateNativeTree(snapshot);unwrap(frozen.release(opened.reader));check();
                return Object.fromEntries(Object.entries(keys).map(([table,key])=>[table,new Map(snapshot.tables[table].map(row=>[row[key],{row,wire:data.stringify(row)}]))]));
            }
            const source=await verified(sourceWire,false),target=await verified(targetWire,false),current=await verified(currentWire,true);
            for(const table of Object.keys(keys))for(const [id,item] of target[table])if(source[table].has(id)&&source[table].get(id).wire!==item.wire)issue('IMPORT_CONFLICT','Same-ID frozen timeline conflict requires a separate decision');
            const graph=new Map(),keep=new Map(),queue=[],idOf=(table,id)=>table+':'+id;
            const seed=(table,id,reason,via=null)=>{const key=idOf(table,id);if(!current[table].has(id))issue('DEPENDENCY_INVALID','Retained timeline dependency missing');if(!keep.has(key)){keep.set(key,{reason,via});queue.push(key);}};
            const link=(table,id,toTable,toId)=>{if(toId===null)return;const from=idOf(table,id),to=idOf(toTable,toId);if(!current[toTable].has(toId))issue('DEPENDENCY_INVALID','Current timeline reference missing');if(++edges>budget.graph.maxEdges)issue('SNAPSHOT_BUDGET_EXCEEDED','Timeline dependency edge budget exceeded');if(!graph.has(from))graph.set(from,[]);graph.get(from).push(to);};
            for(const table of Object.keys(keys))for(const [id,item] of current[table]) {
                await yieldWork();if(source[table].has(id))seed(table,id,'SOURCE_ID_RETAINED');else if(!target[table].has(id))seed(table,id,'NEW_AFTER_PROTECTION');else if(target[table].get(id).wire!==item.wire)seed(table,id,'CHANGED_AFTER_PROTECTION');
                const r=item.row;
                if(table==='branches'){
                    link(table,id,'profiles',r.profileId);link(table,id,'writers',r.writerId);link(table,id,'branches',r.parentBranchId);link(table,id,'nodes',r.forkNodeId);link(table,id,'nodes',r.headNodeId);link(table,id,'nodes',r.pendingNodeId);
                }else if(table==='writers'){
                    link(table,id,'profiles',r.profileId);link(table,id,'branches',r.branchId);link('branches',r.branchId,table,id);
                    if(r.status==='active')seed(table,id,'WRITER_NOT_CONFIRMED_CLOSED');
                }else if(table==='nodes'){
                    link(table,id,'profiles',r.profileId);link(table,id,'branches',r.branchId);link(table,id,'writers',r.writerId);link(table,id,'nodes',r.parentNodeId);link(table,id,'nodes',r.anchorNodeId);link(table,id,'payloads',id);link(table,id,'jobs',id);link('branches',r.branchId,table,id);
                    if(current.replayContexts.has(id))link(table,id,'replayContexts',id);
                }else if(table==='payloads'||table==='jobs')link(table,id,'nodes',id);
                else if(table==='replayContexts'){link(table,id,'nodes',r.rootNodeId);link(table,id,'profiles',r.profileId);link(table,id,'branches',r.branchId);link(table,id,'writers',r.writerId);}
            }
            for(const q of frontier.queues){check();seed('profiles',q.profileId,'OWNED_RECORDING_QUEUE');seed('branches',q.branchId,'OWNED_RECORDING_QUEUE');seed('writers',q.writerId,'OWNED_RECORDING_QUEUE');if(q.headNodeId!==null)seed('nodes',q.headNodeId,'OWNED_RECORDING_HEAD');for(const n of q.pendingNodes)seed('nodes',n.nodeId,'OWNED_PENDING_CAPTURE');}
            for(let i=0;i<queue.length;i++){await yieldWork();const from=queue[i];for(const to of graph.get(from)||[])if(!keep.has(to)){keep.set(to,{reason:'RETAINED_DEPENDENCY',via:from});queue.push(to);}}
            const groups=[];
            for(const table of Object.keys(keys)) {
                const entries=[],counts={eligible:0,retainedDependency:0,targetChanged:0,alreadyAbsent:0};
                for(const [id,item] of target[table])if(!source[table].has(id)) {
                    await yieldWork();const now=current[table].get(id),retained=keep.get(idOf(table,id)),status=!now?'alreadyAbsent':now.wire!==item.wire?'targetChanged':retained?'retainedDependency':'eligible';counts[status]++;
                    entries.push({id,status,targetSha256:await bytes.sha256(bytes.bytes(item.wire)),currentSha256:now?await bytes.sha256(bytes.bytes(now.wire)):null,retainedBy:retained||null});
                }groups.push({table,counts,entries});
            }
            check();return {format:'ab2-clone-timeline-extra-plan-v1',scope:'supplied-audited-snapshot-dependencies',groups,totalSnapshotRecords:totalRows,totalSnapshotEncodedBytes:totalBytes,metadataAndBodyReads:reads,payloadBytes,dependencyEdges:edges,retainedRows:keep.size,ownedQueues:frontier.queues.length,ownedPendingAtCutoff:frontier.pendingNodes,budget,allThreeSnapshotsAudited:true,ownedFrontierAudited:true,removalAuthorized:false,recordsRemoved:0,persistentDataWritten:false,stateApplied:false,writerAdopted:false,sourceAuthenticated:false,fullClone:false,limitations:['OFFLINE_OBSERVATION_REQUIRES_LIVE_COORDINATION_AND_CAS','UNCLOSED_WRITERS_CONSERVATIVELY_RETAINED','RETAINED_BRANCHES_KEEP_ALL_THEIR_NODES']};
        } finally {frozen.dispose();}
    }
    return Object.freeze({compare});
}

function createCloneTimelineExtraInspection(host,api,isDisposed) {
    const data=createDataTools(host.JSON),bytes=createByteTools(host),clock=()=>host.performance?.now?.()??Date.now();
    const issue=(code,message)=>{throw Object.assign(Error(message),{code});},value=r=>{if(!r?.ok)issue(r?.code||'CLONE_INVENTORY_FAILED',r?.details?.reason||'Timeline inspection participant refused');return r.value;};
    async function inspect(id,input,options) {
        let decoder;
        try {
            const b=data.nativeData(input),keys=['zipBudget','attachmentBudgets','liveTimelineBudgets','runtimeLogBudget','loadedSaveBudget','workingSlotBudget','storageBudget'];
            if(!b||Object.keys(b).length!==keys.length||keys.some(k=>!Object.hasOwn(b,k)))issue('REQUEST_INVALID','Complete clone component budgets required');
            for(const key of keys)copyCloneAdmissionBudgetPatch(host,{[key]:b[key]});
            const nested=data.nativeData(options?.loadedArchiveBudget);copyCloneAdmissionBudgetPatch(host,{loadedArchiveBudget:nested});
            // A distinct cumulative budget for the three-snapshot comparison, not retention.
            const dependencyBudget=data.nativeData(options?.timelineDependencyBudget??{snapshot:b.liveTimelineBudgets.snapshot,audit:b.liveTimelineBudgets.audit,frontier:b.liveTimelineBudgets.frontier,graph:{maxEdges:1000000}});
            const started=clock(),document=host.document,environment={namespace:host.Config?.saves?.id,gameVersion:host.StartConfig?.version,engineVersion:host.engineVersion};
            const busy=()=>{const p=host.rewindReadPriority;if(p!=null&&(!p.ok||p.value?.version!==1||typeof p.value.realtimeBusy!=='boolean'))issue('PRIORITY_UNAVAILABLE','Known realtime priority required');return p?.value.realtimeBusy===true;};
            const check=()=>{if(isDisposed())issue('MODULE_DISPOSED','Timeline inspection owner disposed');if(options?.signal?.aborted)issue('CANCELLED','Timeline inspection cancelled');if(document!==host.document||data.stringify(environment)!==data.stringify({namespace:host.Config?.saves?.id,gameVersion:host.StartConfig?.version,engineVersion:host.engineVersion}))issue('ENVIRONMENT_MISMATCH','Timeline inspection environment changed');if(clock()-started>b.storageBudget.maxMs)issue('CLONE_INVENTORY_BUDGET_EXCEEDED','Whole timeline inspection attempt exceeded time budget');if(!host.Engine?.isIdle?.()||busy())issue('OPERATION_BUSY','Game and realtime recording have priority');};
            check();const pb={...b,loadedLibraryBudgets:data.nativeData(b),loadedArchiveBudget:nested};delete pb.loadedSaveBudget;delete pb.workingSlotBudget;
            const p=value(await api.readCloneImportProtection(id,pb,{signal:options?.signal,includeVerifiedArchives:true}));check();
            if(p.operationId!==id||p.phase!=='protection-ready'||p.protectionVerified!==true)issue('CLONE_PROTECTION_INVALID','Ready complete protection required');
            const admission=async raw=>{const r=value(await api.inspectFullArchive(raw,b.zipBudget,{signal:options?.signal,attachmentBudgets:b.attachmentBudgets,liveTimelineBudgets:b.liveTimelineBudgets,loadedLibraryBudgets:data.nativeData(b),loadedArchiveBudget:nested}));check();if(r.contentVerified!==true)issue('CLONE_PROTECTION_INVALID','Content-verified frozen archive required');return r;};
            const {source,target}=await cloneProtectionArchives(p,admission,check),h=p.header;
            if(source.sha256!==h.sourceArchiveSha256||target.sha256!==h.protectionArchiveSha256||source.confirmedCollection?.contentBindingsVerified!==true||!source.liveTimeline||!target.liveTimeline)issue('CLONE_EXTRA_SCOPE_UNDECLARED','Bound complete source/target live libraries required');
            const current=value(await api.prepareConnectedLiveTimelineArchive(b.liveTimelineBudgets,{signal:options?.signal}));check();
            if(current.preparedLibraryVerified!==true||current.recordingPaused!==false||current.stateApplied!==false)issue('CLONE_PARTICIPANT_UNVERIFIED','Verified current producer library without recording pause required');
            decoder=createTimelineCompression(host,isDisposed,()=>{check();return busy();});
            async function decode(library) {
                check();const v=data.parsePlain(library.wire,b.liveTimelineBudgets.envelope.maxChars),{recordSha256,...body}=v;
                const fields=['format','environment','chainWire','recordingFrontierWire','chainCutoffAt','snapshotFrozenAt','scope','sourceAuthenticated','recordSha256'];
                if(Object.keys(v).length!==fields.length||fields.some(k=>!Object.hasOwn(v,k))||v.format!=='ab2-live-timeline-v1'||v.scope!=='all-persisted-timelines-all-branches'||v.sourceAuthenticated!==false||recordSha256!==library.recordSha256||data.stringify(v.environment)!==data.stringify(environment)||await bytes.sha256(bytes.bytes(data.stringify(body)))!==recordSha256)issue('HASH_MISMATCH','Verified timeline envelope changed or environment differs');
                const decoded=value(await decoder.decode(v.chainWire,b.liveTimelineBudgets.compression,{signal:options?.signal}));check();
                const snapshot=data.parse(decoded.snapshotWire);data.validateNativeTree(snapshot);
                const frontier=data.parsePlain(v.recordingFrontierWire,b.liveTimelineBudgets.audit.maxPayloadBytes);
                if(snapshot.frozenAt!==v.snapshotFrozenAt||frontier.cutoffAt!==v.chainCutoffAt||library.chainCutoffAt!==undefined&&library.chainCutoffAt!==v.chainCutoffAt)issue('SNAPSHOT_INCOMPLETE','Timeline envelope, table and recording cutoff differ');
                return {snapshotWire:decoded.snapshotWire,frontierWire:v.recordingFrontierWire,chainCutoffAt:v.chainCutoffAt};
            }
            const s=await decode(source.liveTimeline),t=await decode(target.liveTimeline),c=await decode(current);
            const plan=await createCloneTimelineExtraPlan(host,isDisposed,busy).compare(s.snapshotWire,t.snapshotWire,c.snapshotWire,c.frontierWire,dependencyBudget,{signal:options?.signal,check});check();
            return ok({...plan,scope:'protected-and-current-timeline-dependencies',operationId:id,headerSha256:h.recordSha256,sourceArchiveSha256:h.sourceArchiveSha256,targetArchiveSha256:h.protectionArchiveSha256,currentLibrarySha256:current.recordSha256,currentChainCutoffAt:c.chainCutoffAt,protectedInventoriesRevalidated:true,currentStateObserved:true,crossDatabaseAtomic:false});
        }catch(e){return failure(typeof e.code==='string'?e.code:e.name&&e.name!=='Error'?e.name:'CLONE_INVENTORY_FAILED','inspect-clone-timeline-extras',{reason:e.message,recordsRemoved:0,persistentDataWritten:false,stateApplied:false,partialResultReturned:false,fullClone:false});}
        finally {decoder?.dispose();}
    }
    return Object.freeze({inspect});
}
