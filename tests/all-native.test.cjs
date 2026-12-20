const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {webcrypto}=require('node:crypto');
function setup(count=3){
    const c=vm.createContext({testCrypto:webcrypto,TestAbortController:AbortController});
    for(const file of ['src/shared/result.js','src/shared/data.js','src/shared/bytes.js','src/backup/record-content.js','src/backup/selection.js','src/backup/all-native.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'..',file),'utf8'),c);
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

function completeMetadata(e){e.run(`library=library.map((r,i)=>({...r,schemaVersion:1,requestId:testCrypto.randomUUID(),requestFingerprint:'c'.repeat(64),createdAt:'2026-11-17T00:00:00.000Z',reason:'manual',payloadId:testCrypto.randomUUID(),nativeFormatVersion:'dol-native-save-v1',payloadBytes:100,historyCount:2,activeIndex:1,sourceBackend:'current',pinned:i===0,captureRevision:'d'.repeat(64),attachmentState:'absent',verifiedAt:'2026-11-17T00:00:01.000Z',capturedAt:'2026-11-17T00:00:00.000Z'}));`);}
test('optional complete records traverse pages and preserve exact detached IDs pin state and revisions',async()=>{
    const e=setup(105);completeMetadata(e);
    const r=await e.run(`(async()=>{library[0].revision=3;library[0].profileRef={profileId:testCrypto.randomUUID()};const original=JSON.stringify(library);const result=await collector.collect({includeCurrent:false,includeImplicitRecords:true});const frozen=result.value.implicitRecords.every(v=>Object.isFrozen(v)&&Object.isFrozen(v.record)&&(!v.record.profileRef||Object.isFrozen(v.record.profileRef)));library[0].profileRef.profileId=testCrypto.randomUUID();return {result,original,frozen};})()`);
    assert.equal(r.result.ok,true,JSON.stringify(r.result));assert.equal(r.result.value.implicitRecords.length,105);assert.equal(r.result.value.nativeOnly,true);assert.equal(r.frozen,true);
    const original=JSON.parse(r.original);for(const item of r.result.value.implicitRecords)assert.deepEqual(JSON.parse(JSON.stringify(item.record)),original.find(v=>v.backupId===item.backupId));
});
test('metadata opt-in is explicit and malformed records cannot yield a partial collection',async()=>{
    const e=setup(1);completeMetadata(e);let r=await e.run('collector.collect({includeCurrent:false,includeImplicitRecords:false})');
    assert.equal(r.ok,true);assert.equal(Object.hasOwn(r.value,'implicitRecords'),false);
    for(const value of ['null','1',"'yes'"]){r=await e.run('collector.collect({includeCurrent:false,includeImplicitRecords:'+value+'})');assert.equal(r.code,'REQUEST_INVALID');}
    e.run("library[0].unexpected='no'");r=await e.run('collector.collect({includeCurrent:false,includeImplicitRecords:true})');assert.equal(r.code,'SCHEMA_UNSUPPORTED');assert.equal(r.value,undefined);
});
test('implicit reads receive owned cancellation and an empty library returns an explicit empty metadata set',async()=>{
    const empty=await setup(0).run('collector.collect({includeCurrent:false,includeImplicitRecords:true})');assert.equal(empty.ok,true);assert.equal(empty.value.implicitRecords.length,0);
    const e=setup(1);completeMetadata(e);const r=await e.run(`(async()=>{const controller=new TestAbortController();api.readImplicit=async(id,options)=>{if(!options?.signal)throw Error('Signal missing');controller.abort();return failure('CANCELLED','fixture');};return collector.collect({includeCurrent:false,includeImplicitRecords:true},{signal:controller.signal});})()`);
    assert.equal(r.code,'CANCELLED');assert.equal(r.value,undefined);
});

function attachmentSetup(e){completeMetadata(e);e.run(`
var storedReads=0,storedBudgets=[];library[0].attachmentState='stored-verified';
createPortableTimelineVerifier=()=>({copyBudgets:b=>{if(!b||!b.envelope)throw Object.assign(Error('Explicit attachment budget required'),{code:'REQUEST_INVALID'});return JSON.parse(JSON.stringify(b));},dispose(){}});
api.readStoredTimelineAttachment=async(s,b,o)=>{storedReads++;storedBudgets.push(b.envelope.maxChars);fault.onStored?.(o.signal);if(fault.missingStored)return failure('ATTACHMENT_UNAVAILABLE','fixture');return ok({wire:'owned-frozen-chain',storedPreparedChainVerified:!fault.unverified,immutable:true,record:{schemaVersion:1,backupId:s.backupId,normalPayloadSha256:s.payloadSha256,wireSha256:'a'.repeat(64),wireChars:18,storedAt:'2026-11-17T00:00:00.000Z'},recordSha256:'b'.repeat(64)});};
`);}
test('explicit stored collection preserves old wire metadata and all normal records without recapturing a chain',async()=>{
    const e=setup(3);attachmentSetup(e);const r=await e.run(`(async()=>{var requested={includeCurrent:false,includeStoredAttachments:true,attachmentBudgets:{envelope:{maxChars:100}}};fault.onEnumerate=()=>{requested.attachmentBudgets.envelope.maxChars=1;};const result=await collector.collect(requested);return {result,storedReads,storedBudgets,frozen:Object.isFrozen(result.value.timelineAttachments[0].storedRecord)&&Object.isFrozen(result.value.timelineAttachments[0].budgets.envelope)};})()`);
    assert.equal(r.result.ok,true,JSON.stringify(r));assert.equal(r.result.value.nativeOnly,false);assert.equal(r.result.value.implicitRecords.length,3);assert.equal(r.result.value.timelineAttachments.length,1);assert.equal(r.result.value.saves.filter(s=>s.nativeOnly===false).length,1);assert.equal(r.result.value.timelineAttachments[0].wire,'owned-frozen-chain');assert.equal(r.storedReads,1);assert.equal(r.storedBudgets[0],100);assert.equal(r.frozen,true);assert.equal(r.result.warnings.some(w=>w.code==='CHAIN_ATTACHMENT_NOT_INCLUDED'),false);
});
test('missing corrupt unverified or cancelled stored content cannot become a successful native-only fallback',async()=>{
    for(const mode of ['missingStored','unverified','cancel','changed']){const e=setup(1);attachmentSetup(e);e.run('fault.'+(mode==='cancel'||mode==='changed'?'onStored=()=>{}':mode+'=true'));const r=await e.run(`(async()=>{const ac=new TestAbortController();${mode==='cancel'?'fault.onStored=()=>ac.abort();':mode==='changed'?"fault.onStored=()=>{library[0].revision++;};":''}return collector.collect({includeCurrent:false,includeStoredAttachments:true,attachmentBudgets:{envelope:{maxChars:100}}},{signal:ac.signal});})()`);assert.equal(r.ok,false,mode);assert.equal(r.value,undefined,mode);}
});
test('stored attachment collection requires explicit budgets before capturing current and absent attachments need no read',async()=>{
    const e=setup(1);attachmentSetup(e);const r=await e.run(`(async()=>{const invalid=await collector.collect({includeCurrent:true,includeStoredAttachments:true});library[0].attachmentState='absent';const empty=await collector.collect({includeCurrent:false,includeStoredAttachments:true,attachmentBudgets:{envelope:{maxChars:100}}});return {invalid,empty,captures,storedReads};})()`);assert.equal(r.invalid.code,'REQUEST_INVALID');assert.equal(r.captures,0);assert.equal(r.empty.ok,true);assert.equal(r.empty.value.timelineAttachments.length,0);assert.equal(r.empty.value.implicitRecords.length,1);assert.equal(r.storedReads,0);
});
test('multiple stored attachments carry detached budget trees accepted by the strict shared-reference boundary',async()=>{
    const e=setup(2);attachmentSetup(e);const r=await e.run(`(async()=>{library[1].attachmentState='stored-verified';const result=await collector.collect({includeCurrent:false,includeStoredAttachments:true,attachmentBudgets:{envelope:{maxChars:100}}});if(!result.ok)return {result};let boundaryCode=null;try{createDataTools(JSON).nativeData(result.value);}catch(e){boundaryCode=e.code;}const [a,b]=result.value.timelineAttachments;return {result,boundaryCode,detached:a.budgets!==b.budgets&&a.budgets.envelope!==b.budgets.envelope,allFrozen:Object.isFrozen(a.budgets.envelope)&&Object.isFrozen(b.budgets.envelope),storedReads};})()`);
    assert.equal(r.result.ok,true,JSON.stringify(r.result));assert.equal(r.storedReads,2);assert.equal(r.boundaryCode,null);assert.equal(r.detached,true);assert.equal(r.allFrozen,true);assert.equal(r.result.value.timelineAttachments.length,2);
});

test('slot failure keeps original metadata through whole native and selected-content collection',async()=>{
    const e=setup(0);
    e.run(fs.readFileSync(path.join(__dirname,'../src/backup/content-collection.js'),'utf8'));
    const r=await e.run(`(async()=>{
        slots[0].status='failed';
        slots[0].error=failure('CODEC_UNSUPPORTED_TYPE','decode',{
            reason:'Unsupported value',path:'$.state.history.0.variables.example',
            slotRef:slots[0].slotRef,saveBody:'private-body-must-not-propagate'});
        function createFullArchive(){return {freeze:v=>v};}
        globalThis.createFullArchive=createFullArchive;
        const collected=await collector.collect({includeCurrent:false});
        const outer=createExportContentCollector(host,{collectAllNativeSaves:p=>collector.collect(p)});
        const selected=await outer.collect({requestId:'fixture',native:{includeCurrent:false},mods:null,
            logModules:[],historicalSettings:false,missingPolicy:'stop'});
        return {collected,selected};
    })()`);
    for(const result of [r.collected,r.selected]){
        assert.equal(result.ok,false);
        assert.equal(result.code,'MISSING_CONTENT');
        assert.equal(result.details.cause.code,'CODEC_UNSUPPORTED_TYPE');
        assert.equal(result.details.cause.phase,'decode');
        assert.equal(result.details.cause.path,'$.state.history.0.variables.example');
        assert.equal(result.details.cause.slotRef.id,'1');
        assert.match(result.details.reason,/idb\/1/);
        assert.equal(JSON.stringify(result).includes('private-body'),false);
    }
});

test('backend and selected slot read failures retain diagnostics',async()=>{
    const backend=setup(0);
    backend.run(`api.enumerateSlots=async()=>ok({backends:[{backend:'idb',status:'failed',
        error:failure('ENGINE_UNSUPPORTED','enumerate-slots',{reason:'Reader unavailable'})},
        {backend:'legacy',status:'available'}],slots:[]});`);
    const a=await backend.run('collector.collect({includeCurrent:false})');
    assert.equal(a.details.cause.phase,'enumerate-slots');
    assert.match(a.details.reason,/idb/);
    const slot=setup(0);
    slot.run(`api.readSlot=async ref=>failure('SOURCE_CHANGED','read-slot',{reason:'Changed after scan',slotRef:ref});`);
    const b=await slot.run('collector.collect({includeCurrent:false})');
    assert.equal(b.code,'SOURCE_CHANGED');
    assert.equal(b.details.cause.phase,'read-slot');
    assert.equal(b.details.cause.slotRef.id,'1');
});

test('all normal files use ordinary current with attributed losses, exact session stays strict',async()=>{
 const e=setup(0);
 const r=await e.run(`(async()=>{
  host.TextEncoder=class{encode(){return new Uint8Array([1]);}};host.crypto=testCrypto;
  api.inspectOrdinaryCurrent=()=>ok({token:'ordinary'});
  api.captureOrdinaryCurrent=({token})=>ok({text:token},[{code:'NATIVE_ARRAY_PROJECTED',reason:'loss'}]);
  api.captureSessionSnapshot=()=>ok({wire:'exact'});
  api.readSlot=async(ref,revision)=>ok({text:'slot',revision},[{code:'NATIVE_ALIAS_PROJECTED'}]);
  const ordinary=await collector.collect({includeCurrent:true});
  const exact=await collector.collect({includeCurrent:true,includeCurrentSession:true});
  return {ordinary,exact,captures};
 })()`);
 assert.equal(r.ordinary.value.saves[0].text,'ordinary');
 assert.equal(r.ordinary.warnings[0].source,'current');
 assert.equal(r.ordinary.warnings[1].source,'idb:manual:1');
 assert.equal(r.exact.value.currentSession.wire,'exact');
 assert.equal(r.captures,1);
});

test('ordinary all routes failed and one-sided slots to inert copies and cannot downgrade a clone',async()=>{
 const r=await setup(0).run(`(async()=>{
   api.enumerateSlotRevisions=()=>{throw Error('unexpected deep observation')};
   const listed=[1,2,4].map(id=>({slotRef:{backend:'idb',kind:'manual',id:String(id)},
    metadataOnly:true,status:'observed',revision:'list-'+id,...(id===4?{missing:'details'}:{})}));
   api.listBackupChoices=async()=>ok({slots:listed,backends:[{backend:'idb',keysChecked:true,status:'available'},{backend:'legacy',status:'available'}]});
   api.readListedSlot=async ref=>ref.id==='1'?ok({text:'normal',revision:'a'.repeat(64)},[{code:'NATIVE_ARRAY_PROJECTED'}]):failure('UNKNOWN_TYPE','conversion');
   api.checkSlotRevision=async()=>ok({status:'observed',revision:'a'.repeat(64)});
   api.prepareIDBRecordCopy=async(ids,s,tokens)=>ok({graphVerified:true,blob:{text:async()=>JSON.stringify([ids,tokens])}});
   const policy={includeCurrent:false,preserveOriginals:true};
   const q=await collector.collect(policy),clone=await collector.collect({...policy,includeCurrent:true,includeCurrentSession:true});
   api.prepareIDBRecordCopy=async(ids,s,tokens,allow)=>allow?
     ok({graphVerified:true,ids:[2,4],omitted:[{id:1,code:'IDB_TYPE_UNSUPPORTED'}],blob:{text:async()=>'subset'}}):
     failure('IDB_COPY_FAILED','copy');
   const mixed=await collector.collect(policy);
   api.checkSlotRevision=async()=>failure('SOURCE_CHANGED','read');
   const stale=await collector.collect(policy);
   return {q,clone,mixed,stale};
 })()`);
 assert.equal(r.q.ok,true,JSON.stringify(r.q));assert.equal(r.q.value.scope,'partial-native-with-originals');
 assert.equal(r.q.value.saves.length,1);assert.equal(r.q.value.missingItems.length,2);
 assert.equal(r.mixed.value.idbCopy,'subset');
 assert.equal(r.mixed.value.scope,'partial-native-with-originals');
 assert.equal(r.mixed.value.saves[0].slotRef.id,'1');
 assert.deepEqual({...r.mixed.value.missingItems[2]},{kind:'idb-original',ref:'idb:1',code:'IDB_TYPE_UNSUPPORTED'});
 assert.equal(r.q.value.idbCopy,'[[2,4,1],["list-2","list-4","list-1"]]');
 assert.equal(r.clone.code,'REQUEST_INVALID');assert.equal(r.stale.code,'SOURCE_CHANGED');
});

test('only explicit ordinary-all can preserve an unreadable legacy store',async()=>{
 const r=await setup(0).run(`(async()=>{
  let count=0;
  api.listBackupChoices=async()=>ok({slots:[],backends:[{backend:'idb',status:'available',keysChecked:true},
   {backend:'legacy',status:'failed',error:{code:'SLOT_READ_FAILED'}}]});
  api.prepareLegacyTextCopy=async()=>{count++;return ok({blob:{text:async()=>'legacy-packet'}});};
  const output=await collector.collect({includeCurrent:false,preserveOriginals:true});
  return {count,output};
 })()`);
 assert.equal(r.count,1);assert.equal(r.output.value.legacyCopy,'legacy-packet');
 assert.equal(r.output.value.scope,'partial-native-with-originals');
 assert.equal(r.output.value.missingItems[0].kind,'legacy');
});
