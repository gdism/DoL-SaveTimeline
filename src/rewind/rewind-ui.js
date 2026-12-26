function localPoint(el,x,y){
    const rect=el.getBoundingClientRect();
    return [(x-rect.left)*el.clientWidth/rect.width,(y-rect.top)*el.clientHeight/rect.height];
}
function stepIdentity(r){
    return JSON.stringify([r.sessionId,r.seq,r.title,r.capturedAt,r.payloadBytes,r.kind,r.day,r.gameTime]);
}
function timelinePreferences(saved){
    const p={...timelineDefaults,...saved};
    if(!saved?.fold&&/^[1-4]$/.test(saved?.turn)){
        p.fold='s';p.count=Number(saved.turn)+1;
    }
    if(!saved?.navigation&&saved?.map===false)p.navigation='slider';
    for(const [k,allowed] of Object.entries({fold:['line','s','w'],inner:['line','s','w'],navigation:['both','map','slider'],
        merge:['place','title','period','day','none'],axis:['auto','x','y']}))
        if(!allowed.includes(p[k]))p[k]=timelineDefaults[k];
    for(const k of ['count','innerCount'])p[k]=foldCount(+p[k]||timelineDefaults[k]);
    for(const k of ['autoTurn','autoMerge','overview'])p[k]=p[k]===true;
    return p;
}
function colorBands(colors){
    return colors.map((color,i)=>color+' '+i*100/colors.length+'% '+(i+1)*100/colors.length+'%').join(',');
}
function birdColors(ctx,nodes,k,vertical,active,filtered){
    const bins=new Map();
    for(const g of nodes){
        const current=g.first.seq<=active&&g.end.seq>=active;
        const w=Math.max(1,g.w*k),h=Math.max(1,g.h*k);
        if(g.colors.length){
            const x=Math.floor(g.x*k),y=Math.floor(g.y*k),key=x+','+y;
            if(!bins.has(key))bins.set(key,{x,y,w,h,colors:new Set()});
            for(const color of g.colors)bins.get(key).colors.add(color);
        }else{
            ctx.fillStyle=current?'#559cff':g.items.some(r=>r.badgeKind)?'#ffc755':g.items.length>1?'#65b9b7':'#69839d';
            ctx.globalAlpha=filtered?.4:1;
            ctx.fillRect(g.x,g.y,w/k,h/k);
        }
    }
    ctx.globalAlpha=1;
    for(const {x,y,w,h,colors} of bins.values()){
        const across=w>=h&&w>=colors.size||h<colors.size&&vertical;
        const size=Math.max(1,(across?w:h)/colors.size);
        let i=0;
        for(const color of colors){
            ctx.fillStyle=color;
            const start=Math.round(i*size),length=Math.round(++i*size)-start;
            if(across)ctx.fillRect((x+start)/k,y/k,length/k,h/k);
            else ctx.fillRect(x/k,(y+start)/k,w/k,length/k);
        }
    }
}
function birdTransform(w,h,W,H){
    const scale=Math.min((w-16)/W,(h-16)/H);
    return {scale,x:(w-W*scale)/2,y:(h-H*scale)/2};
}
function chainEdge(a,b,vertical){
    const p=[a.x+a.w/2,a.y+a.h/2],q=[b.x+b.w/2,b.y+b.h/2];
    const dx=q[0]-p[0],dy=q[1]-p[1];
    if(a.parent!==b.parent&&dx&&dy){
        const k=vertical?1:0;
        p[k]+=(vertical?a.h:a.w)/2;q[k]-=(vertical?b.h:b.w)/2;
        const m=(p[k]+q[k])/2;
        return [p,vertical?[p[0],m]:[m,p[1]],vertical?[q[0],m]:[m,q[1]],q];
    }
    const cut=g=>.5/Math.max(Math.abs(dx)/g.w,Math.abs(dy)/g.h);
    return [[p[0]+dx*cut(a),p[1]+dy*cut(a)],[q[0]-dx*cut(b),q[1]-dy*cut(b)]];
}
function chainGeometry(groups,pref,n,vertical,width,height,expanded){
    const base=foldedChain(groups,pref.fold,n,vertical,width,height);
    const nodes=[],frames=[];
    let shift=0,right=0,radius=0;
    function include(g){
        radius=Math.max(radius,Math.abs(g.side)+g.si/2);
        right=Math.max(right,g.main+g.ma/2);
    }
    for(const [i,g] of base.entries()){
        const key=g.first.seq+'-'+g.end.seq;
        if(g.items.length===1||!expanded.has(key)){
            g.main+=shift;include(g);nodes.push(g);continue;
        }
        const inner=g.items.map(r=>({first:r,end:r,items:[r],parent:key}));
        const mode=pref.inner||'s';
        const sub=foldedChain(inner,mode,pref.innerCount,vertical,width,height);
        const edge=right?right+52:0;
        const pad=vertical?46:22;
        let size=0,half=0;
        for(const child of sub){
            size=Math.max(size,child.main+child.ma/2);
            half=Math.max(half,Math.abs(child.side)+child.si/2);
            child.main+=edge+pad;nodes.push(child);
        }
        const frame={key,main:edge+pad+size/2,side:0,ma:size+2*pad,si:2*(half+(vertical?22:46)),group:g};
        frames.push(frame);include(frame);
        const next=base[i+1];
        if(next)shift=right+52-next.main+Math.max(...[width*1.35,height*1.22])/2;
    }
    for(const g of [...nodes,...frames]){
        const a=g.main-g.ma/2+18,b=g.side-g.si/2+radius+18;
        Object.assign(g,vertical?{x:b,y:a,w:g.si,h:g.ma}:{x:a,y:b,w:g.ma,h:g.si});
    }
    const long=right+36,short=radius*2+36;
    return {nodes,frames,width:vertical?short:long,height:vertical?long:short};
}
function foldCount(n){
    return Math.min(100,Math.max(1,Math.trunc(Number(n))||4));
}
function timelineScale(pref,zoom,cross,pitch){
    const n=pref.autoTurn?Math.max(1,Math.floor(cross/zoom/pitch)):foldCount(pref.count);
    return {n:pref.fold==='line'?1:n,lod:pref.autoMerge?zoom:pref.overview?.5:1};
}
// Main and side are card centres. Keep the same pitch for all cells in a folded lane.
function foldedChain(groups,mode,count,vertical,width,height){
    const n=mode==='line'?1:Math.min(foldCount(count),Math.max(1,groups.length));
    const a=vertical?height:width,b=vertical?width:height;
    const hasGroup=groups.some(g=>g.items.length>1);
    const A=hasGroup?Math.ceil(a*(vertical?1.22:1.35)):a;
    const B=hasGroup?Math.ceil(b*(vertical?1.35:1.22)):b;
    let cursor=0;
    return groups.map((g,i)=>{
        const big=g.items.length>1,ma=big?A:a,si=big?B:b;
        const run=mode==='w'&&n>1?n-1:n;
        const pos=Math.floor(i/run)%2?n-1-i%run:i%run;
        const side=(pos-(n-1)/2)*(B+38);
        const main=n===1?cursor+ma/2:(mode==='w'?i:Math.floor(i/n))*(A+46)+A/2;
        cursor+=ma+46;
        return {...g,main,side,ma,si};
    });
}
const timelineFields=['步号与角标','中文场景','所在地点','日期和星期','游戏时刻','累计天数','现实时间','战斗','原始段落','金钱','环境天气','六维状态','衣物异常','书签备注','角色与存档','未来步提示','技术锚点','压缩体积'];
const groupFields=['名称与步数','步号范围','游戏时间跨度','现实时间跨度','特殊标记计数','首尾场景','金钱变化','总压缩体积'];
const timelineDefaults={small:[1,2,3,5,6,7],big:[1,2,3,4,5],merge:'place',axis:'auto',turn:'auto',map:true,fold:'line',count:4,inner:'s',innerCount:3,navigation:'both',autoTurn:false,autoMerge:false};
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
            mode==='title'?(r.sceneFallback?r.title:r.cnTitle||r.title):mode==='period'&&r.capturedAt?'连续游玩':'';
        const single=!label||zoom>1.18||(zoom>=.75&&Math.abs(r.seq-active)<=5);
        if(single||!last||r.seq!==last.end.seq+1||last.label!==label||last.single||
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
    const merge=select(bar,modes);merge.id='ab2-merge';
    const fold=select(bar,{line:'不折叠',s:'S 型直角',w:'W 型斜线'});
    fold.id='ab2-fold';
    function number(parent,id){
        const input=make(make(parent,'label','每折 '),'input',undefined,id);
        input.type='number';input.min=1;input.max=100;input.style.width='4.5em';
        input.title='每折格数（W 型共用转角，1 格为直线）';return input;
    }
    const turns=number(bar,'fold-count');
    let pref={...timelineDefaults},zoom=1,vertical=false,nodes=[],extent=1,span=1;
    let geometry,edges=[],vw=0,vh=0,ox=0,oy=0,projection,backdrop;
    let rows=[],active=0,selected=0,prepared,request=0,hits=[],filters=new Map(),expanded=new Set();
    const area=make(root,'div'),view=make(area,'div',undefined,'timeline-scroll');
    const world=make(view,'div'),links=make(world,'canvas'),boxes=make(world,'div'),lane=make(world,'div');
    world.style.cssText='position:relative;overflow:hidden';
    links.style.cssText='position:absolute;pointer-events:none';
    lane.className='ab2-tl-lane';lane.dataset.lane='0';
    const mini=make(area,'div',undefined,'bird'),handle=make(mini,'div','鸟瞰图  ⠿ ');
    const map=make(mini,'canvas',undefined,'timeline-map');
    const slider=make(area,'input',undefined,'timeline-slider');
    slider.type='range';slider.min=0;slider.setAttribute('aria-label','平移时间轴');
    slider.oninput=()=>pan(+slider.value);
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
    #ab2-timeline-scroll .ab2-tl-lane button.group{background:linear-gradient(120deg,#185457,#232f4c);border:4px double #7edcd7;box-shadow:5px 5px 0 #122028,8px 8px 0 #598c9d}
    #ab2-timeline-scroll .ab2-tl-lane button.group span:first-child{color:#adfff1;font-weight:bold}
    #ab2-timeline-scroll .ab2-tl-lane button.current{box-shadow:inset 0 0 0 3px #559cff}
    #ab2-timeline-scroll button.multicolor:before{content:"";position:absolute;inset:-4px;padding:5px;border-radius:inherit;background:var(--rim);mask:linear-gradient(#fff 0 0) content-box,linear-gradient(#fff 0 0);mask-composite:exclude;pointer-events:none}
    #ab2-timeline-scroll span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    #ab2-rewind-ui button[hidden],#ab2-rewind-ui input[hidden],#ab2-bird[hidden],#ab2-timeline-map[hidden]{display:none!important}
    #ab2-bird{position:absolute;z-index:3;right:12px;bottom:14px;width:min(260px,45%);background:#0b111bef;border:1px solid #53667c;border-radius:9px;box-shadow:0 6px 20px #0008;overflow:hidden}
    #ab2-bird>div{background:#233040;padding:3px 8px;font-size:13px;line-height:24px;touch-action:none;cursor:move}
    #ab2-bird button{float:right;padding:0 7px;line-height:22px;margin:0 0 0 4px;font-size:14px}
    #ab2-timeline-map{width:100%;height:clamp(95px,15vh,158px);vertical-align:top}
    #ab2-shell #ab2-timeline-slider,#ab2-timeline-slider{appearance:auto;accent-color:#88bce8;margin:0;padding:0;max-width:100%;min-width:0;min-height:0;flex:none}
    #ab2-rewind-ui .ab2-tools{display:flex;align-items:center;flex-wrap:wrap;gap:5px;font-size:.9em}
    #ab2-rewind-ui .ab2-tools label{display:inline-flex;align-items:center;gap:4px}
    .ab2-subchain{position:absolute;box-sizing:border-box;background:#47cabc0b;border:2px solid #63cbbb;border-radius:12px;transform-origin:0 0;pointer-events:none}
    #ab2-timeline-scroll .ab2-subchain button{position:sticky;left:6px;top:4px;pointer-events:auto;line-height:22px;padding:2px 8px;font-size:14px;background:#153d41;color:#bcfff3}
    @media(prefers-reduced-motion:no-preference){.ab2-subchain{animation:ab2-open .21s ease-out}@keyframes ab2-open{from{opacity:0;clip-path:inset(0 45%)}to{opacity:1;clip-path:inset(0)}}}
    #ab2-preheat-params label{display:flex;justify-content:space-between;gap:10px;margin:5px}
    #ab2-preheat-params input{width:10em}
    #ab2-timeline-options label{display:inline-flex;align-items:center;gap:5px;padding:5px}
    `);
    bar.className='ab2-tools';
    const offset=()=>vertical?view.scrollTop||0:view.scrollLeft||0;
    const indexOf=n=>nodes.findIndex(g=>g.first.seq<=n&&n<=g.end.seq);
    const sx=()=>view.scrollLeft||0,sy=()=>view.scrollTop||0;
    function move(x,y){
        view.scrollLeft=Math.max(0,Math.min(x,geometry.width*zoom-vw));
        view.scrollTop=Math.max(0,Math.min(y,geometry.height*zoom-vh));
    }
    function pan(n){move(vertical?sx():n,vertical?n:sy())}
    function layout(){
        vertical=pref.axis==='y'||pref.axis==='auto'&&((host.innerWidth||1000)<640||host.innerHeight>host.innerWidth||area.clientWidth<580);
        const height=Math.max(300,Math.min(600,(host.innerHeight||800)*.56));
        area.style.cssText='position:relative;display:flex;margin:10px 0;gap:6px;flex-direction:'+(vertical?'row':'column')+';height:'+height+'px';
        mini.hidden=pref.navigation==='slider';slider.hidden=pref.navigation==='map';
        slider.style.cssText=vertical?'width:18px;height:100%;writing-mode:vertical-lr':'height:18px;width:100%';
        vw=view.clientWidth||800;vh=view.clientHeight||height;
        span=vertical?vh:vw;
        const width=218,h=30+19*Math.max(1,pref.small.length,pref.big.length+1);
        const {lod,n}=timelineScale(pref,zoom,vertical?vw:vh,(vertical?width*1.35:h*1.22)+38);
        const groups=timelineGroups(rows,active,lod,merge.value);
        geometry=chainGeometry(groups,pref,n,vertical,width,h,expanded);
        nodes=geometry.nodes;
        edges=[];
        nodes.forEach((g,i)=>{
            g.i=i;
            g.colors=[...filters.values()].filter(f=>g.items.some(f.test)).map(f=>f.color);
            if(i)edges.push(chainEdge(nodes[i-1],g,vertical));
        });
        extent=(vertical?geometry.height:geometry.width)*zoom;
        ox=Math.max(0,(vw-geometry.width*zoom)/2);oy=Math.max(0,(vh-geometry.height*zoom)/2);
        world.style.width=Math.max(vw,geometry.width*zoom)+'px';
        world.style.height=Math.max(vh,geometry.height*zoom)+'px';
        lane.dataset.axis=vertical?'y':'x';lane.dataset.count=nodes.length;
        slider.max=Math.max(0,extent-span);slider.disabled=extent<=span;
        boxes.replaceChildren();collapse.hidden=!geometry.frames.length;
        for(const f of geometry.frames){
            const box=make(boxes,'div');box.className='ab2-subchain';box.style.cssText=position(f);
            button(box,'收起 ▴ '+f.group.items.length+' 步','collapse-'+f.group.first.seq,()=>{
                expanded.delete(f.key);layout();focus(f.group.first.seq);
            }).title=f.group.label;
        }
        backdrop=null;
        const bounds=area.getBoundingClientRect?.();
        if(bounds&&mini.style.left)placeMini(parseFloat(mini.style.left),parseFloat(mini.style.top));
    }
    function position(g){
        return 'left:'+(ox+g.x*zoom)+'px;top:'+(oy+g.y*zoom)+'px;width:'+g.w+'px;height:'+g.h+'px;transform:scale('+zoom+')';
    }
    function canvasContext(el,w,h){
        const d=host.devicePixelRatio||1;
        if(el.width!==Math.round(w*d))el.width=Math.round(w*d);
        if(el.height!==Math.round(h*d))el.height=Math.round(h*d);
        const c=el.getContext('2d');c.setTransform(d,0,0,d,0,0);c.clearRect(0,0,w,h);return c;
    }
    function drawEdges(c,k,all){
        c.lineWidth=(all?1:1.7)/k;c.strokeStyle='#91afc6';c.fillStyle='#aecfe8';
        const left=sx(),top=sy();
        edges.forEach((path,i)=>{
            const a=path[0],b=path.at(-1),p=path.at(-2);
            if(!all&&(Math.max(a[0],b[0])*k+ox<left||Math.min(a[0],b[0])*k+ox>left+vw||
                Math.max(a[1],b[1])*k+oy<top||Math.min(a[1],b[1])*k+oy>top+vh))return;
            c.setLineDash(!all&&nodes[i+1].first.seq>active?[5/k,4/k]:[]);
            c.beginPath();c.moveTo(...a);for(let j=1;j<path.length;j++)c.lineTo(...path[j]);c.stroke();
            if(!all||k>.1){
                c.save();c.translate(...b);c.rotate(Math.atan2(b[1]-p[1],b[0]-p[0]));
                const u=Math.min(10,(all?3:8)/k);
                c.beginPath();c.moveTo(0,0);c.lineTo(-u,u*.48);c.lineTo(-u,-u*.48);c.fill();c.restore();
            }
        });
    }
    function drawMap(){
        slider.value=offset();
        if(mini.hidden||map.hidden||!map.getContext||!map.clientWidth)return;
        const w=map.clientWidth,h=map.clientHeight,c=canvasContext(map,w,h);
        projection=birdTransform(w,h,geometry.width,geometry.height);
        const {x,y,scale:k}=projection;
        if(!backdrop||backdrop.width!==map.width||backdrop.height!==map.height){
            backdrop=doc.createElement('canvas');
            const ctx=canvasContext(backdrop,w,h);ctx.translate(x,y);ctx.scale(k,k);
            drawEdges(ctx,k,true);
            ctx.strokeStyle='#63cbbb';ctx.lineWidth=1/k;
            for(const f of geometry.frames)ctx.strokeRect(f.x,f.y,f.w,f.h);
            birdColors(ctx,nodes,k,vertical,active,filters.size);
        }
        c.drawImage(backdrop,0,0,w,h);
        const a=x+sx()*k/zoom,b=y+sy()*k/zoom;
        const width=Math.min(vw/zoom,geometry.width)*k,height=Math.min(vh/zoom,geometry.height)*k;
        c.fillStyle='#ffffff30';c.strokeStyle='white';c.lineWidth=1.7;
        c.beginPath();c.roundRect(a,b,width,height,Math.min(5,width/2,height/2));c.fill();c.stroke();
        projection.box=[a,b,width,height];
    }
    let drag,grab;
    function placeMini(x,y){
        mini.style.left=Math.max(0,Math.min(area.clientWidth-mini.offsetWidth,x))+'px';
        mini.style.top=Math.max(0,Math.min(area.clientHeight-mini.offsetHeight,y))+'px';
        mini.style.bottom=mini.style.right='auto';
    }
    handle.onpointerdown=e=>{
        if(e.target!==handle)return;
        handle.setPointerCapture(e.pointerId);const [x,y]=localPoint(area,e.clientX,e.clientY);grab=[x-mini.offsetLeft,y-mini.offsetTop];
    };
    handle.onpointermove=e=>{if(grab){const [x,y]=localPoint(area,e.clientX,e.clientY);placeMini(x-grab[0],y-grab[1])}};
    handle.onpointerup=handle.onpointercancel=()=>grab=null;
    const mapXY=e=>{
        return localPoint(map,e.clientX,e.clientY);
    };
    map.onpointerdown=e=>{
        if(!projection)return;
        map.setPointerCapture(e.pointerId);
        const [u,v]=mapXY(e),[a,b,w,h]=projection.box;
        drag=u>=a-3&&u<=a+w+3&&v>=b-3&&v<=b+h+3?[u-a,v-b]:[w/2,h/2];
        map.onpointermove(e);
    };
    map.onpointermove=e=>{
        if(!drag)return;
        const [u,v]=mapXY(e),{x,y,scale}=projection;
        move((u-x-drag[0])*zoom/scale,(v-y-drag[1])*zoom/scale);
    };
    map.onpointerup=map.onpointercancel=()=>{drag=null;t.log('minimap','pan')};
    function render(){
        if(links.getContext){
            links.style.left=sx()+'px';links.style.top=sy()+'px';
            links.style.width=vw+'px';links.style.height=vh+'px';
            const c=canvasContext(links,vw,vh);
            c.translate(ox-sx(),oy-sy());c.scale(zoom,zoom);drawEdges(c,zoom,false);
        }
        lane.replaceChildren();
        const left=sx(),top=sy();
        const visibleNodes=nodes.filter(g=>(g.x+g.w)*zoom+ox>=left-50&&g.x*zoom+ox<=left+vw+50&&
            (g.y+g.h)*zoom+oy>=top-50&&g.y*zoom+oy<=top+vh+50);
        const start=Math.max(0,Math.min(nodes.length-44,(visibleNodes[0]?.i||0)-12));
        for(const g of visibleNodes.length<44&&(!visibleNodes.length||visibleNodes.at(-1).i<start+44)?nodes.slice(start,start+44):visibleNodes){
            const r=g.first,big=g.items.length>1,cur=r.seq<=active&&active<=g.end.seq;
            const b=button(lane,undefined,'moment-'+r.seq,()=>{
                if(performance.now()<blockUntil){previousClick=null;return;}
                if(big){expanded.add(r.seq+'-'+g.end.seq);layout();focus(cur?active:r.seq)}
                else selectSmall(r);
            });
            b.className=[cur?'current':r.seq>active?'future':'',selected>=r.seq&&selected<=g.end.seq?'selected':'',big?'group':''].join(' ');
            b.dataset.end=g.end.seq;
            b.style.cssText=position(g);
            if(g.colors.length===1)b.style.border='4px solid '+g.colors.join('');
            else if(g.colors.length){
                b.style.border='4px solid transparent';
                b.style.setProperty('--rim','conic-gradient(from -45deg,'+colorBands(g.colors)+')');
                b.className+=' multicolor';
            }
            else if(filters.size)b.style.opacity='.4';
            const lines=big?groupLines(g,active):timelineLines(r,active,true);
            b.title=lines.filter(Boolean).join(' · ')+(g.parent?' · 组内步骤':'');
            if(!big)lines[6]=realStamp(r);
            const keys=zoom<.48?[1]:big?pref.big:pref.small;
            const visible=keys.map(k=>lines[k-1]).filter(Boolean);
            if(big)visible.unshift(keys.includes(1)?'▸ 展开分组':'▸ 展开 · '+g.items.length+' 步');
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
        }
        drawMap();
    }
    function focus(n,centre=true){
        prepared=null;apply.disabled=true;
        selected=Math.max(1,Math.min(rows.length,n));
        const r=rows[selected-1],g=nodes[indexOf(selected)];
        detail.textContent=r?[...timelineLines(r,active,true),r.originalTitle].filter(Boolean).join(' · '):'暂无已落盘步骤';
        note.value=r?.bookmarkNote||'';
        if(g&&centre)move((g.x+g.w/2)*zoom-vw/2,(g.y+g.h/2)*zoom-vh/2);
        if(g&&!mini.style.left&&!mini.hidden){
            const right=ox+(g.x+g.w)*zoom-sx(),bottom=oy+(g.y+g.h)*zoom-sy();
            const conflicts=right>vw-mini.offsetWidth-16&&bottom>vh-mini.offsetHeight-16;
            mini.style.bottom=conflicts?'auto':'24px';mini.style.top=conflicts?'8px':'auto';
        }
        render();
    }
    function zoomTo(z,x=vw/2,y=vh/2){
        const u=(sx()+x-ox)/zoom,v=(sy()+y-oy)/zoom;
        let anchor,dist=Infinity;
        for(const g of nodes){
            const d=Math.max(0,Math.abs(u-g.x-g.w/2)-g.w/2)**2+Math.max(0,Math.abs(v-g.y-g.h/2)-g.h/2)**2;
            if(d<dist){dist=d;anchor=g}
        }
        const seq=anchor?.items.find(r=>r.seq===active)?.seq||anchor?.first.seq;
        zoom=Math.min(2.4,Math.max(.35,z));reset.textContent=Math.round(zoom*100)+'%';
        layout();
        const g=nodes[indexOf(seq)];
        if(g)move((g.x+(u-anchor.x)*g.w/anchor.w)*zoom+ox-x,(g.y+(v-anchor.y)*g.h/anchor.h)*zoom+oy-y);
        render();t.log('zoom','change',{count:Math.round(100*zoom)});
    }
    button(bar,'−','zoom-out',()=>zoomTo(zoom/1.15));
    const reset=button(bar,'100%','zoom-reset',()=>zoomTo(1));
    button(bar,'+','zoom-in',()=>zoomTo(zoom*1.15));
    const nav=select(bar,{both:'小窗和滑条',map:'仅鸟瞰小窗',slider:'仅纯色滑条'});nav.id='ab2-map-mode';
    const opts=make(root,'div');opts.className='ab2-tools';root.insertBefore?.(opts,area);
    const inner=select(make(opts,'label','组内 '),{line:'不折叠',s:'S 型',w:'W 型'});
    inner.id='ab2-inner-fold';
    const innerN=number(opts,'inner-count');
    const nearby=select(opts,{near:'当前附近展开',all:'全部合并'});nearby.id='ab2-scope';
    const collapse=button(opts,'收起已展开组','collapse-all',()=>{expanded.clear();layout();focus(selected)});
    const flags={};
    for(const [k,label] of [['autoTurn','自动调整每折格数'],['autoMerge','自动合并与展开']]){
        const el=flags[k]=make(make(opts,'label',label),'input',undefined,k);
        el.type='checkbox';el.onchange=()=>change(k,el.checked);
    }
    fold.onchange=()=>change('fold',fold.value);
    turns.onchange=()=>change('count',foldCount(turns.value));
    inner.onchange=()=>change('inner',inner.value);
    innerN.onchange=()=>change('innerCount',foldCount(innerN.value));
    nearby.onchange=()=>change('overview',nearby.value==='all');
    nav.onchange=()=>{map.hidden=false;change('navigation',nav.value)};
    button(handle,'×','bird-close',()=>change('navigation','slider'));
    button(handle,'⌄','bird-toggle',()=>{map.hidden=!map.hidden;drawMap()});
    merge.onchange=()=>{expanded.clear();change('merge',merge.value)};
    let timer;
    view.onscroll=()=>{render();clearTimeout(timer);timer=setTimeout(()=>t.log('scroll','settled',{count:Math.floor(offset())}),180)};
    view.onwheel=e=>{
        if(e.ctrlKey){
            zoomTo(zoom*Math.exp(-e.deltaY*.002),...localPoint(view,e.clientX,e.clientY));e.preventDefault();
        }else if(!vertical&&extent>span&&e.deltaY&&!e.shiftKey){pan(offset()+e.deltaY);e.preventDefault()}
    };
    const points=new Map();
    const distance=([a,b])=>Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);
    let blockUntil=0;
    view.onpointerdown=e=>{
        if(e.button!==0)return;
        points.set(e.pointerId,{x:e.clientX,y:e.clientY,clientX:e.clientX,clientY:e.clientY});
        if(points.size===2)blockUntil=performance.now()+400;
    };
    view.onpointermove=e=>{
        if(!points.has(e.pointerId))return;
        const old=[...points.values()],prior=points.get(e.pointerId);
        if(points.size===1&&Math.hypot(prior.x-e.clientX,prior.y-e.clientY)<5&&!prior.drag)return;
        if(e.isTrusted)view.setPointerCapture(e.pointerId);
        blockUntil=performance.now()+400;
        points.set(e.pointerId,{...prior,drag:true,clientX:e.clientX,clientY:e.clientY});
        if(points.size===2){
            const [a,b]=points.values();
            zoomTo(zoom*distance([a,b])/Math.max(1,distance(old)),...localPoint(view,(a.clientX+b.clientX)/2,(a.clientY+b.clientY)/2));
        }else move(sx()+prior.clientX-e.clientX,sy()+prior.clientY-e.clientY);
    };
    view.onpointerup=view.onpointercancel=e=>{if(points.get(e.pointerId)?.drag)blockUntil=performance.now()+350;points.delete(e.pointerId)};
    view.onpointerleave=e=>{if(!view.hasPointerCapture?.(e.pointerId))points.delete(e.pointerId)};
    let resize;
    if(host.ResizeObserver)new host.ResizeObserver(()=>{
        host.cancelAnimationFrame(resize);
        resize=host.requestAnimationFrame(()=>{if(area.clientWidth){layout();focus(selected)}});
    }).observe(area);
    async function refresh(id) {
        previousClick=null;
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
        rows=data;external=!!s?.external;previousClick=null;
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
    let previousClick,busy=false,external=false;
    const dialog=make(root,'dialog',undefined,'rewind-confirm');
    dialog.style.cssText='background:#182330;color:#edf6ff;max-width:min(90vw,34em);border:1px solid #7397b8;border-radius:12px;padding:20px';
    make(dialog,'h3','确认回溯');
    const prompt=make(dialog,'p');prompt.style.whiteSpace='pre-line';
    function cancel(){
        prepared=null;apply.disabled=true;previousClick=null;
        if(dialog.open)dialog.close();
    }
    dialog.oncancel=cancel;
    button(dialog,'取消','jump-cancel',cancel);
    const ok=button(dialog,'确认回溯','jump-ok',commitJump);
    function selectSmall(r){
        const now=performance.now(),id=sessions.value;
        const twice=previousClick?.id===id&&previousClick.n===r.seq&&now-previousClick.time<420;
        previousClick=twice?null:{id,n:r.seq,time:now};
        focus(r.seq,false);
        if(twice)prepare(true);
    }
    function prepare(modal){
        const r=rows[selected-1],status=t.status(),live=status.session;
        if(!r||busy)throw Error('请先选择目标步');
        prepared={id:sessions.value,n:selected,gen:status.generation,live:live?.sessionId,
            pos:live?.activeSeq,identity:stepIdentity(r),ticket:request};
        const same=live?.sessionId===prepared.id,delta=selected-(live?.activeSeq||0);
        prompt.textContent=[
            '当前会话 '+(live?.sessionId||'未接管')+' · #'+(live?.activeSeq||0),
            '目标会话 '+prepared.id+' · #'+selected+' · '+(same?(delta>0?'前进 ':delta<0?'回退 ':'原位 ')+Math.abs(delta)+' 步':'切换会话，步号独立'),
            [r.cnTitle||r.title,r.cnLocation,'第 '+r.day+' 天',r.gameTime,realStamp(r,true)].filter(Boolean).join(' · '),
            '先保护当前进度，成功后可用顶部按钮撤回。',external?'外部来源可能执行游戏还原代码，只恢复可信内容。':''
        ].filter(Boolean).join('\n');
        if(modal){dialog.showModal();ok.disabled=false}
        else{apply.disabled=false;notice.textContent=prompt.textContent}
    }
    async function commitJump(){
        if(busy)return;
        const p=prepared;busy=ok.disabled=apply.disabled=true;
        try{
            if(!p)throw Error('请重新选择步骤');
            const target=t.store.get?await t.store.get('stepHeaders',[p.id,p.n]):rows[p.n-1];
            const status=t.status();
            if(p!==prepared||p.ticket!==request||p.gen!==status.generation||p.id!==sessions.value||p.n!==selected||
                status.session?.sessionId!==p.live||status.session?.activeSeq!==p.pos||!target||stepIdentity(target)!==p.identity)
                throw Error('状态已变化，请重新准备');
            cancel();
            await t.jump(p.id,p.n);
            await refresh();
            notice.scrollIntoView?.({block:'nearest'});
        }finally{cancel();busy=ok.disabled=false}
    }
    button(root,'准备恢复','rewind-prepare',()=>prepare(false));
    const apply=button(root,'确认恢复到此步','rewind-apply',commitJump);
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
        const next={...pref,[k]:value};
        save({timelineView:next});
        t.log('timeline-view','saved',{message:k});
        layout();focus(selected);
    }
    const controls=[];
    for(const [key,label,values] of [['axis','主轴',{auto:'自动',x:'横轴',y:'竖轴'}],
        ['merge','默认合并',modes]]){
        const el=select(make(options,'label',label),values);
        el.onchange=()=>change(key,el.value);
        controls.push(()=>el.value=pref[key]);
    }
    for(const [key,labels] of [['small',timelineFields],['big',groupFields]]){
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
        pref=timelinePreferences(cfg.timelineView);
        for(const k of ['small','big']){
            pref[k]=Array.isArray(pref[k])?[...new Set(pref[k].filter(n=>Number.isInteger(n)&&n>0&&n<=(k==='small'?18:8)))]:timelineDefaults[k];
        }
        if(!['straight','auto','1','2','3','4'].includes(pref.turn))pref.turn='auto';
        fold.value=pref.fold;turns.value=pref.count;inner.value=pref.inner;innerN.value=pref.innerCount;innerN.disabled=pref.inner==='line';
        nav.value=pref.navigation;nearby.value=pref.overview?'all':'near';
        for(const k in flags)flags[k].checked=!!pref[k];
        flags.autoTurn.disabled=pref.fold==='line';turns.disabled=pref.fold==='line'||pref.autoTurn;
        nearby.disabled=pref.autoMerge||pref.merge==='none';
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
