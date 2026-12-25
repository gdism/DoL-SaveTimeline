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
 * Open an existing IndexedDB database without upgrading/creating it.
 * @param {any} host
 * @param {string} name
 * @returns {Promise<IDBDatabase>}
 */
async function openExistingSlotDatabase(host, name) {
    return new Promise((resolve, reject) => {
        const q = host.indexedDB.open(name);
        q.onupgradeneeded = () => q.transaction.abort();
        q.onerror = () => reject(Error('无法打开已有存档库'));
        q.onsuccess = () => resolve(q.result);
    });
}

/**
 * Key discovery only. Do not read all saves just to populate the picker.
 * @param {any} host
 * @param {boolean} [both]
 * @param {string} [name]
 * @returns {Promise<any>}
 */
async function readBackupSlotKeys(host, both = false, name = host.idb?.dbName) {
    if (name !== host.idb?.dbName) {
        throw Error('游戏存档库已变化');
    }
    if (!host.indexedDB || !name) {
        return null;
    }
    const db = await openExistingSlotDatabase(host, name);
    try {
        return await new Promise((resolve, reject) => {
            const tx = db.transaction(both ? ['saves', 'details'] : ['saves'], 'readonly');
            const keys = tx.objectStore('saves').getAllKeys(undefined, 10001);
            const details = both ? tx.objectStore('details').getAllKeys(undefined, 10001) : null;
            tx.onabort = () => reject(Error('无法核对存档位置'));
            tx.oncomplete = () => {
                if (name !== host.idb?.dbName) {
                    return reject(Error('游戏存档库已变化'));
                }
                resolve(both ? [keys.result, details?.result] : keys.result);
            };
        });
    } finally {
        db.close();
    }
}

/**
 * @param {IDBDatabase} db
 * @param {any[]} ids
 * @returns {Promise<Array<[any, any]>>}
 */
function readSlotPairs(db, ids) {
    return new Promise((resolve, reject) => {
        const t = db.transaction(['saves', 'details'], 'readonly');
        const saves = t.objectStore('saves');
        const details = t.objectStore('details');
        const requests = ids.map(id => [saves.get(id), details.get(id)]);
        t.onabort = () => reject(Error('存档快照中断'));
        t.oncomplete = () => resolve(requests.map(pair => /** @type {[any, any]} */ (pair.map(q => q.result))));
    });
}

/**
 * Read a slot's saves and details records atomically in one readonly transaction.
 * @param {any} host
 * @param {any} id
 * @param {string} name
 * @returns {Promise<[any, any]>}
 */
async function readBackupSlotPair(host, id, name) {
    if (!name || host.idb?.dbName !== name) {
        throw Error('游戏存档库已变化');
    }
    const db = await openExistingSlotDatabase(host, name);
    try {
        const [pair] = await readSlotPairs(db, [id]);
        if (host.idb?.dbName !== name) {
            throw Error('游戏存档库已变化');
        }
        return pair;
    } finally {
        db.close();
    }
}
