
function createDemo(host,store,archive,log,limits){
    const tools=createByteTools(host);
    async function page(source,after=0,exact=false){
        const rows=[];let used=0,more=false,reason;
        const size=x=>tools.bytes(wireJSON(x));
        function take(x){
            if(!Number.isSafeInteger(x.id)||x.id<=0)throw Error('旧库记录编号无效');
            const bytes=size(x);
            if(rows.length>=limits.page||used+bytes.length>limits.bytes){
                if(!rows.length)throw budgetError('bytes',bytes.length,limits.bytes,'DEMO_SIZE_EXCEEDED');
                more=true;return false
            }
            used+=bytes.length;rows.push({x,bytes,source});return true;
        }
        if(source==='localStorage'){
            const raw=host.localStorage.getItem('dolAutoBackup.backups.v1')||'[]';
            if(tools.bytes(raw).length>limits.document)throw budgetError('document',tools.bytes(raw).length,limits.document,'DEMO_SIZE_EXCEEDED');
            const data=passiveJSON(raw);
            const ids=new Set();
            for(const x of data.sort((a,b)=>a.id-b.id)){
                if(ids.has(x.id))throw Error('旧库编号重复');
                ids.add(x.id);
                if((exact?x.id===after:x.id>after)&&!take(x))break;
            }
        }else{
            if(host.indexedDB.databases&&!(await host.indexedDB.databases()).some(x=>x.name==='DoLAutoBackup'))return {rows,more};
            const db=await openExistingSlotDatabase(host,'DoLAutoBackup');
            try{
                await new Promise((ok,no)=>{
                    const tx=db.transaction('backups','readonly');
                    tx.oncomplete=ok;tx.onabort=()=>no(reason||tx.error);
                    const q=tx.objectStore('backups').openCursor(exact?IDBKeyRange.only(after):IDBKeyRange.lowerBound(after,true));
                    q.onsuccess=()=>{
                        try{
                            const c=q.result;if(!c)return;
                            if(c.value.id!==c.key)throw Error('旧库记录与编号不符');
                            if(take(c.value))c.continue();
                        }catch(e){reason=e;tx.abort()}
                    };
                });
            }finally{db.close()}
        }
        for(const r of rows){r.sha=await tools.sha256(r.bytes);delete r.bytes}
        return {rows,more,after:rows.at(-1)?.x.id};
    }
    async function migrate(row,signal){
        const {source,x,sha}=row;
        const fresh=(await page(source,x.id,true)).rows[0];
        if(!fresh||fresh.sha!==sha)throw Error('旧库已变化，请重新查看');
        const bytes=tools.bytes(fresh.x.text),digest=await tools.sha256(bytes);
        const body=archive().saveFile(bytes),backupId='demo-'+x.id;
        const previous=await store.read(backupId);
        if(previous.header){
            if(previous.header.sha256===digest){log('demo','duplicate');return '已跳过重复记录'}
            log('demo','conflict');throw Error('编号相同，内容不同，已保留原记录')
        }
        await store.commit([{header:{backupId,sha256:digest,title:'早期 Demo · '+x.id,external:true,library:'implicit'},body}],signal);
        if((await store.read(backupId)).body?.text!==fresh.x.text)throw Error('迁入后核对失败');
        return '迁入成功';
    }
    return {page,migrate}
}

