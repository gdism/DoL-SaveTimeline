// @ts-check
const ab2TimelineStatus = typeof AB2_CONSTANTS !== 'undefined'
    ? AB2_CONSTANTS.BRAND.timelineStatus
    : '回溯模块待 1.0.0 启用';

window.AutoBackup2Rewind ??= Object.freeze({
    enabled: false,
    message: ab2TimelineStatus,
});
