const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {webcrypto}=require('node:crypto'),{engine,run,root}=require('./engine.cjs');
function setup(){
    const e=engine();Object.assign(e.context,{testCrypto:webcrypto,TestTextEncoder:TextEncoder,TestAbortController:AbortController});
    for(const file of ['src/shared/bytes.js','src/adapters/game/native-validation.js','src/backup/repository.js'])e.run(fs.readFileSync(path.join(root,file),'utf8'));
    e.run(`host.crypto=testCrypto;host.TextEncoder=TestTextEncoder;var records=[],calls=[],fault={},bodyReads=0;
      var byteTools=createByteTools(host),profileId=host.crypto.randomUUID();
      async function sign(record){record.recordSha256=await byteTools.sha256(byteTools.bytes(JSON._real_stringify(Object.fromEntries(Object.entries(record).filter(([key])=>!['status','verifiedAt','revision','recordSha256'].includes(key))))));}
      async function seed(count,indices){for(let n=0;n<count;n++){
        const record={backupId:host.crypto.randomUUID(),schemaVersion:1,createdAt:new Date(Date.UTC(2026,9,30,0,0,n)).toISOString(),reason:'manual',profileRef:indices.includes(n)?{profileId:profileId}:null,
          status:'ready',historyCount:2,payloadBytes:100,payloadSha256:'b'.repeat(64),pinned:false,revision:1,sourceBackend:'current',attachmentState:'absent'};
        await sign(record);records.unshift(record);
      }}
      var store={async page(query,signal){calls.push(query);if(fault.cancel)fault.cancel.abort();
        const items=records.filter(record=>!query.cursor||record.createdAt<query.cursor[0]||record.createdAt===query.cursor[0]&&record.backupId<query.cursor[1]);
        const entries=items.slice(0,query.limit).map(record=>({key:[record.createdAt,record.backupId],record:record}));
        return {entries:entries,nextCursor:items.length>query.limit?entries[entries.length-1].key:null};
      },read(){bodyReads++;throw Error('Queries must not read payloads');}};
      var repo=createBackupRepository(host,store,'absent');
      var request=()=>({limit:100,profileText:profileId,reason:'manual'});`);
    return e;
}
test('unloaded oldest match is reachable past 500 scanned records; empty first batch is not whole-query exhaustion',async()=>{
    const e=setup(),r=await run(e,async function(){
        await seed(505,[0]);const first=await repo.query(request());
        const second=await repo.query(Object.assign(request(),{cursor:first.value.nextCursor}));
        return {first,second,bodyReads,calls:calls.length};
    });
    assert.equal(r.first.ok,true);assert.equal(r.first.value.scannedCount,500);assert.equal(r.first.value.entries.length,0);
    assert.equal(r.first.value.exhausted,false);assert.ok(r.first.value.nextCursor);
    assert.equal(r.second.value.scannedCount,5);assert.equal(r.second.value.entries.length,1);assert.equal(r.second.value.exhausted,true);
    assert.equal(r.second.value.entries[0].payloadSha256,'b'.repeat(64));assert.match(r.second.value.entries[0].recordSha256,/^[0-9a-f]{64}$/);
    assert.equal(r.bodyReads,0);assert.equal(r.calls,6);
});
test('filtered one-item pages continue after the last consumed key, with no duplicate or skipped matches',async()=>{
    const e=setup(),r=await run(e,async function(){
        await seed(207,[0,100,101,206]);const found=[],pages=[];let cursor=null;
        do{const page=await repo.query(Object.assign(request(),{limit:1,cursor:cursor}));if(!page.ok)return {failure:page};pages.push(page.value.scannedCount);found.push(...page.value.entries.map(entry=>entry.backupId));cursor=page.value.nextCursor;}while(cursor);
        return {found,pages,expected:records.filter(record=>record.profileRef).map(record=>record.backupId)};
    });
    assert.deepEqual([...r.found],[...r.expected]);assert.equal(new Set(r.found).size,4);assert.equal(r.pages.reduce((a,b)=>a+b,0),207);
});
test('query cursor binds normalized conditions and caller mutations cannot change an in-flight selection',async()=>{
    const e=setup(),r=await run(e,async function(){
        await seed(3,[0,2]);const input=Object.assign(request(),{limit:1}),pending=repo.query(input);input.profileText='';
        const first=await pending,changed=await repo.query(Object.assign(request(),{profileText:'',cursor:first.value.nextCursor}));
        const same=await repo.query(Object.assign(request(),{profileText:profileId.toUpperCase(),cursor:first.value.nextCursor}));
        return {first,changed,same};
    });
    assert.equal(r.first.value.entries.length,1);assert.notEqual(r.first.value.filters.profileText,'');
    assert.equal(r.changed.code,'QUERY_CHANGED');assert.equal(r.same.ok,true);assert.equal(r.same.value.entries.length,1);
});
test('corrupt nonmatching metadata and unknown records fail explicitly rather than vanish from a full-library query',async()=>{
    const e=setup(),r=await run(e,async function(){
        await seed(2,[0]);records[0].profileRef={profileId:profileId};const corrupt=await repo.query(request());
        records[0].schemaVersion=2;await sign(records[0]);const future=await repo.query(request());return {corrupt,future};
    });
    assert.equal(r.corrupt.code,'HASH_MISMATCH');assert.equal(r.future.code,'QUERY_UNSUPPORTED_RECORD');
});
test('invalid query inputs and cursors never scan the database',async()=>{
    const e=setup(),r=await run(e,async function(){
        const values=[{},Object.assign(request(),{limit:101}),Object.assign(request(),{profileText:'bad input'}),Object.assign(request(),{reason:'automatic'}),Object.assign(request(),{cursor:['not','a-cursor']}),Object.assign(request(),{unexpected:true})];
        const results=[];for(const value of values)results.push(await repo.query(value));return {results,calls:calls.length};
    });
    for(const result of r.results)assert.equal(result.code,'REQUEST_INVALID');assert.equal(r.calls,0);
});
test('cancellation before and after a readonly page never returns a misleading successful partial query',async()=>{
    const e=setup(),r=await run(e,async function(){
        await seed(2,[0]);const before=new TestAbortController();before.abort();const first=await repo.query(request(),{signal:before.signal}),beforeCalls=calls.length;
        const during=new TestAbortController();fault.cancel=during;const second=await repo.query(request(),{signal:during.signal});return {first,beforeCalls,second};
    });
    assert.equal(r.first.code,'CANCELLED');assert.equal(r.beforeCalls,0);assert.equal(r.second.code,'CANCELLED');assert.equal(r.second.value,undefined);
});
