if (Object.prototype.hasOwnProperty.call(window, 'AutoBackup2Backup')) {
    throw new Error('AutoBackup2Backup already exists');
}
const backupHost = resolveGameHost();
const backupServices=createBackupServices(backupHost,'backup-only');
backupServices.publishHistoricalProvider();
window.AutoBackup2Backup = createBackupModule(createGameAdapter(backupHost),backupServices,backupHost,{cloneRewind:()=>window.AutoBackup2Rewind});

window.AutoBackup2Backup.enableAutomaticRuntimeLogging();

window.AutoBackup2Backup.enableRuntimeConfigurationStartup();
