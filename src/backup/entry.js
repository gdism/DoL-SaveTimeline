function mountBackup(){
    if(window.AutoBackup2Backup || !window.SugarCube?.State || !document.querySelector('#ui-bar-body'))return;
    try {
        const api={};
        api.shell=installAutoBackupShell(window,api,{});
        window.AutoBackup2Backup=api;
    }catch(e){window.abBootError=e.stack;console.error(e)}
}
if(window.jQuery)window.jQuery(document).one(':storyready.ab2',mountBackup);
window.addEventListener('load',mountBackup,{once:true});
mountBackup();
