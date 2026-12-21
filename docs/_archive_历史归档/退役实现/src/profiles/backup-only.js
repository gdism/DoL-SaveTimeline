checkAutoBackupInstallation(window, 'backup-only');
const backupHost = resolveGameHost();
const backupServices=createBackupServices(backupHost,'backup-only');
backupServices.publishHistoricalProvider();
window.AutoBackup2Backup = createBackupModule(createGameAdapter(backupHost),backupServices,backupHost,{cloneRewind:()=>window.AutoBackup2Rewind});

window.AutoBackup2Backup.enableAutomaticRuntimeLogging();

window.AutoBackup2Backup.enableRuntimeConfigurationStartup();
