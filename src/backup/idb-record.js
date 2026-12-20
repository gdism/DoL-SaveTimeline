// Passive structured record export. No native loading or revival semantics.
// Field names travel as data. Reconstruction only defines checked own data properties.
function encodeIDBRecordGraph(value,limit=1000000,unsupportedRows=null){
    const ids=new WeakMap(),nodes=[];
    let remaining=limit,rowIndex;
    // IDB get() returns separate structured clones per record. Keep traversing
    // after a codec gap so neither safety checks nor the shared budget reset.
    // Never return a graph containing the temporary placeholder.
    function unsupported(reason,code){
        if(!unsupportedRows)throw Error(reason);
        unsupportedRows.set(rowIndex,code);
        return null;
    }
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
                if(unsupportedRows&&depth===0)rowIndex=Number(key);
                entries.push([key,child(d.value)]);
            }
        }else if(proto===Date.prototype)slot.push('date',child(Date.prototype.getTime.call(v)));
        else if(proto===Map.prototype)slot.push('map',Array.from(Map.prototype.entries.call(v),([k,x])=>[child(k),child(x)]));
        else if(proto===Set.prototype)slot.push('set',Array.from(Set.prototype.values.call(v),child));
        else if(proto===RegExp.prototype)slot.push('regexp',v.source,v.flags,v.lastIndex);
        else if(proto===ArrayBuffer.prototype){
            // v1 cannot distinguish length-tracking views from fixed views on a resizable buffer.
            if(v.resizable)return unsupported('结构副本 v1 无法保留可变长度缓冲区及其视图','IDB_RESIZABLE_BUFFER');
            if(v.byteLength>remaining)throw Error('结构副本二进制预算不足');
            remaining-=v.byteLength;
            slot.push('bytes',Array.from(new Uint8Array(v)));
        }else if(ArrayBuffer.isView(v))slot.push('view',proto.constructor.name,child(v.buffer),v.byteOffset,v.byteLength);
        else return unsupported('该 IDB 类型尚无可逆的结构副本格式','IDB_TYPE_UNSUPPORTED');
        return ['ref',id];
    }
    const root=visit(value,0);
    return unsupportedRows?.size?null:[root,nodes];
}

// Private round trip only: input must match the graph just produced from the
// readonly transaction. This is not an admission path for arbitrary uploads.
function reconstructOwnIDBGraph([root,nodes]){
    const objects=new Array(nodes.length);
    const views=[DataView,Int8Array,Uint8Array,Uint8ClampedArray,Int16Array,Uint16Array,
        Int32Array,Uint32Array,Float32Array,Float64Array,BigInt64Array,BigUint64Array];
    if(typeof Float16Array==='function')views.push(Float16Array);
    function value(token){
        if(!Array.isArray(token))return token;
        const [kind,arg]=token;
        if(kind==='ref'&&Object.hasOwn(objects,arg))return objects[arg];
        if(kind==='undefined')return undefined;
        if(kind==='bigint')return BigInt(arg);
        if(kind==='number')return Number(arg);
        throw Error('结构副本引用或数值无效');
    }
    // Allocate containers before filling any field, including self references.
    nodes.forEach(([kind,arg,flags,last],i)=>{
        switch(kind){
        case 'object':objects[i]={};break;
        case 'dictionary':objects[i]=Object.create(null);break;
        case 'array':objects[i]=new Array(arg);break;
        case 'map':objects[i]=new Map();break;
        case 'set':objects[i]=new Set();break;
        case 'date':objects[i]=new Date(value(arg));break;
        case 'regexp':objects[i]=new RegExp(arg,flags);objects[i].lastIndex=last;break;
        case 'bytes':objects[i]=Uint8Array.from(arg).buffer;break;
        case 'view':break;
        default:throw Error('结构副本节点无效');
        }
    });
    nodes.forEach(([kind,name,ref,offset,length],i)=>{
        if(kind!=='view')return;
        const View=views.find(Type=>Type.name===name),buffer=value(ref);
        if(!View||!(buffer instanceof ArrayBuffer))throw Error('结构副本无法还原二进制视图');
        objects[i]=new View(buffer,offset,length/(View.BYTES_PER_ELEMENT||1));
    });
    nodes.forEach(([kind,arg,entries],i)=>{
        const target=objects[i];
        if(kind==='map'){
            for(const [k,v] of arg)target.set(value(k),value(v));
        }else if(kind==='set'){
            for(const v of arg)target.add(value(v));
        }else if(kind==='object'||kind==='dictionary'||kind==='array'){
            for(const [k,v] of kind==='array'?entries:arg){
                if(['constructor','prototype','__proto__'].includes(k)||Object.hasOwn(target,k))
                    throw Error('结构副本字段重复或不安全');
                Object.defineProperty(target,k,{value:value(v),writable:true,enumerable:true,configurable:true});
            }
        }
    });
    return value(root);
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

async function prepareIDBRecordCopy(host,ids,signal,listed,allowOmissions=false){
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
            const gaps=new Map();
            const graph=encodeIDBRecordGraph(rows,undefined,allowOmissions===true?gaps:null);
            const omitted=Array.from(gaps,([index,code])=>({id:selected[index],code}));
            const kept=selected.filter((_,i)=>!gaps.has(i));
            const payload=data.stringify(['ab2-idb-records-v1',name,kept,
                graph??encodeIDBRecordGraph(rows.filter((_,i)=>!gaps.has(i)))]);
            const content=bytes.bytes(payload);
            if(content.length>128*1024*1024)throw Error('结构副本超过 128 MiB');
            return {payload,missing,kept,omitted,sha256:await bytes.sha256(content),size:content.length};
        }
        try{
            const first=await collect(),next=await collect();
            check();
            if(data.stringify(first.omitted)!==data.stringify(next.omitted)||first.payload!==next.payload||first.sha256!==next.sha256||name!==host.idb.dbName)throw Error('准备期间存档已变更，请重试');
            if(!first.kept.length)return ok({ids:[],omitted:first.omitted,graphVerified:false});
            const text=data.stringify({format:'ab2-idb-copy-v1',sha256:first.sha256,byteCount:first.size,payload:first.payload});
            const blob=new host.Blob([text],{type:'application/json'});
            const back=data.parse(await blob.text());
            if(back.payload!==first.payload||back.byteCount!==first.size||back.sha256!==first.sha256)
                throw Error('结构副本回读不一致');
            check();
            const packet=data.parse(back.payload);
            const rows=reconstructOwnIDBGraph(packet[3]);
            packet[3]=encodeIDBRecordGraph(rows);
            if(data.stringify(packet)!==first.payload)throw Error('结构副本重建后与原记录不一致');
            const keptIds=new Set(first.kept);
            check();return ok({blob,sha256:first.sha256,ids:first.kept,missing:first.missing.filter(m=>keptIds.has(m.id)),
                ...(first.omitted.length?{omitted:first.omitted}:{}),graphVerified:true});
        }finally{db.close();}
    }catch(e){return failure(signal?.aborted?'CANCELLED':'IDB_COPY_FAILED','copy-idb-records',{reason:e.message});}
}

// Re-read both stores together once before offering a prepared preservation packet.
async function checkIDBRecordCopy(host,ids,sha256,signal){
    const name=host.idb?.dbName;
    try{
        if(!name||signal?.aborted||!Array.isArray(ids)||!ids.length||ids.length>4093||
            ids.some(id=>!Number.isSafeInteger(id)||id<0||id>=10000))throw Error('Invalid selection');
        const selected=ids.slice(),db=await openExistingSlotDatabase(host,name);
        try{
            const rows=await readSlotPairs(db,selected);
            if(signal?.aborted)throw Error('Cancelled');
            const wire=createDataTools(host.JSON).stringify(['ab2-idb-records-v1',name,selected,encodeIDBRecordGraph(rows)]);
            const b=createByteTools(host);
            if(await b.sha256(b.bytes(wire))!==sha256||host.idb.dbName!==name||signal?.aborted)
                throw Error('Original source changed');
            return ok({unchanged:true});
        }finally{db.close();}
    }catch(e){return failure(signal?.aborted?'CANCELLED':'SOURCE_CHANGED','recheck-idb-originals',{reason:e.message});}
}
