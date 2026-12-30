const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),{spawn}=require('node:child_process');
const {connect,targets}=require('./lib/cdp.cjs');
const pause=require('node:timers/promises').setTimeout;
const [side,action,rev]=process.argv.slice(2),version=require('../package.json').version;
if(!['install','source','receive','resume','persist','layout','play','probe'].includes(action)||!['A','B','B2','C'].includes(side)||!/^rev\d+$/.test(rev))throw Error('args');
const root=(process.env.AB_TEST_ROOT || (()=>{throw Error('Set AB_TEST_ROOT')})());
const profile=path.join(root,side+'-'+rev),game=(process.env.AB_GAME_HTML || (()=>{throw Error('Set AB_GAME_HTML')})());
const kind=side!=='C'?'backup-only':'combined',name=(kind==='combined'?'SaveTimeline':'SaveTimeline-'+kind);
const pkg=path.resolve(__dirname,'../build',rev,name+'-'+version+'.mod.zip');
const url='http://127.0.0.1:4029/'+(()=>{const id=process.env.AB_ORIGIN_ID;if(!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))throw Error('Set AB_ORIGIN_ID');return id})()+'/game-source.html';
const edge='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
async function main(){
 if(action==='install'&&!fs.existsSync(profile)){
  fs.mkdirSync(profile);
  if(side==='A'){
   const source=(process.env.AB_INDEXEDDB || (()=>{throw Error('Set AB_INDEXEDDB')})());
   fs.cpSync(source,path.join(profile,'Default/IndexedDB'),{recursive:true,filter:p=>{if(fs.lstatSync(p).isSymbolicLink())throw Error('link');return true}});
  }
 }
 if(fs.realpathSync.native(profile)!==profile)throw Error('profile');
 // Keep the browser's free-space preflight on the same volume as the CDP download.
 const downloadPath=path.join(root,path.basename(profile)+'-downloads');
 const prefs=path.join(profile,'Default','Preferences');
 fs.mkdirSync(path.dirname(prefs),{recursive:true});
 fs.mkdirSync(downloadPath,{recursive:true});
 const data=fs.existsSync(prefs)?JSON.parse(fs.readFileSync(prefs,'utf8')):{};
 if(data.download?.default_directory!==downloadPath){
    if(fs.existsSync(prefs))fs.copyFileSync(prefs,path.join(profile,'Preferences.before-test'),fs.constants.COPYFILE_EXCL);
    data.download={...data.download,default_directory:downloadPath};
    data.savefile={...data.savefile,default_directory:downloadPath};
    fs.writeFileSync(prefs,JSON.stringify(data));
 }
 const server=http.createServer((q,r)=>{
 const file=q.headers.host==='127.0.0.1:4029'&&(q.url===new URL(url).pathname?game:q.headers['sec-fetch-site']==='same-origin'&&q.url==='/ab.zip'&&action==='install'?pkg:null);
 if(!file||!fs.existsSync(file)){r.writeHead(404);r.end();return}
 r.writeHead(200,{'Content-Type':file===game?'text/html; charset=utf-8':'application/zip','Cache-Control':'no-store'});
 fs.createReadStream(file).pipe(r)
 });
 await new Promise((ok,no)=>server.once('error',no).listen(4029,'127.0.0.1',ok));
 let client,child,spawnError;
 try{
  const started=Date.now()-50;child=spawn(edge,['--headless=new','--window-size=1500,1020','--no-first-run','--disable-extensions','--disable-background-networking',
   '--disable-component-update','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost',
   '--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],
   {windowsHide:true,stdio:'ignore'});
  child.once('error',()=>{spawnError=true;});
  const marker=path.join(profile,'DevToolsActivePort');
  let endpoint,target;
  for(let i=0;i<200&&!spawnError&&child.exitCode===null;i++){
   await pause(100);
   if(!fs.existsSync(marker)||fs.statSync(marker).mtimeMs<started)continue;
   const port=fs.readFileSync(marker,'utf8').split(/\r?\n/)[0];
   if(!/^\d+$/.test(port))continue;
   endpoint='http://127.0.0.1:'+port;
   const pages=(await targets(endpoint).catch(()=>[])).filter(p=>p.type==='page'&&p.url==='about:blank');
   if(pages.length===1){target=pages[0];break;}
  }
  if(!target)throw Error('target');
  client=await connect(endpoint,45000,(method,p)=>{
    if(action==='phase'&&method==='Runtime.consoleAPICalled'&&p.args?.[0]?.value==='ab-test-rejection')console.log('rejection observation',p.args.map(x=>x.value));if(action==='phase'&&method==='Runtime.exceptionThrown'){
      const d=p.exceptionDetails;
      console.log('exception',d.text,d.exception?.className,d.stackTrace?.callFrames?.slice(0,4).map(x=>x.functionName))
    }
    if(action==='phase'&&method==='Network.requestWillBeSent'&&/^https?:/.test(p.request.url)&&new URL(p.request.url).origin!==new URL(url).origin){
      console.log('external-request',new URL(p.request.url).hostname,p.type,p.initiator?.stack?.callFrames?.slice(0,4).map(x=>x.functionName))
    }
    if(method==='Browser.downloadWillBegin'||method==='Browser.downloadProgress'&&p.state!=='inProgress')console.log(method,p.suggestedFilename,p.state,p.receivedBytes);
    if(method==='Page.javascriptDialogOpening'){
     console.log(p.type,p.message.includes('iMod is not defined')?'iMod is not defined':p.message.slice(0,180))
     client.send('Page.handleJavaScriptDialog',{accept:['source','receive','resume','persist','layout','play'].includes(action)&&p.type==='confirm'&&/确认来源可信|确认加载|原版 .save|确认按顺序安装/.test(p.message)}).catch(()=>{})
    }
  },target.id);
  await client.send('Browser.setDownloadBehavior',{behavior:'allow',eventsEnabled:true,downloadPath:path.join(root,path.basename(profile)+'-downloads')});

  if(action==='phase'){await client.send('Network.enable');await client.send('Runtime.enable');await client.send('Page.addScriptToEvaluateOnNewDocument',{source:"window.addEventListener('unhandledrejection',e=>{const t=e.reason?.target;console.info('ab-test-rejection',e.reason?.constructor?.name,t?.tagName,t?.tagName==='LINK'&&t.href.endsWith('/style.css')?'style.css':'other')})"})}await client.send('Page.enable');await client.send('Page.navigate',{url});const ev=x=>client.evaluate(x);
  for(let i=0;i<90;i++){
    if(await ev('!!window.SugarCube?.State && !!window.modUtils && document.readyState==="complete"').catch(e=>{if(e.code)throw e;return false}))break;
    await pause(500)
  }
  console.log(await ev("({ready:document.readyState,sc:!!window.SugarCube,utils:!!window.modUtils,title:document.title,buttons:[...document.querySelectorAll('button')].slice(0,5).map(b=>b.textContent.slice(0,30))})"))
  await pause(1200)
  const probe=await ev("({mods:modUtils.getModListNameNoAlias(),stored:await_placeholder,launch:document.querySelectorAll('#ab2-shell-launch').length,api:!!window.AutoBackup2Backup,err:window.abBootError,db:window.idb?.dbName,slots:window.idb?.saveDetails?.map(x=>x.slot),passage:SugarCube.State.passage})".replace('await_placeholder','null'))
  probe.stored=await ev('modUtils.getModLoadController().listModIndexDB()')
    if(side==='A')probe.slots=await ev('new Promise((ok,no)=>{const r=indexedDB.open(idb.dbName);r.onupgradeneeded=()=>r.transaction.abort();r.onerror=no;r.onsuccess=()=>{const q=r.result.transaction("saves").objectStore("saves").getAllKeys();q.onsuccess=()=>ok(q.result);r.result.close()}})')
  console.log({...probe,stored:probe.stored.slice(26),mods:probe.mods.slice(-4)},await ev('[typeof window.DoLSave,typeof window.LZString,typeof JSON._real_parse,typeof window.TimeHandle,typeof window.SugarCube.Save.deserialize]'))
  if(action==='install'){
    if(side!=='A'&&probe.stored.length)throw Error('not clean');
    console.log(await ev("(async()=>{const c=modUtils.getModLoadController(),b=new Uint8Array(await(await fetch('/ab.zip')).arrayBuffer()),j=await c.checkModZipFileIndexDB(b);if(j.name!=="+JSON.stringify(name)+"||j.version!=="+JSON.stringify(version)+")throw Error('identity');const list=await c.listModIndexDB();if(list.includes('LongerCombat')){if(list[25]!=='LongerCombat')throw Error('order');await c.removeModIndexDB('LongerCombat')}if(list.includes('AutoBackup2-backup-only'))await c.removeModIndexDB('AutoBackup2-backup-only');if(list.includes(j.name))await c.removeModIndexDB(j.name);await c.addModIndexDB(j.name,b);return (await c.listModIndexDB()).slice(26)})()"))
  }else if(action!=='probe')await require('../tests/revision-device.cjs')({action,side,client,ev,pause,root,probe,profile,version})
 }finally{
  if(client){await client.send('Browser.close').catch(()=>{});client.close()}
  server.close()
  for(let i=0;i<100&&child?.exitCode===null;i++)await pause(100)
  if(child?.exitCode===null)child.kill()
 }
}
main().catch(e=>{console.error(e);process.exitCode=1})











