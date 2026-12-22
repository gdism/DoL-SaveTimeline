
function createAudit(host,enabled){
    const queue=[],enc=new TextEncoder();let bytes=0,gap=0,timer,writing;
    const tag=x=>/^[a-z0-9_-]{1,64}$/i.test(x)?x:'unknown';
    function schedule(){
        if(!timer&&queue.length)timer=setTimeout(()=>{timer=null;flush().catch(()=>{})},5000);
    }
    function clean(x){
        return String(x??'').replace(/(?:\{.*|\[\s*["{].*|\(revive:eval\).*)/g,'[正文已隐藏]').replace(/(?:[A-Z]:[\\/]|file:|https?:|\/(?:home|Users)\/)\S+/gi,'[路径]')
            .replace(/(?:password|token|secret|authorization|bearer|cookie|api[_-]?key)\s*[:= ]\s*\S+/gi,'[已隐藏]')
            .replace(/[A-Za-z0-9+/=]{80,}/g,'[数据]').replace(/[\r\n\t]/g,' ').slice(0,400);
    }
    const reasons={
        'first.read-error':'读取首次询问答复失败','install.conflict':'检测到重复安装或旧 Demo',
        'prefs.failed':'无法解析自选内容，已使用默认值','settings.invalid':'本机设置无效，恢复默认值',
        'mods.unavailable':'模组原件库不可用，仅记录可取得的包','mods.read-failed':'未能读取此模组原件',
        'demo.duplicate':'同编号同哈希，跳过迁移','demo.conflict':'旧档编号冲突，保留原记录',
        'cloud.success':'手动云请求完成','cloud.cancel':'已取消手动云请求','cloud.failed':'外部服务返回失败'
    };
    let seq=0;
    function log(stage,code,operationId=crypto.randomUUID(),detail={}){
        if(!enabled())return;
        const timestamp=new Date().toISOString();
        const data={timestamp,module:'backup',stage:tag(stage),code:tag(code),operationId,
            source:detail.source==='external'?'external':'local',path:clean(detail.path||'backup/'+stage),
            message:clean(detail.message||reasons[stage+'.'+code]||'模块 '+stage+' 事件 '+code)};
        for(const k of ['target','key','profile'])if(detail[k]!=null)data[k]=clean(detail[k]);
        for(const k of ['durationMs','count','actual','limit','bytes','skipped'])if(Number.isFinite(detail[k]))data[k]=Math.round(detail[k]);
        const row={id:timestamp+'-'+String(seq++).padStart(9,'0')+'-'+crypto.randomUUID(),scope:'backup|M1',createdAt:timestamp,data};
        const size=enc.encode(wireJSON(row)).length;
        if(queue.length>=1000||bytes+size>8388608){gap++;return}
        bytes+=size;queue.push({size,row});schedule()
    }
    async function access(rows){
        const db=await new Promise((ok,no)=>{
            const q=host.indexedDB.open('AutoBackup2.RuntimeLog',1);
            q.onupgradeneeded=()=>{
                q.result.createObjectStore('events',{keyPath:'id'}).createIndex('scope-time',['scope','createdAt','id'],{unique:true});
                q.result.createObjectStore('environments',{keyPath:'scope'});
            };
            q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error);
        });
        try{return await new Promise((ok,no)=>{
            const tx=db.transaction('events',rows?'readwrite':'readonly'),store=tx.objectStore('events');
            let request;
            if(rows)for(const {row} of rows)store.put(row);
            else request=store.index('scope-time').getAll(IDBKeyRange.bound(['backup|M1'],['backup|M1',[]]),20001);
            tx.oncomplete=()=>ok(request?.result);tx.onabort=()=>no(tx.error);
        })}finally{db.close()}
    }
    function flush(){
        if(writing)return writing;
        if(!queue.length)return Promise.resolve();
        const batch=queue.slice();
        writing=access(batch).then(()=>{
            queue.splice(0,batch.length);for(const r of batch)bytes-=r.size;
            if(gap){const missed=gap;gap=0;log('buffer','missing-'+missed)}
        }).finally(()=>{writing=null;schedule()});
        return writing;
    }
    async function list(){
        while(queue.length)await flush();
        const entries=(await access()).map(r=>r.data);
        if(entries.length>20000)throw budgetError('logEntries',entries.length,20000);
        const size=enc.encode(wireJSON(entries)).length;if(size>16777216)throw budgetError('logBytes',size,16777216);
        return entries;
    }
    return {log,list,flush};
}
function createCloud(log){
    const providers=new Map();let active;
    async function run(name,method,data){
        if(active||!providers.has(name)||!['upload','pull'].includes(method))throw Error('请检查服务或等待上次操作结束');
        active=new AbortController();const signal=active.signal;
        try{
            log('cloud',method,{message:'开始手动云操作 '+method});
            const result=await Promise.race([
                providers.get(name)[method](data,signal),
                new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))
            ]);
            signal.throwIfAborted();log('cloud','success');return result;
        }catch(e){log('cloud',signal.aborted?'cancel':'failed');throw e}
        finally{active=null}
    }
    return {register(name,p){if(providers.has(name)||typeof p.upload!=='function'||typeof p.pull!=='function')throw Error('服务注册失败');providers.set(name,p)},
        run,retry:run,cancel:()=>active?.abort()};
}

