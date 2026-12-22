
'use strict';
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {spawn}=require('node:child_process'),{connect,targets}=require('./lib/cdp.cjs');
const sleep=require('node:timers/promises').setTimeout;
const root=(process.env.AB_TEST_ROOT || (()=>{throw Error('Set AB_TEST_ROOT')})());
const fixture=(process.env.AB_GAME_HTML || (()=>{throw Error('Set AB_GAME_HTML')})());
const edge='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const action=process.argv[2];
if(!['demo','vanilla','seed','cold'].includes(action)||fs.realpathSync.native(root)!==path.resolve(root))throw Error('target');
async function main(){
 const legacy=['seed','cold'].includes(action);
 const profile=legacy?path.join(root,'demo-real-050'):fs.mkdtempSync(path.join(root,action+'-'));
 if(action==='seed')fs.mkdirSync(profile);
 if(legacy&&fs.realpathSync.native(profile)!==profile)throw Error('path');
 const started=Date.now()-20;
 const server=http.createServer((q,r)=>{
    if(q.url!=='/index.html'||q.headers.host!=='127.0.0.1:'+server.address().port){r.writeHead(404);r.end();return}
    r.writeHead(200,{'Content-Type':'text/html;charset=utf-8'});
    if(action==='vanilla'||legacy)fs.createReadStream(fixture).pipe(r);else r.end('<!doctype html><title>Isolated storage test</title>');
 });
 await new Promise(resolve=>server.listen(legacy?4066:0,'127.0.0.1',resolve));
 const url='http://127.0.0.1:'+server.address().port+'/index.html';
 const child=spawn(edge,['--headless=new','--no-first-run','--disable-extensions','--disable-background-networking','--disable-component-update',
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--remote-debugging-port=0','--user-data-dir='+profile,url],{windowsHide:true,stdio:'ignore'});
 let c;
 try{
  const marker=path.join(profile,'DevToolsActivePort');
  for(let i=0;i<200&&!c;i++){
   await sleep(120);if(!fs.existsSync(marker)||fs.statSync(marker).mtimeMs<started)continue;
   const u='http://127.0.0.1:'+fs.readFileSync(marker,'utf8').split(/\r?\n/)[0];
   const page=(await targets(u)).find(p=>p.url===url);
   if(page)c=await connect(u,45000,(m,p)=>{if(m==='Page.javascriptDialogOpening'){console.log(p.type,p.message.slice(0,100));c.send('Page.handleJavaScriptDialog',{accept:false}).catch(()=>{})}},page.id)
  }
  await c.send('Page.enable');
  const ev=x=>c.evaluate(x);
  if(legacy){
    for(let i=0;i<240&&!await ev('!!window.SugarCube?.State');i++)await sleep(250);
    const sample=fs.readFileSync((process.env.AB_SAMPLE || (()=>{throw Error('Set AB_SAMPLE')})()),'utf8');
    if(require('crypto').createHash('sha256').update(sample).digest('hex')!==(process.env.AB_SAMPLE_SHA256 || (()=>{throw Error('Set AB_SAMPLE_SHA256')})()))throw Error('sample');
    const sources=['shared/bytes','shared/zip-store','shared/bounded-lz','backup/current','backup/idb-record','backup/idb-store','backup/legacy-store-reader','backup/archive','backup/clone-protection'].map(n=>fs.readFileSync(path.resolve(__dirname,'../src/'+n+'.js'),'utf8')).join('\n');
    const test=async function(action,sample,expectedPassage){
        const store=createBackupStore(window),demo=createDemo(window,store,()=>createArchive(window,{maxEntryBytes:134217728}),()=>{},{page:10,bytes:16777216,document:67108864});
        const key='dolAutoBackup.backups.v1',seed={text:sample,id:1,ts:Date.now(),app:'demo',mode:'implicit',size:sample.length};
        if(action==='seed'){
            localStorage.setItem(key,wireJSON([{...seed,id:2}]));
            await new Promise((ok,no)=>{
                const q=indexedDB.open('DoLAutoBackup',1);
                q.onupgradeneeded=()=>q.result.createObjectStore('backups',{keyPath:'id'}).add(seed);
                q.onsuccess=()=>{q.result.close();ok()};q.onerror=no;
            });
        }
        const statuses=[];
        for(const backend of ['idb','localStorage']){
            const row=(await demo.page(backend)).rows[0];
            if(row.x.text!==sample)throw Error('source');
            statuses.push(await demo.migrate(row));
        }
        const rows=await store.list();if(rows.length!==2)throw Error('count');
        if(action==='cold'){
            const p=createProtection(createCurrent(window),store,()=>{});
            for(const h of rows){
                if(!await p.load(h,()=>true)||SugarCube.State.passage!==expectedPassage)throw Error('load');
            }
        }
        return {statuses,passage:SugarCube.State.passage,count:rows.length}
    };
    console.log(await ev('(async()=>{'+sources+';return ('+test.toString()+')('+JSON.stringify(action)+','+JSON.stringify(sample)+','+JSON.stringify((process.env.AB_SAMPLE_PASSAGE || (()=>{throw Error('Set AB_SAMPLE_PASSAGE')})()))+')})()'));
  }else if(action==='vanilla'){
    for(let i=0;i<240&&!await ev('!!window.SugarCube?.State');i++)await sleep(250);
    const file=path.join(root,/^rev\d+$/.test(process.argv[3])?(process.argv[4]==='B2'?'B2-':'B-')+process.argv[3]+'-downloads':'B4-downloads','AutoBackup.save');
    const body=fs.readFileSync(file,'utf8');
    const result=await ev('('+function(text){
        if(modUtils.getModListNameNoAlias().some(x=>/AutoBackup|maplebirch|ModHub|LongerCombat/i.test(x)))throw Error('unexpected third party');
        const ok=SugarCube.Save.deserialize(text);
        return {accepted:ok!==null&&ok!==false,passage:SugarCube.State.passage,frames:SugarCube.State.length};
    }.toString()+')('+JSON.stringify(body)+')');
    console.log(result);
    const revised=/^rev\d+$/.test(process.argv[3]);
    if(!result.accepted||result.passage!==(revised?(process.env.AB_REVISED_PASSAGE || (()=>{throw Error('Set AB_REVISED_PASSAGE')})()):(process.env.AB_SAMPLE_PASSAGE || (()=>{throw Error('Set AB_SAMPLE_PASSAGE')})()))||result.frames!==(revised?19:17))throw Error('vanilla');
  }else{
    const sources=['shared/bytes','backup/current','backup/idb-record','backup/idb-store','backup/legacy-store-reader','backup/archive','shared/zip-store','backup/operation-audit'].map(n=>fs.readFileSync(path.resolve(__dirname,'../src/'+n+'.js'),'utf8')).join('\n');
    const result=await ev('(async()=>{'+sources+'\nreturn ('+(async function(){
        let calls=0;
        const a=createAudit(window,()=>true),store=createBackupStore(window),demo=createDemo(window,store,()=>({saveFile:b=>({text:new TextDecoder().decode(b)})}),a.log,{page:1,bytes:1024,document:4096});
        const seed=[{id:1,text:'body1'},{id:2,text:'body2'}],key='dolAutoBackup.backups.v1';
        localStorage.setItem(key,JSON.stringify(seed));
        const db=await new Promise((ok,no)=>{
            const q=indexedDB.open('DoLAutoBackup',1);
            q.onupgradeneeded=()=>{const s=q.result.createObjectStore('backups',{keyPath:'id'});seed.forEach(x=>s.add(x))};
            q.onsuccess=()=>ok(q.result);q.onerror=no
        });db.close();
        for(const backend of ['idb','localStorage']){
            const first=await demo.page(backend),second=await demo.page(backend,first.after);
            if(!first.more||first.after!==1||second.more||second.after!==2)throw Error('pagination');
            for(const page of [first,second])await demo.migrate(page.rows[0]);
        }
        const rows=await store.list();
        if(rows.length!==2||localStorage.getItem(key)!==JSON.stringify(seed))throw Error('migration');
        const h=rows[0];
        const results=await Promise.allSettled([1,2].map(i=>store.commit([{header:{...h,title:String(i)},expected:h.rev}])));
        if(results.filter(x=>x.status==='fulfilled').length!==1)throw Error('race');
        a.log('demo','saved');
        await new Promise(r=>setTimeout(r,5500));
        const logDb=await openExistingSlotDatabase(window,'AutoBackup2.RuntimeLog');
        const count=await new Promise(ok=>{const q=logDb.transaction('events').objectStore('events').count();q.onsuccess=()=>ok(q.result)});
        logDb.close();
        if(count<3)throw Error('flush');
        return {rows:rows.length,race:results.map(r=>r.status),count,requests:performance.getEntriesByType('resource').filter(x=>!x.name.startsWith(location.origin)).length}
    }).toString()+')()})()');
    console.log(result);
  }
 }finally{if(c){await c.send('Browser.close').catch(()=>{});c.close()}server.close();for(let i=0;i<80&&child.exitCode===null;i++)await sleep(100);if(child.exitCode===null)child.kill()}
}
main().catch(e=>{console.error(e);process.exitCode=1})

