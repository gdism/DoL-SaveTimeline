const timelineFields=['步号与角标','中文场景','所在地点','日期和星期','游戏时刻','累计天数','现实时间','战斗','原始段落','金钱','环境天气','六维状态','衣物异常','书签备注','角色与存档','未来步提示','技术锚点','压缩体积'];
const groupFields=['名称与步数','步号范围','游戏时间跨度','现实时间跨度','特殊标记计数','首尾场景','金钱变化','总压缩体积'];
const timelineDefaults={small:[1,2,3,5,6,7],big:[1,2,3,4,5],merge:'place',axis:'auto',turn:'auto',map:true};
function realStamp(r,full=false){
    if(r.inherited)return '接管自原存档';
    if(!r.capturedAt)return '';
    const d=new Date(r.capturedAt),pad=n=>String(n).padStart(2,'0');
    return '现实 '+(full?d.getFullYear()+'/':'')+pad(d.getMonth()+1)+'/'+pad(d.getDate())+' '+pad(d.getHours())+':'+pad(d.getMinutes())+(full?':'+pad(d.getSeconds()):'');
}
function timelineLines(r,active,full=false){
    return ['#'+r.seq+(r.seq===active?' ◉':'')+(r.kind==='anchor'?' ⚓':'')+
        (r.badgeKind==='protection'?' 🛡️':r.badgeKind==='snapshot'?' 📌':'')+(r.star?' ⭐':''),
        r.cnTitle||r.title,r.cnLocation?'📍 '+r.cnLocation:'',r.gameDate,r.gameTime,'第 '+r.day+' 天',
        realStamp(r,full),r.combat?'⚔️ 战斗中':'',r.title,Number.isFinite(r.money)?'£'+(r.money/100).toFixed(2):'',
        r.envWeather,r.stats,r.clothesAlert?'⚠️ 衣物异常':'',r.bookmarkNote,r.characterInfo,
        r.seq>active?'可前进 / 选新项将覆盖':'',r.kind==='anchor'?'⚓ 完整锚点':'差分步',
        Number.isFinite(r.payloadBytes)?(r.payloadBytes/1024).toFixed(1)+' KB':''];
}
function timelineGroups(rows,active,zoom,mode,expanded=new Set()){
    const groups=[];
    let last;
    for(const r of rows){
        const label=mode==='place'?r.cnLocation:mode==='day'?'第 '+r.day+' 天':
            mode==='title'?r.cnTitle||r.title:mode==='period'&&r.capturedAt?'连续游玩':'';
        const single=!label||zoom>1.18||(zoom>=.75&&Math.abs(r.seq-active)<=5);
        if(single||!last||last.label!==label||last.single||
            (mode==='period'&&Math.abs(r.capturedAt-last.end.capturedAt)>1800000)){
            last={label,single,first:r,items:[]};
            groups.push(last);
        }
        last.items.push(r);
        last.end=r;
    }
    return groups.flatMap(g=>g.items.length>1&&expanded.has(g.first.seq)?
        g.items.map(r=>({first:r,end:r,items:[r],parent:g.first.seq})):g);
}
function groupLines(g,active){
    const {first:a,end:b,items}=g;
    const flags=[['◉',r=>r.seq===active],['🛡️',r=>r.badgeKind==='protection'],['📌',r=>r.badgeKind==='snapshot'],
        ['⭐',r=>r.star],['⚔️',r=>r.combat]].map(([k,f])=>{const n=items.filter(f).length;return n?k+'×'+n:''}).filter(Boolean).join(' ');
    const time=r=>'第 '+r.day+' 天 '+r.gameTime;
    return ['📦 '+g.label+' · 共 '+items.length+' 步','#'+a.seq+' ～ #'+b.seq,time(a)+' ～ '+time(b),
        realStamp(a)+' ～ '+realStamp(b),flags,(a.cnTitle||a.title)+' → '+(b.cnTitle||b.title),
        [a.money,b.money].every(Number.isFinite)?(b.money<a.money?'-':'+')+'£'+(Math.abs(b.money-a.money)/100).toFixed(2):'',
        (items.reduce((s,r)=>s+(r.payloadBytes||0),0)/1024).toFixed(1)+' KB'];
}
function timelineWindow(rows,scroll) {
    const start=Math.max(0,Math.min(rows.length-44,Math.floor(scroll/142)-16));
    return rows.slice(start,start+44);
}
function installTimelineUI(host,t) {
    const doc=host.document, backup=host.AutoBackup2Backup;
    const make=(parent,tag,text,id)=>{
        const el=doc.createElement(tag);
        if(id)el.id='ab2-'+id;
        if(text!==undefined)el.textContent=text;
        parent.appendChild(el);
        return el;
    };
    const root=make(doc.body,'section',undefined,'rewind-ui');
    const notice=make(root,'p','打开时间线可查看最近进度');
    function button(parent,text,id,fn) {
        const el=make(parent,'button',text,id);
        el.type='button';
        el.onclick=async()=>{
            const start=performance.now();
            t.log(id,'click');
            try {await fn(); t.log(id,'done',{durationMs:performance.now()-start});}
            catch(e){notice.textContent=e.message;t.log(id,'failed',{message:e.message});}
        };
        return el;
    }
    button(root,'🛡️ 一键撤回上次远跳/恢复','rewind-undo',async()=>{await t.undo();await refresh()});
    button(root,'刷新 / 重试写入','rewind-refresh',()=>refresh());
    const sessions=make(root,'select');
    sessions.setAttribute('aria-label','存档时间线');
    const bar=make(root,'div'), modes={place:'按地点',day:'按游戏日',title:'按场景',period:'按现实时段',none:'不合并'};
    function select(parent,options){
        const el=make(parent,'select');
        for(const [k,v] of Object.entries(options))make(el,'option',v).value=k;
        return el;
    }
    const merge=select(bar,modes);
    let pref={...timelineDefaults},zoom=1,vertical=false,nodes=[],extent=1,span=1,step=1,turn=1;
    let rows=[],active=0,selected=0,prepared,request=0,hits=[],filters=new Map(),expanded=new Set();
    const area=make(root,'div'),view=make(area,'div',undefined,'timeline-scroll');
    const lane=make(view,'div');
    lane.className='ab2-tl-lane';lane.dataset.lane='0';
    const map=make(area,'canvas',undefined,'timeline-map');
    const query=make(root,'input');
    query.placeholder='场景、地点、第450天、#20 或备注';
    const choices=make(root,'details'),summary=make(choices,'summary','地点、时间和特殊状态'),tags=make(choices,'div');
    const chips=make(root,'div'),count=make(root,'span'),detail=make(root,'p');
    const note=make(root,'input');note.maxLength=120;note.setAttribute('aria-label','书签备注');
    make(doc.head,'style',`
    #ab2-rewind-ui{min-width:0;overflow-wrap:anywhere}
    #ab2-timeline-scroll{position:relative;flex:1;min-width:0;min-height:0;overflow:auto;background:#10151d;touch-action:none;overscroll-behavior:contain;scrollbar-width:none}
    .ab2-tl-lane{position:relative}
    #ab2-timeline-scroll .ab2-tl-lane button{position:absolute;box-sizing:border-box;transform-origin:0 0;background:#1c2736;color:#e0ebf7;border:1px solid #586981;border-radius:8px;margin:0;padding:6px;line-height:19px;font-size:14px;text-align:left;max-width:none;white-space:normal}
    #ab2-timeline-scroll button.group{background:#263448;border-style:double}
    #ab2-timeline-scroll button.current{border:3px solid #559cff;color:#99caff}
    #ab2-timeline-scroll button.selected{outline:2px solid #ffda86;outline-offset:2px}
    #ab2-timeline-scroll button.future{opacity:.68}
    #ab2-timeline-scroll span{display:block;overflow-wrap:anywhere}
    #ab2-timeline-scroll i{position:absolute;display:block;color:#aec6db;pointer-events:none;transform-origin:0 0;border-top:2px solid}
    #ab2-timeline-scroll i:after{content:'▸';position:absolute;right:0;top:-11px}
    #ab2-timeline-map{touch-action:none;cursor:crosshair;background:#10151d}
    #ab2-preheat-params label{display:flex;justify-content:space-between;gap:10px;margin:5px}
    #ab2-preheat-params input{width:10em}
    #ab2-timeline-options label{display:inline-flex;align-items:center;gap:5px;padding:5px}
    `);
    const offset=()=>vertical?view.scrollTop:view.scrollLeft;
    function pan(n){
        view[vertical?'scrollTop':'scrollLeft']=Math.max(0,Math.min(n,extent-span));
    }
    const indexOf=n=>nodes.findIndex(g=>g.first.seq<=n&&n<=g.end.seq);
    function layout(){
        vertical=pref.axis==='y'||pref.axis==='auto'&&((host.innerWidth||1000)<640||host.innerHeight>host.innerWidth||area.clientWidth<580);
        const height=Math.max(300,Math.min(600,(host.innerHeight||800)*.56));
        area.style.cssText='display:flex;margin:10px 0;gap:6px;flex-direction:'+(vertical?'row':'column')+';height:'+height+'px';
        map.style.cssText=vertical?'width:40px;height:100%':'height:44px;width:100%';
        span=vertical?view.clientHeight||height:view.clientWidth||800;
        const cross=vertical?view.clientWidth||320:view.clientHeight||height;
        const tiny=zoom<.48;
        const width=vertical?Math.max(100,Math.min(202,(cross-50)/2/zoom)):208;
        const lines=tiny?1:Math.max(1,pref.small.length,pref.big.length);
        // Reserve wrapping space for timestamps, badges and summaries on narrow screens.
        const h=24+19*(lines+(tiny?0:width<166?3:1));
        const pitch=(vertical?width:h)*zoom+20;
        const fit=Math.max(1,Math.floor((cross-6)/pitch));
        turn=pref.turn==='auto'?fit:pref.turn==='straight'?1:Number(pref.turn)+1;
        step=(vertical?h:width)*zoom+26;
        nodes=timelineGroups(rows,active,zoom,merge.value,expanded);
        extent=Math.ceil(nodes.length/turn)*step+8;
        lane.style[vertical?'height':'width']=extent+'px';
        lane.style[vertical?'width':'height']=Math.max(cross,turn*pitch)+'px';
        lane.dataset.axis=vertical?'y':'x';lane.dataset.count=nodes.length;
        nodes.forEach((g,i)=>{
            const col=Math.floor(i/turn),pos=col%2?turn-1-i%turn:i%turn;
            const main=col*step+12,side=pos*pitch+9;
            Object.assign(g,{i,x:vertical?side:main,y:vertical?main:side,w:width,h,main,
                colors:[...filters.values()].filter(f=>g.items.some(f.test)).map(f=>f.color)});
        });
        drawMap();
    }
    function drawMap(){
        const c=map.getContext?.('2d');if(!c)return;
        const w=map.width=map.clientWidth,h=map.height=map.clientHeight;
        const scale=(vertical?h:w)/extent,band=(vertical?w:h)/turn;
        function rect(x,y,a,b,line=false){
            c[line?'strokeRect':'fillRect'](...(vertical?[y,x,b,a]:[x,y,a,b]));
        }
        if(pref.map)for(const g of nodes){
            const x=Math.floor(g.i/turn)*step*scale,y=(Math.floor(g.i/turn)%2?turn-1-g.i%turn:g.i%turn)*band;
            const current=g.first.seq<=active&&g.end.seq>=active;
            c.fillStyle=g.colors[0]||(current?'#559cff':g.items.some(r=>r.badgeKind)?'#ffc755':'#516888');
            c.globalAlpha=filters.size&&!g.colors.length?.4:1;
            rect(x,y,Math.max(1,step*scale-1),band-1);
            if(current){c.fillStyle='#559cff';rect(x,y,Math.max(3,step*scale),4)}
        }
        c.globalAlpha=1;c.fillStyle=pref.map?'#c2edff42':'#6897c4';c.strokeStyle='#caecff';c.lineWidth=2;
        const a=offset()*scale,b=Math.min(span,extent)*scale;
        rect(a,1,b,(vertical?w:h)-2);rect(a,1,b,(vertical?w:h)-2,true);
    }
    let drag;
    const local=(e,el)=>vertical?e.clientY-el.getBoundingClientRect().top:e.clientX-el.getBoundingClientRect().left;
    const mapPoint=e=>local(e,map)*extent/(vertical?map.clientHeight:map.clientWidth);
    map.onpointerdown=e=>{
        map.setPointerCapture(e.pointerId);
        const p=mapPoint(e);
        drag=p>=offset()&&p<=offset()+span?p-offset():span/2;
        pan(p-drag);
    };
    map.onpointermove=e=>{if(drag!=null)pan(mapPoint(e)-drag)};
    map.onpointerup=map.onpointercancel=()=>{drag=null;t.log('minimap','pan')};
    function render(){
        lane.replaceChildren();
        const start=Math.max(0,Math.min(nodes.length-44,Math.floor(offset()/step)*turn-5));
        for(const g of nodes.slice(start,start+Math.max(44,(Math.ceil(span/step)+1)*turn+5))){
            const r=g.first,big=g.items.length>1,cur=r.seq<=active&&active<=g.end.seq;
            const b=button(lane,undefined,'moment-'+r.seq,()=>{
                if(big){expanded.add(r.seq);layout();focus(cur?active:r.seq)}
                else if(g.parent&&selected===r.seq){expanded.delete(g.parent);layout();focus(r.seq)}
                else focus(r.seq);
            });
            b.className=[cur?'current':r.seq>active?'future':'',selected>=r.seq&&selected<=g.end.seq?'selected':'',big?'group':''].join(' ');
            b.dataset.end=g.end.seq;
            b.style.cssText='left:'+g.x+'px;top:'+g.y+'px;width:'+g.w+'px;min-height:'+g.h+'px;transform:scale('+zoom+')';
            if(g.colors.length){b.style.border='2.5px solid '+g.colors[0];b.style.boxShadow='0 0 7px '+g.colors[0]}
            else if(filters.size)b.style.opacity='.4';
            const lines=big?groupLines(g,active):timelineLines(r,active,true);
            b.title=lines.filter(Boolean).join(' · ')+(g.parent?' · 再点已选步收起':'');
            if(!big)lines[6]=realStamp(r);
            const keys=zoom<.48?[1]:big?pref.big:pref.small;
            const visible=keys.map(k=>lines[k-1]).filter(Boolean);
            if(!visible.length)visible.push(lines[0]);
            for(const line of visible){
                const text=String(line),max=Math.max(6,Math.floor((g.w-20)/14));
                const long=text.length>max && /[一-龥]/.test(text);
                const summary=long && (text===lines[big?5:1]||text===r.bookmarkNote||text===r.characterInfo||zoom<.48);
                make(b,'span',summary?Array.from(text).slice(0,max-1).join('')+'…':text);
            }
            const flags=big?lines[4]:lines[0].slice(('#'+r.seq).length);
            if(g.colors.length||flags&&!keys.includes(big?5:1)){
                const badges=make(b,'strong',keys.includes(big?5:1)?'':flags);
                badges.style.cssText='position:absolute;right:0;top:-11px;background:#111b';
                for(const color of g.colors)make(badges,'b','●').style.color=color;
            }
            const next=nodes[g.i+1];
            if(next){
                const dx=Math.sign(next.x-g.x),dy=Math.sign(next.y-g.y);
                const line=make(b,'i');
                line.style.cssText='left:'+((dx+1)*50)+'%;top:'+((dy+1)*50)+'%;width:'+((dx?(next.x-g.x)*dx-g.w*zoom:(next.y-g.y)*dy-g.h*zoom)/zoom)+'px;transform:rotate('+Math.atan2(dy,dx)+'rad)'+(next.first.seq>active?';border-top-style:dashed;opacity:.55':'');
            }
        }
        // Measure only mounted cards. Expand the pitch when a translated field wraps.
        const measured=Math.max(0,...Array.from(lane.children,b=>b.offsetHeight||0));
        if(measured>(nodes[0]?.h||0)+1){
            const extra=(measured-nodes[0].h)*zoom;
            if(vertical){
                step+=extra;extent=Math.ceil(nodes.length/turn)*step+8;
                lane.style.height=extent+'px';
            }else lane.style.height=Math.max(view.clientHeight||0,turn*(measured*zoom+20))+'px';
            for(const g of nodes){
                const col=Math.floor(g.i/turn),pos=col%2?turn-1-g.i%turn:g.i%turn;
                g.h=measured;g.y+=extra*(vertical?col:pos);
                if(vertical)g.main=g.y;
            }
        }
        for(let i=0;i<lane.children.length;i++){
            const b=lane.children[i],g=nodes[start+i];
            b.style.top=g.y+'px';b.style.minHeight=g.h+'px';
        }
        drawMap();
    }
    function focus(n){
        prepared=null;apply.disabled=true;
        selected=Math.max(1,Math.min(rows.length,n));
        const r=rows[selected-1],g=nodes[indexOf(selected)];
        detail.textContent=r?timelineLines(r,active,true).filter(Boolean).join(' · '):'暂无已落盘步骤';
        note.value=r?.bookmarkNote||'';
        render();
        if(g)pan(g.main+step/2-span/2);
        render();
    }
    function zoomTo(z,p=span/2,cross){
        const group=Math.floor((offset()+p)/step);
        const candidates=nodes.slice(group*turn,group*turn+turn);
        const anchor=candidates.find(g=>cross!=null&&cross>=(vertical?g.x:g.y)&&cross<=(vertical?g.x+g.w*zoom:g.y+g.h*zoom))||candidates[0];
        const n=anchor?.items.find(r=>r.seq===active)?.seq||anchor?.first.seq;
        const fraction=(offset()+p)%step/step;
        zoom=Math.min(2.4,Math.max(.35,z));
        reset.textContent=Math.round(zoom*100)+'%';
        expanded.clear();layout();
        const g=nodes[indexOf(n)];
        render();
        if(g)pan(g.main-12+fraction*step-p);
        render();t.log('zoom','change',{count:Math.round(100*zoom)});
    }
    button(bar,'−','zoom-out',()=>zoomTo(zoom/1.15));
    const reset=button(bar,'100%','zoom-reset',()=>zoomTo(1));
    button(bar,'+','zoom-in',()=>zoomTo(zoom*1.15));
    button(bar,'缩略图 / 滑条','map-mode',()=>{pref.map=!pref.map;drawMap()});
    merge.onchange=()=>{expanded.clear();layout();focus(selected);t.log('merge','change')};
    let timer;
    view.onscroll=()=>{render();clearTimeout(timer);timer=setTimeout(()=>t.log('scroll','settled',{count:Math.floor(offset())}),180)};
    view.onwheel=e=>{
        if(e.ctrlKey){
            const rect=view.getBoundingClientRect();
            zoomTo(zoom*Math.exp(-e.deltaY*.002),local(e,view),vertical?e.clientX-rect.left:e.clientY-rect.top);
            e.preventDefault();
        }else if(!vertical&&extent>span&&e.deltaY){pan(offset()+e.deltaY);e.preventDefault()}
    };
    const points=new Map();
    const distance=([a,b])=>Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);
    view.onpointerdown=e=>{if(e.pointerType==='touch'){points.set(e.pointerId,e);if(e.isTrusted&&points.size===2)for(const id of points.keys())view.setPointerCapture(id)}};
    view.onpointermove=e=>{
        if(!points.has(e.pointerId))return;
        const old=[...points.values()],prior=points.get(e.pointerId);
        points.set(e.pointerId,e);
        if(points.size===2){
            const [a,b]=points.values(),rect=view.getBoundingClientRect();
            zoomTo(zoom*distance([a,b])/Math.max(1,distance(old)),(local(a,view)+local(b,view))/2,
                vertical?(a.clientX+b.clientX)/2-rect.left:(a.clientY+b.clientY)/2-rect.top);
        }else pan(offset()+local(prior,view)-local(e,view));
    };
    view.onpointerup=view.onpointercancel=e=>points.delete(e.pointerId);
    let resize;
    if(host.ResizeObserver)new host.ResizeObserver(()=>{
        host.cancelAnimationFrame(resize);
        resize=host.requestAnimationFrame(()=>{if(area.clientWidth){layout();focus(selected)}});
    }).observe(area);
    async function refresh(id) {
        const ticket=++request;
        t.log('panel','refresh');
        const status=t.status();
        notice.textContent='已捕获 '+(status.session?.headSeq||0)+' · 待写 '+status.pending+' · 已校验 '+(status.session?.persisted||0);
        await t.flush();
        const list=await t.store.list();
        if(ticket!==request)return;
        const live=t.status().session;
        const s=list.find(x=>x.sessionId===(id||live?.sessionId))||list[0];
        const data=s?await t.store.headers(s.sessionId):[];
        if(ticket!==request)return;
        sessions.replaceChildren();
        for(const x of list)make(sessions,'option',(x.character||'进度')+' · '+new Date(x.updatedAt).toLocaleString()+' · '+x.headSeq+' 步').value=x.sessionId;
        if(s)sessions.value=s.sessionId;
        active=s&&s.sessionId===live?.sessionId?live.activeSeq:s?.activeSeq||0;
        rows=data;
        expanded.clear();buildTags();
        focus(active);
        notice.textContent='当前 #'+active+' · 已校验 '+rows.length+' 步 · 待写 '+t.status().pending+(s?.external?' · 外部来源，仅恢复可信内容':'');
        t.warm();
    }
    sessions.onchange=()=>{t.log('session','select');refresh(sessions.value).catch(e=>notice.textContent=e.message)};
    const palette=['#2dd4bf','#f59e0b','#c084fc','#fb7185','#a3e635','#38bdf8'];
    function filter(key,test){
        if(filters.has(key))filters.delete(key);
        else{
            const used=new Set([...filters.values()].map(f=>f.color));
            let i=0,color;
            do{color=palette[i]||'hsl('+((i*137.508)%360)+' 90% 71%)';i++}while(used.has(color));
            filters.set(key,{test,color});
        }
        updateHits();t.log('filter','change',{count:hits.length});
    }
    function updateHits(){
        chips.replaceChildren();
        for(const [key,f] of filters){
            const chip=button(chips,key+' ×','filter-chip-'+chips.children.length,()=>filter(key));
            chip.style.color=f.color;chip.style.border='2px solid '+f.color;
        }
        hits=rows.filter(r=>[...filters.values()].some(f=>f.test(r)));
        count.textContent='共命中 '+hits.length+' 步 ';
        layout();render();
    }
    function buildTags(){
        filters.clear();query.value='';tags.replaceChildren();
        let serial=0;
        function add(key,test){
            button(tags,key,'filter-'+serial++,()=>filter(key,test));
        }
        for(const [title,get] of [['地点',r=>r.cnLocation],['游戏日',r=>'第 '+r.day+' 天'],
            ['时段',r=>r.gameTime&&['凌晨','上午','下午','夜晚'][Math.floor(+r.gameTime.slice(0,2)/6)]]]){
            const counts=new Map();
            for(const r of rows){const key=get(r);if(key)counts.set(key,(counts.get(key)||0)+1)}
            for(const [k,n] of counts)add(title+' '+k+' ('+n+')',r=>get(r)===k);
        }
        for(const g of timelineGroups(rows,active,.5,'period')){
            if(g.first.capturedAt)add(realStamp(g.first)+' #'+g.first.seq,r=>r.seq>=g.first.seq&&r.seq<=g.end.seq);
        }
        add('🛡️ 保护 / 快照',r=>!!r.badgeKind);
        add('⭐ 书签备注',r=>r.star||r.bookmarkNote);
        add('⚔️ 战斗',r=>r.combat);
        add('⚠️ 衣物异常',r=>r.clothesAlert);
        updateHits();
    }
    const clean=text=>text.toLowerCase().replaceAll(' ','');
    const search=button(root,'搜索','rewind-search',()=>{
        const q=clean(query.value.trim());
        if(!q)return;
        const test=r=>/^#?\d+$/.test(q)?r.seq===Number(q.replace('#','')):
            clean([r.title,r.cnTitle,r.cnLocation,r.bookmarkNote,'第'+r.day+'天'].join('|')).includes(q);
        if(!filters.has('搜索 '+q))filter('搜索 '+q,test);
        const hit=rows.find(test);
        if(!hit)throw Error('没有找到该步');
        focus(hit.seq);
    });
    query.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)search.click()};
    button(root,'◀ 上一处','hit-prev',()=>{if(hits.length)focus((hits.findLast(r=>r.seq<selected)||hits.at(-1)).seq)});
    button(root,'下一处 ▶','hit-next',()=>{if(hits.length)focus((hits.find(r=>r.seq>selected)||hits[0]).seq)});
    button(root,'清空筛选','filter-clear',()=>{filters.clear();query.value='';updateHits()});
    async function editBookmark(toggle){
        const r=rows[selected-1];if(!r)return;
        const star=toggle?!r.star:!!note.value||!!r.star,bookmarkNote=note.value.slice(0,120);
        await t.store.bookmark(sessions.value,r.seq,star,bookmarkNote);
        Object.assign(r,{star,bookmarkNote});updateHits();focus(selected);
    }
    button(root,'⭐ 标星 / 取消','star',()=>editBookmark(true));
    button(root,'保存备注','note',()=>editBookmark(false));
    button(root,'◉ 当前步','rewind-home',()=>focus(active));
    button(root,'前一步','rewind-previous-step',()=>focus(selected-1));
    button(root,'后一步','rewind-next-step',()=>focus(selected+1));
    button(root,'准备恢复','rewind-prepare',()=>{
        if(!rows.length)throw Error('请先选择目标步');
        prepared={id:sessions.value,n:selected,gen:t.status().generation};
        apply.disabled=false;
        notice.textContent='将恢复到 #'+selected+'，先保护当前进度。外部链可能执行游戏还原代码，请确认来源可信。';
    });
    const apply=button(root,'确认恢复到此步','rewind-apply',async()=>{
        apply.disabled=true;
        if(!prepared||prepared.gen!==t.status().generation||prepared.id!==sessions.value)throw Error('状态已变化，请重新准备');
        await t.jump(prepared.id,prepared.n);
        await refresh();
    });
    apply.disabled=true;
    const advanced=make(root,'details',undefined,'rewind-advanced');
    make(advanced,'summary','⚙️ 高级选项');
    advanced.ontoggle=()=>t.log('advanced',advanced.open?'open':'close');
    const heat=make(advanced,'div',undefined,'rewind-heat');
    button(heat,'开始预热','preheat-start',()=>t.preheat());
    button(heat,'预热状态','preheat-refresh',()=>notice.textContent='缓存 '+t.status().cached+' 帧');
    button(heat,'取消预热','preheat-cancel',()=>t.cancel());
    const box=make(advanced,'details',undefined,'preheat-params');
    make(box,'summary','回溯参数 · 10 项');
    const inputs={}, labels=['锚点间隔','补帧余量','单次补帧','缓存帧数','缓存字节','重建读取数','重建字节','重建毫秒','预热间隔 ms','忙时等待 ms'];
    const msg=make(box,'p');
    Object.keys(t.params).forEach((k,i)=>{
        const input=inputs[k]=make(make(box,'label',labels[i]),'input',k);
        input.type='number';input.min=1;input.max=AB2_CONSTANTS.BUDGETS.timelineLimits[k];
        input.onchange=()=>t.log('setting','edit',{message:k});
    });
    const depthBox=make(root,'label','原生历史步数（2～100）');
    const depth=make(depthBox,'input',undefined,'native-depth');
    depth.type='number';depth.min=2;depth.max=100;
    const key=AB2_CONSTANTS.STORAGE.localKeys.settings;
    const settings=()=>backup?backup.settings():passiveJSON(host.localStorage.getItem(key)||'{}');
    const options=t.optionsBox=make(root,'details',undefined,'timeline-options');
    make(options,'summary','时间轴布局与显示');
    function change(k,value){
        save({timelineView:{...pref,[k]:value}});
        t.log('timeline-view','saved',{message:k});
        expanded.clear();layout();focus(selected);
    }
    const controls=[];
    for(const [key,label,values] of [['axis','主轴',{auto:'自动',x:'横轴',y:'竖轴'}],
        ['turn','折行',{auto:'自动',straight:'单直线',1:'1 格一拐',2:'2 格一拐',3:'3 格一拐',4:'4 格一拐'}],
        ['merge','默认合并',modes]]){
        const el=select(make(options,'label',label),values);
        el.onchange=()=>change(key,el.value);
        controls.push(()=>el.value=pref[key]);
    }
    for(const [key,labels] of [['map',['默认显示缩略图']],['small',timelineFields],['big',groupFields]]){
        make(options,'p',key==='small'?'小格子':key==='big'?'大格子':'导航');
        labels.forEach((label,i)=>{
            const el=make(make(options,'label',label),'input',undefined,'view-'+key+'-'+(i+1));
            el.type='checkbox';
            controls.push(()=>el.checked=key==='map'?pref.map:pref[key].includes(i+1));
            el.onchange=()=>change(key,key==='map'?el.checked:labels.map((_,n)=>n+1)
                .filter(n=>n===i+1?el.checked:pref[key].includes(n)));
        });
    }
    function sync(cfg){
        pref={...timelineDefaults,...cfg.timelineView};
        for(const k of ['small','big']){
            pref[k]=Array.isArray(pref[k])?[...new Set(pref[k].filter(n=>Number.isInteger(n)&&n>0&&n<=(k==='small'?18:8)))]:timelineDefaults[k];
        }
        if(!['straight','auto','1','2','3','4'].includes(pref.turn))pref.turn='auto';
        merge.value=pref.merge;
        for(const fn of controls)fn();
        t.configure({...AB2_CONSTANTS.BUDGETS.timeline,...cfg.timeline});
        for(const k in inputs)inputs[k].value=t.params[k];
        if(cfg.maxStates&&!host.SugarCube.State.variables?.ironmanmode)t.setDepth(cfg.maxStates);
        depth.value=host.SugarCube.Config.history.maxStates;
    }
    function save(patch){
        const cfg={profiles:{},active:'medium',...settings(),...patch};
        if(backup)backup.applySettings(cfg,true);
        else {sync(cfg);host.localStorage.setItem(key,wireJSON(cfg))}
    }
    depth.onchange=()=>{
        try{t.setDepth(+depth.value);save({maxStates:+depth.value});t.log('depth','saved')}
        catch(e){depth.value=host.SugarCube.Config.history.maxStates;host.alert(e.message)}
    };
    button(box,'保存参数','rewind-save',()=>{
        try {const timeline=Object.fromEntries(Object.entries(inputs).map(([k,v])=>[k,+v.value]));
            t.configure(timeline);save({timeline});msg.textContent='已保存';}
        catch(e){msg.textContent=e.message;throw e}
    });
    button(box,'重置为 medium','rewind-reset',()=>{save({timeline:AB2_CONSTANTS.BUDGETS.timeline});msg.textContent='已重置'});
    try{sync(settings())}catch(e){msg.textContent=e.message}
    t.depthBox=depthBox;
    t.refresh=()=>refresh().catch(e=>notice.textContent=e.message);
    if(backup){
        backup.service.onSettingsChange(sync);
        backup.shell.relocate();
        backup.shell.configure(backup.settings().layout);
    }else{
        const panel=make(doc.body,'dialog');
        panel.style.cssText='background:#181818;color:#eee;width:min(90vw,900px)';
        panel.appendChild(root);
        let preparedURL;
        const download=button(panel,'准备运行日志','rewind-log',async()=>{
            if(preparedURL){
                const a=make(panel,'a');
                a.download='AutoBackup.jsonl';a.href=preparedURL;a.click();a.remove();
                const url=preparedURL;preparedURL=null;setTimeout(()=>URL.revokeObjectURL(url),30000);
                download.textContent='准备运行日志';return;
            }
            const data=(await t.standalone.list()).map(r=>wireJSON(r)+'\n');
            preparedURL=URL.createObjectURL(new Blob(data,{type:'application/x-ndjson'}));
            download.textContent='点击下载';
        });
        button(panel,'关闭','rewind-close',()=>panel.close());
        const launch=button(doc.body,'时间线','rewind-launch',()=>{panel.showModal();return refresh()});
        launch.style.cssText='position:fixed;bottom:12px;right:12px;z-index:9999';
    }
}
