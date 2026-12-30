// Resume cold sessions by comparing the persisted owner in one write transaction.
function timelineStore(host) {
    let opening;
    function open() {
        return opening ??= new Promise((resolve, reject) => {
            const q = host.indexedDB.open(AB2_CONSTANTS.STORAGE.databases.timeline, 2);
            q.onupgradeneeded = () => {
                const db = q.result;
                const heads=db.createObjectStore('stepHeaders',{keyPath:['sessionId','seq']});
                if(db.objectStoreNames.contains('steps')){
                    const old=q.transaction.objectStore('steps');
                    if(old.indexNames.contains('headers'))old.deleteIndex('headers');
                    const cursor=old.openCursor();
                    cursor.onsuccess=()=>{
                        if(!cursor.result)return;
                        heads.add(stepHeader(cursor.result.value));
                        cursor.result.continue();
                    };
                    return;
                }
                db.createObjectStore('sessions', {keyPath:'sessionId'}).createIndex('updatedAt','updatedAt');
                const steps = db.createObjectStore('steps', {keyPath:['sessionId','seq']});
                steps.createIndex('session-anchor',['sessionId','anchorSeq']);
                db.createObjectStore('attachments',{keyPath:'backupId'});
            };
            q.onerror = () => reject(q.error);
            q.onblocked = () => reject(Error('请关闭占用时间线库的旧标签页'));
            q.onsuccess = () => {
                q.result.onversionchange = () => { q.result.close(); opening = null; };
                resolve(q.result);
            };
        }).catch(e => { opening = null; throw e; });
    }
    async function run(names, mode, body) {
        const db = await open();
        return new Promise((resolve,reject) => {
            const tx = db.transaction(names,mode);
            let result, failure;
            tx.oncomplete = () => resolve(result);
            tx.onabort = () => reject(failure || tx.error || Error('时间线事务已取消'));
            const fail = e => { failure = e; tx.abort(); };
            try { body(n => tx.objectStore(n), x => result=x, fail); }
            catch(e) { fail(e); }
        });
    }
    const get = (name,key) => run([name],'readonly',(table,done) => {
        const q = table(name).get(key);
        q.onsuccess = () => done(q.result);
    });
    const range = (id,from=1) => host.IDBKeyRange.bound([id,from],[id,Infinity]);
    function write(session,row) {
        return run(['sessions','steps','stepHeaders'],'readwrite',(table,done,fail) => {
            const sessions = table('sessions'), steps = table('steps');
            const q = sessions.get(session.sessionId);
            q.onsuccess = () => {
                const prior = q.result;
                if ((prior && prior.leaseOwnerId !== session.leaseOwnerId) ||
                    (prior?.headSeq || 0) < row.seq-1) return fail(Error('时间线租约冲突或前序缺失'));
                const heads=table('stepHeaders');
                if(prior?.headSeq>=row.seq)return fail(Error('步号重复'));
                const {display,...body}=row;
                steps.add(body);
                heads.add(stepHeader(row));
                sessions.put({...session,headSeq:row.seq,activeSeq:row.seq,updatedAt:Date.now()});
            };
        });
    }
    async function headers(id){
        const data=await run(['stepHeaders'],'readonly',(table,done)=>{
            const q=table('stepHeaders').getAll(range(id));
            q.onsuccess=()=>done(q.result);
        });
        const pending=[],cache=new Map();
        const result=data.map(h=>{
            const key=JSON.stringify([h.title,h.cnLocation,h.cnTitle]);
            if(!cache.has(key)){
                const {cnLocation,cnTitle,sceneFallback,originalLocation,originalTitle}=timelineEnrich(h,host);
                cache.set(key,{cnLocation,cnTitle,...(sceneFallback?{sceneFallback}:{}),
                    ...(originalLocation?{originalLocation}:{}),...(originalTitle?{originalTitle}:{})});
            }
            const patch=cache.get(key);
            if(h.cnLocation===patch.cnLocation&&h.cnTitle===patch.cnTitle)return h;
            pending.push([h,patch]);return {...h,...patch};
        });
        return result;
    }
    const bookmark=(id,n,star,note,expected)=>run(['stepHeaders'],'readwrite',(table,done,fail)=>{
        const heads=table('stepHeaders'),q=heads.get([id,n]);
        q.onsuccess=()=>{
            if(!q.result||typeof expected!=='undefined'&&['capturedAt','title','payloadBytes','kind'].some(k=>q.result[k]!==expected[k]))return fail(Error('步骤已变化'));
            heads.put({...q.result,star:!!star,bookmarkNote:String(note).slice(0,120)});
        };
    });
    function claim(id,expected,owner){
        return run(['sessions'],'readwrite',(table,done,fail)=>{
            const sessions=table('sessions'), request=sessions.get(id);
            request.onsuccess=()=>{
                const current=request.result;
                if(!current||current.leaseOwnerId!==expected)return fail(Error('会话租约已变化，请刷新后再试'));
                current.leaseOwnerId=owner;
                delete current.importedFromSaves;
                delete current.importKey;
                sessions.put(current);
                done(current);
            };
        });
    }
    async function remove(id,expected){
        // Materialize references before deleting their only source. Check again in the write transaction.
        const source=await get('sessions',id);
        if(!source)return;
        if(expected&&JSON.stringify(expected)!==JSON.stringify(source))throw Error("会话已变化，请重新确认");
        const refs=await run(['attachments'],'readonly',(table,done)=>{
            const q=table('attachments').getAll();
            q.onsuccess=()=>done(q.result.filter(a=>a.mode==='ref'&&a.sessionId===id));
        });
        const detached=new Map();
        if(refs.length){
            const transfer=timelineTransfer(host,{get,headers},source.leaseOwnerId,()=>{}),tools=createByteTools(host);
            for(const a of refs){
                const gzChainBytes=await transfer.pack(source,a.tipSeq,null,[],true);
                detached.set(a.backupId,{...a,mode:'chain',upToSeq:a.tipSeq,gzChainBytes,
                    byteLength:gzChainBytes.length,sha256:await tools.sha256(gzChainBytes)});
            }
        }
        await run(['sessions','steps','stepHeaders','attachments'],'readwrite',(table,done,fail)=>{
            const sessions=table('sessions'),attachments=table('attachments');
            const now=sessions.get(id),q=attachments.getAll();
            q.onsuccess=()=>{
                if(JSON.stringify(source)!==JSON.stringify(now.result))return fail(Error('会话已变化'));
                for(const a of q.result)if(a.mode==='ref'&&a.sessionId===id){
                    const copy=detached.get(a.backupId);
                    if(copy?.tipSeq!==a.tipSeq)return fail(Error('快照已变化'));
                    attachments.put(copy);
                }
                sessions.delete(id);
                for(const k of ['steps','stepHeaders'])table(k).delete(range(id));
            };
        });
    }
    async function unlink(ids){
        return run(['steps','stepHeaders','attachments'],'readwrite',table=>{
            const attachments=table('attachments');
            for(const id of ids){
                const q=attachments.get(id);
                q.onsuccess=()=>{
                    const a=q.result;if(!a)return;
                    attachments.delete(id);
                    for(const name of ['steps','stepHeaders']){
                        const tab=table(name),n=a.tipSeq??a.upToSeq;
                        if(!a.sessionId||!n)continue;
                        const row=tab.get([a.sessionId,n]);
                        row.onsuccess=()=>{
                            if(row.result?.linkedBackupId===id)tab.put({...row.result,linkedBackupId:null,link:'',mark:'',badgeKind:null});
                        };
                    }
                };
            }
        });
    }
    const list = () => run(['sessions'],'readonly',(table,done) => {
        const q = table('sessions').index('updatedAt').getAll();
        q.onsuccess = () => done(q.result.filter(s=>!s.hiddenFromList).reverse());
    });
    function manage(id,key,patch,active){
        return run(['sessions','steps','stepHeaders','attachments'],'readwrite',(table,done,fail)=>{
            const q=table('sessions').get(id),h=table('stepHeaders').getAll(range(id)),a=table('attachments').getAll();
            a.onsuccess=()=>{
                try{
                    const s=timelineTree(q.result),b=s.branches[key];
                    if(!b)throw Error('分支不存在');
                    const cursor=active??s.activeSeq;
                    const rows=h.result.map(treeHeader),current=rows.find(r=>r.seq===cursor);
                    if(!current)throw Error('当前步骤不存在');
                    if(patch.remove){
                        if(b.pinned||+key===current.branchId||!+key)throw Error('不能删除主干、当前或保护分支');
                        const dead=branchGarbage(s,rows,key,a.result);
                        for(const n of dead)for(const name of ['steps','stepHeaders'])table(name).delete([id,n]);
                        s.nodeCount=rows.length-dead.length;
                    }else{
                        if(patch.name?.trim())b.name=patch.name.trim().slice(0,60);
                        if(typeof patch.pinned==='boolean')b.pinned=patch.pinned;
                        if(typeof patch.collapsed==='boolean')b.collapsed=patch.collapsed;
                    }
                    s.activeSeq=cursor;s.activeBranchId=current.branchId;s.updatedAt=Date.now();
                    table('sessions').put(s);done(s);
                }catch(e){fail(e)}
            };
        });
    }
    return {claim,unlink,manage,run,get,write,headers,bookmark,remove,list,range};
}

function stepHeader(r){
    const h={};
    for(const k of ['cnTitle','cnLocation','gameDate','combat','money','envWeather','stats','clothesAlert',
        'bookmarkNote','star','characterInfo','inherited','preview','previewSource','sourceSegmentId','sourceSaveTitle','importedFromSave']){
        const v=r.display?.[k];
        h[k]=typeof v==='string'?v.slice(0,512):typeof v==='boolean'||Number.isFinite(v)?v:'';
    }
    h.cnTitle ||= r.title;
    return timelinePlace({...h,sessionId:r.sessionId,seq:r.seq,parentStepId:r.parentStepId,branchId:r.branchId??0,lane:r.lane??0,depth:r.depth,title:r.title,day:r.day,gameTime:r.gameTime,
        anchorSeq:r.anchorSeq,kind:r.kind,badgeKind:r.badgeKind||r.mark||'',linkedBackupId:r.linkedBackupId||r.link||'',
        capturedAt:r.capturedAt,payloadBytes:r.payloadBytes});
}

// Repair scalar headers only. The compressed steps stay byte-for-byte intact.
const timelineForest=new Map(Object.entries({
    Forest:'森林','Forest Nest Climb':'爬向鸟巢','Forest Nest Search Eggs':'寻找鸟蛋','Forest Nest Bury':'埋藏鸟蛋','Forest Cutter':'伐木者','Forest Cutter Chat':'与伐木者交谈',
    'Forest Mushrooms':'蘑菇丛','Forest Mushrooms2':'寻找蘑菇','Forest Mushrooms Pick':'采蘑菇',
    'Forest Lemon Pick':'摘柠檬','Forest Clearing':'林间空地','Forest Brook':'林间小溪',
    'Forest Swim':'林中游泳','Forest Box':'森林中的箱子','Forest Deer':'林中遇鹿'
}));
const timelinePlaces=new Map(Object.entries({
    world:'世界',town:'城镇',street:'城镇街道',alley:'小巷',beach:'海滩',changingroom:'更衣室',seabeach:'海滩',drain:'排水道',sewers:'下水道',underground:'地下区',promenade:'海滨步道',
    residential:'住宅区',domus:'多姆斯街',home:'孤儿院',orphanage:'孤儿院',backyard:'后院',garden:'花园',barb:'巴布街',dance_studio:'舞蹈室',police_station:'警察局',flats:'公寓',canal:'运河街',mines:'矿井',danube:'多瑙河街',spa:'水疗中心',kylarmanor:'凯拉尔庄园',kylarmanor_outside:'凯拉尔庄园外',kylarmanor_grounds:'凯拉尔庄园庭院',wolf:'狼街',temple:'神殿',residential_alley:'住宅区小巷',residential_drain:'住宅区排水道',avery_mansion:'艾弗里的宅邸',
    commercial:'商业区',connudatus:'康努达图斯街',strip_club:'脱衣舞俱乐部',cliff:'悬崖街',townhall:'市政厅',cafe:'咖啡馆',cafe_outside:'咖啡馆外',high:'高街',shopping_centre:'购物中心',shopping_centre_roof:'购物中心屋顶',office:'办公楼',office_building:'办公楼',officebuilding:'办公楼',starfish:'海星街',arcade:'游戏厅',nightingale:'夜莺街',hospital:'医院',park:'公园',parkmens:'公园男厕',parkwomens:'公园女厕',chocolate_stand:'巧克力摊',parkcafe:'公园咖啡馆',parktree:'公园树上',oxford:'牛津街',school:'学校',schoolgrounds:'校园',pool:'游泳池',museum:'博物馆',commercial_alley:'商业区小巷',commercial_drain:'商业区排水道',pound:'收容所',
    industrial:'工业区',mer:'梅尔街',docks:'码头',docks_building:'码头建筑',elk:'麋鹿街',compound:'大院',compound_building:'大院建筑',landfill:'垃圾填埋场',night_monster_lair:'夜魔巢穴',harvest:'丰收街',brothel:'妓院',pub:'酒吧',industrial_alley:'工业区小巷',industrial_drain:'工业区排水道',avery_skyscraper:'艾弗里的摩天楼',
    forest:'森林',churchyard:'教堂墓地',sepulchre:'陵墓',wolf_cave:'狼穴',wolf_cave_yard:'狼穴外',asylum:'精神病院',asylum_yard:'精神病院庭院',cabin:'林间小屋',lake:'湖泊',lake_ruin:'湖中遗迹',lake_office:'湖边办公室',plains:'平原',farm:'农场',farm_manors:'农庄',estate:'庄园',alex_farm:'亚历克斯的农场',alex_cottage:'亚历克斯的小屋',alex_stables:'亚历克斯的马厩',riding_school:'马术学校',moor:'荒原',castle:'城堡',tower:'高塔',sea:'海上',searocks:'海礁',seadocks:'海上码头',seacliffs:'海崖',pirate_ship:'海盗船',coastpath:'海岸小径',prison:'监狱',prison_beach:'监狱海滩',island:'岛屿',tentworld:'触手世界',
    adult_shop:'成人用品店',banner:'旗帜',blitz:'闪击区',bog:'沼泽',chalets:'度假木屋',dilapidated_shop:'破旧商店',factory:'工厂',forest_shop:'森林商店',forestshop:'森林商店',forest_shop_garden:'森林商店花园',hotel:'酒店',market:'市场',meadow:'草地',mer_pier:'梅尔栈桥',merpier:'梅尔栈桥',old_temple:'旧神殿',school_rear_courtyard:'学校后院',studio:'工作室',oak:'橡树',bus:'公交车',
    e:'东部',m:'中部',n:'北部',ne:'东北部',nw:'西北部',s:'南部',se:'东南部',sw:'西南部',w:'西部',
    avery_bathroom:'艾弗里的浴室',avery_bedroom:'艾弗里的卧室',avery_dining:'艾弗里的餐厅',avery_display:'艾弗里的展示室',avery_dungeon:'艾弗里的地牢',avery_garage:'艾弗里的车库',avery_garden:'艾弗里的花园',avery_kitchen:'艾弗里的厨房',avery_lounge:'艾弗里的客厅',avery_pool:'艾弗里的泳池',avery_study:'艾弗里的书房',
    baitshop:'鱼饵店',barracks:'营房',barrow:'古墓',bed:'床铺',bores:'钻孔区',canteen:'食堂',catacombs:'地下墓穴',cell:'牢房',cell_block:'监区',chasm:'深渊',cloister:'回廊',clothingshop:'服装店',commercialdrain:'商业区排水道',debug:'调试区',dining:'餐厅',disposal:'处理区',drainexit:'排水道出口',edencabin:'伊甸的小屋',edenclearing:'伊甸的林间空地',engravings:'铭刻区',estate_cottage:'庄园小屋',farm_alex_room:'亚历克斯的房间',farm_bedroom:'农场卧室',farm_fields:'农田',farmroad1:'农场路一段',farmroad2:'农场路二段',farmroad3:'农场路三段',farmroad4:'农场路四段',farmroad5:'农场路五段',farmroad6:'农场路六段',
    fishingbeach:'海滩钓点',fishingcoastpath:'海岸钓点',fishingcoastpathapproach:'海岸钓点入口',fishingforestlake:'森林湖钓点',fishingmoor:'荒原钓点',fishingpier:'栈桥钓点',guardhouse:'警卫室',housekeeping_classroom:'家政教室',industrialdrain:'工业区排水道',lake_ruin_deep:'湖中遗迹深处',lake_ruin_prison:'湖中遗迹牢房',lakebus:'湖边车站',lakecampsite:'湖畔营地',lakedepths:'深湖',lakefirepit:'湖畔篝火',lakefishingrock:'湖畔钓鱼石',lakeshallows:'浅水区',lakeshore:'湖岸',lakeunderwater:'湖底',lakewaterfall:'湖畔瀑布',laundry:'洗衣房',livestock:'牲畜区',loft_kitchen:'阁楼厨房',manor:'庄园',masonry:'石砌区',medical:'医务室',mud:'泥潭',orphanage_bathroom:'孤儿院浴室',orphanage_kitchen:'孤儿院厨房',pair:'双人区',prayerroom:'祈祷室',prison_bedroom:'监狱卧室',pyre:'火堆',quarters:'宿舍',rehearsal:'排练室',residentialdrain:'住宅区排水道',ridge:'山脊',sarcophagi:'石棺区',schoolfrontcourtyard:'学校前院',schoollibrary:'学校图书馆',schoolrearcourtyard:'学校后院',
    sewersalgae:'下水道藻区',sewerscommercial:'商业区下水道',sewershole:'下水道洞口',sewersindustrial:'工业区下水道',sewerslake:'下水道水潭',sewersmud:'下水道泥潭',sewersresidential:'住宅区下水道',sewersrubble:'下水道碎石区',sewersruins:'下水道废墟',sewersscrap:'下水道废料区',sewersshrooms:'下水道蘑菇区',sewerswaterfall:'下水道瀑布',sewerswebs:'下水道蛛网区',sewerswood:'下水道木料区',sewersworkshop:'下水道工坊',shower:'淋浴间',spire:'尖塔',stalagmites:'石笋区',statues:'雕像区',stream:'溪流',
    tentacle_forest_cliff:'触手森林悬崖',tentacle_forest_door:'触手森林入口',tentacle_forest_flowers:'触手森林花丛',tentacle_forest_main:'触手森林',tentacle_forest_plants:'触手森林植被区',tentacle_forest_pool:'触手森林水潭',tentacle_forest_prison:'触手森林牢房',tentacle_forest_stream:'触手森林溪流',tower_top:'塔顶',training:'训练场',walkway:'走道',winter:'冬季区',wolfcave:'狼穴',wolfcaveclearing:'狼穴空地',wolfpackbear:'狼群猎熊区',wolfpackcarrion:'狼群觅食区',wolfpackcliff:'狼群悬崖',wolfpackdeer:'狼群猎鹿区',wolfpackhunters:'狼群狩猎区',wolfpackriver:'狼群河岸',woodland:'林地',yard:'庭院',boys:'男生区',girls:'女生区',
}));
function timelinePlace(h){
    const name=timelineForest.get(h.title),raw=String(h.cnLocation||'').trim();
    const place=timelinePlaces.get(raw.toLowerCase())||raw||(name?'森林':'');
    const title=h.cnTitle||h.title;
    return {...h,cnLocation:place,cnTitle:name&&place==='森林'&&(title===h.title||!/[一-龥]/.test(title)||title.length>28)?name:title};
}
function timelineScenePlace(scene,entry,bus,locations){
    // Ignore conditional destinations, comments and links. No Wikifier or passage execution.
    const head=String(scene?.text||'').slice(0,900).replace(/\/\*[\s\S]*?\*\//g,'')
        .split(/<<(?:if|switch|link|button|for|widget|script)\b|\[\[/i)[0];
    const declared=head.match(/<<(?:location|set \$location (?:to|=))\s+["']([\w -]+)["']\s*>>/i)?.[1];
    const stop=head.match(/<<set \$bus (?:to|=)\s*["']([\w -]+)["']\s*>>/i)?.[1];
    const key=declared||entry;
    const area=locations?.[key]?.location_name||key;
    const street=stop||declared||bus;
    if(['town','residential','industrial','commercial','street'].includes(area)&&timelineStreets.has(street))return street;
    return area||stop||bus||'';
}
const timelineStreets=new Set('domus barb canal danube wolf connudatus cliff high starfish nightingale oxford pound mer elk harvest'.split(' '));
function timelineEnrich(h,host){
    let scene;
    try{scene=(host?.SugarCube?.Story||host?.Story)?.get(h.title)}catch{}
    const location=h.cnLocation||timelineScenePlace(scene,'','',host?.SugarCube?.setup?.locations);
    const out=timelinePlace({...h,cnLocation:location});
    if(out.cnLocation&&(out.cnTitle===h.title||out.cnTitle?.length>32)&&/^[\w -]+$/.test(h.title)){
        out.cnTitle=out.cnLocation;
        out.sceneFallback=true;
    }
    if(h.cnLocation&&out.cnLocation!==h.cnLocation)out.originalLocation=h.cnLocation;
    if(h.cnTitle&&out.cnTitle!==h.cnTitle&&h.cnTitle!==h.title)out.originalTitle=h.cnTitle;
    return out;
}

// Diagnostic reads deliberately bypass headers(), which can persist enrichment.
function checkRow(r,n,anchor,tree=false){
    if(!r||r.seq!==n||!tree&&(r.parentStepId!==(n===1?null:n-1)||r.lane!==0))throw Error('缺步或前序错误');
    if(!anchor||r.anchorSeq!==anchor||!tree&&n-anchor>=64||r.kind!==(n===anchor?'anchor':'delta'))throw Error('锚点引用错误');
    if(!r.payloadBytes||r.payloadBytes!==r.gzBytes?.byteLength||!Array.isArray(r.expired)||!Number.isInteger(r.depth)||r.depth<1)throw Error('长度或帧目录异常');
}
async function inspectTimeline(host,t,id,opts={}){
    const {store,params}=t,tools=createByteTools(host),start=Date.now(),session=await store.get('sessions',id);
    if(!Number.isSafeInteger(session?.headSeq)||session.headSeq<1)throw Error('无效会话');
    const end=session.headSeq,from=opts.from||1,to=opts.to||end,full=!!opts.full;
    if(!Number.isInteger(from)||!Number.isInteger(to)||from<1||from>to||to>end)throw Error('步号范围无效');
    const first=await store.get('steps',[id,from]),base=first?.anchorSeq;
    const tree=!!session.branches&&!!store.headers;
    const headers=tree?await store.headers(id):[];
    const uses=new Map(),parents=new Map(),depths=new Map();
    for(const h of headers){
        const p=treeHeader(h).parentStepId;
        if(h.kind==='delta')uses.set(p,(uses.get(p)||0)+1);
    }
    const begin=tree?1:Number.isInteger(base)&&base>0&&base<=from&&from-base<64?base:from;
    const report={会话:id,时间:new Date().toLocaleString(),模式:full?'完整':'快速',总步:session.nodeCount??end,最大步号:end,当前:session.activeSeq,选区:[from,to],依赖起点:begin,
        已检:0,锚点:0,差分:0,摘要一致:0,重建:0,可补步骤:0,可补字段:0,无正文:0,字节:0,问题:[],游戏加载:'未执行'};
    const errors=report.问题,rows=[],heads=[],old=[],copy=(opts.copy||opts.overwrite)&&full&&from===1&&to===end;
    let prefix=0;
    report.异常=[];
    const check=()=>{if(opts.signal?.aborted)throw Error('已取消')};
    if(!(session.activeSeq>=1&&session.activeSeq<=end))errors.push('当前步越界');
    if(t.status?.().session?.sessionId===id&&t.status().pending)errors.push('尚有待写步骤');
    const counts=await store.run(['steps','stepHeaders'],'readonly',(table,done)=>{
        const a=table('steps').count(store.range(id)),b=table('stepHeaders').count(store.range(id));
        b.onsuccess=()=>done([a.result,b.result]);
    });
    report.表头数=counts[1];
    if(counts[0]!==(session.nodeCount??end)||counts[1]>(session.nodeCount??end)||tree&&counts[0]!==counts[1])errors.push('目录数量不符');
    let anchor=0,frame,segment=0,broken=false;
    const order=tree?headers.filter(h=>h.seq<=to).map(h=>h.seq):Array.from({length:Math.min(to-begin+1,params.maxReads+1)},(_,i)=>i+begin);
    for(const n of order){
        check();
        if(Date.now()-start>params.maxMs||report.已检>=params.maxReads){errors.push('达到时间或步数上限');break}
        const [r,h]=await Promise.all(['steps','stepHeaders'].map(k=>store.get(k,[id,n])));
        if(copy){rows.push(r);old.push(h)}
        if(r?.kind==='anchor'){anchor=n;segment=0;broken=false;report.锚点++}else if(r?.kind==='delta')report.差分++;
        report.字节+=r?.gzBytes?.byteLength||0;
        if(report.字节>params.maxBytes){errors.push('达到字节上限');break}
        report.已检++;
        try{
            if(tree){
                const p=depths.get(r.parentStepId);
                if(n===1?r.parentStepId!==null:!p||r.parentStepId>=n)throw Error('缺步或前序错误');
                if(h&&treeHeader(h).parentStepId!==r.parentStepId)throw Error('表头父步冲突');
                anchor=r.kind==='anchor'?n:p?.anchor;
                const distance=n===anchor?0:(p?.distance??64)+1;
                if(distance>=64)throw Error('锚点越界');
                depths.set(n,{anchor,distance});
                const base=parents.get(r.parentStepId);
                frame=base?.frame;segment=n===anchor?0:base?.segment||0;
                broken=n!==anchor&&!frame?r.parentStepId:false;
            }
            checkRow(r,n,anchor,tree);
            if(h&&['seq','sessionId','capturedAt','title','kind','payloadBytes'].some(k=>h[k]!==r[k]))throw Error('表头身份冲突');
            if(h&&((h.star!==undefined&&h.star!==''&&typeof h.star!=='boolean')||h.bookmarkNote&&typeof h.bookmarkNote!=='string'))throw Error('书签格式异常');
            const link=r.linkedBackupId||h?.linkedBackupId;
            if(link){
                const a=await store.get('attachments',link);
                if(!a||a.gzChainBytes&&full&&await tools.sha256(a.gzChainBytes)!==a.sha256)throw Error('附件缺失或损坏');
            }
            if(full){
                if(await tools.sha256(r.gzBytes)!==r.sha256)throw Error('摘要不符');
                report.摘要一致++;
                if(broken)throw Error('受 #'+broken+' 影响无法回放');
                const raw=await graphStream(r.gzBytes,true,params.maxBytes-segment);segment+=raw.length;
                if(segment>params.maxBytes)throw Error('解压上限');
                const data=reconstructOwnIDBGraph(passiveJSON(new TextDecoder().decode(raw)));
                frame=n===anchor?data:host.SugarCube.State.deltaDecode([frame,data])[1];
                if(frame?.title!==r.title||!frame.variables)throw Error('重建帧异常');
                if(tree){
                    if(uses.has(n))parents.set(n,{frame,segment});
                    const p=r.parentStepId;
                    if(n!==anchor&&uses.set(p,uses.get(p)-1).get(p)===0)parents.delete(p);
                }
                report.重建++;
            }
            const next={...stepHeader(r),...h,anchorSeq:anchor};
            if(full){
                const vars=frame.variables;
                const date=new Date(((Number(vars.startDate)||62135596800)-62135596800+(Number(vars.timeStamp)||0))*1000);
                const fields=timelineMetadata(host,frame,date,false,true);
                for(const k of ['cnLocation','gameDate','combat','money','envWeather','stats','clothesAlert','characterInfo'])
                    if((next[k]==null||next[k]==='')&&fields[k]!==''&&fields[k]!=null)next[k]=fields[k];
            }
            const fixed=timelineEnrich(next,host);
            const count=Object.keys(fixed).filter(k=>fixed[k]!==h?.[k]).length;
            if(count||!h){report.可补步骤++;report.可补字段+=count}
            if(!fixed.preview)report.无正文++;
            if(tree?prefix===report.已检-1:n===prefix+1){
                prefix=tree?prefix+1:n;
                if(copy)heads.push(fixed);
            }
        }catch(e){
            broken ||= n;
            const reason=String(e.message||e).slice(0,80);
            report.异常.push({n,reason});errors.push('#'+n+' '+reason);
        }
        opts.progress?.(n,to);
        if(n%16===0)await new Promise(resolve=>setTimeout(resolve,0));
    }
    check();
    if(JSON.stringify(session)!==JSON.stringify(await store.get('sessions',id)))errors.push('会话变化，结果过期');
    report.未检=(tree?order.length:to-begin+1)-report.已检;report.耗时毫秒=Date.now()-start;
    report.连续有效=prefix;
    if(copy&&prefix&&!report.未检&&(!errors.length||!tree&&opts.allowPrefix&&errors.every(e=>e.startsWith('#')||e==='目录数量不符'))){
        if(await opts.confirm?.(report)){
            check();
            const total=heads.filter(h=>!h.preview).length;
            if(total&&t.extract){
                // Replay verified bytes lazily. At most one reconstructed frame
                // and its isolated copy need to coexist across a batch yield.
                async function* missing(){
                    let current;
                    const frames=new Map(),remaining=new Map();
                    for(const row of rows)if(row?.kind==='delta')remaining.set(row.parentStepId,(remaining.get(row.parentStepId)||0)+1);
                    for(const [i,header] of heads.entries()){
                        check();
                        const row=rows[i];
                        const raw=await graphStream(row.gzBytes,true,params.maxBytes);
                        const data=reconstructOwnIDBGraph(passiveJSON(new TextDecoder().decode(raw)));
                        const p=row.parentStepId;
                        current=row.kind==='anchor'?data:host.SugarCube.State.deltaDecode([frames.get(p),data])[1];
                        if(remaining.has(row.seq))frames.set(row.seq,current);
                        if(row.kind==='delta'&&remaining.set(p,remaining.get(p)-1).get(p)===0)frames.delete(p);
                        if(!header.preview)yield {frame:current,header};
                    }
                }
                Object.assign(report,await t.extract(missing(),session.seed,{...opts,total}));
                check();
            }
            report.目标=await rewriteChain(host,store,session,{rows,heads,old,overwrite:opts.overwrite,signal:opts.signal});
            if(!opts.overwrite)report.副本=report.目标;
        }
    }
    return report;
}

function auditSummary(r){
    const ranges=[];
    for(const {n,reason} of r.异常){
        const prev=ranges.at(-1);
        if(prev&&prev.reason===reason&&prev.end+1===n)prev.end=n;
        else ranges.push({start:n,end:n,reason});
    }
    const errors=ranges.map(({start,end,reason})=>'#'+start+(end>start?'～#'+end:'')+'（'+reason+'）');
    const extra=r.问题.filter(e=>!e.startsWith('#'));
    const summary=r.问题.length||r.未检?'⚠️ 发现异常：已核验 '+r.已检+' 步，'+r.异常.length+' 步异常，'+r.重建+' 步可重建。'+extra.join('、'):
        r.无正文||r.可补字段?'✅ 差分数据完好（'+r.重建+'/'+r.已检+' 步），缺失正文描述 '+r.无正文+' 步，可补表头 '+r.可补字段+' 项。':
        '✅ 校验通过：共 '+r.已检+' 步（'+r.锚点+' 个锚点、'+r.差分+' 个差分），哈希与差分回放正常，表头与正文描述完整。';
    return summary+'\n异常步号：'+(errors.join('、')||'无');
}

const undoKey=id=>'before-overwrite:'+id;
// Read both ranges again under the write lock. Abort on a concurrent edit,
// including bookmark changes and byte changes with unchanged hash metadata.
function rewriteChain(host,store,session,plan){
    const id=session.sessionId,hidden=undoKey(id),undo=plan.undo;
    const target=plan.overwrite||undo?id:host.crypto.randomUUID();
    return store.run(['sessions','steps','stepHeaders'],'readwrite',(table,done,fail)=>{
        const sessions=table('sessions'),steps=table('steps'),heads=table('stepHeaders');
        const live=sessions.get(id),backup=sessions.get(hidden);
        const read=key=>[steps,heads].map(t=>t.getAll(store.range(key)));
        const [rs,hs]=read(id),saved=undo?read(hidden):[];
        (saved.at(-1)||hs).onsuccess=()=>{
            try{
                const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
                if(plan.signal?.aborted||!same(live.result,session)||session.hiddenFromList)throw Error('已取消或会话变化');
                const prior=backup.result;
                if(prior&&prior.hiddenBackupFor!==id)throw Error('留底标识冲突');
                function clear(key){
                    steps.delete(store.range(key));heads.delete(store.range(key));sessions.delete(key);
                }
                function insert(s,rows,headers){
                    sessions.add(s);
                    for(const r of rows)steps.add({...r,sessionId:s.sessionId});
                    for(const h of headers)heads.add({...h,sessionId:s.sessionId});
                }
                if(undo){
                    if(!prior||prior.backedUpAt!==plan.time)throw Error('留底已变化');
                    clear(id);insert(prior.original,saved[0].result,saved[1].result);clear(hidden);
                }else{
                    const expected=plan.rows.filter(Boolean);
                    if(!same(plan.old.filter(Boolean),hs.result)||expected.length!==rs.result.length||
                        expected.some(({gzBytes,...meta},i)=>{
                            const {gzBytes:b,...other}=rs.result[i];
                            return !same(meta,other)||gzBytes?.length!==b?.length||gzBytes&&!gzBytes.every((v,j)=>v===b[j]);
                        }))throw Error('源步骤或表头已变化');
                    const n=session.branches?session.headSeq:plan.heads.length;
                    if(plan.overwrite){
                        if(prior)clear(hidden);
                        insert({sessionId:hidden,original:session,hiddenBackupFor:id,hiddenFromList:true,
                            backedUpAt:Date.now(),headSeq:session.headSeq,updatedAt:Date.now()},rs.result,hs.result);
                        if(n<session.headSeq){
                            steps.delete(store.range(id,n+1));heads.delete(store.range(id,n+1));
                            sessions.put({...session,headSeq:n,persisted:n,activeSeq:Math.min(session.activeSeq,n),updatedAt:Date.now()});
                        }
                        for(const h of plan.heads)heads.put(h);
                    }else insert({...session,sessionId:target,sourceSessionId:id,character:'修复副本 · '+(session.character||'进度'),
                        updatedAt:Date.now(),leaseOwnerId:host.crypto.randomUUID(),headSeq:n,persisted:n,activeSeq:Math.min(session.activeSeq,n)},
                        plan.rows.slice(0,n),plan.heads);
                }
                done(target);
            }catch(e){fail(e)}
        };
    });
}

async function chainDownload(host,t,id){
    const s=await t.store.get('sessions',id);
    let bytes,name=id+'.bin.gz';
    try{bytes=await t.pack(s)}
    catch{
        const [steps,headers]=await t.store.run(['steps','stepHeaders'],'readonly',(table,done)=>{
            const a=table('steps').getAll(t.store.range(id)),b=table('stepHeaders').getAll(t.store.range(id));
            b.onsuccess=()=>done([a.result,b.result]);
        });
        const json=JSON.stringify({session:s,steps,headers},(_,v)=>v instanceof Uint8Array?Array.from(v):v);
        bytes=await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
        name=id+'.recovery.json.gz';
    }
    const a=host.document.createElement('a');
    a.href=URL.createObjectURL(new Blob([bytes]));a.download=name;a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),60000);
    return name;
}

function timelineTree(s){
    s.nextSeq??=s.headSeq;s.nodeCount??=s.headSeq;s.activeBranchId??=0;
    s.branches??={0:{id:0,name:'主干',firstSeq:1,rootSeq:1,headSeq:s.headSeq,createdAt:s.createdAt}};
    s.nextBranchId??=Math.max(0,...Object.values(s.branches).map(b=>b.id));
    return s;
}
function treeHeader(h){
    return {seq:h.seq,parentStepId:h.parentStepId===undefined?h.seq-1||null:h.parentStepId,branchId:h.branchId??0,depth:h.branchId==null?h.seq:h.depth??h.seq};
}
function branchGarbage(s,rows,key,attachments){
    const byId=new Map(rows.map(r=>[r.seq,r])),alive=new Set();
    function retain(n){
        while(n&&!alive.has(n)){
            const r=byId.get(n);
            if(!r||r.parentStepId>=n)throw Error('分支引用异常');
            alive.add(n);n=r.parentStepId;
        }
    }
    for(const b of Object.values(s.branches))if(b.id!==+key)retain(b.headSeq);
    for(const a of attachments)if(a.sessionId===s.sessionId)retain(a.tipSeq??a.upToSeq);
    const kept=rows.filter(r=>r.branchId===+key&&alive.has(r.seq));
    if(kept.length)s.branches[key].headSeq=kept.at(-1).seq;
    else delete s.branches[key];
    return rows.filter(r=>!alive.has(r.seq)).map(r=>r.seq);
}
