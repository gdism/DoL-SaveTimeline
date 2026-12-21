function createNativeSaveValidator(host) {
    const codec=createNativeSaveCodec(host),data=createDataTools(host.JSON);
    function verify(text,passiveOnly=false){
        const checked=codec.decode(text,host.Config?.saves?.id,host.Story?.domId,{requireExpanded:true,passiveOnly});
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
    function verifyForWrite(text){
        const proof=takeNativeWire(host,text);
        if(!proof)return verify(text,true);
        if(proof.summary.representation==='delta'){
            try{
                const wire=data.parse(decodeNativeBase64(text.slice(0,proof.offset),32*1024*1024));
                const scan=inspectNativeDelta(host,data,wire.state);
                if(!scan.ok)return scan;
            }catch(e){return failure('SAVE_FORMAT_INVALID','verify-native',{reason:e.message});}
        }
        return ok({summary:proof.summary});
    }
    return Object.freeze({verify,verifyForWrite,verifyForArchive:text=>verify(text,true)});
}
