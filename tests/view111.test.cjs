const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const api=names=>Function(['timeline-store','rewind-ui'].map(n=>fs.readFileSync('src/rewind/'+n+'.js','utf8')).join('\n')+';return ['+names+']')();
test('forest metadata for v1/v2/transfer, unknown, conflicts, discontinuities',()=>{
    const [header,resolve,group,scene]=api('stepHeader,timelinePlace,timelineGroups,timelineScenePlace');
    const old=Array.from({length:65},(_,i)=>({seq:i+1,title:['Forest','Forest Cutter Chat','Forest Lemon Pick','Forest Mushrooms Pick'][i%4],star:true}));
    for(const rows of [old.map(header),old.map(resolve)]){
        assert.equal(group(rows,65,.35,'place').length,1);
        assert.equal(rows[3].cnTitle,'采蘑菇');
        assert.equal(group(rows,65,.35,'title').length,65);
        assert.equal(group([rows[0],rows[2]],65,.35,'place').length,2);
    }
    assert.equal(resolve(old[0]).star,true);
    assert.equal(resolve({title:'Forest Mod'}).cnLocation,'');
    assert.equal(resolve({title:'Forest',cnLocation:'school'}).cnLocation,'学校');
    assert.equal(scene({text:'<<location "forest">>'},'park'),'forest');
    assert.equal(old[0].cnLocation,undefined);
});

test('straight, S and shared W vertices on both axes',()=>{
    const [chain,scale]=api('foldedChain,timelineScale');
    for(const v of [false,true])for(const n of [1,2,3,4,5]){
        const rows=Array.from({length:13},()=>({items:[{}]}));
        for(const f of ['line','s','w']){
            const cells=chain(rows,f,n,v,208,150);
            assert.equal(cells.length,13);
            for(let i=1;i<13;i++){
                const a=cells[i-1],b=cells[i];
                if((n===1&&f==='s')||f==='line')assert.equal(b.side,0);
                else if(f==='w')assert(b.main>a.main&&b.side!==a.side);
                else assert.equal(a.main===b.main,i%n!==0);
            }
        }
    }
    for(const autoTurn of [false,true])for(const autoMerge of [false,true])
        for(const z of [.35,.5,.749,.75,1,1.18,1.181,1.5,2.4]){
            const {n,lod}=scale({fold:'s',count:4,autoTurn,autoMerge},z,600,200);
            assert.equal(n,autoTurn?Math.max(1,Math.floor(600/z/200)):4);
            assert.equal(lod,autoMerge?z:1);
        }
});

test('fig 4 splits an S column, keeps outer spacing and centres multiple groups',()=>{
    const [geo]=api('chainGeometry');
    let seq=0;
    const groups=Array.from({length:16},(_,i)=>{
        const items=Array.from({length:[0,9,10,15].includes(i)?7:1},()=>({seq:++seq}));
        return {first:items[0],end:items.at(-1),items};
    });
    for(const v of [false,true])for(const inner of ['s','w']){
        const shape=(...ix)=>geo(groups,{fold:'s',inner,innerCount:3},4,v,208,156,
            new Set(ix.map(i=>groups[i].first.seq+'-'+groups[i].end.seq)));
        const orig=shape(),open=shape(9);
        const deltas=orig.nodes.map(g=>open.nodes.find(x=>x.first===g.first).main-g.main);
        assert(deltas.slice(0,9).every(x=>x===0));
        assert(deltas.slice(10).every(x=>x===deltas[10]&&x>0));
        const all=shape(0,9,10,15);
        for(const f of all.frames){
            assert.equal(f.side,0);
            for(const g of all.nodes)if(g.parent!==f.key)assert(Math.abs(g.main-f.main)>(g.ma+f.ma)/2);
        }
        assert.deepEqual(shape(),orig);
    }
});

test('bird viewport is isotropic for extreme aspect ratios and invertible',()=>{
    const [project,edge]=api('birdTransform,chainEdge');
    for(const [W,H] of [[100,100],[1e6,200],[200,1e6],[1600,4500]]){
        const {scale,x,y}=project(260,140,W,H);
        assert(Math.abs(x*2+W*scale-260)<1e-6&&Math.abs(y*2+H*scale-140)<1e-6);
        assert(Math.abs((W*.33*scale+x-x)/scale-W*.33)<1e-6);
    }
    const a={x:0,y:0,w:100,h:100},b={...a,x:200,y:200};
    assert.deepEqual(edge(a,b,false),[[100,100],[200,200]]);
    assert.equal(edge(a,{...b,parent:'sub'},false).length,4);
});

test('all filter colors survive triple matches and coalesced bird pixels',()=>{
    const [bands,draw]=api('colorBands,birdColors');
    const colors=['green','purple','orange'];
    assert.equal(bands(colors.slice(0,2)),'green 0% 50%,purple 50% 100%');
    for(const k of [1,.001])for(const v of [true,false]){
        const calls=[],ctx={fillRect(...args){calls.push([this.fillStyle,...args])}};
        const g={first:{seq:1},end:{seq:2},x:0,y:0,w:200,h:150,colors};
        draw(ctx,[g,{...g,x:220,colors:['green']}],k,v,1,true);
        assert.deepEqual(calls.slice(0,3).map(r=>r[0]),colors);
        assert.equal(new Set(calls.slice(0,3).map(r=>r.slice(1,3).join())).size,3);
    }
});

test('Chinese location vocabulary covers game fixture declarations, streets and nested areas',()=>{
    const [map,scene,fix]=api('timelinePlaces,timelineScenePlace,timelineEnrich');
    assert(map.size>240);
    if(process.env.AB_GAME_HTML){
        const text=fs.readFileSync(process.env.AB_GAME_HTML,'utf8').replaceAll('&quot;','"').replaceAll('&lt;','<').replaceAll('&#39;',"'");
        const keys=new Set(Array.from(text.matchAll(/(?:(?:\$|\bV\.)(?:location|bus)\s*(?:to|=(?!=))\s*|setup\.addlocation\(\s*|<<location\s+)["']([\w]+)["']/g),m=>m[1].toLowerCase()));
        assert(keys.size>210);assert.deepEqual([...keys].filter(k=>!map.has(k)),[]);
    }
    assert.equal(scene({text:'<<effects>><<location "hospital">>'},'town','high'),'hospital');
    assert.equal(scene({text:'<<location "shopping_centre_roof">>'},'park','high',{shopping_centre_roof:{location_name:'shopping_centre'}}),'shopping_centre');
    assert.equal(scene({},'commercial','high'),'high');
    for(const [k,name] of [['wolf_cave','狼穴'],['hospital','医院'],['shopping_centre','购物中心'],['high','高街']]){
        const h=fix({title:'Scene',cnLocation:k,star:true,bookmarkNote:'保留'});
        assert.equal(h.cnLocation,name);assert.equal(h.originalLocation,k);assert.equal(h.bookmarkNote,'保留');
    }
});

test('preferences preserve explicit legacy choices and inner straight chain',()=>{
    const [pref]=api('timelinePreferences');
    const p=pref({turn:'auto'});
    assert.deepEqual([p.fold,p.count,p.inner,p.innerCount,p.autoMerge,p.autoTurn],['line',4,'line',3,false,false]);
    const q=pref({turn:'2',map:false,inner:'line',axis:'y'});
    assert.deepEqual([q.fold,q.count,q.inner,q.navigation,q.axis],['s',3,'line','slider','y']);
});

test('confirmation identity survives notes, rejects replacement at same index',()=>{
    const [id]=api('stepIdentity');
    const r={sessionId:'x',seq:4,capturedAt:10,title:'Forest',payloadBytes:57};
    assert.equal(id(r),id({...r,star:true}));
    for(const k in r)assert.notEqual(id(r),id({...r,[k]:null}));
});

test('overlay zoom maps physical pointer to logical canvas coordinates',()=>{
    const [point]=api('localPoint');
    assert.deepEqual(point({clientWidth:200,clientHeight:120,getBoundingClientRect:()=>({left:10,top:20,width:150,height:90})},85,65),[100,60]);
});
