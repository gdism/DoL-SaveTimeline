if (Object.prototype.hasOwnProperty.call(window, 'AutoBackup2Backup')) {
    throw new Error('AutoBackup2Backup already exists');
}
const backupHost = resolveGameHost();
window.AutoBackup2Backup = createBackupModule(createGameAdapter(backupHost),createBackupServices(backupHost,'backup-only'),backupHost);
