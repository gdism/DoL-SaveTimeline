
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
