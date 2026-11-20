if (Object.prototype.hasOwnProperty.call(window, 'AutoBackup2Rewind')) {
    throw new Error('AutoBackup2Rewind already exists');
}
const rewindHost=resolveGameHost();
window.AutoBackup2Rewind = createRewindModule(createGameAdapter(rewindHost),rewindHost,{historicalBackups:createHistoricalBackupBridge(rewindHost).client});

window.AutoBackup2Rewind.enableAutomaticTimelineRecording();

window.AutoBackup2Rewind.enableAutomaticHistoricalExtraction();

window.AutoBackup2Rewind.installRestoreUI();

window.AutoBackup2Rewind.enableAutomaticRuntimeLogging();

window.AutoBackup2Rewind.enableRuntimeConfigurationStartup();
