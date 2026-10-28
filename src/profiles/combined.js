if (Object.prototype.hasOwnProperty.call(window, 'AutoBackup2Backup') ||
        Object.prototype.hasOwnProperty.call(window, 'AutoBackup2Rewind')) {
    throw new Error('AutoBackup2 module already exists');
}
window.AutoBackup2Backup = createBackupModule(createGameAdapter(resolveGameHost()));
window.AutoBackup2Rewind = createRewindModule(createGameAdapter(resolveGameHost()));
