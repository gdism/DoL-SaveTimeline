// @ts-check

/**
 * Adapter around DoL / SugarCube current session capture, native slot reads,
 * confirmed native restore, and on-demand .save export.
 * Never mutates native save slots.
 * @param {any} host
 */
function createCurrent(host) {
    const { State, Story, Config, Save, Engine } = host.SugarCube;
    const idb = host.idb;

    /** @returns {boolean} */
    function allowed() {
        return (
            State.passage !== 'Start' &&
            !!State.length &&
            !State.variables?.ironmanmode &&
            (!Config.saves.isAllowed || Config.saves.isAllowed())
        );
    }

    /**
     * Capture the current session using native history frames only (never active live memory).
     */
    function capture() {
        if (!allowed()) {
            throw Error('当前页面无法保存，请翻页后重试');
        }
        const data = State.marshalForSave(State.history.length);
        const vars = data.history[data.index].variables;
        const details = {
            id: Story.domId,
            idx: State.qc,
            title: State.passage,
            date: Date.now(),
            metadata: { saveId: vars.saveId, saveName: vars.saveName },
        };
        const prior = idb.baddies.splice(0);
        try {
            for (const frame of data.history) {
                idb.funNuke(frame.variables, '', false);
                if (idb.baddies.length) {
                    frame.baddies = idb.baddies.splice(0);
                }
            }
        } finally {
            idb.baddies.splice(0, idb.baddies.length, ...prior);
        }
        data.delta = State.deltaEncode(data.history);
        delete data.history;
        return {
            saves: { slot: -1, data },
            details: { slot: -1, data: details },
        };
    }

    /** @param {any} key */
    async function slot(key) {
        const [saves, details] = await readBackupSlotPair(host, key, idb.dbName);
        if (!saves || !details) {
            throw Error('槽位已变化，请刷新');
        }
        return { saves, details };
    }

    /** @param {Map<any, any>} dates */
    async function unchanged(dates) {
        if (!dates.size) return;
        const db = await openExistingSlotDatabase(host, idb.dbName);
        try {
            await new Promise((ok, no) => {
                const tx = db.transaction('details', 'readonly');
                tx.oncomplete = ok;
                tx.onabort = () => no(Error('原生槽位已变化，请刷新后重试'));
                for (const [key, date] of dates) {
                    const q = tx.objectStore('details').get(key);
                    q.onsuccess = () => {
                        if (q.result?.data?.date !== date) {
                            tx.abort();
                        }
                    };
                }
            });
        } finally {
            db.close();
        }
    }

    /**
     * Restore a confirmed record through the native game restore chain.
     * @param {any} record
     */
    function restore(record) {
        if (record.text !== undefined) {
            const r = Save.deserialize(record.text.trim());
            if (r === null || r === false) {
                throw Error('游戏未接受此存档');
            }
            return;
        }
        const state = record.saves.data;
        const details = record.details.data;
        if (state.delta) {
            state.history = State.deltaDecode(state.delta);
            delete state.delta;
        }
        for (const f of state.history) {
            if (f.baddies) {
                idb.ekuNnuf(f.variables, f.baddies);
                delete f.baddies;
            }
        }
        state.idx = details.idx;
        const full = { ...details, state };
        Save.onLoad.handlers.forEach((/** @type {Function} */ fn) => fn(full));
        State.unmarshalForSave(state);
        Engine.show();
    }

    /**
     * Convert an internal IDB record on-demand into vanilla .save text without invoking ekuNnuf.
     * @param {any} record
     * @returns {string}
     */
    function exportSave(record) {
        if (record.text !== undefined) {
            return record.text;
        }
        const state = record.saves.data;
        if (state.delta) {
            state.history = State.deltaDecode(state.delta);
            delete state.delta;
        }
        /** @type {Record<string, any>} */
        const save = { ...record.details.data, id: Config.saves.id, state };
        if (Config.saves.version) {
            save.version = Config.saves.version;
        }
        // Keep native restoration paths as inert markers. Never run ekuNnuf during export.
        for (const f of state.history) {
            for (const path of f.baddies || []) {
                const parts = path.slice(2, -2).split("']['");
                let ref = f.variables;
                for (const key of parts.slice(0, -1)) {
                    if (!Object.hasOwn(ref, key)) {
                        throw Error('原版转换无法定位还原字段');
                    }
                    ref = ref[key];
                }
                const key = parts.at(-1);
                if (!Object.hasOwn(ref, key)) {
                    throw Error('还原字段缺失');
                }
                ref[key] = passiveJSON(ref[key]);
            }
            delete f.baddies;
        }
        host.DoLSave.compressIfNeeded(save);
        state.delta = State.deltaEncode(state.history);
        delete state.history;
        /** @param {any} x */
        const compress = x => host.LZString.compressToBase64(JSON.stringify(x));
        const text = compress(save);
        return text + compress({ [Story.domId]: text.length });
    }

    return {
        capture,
        allowed,
        slot,
        unchanged,
        restore,
        exportSave,
        keys: () => readBackupSlotKeys(host),
        token: () => [State.turns, State.passage, State.index].join('/'),
        start: () => State.passage === 'Start',
    };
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
