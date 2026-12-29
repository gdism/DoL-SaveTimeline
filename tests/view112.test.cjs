const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const api=names=>Function(['timeline-store','rewind-ui'].map(n=>fs.readFileSync('src/rewind/'+n+'.js','utf8')).join('\n')+';return ['+names+']')();
test('full camera including blank margins has 2D travel and exact reversible aspect',()=>{
    const [plane,project]=api('cameraPlane,cameraProjection');
    for(const [w,h] of [[1411,758],[377,473]])for(const z of [.35,.54,1,2.4])
    for(const [width,height] of [[200,150],[17000,150],[230,16000],[1700,900]]){
        const p=plane({width,height},z,w,h);
        assert(p.width>=2*w&&p.height>=2*h);
        for(const f of [0,.4,1]){
            const x=f*(p.width-w),y=(1-f)*(p.height-h);
            const m=project(p,260,145,w,h,x,y),[a,b,u,v]=m.box;
            assert(Math.abs(u/v-w/h)<1e-9);
            assert(Math.abs((a-m.x)/m.scale-x)<1e-8&&Math.abs((b-m.y)/m.scale-y)<1e-8);
            assert(a>=7.99&&b>=7.99&&a+u<=252.01&&b+v<=137.01);
            const centre=m.x+(p.ox+width*z/2)*m.scale;
            assert(Math.abs(centre-130)<1e-8);
        }
    }
});

test('sketch: half pitch W and pointed S share single-step alternation',()=>{
    const [chain,prefs]=api('foldedChain,timelinePreferences');
    const groups=Array.from({length:8},()=>({items:[{}]}));
    for(const v of [false,true]){
        const coords=(f,n)=>chain(groups,f,n,v,218,144).map(g=>[(g.main-g.ma/2)/(g.ma+46),g.side/(g.si+38)]);
        assert.deepEqual(coords('w',1),coords('point',1));
        assert.deepEqual(coords('w',1).map(x=>x[0]),[0,.5,1,1.5,2,2.5,3,3.5]);
        assert.deepEqual(coords('point',3).map(x=>x[0]),[0,0,0,.5,1,1,1.5,2]);
        assert.deepEqual(coords('w',3).map(x=>x[1]),[-1.5,-.5,.5,1.5,.5,-.5,-1.5,-.5]);
        assert.equal(prefs({fold:'point',inner:'point'}).inner,'point');
    }
});
test('mixed cards, expanded blocks and both axes keep all diagonal edges clear',()=>{
    const [geo,edge]=api('chainGeometry,chainEdge');
    const groups=Array.from({length:65},(_,i)=>{
        const items=Array.from({length:i%4?1:6},(_,j)=>({seq:i*6+j+1}));
        return {first:items[0],end:items.at(-1),items};
    });
    for(const v of [true,false])for(const fold of ['w','point'])for(const n of [1,2,3,4,7,100]){
        const shape=(fold,expanded)=>geo(groups,{fold,inner:fold,innerCount:n},n,v,218,144,expanded);
        const len=v?'height':'width';
        assert(shape(fold,new Set())[len]<shape('line',new Set())[len]*.7);
        for(const expanded of [new Set(),new Set(['1-6','25-30','49-54'])]){
            const {nodes,width,height}=shape(fold,expanded);
            for(const [i,a] of nodes.entries()){
                assert(a.x>=0&&a.y>=0&&a.x+a.w<=width&&a.y+a.h<=height);
                for(const b of nodes.slice(i+1))assert(a.x+a.w<=b.x||b.x+b.w<=a.x||a.y+a.h<=b.y||b.y+b.h<=a.y);
                if(!i)continue;
                const path=edge(nodes[i-1],a,v);
                for(let j=1;j<path.length;j++)for(let f=1;f<10;f++){
                    const [x,y]=path[j].map((t,k)=>t+(path[j-1][k]-t)*f/10);
                    assert(!nodes.some(b=>x>b.x&&x<b.x+b.w&&y>b.y&&y<b.y+b.h));
                }
            }
        }
    }
});

test('automatic expansion retains groups and manual choices across 174%',()=>{
 const [view,prefs]=api('viewGroups,timelinePreferences'),rs=Array.from({length:65},(_,i)=>({seq:i+1,cnLocation:'森林'}));
 const get=(z,extra={},m=new Map())=>view(rs,33,prefs({autoMerge:true,low:60,high:160,...extra}),z,m);
 for(const z of [.6,1,1.6]) {assert.equal(get(z).groups.length,3);assert(get(z).open.has("28-38"))}
 assert.equal(get(1.74).open.size,1);assert.equal(get(.59).groups.length,1);
 assert.equal(get(.6,{radius:0}).groups.length,3);
 assert.equal(get(1.74,{autoMerge:false}).groups.length,1);
 assert.equal(get(.4,{},new Map(rs.map(r=>[r.seq,true]))).open.size,1);
 assert.equal(get(2,{},new Map(rs.map(r=>[r.seq,false]))).open.size,0);
 assert.equal(get(1,{low:100,high:100}).scope,'near');
 assert.equal(prefs({low:180,high:60}).low,75);
});

test('text tier obeys pixel calibration and fixed fallback independently',()=>{
 const [tier,prefs]=api('textTier,timelinePreferences'),p=prefs({});
 assert.deepEqual([.05,.1,.2,.3].map(z=>tier(p,z,10)),[0,1,2,3]);
 assert.equal(tier(p,.22,0),2);assert.equal(tier({...p,textMode:'always'},.35,1),3);
 assert.deepEqual(prefs({levels:[80,60,90]}).levels,[8,16,30]);
});

test('passage preview excludes controls and preserves punctuation and emoji',()=>{
 const [slice,extract]=Function(fs.readFileSync('src/rewind/timeline-controller.js','utf8')+';return [previewSlice,passageSentence]')();
 const el=(tag,text)=>({nodeType:1,matches:s=>s.split(',').includes(tag),childNodes:[{nodeType:3,textContent:text}]});
 const root=el('div','');root.childNodes=[el('a','商店'),el('script','bad'),el('p','“森林！”下一句')];
 assert.equal(extract(root,{getComputedStyle:()=>({})},80),'“森林！”');
 assert.equal(slice('👩‍💻你好',1),'👩‍💻…');
 assert.equal(api('stepHeader')[0]({display:{preview:'森林。'}}).preview,'森林。');
});

test('detail includes actual anchor, delta money and unavailable historical text',()=>{
 const [detail,prefs]=api('stepDetails,timelinePreferences'),r={seq:2,anchorSeq:1,money:250,day:450};
 const d=detail(r,3,null,[{money:200},r],prefs({}));
 assert.equal(d[18],'暂无可用预览');assert.equal(d[24],'⚓ #1');assert.equal(d[27],'Δ £0.50');
});

test('folded marks and name respect settings',()=>{
 const [marks,prefs]=api('groupMarks,timelinePreferences'),items=[{seq:25,kind:'anchor'},{seq:26,star:true}];
 assert.equal(marks(items,25,prefs({}),new Set([25])),'◉×1 ⭐×1 命中×1');
 assert.equal(prefs({big:[]}).showName,false);
});

test('audit detects missing dependency, wrong anchors and body length',()=>{
 const [check]=api('checkRow'),r={seq:2,parentStepId:1,lane:0,kind:'delta',anchorSeq:1,depth:1,expired:[],gzBytes:new Uint8Array(2),payloadBytes:2};
 check(r,2,1);for(const x of [null,{...r,parentStepId:0},{...r,anchorSeq:2},{...r,payloadBytes:3}])assert.throws(()=>check(x,2,1));
});

test('preference migration and partial recovery keep valid choices',()=>{
 const [prefs]=api('timelinePreferences'),p=prefs({birdWidth:-4,fold:'w',merge:'day',opacity:88,filterOpen:false,anchorStrip:1});
 assert.equal(p.birdWidth,260);assert.equal(p.fold,'w');assert.equal(p.merge,'day');assert.equal(p.opacity,88);assert.equal(p.filterOpen,false);assert.equal(p.anchorStrip,false);
});

test('incoming root starts transparent but hidden children remain excluded',()=>{
 const sentence=Function(fs.readFileSync('src/rewind/timeline-controller.js','utf8')+';return passageSentence')();
 const node=text=>({nodeType:3,textContent:text});
 const root={matches:x=>x==='.passage-in',childNodes:[{nodeType:1,matches:()=>false,childNodes:[node('hidden')]},node('森林。第二句')]};
 assert.equal(sentence(root,{getComputedStyle:()=>({opacity:'0'})},50),'森林。');
});

test('1.2.1 retains selected text at 35% and 54% and permits deep zoom',()=>{
 const [tier,prefs,limit,label]=api('textTier,timelinePreferences,cameraZoom,zoomLabel');
 for(const config of [{},{pixels:[7,9,12],levels:[40,48,80]},{textMode:'fixed'}]){
   const p=prefs(config);
   for(const z of [.35,.54])for(const height of [0,6,10,14])assert.equal(tier(p,z,height),3);
 }
 assert.deepEqual(prefs({pixels:[4,5,6]}).pixels,[4,5,6]);
 assert.deepEqual(prefs({textRevision:2,pixels:[7,9,12]}).pixels,[7,9,12]);
 assert.deepEqual(prefs({levels:[0,0,0]}).levels,[0,0,0]);
 for(const z of [.34,.1,.01,.0000123,1e-12]){assert.equal(limit(z),z);assert.notEqual(label(z),'0%')}
 assert(limit(0)>0);assert.equal(limit(Infinity),2.4);
});
