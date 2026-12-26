// A tab owns only sessions it created. Imported and cold sessions are
// read-only until explicitly resumed as an independent local session.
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
                if (prior?.headSeq >= row.seq) {
                    const tail=range(row.sessionId,row.seq);
                    steps.delete(tail);
                    heads.delete(tail);
                }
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
        for(let i=0;i<pending.length;i+=128){
            try{
                await run(['stepHeaders'],'readwrite',table=>{
                    const heads=table('stepHeaders');
                    for(const [h,patch] of pending.slice(i,i+128)){
                        const q=heads.get([id,h.seq]);
                        q.onsuccess=()=>{
                            const current=q.result;
                            if(current&&['sessionId','seq','capturedAt','title','payloadBytes','kind','cnTitle','cnLocation','sceneFallback','originalTitle','originalLocation']
                                .every(k=>current[k]===h[k]))heads.put({...current,...patch});
                        };
                    }
                });
            }catch{break} // A read-only display still works if storage is full. Retry on the next read.
        }
        return result;
    }
    const bookmark=(id,n,star,note)=>run(['stepHeaders'],'readwrite',(table,done,fail)=>{
        const heads=table('stepHeaders'),q=heads.get([id,n]);
        q.onsuccess=()=>{
            if(!q.result)return fail(Error('步骤已变化'));
            heads.put({...q.result,star:!!star,bookmarkNote:String(note).slice(0,120)});
        };
    });
    const remove=id=>run(['sessions','steps','stepHeaders'],'readwrite',table=>{
        table('sessions').delete(id);
        for(const k of ['steps','stepHeaders'])table(k).delete(range(id));
    });
    const list = () => run(['sessions'],'readonly',(table,done) => {
        const q = table('sessions').index('updatedAt').getAll();
        q.onsuccess = () => done(q.result.reverse());
    });
    return {run,get,write,headers,bookmark,remove,list,range};
}

function stepHeader(r){
    const h={};
    for(const k of ['cnTitle','cnLocation','gameDate','combat','money','envWeather','stats','clothesAlert',
        'bookmarkNote','star','characterInfo','inherited']){
        const v=r.display?.[k];
        h[k]=typeof v==='string'?v.slice(0,512):typeof v==='boolean'||Number.isFinite(v)?v:'';
    }
    h.cnTitle ||= r.title;
    return timelinePlace({...h,sessionId:r.sessionId,seq:r.seq,title:r.title,day:r.day,gameTime:r.gameTime,
        kind:r.kind,badgeKind:r.badgeKind||r.mark||'',linkedBackupId:r.linkedBackupId||r.link||'',
        capturedAt:r.capturedAt,payloadBytes:r.payloadBytes});
}

// Repair scalar headers only. The compressed steps stay byte-for-byte intact.
const timelineForest=new Map(Object.entries({
    Forest:'森林','Forest Cutter':'伐木者','Forest Cutter Chat':'与伐木者交谈',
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
