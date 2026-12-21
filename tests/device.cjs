
const path=require('node:path'),fs=require('node:fs'),crypto=require('node:crypto');
module.exports=async({ev,client,pause,action,probe,side,root})=>{
 if(!probe.api||probe.launch!==1||probe.err||probe.stored.length!==28)throw Error('mount');
 const sample=(process.env.AB_SAMPLE || (()=>{throw Error('Set AB_SAMPLE')})());
 const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
 if(hash(sample)!==(process.env.AB_SAMPLE_SHA256 || (()=>{throw Error('Set AB_SAMPLE_SHA256')})()))throw Error('sample');
 const ab='window.AutoBackup2Backup';
 async function wait(expr,ms=60000){
    for(let start=Date.now();Date.now()-start<ms;){
        if(await ev(expr))return;
        await pause(150)
    }
    throw Error('timeout '+expr)
 }
 async function click(selector){
    await ev('document.querySelector('+JSON.stringify(selector)+').click()');
    await wait("document.querySelector('#ab2-operation button:nth-of-type(2)').hidden");
    console.log(selector,await ev("document.querySelector('#ab2-operation span').textContent.slice(0,150)"))
 }
 async function fileInput(file){
    await ev(ab+".shell.open('restore')");
    const {root:doc}=await client.send('DOM.getDocument',{depth:0});
    const {nodeId}=await client.send('DOM.querySelector',{nodeId:doc.nodeId,selector:'#ab2-import-file'});
    await client.send('DOM.setFileInputFiles',{nodeId,files:[path.resolve(file)]});
    await wait("document.querySelector('#ab2-import-commit')");
    await click('#ab2-import-commit');
 }
 const stats=()=>ev("({passage:SugarCube.State.passage,frames:SugarCube.State.length,allowed:AutoBackup2Backup.game.allowed(),npc:typeof SugarCube.State.variables.NPCName?.[0],links:[...document.querySelectorAll('#passages a.link-internal')].slice(0,4).map(x=>x.textContent.slice(0,20))})");
 await ev("window.testDurations=[];new PerformanceObserver(l=>window.testDurations.push(...l.getEntries().map(x=>x.duration))).observe({type:'longtask'});true");
 await ev(ab+".shell.open('backup')");await pause(1000);
 console.log('idle',await ev('window.testDurations.splice(0)'));
 await click('#ab2-copy-slots');
 await fileInput(sample);
 await ev(ab+".shell.open('library')");await pause(500);
 console.log('items',await ev("document.querySelectorAll('[data-record]').length"));
 await click('[data-record] button');
 await pause(800);console.log('game',await stats());
 await ev(ab+".shell.open('backup')"); console.log('capture',await ev("(()=>{try{AutoBackup2Backup.game.capture();return 'ok'}catch(e){return e.stack.slice(0,900)}})()"))
 console.log('loader',await ev("(()=>{const c=modUtils.getModLoader().modIndexDBLoader.constructor;return [c.dbName,c.storeName,c.modDataIndexDBZipPrefix]})()"))
 await click('#ab2-save-current');
 await click('#ab2-full-export-prepare');
 console.log('maxTask',await ev('Math.max(0,...window.testDurations)'));
}


