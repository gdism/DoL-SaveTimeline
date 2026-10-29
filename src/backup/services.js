function createBackupServices(host, mode) {
    let repository,disposed=false;
    const exports=new Map(),controllers=new Set(),maxExports=4;
    function repo(){
        if(!repository)repository=createBackupRepository(host,createBackupStore(host),mode==='combined'?'required-unavailable':'absent');
        return repository;
    }
    function unavailable(phase){return failure('MODULE_DISPOSED',phase);}
    async function controlled(phase,options,action){
        if(disposed)return unavailable(phase);
        if(!host.AbortController)return failure('ENGINE_UNSUPPORTED',phase,{reason:'Cancellation controller unavailable'});
        const controller=new host.AbortController(),forward=()=>controller.abort();controllers.add(controller);
        try{
            options?.signal?.addEventListener('abort',forward,{once:true});if(options?.signal?.aborted)forward();
            return await action(controller.signal);
        }catch(e){return failure(typeof e.code==='string'?e.code:'BACKUP_OPERATION_FAILED',phase,{reason:e.message});}
        finally{controllers.delete(controller);options?.signal?.removeEventListener('abort',forward);}
    }
    function release(handle){
        const item=exports.get(handle);
        if(!item)return failure('EXPORT_HANDLE_INVALID','release-export');
        try{host.URL.revokeObjectURL(item.url);return ok({released:true});}
        catch(e){return failure('EXPORT_RELEASE_FAILED','release-export',{reason:e.message});}
        finally{exports.delete(handle);}
    }
    async function prepare(backupId){
        try{
        if(disposed)return unavailable('prepare-export');
        if(exports.size>=maxExports)return failure('EXPORT_LIMIT','prepare-export',{reason:'Release an existing export first'});
        const result=await repo().read(backupId);
        if(!result.ok)return result;
        if(disposed)return unavailable('prepare-export');
        // Recheck after asynchronous reads so concurrent preparations remain bounded.
        if(exports.size>=maxExports)return failure('EXPORT_LIMIT','prepare-export');
        if(!host.Blob || !host.URL?.createObjectURL || !host.document)return failure('ENGINE_UNSUPPORTED','prepare-export',{reason:'Browser download unavailable; verified text remains readable'});
        const handle=host.crypto.randomUUID();
        const blob=new host.Blob([result.value.text],{type:'text/plain;charset=utf-8'});
        const item={url:host.URL.createObjectURL(blob),filename:backupId+'.save',sha256:result.value.record.payloadSha256,byteCount:result.value.record.payloadBytes};
        exports.set(handle,item);
        return ok({handle:handle,filename:item.filename,sha256:item.sha256,byteCount:item.byteCount},result.warnings);
        }catch(e){return failure('EXPORT_PREPARE_FAILED','prepare-export',{reason:e.message});}
    }
    function download(handle){
        if(disposed)return unavailable('request-download');
        const item=exports.get(handle);
        if(!item)return failure('EXPORT_HANDLE_INVALID','request-download');
        if(!host.navigator?.userActivation?.isActive)return failure('USER_ACTION_REQUIRED','request-download',{reason:'Click the export control after preparation'});
        let anchor;
        try{
            anchor=host.document.createElement('a');anchor.href=item.url;anchor.download=item.filename;anchor.hidden=true;
            host.document.body.appendChild(anchor);anchor.click();
            return ok({status:'download-requested',diskConfirmed:false,filename:item.filename,sha256:item.sha256,byteCount:item.byteCount});
        }catch(e){return failure('DOWNLOAD_REQUEST_FAILED','request-download',{reason:e.message});}
        finally{anchor?.remove();}
    }
    return Object.freeze({
        save:async function(request,options){
            if(disposed)return unavailable('save-implicit');
            if(!host.AbortController)return failure('ENGINE_UNSUPPORTED','save-implicit',{reason:'Cancellation controller unavailable'});
            const controller=new host.AbortController(),forward=()=>controller.abort();
            controllers.add(controller);
            try{
                options?.signal?.addEventListener('abort',forward,{once:true});
                if(options?.signal?.aborted)forward();
                return await repo().save(request,{signal:controller.signal});
            }catch(e){return failure('BACKUP_STORAGE_FAILED','save-implicit',{reason:e.message});}
            finally{controllers.delete(controller);options?.signal?.removeEventListener('abort',forward);}
        },
        read:backupId=>disposed?Promise.resolve(unavailable('read-implicit')):repo().read(backupId),
        list:query=>disposed?Promise.resolve(unavailable('list-implicit')):repo().list(query),
        inspectMods:()=>disposed?Promise.resolve(unavailable('inspect-mods')):createModCollector(host).inspect(),
        collectMods:(request,options)=>controlled('collect-mods',options,signal=>createModCollector(host).collect(request,{signal:signal,onProgress:options?.onProgress})),
        prepare:prepare,download:download,release:release,
        dispose:function(){disposed=true;for(const controller of controllers)controller.abort();for(const handle of exports.keys())release(handle);}
    });
}
