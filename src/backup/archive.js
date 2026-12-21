
async function graphStream(bytes,unpack,limit){
    const stream=unpack?new DecompressionStream('gzip'):new CompressionStream('gzip');
    const reader=new Blob([bytes]).stream().pipeThrough(stream).getReader();
    let n=0;const parts=[];
    for(;;){
        const {value,done}=await reader.read();
        if(done)break;
        if((n+=value.length)>limit){await reader.cancel();throw Error('单条存档超出预算')}
        parts.push(value);
    }
    return new Uint8Array(await new Blob(parts).arrayBuffer());
}
function createArchive(host,budget){
    const zip=createZipStore(host,budget),tools=createByteTools(host);
    const decode=b=>new TextDecoder('utf-8',{fatal:true}).decode(b);
    const encode=x=>tools.bytes(wireJSON(x));
    const next=()=>new Promise(r=>setTimeout(r,0));
    function saveFile(bytes){
        const text=decode(bytes),raw=decodeNativeBase64(text.trim(),budget.maxEntryBytes);
        const x=passiveJSON(raw),frames=x?.state?.delta||x?.state?.history;
        if(!x?.id||!Array.isArray(frames)||!frames.length||!Number.isInteger(x.state.index)||x.state.index<0||x.state.index>=frames.length)throw Error('无法识别存档');
        return {text,bytes,summary:frames[0]?.title||'加载后由游戏解析',markers:raw.includes('(revive:')};
    }
    async function pack(rows,meta={},extras=[],options={}){
        const files=[],entries=[],started=Date.now();
        function check(){options.signal?.throwIfAborted();options.check?.();if(Date.now()-started>budget.maxMs)throw Error('打包超时')}
        async function add(path,bytes,info){
            check();
            if(bytes.length>budget.maxEntryBytes||files.length+2>budget.maxEntries)throw Error('超过单次处理预算');
            files.push({path,bytes});
            entries.push({...info,path,sha256:await tools.sha256(bytes)});
            options.progress?.(path);await next();
        }
        for(const row of rows){
            check();
            const body=await row.read(),file=typeof body.text==='string';
            const bytes=file?(body.bytes||tools.bytes(body.text)):await graphStream(encode(encodeIDBRecordGraph(body,16000000)),false,budget.maxEntryBytes);
            await add('records/'+entries.length+(file?'.save':'.json.gz'),bytes,{kind:file?'save':'ab2-idb-copy-v1',header:row.header});
        }
        for(const item of extras)await add(item.path,item.bytes,{kind:'mod',name:item.name});
        files.push({path:'manifest.json',bytes:encode({archiveFormat:1,meta,entries})});
        const result=await zip.build(files,{...options,check});check();return result;
    }
    async function inspect(input,options={}){
        const result=await zip.readPartial(input,budget,options);
        const files=new Map(result.files.map(f=>[f.path,f]));
        const manifest=files.get('manifest.json'),items=[],mods=[],problems=result.problems;
        let json;
        if(manifest)try{json=passiveJSON(decode(manifest.bytes))}catch{problems.push({path:'manifest.json',code:'INVALID_MANIFEST'})}
        if(json?.archiveFormat!==1){
            for(const f of files.values()){
                if(!/\.save$/i.test(f.path))continue;
                try{
                    const body=saveFile(f.bytes);
                    items.push({header:{title:f.path,external:true,sha256:f.sha256},read:async()=>body});
                }catch{problems.push({path:f.path,code:'INVALID_SAVE'})}
                await next();
            }
            return {items,mods,problems,meta:null};
        }
        if(!Array.isArray(json.entries)||json.entries.length!==files.size-1||problems.length)throw Error('备份包不完整');
        files.delete('manifest.json');
        for(const e of json.entries){
            const f=files.get(e.path);
            if(!f||f.sha256!==e.sha256)throw Error('条目缺失或校验失败');
            files.delete(e.path);
            if(e.kind==='mod'){mods.push(f);continue}
            if(!['save','ab2-idb-copy-v1'].includes(e.kind))throw Error('未知存档格式');
            const h=e.header;
            const header={title:String(h.title).slice(0,256),library:h.library==='implicit'?'implicit':'loaded',external:true,
                sha256:f.sha256,pin:h.pin===true,protection:h.protection===true,note:String(h.note||'').slice(0,512)};
            if(typeof h.backupId==='string'&&h.backupId.length<=128)header.backupId=h.backupId;
            items.push({header,read:async()=>{
                if(e.kind==='save')return saveFile(f.bytes);
                const data=await graphStream(f.bytes,true,budget.maxEntryBytes);
                const body=reconstructOwnIDBGraph(passiveJSON(decode(data)));
                const state=body?.saves?.data,frames=state?.delta||state?.history;
                if(!Object.hasOwn(body,'saves')||!Object.hasOwn(body,'details')||!body?.details?.data||!Array.isArray(frames)||!Number.isInteger(state.index)||state.index<0||state.index>=frames.length)throw Error('存档结构不完整');
                return body;
            }});
        }
        return {items,mods,problems,meta:json.meta};
    }
    return {pack,inspect,saveFile};
}

