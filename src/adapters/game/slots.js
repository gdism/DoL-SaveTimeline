// This token describes the listing only. Never publish it as a content revision.
function slotListingToken(data,id,details,missing) {
    const scalar=key=>{
        const v=details&&Object.getOwnPropertyDescriptor(details,key)?.value;
        return ['string','number','boolean'].includes(typeof v)?v:null;
    };
    return data.stringify([id,missing||null,scalar('id'),scalar('date'),scalar('title'),scalar('idx')]);
}

// DoL 0.5.12.13 uses a single WebStorage key. SugarCube storage.get would
// run its revival parser and can also change Config.saves.useLZString.
function readLegacySourceText(host){
    const store=host.storage;
    if(store?.name!=='localStorage')return undefined;
    const id=host.Story?.domId;
    if(!id||id==='free-cities'||store.id!==id||store._prefix!==id+'.'||
        !store.persistent||!host.localStorage||store._engine!==host.localStorage)
        throw Error('无法核对当前游戏的旧式槽位存储来源');
    return store._engine.getItem(store._prefix+'saves');
}

function createSlotReader(host,passiveLegacy=false,readPair,inventoryKeys) {
    // Only native-compatible audited methods; internal ab2 prototype/array wrappers stay disabled.
    const known=createKnownGameMethods(host, true),data = createDataTools(host.JSON,{encode:known.encode,decode:known.decode,encodePrototype:known.encodePrototype,plainGameObjects:true}), bytes = createByteTools(host);
    const codec = createNativeSaveCodec(host);
    const maxSlots = 10000;
    function error(code, reason) { const e = new Error(reason); e.code = code; throw e; }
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
        const {frozen,fingerprint,warnings}=projectOrdinarySave(host,known,source);
        const revision = await bytes.sha256(bytes.bytes(data.stringify(fingerprint)));
        return {status:'readable', frozen, revision, warnings};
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
        const wire = envelope; // Already detached before the asynchronous revision hash.
        const payload = wire.state;
        const frames = hasDelta ? payload.delta : payload.history;
        if (!Array.isArray(frames) || !frames.length || frames.length > 10000) error('SLOT_READ_FAILED', 'invalid history');
        if (hasDelta) {
            const scan = inspectNativeDelta(host,data,payload);
            if (!scan.ok) throw Object.assign(new Error(scan.details.reason), {code:scan.code, path:scan.details.path, cause:sourceFailureDetails(scan)});
            if (slotRef.backend === 'idb' && scan.value.hasBaddies) {
                payload.history = host.State.deltaDecode(payload.delta);
                delete payload.delta;
            }
        }
        if (slotRef.backend === 'idb' && payload.history) restoreBaddies(wire);
        const encoded = codec.encodeNativeEnvelope(wire, host.Story.domId);
        if (!encoded.ok) throw Object.assign(new Error(encoded.details.reason), {code:encoded.code, path:encoded.details.path, cause:sourceFailureDetails(encoded)});
        const encodedBytes = bytes.bytes(encoded.value.text);
        return {slotRef:slotRef, status:'readable', revision:revision,
            text:encoded.value.text, byteCount:encodedBytes.length, sha256:await bytes.sha256(encodedBytes),
            summary:encoded.value.summary, warnings:[...selected.warnings,...(encoded.warnings||[])]};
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
    function legacyContainer(raw){
        if(raw===undefined)error('ENGINE_UNSUPPORTED','无法安全读取旧式存储，未调用类型还原器');
        if(raw===null)return {slots:[],autosave:null};
        const limit=64*1024*1024;
        if(typeof raw!=='string'||raw.length>limit)error('SLOT_READ_FAILED','旧式存档文本超限');
        let container;
        try{container=data.parse(raw);}
        catch{
            const plain=host.LZString?.decompressFromUTF16?.(raw);
            if(!plain||plain.length>limit)error('SLOT_READ_FAILED','旧式存档无法解压或超限');
            try{container=data.parse(plain);}
            catch{error('SLOT_READ_FAILED','旧式存档解压后格式无效');}
        }
        if(!Array.isArray(container?.slots)||container.slots.length>maxSlots||
            !Object.hasOwn(container,'autosave'))error('SLOT_READ_FAILED','旧式存档容器不完整');
        return container;
    }
    function legacyValue(slotRef,slots,frozen){
        if(!passiveLegacy)return slotRef.kind==='auto'?slots.get():slots.get(Number(slotRef.id));
        const container=frozen||legacyContainer(readLegacySourceText(host));
        if(slotRef.kind==='auto')return container.autosave;
        const index=Number(slotRef.id);
        if(index>=Math.max(container.slots.length,slots.length))error('SLOT_READ_FAILED','legacy slot out of range');
        return index<container.slots.length?container.slots[index]:null;
    }
    async function readSource(slotRef,frozen) {
        if (slotRef.backend === 'idb') {
            if(readPair){
                const id=Number(slotRef.id),[item,detail]=await readPair(id);
                return idbSource(item,detail?[detail]:[],id);
            }
            if (typeof host.idb?.getItem !== 'function' || typeof host.idb?.getSaveDetails !== 'function') error('ENGINE_UNSUPPORTED', 'IDB reader unavailable');
            const item = await host.idb.getItem(Number(slotRef.id));
            const details = await host.idb.getSaveDetails();
            // Undefined cannot distinguish an empty slot from a swallowed backend error.
            return idbSource(item, details, Number(slotRef.id));
        }
        const slots = slotRef.kind === 'auto' ? host.Save?.autosave : host.Save?.slots;
        if (typeof slots?.get !== 'function') error('ENGINE_UNSUPPORTED', 'legacy reader unavailable');
        if (!passiveLegacy && slotRef.kind === 'manual' && Number(slotRef.id) >= slots.length) error('SLOT_READ_FAILED', 'legacy slot out of range');
        const value = legacyValue(slotRef,slots,frozen);
        return value === null ? null : {envelope:value};
    }
    function asFailure(e, phase, slotRef) {
        return failure(e.code || 'SLOT_READ_FAILED', phase, {slotRef:slotRef || null, reason:e.message, path:e.path || null, ...(e.cause ? {cause:{...sourceFailureDetails({details:{cause:e.cause}}), slotRef:slotRef || null}} : {})});
    }
    async function listChoices(readKeys,options){
        // Legacy stores every slot inside one compressed value. Only open it on explicit demand.
        const legacy=options?.metadataOnly
            ? ok({slots:[],backends:[{backend:'legacy',status:'deferred'}]})
            : await enumerate(['legacy'],true);
        if(!legacy.ok)return legacy;
        const {slots,backends}=legacy.value;
        try{
            if(typeof host.idb?.getSaveDetails!=='function')error('ENGINE_UNSUPPORTED','IDB metadata unavailable');
            const details=await host.idb.getSaveDetails();
            if(!Array.isArray(details)||details.length>maxSlots)error('SLOT_READ_FAILED','invalid IDB detail list');
            const ids=new Set();
            const rows=details.map(row=>{
                const id=row&&Object.getOwnPropertyDescriptor(row,'slot')?.value;
                const slotRef=ref('idb',id);
                if(ids.has(id))error('SLOT_READ_FAILED','duplicate IDB detail');
                ids.add(id);
                const info=Object.getOwnPropertyDescriptor(row,'data')?.value;
                return {slotRef,status:'observed',metadataOnly:true,nativeBodyVerified:false,
                    revision:slotListingToken(data,slotRef.id,info)};
            });
            let keysChecked=false;
            if(readKeys){
                try{
                    const keys=await readKeys();
                    if(Array.isArray(keys)&&keys.length<=maxSlots){
                        const positions=new Set(keys);
                        const extras=keys.filter(id=>!ids.has(id)).map(id=>({
                            slotRef:ref('idb',id),status:'observed',metadataOnly:true,nativeBodyVerified:false,
                            missing:'详情',revision:slotListingToken(data,String(id),null,'详情')
                        }));
                        rows.forEach((row,i)=>{
                            if(!positions.has(Number(row.slotRef.id))){
                                row.missing='正文';
                                const info=Object.getOwnPropertyDescriptor(details[i],'data')?.value;
                                row.revision=slotListingToken(data,row.slotRef.id,info,row.missing);
                            }
                        });
                        rows.push(...extras);
                        keysChecked=true;
                    }
                }catch{ /* Keep the game's detail list available on restricted hosts. */ }
            }
            slots.unshift(...rows);
            backends.unshift({backend:'idb',status:'available',metadataOnly:true,keysChecked});
        }catch(e){backends.unshift({backend:'idb',status:'failed',error:asFailure(e,'list-slot-details')});}
        return legacy;
    }
    async function read(slotRef, expectedRevision, revisionOnly, listed, frozen) {
        try {
            slotRef = checkRef(slotRef);
            const namespace = host.Config?.saves?.id, domId = host.Story?.domId;
            const source=await readSource(slotRef,frozen);
            if(listed!==undefined&&(slotRef.backend!=='idb'||listed!==slotListingToken(data,slotRef.id,source?.envelope)))
                error('SOURCE_CHANGED','Slot metadata changed since listing');
            const observed = await snapshot(source);
            const first = revisionOnly ? {slotRef, status:observed.status, revision:observed.revision} : await normalize(slotRef, observed);
            const second = frozen?observed:await snapshot(await readSource(slotRef));
            if (host.Config?.saves?.id !== namespace || host.Story?.domId !== domId)
                error('SOURCE_CHANGED', 'game identity changed during slot read');
            if (first.status !== second.status || first.revision !== second.revision ||
                expectedRevision !== undefined && first.revision !== expectedRevision) error('SOURCE_CHANGED', 'slot changed since selection/during read');
            if(revisionOnly)return ok(first.status==='empty'?{slotRef,status:'empty'}:{slotRef,status:'observed',revision:first.revision,nativeBodyVerified:false,warnings:observed.warnings},observed.warnings);
            return ok(first, first.warnings);
        } catch (e) { return asFailure(e, 'read-slot', slotRef); }
    }
    async function enumerate(backends, revisionOnly) {
        try {
            if (!Array.isArray(backends) || !backends.length || new Set(backends).size !== backends.length ||
                backends.some(b => !['idb','legacy'].includes(b))) error('SLOT_READ_FAILED', 'explicit backend list required');
            const result = {backends:[], slots:[]};
            for (const backend of backends) {
                const start=result.slots.length;
                try {
                    let references,raw,frozen;
                    if (backend === 'idb') {
                        let saveIds,detailIds;
                        if(inventoryKeys){
                            [saveIds,detailIds]=await inventoryKeys();
                            if(!Array.isArray(saveIds)||!Array.isArray(detailIds)||saveIds.length>maxSlots||detailIds.length>maxSlots)
                                error('SLOT_READ_FAILED','invalid IDB key inventory');
                        }else{
                            if (typeof host.idb?.getAllSaves !== 'function' || typeof host.idb?.getSaveDetails !== 'function') error('ENGINE_UNSUPPORTED', 'IDB enumeration unavailable');
                            const all = await host.idb.getAllSaves();
                            const details = await host.idb.getSaveDetails();
                            if (!Array.isArray(all) || !Array.isArray(details) || all.length > maxSlots || details.length > maxSlots) error('SLOT_READ_FAILED', 'invalid IDB inventory');
                            const slotId = value => {
                                const descriptor = value && Object.getOwnPropertyDescriptor(value, 'slot');
                                if (!descriptor || descriptor.get || descriptor.set) error('SLOT_READ_FAILED', 'invalid inventory slot property');
                                return descriptor.value;
                            };
                            saveIds=all.map(slotId);detailIds=details.map(slotId);
                        }
                        const ids = saveIds.concat(detailIds);
                        references = [...new Set(ids)].map(id => ref('idb', id));
                        if (new Set(saveIds).size !== saveIds.length || new Set(detailIds).size !== detailIds.length) error('SLOT_READ_FAILED', 'duplicate IDB slot');
                    } else {
                        const slots = host.Save?.slots;
                        if (!slots || typeof slots.get !== 'function' || !Number.isSafeInteger(slots.length) || slots.length < 0 || slots.length > maxSlots) error('ENGINE_UNSUPPORTED', 'legacy enumeration unavailable');
                        if(passiveLegacy){
                            raw=readLegacySourceText(host);
                            frozen=legacyContainer(raw);
                            if(frozen.autosave!==null&&typeof host.Save?.autosave?.get!=='function')
                                error('SLOT_READ_FAILED','旧式自动档存在但读取接口不可用');
                        }
                        references = Array.from({length:Math.max(slots.length,frozen?.slots.length||0)}, (_,n)=>ref('legacy',n));
                        if (typeof host.Save?.autosave?.get === 'function') references.unshift({backend:'legacy',kind:'auto',id:'auto'});
                    }
                    for (const slotRef of references) {
                        const entry = await read(slotRef,undefined,revisionOnly,undefined,frozen);
                        if (!entry.ok) result.slots.push({slotRef:slotRef,status:'failed',error:entry});
                        else {
                            const {text, warnings, ...summary} = entry.value;
                            result.slots.push(Object.assign(summary,{warnings:warnings || []}));
                        }
                    }
                    if(frozen&&readLegacySourceText(host)!==raw){
                        error('SOURCE_CHANGED','旧式槽位在枚举期间变化，请刷新');
                    }
                    result.backends.push({backend:backend, status:'available', enabled:backend==='idb'?!!host.idb.active:!!host.Save?.slots?.ok});
                } catch(e) { result.slots.length=start;result.backends.push({backend:backend,status:'failed',error:asFailure(e,'enumerate-slots')}); }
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
    return Object.freeze({listChoices,readRevision:(slotRef,expected)=>read(slotRef,expected,true),readListed:(slotRef,listed)=>read(slotRef,undefined,false,listed),enumerate:backends=>enumerate(backends,false),enumerateRevisions:backends=>enumerate(backends,true), read:(slotRef,expectedRevision)=>read(slotRef,expectedRevision,false),references:references});
}
