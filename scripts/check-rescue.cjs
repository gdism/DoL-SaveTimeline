'use strict';
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {createHash,randomUUID}=require('node:crypto'),{spawn}=require('node:child_process');
const pause=require('node:timers/promises').setTimeout;
const {connect,targets}=require((process.env.AB_CDP_LIB || (()=>{throw Error('Set AB_CDP_LIB')})()));
const {run}=require('../tests/rescue-loader.cjs');
const root=(process.env.AB_TEST_ROOT || (()=>{throw Error('Set AB_TEST_ROOT')})());
const mods=(process.env.AB_MODS || (()=>{throw Error('Set AB_MODS')})()),game=(process.env.AB_GAME_HTML || (()=>{throw Error('Set AB_GAME_HTML')})());
const edge='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
function check(value,code){if(!value)throw Error(code);}
function direct(p){check(fs.realpathSync.native(p).toLowerCase()===path.resolve(p).toLowerCase(),'redirect');}
function hash(p){direct(p);return createHash('sha256').update(fs.readFileSync(p)).digest('hex');}
async function main(){
 const id=process.argv[2];
 check(process.argv.length===3&&/^rescue-\d{3}$/.test(id),'usage');
 const source=hash(game);
 check(source==='226df1c224b6c114f12107ad8c8ad3847716806f6c3eb697d343a37d79202ed5','source');
 direct(mods);direct(path.dirname(root));check(fs.existsSync(edge),'edge');
 const files=fs.readdirSync(mods).filter(x=>/^\d{2}_/.test(x)).sort();
 check(files.length===27&&files.every((x,i)=>Number(x.slice(0,2))===i+1&&(i>=22&&i<=24?x.endsWith('.modpack'):x.endsWith('.zip'))),'inventory');
 if(!fs.existsSync(root))fs.mkdirSync(root);
 direct(root);
 const out=path.join(root,id),profile=path.join(out,'edge-profile');
 fs.mkdirSync(out);fs.mkdirSync(profile);
 const report={source,profile,installed:[],phase:'bind'};
 const save=()=>fs.appendFileSync(path.join(out,'events.jsonl'),JSON.stringify({...report,time:new Date().toISOString()})+'\n');
 let exposed,child,client,spawnError;
 const page='/'+randomUUID()+'/game-source.html';
 const server=http.createServer((req,res)=>{
  let file;
  if(req.method==='GET'&&req.headers.host===report.host){
   if(req.url===page)file=game;
   else if(exposed&&req.url===exposed.url&&req.headers['sec-fetch-site']==='same-origin'){
    file=exposed.path;exposed=null;
   }
  }
  if(!file){res.writeHead(404);res.end();return;}
  res.writeHead(200,{'Content-Type':file===game?'text/html; charset=utf-8':'application/zip','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  fs.createReadStream(file).on('error',()=>res.destroy()).pipe(res);
 });
 function expose(number){
  check(!exposed&&number===report.installed.length+1&&number<=22,'sequence');
  const file=files[number-1],p=path.join(mods,file),url='/'+randomUUID()+'/'+number+'.zip';
  exposed={url,path:p};
  return {file,url,digest:hash(p)};
 }
 try{
  await new Promise((ok,no)=>server.once('error',no).listen(0,'127.0.0.1',ok));
  report.host='127.0.0.1:'+server.address().port;
  const url=report.url='http://'+report.host+page;
  report.phase='launch';save();
  child=spawn(edge,['--headless=new','--no-first-run','--disable-extensions','--disable-background-networking',
   '--disable-component-update','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost',
   '--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+profile,url],
   {windowsHide:true,stdio:'ignore'});
  child.once('error',()=>{spawnError=true;});
  report.pid=child.pid;save();
  const marker=path.join(profile,'DevToolsActivePort');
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
  await run(client,expose,report,save);
 }catch(error){
  const reason=String(error.message);
  report.error=/^(startup|sequence|target|baseline|post-order|package-(prefix|file|digest|identity|changed|order))$/.test(reason)?reason:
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
  save();console.log(JSON.stringify({out,phase:report.phase,count:report.installed.length,closed:report.closed,error:report.error,probe:report.probe}));
 }
}
if(require.main===module)main().catch(e=>{console.error('Rescue preflight or cleanup failed',e.code||'check');process.exitCode=1;});
