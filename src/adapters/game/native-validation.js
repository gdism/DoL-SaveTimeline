function createNativeSaveValidator(host) {
    const codec=createNativeSaveCodec(host),data=createDataTools(host.JSON);
    function verify(text){
        const checked=codec.decode(text,host.Config?.saves?.id,host.Story?.domId,{requireExpanded:true});
        if(!checked.ok)return checked;
        try{
            if (checked.value.normalizedNativeEnvelope) return checked;
            const state=checked.value.nativeEnvelope.state;
            if(!state.delta)return checked;
            const scan=inspectNativeDelta(host,data,state);
            if(!scan.ok)return scan;
            return ok({...checked.value,activeTitle:scan.value.activeTitle},checked.warnings);
        }catch(e){return failure('SAVE_FORMAT_INVALID','verify-native',{reason:e.message});}
    }
    return Object.freeze({verify:verify});
}
