// @ts-check

/**
 * Pre-load protection snapshot & one-click undo guard.
 * @param {any} game
 * @param {any} store
 * @param {(stage: string, code: string, detail?: Record<string, any>) => void} log
 */
function createProtection(game, store, log, timeline=()=>null) {
    const implicitLibrary = typeof AB2_CONSTANTS !== 'undefined'
        ? AB2_CONSTANTS.LIBRARIES.IMPLICIT
        : 'implicit';

    let busy = false;
    /** @type {any} */
    let last = null;

    /**
     * Save a pre-restore protection record (when not on Start), ask confirmation, and invoke native restore.
     * @param {any} header
     * @param {((recordHeader: any) => boolean | Promise<boolean>) | null} confirmLoad
     * @param {boolean} [undo]
     * @param {AbortSignal} [signal]
     * @returns {Promise<boolean>}
     */
    async function load(header, confirmLoad, undo = false, signal) {
        if (busy) {
            throw Error('正在恢复存档');
        }
        busy = true;
        const token = game.token();
        const previous = last;
        let changed = false;
        const target = header.backupId;
        const started = performance.now();

        log('protection', 'start', { target, message: '检查进度并准备保护档' });
        try {
            const { body, header: h } = await store.read(header.backupId);
            signal?.throwIfAborted();
            if (!body || h.rev !== header.rev) {
                throw Error('选择已过期');
            }
            if (!game.start()) {
                const point=timeline()?.point();
                const snapshot = game.capture();
                const [protection] = await store.commit(
                    [
                        {
                            header: {
                                title: '恢复前 · ' + snapshot.details.data.title,
                                library: implicitLibrary,
                                protection: true,
                            },
                            body: snapshot,
                        },
                    ],
                    signal,
                );
                await timeline()?.bind(protection,point);
                log('protection', 'saved', {
                    target,
                    count: 1,
                    durationMs: performance.now() - started,
                    message: '恢复前保护档已写入并回读',
                });
                if (!undo) {
                    last = protection;
                }
            } else {
                if (!undo) {
                    last = null;
                }
                log('protection', 'skipped', {
                    target,
                    count: 0,
                    durationMs: performance.now() - started,
                    message: '标题页无活跃进度',
                });
            }
            signal?.throwIfAborted();
            if (!undo && confirmLoad && !(await confirmLoad(h))) {
                last = previous;
                log('load', 'cancel', { target, message: '玩家取消读取，未改变游戏' });
                return false;
            }
            signal?.throwIfAborted();
            if (game.token() !== token || (!game.start() && !game.allowed())) {
                throw Error('游戏已推进或当前禁止加载');
            }
            log('load', h.external ? 'external-confirmed' : 'local-confirmed', {
                target,
                source: h.external ? 'external' : 'local',
                message: undo
                    ? '读取本次恢复前保护档'
                    : h.external
                        ? '已信任外部档，交给游戏还原'
                        : '按本机确认设置进入原生读取',
            });
            changed = true;
            const loadStart = performance.now();
            log('native-load', 'start', {
                target,
                message: body.text ? 'Save.deserialize' : 'deltaDecode → ekuNnuf → onLoad',
            });
            game.restore(body);
            await timeline()?.resume(h);
            log('native-load', 'done', {
                target,
                count: 1,
                durationMs: performance.now() - loadStart,
                message: '原生加载完成',
            });
            if (undo) {
                last = null;
            }
            return true;
        } catch (e) {
            const err = /** @type {Error} */ (e);
            log(changed ? 'native-load' : 'protection', err.name, {
                target,
                durationMs: performance.now() - started,
                message: err.message,
                path: changed ? 'game.restore' : 'protection.load',
            });
            throw Error(
                changed
                    ? '游戏加载失败，进度可能已变化。可撤回或关闭提示。'
                    : '恢复前检查失败，游戏未改变。' + err.message,
            );
        } finally {
            busy = false;
        }
    }

    return {
        load,
        /** @param {AbortSignal} [signal] */
        undo: signal => load(last, null, true, signal),
        get last() {
            return last;
        },
    };
}
