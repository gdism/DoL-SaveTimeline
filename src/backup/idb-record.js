// Passive structured record export. No native loading or revival semantics.
// All graph nodes are arrays of fields. Never assign a source key to a JS object.
function encodeIDBRecordGraph(value,limit=1000000){
    const ids=new WeakMap(),nodes=[];
    let remaining=limit;
    function visit(v,depth){
        if(depth>128||--remaining<0)throw Error('结构副本超过深度或记录预算');
        if(v===null||typeof v==='boolean'||typeof v==='string')return v;
        if(typeof v==='undefined')return ['undefined'];
        if(typeof v==='bigint')return ['bigint',String(v)];
        if(typeof v==='number')return Object.is(v,-0)?['number','-0']:Number.isFinite(v)?v:['number',String(v)];
        if(typeof v!=='object')throw Error('该值不是 IDB 结构化数据');
        if(ids.has(v))return ['ref',ids.get(v)];
        const id=nodes.length,slot=[];
        nodes.push(slot);ids.set(v,id);
        const child=x=>visit(x,depth+1),proto=Object.getPrototypeOf(v);
        if(Object.getOwnPropertySymbols(v).length)throw Error('无法保留符号字段');
        if(Array.isArray(v)||proto===Object.prototype||proto===null){
            const entries=[];
            if(Array.isArray(v))slot.push('array',v.length,entries);
            else slot.push(proto===null?'dictionary':'object',entries);
            for(const key of Object.getOwnPropertyNames(v)){
                if(Array.isArray(v)&&key==='length')continue;
                const d=Object.getOwnPropertyDescriptor(v,key);
                if(!d.enumerable||!Object.hasOwn(d,'value')||['constructor','prototype','__proto__'].includes(key))
                    throw Error('结构副本存在不安全或不可枚举字段');
                entries.push([key,child(d.value)]);
            }
        }else if(proto===Date.prototype)slot.push('date',child(Date.prototype.getTime.call(v)));
        else if(proto===Map.prototype)slot.push('map',Array.from(Map.prototype.entries.call(v),([k,x])=>[child(k),child(x)]));
        else if(proto===Set.prototype)slot.push('set',Array.from(Set.prototype.values.call(v),child));
        else if(proto===RegExp.prototype)slot.push('regexp',v.source,v.flags,v.lastIndex);
        else if(proto===ArrayBuffer.prototype){
            // v1 cannot distinguish length-tracking views from fixed views on a resizable buffer.
            if(v.resizable)throw Error('结构副本 v1 无法保留可变长度缓冲区及其视图');
            if(v.byteLength>remaining)throw Error('结构副本二进制预算不足');
            remaining-=v.byteLength;
            slot.push('bytes',Array.from(new Uint8Array(v)));
        }else if(ArrayBuffer.isView(v))slot.push('view',proto.constructor.name,child(v.buffer),v.byteOffset,v.byteLength);
        else throw Error('该 IDB 类型尚无可逆的结构副本格式');
        return ['ref',id];
    }
    return [visit(value,0),nodes];
}

async function openExistingSlotDatabase(host,name){
    return new Promise((resolve,reject)=>{
            const q=host.indexedDB.open(name);
            q.onupgradeneeded=()=>q.transaction.abort();
            q.onerror=()=>reject(Error('无法打开已有存档库'));
            q.onsuccess=()=>resolve(q.result);
        });
}

// Key discovery only. Do not read all saves just to populate the picker.
async function readBackupSlotKeys(host,both=false,name=host.idb?.dbName){
    if(name!==host.idb?.dbName)throw Error('游戏存档库已变化');
    if(!host.indexedDB||!name)return null;
    const db=await openExistingSlotDatabase(host,name);
    try{
        return await new Promise((resolve,reject)=>{
            const tx=db.transaction(both?['saves','details']:['saves'],'readonly');
            const keys=tx.objectStore('saves').getAllKeys(undefined,10001);
            const details=both?tx.objectStore('details').getAllKeys(undefined,10001):null;
            tx.onabort=()=>reject(Error('无法核对存档位置'));
            tx.oncomplete=()=>{
                if(name!==host.idb?.dbName)return reject(Error('游戏存档库已变化'));
                resolve(both?[keys.result,details.result]:keys.result);
            };
        });
    }finally{db.close();}
}

function readSlotPairs(db,ids){
    return new Promise((resolve,reject)=>{
        const t=db.transaction(['saves','details'],'readonly');
        const saves=t.objectStore('saves'),details=t.objectStore('details');
        const requests=ids.map(id=>[saves.get(id),details.get(id)]);
        t.onabort=()=>reject(Error('存档快照中断'));
        t.oncomplete=()=>resolve(requests.map(pair=>pair.map(q=>q.result)));
    });
}

// The game exposes two separate asynchronous getters. Use their underlying
// object stores together so the title cannot come from a different write.
async function readBackupSlotPair(host,id,name){
    if(!name||host.idb?.dbName!==name)throw Error('游戏存档库已变化');
    const db=await openExistingSlotDatabase(host,name);
    try{
        const [pair]=await readSlotPairs(db,[id]);
        if(host.idb?.dbName!==name)throw Error('游戏存档库已变化');
        return pair;
    }finally{db.close();}
}

async function prepareIDBRecordCopy(host,ids,signal,listed){
    const data=createDataTools(host.JSON),bytes=createByteTools(host);
    const check=()=>{if(signal?.aborted)throw Error('已取消');};
    try{
        check();
        if(!Array.isArray(ids)||!ids.length||ids.length>10000||ids.some(id=>!Number.isSafeInteger(id)||id<0||id>=10000)||
            new Set(ids).size!==ids.length)throw Error('请选择有效的 IDB 槽位');
        const expected=listed===undefined?null:listed.slice();
        if(expected&&expected.length!==ids.length)throw Error('列表不匹配，请刷新');
        const selected=ids.slice(),name=host.idb?.dbName;
        if(typeof name!=='string'||!name)throw Error('无法确定游戏存档库');
        const db=await openExistingSlotDatabase(host,name);
        async function collect(){
            check();
            const rows=await readSlotPairs(db,selected);
            check();
            const missing=[];
            rows.forEach(([save,detail],i)=>{
                const id=selected[i];
                if(save===undefined&&detail===undefined)throw Error('槽位已消失，请刷新');
                for(const row of [save,detail]){
                    if(row!==undefined&&row?.slot!==id)throw Error('槽位编号不匹配，请刷新');
                }
                const part=save===undefined?'正文':detail===undefined?'详情':null;
                if(expected&&expected[i]!==slotListingToken(data,String(id),detail?.data,part))
                    throw Error('槽位 '+id+' 的列表信息已变化，请刷新后重新选择');
                if(part)missing.push({id,part});
            });
            const payload=data.stringify(['ab2-idb-records-v1',name,selected,encodeIDBRecordGraph(rows)]);
            const content=bytes.bytes(payload);
            if(content.length>128*1024*1024)throw Error('结构副本超过 128 MiB');
            return {payload,missing,sha256:await bytes.sha256(content),size:content.length};
        }
        try{
            const first=await collect(),next=await collect();
            if(first.payload!==next.payload||first.sha256!==next.sha256||name!==host.idb.dbName)throw Error('准备期间存档已变更，请重试');
            const text=data.stringify({format:'ab2-idb-copy-v1',sha256:first.sha256,byteCount:first.size,payload:first.payload});
            const blob=new host.Blob([text],{type:'application/json'});
            const back=data.parse(await blob.text());
            if(back.payload!==first.payload||back.byteCount!==first.size||back.sha256!==first.sha256)
                throw Error('结构副本回读不一致');
            check();return ok({blob,sha256:first.sha256,ids:selected,missing:first.missing});
        }finally{db.close();}
    }catch(e){return failure(signal?.aborted?'CANCELLED':'IDB_COPY_FAILED','copy-idb-records',{reason:e.message});}
}
