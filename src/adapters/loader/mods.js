
async function collectPackages(host,extras,log,signal){
    const u=host.modUtils,loader=u.getModLoader().modIndexDBLoader,cls=loader.constructor;
    const list=u.getModListNameNoAlias(),mods=[];
    let db;
    try{
        db=await openExistingSlotDatabase(host,cls.dbName||'ModLoader_IndexDBLoader');
    }catch{log('mods','unavailable')}
    try{
        for(const [order,name] of list.entries()){
            signal.throwIfAborted();
            const entry={name,order,version:u.getModAndFromInfo(name)?.mod?.version||'未知'};
            mods.push(entry);
            let bytes=loader.modList.find(r=>r.modInfo?.name===name)?.getZipFile?.()?.modPackBuffer;
            if(!bytes&&db){
                try{
                    bytes=await new Promise((ok,no)=>{
                        const q=db.transaction(cls.storeName||'ModLoader_IndexDBLoader').objectStore(cls.storeName||'ModLoader_IndexDBLoader').get((cls.modDataIndexDBZipPrefix||'modDataIndexDBZip')+':'+name);
                        q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error);
                    });
                    if(typeof bytes==='string')bytes=Uint8Array.from(atob(bytes),c=>c.charCodeAt(0));
                    if(bytes instanceof ArrayBuffer)bytes=new Uint8Array(bytes);
                    if(bytes instanceof Blob)bytes=new Uint8Array(await bytes.arrayBuffer());
                }catch{log('mods','read-failed')}
            }
            if(bytes instanceof Uint8Array){
                const pack=new TextDecoder().decode(bytes.subarray(0,16))==='JeremieModLoader';
                if(pack||bytes[0]===80&&bytes[1]===75){
                    entry.path='mods/'+order+(pack?'.modpack':'.zip');
                    extras.push({name,path:entry.path,bytes});continue;
                }
            }
            entry.missing=true;log('mods','manifest-only');
        }
    }finally{db?.close()}
    return mods;
}

