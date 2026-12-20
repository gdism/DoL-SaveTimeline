// Ordinary files only. Exact session and recovery signatures keep the strict codec.
const activeAccessorIds=new WeakMap();
let nextActiveAccessorId=1;
function activeAccessorId(fn){
    if(!fn)return 0;
    if(!activeAccessorIds.has(fn))activeAccessorIds.set(fn,nextActiveAccessorId++);
    return activeAccessorIds.get(fn);
}
function projectOrdinarySave(host,known,source,nativeMarshal=false){
    const slotArrays = [], slotAliases = [], slotClasses = [], slotMarkers = [], slotHidden=[], activeAccessors=[];
    const projection = createDataTools(host.JSON, {
        encode:known.encode, encodePrototype:known.encodePrototype, plainGameObjects:true, slotArrays, slotAliases, slotClass:known.slotClass, slotClasses, slotMarkers, slotHidden, nativeMarshal, activeAccessors, activeAccessorId
    });
    const frozen = projection.nativeData(source);
    const parts=[frozen,slotArrays,slotAliases,slotClasses,slotMarkers,slotHidden,activeAccessors];
    while(parts.length>1&&!parts[parts.length-1].length)parts.pop();
    const fingerprint=parts.length===1?frozen:parts;
    const warnings = slotArrays.length ? [{code:'NATIVE_ARRAY_PROJECTED',path:slotArrays[0].path,
        count:slotArrays.length,reason:'按普通存档格式转换数组，空位转为 null，额外属性不写入。'}] : [];
    if (slotMarkers.length) warnings.push({code:'NATIVE_SLOT_MARKER_PRESERVED',...slotMarkers[0],
        count:slotMarkers.length,reason:'保留原存档标记，读档能力另行核验。'});
    if (slotClasses.length) warnings.push({code:'NATIVE_CLASS_PROJECTED',path:slotClasses[0].path,
        count:slotClasses.length,reason:'普通档仅保留对象自身的公开数据，不保留原型、私有状态、继承的字段或方法。'});
    if (slotAliases.length) warnings.push({code:'NATIVE_ALIAS_PROJECTED',path:slotAliases[0].path,
        count:slotAliases.length,reason:'共享对象按值展开，普通存档不保留引用关系。'});
    if(slotHidden.length)warnings.push({code:'NATIVE_HIDDEN_PROJECTED',path:slotHidden[0].path,count:slotHidden.length,
        stage:nativeMarshal?'source':'body',reason:(nativeMarshal?'采集前':'正文转换时')+'发现非枚举自有字段，普通档不保留这些字段。'});
    if(activeAccessors.length)warnings.push({code:'NATIVE_ACTIVE_ACCESSORS',path:activeAccessors[0].path,
        count:activeAccessors.length,stage:'source',reason:'当前普通档仅保存原生历史，活动变量访问器只核对描述符，不读取返回值。'});
    return {frozen,fingerprint,warnings};
}

// Only exact immutable strings produced by this instance of the bundle qualify.
// One-shot, bounded hints for the ordinary ZIP writer. Never used for imports.
const localNativeWires = new WeakMap();
function rememberNativeWire(host,text,proof){
    let state=localNativeWires.get(host);
    if(!state){state={items:new Map(),chars:0};localNativeWires.set(host,state);}
    if(state.items.has(text))return;
    while(state.items.size>=64||state.chars+text.length>8*1024*1024){
        const oldest=state.items.keys().next().value;
        state.items.delete(oldest);state.chars-=oldest.length;
    }
    state.items.set(text,proof);state.chars+=text.length;
}
function takeNativeWire(host,text){
    const state=localNativeWires.get(host),proof=state?.items.get(text);
    if(!proof)return null;
    state.items.delete(text);state.chars-=text.length;
    return proof.id===host.Config?.saves?.id&&proof.domId===host.Story?.domId?proof:null;
}

// Bundle-private capability: no policy field or public codec argument supplies
// a pre-verified signature. Both comparisons are made on the live source.
const ordinaryTokenCodecs=new WeakMap();
function createNativeSaveCodec(host) {
    const known = createKnownGameMethods(host, true);
    // Native .save uses SugarCube markers only; never emit internal AB2 type tags.
    const data = createDataTools(host.JSON, {encode:known.encode,decode:known.decode,
        encodePrototype:known.encodePrototype,plainGameObjects:true});
    const sourceData = createDataTools(host.JSON, known);
    // Parser limits, not player-selected defaults. No storage or lifecycle effects.
    const maxCompressedChars = 8 * 1024 * 1024;
    const maxExpandedChars = 32 * 1024 * 1024;
    function fail(error, phase) {
        return failure(error.code || 'SAVE_FORMAT_INVALID', phase, {
            reason: error.message, path: error.path || null
        });
    }
    function validate(envelope) {
        if (!envelope || typeof envelope !== 'object' || typeof envelope.id !== 'string') throw new Error('missing save identity');
        const st = envelope.state;
        if (!st || typeof st !== 'object') throw new Error('missing state');
        const hasHistory = Object.hasOwn(st, 'history'), hasDelta = Object.hasOwn(st, 'delta');
        if (hasHistory === hasDelta) throw new Error('exactly one history representation required');
        const frames = hasHistory ? st.history : st.delta;
        if (!Array.isArray(frames) || !frames.length || frames.length > 10000) throw new Error('invalid history size');
        if (!Number.isInteger(st.index) || st.index < 0 || st.index >= frames.length) throw new Error('invalid active index');
        if (hasHistory) for (const frame of frames) {
            if (!frame || typeof frame.title !== 'string' || !frame.variables || typeof frame.variables !== 'object' ||
                    Array.isArray(frame.variables)) throw new Error('invalid native moment');
            if (Object.hasOwn(frame, 'pull') && (!Number.isFinite(frame.pull) || frame.pull < 0)) throw new Error('invalid PRNG pull');
        }
        if (Object.hasOwn(st, 'expired') && (!Array.isArray(st.expired) || st.expired.some(v => typeof v !== 'string'))) {
            throw new Error('invalid expired passages');
        }
        return { historyCount: frames.length, activeIndex: st.index, identity: envelope.id, representation: hasHistory ? 'history' : 'delta' };
    }
    function compressed(envelope) {
        const frames = envelope.state.history || envelope.state.delta;
        return envelope.metadata?.jsoncompressed === 1 || frames.some(frame => frame?.compressed === 1);
    }
    // The game mutates its argument. Keep the original dictionary and wire frames for archival consumers.
    function normalizeHistory(envelope) {
        try {
            if (typeof host.DoLSave?.decompressIfNeeded !== 'function')
                throw Object.assign(new Error('DoLSave.decompressIfNeeded required for this native save'), {code:'DOL_DECOMPRESSION_UNAVAILABLE'});
            const copy = data.parse(data.stringify(envelope));
            const state = copy.state;
            if (state.delta) {
                const history = [state.delta[0]];
                let size = data.stringify(history[0]).length;
                for (let index = 1; index < state.delta.length; index++) {
                    if (typeof host.State?.deltaDecode !== 'function')
                        throw Object.assign(new Error('Native delta decoder unavailable'), {code:'ENGINE_UNSUPPORTED'});
                    const next = host.State.deltaDecode([history[index - 1], state.delta[index]])?.[1];
                    if (!next) throw new Error('Invalid reconstructed native moment');
                    size += data.stringify(next).length;
                    if (size > maxExpandedChars)
                        throw Object.assign(new Error('Expanded native history limit exceeded'), {code:'SAVE_EXPANSION_LIMIT'});
                    history.push(next);
                }
                state.history = history;
                delete state.delta;
            }
            const count = state.history.length, activeIndex = state.index;
            host.DoLSave.decompressIfNeeded(copy);
            if (copy.state !== state || state.history?.length !== count || state.index !== activeIndex)
                throw new Error('DoL decompression changed history length or active index');
            if (state.history.some(frame => frame?.compressed === 1))
                throw new Error('Native decompressor left compressed moments');
            if (copy.metadata?.jsoncompressed === 1) copy.metadata.jsoncompressed = 0;
            data.validateNativeTree(copy, {expandedLimit:maxExpandedChars});
            const wire = data.stringify(copy);
            if (wire.length > maxExpandedChars)
                throw Object.assign(new Error('Expanded native history limit exceeded'), {code:'SAVE_EXPANSION_LIMIT'});
            const normalized = data.parse(wire);
            validate(normalized);
            return ok({envelope:normalized});
        } catch (error) { return fail(error, 'normalize-native-history'); }
    }
    function decode(text, expectedId, domId, options) {
        try {
            if (typeof text !== 'string' || text.length > maxCompressedChars) throw new Error('compressed save limit exceeded');
            const jsonText = decodeNativeBase64(text, maxExpandedChars);
            const encoded = host.LZString.compressToBase64(jsonText);
            if (!text.startsWith(encoded) || text.length === encoded.length) throw new Error('missing or noncanonical save data/trailer');
            const trailerText = decodeNativeBase64(text.slice(encoded.length), 65536);
            const trailer = data.parsePlain(trailerText, 65536);
            const identityKey = domId || expectedId;
            if (typeof identityKey !== 'string' || trailer[identityKey] !== encoded.length ||
                    Object.keys(trailer).length !== 1) throw new Error('trailer identity/offset mismatch');
            if (host.LZString.compressToBase64(trailerText) !== text.slice(encoded.length)) throw new Error('invalid trailing data');
            const nativeEnvelope = data.parse(jsonText);
            data.validateNativeTree(nativeEnvelope);
            const summary = validate(nativeEnvelope);
            if (expectedId && nativeEnvelope.id !== expectedId) throw new Error('save identity mismatch');
            let envelope = null, normalizedNativeEnvelope = null;
            const warnings = [], dolCompressed=compressed(nativeEnvelope);
            if(dolCompressed){
                const normalized=normalizeHistory(nativeEnvelope);
                if(normalized.ok)normalizedNativeEnvelope=normalized.value.envelope;
                else if (options?.requireExpanded) return normalized;
                else warnings.push({code:normalized.code,path:normalized.details.path,reason:normalized.details.reason});
            }
            try { if(!options?.passiveOnly&&(!dolCompressed||normalizedNativeEnvelope))envelope = data.fromNativeData(normalizedNativeEnvelope||nativeEnvelope); }
            catch (error) {
                if (error.code !== 'CODEC_UNSUPPORTED_TYPE') throw error;
                warnings.push({ code: 'NATIVE_REVIVAL_PRESERVED', path: error.path, reason: error.message });
            }
            return ok({ envelope: envelope, nativeEnvelope: nativeEnvelope,
                typedSupported: envelope !== null, summary: summary, dolCompressed, normalizedNativeEnvelope }, warnings);
        } catch (error) { return fail(error, 'decode'); }
    }
    function encode(envelope, domId) {
        try {
            const summary = validate(envelope);
            const nativeEnvelope = data.nativeData(envelope);
            const jsonText = data.stringify(nativeEnvelope);
            if (jsonText.length > maxExpandedChars) throw new Error('expanded save limit exceeded');
            const encoded = host.LZString.compressToBase64(jsonText);
            const trailer = {};
            trailer[domId] = encoded.length;
            const text = encoded + host.LZString.compressToBase64(data.stringify(trailer));
            const checked = decode(text, envelope.id, domId);
            if (!checked.ok) return checked;
            if (!checked.value.typedSupported || data.stringify(checked.value.nativeEnvelope) !== jsonText ||
                    data.signature(checked.value.envelope) !== jsonText) throw new Error('save round-trip mismatch');
            return ok({ text: text, summary: summary, formatVersion: 'dol-native-save-v1' });
        } catch (error) { return fail(error, 'encode'); }
    }
    function encodeNativeEnvelope(nativeEnvelope, domId) {
        try {
            data.validateNativeTree(nativeEnvelope);
            const summary = validate(nativeEnvelope);
            if (typeof domId !== 'string' || !domId) throw new Error('missing dom identity');
            const jsonText = data.stringify(nativeEnvelope);
            if (jsonText.length > maxExpandedChars) throw new Error('expanded save limit exceeded');
            const body = host.LZString.compressToBase64(jsonText);
            const trailer = {}; trailer[domId] = body.length;
            const trailerText=data.stringify(trailer),tail=host.LZString.compressToBase64(trailerText);
            const text=body+tail;
            if(text.length>maxCompressedChars)throw Error('compressed save limit exceeded');
            if(decodeNativeBase64(body,maxExpandedChars)!==jsonText||decodeNativeBase64(tail,65536)!==trailerText||
                data.parsePlain(trailerText,65536)[domId]!==body.length)throw Error('native wire round-trip mismatch');
            if(!compressed(nativeEnvelope)){
                rememberNativeWire(host,text,{id:nativeEnvelope.id,domId,offset:body.length,summary:{...summary}});
            }
            return ok({text,summary,formatVersion:'dol-native-save-v1'});
        } catch (error) { return fail(error, 'encode-native'); }
    }
    function stateSignature(ordinary,sourceLosses) {
        const state = host.State;
        const signature = {
            history: state.history, variables: state.variables,
            activeIndex: state.activeIndex, expired: state.expired || [], qc: state.qc
        };
        if (state.prng) {
            signature.seed = state.prng.seed;
            signature.pull = state.prng.pull;
        }
        if(!ordinary)return sourceData.signature(signature);
        signature.id=host.Config.saves.id;
        signature.domId=host.Story.domId;
        signature.version=host.Config.saves.version;
        signature.gameVersion=host.StartConfig?.version;
        const projected=projectOrdinarySave(host,known,signature,true);
        if(sourceLosses)for(const w of projected.warnings)if(w.code==='NATIVE_HIDDEN_PROJECTED'||w.code==='NATIVE_ACTIVE_ACCESSORS')sourceLosses.push(w);
        const text=data.stringify(projected.fingerprint);
        if(text.length>maxExpandedChars)throw Object.assign(Error('Current source signature exceeds 32 Mi characters'),{code:'CAPTURE_LIMIT'});
        return text;
    }
    function captureCurrent(policy) { return capture(policy,null); }
    function capture(policy,selection) {
        try {
            if (!policy || policy.historyDepth !== 'all') return failure('CAPTURE_POLICY_REQUIRED', 'capture', { required: 'historyDepth: all' });
            const state = host.State;
            if (!state || !Array.isArray(state.history) || !state.history.length) return failure('ENGINE_NOT_READY', 'capture');
            if (!host.Config || !host.Config.saves || !host.Story || !host.LZString ||
                    typeof state.marshalForSave !== 'function') return failure('ENGINE_UNSUPPORTED', 'capture');
            const gameVersion=host.StartConfig?.version,namespace=host.Config.saves.id;
            const ordinary=policy.ordinaryFile===true;
            const sourceLosses=[];
            const before = stateSignature(ordinary,sourceLosses);
            if(selection&&before!==selection.signature)
                return failure('SOURCE_CHANGED','capture',{reason:'Refresh and reselect current progress'});
            if (state.variables.ironmanmode) return failure('CAPTURE_RESTRICTED', 'capture', { reason: 'ironman path not validated' });
            if (typeof host.Config.saves.isAllowed === 'function' && !host.Config.saves.isAllowed()) {
                return failure('CAPTURE_RESTRICTED', 'capture', { reason: 'game disallows saving' });
            }
            const count = state.history.length;
            const st = state.marshalForSave(count, true);
            if (!st || !st.history || st.history.length !== count || st.index !== state.activeIndex) throw new Error('capture history mismatch');
            const envelope = { id: namespace, state: st, idx: state.qc };
            if(typeof gameVersion==='string'&&gameVersion){
                // Only stamp this newly captured independent container; never mutate State or its marshal result.
                envelope.state=Object.create(Object.getPrototypeOf(st),Object.getOwnPropertyDescriptors(st));
                Object.defineProperty(envelope.state,'loadedVersion',{value:gameVersion,writable:true,enumerable:true,configurable:true});
            }
            if (host.Config.saves.version) envelope.version = host.Config.saves.version;
            const projection=ordinary?projectOrdinarySave(host,known,envelope):null;
            const encoded=projection?encodeNativeEnvelope(projection.frozen,host.Story.domId):encode(envelope,host.Story.domId);
            // Run the host idle check before the last traversal so a change
            // during that check also invalidates a selected ordinary file.
            if ((selection&&!selection.check())||host.StartConfig?.version!==gameVersion||host.Config.saves.id!==namespace||stateSignature(ordinary) !== before) return failure('SOURCE_CHANGED', 'capture', { reason: 'game state changed during capture' });
            return projection&&encoded.ok?ok(encoded.value,[...projection.warnings,...sourceLosses,...(encoded.warnings||[])]):encoded;
        } catch (error) { return fail(error, 'capture'); }
    }
    const codec=Object.freeze({ encode: encode, encodeNativeEnvelope: encodeNativeEnvelope,
        decode: decode, captureCurrent: captureCurrent });
    ordinaryTokenCodecs.set(codec,{host,signature:()=>stateSignature(true),
        capture:(signature,check)=>capture({historyDepth:'all',ordinaryFile:true},{signature,check})});
    return codec;
}

// Inspect every reconstructed moment, retaining only the previous one.
function inspectNativeDelta(host,data,state){
    let previous,activeTitle,activeDays=null,expanded=0,hasBaddies=false;
    for(let n=0;n<state.delta.length;n++){
        if(n&&typeof host.State?.deltaDecode!=='function')return failure('ENGINE_UNSUPPORTED','verify-native',{reason:'Native delta decoder unavailable'});
        const moment=n?host.State.deltaDecode([previous,state.delta[n]])?.[1]:state.delta[0];
        if(!moment||typeof moment.title!=='string'||!moment.variables||typeof moment.variables!=='object'||Array.isArray(moment.variables))return failure('SAVE_FORMAT_INVALID','verify-native',{reason:'Delta does not reconstruct valid native moments'});
        if(Object.hasOwn(moment,'pull')&&(!Number.isFinite(moment.pull)||moment.pull<0))return failure('SAVE_FORMAT_INVALID','verify-native',{reason:'Invalid reconstructed random-state field'});
        try { data.validateNativeTree([moment]); }
        catch(e){return failure(e.code||'SAVE_FORMAT_INVALID','verify-native',{
            reason:e.message,path:e.path?.replace(/^\$\.0(?=\.|$)/,'$.'+n)
        });}
        if(n===state.index){
            activeTitle=moment.title;
            if(Number.isSafeInteger(moment.variables.days)&&moment.variables.days>=0)activeDays=moment.variables.days;
        }
        expanded+=data.stringify(moment).length;
        if(expanded>32*1024*1024)return failure('SAVE_EXPANSION_LIMIT','verify-native',{reason:'Reconstructed native history exceeds 32 Mi characters'});
        if(Object.hasOwn(moment,'baddies'))hasBaddies=true;
        previous=moment;
    }
    return ok({activeTitle,activeDays,hasBaddies});
}
