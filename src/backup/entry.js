
function mountBackup(){
    if(window.AutoBackup2Backup || !window.SugarCube?.State || !document.querySelector('#ui-bar-body'))return;
    try{
        const api={game:createCurrent(window),store:createBackupStore(window),hooks:{}};
        const shell=api.shell=installAutoBackupShell(window,api,api.hooks);
        window.AutoBackup2Backup=api;
        installActions(api);
        if(window.AutoBackup2Rewind)shell.slots.rewindAbsent.textContent='回溯模块待 1.0.0 启用';
    }catch(e){window.abBootError=e.stack;console.error(e)}
}
if(window.jQuery)window.jQuery(document).one(':storyready.ab2',mountBackup);
window.addEventListener('load',mountBackup,{once:true});
mountBackup();

