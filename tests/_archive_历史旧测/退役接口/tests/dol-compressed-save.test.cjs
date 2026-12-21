const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {engine, run, root} = require('./engine.cjs');

// Use the actual compressor, dictionary and save helpers of the pinned test game.
const input = fs.readFileSync(path.resolve(root, '../test-runs/M0/game-001/game-source.html'));
assert.equal(crypto.createHash('sha256').update(input).digest('hex'),
    '226df1c224b6c114f12107ad8c8ad3847716806f6c3eb697d343a37d79202ed5');
const game = input.toString('utf8').replace(/\r\n/g,'\n');
function section(start, end) {
    const from = game.indexOf(start), to = game.indexOf(end, from);
    assert.ok(from >= 0 && to > from, start);
    return game.slice(from,to);
}
function setup() {
    const e = engine();
    Object.assign(e.context,{testCrypto:crypto.webcrypto,TextEncoder,setTimeout});
    e.run(section('const PlainObjectPrototype =','window.JsonCompressor =') +
          section('const DoLCompressorDictionaries =','/* twine-user-script #9') +
          section('const COMPRESSOR_DICTIONARIES =','/* Place somewhere') +
          section('function compressState(state)', 'return Object.freeze({\n\t\tsave,').replace(/\r/g,''));
    for (const f of ['src/shared/bytes.js','src/adapters/game/native-validation.js','src/rewind/moment-codec.js',
        'src/shared/session-snapshot.js','src/backup/native-session.js','src/rewind/native-history-source.js'])
        e.run(fs.readFileSync(path.join(root,f),'utf8'));
    e.run(`let calls=0; Object.assign(host,{crypto:testCrypto, TextEncoder,setTimeout,StartConfig,engineVersion:'2.36.1+34',
        DoLSave:{decompressIfNeeded(object){calls++;decompressIfNeeded(object);}}});
        const frames=['First','Second'].map((title,i)=>({title,variables:{saveVersions:['fixture'],count:i+42}}));
        function file(delta,broken=false){
            const history=frames.map(compressState);
            if(broken)history[0].data=null;
            const state=delta?{delta:State.deltaEncode(history)}:{history};
            Object.assign(state,{index:1,loadedVersion:StartConfig.version});
            const json=JSON._real_stringify({id:Story.domId,metadata:{jsoncompressed:1},state});
            const body=LZString.compressToBase64(json);
            return body+LZString.compressToBase64(JSON._real_stringify({[Story.domId]:body.length}));
        }`);
    return e;
}
for(const delta of [false,true]) test('DoL dictionary save: all readers see actual frames once, delta='+delta,async()=>{
    const e=setup();e.context.delta=delta;
    const observed=await run(e,async function(){
        const text=file(delta);
        const verified=createNativeSaveValidator(host).verify(text);
        if(!verified.ok)throw Error(JSON.stringify(verified));
        const original=verified.value.nativeEnvelope.state;
        const history=createNativeHistorySource(host).prepare(text,{maxFrames:2});
        const converted=await createNativeSaveSession(host).convert(text);
        if(!converted.ok)throw Error(JSON.stringify(converted));
        const session=createSessionSnapshotCodec(host).decode(converted.value.wire);
        return [(original.delta||original.history)[0].compressed,history.value.activePassage,
            history.value.frames[0].variables.count,session.value.active.variables.count,calls];
    });
    assert.deepEqual(Array.from(observed),[1,'Second',42,43,3]);
    assert.equal(e.effects.onLoad+e.effects.onSave+e.effects.show,0);
});
test('unreadable dictionary data stays available as original and fails every frame consumer',async()=>{
    const e=setup();const codes=await run(e,async function(){
        const text=file(false,true);const raw=codec.decode(text,Story.domId,Story.domId);
        const checked=createNativeSaveValidator(host).verify(text);
        const history=createNativeHistorySource(host).prepare(text,{maxFrames:10});
        const session=await createNativeSaveSession(host).convert(text);
        delete host.DoLSave;
        const missing=createNativeSaveValidator(host).verify(text);
        return [raw.value.typedSupported,raw.value.nativeEnvelope.state.history[0].compressed,
            checked.phase,history.phase,session.phase,missing.code];
    });
    assert.deepEqual(Array.from(codes),[false,1,'normalize-native-history','normalize-native-history','normalize-native-history','DOL_DECOMPRESSION_UNAVAILABLE']);
});
