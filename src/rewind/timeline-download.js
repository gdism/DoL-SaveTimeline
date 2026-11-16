// Explicit preparation budgets, explicit user gesture, and explicit lifetime. No eviction.
function createStoredTimelineDownloads(host,buildStored){
    const handles=new Map(),pending=new Set();let disposed=false;
    const fail=(code,reason)=>failure(code,'timeline-download',{reason,downloadRequested:false,diskConfirmed:false});
    function limits(input){
        const d=Object.getOwnPropertyDescriptors(input||{}),keys=['maxHandles','maxRetainedBytes'];
        if(Reflect.ownKeys(d).length!==2||keys.some(k=>!d[k]||d[k].get||d[k].set||!Number.isSafeInteger(d[k].value)||d[k].value<1||d[k].value>(k==='maxHandles'?16:268435456)))throw Object.assign(Error('Explicit handle and retained-byte budgets required'),{code:'REQUEST_INVALID'});
        return Object.fromEntries(keys.map(k=>[k,d[k].value]));
    }
    function usage(){return {handles:handles.size,pending:pending.size,reservedBytes:[...handles.values(),...pending].reduce((n,v)=>n+v.reservedBytes,0)};}
    async function prepare(selection,budgets,archiveBudget,input,options){
        let slot,controller,forward;
        try{
            if(disposed)return fail('MODULE_DISPOSED','Downloads disposed');
            const b=limits(input),z=copyNormalTimelineArchiveBudget(archiveBudget),used=usage();
            if(used.handles+used.pending>=b.maxHandles||used.reservedBytes+z.maxArchiveBytes>b.maxRetainedBytes)return fail('EXPORT_LIMIT','Release an existing export or raise explicit preparation bounds');
            if(!host.AbortController||!host.Blob||!host.URL?.createObjectURL||!host.document)return fail('ENGINE_UNSUPPORTED','Browser download preparation unavailable');
            controller=new host.AbortController();forward=()=>controller.abort();options?.signal?.addEventListener('abort',forward,{once:true});if(options?.signal?.aborted)forward();
            if(controller.signal.aborted)return fail('CANCELLED','Cancelled before preparation');
            slot={reservedBytes:z.maxArchiveBytes,controller};pending.add(slot);
            const result=await buildStored(selection,budgets,z,{signal:controller.signal});
            if(!result.ok)return result;
            if(disposed||controller.signal.aborted)return fail(disposed?'MODULE_DISPOSED':'CANCELLED','Preparation ended before retention');
            const v=result.value;
            if(Object.prototype.toString.call(v.bytes)!=='[object Uint8Array]'||v.bytes.length!==v.byteCount||v.byteCount>slot.reservedBytes||typeof v.filename!=='string'||!v.storedAttachmentVerified||!v.pairVerified)return fail('EXPORT_PREPARE_FAILED','Verified bounded stored-pair result required');
            const handle=host.crypto.randomUUID(),blob=new host.Blob([v.bytes],{type:'application/zip'}),url=host.URL.createObjectURL(blob);
            const metadata={handle,filename:v.filename,sha256:v.sha256,byteCount:v.byteCount,pairVerified:true,storedAttachmentVerified:true,fullGameClone:false,downloadRequested:false};
            handles.set(handle,{metadata,url,reservedBytes:v.byteCount});return ok({...metadata,prepared:true,diskConfirmed:false});
        }catch(e){return fail(typeof e.code==='string'?e.code:'EXPORT_PREPARE_FAILED',e.message);}
        finally{if(slot)pending.delete(slot);options?.signal?.removeEventListener('abort',forward);}
    }
    function download(handle){
        if(disposed)return fail('MODULE_DISPOSED','Downloads disposed');const item=handles.get(handle);
        if(!item)return fail('EXPORT_HANDLE_INVALID','Unknown prepared export');
        if(!host.navigator?.userActivation?.isActive)return fail('USER_ACTION_REQUIRED','Click the download control after preparation');
        let anchor;
        try{anchor=host.document.createElement('a');anchor.href=item.url;anchor.download=item.metadata.filename;anchor.hidden=true;host.document.body.appendChild(anchor);anchor.click();return ok({...item.metadata,status:'download-requested',downloadRequested:true,diskConfirmed:false});}
        catch(e){return fail('DOWNLOAD_REQUEST_FAILED',e.message);}
        finally{anchor?.remove();}
    }
    function release(handle){const item=handles.get(handle);if(!item)return fail('EXPORT_HANDLE_INVALID','Unknown prepared export');try{host.URL.revokeObjectURL(item.url);handles.delete(handle);return ok({released:true,storedDataDeleted:false});}catch(e){return fail('EXPORT_RELEASE_FAILED',e.message);}}
    function dispose(){disposed=true;for(const slot of pending)slot.controller.abort();for(const handle of handles.keys())release(handle);}
    return Object.freeze({prepare,download,release,inspect:()=>ok({...usage(),disposed,automaticDownload:false,automaticEviction:false}),dispose});
}
