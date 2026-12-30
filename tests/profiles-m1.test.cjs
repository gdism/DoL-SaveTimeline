const test=require('node:test'), assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const version=require('../package.json').version;
for(const p of ['backup-only','combined','rewind-only'])test(p,()=>{
 const dir='build/'+(process.env.AB_BUILD||version)+'/'+p+'/';
 const j=JSON.parse(fs.readFileSync(dir+'boot.json'));
 assert.equal(j.version,version);
 const brand=p==='combined'?'SaveTimeline':'SaveTimeline-'+p;
 assert.equal(j.name,brand);
 assert.equal(j.nickName,brand);
 assert.ok(fs.existsSync(dir+'../'+brand+'-'+version+'.mod.zip'));
 const code=fs.readFileSync(dir+j.scriptFileList_preload[0],'utf8');
 assert.equal(code.includes('installAutoBackupShell'),p!=='rewind-only');
 assert.equal(code.includes('window.AutoBackup2Rewind ??='),p!=='backup-only');
 assert.doesNotMatch(code,/NATIVE_LOAD_RESTRICTED|RECOVERY_PENDING|ab2-native-session-v1|repairOrders|ab2-typed-moment/);
 new vm.Script('(async()=>{return '+code+'\n})()')
})
