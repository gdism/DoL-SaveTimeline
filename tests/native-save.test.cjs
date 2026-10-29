const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { engine, run, privateRoot } = require('./engine.cjs');

test('125 exact native moments retained without onSave or source writes', () => {
    const e = engine();
    const r = run(e, function () {
        for (let n = 0; n < 125; n++) {
            State.variables.saveId = 12345; State.variables.counter = n; State.create('passage-' + n);
        }
        State.variables.afterRender = 77;
        const before = dataTools.signature({history:State.history,variables:State.variables});
        const capture = codec.captureCurrent({historyDepth:'all'});
        const after = dataTools.signature({history:State.history,variables:State.variables});
        if (!capture.ok) return {capture};
        const decoded = codec.decode(capture.value.text,Config.saves.id,Story.domId);
        return {capture,decoded,unchanged:before===after,independent:decoded.value.envelope.state.history!==State.history};
    });
    assert.equal(r.capture.ok, true, JSON.stringify(r.capture));
    assert.equal(r.decoded.value.summary.historyCount, 125);
    assert.equal(r.decoded.value.summary.activeIndex, 124);
    assert.equal(r.decoded.value.envelope.state.history[124].variables.afterRender, undefined);
    assert.equal(r.unchanged && r.independent, true);
    assert.equal(e.effects.onSave + e.effects.onLoad + e.effects.show, 0);
});

test('exact native deserialize accepts generated save and can return undefined on success', () => {
    const e = engine();
    const r = run(e, function () {
        State.create('first'); State.variables.value = 10; State.create('second');
        const capture = codec.captureCurrent({historyDepth:'all'});
        if (!capture.ok) return {capture};
        State.variables.value = 99;
        const returned = deserialize(capture.value.text);
        return {capture,returnedUndefined:returned===undefined,value:State.variables.value,title:State.passage,size:State.history.length};
    });
    assert.equal(r.capture.ok, true, JSON.stringify(r.capture));
    assert.equal(r.returnedUndefined, true);
    assert.equal(r.value, 10);
    assert.equal(r.title, 'second');
    assert.equal(r.size, 2);
    assert.equal(e.effects.onLoad, 1);
    assert.equal(e.effects.show, 1);
    assert.equal(e.effects.alerts + e.effects.onSave, 0);
});

test('Date/Map/Set/RegExp/undefined/numeric edge values and random-state fields round-trip', () => {
    const e = engine();
    const r = run(e, function () {
        const original = {id:Config.saves.id,idx:1,state:{index:0,seed:'seed-a',expired:['old'],
            history:[{title:'Random',pull:42,variables:{
                date:new Date('2020-01-01T00:00:00.000Z'),map:new Map([['k',3]]),set:new Set([1,2]),
                re:/a[bc]/gi,n:NaN,p:Infinity,m:-Infinity,u:undefined,z:-0
            }}]}};
        const encoded = codec.encode(original,Story.domId);
        if (!encoded.ok) return {encoded};
        const decoded = codec.decode(encoded.value.text,Config.saves.id,Story.domId);
        return {encoded,decoded,equal:dataTools.signature(original)===dataTools.signature(decoded.value.envelope)};
    });
    assert.equal(r.encoded.ok, true, JSON.stringify(r.encoded));
    assert.equal(r.equal, true);
    assert.equal(r.decoded.value.envelope.state.history[0].pull, 42);
    assert.equal(r.decoded.value.envelope.state.seed, 'seed-a');
});

test('real 20-frame save with seven function revivals preserved without evaluation', () => {
    const e = engine();
    e.context.realText = fs.readFileSync(path.join(privateRoot,'real.save'),'utf8').trim();
    const r = run(e, function () {
        const original = codec.decode(realText,Story.domId,Story.domId);
        if (!original.ok) return {original};
        const encoded = codec.encodeNativeEnvelope(original.value.nativeEnvelope,Story.domId);
        if (!encoded.ok) return {original,encoded};
        const round = codec.decode(encoded.value.text,Story.domId,Story.domId);
        return {originalOk:true,encodedOk:encoded.ok,count:original.value.summary.historyCount,
            typedSupported:original.value.typedSupported,warnings:original.warnings.length,
            equal:dataTools.stringify(original.value.nativeEnvelope)===dataTools.stringify(round.value.nativeEnvelope)};
    });
    assert.equal(r.originalOk, true, JSON.stringify(r));
    assert.equal(r.encodedOk, true);
    assert.equal(r.count, 20);
    assert.equal(r.typedSupported, false);
    assert.equal(r.warnings > 0, true);
    assert.equal(r.equal, true);
    assert.equal(e.effects.onLoad + e.effects.onSave + e.effects.show, 0);
});

test('native revival remains opaque and plain JSON rejects escaped revival markers without eval', () => {
    const e = engine();
    const r = run(e, function () {
        globalThis.pwned = 0;
        const raw = {id:Story.domId,state:{index:0,history:[{title:'x',variables:{payload:['(revive:eval)','globalThis.pwned=1']}}]}};
        const body = LZString.compressToBase64(JSON._real_stringify(raw));
        const trailer = {}; trailer[Story.domId] = body.length;
        const decoded = codec.decode(body+LZString.compressToBase64(JSON._real_stringify(trailer)),Story.domId,Story.domId);
        let rejected=false;
        try {dataTools.parsePlain('{"x":["\\u0028revive:eval)","globalThis.pwned=2"]}');} catch(_){rejected=true;}
        return {decoded,pwned,rejected};
    });
    assert.equal(r.decoded.ok, true);
    assert.equal(r.decoded.value.typedSupported, false);
    assert.equal(r.decoded.value.envelope, null);
    assert.equal(r.pwned, 0);
    assert.equal(r.rejected, true);
});

test('unsupported functions, accessors, cycles, shared aliases fail with paths', () => {
    for (const expr of ['function(){}','{get x(){throw new Error("getter executed")}}',
        '(()=>{const a={};a.self=a;return a})()','(()=>{const a={};return {a:a,b:a}})()']) {
        const e=engine();
        const r=e.run('codec.encode({id:Story.domId,state:{index:0,history:[{title:"x",variables:{bad:'+expr+'}}]}},Story.domId)');
        assert.equal(r.ok,false,expr);
        assert.equal(r.code,'CODEC_UNSUPPORTED_TYPE');
        assert.match(r.details.path,/^\$/);
    }
});

test('wrong identity, trailing data, invalid index and decompression budget are rejected', () => {
    const e=engine();
    const r=run(e,function(){
        State.create('x');
        const captured=codec.captureCurrent({historyDepth:'all'});
        if(!captured.ok)return {captured};
        const text=captured.value.text;
        const invalid=codec.encode({id:Story.domId,state:{index:2,history:[{title:'x',variables:{}}]}},Story.domId);
        const wrongId=codec.decode(text,'different',Story.domId);
        const trailing=codec.decode(text+'AAAA',Story.domId,Story.domId);
        let budget=false;try{decodeNativeBase64(LZString.compressToBase64('x'.repeat(20000)),100);}catch(_){budget=true;}
        return {invalid,wrongId,trailing,budget};
    });
    assert.equal(r.invalid.ok,false,JSON.stringify(r));
    assert.equal(r.wrongId.ok,false);
    assert.equal(r.trailing.ok,false);
    assert.equal(r.budget,true);
});

test('policy required; restricted game rejected; mutation during capture detected',()=>{
    const e=engine();
    const r=run(e,function(){
        State.create('x');
        const noPolicy=codec.captureCurrent({});
        Config.saves.isAllowed=()=>false;
        const disallowed=codec.captureCurrent({historyDepth:'all'});
        Config.saves.isAllowed=()=>{State.variables.mutated=true;return true;};
        const changed=codec.captureCurrent({historyDepth:'all'});
        return {noPolicy,disallowed,changed};
    });
    assert.equal(r.noPolicy.code,'CAPTURE_POLICY_REQUIRED');
    assert.equal(r.disallowed.code,'CAPTURE_RESTRICTED');
    assert.equal(r.changed.code,'SOURCE_CHANGED');
    assert.equal(e.effects.onSave,0);
});
