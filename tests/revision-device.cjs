
const fs=require('fs'),path=require('path'),{createHash}=require('crypto');
module.exports=async({ev,client,pause,action,probe,side,root,profile,version})=>{
 const sample=(process.env.AB_SAMPLE || (()=>{throw Error('Set AB_SAMPLE')})());
 const sha=f=>createHash('sha256').update(fs.readFileSync(f)).digest('hex');
 const assert=require('node:assert/strict');
 const rev=path.basename(profile).split('-').at(-1),dir=path.join(root,path.basename(profile)+'-downloads');
 fs.mkdirSync(dir,{recursive:true});
 const expected=[...require('./rescue-loader.cjs').names,'deadwood-reblooms','deadwood-reblooms-audio','revelation-the-book-of-return','DoLGameUI','AutoBackup-backup-only'];
 assert.ok(probe.api&&!probe.err&&probe.launch===1);
 console.log('stored',probe.stored.length,'runtime',probe.mods.length);
 if(action==='receive')assert.deepEqual(probe.stored,['AutoBackup-backup-only']);
 if(['source','play','layout'].includes(action)){
    assert.deepEqual(probe.stored,expected);
    assert.deepEqual(probe.mods.filter(n=>expected.includes(n)),expected);
 }
 const run=async f=>ev('('+f.toString()+')()');
 const setup=await run(()=>{
 const a=AutoBackup2Backup;
 document.querySelector('#ab2-first-export-panel button:nth-of-type(3)')?.click();
 a.shell.open('backup');
 window.durations=[];new PerformanceObserver(l=>durations.push(...l.getEntries().map(x=>x.duration))).observe({type:'longtask'});
 return a.budget
 });
 console.log(setup);await pause(7000);
 await ev('durations.splice(0);performance.clearResourceTimings();true');await pause(1500);
 const fp=()=>run(async()=>{
    const a=AutoBackup2Backup.game,keys=await a.keys()||[],rows=[];
    for(const k of keys)rows.push([k,Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON._real_stringify(await a.slot(k)))))).join('-')]);
    return [rows,localStorage.getItem(SugarCube.Story.domId+'.saves')];
 });
 const shot=async name=>{
    await pause(350);
    const save=async id=>fs.writeFileSync(path.join(dir,id+'.png'),Buffer.from((await client.send('Page.captureScreenshot',{format:'png'})).data,'base64'));
    await save(name);
    if(name.startsWith('native-')){
        const z=await ev("document.querySelector('#customOverlayContainer').style.zIndex");
        try{
            await ev("document.querySelector('#customOverlayContainer').style.zIndex='2147483645'");
            await pause(150);await save(name+'-panel');
        }finally{await ev("document.querySelector('#customOverlayContainer').style.zIndex="+JSON.stringify(z))}
    }
    if(['preview','mods','table','receive','resume','settings'].includes(name)){
        const z=await ev("document.querySelector('#ab2-shell').style.zIndex");
        try{
            await ev("document.querySelector('#ab2-shell').style.zIndex='2147483645'");
            await pause(150);await save(name+'-panel');
        }finally{await ev("document.querySelector('#ab2-shell').style.zIndex="+JSON.stringify(z))}
    }
 };
 const before=await fp();
 async function done(){
  for(let i=0;i<1300;i++){
   await pause(200);
   if(await ev("document.querySelector('#ab2-operation button:nth-of-type(2)').hidden")){console.log(await ev("document.querySelector('#ab2-operation span').textContent.slice(0,140)"));return}
  }throw Error('timeout')
 }
 async function click(s){console.log('click',s);await ev('document.querySelector('+JSON.stringify(s)+').click()');if(await ev("!document.querySelector('#ab2-operation').hidden"))await done();else await pause(180)}
 async function input(file,commit=true){
  await ev("AutoBackup2Backup.shell.open('restore')");
  const {root:doc}=await client.send('DOM.getDocument',{depth:0});
  const {nodeId}=await client.send('DOM.querySelector',{nodeId:doc.nodeId,selector:'#ab2-import-file'});
  await client.send('DOM.setFileInputFiles',{nodeId,files:[path.resolve(file)]});await done();if(commit)await click('#ab2-import-commit')
 }
 async function download(name){
  const f=path.join(root,path.basename(profile)+'-downloads',name);if(fs.existsSync(f))throw Error('existing');
  await shot(name);const xy=await run(()=>{const b=document.querySelector('#ab2-download');const r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}});
  console.log('hit',xy,await ev('document.elementFromPoint('+xy.x+','+xy.y+')?.id'));
  for(const type of ['mousePressed','mouseReleased'])await client.send('Input.dispatchMouseEvent',{type,...xy,button:'left',clickCount:1});
  await pause(500);console.log('download result',await ev("document.querySelector('#ab2-operation span').textContent"));
  for(let i=0;i<80&&!fs.existsSync(f);i++)await pause(100);
  console.log('browser',name,fs.statSync(f).size,sha(f))
 }
 const stats=()=>run(()=>[SugarCube.State.passage,SugarCube.State.length,SugarCube.State.variables.NPCName?.[0]?.constructor?.name,AutoBackup2Backup.game.allowed()]);
 async function load(id){
  await ev("AutoBackup2Backup.shell.open('library')");await pause(500);
  await click('[data-record="'+id+'"] button.ab2-blue');await pause(500);console.log('loaded',await stats())
 }
 console.log('version',version,'idle',await ev('durations.splice(0)'));
 
 const archive=path.join(root,'A-'+rev+'-downloads','AutoBackup.zip');
 const reset=()=>ev('durations.splice(0);true'),max=()=>ev('Math.max(0,...durations)');
 assert.equal(setup.maxArchiveBytes,536870912);
 if(action==='persist'){
    const config=()=>ev('AutoBackup2Backup.settings().layout');
    const saved=await config();
    assert.equal(saved.sidebar,false);assert.equal(saved.first,'library');
    assert.equal((await stats())[0],'Start');
    assert.ok(await ev("document.querySelector('#ab2-shell-launch').offsetWidth"));
    await click('#ab2-shell-launch');
    assert.ok(await ev("document.querySelector('.ab2-page[data-active=true]').dataset.page==='settings'"));
    await click('#ab2-tab-backup');await click('#ab2-full-export-prepare');await download('AutoBackup.zip');
    await click('#ab2-tab-settings');await click('#ab2-layout-reset');
    const defaults=await config();assert.equal(defaults.sidebar,true);
    await input(archive,false);
    await click('.ab2-cards input[type=checkbox]');await click('#ab2-import-commit');
    assert.deepEqual(await config(),defaults);
    await click('.ab2-cards input[type=checkbox]');await click('#ab2-import-commit');
    assert.deepEqual(await config(),saved);
    assert.deepEqual(await fp(),before);
    console.log('cold start and settings round trip verified',saved);
    return;
 }
 if(action==='layout'){
    const layout=()=>ev('AutoBackup2Backup.settings().layout');
    const change=async (key,v)=>{await ev(`(()=>{const s=document.querySelector('#ab2-${key}');s.value='${v}';s.dispatchEvent(new Event('change',{bubbles:true}));return true})()`);await pause(100)};
    const visible=()=>ev("document.querySelectorAll('#ab2-shell-launch').length===1&&!!document.querySelector('#ab2-shell-launch').offsetWidth");
    const saves=async()=>{
        assert.ok(await run(()=>{const b=[...document.querySelectorAll('#overlayButtons button')].find(x=>x.offsetWidth&&x.textContent.trim()==='存档');if(!b)return false;b.click();return true}));
        await pause(700);
        console.log(await run(()=>[...document.querySelectorAll('#overlayTabs button')].map(b=>[b.textContent,b.offsetWidth,b.classList.contains('tab-selected')])));
    };
    const active=()=>run(()=>document.querySelector('#ab2-native-overlay-host .ab2-page[data-active=true]')?.dataset.page||'original');
    const unique=async()=>assert.deepEqual(await run(()=>{const ids=[...document.querySelectorAll('[id^=ab2-]')].map(n=>n.id);return [ids.filter((v,i)=>ids.indexOf(v)!==i),refs.filter(n=>!n.isConnected).length,document.querySelectorAll('.ab2-page').length]}),[[],0,7]);
    const close='#customOverlayTitle .customOverlayClose';
    assert.equal((await stats())[0],'Start');
    assert.ok(await visible());
    await ev("window.refs=[...document.querySelectorAll('.ab2-page')];true");
    await click('#ab2-shell-launch');await click('#ab2-tab-settings');
    await click('#ab2-layout-reset');
    assert.deepEqual((await layout()).native,['settings']);
    await click('#ab2-main-settings-up');await change('home','library-implicit');
    await click('#ab2-shell-close');await click('#ab2-shell-launch');
    assert.ok(await ev("document.querySelector('#ab2-lib-tab-implicit').classList.contains('active')&&document.querySelectorAll('.ab2-tab')[3].dataset.tab==='settings'"));
    await click('#ab2-tab-settings');await change('home','settings');await shot('settings');
    await input(sample);
    const id=await ev('AutoBackup2Backup.store.list().then(a=>a.find(h=>h.title.includes('+JSON.stringify((process.env.AB_SAMPLE_TITLE || (()=>{throw Error('Set AB_SAMPLE_TITLE')})()))+')).backupId)');
    await click('#ab2-tab-library');await click('#ab2-lib-tab-loaded');
    await load(id);
    const entry=await stats();assert.equal(entry[2],'NamedNPC');
    for(let step=0;step<2;step++){
        assert.ok(await visible());
        const prior=await stats();
        assert.ok(await run(()=>{const a=[...document.querySelectorAll('#passages a.link-internal')].find(x=>x.offsetWidth&&!/导出|导入|删除|存档|保存|重启/.test(x.textContent));if(!a)return false;a.click();return true}));
        await pause(900);console.log('step',await stats());assert.notDeepEqual(await stats(),prior);
    }
    assert.ok(await visible());
    const progressed=await stats(), baseline=await fp();
    await saves();await shot('native-default');
    assert.equal(await active(),'original');
    assert.ok(await ev("document.querySelector('#ab2-native-settings').offsetWidth&&document.querySelector('#saveList').offsetWidth"));
    await click('#ab2-native-settings');await unique();
    for(const k of ['library','restore','backup'])await click('#ab2-map-'+k);
    await click('#ab2-native-library-up');await change('first','library');await click('#ab2-sidebar');
    assert.equal(await visible(),false);
    await shot('native-settings');await click(close);await unique();
    await saves();await shot('native-library');
    assert.equal(await active(),'library');
    assert.deepEqual(await run(()=>[...document.querySelectorAll('#overlayTabs .tab-selected')].map(n=>n.textContent)),['备份库']);
    assert.ok(await ev("document.querySelector('#ab2-native-overlay-host .ab2-table').offsetWidth&&document.querySelector('#ab2-lib-tab-loaded').classList.contains('active')"));
    assert.deepEqual(await run(()=>[...document.querySelectorAll('[data-ab2-page]')].map(n=>n.dataset.ab2Page)),['library','settings','restore','backup']);
    for(const [i,k] of ['restore','backup','settings'].entries()){
        await click('#ab2-native-'+k);await unique();assert.equal(await active(),k);
        await click('#overlayTabs button:nth-of-type('+(i+1)+')');await unique();
        assert.equal(await active(),'original');await pause(300);
        assert.deepEqual(await run(()=>[...document.querySelectorAll('#overlayTabs .tab-selected')].map(n=>n.textContent)),[['存档','导出/载入','云存档'][i]]);
    }
    await click('#ab2-native-library');await pause(500);
    const count=()=>ev('AutoBackup2Backup.store.list().then(a=>a.length)'),old=await count();
    await click('#ab2-loaded-new');await pause(500);assert.equal(await count(),old+1);
    await click('[data-record="'+id+'"] button.ab2-blue');await pause(700);assert.deepEqual(await stats(),entry);
    await click('#ab2-undo');await pause(700);assert.deepEqual(await stats(),progressed);
    await unique();assert.deepEqual((await fp())[0].filter(([k])=>k>0),before[0].filter(([k])=>k>0));
    assert.deepEqual(await fp(),baseline);
    await saves();await click('#ab2-native-settings');await click('#ab2-map-library');
    assert.equal((await layout()).first,'original');
    await click('#ab2-map-library');for(let i=0;i<3;i++)await click('#ab2-native-library-up');
    await change('first','library');await click(close);
    console.log('layout verified',await layout());
    if(side==='B'){
        const expectedLayout=await layout();
        await ev("AutoBackup2Backup.shell.open('settings')");
        await click('#ab2-layout-reset');
        await input(archive);
        assert.deepEqual(await layout(),expectedLayout);
        assert.deepEqual(await fp(),baseline);
        await saves();
        assert.equal(await active(),'library');await unique();
        console.log('Inherited',await run(()=>['#overlayTabs','#ab2-native-overlay-host','.ab2-table'].map(s=>{
            const n=document.querySelector(s),r=n.getBoundingClientRect();
            if(!r.width||!r.height||r.top>=innerHeight)throw Error('hidden '+s);
            return [s,r.x,r.y,r.width,r.height]
        })));
        await click(close);
    }
    await ev("AutoBackup2Backup.shell.open('other')");await click('#ab2-export-log');await download('AutoBackup.jsonl');
    return;
 }
 if(action==='source'){
    const fresh=!(await ev('AutoBackup2Backup.store.list().then(a=>a.length)'));
    if(fresh){await reset();await click('#ab2-copy-slots');console.log('slots-max',await max());await input(sample)}
    const id=await ev('AutoBackup2Backup.store.list().then(a=>a.find(h=>h.title.includes('+JSON.stringify((process.env.AB_SAMPLE_TITLE || (()=>{throw Error('Set AB_SAMPLE_TITLE')})()))+')).backupId)');
    await load(id);assert.ok((await stats())[3]);
    await ev("AutoBackup2Backup.shell.open('backup')");
    if(fresh){await reset();await click('#ab2-save-current');console.log('current-max',await max())}await reset();
    await click('#ab2-full-export-prepare');console.log('pack-max',await max());await download('AutoBackup.zip');
    assert.deepEqual(await fp(),before);
    await ev("AutoBackup2Backup.shell.open('other')");await click('#ab2-export-log');await download('AutoBackup.jsonl');
 }else{
    let outside;
    if(action==='play'){
        await input(sample);
        outside=await ev('AutoBackup2Backup.store.list().then(a=>a.find(h=>h.title.includes('+JSON.stringify((process.env.AB_SAMPLE_TITLE || (()=>{throw Error('Set AB_SAMPLE_TITLE')})()))+')).backupId)');
        await load(outside);
        for(let i=0;i<2;i++){
            await run(()=>[...document.querySelectorAll('#passages a.link-internal')].find(x=>x.offsetWidth&&!/导出|导入|删除|存档|保存|重启/.test(x.textContent))?.click());
            await pause(1000);
        }
    }
    const initial=await fp();
    const beforeSelect=await ev('modUtils.getModLoadController().listModIndexDB()');
    console.log('before file',beforeSelect.slice(0,3));
    await reset();await input(archive,false);console.log('inspect-max',await max());
    if(action==='receive'){
        await click('.ab2-cards>div:nth-child(1) button');
        console.log(await run(()=>[document.querySelector('.ab2-preview')?.innerText,document.querySelector('#ab2-mod-list')?.hidden,document.querySelector('#ab2-import-file').parentNode.innerText.slice(-260)]));
        assert.ok(await run(()=>{const p=document.querySelector('#ab2-import-file').parentNode,items=[...p.querySelectorAll('.ab2-cards>div')].slice(0,3);
            return new Set(items.map(x=>x.offsetTop)).size===1&&items.every(x=>x.innerText.startsWith('原生槽'))&&p.querySelector('.ab2-preview').offsetHeight>0&&!p.innerText.includes('Demo')&&p.querySelector('#ab2-mod-list').hidden}));
        await shot('preview');
        await click('#ab2-details');console.log(await ev("Array.from(document.querySelector('#ab2-mod-list').children).filter(x=>!x.hidden).length"));
        await ev("document.querySelector('#ab2-mod-list').scrollIntoView({block:'start'})");await shot('mods');
        await click('#ab2-builtins');console.log(await ev("Array.from(document.querySelector('#ab2-mod-list').children).filter(x=>!x.hidden).length"));
        await click('#ab2-details');
    }
    if(action==='play'){
        await click('#ab2-import-commit');
        assert.deepEqual(await fp(),initial);
        console.log('B original keys',initial[0].map(r=>r[0]));
        const rows=await ev('AutoBackup2Backup.store.list().then(a=>a.map(h=>[h.title,h.backupId,h.gameTime,h.library]))');
        console.log(rows.map(r=>[r[0],r[2]]));assert.ok(rows.some(r=>r[1]===outside));
        await click('#ab2-tab-library');await pause(400);
        const view=await run(()=>[document.querySelectorAll('.ab2-table th').length,document.querySelectorAll('.ab2-latest').length,document.querySelectorAll('.ab2-clock').length,...['replace','load','remove'].map(x=>document.getElementById('ab2-confirm-'+x).checked)]);
        console.log('table',view);assert.deepEqual(view,[4,1,10,false,false,true]);
        await shot('table');
        await ev("const q=document.querySelector('.ab2-footer input[data-label=每页存档个数]');q.value=5;q.dispatchEvent(new Event('change',{bubbles:true}))");
        await click('.ab2-footer button.ab2-blue:last-of-type');
        assert.equal(await ev("document.querySelector('input[data-label=页码]').value"),'2');
        await click('.ab2-footer button.ab2-blue:first-of-type');
        await ev("q.value=10;q.dispatchEvent(new Event('change',{bubbles:true}))");
        await click('#ab2-confirm-load');await click('#ab2-confirm-load');
        await load(outside);assert.ok(!await ev("document.querySelector('#ab2-undo').hidden"));await click('#ab2-undo');
        const entry=await stats(),seen=new Set();
        for(const [title,id] of rows.filter(x=>/^(当前局|原生槽)/.test(x[0]))){
            if(seen.has(title))continue;
            seen.add(title);console.log('reading',title);await load(id);
            assert.equal((await stats())[2],'NamedNPC');
            assert.equal(await ev("document.querySelector('#ab2-undo').hidden"),false);
            for(let step=0;step<2;step++){
                const prior=await stats();
                assert.ok(await run(()=>{const a=[...document.querySelectorAll('#passages a.link-internal')].find(x=>x.offsetWidth&&!/导出|导入|删除|存档|保存|重启/.test(x.textContent));if(!a)return false;a.click();return true}));
                await pause(900);console.log('step',await stats());assert.notDeepEqual(await stats(),prior);
            }
            await click('#ab2-undo');console.log('undo',await stats());assert.deepEqual(await stats(),entry);
        }
        assert.equal(seen.size,4);
        await click('#ab2-shell-launch');await click('#ab2-tab-library');await pause(500);
        await click('#ab2-loaded-new');await pause(400);
        await click('tr[data-record] .ab2-end button:nth-of-type(2)');await download('AutoBackup.save');
        const fresh=await ev("document.querySelector('tr[data-record]').dataset.record");
        assert.ok(!rows.some(r=>r[1]===fresh));
        const sel='tr[data-record="'+fresh+'"] ';
        await click(sel+'td:nth-child(2) button:first-child');
        await click(sel+'.ab2-star');
        assert.equal(await ev('document.querySelector('+JSON.stringify(sel+'.ab2-red')+').disabled'),true);
        await click(sel+'.ab2-star');
        await click(sel+'.ab2-red'); // controller declines the default deletion confirmation
        assert.ok(await ev('AutoBackup2Backup.store.read('+JSON.stringify(fresh)+').then(x=>!!x.header)'));
        const post=await fp();
        await input(archive);
        assert.deepEqual(await fp(),post);
        assert.ok(await ev('AutoBackup2Backup.store.list().then(rows=>rows.some(h=>h.backupId==='+JSON.stringify(outside)+'))'));
        console.log('repeat, C preserved, native unchanged',post[0].map(r=>r[0]));
        await click('#ab2-tab-other');
        await ev("AutoBackup2Backup.applySettings({profiles:{tiny:{...AutoBackup2Backup.budget,maxArchiveBytes:134217728,page:10,bytes:16777216,document:67108864}},active:'tiny',logging:true})");
        await input(archive,false);
        const msg=await ev("document.querySelector('#ab2-operation span').textContent");
        assert.ok(msg.includes(String(fs.statSync(archive).size))&&msg.includes('134217728'));
        await click('#ab2-tab-other');
        await ev("const profileField=document.querySelector('#ab2-other-budget-full-export select');profileField.value='medium';profileField.dispatchEvent(new Event('change',{bubbles:true}));[...document.querySelectorAll('#ab2-other-budget-full-export button')].find(n=>n.textContent==='激活').click()");await done();
        await click('#ab2-export-log');await download('AutoBackup.jsonl');
        console.log('post-game keys',(await fp())[0].map(r=>r[0]));
    }
    if(action!=='play'){
        assert.deepEqual(await ev('modUtils.getModLoadController().listModIndexDB()'),beforeSelect);
        await click('#ab2-install-mods');
        const installed=await ev('modUtils.getModLoadController().listModIndexDB()');
        console.log('after install',installed.length,installed.slice(-5));
        if(action==='resume')assert.deepEqual(installed,expected);
        else assert.equal(installed.length,23);
        await shot(action);await pause(5500);
    }
 }
};

