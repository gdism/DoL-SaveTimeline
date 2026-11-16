const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {webcrypto}=require('node:crypto');
function setup(count=3){
    const c=vm.createContext({testCrypto:webcrypto,TestAbortController:AbortController});
    for(const file of ['src/shared/result.js','src/shared/data.js','src/backup/all-native.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'..',file),'utf8'),c);
    vm.runInContext(`var host={JSON,AbortController:TestAbortController},fault={},enumerations=0,queries=0,reads=0,captures=0,current='current-before-await';
        function row(){return {backupId:testCrypto.randomUUID(),recordSha256:'a'.repeat(64),payloadSha256:'b'.repeat(64),revision:1,status:'ready',profileRef:null};}
        var library=Array.from({length:${count}},row),slots=[{slotRef:{backend:'idb',kind:'manual',id:'1'},revision:'c'.repeat(64),status:'readable'},
            {slotRef:{backend:'legacy',kind:'manual',id:'0'},status:'empty'}];
        var api={
            inspectCurrentProgress(){return ok({token:'owned-token'});},
            captureNativeSave(policy){if(policy.historyDepth!=='all'||policy.token!=='owned-token')throw Error('Bad pure current capture');captures++;return ok({text:current});},
            async enumerateSlots(){enumerations++;current='current-after-await';if(fault.gate)await fault.gate;fault.onEnumerate?.();
                return ok({backends:[{backend:'idb',status:fault.backend?'failed':'available'},{backend:'legacy',status:'available'}],slots:slots.map(s=>({...s,slotRef:{...s.slotRef}}))});},
            async queryImplicit(q){queries++;fault.onQuery?.();
                if(fault.repeat)return ok({entries:[],nextCursor:{after:'same'},exhausted:false});
                if(fault.empty&&q.cursor===null)return ok({entries:[],nextCursor:{after:'empty'},exhausted:false});
                const offset=typeof q.cursor?.after==='number'?q.cursor.after:0,next=offset+100<library.length?{after:offset+100}:null;
                return ok({entries:library.slice(offset,offset+100).map(r=>({...r})),nextCursor:next,exhausted:next===null});},
            async readSlot(ref,revision){reads++;fault.onRead?.();return ok({text:fault.large||'native-slot',revision:revision});},
            async readImplicit(id){reads++;fault.onRead?.();const record=library.find(r=>r.backupId===id);
                if(fault.body)return failure('HASH_MISMATCH','fixture');return ok({record:{...record},text:fault.large||'implicit:'+id});}
        };var collector=createAllNativeCollector(host,api);`,c);
    return {run(code){return vm.runInContext(code,c);}};
}
test('complete normal collection traverses every page, freezes current before awaits and verifies ending inventory',async()=>{
    const e=setup(205),r=await e.run(`(async()=>({result:await collector.collect({includeCurrent:true}),enumerations,queries,reads,captures,current}))()`);
    assert.equal(r.result.ok,true,JSON.stringify(r.result));assert.equal(r.result.value.saves.length,207);
    assert.equal(r.result.value.counts.implicit,205);assert.equal(r.result.value.saves[0].text,'current-before-await');
    assert.equal(r.captures,1);assert.equal(r.enumerations,2);assert.equal(r.queries,6);assert.equal(r.reads,206);
    assert.equal(r.result.value.scope,'all-native-saves');assert.equal(r.result.value.nativeOnly,true);
    assert.equal(new Set(r.result.value.saves.filter(s=>s.backupId).map(s=>s.backupId)).size,205);
});
test('empty query batches with a cursor continue, while a nonadvancing cursor fails explicitly',async()=>{
    const e=setup(2),r=await e.run(`(async()=>{fault.empty=true;const complete=await collector.collect({includeCurrent:false});
        fault.repeat=true;const stuck=await collector.collect({includeCurrent:false});return {complete,stuck};})()`);
    assert.equal(r.complete.ok,true);assert.equal(r.complete.value.saves.length,3);assert.equal(r.stuck.code,'SOURCE_READ_FAILED');
});
test('unavailable backend, unpublished implicit data and bad bodies never become a partial success',async()=>{
    for(const fault of ['backend','unpublished','body']){
        const e=setup();e.run(fault==='unpublished'?"library[0].status='staged'":'fault.'+fault+'=true');
        const r=await e.run('collector.collect({includeCurrent:false})');assert.equal(r.ok,false,fault);assert.equal(r.value,undefined);
        assert.equal(r.code,{backend:'MISSING_CONTENT',unpublished:'RECOVERY_PENDING',body:'HASH_MISMATCH'}[fault]);
    }
});
test('revisions/hash changes during body reads or new sources before final scan require a fresh explicit collection',async()=>{
    const e=setup(),r=await e.run(`(async()=>{
        fault.onRead=()=>{library[0].recordSha256='d'.repeat(64);};const changedBody=await collector.collect({includeCurrent:false});
        fault.onRead=null;const changeAt=enumerations+2;fault.onEnumerate=()=>{if(enumerations===changeAt)library.push(row());};
        const changedSet=await collector.collect({includeCurrent:false});return {changedBody,changedSet};})()`);
    assert.equal(r.changedBody.code,'SOURCE_CHANGED');assert.equal(r.changedSet.code,'SOURCE_CHANGED');
});
test('count and text limits reject oversized complete collections instead of returning a truncated prefix',async()=>{
    const e=setup(4094),count=await e.run(`(async()=>({result:await collector.collect({includeCurrent:false}),reads}))()`);
    assert.equal(count.result.code,'ARCHIVE_LIMIT');assert.equal(count.reads,0);assert.equal(count.result.value,undefined);
    const s=setup(9),chars=await s.run(`(async()=>{slots=[];fault.large='x'.repeat(8*1024*1024);return await collector.collect({includeCurrent:false});})()`);
    assert.equal(chars.code,'ARCHIVE_LIMIT');assert.equal(chars.value,undefined);
});

test('more than 500 small implicit saves are collected without a UI-page or former 256-save ceiling',async()=>{
    const e=setup(511),r=await e.run('collector.collect({includeCurrent:true})');
    assert.equal(r.ok,true,JSON.stringify(r));assert.equal(r.value.saves.length,513);assert.equal(r.value.counts.implicit,511);
});
test('pending chain attachments remain explicitly native-only; returned source references are detached',async()=>{
    const e=setup(),r=await e.run(`(async()=>{library[0].status='pending-attachment';const result=await collector.collect({includeCurrent:false});
        slots[0].slotRef.id='changed';return {result,frozen:Object.isFrozen(result.value.saves)&&result.value.saves.every(Object.isFrozen)};})()`);
    assert.equal(r.result.ok,true);assert.equal(r.result.value.saves[0].slotRef.id,'1');assert.equal(r.frozen,true);
    assert.equal(r.result.warnings.some(w=>w.code==='CHAIN_ATTACHMENT_NOT_INCLUDED'),true);
});
test('policy/accessors are rejected before capture; cancellation, concurrent calls and dispose do not publish results',async()=>{
    const e=setup(),r=await e.run(`(async()=>{
        globalThis.effects=0;const invalid=await collector.collect({get includeCurrent(){effects++;return true;}});
        const pre=new TestAbortController();pre.abort();const before=await collector.collect({includeCurrent:true},{signal:pre.signal});
        var release;fault.gate=new Promise(r=>release=r);const pending=collector.collect({includeCurrent:false});
        const busy=await collector.collect({includeCurrent:false});collector.dispose();release();
        return {invalid,before,busy,cancelled:await pending,disposed:await collector.collect({includeCurrent:false}),effects,captures};})()`);
    assert.equal(r.invalid.ok,false);assert.equal(r.effects,0);assert.equal(r.before.code,'CANCELLED');assert.equal(r.captures,0);
    assert.equal(r.busy.code,'COLLECTION_BUSY');assert.equal(r.cancelled.code,'CANCELLED');assert.equal(r.disposed.code,'MODULE_DISPOSED');
});
test('cancellation after a read and callback errors release the collector for an explicit retry',async()=>{
    const e=setup(),r=await e.run(`(async()=>{const control=new TestAbortController();fault.onRead=()=>control.abort();
        const cancelled=await collector.collect({includeCurrent:false},{signal:control.signal});fault.onRead=null;
        const callback=await collector.collect({includeCurrent:false},{onProgress(){throw Error('consumer callback');}});
        const retry=await collector.collect({includeCurrent:false});return {cancelled,callback,retry};})()`);
    assert.equal(r.cancelled.code,'CANCELLED');assert.equal(r.callback.code,'COLLECTION_FAILED');assert.equal(r.retry.ok,true);
});


test('completed sidecars are still explicitly omitted from native-only collections',async()=>{
    const e=setup(1),r=await e.run(`(async()=>{library[0].attachmentState='stored-verified';return await collector.collect({includeCurrent:false});})()`);
    assert.equal(r.ok,true,JSON.stringify(r));assert.equal(r.value.nativeOnly,true);
    assert.equal(r.warnings.some(w=>w.code==='CHAIN_ATTACHMENT_NOT_INCLUDED'),true);
});
