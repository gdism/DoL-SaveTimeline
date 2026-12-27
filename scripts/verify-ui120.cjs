'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
module.exports=async({ev,c,wait,report,screen,snap,dir,baseline})=>{
    assert.equal(baseline[2],'827820f6305ae50ac1341fbb13396415ac4d0049942bfe60e1430dbcc8121f0b');
    const run=fn=>ev('('+fn.toString()+')()');
    await run(()=>{
        window.el=k=>document.getElementById('ab2-'+k);
        window.testRewind111=AutoBackup2Rewind;window.testBackup111=AutoBackup2Backup;
        window.state111=SugarCube.State;
        window.go111=async(title,click=false)=>{
            const link=[...document.querySelectorAll('#passages a')].find(x=>x.dataset.passage===title);
            if(click&&!link)return ['unavailable',title,[...document.querySelectorAll('#passages a')].slice(0,12).map(x=>[x.dataset.passage,x.innerText.slice(0,24)])];
            if(click)link.click();else SugarCube.Engine.play(title);
            await new Promise(ok=>setTimeout(ok,350));await testRewind111.flush();
            const s=testRewind111.status().session,h=(await testRewind111.store.headers(s.sessionId))[s.activeSeq-1];
            return [click?'link':'play',state111.passage,state111.variables.location,state111.variables.bus,h.title,h.cnTitle,h.cnLocation];
        };
        window.change111=(id,v)=>{
            const e=el(id);if(typeof v==='boolean')e.checked=v;else e.value=v;e.dispatchEvent(new Event('change'));
        };
        window.scene111=()=>{const l=document.querySelector('.ab2-tl-lane'),v=el('timeline-scroll');
            return [l.dataset.axis,+l.dataset.count,l.children.length,v.scrollLeft,v.scrollTop,v.scrollWidth,v.scrollHeight,
                v.clientWidth,v.clientHeight,el('zoom-reset').textContent,el('fold').value,el('inner-fold').value]};
    });
    const transferSrc=['shared/constants','shared/bytes','shared/graph-codec','rewind/timeline-store','rewind/timeline-transfer'].map(f=>fs.readFileSync('src/'+f+'.js','utf8')).join('\n');
    report('roundtrip111',await ev('(async()=>{'+transferSrc+'\nreturn ('+(async()=>{
        const t=window.testRewind111,store=t.store;
        await t.flush();
        const tr=timelineTransfer(window,store,'ui111',()=>{});
        const original=(await store.list()).find(s=>s.headSeq===35);
        const imported=await tr.unpack(await tr.pack(original),true);
        const id=imported.session.sessionId;
        await tr.insert(imported);
        await store.run(['stepHeaders'],'readwrite',table=>{
            const tab=table('stepHeaders'),q=tab.get([id,1]);
            q.onsuccess=()=>tab.put({...q.result,cnLocation:'hospital',star:true,bookmarkNote:'验证',extra111:42});
        });
        const before=await store.get('steps',[id,1]),headers=await store.headers(id),h=await store.get('stepHeaders',[id,1]);
        const shipped=await tr.unpack(await tr.pack(imported.session));
        const result=[headers.length,h.cnLocation,h.originalLocation,h.star,h.bookmarkNote,h.extra111,
            shipped.rows[0].display.bookmarkNote,before.sha256===shipped.rows[0].sha256];
        await store.remove(id);
        return result;
    }).toString()+')()})()'));
    report('oldHeaders',await run(async()=>{
        const list=await testRewind111.store.list(),result=[];
        for(const s of list.slice(0,3)){
            const id=s.sessionId;
            const read=()=>testRewind111.store.run(['stepHeaders'],'readonly',(table,done)=>{
                const q=table('stepHeaders').getAll(testRewind111.store.range(id));q.onsuccess=()=>done(q.result);
            });
            const before=await read(),heads=await testRewind111.store.headers(id),after=await read();
            const bytes=async()=>Promise.all(heads.map(async h=>{
                const body=await testRewind111.store.get('steps',[id,h.seq]);
                const hash=await crypto.subtle.digest('SHA-256',body.gzBytes);
                return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('')===body.sha256;
            }));
            result.push([before.length,after.length,before.filter(h=>!h.cnLocation).length,after.filter(h=>!h.cnLocation).length,
                before.every((h,i)=>h.star===after[i].star&&h.bookmarkNote===after[i].bookmarkNote),(await bytes()).every(Boolean)]);
        }
        return result;
    }));
    await run(()=>{
        window.obs120=[];
        jQuery(document).on(':passageend.test120',e=>{
            const p=document.querySelector('#passages .passage:last-child');
            obs120.push([SugarCube.State.passage,e.passage?.title,p?.dataset.passage,p?.className,p?.innerText?.length,p&&getComputedStyle(p).opacity,e.content?.nodeName,document.querySelector('#passages')?.lastElementChild?.id]);
        });
    });
    for(const [title,click] of [['Danube Street'],['Forest',true],['Danube Street',true],['Forest',true],['Forest Cutter'],['Forest Cutter Chat',true],['Forest',true],['Forest Mushrooms Pick'],['Forest',true],['Forest Lemon Pick'],['Forest',true]]){
        report('route',await ev('go111('+JSON.stringify(title)+','+!!click+')'));
    }
    report('obs120',await ev('obs120'));
    report('beginUI',await run(async()=>{
        await testRewind111.flush();
        testBackup111.shell.open();testBackup111.shell.selectTab('rewind');await testRewind111.refresh();
        return [scene111(),[...el('overlay-tabs').children].map(x=>x.id),testRewind111.status().session.activeSeq];
    }));
    await wait(450);
    report('audit120',await run(async()=>{
        const t=testRewind111,id=t.status().session.sessionId;
        const read=()=>t.store.run(['stepHeaders'],'readonly',(table,done)=>{
            const q=table('stepHeaders').getAll(t.store.range(id));q.onsuccess=()=>done(q.result);
        });
        const before=await read(),native=IDBDatabase.prototype.transaction;
        let writes=0;
        IDBDatabase.prototype.transaction=function(names,mode,...rest){
            if(this.name==='AutoBackup2.Timeline'&&mode==='readwrite'){writes++;throw Error('unexpected write')}
            return native.call(this,names,mode,...rest)
        };
        let quick,full,copy;
        const audit=async key=>{await el('audit-'+key).onclick();return JSON.parse(el('audit-report').textContent)};
        try{quick=await audit('quick');full=await audit('full')}finally{IDBDatabase.prototype.transaction=native}
        const confirm=window.confirm;
        try{window.confirm=text=>text.startsWith('确认生成独立副本');copy=await audit('copy')}finally{window.confirm=confirm}
        const after=await read();
        window.copy120=copy.副本;
        if(!copy120)throw Error(JSON.stringify(copy));
        for(const h of after){
            const body=await t.store.get('steps',[copy120,h.seq]);
            const src=await t.store.get('steps',[id,h.seq]);
            const bh=await t.store.get('stepHeaders',[copy120,h.seq]);
            if(src.sha256!==body.sha256||h.preview!==bh.preview||h.bookmarkNote!==bh.bookmarkNote||h.star!==bh.star)throw Error('copy mismatch');
        }
        return [writes,quick,full,copy,JSON.stringify(before)===JSON.stringify(after),before.filter(h=>h.preview).length,
            el('rewind-settings').querySelectorAll('details').length,el('filters').open,!!(el('step-info').compareDocumentPosition(el('filters'))&4)];
    }));
    report('preview120',await run(async()=>{
        const t=testRewind111,id=t.status().session.sessionId;
        const h=await t.store.headers(id);
        return h.slice(-10).map(x=>[x.title,x.preview?.length,x.previewSource]);
    }));
    report('settings120',await run(()=>{
        const old=testRewind111.params.anchorInterval;
        const result=[];
        for(const n of [1,64,8,old]){change111('param-anchorInterval',n);result.push([+el('preheat-params').querySelector('input').value,testRewind111.params.anchorInterval])}
        change111('pref-low',60);change111('pref-high',160);
        const cfg=testBackup111.settings().timelineView;
        change111('pref-low',75);change111('pref-high',118);
        return [result,cfg.low,cfg.high];
    }));
    const centre=async()=>{await ev("el('timeline-scroll').scrollIntoView({block:'center'})");await wait(300)};
    await centre();await snap('line');
    await ev("change111('fold','s');change111('fold-count',4);change111('inner-fold','line');change111('scope','all')");
    await wait(350);
    report('merged',await ev("[scene111(),[...document.querySelectorAll('.ab2-tl-lane .group')].map(x=>[x.id,x.dataset.end,x.innerText.slice(0,50)])]"));
    await snap('merged');
    await ev("[...document.querySelectorAll('.ab2-tl-lane .group')].find(x=>x.innerText.includes('森林'))?.click()");
    await wait(300);
    report('sub',await ev("[scene111(),document.querySelectorAll('.ab2-subchain').length]"));await snap('sub');
    await ev("change111('fold','line');change111('scope','near');el('rewind-home').click()");
    await wait(350);await centre();
    report('prejump',await ev('[scene111(),state111.passage,testRewind111.status().session.activeSeq]'));
    const n=await ev('testRewind111.status().session.activeSeq-1');
    const click=async()=>{const [x,y]=await ev("(()=>{const r=el('moment-"+n+"').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()");
        for(const clickCount of [1,2])for(const type of ['mousePressed','mouseReleased'])await c.send('Input.dispatchMouseEvent',{type,x,y,button:'left',clickCount});
        await wait(180);return ev("el('rewind-confirm').open")};
    report('double',await click());await snap('confirm');
    await ev("el('jump-cancel').click()");
    report('cancel',await ev("testRewind111.status().session.activeSeq"));
    if(await click()){
        await ev("el('jump-ok').onclick()");await wait(700);
        report('jump111',await ev("[testRewind111.status().session.activeSeq,state111.passage,el('rewind-ui').firstChild.textContent]"));
        await ev("el('rewind-undo').onclick()");await wait(600);
        report('undo111',await ev("[testRewind111.status().session.activeSeq,state111.passage,el('rewind-ui').firstChild.textContent]"));
    }
    report('copyLoad120',await run(async()=>{
        const t=testRewind111;
        await t.jump(copy120,26);
        const pos=[t.status().session.activeSeq,state111.passage];
        await t.undo();
        return [...pos,t.status().session.activeSeq,state111.passage];
    }));
    await run(async()=>{
        testBackup111.shell.open();testBackup111.shell.selectTab('rewind');
        const old=testRewind111.store.headers;
        window.restore111=()=>testRewind111.store.headers=old;
        window.fixture111=async count=>{
            const data=Array.from({length:count},(_,i)=>({seq:i+1,title:'Forest',cnTitle:'测试场景 '+(i+1),
                cnLocation:['森林','医院','狼穴','购物中心'][Math.floor(i/8)%4],day:450,gameTime:i%2?'03:20':'21:55',capturedAt:1700000000000+1000*i}));
            testRewind111.store.headers=async()=>data;
            const start=performance.now();await testRewind111.refresh();return performance.now()-start;
        };
        window.overlap111=()=>{
            const cards=[...document.querySelectorAll('.ab2-tl-lane button')].map(b=>b.getBoundingClientRect());
            return cards.some((a,i)=>cards.slice(i+1).some(b=>Math.min(a.right,b.right)>Math.max(a.left,b.left)+.1&&Math.min(a.bottom,b.bottom)>Math.max(a.top,b.top)+.1));
        };
        change111('fold','line');change111('map-mode','both');change111('autoMerge',false);change111('autoTurn',false);
        change111('scope','near');change111('inner-fold','s');change111('inner-count',3);
    });
    if(require('../package.json').version==='1.2.1')await require('./verify-ui121.cjs')({ev,c,report,snap,wait});
    for(const count of [65,189,1000,10000]){
        report('fixture-ms',count,await ev('fixture111('+count+')'));
        const result=await run(()=>{
            const m=document.querySelector('.ab2-tools select');
            m.value='none';m.onchange();
            const v=el('timeline-scroll'),start=performance.now();v.scrollLeft=v.scrollWidth*.6;v.onscroll();
            const scroll=performance.now()-start;
            v.dispatchEvent(new WheelEvent('wheel',{ctrlKey:true,deltaY:600,cancelable:true}));
            return [scene111(),scroll,performance.now()-start-scroll,overlap111()];
        });
        report('fixture',count,result);
        assert(!result[3]&&result[0][2]<100);
        await ev("el('zoom-reset').click()");
    }
    await ev("fixture111(65)");
    await centre();
    await run(()=>{
        const tags=[...document.querySelectorAll('button[id^="ab2-filter-"]')].filter(e=>/^ab2-filter-\d+$/.test(e.id));
        for(const k of ['现实','时段 凌晨','时段 夜晚','游戏日'])tags.find(x=>x.textContent.trim().startsWith(k)).click();
        el('rewind-home').click();
    });
    await wait(250);await snap('colors');
    report('styles',await ev("[...document.querySelectorAll('.multicolor')].slice(0,2).map(x=>[x.style.getPropertyValue('--rim'),getComputedStyle(x,'::before').backgroundImage])"));
    report('pixels',await run(()=>{
        const m=el('timeline-map'),data=m.getContext('2d').getImageData(0,0,m.width,m.height).data;
        const hues=[[45,212,191],[245,158,11],[192,132,252],[251,113,133]];
        return [document.querySelectorAll('.multicolor').length,...hues.map(rgb=>{
            let n=0;for(let i=0;i<data.length;i+=4)if(rgb.every((v,j)=>Math.abs(data[i+j]-v)<6))n++;return n;
        })];
    }));
    await ev("change111('fold','s')");await wait(300);await snap('colors-S');
    report('S-pixels',await run(()=>{
        const m=el('timeline-map'),data=m.getContext('2d').getImageData(0,0,m.width,m.height).data;
        return [[45,212,191],[245,158,11],[192,132,252],[251,113,133]].map(rgb=>{
            let n=0;for(let i=0;i<data.length;i+=4)if(rgb.every((v,j)=>Math.abs(data[i+j]-v)<10))n++;return n;
        });
    }));
    for(const [w,h] of [[1440,960],[390,844]]){
        await screen(w,h);await centre();
        for(const f of ['line','s','w','point']){
            await ev("change111('fold','"+f+"');el('rewind-home').click()");await wait(200);
            report('shape111',w,f,await ev('[scene111(),overlap111()]'));await snap('shape-'+w+'-'+f);
        }
        for(const mode of ['slider','map','both']){
            await ev("change111('map-mode','"+mode+"')");
            report('nav',mode,await ev("[el('bird').hidden,el('timeline-slider').hidden]"));
        }
        await centre();
        report('camera120',w,await run(()=>{
            const v=el('timeline-scroll'),m=el('timeline-map'),ctx=m.getContext('2d');
            let rect;const original=ctx.roundRect;
            ctx.roundRect=function(...args){rect=args;return original.apply(this,args)};
            const out=[];
            try{
                for(const z of [.35,.48,.5,.54,.75,1,1.18,1.5,1.74,2.4]){
                    el('zoom-reset').click();v.dispatchEvent(new WheelEvent('wheel',{ctrlKey:true,deltaY:-Math.log(z)/.002,cancelable:true}));
                    v.scrollLeft=v.scrollWidth*.24;v.scrollTop=v.scrollHeight*.31;v.onscroll();
                    const [x,y,a,b]=rect,k=Math.min((m.clientWidth-16)/v.scrollWidth,(m.clientHeight-16)/v.scrollHeight);
                    out.push([z,Math.abs(a/b-v.clientWidth/v.clientHeight),Math.abs(x-(m.clientWidth-v.scrollWidth*k)/2-v.scrollLeft*k),Math.abs(y-(m.clientHeight-v.scrollHeight*k)/2-v.scrollTop*k)]);
                }
            }finally{ctx.roundRect=original;el('zoom-reset').click()}
            return out;
        }));
        const [x,y,mw,mh]=await ev("(()=>{const r=el('timeline-map').getBoundingClientRect();return [r.x,r.y,r.width,r.height]})()");
        const pointer=(type,f)=>c.send('Input.dispatchMouseEvent',{type,x:x+mw*(w===390?.5:f),y:y+mh*(w===390?f:.5),button:'left',buttons:type==='mouseReleased'?0:1,clickCount:1});
        await pointer('mousePressed',.28);await pointer('mouseReleased',.28);await wait(150);
        const at=await ev('scene111()');
        await pointer('mousePressed',.28);await pointer('mouseMoved',.72);await pointer('mouseReleased',.72);await wait(150);
        report('drag111',w,at,await ev('scene111()'));
        const pos=await ev("(()=>{const v=el('timeline-scroll'),m=el('timeline-map'),r=m.getBoundingClientRect();v.scrollLeft=(v.scrollWidth-v.clientWidth)/2;v.scrollTop=(v.scrollHeight-v.clientHeight)/2;v.onscroll();return [r.left+r.width/2,r.top+r.height/2,v.scrollLeft,v.scrollTop]})()");
        for(const type of ['mousePressed','mouseMoved','mouseReleased']){
            const d=type==='mousePressed'?0:8;
            await c.send('Input.dispatchMouseEvent',{type,x:pos[0]+d,y:pos[1]+d,button:'left',buttons:type==='mouseReleased'?0:1,clickCount:1});
        }
        await wait(160);report('diagonal120',w,pos.slice(2),await ev('scene111().slice(3,5)'));
    }
    await screen(1440,960);
    await c.send('Emulation.setDeviceMetricsOverride',{width:1440,height:960,deviceScaleFactor:2,mobile:false});await wait(350);
    report('dense120',await run(()=>{
        change111('merge','place');change111('fold','w');change111('fold-count',2);
        change111('inner-fold','s');change111('inner-count',3);
        const v=el('timeline-scroll'),m=el('timeline-map'),out=[];
        for(const auto of [false,true]){
            change111('autoMerge',auto);if(!auto)change111('scope','all');
            for(const z of [1,1.74,.54,1]){
                el('zoom-reset').click();
                v.dispatchEvent(new WheelEvent('wheel',{ctrlKey:true,deltaY:-Math.log(z)/.002,cancelable:true}));
                out.push([auto,z,scene111()[1],document.querySelectorAll('.ab2-subchain').length,overlap111(),m.width,m.clientWidth,performance.memory?.usedJSHeapSize]);
            }
        }
        change111('autoMerge',false);change111('scope','all');el('zoom-reset').click();return out;
    }));
    await screen(1440,960);
    report('auto111',await run(()=>{
        const v=el('timeline-scroll'),out=[];
        el('filter-clear').click();
        change111('fold','s');change111('merge','place');
        for(const auto of [false,true])for(const merge of [false,true]){
            change111('autoTurn',auto);change111('autoMerge',merge);
            for(const z of [.35,.5,.74,.75,1,1.18,1.19,1.5,2.4]){
                el('zoom-reset').click();const r=v.getBoundingClientRect();
                v.dispatchEvent(new WheelEvent('wheel',{clientX:r.left+80,clientY:r.top+80,ctrlKey:true,deltaY:-Math.log(z)/.002,cancelable:true}));
                out.push([auto,merge,z,scene111()[1],overlap111()]);
            }
        }
        el('zoom-reset').click();change111('autoTurn',false);change111('autoMerge',false);
        return out;
    }));
    await ev("el('filter-clear').click();change111('merge','place');change111('scope','all');change111('fold','s');el('rewind-home').click()");
    for(const mode of ['line','s','w','point']){
        await ev("change111('inner-fold','"+mode+"');el('moment-25').click()");
        await wait(300);await centre();
        const result=await ev("[scene111(),overlap111(),document.querySelectorAll('.ab2-subchain').length]");
        report('inner111',mode,result);assert.equal(result[2],1);assert.equal(result[1],false);
        await snap('inner-'+mode);
        await ev("el('collapse-all').click()");await wait(80);
    }
    await ev("change111('scope','near');change111('inner-fold','s');change111('merge','none');change111('fold','line');el('rewind-home').click();SugarCube.UIBar.stow()");
    await wait(500);await centre();await snap('sidebar-closed');
    await c.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
    const [cx,cy]=await ev("(()=>{const r=el('moment-27').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()");
    const touch=(type,d)=>c.send('Input.dispatchTouchEvent',{type,touchPoints:d===null?[]:d===0?[{x:cx,y:cy,id:0}]:[{x:cx-d,y:cy,id:0},{x:cx+d,y:cy,id:1}]});
    await touch('touchStart',35);
    for(const d of [42,50,60]){await touch('touchMove',d);await wait(80)}
    await touch('touchEnd',null);await wait(450);
    report('pinch111',await ev("[scene111(),el('rewind-confirm').open]"));
    await ev("el('zoom-reset').click();el('rewind-home').click()");await wait(550);
    for(let i=0;i<2;i++){await touch('touchStart',0);await touch('touchEnd',null);await wait(100)}
    report('tap111',await ev("el('rewind-confirm').open"));
    await ev("el('jump-cancel').click();SugarCube.UIBar.unstow()");await wait(550);
    await c.send('Emulation.setTouchEmulationEnabled',{enabled:false});
    await ev("restore111();change111('fold','line');const m111=document.querySelector('.ab2-tools select');m111.value='place';m111.onchange()");

};
