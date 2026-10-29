const {test}=require('node:test'),assert=require('node:assert/strict');
const {webcrypto,createHash}=require('node:crypto');
const fs=require('node:fs'),path=require('node:path');
const JSZip=require('./jszip-fixture.cjs');
const {engine,run,root}=require('./engine.cjs');
function setup(){
    const e=engine();
    Object.assign(e.context,{testCrypto:webcrypto,TextEncoder:TextEncoder,TestTextEncoder:TextEncoder,TestTextDecoder:TextDecoder,TestAbortController:AbortController,JSZip,yieldTask:cb=>setImmediate(cb)});
    for(const file of ['src/shared/bytes.js','src/shared/zip-store.js','src/adapters/loader/mods.js'])e.run(fs.readFileSync(path.join(root,file),'utf8'));
    e.run(`Object.assign(host,{crypto:testCrypto,TextEncoder:TestTextEncoder,TextDecoder:TestTextDecoder,setTimeout:yieldTask});
      var names=['Z-mod','A-mod'],versions={'Z-mod':'2','A-mod':'1'},readers={},zipCalls=0;
      host.modUtils={version:'2.101.1',getModListNameNoAlias:()=>names.slice(),
        getModAndFromInfo:n=>({from:'IndexDB',mod:{name:n,version:versions[n]}}),
        getModZip:n=>{zipCalls++;return readers[n];}};
      var collector=createModCollector(host),zipWriter=createZipStore(host);
      var req={packages:true,names:'all',missingPolicy:'stop'};
      function makeZip(name){const z=new JSZip();z.file('boot.json',JSON._real_stringify({name:name,version:versions[name],scriptFileList:['script/x.js'],styleFileList:[],tweeFileList:[],imgFileList:[]}));z.file('script/x.js','console.log("owned fixture");');return z;}
      for(const n of names)readers[n]={zip:makeZip(n)};
    `);
    return e;
}
test('ZIP STORE UTF-8, CRC32, binary and empty files round-trip in independent JSZip parser',async()=>{
    const e=setup();
    const r=await run(e,async function(){
        const files=[{path:'中文/校验.txt',bytes:new TextEncoder().encode('123456789')},{path:'empty',bytes:new Uint8Array()},{path:'binary',bytes:new Uint8Array([0,255,3])}];
        const pending=zipWriter.build(files);files[0].bytes[0]=0;files[0].path='changed';
        return await pending;
    });
    const zip=await JSZip.loadAsync(new Uint8Array(r.bytes),{checkCRC32:true});
    assert.equal(await zip.file('中文/校验.txt').async('string'),'123456789');
    assert.equal(await zip.file('empty').async('string'),'');
    assert.deepEqual(Array.from(await zip.file('binary').async('uint8array')),[0,255,3]);
    assert.equal(new DataView(r.bytes.buffer,r.bytes.byteOffset).getUint32(14,true),0xcbf43926);
    assert.equal(r.sha256,createHash('sha256').update(r.bytes).digest('hex'));
});
test('ZIP paths, duplicate files, count bounds and cancellation are rejected',async()=>{
    const e=setup();
    for(const bad of ['../bad','/bad','C:/bad','a\\b','a//b','a/./b','a\0b']){
        e.context.badPath=bad;
        await assert.rejects(run(e,async function(){return zipWriter.build([{path:badPath,bytes:new Uint8Array()}]);}),/Unsafe/);
    }
    const r=await run(e,async function(){
        let duplicate=false,count=false,cancelled=false;
        try{await zipWriter.build([{path:'x',bytes:new Uint8Array()},{path:'x',bytes:new Uint8Array()}]);}catch(e){duplicate=e.code==='ZIP_PATH_INVALID';}
        try{await zipWriter.build(Array(4097).fill({path:'x',bytes:new Uint8Array()}));}catch(e){count=e.code==='ZIP_LIMIT';}
        const controller=new TestAbortController();
        try{await zipWriter.build([{path:'x',bytes:new Uint8Array(10)}],{signal:controller.signal,onProgress:()=>controller.abort()});}catch(e){cancelled=e.code==='CANCELLED';}
        return {duplicate,count,cancelled};
    });
    assert.equal(r.duplicate&&r.count&&r.cancelled,true);
});
test('metadata follows actual no-alias load order without reading packages',async()=>{
    const e=setup();
    const r=await run(e,async function(){
        host.modUtils.getModAndFromInfo=n=>{if(n==='A-mod')throw Error('one missing');return {from:'Local',mod:{name:n,version:versions[n]}};};
        const inspected=await collector.inspect();return {inspected,zipCalls};
    });
    assert.equal(r.inspected.ok,true);assert.deepEqual(Array.from(r.inspected.value.entries,v=>v.name),['Z-mod','A-mod']);
    assert.equal(r.inspected.value.entries[1].metadataStatus,'unavailable');assert.equal(r.zipCalls,0);
});
test('actual JSZip packages are independently repacked with byte SHA and immutable output',async()=>{
    const e=setup();
    const r=await run(e,async function(){
        const inspected=await collector.inspect();
        const result=await collector.collect(Object.assign({},req,{expectedRevision:inspected.value.revision}));
        readers['Z-mod'].zip.file('script/x.js','changed later');return result;
    });
    assert.equal(r.ok,true,JSON.stringify(r));assert.equal(r.value.manifest.completion,'complete');
    assert.deepEqual(Array.from(r.value.manifest.entries,v=>v.name),['Z-mod','A-mod']);
    for(const pkg of r.value.packages){
        assert.equal(pkg.provenance,'repacked');assert.equal(pkg.sha256,createHash('sha256').update(pkg.bytes).digest('hex'));
        const parsed=await JSZip.loadAsync(new Uint8Array(pkg.bytes),{checkCRC32:true});
        assert.equal(await parsed.file('script/x.js').async('string'),'console.log("owned fixture");');
    }
    assert.equal(r.value.manifest.entries[0].contentSha256,null);
});
test('GC getter and unsupported ModPack isolate failures; explicit partial is required',async()=>{
    const e=setup();
    const r=await run(e,async function(){
        Object.defineProperty(readers['A-mod'],'zip',{get(){throw Error('GC');}});
        const stopped=await collector.collect(req);
        const partial=await collector.collect(Object.assign({},req,{missingPolicy:'explicit-partial'}));
        readers['A-mod']={zip:{is_JeremieModLoader_ModPack:true}};
        const modpack=await collector.collect(Object.assign({},req,{missingPolicy:'explicit-partial'}));
        return {stopped,partial,modpack};
    });
    assert.equal(r.stopped.code,'MOD_PACKAGE_UNAVAILABLE');assert.equal(r.partial.ok,true);
    assert.equal(r.partial.value.packages.length,1);assert.equal(r.partial.value.manifest.completion,'partial');
    assert.equal(r.partial.value.manifest.entries[1].name,'A-mod');
    assert.equal(r.modpack.value.manifest.entries[1].packageStatus,'incompatible-api');
});
test('stale selections, changed load order and mismatched package identity cannot publish',async()=>{
    const e=setup();
    const r=await run(e,async function(){
        const stale=await collector.collect(Object.assign({},req,{expectedRevision:'wrong'}));
        let changed=false;
        const racing=await collector.collect(req,{onProgress(){if(!changed){changed=true;names.reverse();}}});
        names=['Z-mod','A-mod'];readers['A-mod'].zip.file('boot.json',JSON._real_stringify({name:'another',version:'1'}));
        const identity=await collector.collect(Object.assign({},req,{missingPolicy:'explicit-partial'}));
        return {stale,racing,identity};
    });
    assert.equal(r.stale.code,'SOURCE_CHANGED');assert.equal(r.racing.code,'SOURCE_CHANGED');assert.equal(r.identity.code,'SOURCE_CHANGED');
});
test('path traversal and symlink bodies are unavailable rather than silently normalized',async()=>{
    const e=setup();
    const r=await run(e,async function(){
        readers['Z-mod'].zip.file('../escape','bad');
        readers['A-mod'].zip.file('link','target',{unixPermissions:0o120777});
        return await collector.collect(Object.assign({},req,{missingPolicy:'explicit-partial'}));
    });
    assert.equal(r.ok,true);assert.equal(r.value.packages.length,0);assert.equal(r.value.manifest.missingItems.length,2);
});
test('stream decompression is stopped at byte cap and cancellation never becomes partial',async()=>{
    const e=setup();
    const r=await run(e,async function(){
        let paused=0;
        readers['Z-mod'].zip.files['script/x.js']={dir:false,internalStream(){const handlers={};const stream={on(k,fn){handlers[k]=fn;return stream;},pause(){paused++;},resume(){handlers.data(new Uint8Array(33*1024*1024));handlers.end();}};return stream;}};
        const limited=await collector.collect(Object.assign({},req,{missingPolicy:'explicit-partial'}));
        const controller=new TestAbortController();controller.abort();
        const cancelled=await collector.collect(Object.assign({},req,{missingPolicy:'explicit-partial'}),{signal:controller.signal});
        return {limited,cancelled,paused};
    });
    assert.equal(r.limited.ok,true);assert.equal(r.limited.value.manifest.entries[0].packageError,'MOD_PACKAGE_LIMIT');
    assert.equal(r.paused>0,true);assert.equal(r.cancelled.code,'CANCELLED');
});
