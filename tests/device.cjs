
const fs=require('fs'),path=require('path'),{createHash}=require('crypto');
module.exports=async({ev,client,pause,action,probe,side,root,profile,version})=>{
 const sample=(process.env.AB_SAMPLE || (()=>{throw Error('Set AB_SAMPLE')})());
 const sha=f=>createHash('sha256').update(fs.readFileSync(f)).digest('hex');
 if(sha(sample)!==(process.env.AB_SAMPLE_SHA256 || (()=>{throw Error('Set AB_SAMPLE_SHA256')})())||!probe.api||probe.err||probe.launch!==1||probe.stored.length!==(version==='0.5.0'?27:28))throw Error('preflight');
 const run=async f=>ev('('+f.toString()+')()');
 const setup=await run(()=>{
 const a=AutoBackup2Backup;
 a.applySettings({active:'large',logging:true,profiles:{large:{maxEntries:4096,maxArchiveBytes:536870912,maxEntryBytes:268435456,maxMs:240000,page:10,bytes:16777216,document:67108864}}});
 a.shell.open('backup');
 window.durations=[];new PerformanceObserver(l=>durations.push(...l.getEntries().map(x=>x.duration))).observe({type:'longtask'});
 return a.budget
 });
 console.log(setup);await pause(7000);
 await ev('durations.splice(0);performance.clearResourceTimings();true');await pause(1500);
 const fp=()=>run(async()=>Promise.all([1,2,4].map(async k=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON._real_stringify(await AutoBackup2Backup.game.slot(k)))))].join('-'))));
 const before=await fp();
 async function done(){
  for(let i=0;i<1300;i++){
   await pause(200);
   if(await ev("document.querySelector('#ab2-operation button:nth-of-type(2)').hidden")){console.log(await ev("document.querySelector('#ab2-operation span').textContent.slice(0,140)"));return}
  }throw Error('timeout')
 }
 async function click(s){await ev('document.querySelector('+JSON.stringify(s)+').click()');await done()}
 async function input(file){
  await ev("AutoBackup2Backup.shell.open('restore')");
  const {root:doc}=await client.send('DOM.getDocument',{depth:0});
  const {nodeId}=await client.send('DOM.querySelector',{nodeId:doc.nodeId,selector:'#ab2-import-file'});
  await client.send('DOM.setFileInputFiles',{nodeId,files:[path.resolve(file)]});await done();await click('#ab2-import-commit')
 }
 async function download(name){
  const f=path.join(root,path.basename(profile)+'-downloads',name);if(fs.existsSync(f))throw Error('existing');
  const xy=await run(()=>{const b=document.querySelector('#ab2-download');const r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}});
  for(const type of ['mousePressed','mouseReleased'])await client.send('Input.dispatchMouseEvent',{type,...xy,button:'left',clickCount:1});
  for(let i=0;i<300&&!fs.existsSync(f);i++)await pause(100);
  console.log('browser',name,fs.statSync(f).size,sha(f))
 }
 const stats=()=>run(()=>[SugarCube.State.passage,SugarCube.State.length,SugarCube.State.variables.NPCName?.[0]?.constructor?.name,AutoBackup2Backup.game.allowed()]);
 async function load(id){
  await ev("AutoBackup2Backup.shell.open('library')");await pause(500);
  await click('[data-record="'+id+'"] button');await pause(500);console.log('loaded',await stats())
 }
 console.log('version',version,'idle',await ev('durations.splice(0)'));
 
 if(side==='A')await click('#ab2-copy-slots');
 await input(sample);
 const c=await ev('AutoBackup2Backup.store.list().then(a=>a.find(h=>h.title.includes('+JSON.stringify((process.env.AB_SAMPLE_TITLE || (()=>{throw Error('Set AB_SAMPLE_TITLE')})()))+')).backupId)');
 await load(c);
 if(side==='A'){
  console.log('timing',await run(()=>{
    const t=performance.now(),s=SugarCube.State,h=s.marshalForSave(s.history.length),m=performance.now(),old=idb.baddies.splice(0);
    try{for(const f of h.history){idb.funNuke(f.variables,'',false);if(idb.baddies.length)f.baddies=idb.baddies.splice(0)}
    const n=performance.now();s.deltaEncode(h.history);return [m-t,n-m,performance.now()-n]}finally{idb.baddies.splice(0,idb.baddies.length,...old)}
  }));
  await ev("AutoBackup2Backup.shell.open('backup')");
  await click('#ab2-save-current');await click('#ab2-full-export-prepare');await download('AutoBackup.zip');
 }else{
  const file=path.join(root,'A'+path.basename(profile).slice(1)+'-downloads','AutoBackup.zip');
  console.log('incoming',sha(file));await input(file);
  const rows=await ev('AutoBackup2Backup.store.list().then(a=>a.map(h=>[h.title,h.backupId]))');
  if(!rows.some(x=>x[1]===c))throw Error('missing C');
  console.log('outside',rows.some(x=>x[1]===c),rows.map(x=>x[0]));
  const seen=new Set();
  for(const [title,id] of rows.filter(x=>/^(当前局|原生槽)/.test(x[0]))){
   if(seen.has(title))continue;seen.add(title);await load(id);
   if(await ev("!document.querySelector('#ab2-undo').hidden")){
    for(let step=0;step<2;step++){
     if(!await run(()=>{const a=[...document.querySelectorAll('#passages a.link-internal')].find(x=>x.offsetWidth&&!/导出|导入|删除|存档|保存|重启/.test(x.textContent));if(!a)return false;a.click();return true}))break;
     await pause(900);console.log('step',await stats())
    }
    await click('#ab2-undo');console.log('undo',await stats());
   }
  }
  if(seen.size!==4)throw Error('expected four records');
  console.log('stable-before-log',JSON.stringify(before)===JSON.stringify(await fp()));await ev("AutoBackup2Backup.shell.open('library')");await pause(500);
  await click('#ab2-loaded-new');
  await click('[data-record] button:nth-of-type(3)');await download('AutoBackup.save');
  await input(path.join(root,path.basename(profile)+'-downloads','AutoBackup.save'));
  const fresh=await ev("AutoBackup2Backup.store.list().then(a=>a.find(h=>h.title==='AutoBackup.save').backupId)");
  await load(fresh);
  await ev("AutoBackup2Backup.shell.open('other')");await click('#ab2-export-log');await download('AutoBackup.jsonl')
 }
 console.log('external',await run(()=>performance.getEntriesByType('resource').filter(x=>/^https?:/.test(x.name)&&new URL(x.name).origin!==location.origin).map(x=>[x.initiatorType,new URL(x.name).hostname])));
 console.log('stable',JSON.stringify(before)===JSON.stringify(await fp()),'max',await ev('Math.max(0,...durations)'));
};


