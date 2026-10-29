if (Object.prototype.hasOwnProperty.call(window, 'AutoBackup2Backup') ||
        Object.prototype.hasOwnProperty.call(window, 'AutoBackup2Rewind')) {
    throw new Error('AutoBackup2 module already exists');
}
const backupHost = resolveGameHost();
window.AutoBackup2Backup = createBackupModule(createGameAdapter(backupHost),createBackupServices(backupHost,'combined'));
window.AutoBackup2Rewind = createRewindModule(createGameAdapter(resolveGameHost()));
