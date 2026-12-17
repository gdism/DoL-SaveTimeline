const {test}=require('node:test');
const assert=require('node:assert/strict');
const {webcrypto}=require('node:crypto');
const fs=require('node:fs'),path=require('node:path');
const {engine,run,root}=require('./engine.cjs');
function setup(mode='absent'){
    const e=engine();
    Object.assign(e.context,{testCrypto:webcrypto,TestTextEncoder:TextEncoder,TestAbortController:AbortController,TestBlob:Blob});
    for(const file of ['src/shared/bytes.js','src/adapters/game/native-validation.js','src/backup/repository.js','src/backup/operation-audit.js','src/backup/services.js'])e.run(fs.readFileSync(path.join(root,file),'utf8'));
    e.run(`host.crypto=testCrypto;host.TextEncoder=TestTextEncoder;host.AbortController=TestAbortController;host.Blob=TestBlob;
        var records=new Map(),requests=new Map(),fault={};
        var copy=v=>v==null?v:dataTools.parse(dataTools.stringify(v));
        var driver={
          async stage(snapshot,signal){
            if(signal?.aborted)throw Object.assign(new Error('cancelled'),{code:'CANCELLED'});
            if(fault.quota)throw Object.assign(new Error('full'),{name:'QuotaExceededError'});
            if(fault.domAbort)throw Object.assign(new Error('native abort'),{name:'AbortError',code:20});
            const old=requests.get(snapshot.record.requestId);
            if(old){if(old.record.requestFingerprint!==snapshot.record.requestFingerprint)throw Object.assign(new Error('conflict'),{code:'WRITE_CONFLICT'});return copy(old);}
            records.set(snapshot.record.backupId,copy(snapshot));requests.set(snapshot.record.requestId,records.get(snapshot.record.backupId));
            if(fault.cancelAtStage)fault.controller.abort();
            if(fault.afterStage)fault.afterStage();
            return copy(snapshot);
          },
          async read(id){
            const value=copy(records.get(id));
            if(value&&fault.corrupt)value.payload.text+='AAAA';
            return value;
          },
          async publish(expected,signal){
            if(signal?.aborted)throw Object.assign(new Error('cancelled'),{code:'CANCELLED'});
            if(fault.publishConflict)throw Object.assign(new Error('changed'),{code:'WRITE_CONFLICT'});
            const value=records.get(expected.record.backupId);
            if(value.record.status==='staged'){value.record.status=value.record.attachmentState==='absent'?'ready':'pending-attachment';value.record.revision=1;value.record.verifiedAt=new Date().toISOString();}
            if(fault.cancelAfterPublish)fault.controller.abort();
            if(fault.corruptAfterPublish)fault.corrupt=true;
            return copy(value);
          },
          async page(query){
            const values=[...records.values()].sort((a,b)=>b.record.createdAt.localeCompare(a.record.createdAt)||b.record.backupId.localeCompare(a.record.backupId));
            return {entries:values.slice(0,query.limit).map(v=>({key:[v.record.createdAt,v.record.backupId],record:copy(v.record)})),nextCursor:null};
          }
        };
        var repo=createBackupRepository(host,driver,${JSON.stringify(mode)});
        State.create('one');State.variables.value=42;State.create('two');
        var capture=codec.captureCurrent({historyDepth:'all'});
        var input={requestId:host.crypto.randomUUID(),text:capture.value.text,profileRef:null,sourceBackend:'import',captureRevision:'a'.repeat(64)};
    `);
    return e;
}
test('verified save commits once, survives repository recreation and binds all immutable metadata',async()=>{
    const e=setup();
    const r=await run(e,async function(){
        const first=await repo.save(input);
        const retry=await repo.save({captureRevision:input.captureRevision,sourceBackend:input.sourceBackend,profileRef:null,text:input.text,requestId:input.requestId});
        const recreated=createBackupRepository(host,driver,'absent');
        const read=await recreated.read(first.value.backupId);
        const list=await recreated.list({limit:10});
        const stored=records.get(first.value.backupId);stored.record.historyCount=999;
        const badMetadata=await recreated.read(first.value.backupId);
        return {first,retry,read,list,badMetadata,count:records.size};
    });
    assert.equal(r.first.ok,true,JSON.stringify(r.first));
    assert.equal(r.first.value.status,'ready');assert.equal(r.retry.value.backupId,r.first.value.backupId);
    assert.equal(r.read.value.text,e.run('input.text'));assert.equal(r.count,1);
    assert.equal(r.list.value.entries[0].verification,'read-required');assert.equal(r.badMetadata.code,'HASH_MISMATCH');
});
test('same request changed content conflicts and caller mutations cannot change a frozen request',async()=>{
    const e=setup();
    const r=await run(e,async function(){
        const original=input.text;
        const pending=repo.save(input);input.sourceBackend='current';
        const first=await pending;
        const changed=await repo.save(input);
        return {first,changed,count:records.size,original};
    });
    assert.equal(r.first.ok,true);assert.equal(r.first.value.sourceBackend,'import');
    assert.equal(r.changed.code,'WRITE_CONFLICT');assert.equal(r.count,1);
});
test('quota or pre-write cancellation leaves no ready record',async()=>{
    for(const kind of ['quota','cancel']){
        const e=setup();e.context.failureKind=kind;
        const r=await run(e,async function(){
            const controller=new TestAbortController();
            if(failureKind==='quota')fault.quota=true;else controller.abort();
            const result=await repo.save(input,{signal:controller.signal});return {result,count:records.size};
        });
        assert.equal(r.result.code,kind==='quota'?'QUOTA_EXCEEDED':'CANCELLED');assert.equal(r.count,0);
    }
});
test('cancelled staged record is retained and explicit same-request retry resumes it without duplication',async()=>{
    const e=setup();
    const r=await run(e,async function(){
        fault.controller=new TestAbortController();fault.cancelAtStage=true;
        const cancelled=await repo.save(input,{signal:fault.controller.signal});
        const staged=await repo.list({limit:10});
        const blocked=await repo.read(staged.value.entries[0].backupId);
        fault.cancelAtStage=false;
        const resumed=await createBackupRepository(host,driver,'absent').save(input);
        return {cancelled,staged,blocked,resumed,count:records.size};
    });
    assert.equal(r.cancelled.code,'CANCELLED');assert.equal(r.staged.value.entries[0].status,'staged');
    assert.equal(r.blocked.code,'RECOVERY_PENDING');assert.equal(r.resumed.ok,true);assert.equal(r.count,1);
});
test('corrupt readback and publication conflict retain staged data rather than claim success',async()=>{
    for(const kind of ['corrupt','publishConflict']){
        const e=setup();e.context.failureKind=kind;
        const r=await run(e,async function(){
            fault[failureKind]=true;
            const result=await repo.save(input);return {result,status:[...records.values()][0].record.status};
        });
        assert.equal(r.result.ok,false);assert.equal(r.status,'staged');
    }
});
test('cancel after verified commit reports committed success; bad post-commit read reports recovery pending',async()=>{
    for(const kind of ['cancelAfterPublish','corruptAfterPublish']){
        const e=setup();e.context.failureKind=kind;
        const r=await run(e,async function(){
            fault.controller=new TestAbortController();fault[failureKind]=true;
            return await repo.save(input,{signal:fault.controller.signal});
        });
        if(kind==='cancelAfterPublish'){
            assert.equal(r.ok,true);assert.equal(r.warnings.some(w=>w.code==='CANCEL_AFTER_COMMIT'),true);
        }else{assert.equal(r.code,'RECOVERY_PENDING');assert.equal(r.details.committed,true);}
    }
});
test('combined mode preserves native payload as pending attachment and exports its normal save',async()=>{
    const e=setup('required-unavailable');
    const r=await run(e,async function(){
        const saved=await repo.save(input),read=await repo.read(saved.value.backupId);
        return {saved,read};
    });
    assert.equal(r.saved.ok,true);assert.equal(r.saved.value.status,'pending-attachment');
    assert.equal(r.saved.warnings.some(w=>w.code==='ATTACHMENT_INCOMPLETE'),true);assert.equal(r.read.ok,true);
});
test('invalid schema, source request or page bounds never writes',async()=>{
    const e=setup();
    const r=await run(e,async function(){
        const unsupported=await repo.save(Object.assign({},input,{baselineId:'not-authorized-by-this-api'}));
        const invalidText=await repo.save(Object.assign({},input,{text:'broken'}));
        const badPage=await repo.list({limit:101});
        const badRef=await repo.save(Object.assign({},input,{sourceBackend:'idb',sourceSlotRef:{backend:'idb',kind:'manual',id:'0'}}));
        const badRevision=await repo.save(Object.assign({},input,{captureRevision:[input.captureRevision]}));
        return {unsupported,invalidText,badPage,badRef,badRevision,count:records.size};
    });
    assert.equal(r.unsupported.code,'REQUEST_INVALID');assert.equal(r.invalidText.ok,false);assert.equal(r.badPage.ok,false);assert.equal(r.badRef.code,'REQUEST_INVALID');assert.equal(r.badRevision.code,'REQUEST_INVALID');assert.equal(r.count,0);
});
test('native export respects explicit denial and tolerates unavailable activation, returns initiation only and releases all owned URLs',async()=>{
    const e=setup();
    const r=await run(e,async function(){
        const saved=await repo.save(input);
        const urls=new Set(),actions={clicks:0};
        host.URL={createObjectURL:()=>{const v='blob:'+host.crypto.randomUUID();urls.add(v);return v;},revokeObjectURL:v=>urls.delete(v)};
        host.navigator={userActivation:{isActive:false}};
        host.document={body:{appendChild(){}},createElement:()=>({click(){actions.clicks++;},remove(){}})};
        // Inject the fault-capable driver instead of pretending a memory test proves native IDB.
        globalThis.createBackupStore=()=>driver;
        const services=createBackupServices(host,'backup-only');
        const prepared=await services.prepare(saved.value.backupId);
        const denied=services.download(prepared.value.handle);
        host.navigator.userActivation.isActive=true;
        const requested=services.download(prepared.value.handle);
        delete host.navigator.userActivation;
        const unsupported=services.download(prepared.value.handle);
        for(let n=0;n<3;n++)await services.prepare(saved.value.backupId);
        const bounded=await services.prepare(saved.value.backupId);
        services.dispose();
        const after=await services.prepare(saved.value.backupId);
        return {prepared,denied,requested,unsupported,bounded,after,remaining:urls.size,clicks:actions.clicks};
    });
    assert.equal(r.prepared.ok,true,JSON.stringify(r.prepared));assert.equal(r.denied.code,'USER_ACTION_REQUIRED');
    assert.equal(r.requested.value.status,'download-requested');assert.equal(r.requested.value.diskConfirmed,false);
    assert.equal(r.unsupported.value.diskConfirmed,false);assert.equal(r.clicks,2);assert.equal(r.bounded.code,'EXPORT_LIMIT');assert.equal(r.remaining,0);assert.equal(r.after.code,'MODULE_DISPOSED');
});
test('disposing the module after staging aborts publication and DOM numeric error codes are normalized',async()=>{
    const e=setup();
    const r=await run(e,async function(){
        globalThis.createBackupStore=()=>driver;
        const services=createBackupServices(host,'backup-only');
        fault.afterStage=()=>services.dispose();
        const result=await services.save(input);
        fault.afterStage=null;fault.domAbort=true;
        const nativeFailure=await repo.save(Object.assign({},input,{requestId:host.crypto.randomUUID()}));
        return {result,nativeFailure,status:[...records.values()][0].record.status};
    });
    assert.equal(r.result.code,'CANCELLED');assert.equal(r.status,'staged');
    assert.equal(r.nativeFailure.code,'BACKUP_STORAGE_FAILED');
});
test('valid native save larger than ordinary config JSON limit is stored and read intact',async()=>{
    const e=setup();
    let seed=123456789, chunks=[];
        for(let part=0;part<20;part++){
            const codes=[];
            for(let n=0;n<30000;n++){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;codes.push(0xe000+(seed>>>0)%8192);}
            chunks.push(String.fromCharCode(...codes));
        }
    e.context.fixtureText=chunks.join('');
    run(e,function(){
        const encoded=codec.encode({id:Config.saves.id,state:{index:0,history:[{title:'large',variables:{blob:fixtureText}}]}},Story.domId);
        if(!encoded.ok)throw Error(JSON.stringify(encoded));
        input.text=encoded.value.text;
    });
    const r=await run(e,async function(){
        const saved=await repo.save(input);
        const read=saved.ok?await repo.read(saved.value.backupId):null;
        return {encodedOk:true,length:input.text.length,saved,readOk:read?.ok,equal:read?.value.text===input.text};
    });
    assert.equal(r.encodedOk,true,JSON.stringify(r));assert.equal(r.length>1048576,true);
    assert.equal(r.saved.ok,true,JSON.stringify(r.saved));assert.equal(r.readOk&&r.equal,true);
});
test('native delta is validated by reconstruction with a cumulative expansion bound before any write',async()=>{
    const e=setup();
    const r=await run(e,async function(){
        const valid={id:Config.saves.id,state:{index:1,delta:[{title:'one',variables:{value:1}},{variables:{value:[2,2]}}]}};
        input.text=codec.encodeNativeEnvelope(valid,Story.domId).value.text;
        const good=await repo.save(input);
        input.requestId=host.crypto.randomUUID();
        valid.state.delta[1]={variables:[2,[]]};
        input.text=codec.encodeNativeEnvelope(valid,Story.domId).value.text;
        const malformed=await repo.save(input);
        input.requestId=host.crypto.randomUUID();
        valid.state={index:599,delta:[{title:'large',variables:{blob:'x'.repeat(65536)}},...Array(599).fill(null)]};
        input.text=codec.encodeNativeEnvelope(valid,Story.domId).value.text;
        const expanded=await repo.save(input);
        return {good,malformed,expanded,count:records.size};
    });
    assert.equal(r.good.ok,true,JSON.stringify(r.good));assert.equal(r.malformed.code,'SAVE_FORMAT_INVALID');
    assert.equal(r.expanded.code,'SAVE_EXPANSION_LIMIT');assert.equal(r.count,1);
});

function pinSetup(){
    const e=setup();e.run(`driver.replaceRecord=async(expected,next,signal)=>{
      if(fault.beforePin)fault.beforePin();
      if(signal?.aborted)throw Object.assign(new Error('cancelled'),{code:'CANCELLED'});
      const current=records.get(expected.record.backupId);
      if(!current||dataTools.stringify(current.record)!==dataTools.stringify(expected.record)||dataTools.stringify(current.payload)!==dataTools.stringify(expected.payload))throw Object.assign(new Error('changed'),{code:'WRITE_CONFLICT'});
      current.record=copy(next);
      if(fault.afterPin)fault.afterPin();
      return copy(next);
    };`);return e;
}
test('pin/unpin preserves payload and publication status and original save retry does not reset it',async()=>{
    const e=pinSetup(),r=await run(e,async function(){
        const saved=await repo.save(input),id=saved.value.backupId,before=dataTools.stringify(records.get(id).payload);
        const pin=await repo.pin({backupId:id,expectedRevision:1,pinned:true});
        const retry=await repo.save(input),list=await repo.list({limit:10});
        const unpin=await repo.pin({backupId:id,expectedRevision:2,pinned:false});
        const recreated=createBackupRepository(host,driver,'absent'),read=await recreated.read(id);
        return {pin,retry,list,unpin,read,payloadUnchanged:before===dataTools.stringify(records.get(id).payload)};
    });
    assert.equal(r.pin.ok,true,JSON.stringify(r.pin));assert.equal(r.pin.value.pinned,true);assert.equal(r.pin.value.revision,2);
    assert.equal(r.retry.value.pinned,true);assert.equal(r.list.value.entries[0].revision,2);assert.equal(r.list.value.entries[0].reason,'manual');
    assert.equal(r.unpin.value.revision,3);assert.equal(r.read.value.record.pinned,false);assert.equal(r.payloadUnchanged,true);
});
test('pin requires exact current revision and no-op keeps the existing revision',async()=>{
    const e=pinSetup(),r=await run(e,async function(){
        const saved=await repo.save(input),id=saved.value.backupId;
        const noop=await repo.pin({backupId:id,expectedRevision:1,pinned:false});
        const pinned=await repo.pin({backupId:id,expectedRevision:1,pinned:true});
        const stale=await repo.pin({backupId:id,expectedRevision:1,pinned:false});
        const invalid=await repo.pin({backupId:id,expectedRevision:2,pinned:'true'});
        return {noop,pinned,stale,invalid};
    });
    assert.equal(r.noop.value.revision,1);assert.equal(r.pinned.value.revision,2);
    assert.equal(r.stale.code,'WRITE_CONFLICT');assert.equal(r.invalid.code,'REQUEST_INVALID');
});
test('pin CAS rejects changes to metadata or payload after verification',async()=>{
    for(const kind of ['metadata','payload']){
        const e=pinSetup();e.context.pinConflictKind=kind;
        const r=await run(e,async function(){
            const saved=await repo.save(input),id=saved.value.backupId;
            fault.beforePin=()=>{const item=records.get(id);if(pinConflictKind==='metadata')item.record.revision++;else item.payload.text+='AAAA';};
            const result=await repo.pin({backupId:id,expectedRevision:1,pinned:true});
            return {result,pinned:records.get(id).record.pinned};
        });
        assert.equal(r.result.code,'WRITE_CONFLICT');assert.equal(r.pinned,false);
    }
});
test('pin cancellation before commit leaves metadata and after commit reports a verified warning',async()=>{
    const e=pinSetup(),r=await run(e,async function(){
        const saved=await repo.save(input),id=saved.value.backupId,controller=new TestAbortController();controller.abort();
        const before=await repo.pin({backupId:id,expectedRevision:1,pinned:true},{signal:controller.signal});
        const during=new TestAbortController();fault.beforePin=()=>during.abort();
        const aborted=await repo.pin({backupId:id,expectedRevision:1,pinned:true},{signal:during.signal});fault.beforePin=null;
        const after=new TestAbortController();fault.afterPin=()=>after.abort();
        const committed=await repo.pin({backupId:id,expectedRevision:1,pinned:true},{signal:after.signal});
        return {before,aborted,committed};
    });
    assert.equal(r.before.code,'CANCELLED');assert.equal(r.aborted.code,'CANCELLED');
    assert.equal(r.committed.ok,true);assert.equal(r.committed.value.revision,2);assert.equal(r.committed.warnings.some(w=>w.code==='CANCEL_AFTER_COMMIT'),true);
});
test('pin postcommit read corruption reports recovery pending, without claiming rollback',async()=>{
    const e=pinSetup(),r=await run(e,async function(){
        const saved=await repo.save(input),id=saved.value.backupId;fault.afterPin=()=>{fault.corrupt=true;};
        const result=await repo.pin({backupId:id,expectedRevision:1,pinned:true});
        return {result,pinned:records.get(id).record.pinned};
    });
    assert.equal(r.result.code,'RECOVERY_PENDING');assert.equal(r.result.details.committed,true);assert.equal(r.pinned,true);
});
test('staged or corrupt entries cannot be pinned and combined state stays pending attachment',async()=>{
    const e=pinSetup(),r=await run(e,async function(){
        fault.publishConflict=true;const staged=await repo.save(input);fault.publishConflict=false;
        const blocked=await repo.pin({backupId:staged.details.backupId,expectedRevision:1,pinned:true});
        const combined=createBackupRepository(host,driver,'required-unavailable');
        const saved=await combined.save(Object.assign({},input,{requestId:host.crypto.randomUUID()}));
        const pinned=await combined.pin({backupId:saved.value.backupId,expectedRevision:1,pinned:true});
        records.get(saved.value.backupId).record.pinned=false;
        const corrupt=await combined.pin({backupId:saved.value.backupId,expectedRevision:2,pinned:false});
        return {blocked,pinned,corrupt};
    });
    assert.equal(r.blocked.code,'RECOVERY_PENDING');assert.equal(r.pinned.value.status,'pending-attachment');assert.equal(r.corrupt.code,'HASH_MISMATCH');
});

function deleteSetup(){
    const e=pinSetup();
    e.run(`var deletions=new Map(),removeCalls=0,oldStage=driver.stage;
        driver.stage=async function(snapshot,signal){if(deletions.has(snapshot.record.requestId))throw Object.assign(Error('deleted'),{code:'BACKUP_DELETED'});return oldStage(snapshot,signal);};
        driver.remove=async function(expected,receipt,signal){
            fault.beforeDelete?.();if(signal?.aborted)throw Object.assign(Error('cancelled'),{code:'CANCELLED'});
            const current=records.get(expected.record.backupId);
            if(!current||dataTools.stringify(current.record)!==dataTools.stringify(expected.record)||dataTools.stringify(current.payload)!==dataTools.stringify(expected.payload))throw Object.assign(Error('changed'),{code:'WRITE_CONFLICT'});
            records.delete(expected.record.backupId);deletions.set(receipt.requestId,copy(receipt));removeCalls++;fault.afterDelete?.();
        };
        driver.inspectRemoval=async function(requestId){
            const receipt=copy(deletions.get(requestId));if(!receipt)return {};
            if(fault.badReceipt)receipt.deletedAt+='bad';
            const others=[...records.values()].filter(value=>value.record.payloadId===receipt.payloadId);
            return {request:{requestId:receipt.requestId,backupId:receipt.backupId,fingerprint:receipt.requestFingerprint,deletionReceipt:receipt},
                record:records.get(receipt.backupId)?.record,payload:others[0]?.payload,references:others.length,uncertainReferences:false};
        };
        function deletionInput(record){return {backupId:record.backupId,expectedRevision:record.revision,requestId:record.requestId,expectedRecordSha256:record.recordSha256};}
    `);
    return e;
}
test('verified single deletion removes the entry, is idempotent and cannot be resurrected by its original save request',async()=>{
    const e=deleteSetup(),r=await run(e,async function(){
        const saved=await repo.save(input),request=deletionInput(saved.value),removed=await repo.remove(request),retry=await repo.remove(request),resave=await repo.save(input);
        return {removed,retry,resave,count:records.size,removeCalls};
    });
    assert.equal(r.removed.ok,true,JSON.stringify(r.removed));assert.equal(r.removed.value.payloadRemoved,true);
    assert.equal(r.retry.ok,true);assert.equal(r.retry.value.alreadyDeleted,true);assert.equal(r.resave.code,'BACKUP_DELETED');assert.equal(r.count,0);assert.equal(r.removeCalls,1);
});
test('deletion rejects stale/pinned/corrupt/unknown protected metadata instead of deleting the wrong source',async()=>{
    for(const kind of ['badInput','stale','staleHash','pinned','corrupt','protected']){
        const e=deleteSetup();e.context.deleteKind=kind;
        const r=await run(e,async function(){
            const saved=await repo.save(input),request=deletionInput(saved.value),row=records.get(saved.value.backupId);
            if(deleteKind==='badInput')request.expectedRecordSha256=[request.expectedRecordSha256];
            if(deleteKind==='stale')request.expectedRevision++;
            if(deleteKind==='pinned')await repo.pin({backupId:saved.value.backupId,expectedRevision:1,pinned:true});
            if(deleteKind==='pinned'){request.expectedRevision=2;request.expectedRecordSha256=records.get(saved.value.backupId).record.recordSha256;}
            if(deleteKind==='corrupt')row.payload.text+='bad';
            if(deleteKind==='protected'||deleteKind==='staleHash'){
                if(deleteKind==='protected')row.record.baselineId='future';else row.record.captureRevision='d'.repeat(64);
                row.record.recordSha256=await createByteTools(host).sha256(new TestTextEncoder().encode(dataTools.stringify(Object.fromEntries(Object.entries(row.record).filter(([key])=>!['status','verifiedAt','revision','recordSha256'].includes(key))))));
                if(deleteKind==='protected')request.expectedRecordSha256=row.record.recordSha256;
            }
            const result=await repo.remove(request);return {result,remaining:records.size};
        });
        assert.equal(r.result.ok,false,kind);assert.equal(r.remaining,1);
        assert.equal(r.result.code,{badInput:'REQUEST_INVALID',stale:'WRITE_CONFLICT',staleHash:'WRITE_CONFLICT',pinned:'BACKUP_PINNED',corrupt:'SAVE_FORMAT_INVALID',protected:'DELETE_UNSUPPORTED'}[kind]);
    }
});
test('atomic compare, pre-cancel and late cancel preserve real deletion truth',async()=>{
    const e=deleteSetup(),r=await run(e,async function(){
        const saved=await repo.save(input),request=deletionInput(saved.value),pre=new TestAbortController();pre.abort();
        const cancelled=await repo.remove(request,{signal:pre.signal});
        fault.beforeDelete=()=>records.get(saved.value.backupId).record.revision++;const changed=await repo.remove(request);fault.beforeDelete=null;
        records.get(saved.value.backupId).record.revision--;const late=new TestAbortController();fault.afterDelete=()=>late.abort();
        const removed=await repo.remove(request,{signal:late.signal});return {cancelled,changed,removed};
    });
    assert.equal(r.cancelled.code,'CANCELLED');assert.equal(r.changed.code,'WRITE_CONFLICT');assert.equal(r.removed.ok,true);
    assert.equal(r.removed.warnings.some(w=>w.code==='CANCEL_AFTER_COMMIT'),true);
});
test('deletion postcommit corruption is recovery pending and a shared payload stays available to another backup',async()=>{
    const e=deleteSetup(),r=await run(e,async function(){
        const saved=await repo.save(input),other=await repo.save({...input,requestId:host.crypto.randomUUID()});
        const first=records.get(saved.value.backupId),second=records.get(other.value.backupId);second.record.payloadId=first.record.payloadId;second.payload=copy(first.payload);
        const retained=await repo.remove(deletionInput(saved.value));
        fault.afterDelete=()=>{fault.badReceipt=true;};
        const bad=await repo.remove(deletionInput(other.value));return {retained,bad,count:records.size};
    });
    assert.equal(r.retained.ok,true,JSON.stringify(r.retained));assert.equal(r.retained.value.payloadRemoved,false);assert.equal(r.retained.warnings.some(w=>w.code==='PAYLOAD_RETAINED'),true);
    // Changing the other record without re-signing must refuse before deletion.
    assert.equal(r.bad.code,'HASH_MISMATCH');assert.equal(r.count,1);
    const s=deleteSetup(),post=await run(s,async function(){const saved=await repo.save(input);fault.afterDelete=()=>{fault.badReceipt=true;};return await repo.remove(deletionInput(saved.value));});
    assert.equal(post.code,'RECOVERY_PENDING');assert.equal(post.details.committed,true);
});

test('batch deletion freezes explicit intents and verifies all entries including idempotent repeats',async()=>{
    const e=deleteSetup(),r=await run(e,async function(){
        const items=[];for(let i=0;i<3;i++)items.push(deletionInput((await repo.save({...input,requestId:host.crypto.randomUUID()})).value));
        const batch={items:items},original=copy(batch),pending=repo.removeBatch(batch);batch.items[1].expectedRevision=999;batch.items.pop();
        const result=await pending,repeat=await repo.removeBatch(original);return {result,repeat,removeCalls,count:records.size};
    });
    assert.equal(r.result.ok,true,JSON.stringify(r.result));assert.equal(r.result.value.total,3);assert.equal(r.result.value.verifiedDeleted,3);
    assert.equal(r.repeat.ok,true);assert.equal(r.repeat.value.outcomes.every(row=>row.result.value.alreadyDeleted),true);assert.equal(r.removeCalls,3);assert.equal(r.count,0);
});

test('batch deletion rejects duplicate, oversized and malformed requests before reading storage',async()=>{
    const e=deleteSetup(),r=await run(e,async function(){
        const saved=await repo.save(input),intent=deletionInput(saved.value);let reads=0;const original=driver.read;driver.read=async id=>{reads++;return original(id);};
        const duplicate=await repo.removeBatch({items:[copy(intent),copy(intent)]}),oversized=await repo.removeBatch({items:Array.from({length:101},()=>copy(intent))}),empty=await repo.removeBatch({items:[]}),extra=await repo.removeBatch({items:[intent],all:true}),shared=await repo.removeBatch({items:[intent,intent]});
        return {duplicate,oversized,empty,extra,shared,reads,removeCalls};
    });
    for(const key of ['duplicate','oversized','empty','extra'])assert.equal(r[key].code,'REQUEST_INVALID',key);
    assert.equal(r.shared.code,'CODEC_UNSUPPORTED_TYPE');
    assert.equal(r.reads,0);assert.equal(r.removeCalls,0);
});

test('batch preflight rejects a later pinned or corrupt source before deleting any entry',async()=>{
    for(const kind of ['pin','corrupt']){
        const e=deleteSetup();e.context.batchKind=kind;
        const r=await run(e,async function(){
            const first=await repo.save(input),second=await repo.save({...input,requestId:host.crypto.randomUUID()});let latter=second.value;
            if(batchKind==='pin')latter=(await repo.pin({backupId:latter.backupId,expectedRevision:1,pinned:true})).value;
            else records.get(latter.backupId).payload.text+='bad';
            const result=await repo.removeBatch({items:[deletionInput(first.value),deletionInput(latter)]});return {result,removeCalls,count:records.size};
        });
        assert.equal(r.result.code,'BATCH_DELETE_REJECTED');assert.equal(r.result.details.index,1);assert.equal(r.result.details.summary.unattempted,2);assert.equal(r.removeCalls,0);assert.equal(r.count,2);
    }
});

test('batch deletion stops on a concurrent later change and reports verified partial results',async()=>{
    const e=deleteSetup(),r=await run(e,async function(){
        const items=[];for(let i=0;i<3;i++)items.push(deletionInput((await repo.save({...input,requestId:host.crypto.randomUUID()})).value));
        fault.afterDelete=()=>{if(removeCalls===1)records.get(items[1].backupId).record.revision++;};
        const result=await repo.removeBatch({items:items});return {result,removeCalls,count:records.size};
    });
    assert.equal(r.result.code,'BATCH_DELETE_INCOMPLETE');assert.equal(r.result.details.cause,'WRITE_CONFLICT');
    const s=r.result.details.summary;assert.equal(s.verifiedDeleted,1);assert.equal(s.failed,1);assert.equal(s.unattempted,1);assert.equal(s.outcomes.map(row=>row.status).join(','),'deleted,failed,unattempted');assert.equal(r.count,2);
});

test('batch cancellation preserves committed truth and leaves remaining intents unattempted',async()=>{
    const e=deleteSetup(),r=await run(e,async function(){
        const items=[];for(let i=0;i<3;i++)items.push(deletionInput((await repo.save({...input,requestId:host.crypto.randomUUID()})).value));
        const pre=new TestAbortController();pre.abort();const cancelled=await repo.removeBatch({items:items},{signal:pre.signal});
        const mid=new TestAbortController();fault.afterDelete=()=>mid.abort();const result=await repo.removeBatch({items:items},{signal:mid.signal});
        fault.afterDelete=null;const last=new TestAbortController();fault.afterDelete=()=>{if(removeCalls===3)last.abort();};
        const rest=await repo.removeBatch({items:items.slice(1)},{signal:last.signal});return {cancelled,result,rest,removeCalls};
    });
    assert.equal(r.cancelled.code,'CANCELLED');assert.equal(r.cancelled.details.summary.unattempted,3);
    assert.equal(r.result.code,'CANCELLED');assert.equal(r.result.details.summary.verifiedDeleted,1);assert.equal(r.result.details.summary.unattempted,2);
    assert.equal(r.result.details.summary.outcomes[0].result.warnings.some(w=>w.code==='CANCEL_AFTER_COMMIT'),true);
    assert.equal(r.rest.ok,true);assert.equal(r.rest.warnings[0].code,'CANCEL_AFTER_COMMIT');assert.equal(r.removeCalls,3);
});

test('batch postcommit verification failure reports uncertainty and never advances to the next deletion',async()=>{
    const e=deleteSetup(),r=await run(e,async function(){
        const first=await repo.save(input),second=await repo.save({...input,requestId:host.crypto.randomUUID()});fault.afterDelete=()=>{fault.badReceipt=true;};
        const result=await repo.removeBatch({items:[deletionInput(first.value),deletionInput(second.value)]});return {result,removeCalls,count:records.size};
    });
    assert.equal(r.result.code,'BATCH_DELETE_INCOMPLETE');const s=r.result.details.summary;
    assert.equal(s.committedUnverified,1);assert.equal(s.verifiedDeleted,0);assert.equal(s.unattempted,1);assert.equal(s.outcomes[0].status,'committed-unverified');assert.equal(r.removeCalls,1);assert.equal(r.count,1);
});

test('private historical metadata listing requires chronological index coverage and forwards cancellation without payload reads',async()=>{const e=setup(),r=await run(e,async function(){let calls=[];driver.page=async(q,signal)=>{calls.push({strict:q.strictIndex,aborted:!!signal?.aborted});if(q.strictIndex)throw Object.assign(Error('missing index'),{code:'INDEX_INCOMPLETE'});return {entries:[],nextCursor:null};};const ac=new host.AbortController(),strict=await repo.list({limit:10,cursor:null},{strictIndex:true,signal:ac.signal}),normal=await repo.list({limit:10,cursor:null});ac.abort();const cancelled=await repo.list({limit:10,cursor:null},{strictIndex:true,signal:ac.signal});return {strict,normal,cancelled,calls};});assert.equal(r.strict.code,'INDEX_INCOMPLETE');assert.equal(r.normal.ok,true);assert.equal(r.cancelled.code,'CANCELLED');assert.deepEqual(Array.from(r.calls,x=>x.strict),[true,false]);});

test('normal body reads reject before IO or after IO and retain the original backup for explicit retry',async()=>{const e=setup(),r=await run(e,async function(){const saved=await repo.save(input),id=saved.value.backupId,ac=new host.AbortController(),original=driver.read;let reads=0,seen=false;driver.read=async(...a)=>{reads++;return original(...a);};ac.abort();const pre=await repo.read(id,{signal:ac.signal}),preReads=reads,mid=new host.AbortController();driver.read=async(id,signal)=>{seen=signal===mid.signal;const v=await original(id);mid.abort();return v;};const cancelled=await repo.read(id,{signal:mid.signal});driver.read=original;return {pre,preReads,seen,cancelled,retry:await repo.read(id),count:records.size};});assert.equal(r.pre.code,'CANCELLED');assert.equal(r.preReads,0);assert.equal(r.seen,true);assert.equal(r.cancelled.code,'CANCELLED');assert.equal(r.retry.ok,true);assert.equal(r.count,1);});
test('service disposal aborts an in-flight normal body read using its owned signal',async()=>{const e=setup(),r=await run(e,async function(){const saved=await repo.save(input);globalThis.createBackupStore=()=>driver;const services=createBackupServices(host,'backup-only');let entered,signal;const ready=new Promise(r=>entered=r);driver.read=async(id,s)=>{signal=s;entered();return new Promise((resolve,reject)=>s.addEventListener('abort',()=>reject(Object.assign(Error('aborted'),{code:'CANCELLED'})),{once:true}));};const pending=services.read(saved.value.backupId);await ready;services.dispose();return {result:await pending,aborted:signal.aborted,after:await services.read(saved.value.backupId),count:records.size};});assert.equal(r.result.code,'CANCELLED');assert.equal(r.aborted,true);assert.equal(r.after.code,'MODULE_DISPOSED');assert.equal(r.count,1);});

test('public backup read forwards the same optional cancellation signal',async()=>{const e=setup();e.run(fs.readFileSync(path.join(root,'src/backup/entry.js'),'utf8'));const r=await run(e,async function(){const ac=new host.AbortController();ac.abort();let same=false;const api=createBackupModule({}, {read:async(id,o)=>{same=o.signal===ac.signal;return failure(o.signal.aborted?'CANCELLED':'WRONG','read-implicit');}});return {result:await api.readImplicit('owned',{signal:ac.signal}),same};});assert.equal(r.same,true);assert.equal(r.result.code,'CANCELLED');});

test('optional current capture timestamp survives recreation, binds idempotency and metadata, and old records remain unknown',async()=>{const e=setup(),r=await run(e,async function(){const old=await repo.save(input),time='2026-11-01T00:00:00.000Z',request={...input,requestId:host.crypto.randomUUID(),sourceBackend:'current',capturedAt:time},saved=await repo.save(request),again=createBackupRepository(host,driver,'absent'),read=await again.read(saved.value.backupId),conflict=await repo.save({...request,capturedAt:'2026-11-02T00:00:00.000Z'});records.get(saved.value.backupId).record.capturedAt='2026-11-03T00:00:00.000Z';const damaged=await again.read(saved.value.backupId);return {old,saved,read,conflict,damaged};});assert.equal(r.saved.ok,true,JSON.stringify(r));assert.equal(r.read.value.record.capturedAt,'2026-11-01T00:00:00.000Z');assert.notEqual(r.saved.value.createdAt,r.saved.value.capturedAt);assert.equal(Object.hasOwn(r.old.value,'capturedAt'),false);assert.equal(r.conflict.code,'WRITE_CONFLICT');assert.equal(r.damaged.code,'HASH_MISMATCH');});
test('invalid noncanonical and noncurrent capture timestamps are refused before storage',async()=>{for(const value of [null,'invalid','2026-11-01','2026-11-01T00:00:00Z']){const e=setup();e.context.value=value;const r=await run(e,async function(){const bad=await repo.save({...input,sourceBackend:'current',capturedAt:value});return {bad,count:records.size};});assert.equal(r.bad.code,'REQUEST_INVALID');assert.equal(r.count,0);}const e=setup(),r=await run(e,async function(){return repo.save({...input,capturedAt:'2026-11-01T00:00:00.000Z'});});assert.equal(r.code,'REQUEST_INVALID');});

test('current capture timestamp is compatible with verified single deletion and the deletion receipt',async()=>{const e=deleteSetup(),r=await run(e,async function(){input.sourceBackend='current';input.capturedAt='2026-11-01T00:00:00.000Z';const saved=await repo.save(input),removed=await repo.remove(deletionInput(saved.value));return {saved,removed,count:records.size};});assert.equal(r.saved.ok,true);assert.equal(r.removed.ok,true,JSON.stringify(r));assert.equal(r.count,0);});

function completionSetup(){const e=pinSetup();e.run(`repo=createBackupRepository(host,driver,'required-unavailable');var rawReplace=driver.replaceRecord;driver.replaceRecord=async(e,n,s,check)=>{fault.beforeCompletion?.();check?.();const r=await rawReplace(e,n,s);fault.afterCompletion?.();return r;};function choose(r){return Object.fromEntries(['backupId','recordSha256','payloadSha256','revision'].map(k=>[k,r[k]]));}function ref(r){return {format:'ab2-normal-timeline-completion-v1',backupId:r.backupId,normalPayloadSha256:r.payloadSha256,wireSha256:'a'.repeat(64),wireChars:12345,attachmentRecordSha256:'b'.repeat(64)};}`);return e;}
test('private normal completion CAS binds immutable sidecar reference, survives native retry and works without rewind readers',async()=>{const e=completionSetup(),r=await run(e,async function(){const first=await repo.save(input),before=copy(records.get(first.value.backupId).payload),s=choose(first.value),completed=await repo.completeAttachment(s,ref(first.value)),record=completed.value.record,again=await repo.completeAttachment(choose(record),ref(record)),stale=await repo.completeAttachment(s,ref(record)),retry=await repo.save(input),native=await createBackupRepository(host,driver,'absent').read(record.backupId),deletion=await repo.remove({backupId:record.backupId,expectedRevision:record.revision,requestId:record.requestId,expectedRecordSha256:record.recordSha256});return {completed,again,stale,retry,native,deletion,payloadEqual:dataTools.stringify(before)===dataTools.stringify(records.get(record.backupId).payload)};});assert.equal(r.completed.ok,true,JSON.stringify(r));assert.equal(r.completed.value.record.status,'ready');assert.equal(r.completed.value.record.attachmentState,'stored-verified');assert.equal(r.completed.value.record.revision,2);assert.equal(r.again.value.alreadyComplete,true);assert.equal(r.again.value.committed,false);assert.equal(r.stale.code,'SOURCE_CHANGED');assert.equal(r.retry.value.revision,2);assert.equal(r.native.ok,true);assert.ok(r.native.warnings.some(w=>w.code==='ATTACHMENT_READ_REQUIRED'));assert.equal(r.deletion.code,'DELETE_UNSUPPORTED');assert.equal(r.payloadEqual,true);});
test('normal completion rejects precommit revision changes or priority and preserves postcommit cancellation truth',async()=>{for(const mode of ['cancel-before','priority','concurrent','cancel-after']){const e=completionSetup();e.context.completionMode=mode;const r=await run(e,async function(){const saved=await repo.save(input),s=choose(saved.value),c=new TestAbortController();if(completionMode==='cancel-before')c.abort();if(completionMode==='concurrent')fault.beforePin=()=>records.get(s.backupId).record.revision++;if(completionMode==='cancel-after')fault.afterCompletion=()=>c.abort();const result=await repo.completeAttachment(s,ref(saved.value),{signal:c.signal,check:()=>{if(completionMode==='priority')throw Object.assign(Error('priority'),{code:'OPERATION_BUSY'});}});return {result,record:records.get(s.backupId).record};});assert.equal(r.result.ok,false,mode);if(mode==='cancel-after'){assert.equal(r.result.code,'RECOVERY_PENDING');assert.equal(r.result.details.committed,true);assert.equal(r.record.attachmentState,'stored-verified');}else{assert.equal(r.result.details.committed,false);assert.equal(r.record.attachmentState,'required-unavailable');}}});
test('completion reference cannot be changed and malformed bound references fail native reads even with updated checksum',async()=>{const e=completionSetup(),r=await run(e,async function(){const first=await repo.save(input),done=await repo.completeAttachment(choose(first.value),ref(first.value)),record=done.value.record;const changed={...ref(record),wireSha256:'c'.repeat(64)},replace=await repo.completeAttachment(choose(record),changed);const actual=records.get(record.backupId).record;actual.attachmentRef.normalPayloadSha256='d'.repeat(64);const immutable=Object.fromEntries(Object.entries(actual).filter(([k])=>!['status','verifiedAt','revision','recordSha256'].includes(k)));actual.recordSha256=await createByteTools(host).sha256(host.TextEncoder?new host.TextEncoder().encode(dataTools.stringify(immutable)):null);return {replace,read:await repo.read(record.backupId)};});assert.equal(r.replace.code,'ATTACHMENT_IMMUTABLE');assert.equal(r.read.code,'SCHEMA_UNSUPPORTED');});

test('legacy migration uses explicit consent, stable requests and refuses same ID changes',async()=>{
 const e=setup();
 e.run(fs.readFileSync(path.join(root,'src/backup/legacy-store-reader.js'),'utf8'));
 const r=await run(e,async function(){
   host.StartConfig=StartConfig;host.Engine={isIdle:()=>true};
   const text=codec.captureCurrent({historyDepth:'all'}).value.text;
   const record={id:7,ts:1,days:null,passage:'two',saveName:'test',app:'1.0.0',mode:'implicit',size:text.length,text};
   host.localStorage={getItem:()=>JSON._real_stringify([record])};
   const backend='localStorage',reader=createLegacyBackupReader(host,()=>false);
   async function select(){
     const {id,recordSha256,nativeSha256}=(await reader.page({backend})).value.entries[0];
     return {backend,id,recordSha256,nativeSha256};
   }
   driver.legacyReceipt=async requestId=>{
     const record=requests.get(requestId)?.record;
     return {snapshot:record&&await driver.read(record.backupId),request:record&&{requestId,backupId:record.backupId,fingerprint:record.requestFingerprint}};
   };
   const q=await select(),blocked=await reader.migrate(q,false,repo),before=records.size;
   const initial=await reader.migrate(q,true,repo,null,true);
   fault.publishConflict=true;
   const interrupted=await reader.migrate(q,true,repo);
   fault.publishConflict=false;
   const staged=await reader.migrate(q,true,repo,null,true);
   const first=await reader.migrate(q,true,repo);
   const cold=createBackupRepository(host,driver,'required-unavailable');
   fault.quota=true;
   const again=await reader.migrate(q,true,cold);
   fault.corrupt=true;
   const damaged=await reader.migrate(q,true,cold,null,true);
   fault.corrupt=false;
   record.days=3;
   const conflict=await reader.migrate(await select(),true,repo);
   return {blocked,before,first,again,conflict,initial,interrupted,staged,damaged,count:records.size};
 });
 assert.equal(r.initial.value.status,'not-written');assert.equal(r.interrupted.ok,false);
 assert.equal(r.staged.value.status,'staged');assert.equal(r.damaged.ok,false);
 assert.equal(r.again.value.nativeBodyMigrated,true);
 assert.equal(r.blocked.code,'CONFIRMATION_REQUIRED');assert.equal(r.before,0);
 assert.equal(r.first.ok,true,JSON.stringify(r.first));assert.equal(r.again.value.backupId,r.first.value.backupId);
 assert.equal(r.conflict.code,'WRITE_CONFLICT');assert.equal(r.count,1);
});
