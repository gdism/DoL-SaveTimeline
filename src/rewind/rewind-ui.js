function snapBird(l,t,w,h,W,H){
    const distances={left:l,right:W-l-w,top:t,bottom:H-t-h};
    return Object.keys(distances).sort((a,b)=>distances[a]-distances[b]).find(k=>distances[k]<=18)||null;
}
function birdBounds(edge,fold,l,t,w,h,W,H){
    const side=edge==='left'||edge==='right';
    if(fold)[w,h]=side?[30,68]:[68,30];
    w=Math.min(w,W-10);h=Math.min(h,H-10);
    return [edge==='right'?W-w-5:edge==='left'?5:Math.max(0,Math.min(W-w,l)),
        edge==='bottom'?H-h-5:edge==='top'?5:Math.max(0,Math.min(H-h,t)),w,h];
}
// Scroll coordinates include blank margins. Even a one-row chain can be panned vertically.
function timelineGrid(nodes,mode,z,origin,extent){
    if(mode==='none')return [];
    const bands=[];
    let prev;
    for(const g of nodes)for(const [i,r] of g.items.entries()){
        const d=new Date(r.capturedAt),day=d.toDateString();
        const [key,text]=mode==='realDate'?[day,'现实 '+(d.getMonth()+1)+'月'+d.getDate()+'号']:
            mode==='saveSegment'?[r.sourceSegmentId||'live',r.sourceSaveTitle?'导入 · '+r.sourceSaveTitle:'当前游玩段']:
            [r.day,'游戏内第 '+r.day+' 天 · '+(r.gameDate?.split(' ').at(-1)||'')];
        const pos=origin+(18+g.main+g.ma*((i+.5)/g.items.length-.5))*z;
        if(!bands.length||bands.at(-1).key!==key){
            const start=bands.length?(prev+pos)/2:0;
            bands.push({key,text,start,p:start/extent});
        }
        prev=pos;
    }
    return bands;
}
function gridLabels(bands,offset,span,measure){
    let end=-1;
    const labels=[];
    for(const [i,b] of bands.entries()){
        const a=Math.max(0,b.start-offset),z=Math.min(span,(bands[i+1]?.start??Infinity)-offset);
        if(a>=z)continue;
        const w=measure(b.text),x=Math.min(span-w-4,Math.max(4,(a+z-w)/2));
        if(x>end){labels.push([x,b.text]);end=x+w+10}
    }
    return labels;
}
function cameraPlane(geometry,z,w,h){
    const x=geometry.width*z,y=geometry.height*z;
    const width=w+Math.max(w,x),height=h+Math.max(h,y);
    return {width,height,ox:(width-x)/2,oy:(height-y)/2};
}
function cameraProjection(plane,w,h,vw,vh,left,top){
    const {x,y,scale}=birdTransform(w,h,plane.width,plane.height);
    return {x,y,scale,box:[x+left*scale,y+top*scale,vw*scale,vh*scale]};
}
function localPoint(el,x,y){
    const rect=el.getBoundingClientRect();
    return [(x-rect.left)*el.clientWidth/rect.width,(y-rect.top)*el.clientHeight/rect.height];
}
function stepIdentity(r){
    return JSON.stringify([r.sessionId,r.seq,r.title,r.capturedAt,r.payloadBytes,r.kind,r.day,r.gameTime]);
}
function birdSize(p,v,w,h){
    if(!p.birdSyncAspect)return p[v?'birdPortrait':'birdLandscape'];
    const k=Math.min(.42,420/Math.max(w,h),Math.sqrt(37700/(w*h)));
    return [w*k,h*k];
}
function resizedBird(p,v,w,h){
    return {...p,birdSyncAspect:false,[v?'birdPortrait':'birdLandscape']:[
        Math.round(Math.max(110,Math.min(650,w))),Math.round(Math.max(70,Math.min(500,h)))]};
}
function timelinePreferences(saved){
    const p={...timelineDefaults,...saved};
    if(saved?.innerRevision!==2&&!saved?.innerEdited&&saved?.inner==='s')p.inner='line';
    p.innerRevision=2;
    if(saved?.detailsRevision!==2&&String(p.details)==='1,2,3,5,6,7,8,10,11,12,13,14,16,19,22,23,24,25')p.details=timelineDefaults.details;
    p.detailsRevision=2;
    for(const [k,v] of Object.entries(timelineDefaults))if(typeof v==='boolean'&&typeof p[k]!=='boolean')p[k]=v;
    for(const [k,min,max] of [['birdWidth',140,650],['birdHeight',70,400],['opacity',0,90],['previewRows',1,8],['previewLimit',1,240]])
        if(!Number.isInteger(p[k])||p[k]<min||p[k]>max)p[k]=timelineDefaults[k];
    for(const k of ['birdPortrait','birdLandscape']){
        const pair=saved?.[k];
        if(!Array.isArray(pair)||pair.length!==2||!pair.every(Number.isInteger)||pair[0]<110||pair[0]>650||pair[1]<70||pair[1]>500)
            p[k]=k==='birdLandscape'?[p.birdWidth,p.birdHeight]:timelineDefaults[k];
    }
    // 1.2.0 persisted the entire defaults even when only a fold option changed.
    if(saved?.textRevision!==2){
        if(JSON.stringify(saved?.pixels)==='[7,9,12]')p.pixels=timelineDefaults.pixels;
        if(JSON.stringify(saved?.levels)==='[40,48,80]')p.levels=timelineDefaults.levels;
    }
    p.textRevision=2;
    if(!saved?.fold&&/^[1-4]$/.test(saved?.turn)){
        p.fold='s';p.count=Number(saved.turn)+1;
    }
    if(!saved?.navigation&&saved?.map===false)p.navigation='slider';
    for(const [k,allowed] of Object.entries({gridMode:['gameDay','realDate','saveSegment','none'],fold:['line','s','w','point'],inner:['line','s','w','point'],textMode:['smart','fixed','always'],navigation:['both','map','slider'],
        merge:['place','title','period','day','none'],axis:['auto','x','y']}))
        if(!allowed.includes(p[k]))p[k]=timelineDefaults[k];
    for(const k of ['count','innerCount'])p[k]=foldCount(+p[k]||timelineDefaults[k]);
    for(const k of ['autoTurn','autoMerge','overview'])p[k]=p[k]===true;
    for(const k of ['showName','showSize'])if(typeof p[k]!=='boolean')p[k]=Array.isArray(p.big)&&p.big.includes(1);
    if(!['near','all','open'].includes(saved?.scope)||
        (saved.scope==='near'&&saved.scopeRevision!==2&&!saved.scopeEdited))p.scope='all';
    p.scopeRevision=2;
    for(const k of ['low','high','radius'])if(!Number.isInteger(p[k])||p[k]<0||p[k]>(k==='radius'?100000:240))p[k]=timelineDefaults[k];
    for(const k of ['pixels','levels'])if(!Array.isArray(p[k])||p[k].length!==3||!p[k].every((x,i,a)=>Number.isFinite(x)&&x>=(k==='pixels'?1:0)&&x<=(k==='pixels'?40:240)&&(!i||x>=a[i-1])))p[k]=timelineDefaults[k];
    if(p.low>p.high){p.low=75;p.high=118}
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
            const a=(x+(across?start:0))/k,b=(y+(across?0:start))/k;
            const u=(across?length:w)/k,v=(across?h:length)/k;
            const m=ctx.getTransform?.();
            if(!m)ctx.fillRect(a,b,u,v);
            else{
                const left=Math.round(m.e+m.a*a),top=Math.round(m.f+m.d*b);
                ctx.save();ctx.resetTransform();
                ctx.fillRect(left,top,Math.max(1,Math.round(m.e+m.a*(a+u))-left),Math.max(1,Math.round(m.f+m.d*(b+v))-top));
                ctx.restore();
            }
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
    if(dx&&dy&&a.diagonal&&b.diagonal){
        // Connect the centres of facing sides across the clear space between rows.
        const j=vertical?0:1,sign=Math.sign(q[j]-p[j]);
        p[j]+=sign*a.si/2;q[j]-=sign*b.si/2;
        return [p,q];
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
        if((g.items.length===1&&!g.near)||!expanded.has(key)){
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
    const shared=pref.fold==='w'||pref.fold==='point';
    const n=pref.autoTurn?Math.max(1,Math.floor(cross/zoom/pitch)-(shared?1:0)):foldCount(pref.count);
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
        const diagonal=mode==='w'||mode==='point';
        const run=diagonal?Math.min(n,Math.max(1,groups.length-1)):n;
        const leg=Math.floor(i/run),step=i%run;
        const levels=groups.length===1?0:diagonal?run:n-1;
        const pos=leg%2?levels-step:step;
        const side=(pos-levels/2)*(B+38);
        // W advances half a pitch per step. Pointed S reserves a half-pitch apex
        // between consecutive straight columns, sharing endpoints between legs.
        const column=mode==='w'||(diagonal&&run===1)?i/2:mode==='point'?leg-(i>0&&step===0 ? 0.5 : 0):leg;
        const main=!diagonal&&n===1?cursor+ma/2:column*(A+46)+A/2;
        cursor+=ma+46;
        return {...g,main,side,ma,si,diagonal};
    });
}
const timelineFields=['步号与角标','中文场景','所在地点','日期和星期','游戏时刻','累计天数','现实时间','战斗','原始段落','金钱','环境天气','六维状态','衣物异常','书签备注','角色与存档','未来步提示','技术锚点','压缩体积','正文首句'];
const groupFields=['名称与步数','步号范围','游戏时间跨度','现实时间跨度','特殊标记计数','首尾场景','金钱变化','总压缩体积','首尾正文'];
const timelineDefaults={gridMode:'gameDay',birdSnapEdge:null,scope:'all',scopeRevision:2,small:[1,2,3,5,6,7],big:[1,2,3,4,5],merge:'place',axis:'auto',turn:'auto',map:true,fold:'line',count:4,inner:'line',innerRevision:2,innerEdited:false,innerCount:3,navigation:'both',autoTurn:false,autoMerge:false,low:75,high:118,radius:5,keepOpen:true,keepClosed:true,textMode:'smart',textRevision:2,pixels:[1,2,3],levels:[8,16,30],farIcons:true,previewEnabled:true,previewLimit:80,previewRows:2,searchPreview:true,detailsRevision:2,details:[1,2,3,5,6,7,10,13,14,19,22,23],filterOpen:true,detailOpen:true,doubleClick:true,frame:true,animate:true,birdSyncAspect:true,birdLandscape:[260,145],birdPortrait:[145,260],birdWidth:260,birdHeight:145,opacity:19,searchNotes:true,searchID:true,rememberPanels:false,rememberMini:false,anchorIcon:true,anchorCount:true,anchorMap:true,anchorStrip:false,showStar:true,showShield:true,showSnapshot:true,showCombat:true,showHit:true,showCurrent:true,showAlert:true};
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
        r.seq>active?'可跳转':'',r.kind==='anchor'?'⚓ 完整锚点':'差分步',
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
function cameraZoom(value){
    // Keep inverse transforms finite even under an extreme wheel event.
    return Math.max(Number.EPSILON,Math.min(2.4,Number.isNaN(value)?1:value));
}
function zoomLabel(z){
    const pct=z*100;
    return (pct>=10?Math.round(pct):Number(pct.toPrecision(3)))+'%';
}
function textTier(p,z,ink){
    if(p.textMode==='always')return 3;
    const smart=p.textMode==='smart'&&ink>0;
    const size=smart?z*ink:z*100;
    // At the recommended calibration, keep the full card at normal overview scales.
    if(smart&&z>=.30&&p.pixels.every((v,i)=>v===timelineDefaults.pixels[i]))return 3;
    return (smart?p.pixels:p.levels).filter(limit=>size>=limit).length;
}
function viewGroups(rows,active,p,z,manual){
    const pct=z*100;
    const scope=p.autoMerge?(pct<p.low?'all':pct>p.high?'open':'near'):p.scope;
    const groups=[],open=new Set();
    for(const base of timelineGroups(rows,active,0,p.merge)){
        let part,last;
        for(const r of base.items){
            const mark=manual.get(r.seq);
            const override=mark===true&&p.keepOpen||mark===false&&p.keepClosed?mark:null;
            const state=override===null?scope==='near'&&Math.abs(r.seq-active)<=p.radius?'near':scope==='open'?'auto':'group':String(override);
            if(state!==last){
                part={label:base.label,first:r,items:[],near:state==='near'&&base.items.length>1,open:state==='true'||state==='auto'||state==='near'&&base.items.length>1};
                groups.push(part);last=state;
            }
            part.items.push(r);part.end=r;
        }
    }
    for(const g of groups)if(g.open)open.add(g.first.seq+'-'+g.end.seq);
    return {groups,open,scope};
}
const detailLabels=['步号','中文场景','地点','日期','游戏时刻','累计天数','现实日期时间','战斗','原始场景 ID','金钱','环境天气','六维状态','衣物异常','备注','角色与存档','跳转提示','记录类型','压缩体积','首句','所属会话','组范围','星标','保护 / 快照','与当前步距离','所属锚点','距锚点','锚点体积','金钱变化','接管旧档','预览来源','星期','校验状态','姓名','存档标识','疼痛','兴奋','疲劳','压力','创伤','自控','状态','室内外','天气'];
function stepDetails(r,active,g,rows,p){
    const a=timelineLines(r,active,true),prev=rows.find((x,i)=>(x.seq??i+1)===(r.parentStepId??r.seq-1)),anchor=r.anchorSeq||(r.kind==='anchor'?r.seq:null);
    if(p.details?.includes(3)&&r.cnLocation&&a[1]?.trim()===r.cnLocation.trim())a[1]='';
    if(r.day==null)a[5]='';
    a[0]='#'+r.seq+(r.seq===active?' ◉':'')+(r.kind==='anchor'?' ⚓':'');a[3]=r.gameDate?.split(' ')[0];
    const money=Number.isFinite(r.money)&&Number.isFinite(prev?.money)?'Δ £'+((r.money-prev.money)/100).toFixed(2):'';
    const id=r.characterInfo?.split('#')||[];
    return [...a,p.previewEnabled?(r.preview||''):'',r.sessionId,g?.items.length>1?'组 #'+g.first.seq+'～'+g.end.seq:g?.parent,
        r.star?'⭐':'',r.badgeKind,r.seq===active?'◉ 当前步':(r.seq>active?'未来 +':'过去 ')+(r.seq-active),
        anchor?'⚓ #'+anchor:'',anchor?'距锚点 '+(r.seq-anchor)+' 步':'',anchor&&rows.find(x=>x.seq===anchor)?.payloadBytes?'锚点 '+rows.find(x=>x.seq===anchor).payloadBytes+' B':'',
        money,r.inherited?'接管旧档':'',r.previewSource,r.gameDate?.split(' ')[1],'校验请见检查报告',id[0],id[1],
        ...Array.from('痛兴疲压创控',x=>r.stats?.split(' ').find(v=>v.startsWith(x))),r.clothesAlert?'衣物异常':'',
        r.envWeather?.split(' ')[0],r.envWeather?.split(' ').slice(1).join(' ')];
}
function groupMarks(items,active,p,hits){
    return [['◉',p.showCurrent,x=>x.seq===active],['🛡️',p.showShield,x=>x.badgeKind==='protection'],
        ['📌',p.showSnapshot,x=>x.badgeKind==='snapshot'],['⭐',p.showStar,x=>x.star],['⚔️',p.showCombat,x=>x.combat],
        ['⚠️',p.showAlert,x=>x.clothesAlert],['命中',p.showHit,x=>hits.has(x.seq)]].map(([k,on,f])=>{
        const n=on&&items.filter(f).length;return n?k+'×'+n:'';
    }).filter(Boolean).join(' ');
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
    const toolbar=make(root,'div');toolbar.className='ab2-tools';
    function cluster(label=''){
        const group=make(toolbar,'div',label);group.className='ab2-cluster';return group;
    }
    const historyTools=cluster();
    button(historyTools,'🛡️ 一键撤回上次远跳/恢复','rewind-undo',async()=>{await t.undo();await refresh()});
    button(historyTools,'刷新 / 重试写入','rewind-refresh',()=>refresh());
    const sessions=make(historyTools,'select');
    sessions.setAttribute('aria-label','存档时间线');
    const removeChain=button(historyTools,'删除当前时间链','remove-session',async()=>{
        const id=sessions.value;
        if(!id)return;
        await t.flush();
        const source=await t.store.get('sessions',id);
        if(!source||sessions.value!==id)throw Error('请重新选择时间链');
        const title=(source.character||'进度')+' · '+new Date(source.updatedAt).toLocaleString();
        if(!await confirmAction('删除「'+title+'」共 '+(source.nodeCount??source.headSeq)+' 步？此操作不可撤销。关联快照会保留，不会删除原生存档或备份库中的存档。'))return;
        if(sessions.value!==id)throw Error('请重新选择时间链');
        await t.removeSession(id,source);
        invalidate();await refresh();
    });
    const bar=cluster('按 '),outer=cluster('组外按 '), modes={place:'地点',day:'游戏日',title:'场景',period:'现实时段',none:'不合并'};
    function select(parent,options){
        const el=make(parent,'select');
        for(const [k,v] of Object.entries(options))make(el,'option',v).value=k;
        return el;
    }
    const merge=select(bar,modes);merge.id='ab2-merge';
    const fold=select(outer,{line:'不折叠',s:'S 型直角',w:'紧凑 W 型',point:'尖角 S 型'});
    fold.id='ab2-fold';
    function number(parent,id){
        const input=make(make(parent,'label','折叠 '),'input',undefined,id);
        input.type='number';input.min=1;input.max=100;input.style.width='4.5em';
        input.title='直角 S 按每列格数计。紧凑 W 与尖角 S 按两拐点之间的步数计，1 格时都是交错双排。';return input;
    }
    const turns=number(outer,'fold-count');
    make(outer,'span','格一折');
    const treeHint=make(outer,'small','多分支树态主干固定直线，组内折叠照常生效');treeHint.hidden=true;
    make(bar,'span','合并成组');
    const inside=cluster('组内按 '),separator=cluster('按 '),scale=cluster('缩放 '),navigation=cluster('导航 ');
    let pref={...timelineDefaults},zoom=1,vertical=false,nodes=[],extent=1,span=1;
    let geometry,plane,edges=[],vw=0,vh=0,ox=0,oy=0,projection,backdrop;
    let rows=[],active=0,selected=0,prepared,request=0,hits=[],hitSteps=new Set(),filters=new Map(),expanded=new Map(),identity='';
    function override(g,value){for(const r of g.items)expanded.set(r.seq,value);layout();focus(g.first.seq)}
    const area=make(root,'div'),view=make(area,'div',undefined,'timeline-scroll');
    const world=make(view,'div'),links=make(world,'canvas'),boxes=make(world,'div'),lane=make(world,'div');
    world.style.cssText='position:relative;overflow:hidden';
    links.style.cssText='position:absolute;pointer-events:none';
    lane.className='ab2-tl-lane';lane.dataset.lane='0';
    const mini=make(area,'div',undefined,'bird'),handle=make(mini,'div');
    const icon=path=>'<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">'+path+'</svg>';
    handle.innerHTML='<b>鸟瞰图 ⠿</b>'+icon('<rect x="1" y="2" width="14" height="12" rx="3"/><path d="M3 10L7 6L12 9M6 5H12V11H6Z"/>');
    const map=make(mini,'canvas',undefined,'timeline-map');
    area.id='ab2-timeline-area';
    const slider=make(area,'div',undefined,'timeline-slider');
    slider.setAttribute('aria-label','平移时间轴');slider.tabIndex=0;
    const dots=make(slider,'canvas'),thumb=make(slider,'div',undefined,'timeline-thumb');
    dots.style.cssText='position:absolute;inset:0;width:100%;height:100%';
    thumb.style.cssText='position:absolute;inset:0;background:rgba(85,156,255,.34);border:1.5px solid rgba(153,202,255,.82);border-radius:999px;box-sizing:border-box';
    let bands=[],trackDrag;
    const trackCoord=e=>localPoint(slider,e.clientX,e.clientY)[vertical?1:0];
    function trackSize(){return vertical?slider.clientHeight:slider.clientWidth}
    function paintTrack(){
        const len=trackSize();if(!len||!dots.getContext)return;
        const c=canvasContext(dots,slider.clientWidth,slider.clientHeight),used=new Set();
        c.fillStyle='#ffbb63';
        for(const b of bands.slice(1)){
            const x=b.p*len;
            if(used.has(Math.round(x)))continue;
            used.add(Math.round(x));c.beginPath();c.arc(vertical?10:x,vertical?x:10,3,0,2*Math.PI);c.fill();
        }
    }
    function moveThumb(){
        const len=trackSize(),w=Math.min(len,Math.max(24,len*span/extent));
        const start=(len-w)*offset()/Math.max(1,extent-span);
        Object.assign(thumb.style,{left:(vertical?0:start)+'px',top:(vertical?start:0)+'px',width:vertical?'100%':w+'px',height:vertical?w+'px':'100%'});
    }
    slider.onpointerdown=e=>{
        e.preventDefault();slider.setPointerCapture(e.pointerId);
        const pos=trackCoord(e);
        if(e.target!==thumb){pan(pos/trackSize()*extent-span/2);render()}
        trackDrag=[pos,offset()];
    };
    slider.onpointermove=e=>{
        if(!trackDrag)return;
        const w=vertical?thumb.offsetHeight:thumb.offsetWidth;
        pan(trackDrag[1]+(trackCoord(e)-trackDrag[0])*(extent-span)/Math.max(1,trackSize()-w));render();
    };
    slider.onlostpointercapture=slider.onpointercancel=slider.onpointerup=()=>trackDrag=null;
    slider.onkeydown=e=>{if(e.key.startsWith('Arrow')){e.preventDefault();pan(offset()+(/Right|Down/.test(e.key)?80:-80))}};
    const info=make(root,'details',undefined,'step-info');
    make(info,'summary','选中步骤详情');
    const detail=make(info,'div'),reveal=button(info,'展开所在组','show-group',()=>{
        const g=nodes[indexOf(selected)],n=selected;if(g?.items.length>1){override(g,true);focus(n)}
    });
    const choices=make(root,'details',undefined,'filters');
    make(choices,'summary','搜索与筛选');
    const query=make(choices,'input',undefined,'query');
    query.placeholder='场景、地点、第450天、#20 或备注';
    const actions=make(choices,'span'),tags=make(choices,'div'),chips=make(choices,'div'),count=make(choices,'span');
    const note=make(make(info,'label','本步备注 '),'input');note.placeholder='请输入此步备注…';note.maxLength=120;note.setAttribute('aria-label','书签备注');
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
    #ab2-bird{box-sizing:border-box;position:absolute;z-index:3;right:12px;bottom:14px;width:min(260px,45%);background:#0b111bef;border:1px solid #53667c;border-radius:9px;box-shadow:0 6px 20px #0008;overflow:hidden}
    #ab2-bird>div{display:flex;align-items:center;justify-content:space-between;height:28px;box-sizing:border-box;background:#233040;padding:0 6px 0 10px;font-size:13px;touch-action:none;cursor:move}
    #ab2-bird>div>button{all:unset!important;display:inline-flex!important;align-items:center!important;justify-content:center!important;width:22px!important;height:22px!important;border-radius:6px!important;cursor:pointer!important}
    #ab2-bird>div>button:hover,#ab2-bird>div>button:focus-visible{background:#ffffff24!important}
    #ab2-bird svg,#ab2-bird b{pointer-events:none}
    #ab2-bird b{margin-right:auto}
    #ab2-bird [data-resize]{color:rgba(210,232,255,.28)}
    #ab2-bird [data-resize]:hover,#ab2-bird [data-resize]:active{color:rgba(147,221,235,.78)}
    #ab2-bird [data-resize] svg{position:absolute;inset:0}
    #ab2-bird.fold{border-radius:15px;background:#233040bb;backdrop-filter:blur(8px)}
    #ab2-bird.fold>div{height:100%;padding:0;gap:10px;justify-content:center;background:transparent}
    #ab2-bird.fold.side>div{flex-direction:column}
    #ab2-bird.fold [data-resize],#ab2-bird.fold>div>#ab2-bird-close,#ab2-bird.fold b,#ab2-bird:not(.fold)>div>svg{display:none!important}
    #ab2-timeline-map{width:100%;height:clamp(95px,15vh,158px);vertical-align:top}
    #ab2-shell #ab2-timeline-slider,#ab2-timeline-slider{position:relative;touch-action:none;cursor:pointer;border-radius:12px;background:#222f40;margin:0;padding:0;max-width:100%;min-width:0;min-height:0;flex:none}
    :is(#ab2-operation,#ab2-first-export-panel,#ab2-install-notices,#ab2-rewind-ui) button:not(#ab2-timeline-scroll *){border-radius:0;background:var(--800,#222);border:1px solid var(--600,#444);color:var(--000,#eee);padding:4px 8px}
    #ab2-rewind-ui dialog::backdrop{background:#0009}
    #ab2-rewind-ui [hidden]{display:none!important}
    #ab2-detail-options label{display:inline-flex;align-items:center;gap:6px;padding:5px}
    #ab2-detail-options h4{background:var(--800,#222);margin:5px 0;padding:4px}
    #ab2-rewind-ui .ab2-tools{display:flex;align-items:center;flex-wrap:wrap;gap:5px;font-size:.9em}
    #ab2-rewind-ui .ab2-cluster{display:inline-flex;flex-wrap:nowrap;align-items:center;gap:4px;background:var(--800,#222);border:1px solid var(--600,#444);border-radius:0;padding:3px 8px;white-space:nowrap;max-width:100%;overflow:auto;box-sizing:border-box}
    #ab2-rewind-ui .ab2-cluster>*{flex:none}
    #ab2-rewind-ui .ab2-tools label{display:inline-flex;align-items:center;gap:4px}
    .ab2-subchain{position:absolute;box-sizing:border-box;background:#47cabc0b;border:2px solid #63cbbb;border-radius:12px;transform-origin:0 0;pointer-events:none}
    #ab2-timeline-scroll .ab2-subchain button{position:sticky;left:6px;top:4px;pointer-events:auto;line-height:22px;padding:2px 8px;font-size:14px;background:#153d41;color:#bcfff3}
    @media(prefers-reduced-motion:no-preference){.ab2-subchain{animation:ab2-open .21s ease-out}@keyframes ab2-open{from{opacity:0;clip-path:inset(0 45%)}to{opacity:1;clip-path:inset(0)}}}
    #ab2-preheat-params label{display:flex;justify-content:space-between;gap:10px;margin:5px}
    #ab2-preheat-params input{width:10em}
    #ab2-history-picks,#ab2-history-legacy{display:flex;flex-flow:row wrap;align-items:center;gap:2px 14px}
    #ab2-history-sources :is(#ab2-history-picks,#ab2-history-legacy)>label{display:inline-flex;width:auto;flex:0 1 auto;max-width:100%;min-width:0;box-sizing:border-box;overflow-wrap:anywhere;cursor:pointer;min-height:2.25em}
    #ab2-history-sources input[type=checkbox]{flex:none}
    #ab2-rewind-advanced summary{cursor:pointer;color:var(--200,#ccc);padding:7px} #ab2-rewind-advanced details{margin:5px 0;padding:5px;border:1px solid var(--600,#444)} #ab2-rewind-advanced label{display:inline-flex;align-items:center;gap:5px;padding:5px}
    `);
    
    const offset=()=>vertical?view.scrollTop||0:view.scrollLeft||0;
    let branches={};
    const indexOf=n=>nodes.findIndex(g=>g.items.some(r=>r.seq===n));
    const sx=()=>view.scrollLeft||0,sy=()=>view.scrollTop||0;
    function move(x,y){
        view.scrollLeft=Math.max(0,Math.min(x,plane.width-vw));
        view.scrollTop=Math.max(0,Math.min(y,plane.height-vh));
    }
    function pan(n){move(vertical?sx():n,vertical?n:sy())}
    const birdInputs=[];
    function sizeMini(){
        const [w,h]=birdSize(pref,vertical,vw,vh);
        const edge=pref.birdSnapEdge;
        const [x,y,W,H]=birdBounds(edge,map.hidden,mini.offsetLeft,mini.offsetTop,w,h,area.clientWidth||vw,area.clientHeight||vh);
        mini.className=map.hidden?'fold '+(['left','right'].includes(edge)?'side':''):'';
        mini.style.width=W+'px';mini.style.height=H+'px';
        if(edge||mini.style.left)placeMini(x,y);
        map.style.height=Math.max(1,H-30)+'px';
        toggle.style.setProperty?.('transform','rotate('+(map.hidden?({left:-90,right:90,top:0}[edge]??180):0)+'deg)','important');
        birdInputs.forEach((input,i)=>input.value=pref[vertical?'birdPortrait':'birdLandscape'][i]);
    }
    function layout(){
        vertical=pref.axis==='y'||pref.axis==='auto'&&((host.innerWidth||1000)<640||host.innerHeight>host.innerWidth||area.clientWidth<580);
        const height=Math.max(300,Math.min(600,(host.innerHeight||800)*.56));
        area.style.cssText='position:relative;display:flex;margin:10px 0;gap:6px;flex-direction:'+(vertical?'row':'column')+';height:'+height+'px';

        if(pref.rememberMini&&Array.isArray(pref.position)&&pref.position.every(Number.isFinite))placeMini(...pref.position);
        mini.hidden=pref.navigation==='slider';slider.hidden=pref.navigation==='map';
        slider.style.cssText=vertical?'width:20px;height:100%':'height:20px;width:100%';
        vw=view.clientWidth||800;vh=view.clientHeight||height;
        span=vertical?vh:vw;
        sizeMini();
        const width=218,h=30+19*Math.max(1,pref.small.length+(!pref.small.includes(1)&&pref.anchorIcon?1:0),pref.big.length+1+(pref.anchorStrip?1:0))+19*(pref.previewEnabled&&(pref.small.includes(19)||pref.big.includes(9))?pref.previewRows-1:0);
        const {n}=timelineScale(pref,zoom,vertical?vw:vh,(vertical?width*1.35:h*1.22)+38);
        const {groups,open}=viewGroups(rows,active,pref,zoom,expanded);
        geometry=treeHint.hidden?chainGeometry(groups,pref,n,vertical,width,h,open):
            treeGeometry(rows,branches,active,pref,zoom,expanded,vertical,width,h);
        nodes=geometry.nodes;
        edges=geometry.edges||[];
        nodes.forEach((g,i)=>{
            g.i=i;
            g.colors=[...filters.values()].filter(f=>g.items.some(f.test)).map(f=>f.color);
            if(i&&!geometry.edges)edges.push(chainEdge(nodes[i-1],g,vertical));
        });
        plane=cameraPlane(geometry,zoom,vw,vh);
        ({ox,oy}=plane);
        extent=vertical?plane.height:plane.width;
        world.style.width=plane.width+'px';
        world.style.height=plane.height+'px';
        lane.dataset.axis=vertical?'y':'x';lane.dataset.count=nodes.length;
        bands=timelineGrid(geometry.edges?[...nodes].sort((a,b)=>a.main-b.main):nodes,pref.gridMode,zoom,vertical?oy:ox,extent);
        paintTrack();
        boxes.replaceChildren();collapse.hidden=!geometry.frames.length;
        for(const f of geometry.frames){
            const box=make(boxes,'div');box.className='ab2-subchain';box.style.cssText=position(f);if(!pref.animate)box.style.animation='none';if(!pref.frame)box.style.borderColor='transparent';
            button(box,'收起 ▴ '+f.group.label+' · '+(f.group.near?'当前附近 ':'')+f.group.items.length+' 步（#'+f.group.first.seq+'～#'+f.group.end.seq+'）','collapse-'+f.group.first.seq,()=>{
                override(f.group,false);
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
        moveThumb();
        if(mini.hidden||map.hidden||!map.getContext||!map.clientWidth)return;
        const w=map.clientWidth,h=map.clientHeight,c=canvasContext(map,w,h);
        projection=cameraProjection(plane,w,h,vw,vh,sx(),sy());
        const {x,y,scale,box}=projection,k=zoom*scale;
        if(!backdrop||backdrop.width!==map.width||backdrop.height!==map.height){
            backdrop=doc.createElement('canvas');
            const ctx=canvasContext(backdrop,w,h);ctx.translate(x+ox*scale,y+oy*scale);ctx.scale(k,k);
            drawEdges(ctx,k,true);
            ctx.strokeStyle='#63cbbb';ctx.lineWidth=1/k;
            for(const f of geometry.frames)ctx.strokeRect(f.x,f.y,f.w,f.h);
            birdColors(ctx,nodes,k,vertical,active,filters.size);
            if(pref.anchorMap){
                ctx.font=8/k+'px sans-serif';ctx.fillStyle='white';
                for(const g of nodes)if(g.items.some(r=>r.kind==='anchor')){
                    if(g.w*k>=10)ctx.fillText('⚓',g.x,g.y+g.h/2);
                    else ctx.fillRect(g.x,g.y-2/k,1/k,1/k);
                }
            }
        }
        c.drawImage(backdrop,0,0,w,h);
        const [a,b,width,height]=box;
        c.fillStyle='rgba(255,255,255,'+pref.opacity/100+')';c.strokeStyle='white';c.lineWidth=1.7;
        c.beginPath();c.roundRect(a,b,width,height,Math.min(5,width/2,height/2));c.fill();c.stroke();

    }
    let drag,grab;
    function placeMini(x,y){
        mini.style.left=Math.max(0,Math.min(area.clientWidth-mini.offsetWidth,x))+'px';
        mini.style.top=Math.max(0,Math.min(area.clientHeight-mini.offsetHeight,y))+'px';
        mini.style.bottom=mini.style.right='auto';
    }
    handle.onpointerdown=e=>{
        if(e.target!==handle)return;mini.style.transition='';
        handle.setPointerCapture(e.pointerId);const [x,y]=localPoint(area,e.clientX,e.clientY);grab=[x-mini.offsetLeft,y-mini.offsetTop];
    };
    handle.onpointermove=e=>{if(grab){const [x,y]=localPoint(area,e.clientX,e.clientY);placeMini(x-grab[0],y-grab[1])}};
    for(const dir of ['n','s','w','e','nw','ne','sw','se']){
        const grip=make(mini,'span'),x=dir.includes('w')?-1:dir.includes('e')?1:0,y=dir.includes('n')?-1:dir.includes('s')?1:0;
        grip.dataset.resize=dir;
        grip.style.cssText='position:absolute;touch-action:none;cursor:'+dir+'-resize;'+
            (x?(x<0?'left':'right')+':0;width:'+(y?12:6)+'px;':'left:12px;right:12px;')+
            (y?(y<0?'top':'bottom')+':0;height:'+(x?12:6)+'px;':'top:12px;bottom:12px;')+
            '';
        if(x&&y)grip.innerHTML=icon('<path d="M4 12A8 8 0 0 1 12 4" stroke-width="3.5"/>').replace('<svg ','<svg style="transform:translate('+ (x>0?-4:0)+'px,'+(y>0?-4:0)+'px) scale('+(-x)+','+(-y)+')" ');
        let drag;
        grip.onpointerdown=e=>{
            if(map.hidden||e.isPrimary===false)return;
            e.preventDefault();grip.setPointerCapture(e.pointerId);
            drag=[...localPoint(area,e.clientX,e.clientY),mini.offsetWidth,mini.offsetHeight,mini.offsetLeft,mini.offsetTop,vertical];
        };
        grip.onpointermove=e=>{
            if(!drag||drag[6]!==vertical)return;
            const [px,py]=localPoint(area,e.clientX,e.clientY),[a,b,w,h,l,t]=drag;
            if(!(x*(px-a)||y*(py-b)))return;
            const next=resizedBird(pref,vertical,w+x*(px-a),h+y*(py-b));
            const [W,H]=birdSize(next,vertical);
            if(W===mini.offsetWidth&&H===mini.offsetHeight)return;
            pref={...next,birdSnapEdge:null};sizeMini();placeMini(l+(x<0?w-W:0),t+(y<0?h-H:0));
            if(pref.rememberMini)pref.position=[mini.offsetLeft,mini.offsetTop];
            save({timelineView:pref});drawMap();
        };
        grip.onpointerup=grip.onpointercancel=grip.onlostpointercapture=()=>{drag=null};
    }
    handle.onpointerup=handle.onpointercancel=()=>{
        if(!grab)return;
        grab=null;
        pref.birdSnapEdge=snapBird(mini.offsetLeft,mini.offsetTop,mini.offsetWidth,mini.offsetHeight,area.clientWidth,area.clientHeight);
        mini.style.transition='left .14s,top .14s';
        if(pref.rememberMini)pref.position=[mini.offsetLeft,mini.offsetTop];
        sizeMini();save({timelineView:pref});
    };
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
        move((u-x-drag[0])/scale,(v-y-drag[1])/scale);
    };
    map.onpointerup=map.onpointercancel=()=>{drag=null;t.log('minimap','pan')};
    let ink=0,calibration;
    function measure(){
        const c=doc.createElement('canvas').getContext?.('2d');
        if(!c?.measureText)return;
        const sample=lane.children[0]||view,style=host.getComputedStyle?.(sample);
        c.font='14px '+(style?.fontFamily||'sans-serif');
        const m=c.measureText('森林Ag'),scale=view.getBoundingClientRect().width/view.offsetWidth;
        ink=(m.actualBoundingBoxAscent+m.actualBoundingBoxDescent)*scale*(host.visualViewport?.scale||1)||0;
    }
    doc.fonts?.ready.then(()=>{measure();if(geometry)render()});
    host.visualViewport?.addEventListener('resize',()=>{measure();if(geometry)render()});
    function render(){
        if(!ink)measure();
        const tier=textTier(pref,zoom,ink);
        if(calibration)calibration.textContent=(ink?'实测字高 '+(ink*zoom).toFixed(1)+' CSS px ≈ '+Math.round(ink*zoom*(host.devicePixelRatio||1))+' 设备像素，智能切换 '+pref.pixels.map(n=>Math.round(Math.min(n*100/ink,pref.pixels.every((v,i)=>v===timelineDefaults.pixels[i])?30:Infinity))+'%').join(' / '):'无法测量，采用固定比例')+' · '+['图形','步号','摘要','完整'][tier];
        if(links.getContext){
            links.style.left=sx()+'px';links.style.top=sy()+'px';
            links.style.width=vw+'px';links.style.height=vh+'px';
            const c=canvasContext(links,vw,vh);
            c.save();c.lineWidth=1;c.strokeStyle='rgba(130,195,165,.24)';c.beginPath();
            for(const b of bands.slice(1)){
                const x=b.start-offset();if(x<0||x>span)continue;
                c.moveTo(vertical?0:x,vertical?x:0);c.lineTo(vertical?vw:x,vertical?x:vh);
            }
            c.stroke();c.font='13px sans-serif';c.textBaseline='top';c.fillStyle='#bbdacf';
            for(const [x,label] of gridLabels(bands,offset(),span,t=>vertical?16:c.measureText(t).width))
                c.fillText(label,vertical?6:x,vertical?x:6);
            c.restore();
            c.translate(ox-sx(),oy-sy());c.scale(zoom,zoom);drawEdges(c,zoom,false);
        }
        lane.replaceChildren();
        const left=sx(),top=sy();
        const visibleNodes=visibleTreeNodes(nodes,zoom,ox,oy,left,top,vw,vh);
        if(visibleNodes.length>44&&links.getContext){
            const ctx=links.getContext('2d');
            birdColors(ctx,visibleNodes,zoom,vertical,active,filters.size);
        }
        for(const g of visibleNodes.slice(0,44)){
            const r=g.first,big=g.items.length>1,cur=r.seq<=active&&active<=g.end.seq;
            const b=button(lane,undefined,'moment-'+r.seq,async()=>{
                if(performance.now()<blockUntil){previousClick=null;return;}
                if(g.capsule){await t.manage(sessions.value,g.capsule.id,{collapsed:false});await refresh(sessions.value)}
                else if(big){override(g,true)}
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
            const anchors=g.items.filter(x=>x.kind==='anchor');
            const label=x=>pref.previewEnabled&&x.preview?previewSlice(x.preview,pref.previewLimit):'';
            lines.push(big?[label(r),label(g.end)].filter(Boolean).join(' → '):label(r));
            if(big){
                lines[0]=[pref.showName?g.label:'',pref.showSize?g.items.length+' 步':''].filter(Boolean).join(' · ');
                lines[4]=groupMarks(g.items,active,pref,hitSteps);
            }else if(!pref.anchorIcon)lines[0]=lines[0].replace(' ⚓','');
            b.title=lines.filter(Boolean).join(' · ')+(g.parent?' · 组内步骤':'');
            if(!big)lines[6]=realStamp(r);
            b.setAttribute('aria-label',b.title||'展开分组');
            const keys=(big?pref.big:pref.small).filter(k=>tier===3||tier===2&&(big?[1,2]:[1,2,3,5]).includes(k)||tier===1&&k===1);
            const visible=keys.map(k=>lines[k-1]).filter(Boolean);
            if(big)visible.unshift((tier>1&&keys.length?'▸ 展开分组':'▸')+(pref.anchorCount&&anchors.length&&(tier||pref.farIcons)?'  ⚓ × '+anchors.length:''));
            if(!big&&tier&&!keys.includes(1)&&anchors.length&&pref.anchorIcon)visible.unshift('⚓');
            if(big&&pref.anchorStrip&&anchors.length){
                const strip=make(b,'span');strip.style.cssText='position:absolute;left:6%;width:88%;bottom:2px;height:17px';
                strip.title=anchors.map(a=>'#'+a.seq).join(' ');
                const bins=new Set();for(const a of anchors){const x=Math.round(12*(a.seq-r.seq)/(g.end.seq-r.seq));if(!bins.has(x))make(strip,'small','⚓').style.cssText='position:absolute;left:'+x*8+'%;font-size:10px';bins.add(x)}
            }
            if(g.capsule)visible.splice(0,visible.length,'🌿 '+g.capsule.name+'（共 '+g.capsule.count+' 步）▸ 展开');
            if(g.fork){
                const pts=g.fork.vertices;
                b.classList.remove('multicolor');
                b.style.clipPath='polygon('+pts.map(([x,y])=>x+'px '+y+'px').join(',')+')';
                b.style.border='none';b.style.borderRadius='0';
                b.style.textAlign='center';
                b.style.padding=vertical?'6px '+g.w*.16+'px '+g.h*.22+'px':'6px '+g.w*.23+'px 6px 8px';
                b.style.lineHeight=Math.min(19,Math.floor((g.h*(vertical?.76:1)-12)/(visible.length+1)))+'px';
                const rim=make(b,'canvas');rim.width=Math.ceil(g.w*2);rim.height=Math.ceil(g.h*2);
                rim.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
                const ctx=rim.getContext('2d');ctx.scale(2,2);ctx.lineWidth=7;
                const colors=g.colors.length?g.colors:[selected===r.seq?'#ffd673':cur?'#67edcf':'#8abbd4'];
                ctx.beginPath();pts.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();
                const gradient=ctx.createLinearGradient(0,0,g.w,g.h);
                colors.forEach((color,i)=>{gradient.addColorStop(i/colors.length,color);gradient.addColorStop((i+1)/colors.length,color)});
                ctx.strokeStyle=gradient;ctx.stroke();
                visible.unshift('⑂ '+g.fork.ports.length+' 分支');
            }
            for(const line of visible){
                const text=String(line),max=Math.max(6,Math.floor((g.w-20)/14));
                const long=text.length>max && /[一-龥]/.test(text);
                const summary=long && (text===lines[big?5:1]||text===r.bookmarkNote||text===r.characterInfo||tier<2);
                const span=make(b,'span',summary&&text!==lines.at(-1)?Array.from(text).slice(0,max-1).join('')+'…':text);
                if(text===lines.at(-1))span.style.cssText='display:-webkit-box;-webkit-box-orient:vertical;white-space:normal;-webkit-line-clamp:'+pref.previewRows;
            }
            const flags=!big&&!tier&&pref.farIcons?lines[0].slice(('#'+r.seq).length):'';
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
        selected=rows.find(x=>x.seq>=n)?.seq??rows.at(-1)?.seq??1;
        const r=rows.find(x=>x.seq===selected),g=nodes[indexOf(selected)];
        reveal.hidden=!g||g.items.length<2;
        const values=r?stepDetails(r,active,g,rows,pref):[];
        detail.textContent=r?'':'暂无已落盘步骤';
        if(r){
            const show=i=>pref.details.includes(i)&&values[i-1];
            const line=ids=>{
                const parts=ids.map(show).filter(Boolean);
                if(!parts.length)return;
                const row=make(detail,'div');row.style.cssText='display:flex;flex-wrap:wrap;gap:4px 12px;margin:5px 0';
                for(const text of parts)make(row,'span',text).style.cssText='background:var(--800,#222);padding:2px 5px';
            };
            const top=[1,2,3,4,6,5,7,22,23];
            values[22]=({protection:'🛡️',snapshot:'📌'})[values[22]]||values[22];
            if(!treeHint.hidden)values[0]+='  '+(branches[r.branchId??0]?.name||'主干');
            line(top);
            if(show(19))make(detail,'div',show(19)+(r.previewSource?' · '+r.previewSource:'')).style.cssText='border-left:3px solid #96badd;padding:5px 9px';
            line(pref.details.filter(i=>!top.includes(i)&&i!==19&&!(i===30&&show(19))));
        }
        branchBar.hidden=treeHint.hidden;
        const branch=branches[r?.branchId??0];
        pin.textContent=branch?.pinned?'取消保护':'保护分支';
        foldBranch.textContent=branch?.collapsed?'展开旁支':'折叠旁支';
        note.value=r?.bookmarkNote||'';
        if(g&&centre)move(ox+(g.x+g.w/2)*zoom-vw/2,oy+(g.y+g.h/2)*zoom-vh/2);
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
        const lostPrecision=zoom<1e-6;
        zoom=cameraZoom(z);reset.textContent=zoomLabel(zoom);
        layout();
        const g=nodes[indexOf(seq)];
        if(lostPrecision&&zoom>=1e-6){focus(selected);return}
        if(g)move((g.x+(u-anchor.x)*g.w/anchor.w)*zoom+ox-x,(g.y+(v-anchor.y)*g.h/anchor.h)*zoom+oy-y);
        render();t.log('zoom','change',{count:Math.round(100*zoom)});
    }
    button(scale,'−','zoom-out',()=>zoomTo(zoom/1.15));
    const reset=button(scale,'100%','zoom-reset',()=>{zoomTo(1);focus(selected)});
    button(scale,'+','zoom-in',()=>zoomTo(zoom*1.15));
    const gridModes={gameDay:'游戏内时间',realDate:'现实日期',saveSegment:'导入存档分段',none:'关闭分格'};
    const grid=select(separator,gridModes);grid.id='ab2-grid-mode';grid.onchange=()=>change('gridMode',grid.value);
    make(separator,'span','分隔');
    const nav=select(navigation,{both:'小窗和滑条',map:'仅鸟瞰小窗',slider:'仅滑条'});nav.id='ab2-map-mode';
    const opts=cluster();
    const inner=select(inside,{line:'不折叠',s:'S 型',w:'紧凑 W 型',point:'尖角 S 型'});
    inner.id='ab2-inner-fold';
    const innerN=number(inside,'inner-count');make(inside,'span','格一折');
    const nearby=select(bar,{near:'当前附近展开',all:'全部合并',open:'逐组展开'});nearby.id='ab2-scope';
    const collapse=button(bar,'收起已展开组','collapse-all',()=>{for(const f of geometry.frames)for(const r of f.group.items)expanded.set(r.seq,false);layout();focus(selected)});
    const flags={};
    for(const [k,label] of [['autoTurn','自动调整每折格数'],['autoMerge','自动合并与展开']]){
        const el=flags[k]=make(make(opts,'label',label),'input',undefined,k);
        el.type='checkbox';el.onchange=()=>change(k,el.checked);
    }
    fold.onchange=()=>change('fold',fold.value);
    turns.onchange=()=>change('count',foldCount(turns.value));
    inner.onchange=()=>change('inner',inner.value);
    innerN.onchange=()=>change('innerCount',foldCount(innerN.value));
    nearby.onchange=()=>change('scope',nearby.value);
    nav.onchange=()=>{map.hidden=false;change('navigation',nav.value)};
    const toggle=button(handle,'','bird-toggle',()=>{map.hidden=!map.hidden;toggle.title=map.hidden?'展开':'收起';sizeMini();drawMap()});
    toggle.title='收起';toggle.innerHTML=icon('<path d="M3 6L8 11L13 6"/>');
    const closeBird=button(handle,'','bird-close',()=>change('navigation','slider'));
    closeBird.title='关闭';closeBird.innerHTML=icon('<path d="M4 4L12 12M4 12L12 4"/>');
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
        }else{
            const [x,y]=localPoint(view,e.clientX,e.clientY);
            const [a,b]=localPoint(view,prior.clientX,prior.clientY);
            move(sx()+a-x,sy()+b-y);
        }
    };
    view.onpointerup=view.onpointercancel=e=>{if(points.get(e.pointerId)?.drag)blockUntil=performance.now()+350;points.delete(e.pointerId)};
    view.onpointerleave=e=>{if(!view.hasPointerCapture?.(e.pointerId))points.delete(e.pointerId)};
    let resize;
    if(host.ResizeObserver)new host.ResizeObserver(()=>{
        host.cancelAnimationFrame(resize);
        resize=host.requestAnimationFrame(()=>{if(area.clientWidth){
            measure();
            const oldAxis=vertical,cx=(sx()+vw/2-ox)/zoom,cy=(sy()+vh/2-oy)/zoom;
            layout();
            if(vertical!==oldAxis||!nodes.length)focus(selected);
            else{move(ox+cx*zoom-vw/2,oy+cy*zoom-vh/2);render()}
        }});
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
        removeChain.disabled=!s;
        for(const x of list)make(sessions,'option',(x.character||'进度')+' · '+new Date(x.updatedAt).toLocaleString()+' · '+(x.nodeCount??x.headSeq)+' 步').value=x.sessionId;
        if(s)sessions.value=s.sessionId;
        active=s&&s.sessionId===live?.sessionId?live.activeSeq:s?.activeSeq||0;
        branches=s?.branches||{};
        treeHint.hidden=Object.keys(branches).length<2;
        rows=data;external=!!s?.external;previousClick=null;
        const token=[s?.sessionId,s?.generation,s?.headSeq,rows.at(-1)?.sha256].join('/');
        if(identity!==token)expanded.clear();identity=token;buildTags();
        focus(active);
        notice.textContent='当前 #'+active+' · 已校验 '+rows.length+' 步 · 待写 '+t.status().pending+(s?.external?' · 外部来源，仅恢复可信内容':'');
        t.warm();
        await showUndo();
    }
    sessions.onchange=()=>{invalidate();t.log('session','select');refresh(sessions.value).catch(e=>notice.textContent=e.message)};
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
        hitSteps=new Set(hits.map(r=>r.seq));count.textContent='共命中 '+hits.length+' 步 ';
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
        add('⚓ 完整锚点',r=>r.kind==='anchor');
        add('⚔️ 战斗',r=>r.combat);
        add('⚠️ 衣物异常',r=>r.clothesAlert);
        updateHits();
    }
    const clean=text=>text.toLowerCase().replaceAll(' ','');
    const search=button(actions,'搜索','rewind-search',()=>{
        const q=clean(query.value.trim());
        if(!q)return;
        const test=r=>/^#?\d+$/.test(q)?r.seq===Number(q.replace('#','')):
            clean([pref.searchID?r.title:'',r.cnTitle,r.cnLocation,pref.searchNotes?r.bookmarkNote:'',pref.searchPreview&&pref.previewEnabled?r.preview:"",'第'+r.day+'天'].join('|')).includes(q);
        if(!filters.has('搜索 '+q))filter('搜索 '+q,test);
        const hit=rows.find(test);
        if(!hit)throw Error('没有找到该步');
        focus(hit.seq);
    });
    query.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)search.click()};
    button(actions,'◀ 上一处','hit-prev',()=>{if(hits.length)focus((hits.findLast(r=>r.seq<selected)||hits.at(-1)).seq)});
    button(actions,'下一处 ▶','hit-next',()=>{if(hits.length)focus((hits.find(r=>r.seq>selected)||hits[0]).seq)});
    button(actions,'清空筛选','filter-clear',()=>{filters.clear();query.value='';updateHits()});
    async function editBookmark(toggle){
        const r=rows.find(x=>x.seq===selected);if(!r||r.seq!==selected||r.sessionId&&sessions.value!==r.sessionId)throw Error('请重新选择步骤');
        const star=toggle?!r.star:!!note.value||!!r.star,bookmarkNote=note.value.slice(0,120);
        await t.store.bookmark(sessions.value,r.seq,star,bookmarkNote,r);
        Object.assign(r,{star,bookmarkNote});updateHits();focus(selected);
    }
    const branchBar=make(info,'div');branchBar.className='ab2-tools';
    function confirmAction(message){
        return new Promise(resolve=>{
            const modal=make(root,'dialog',undefined,'tree-confirm');
            modal.style.cssText='background:var(--850,#111);color:var(--000,#eee);border:1px solid var(--150,#777);border-radius:0;padding:16px;max-width:min(90vw,34em)';
            make(modal,'h3','确认操作').style.cssText='display:block;background:var(--800,#222);color:var(--000,#eee);border-bottom:1px solid var(--600,#444);margin:-16px -16px 14px;padding:8px 16px;font-size:1.12em;text-align:center';
            make(modal,'p',message);
            modal.onclose=()=>{resolve(modal.returnValue==='yes');modal.remove()};
            button(modal,'取消','tree-cancel',()=>modal.close());
            button(modal,'确认','tree-ok',()=>modal.close('yes'));
            modal.showModal();
        });
    }
    async function editBranch(action){
        const id=sessions.value,key=rows.find(x=>x.seq===selected)?.branchId??0,b=branches[key];
        if(!b)return;
        const patch=action==='name'?{name:host.prompt('分支名称',b.name)}:
            action==='pin'?{pinned:!b.pinned}:action==='fold'?{collapsed:!b.collapsed}:{remove:true};
        if(patch.remove&&!await confirmAction('删除「'+b.name+'」独有步骤？共享祖先及附件引用将保留。'))return;
        await t.manage(id,key,patch);await refresh(id);
    }
    button(branchBar,'重命名分支','branch-name',()=>editBranch('name'));
    const pin=button(branchBar,'保护分支','branch-pin',()=>editBranch('pin'));
    const foldBranch=button(branchBar,'折叠旁支','branch-fold',()=>editBranch('fold'));
    button(branchBar,'删除分支','branch-delete',()=>editBranch('remove'));
    const tools=make(info,'div');
    tools.style.cssText='display:flex;gap:5px;flex-wrap:wrap';
    button(tools,'⭐ 标星 / 取消','star',()=>editBookmark(true));
    button(tools,'保存备注','note',()=>editBookmark(false));
    button(tools,'◉ 当前步','rewind-home',()=>focus(active));
    button(tools,'前一步','rewind-previous-step',()=>focus(rows.find(r=>r.seq===selected)?.parentStepId??selected-1));
    button(tools,'后一步','rewind-next-step',()=>focus(rows.find(r=>(r.parentStepId??r.seq-1)===selected)?.seq??selected));
    let previousClick,busy=false,external=false;
    const dialog=make(root,'dialog',undefined,'rewind-confirm');
    dialog.style.cssText='background:var(--850,#111);color:var(--000,#eee);border:1px solid var(--150,#777);border-radius:0;padding:16px;max-width:min(90vw,34em)';
    make(dialog,'h3','确认回溯').style.cssText='display:block;background:var(--800,#222);color:var(--000,#eee);border-bottom:1px solid var(--600,#444);margin:-16px -16px 14px;padding:8px 16px;font-size:1.12em;text-align:center';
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
        if(twice&&pref.doubleClick)prepare(true);
    }
    function prepare(modal){
        const r=rows.find(x=>x.seq===selected),status=t.status(),live=status.session;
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
            const target=t.store.get?await t.store.get('stepHeaders',[p.id,p.n]):rows.find(x=>x.seq===p.n);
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
    button(tools,'准备恢复','rewind-prepare',()=>prepare(false));
    const apply=button(tools,'确认恢复到此步','rewind-apply',commitJump);
    apply.disabled=true;
    const advanced=make(root,'details',undefined,'rewind-advanced');
    make(advanced,'summary','⚙️ 高级选项');
    let usageText;
    advanced.ontoggle=async()=>{
        t.log('advanced',advanced.open?'open':'close');
        usageText??=make(advanced,'p',undefined,'timeline-usage');
        usageText.hidden=!advanced.open;
        if(advanced.open&&t.usage)usageText.textContent=await t.usage();
    };
    if(backup){
        const panel=make(advanced,'details',undefined,'history-sources');
        make(panel,'summary','从历史存档生成回溯差分链');
        const picks=make(panel,'div',undefined,'history-picks'),legacy=make(panel,'details');
        make(legacy,'summary','展开旧式原生槽');
        const old=make(legacy,'div',undefined,'history-legacy'),selected=new Set(),legacySelected=new Set();
        function choices(parent,sources,set){
            parent.replaceChildren();set.clear();
            for(const src of sources){
                const c=make(make(parent,'label',src.title),'input');
                c.type='checkbox';c.onchange=()=>c.checked?set.add(src):set.delete(src);
            }
        }
        button(panel,'读取可选存档','history-list',async()=>{
            choices(picks,backup.service.historySources(await backup.game.keys()||[],await backup.store.list()),selected);
        });
        legacy.ontoggle=()=>choices(old,legacy.open?backup.service.historySources([],[],backup.service.readLegacyNativeSlots()):[],legacySelected);
        const preview=make(make(panel,'label','用离屏沙箱补齐正文'),'input');preview.type='checkbox';
        const message=make(panel,'p');
        let task;
        t.generate=async sources=>{
            if(task)throw Error('正在建链');
            task=new AbortController();
            try{
                const result=await t.buildHistory(sources,{preview:preview.checked,signal:task.signal,confirm:m=>host.confirm(m),
                    progress:(i,n,label)=>message.textContent=label+' '+i+'/'+n});
                if(result.length)await refresh(result[0].sessionId);
                return message.textContent='已生成 '+result.length+' 条时间线';
            }catch(e){message.textContent=e.message;throw e}finally{task=null}
        };
        button(panel,'对已选存档生成回溯差分链','history-build',()=>t.generate([...selected,...legacySelected]));
        button(panel,'取消生成','history-cancel',()=>task?.abort());
    }
    const heat=make(advanced,'div',undefined,'rewind-heat');
    button(heat,'开始预热','preheat-start',()=>t.preheat());
    button(heat,'预热状态','preheat-refresh',()=>notice.textContent='缓存 '+t.status().cached+' 帧');
    button(heat,'取消预热','preheat-cancel',()=>t.cancel());
    const box=backup?make(advanced,'details',undefined,'preheat-params'):doc.createElement('details');
    make(box,'summary','回溯参数 · 10 项');
    const inputs={}, labels=['锚点间隔','补帧余量','单次补帧','缓存帧数','缓存字节','重建读取数','重建字节','重建毫秒','预热间隔 ms','忙时等待 ms'];
    const msg=make(backup?box:heat,'p');
    Object.keys(t.params).forEach((k,i)=>{
        const input=inputs[k]=make(make(box,'label',labels[i]),'input',k);
        input.type='number';input.min=1;input.max=AB2_CONSTANTS.BUDGETS.timelineLimits[k];
        input.onchange=()=>t.log('setting','edit',{message:k});
    });
    const depthBox=make(advanced,'label','原生历史步数（2～100）');
    const depth=make(depthBox,'input',undefined,'native-depth');
    depth.type='number';depth.min=2;depth.max=100;
    const key=AB2_CONSTANTS.STORAGE.localKeys.settings;
    const settings=()=>backup?backup.settings():passiveJSON(host.localStorage.getItem(key)||'{}');
    const settingsPanel=advanced;
    const controls=[],sections=[];
    const defaults=timelinePreferences({});
    function saveView(next){
        try{save({timelineView:next});layout();focus(selected,false)}
        catch(e){notice.textContent='保存失败 '+e.message;for(const fn of controls)fn()}
    }
    function change(k,value){
        const next={...pref,[k]:value};
        if(k==='autoMerge'&&!value)next.scope=viewGroups(rows,active,pref,zoom,expanded).scope;
        if(k==='inner')next.innerEdited=true;
        if(k==='scope')next.scopeEdited=true;
        if(k==='scope'||k==='merge')expanded.clear();
        if(k==='low'&&value>pref.high||k==='high'&&value<pref.low){
            host.alert('合并阈值不能高于全部展开阈值');for(const fn of controls)fn();return;
        }
        saveView(next);
    }
    let part;
    function section(title,help){
        const parent=make(settingsPanel,'details',undefined,'pref-panel-'+(sections.length+1));
        make(parent,'summary',title);
        if(help)make(parent,'p',help);
        const keys=new Set();part={parent,keys};sections.push(part);
        if(sections.length<18)button(parent,'恢复本区默认','reset-'+sections.length,()=>{
            if(!host.confirm('恢复 '+title+' 中的 '+[...keys].join('、')+'？'))return;
            if(keys.has('timeline')){const timeline={...t.params};for(const k in timeline)if((k==='anchorInterval')===title.startsWith('14'))timeline[k]=AB2_CONSTANTS.BUDGETS.timeline[k];save({timeline})}
            saveView({...pref,...Object.fromEntries([...keys].filter(k=>k!=='timeline').map(k=>[k,defaults[k]]))});
        });
        return parent;
    }
    function field(k,label,options,index){
        const parent=make(part.parent,'label',label+' ');
        const range=Array.isArray(options);
        const input=options&&!range?select(parent,options):make(parent,'input');
        input.id='ab2-pref-'+k+(index==null?'':'-'+index);
        part.keys.add(k);
        if(range){input.type='number';[input.min,input.max]=options;input.style.width='6em'}
        if(!options)input.type='checkbox';
        const slide=range&&options[1]===240?make(parent,'input'):null;
        if(slide){slide.type='range';slide.min=0;slide.max=240;slide.oninput=()=>input.value=slide.value;slide.onchange=()=>input.onchange()}
        const update=()=>{
            const value=index==null?pref[k]:pref[k][index];
            if(options)input.value=value;else input.checked=value;
            if(slide)slide.value=value;
            if(k==='innerCount'||k==='count')input.disabled=k==='count'?pref.fold==='line'||pref.autoTurn:pref.inner==='line';
        };
        controls.push(update);
        input.onchange=()=>{
            let value=!options?input.checked:range?+input.value:input.value;
            if(range&&(!Number.isInteger(value)||!input.value||value<options[0]||value>options[1])){
                host.alert(label+' 范围 '+options.join('～'));update();return;
            }
            if(index!=null){
                const a=pref[k].slice();a[index]=value;
                if(a[0]>a[1]||a[1]>a[2]){host.alert('请按从小到大填写');update();return}
                value=a;
            }
            change(k,value);
        };
    }
    function fields(k,names,title){
        section(title);part.keys.add(k);
        names.forEach((text,i)=>{
            const input=make(make(part.parent,'label',text),'input',undefined,'view-'+k+'-'+(i+1));
            input.type='checkbox';
            controls.push(()=>input.checked=pref[k].includes(i+1));
            input.onchange=()=>change(k,names.map((_,j)=>j+1).filter(j=>j===i+1?input.checked:pref[k].includes(j)));
        });
    }
    const folds={line:'不折叠',s:'直角 S',w:'紧凑 W',point:'尖角 S'};
    section('01 基础与页面');
    field('axis','主轴',{auto:'自动',x:'横轴',y:'竖轴'});field('rememberPanels','记住详情和筛选开合');
    section('02 主链排布','直角 S 按每列格数。W 与尖角 S 按两拐点之间的步数，1 步时同为交错双排。');
    field('fold','主链',folds);field('count','每折',[1,100]);field('autoTurn','自动调整主链每折格数');
    section('03 合并规则');
    field('merge','合并依据',modes);field('scope','关闭自动时',{near:'附近展开',all:'全部合并',open:'逐组展开'});field('radius','当前前后各几步',[0,100000]);
    section('04 组内展开');field('inner','组内',folds);field('innerCount','每折',[1,100]);field('frame','组框');field('animate','展开动画');
    section('05 缩放与分组','低于下限合并，高于上限逐组展开，含端点按附近范围。');
    field('autoMerge','自动合并与展开');field('low','下限 %',[0,240]);field('high','上限 %',[0,240]);
    field('keepOpen','优先手动展开');field('keepClosed','优先手动收起');
    button(part.parent,'清除手动覆盖','clear-overrides',()=>{expanded.clear();layout();focus(selected)});
    section('06 文字可读性','推荐智能档在 30% 及以上保留全部已选字段。可按样字调整，或选始终显示。固定比例填 0 可取消对应限制。');
    field('textMode','策略',{smart:'智能识别',fixed:'固定比例',always:'始终显示'});
    calibration=make(part.parent,'p');
    for(const k of ['levels','pixels'])['步号','摘要','完整'].forEach((name,i)=>{
        field(k,name+(k==='levels'?' %':' px'),k==='levels'?[0,240]:[1,40],i);
        if(k==='pixels'){const demo=make(part.parent,'span','森林 #25');controls.push(()=>demo.style.fontSize=pref.pixels[i]+'px')}
    });
    field('farIcons','极远保留标记');
    section('07 鸟瞰与导航');field('gridMode','背景分格',gridModes);field('navigation','导航',{both:'小窗和滑条',map:'仅小窗',slider:'仅滑条'});
    field('birdSyncAspect','自动同步外框与查看窗口比例');
    for(const [i,key,label,min,max] of [[0,'birdWidth','宽度 px',110,650],[1,'birdHeight','高度 px',70,500]]){
        const input=make(make(part.parent,'label',label),'input');
        Object.assign(input,{type:'number',min,max,id:'ab2-pref-'+key});
        input.style.width='6em';birdInputs.push(input);
        input.onchange=()=>{
            const pair=pref[vertical?'birdPortrait':'birdLandscape'].slice();
            if(!input.value||!Number.isInteger(+input.value))return sizeMini();
            pair[i]=+input.value;saveView(resizedBird(pref,vertical,...pair));
        };
    }
    part.keys.add('birdLandscape');part.keys.add('birdPortrait');
    field('opacity','白框填充 %',[0,90]);field('rememberMini','记住小窗位置');
    button(part.parent,'恢复鸟瞰默认尺寸与位置','reset-map',()=>{mini.style.left=mini.style.top='';mini.style.right='12px';saveView({...pref,birdLandscape:[260,145],birdPortrait:[145,260],birdSyncAspect:true,birdSnapEdge:null,position:null})});
    fields('small',timelineFields,'08 小格显示内容');
    fields('big',groupFields,'09 折叠大格显示内容');
    field('showName','名称');field('showSize','步数');
    const quick=make(info,'div',undefined,'detail-options');quick.hidden=true;
    button(tools,'⚙ 显示项','detail-toggle',()=>quick.hidden=!quick.hidden).style.marginLeft='auto';
    for(const [name,ids] of [['精简默认',timelineDefaults.details],['全选',detailLabels.map((_,i)=>i+1)],['仅核心',[1,2,3,5,6]]])
        button(quick,name,'preset-'+ids.length,()=>change('details',ids));
    detailLabels.forEach((name,i)=>{
        if([0,9,16,30].includes(i))make(quick,'h4',({0:'位置与时间',9:'状态与备注',16:'记录与预览',30:'角色与环境'})[i]);
        const input=make(make(quick,'label',name),'input',undefined,'quick-detail-'+(i+1));
        input.type='checkbox';
        controls.push(()=>input.checked=pref.details.includes(i+1));
        input.onchange=()=>change('details',detailLabels.map((_,j)=>j+1).filter(j=>j===i+1?input.checked:pref.details.includes(j)));
    });
    fields('details',detailLabels,'10 选中步骤详情');field('detailOpen','默认展开详情');
    section('11 正文预览','新步从当时可见正文取首句，旧步无可信记录时留空。');
    field('previewEnabled','采集和显示');field('previewLimit','卡片字数',[1,240]);field('previewRows','卡片行数',[1,8]);field('searchPreview','参与搜索');
    section('12 搜索与筛选','多选按并集去重，上一处和下一处循环定位。');
    field('filterOpen','默认展开筛选');field('searchNotes','搜索备注');field('searchID','搜索原场景 ID');
    for(const color of palette)make(part.parent,'span',' ● ').style.color=color;
    section('13 折叠组特殊标记','需勾选第 09 区特殊标记计数。');
    for(const [k,name] of Object.entries({showStar:'星标',showShield:'保护',showSnapshot:'快照',showCombat:'战斗',showHit:'命中',showAlert:'衣物异常',showCurrent:'当前步'}))field(k,name);
    section('14 锚点','间隔越小，通常占用越大，重建路径越短。只影响后续采集。');
    for(const [k,name] of Object.entries({anchorIcon:'小格 ⚓',anchorCount:'大格 ⚓ 数量',anchorStrip:'大格位置线',anchorMap:'鸟瞰图 ⚓'}))field(k,name);
    const intervalHint=make(part.parent,'p');
    section('15 回溯操作','单击选中，双击需确认。前后一步只定位，恢复前自动保护，可在顶部撤回。');
    field('doubleClick','鼠标或触屏双击恢复');
    const checkPanel=section('16 差分链校验与修复','先校验，再选择修复方式。覆盖前自动保留最近一份原链。摘要一致无法证明来源可信或保证跨版本加载。');
    const performancePanel=section('17 高级性能','与「其他」页同步，按现有上限校验。');
    for(const k in inputs){
        const sectionIndex=k==='anchorInterval'?13:16;
        const target=sections[sectionIndex];target.keys.add('timeline');
        const el=make(make(target.parent,'label',labels[Object.keys(inputs).indexOf(k)]+' (1～'+inputs[k].max+') '),'input',undefined,'param-'+k);
        el.type='number';el.min=1;el.max=inputs[k].max;el.style.width='8em';
        controls.push(()=>el.value=t.params[k]);
        el.onchange=()=>{
            const timeline={...t.params,[k]:+el.value};
            try{if(!Number.isInteger(+el.value)||+el.value<1||+el.value>+el.max)throw Error('参数越界');save({timeline})}
            catch(e){host.alert(e.message);el.value=t.params[k]}
        };
    }
    section('18 恢复默认','重置回溯显示、手势与十项性能参数。保留历史、书签和原生历史步数。');
    button(part.parent,'恢复回溯默认值','reset-preferences',()=>{
        if(host.confirm('重置全部回溯偏好及性能参数？')){
            expanded.clear();save({timelineView:defaults,timeline:AB2_CONSTANTS.BUDGETS.timeline});layout();focus(selected)
        }
    });
    const scope=select(checkPanel,{selected:'所选会话',current:'当前会话',all:'全部会话'});
    const limits=['起始步','终止步'].map(label=>{
        const input=make(make(checkPanel,'label',label+'（可空）'),'input');input.type='number';input.min=1;input.style.width='6em';return input;
    });
    const summaryCard=make(checkPanel,'div',undefined,'audit-summary');
    summaryCard.style.cssText='white-space:pre-wrap;background:#172d36;padding:10px;border-left:3px solid #61c9bd;overflow-wrap:anywhere';
    const auditDetail=make(checkPanel,'details',undefined,'audit-json');
    make(auditDetail,'summary','▶ 查看原始技术明细（JSON）');
    const report=make(auditDetail,'pre',undefined,'audit-report');
    report.style.cssText='white-space:pre-wrap;max-height:45vh;overflow:auto';
    let checking,verified;
    const start=button(checkPanel,'全量差分校验','audit-full',()=>audit());
    const stop=button(checkPanel,'取消','audit-stop',()=>checking?.abort());
    const auditActions=make(checkPanel,'div',undefined,'audit-actions');
    const overwrite=button(auditActions,'修复并覆盖当前时间链','audit-overwrite',()=>audit('overwrite'));
    const copy=button(auditActions,'修复并另存为新会话','audit-copy',()=>audit('copy'));
    button(auditActions,'导出时间链备份','audit-export',async()=>{
        try{
            const {blob,name}=await chainDownload(host,t,verified);
            await ab2SaveFile(host,blob,name,text=>summaryCard.textContent=text);
        }
        catch(e){summaryCard.textContent=e.message}
    });
    const undo=button(checkPanel,'↩ 撤回覆盖前时间链','audit-undo',async()=>{
        if(checking||!host.confirm('将替换当前链，包括覆盖后新增的步骤和书签。确认撤回？'))return;
        const id=undo.dataset.id;
        lock(true);
        try{
            const session=await t.store.get('sessions',id);
            await rewriteChain(host,t.store,session,{undo:true,time:+undo.dataset.time});
            invalidate();await refresh(id);summaryCard.textContent='已撤回，恢复覆盖前时间链。';
        }catch(e){summaryCard.textContent=e.message}finally{lock(false)}
    });
    async function showUndo(){
        undo.hidden=true;
        if(!t.store.get)return;
        const id=scope.value==='current'?t.status().session?.sessionId:sessions.value;
        if(!id||scope.value==='all')return;
        const b=await t.store.get('sessions',undoKey(id));
        if(b?.hiddenBackupFor===id){
            undo.dataset.id=id;undo.dataset.time=b.backedUpAt;
            undo.textContent='↩ 撤回覆盖前时间链 · '+new Date(b.backedUpAt).toLocaleString()+' · '+b.headSeq+' 步';
            undo.hidden=false;
        }
    }
    function lock(b){
        for(const el of [scope,sessions,...limits,start,undo])el.disabled=b;
        stop.hidden=!checking;
    }
    function invalidate(){
        verified=null;auditActions.hidden=auditDetail.hidden=summaryCard.hidden=true;auditDetail.open=false;
    }
    invalidate();lock(false);undo.hidden=true;
    scope.onchange=()=>{invalidate();showUndo()};
    for(const el of limits)el.oninput=invalidate;
    async function audit(mode){
        if(checking||mode&&!verified)return;
        const job=checking=new AbortController(),results=[];
        lock(true);summaryCard.hidden=false;auditDetail.open=false;auditActions.hidden=auditDetail.hidden=true;
        try{
            const ids=mode?[verified]:scope.value==='all'?(await t.store.list()).map(x=>x.sessionId):[scope.value==='current'?t.status().session?.sessionId:sessions.value];
            if(!ids.length||!ids[0])throw Error('没有可校验的会话');
            for(const id of ids){
                const result=await inspectTimeline(host,t,id,{full:true,copy:mode==='copy',overwrite:mode==='overwrite',allowPrefix:true,
                    signal:job.signal,from:+limits[0].value,to:+limits[1].value,
                    progress:(n,to,stage='正在全量校验第')=>summaryCard.textContent=stage+' '+n+' / '+to+' 步…',
                    confirm:r=>{
                        const cut=r.连续有效<r.总步;
                        const msg=cut?'保留 #1～#'+r.连续有效+'，隔离 #'+(r.连续有效+1)+'～#'+r.总步+'（含断点后的可读步骤）。':'补齐表头与正文。';
                        return confirmAction(msg+(mode==='copy'?'另存为新会话？':'覆盖前将替换上一份隐藏留底。确认覆盖？'));
                    }});
                results.push(result);
                if(result.目标){
                    if(result.连续有效<result.总步&&mode==='overwrite'&&t.status().session?.sessionId===id)t.reset();
                    await refresh(result.目标);
                }
            }
            report.textContent=JSON.stringify(results,null,2);auditDetail.hidden=false;
            summaryCard.textContent=results.map(r=>(results.length>1?r.会话+'\n':'')+auditSummary(r)+(r.目标?'\n修复完成，补齐正文 '+(r.补齐正文||0)+' 步，提取失败 '+(r.提取失败||0)+' 步。请重新校验。':'')).join('\n');
            const [r]=results;
            if(ids.length===1&&!r.目标){
                verified=ids[0];auditActions.hidden=false;
                copy.disabled=overwrite.disabled=!!(r.未检||!r.连续有效||r.选区[1]!== (r.最大步号??r.总步)||r.选区[0]!==1||r.问题.some(e=>!e.startsWith('#')&&e!=='目录数量不符'));
                if(copy.disabled)summaryCard.textContent+='\n请完整校验有连续有效前段的会话后再修复。';
            }
        }catch(e){summaryCard.textContent=e.message}
        finally{checking=null;lock(false);await showUndo()}
    }
    choices.ontoggle=()=>{if(pref.rememberPanels&&choices.open!==pref.filterOpen)change('filterOpen',choices.open)};
    info.ontoggle=()=>{if(pref.rememberPanels&&info.open!==pref.detailOpen)change('detailOpen',info.open)};
    function sync(cfg){
        const old=pref;pref=timelinePreferences(cfg.timelineView);
        pref.details=Array.isArray(pref.details)?[...new Set(pref.details.filter(i=>Number.isInteger(i)&&i>0&&i<=detailLabels.length))]:timelineDefaults.details;
        if(!choices.dataset.ready||pref.filterOpen!==old.filterOpen)choices.open=pref.filterOpen;
        if(!choices.dataset.ready||pref.detailOpen!==old.detailOpen)info.open=pref.detailOpen;
        choices.dataset.ready='1';
        for(const k of ['small','big']){
            pref[k]=Array.isArray(pref[k])?[...new Set(pref[k].filter(n=>Number.isInteger(n)&&n>0&&n<=(k==='small'?19:9)))]:timelineDefaults[k];
        }
        if(!['straight','auto','1','2','3','4'].includes(pref.turn))pref.turn='auto';
        fold.value=pref.fold;turns.value=pref.count;inner.value=pref.inner;innerN.value=pref.innerCount;innerN.disabled=pref.inner==='line';
        grid.value=pref.gridMode;nav.value=pref.navigation;nearby.value=pref.scope;
        for(const k in flags)flags[k].checked=!!pref[k];
        flags.autoTurn.disabled=pref.fold==='line';turns.disabled=pref.fold==='line'||pref.autoTurn;
        nearby.disabled=pref.autoMerge||pref.merge==='none';
        merge.value=pref.merge;
        t.configure({...AB2_CONSTANTS.BUDGETS.timeline,...cfg.timeline});
        intervalHint.textContent='每 '+t.params.anchorInterval+' 步一个 ⚓，通常相隔 '+(t.params.anchorInterval-1)+' 个差分';
        for(const fn of controls)fn();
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
        panel.style.cssText='background:var(--850,#111);color:var(--000,#eee);border:1px solid var(--150,#777);border-radius:0;padding:16px;width:min(90vw,900px)';
        panel.appendChild(root);
        renderTutorial(doc,panel,true,false);
        let pendingLog;
        const download=button(panel,'准备运行日志','rewind-log',async()=>{
            if(!pendingLog){
                const data=(await t.standalone.list()).map(r=>wireJSON(r)+'\n');
                pendingLog=new Blob(data,{type:'application/x-ndjson'});
                download.textContent='保存运行日志';return;
            }
            const result=await ab2SaveFile(host,pendingLog,'SaveTimeline.jsonl',text=>notice.textContent=text);
            if(result==='saved'||result==='sent'){
                pendingLog=null;
                download.textContent='准备运行日志';
            }
        });
        button(panel,'关闭','rewind-close',()=>panel.close());
        const launch=button(doc.body,'时间链','rewind-launch',()=>{panel.showModal();return refresh()});
        launch.style.cssText='position:fixed;bottom:12px;right:12px;z-index:9999';
    }
}

function forkShape(k,w,h,vertical=false){
    const W=vertical?h:w,H=vertical?w:h,base=H/(1+Math.min(.6,(k-2)*.14));
    const xy=(x,y)=>vertical?[H-y,x]:[x,y];
    const face=Array.from({length:k+1},(_,i)=>{
        const v=2*i/k-1;
        return xy(W*(1-.22*v*v),H*i/k);
    });
    const ports=face.slice(1).map(([x,y],i)=>[(face[i][0]+x)/2,(face[i][1]+y)/2]);
    return {vertices:[xy(0,(H-base)/2),...face,xy(0,(H+base)/2)],ports};
}
function treeGeometry(rows,branches,active,pref,zoom,manual,vertical,w,h){
    const axis=(a,b)=>vertical?[b,a]:[a,b];
    const parent=r=>r.parentStepId===undefined?r.seq-1:r.parentStepId;
    const children=new Map(),byId=new Map(),blocks=[],ends=new Map(),hidden=new Map(),path=new Set();
    for(const r of rows){
        byId.set(r.seq,r);
        const n=parent(r);children.set(n,(children.get(n)||0)+1);
    }
    for(let n=active;n&&byId.has(n)&&!path.has(n);n=parent(byId.get(n)))path.add(n);
    function append(g,open){
        const fork=children.get(g.end.seq)||0;
        const geo=chainGeometry([g],{...pref,fold:'line'},1,vertical,w,h,open);
        const [length,breadth]=axis(geo.width,geo.height);
        const block={geo,length,breadth,kids:[],start:0,side:0};
        if(fork>=2&&!g.capsule){
            const node=geo.nodes[0],grow=1+Math.min(.6,(fork-2)*.14);
            if(vertical)node.w*=grow;else node.h*=grow;
            block.breadth+=(vertical?w:h)*(grow-1);
            node.fork=forkShape(fork,node.w,node.h,vertical);
        }
        blocks.push(block);ends.set(g.end.seq,block);
        ends.get(parent(g.first))?.kids.push(block);
    }
    let run=[];
    function flush(){
        if(!run.length)return;
        const {groups,open}=viewGroups(run,active,pref,zoom,manual);
        for(const g of groups)append(g,open);
        run=[];
    }
    for(const r of rows){
        const b=branches[r.branchId??0],cap=hidden.get(parent(r));
        if(cap){cap.count++;hidden.set(r.seq,cap);continue}
        if(b?.collapsed&&b.firstSeq===r.seq&&!path.has(r.seq)){
            flush();
            const capsule={name:b.name,count:1,id:b.id};
            hidden.set(r.seq,capsule);append({items:[r],first:r,end:r,capsule},new Set());continue;
        }
        const fork=children.get(r.seq)>1;
        if(fork||run.at(-1)?.seq!==parent(r))flush();
        run.push(r);if(fork)flush();
    }
    flush();
    for(let i=blocks.length-1;i>=0;i--){
        const b=blocks[i];
        b.span=Math.max(b.breadth,b.kids.reduce((a,x)=>a+x.span,0));
    }
    const nodes=[],frames=[],edges=[];
    let end=0;
    for(const b of blocks){
        const {geo,kids,start,side,span}=b;
        const [x,y]=axis(start,side+(span-b.breadth)/2);
        end=Math.max(end,start+b.length);
        for(const g of [...geo.nodes,...geo.frames]){g.x+=x;g.y+=y;g.main+=start}
        nodes.push(...geo.nodes);frames.push(...geo.frames);
        let offset=side+(span-kids.reduce((a,x)=>a+x.span,0))/2;
        for(const child of kids){
            child.start=start+b.length+72;child.side=offset;offset+=child.span;
        }
    }
    const map=new Map(nodes.map(g=>[g.end.seq,g])),used=new Map();
    for(const g of nodes){
        const a=map.get(parent(g.first));if(!a)continue;
        if(!a.fork){edges.push(chainEdge(a,g,vertical));continue}
        const i=used.get(a)||0;used.set(a,i+1);
        const port=a.fork.ports[vertical?a.fork.ports.length-i-1:i];
        const A=[a.x+port[0],a.y+port[1]],B=vertical?[g.x+g.w/2,g.y]:[g.x,g.y+g.h/2];
        const [x,y]=axis(...A),[X,Y]=axis(...B);
        edges.push([A,axis(x+12,y),axis(X-12,Y),B]);
    }
    const [width,height]=axis(end,blocks[0]?.span||0);
    return {nodes,frames,edges,width,height};
}

function visibleTreeNodes(nodes,z,ox,oy,x,y,w,h){
    return nodes.filter(g=>(g.x+g.w)*z+ox>=x-80&&g.x*z+ox<=x+w+80&&
        (g.y+g.h)*z+oy>=y-80&&g.y*z+oy<=y+h+80);
}
