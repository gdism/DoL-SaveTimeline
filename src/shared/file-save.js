// The Cordova plugin has a single pending blob. Serialize saves across all export views.
let ab2Saving = false;

function ab2FileType(name) {
    if (/\.zip$/i.test(name)) return 'application/zip';
    if (/\.gz$/i.test(name)) return 'application/gzip';
    if (/\.jsonl$/i.test(name)) return 'application/x-ndjson';
    return 'application/octet-stream';
}

async function ab2SaveFile(host, blob, name, notify) {
    if (ab2Saving) return notify('另一个文件正在保存，请稍后重试');
    ab2Saving = true;
    try {
        const dialog = host.cordova?.plugins?.saveDialog;
        if (typeof dialog?.saveFile === 'function') {
            notify('请在系统窗口选择保存位置，写入完成前请勿退出 · ' + name);
            const result = await dialog.saveFile(blob, name);
            if (result === false) throw Error('write failed');
            notify('已保存到你选择的位置 · ' + name + '。可在系统文件管理器的“最近”中查找。');
            return 'saved';
        }
        if (typeof host.showSaveFilePicker === 'function' && /Android/i.test(host.navigator?.userAgent)) {
            const file = await host.showSaveFilePicker({suggestedName:name});
            const stream = await file.createWritable();
            try {
                await stream.write(blob);
                await stream.close();
            } catch (error) {
                try { await stream.abort(); } catch {}
                throw error;
            }
            notify('已保存到你选择的位置 · ' + file.name);
            return 'saved';
        }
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
        const cancelled = error?.name === 'AbortError' || /cancel|取消/i.test(String(error?.message || error));
        notify((cancelled ? '已取消保存，可重试 · ' : '保存失败，请检查剩余空间和目录权限后重试 · ') + name);
        return cancelled ? 'cancelled' : 'error';
    } finally {
        ab2Saving = false;
    }
}
