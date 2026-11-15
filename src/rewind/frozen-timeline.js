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
            c.repository=createTimelineRepository(host,driver);const handle=Object.freeze({frozenTimelineReader:true});views.set(handle,c);owned.add(c);return ok({reader:handle,counts:{...counts},records,tableEncodedBytes:encoded,frozenAt:c.frozenAt,containerChecked:true,allClosuresVerified:false,stateApplied:false,writerAdopted:false,persistentDataWritten:false});
        }catch(e){return fail(e,'open-frozen-timeline');}
    }
    async function read(handle,nodeId,options,windowMode){
        try{const c=views.get(handle);check(c,options?.signal);if(!c)error('OPERATION_INVALID','Owned frozen reader required');schema.id(nodeId);const budget=copyReconstructionBudget(options?.budget),opts={budget,signal:options?.signal,traceLimit:options?.traceLimit??1000,live:()=>{check(c,options?.signal);return true;}};
            const r=await (windowMode?c.repository.readReplayWindow(nodeId,opts):c.repository.reconstruct(nodeId,opts));check(c,options?.signal);if(r.ok)Object.assign(r.value,{storage:'frozen-snapshot-memory',stateApplied:false,persistentDataWritten:false,writerAdopted:false,allClosuresVerified:false});return r;
        }catch(e){return fail(e,windowMode?'read-frozen-timeline-window':'read-frozen-timeline-node');}
    }
    function release(handle){try{if(disposed||isDisposed())error('MODULE_DISPOSED','Frozen reader disposed');const c=views.get(handle);if(!c)error('OPERATION_INVALID','Owned frozen reader required');views.delete(handle);owned.delete(c);for(const m of Object.values(c.maps))m.clear();c.bySeq.clear();return ok({released:true,persistentDataDeleted:false});}catch(e){return fail(e,'release-frozen-timeline');}}
    function dispose(){disposed=true;for(const c of owned){for(const m of Object.values(c.maps))m.clear();c.bySeq.clear();}owned.clear();}
    return Object.freeze({open,readNode:(h,n,o)=>read(h,n,o,false),readWindow:(h,n,o)=>read(h,n,o,true),release,dispose});
}
