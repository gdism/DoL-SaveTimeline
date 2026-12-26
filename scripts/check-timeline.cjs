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
        const send=async()=>{
            const b=AutoBackup2Backup,t=AutoBackup2Rewind;
            const z=await b.service.packExport({all:true});
            const response=await fetch('send',{method:'POST',body:z.bytes});
            if(!response.ok)throw Error('bundle write');
            return [z.bytes.length,z.recordCount,z.modCount,(await t.store.list()).length,slotAttempts];
        };
        if(mode==='bench'){
            await execute(sample);await ev('AutoBackup2Rewind.flush()');
            report('bench',await execute(()=>{
                const src=SugarCube.State.current.variables;
                const fast=x=>{
                    if(x===null||typeof x!=='object')return x;
                    const array=Array.isArray(x);
                    if((!array&&Object.getPrototypeOf(x)!==Object.prototype)||typeof x.clone==='function')return clone(x);
                    const y=array?new Array(x.length):{};
                    for(const k of Object.keys(x)) y[k]=fast(x[k]);
                    return y;
                };
                const result=[];
                for(const fn of [clone,fast,structuredClone]){
                    const a=[];
                    try{for(let i=0;i<18;i++){const t=performance.now();fn(src);a.push(performance.now()-t)}}catch(e){a.push(e.name)}
                    result.push(a);
                }
                return result;
            }));
            return;
        }
        async function edges(){
            const t=AutoBackup2Rewind,{State:S,Engine:E,Save}=SugarCube;
            const s=(await t.store.list()).sort((a,b)=>b.headSeq-a.headSeq)[0];
            await t.jump(s.sessionId,s.headSeq);
            const initial=t.status().session.activeSeq;
            t.configure({cacheFrames:1});t.cancel();
            let draws=0,loads=0,boundary=0;
            const events=[];
            Save.onLoad.add(()=>loads++);
            jQuery(document).on(':passagestart.edge',()=>draws++);
            jQuery(document).on(':historyupdate.edge',()=>{
                events.push({index:S.activeIndex,turns:S.turns,passages:S.passages.join('|'),
                    pull:S.current.pull,seed:S.prng.seed,next:S.prng.isEnabled()?S.prng.peek(2):null});
            });
            const sleep=ms=>new Promise(ok=>setTimeout(ok,ms));
            for(let i=0;i<7;i++){
                const n=t.status().session.activeSeq;
                t.cancel();
                const btn=document.getElementById('history-backward');
                if(!S.activeIndex)boundary++;
                btn.click();
                for(let j=0;t.status().session.activeSeq===n&&j<500;j++)await sleep(20);
                if(t.status().session.activeSeq!==n-1)throw Error('boundary failed '+i+' '+S.activeIndex);
                await sleep(10);
            }
            const end=t.status().session.activeSeq;
            let same=0,changed=0;
            for(let i=1;i<events.length;i++){
                const {index:a,...x}=events[i-1],{index:b,...y}=events[i];
                if(b>a){if(JSON._real_stringify(x)===JSON._real_stringify(y))same++;else changed++}
            }
            let opt=null;
            if(window.DolOptimization?.data){
                const prev=DolOptimization.data.UiBarToggle;
                try {
                    DolOptimization.rv();
                    S.variables.options.opt.UiBarToggle='back';
                    DolOptimization.applySettings();
                    await sleep(100);
                    const button=document.querySelector('#ui-bar-toggle.opt');
                    const n=t.status().session.activeSeq;
                    button?.click();
                    opt=[!!button,n,t.status().session.activeSeq,document.querySelectorAll('#ui-bar-toggle').length];
                }finally{
                    DolOptimization.rv();
                    S.variables.options.opt.UiBarToggle=prev;
                    DolOptimization.applySettings();
                }
            }
            return {initial,end,boundary,same,changed,prng:S.prng.isEnabled(),draws,loads,opt};
        }

        async function fingerprint(){
            const b=AutoBackup2Backup,keys=await b.game.keys()||[];
            const slots=await Promise.all(keys.map(k=>b.game.slot(k)));
            const old=localStorage.getItem(SugarCube.Story.domId+'.saves');
            const bytes=new TextEncoder().encode(JSON._real_stringify([slots,old]));
            return [keys.length,old!==null,Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join(''),slotAttempts];
        }
        const baseline=await execute(fingerprint);
        report('before',baseline);
        async function finish(){
            const after=await execute(fingerprint);
            report('after',after);
            assert.deepEqual(after,baseline);
            assert.equal(after[3],0);
            const lines=await ev("AutoBackup2Backup.audit.list().then(rows=>rows.map(r=>JSON._real_stringify(r)).join('\\n'))");
            const file=path.join(dir,'audit-'+Date.now()+'.jsonl');
            assert(!/\bvariables\b|[a-z]:[\\\\/]|\(revive:eval\)|Bearer\s|password\s*[:=]|cookie\s*[:=]/i.test(lines),'privacy');
            fs.writeFileSync(file,lines+'\n');
            const stages={};
            for(const s of lines.split('\n')){
                const row=JSON.parse(s);
                stages[row.stage]=(stages[row.stage]||0)+1;
            }
            report('audit',lines.split('\n').length,stages);
        }
        const advance=async()=>{
            const t=AutoBackup2Rewind,{State:S,Engine:E}=SugarCube;
            t.setDepth(5);
            const title=S.passage, old=t.status().session,ms=[],turns=[];
            for(let i=0;i<120;i++){
                E.play(title);
                const x=t.status();
                if(x.session?.sessionId!==old.sessionId||x.session.activeSeq!==old.activeSeq+i+1)
                    throw Error('step identity '+i+' '+x.session?.activeSeq);
                ms.push(x.lastMs);turns.push(S.turns);
                await new Promise(ok=>setTimeout(ok,12));
            }
            await t.flush();
            const a=t.status();
            const rows=await t.store.headers(a.session.sessionId);
            const anchors=rows.filter(r=>r.kind==='anchor').map(r=>r.seq);
            const snapshot=await AutoBackup2Backup.service.saveCurrent('implicit');
            const attachment=await t.store.get('attachments',snapshot.backupId);
            return {first:old.activeSeq,end:a.session.activeSeq,verified:a.session.persisted,pending:a.pending,
                mean:ms.reduce((a,b)=>a+b,0)/ms.length,max:Math.max(...ms),ms,turns,anchors,
                linked:attachment?.upToSeq,depth:S.history.length,expired:S.expired.length};
        };
        async function back(){
            const t=AutoBackup2Rewind,{State:S,Engine:E,Save}=SugarCube;
            let loads=0,draws=0;
            Save.onLoad.add(()=>{loads++});
            jQuery(document).on(':passagestart.count',()=>draws++);
            const indexes=[],seq=[],pulls=[],buttons=[];
            for(let i=0;i<24;i++){
                const btn=document.getElementById('history-backward');
                const n=t.status().session.activeSeq;
                if(!btn||btn.disabled)throw Error('disabled back at '+i+' '+S.activeIndex);
                btn.click();
                for(let j=0;t.status().session.activeSeq===n&&j<300;j++)await new Promise(ok=>setTimeout(ok,15));
                const a=t.status().session;
                if(a.activeSeq!==n-1)throw Error('back skipped '+n+' to '+a.activeSeq);
                const row=await t.store.get('steps',[a.sessionId,a.activeSeq]);
                pulls.push(row.pull===S.current.pull);
                indexes.push(S.activeIndex);seq.push(a.activeSeq);buttons.push(btn.id);
            }
            return {loads,draws,indexes,seq,pulls,buttons};
        }
        async function far(){
            const b=AutoBackup2Backup,t=AutoBackup2Rewind,S=SugarCube.State;
            const list=await b.store.list(),snap=list.find(h=>h.library==='implicit'&&!h.protection);
            const loaded=await b.service.loadRecord(snap,{confirmLocal:()=>true,confirmTrust:()=>true});
            await t.flush();
            const s=t.status().session, goal=s.activeSeq-100;
            if(goal<1)throw Error('missing long history '+s.activeSeq);
            b.shell.open('rewind');await t.refresh();
            const el=id=>document.getElementById('ab2-'+id);
            const root=el('rewind-ui'), view=el('timeline-scroll'), stats=[];
            for(const x of [0,5000,view.scrollWidth]){
                view.scrollLeft=x;
                await new Promise(ok=>setTimeout(ok,100));
                stats.push([view.scrollLeft,view.querySelectorAll('button').length]);
            }
            const query=root.querySelector('input[placeholder]');
            query.value='#'+goal;el('rewind-search').click();
            const hit=!!el('moment-'+goal)?.classList.contains('selected');
            el('rewind-prepare').click();
            const gate=!el('rewind-apply').disabled;
            el('rewind-apply').click();
            const until=async n=>{
                for(let i=0;i<500;i++){
                    if(t.status().session?.activeSeq===n&&!el('rewind-apply').matches(':focus')){
                        await new Promise(ok=>setTimeout(ok,500));return;
                    }
                    await new Promise(ok=>setTimeout(ok,40));
                }
                throw Error('target '+n+' '+root.querySelector('p').textContent);
            };
            await until(goal);
            const jumped=t.status().session.activeSeq;
            await t.refresh();
            const future=view.querySelectorAll('.future').length;
            const marked=!!view.querySelector('.current');
            el('rewind-undo').click();await until(s.activeSeq);
            const undone=t.status().session.activeSeq;
            b.shell.close();
            SugarCube.Engine.play(S.passage);
            await t.flush();
            const saved=await b.service.saveCurrent();
            return {loaded:loaded.ok,start:s.activeSeq,goal,stats,hit,gate,jumped,future,marked,undone,
                resumed:t.status().session.activeSeq,saved:!!saved.backupId};
        }
        if(mode==='send'){report('send',await execute(send));await finish();return}
        if(mode==='edges'){report('edges',await execute(edges));await finish();return}
        if(mode==='far'){
            report('far',await execute(far));
            report('send',await execute(send));
            await finish();return;
        }
        if(mode==='remote'){
            report('remote',await execute(far));
            report('back',await execute(back));await finish();return;
        }
        if(mode==='receive'){report('receive',await execute(receive));await finish();return}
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
        report('sample',await execute(sample));
        await wait(1400);
        report('capture',await ev(`(async()=>{const t=window.AutoBackup2Rewind;if(!t)return null;await t.flush();const a=t.status();return [a.session?.headSeq,a.pending,a.error,a.cached,slotAttempts]})()`));
        if(mode==='long'){
            report('advance',await execute(advance));
            report('back',await execute(back));
            await finish();return;
        }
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