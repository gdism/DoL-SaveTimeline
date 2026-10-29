const {test}=require('node:test');
const assert=require('node:assert/strict');
const {webcrypto}=require('node:crypto');
const fs=require('node:fs'),path=require('node:path');
const {engine,run,root}=require('./engine.cjs');
function setup(mode='absent'){
    const e=engine();
    Object.assign(e.context,{testCrypto:webcrypto,TestTextEncoder:TextEncoder,TestAbortController:AbortController,TestBlob:Blob});
    for(const file of ['src/shared/bytes.js','src/adapters/game/native-validation.js','src/backup/repository.js','src/backup/services.js'])e.run(fs.readFileSync(path.join(root,file),'utf8'));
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
            value.record.status=value.record.attachmentState==='absent'?'ready':'pending-attachment';value.record.revision=1;value.record.verifiedAt=new Date().toISOString();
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
test('native export requires user activation, returns initiation only and releases all owned URLs',async()=>{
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
        for(let n=0;n<3;n++)await services.prepare(saved.value.backupId);
        const bounded=await services.prepare(saved.value.backupId);
        services.dispose();
        const after=await services.prepare(saved.value.backupId);
        return {prepared,denied,requested,bounded,after,remaining:urls.size,clicks:actions.clicks};
    });
    assert.equal(r.prepared.ok,true,JSON.stringify(r.prepared));assert.equal(r.denied.code,'USER_ACTION_REQUIRED');
    assert.equal(r.requested.value.status,'download-requested');assert.equal(r.requested.value.diskConfirmed,false);
    assert.equal(r.clicks,1);assert.equal(r.bounded.code,'EXPORT_LIMIT');assert.equal(r.remaining,0);assert.equal(r.after.code,'MODULE_DISPOSED');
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
    const r=await run(e,async function(){
        let seed=123456789, chunks=[];
        for(let part=0;part<20;part++){
            const codes=[];
            for(let n=0;n<30000;n++){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;codes.push(0xe000+(seed>>>0)%8192);}
            chunks.push(String.fromCharCode(...codes));
        }
        const encoded=codec.encode({id:Config.saves.id,state:{index:0,history:[{title:'large',variables:{blob:chunks.join('')}}]}},Story.domId);
        if(!encoded.ok)return {encoded};
        input.text=encoded.value.text;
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
