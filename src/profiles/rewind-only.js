if (Object.prototype.hasOwnProperty.call(window, 'AutoBackup2Rewind')) {
    throw new Error('AutoBackup2Rewind already exists');
}
window.AutoBackup2Rewind = createRewindModule(createGameAdapter(resolveGameHost()));
