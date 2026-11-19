// Retained unfinished native-slot experiment. Excluded from current builds; see docs/native-slot-deferred-20261119.md.
// Encode only validated native revival data into the audited IDB baddies representation.
function createCloneIdbSlotContent(host) {
    const known=createKnownGameMethods(host),data=createDataTools(host.JSON,{encode:known.encode,decode:known.decode}),native=createNativeSaveCodec(host);
    const issue=(code,reason)=>{throw Object.assign(Error(reason),{code});};
    function prepare(slotRef,text){
        const decoded=native.decode(text,host.Config.saves.id,host.Story.domId);if(!decoded.ok)issue(decoded.code,decoded.details?.reason);
        if(!decoded.value.typedSupported||!decoded.value.envelope)issue('CODEC_UNSUPPORTED_TYPE','Only safely revived native types can enter IDB slots');
        const envelope=decoded.value.envelope,state=envelope.state;if(state.delta){state.history=host.State.deltaDecode(state.delta);delete state.delta;}
        if(!Array.isArray(state.history)||!state.history.length)issue('SAVE_FORMAT_INVALID','Native slot history required');
        const wire=data.nativeData(state);
        for(const frame of wire.history){const baddies=[];
            function visit(target,path){for(const k of Object.keys(target)){
                if(!/^[^'\\\]\x00-\x1f]*$/.test(k)||['__proto__','constructor','prototype'].includes(k))issue('CODEC_UNSUPPORTED_TYPE','IDB revival path cannot safely encode this property');
                const next=path+"['"+k+"']",v=target[k];if(next.length>4096)issue('CODEC_UNSUPPORTED_TYPE','IDB revival path too long');
                if(Array.isArray(v)&&typeof v[0]==='string'&&v[0].startsWith('(revive:')){if(baddies.length>=10000)issue('CODEC_UNSUPPORTED_TYPE','IDB revival list too large');target[k]=data.stringify(v);baddies.push(next);}
                else if(v&&typeof v==='object')visit(v,next);
            }}
            visit(frame.variables,'');if(baddies.length)frame.baddies=baddies;
        }
        const {state:unused,...details}=envelope;let detail;
        try{detail=host.structuredClone(details);}catch(_){issue('CODEC_UNSUPPORTED_TYPE','Native slot details are not structured-cloneable');}
        const slot=Number(slotRef.id);return {save:{slot,data:wire},detail:{slot,data:detail}};
    }
    return Object.freeze({prepare});
}
