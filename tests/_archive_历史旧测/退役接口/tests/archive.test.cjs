const {test}=require('node:test'),assert=require('node:assert/strict');
const {webcrypto,createHash}=require('node:crypto');
const fs=require('node:fs'),path=require('node:path');
const JSZip=require('./jszip-fixture.cjs');
const {engine,run,root}=require('./engine.cjs');
function setup(){
    const e=engine();
    Object.assign(e.context,{testCrypto:webcrypto,TestTextEncoder:TextEncoder,TestTextDecoder:TextDecoder,TestAbortController:AbortController,TestBlob:Blob,JSZip,yieldTask:cb=>setImmediate(cb)});
    for(const file of ['src/shared/bytes.js','src/shared/history-parameters.js','src/shared/historical-settings.js','src/shared/zip-store.js','src/rewind/runtime-log-store.js','src/adapters/game/native-validation.js','src/adapters/loader/mods.js','src/backup/continuity.js','src/backup/first-export-state.js','src/backup/log-content.js', 'src/backup/archive-inspection.js','src/backup/archive.js','src/backup/operation-audit.js','src/backup/services.js'])e.run(fs.readFileSync(path.join(root,file),'utf8'));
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
      ],mods:{packages:true,names:'all'},missingPolicy:'stop',continuity:null};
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
    assert.deepEqual(manifest.coverage,{scope:'selected-content',fullClone:false});
    assert.deepEqual(manifest.continuity,{state:'not-provided',path:null});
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
        delete host.navigator.userActivation;
        const unsupported=services.download(prepared.value.handle);
        const bytes=new Uint8Array(await blob.arrayBuffer());
        const released=services.release(prepared.value.handle,'refresh');
        const other=await services.prepareFull(request);
        const discarded=services.release(other.value.handle,'untrusted private text');
        return {prepared,blocked,download,unsupported,bytes,released,discarded,remaining:blobs.size};
    });
    assert.equal(r.prepared.ok,true,JSON.stringify(r.prepared));assert.equal(r.prepared.value.completion,'partial');
    assert.equal(r.released.value.releaseReason,'refresh');assert.equal(r.released.value.downloadRequested,true);
    assert.ok(r.released.value.heldMs>=0);assert.equal(r.discarded.value.releaseReason,'caller');
    assert.equal(r.discarded.value.downloadRequested,false);
    assert.equal(r.unsupported.value.status,'download-requested');assert.equal(r.blocked.code,'USER_ACTION_REQUIRED');assert.equal(r.download.value.diskConfirmed,false);assert.equal(r.download.value.completion,'partial');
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

function promptRecord(e) {
    e.run(`request.continuity={formatVersion:1,gameId:Config.saves.id,firstExport:{
        answer:'declined',answeredAt:'2026-10-30T16:00:00.000Z',modVersion:'0.1.0-m0',saveMechanism:null}};`);
}

test('portable prompt answer is frozen into a bound ZIP entry without claiming a full clone',async()=>{
    const e=setup();promptRecord(e);
    const r=await run(e,async function(){
        request.mods=null;request.saves=[request.saves[0]];
        const pending=builder.build(request);
        request.continuity.firstExport.answer='accepted';request.continuity.gameId='changed';
        return await pending;
    });
    assert.equal(r.ok,true,JSON.stringify(r));
    const zip=await JSZip.loadAsync(new Uint8Array(r.value.bytes),{checkCRC32:true});
    const manifest=JSON.parse(await zip.file('manifest.json').async('string'));
    const bytes=await zip.file('state/continuity.json').async('uint8array');
    const record=JSON.parse(new TextDecoder().decode(bytes));
    assert.equal(record.firstExport.answer,'declined');assert.equal(record.gameId,'degrees-of-lewdity');
    assert.equal(record.firstExport.saveMechanism,null);
    const entry=manifest.entries.find(item=>item.kind==='continuity');
    assert.equal(entry.path,'state/continuity.json');assert.equal(entry.bytes,bytes.length);
    assert.equal(entry.sha256,createHash('sha256').update(bytes).digest('hex'));
    assert.equal(entry.formatVersion,'autobackup-continuity-v1');
    assert.deepEqual(manifest.continuity,{state:'included',path:entry.path});
    assert.deepEqual(manifest.coverage,{scope:'selected-content',fullClone:false});
    assert.equal(manifest.completion,'complete');assert.equal(manifest.entries.length,2);
    assert.equal(e.effects.onSave+e.effects.onLoad+e.effects.show,0);
});

test('accepted answer is also preserved by the export service; null means no supplied evidence',async()=>{
    const e=setup();promptRecord(e);
    const r=await run(e,async function(){
        request.mods=null;request.saves=[request.saves[0]];request.continuity.firstExport.answer='accepted';
        const blobs=new Map();host.URL={createObjectURL:blob=>{blobs.set('blob:test',blob);return 'blob:test';},revokeObjectURL:id=>blobs.delete(id)};
        host.document={};
        const services=createBackupServices(host,'backup-only'),prepared=await services.prepareFull(request);
        if(!prepared.ok)return {prepared};
        const bytes=new Uint8Array(await blobs.get('blob:test').arrayBuffer());services.dispose();
        request.continuity=null;const absent=await builder.build(request);
        return {prepared,bytes,absent,urls:blobs.size};
    });
    assert.equal(r.prepared.ok,true,JSON.stringify(r.prepared));assert.equal(r.urls,0);
    const zip=await JSZip.loadAsync(new Uint8Array(r.bytes),{checkCRC32:true});
    assert.equal(JSON.parse(await zip.file('state/continuity.json').async('string')).firstExport.answer,'accepted');
    assert.equal(r.absent.ok,true);assert.equal(r.absent.value.manifest.continuity.state,'not-provided');
    assert.equal(r.absent.value.manifest.entries.some(item=>item.kind==='continuity'),false);
});

test('closing the prompt remains a distinct asked outcome through an independently verified ZIP',async()=>{
    const e=setup();promptRecord(e);
    const r=await run(e,async function(){
        request.mods=null;request.saves=[request.saves[0]];request.continuity.firstExport.answer='dismissed';
        const pending=builder.build(request);request.continuity.firstExport.answer='declined';
        return await pending;
    });
    assert.equal(r.ok,true,JSON.stringify(r));
    const zip=await JSZip.loadAsync(new Uint8Array(r.value.bytes),{checkCRC32:true});
    const manifest=JSON.parse(await zip.file('manifest.json').async('string'));
    const bytes=await zip.file('state/continuity.json').async('uint8array');
    assert.equal(JSON.parse(new TextDecoder().decode(bytes)).firstExport.answer,'dismissed');
    const entry=manifest.entries.find(item=>item.kind==='continuity');
    assert.equal(entry.bytes,bytes.length);
    assert.equal(entry.sha256,createHash('sha256').update(bytes).digest('hex'));
    assert.equal(manifest.coverage.fullClone,false);
    assert.equal(e.effects.onSave+e.effects.onLoad+e.effects.show,0);
});

test('continuity schema rejects unknown, incomplete and invalid records even under explicit partial',async()=>{
    const mutations=[
        "request.continuity.formatVersion=2", "request.continuity.extra=true",
        "delete request.continuity.firstExport.answeredAt", "request.continuity.firstExport.answer='not-asked'",
        "request.continuity.firstExport.answeredAt='2026-02-30T00:00:00.000Z'",
        "request.continuity.firstExport.answeredAt='2026-10-30'", "request.continuity.firstExport.modVersion=''",
        "request.continuity.firstExport.saveMechanism=42", "request.continuity.firstExport.settings={}",
        "request.continuity=[]", "request.continuity.firstExport.modVersion='x'.repeat(129)"
    ];
    for(const change of mutations){
        const e=setup();promptRecord(e);e.run(change+";request.missingPolicy='explicit-partial';");
        const r=await run(e,async function(){return await builder.build(request);});
        assert.equal(r.ok,false,change);assert.equal(r.code,'CONTINUITY_INVALID',change);
    }
});

test('wrong game continuity fails; executable metadata never runs and errors do not become partial',async()=>{
    const e=setup();promptRecord(e);
    const r=await run(e,async function(){
        request.missingPolicy='explicit-partial';request.continuity.gameId='another-game';
        const wrong=await builder.build(request);request.continuity.gameId=Config.saves.id;
        globalThis.continuityEffects=0;
        Object.defineProperty(request.continuity.firstExport,'answer',{get(){continuityEffects++;return 'accepted';},enumerable:true,configurable:true});
        const getter=await builder.build(request);
        Object.defineProperty(request.continuity.firstExport,'answer',{value:'accepted',enumerable:true,configurable:true,writable:true});
        request.continuity.firstExport.modVersion='@@revive@@globalThis.continuityEffects++';
        const revival=await builder.build(request);
        return {wrong,getter,revival,effects:continuityEffects};
    });
    assert.equal(r.wrong.code,'GAME_MISMATCH');assert.equal(r.getter.code,'CODEC_UNSUPPORTED_TYPE');
    assert.equal(r.revival.ok,false);assert.equal(r.effects,0);
});

test('prompt evidence cannot by itself turn an empty or entirely failed selection into a backup',async()=>{
    const e=setup();promptRecord(e);
    const r=await run(e,async function(){
        request.mods=null;request.saves=[];const empty=await builder.build(request);
        request.saves=[{kind:'current',text:'broken'}];request.missingPolicy='explicit-partial';
        return {empty,failed:await builder.build(request)};
    });
    assert.equal(r.empty.code,'EMPTY_SELECTION');assert.equal(r.failed.code,'EMPTY_SELECTION');
});

function automaticState(e){
    e.run(`var rows=new Map(),stateFault={},stateReads=0,blobs=new Map();
        function createFirstExportStore(){return {
            async read(id){stateReads++;stateFault.onRead?.();return rows.get(id);},
            async insert(row){if(rows.has(row.gameId))return {created:false,row:rows.get(row.gameId)};
                rows.set(row.gameId,row);return {created:true,row};}
        };}
        host.document={};host.URL={createObjectURL:blob=>{const id='blob:'+host.crypto.randomUUID();blobs.set(id,blob);return id;},revokeObjectURL:id=>blobs.delete(id)};
        var services=createBackupServices(host,'backup-only');delete request.continuity;
    `);
}

test('common export automatically includes verified stored outcome and freezes sources before the state read',async()=>{
    const e=setup();promptRecord(e);e.run('var outcome=request.continuity;');automaticState(e);
    const r=await run(e,async function(){
        const saved=await services.recordFirstExport(outcome);
        stateFault.onRead=()=>{request.saves[0].text='broken';request.mods=null;};
        const prepared=await services.prepareFull(request);
        if(!prepared.ok)return {saved,prepared};
        const bytes=new Uint8Array(await [...blobs.values()][0].arrayBuffer());services.dispose();
        return {saved,prepared,bytes,remaining:blobs.size};
    });
    assert.equal(r.saved.ok,true);assert.equal(r.prepared.ok,true,JSON.stringify(r.prepared));assert.equal(r.remaining,0);
    const zip=await JSZip.loadAsync(new Uint8Array(r.bytes),{checkCRC32:true});
    const manifest=JSON.parse(await zip.file('manifest.json').async('string'));
    const recordText=await zip.file('state/continuity.json').async('string');
    assert.equal(JSON.parse(recordText).firstExport.answer,'declined');
    assert.equal(createHash('sha256').update(recordText).digest('hex'),r.saved.value.revision);
    assert.equal(manifest.entries.length,7);assert.equal(manifest.selection.mods.names,'all');
    assert.equal(manifest.continuity.state,'included');assert.equal(manifest.coverage.fullClone,false);
});

test('automatic export with no record explicitly stays not-provided and never invents an answer',async()=>{
    const e=setup();automaticState(e);
    const r=await run(e,async function(){const prepared=await services.prepareFull(request);services.dispose();return {prepared,count:rows.size,reads:stateReads};});
    assert.equal(r.prepared.ok,true,JSON.stringify(r.prepared));assert.equal(r.count,0);assert.equal(r.reads,1);
    assert.equal(r.prepared.value.manifest.continuity.state,'not-provided');
});

test('bad stored evidence blocks even explicit-partial without creating a URL or overwriting the record',async()=>{
    const e=setup();promptRecord(e);e.run('var outcome=request.continuity;');automaticState(e);
    const r=await run(e,async function(){
        await services.recordFirstExport(outcome);rows.get(Config.saves.id).text+=' ';
        request.missingPolicy='explicit-partial';const result=await services.prepareFull(request);
        return {result,urls:blobs.size,count:rows.size};
    });
    assert.equal(r.result.code,'HASH_MISMATCH');assert.equal(r.urls,0);assert.equal(r.count,1);
});

test('explicit metadata/null remains explicit, and disposal while reading automatic evidence publishes no URL',async()=>{
    const e=setup();automaticState(e);
    const r=await run(e,async function(){
        request.continuity=null;stateFault.onRead=()=>{throw Error('Explicit request must not scan stored records');};
        const explicit=await services.prepareFull(request);if(explicit.ok)services.release(explicit.value.handle);
        delete request.continuity;stateFault.onRead=()=>services.dispose();const cancelled=await services.prepareFull(request);
        return {explicit,cancelled,urls:blobs.size};
    });
    assert.equal(r.explicit.ok,true,JSON.stringify(r.explicit));assert.equal(r.cancelled.code,'CANCELLED');assert.equal(r.urls,0);
});

test('511 small normal saves fit one independently verified ZIP; count overflow remains an explicit error',async()=>{
    const e=setup(),r=await run(e,async function(){
        request.mods=null;request.saves=Array.from({length:511},()=>({kind:'implicit',text:text,backupId:host.crypto.randomUUID(),nativeOnly:true}));
        const built=await builder.build(request);request.saves=Array.from({length:4094},()=>({kind:'current',text:text}));
        return {built,overflow:await builder.build(request)};
    });
    assert.equal(r.built.ok,true,JSON.stringify(r.built));assert.equal(r.overflow.code,'ARCHIVE_LIMIT');
    const zip=await JSZip.loadAsync(new Uint8Array(r.built.value.bytes),{checkCRC32:true});
    const manifest=JSON.parse(await zip.file('manifest.json').async('string'));
    assert.equal(manifest.entries.length,511);assert.equal(manifest.coverage.fullClone,false);
    for(const entry of manifest.entries){
        const bytes=await zip.file(entry.path).async('uint8array');assert.equal(bytes.length,entry.bytes);
        assert.equal(createHash('sha256').update(bytes).digest('hex'),entry.sha256);
    }
});


function inspectionSetup(){const e=setup();e.run(`host.StartConfig={version:'owned-test'};host.engineVersion='owned-test-engine';var BB={maxEntries:4096,maxArchiveBytes:134217728,maxEntryBytes:134217728,maxMs:60000},inspector=createFullArchiveInspector(host),services=createBackupServices(host,'backup-only');async function forge(mutator){const parsed=await createZipStore(host).read(built.value.bytes,BB),files=parsed.files.map(f=>({path:f.path,bytes:new Uint8Array(f.bytes)})),manifest=JSON._real_parse(new host.TextDecoder().decode(files.find(f=>f.path==='manifest.json').bytes));await mutator(manifest,files);files.find(f=>f.path==='manifest.json').bytes=new host.TextEncoder().encode(JSON._real_stringify(manifest));return (await createZipStore(host).build(files)).bytes;}async function rebind(e,files){const f=files.find(f=>f.path===e.path);e.bytes=f.bytes.length;e.sha256=await createByteTools(host).sha256(f.bytes);}`);return e;}
test('selected full ZIP admission checks normal contents, ordered nested mods and compatibility without writes or state apply',async()=>{const e=inspectionSetup(),r=await run(e,async function(){var built=await builder.build(request);const valid=await inspector.inspect(built.value.bytes,BB),throughServices=await services.inspectFull(built.value.bytes,BB);host.StartConfig.version='other';const changed=await inspector.inspect(built.value.bytes,BB);return {valid,throughServices,changed};});assert.equal(r.valid.ok,true,JSON.stringify(r.valid));assert.equal(r.valid.value.saves.length,3);assert.equal(r.valid.value.modManifest.entries.length,2);assert.equal(r.valid.value.contentVerified,true);assert.equal(r.valid.value.fullGameClone,false);assert.equal(r.valid.value.stateApplied,false);assert.equal(r.valid.value.persistentDataWritten,false);assert.equal(r.valid.value.modsInstalled,false);assert.equal(r.valid.value.sourceAuthenticated,false);assert.equal(r.throughServices.ok,true);assert.equal(r.changed.ok,true);assert.equal(r.changed.value.compatibility.gameVersion,false);assert.equal(e.effects.onSave+e.effects.onLoad+e.effects.show,0);});
test('explicit partial ZIPs retain missing mod facts; fake full coverage and declared summaries are rejected after valid CRC',async()=>{const e=inspectionSetup(),r=await run(e,async function(){Object.defineProperty(readers['A-mod'],'zip',{get(){throw Error('GC');}});request.missingPolicy='explicit-partial';globalThis.built=await builder.build(request);const valid=await inspector.inspect(built.value.bytes,BB),coverage=await inspector.inspect(await forge(m=>{m.coverage.fullClone=true;}),BB),summary=await inspector.inspect(await forge(m=>{m.entries.find(e=>e.kind==='slot-save').historyCount++;}),BB),missing=await inspector.inspect(await forge(m=>{m.missingItems=[];m.completion='complete';}),BB);return {valid,coverage,summary,missing};});assert.equal(r.valid.ok,true,JSON.stringify(r.valid));assert.equal(r.valid.value.manifest.completion,'partial');assert.equal(r.valid.value.manifest.missingItems.length,1);assert.equal(r.coverage.code,'ARCHIVE_FORMAT_INVALID');assert.equal(r.summary.code,'HASH_MISMATCH');assert.equal(r.missing.code,'ARCHIVE_FORMAT_INVALID');});
test('manifest entries must bind exactly the selected native sources and all files',async()=>{const e=inspectionSetup();await run(e,async function(){request.mods=null;globalThis.built=await builder.build(request);});for(const edit of ["m.entries[0].kind='unknown'","m.selection.saves.find(s=>s.kind==='slot').slotRef.id='9'","files.push({path:'undeclared.txt',bytes:new Uint8Array([1])})","m.entries.splice(0,1);files.splice(files.findIndex(f=>f.path.startsWith('saves/')),1)","m.entries[1].entryId=m.entries[0].entryId","m.continuity={state:'included',path:'state/continuity.json'}"]){e.context.editSource=edit;const r=await run(e,async function(){return inspector.inspect(await forge(new Function('m','files',editSource)),BB);});assert.equal(r.ok,false,edit);assert.equal(r.value,undefined,edit);assert.equal(r.details.stateApplied,false);}});
test('re-signed bad native text or nested mod identity fails semantic validation',async()=>{const e=inspectionSetup(),r=await run(e,async function(){globalThis.built=await builder.build(request);const native=await inspector.inspect(await forge(async(m,files)=>{const e=m.entries.find(x=>x.kind==='current-save');files.find(f=>f.path===e.path).bytes=new host.TextEncoder().encode('broken');await rebind(e,files);}),BB);const mod=await inspector.inspect(await forge(async(m,files)=>{const e=m.entries.find(x=>x.kind==='mod-package'),f=files.find(f=>f.path===e.path),inner=await createZipStore(host).read(f.bytes,BB);inner.files.find(f=>f.path==='boot.json').bytes=new host.TextEncoder().encode(JSON._real_stringify({name:'other',version:'1'}));f.bytes=(await createZipStore(host).build(inner.files)).bytes;await rebind(e,files);const mmEntry=m.entries.find(x=>x.kind==='mod-manifest'),mf=files.find(f=>f.path===mmEntry.path),mm=JSON._real_parse(new host.TextDecoder().decode(mf.bytes)),row=mm.entries.find(x=>x.entryId===e.entryId);row.byteSha256=e.sha256;row.byteCount=e.bytes;mf.bytes=new host.TextEncoder().encode(JSON._real_stringify(mm));await rebind(mmEntry,files);}),BB);return {native,mod};});assert.equal(r.native.ok,false);assert.equal(r.mod.code,'HASH_MISMATCH');});
test('continuity is source-checked, cancellation and disposal publish no inspection result',async()=>{const e=inspectionSetup(),r=await run(e,async function(){request.mods=null;request.continuity={formatVersion:1,gameId:host.Config.saves.id,firstExport:{answer:'dismissed',answeredAt:'2026-11-16T00:00:00.000Z',modVersion:'test',saveMechanism:null}};globalThis.built=await builder.build(request);const valid=await inspector.inspect(built.value.bytes,BB);const mismatch=await inspector.inspect(await forge(async(m,files)=>{const e=m.entries.find(x=>x.kind==='continuity'),f=files.find(f=>f.path===e.path),r=JSON._real_parse(new host.TextDecoder().decode(f.bytes));r.gameId='other';f.bytes=new host.TextEncoder().encode(JSON._real_stringify(r));await rebind(e,files);}),BB);const c=new host.AbortController(),pending=services.inspectFull(built.value.bytes,BB,{signal:c.signal});c.abort();const cancelled=await pending;services.dispose();return {valid,mismatch,cancelled,disposed:await services.inspectFull(built.value.bytes,BB)};});assert.equal(r.valid.ok,true,JSON.stringify(r.valid));assert.equal(r.valid.value.continuity.firstExport.answer,'dismissed');assert.equal(r.mismatch.code,'GAME_MISMATCH');assert.equal(r.cancelled.code,'CANCELLED');assert.equal(r.disposed.code,'MODULE_DISPOSED');});


test('container inspection yields to game and optional realtime priority and refuses unknown protocols without IO writes',async()=>{const e=inspectionSetup(),r=await run(e,async function(){const built=await builder.build(request);host.Engine={isIdle:()=>false};const game=await inspector.inspect(built.value.bytes,BB);host.Engine={isIdle:()=>true};host.rewindReadPriority=ok({version:1,realtimeBusy:true});const realtime=await inspector.inspect(built.value.bytes,BB);host.rewindReadPriority=ok({version:2,realtimeBusy:false});const unknown=await inspector.inspect(built.value.bytes,BB);host.rewindReadPriority=ok({version:1,realtimeBusy:false});const pending=inspector.inspect(built.value.bytes,BB);host.rewindReadPriority=ok({version:1,realtimeBusy:true});const late=await pending;host.rewindReadPriority=null;return {game,realtime,unknown,late,retry:await inspector.inspect(built.value.bytes,BB)};});assert.equal(r.game.code,'OPERATION_BUSY');assert.equal(r.realtime.code,'OPERATION_BUSY');assert.equal(r.unknown.code,'PRIORITY_UNAVAILABLE');assert.equal(r.late.code,'OPERATION_BUSY');assert.equal(r.retry.ok,true,JSON.stringify(r.retry));for(const x of [r.game,r.realtime,r.unknown,r.late])assert.equal(x.value,undefined);});


function logInspectionSetup(){const e=inspectionSetup();e.run(`var logCodec=createArchiveLogContent(host);async function logPacket(rows,pending=0){const text=rows.map(r=>JSON._real_stringify(r)+'\\n').join('');return {format:'ab2-runtime-log-jsonl-v1',mimeType:'application/x-ndjson;charset=utf-8',scope:'rewind|'+host.Config.saves.id,text,entries:rows.length,byteCount:new host.TextEncoder().encode(text).length,sha256:await createByteTools(host).sha256(new host.TextEncoder().encode(text)),durableSnapshot:true,indexCoverageVerified:true,pendingIncluded:false,pendingEventsAtStart:pending,pendingEventsAtFinish:pending,downloadRequested:false,fullClone:false};}function logRow(){return {schemaVersion:1,id:host.crypto.randomUUID(),scope:'rewind|'+host.Config.saves.id,createdAt:'2026-11-16T00:00:00.000Z',kind:'snapshot',environment:{namespace:host.Config.saves.id,gameVersion:'old-version',userAgent:'old-browser'},details:{note:'中文'}};}`);return e;}

test('v2 full container carries verified independent JSONL and pending exclusions while v1 stays strict',async()=>{const e=logInspectionSetup(),r=await run(e,async function(){request.mods=null;const old=await builder.build(request);request.runtimeLog=await logPacket([logRow()],2);const built=await builder.build(request),read=await inspector.inspect(built.value.bytes,BB);return {old,built,read};});assert.equal(r.old.value.manifest.packageVersion,1);assert.equal(r.built.value.manifest.packageVersion,2);assert.equal(r.built.warnings.some(w=>w.code==='LOG_PENDING_EXCLUDED'),true);assert.equal(r.read.ok,true,JSON.stringify(r.read));assert.equal(r.read.value.runtimeLog.entries,1);assert.equal(r.read.value.runtimeLog.recordsVerified,true);assert.equal(r.read.value.runtimeLog.durableOriginAuthenticated,false);assert.equal(r.read.value.runtimeLog.pendingEventsAtStart,2);assert.equal(r.read.value.fullGameClone,false);assert.equal(r.read.value.persistentDataWritten,false);});

test('empty durable log can be the sole explicit archive content without inventing events',async()=>{const e=logInspectionSetup(),r=await run(e,async function(){request.saves=[];request.mods=null;request.runtimeLog=await logPacket([]);const built=await builder.build(request);return {built,read:await inspector.inspect(built.value.bytes,BB)};});assert.equal(r.built.ok,true,JSON.stringify(r.built));assert.equal(r.read.ok,true,JSON.stringify(r.read));assert.equal(r.read.value.runtimeLog.text,'');assert.equal(r.read.value.manifest.entries.length,2);});

test('bad log checksums counts source binding duplicate identity ordering and revival scripts are refused without executing',async()=>{for(const edit of ["p.sha256='f'.repeat(64)","p.entries++","p.scope='rewind|other'","rows[0].environment.namespace='other';p=await logPacket(rows)","rows.push({...rows[0]});p=await logPacket(rows)","rows.push({...rows[0],id:host.crypto.randomUUID(),createdAt:'2025-01-01T00:00:00.000Z'});p=await logPacket(rows)","rows[0].details.script=['(revive:eval)','globalThis.didRun=true'];p=await logPacket(rows)"]){const e=logInspectionSetup();e.context.edit=edit;const r=await run(e,async function(){let rows=[logRow()],p=await logPacket(rows);await eval('(async()=>{'+edit+'})()');request.mods=null;request.runtimeLog=p;return {out:await builder.build(request),didRun:globalThis.didRun};});assert.equal(r.out.ok,false,edit);assert.equal(r.didRun,undefined);}});

test('v2 descriptor/body/selection and package version are all bound after valid ZIP CRC',async()=>{const e=logInspectionSetup();await run(e,async function(){request.mods=null;request.runtimeLog=await logPacket([logRow()]);globalThis.built=await builder.build(request);});for(const edit of ["m.packageVersion=1","m.selection.runtimeLog=false","m.runtimeLog.path='other.jsonl'","const e=m.entries.find(e=>e.kind==='runtime-log-info'),f=files.find(f=>f.path===e.path),v=JSON._real_parse(new host.TextDecoder().decode(f.bytes));v.text='shadow';f.bytes=new host.TextEncoder().encode(JSON._real_stringify(v));await rebind(e,files)","const e=m.entries.find(e=>e.kind==='runtime-log-info'),f=files.find(f=>f.path===e.path),v=JSON._real_parse(new host.TextDecoder().decode(f.bytes));v.sha256='f'.repeat(64);f.bytes=new host.TextEncoder().encode(JSON._real_stringify(v));await rebind(e,files)"]){e.context.mutate=edit;const r=await run(e,async function(){return inspector.inspect(await forge(new Function('m','files','return (async()=>{'+mutate+'})()')),BB);});assert.equal(r.ok,false,edit);assert.equal(r.details.stateApplied,false);}});

test('log validation freezes before yielding, obeys cancellation and leaves no partial container',async()=>{const e=logInspectionSetup(),r=await run(e,async function(){const rows=Array.from({length:65},(_,i)=>({...logRow(),createdAt:new Date(Date.UTC(2026,0,1,0,0,i)).toISOString()})),packet=await logPacket(rows),c=new host.AbortController(),pending=logCodec.verify(packet,{signal:c.signal});packet.text='changed';c.abort();try{await pending;return {passed:true};}catch(e){return {code:e.code};}});assert.equal(r.code,'CANCELLED');});


function settingsInspectionSetup(){const e=logInspectionSetup();e.run(`async function settingRecord(){return createHistoricalSettingsRecord(host).capture({historicalDelayMs:137,automaticHistoricalParameters:null},{namespace:host.Config.saves.id,gameVersion:host.StartConfig.version,engineVersion:host.engineVersion});}async function signSettings(r){const {recordSha256,...body}=r;r.recordSha256=await createByteTools(host).sha256(new host.TextEncoder().encode(JSON._real_stringify(body)));}`);return e;}

test('v2 carries live or stored historical settings independently of logs and never claims all settings or applies them',async()=>{for(const withLog of [true,false]){const e=settingsInspectionSetup();e.context.withLog=withLog;const r=await run(e,async function(){request.mods=null;request.historicalSettings=await settingRecord();if(withLog)request.runtimeLog=await logPacket([logRow()]);const built=await builder.build(request);return {built,read:await inspector.inspect(built.value.bytes,BB)};});assert.equal(r.built.ok,true,JSON.stringify(r.built));assert.equal(r.read.ok,true,JSON.stringify(r.read));assert.equal(r.built.value.manifest.packageVersion,2);assert.equal(r.read.value.historicalSettings.record.settings.historicalDelayMs,137);assert.equal(r.read.value.historicalSettings.coverage,'historical-runtime-only');assert.equal(r.read.value.historicalSettings.settingsApplied,false);assert.equal(r.read.value.historicalSettings.record.revision,undefined);assert.equal(r.read.value.historicalSettings.compatible,true);assert.equal(!!r.read.value.runtimeLog,withLog);assert.equal(r.built.warnings.some(w=>w.code==='SETTINGS_PARTIAL_SCOPE'),true);}});

test('known stored v1 settings remain portable and older compatible namespace is reported rather than migrated',async()=>{const e=settingsInspectionSetup(),r=await run(e,async function(){const record=await settingRecord();record.schemaVersion=1;record.revision=7;record.environment.gameVersion='older';await signSettings(record);request.mods=null;request.saves=[];request.historicalSettings=record;const built=await builder.build(request);return {built,read:await inspector.inspect(built.value.bytes,BB)};});assert.equal(r.built.ok,true,JSON.stringify(r.built));assert.equal(r.read.ok,true,JSON.stringify(r.read));assert.equal(r.read.value.historicalSettings.record.revision,7);assert.equal(r.read.value.historicalSettings.compatible,false);assert.equal(r.read.value.historicalSettings.settingsApplied,false);assert.equal(r.built.warnings.some(w=>w.code==='SETTINGS_ENVIRONMENT_DIFFERS'),true);});

test('settings checksums namespace unknown fields and invalid nested parameters are rejected even when re-signed',async()=>{for(const edit of ["r.recordSha256='f'.repeat(64)","r.scope=r.environment.namespace='other';await signSettings(r)","r.settings.extra=true;await signSettings(r)","r.settings.historicalDelayMs=-1;await signSettings(r)","r.settings.automaticHistoricalParameters={request:{backends:['legacy'],includeImplicit:false},budget:{}};await signSettings(r)","r.revision=1;await signSettings(r)"]){const e=settingsInspectionSetup();e.context.edit=edit;const out=await run(e,async function(){const r=await settingRecord();await eval('(async()=>{'+edit+'})()');request.mods=null;request.historicalSettings=r;return builder.build(request);});assert.equal(out.ok,false,edit);}});

test('v2 settings selection coverage and entry are bound while unknown format changes fail after valid CRC',async()=>{const e=settingsInspectionSetup();await run(e,async function(){request.mods=null;request.historicalSettings=await settingRecord();globalThis.built=await builder.build(request);});for(const edit of ["delete m.selection.historicalSettings","m.historicalSettings.coverage='all-settings'","m.entries.find(e=>e.kind==='historical-settings').formatVersion='future'","m.packageVersion=1"]){e.context.edit=edit;const r=await run(e,async function(){return inspector.inspect(await forge(new Function('m','files',edit)),BB);});assert.equal(r.ok,false,edit);assert.equal(r.details.settingsApplied,undefined);assert.equal(r.details.stateApplied,false);}});

test('backup scope is transported under matching paths and re-signed module path swaps are rejected',async()=>{const e=logInspectionSetup(),r=await run(e,async function(){request.mods=null;const row=logRow();row.scope='backup|'+host.Config.saves.id;request.runtimeLog=await logPacket([row]);request.runtimeLog.scope=row.scope;globalThis.built=await builder.build(request);const valid=await inspector.inspect(built.value.bytes,BB),swapped=await inspector.inspect(await forge(async(m,files)=>{for(const entry of m.entries.filter(e=>e.kind==='runtime-log'||e.kind==='runtime-log-info')){const f=files.find(f=>f.path===entry.path);entry.path=entry.path.replace('/backup.','/rewind.');f.path=entry.path;}m.runtimeLog.path=m.runtimeLog.path.replace('/backup.','/rewind.');m.runtimeLog.descriptorPath=m.runtimeLog.descriptorPath.replace('/backup.','/rewind.');}),BB);request.runtimeLog.scope='unknown|'+host.Config.saves.id;const unknown=await builder.build(request);return {built,valid,swapped,unknown};});assert.equal(r.built.ok,true);assert.equal(r.valid.ok,true,JSON.stringify(r.valid));assert.equal(r.valid.value.manifest.runtimeLog.path,'logs/backup.jsonl');assert.equal(r.swapped.code,'ARCHIVE_FORMAT_INVALID');assert.equal(r.swapped.value,undefined);assert.equal(r.unknown.code,'GAME_MISMATCH');});

function multiLogInspectionSetup(){const e=settingsInspectionSetup();e.run(`async function modulePackets(){const a=logRow(),b=logRow();b.scope='backup|'+host.Config.saves.id;const first=await logPacket([b]),second=await logPacket([a],1);first.scope=b.scope;return [first,second];}`);return e;}
test('v3 carries both module packets under one confirmed aggregate budget and freezes inputs before IO',async()=>{const e=multiLogInspectionSetup(),r=await run(e,async function(){request.mods=null;request.saves=[];request.runtimeLogs=await modulePackets();request.historicalSettings=await settingRecord();const p=builder.build(request);request.runtimeLogs[0].text='mutated';request.runtimeLogs.reverse();const built=await p;return {built,read:await inspector.inspect(built.value.bytes,BB)};});assert.equal(r.built.ok,true,JSON.stringify(r.built));assert.equal(r.built.value.manifest.packageVersion,3);const set=r.built.value.manifest.runtimeLogs;assert.deepEqual(JSON.parse(JSON.stringify(set.budget)),{maxEntries:20000,maxBytes:16777216});assert.equal(set.totalEntries,2);assert.equal(r.read.ok,true,JSON.stringify(r.read));assert.equal(r.read.value.runtimeLogs.length,2);assert.equal(r.read.value.runtimeLogs[0].scope.split('|')[0],'backup');assert.equal(r.read.value.runtimeLogs[1].scope.split('|')[0],'rewind');assert.equal(r.read.value.runtimeLog,null);assert.equal(r.read.value.historicalSettings.coverage,'historical-runtime-only');assert.equal(r.read.value.settingsApplied,false);assert.ok(r.built.warnings.some(w=>w.code==='LOG_PENDING_EXCLUDED'&&w.module==='rewind'));assert.equal(r.read.value.fullGameClone,false);});

test('combined UTF8 bytes and entries share one admission limit without dropping a module under explicit-partial',async()=>{const e=multiLogInspectionSetup(),r=await run(e,async function(){request.mods=null;request.runtimeLogs=await modulePackets();const exact=request.runtimeLogs.reduce((n,p)=>n+p.byteCount,0),chars=request.runtimeLogs.reduce((n,p)=>n+p.text.length,0);request.missingPolicy='explicit-partial';request.runtimeLogBudget={maxEntries:1};const entries=await builder.build(request);request.runtimeLogBudget={maxBytes:exact-1};const bytes=await builder.build(request);request.runtimeLogBudget={maxEntries:2,maxBytes:exact};const exactResult=await builder.build(request);return {entries,bytes,exactResult,read:await inspector.inspect(exactResult.value.bytes,BB),exact,chars};});assert.equal(r.entries.code,'LOG_EXPORT_LIMIT');assert.equal(r.bytes.code,'LOG_EXPORT_LIMIT');assert.equal(r.entries.value,undefined);assert.equal(r.bytes.value,undefined);assert.ok(r.exact>r.chars);assert.equal(r.exactResult.ok,true);assert.equal(r.read.ok,true);assert.equal(r.read.value.manifest.runtimeLogs.totalBytes,r.exact);});

test('multi-module selection rejects empty duplicates mixed legacy inputs invalid bounds and source before output',async()=>{const e=multiLogInspectionSetup(),r=await run(e,async function(){request.mods=null;const packets=await modulePackets(),results=[];for(const logs of [[],[packets[0],packets[0]],[...packets,packets[0]],null]){request.runtimeLogs=logs;results.push(await builder.build(request));}request.runtimeLogs=packets;request.runtimeLog=null;results.push(await builder.build(request));delete request.runtimeLog;request.runtimeLogBudget={maxBytes:0};results.push(await builder.build(request));request.runtimeLogBudget={unknown:1};results.push(await builder.build(request));delete request.runtimeLogBudget;request.runtimeLogs[1].scope='rewind|foreign';results.push(await builder.build(request));return results;});assert.equal(r.length,8);assert.ok(r.every(x=>!x.ok&&!x.value));assert.equal(r.at(-1).code,'GAME_MISMATCH');});

test('re-signed v3 totals budgets modules source ordering and paths cannot lie about combined coverage',async()=>{const e=multiLogInspectionSetup(),r=await run(e,async function(){request.mods=null;request.runtimeLogs=await modulePackets();globalThis.built=await builder.build(request);const changes=[m=>m.runtimeLogs.totalEntries++,m=>m.runtimeLogs.totalBytes++,m=>m.runtimeLogs.budget.maxEntries=1,m=>m.runtimeLogs.budget.unknown=1,m=>delete m.runtimeLogs.budget.maxBytes,m=>m.runtimeLogs.entries.reverse(),m=>m.selection.runtimeLogs=['backup','backup'],m=>m.runtimeLogs.entries[0].scope='backup|foreign',m=>m.runtimeLogs.entries[0].descriptorPath='logs/rewind.json',m=>m.selection.historicalSettings=false,m=>m.packageVersion=2,m=>m.runtimeLog={state:'not-provided',path:null,descriptorPath:null}];const results=[];for(const change of changes)results.push(await inspector.inspect(await forge(async m=>change(m)),BB));return results;});assert.equal(r.length,12);assert.ok(r.every(x=>!x.ok&&!x.value));assert.ok(r.some(x=>x.code==='LOG_EXPORT_LIMIT'));});

test('v3 late cancellation returns no partially verified module set',async()=>{const e=multiLogInspectionSetup(),r=await run(e,async function(){request.mods=null;request.runtimeLogs=await modulePackets();const built=await builder.build(request),ac=new host.AbortController(),read=inspector.inspect(built.value.bytes,BB,{signal:ac.signal});ac.abort();return await read;});assert.equal(r.code,'CANCELLED');assert.equal(r.value,undefined);assert.equal(r.details.partialResultReturned,false);});

test('partial inspection verifies declared native files independently without recovery',async()=>{
 const e=setup();Object.assign(e.context,{DecompressionStream});
 e.run("host.DecompressionStream=DecompressionStream;host.StartConfig=StartConfig;text=codec.captureCurrent({historyDepth:'all'}).value.text;request.saves.forEach(s=>s.text=text);");
 const built=await e.run('builder.build(request)');
 const z=await JSZip.loadAsync(new Uint8Array(built.value.bytes));
 const m=JSON.parse(await z.file('manifest.json').async('string'));
 const damaged=m.entries.find(v=>v.kind==='slot-save');z.file(damaged.path,'bad');
 const inspect=async compression=>{
   e.context.archiveBytes=await z.generateAsync({type:'uint8array',compression});
   return e.run('createFullArchiveInspector(host).inspectPartial(archiveBytes,{maxEntries:100,maxEntryBytes:1048576,maxArchiveBytes:4194304,maxMs:60000})');
 };
 for(const compression of ['STORE','DEFLATE']){
   const r=await inspect(compression);
   assert.equal(r.ok,true,JSON.stringify(r));assert.equal(r.value.saves.length,2,JSON.stringify(r.value.problems));
   assert.equal(r.value.loadVerified,false);assert.equal(r.value.problems.some(v=>v.code==='HASH_MISMATCH'),true);
 }
 const implicit=m.entries.find(v=>v.kind==='implicit-save');
 delete implicit.backupId;delete m.selection.saves.find(v=>v.kind==='implicit').backupId;
 z.file('manifest.json',JSON.stringify(m));
 assert.equal((await inspect('STORE')).value.saves.length,1);
 const current=m.entries.find(v=>v.kind==='current-save');
 m.entries.push({...current,entryId:webcrypto.randomUUID(),path:'ambiguous.save'});
 z.file('manifest.json',JSON.stringify(m));
 assert.equal((await inspect('STORE')).value.saves.length,0);
 m.packageVersion=14;z.file('manifest.json',JSON.stringify(m));
 assert.equal((await inspect('STORE')).ok,false);
 assert.equal(e.effects.onLoad+e.effects.onSave,0);
});

test('v14 preserves unconvertible IDB data only in partial packages and never publishes it as a save',async()=>{
 const e=inspectionSetup();
 e.run(fs.readFileSync(path.join(root,'src/backup/idb-record.js'),'utf8'));
 const r=await run(e,async function(){
  const graph=encodeIDBRecordGraph([[{slot:4,data:{mod:new Map([[1,2]])}},undefined]]);
  const payload=JSON._real_stringify(['ab2-idb-records-v1','owned',[4],graph]);
  const b=createByteTools(host),content=b.bytes(payload);
  request.idbCopy=JSON._real_stringify({format:'ab2-idb-copy-v1',payload,byteCount:content.length,sha256:await b.sha256(content)});
  request.mods=null;request.saves=[];request.missingItems=[{kind:'slot',ref:'idb:4',code:'SLOT_READ_FAILED'},
    {kind:'slot',ref:'idb:2',code:'SLOT_READ_FAILED'},
    {kind:'idb-original',ref:'idb:2',code:'IDB_TYPE_UNSUPPORTED'}];
  const stopped=await builder.build(request);
  request.missingPolicy='explicit-partial';
  const result=await builder.build(request);
  if(!result.ok)return result;
  const checked=await inspector.inspect(result.value.bytes,BB);
  request.saves=[{kind:'current',text}];
  const mixed=await builder.build(request);
  const again=await inspector.inspect(mixed.value.bytes,BB);
  request.missingItems[0].ref='idb:1';
  const wrong=await builder.build(request);
  request.missingItems=[];
  request.saves=[{kind:'slot',slotRef:{backend:'idb',kind:'manual',id:'4'},text,sourceRevision:'a'.repeat(64)}];
  const paired=await builder.build(request);
  const projected=await inspector.inspect(paired.value.bytes,BB);
  return {stopped,checked,again,wrong,projected};
 });
 assert.equal(r.stopped?.code,'MISSING_CONTENT',JSON.stringify(r));
 assert.equal(r.checked.ok,true,JSON.stringify(r.checked));assert.equal(r.checked.value.saves.length,0);
 assert.equal(r.checked.value.manifest.completion,'partial');assert.equal(r.checked.value.idbOriginals.loadable,false);
 assert.deepEqual([...r.checked.value.idbOriginals.ids],[4]);
 assert.deepEqual({...r.checked.value.manifest.missingItems[2]},{kind:'idb-original',ref:'idb:2',code:'IDB_TYPE_UNSUPPORTED'});
 assert.equal(r.again.value.saves.length,1);assert.equal(r.wrong.ok,false);
 assert.equal(r.projected.value.saves.length,1);assert.equal(r.projected.value.idbOriginals.ids[0],4);
 assert.equal(r.projected.value.manifest.warnings[0].code,'IDB_PROJECTION_WITH_ORIGINAL');
});

test('v14 opaque legacy container survives without parsing its inner text or publishing a save',async()=>{
 const e=inspectionSetup(),r=await run(e,async function(){
  const raw='unreadable (revive:eval)'+String.fromCharCode(0xd800);
  request.mods=null;request.saves=[];request.missingPolicy='explicit-partial';
  request.missingItems=[{kind:'legacy',ref:'saves',code:'SLOT_READ_FAILED'}];
  const packet={format:'ab2-legacy-text-v1',domId:Story.domId,key:'saves',raw,codeUnits:raw.length};
  request.legacyCopy=JSON._real_stringify(packet);
  const built=await builder.build(request);
  if(!built.ok)return built;
  const result=await inspector.inspect(built.value.bytes,BB);
  const parsed=await createZipStore(host).read(built.value.bytes,BB);
  const source=parsed.files.find(f=>f.path==='originals/legacy.json');
  const unchanged=JSON._real_parse(new host.TextDecoder().decode(source.bytes)).raw===raw;
  request.legacyCopy=JSON._real_stringify({...packet,domId:'different'});
  return {result,unchanged,wrong:await builder.build(request)};
 });
 assert.equal(r.result?.ok,true,JSON.stringify(r));assert.equal(r.unchanged,true);
 assert.equal(r.result.value.saves.length,0);assert.equal(r.result.value.legacyOriginal.loadable,false);
 assert.equal(r.wrong.ok,false);
});

test('ordinary writer reuses only local immutable output, external inspection remains passive and independent',async()=>{
 const e=inspectionSetup();
 const r=await run(e,async function(){
  const lz=host.LZString;
  let bodies=0,revivals=0;
  host.LZString={...lz,compressToBase64(text){if(text.includes('"history"'))bodies++;return lz.compressToBase64(text);}};
  const original=createDataTools;
  createDataTools=(...args)=>({...original(...args),fromNativeData(){revivals++;throw Error('revival');}});
  const fresh=createNativeSaveCodec(host);
  const envelope={id:Config.saves.id,state:{index:0,history:[{title:'one',variables:{opaque:['(revive:eval)','evil()']}}]}};
  const encoded=fresh.encodeNativeEnvelope(envelope,Story.domId);
  encoded.value.summary.historyCount=300;
  request.saves=[{kind:'current',text:encoded.value.text}];request.mods=null;
  const packed=await createFullArchive(host).build(request),atWrite=bodies;
  const inspected=await createFullArchiveInspector(host).inspect(packed.value.bytes,BB);
  const atInspect=bodies;
  request.saves[0].text+='AAAA';
  const invalid=await createFullArchive(host).build(request);
  return {revivals,atWrite,atInspect,inspected,invalid};
 });
 assert.equal(r.atWrite,1);assert.equal(r.atInspect,2);
 assert.equal(r.revivals,0);assert.equal(r.inspected.ok,true);assert.equal(r.invalid.ok,false);
});

function externalSetup(){
 const e=inspectionSetup();e.context.File=File;
 e.run(fs.readFileSync(path.join(root,'src/backup/original-file.js'),'utf8'));
 e.run(`async function seedOriginal(name='owned.save',bytes=[239,187,191,255,0,13,10]){
  const file=new File([new Uint8Array(bytes)],name);
  const ready=await prepareOriginalFile(host,file);
  request.mods=null;request.saves=[];request.externalOriginal=ready.value.blob;
  return ready.value;
 }`);
 return e;
}
test('v15 external only: two freezes, inert bytes, full admission before extraction',async()=>{
 const e=externalSetup(),r=await run(e,async function(){
  const item=await seedOriginal();
  let invoked=0;
  item.receipt.name='wrong.save';item.receipt.sha256='invalid';
  Object.defineProperty(item.blob,'arrayBuffer',{get(){invoked++;throw Error('unexpected');}});
  const pending=builder.build(builder.freeze(request));
  request.externalOriginal=null;
  const built=await pending;
  if(!built.ok)return built;
  const bytes=built.value.bytes;
  const full=await inspector.inspect(bytes,BB),preview=await inspector.inspectPartial(bytes,BB);
  const extracted=await services.inspectFull(bytes,BB,{},true);
  return {full,preview,extracted,invoked};
 });
 assert.ok(r.full?.ok,JSON.stringify(r));assert.equal(r.invoked,0);
 assert.equal(r.full.value.manifest.packageVersion,15);
 for(const v of [r.full.value,r.preview.value]){
  assert.equal(v.saves.length,0);assert.equal(v.externalOriginal.name,'owned.save');
  assert.equal(v.externalOriginal.loadable,false);assert.equal(v.externalOriginal.parsed,false);
  assert.equal(v.externalOriginal.sourceAuthenticated,false);assert.equal('blob' in v,false);
 }
 const x=r.extracted.value;
 assert.equal(x.archiveSha256,r.full.value.sha256);assert.equal(x.loadable,false);
 assert.match(x.filename,/^AutoBackup-original-[a-f0-9]{16}\.save$/);
 assert.deepEqual([...new Uint8Array(await x.blob.arrayBuffer())],[239,187,191,255,0,13,10]);
 assert.equal(e.effects.onLoad+e.effects.onSave+e.effects.show,0);
});

test('v15 rejects forged originals, getters, non-save files, clone fields and cancelled extraction',async()=>{
 const e=externalSetup(),r=await run(e,async function(){
  let called=0;
  const out=[];
  await seedOriginal('other.zip');out.push(await builder.build(request));
  const item=await seedOriginal('empty.save',[]);
  for(const bad of [{confirmedCollection:null},{storedAttachmentSnapshot:{}},
     {externalOriginal:{get size(){called++;},arrayBuffer(){called++;}}},{externalOriginal:new host.Blob([])}])
   out.push(await builder.build({...request,...bad}));
  const fake=Object.defineProperty({...request},'externalOriginal',{get(){called++;return item.blob;}});
  out.push(await builder.build(fake));
  const empty=await builder.build(request);
  if(!empty.ok)return empty;
  const controller=new host.AbortController();controller.abort();
  const cancelled=await inspector.inspect(empty.value.bytes,BB,{signal:controller.signal},true);
  const valid=await inspector.inspect(empty.value.bytes,BB,{},true);
  return {called,out,cancelled,valid};
 });
 assert.equal(r.called,0,JSON.stringify(r));assert.ok(r.out.every(v=>!v.ok));
 assert.equal(r.cancelled.code,'CANCELLED');assert.equal(r.valid.value.blob.size,0);
});

test('v15 rejects unbound or relabelled external bytes in both admission paths',async()=>{
 const e=externalSetup(),r=await run(e,async function(){
  host.StartConfig=StartConfig;text=codec.captureCurrent({historyDepth:'all'}).value.text;
  await seedOriginal('valid.save',[...new host.TextEncoder().encode(text)]);
  request.saves=[{kind:'current',text}];
  globalThis.built=await builder.build(request);
  const out=[];
  for(const mutate of [
   m=>{m.selection.externalOriginal.loadable=true;},
   m=>{m.selection.externalOriginal.entryId=host.crypto.randomUUID();},
   m=>{m.selection.externalOriginal.name='../evil.save';},
   m=>{m.selection.externalOriginal.byteCount++;},
   m=>{m.entries[0].kind='current-save';},
   m=>{m.packageVersion=14;},
   m=>{m.confirmedCollection={};},
   m=>{m.coverage.fullClone=true;},
   (m,files)=>{files.find(f=>f.path==='originals/external.bin').bytes[0]^=1;}
  ]){
   const bytes=await forge(mutate);
   out.push(await inspector.inspect(bytes,BB),await inspector.inspectPartial(bytes,BB),await inspector.inspect(bytes,BB,{},true));
  }
  return {out,full:await inspector.inspect(built.value.bytes,BB),partial:await inspector.inspectPartial(built.value.bytes,BB)};
 });
 assert.equal(r.out.length,27);assert.ok(r.out.every(v=>!v.ok));
 for(const v of [r.full,r.partial]){
  assert.ok(v.ok,JSON.stringify(v));assert.equal(v.value.saves.length,1,JSON.stringify(v.value.problems));
  assert.equal(v.value.saves[0].kind,'current');
 }
 assert.equal(e.effects.onLoad+e.effects.onSave+e.effects.show,0);
});

test('service transports v15 with v14 legacy and IDB, old inspection fixture verifies without File APIs',async()=>{
 const e=externalSetup();
 e.run(fs.readFileSync(path.join(root,'src/backup/idb-record.js'),'utf8'));
 const r=await run(e,async function(){
  await seedOriginal();
  const graph=encodeIDBRecordGraph([[{slot:9,data:{}},undefined]]);
  const payload=JSON._real_stringify(['ab2-idb-records-v1','owned',[9],graph]);
  const b=createByteTools(host),content=b.bytes(payload);
  request.idbCopy=JSON._real_stringify({format:'ab2-idb-copy-v1',payload,byteCount:content.length,sha256:await b.sha256(content)});
  request.legacyCopy=JSON._real_stringify({format:'ab2-legacy-text-v1',domId:Story.domId,key:'saves',raw:'hi',codeUnits:2});
  request.missingPolicy='explicit-partial';
  request.missingItems=[{kind:'legacy',ref:'saves',code:'SLOT_READ_FAILED'},{kind:'slot',ref:'idb:9',code:'SLOT_INCOMPLETE'}];
  let blob;
  host.URL={createObjectURL:v=>{blob=v;return 'blob:test';},revokeObjectURL(){}};host.document={};
  const result=await services.prepareFull(request);
  if(!result.ok)return result;
  const bytes=new Uint8Array(await blob.arrayBuffer());services.release(result.value.handle);
  return {bytes,full:await inspector.inspect(bytes,BB),preview:await inspector.inspectPartial(bytes,BB)};
 });
 assert.ok(r.full?.ok,JSON.stringify(r.full||r));assert.equal(r.preview.ok,true);
 const v=r.full.value;
 assert.equal(v.manifest.packageVersion,15);assert.equal(v.manifest.completion,'partial');
 assert.equal(v.saves.length,0);assert.equal(v.legacyOriginal.loadable,false);
 assert.deepEqual([...v.idbOriginals.ids],[9]);assert.equal(v.externalOriginal.loadable,false);
 const fresh=inspectionSetup();fresh.context.source=r.bytes;
 assert.equal((await fresh.run('inspector.inspect(source,BB)')).ok,true);
});
