// Warn about v1 without touching its data. A duplicate v2 entry must stop
// before either participant starts, including the other half of a combined mod.
function checkAutoBackupInstallation(host, profile) {
    const own = key => Object.prototype.hasOwnProperty.call(host, key);
    const duplicates = [];
    if (profile !== 'rewind-only' && own('AutoBackup2Backup')) duplicates.push('备份');
    if (profile !== 'backup-only' && own('AutoBackup2Rewind')) duplicates.push('回溯');
    const name = 'AutoBackup2-' + profile;
    function show(id, message) {
        try {
            const doc = host.document;
            if (!doc) return;
            const render = () => {
                if (!doc.body || doc.getElementById(id)) return;
                const box = doc.createElement('div');
                box.id = id;
                box.setAttribute('role', 'alert');
                let notices = doc.getElementById('ab2-install-notices');
                if (!notices) {
                    notices = doc.createElement('div');
                    notices.id = 'ab2-install-notices';
                    notices.style.cssText = 'position:fixed;top:1em;left:5%;width:90%;max-height:75vh;overflow:auto;z-index:2147483647';
                    doc.body.appendChild(notices);
                }
                box.style.cssText = 'padding:1em;background:#322514;color:#fff;border:1px solid #e9b55a';
                box.textContent = message + ' ';
                const close = doc.createElement('button');
                close.type = 'button';
                close.textContent = '关闭提示';
                close.addEventListener('click', () => box.remove());
                box.appendChild(close);
                notices.appendChild(box);
            };
            if (doc.body) render();
            else doc.addEventListener('DOMContentLoaded', render, { once: true });
        } catch (_) { /* A broken UI must not disable the duplicate guard. */ }
    }
    if (duplicates.length) {
        const message = name + ' 未启动。' + duplicates.join('、') +
            '模块已加载。请只保留组合包，或分别启用一个备份包和一个回溯包，然后重新加载游戏。';
        show('ab2-conflict-' + profile, message);
        throw new Error(message);
    }
    function checkLegacy() {
        let legacy = own('DolAutoBackup');
        try { legacy ||= host.modUtils?.getModListNameNoAlias?.()?.includes('DolAutoBackup') === true; } catch (_) {}
        if (legacy) show('ab2-legacy-conflict',
            '检测到旧版 DolAutoBackup 与 AutoBackup 2.x 同时加载，可能重复备份。请检查模组列表。旧版数据未被迁移或删除。');
    }
    checkLegacy();
    try {
        if (host.document?.readyState === 'loading')
            host.document.addEventListener('DOMContentLoaded', checkLegacy, { once: true });
    } catch (_) { /* No deferred check on hosts without document events. */ }
}
