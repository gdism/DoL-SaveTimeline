// Single native moment only. Explicit calls; no storage, game writes or lifecycle hooks.
function createMomentCodec(host){
    const data=createDataTools(host.JSON,createKnownGameMethods(host)),maxChars=32*1024*1024;
    function problem(reason){const error=new Error(reason);error.code='MOMENT_FORMAT_INVALID';throw error;}
    function validate(value){
        if(!value||Object.keys(value).length!==3||value.formatVersion!==1||!value.moment||!value.random)problem('Invalid moment envelope');
        const moment=value.moment,random=value.random;
        if(Object.keys(moment).some(key=>!['title','variables','pull'].includes(key))||typeof moment.title!=='string'||!moment.variables||typeof moment.variables!=='object'||Array.isArray(moment.variables))problem('Invalid native moment');
        if(Object.keys(random).length!==3||typeof random.enabled!=='boolean')problem('Explicit random semantics required');
        if(random.enabled){
            if(!['string','number'].includes(typeof random.seed)||typeof random.seed==='number'&&!Number.isFinite(random.seed)||!Number.isSafeInteger(random.pull)||random.pull<0||moment.pull!==random.pull)problem('Moment PRNG seed/pull mismatch');
        }else if(random.seed!==null||random.pull!==null||Object.hasOwn(moment,'pull'))problem('Disabled PRNG must not claim a moment pull');
        return {title:moment.title,randomEnabled:random.enabled,pull:random.pull};
    }
    function fail(error,phase){return failure(error.code||'MOMENT_FORMAT_INVALID',phase,{reason:error.message,path:error.path||null});}
    function encode(moment,random){
        try{
            const value={formatVersion:1,moment:moment,random:random},nativeValue=data.nativeData(value),summary=validate(value);
            const wire=data.stringify(nativeValue);if(wire.length>maxChars)problem('Moment parser size limit exceeded');
            return ok({format:'ab2-typed-moment-v1',wire:wire,charCount:wire.length,summary:summary});
        }catch(error){return fail(error,'encode-moment');}
    }
    function decode(wire){
        try{
            if(typeof wire!=='string'||wire.length>maxChars)problem('Moment parser size limit exceeded');
            const raw=data.parse(wire);data.validateNativeTree(raw);const value=data.fromNativeData(raw),summary=validate(value);
            return ok({moment:value.moment,random:value.random,summary:summary});
        }catch(error){return fail(error,'decode-moment');}
    }
    function capture(){
        try{
            const state=host.State,moment=state?.history?.[state.activeIndex];if(!moment)return failure('ENGINE_NOT_READY','capture-moment');
            const enabled=state.prng?.isEnabled?.();if(typeof enabled!=='boolean')return failure('ENGINE_UNSUPPORTED','capture-moment',{reason:'Native PRNG state unavailable'});
            const result=encode(moment,{enabled:enabled,seed:enabled?state.prng.seed:null,pull:enabled?Object.getOwnPropertyDescriptor(moment,'pull')?.value:null});
            if(result.ok){result.value.observedIndex=state.activeIndex;result.value.observedHistoryLength=state.history.length;}
            return result;
        }catch(error){return fail(error,'capture-moment');}
    }
    return Object.freeze({encode:encode,decode:decode,capture:capture});
}
