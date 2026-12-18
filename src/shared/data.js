function createDataTools(json, methods) {
    const parse = (json._real_parse || json.parse).bind(json);
    const stringify = (json._real_stringify || json.stringify).bind(json);
    const maxDepth = 128;
    function reject(path, reason) {
        const error = new Error(reason);
        error.code = 'CODEC_UNSUPPORTED_TYPE';
        error.path = path;
        throw error;
    }
    function checkKey(key, path) {
        if (key === '__proto__' || key === 'constructor' || key === 'prototype') reject(path, 'reserved object key');
    }
    function nativeData(value) {
        const seen = new WeakMap();
        let projectedHoles = 0;
        const aliases = methods?.slotAliases;
        const active = aliases && new WeakSet();
        let ordinal=0, expanded=0, revisiting=0;
        function visit(v, path, depth) {
            if (!aliases) return encodeValue(v,path,depth);
            if (revisiting) {
                expanded += 1 + path.length + (typeof v === 'string' ? v.length : 0);
                if (expanded > 32*1024*1024) reject(path,'shared slot expansion limit');
            }
            if (!v || typeof v !== 'object') return encodeValue(v,path,depth);
            if (active.has(v)) reject(path,'cyclic reference');
            const id=ordinal++, repeated=seen.has(v);
            if (repeated) {
                if (!revisiting) aliases.push({id,first:seen.get(v),path});
                revisiting++;
            } else seen.set(v,id);
            active.add(v);
            try { return encodeValue(v,path,depth); }
            finally { active.delete(v); if(repeated)revisiting--; }
        }
        function encodeValue(v, path, depth) {
            if (depth > maxDepth) reject(path, 'maximum nesting exceeded');
            if (v === null || typeof v === 'boolean') return v;
            if (typeof v === 'undefined') return ['(revive:eval)', 'undefined'];
            if (typeof v === 'string') {
                if (v.startsWith('@@revive@@')) reject(path, 'executable revival text');
                return v;
            }
            if (typeof v === 'number') {
                return Object.is(v, -0) ? ['(revive:eval)', '-0'] : Number.isNaN(v) ? ['(revive:eval)', 'NaN'] :
                    v === Infinity ? ['(revive:eval)', 'Infinity'] :
                    v === -Infinity ? ['(revive:eval)', '-Infinity'] : v;
            }
            if (typeof v === 'function' && methods) {
                const expression=methods.encode(v,path);
                if(typeof expression!=='string')reject(path,'unsupported function');
                if(seen.has(v))reject(path,'shared function reference; first seen at '+seen.get(v));
                seen.set(v,path);return ['(revive:eval)',expression];
            }
            if (typeof v !== 'object') reject(path, 'unsupported ' + typeof v);
            if (!aliases) {
                if (seen.has(v)) reject(path, 'cyclic/shared reference; first seen at ' + seen.get(v));
                seen.set(v, path);
            }
            if (Object.getOwnPropertySymbols(v).length) reject(path, 'symbol properties');
            const descriptors=Object.getOwnPropertyDescriptors(v),ownNames=Object.keys(descriptors),keys=[];
            for (const key of ownNames) {
                const d=descriptors[key];if (d.get || d.set) reject(path + '.' + key, 'accessor property');
                if(d.enumerable)keys.push(key);
            }
            if (v instanceof Date) {
                if (Object.getPrototypeOf(v)!==Date.prototype||ownNames.length || !Number.isFinite(Date.prototype.getTime.call(v))) reject(path, 'invalid or extended Date');
                return ['(revive:date)', Date.prototype.toISOString.call(v)];
            }
            if (v instanceof RegExp) {
                if (Object.getPrototypeOf(v)!==RegExp.prototype||ownNames.some(key=>key!=='lastIndex') || v.lastIndex !== 0) reject(path, 'extended/stateful RegExp');
                return ['(revive:eval)', v.toString()];
            }
            if (v instanceof Map) {
                if (Object.getPrototypeOf(v)!==Map.prototype||ownNames.length) reject(path, 'extended Map');
                return ['(revive:map)', Array.from(v, (pair, i) => [
                    visit(pair[0], path + '.mapKey[' + i + ']', depth + 1),
                    visit(pair[1], path + '.mapValue[' + i + ']', depth + 1)
                ])];
            }
            if (v instanceof Set) {
                if (Object.getPrototypeOf(v)!==Set.prototype||ownNames.length) reject(path, 'extended Set');
                return ['(revive:set)', Array.from(v, (item, i) => visit(item, path + '.set[' + i + ']', depth + 1))];
            }
            if (Array.isArray(v)) {
                if(Object.getPrototypeOf(v)!==Array.prototype)reject(path,'unsupported Array prototype');
                const dense=keys.length===v.length&&keys.every((key,i)=>key===String(i));
                if(!dense){
                    if (methods?.slotArrays && /\.variables(?:\.|\[|$)/.test(path)) {
                        if (v.length > 1000000) reject(path, 'slot array length limit');
                        projectedHoles += v.length - keys.filter(k => Number.isInteger(+k) && +k>=0 && +k<v.length && String(+k)===k).length;
                        if (projectedHoles > 1000000) reject(path,'slot array expansion limit');
                        // Keep the exact enumerable structure in the revision, never in the .save.
                        const projected = new Array(v.length);
                        const extras = [], indices = [];
                        for (const key of keys) {
                            checkKey(key, path + '.' + key);
                            const index = Number(key);
                            if (Number.isInteger(index) && index >= 0 && index < v.length && String(index) === key) {
                                indices.push(index);
                                projected[index] = visit(descriptors[key].value, path+'['+key+']', depth+1);
                            } else {
                                extras.push([key, visit(descriptors[key].value, path+'.'+key, depth+1)]);
                            }
                        }
                        if (typeof projected[0] === 'string' && projected[0].startsWith('(revive:'))
                            reject(path,'ambiguous sparse revival marker');
                        for (let i=0;i<v.length;i++) if (!Object.hasOwn(projected,i)) projected[i]=null;
                        methods.slotArrays.push({path,indices,extras});
                        return projected;
                    }
                    if(!methods?.extendedArrays)reject(path,'sparse or extended array');
                    if(v.length>1000000)reject(path,'internal array length limit');
                    return ['(revive:ab2-array-props)',{length:v.length,entries:keys.map(key=>{checkKey(key,path+'.'+key);return [key,visit(v[key],path+'.'+key,depth+1)];})}];
                }
                if (typeof v[0] === 'string' && v[0].startsWith('(revive:')) {
                    if (methods?.slotMarkers && /\.variables(?:\.|\[|$)/.test(path)) {
                        const marker=v[0];
                        if (v.length!==2 || !/^\(revive:[A-Za-z0-9_.-]+\)$/.test(marker) ||
                            /^\(revive:(?:eval|ab2-)/i.test(marker))
                            reject(path,'unsupported or executable slot marker');
                        const pair=[marker,visit(v[1],path+'[1]',depth+1)];
                        if (['(revive:date)','(revive:map)','(revive:set)'].includes(marker)) {
                            if (marker==='(revive:date)' ? typeof pair[1]!=='string'||!Number.isFinite(Date.parse(pair[1])) :
                                !Array.isArray(pair[1])||marker==='(revive:map)'&&pair[1].some(p=>!Array.isArray(p)||p.length!==2))
                                reject(path,'malformed native slot marker');
                        }
                        methods.slotMarkers.push(path);
                        return pair;
                    }
                    if(!methods?.literalArrays)reject(path,'literal revival marker array');
                    return ['(revive:ab2-literal-array)',v.map((item,i)=>visit(item,path+'['+i+']',depth+1))];
                }
                return v.map((item, i) => visit(item, path + '[' + i + ']', depth + 1));
            }
            const proto = Object.getPrototypeOf(v);
            const gameType=proto!==Object.prototype&&proto!==null?methods?.encodePrototype?.(proto):null;
            if (gameType && ownNames.length!==keys.length)
                reject(path+'.'+ownNames.find(key=>!descriptors[key].enumerable),'hidden game object field');
            if (proto !== Object.prototype && proto !== null && !gameType) {
                const name=methods?.slotClasses && /\.variables(?:\.|\[|$)/.test(path) && methods.slotClass(proto);
                if (typeof name!=='string'||!keys.length||ownNames.length!==keys.length)
                    reject(path, 'unsupported object prototype');
                methods.slotClasses.push({path,name});
            }
            const result = {};
            for (const key of keys) {
                checkKey(key, path + '.' + key);
                result[key] = visit(v[key], path + '.' + key, depth + 1);
            }
            // Native SugarCube JSON flattens this audited public-field class; internal snapshots retain its type.
            return gameType&&!methods?.plainGameObjects?['(revive:ab2-game-object)',{type:gameType,properties:result}]:proto===null&&methods?.nullObjects?['(revive:ab2-null-object)',result]:result;
        }
        return visit(value, '$', 0);
    }
    function fromNativeData(value) {
        function visit(v, path, depth) {
            if (depth > maxDepth) reject(path, 'maximum nesting exceeded');
            if (typeof v === 'string' && v.startsWith('@@revive@@')) reject(path, 'executable revival text');
            if (!v || typeof v !== 'object') return v;
            if (Array.isArray(v)) {
                if (typeof v[0] === 'string' && v[0].startsWith('(revive:')) {
                    if (v.length !== 2) reject(path, 'malformed revival marker');
                    if(v[0]==='(revive:ab2-literal-array)'&&methods?.literalArrays&&Array.isArray(v[1]))return v[1].map((item,i)=>visit(item,path+'['+i+']',depth+1));
                    if(v[0]==='(revive:ab2-game-object)'&&methods?.decodePrototype){
                        const payload=v[1],proto=payload&&methods.decodePrototype(payload.type);
                        if(!payload||Object.keys(payload).length!==2||!Object.hasOwn(payload,'type')||!Object.hasOwn(payload,'properties')||!proto||!payload.properties||typeof payload.properties!=='object'||Array.isArray(payload.properties))reject(path,'unsupported internal game object');
                        const result=Object.create(proto);for(const key of Object.keys(payload.properties)){checkKey(key,path+'.'+key);Object.defineProperty(result,key,{value:visit(payload.properties[key],path+'.'+key,depth+1),writable:true,enumerable:true,configurable:true});}return result;
                    }
                    if(v[0]==='(revive:ab2-null-object)'&&methods?.nullObjects&&v[1]&&typeof v[1]==='object'&&!Array.isArray(v[1])){
                        const result=Object.create(null);for(const key of Object.keys(v[1])){checkKey(key,path+'.'+key);result[key]=visit(v[1][key],path+'.'+key,depth+1);}return result;
                    }
                    if(v[0]==='(revive:ab2-array-props)'&&methods?.extendedArrays){
                        const payload=v[1];
                        if(!payload||Object.keys(payload).length!==2||!Number.isSafeInteger(payload.length)||payload.length<0||payload.length>1000000||!Array.isArray(payload.entries))reject(path,'invalid internal array');
                        const array=new Array(payload.length),keys=new Set();
                        for(const pair of payload.entries){
                            if(!Array.isArray(pair)||pair.length!==2||typeof pair[0]!=='string'||pair[0]==='length'||keys.has(pair[0]))reject(path,'invalid internal array entry');
                            const key=pair[0];checkKey(key,path+'.'+key);keys.add(key);
                            if(/^(0|[1-9][0-9]*)$/.test(key)&&Number(key)<4294967295&&Number(key)>=payload.length)reject(path,'array index beyond declared length');
                            Object.defineProperty(array,key,{value:visit(pair[1],path+'.'+key,depth+1),writable:true,enumerable:true,configurable:true});
                        }
                        return array;
                    }
                    if (v[0] === '(revive:date)' && typeof v[1] === 'string') {
                        const date = new Date(v[1]);
                        if (!Number.isFinite(date.getTime())) reject(path, 'invalid Date');
                        return date;
                    }
                    if (v[0] === '(revive:map)' && Array.isArray(v[1])) {
                        return new Map(v[1].map((pair, i) => {
                            if (!Array.isArray(pair) || pair.length !== 2) reject(path, 'malformed Map');
                            return pair.map((item, n) => visit(item, path + '.map[' + i + '][' + n + ']', depth + 1));
                        }));
                    }
                    if (v[0] === '(revive:set)' && Array.isArray(v[1])) {
                        return new Set(v[1].map((item, i) => visit(item, path + '.set[' + i + ']', depth + 1)));
                    }
                    if (v[0] === '(revive:eval)' && typeof v[1] === 'string') {
                        if (v[1] === 'undefined') return undefined;
                        if (v[1] === '-0') return -0;
                        if (v[1] === 'NaN') return NaN;
                        if (v[1] === 'Infinity') return Infinity;
                        if (v[1] === '-Infinity') return -Infinity;
                        if (v[1].startsWith('/') && /^\/.*\/[dgimsuvy]*$/.test(v[1])) {
                            const end = v[1].lastIndexOf('/');
                            try { return new RegExp(v[1].slice(1, end), v[1].slice(end + 1)); }
                            catch (_) { reject(path, 'invalid RegExp'); }
                        }
                        if(methods){const method=methods.decode(v[1],path);if(typeof method==='function')return method;}
                    }
                    reject(path, 'unsupported revival expression (not executed)');
                }
                return v.map((item, i) => visit(item, path + '[' + i + ']', depth + 1));
            }
            const result = {};
            for (const key of Object.keys(v)) {
                checkKey(key, path + '.' + key);
                result[key] = visit(v[key], path + '.' + key, depth + 1);
            }
            return result;
        }
        return visit(value, '$', 0);
    }
    function parsePlain(text, limit) {
        if (typeof text !== 'string' || text.length > (limit || 1048576)) throw new Error('plain JSON length limit');
        const result = parse(text);
        function check(v, depth) {
            if (depth > 32) throw new Error('plain JSON depth limit');
            if (typeof v === 'string' && (v.includes('(revive:') || v.includes('@@revive@@'))) {
                throw new Error('revival marker rejected in plain JSON');
            }
            if (v && typeof v === 'object') for (const key of Object.keys(v)) {
                checkKey(key, '$.' + key);
                check(v[key], depth + 1);
            }
        }
        check(result, 0);
        return result;
    }
    function validateNativeTree(value, options) {
        // A dictionary may share decoded values across paths. In that case count
        // each occurrence before serializing it and still reject actual cycles.
        const seen = new WeakSet();
        let remaining = options?.expandedLimit;
        function charge(size) {
            if (remaining === undefined) return;
            remaining -= size;
            if (remaining < 0) throw Object.assign(new Error('Expanded native history limit exceeded'), {code:'SAVE_EXPANSION_LIMIT'});
        }
        function visit(v, path, depth) {
            charge(typeof v === 'string' ? v.length + 2 : 1);
            if (depth > maxDepth) reject(path, 'maximum nesting exceeded');
            if (v === null || typeof v === 'string' || typeof v === 'boolean' ||
                    typeof v === 'number' && Number.isFinite(v)) return;
            if (!v || typeof v !== 'object') reject(path, 'non-JSON value in native wire data');
            if (seen.has(v)) reject(path, 'cycle/shared reference in native wire data');
            seen.add(v);
            if (Object.getOwnPropertySymbols(v).length) reject(path, 'symbol property');
            const proto = Object.getPrototypeOf(v);
            if (!Array.isArray(v) && proto !== Object.prototype && proto !== null) reject(path, 'non-JSON prototype');
            if (Array.isArray(v) && Object.keys(v).length !== v.length) reject(path, 'sparse/extended native array');
            for (const key of Object.keys(v)) {
                if (!Array.isArray(v)) charge(key.length + 3);
                checkKey(key, path + '.' + key);
                const d = Object.getOwnPropertyDescriptor(v, key);
                if (d.get || d.set) reject(path + '.' + key, 'accessor property');
                visit(d.value, path + '.' + key, depth + 1);
            }
            if (remaining !== undefined) seen.delete(v);
        }
        visit(value, '$', 0);
    }
    return Object.freeze({
        parse: parse, stringify: stringify, nativeData: nativeData,
        fromNativeData: fromNativeData, parsePlain: parsePlain, validateNativeTree: validateNativeTree,
        signature: value => stringify(nativeData(value))
    });
}
