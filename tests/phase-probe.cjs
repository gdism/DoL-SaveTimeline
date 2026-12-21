
module.exports=async({client,ev,pause,side,root,probe,profile,version})=>{
 const path=require('node:path');
 const run=f=>ev('('+f.toString()+')()');
 if(!probe.api||probe.launch!==1||probe.stored.length!==(version==='0.5.0'?27:28))throw Error('mount');
 async function phase(name,f,arg){
  await pause(500);
  await ev('window.phaseTasks=[];window.phaseStart=performance.now();true');
  const info=arg===undefined?await run(f):await ev('('+f.toString()+')('+JSON.stringify(arg)+')');
  const elapsed=await ev('Math.round(performance.now()-phaseStart)');
  await pause(400);
  console.log(name,elapsed,await ev('phaseTasks.slice(0,10)'),info)
 }
 await run(()=>{
    performance.clearResourceTimings();
    window.phaseTasks=[];
    new PerformanceObserver(l=>window.phaseTasks.push(...l.getEntries().map(x=>x.duration))).observe({type:'longtask'});
    return true
 });
 await phase('open',()=>{AutoBackup2Backup.shell.open('backup');return [!!document.getElementById('ab2-first-export-panel'),AutoBackup2Backup.budget.maxArchiveBytes]});
 await phase('idle',async()=>{await new Promise(r=>setTimeout(r,1500));return true});
 await phase('idle-stable',async()=>{await new Promise(r=>setTimeout(r,5500));return true}); await phase('selection',()=>{
    const list=[...document.querySelectorAll('#ab2-shell details input[type=checkbox]')];
    if(list.length<10)return list.length;
    const [all,first]=list;first.click();const half=all.indeterminate;
    all.click();return [list.length,half,all.checked,AutoBackup2Backup.selection.size]
 });
 await phase('load',async(sampleTitle)=>{
    const a=AutoBackup2Backup,h=(await a.store.list()).find(h=>h.title.includes(sampleTitle));
    await a.protect.load(h,()=>confirm('确认加载可信主档？'));return SugarCube.State.passage
 },(process.env.AB_SAMPLE_TITLE || (()=>{throw Error('Set AB_SAMPLE_TITLE')})()));
 await phase('settle',async()=>{await new Promise(r=>setTimeout(r,5000));return true});
 await phase('capture',()=>{const a=AutoBackup2Backup,b=a.game.capture();return b.saves.data.delta.length});
 if(side==='A'){
    await phase('pack',async()=>{
        const a=AutoBackup2Backup;
        await a.run('pack',s=>a.pack(s));
        return document.querySelector('#ab2-operation span').textContent
    });
    await phase('release',()=>{AutoBackup2Backup.release('test');return true})
 }else{
    const source=require('fs').readFileSync(path.resolve(__dirname,'../src/backup/idb-record.js'),'utf8');
    const fingerprint=()=>ev('(async()=>{'+source+';return ('+(async function(){
        const hashes=[];
        for(const k of await AutoBackup2Backup.game.keys()){
            const pair=await AutoBackup2Backup.game.slot(k);
            const bytes=new TextEncoder().encode(JSON._real_stringify(encodeIDBRecordGraph(pair,16000000)));
            hashes.push([k,new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)).toHex()])
        }
        const legacy=localStorage.getItem(SugarCube.Story.domId+'.saves')||'';
        return {hashes,legacy:new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(legacy))).toHex()};
    }).toString()+')()})()');
    const before=await fingerprint();
    console.log('keys',before.hashes.map(x=>x[0]));
    const file=path.join(root,'A'+path.basename(profile).slice(1)+'-downloads','AutoBackup.zip');
    await ev("AutoBackup2Backup.shell.open('restore')");
    const {root:doc}=await client.send('DOM.getDocument',{depth:0});
    const {nodeId}=await client.send('DOM.querySelector',{nodeId:doc.nodeId,selector:'#ab2-import-file'});
    await ev('window.phaseTasks=[];window.phaseStart=performance.now();true');
    await client.send('DOM.setFileInputFiles',{nodeId,files:[file]});
    await phaseWait();
    await ev("document.querySelector('#ab2-import-commit').click()");
    for(let n=0;n<300;n++){await pause(100);if(await ev("document.querySelector('#ab2-operation button:nth-of-type(2)').hidden"))break}
    console.log('second import',await ev("document.querySelector('#ab2-operation span').textContent"));
    const after=await fingerprint();
    if(JSON.stringify(before)!==JSON.stringify(after))throw Error('native graph changed');
    console.log('native graph hashes unchanged',after.hashes.length)
    async function phaseWait(){
        for(let i=0;i<300;i++){
            await pause(100);
            if(await ev("!!document.querySelector('#ab2-import-commit')"))break
        }
        console.log('inspect',await ev("[Math.round(performance.now()-phaseStart),phaseTasks,document.querySelector('#ab2-operation span').textContent]"))
    }
 }
 console.log('origins',await run(()=>performance.getEntriesByType('resource').filter(x=>/^https?:/.test(x.name)&&new URL(x.name).origin!==location.origin).map(x=>[x.initiatorType,new URL(x.name).hostname,Math.round(x.startTime)]))); console.log('external resource attempts',await ev("performance.getEntriesByType('resource').filter(x=>/^https?:/.test(x.name)&&new URL(x.name).origin!==location.origin).length"));
}



