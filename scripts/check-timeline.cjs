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
const pkg=mode==='seed'?'1.0.0':version;
const packageId=profile==='combined'?'SaveTimeline':'SaveTimeline-'+profile;
files.push(path.resolve('build',pkg,(pkg===version?packageId:'AutoBackup-'+profile)+'-'+pkg+'.mod.zip'));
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
                  if(['saves','details'].includes(this.name)){
                      if(${mode==='seed'} && window.seedSlot){
                          if(k==='delete' && args[0]===window.seedSlot)return;
                          if(k==='add' && args[0]?.slot===window.seedSlot)return orig.apply(this,args);
                      }
                      slotAttempts++;throw Error('native slot blocked')}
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
        if(mode==='component'){
            const source=['shared/constants','shared/graph-codec','rewind/rewind-ui'].map(f=>fs.readFileSync('src/'+f+'.js','utf8')).join('\n');
            await c.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:false});
            await ev(`(async()=>{
                ${source}
                const session={sessionId:'fixture',activeSeq:104,headSeq:200,updatedAt:Date.now()};
                const rows=Array.from({length:200},(_,i)=>({seq:i+1,day:450,gameTime:'17:56',title:'Forest',cnTitle:'森林入口',
                    cnLocation:['森林','学校','孤儿院'][Math.floor(i/10)%3],capturedAt:Date.now(),star:i===55}));
                const t={store:{list:async()=>[session],headers:async()=>rows},params:AB2_CONSTANTS.BUDGETS.timeline,
                    status:()=>({session,generation:1,pending:0}),flush:async()=>{},warm(){},configure(){},log(){}};
                installTimelineUI({document,ResizeObserver,innerWidth:390,innerHeight:844,
                    cancelAnimationFrame:window.cancelAnimationFrame.bind(window),requestAnimationFrame:window.requestAnimationFrame.bind(window),
                    SugarCube:{State:{variables:{}},Config:{history:{maxStates:5}}},localStorage:{getItem:()=>null}},t);
                document.querySelector('dialog').showModal();
                await t.refresh();
                window.m=document.querySelector('canvas');window.v=document.querySelector('#ab2-timeline-scroll');
            })()`);
            await wait(500);
            const [x,y,h]=await ev("(()=>{m.scrollIntoView({block:'center'});const r=m.getBoundingClientRect();return [r.x+10,r.y,r.height]})()");
            const mouse=(type,f)=>c.send('Input.dispatchMouseEvent',{type,x,y:y+h*f,button:'left',buttons:type==='mouseReleased'?0:1,clickCount:1});
            const scroll=async()=>{await wait(200);return ev('v.scrollTop')};
            const start=await scroll();
            await mouse('mousePressed',.15);await mouse('mouseReleased',.15);const jump=await scroll();
            await mouse('mousePressed',.15);await mouse('mouseMoved',.7);await mouse('mouseReleased',.7);
            const end=await scroll();
            report('component',start,jump,end,await ev('[m.width,m.height,v.clientWidth,v.scrollWidth]'));
            fs.writeFileSync(path.join(dir,'component.png'),Buffer.from((await c.send('Page.captureScreenshot',{format:'png'})).data,'base64'));
            assert(jump!==start&&end>jump+500);
            return;
        }
        await load();
        const inventory=()=>ev('modUtils.getModLoadController().listModIndexDB()');
        let installed=await inventory();
        const small=label.startsWith('B');
        const order=small?[27]:Array.from({length:28},(_,i)=>i).filter(i=>i!==25||!process.env.AB_BASELINE);
        for(const i of order.slice(installed.length)){
            if(i===27 && mode==='seed'){
                assert.equal(label,'A53');
                fs.writeFileSync(path.join(dir,'seed.once'),'1',{flag:'wx'});
                report('seed',await ev(`(async()=>{
                    SugarCube.Save.deserialize((await (await fetch('sample')).text()).trim());
                    const ok=[]; if((await idb.getSaveDetails()).length)throw Error('not empty');
                    try{for(const n of [1,2,4]){
                        window.seedSlot=n;
                        ok.push(await idb.saveState(n));
                    }}finally{delete window.seedSlot}
                    return [ok,slotAttempts,(await idb.getSaveDetails()).map(r=>r.slot)]
                })()`));
            }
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
                if(info.name!=='${packageId}'||info.version!=='${version}')throw Error('identity');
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
        if(mode==='ui111'||mode==='ui120'){
            const prior=fs.readFileSync(path.join(root,'1.1.0',label,'checks.jsonl'),'utf8').trim().split('\n').map(s=>JSON.parse(s));
            assert.deepEqual(baseline,prior.find(x=>x[1]==='before')[2]);
            const [oldId,oldHashes]=prior.find(x=>x[1]==='old')[2];
            const screen=async(width,height)=>{
                await c.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});await wait(400);
            };
            const snap=async label=>{
                await wait(250);
                const file=path.join(dir,label+'-'+Date.now()+'.png');
                fs.writeFileSync(file,Buffer.from((await c.send('Page.captureScreenshot',{format:'png'})).data,'base64'));
                report('image',file);
            };
            await screen(1440,960);
            const old=await ev(`(async()=>{
                const t=AutoBackup2Rewind,id='${oldId}',heads=await t.store.headers(id);
                const hashes=[];
                for(const r of heads){
                    const row=await t.store.get('steps',[id,r.seq]);
                    const sha=await crypto.subtle.digest('SHA-256',row.gzBytes);
                    hashes.push([...new Uint8Array(sha)].map(x=>x.toString(16).padStart(2,'0')).join(''));
                }
                return [heads.length,hashes,heads.some(h=>'gzBytes' in h),(await indexedDB.databases()).find(x=>x.name==='AutoBackup2.Timeline')?.version]
            })()`);
            assert.deepEqual(old[1],oldHashes);report('migration',old[0],old[2],old[3]);
            if(label==='A53'&&process.env.AB_CONFIRM_ADULT==='yes'){
                report('welcome',await ev(`(()=>{
                    const box=[...document.querySelectorAll('label')].find(l=>/我确定我已年满|已满十八|年满十八|满18岁|18 years of age/.test(l.textContent))?.querySelector('input');
                    const enter=[...document.querySelectorAll('button')].find(b=>/^(进入游戏|Enter)$/.test(b.textContent.trim()));
                    if(box&&enter){if(!box.checked)box.click();enter.click();return true}
                    return [...document.querySelectorAll('label')].filter(l=>l.textContent.includes('岁')).map(l=>l.textContent.slice(0,40));
                })()`));await wait(700);
            }
            if(label==='A53'){
                report('framework-info',await ev(`(()=>{
                    const box=[...document.querySelectorAll('label')].find(l=>/已阅读并理解上述说明/.test(l.textContent))?.querySelector('input');
                    const ok=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='我已知晓');
                    if(box&&ok){if(!box.checked)box.click();ok.click();return true}
                    return document.querySelector('#ui-dialog')?.innerText?.slice(0,60)
                })()`));await wait(800);
            }
            await ev(`[...document.querySelectorAll('#ab2-first-export-panel button')].find(b=>b.textContent==='暂不')?.click()`);
            await ev(`SugarCube.UIBar?.unstow?.()`);
            await wait(350);
            report('persisted',await ev("AutoBackup2Backup.settings().timelineView?.small"));
            report('start',await ev("document.querySelector('#ab2-shell-launch')?.previousElementSibling?.textContent"));
            await snap('start');
            if(mode==='ui120')await ev("(()=>{const el=document.getElementById('ab2-param-anchorInterval');el.value=8;el.onchange()})()");
            report('sample',await execute(sample));await wait(800);
            await ev(`SugarCube.UIBar?.unstow?.();document.getElementById('ab2-shell-launch')?.scrollIntoView({block:'nearest'})`);
            await wait(500);
            await snap('loaded');
            report('before-route',await ev(`[document.body.innerText.includes('Corrupted variables'),document.querySelector('#ab2-shell-launch')?.getBoundingClientRect().width]`));
            try{await require(mode==='ui120'?'./verify-ui120.cjs':'./verify-ui111.cjs')({ev,c,wait,report,screen,snap,dir,baseline})}
            finally{await finish()}
            return;
        }
        if(mode==='ui110'){
            const prior=fs.readFileSync(path.join(dir,'checks.jsonl'),'utf8').trim().split('\n').map(s=>JSON.parse(s));
            assert.deepEqual(baseline,prior.find(x=>x[1]==='before')[2]);
            const [oldId,oldHashes]=prior.find(x=>x[1]==='old')[2];
            const screen=async(width,height)=>{
                await c.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});await wait(400);
            };
            const snap=async label=>{
                await wait(250);
                const file=path.join(dir,label+'-'+Date.now()+'.png');
                fs.writeFileSync(file,Buffer.from((await c.send('Page.captureScreenshot',{format:'png'})).data,'base64'));
                report('image',file);
            };
            await screen(1440,960);
            const old=await ev(`(async()=>{
                const t=AutoBackup2Rewind,id='${oldId}',heads=await t.store.headers(id);
                const hashes=[];
                for(const r of heads){
                    const row=await t.store.get('steps',[id,r.seq]);
                    const sha=await crypto.subtle.digest('SHA-256',row.gzBytes);
                    hashes.push([...new Uint8Array(sha)].map(x=>x.toString(16).padStart(2,'0')).join(''));
                }
                return [heads.length,hashes,heads.some(h=>'gzBytes' in h),(await indexedDB.databases()).find(x=>x.name==='AutoBackup2.Timeline')?.version]
            })()`);
            assert.deepEqual(old[1],oldHashes);report('migration',old[0],old[2],old[3]);
            if(label==='A53'&&process.env.AB_CONFIRM_ADULT==='yes'){
                report('welcome',await ev(`(()=>{
                    const box=[...document.querySelectorAll('label')].find(l=>/我确定我已年满|已满十八|年满十八|满18岁|18 years of age/.test(l.textContent))?.querySelector('input');
                    const enter=[...document.querySelectorAll('button')].find(b=>/^(进入游戏|Enter)$/.test(b.textContent.trim()));
                    if(box&&enter){if(!box.checked)box.click();enter.click();return true}
                    return [...document.querySelectorAll('label')].filter(l=>l.textContent.includes('岁')).map(l=>l.textContent.slice(0,40));
                })()`));await wait(700);
            }
            if(label==='A53'){
                report('framework-info',await ev(`(()=>{
                    const box=[...document.querySelectorAll('label')].find(l=>/已阅读并理解上述说明/.test(l.textContent))?.querySelector('input');
                    const ok=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='我已知晓');
                    if(box&&ok){if(!box.checked)box.click();ok.click();return true}
                    return document.querySelector('#ui-dialog')?.innerText?.slice(0,60)
                })()`));await wait(800);
            }
            await ev(`[...document.querySelectorAll('#ab2-first-export-panel button')].find(b=>b.textContent==='暂不')?.click()`);
            await ev(`SugarCube.UIBar?.unstow?.()`);
            await wait(350);
            report('persisted',await ev("AutoBackup2Backup.settings().timelineView?.small"));
            report('start',await ev("document.querySelector('#ab2-shell-launch')?.previousElementSibling?.textContent"));
            await snap('start');
            report('sample',await execute(sample));await wait(800);
            await ev(`SugarCube.UIBar?.unstow?.();document.getElementById('ab2-shell-launch')?.scrollIntoView({block:'nearest'})`);
            await wait(500);
            await snap('loaded');
            report('before-route',await ev(`[document.body.innerText.includes('Corrupted variables'),document.querySelector('#ab2-shell-launch')?.getBoundingClientRect().width]`));
            report('steps',await execute(async()=>{
                const t=AutoBackup2Rewind,S=SugarCube.State;
                await t.flush();
                for(let i=0;i<40;i++){
                    S.variables.location=i<16?'forest':i<26?'school':'orphanage';
                    SugarCube.Engine.play(S.passage);await t.flush();
                }
                for(let i=0;i<6;i++)SugarCube.Engine.backward();
                await t.flush();
                const s=t.status().session,h=await t.store.headers(s.sessionId);
                return [s.activeSeq,h.length,[...new Set(h.map(r=>r.cnLocation))],h.at(-1).gameDate,h.at(-1).cnTitle,slotAttempts]
            }));
            await wait(500);
            await ev(`SugarCube.UIBar?.unstow?.();document.getElementById('ab2-shell-launch')?.scrollIntoView({block:'nearest'})`);
            await wait(500);
            report('sidebar',await ev("document.querySelector('#ab2-shell-launch')?.previousElementSibling?.textContent"));
            await snap('sidebar');
            report('adjacency',await ev(`(()=>{const b=document.getElementById('ab2-shell-launch'),a=b.previousElementSibling;
                return [document.querySelectorAll('#ab2-shell-launch').length,b.offsetWidth,a.offsetWidth,b.getBoundingClientRect().top-a.getBoundingClientRect().bottom]})()`));
            await ev(`(async()=>{
                const b=AutoBackup2Backup;
                b.shell.open();b.shell.selectTab('rewind');await AutoBackup2Rewind.refresh();
                window.el=k=>document.getElementById('ab2-'+k);
                window.statusUI=()=>{
                    const l=document.querySelector('.ab2-tl-lane'),v=el('timeline-scroll'),m=el('timeline-map');
                    const cards=[...l.querySelectorAll('button')];
                    return [l.dataset.axis,l.dataset.count,cards.length,el('zoom-reset').textContent,
                        v.clientWidth,v.clientHeight,v.scrollLeft,v.scrollTop,m.width,m.height,
                        cards.filter(x=>x.classList.contains('group')).map(x=>x.dataset.end),
                        [...new Set(cards.map(x=>x.style.borderColor))],el('rewind-advanced').open,
                        cards.filter(x=>x.classList.contains('current')).map(x=>x.id),
                        cards.filter(x=>x.offsetHeight>parseFloat(x.style.minHeight)+2).length];
                }
            })()`);
            const state=async name=>{await wait(350);const s=await ev('statusUI()');report(name,s);return s};
            await state('wide');await snap('wide');
            report('shape',await ev(`[...document.querySelectorAll('.ab2-tl-lane button')].map(b=>[b.id,b.dataset.end,b.offsetLeft,b.offsetTop,b.offsetWidth,b.offsetHeight])`));
            report('bookmark',await execute(async()=>{
                const t=AutoBackup2Rewind,s=t.status().session,id=s.sessionId,n=s.activeSeq;
                const before=await t.store.get('steps',[id,n]);
                await t.store.bookmark(id,n,true,'验证');
                const head=(await t.store.headers(id))[n-1];
                const after=await t.store.get('steps',[id,n]);
                await t.store.bookmark(id,n,false,'');
                return [head.star,head.bookmarkNote==='验证',before.sha256===after.sha256];
            }));
            report('group-open',await ev("document.querySelector('.ab2-tl-lane .group').click();statusUI()[1]"));
            report('group-close',await ev("document.querySelector('.ab2-tl-lane button.selected').click();statusUI()[1]"));
            await ev("el('rewind-home').click()");
            await ev(`[...document.querySelectorAll('#ab2-rewind-ui details button')].filter(x=>/地点 (森林|学校)/.test(x.textContent)).forEach(x=>x.click())`);
            await state('colors');await snap('colors');
            const wheel=delta=>ev(`el('timeline-scroll').dispatchEvent(new WheelEvent('wheel',{deltaY:${delta},ctrlKey:true,clientX:720,clientY:340,cancelable:true}))`);
            await wheel(200);await state('overview');await snap('overview');
            await wheel(-350);await state('detail');
            await ev(`(()=>{
                const elv=el('timeline-scroll');
                const fire=(type,id,x)=>elv.dispatchEvent(new PointerEvent(type,{pointerId:id,pointerType:'touch',clientX:x,clientY:300,bubbles:true}));
                fire('pointerdown',1,500);fire('pointerdown',2,900);fire('pointermove',2,650);fire('pointerup',2,650);fire('pointerup',1,500)
            })()`);await state('pinch');
            await ev("el('zoom-reset').click()");await screen(390,844);await state('narrow');await snap('narrow');
            report('rects',await ev(`[...document.querySelectorAll('.ab2-tl-lane button')].map(b=>[b.offsetLeft,b.offsetTop,b.offsetWidth,b.offsetHeight])`));
            const [x,y,h]=await ev("(()=>{const m=el('timeline-map');m.scrollIntoView({block:'center'});const r=m.getBoundingClientRect();return [r.x+10,r.y,r.height]})()");
            const mouse=(type,f)=>c.send('Input.dispatchMouseEvent',{type,x,y:y+h*f,button:'left',buttons:type==='mouseReleased'?0:1,clickCount:1});
            report('hitTarget',await ev(`document.elementFromPoint(${x},${y+h*.16})?.outerHTML.slice(0,130)`));
            await mouse('mousePressed',.16);await mouse('mouseReleased',.16);await state('clickMap');
            await mouse('mousePressed',.16);await mouse('mouseMoved',.7);await mouse('mouseReleased',.7);await state('dragMap');await snap('dragged');
            await ev(`el('rewind-advanced').open=true;el('rewind-advanced').scrollIntoView();el('view-small-4').click()`);
            await state('advanced');await snap('advanced');
            report('options',await ev(`[el('view-small-4').checked,AutoBackup2Backup.settings().timelineView?.small,el('rewind-advanced').contains(el('rewind-heat')),document.querySelectorAll('#ab2-preheat-params input').length]`));
            await screen(1440,960);
            await ev(`(()=>{const b=AutoBackup2Backup,cfg=b.settings();b.shell.close();b.applySettings({...cfg,layout:{...cfg.layout,native:['settings','library']}},true);[...document.querySelectorAll('#overlayButtons button')].find(b=>b.textContent.trim()==='存档')?.click()})()`);
            await wait(500);
            const bounds=()=>ev(`['overlayTabs','customOverlayContent','customOverlayTitle'].map(id=>{const r=document.getElementById(id)?.getBoundingClientRect();return [id,r?.left,r?.right]})`);
            report('bounds',await bounds());await snap('native');
            await screen(390,844);report('bounds-mobile',await bounds());await snap('native-mobile');
            for(const width of [390,1440]){
                await screen(width,width===390?844:960);
                for(const n of [0,1,2,7]){
                    await ev(`(()=>{const b=AutoBackup2Backup,cfg=b.settings();
                        b.applySettings({...cfg,layout:{...cfg.layout,native:['settings','library','backup','restore','rewind','other','help'].slice(0,${n})}},true)})()`);
                    await wait(160);
                    report('mapping',width,n,await bounds(),await ev(`[document.querySelectorAll('#overlayTabs [data-ab2-page]').length,document.querySelector('#overlayTabs').scrollWidth-document.querySelector('#overlayTabs').clientWidth]`));
                    if(n===7)await snap('all-'+width);
                }
            }
            await finish();return;
        }
        report('sample',await execute(sample));
        await wait(1400);
        report('capture',await ev(`(async()=>{const t=window.AutoBackup2Rewind;if(!t)return null;await t.flush();const a=t.status();return [a.session?.headSeq,a.pending,a.error,a.cached,slotAttempts]})()`));
        if(mode==='v1'){
            assert.equal(baseline[0],3);
            report('old',await execute(async()=>{
                const t=AutoBackup2Rewind;
                for(let i=0;i<18;i++){SugarCube.Engine.play(SugarCube.State.passage);await t.flush()}
                const s=t.status().session;
                const hashes=[];
                for(let i=1;i<=s.headSeq;i++)hashes.push((await t.store.get('steps',[s.sessionId,i])).sha256);
                return [s.sessionId,hashes]
            }));
            await finish();return;
        }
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