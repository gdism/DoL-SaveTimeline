function createNativeSaveValidator(host) {
    const codec=createNativeSaveCodec(host),data=createDataTools(host.JSON);
    function verify(text){
        const checked=codec.decode(text,host.Config?.saves?.id,host.Story?.domId,{requireExpanded:true});
        if(!checked.ok)return checked;
        try{
            if (checked.value.normalizedNativeEnvelope) return checked;
            const state=checked.value.nativeEnvelope.state;
            if(!state.delta)return checked;
            let previous,activeTitle,expanded=0;
            for(let n=0;n<state.delta.length;n++){
                if(n&&typeof host.State?.deltaDecode!=='function')return failure('ENGINE_UNSUPPORTED','verify-native',{reason:'Native delta decoder unavailable'});
                const moment=n?host.State.deltaDecode([previous,state.delta[n]])?.[1]:state.delta[0];
                if(!moment||typeof moment.title!=='string'||!moment.variables||typeof moment.variables!=='object'||Array.isArray(moment.variables))return failure('SAVE_FORMAT_INVALID','verify-native',{reason:'Delta does not reconstruct valid native moments'});
                if(Object.hasOwn(moment,'pull')&&(!Number.isFinite(moment.pull)||moment.pull<0))return failure('SAVE_FORMAT_INVALID','verify-native',{reason:'Invalid reconstructed random-state field'});
                try { data.validateNativeTree([moment]); }
                catch(e){return failure(e.code||'SAVE_FORMAT_INVALID','verify-native',{
                    reason:e.message,path:e.path?.replace(/^\$\.0(?=\.|$)/,'$.'+n)
                });}
                if(n===state.index)activeTitle=moment.title;
                expanded+=data.stringify(moment).length;
                if(expanded>32*1024*1024)return failure('SAVE_EXPANSION_LIMIT','verify-native',{reason:'Reconstructed native history exceeds 32 Mi characters'});
                previous=moment;
            }
            return ok({...checked.value,activeTitle},checked.warnings);
        }catch(e){return failure('SAVE_FORMAT_INVALID','verify-native',{reason:e.message});}
    }
    return Object.freeze({verify:verify});
}
