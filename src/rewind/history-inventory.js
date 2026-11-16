// Finite observations, not an atomic source snapshot or a claim that bodies were extracted.
function createHistoryInventory(host,isDisposed,getSession,realtimePending,backups){
    const schema=createTimelineSchemas(host),data=createDataTools(host.JSON),slots=createSlotReader(host),jobs=new WeakMap(),owned=new Set();let disposed=false;
    const error=(code,reason)=>failure(code,'historical-inventory',{reason:reason});
    const env=()=>({namespace:host.Config?.saves?.id,gameVersion:host.StartConfig?.version||null,engineVersion:host.engineVersion||null});
    const get=h=>!disposed&&!isDisposed()&&jobs.get(h);
    const copy=v=>schema.clone(v);
    const clear=c=>{if(c.timer!==null){host.clearTimeout(c.timer);c.timer=null;}};
    function schedule(c){if(disposed||isDisposed()||!c.processing||c.busy||c.complete||c.timer!==null)return;c.timer=host.setTimeout(()=>{c.timer=null;void pump(c);},c.budget.delayMs);}
    function stop(c,r){c.problem=r;c.processing=false;clear(c);}
    function valid(c){const s=c.session.inspect();return !disposed&&!isDisposed()&&s.ok&&!s.value.disposed&&s.value.ownerId===c.ownerId&&data.stringify(c.environment)===data.stringify(env());}
    function blocked(c){if(!host.Engine?.isIdle?.()){c.waitingFor='game';c.deferrals.game++;return true;}if(c.session.inspect().value?.activeMutation){c.waitingFor='protected-application';c.deferrals.protectedApplication++;return true;}if(realtimePending()){c.waitingFor='realtime';c.deferrals.realtime++;return true;}c.waitingFor=null;return false;}
    function append(c,row){if(c.rows.length>=c.budget.maxCandidates)throw Object.assign(Error('Explicit inventory candidate budget exceeded; remaining sources unknown'),{code:'HISTORY_BUDGET_EXCEEDED'});if(c.keys.has(row.key))throw Object.assign(Error('Duplicate or moving inventory position'),{code:'SOURCE_CHANGED'});c.keys.add(row.key);c.rows.push(row);}
    async function pump(c){
        if(disposed||isDisposed()||!c.processing||c.busy||c.complete)return;if(!valid(c)){stop(c,error('ENVIRONMENT_MISMATCH','Inventory owner/environment changed'));return;}if(blocked(c)){schedule(c);return;}c.busy=true;
        try{
            if(c.backendIndex<c.request.backends.length){
                const r=await slots.references([c.request.backends[c.backendIndex]]);if(!valid(c)||!c.processing)return;if(!r.ok){stop(c,r);return;}
                c.backends.push(...r.value.backends);c.refs.push(...r.value.references);c.backendIndex++;return;
            }
            if(c.slotIndex<c.refs.length){
                const ref=c.refs[c.slotIndex],r=await slots.read(ref);if(!valid(c)||!c.processing)return;
                const key='slot:'+ref.backend+':'+ref.kind+':'+ref.id;
                if(!r.ok)append(c,{key:key,kind:'slot',status:'failed',selection:null,problem:{code:r.code,phase:r.phase}});
                else if(r.value.status==='empty')append(c,{key:key,kind:'slot',status:'empty',selection:null,problem:null});
                else append(c,{key:key,kind:'slot',status:'readable',selection:{kind:'slot',slotRef:copy(ref),revision:r.value.revision},sha256:r.value.sha256,byteCount:r.value.byteCount,problem:null});
                c.slotIndex++;return;
            }
            if(!c.implicitDone){
                const r=await backups().list({limit:c.budget.pageSize,cursor:c.cursor},{signal:c.controller.signal});if(!valid(c)||!c.processing)return;
                if(!r.ok){c.backends.push({backend:'implicit',status:'failed',error:r});c.implicitDone=true;return;}
                if(!c.implicitStarted){c.backends.push({backend:'implicit',status:'available'});c.implicitStarted=true;}
                const rows=r.value.entries,next=r.value.nextCursor;if(!Array.isArray(rows)||rows.length>c.budget.pageSize)throw Error('Malformed normal backup page');
                // Freeze each whole page admission: an over-budget page is not partially accepted.
                if(c.rows.length+rows.length>c.budget.maxCandidates)throw Object.assign(Error('Explicit inventory budget exceeded; page not truncated'),{code:'HISTORY_BUDGET_EXCEEDED'});
                for(const row of rows){schema.id(row.backupId);const published=['ready','pending-attachment'].includes(row.status),v=published?backups().selection({backupId:row.backupId,recordSha256:row.recordSha256,payloadSha256:row.payloadSha256,revision:row.revision}):null;append(c,{key:'implicit:'+row.backupId,kind:'implicit',status:published?'read-required':row.status,selection:v?{kind:'implicit',selection:v}:null,problem:published?null:{code:row.status==='invalid'?'HASH_MISMATCH':'SOURCE_UNAVAILABLE'}});}
                if(next!==null){const token=data.stringify(next);if(c.cursors.has(token))throw Object.assign(Error('Normal backup cursor did not advance'),{code:'SOURCE_CHANGED'});c.cursors.add(token);c.cursor=copy(next);}else c.implicitDone=true;return;
            }
            c.complete=true;c.processing=false;c.completedAt=new Date().toISOString();
        }catch(e){stop(c,error(e.code||'HISTORY_INVENTORY_FAILED',e.message));}
        finally{c.busy=false;if(!valid(c)&&!disposed&&!isDisposed()&&c.processing)stop(c,error('ENVIRONMENT_MISMATCH','Environment changed during inventory read'));schedule(c);}
    }
    function start(request,budget){
        if(disposed||isDisposed())return error('MODULE_DISPOSED','Inventory disposed');
        try{
            if(!host.setTimeout||!host.clearTimeout||!host.AbortController)return error('ENGINE_UNSUPPORTED','Cancellable task scheduling unavailable');if(owned.size>=4)return error('OPERATION_BUSY','Release an owned inventory first');const r=copy(request),b=copy(budget);
            if(!r||Object.keys(r).length!==2||Object.keys(r).some(k=>!['backends','includeImplicit'].includes(k))||!Array.isArray(r.backends)||new Set(r.backends).size!==r.backends.length||r.backends.some(x=>!['idb','legacy'].includes(x))||typeof r.includeImplicit!=='boolean'||!r.backends.length&&!r.includeImplicit)throw Error('Explicit native backends and optional normal backup source required');
            const keys=['maxCandidates','pageSize','delayMs'];if(!b||Object.keys(b).length!==3||Object.keys(b).some(k=>!keys.includes(k))||keys.some(k=>!Number.isSafeInteger(b[k]))||b.maxCandidates<1||b.maxCandidates>20000||b.pageSize<1||b.pageSize>100||b.delayMs<1||b.delayMs>60000)throw Error('Explicit finite inventory budget required');
            const s=getSession();if(!s.ok)return s;const owner=s.value.inspect();if(!owner.ok||owner.value.disposed)return error('MODULE_DISPOSED','Inventory owner unavailable');const h=Object.freeze({inventoryCapabilityId:host.crypto.randomUUID()}),c={handle:h,session:s.value,ownerId:owner.value.ownerId,request:r,budget:b,environment:env(),rows:[],keys:new Set(),refs:[],backendIndex:0,slotIndex:0,backends:[],cursor:null,cursors:new Set(),implicitStarted:false,implicitDone:!r.includeImplicit,processing:true,busy:false,complete:false,problem:null,timer:null,controller:new host.AbortController(),waitingFor:null,deferrals:{game:0,protectedApplication:0,realtime:0},startedAt:new Date().toISOString(),completedAt:null};jobs.set(h,c);owned.add(c);schedule(c);return ok({inventory:h,defaultStartup:false,bodyTextRetained:false});
        }catch(e){return error('REQUEST_INVALID',e.message);}
    }
    function missingImplicit(c){return c.complete&&!c.implicitStarted&&c.request.includeImplicit&&c.backends.some(b=>b.backend==='implicit'&&b.status==='failed'&&b.error?.code==='HISTORICAL_SOURCE_UNAVAILABLE')&&c.backends.every(b=>b.status==='available'||b.backend==='implicit'&&b.error?.code==='HISTORICAL_SOURCE_UNAVAILABLE')&&c.rows.every(r=>!r.problem);}
    function inspect(h){const c=get(h);return c?ok({complete:c.complete,processing:c.processing,inFlight:c.busy,problem:c.problem?{code:c.problem.code,phase:c.problem.phase,details:Object.assign({},c.problem.details)}:null,environment:copy(c.environment),request:copy(c.request),budget:copy(c.budget),observed:c.rows.length,readable:c.rows.filter(r=>!!r.selection).length,failed:c.rows.filter(r=>r.problem).length,empty:c.rows.filter(r=>r.status==='empty').length,backends:c.backends.map(b=>copy(b)),readableCoverageComplete:missingImplicit(c),coverageGaps:missingImplicit(c)?[{backend:'implicit',code:'HISTORICAL_SOURCE_UNAVAILABLE',readable:false}]:[],coverageComplete:c.complete&&c.backends.every(b=>b.status==='available')&&c.rows.every(r=>!r.problem),waitingFor:c.waitingFor,deferrals:Object.assign({},c.deferrals),startedAt:c.startedAt,completedAt:c.completedAt,bodyTextRetained:false,atomicSnapshot:false,defaultStartup:false}):error('OPERATION_INVALID','Owned inventory capability required');}
    function page(h,query){const c=get(h);if(!c)return error('OPERATION_INVALID','Owned inventory capability required');try{const q=copy(query);if(!q||Object.keys(q).length!==2||Object.keys(q).some(k=>!['offset','limit'].includes(k))||!Number.isSafeInteger(q.offset)||q.offset<0||q.offset>c.rows.length||!Number.isSafeInteger(q.limit)||q.limit<1||q.limit>100)throw Error('Explicit offset and limit 1..100 required');const end=Math.min(c.rows.length,q.offset+q.limit);return ok({entries:c.rows.slice(q.offset,end).map(copy),nextOffset:end<c.rows.length?end:null,observed:c.rows.length,complete:c.complete});}catch(e){return error('REQUEST_INVALID',e.message);}}
    function cancel(h){const c=get(h);if(!c)return error('OPERATION_INVALID','Owned inventory capability required');c.processing=false;c.controller.abort();clear(c);return ok({cancelRequested:true,inFlight:c.busy,observationsRetained:true,storedDataDeleted:false});}
    function release(h){const c=get(h);if(!c)return error('OPERATION_INVALID','Owned inventory capability required');if(c.busy)return error('OPERATION_BUSY','Observe read completion before releasing inventory');cancel(h);jobs.delete(h);owned.delete(c);c.rows=[];c.refs=[];return ok({released:true,storedDataDeleted:false});}
    function compare(before,after,query){
        const a=get(before),b=get(after);if(!a||!b)return error('OPERATION_INVALID','Two owned inventory capabilities required');
        if(!a.complete||!b.complete||a.busy||b.busy)return error('OPERATION_BUSY','Both inventory scans must finish before comparison');
        if(data.stringify(a.environment)!==data.stringify(b.environment))return error('ENVIRONMENT_MISMATCH','Inventories describe different environments');
        if(a.request.includeImplicit!==b.request.includeImplicit||data.stringify([...a.request.backends].sort())!==data.stringify([...b.request.backends].sort()))return error('SOURCE_SCOPE_MISMATCH','Inventories must explicitly cover the same source backends');
        try{
            const q=copy(query);if(!q||Object.keys(q).length!==3||Object.keys(q).some(k=>!['offset','limit','includeUnchanged'].includes(k))||!Number.isSafeInteger(q.offset)||q.offset<0||!Number.isSafeInteger(q.limit)||q.limit<1||q.limit>100||typeof q.includeUnchanged!=='boolean')throw Error('Explicit comparison offset, limit 1..100 and includeUnchanged required');
            const amap=new Map(a.rows.map(r=>[r.key,r])),bmap=new Map(b.rows.map(r=>[r.key,r])),counts={added:0,removed:0,changed:0,unchanged:0,unknown:0},entries=[];
            const available=(c,key)=>c.backends.some(r=>r.backend===(key.startsWith('implicit:')?'implicit':key.split(':')[1])&&r.status==='available');
            for(const key of [...new Set([...amap.keys(),...bmap.keys()])].sort()){
                const old=amap.get(key)||null,current=bmap.get(key)||null;let state;
                if(!available(a,key)||!available(b,key)||old?.problem||current?.problem)state='unknown';
                else if(old?.selection&&current?.selection)state=data.stringify(old.selection)===data.stringify(current.selection)?'unchanged':'changed';
                else if(current?.selection)state='added';else if(old?.selection)state='removed';else state='unchanged';
                counts[state]++;if(q.includeUnchanged||state!=='unchanged')entries.push({key:key,state:state,before:old?copy(old):null,after:current?copy(current):null,sourceIdentityAuthenticated:false});
            }
            if(q.offset>entries.length)throw Error('Comparison offset beyond observations');const end=Math.min(entries.length,q.offset+q.limit);
            return ok({entries:entries.slice(q.offset,end),nextOffset:end<entries.length?end:null,counts:counts,total:entries.length,coverageKnown:a.backends.every(r=>r.status==='available')&&b.backends.every(r=>r.status==='available')&&counts.unknown===0,environment:copy(a.environment),backendObservations:{before:a.backends.map(copy),after:b.backends.map(copy)},atomicSnapshot:false,automaticActions:false});
        }catch(e){return error('REQUEST_INVALID',e.message);}
    }
    // Private immutable metadata lease; not exported by the public module. No native body is retained.
    function acquire(h,options){const c=get(h);if(!c)return error('OPERATION_INVALID','Owned inventory required');let allow=false;if(options!==undefined){try{const v=copy(options);if(!v||Object.keys(v).length!==1||v.allowUnavailableImplicit!==true)return error('REQUEST_INVALID','Exact readable-scope option required');allow=true;}catch(e){return error('REQUEST_INVALID',e.message);}}const status=inspect(h);if(!status.value.complete||!status.value.coverageComplete&&!(allow&&missingImplicit(c))||c.busy)return error('INVENTORY_INCOMPLETE','Complete inventory or explicit verified readable scope required');const rows=c.rows;return ok(Object.freeze({environment:copy(c.environment),coverageComplete:status.value.coverageComplete,coverageGaps:copy(status.value.coverageGaps),total:rows.length,page:(offset,limit)=>rows.slice(offset,offset+limit).map(copy)}));}
    function dispose(){if(disposed)return;for(const c of owned){cancel(c.handle);jobs.delete(c.handle);}owned.clear();disposed=true;}
    return Object.freeze({start:start,inspect:inspect,page:page,compare:compare,acquire:acquire,cancel:cancel,release:release,dispose:dispose});
}
