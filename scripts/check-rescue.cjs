'use strict';
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {createHash,randomUUID}=require('node:crypto'),{spawn}=require('node:child_process');
const pause=require('node:timers/promises').setTimeout;
const {connect,targets}=require('./lib/cdp.cjs');
const {run,resumeProbe,names,optionalNames}=require('../tests/rescue-loader.cjs');
const root=(process.env.AB_TEST_ROOT || (()=>{throw Error('Set AB_TEST_ROOT')})());
const mods=(process.env.AB_MODS || (()=>{throw Error('Set AB_MODS')})()),game=(process.env.AB_GAME_HTML || (()=>{throw Error('Set AB_GAME_HTML')})());
const edge='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
function check(value,code){if(!value)throw Error(code);}
function direct(p){check(fs.realpathSync.native(p).toLowerCase()===path.resolve(p).toLowerCase(),'redirect');}
function hash(p){direct(p);return createHash('sha256').update(fs.readFileSync(p)).digest('hex');}
async function main(cold=false){
 const id=process.argv[2];
 const resume=['--probe','--packs','--optional','--verify-packs'].includes(process.argv[3])&&id==='rescue-001'&&process.argv.length===4;
 const mode=cold?'cold':resume?process.argv[3].slice(2):'install';
 check(resume||process.argv.length===3&&/^rescue-\d{3}$/.test(id),'usage');
 const source=hash(game);
 check(source==='226df1c224b6c114f12107ad8c8ad3847716806f6c3eb697d343a37d79202ed5','source');
 direct(mods);direct(path.dirname(root));check(fs.existsSync(edge),'edge');
 const files=fs.readdirSync(mods).filter(x=>/^\d{2}_/.test(x)).sort();
 check(files.length===27&&files.every((x,i)=>Number(x.slice(0,2))===i+1&&(i>=22&&i<=24?x.endsWith('.modpack'):x.endsWith('.zip'))),'inventory');
 if(!resume&&!fs.existsSync(root))fs.mkdirSync(root);
 direct(root);
 const out=path.join(root,id),profile=path.join(out,'edge-profile');
 const events=path.join(out,'events.jsonl'),marker=path.join(profile,'DevToolsActivePort');
 const report={source,profile,installed:[],phase:'bind',mode};
 if(resume){
  for(const p of [out,profile,events,marker])direct(p);
  const prior=JSON.parse(fs.readFileSync(events,'utf8').trimEnd().split('\n').at(-1));
  const count=prior.installed.length;
  const stop={22:'stopped-before-23',25:'stopped-before-26',27:'stopped-after-27'}[count];
  check(stop&&prior.closed===true&&prior.profile===profile&&prior.source===source&&
    prior.host==='127.0.0.1:4029'&&prior.url==='http://127.0.0.1:4029/'+(()=>{const id=process.env.AB_ORIGIN_ID;if(!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))throw Error('Set AB_ORIGIN_ID');return id})()+'/game-source.html','prior');
  if(mode==='verify-packs'){
   const p=prior.probe;
   check(hash(events)==='9eab3f2299e7c356a5625841dc470e3813fae6ef34affe7f540a0be350810087'&&
    count===25&&prior.mode==='cold'&&prior.phase==='probe'&&prior.error==='post-order'&&
    p.storedOrder===true&&p.hidden===0&&p.autoBackup===false&&p.runtimeOrder.length===25&&
    p.runtimeOrder.every((number,i)=>number===i+1)&&p.packFormats.length===3&&p.packFormats.every(x=>x===false),'recheck');
  }else check(!prior.error&&prior.phase===(cold?'await-cold':stop),'prior');
  if(cold)check(prior.mode===process.argv[3].slice(2)&&count===(prior.mode==='packs'?25:27),'cold');
  if(mode==='packs')check(count===22&&prior.probe?.dispatch?.frameworkParser===true,'packs');
  if(mode==='optional')check(count===25&&['cold','probe','verify-packs'].includes(prior.mode)&&prior.probe?.packFormats?.length===3&&prior.probe.packFormats.every(Boolean),'optional');
  check(prior.installed.every((x,i)=>x.number===i+1&&x.file===files[i]&&x.digest===hash(path.join(mods,x.file))&&
   (i<22?x.name===names[i]:i<25?x.format==='JeremieModLoader'&&!!x.name:x.name===optionalNames[i-25])),'inventory');
  report.installed=prior.installed;
  report.previousPid=prior.pid;
  const oldPort=fs.readFileSync(marker,'utf8').split(/\r?\n/)[0];
  check(/^\d+$/.test(oldPort),'marker');
  const gone=await new Promise(resolve=>{
   const socket=require('node:net').createConnection(Number(oldPort),'127.0.0.1');
   function done(ok){socket.destroy();resolve(ok);}
   socket.once('error',e=>done(e.code==='ECONNREFUSED')).once('connect',()=>done(false)).setTimeout(1500,()=>done(false));
  });
  check(gone,'active');
 }else{fs.mkdirSync(out);fs.mkdirSync(profile);}
 const save=()=>fs.appendFileSync(events,JSON.stringify({...report,time:new Date().toISOString()})+'\n');
 let exposed,child,client,spawnError;
 const page='/'+(resume?''+(()=>{const id=process.env.AB_ORIGIN_ID;if(!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))throw Error('Set AB_ORIGIN_ID');return id})()+'':randomUUID())+'/game-source.html';
 const server=http.createServer((req,res)=>{
  let file;
  if(req.method==='GET'&&req.headers.host===report.host){
   if(req.url===page)file=game;
   else if(exposed&&req.url===exposed.url&&req.headers['sec-fetch-site']==='same-origin'){
    file=exposed.path;exposed=null;
   }
  }
  if(!file){res.writeHead(404);res.end();return;}
  res.writeHead(200,{'Content-Type':file===game?'text/html; charset=utf-8':file.endsWith('.modpack')?'application/octet-stream':'application/zip','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  fs.createReadStream(file).on('error',()=>res.destroy()).pipe(res);
 });
 function expose(number){
  check(!exposed&&number===report.installed.length+1&&
   (mode==='install'&&number<=22||mode==='packs'&&number>=23&&number<=25||mode==='optional'&&number>=26&&number<=27),'sequence');
  const file=files[number-1],p=path.join(mods,file),url='/'+randomUUID()+'/'+number+path.extname(file);
  exposed={url,path:p};
  return {file,url,digest:hash(p)};
 }
 try{
  await new Promise((ok,no)=>server.once('error',no).listen(resume?4029:0,'127.0.0.1',ok));
  if(resume)fs.renameSync(marker,path.join(out,'DevToolsActivePort-'+randomUUID()+'.txt'));
  report.host='127.0.0.1:'+server.address().port;
  const url=report.url='http://'+report.host+page;
  report.phase='launch';save();
  child=spawn(edge,['--headless=new','--no-first-run','--disable-extensions','--disable-background-networking',
   '--disable-component-update','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost',
   '--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+profile,url],
   {windowsHide:true,stdio:'ignore'});
  child.once('error',()=>{spawnError=true;});
  report.pid=child.pid;save();
  let endpoint,target;
  for(let i=0;i<200&&!spawnError&&child.exitCode===null;i++){
   await pause(100);
   if(!fs.existsSync(marker))continue;
   const port=fs.readFileSync(marker,'utf8').split(/\r?\n/)[0];
   if(!/^\d+$/.test(port))continue;
   endpoint='http://127.0.0.1:'+port;
   const pages=(await targets(endpoint)).filter(p=>p.type==='page'&&p.url===url);
   if(pages.length===1){target=pages[0];break;}
  }
  check(target,'target');
  client=await connect(endpoint,180000,()=>{},target.id);
  await client.send('Browser.setDownloadBehavior',{behavior:'deny'});
  await client.send('Page.enable');
  if(resume)await resumeProbe(client,report,save,expose);
  else await run(client,expose,report,save);
 }catch(error){
  const reason=String(error.message);
  report.error=/^(startup|sequence|target|baseline|post-order|package-(prefix|file|digest|identity|changed|order|dispatch|magic|parse))$/.test(reason)?reason:
   error.code==='ETIMEDOUT'?'timeout':'runtime';
  process.exitCode=1;
 }finally{
  if(client){try{await client.send('Browser.close');}catch{}client.close();}
  if(child&&child.pid){
   for(let i=0;i<100&&child.exitCode===null;i++)await pause(100);
   report.closed=child.exitCode!==null;
   if(!report.closed){child.unref();process.exitCode=1;}
  }
  if(server.listening){server.closeAllConnections();await new Promise(ok=>server.close(ok));}
  if(report.phase!=='bind')save();
  console.log(JSON.stringify({out,phase:report.phase,count:report.installed.length,closed:report.closed,error:report.error,probe:report.probe}));
 }
 if(report.closed&&!report.error&&report.phase==='await-cold'&&!cold)await main(true);
}
if(require.main===module)main().catch(e=>{console.error('Rescue preflight or cleanup failed',e.code||'check');process.exitCode=1;});
