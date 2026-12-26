function mountTimeline() {
    if (!document.querySelector("#ui-bar-body") || !window.SugarCube?.State || !window.idb || !window.jQuery) return;
    window.AutoBackup2Rewind ??= timelineController(window);
    if (window.AutoBackup2Backup) window.AutoBackup2Backup.timeline=window.AutoBackup2Rewind;
    if (document.body && !window.AutoBackup2Rewind.refresh) installTimelineUI(window,window.AutoBackup2Rewind);
}
window.jQuery?.(document).one(':storyready.ab2tl',mountTimeline);
window.addEventListener('load',mountTimeline,{once:true});
mountTimeline();
