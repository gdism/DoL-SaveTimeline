const {test}=require('node:test'),assert=require('node:assert/strict');
const {webcrypto,createHash}=require('node:crypto');
const fs=require('node:fs'),path=require('node:path');
const JSZip=require('./jszip-fixture.cjs');
const {engine,run,root}=require('./engine.cjs');
function setup(){
    const e=engine();
    Object.assign(e.context,{testCrypto:webcrypto,TestTextEncoder:TextEncoder,TestTextDecoder:TextDecoder,TestAbortController:AbortController,TestBlob:Blob,JSZip,yieldTask:cb=>setImmediate(cb)});
    for(const file of ['src/shared/bytes.js','src/shared/zip-store.js','src/adapters/game/native-validation.js','src/adapters/loader/mods.js','src/backup/archive.js','src/backup/services.js'])e.run(fs.readFileSync(path.join(root,file),'utf8'));
    e.run(`Object.assign(host,{crypto:testCrypto,TextEncoder:TestTextEncoder,TextDecoder:TestTextDecoder,setTimeout:yieldTask,AbortController:TestAbortController,Blob:TestBlob});
      var names=['Z-mod','A-mod'],readers={};
      host.modUtils={version:'2.101.1',getModListNameNoAlias:()=>names.slice(),getModAndFromInfo:n=>({from:'IndexDB',mod:{name:n,version:'1'}}),getModZip:n=>readers[n]};
      for(const n of names){const z=new JSZip();z.file('boot.json',JSON._real_stringify({name:n,version:'1'}));z.file('data/中文.txt','owned '+n);readers[n]={zip:z};}
      State.create('one');State.variables.value=42;State.create('two');
      var text=codec.captureCurrent({historyDepth:'all'}).value.text;
      var request={requestId:host.crypto.randomUUID(),saves:[
        {kind:'current',text:text,sourceRevision:'a'.repeat(64)},
        {kind:'slot',text:text,slotRef:{backend:'idb',kind:'manual',id:'1'}},
        {kind:'implicit',text:text,backupId:host.crypto.randomUUID(),nativeOnly:true}
      ],mods:{packages:true,names:'all'},missingPolicy:'stop'};
      var builder=createFullArchive(host);
    `);
    return e;
}
test('selected full ZIP freezes request, has exact manifest/SHA and every .save loads independently',async()=>{
    const e=setup();
    const r=await run(e,async function(){
        const pending=builder.build(request);request.saves[0].text='broken';request.mods.names=[];
        return await pending;
    });
    assert.equal(r.ok,true,JSON.stringify(r));
    assert.equal(r.value.sha256,createHash('sha256').update(r.value.bytes).digest('hex'));
    const zip=await JSZip.loadAsync(new Uint8Array(r.value.bytes),{checkCRC32:true});
    const manifestText=await zip.file('manifest.json').async('string'),manifest=JSON.parse(manifestText);
    assert.equal(r.value.manifestSha256,createHash('sha256').update(manifestText).digest('hex'));
    assert.equal(manifest.completion,'complete');assert.equal(manifest.selection.mods.names,'all');
    assert.equal(JSON.stringify(manifest.selection).includes('text'),false);
    const actual=Object.keys(zip.files).filter(n=>!zip.files[n].dir).sort();
    assert.deepEqual(actual,['manifest.json',...manifest.entries.map(e=>e.path)].sort());
    assert.equal(manifest.entries.length,6);
    let saves=0;
    for(const entry of manifest.entries){
        const bytes=await zip.file(entry.path).async('uint8array');
        assert.equal(bytes.length,entry.bytes);assert.equal(createHash('sha256').update(bytes).digest('hex'),entry.sha256);
        assert.equal(entry.path.includes('Z-mod')||entry.path.includes('A-mod'),false);
        if(entry.path.endsWith('.save')){
            const loader=engine();loader.context.fileText=await zip.file(entry.path).async('string');
            const loaded=loader.run('deserialize(fileText); ({passage:State.passage,value:State.variables.value,count:State.history.length})');
            assert.equal(loaded.passage,'two');assert.equal(loaded.value,42);assert.equal(loaded.count,2);saves++;
        }
    }
    assert.equal(saves,3);assert.equal(e.effects.onSave+e.effects.onLoad+e.effects.show,0);
});
test('mod GC requires explicit partial and manifest bindings match the only obtainable package',async()=>{
    const e=setup();
    const r=await run(e,async function(){
        Object.defineProperty(readers['A-mod'],'zip',{get(){throw Error('GC');}});
        const stopped=await builder.build(request);
        request.missingPolicy='explicit-partial';const partial=await builder.build(request);
        return {stopped,partial};
    });
    assert.equal(r.stopped.code,'MOD_PACKAGE_UNAVAILABLE');assert.equal(r.partial.ok,true);
    const zip=await JSZip.loadAsync(new Uint8Array(r.partial.value.bytes),{checkCRC32:true});
    const manifest=JSON.parse(await zip.file('manifest.json').async('string'));
    const mods=JSON.parse(await zip.file('mods/manifest.json').async('string'));
    assert.equal(manifest.completion,'partial');assert.equal(manifest.missingItems.length,1);
    assert.equal(mods.entries[1].packageStatus,'unavailable');assert.equal(mods.entries[1].packagePath,undefined);
    assert.equal(mods.entries[0].packagePath,manifest.entries.find(e=>e.kind==='mod-package').path);
});
test('bad saves or caller-declared missing items cannot masquerade as complete',async()=>{
    const e=setup();
    const r=await run(e,async function(){
        request.mods=null;request.saves[0].text='broken';
        const stopped=await builder.build(request);request.missingPolicy='explicit-partial';
        const partial=await builder.build(request);
        request.saves[0].text=text;request.missingPolicy='stop';request.missingItems=[{kind:'source',ref:'selected-slot',code:'SLOT_READ_FAILED'}];
        const missing=await builder.build(request);
        return {stopped,partial,missing};
    });
    assert.equal(r.stopped.ok,false);assert.equal(r.partial.ok,true);assert.equal(r.partial.value.manifest.completion,'partial');
    assert.equal(r.partial.value.manifest.entries.length,2);assert.equal(r.missing.code,'MISSING_CONTENT');
});
test('empty selections, duplicate semantic slots and unsupported baseline/attachment input are rejected',async()=>{
    const e=setup();
    const r=await run(e,async function(){
        const empty=await builder.build({requestId:request.requestId,saves:[],mods:null,missingPolicy:'stop'});
        const duplicate=await builder.build(Object.assign({},request,{saves:[request.saves[1],{text:text,kind:'slot',slotRef:{id:'1',kind:'manual',backend:'idb'}}]}));
        const baseline=await builder.build(Object.assign({},request,{includeBaseline:true}));
        request.saves[2].nativeOnly=false;const attachment=await builder.build(request);
        return {empty,duplicate,baseline,attachment};
    });
    assert.equal(r.empty.code,'EMPTY_SELECTION');assert.equal(r.duplicate.code,'REQUEST_INVALID');
    assert.equal(r.baseline.code,'REQUEST_INVALID');assert.equal(r.attachment.code,'ARCHIVE_UNSUPPORTED');
});
test('mod-manifest-only selection still includes mandatory environment and package manifest',async()=>{
    const e=setup();
    const r=await run(e,async function(){request.saves=[];request.mods.packages=false;return await builder.build(request);});
    assert.equal(r.ok,true);const zip=await JSZip.loadAsync(new Uint8Array(r.value.bytes),{checkCRC32:true});
    assert.deepEqual(Object.keys(zip.files).filter(n=>!zip.files[n].dir).sort(),['manifest.json','mods/manifest.json']);
    assert.equal(r.value.manifest.environment.loaderVersion,'2.101.1');
});
test('cancel or dispose during building never registers a downloadable half-package',async()=>{
    const e=setup();
    const r=await run(e,async function(){
        request.mods=null;const controller=new TestAbortController();
        const cancelled=await builder.build(request,{signal:controller.signal,onProgress:()=>controller.abort()});
        let urls=0;host.URL={createObjectURL:()=>{urls++;return 'blob:test';},revokeObjectURL(){urls--;}};host.document={};
        const services=createBackupServices(host,'backup-only');
        const disposed=await services.prepareFull(request,{onProgress:()=>services.dispose()});
        return {cancelled,disposed,urls};
    });
    assert.equal(r.cancelled.code,'CANCELLED');assert.equal(r.disposed.code,'CANCELLED');assert.equal(r.urls,0);
});
test('ZIP download receipts preserve partial status, require user activation and release URLs',async()=>{
    const e=setup();
    const r=await run(e,async function(){
        request.mods=null;request.missingPolicy='explicit-partial';request.missingItems=[{kind:'source',ref:'unreadable',code:'SLOT_READ_FAILED'}];
        const blobs=new Map();host.URL={createObjectURL:blob=>{const id='blob:'+host.crypto.randomUUID();blobs.set(id,blob);return id;},revokeObjectURL:id=>blobs.delete(id)};
        host.navigator={userActivation:{isActive:false}};host.document={body:{appendChild(){}},createElement:()=>({click(){},remove(){}})};
        const services=createBackupServices(host,'backup-only'),prepared=await services.prepareFull(request);
        const blocked=services.download(prepared.value.handle);host.navigator.userActivation.isActive=true;
        const download=services.download(prepared.value.handle),blob=[...blobs.values()][0];
        const bytes=new Uint8Array(await blob.arrayBuffer());services.release(prepared.value.handle);
        return {prepared,blocked,download,bytes,remaining:blobs.size};
    });
    assert.equal(r.prepared.ok,true,JSON.stringify(r.prepared));assert.equal(r.prepared.value.completion,'partial');
    assert.equal(r.blocked.code,'USER_ACTION_REQUIRED');assert.equal(r.download.value.diskConfirmed,false);assert.equal(r.download.value.completion,'partial');
    assert.equal(r.remaining,0);assert.equal(createHash('sha256').update(r.bytes).digest('hex'),r.prepared.value.sha256);
});
test('unsafe native revival stays opaque; metadata/body are separated and getters never execute',async()=>{
    const e=setup();
    const r=await run(e,async function(){
        globalThis.pwned=0;request.mods=null;request.saves=[{kind:'current',text:codec.encodeNativeEnvelope({id:Config.saves.id,state:{index:0,history:[{title:'one',variables:{fn:['(revive:eval)','globalThis.pwned=1']}}]}},Story.domId).value.text}];
        const opaque=await builder.build(request);
        const getter={get requestId(){pwned++;return 'bad';}};const blocked=await builder.build(getter);
        return {opaque,blocked,pwned};
    });
    assert.equal(r.opaque.ok,true);assert.equal(r.pwned,0);assert.equal(r.blocked.code,'CODEC_UNSUPPORTED_TYPE');
    assert.equal(JSON.stringify(r.opaque.value.manifest).includes('globalThis.pwned'),false);
});
