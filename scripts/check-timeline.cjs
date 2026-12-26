'use strict';
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {spawn}=require('node:child_process'),{connect,targets}=require('./lib/cdp.cjs');
const wait=require('node:timers/promises').setTimeout;
const {version}=require('../package.json');
const [profile,label,mode='probe']=process.argv.slice(2);
assert(['combined','rewind-only'].includes(profile)&&/^[ABR]\d+$/.test(label));
const root=process.env.AB_TEST_ROOT, dir=path.join(root,version,label),user=path.join(dir,'profile');
fs.mkdirSync(dir,{recursive:true});
const mods=process.env.AB_MODS;
const files=fs.readdirSync(mods).filter(x=>/^\d\d_/.test(x)).sort().map(x=>path.join(mods,x));
assert.equal(files.length,27);
files.push(path.resolve('build',version,'AutoBackup-'+profile+'-'+version+'.mod.zip'));
const port=37000+Number(label.slice(1)), origin='http://127.0.0.1:'+port;
const token=require('crypto').randomUUID(), base='/'+token+'/';
const bundle=path.join(root,version,'transfer.zip');
const server=http.createServer((req,res)=>{
    if(req.headers.host!==origin.slice(7)||!req.url.startsWith(base)){res.writeHead(404);return res.end()}
    const key=req.url.slice(base.length).split('?')[0];
    if(key==='send'&&req.method==='POST'){
        const stream=fs.createWriteStream(bundle,{flags:'wx'});
        stream.on('finish',()=>res.end('ok'));stream.on('error',()=>{res.writeHead(409);res.end()});
        return req.pipe(stream);
    }
    const f=key==='game.html'?process.env.AB_GAME_HTML:key==='sample'?process.env.SAMPLE:key==='bundle'?bundle:
        /^\d+$/.test(key)?files[Number(key)]:null;
    if(!f||!fs.existsSync(f)){res.writeHead(404);return res.end()}
    res.setHeader('Content-Type',key==='game.html'?'text/html;charset=utf-8':'application/octet-stream');
    fs.createReadStream(f).pipe(res);
});
const report=(...args)=>{console.log(...args);fs.appendFileSync(path.join(dir,'checks.jsonl'),JSON.stringify([new Date(),...args])+'\n')};
async function run(){
    await new Promise(ok=>server.listen(port,'127.0.0.1',ok));
    const child=spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',[
        '--headless=new','--js-flags=--max-old-space-size=6144','--disable-background-timer-throttling','--disable-gpu','--no-first-run','--no-default-browser-check','--disable-background-networking',
        '--disable-sync','--disable-extensions','--disable-component-update','--disable-features=msEdgeFirstRunExperience',
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--remote-debugging-port=0','--user-data-dir='+user,'about:blank'
    ],{stdio:'ignore',windowsHide:true});
    let c;
    try{
        const marker=path.join(user,'DevToolsActivePort');
        for(let i=0;i<160&&!c;i++){
            await wait(200);
            if(fs.existsSync(marker))try{
                const endpoint='http://127.0.0.1:'+fs.readFileSync(marker,'utf8').split(/\r?\n/)[0];
                const page=(await targets(endpoint)).find(x=>x.type==='page'&&x.url==='about:blank');
                if(page)c=await connect(endpoint,180000,(method,p)=>{
                    if(method==='Page.javascriptDialogOpening'){
                        report('dialog',p.type,p.message.split("Stack Trace")[0].slice(0,200));
                        c.send('Page.handleJavaScriptDialog',{accept:false}).catch(()=>{});
                    }
                },page.id);
            }catch{}
        }
        assert(c,'edge startup');
        const ev=expr=>c.evaluate(expr);
        await c.send('Page.enable');
        await c.send('Page.addScriptToEvaluateOnNewDocument',{source:`window.slotAttempts=0;
          for(const k of ['put','add','delete','clear']){
              const orig=IDBObjectStore.prototype[k];
              IDBObjectStore.prototype[k]=function(...args){
                  if(['saves','details'].includes(this.name)){slotAttempts++;throw Error('native slot blocked')}
                  return orig.apply(this,args);
              };
          }
          for(const k of ['setItem','removeItem','clear']){
              const orig=Storage.prototype[k];
              Storage.prototype[k]=function(...args){
                  if(this===localStorage&&(k==='clear'||/degrees-of-lewdity\\.saves/.test(args[0]))){slotAttempts++;throw Error('native slot blocked')}
                  return orig.apply(this,args);
              };
          }`});
        async function load(){
            await c.send('Page.navigate',{url:origin+base+'game.html?'+Date.now()});
            await wait(1500);
            for(let i=0;i<240;i++){
                if(await ev('document.readyState==="complete"&&!!window.SugarCube?.State&&!!window.modUtils'))return;
                await wait(500);
            }
            throw Error('game startup');
        }
        await load();
        const inventory=()=>ev('modUtils.getModLoadController().listModIndexDB()');
        let installed=await inventory();
        const small=label.startsWith('B');
        const order=small?[27]:Array.from({length:28},(_,i)=>i).filter(i=>i!==25||!process.env.AB_BASELINE);
        for(const i of order.slice(installed.length)){
            const name=await ev(`(async()=>{
                const ctrl=modUtils.getModLoadController(),bytes=new Uint8Array(await (await fetch('${i}')).arrayBuffer());
                const info=await (${i>=22&&i<=24?'maplebirch.modUtils.parseModPack':'ctrl.checkModZipFileIndexDB'})(bytes);
                if(!info?.name)throw Error('mod '+${i});
                await ctrl.addModIndexDB(info.name,bytes);
                return info.name;
            })()`);
            report('installed',i+1,name);
            if(i===21)await load();
            if(i===27){report('await-cold',await ev('slotAttempts'));return;}
        }
        await wait(1400);
        report('boot',version,profile,(await inventory()).length,await ev(`[typeof window.clone,typeof window.idb,!!window.AutoBackup2Backup,!!window.AutoBackup2Rewind,window.abBootError,slotAttempts,modUtils.getModListName().length]`));
        if(mode==='replace'){
            report('replace',await ev(`(async()=>{
                const ctrl=modUtils.getModLoadController(),bytes=new Uint8Array(await (await fetch('27')).arrayBuffer());
                const info=await ctrl.checkModZipFileIndexDB(bytes);
                if(info.name!=='AutoBackup-${profile}'||info.version!=='${version}')throw Error('identity');
                await ctrl.removeModIndexDB(info.name);
                await ctrl.addModIndexDB(info.name,bytes);
                return (await ctrl.listModIndexDB()).length;
            })()`));return;
        }
        if(mode==='install')return;
        const execute=fn=>ev('('+fn.toString()+')()');
        const sample=async()=>{
            const text=await (await fetch('sample')).text();
            SugarCube.Save.deserialize(text.trim());
            const s=SugarCube.State;
            return [s.passage,s.history.length,s.activeIndex,s.turns,!!s.current,s.variables.ironmanmode,SugarCube.Config.history.maxStates,typeof window.clone];
        };
        const receive=async()=>{
            const b=AutoBackup2Backup,t=AutoBackup2Rewind;
            const bytes=new Uint8Array(await (await fetch('bundle')).arrayBuffer());
            const data=await b.service.inspectFileBytes({name:'move.zip',bytes});
            const result=await b.service.importRecords({items:data.items,totalItemsCount:data.items.length,
                meta:data.meta,inheritSettings:true});
            return [data.items.length,data.mods.length,data.problems.length,data.meta.timeline,result.timelineCount,
                (await t.store.list()).map(s=>s.headSeq),result.inheritedSettings,slotAttempts];
        };
        const cold=async()=>{
            const b=AutoBackup2Backup,t=AutoBackup2Rewind;
            const s=(await t.store.list()).sort((a,b)=>b.headSeq-a.headSeq)[0];
            const n=Math.max(1,s.headSeq-6);
            await t.jump(s.sessionId,n);
            const before=t.status().session.activeSeq;
            SugarCube.Engine.backward();
            const after=t.status().session.activeSeq;
            SugarCube.Engine.play(SugarCube.State.passage);
            await t.flush();
            const saved=await b.service.saveCurrent();
            return [s.headSeq,before,after,t.status().session.persisted,!!saved.backupId,slotAttempts];
        };
        if(mode==='receive'){report('receive',await execute(receive));return}
        if(mode==='cold'){report('cold',await execute(cold));return}
        const transfer=async()=>{
            const b=AutoBackup2Backup,t=AutoBackup2Rewind;
            await t.flush();
            const s=t.status().session;
            const h=await b.service.saveCurrent('implicit');
            const attached=await t.store.get('attachments',h.backupId);
            const row=await t.store.get('steps',[s.sessionId,s.activeSeq]);
            if(!attached)throw Error('missing chain');
            SugarCube.Engine.play(SugarCube.State.passage);
            await t.flush();
            const n=t.status().session.activeSeq;
            await t.jump(s.sessionId,6);
            const badge=await t.store.get('steps',[s.sessionId,n]);
            SugarCube.Engine.play(SugarCube.State.passage);
            await t.flush();await t.undo();await t.flush();
            const recovered=t.status().session.activeSeq;
            const damaged=await b.service.saveCurrent('implicit');
            const a=await t.store.get('attachments',damaged.backupId);
            a.gzChainBytes[0]^=1;
            await t.store.run(['attachments'],'readwrite',tab=>tab('attachments').put(a));
            const loaded=await b.service.loadRecord(damaged,{confirmLocal:()=>true,confirmTrust:()=>true});
            await t.flush();
            return [row.badgeKind,row.linkedBackupId===h.backupId,badge.badgeKind,!!badge.linkedBackupId,n,recovered,loaded.ok,slotAttempts];
        };
        const send=async()=>{
            const b=AutoBackup2Backup,t=AutoBackup2Rewind;
            const z=await b.service.packExport({all:true});
            const response=await fetch('send',{method:'POST',body:z.bytes});
            if(!response.ok)throw Error('bundle write');
            return [z.bytes.length,z.recordCount,z.modCount,(await t.store.list()).length,slotAttempts];
        };
        report('sample',await execute(sample));
        await wait(1400);
        report('capture',await ev(`(async()=>{const t=window.AutoBackup2Rewind;if(!t)return null;await t.flush();const a=t.status();return [a.session?.headSeq,a.pending,a.error,a.cached,slotAttempts]})()`));
        report('ui',await execute(async()=>{
            const b=window.AutoBackup2Backup,t=AutoBackup2Rewind;
            if(b){
                const cfg=b.settings();
                b.applySettings({...cfg,layout:{...cfg.layout,native:['settings','rewind']}},true);
                b.shell.open();b.shell.selectTab('rewind');
            }else document.getElementById('ab2-rewind-launch').click();
            await t.refresh();
            const panel=document.querySelector('#ab2-rewind-ui');
            const visible=!!panel?.getClientRects().length;
            const inputs=document.querySelectorAll('#ab2-preheat-params input').length;
            const cells=document.querySelectorAll('.ab2-tl-lane button').length;
            let native=null;
            if(b){
                b.shell.close();[...document.querySelectorAll('#overlayButtons button')].find(x=>x.textContent.trim()==='存档')?.click();
                await new Promise(ok=>setTimeout(ok,400));
                document.getElementById('ab2-native-rewind')?.click();
                native=!!document.querySelector('#ab2-native-overlay-host #ab2-rewind-ui')&&!!panel.getClientRects().length;
                b.shell.close();
            }else document.getElementById('ab2-rewind-close').click();
            return [visible,inputs,cells,native,slotAttempts];
        }));
        report('near',await execute(async()=>{
            const t=AutoBackup2Rewind,{Engine:E,State:S,Save}=SugarCube;
            const id=t.status().session.sessionId;
            let loads=0,shows=0;
            Save.onLoad.add(()=>{loads++});
            jQuery(document).on(':passagestart.test',()=>shows++);
            t.setDepth(5);
            const title=S.passage;
            for(let i=0;i<10;i++){E.play(title);await new Promise(ok=>setTimeout(ok,30))}
            await t.flush();
            const start=t.status().session.headSeq;
            const before=shows;
            for(let i=0;i<7;i++)E.backward();
            const after=t.status().session;
            return [id===after.sessionId,start,after.activeSeq,shows-before,loads,S.activeIndex,S.turns,slotAttempts];
        }));
        if(mode==='transfer'){
            report('link',await execute(transfer));
            report('send',await execute(send));return;
        }
        report('jump',await execute(async()=>{
            const t=AutoBackup2Rewind;
            const s=t.status().session;
            await t.jump(s.sessionId,6);
            const n=t.status().session.activeSeq;
            await t.undo();await t.flush();
            return [n,SugarCube.State.passage,t.status().error,slotAttempts];
        }));
    }finally{
        if(c){await Promise.race([c.send("Browser.close").catch(()=>{}),wait(3000)]);c.close()}
        else child.kill();
        if(child.exitCode===null)await Promise.race([new Promise(ok=>child.once("exit",ok)),wait(5000)]);
        if(child.exitCode===null)child.kill();
    }
}
run().catch(e=>{report('error',e.message.slice(0,650));process.exitCode=1}).finally(()=>server.close());