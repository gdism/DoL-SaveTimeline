// Preservation only. No parsing, revival, persistence or game APIs.
async function prepareOriginalFile(host,file,options={}){
    const maxBytes=options.maxBytes??134217728;
    const check=()=>{if(options.signal?.aborted)throw Error('已取消');};
    try{
        check();
        const name=file?.name,size=file?.size;
        if(!Number.isSafeInteger(maxBytes)||maxBytes<1||maxBytes>134217728||
            !Number.isSafeInteger(size)||size<0||size>maxBytes||typeof name!=='string'||
            !name.length||name.length>512||typeof file.arrayBuffer!=='function')
            throw Error('文件不可读取或超出原件留存预算');
        const input=await file.arrayBuffer();
        check();
        if(Object.prototype.toString.call(input)!=='[object ArrayBuffer]'||input.byteLength!==size)
            throw Error('文件长度与读取结果不一致');
        const source=new Uint8Array(input),bytes=createByteTools(host);
        const blob=new host.Blob([source],{type:'application/octet-stream'});
        const sha256=await bytes.sha256(source);
        check();
        const back=new Uint8Array(await blob.arrayBuffer());
        check();
        if(back.length!==size||blob.size!==size||!source.every((v,i)=>v===back[i])||
            await bytes.sha256(back)!==sha256)throw Error('原件副本回读不一致');
        check();
        const receipt={format:'ab2-original-v1',name,byteCount:size,sha256,parsed:false,sourceAuthenticated:false};
        const manifest=new host.Blob([createDataTools(host.JSON).stringify(receipt)],{type:'application/json'});
        const ext=/\.save$/i.test(name)?'.save':/\.zip$/i.test(name)?'.zip':'.bin';
        return ok({blob,manifest,receipt,filename:'AutoBackup-original-'+sha256.slice(0,16)+ext});
    }catch(e){
        return failure(options.signal?.aborted?'CANCELLED':'ORIGINAL_COPY_FAILED','copy-original',
            {reason:e.message,stateApplied:false});
    }
}

// localStorage exposes a DOMString, not the original disk bytes. Quote it before
// UTF-8 encoding so even an unpaired UTF-16 surrogate survives the round trip.
async function prepareLegacyTextCopy(host,options={}){
    try{
        const check=()=>{if(options.signal?.aborted)throw Error('已取消');};
        check();
        const domId=host.Story?.domId,raw=readLegacySourceText(host);
        if(typeof raw!=='string')throw Error('未找到可核对的旧式存档原文本');
        const maxChars=options.maxChars??64*1024*1024;
        if(!Number.isSafeInteger(maxChars)||maxChars<1||maxChars>64*1024*1024||raw.length>maxChars)
            throw Error('旧式存档超过原文本预算');
        const data=createDataTools(host.JSON);
        const text=data.stringify({format:'ab2-legacy-text-v1',domId,key:'saves',codeUnits:raw.length,raw});
        const file=new host.Blob([text],{type:'application/json'});
        const result=await prepareOriginalFile(host,{
            name:'legacy-saves.json',size:file.size,arrayBuffer:()=>file.arrayBuffer()
        },options);
        if(!result.ok)return result;
        const back=data.parse(await result.value.blob.text());
        check();
        if(back.raw!==raw||back.domId!==domId||host.Story?.domId!==domId||readLegacySourceText(host)!==raw)
            throw Error('旧式存档已变化或副本不一致，请重新准备');
        return ok({...result.value,filename:'AutoBackup-legacy-'+result.value.receipt.sha256.slice(0,16)+'.json'});
    }catch(e){
        return failure(options.signal?.aborted?'CANCELLED':'LEGACY_COPY_FAILED','copy-legacy-text',{reason:e.message});
    }
}
