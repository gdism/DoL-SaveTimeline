
/**
 * Construct a structured budget-exceeded error with human-readable actual vs. limit numbers.
 * @param {string} key
 * @param {number} actual
 * @param {number} limit
 * @param {string} [code]
 * @returns {Error & { code: string, key: string, actual: number, limit: number }}
 */
function budgetError(key, actual, limit, code = 'ZIP_BUDGET_EXCEEDED') {
    /** @param {number} n */
    const display = n =>
        /bytes/i.test(key)
            ? n + ' 字节 (' + (n / 1048576).toFixed(2) + ' MiB)'
            : n + (key === 'maxMs' ? ' 毫秒' : '');
    return Object.assign(
        Error(key + ' 实测 ' + display(actual) + '，超过上限 ' + display(limit) + '，超出 ' + display(actual - limit)),
        { code, key, actual, limit },
    );
}

/**
 * Passive JSON.parse avoiding SugarCube reviver overrides when present.
 * @param {any} text
 * @returns {any}
 */
function passiveJSON(text) {
    return (/** @type {any} */ (JSON)._real_parse || JSON.parse)(text);
}

/**
 * Passive JSON.stringify avoiding SugarCube serializer overrides when present.
 * @param {any} value
 * @returns {string}
 */
function wireJSON(value) {
    return (/** @type {any} */ (JSON)._real_stringify || JSON.stringify)(value);
}

// @ts-check
// Passive structured record export. No native loading or revival semantics.
// Field names travel as data. Reconstruction only defines checked own data properties.

/**
 * Encode a structured-clonable IDB record into a passive graph representation.
 * @param {any} value
 * @param {number} [limit]
 * @returns {[any, any[]]}
 */
function encodeIDBRecordGraph(value, limit) {
    const budgetLimits = typeof AB2_CONSTANTS !== 'undefined' ? AB2_CONSTANTS.BUDGETS.limits : null;
    const maxDepth = budgetLimits?.idbGraphMaxDepth || 128;
    const defaultLimit = budgetLimits?.idbGraphDefaultNodes || 1000000;

    const ids = new WeakMap();
    /** @type {any[]} */
    const nodes = [];
    let remaining = limit ?? defaultLimit;

    /**
     * @param {any} v
     * @param {number} depth
     * @returns {any}
     */
    function visit(v, depth) {
        if (depth > maxDepth || --remaining < 0) {
            throw Error('结构副本超过深度或记录预算');
        }
        if (v === null || typeof v === 'boolean' || typeof v === 'string') {
            return v;
        }
        if (typeof v === 'undefined') {
            return ['undefined'];
        }
        if (typeof v === 'bigint') {
            return ['bigint', String(v)];
        }
        if (typeof v === 'number') {
            return Object.is(v, -0)
                ? ['number', '-0']
                : Number.isFinite(v)
                    ? v
                    : ['number', String(v)];
        }
        if (typeof v !== 'object') {
            throw Error('该值不是 IDB 结构化数据');
        }
        if (ids.has(v)) {
            return ['ref', ids.get(v)];
        }

        const id = nodes.length;
        /** @type {any[]} */
        const slot = [];
        nodes.push(slot);
        ids.set(v, id);

        /** @param {any} x */
        const child = x => visit(x, depth + 1);
        const proto = Object.getPrototypeOf(v);

        if (Object.getOwnPropertySymbols(v).length) {
            throw Error('无法保留符号字段');
        }

        if (Array.isArray(v) || proto === Object.prototype || proto === null) {
            /** @type {Array<[string, any]>} */
            const entries = [];
            if (Array.isArray(v)) {
                slot.push('array', v.length, entries);
            } else {
                slot.push(proto === null ? 'dictionary' : 'object', entries);
            }
            for (const key of Object.keys(v)) {
                if (Array.isArray(v) && key === 'length') continue;
                const d = Object.getOwnPropertyDescriptor(v, key);
                if (!d || !Object.hasOwn(d, 'value') || ['constructor', 'prototype', '__proto__'].includes(key)) {
                    throw Error('结构副本存在不安全或访问器字段');
                }
                entries.push([key, child(d.value)]);
            }
        } else if (proto === Date.prototype) {
            slot.push('date', child(Date.prototype.getTime.call(v)));
        } else if (proto === Map.prototype) {
            slot.push('map', Array.from(Map.prototype.entries.call(v), ([k, x]) => [child(k), child(x)]));
        } else if (proto === Set.prototype) {
            slot.push('set', Array.from(Set.prototype.values.call(v), child));
        } else if (proto === RegExp.prototype) {
            slot.push('regexp', v.source, v.flags, v.lastIndex);
        } else if (proto === ArrayBuffer.prototype) {
            // v1 cannot distinguish length-tracking views from fixed views on a resizable buffer.
            if (v.resizable) {
                throw Error('此缓冲区可变长，仅支持本机备份');
            }
            if (v.byteLength > remaining) {
                throw Error('结构副本二进制预算不足');
            }
            remaining -= v.byteLength;
            slot.push('bytes', Array.from(new Uint8Array(v)));
        } else if (ArrayBuffer.isView(v)) {
            slot.push('view', proto.constructor.name, child(v.buffer), v.byteOffset, v.byteLength);
        } else {
            throw Error('此对象仅支持本机备份');
        }

        return ['ref', id];
    }

    const root = visit(value, 0);
    return [root, nodes];
}

/**
 * Reconstruct passive containers from an encoded IDB graph without running any reviver.
 * @param {[any, any[]]} graph
 * @returns {any}
 */
function reconstructOwnIDBGraph([root, nodes]) {
    const budgetLimits = typeof AB2_CONSTANTS !== 'undefined' ? AB2_CONSTANTS.BUDGETS.limits : null;
    const maxNodes = budgetLimits?.idbGraphMaxNodes || 16000000;

    if (!Array.isArray(nodes) || nodes.length > maxNodes) {
        throw Error('无效图目录');
    }

    const objects = new Array(nodes.length);
    /** @type {any[]} */
    const views = [
        DataView,
        Int8Array,
        Uint8Array,
        Uint8ClampedArray,
        Int16Array,
        Uint16Array,
        Int32Array,
        Uint32Array,
        Float32Array,
        Float64Array,
        BigInt64Array,
        BigUint64Array,
    ];
    if (typeof Float16Array === 'function') {
        views.push(Float16Array);
    }

    /**
     * @param {any} token
     * @returns {any}
     */
    function value(token) {
        if (!Array.isArray(token)) {
            if (token !== null && typeof token === 'object') {
                throw Error('无效标量');
            }
            return token;
        }
        const [kind, arg] = token;
        if (kind === 'ref' && Number.isInteger(arg) && Object.hasOwn(objects, arg)) {
            return objects[arg];
        }
        if (kind === 'undefined') {
            return undefined;
        }
        if (kind === 'bigint' && typeof arg === 'string' && /^-?[0-9]+$/.test(arg)) {
            return BigInt(arg);
        }
        if (kind === 'number' && ['NaN', 'Infinity', '-Infinity', '-0'].includes(arg)) {
            return Number(arg);
        }
        throw Error('结构副本引用或数值无效');
    }

    // Allocate containers before filling any field, including self references.
    nodes.forEach(([kind, arg, flags, last], i) => {
        switch (kind) {
            case 'object':
                objects[i] = {};
                break;
            case 'dictionary':
                objects[i] = Object.create(null);
                break;
            case 'array':
                if (!Number.isInteger(arg) || arg < 0 || arg > 0xffffffff) {
                    throw Error('无效长度');
                }
                objects[i] = new Array(arg);
                break;
            case 'map':
                objects[i] = new Map();
                break;
            case 'set':
                objects[i] = new Set();
                break;
            case 'date':
                objects[i] = new Date(value(arg));
                break;
            case 'regexp':
                if (typeof arg !== 'string' || typeof flags !== 'string' || !Number.isSafeInteger(last)) {
                    throw Error('正则节点无效');
                }
                objects[i] = new RegExp(arg, flags);
                objects[i].lastIndex = last;
                break;
            case 'bytes':
                if (!Array.isArray(arg) || arg.some(v => !Number.isInteger(v) || v < 0 || v > 255)) {
                    throw Error('字节节点无效');
                }
                objects[i] = Uint8Array.from(arg).buffer;
                break;
            case 'view':
                break;
            default:
                throw Error('结构副本节点无效');
        }
    });

    nodes.forEach(([kind, name, ref, offset, length], i) => {
        if (kind !== 'view') return;
        const View = views.find(Type => Type.name === name);
        const buffer = value(ref);
        if (
            !Number.isSafeInteger(offset) ||
            !Number.isSafeInteger(length) ||
            !View ||
            length % (View.BYTES_PER_ELEMENT || 1) ||
            !(buffer instanceof ArrayBuffer)
        ) {
            throw Error('结构副本无法还原二进制视图');
        }
        objects[i] = new View(buffer, offset, length / (View.BYTES_PER_ELEMENT || 1));
    });

    nodes.forEach(([kind, arg, entries], i) => {
        const target = objects[i];
        if (kind === 'map') {
            for (const [k, v] of arg) {
                target.set(value(k), value(v));
            }
        } else if (kind === 'set') {
            for (const v of arg) {
                target.add(value(v));
            }
        } else if (kind === 'object' || kind === 'dictionary' || kind === 'array') {
            for (const [k, v] of kind === 'array' ? entries : arg) {
                if (typeof k !== 'string' || ['constructor', 'prototype', '__proto__'].includes(k) || Object.hasOwn(target, k)) {
                    throw Error('结构副本字段重复或不安全');
                }
                Object.defineProperty(target, k, {
                    value: value(v),
                    writable: true,
                    enumerable: true,
                    configurable: true,
                });
            }
        }
    });

    return value(root);
}

/**
 * Gzip-compress or decompress an encoded graph buffer with an output byte limit.
 * @param {Uint8Array} bytes
 * @param {boolean} unpack
 * @param {number} limit
 * @returns {Promise<Uint8Array>}
 */

async function graphStream(bytes, unpack, limit) {
    const stream = unpack ? new DecompressionStream('gzip') : new CompressionStream('gzip');
    const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
    let n = 0;
    /** @type {Uint8Array[]} */
    const parts = [];
    for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        if ((n += value.length) > limit) {
            await reader.cancel();
            throw budgetError('maxEntryBytes', n, limit);
        }
        parts.push(value);
    }
    return new Uint8Array(await new Blob(parts).arrayBuffer());
}

