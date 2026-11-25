const {test}=require('node:test'),assert=require('node:assert/strict');
const {webcrypto}=require('node:crypto'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
function setup(){
    const context=vm.createContext({testCrypto:webcrypto,TestTextEncoder:TextEncoder,TestAbortController:AbortController});
    for(const file of ['src/shared/result.js','src/shared/data.js','src/shared/bytes.js','src/backup/continuity.js','src/backup/first-export-state.js'])
        vm.runInContext(fs.readFileSync(path.join(__dirname,'..',file),'utf8'),context);
    vm.runInContext(`var host={JSON,crypto:testCrypto,TextEncoder:TestTextEncoder,Config:{saves:{id:'dol'}}};
        var data=createDataTools(JSON), rows=new Map(), fault={}, reads=0, writes=0;
        var clone=v=>v===undefined?undefined:data.parse(data.stringify(v));
        var driver={
            async read(id,signal){reads++;if(signal?.aborted)throw Object.assign(Error('cancelled'),{code:'CANCELLED'});
                const row=clone(rows.get(id));if(fault.badRead&&row)row.sha256='0'.repeat(64);return row;},
            async replace(id,row,expected,signal,check){
                if(signal?.aborted)throw Object.assign(Error('cancelled'),{code:'CANCELLED'});
                check?.();
                if(fault.race)rows.set(id,clone(fault.race));
                if(fault.quota)throw Object.assign(Error('full'),{name:'QuotaExceededError'});
                const same=(a,b)=>JSON.stringify(a??null)===JSON.stringify(b??null),current=rows.get(id);
                if(same(current,row))return {committed:false};
                if(!same(current,expected))throw Object.assign(Error('changed'),{code:'WRITE_CONFLICT'});
                if(row===null)rows.delete(id);else rows.set(id,clone(row));writes++;
                if(fault.cancelAfterCommit)fault.controller.abort();
                if(fault.badAfterReplace)fault.badRead=true;
                return {committed:true};
            },
            async insert(row,signal){
                if(signal?.aborted)throw Object.assign(Error('cancelled'),{code:'CANCELLED'});
                if(fault.quota)throw Object.assign(Error('full'),{name:'QuotaExceededError'});
                if(fault.domAbort)throw Object.assign(Error('abort'),{name:'AbortError',code:20});
                const existing=rows.get(row.gameId);if(existing!==undefined)return {created:false,row:clone(existing)};
                rows.set(row.gameId,clone(row));writes++;
                if(fault.cancelAfterCommit)fault.controller.abort();
                return {created:true,row:clone(row)};
            }
        };
        var state=createFirstExportState(host,driver);
        var record={formatVersion:1,gameId:'dol',firstExport:{answer:'dismissed',answeredAt:'2026-10-30T16:00:00.000Z',modVersion:'0.1',saveMechanism:null}};
    `,context);
    return {run(code){return vm.runInContext(code,context);}};
}
test('absent means unrecorded; construction does not touch storage or invent a first-use decision',async()=>{
    const e=setup();assert.equal(e.run('reads+writes'),0);
    const r=await e.run('state.read()');assert.equal(r.ok,true);assert.equal(r.value.state,'unrecorded');
    assert.equal(r.value.record,null);assert.equal(r.value.revision,null);assert.equal(e.run('writes'),0);
    assert.equal(Object.hasOwn(r.value,'shouldAsk'),false);
});
test('actual dismissal freezes, commits, verifies and survives instance recreation as a portable record',async()=>{
    const e=setup();
    const r=await e.run(`(async()=>{const pending=state.remember(record);record.firstExport.answer='accepted';
        const saved=await pending,recreated=createFirstExportState(host,driver),read=await recreated.read();
        return {saved,read,frozen:Object.isFrozen(read.value.record)&&Object.isFrozen(read.value.record.firstExport),writes,reads};})()`);
    assert.equal(r.saved.ok,true,JSON.stringify(r.saved));assert.equal(r.saved.value.created,true);
    assert.equal(r.read.value.record.firstExport.answer,'dismissed');assert.equal(r.frozen,true);
    assert.equal(r.saved.value.revision,r.read.value.revision);assert.equal(r.writes,1);assert.equal(r.reads,2);
});
test('all three outcomes persist, and property order does not create a different record revision',async()=>{
    for(const answer of ['accepted','declined','dismissed']){
        const e=setup();e.run('record.firstExport.answer='+JSON.stringify(answer));
        const r=await e.run(`(async()=>{const first=await state.remember(record);
            const other={firstExport:{saveMechanism:null,modVersion:'0.1',answeredAt:record.firstExport.answeredAt,answer:record.firstExport.answer},gameId:'dol',formatVersion:1};
            const second=await state.remember(other);return {first,second,writes};})()`);
        assert.equal(r.first.ok,true);assert.equal(r.second.ok,true);assert.equal(r.second.value.created,false);
        assert.equal(r.first.value.revision,r.second.value.revision);assert.equal(r.second.value.record.firstExport.answer,answer);assert.equal(r.writes,1);
    }
});
test('competing instances cannot replace the first recorded outcome, including ordinary version changes',async()=>{
    const e=setup();
    const r=await e.run(`(async()=>{const second=createFirstExportState(host,driver),other=data.parse(data.stringify(record));
        other.firstExport.answer='accepted';other.firstExport.modVersion='999';
        const results=await Promise.all([state.remember(record),second.remember(other)]);
        const read=await state.read();return {results,read,writes};})()`);
    assert.equal(r.results.every(item=>item.ok),true);assert.equal(r.results.filter(item=>item.value.created).length,1);
    assert.equal(r.results[0].value.revision,r.results[1].value.revision);assert.equal(r.writes,1);
    assert.equal(r.results.every(item=>item.value.record.firstExport.answer===r.read.value.record.firstExport.answer),true);
});
test('bad input and wrong game fail before storage access; input accessors never run',async()=>{
    const e=setup();
    const r=await e.run(`(async()=>{globalThis.effects=0;
        const wrong=await state.remember({...record,gameId:'elsewhere'});
        const bad=await state.remember({...record,firstExport:{...record.firstExport,answer:'not-asked'}});
        const getter=await state.remember({get gameId(){effects++;return 'dol';}});
        return {wrong,bad,getter,effects,reads,writes};})()`);
    assert.equal(r.wrong.code,'GAME_MISMATCH');assert.equal(r.bad.code,'CONTINUITY_INVALID');assert.equal(r.getter.ok,false);
    assert.equal(r.effects+r.reads+r.writes,0);
});
test('stored corruption is explicit and never overwritten or converted to unrecorded',async()=>{
    const e=setup();
    const r=await e.run(`(async()=>{await state.remember(record);rows.get('dol').text+=' ';
        const read=await state.read(),retry=await state.remember(record);return {read,retry,writes,body:rows.get('dol').text};})()`);
    assert.equal(r.read.code,'HASH_MISMATCH');assert.equal(r.retry.code,'HASH_MISMATCH');assert.equal(r.writes,1);
    assert.equal(r.body.endsWith(' '),true);
});
test('readback failure does not claim durability and explicitly reports whether this call committed',async()=>{
    const e=setup();
    const r=await e.run(`(async()=>{fault.badRead=true;const saved=await state.remember(record);return {saved,writes};})()`);
    assert.equal(r.saved.code,'HASH_MISMATCH');assert.equal(r.saved.details.committed,true);assert.equal(r.writes,1);
});
test('quota/native abort/pre-cancel are failures; late cancellation preserves verified committed truth',async()=>{
    const e=setup();
    const r=await e.run(`(async()=>{
        const pre=new TestAbortController();pre.abort();const cancelled=await state.remember(record,{signal:pre.signal});
        fault.quota=true;const quota=await state.remember(record);fault.quota=false;
        fault.domAbort=true;const aborted=await state.remember(record);fault.domAbort=false;
        fault.controller=new TestAbortController();fault.cancelAfterCommit=true;
        const late=await state.remember(record,{signal:fault.controller.signal});return {cancelled,quota,aborted,late,writes};})()`);
    assert.equal(r.cancelled.code,'CANCELLED');assert.equal(r.quota.code,'QUOTA_EXCEEDED');
    assert.equal(r.aborted.code,'FIRST_EXPORT_STORAGE_FAILED');assert.equal(r.late.ok,true);
    assert.equal(r.late.warnings.some(item=>item.code==='CANCEL_TOO_LATE'),true);assert.equal(r.writes,1);
});
test('game namespace isolates records without enabling game or browser identity heuristics',async()=>{
    const e=setup();
    const r=await e.run(`(async()=>{await state.remember(record);host.Config.saves.id='other';
        const empty=await state.read();record.gameId='other';record.firstExport.answer='declined';await state.remember(record);
        host.Config.saves.id='dol';return {empty,original:await state.read(),writes};})()`);
    assert.equal(r.empty.value.state,'unrecorded');assert.equal(r.original.value.record.firstExport.answer,'dismissed');assert.equal(r.writes,2);
});

test('private clone replacement follows exact source, protects expected CAS and handles true absence idempotently',async()=>{
 const e=setup(),r=await e.run(`(async()=>{const old=data.parse(data.stringify(record));await state.remember(old);
 const source={...old,firstExport:{...old.firstExport,answer:'declined'}},received=await state.replace(source,old);
 const twice=await state.replace(source,old),third={...old,firstExport:{...old.firstExport,answer:'accepted'}};
 const conflict=await state.replace(null,third),cleared=await state.replace(null,source),again=await state.replace(null,source);
 return {received,twice,conflict,cleared,again,read:await state.read(),writes};})()`);
 assert.equal(r.received.ok,true,JSON.stringify(r));assert.equal(r.received.value.record.firstExport.answer,'declined');
 assert.equal(r.twice.value.alreadyStored,true);assert.equal(r.conflict.code,'WRITE_CONFLICT');
 assert.equal(r.cleared.value.needsFirstExportInquiry,true);assert.equal(r.again.value.committed,false);
 assert.equal(r.read.value.record,null);assert.equal(r.writes,3);
});
test('clone replacement freezes input and refuses corrupt or concurrently changed records without overwriting',async()=>{
 const e=setup(),r=await e.run(`(async()=>{await state.remember(record);const baseline=data.parse(data.stringify(record));
 const source={...baseline,firstExport:{...baseline.firstExport,answer:'accepted'}},pending=state.replace(source,baseline);
 source.firstExport.answer='declined';const received=await pending;rows.get('dol').text+=' ';
 const corrupted=await state.replace(null,baseline);return {received,corrupted,writes};})()`);
 assert.equal(r.received.value.record.firstExport.answer,'accepted');assert.equal(r.corrupted.code,'HASH_MISMATCH');assert.equal(r.writes,2);
 const q=setup(),race=await q.run(`(async()=>{await state.remember(record);fault.race={...rows.get('dol'),sha256:'c'.repeat(64)};
 return {r:await state.replace(null,record),writes};})()`);
 assert.equal(race.r.code,'WRITE_CONFLICT');assert.equal(race.writes,1);
});
test('replacement guard and quota prevent writes; postcommit cancellation and failed readback retain committed truth',async()=>{
 for(const mode of ['guard','quota','cancel']){
 const e=setup();e.run('var mode='+JSON.stringify(mode));const r=await e.run(`(async()=>{await state.remember(record);
 fault.quota=mode==='quota';fault.controller=new TestAbortController();fault.cancelAfterCommit=mode==='cancel';
 return {r:await state.replace(null,record,{signal:fault.controller.signal,check:()=>{if(mode==='guard')throw Object.assign(Error('busy'),{code:'OPERATION_BUSY'});}}),writes};})()`);
 if(mode==='cancel'){assert.equal(r.r.ok,true);assert.equal(r.r.value.committed,true);assert.equal(r.r.warnings[0].code,'CANCEL_TOO_LATE');}
 else {assert.equal(r.r.code,mode==='guard'?'OPERATION_BUSY':'QUOTA_EXCEEDED');assert.equal(r.writes,1);}
 }
 const e=setup(),r=await e.run(`(async()=>{await state.remember(record);fault.badAfterReplace=true;
 return await state.replace({...record,firstExport:{...record.firstExport,answer:'accepted'}},record);})()`);
 assert.equal(r.code,'HASH_MISMATCH');assert.equal(r.details.committed,true);
});
