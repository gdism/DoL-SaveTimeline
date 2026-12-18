const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),{webcrypto,createHash}=require('node:crypto');
const {engine,run,root}=require('./engine.cjs');
function setup(){
    const e=engine();Object.assign(e.context,{testCrypto:webcrypto,TestTextEncoder:TextEncoder,TestAbortController:AbortController});
    for(const file of ['src/shared/bytes.js','src/backup/current.js','src/backup/manual.js'])e.run(fs.readFileSync(path.join(root,file),'utf8'));
    e.run(`host.crypto=testCrypto;host.TextEncoder=TestTextEncoder;host.AbortController=TestAbortController;host.Engine={isIdle:()=>true};
      State.create('one');State.variables.value=42;State.create('two');
      var requests=[],fault={},write=async(request,options)=>{
        requests.push(request);if(fault.wait)await fault.wait;
        if(fault.throw)throw Error('owned storage failure');
        if(fault.result)return fault.result;
        return ok({backupId:host.crypto.randomUUID(),status:'ready',requestId:request.requestId});
      };
      var current=createCurrentCapture(host,codec),manual=createManualCurrentBackup(host,current,{save:(r,o)=>write(r,o)});`);
    return e;
}
test('manual body is synchronously frozen before hashing; native 125-frame history and live state remain independent',async()=>{
    const e=setup(),r=await run(e,async function(){
        for(let n=State.history.length;n<125;n++){State.variables.value=n;State.create('p'+n);}
        const saved=manual.save({historyDepth:'all'});State.variables.value=999;
        const result=await saved,request=requests[0],decoded=codec.decode(request.text,Config.saves.id,Story.domId);
        return {result,request,decoded:decoded.value.envelope.state,status:manual.status(),live:State.variables.value};
    });
    assert.equal(r.result.ok,true);assert.equal(r.decoded.history.length,125);assert.equal(r.decoded.history[124].variables.value,124);
    assert.equal(r.live,999);assert.equal(r.request.profileRef,null);assert.equal(r.request.sourceBackend,'current');
    assert.equal(r.request.captureRevision,createHash('sha256').update(r.request.text).digest('hex'));
    assert.equal(r.status.value.pending,false);assert.equal(e.effects.onSave+e.effects.onLoad+e.effects.show,0);
});
test('failed storage retries identical request and payload after game advances, rather than making a new backup',async()=>{
    const e=setup(),r=await run(e,async function(){
        fault.result=failure('RECOVERY_PENDING','save-implicit',{backupId:'owned-id',committed:true});
        const first=await manual.save({historyDepth:'all'}),pending=manual.status();
        State.variables.value=999;State.create('new');const blocked=await manual.save({historyDepth:'all'});
        delete fault.result;const retry=await manual.retry();
        return {first,pending,blocked,retry,same:JSON._real_stringify(requests[0])===JSON._real_stringify(requests[1]),count:requests.length,status:manual.status()};
    });
    assert.equal(r.first.code,'RECOVERY_PENDING');assert.equal(r.first.details.committed,true);assert.equal(r.first.details.backupId,'owned-id');
    assert.equal(r.first.details.requestId,r.pending.value.requestId);assert.equal(r.blocked.code,'MANUAL_RETRY_REQUIRED');
    assert.equal(r.same,true);assert.equal(r.count,2);assert.equal(r.retry.ok,true);assert.equal(r.status.value.pending,false);
});
test('busy action rejects reentry, retries and abandonment without dropping the only frozen request',async()=>{
    const e=setup(),r=await run(e,async function(){
        let release;fault.wait=new Promise(resolve=>{release=resolve;});
        const first=manual.save({historyDepth:'all'}),second=await manual.save({historyDepth:'all'}),retry=await manual.retry(),abandon=manual.abandon(),status=manual.status();
        release();const result=await first;return {second,retry,abandon,status,result,count:requests.length};
    });
    for(const key of ['second','retry','abandon'])assert.equal(r[key].code,'MANUAL_BACKUP_BUSY');
    assert.equal(r.status.value.busy,true);assert.equal(r.result.ok,true);assert.equal(r.count,1);
});
test('invalid policy, restricted capture and cancellation before capture never create a request or write',async()=>{
    const e=setup(),r=await run(e,async function(){
        const policy=await manual.save({}),c=new TestAbortController();c.abort();
        const cancelled=await manual.save({historyDepth:'all'},{signal:c.signal});State.variables.ironmanmode=true;
        const restricted=await manual.save({historyDepth:'all'});return {policy,cancelled,restricted,status:manual.status(),count:requests.length};
    });
    assert.equal(r.policy.code,'CAPTURE_POLICY_REQUIRED');assert.equal(r.cancelled.code,'CANCELLED');assert.equal(r.restricted.code,'CAPTURE_RESTRICTED');
    assert.equal(r.status.value.pending,false);assert.equal(r.status.value.busy,false);assert.equal(r.count,0);
});
test('cancellation during hashing retains a frozen retry and makes no storage call',async()=>{
    const e=setup(),r=await run(e,async function(){
        let release;host.crypto={randomUUID:testCrypto.randomUUID.bind(testCrypto),subtle:{digest:()=>new Promise(resolve=>{release=()=>resolve(new Uint8Array(32).buffer);})}};
        const c=new TestAbortController(),first=manual.save({historyDepth:'all'},{signal:c.signal});c.abort();release();
        const result=await first,status=manual.status(),count=requests.length;host.crypto=testCrypto;
        const retried=await manual.retry();return {result,status,count,retried};
    });
    assert.equal(r.result.code,'CANCELLED');assert.equal(r.status.value.pending,true);assert.equal(r.count,0);assert.equal(r.retried.ok,true);
});
test('late cancellation preserves a verified committed result and pending-chain warning',async()=>{
    const e=setup(),r=await run(e,async function(){
        const c=new TestAbortController();write=async(request)=>{c.abort();return ok({status:'pending-attachment',requestId:request.requestId},[{code:'CANCEL_AFTER_COMMIT'},{code:'ATTACHMENT_INCOMPLETE'}]);};
        return {result:await manual.save({historyDepth:'all'},{signal:c.signal}),status:manual.status()};
    });
    assert.equal(r.result.ok,true);assert.equal(r.result.value.status,'pending-attachment');assert.equal(r.result.warnings[0].code,'CANCEL_AFTER_COMMIT');assert.equal(r.status.value.pending,false);
});
test('abandonment forgets only the in-memory request and permits a new capture; it never deletes stored data',async()=>{
    const e=setup(),r=await run(e,async function(){
        fault.throw=true;const failed=await manual.save({historyDepth:'all'}),old=manual.status(),abandoned=manual.abandon(),empty=await manual.retry();
        delete fault.throw;State.variables.value=100;const saved=await manual.save({historyDepth:'all'});
        return {failed,old,abandoned,empty,saved,newId:requests[1].requestId};
    });
    assert.equal(r.failed.code,'MANUAL_BACKUP_FAILED');assert.equal(r.abandoned.value.requestId,r.old.value.requestId);
    assert.equal(r.abandoned.value.storedDataRemoved,false);assert.equal(r.empty.code,'MANUAL_NOT_PENDING');
    assert.equal(r.saved.ok,true);assert.notEqual(r.newId,r.old.value.requestId);
});
test('dispose while hashing blocks publication and subsequent methods; hashing failures keep one retry',async()=>{
    const e=setup(),r=await run(e,async function(){
        let release;host.crypto={randomUUID:testCrypto.randomUUID.bind(testCrypto),subtle:{digest:()=>new Promise(resolve=>{release=()=>resolve(new Uint8Array(32).buffer);})}};
        const first=manual.save({historyDepth:'all'});manual.dispose();release();
        return {result:await first,status:manual.status(),again:await manual.save({historyDepth:'all'}),retry:await manual.retry(),abandon:manual.abandon(),count:requests.length};
    });
    for(const key of ['result','status','again','retry','abandon'])assert.equal(r[key].code,'MODULE_DISPOSED');assert.equal(r.count,0);
    const f=setup(),failed=await run(f,async function(){
        host.crypto={randomUUID:testCrypto.randomUUID.bind(testCrypto),subtle:{digest:async()=>{throw Error('owned hash failure');}}};
        const first=await manual.save({historyDepth:'all'});host.crypto=testCrypto;return {first,retry:await manual.retry(),requests:requests.length};
    });
    assert.equal(failed.first.code,'MANUAL_BACKUP_FAILED');assert.equal(failed.retry.ok,true);assert.equal(failed.requests,1);
});

test('capture time is fixed at synchronous capture entry and preserved across manual retries after later game steps',async()=>{const e=setup(),r=await run(e,async function(){let atEntry=null;const timed=createManualCurrentBackup(host,{capture:(p,o)=>{atEntry=new Date().toISOString();return current.capture(p,o);}},{save:(r,o)=>write(r,o)});fault.result=failure('QUOTA_EXCEEDED','save');const first=await timed.save({historyDepth:'all'}),pending=timed.status().value;State.create('later');fault.result=null;const retry=await timed.retry();return {first,retry,atEntry,pending,requests};});assert.equal(r.first.code,'QUOTA_EXCEEDED');assert.equal(r.requests.length,2);assert.equal(r.requests[0].capturedAt,r.pending.capturedAt);assert.equal(r.requests[0].capturedAt,r.requests[1].capturedAt);assert.equal(r.requests[0].requestId,r.requests[1].requestId);assert.ok(Date.parse(r.requests[0].capturedAt)<=Date.parse(r.atEntry));});

test('ordinary implicit retry keeps capture warnings and explicit tokens still bind the strict reader',async()=>{
 const e=setup(),r=await run(e,async function(){
  const ordinary=createCurrentCapture(host,codec,true);
  const save=createManualCurrentBackup(host,current,{save:write},ordinary);
  State.history[0].variables.colors=[1,,3];
  fault.throw=true;
  const failed=await save.save({historyDepth:'all'});
  fault.throw=false;delete State.history[0].variables.colors;
  const retry=await save.retry();
  const token=current.inspect().value.token;
  const bound=await save.save({historyDepth:'all',token});
  return {failed,retry,bound,same:requests[0].text===requests[1].text};
 });
 assert.equal(r.failed.ok,false);assert.ok(r.same);assert.ok(r.retry.ok);
 assert.ok(r.retry.warnings.some(w=>w.code==='NATIVE_ARRAY_PROJECTED'));
 assert.equal(r.bound.ok,true);assert.equal(r.bound.warnings.length,0);
});
