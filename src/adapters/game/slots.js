function createSlotReader(host) {
    // Only native-compatible audited methods; internal ab2 prototype/array wrappers stay disabled.
    const known=createKnownGameMethods(host, true),data = createDataTools(host.JSON,{encode:known.encode,decode:known.decode,encodePrototype:known.encodePrototype,plainGameObjects:true}), bytes = createByteTools(host);
    const codec = createNativeSaveCodec(host);
    const maxSlots = 10000;
    function error(code, reason) { const e = new Error(reason); e.code = code; throw e; }
    function cloneValue(value) { return data.fromNativeData(data.nativeData(value)); }
    function ref(backend, id) {
        if (!Number.isSafeInteger(id) || id < 0 || id >= maxSlots) error('SLOT_READ_FAILED', 'invalid slot id');
        return { backend: backend, kind: backend === 'idb' && id === 0 ? 'auto' : 'manual', id: String(id) };
    }
    function checkRef(value) {
        if (!value || !['idb', 'legacy'].includes(value.backend) || typeof value.id !== 'string') {
            error('SLOT_READ_FAILED', 'invalid backend/slot reference');
        }
        if (value.backend === 'legacy' && value.kind === 'auto' && value.id === 'auto') {
            return {backend:'legacy', kind:'auto', id:'auto'};
        }
        const expected = ref(value.backend, Number(value.id));
        if (expected.id !== value.id || expected.kind !== value.kind) error('SLOT_READ_FAILED', 'slot kind/id mismatch');
        return expected;
    }
    function restoreBaddies(wire) {
        for (const frame of wire.state.history) {
            if (!Object.hasOwn(frame, 'baddies')) continue;
            if (!Array.isArray(frame.baddies) || frame.baddies.length > 10000) error('SLOT_READ_FAILED', 'invalid baddies list');
            const seen = new Set();
            for (const path of frame.baddies) {
                if (typeof path !== 'string' || path.length > 4096 ||
                    !/^(?:\['[^'\\\]\x00-\x1f]*'\])+$/.test(path) || seen.has(path)) {
                    error('SLOT_READ_FAILED', 'unsupported or duplicate baddies path');
                }
                seen.add(path);
                const parts = path.slice(2, -2).split("']['");
                let target = frame.variables;
                for (let n = 0; n < parts.length; n++) {
                    const key = parts[n];
                    if (['__proto__', 'constructor', 'prototype'].includes(key) || !target ||
                        typeof target !== 'object' || !Object.hasOwn(target, key)) error('SLOT_READ_FAILED', 'unresolvable baddies path');
                    if (n === parts.length - 1) {
                        if (typeof target[key] !== 'string' || target[key].length > 4 * 1024 * 1024) error('SLOT_READ_FAILED', 'invalid baddies payload');
                        const revivedWire = data.parse(target[key]);
                        data.validateNativeTree(revivedWire);
                        target[key] = revivedWire;
                    } else {
                        // Traversal inside a revival wrapper cannot be mapped without evaluating it.
                        if (Array.isArray(target[key]) && typeof target[key][0] === 'string' &&
                            target[key][0].startsWith('(revive:')) error('SLOT_READ_FAILED', 'baddies path crosses revival wrapper');
                        target = target[key];
                    }
                }
            }
            delete frame.baddies;
        }
    }
    async function snapshot(source) {
        if (source === null) return {status:'empty'};
        if (source === undefined) error('SLOT_READ_FAILED', 'slot read returned undefined');
        const frozen = cloneValue(source);
        const revision = await bytes.sha256(bytes.bytes(data.stringify(data.nativeData(frozen))));
        return {status:'readable', frozen, revision};
    }
    async function normalize(slotRef, selected) {
        if (selected.status === 'empty') return {slotRef:slotRef, status:'empty'};
        const {frozen, revision} = selected;
        const envelope = frozen.envelope;
        if (!envelope || typeof envelope !== 'object' || !envelope.state ||
            envelope.id !== host.Config?.saves?.id) error('SLOT_READ_FAILED', 'missing or incompatible save identity');
        const state = envelope.state;
        const hasHistory = Object.hasOwn(state, 'history'), hasDelta = Object.hasOwn(state, 'delta');
        if (hasHistory === hasDelta) error('SLOT_READ_FAILED', 'ambiguous/missing history');
        if (hasDelta) {
            if (!Array.isArray(state.delta) || !state.delta.length || state.delta.length > 10000 ||
                typeof host.State?.deltaDecode !== 'function') error('SLOT_READ_FAILED', 'unsupported delta history');
            state.history = host.State.deltaDecode(state.delta);
            delete state.delta;
        }
        if (!Array.isArray(state.history) || !state.history.length || state.history.length > 10000) error('SLOT_READ_FAILED', 'invalid history');
        const wire = data.nativeData(envelope);
        if (slotRef.backend === 'idb') restoreBaddies(wire);
        const encoded = codec.encodeNativeEnvelope(wire, host.Story.domId);
        if (!encoded.ok) throw Object.assign(new Error(encoded.details.reason), {code:encoded.code, path:encoded.details.path, cause:sourceFailureDetails(encoded)});
        const checked = codec.decode(encoded.value.text, host.Config.saves.id, host.Story.domId);
        if (!checked.ok) throw Object.assign(new Error(checked.details.reason), {code:checked.code, path:checked.details.path, cause:sourceFailureDetails(checked)});
        const encodedBytes = bytes.bytes(encoded.value.text);
        return {slotRef:slotRef, status:'readable', revision:revision,
            text:encoded.value.text, byteCount:encodedBytes.length, sha256:await bytes.sha256(encodedBytes),
            summary:checked.value.summary, warnings:checked.warnings};
    }
    function idbSource(item, details, id) {
        if (item === undefined) error('SLOT_READ_FAILED', 'IDB item missing/undefined');
        if (!item || item.slot !== id || !item.data || !Array.isArray(details)) error('SLOT_READ_FAILED', 'invalid IDB wrapper');
        const matched = details.filter(d => d && d.slot === id);
        if (matched.length !== 1 || !matched[0].data || typeof matched[0].data !== 'object') {
            error('SLOT_READ_FAILED', 'missing/duplicate IDB details');
        }
        if (Object.hasOwn(matched[0].data, 'state')) error('SLOT_READ_FAILED', 'unexpected state in IDB details');
        return {envelope:Object.assign({}, matched[0].data, {state:item.data})};
    }
    async function readSource(slotRef) {
        if (slotRef.backend === 'idb') {
            if (typeof host.idb?.getItem !== 'function' || typeof host.idb?.getSaveDetails !== 'function') error('ENGINE_UNSUPPORTED', 'IDB reader unavailable');
            const item = await host.idb.getItem(Number(slotRef.id));
            const details = await host.idb.getSaveDetails();
            // Undefined cannot distinguish an empty slot from a swallowed backend error.
            return idbSource(item, details, Number(slotRef.id));
        }
        const slots = slotRef.kind === 'auto' ? host.Save?.autosave : host.Save?.slots;
        if (typeof slots?.get !== 'function') error('ENGINE_UNSUPPORTED', 'legacy reader unavailable');
        if (slotRef.kind === 'manual' && Number(slotRef.id) >= slots.length) error('SLOT_READ_FAILED', 'legacy slot out of range');
        const value = slotRef.kind === 'auto' ? slots.get() : slots.get(Number(slotRef.id));
        return value === null ? null : {envelope:value};
    }
    function asFailure(e, phase, slotRef) {
        return failure(e.code || 'SLOT_READ_FAILED', phase, {slotRef:slotRef || null, reason:e.message, path:e.path || null, ...(e.cause ? {cause:{...sourceFailureDetails({details:{cause:e.cause}}), slotRef:slotRef || null}} : {})});
    }
    async function read(slotRef, expectedRevision, revisionOnly) {
        try {
            slotRef = checkRef(slotRef);
            const namespace = host.Config?.saves?.id, domId = host.Story?.domId;
            const observed = await snapshot(await readSource(slotRef));
            const first = revisionOnly ? {slotRef, status:observed.status, revision:observed.revision} : await normalize(slotRef, observed);
            const second = await snapshot(await readSource(slotRef));
            if (host.Config?.saves?.id !== namespace || host.Story?.domId !== domId)
                error('SOURCE_CHANGED', 'game identity changed during slot read');
            if (first.status !== second.status || first.revision !== second.revision ||
                expectedRevision !== undefined && first.revision !== expectedRevision) error('SOURCE_CHANGED', 'slot changed since selection/during read');
            if(revisionOnly)return ok(first.status==='empty'?{slotRef,status:'empty'}:{slotRef,status:'observed',revision:first.revision,nativeBodyVerified:false});
            return ok(first, first.warnings);
        } catch (e) { return asFailure(e, 'read-slot', slotRef); }
    }
    async function enumerate(backends, revisionOnly) {
        try {
            if (!Array.isArray(backends) || !backends.length || new Set(backends).size !== backends.length ||
                backends.some(b => !['idb','legacy'].includes(b))) error('SLOT_READ_FAILED', 'explicit backend list required');
            const result = {backends:[], slots:[]};
            for (const backend of backends) {
                try {
                    let references;
                    if (backend === 'idb') {
                        if (typeof host.idb?.getAllSaves !== 'function' || typeof host.idb?.getSaveDetails !== 'function') error('ENGINE_UNSUPPORTED', 'IDB enumeration unavailable');
                        const all = await host.idb.getAllSaves();
                        const details = await host.idb.getSaveDetails();
                        if (!Array.isArray(all) || !Array.isArray(details) || all.length > maxSlots || details.length > maxSlots) error('SLOT_READ_FAILED', 'invalid IDB inventory');
                        const slotId = value => {
                            const descriptor = value && Object.getOwnPropertyDescriptor(value, 'slot');
                            if (!descriptor || descriptor.get || descriptor.set) error('SLOT_READ_FAILED', 'invalid inventory slot property');
                            return descriptor.value;
                        };
                        const saveIds = all.map(slotId), detailIds = details.map(slotId);
                        const ids = saveIds.concat(detailIds);
                        references = [...new Set(ids)].map(id => ref('idb', id));
                        if (new Set(saveIds).size !== all.length || new Set(detailIds).size !== details.length) error('SLOT_READ_FAILED', 'duplicate IDB slot');
                    } else {
                        const slots = host.Save?.slots;
                        if (!slots || typeof slots.get !== 'function' || !Number.isSafeInteger(slots.length) || slots.length < 0 || slots.length > maxSlots) error('ENGINE_UNSUPPORTED', 'legacy enumeration unavailable');
                        references = Array.from({length:slots.length}, (_,n)=>ref('legacy',n));
                        if (typeof host.Save?.autosave?.get === 'function') references.unshift({backend:'legacy',kind:'auto',id:'auto'});
                    }
                    result.backends.push({backend:backend, status:'available', enabled:backend==='idb'?!!host.idb.active:!!host.Save?.slots?.ok});
                    for (const slotRef of references) {
                        const entry = await read(slotRef,undefined,revisionOnly);
                        if (!entry.ok) result.slots.push({slotRef:slotRef,status:'failed',error:entry});
                        else {
                            const {text, warnings, ...summary} = entry.value;
                            result.slots.push(Object.assign(summary,{warnings:warnings || []}));
                        }
                    }
                } catch(e) { result.backends.push({backend:backend,status:'failed',error:asFailure(e,'enumerate-slots')}); }
            }
            return ok(result);
        } catch(e) { return asFailure(e, 'enumerate-slots'); }
    }
    // Discover positions without encoding/decoding their bodies. The native IDB API still reads a bulk array.
    async function references(backends){
        try{
            backends=data.parsePlain(data.stringify(data.nativeData(backends)),65536);
            if(!Array.isArray(backends)||!backends.length||new Set(backends).size!==backends.length||backends.some(b=>!['idb','legacy'].includes(b)))error('SLOT_READ_FAILED','Explicit backend list required');
            const result={backends:[],references:[]};
            for(const backend of backends){
                try{
                    let refs;
                    if(backend==='idb'){
                        if(typeof host.idb?.getAllSaves!=='function'||typeof host.idb?.getSaveDetails!=='function')error('ENGINE_UNSUPPORTED','IDB reference inventory unavailable');
                        const all=await host.idb.getAllSaves(),details=await host.idb.getSaveDetails();
                        if(!Array.isArray(all)||!Array.isArray(details)||all.length>maxSlots||details.length>maxSlots)error('SLOT_READ_FAILED','Invalid IDB inventory');
                        const ids=rows=>rows.map(row=>{const d=row&&Object.getOwnPropertyDescriptor(row,'slot');if(!d||d.get||d.set)error('SLOT_READ_FAILED','Invalid slot descriptor');return ref('idb',d.value);});
                        const a=ids(all),b=ids(details);if(new Set(a.map(r=>r.id)).size!==a.length||new Set(b.map(r=>r.id)).size!==b.length)error('SLOT_READ_FAILED','Duplicate native slot');
                        refs=[...new Map(a.concat(b).map(r=>[r.id,r])).values()];
                    }else{
                        const slots=host.Save?.slots;if(!slots||typeof slots.get!=='function'||!Number.isSafeInteger(slots.length)||slots.length<0||slots.length>maxSlots)error('ENGINE_UNSUPPORTED','Legacy reference inventory unavailable');
                        refs=Array.from({length:slots.length},(_,n)=>ref('legacy',n));if(typeof host.Save?.autosave?.get==='function')refs.unshift({backend:'legacy',kind:'auto',id:'auto'});
                    }
                    result.backends.push({backend:backend,status:'available'});result.references.push(...refs);
                }catch(e){result.backends.push({backend:backend,status:'failed',error:asFailure(e,'slot-references')});}
            }return ok(result);
        }catch(e){return asFailure(e,'slot-references');}
    }
    return Object.freeze({enumerate:backends=>enumerate(backends,false),enumerateRevisions:backends=>enumerate(backends,true), read:(slotRef,expectedRevision)=>read(slotRef,expectedRevision,false),references:references});
}
