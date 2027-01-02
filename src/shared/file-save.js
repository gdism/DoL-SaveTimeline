// The Cordova plugin has a single pending blob. Serialize saves across all export views.
let ab2Saving = false;

function ab2FileType(name) {
    if (/\.zip$/i.test(name)) return 'application/zip';
    if (/\.gz$/i.test(name)) return 'application/gzip';
    if (/\.jsonl$/i.test(name)) return 'application/x-ndjson';
    return 'application/octet-stream';
}

const AB2_CHUNK = 1048576;
let ab2Interrupted = false;
if (typeof document !== 'undefined') document.addEventListener?.('resume', e => {
    // The original plugin owns pendingResult recovery. Never replay it here.
    if (e.pendingResult?.pluginServiceName === 'SaveDialog') ab2Interrupted = true;
}, true);

function ab2Bridge(c, dialog) {
    try {
        if (c.platformId !== 'android' ||
            c.require('cordova/plugin_list').metadata['cordova-plugin-save-dialog'] !== '2.0.1' ||
            c.require('cordova-plugin-save-dialog.SaveDialog') !== dialog) return;
        const keeper = c.require('cordova-plugin-save-dialog.BlobKeeper');
        const exec = c.require('cordova/exec');
        if ([exec,keeper.keep,keeper.get,keeper.clear,Blob.prototype.arrayBuffer].every(x=>typeof x==='function'))
            return {keeper, call:(action,...args)=>new Promise((ok,no)=>exec(ok,no,'SaveDialog',action,args))};
    } catch {}
}

async function ab2Transfer({ keeper, call }, blob, name, progress) {
    const totalChunks = Math.ceil(blob.size / AB2_CHUNK);
    let dirty = false, done = 0, chunk = 0, failedChunk = 0;
    try {
        progress({ stage: 'staging', channel: 'android-bridge', confirmed: 0, total: blob.size, chunks: totalChunks });
        try {
            await keeper.keep(blob);
            if ((await keeper.get())?.size !== blob.size) throw Error('staging');
        } catch {
            try { await keeper.clear(); } catch {}
            progress({ stage: 'staging-skipped', channel: 'android-bridge', confirmed: 0, total: blob.size, chunks: totalChunks });
        }
        progress({ stage: 'picker', channel: 'android-bridge', confirmed: 0, total: blob.size, chunks: totalChunks });
        const uri = await call('locateFile', blob.type || 'application/octet-stream', name);
        if (!uri) throw Error('The dialog has been cancelled');
        while (done < blob.size) {
            const part = await blob.slice(done, done + AB2_CHUNK).arrayBuffer();
            if (ab2Interrupted || part.byteLength !== Math.min(AB2_CHUNK, blob.size - done)) throw Error('interrupted');
            dirty = true;
            failedChunk = chunk + 1;
            if (await call('addChunk', part) === false || ab2Interrupted) {
                throw Object.assign(Error('transfer'), { failedChunk, confirmed: done, chunks: totalChunks });
            }
            done += part.byteLength;
            chunk++;
            failedChunk = 0;
            progress({ stage: 'transfer', channel: 'android-bridge', confirmed: done, total: blob.size, chunks: totalChunks, chunk });
        }
        progress({ stage: 'writing', channel: 'android-bridge', confirmed: done, total: blob.size, chunks: totalChunks });
        const result = await call('saveFile', uri);
        if (result === false || ab2Interrupted) {
            throw Object.assign(Error('write'), { confirmed: done, chunks: totalChunks });
        }
        dirty = false;
        return result;
    } finally {
        if (dirty) {
            ab2Interrupted = true;
            progress({ stage: 'interrupted', channel: 'android-bridge', confirmed: done, total: blob.size, chunks: totalChunks, failedChunk: failedChunk || undefined });
        }
        try { await keeper.clear(); } catch {}
    }
}

async function ab2SaveFile(host, blob, name, notify, progress = () => {}) {
    if (!blob || !blob.size) { notify('文件为空，已阻止保存'); return 'error'; }
    if (ab2Saving) { notify('另一个文件正在保存，请稍后重试'); return 'busy'; }
    ab2Saving = true;
    try {
        const dialog = host.cordova?.plugins?.saveDialog;
        if (typeof dialog?.saveFile === 'function') {
            notify('请在系统窗口选择保存位置，写入完成前请勿退出 · ' + name);
            if (ab2Interrupted) throw Error('interrupted');
            const bridge = ab2Bridge(host.cordova, dialog);
            if (!bridge) progress({ stage: 'plugin', channel: 'cordova-plugin', confirmed: 0, total: blob.size });
            const result = bridge ? await ab2Transfer(bridge, blob, name, progress) : await dialog.saveFile(blob, name);
            if (ab2Interrupted) throw Error('interrupted');
            if (result === false) throw Error('write failed');
            progress({ stage: 'done', channel: bridge ? 'android-bridge' : 'cordova-plugin', confirmed: bridge ? blob.size : undefined, total: blob.size });
            notify('系统已返回保存成功，文件尚未校验 · ' + name + '。可在系统文件管理器的“最近”中查找。');
            return 'saved';
        }
        if (typeof host.showSaveFilePicker === 'function' && /Android/i.test(host.navigator?.userAgent)) {
            progress({ stage: 'picker', channel: 'file-picker', total: blob.size });
            const file = await host.showSaveFilePicker({ suggestedName: name });
            const stream = await file.createWritable();
            try {
                progress({ stage: 'writing', channel: 'file-picker', total: blob.size });
                await stream.write(blob);
                await stream.close();
            } catch (error) {
                try { await stream.abort(); } catch {}
                throw error;
            }
            progress({ stage: 'done', channel: 'file-picker', total: blob.size });
            notify('系统已返回保存成功，文件尚未校验 · ' + file.name);
            return 'saved';
        }
        progress({ stage: 'browser', channel: 'browser-link', total: blob.size });
        const a = host.document.createElement('a');
        const url = host.URL.createObjectURL(blob);
        try {
            a.download = name;
            a.href = url;
            host.document.body.appendChild(a);
            a.click();
        } finally {
            a.remove();
            host.setTimeout(() => host.URL.revokeObjectURL(url), 60000);
        }
        notify('已请求下载 · ' + name + '。请在浏览器下载记录或“文件 → 下载”中查找。无法确认是否写入。'
            + (/Android/i.test(host.navigator?.userAgent) ? '若没有记录，当前应用可能不支持下载，请尝试系统分享或浏览器。' : ''));
        return 'sent';
    } catch (error) {
        if (ab2Interrupted) { notify('安卓保存状态未知，请先检查文件。为避免重复写入，请等待系统结束并重启应用后再试'); return 'unknown'; }
        const cancelled = error?.name === 'AbortError' || /cancel|取消/i.test(String(error?.message || error));
        notify((cancelled ? '已取消保存，可重试 · ' : '保存失败，请检查剩余空间和目录权限后重试 · ') + name);
        return cancelled ? 'cancelled' : 'error';
    } finally {
        ab2Saving = false;
    }
}

async function ab2VerifySavedFile(file, expected, onProgress) {
    if (!file) return { status: 'cancelled', message: '已取消文件校验' };
    if (file.size === 0) return { status: 'empty', actualSize: 0, expectedSize: expected.size, message: '文件为空（0 字节），请保留原存档并重新导出' };
    if (file.size !== expected.size) {
        return {
            status: 'size-mismatch',
            actualSize: file.size,
            expectedSize: expected.size,
            message: '文件大小不符：预期 ' + ab2FormatBytes(expected.size) + '（' + expected.size + ' B），实测 ' + ab2FormatBytes(file.size) + '（' + file.size + ' B），请确认是否选错文件或导出未完成',
        };
    }
    if (!expected.sha256) {
        return {
            status: 'size-only',
            actualSize: file.size,
            expectedSize: expected.size,
            message: '仅大小一致（' + ab2FormatBytes(file.size) + '），缺少预期摘要，未能校验内容完整性',
        };
    }
    try {
        const actual = await ab2HashBlob(file, { onProgress });
        if (actual === expected.sha256) {
            return {
                status: 'verified',
                actualSize: file.size,
                expectedSize: expected.size,
                sha256: actual,
                message: '已验证，文件与导出内容一致（' + ab2FormatBytes(file.size) + '，SHA-256 匹配）',
            };
        }
        return {
            status: 'hash-mismatch',
            actualSize: file.size,
            expectedSize: expected.size,
            sha256: actual,
            message: '摘要不符，文件与导出内容不一致，请保留原存档并重新导出',
        };
    } catch {
        return { status: 'read-error', actualSize: file.size, expectedSize: expected.size, message: '读取文件失败，无法完成校验' };
    }
}
