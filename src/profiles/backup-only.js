if (Object.prototype.hasOwnProperty.call(window, 'AutoBackup2Backup')) {
    throw new Error('AutoBackup2Backup already exists');
}
window.AutoBackup2Backup = createBackupModule(createGameAdapter(resolveGameHost()));
