// ZIP32 STORE only: complete independent files, no cross-save compression scheme.
function createZipStore(host) {
    const byteTools=createByteTools(host);
    const limits=Object.freeze({entries:4096,totalBytes:128*1024*1024,nameBytes:1024});
    const table=new Uint32Array(256);
    for(let n=0;n<256;n++){let value=n;for(let k=0;k<8;k++)value=value&1?0xedb88320^(value>>>1):value>>>1;table[n]=value>>>0;}
    function issue(code,message){const e=new Error(message);e.code=code;throw e;}
    function cancelled(signal){if(signal?.aborted)issue('CANCELLED','ZIP creation cancelled');}
    function pathBytes(path){
        if(typeof path!=='string'||!path||/[\\:\x00-\x1f\x7f]/.test(path)||path.startsWith('/')||
            path.split('/').some(part=>!part||part==='.'||part==='..'))issue('ZIP_PATH_INVALID','Unsafe ZIP entry path');
        const name=byteTools.bytes(path);
        if(name.length>limits.nameBytes)issue('ZIP_LIMIT','ZIP path too long');
        return name;
    }
    function independentBytes(value){
        if(Object.prototype.toString.call(value)!=='[object Uint8Array]')issue('ZIP_INPUT_INVALID','Independent Uint8Array required');
        return new Uint8Array(value);
    }
    function task(){
        if(typeof host.setTimeout!=='function')issue('ENGINE_UNSUPPORTED','Event-loop yielding unavailable');
        return new Promise(resolve=>host.setTimeout(resolve,0));
    }
    async function build(input,options){
        const signal=options?.signal;
        const check=()=>{cancelled(signal);options?.check?.();};
        check();
        if(!Array.isArray(input)||!input.length||input.length>limits.entries)issue('ZIP_LIMIT','Invalid ZIP entry count');
        const entries=[],seen=new Set();let total=22;
        // Freeze every entry before the first await; caller mutations cannot change this request.
        for(const item of input){
            const name=pathBytes(item.path);
            if(seen.has(item.path))issue('ZIP_PATH_INVALID','Duplicate ZIP path');seen.add(item.path);
            if(Object.prototype.toString.call(item.bytes)!=='[object Uint8Array]')issue('ZIP_INPUT_INVALID','ZIP bytes required');
            total+=76+name.length*2+item.bytes.length;
            if(total>limits.totalBytes)issue('ZIP_LIMIT','ZIP total byte limit exceeded');
            entries.push({path:item.path,name:name,bytes:independentBytes(item.bytes)});
        }
        for(let n=0;n<entries.length;n++){
            const entry=entries[n];let crc=0xffffffff;
            for(let start=0;start<entry.bytes.length;start+=262144){
                check();
                const end=Math.min(start+262144,entry.bytes.length);
                for(let i=start;i<end;i++)crc=table[(crc^entry.bytes[i])&255]^(crc>>>8);
                await task();
            }
            entry.crc=(crc^0xffffffff)>>>0;
            options?.onProgress?.({phase:'zip-checksums',completed:n+1,total:entries.length,byteCount:entry.bytes.length});
        }
        check();
        const output=new Uint8Array(total),view=new DataView(output.buffer);let offset=0;
        const u16=(at,v)=>view.setUint16(at,v,true),u32=(at,v)=>view.setUint32(at,v,true);
        for(const entry of entries){
            check();entry.offset=offset;
            u32(offset,0x04034b50);u16(offset+4,20);u16(offset+6,0x800);u16(offset+8,0);
            u16(offset+10,0);u16(offset+12,33);u32(offset+14,entry.crc);
            u32(offset+18,entry.bytes.length);u32(offset+22,entry.bytes.length);u16(offset+26,entry.name.length);u16(offset+28,0);
            output.set(entry.name,offset+30);offset+=30+entry.name.length;
            for(let start=0;start<entry.bytes.length;start+=1048576){
                check();const end=Math.min(start+1048576,entry.bytes.length);
                output.set(entry.bytes.subarray(start,end),offset);offset+=end-start;await task();
            }
        }
        const centralOffset=offset;
        for(const entry of entries){
            u32(offset,0x02014b50);u16(offset+4,20);u16(offset+6,20);u16(offset+8,0x800);u16(offset+10,0);
            u16(offset+12,0);u16(offset+14,33);u32(offset+16,entry.crc);
            u32(offset+20,entry.bytes.length);u32(offset+24,entry.bytes.length);u16(offset+28,entry.name.length);
            u16(offset+30,0);u16(offset+32,0);u16(offset+34,0);u16(offset+36,0);u32(offset+38,0);u32(offset+42,entry.offset);
            output.set(entry.name,offset+46);offset+=46+entry.name.length;
        }
        const centralSize=offset-centralOffset;
        u32(offset,0x06054b50);u16(offset+4,0);u16(offset+6,0);u16(offset+8,entries.length);u16(offset+10,entries.length);
        u32(offset+12,centralSize);u32(offset+16,centralOffset);u16(offset+20,0);
        check();
        const sha256=await byteTools.sha256(output);check();
        return {bytes:output,entryCount:entries.length,byteCount:output.length,sha256:sha256,formatVersion:'zip32-store-utf8-v1'};
    }
    // Read only our explicit ZIP32 STORE layout. No extraction, execution, or persistence.
    async function read(input,inputBudget,options){
        const d=Object.getOwnPropertyDescriptors(inputBudget||{}),keys=['maxEntries','maxArchiveBytes','maxEntryBytes','maxMs'];
        if(Reflect.ownKeys(d).length!==4||keys.some(k=>!d[k]||d[k].get||d[k].set||!Number.isSafeInteger(d[k].value)||d[k].value<1||d[k].value>(k==='maxEntries'?limits.entries:k==='maxMs'?600000:limits.totalBytes)))issue('ZIP_BUDGET_INVALID','Explicit finite ZIP read budgets required');
        const b=Object.fromEntries(keys.map(k=>[k,d[k].value])),now=()=>host.performance?.now?.()??Date.now(),started=now();
        const check=()=>{cancelled(options?.signal);options?.check?.();if(now()-started>b.maxMs)issue('ZIP_BUDGET_EXCEEDED','ZIP read elapsed budget exhausted');};
        check();if(Object.prototype.toString.call(input)!=='[object Uint8Array]'||input.length<22||input.length>b.maxArchiveBytes)issue('ZIP_BUDGET_EXCEEDED','ZIP input exceeds budget');
        const bytes=new Uint8Array(input),view=new DataView(bytes.buffer),end=bytes.length-22;
        const u16=p=>{if(p<0||p+2>bytes.length)issue('ZIP_FORMAT_INVALID','Truncated ZIP header');return view.getUint16(p,true);},u32=p=>{if(p<0||p+4>bytes.length)issue('ZIP_FORMAT_INVALID','Truncated ZIP header');return view.getUint32(p,true);};
        if(u32(end)!==0x06054b50||u16(end+4)!==0||u16(end+6)!==0||u16(end+8)!==u16(end+10)||u16(end+20)!==0)issue('ZIP_FORMAT_INVALID','Only exact single-disk ZIP32 STORE supported');
        const count=u16(end+10),central=u32(end+16),centralSize=u32(end+12);if(count<1||count>b.maxEntries)issue('ZIP_BUDGET_EXCEEDED','ZIP entry count exceeds budget');if(central+centralSize!==end)issue('ZIP_FORMAT_INVALID','ZIP directory extent differs');
        if(!host.TextDecoder||typeof host.setTimeout!=='function')issue('ENGINE_UNSUPPORTED','Strict UTF-8 decoding and task yielding required');
        const decoder=new host.TextDecoder('utf-8',{fatal:true}),files=[],seen=new Set();let offset=central,localOffset=0;
        async function crc(body){let value=0xffffffff;for(let start=0;start<body.length;start+=262144){check();const stop=Math.min(start+262144,body.length);for(let i=start;i<stop;i++)value=table[(value^body[i])&255]^(value>>>8);await task();}check();return (value^0xffffffff)>>>0;}
        for(let index=0;index<count;index++){
            check();if(offset+46>end||u32(offset)!==0x02014b50||u16(offset+4)!==20||u16(offset+6)!==20||u16(offset+8)!==0x800||u16(offset+10)!==0||u16(offset+30)!==0||u16(offset+32)!==0||u16(offset+34)!==0||u16(offset+36)!==0||u32(offset+38)!==0)issue('ZIP_FORMAT_INVALID','Unsupported ZIP entry flags/layout');
            const size=u32(offset+24),nameLength=u16(offset+28),local=u32(offset+42),expectedCrc=u32(offset+16);
            if(size>b.maxEntryBytes)issue('ZIP_BUDGET_EXCEEDED','ZIP entry exceeds budget');
            if(size!==u32(offset+20)||nameLength<1||nameLength>limits.nameBytes||offset+46+nameLength>end||local!==localOffset||local+30>central)issue('ZIP_FORMAT_INVALID','ZIP entry size/path/offset differs');
            let path;try{path=decoder.decode(bytes.subarray(offset+46,offset+46+nameLength));}catch(_){issue('ZIP_FORMAT_INVALID','ZIP path is not strict UTF-8');}pathBytes(path);if(seen.has(path))issue('ZIP_FORMAT_INVALID','Duplicate ZIP path');seen.add(path);
            if(u32(local)!==0x04034b50||u16(local+4)!==20||u16(local+6)!==0x800||u16(local+8)!==0||u32(local+14)!==expectedCrc||u32(local+18)!==size||u32(local+22)!==size||u16(local+26)!==nameLength||u16(local+28)!==0||u16(local+10)!==u16(offset+12)||u16(local+12)!==u16(offset+14))issue('ZIP_FORMAT_INVALID','ZIP local/central headers differ');
            const start=local+30+nameLength,finish=start+size;if(finish>central||!bytes.subarray(local+30,start).every((v,i)=>v===bytes[offset+46+i]))issue('ZIP_FORMAT_INVALID','ZIP entry boundaries differ');
            const body=bytes.subarray(start,finish);if(await crc(body)!==expectedCrc)issue('HASH_MISMATCH','ZIP CRC mismatch');const sha256=await byteTools.sha256(body);check();files.push({path,bytes:body,sha256});localOffset=finish;offset+=46+nameLength;
        }
        if(offset!==end||localOffset!==central)issue('ZIP_FORMAT_INVALID','Unexpected ZIP directory extent');const sha256=await byteTools.sha256(bytes);check();
        return {files,sha256,byteCount:bytes.length,entryCount:count,formatVersion:'zip32-store-utf8-v1',sourceAuthenticated:false,persistentDataWritten:false};
    }
    return Object.freeze({build:build,read:read,pathBytes:pathBytes,limits:limits});
}
