function createModCollector(host) {
    const data=createDataTools(host.JSON),byteTools=createByteTools(host),zipStore=createZipStore(host);
    const limits={mods:2048,files:2048,fileBytes:32*1024*1024,modBytes:64*1024*1024,totalBytes:96*1024*1024};
    function issue(code,message){const e=new Error(message);e.code=code;throw e;}
    function cancelled(signal){if(signal?.aborted)issue('CANCELLED','Mod collection cancelled');}
    function string(value){return typeof value==='string'&&value.length<=4096?value:null;}
    async function inspect(){
        try{
            const loader=host.modUtils;
            if(typeof loader?.getModListNameNoAlias!=='function'||typeof loader?.getModAndFromInfo!=='function')issue('LOADER_UNSUPPORTED','Ordered loader metadata unavailable');
            const names=loader.getModListNameNoAlias();
            if(!Array.isArray(names)||names.length>limits.mods||names.some(n=>!string(n))||new Set(names).size!==names.length)issue('LOADER_UNSUPPORTED','Invalid ordered mod inventory');
            const entries=[];
            for(let order=0;order<names.length;order++){
                const name=names[order];
                try{
                    const info=loader.getModAndFromInfo(name),version=string(info?.mod?.version);
                    if(info?.mod?.name!==name||!version)issue('MOD_METADATA_UNAVAILABLE','Mod identity/version missing');
                    entries.push({name:name,version:version,order:order,source:string(info.from)||'unknown',metadataStatus:'available'});
                }catch(_){entries.push({name:name,version:null,order:order,source:'unknown',metadataStatus:'unavailable'});}
            }
            const loaderVersion=string(loader.version)||'unknown';
            const revision=await byteTools.sha256(byteTools.bytes(data.stringify({loaderVersion:loaderVersion,entries:entries})));
            return ok({loaderVersion:loaderVersion,entries:entries,revision:revision});
        }catch(e){return failure(typeof e.code==='string'?e.code:'MOD_LIST_FAILED','inspect-mods',{reason:e.message});}
    }
    function streamFile(file,limit,signal){
        return new Promise((resolve,reject)=>{
            let stream,chunks=[],count=0,settled=false;
            function finish(error){
                if(settled)return;settled=true;signal?.removeEventListener('abort',abort);
                if(error){try{stream?.pause();}catch(_){}chunks=[];reject(error);return;}
                const bytes=new Uint8Array(count);let at=0;for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.length;}chunks=[];resolve(bytes);
            }
            function abort(){const e=new Error('Mod stream cancelled');e.code='CANCELLED';finish(e);}
            try{
                if(signal?.aborted){abort();return;}
                if(typeof file?.internalStream!=='function')issue('LOADER_UNSUPPORTED','Bounded ZIP file stream unavailable');
                stream=file.internalStream('uint8array');
                signal?.addEventListener('abort',abort,{once:true});
                stream.on('data',chunk=>{
                    if(settled)return;
                    try{
                        if(Object.prototype.toString.call(chunk)!=='[object Uint8Array]')issue('MOD_PACKAGE_UNAVAILABLE','Invalid ZIP stream chunk');
                        count+=chunk.length;if(count>limit)issue('MOD_PACKAGE_LIMIT','Mod file/expanded package limit exceeded');
                        chunks.push(new Uint8Array(chunk));
                    }catch(e){finish(e);}
                }).on('error',e=>finish(e)).on('end',()=>finish());
                stream.resume();
            }catch(e){finish(e);}
        });
    }
    async function packageMod(entry,remaining,signal,onProgress){
        const loader=host.modUtils;
        if(typeof loader?.getModZip!=='function')issue('LOADER_UNSUPPORTED','Mod reader unavailable');
        const reader=loader.getModZip(entry.name);
        if(!reader)issue('MOD_PACKAGE_UNAVAILABLE','Mod reader missing');
        // Accessing reader.zip itself may throw after Loader GC.
        const zip=reader.zip;
        if(!zip||zip.is_JeremieModLoader_ModPack!==undefined||!zip.files)issue('LOADER_UNSUPPORTED','Unsupported mod package API');
        const paths=Object.keys(zip.files);
        if(paths.length>limits.files)issue('MOD_PACKAGE_LIMIT','Too many mod package entries');
        const files=[];let used=0;
        for(const path of paths){
            cancelled(signal);const file=zip.files[path];
            if(file.dir)continue;
            zipStore.pathBytes(path);
            if(file.unsafeOriginalName && file.unsafeOriginalName!==path)issue('ZIP_PATH_INVALID','Original ZIP path was sanitized by loader');
            let permissions=file.unixPermissions;
            if(typeof permissions==='string')permissions=/^[0-7]{1,6}$/.test(permissions)?parseInt(permissions,8):NaN;
            if(permissions!==null&&permissions!==undefined && (!Number.isInteger(permissions)||(permissions&0xf000)===0xa000))issue('ZIP_PATH_INVALID','Unsupported ZIP permission/link');
            const limit=Math.min(limits.fileBytes,limits.modBytes-used,remaining-used);
            if(limit<0)issue('MOD_PACKAGE_LIMIT','Expanded mod total exceeded');
            const bytes=await streamFile(file,limit,signal);used+=bytes.length;
            if(zip.files[path]!==file)issue('SOURCE_CHANGED','Mod file changed during capture');
            files.push({path:path,bytes:bytes});
        }
        if(reader.zip!==zip || Object.keys(zip.files).join('\0')!==paths.join('\0'))issue('SOURCE_CHANGED','Mod package changed during capture');
        const boot=files.find(f=>f.path==='boot.json');
        if(!boot || boot.bytes.length>1048576 || !host.TextDecoder)issue('MOD_PACKAGE_UNAVAILABLE','Mod boot metadata unavailable');
        const manifest=data.parsePlain(new host.TextDecoder('utf-8',{fatal:true}).decode(boot.bytes));
        if(manifest.name!==entry.name||manifest.version!==entry.version)issue('SOURCE_CHANGED','Package identity differs from loaded mod');
        const result=await zipStore.build(files,{signal:signal,onProgress:onProgress});
        if(result.byteCount>remaining)issue('MOD_PACKAGE_LIMIT','Encoded mod total exceeded');
        return result;
    }
    async function collect(request,options){
        const signal=options?.signal;
        try{
            cancelled(signal);
            const input=data.parsePlain(data.stringify(data.nativeData(request)));
            if(!input||Object.keys(input).some(k=>!['packages','names','expectedRevision','missingPolicy'].includes(k))||
                typeof input.packages!=='boolean'||!['stop','explicit-partial'].includes(input.missingPolicy)||
                !(input.names==='all'||Array.isArray(input.names)&&input.names.every(n=>string(n))&&new Set(input.names).size===input.names.length))issue('REQUEST_INVALID','Explicit mod selection and missing policy required');
            const first=await inspect();if(!first.ok)return first;
            if(input.expectedRevision!==undefined&&input.expectedRevision!==first.value.revision)issue('SOURCE_CHANGED','Loaded mod selection is stale');
            const known=new Set(first.value.entries.map(e=>e.name));
            if(Array.isArray(input.names)&&input.names.some(n=>!known.has(n)))issue('SOURCE_CHANGED','Selected mod no longer loaded');
            const entries=[],packages=[],missingItems=[];let total=0;
            for(const item of first.value.entries){
                cancelled(signal);
                const selected=input.packages&&(input.names==='all'||input.names.includes(item.name));
                const entry=Object.assign({},item,{entryId:host.crypto.randomUUID(),packageStatus:selected?'unavailable':'not-selected',byteSha256:null,contentSha256:null});
                if(item.metadataStatus!=='available')missingItems.push({kind:'mod-metadata',name:item.name,order:item.order,code:'MOD_METADATA_UNAVAILABLE'});
                if(selected){
                    try{
                        if(item.metadataStatus!=='available')issue('MOD_METADATA_UNAVAILABLE','Cannot bind package to mod identity');
                        const output=await packageMod(item,limits.totalBytes-total,signal,options?.onProgress);
                        total+=output.byteCount;entry.packageStatus='repacked';entry.byteSha256=output.sha256;entry.byteCount=output.byteCount;
                        packages.push({entryId:entry.entryId,bytes:output.bytes,sha256:output.sha256,byteCount:output.byteCount,provenance:'repacked'});
                    }catch(e){
                        if(['CANCELLED','SOURCE_CHANGED'].includes(e.code))throw e;
                        entry.packageStatus=e.code==='LOADER_UNSUPPORTED'?'incompatible-api':'unavailable';
                        entry.packageError=typeof e.code==='string'?e.code:'MOD_PACKAGE_UNAVAILABLE';
                        missingItems.push({kind:'mod-package',name:item.name,order:item.order,code:entry.packageError});
                    }
                }
                entries.push(entry);
                options?.onProgress?.({phase:'collecting-mods',completed:entries.length,total:first.value.entries.length,byteCount:total});
            }
            const last=await inspect();if(!last.ok)return last;
            if(last.value.revision!==first.value.revision)issue('SOURCE_CHANGED','Loaded mod inventory changed during capture');
            cancelled(signal);
            if(missingItems.length&&input.missingPolicy==='stop')return failure('MOD_PACKAGE_UNAVAILABLE','collect-mods',{missingItems:missingItems,reason:'Explicit partial decision required'});
            return ok({manifest:{schemaVersion:1,loaderVersion:first.value.loaderVersion,revision:first.value.revision,completion:missingItems.length?'partial':'complete',entries:entries,missingItems:missingItems},packages:packages},
                missingItems.length?[{code:'PARTIAL_MOD_CONTENT',count:missingItems.length}]:[]);
        }catch(e){return failure(typeof e.code==='string'?e.code:'MOD_COLLECTION_FAILED','collect-mods',{reason:e.message});}
    }
    return Object.freeze({inspect:inspect,collect:collect,limits:Object.freeze(limits)});
}
