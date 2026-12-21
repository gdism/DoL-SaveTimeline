
function createAudit(host,enabled){
    const queue=[],enc=new TextEncoder();let bytes=0,gap=0,timer,writing;
    const tag=x=>/^[a-z0-9-]{1,64}$/i.test(x)?x:'unknown';
    function schedule(){
        if(!timer&&queue.length)timer=setTimeout(()=>{timer=null;flush().catch(()=>{})},5000);
    }
    function log(stage,code,operationId=crypto.randomUUID()){
        if(!enabled())return;
        const timestamp=new Date().toISOString();
        const row={id:crypto.randomUUID(),scope:'backup|M1',createdAt:timestamp,
            data:{timestamp,module:'backup',stage:tag(stage),code:tag(code),operationId,source:code==='external-confirmed'?'external':'local',path:tag(stage),message:tag(stage)+' / '+tag(code)}};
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
        await flush();
        const entries=(await access()).map(r=>r.data);
        if(entries.length>20000||enc.encode(wireJSON(entries)).length>16777216)throw Error('日志超过单次导出额度，原记录均已保留');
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
            log('cloud',method);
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

