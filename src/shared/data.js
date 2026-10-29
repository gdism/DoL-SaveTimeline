function createDataTools(json) {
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
        function visit(v, path, depth) {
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
            if (typeof v !== 'object') reject(path, 'unsupported ' + typeof v);
            if (seen.has(v)) reject(path, 'cyclic/shared reference; first seen at ' + seen.get(v));
            seen.set(v, path);
            if (Object.getOwnPropertySymbols(v).length) reject(path, 'symbol properties');
            for (const [key, d] of Object.entries(Object.getOwnPropertyDescriptors(v))) {
                if (d.get || d.set) reject(path + '.' + key, 'accessor property');
            }
            if (v instanceof Date) {
                if (Object.keys(v).length || !Number.isFinite(v.getTime())) reject(path, 'invalid or extended Date');
                return ['(revive:date)', v.toISOString()];
            }
            if (v instanceof RegExp) {
                if (Object.keys(v).length || v.lastIndex !== 0) reject(path, 'extended/stateful RegExp');
                return ['(revive:eval)', v.toString()];
            }
            if (v instanceof Map) {
                if (Object.keys(v).length) reject(path, 'extended Map');
                return ['(revive:map)', Array.from(v, (pair, i) => [
                    visit(pair[0], path + '.mapKey[' + i + ']', depth + 1),
                    visit(pair[1], path + '.mapValue[' + i + ']', depth + 1)
                ])];
            }
            if (v instanceof Set) {
                if (Object.keys(v).length) reject(path, 'extended Set');
                return ['(revive:set)', Array.from(v, (item, i) => visit(item, path + '.set[' + i + ']', depth + 1))];
            }
            if (Array.isArray(v)) {
                if (typeof v[0] === 'string' && v[0].startsWith('(revive:')) reject(path, 'literal revival marker array');
                if (Object.keys(v).length !== v.length) reject(path, 'sparse or extended array');
                return v.map((item, i) => visit(item, path + '[' + i + ']', depth + 1));
            }
            const proto = Object.getPrototypeOf(v);
            if (proto !== Object.prototype && proto !== null) reject(path, 'unsupported object prototype');
            const result = {};
            for (const key of Object.keys(v)) {
                checkKey(key, path + '.' + key);
                result[key] = visit(v[key], path + '.' + key, depth + 1);
            }
            return result;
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
    function validateNativeTree(value) {
        const seen = new WeakSet();
        function visit(v, path, depth) {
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
                checkKey(key, path + '.' + key);
                const d = Object.getOwnPropertyDescriptor(v, key);
                if (d.get || d.set) reject(path + '.' + key, 'accessor property');
                visit(d.value, path + '.' + key, depth + 1);
            }
        }
        visit(value, '$', 0);
    }
    return Object.freeze({
        parse: parse, stringify: stringify, nativeData: nativeData,
        fromNativeData: fromNativeData, parsePlain: parsePlain, validateNativeTree: validateNativeTree,
        signature: value => stringify(nativeData(value))
    });
}
