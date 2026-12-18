checkAutoBackupInstallation(window, 'combined');
const backupHost = resolveGameHost();
const backupServices=createBackupServices(backupHost,'combined');
backupServices.publishHistoricalProvider();
window.AutoBackup2Backup = createBackupModule(createGameAdapter(backupHost),backupServices,backupHost,{cloneRewind:()=>window.AutoBackup2Rewind});
const rewindHost=resolveGameHost();
window.AutoBackup2Rewind = createRewindModule(createGameAdapter(rewindHost),rewindHost,{historicalBackups:Object.freeze({list:backupServices.listHistorical,read:backupServices.read,completeAttachment:backupServices.completeAttachment})});

window.AutoBackup2Rewind.enableAutomaticTimelineRecording();

window.AutoBackup2Rewind.enableAutomaticHistoricalExtraction();

window.AutoBackup2Rewind.installRestoreUI();

window.AutoBackup2Backup.enableAutomaticRuntimeLogging();
window.AutoBackup2Rewind.enableAutomaticRuntimeLogging();

window.AutoBackup2Backup.enableRuntimeConfigurationStartup();
window.AutoBackup2Rewind.enableRuntimeConfigurationStartup();
