
function createBackupStore(host){
    const name='AutoBackup2.Backup';
    function open(){
        return new Promise((ok,no)=>{
            const q=host.indexedDB.open(name,1);
            q.onupgradeneeded=()=>{
                const db=q.result;
                db.createObjectStore('backups',{keyPath:'backupId'}).createIndex('createdAtId',['createdAt','backupId']);
                db.createObjectStore('payloads',{keyPath:'payloadId'});
                db.createObjectStore('requests',{keyPath:'requestId'});
            };
            q.onerror=()=>no(q.error);
            q.onblocked=()=>no(Error('请关闭其他标签再重试'));
            q.onsuccess=()=>ok(q.result);
        });
    }
    async function transaction(write,run){
        const db=await open();
        try{
            return await new Promise((ok,no)=>{
                const t=db.transaction(['backups','payloads'],write?'readwrite':'readonly');
                let result,reason;
                t.onabort=()=>no(reason||t.error||Error('备份事务中断'));
                t.oncomplete=()=>ok(result?.());
                function abort(e){reason=e;t.abort()}
                try{result=run(t.objectStore('backups'),t.objectStore('payloads'),abort,t)}
                catch(e){abort(e)}
            });
        }finally{db.close()}
    }
    function list(){return transaction(false,b=>{const q=b.getAll();return ()=>q.result.filter(h=>h.format===1).sort((a,b)=>b.createdAt-a.createdAt)})}
    function read(id){return transaction(false,(b,p)=>{
        const h=b.get(id),r=p.get(id);
        return ()=>({header:h.result,body:r.result?.body});
    })}
    async function commit(rows,signal){
        const write=()=>writeRows(rows,signal);
        if(!host.navigator?.locks?.request)return write();
        return host.navigator.locks.request(name,{mode:'exclusive',...(signal?{signal}:{})},write);
    }
    async function writeRows(rows,signal){
        const ids=new Set();
        const changes=rows.map(row=>{
            const backupId=row.header?.backupId||crypto.randomUUID();
            if(ids.has(backupId))throw Error('包含重复记录');
            ids.add(backupId);
            return {...row,head:{createdAt:Date.now(),library:'loaded',...row.header,format:1,backupId,rev:crypto.randomUUID()}};
        });
        signal?.throwIfAborted();
        await transaction(true,(b,p,abort,t)=>{
            signal?.throwIfAborted();const stop=()=>abort(Error('已取消'));
            signal?.addEventListener('abort',stop,{once:true});
            t.addEventListener('complete',()=>signal?.removeEventListener('abort',stop));
            t.addEventListener('abort',()=>signal?.removeEventListener('abort',stop));
            for(const {head,body,remove,expected} of changes){
                const id=head.backupId,q=b.get(id);
                q.onsuccess=()=>{
                    try{
                        if(expected?q.result?.rev!==expected:q.result!==undefined)throw Error('记录已变化或同名，请刷新后重试');
                        if(remove){b.delete(id);p.delete(id);return}
                        b.put(head);
                        if(body)p.put({payloadId:id,body,rev:head.rev});
                        else if(!expected)throw Error('缺少存档');
                    }catch(e){abort(e)}
                };
            }
        });
        await transaction(false,(b,p,abort)=>{
            for(const {head,body,remove} of changes){
                const q=b.get(head.backupId);
                q.onsuccess=()=>{if(remove?q.result:q.result?.rev!==head.rev)abort(Error('写后核验失败'))};
                if(body){
                    const k=p.getKey(head.backupId);
                    k.onsuccess=()=>{if(!k.result)abort(Error('存档正文未写入'))};
                }
            }
        });
        return changes.map(x=>x.head);
    }
    return {list,read,commit};
}

