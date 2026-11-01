// Root-only native replay context. The root moment body remains in Timeline payloads.
function createReplayContextCodec(host,limits){
    const data=createDataTools(host.JSON),moments=createMomentCodec(host),format='ab2-native-replay-context-v1',maxChars=limits?.maxChars??64*1024*1024;
    if(!Number.isSafeInteger(maxChars)||maxChars<64||maxChars>64*1024*1024)throw Error('Invalid replay context parser limit');
    function issue(reason,code){throw Object.assign(Error(reason),{code:code||'REPLAY_CONTEXT_INVALID'});}
    function fail(e,phase){return failure(e.code||'REPLAY_CONTEXT_INVALID',phase,{reason:e.message,path:e.path||null});}
    function fields(v,names){if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==names.length||Object.keys(v).some(k=>!names.includes(k)))issue('Unexpected replay context fields');}
    function array(value,action){
        if(!Array.isArray(value)||Object.keys(value).length!==value.length)issue('Dense native replay array required');
        for(let i=0;i<value.length;i++){const d=Object.getOwnPropertyDescriptor(value,String(i));if(!d||d.get||d.set)issue('Native replay array accessor or hole');action(d.value,i);}
    }
    function environment(){return {namespace:host.Config?.saves?.id,gameVersion:host.StartConfig?.version||null,engineVersion:host.engineVersion||null};}
    function validate(value){
        fields(value,['format','environment','native']);if(value.format!==format)issue('Unknown replay context format');
        const e=value.environment,n=value.native;fields(e,['namespace','gameVersion','engineVersion']);
        if(typeof e.namespace!=='string'||!e.namespace||e.namespace.length>128||![null,'string'].includes(e.gameVersion===null?null:typeof e.gameVersion)||![null,'string'].includes(e.engineVersion===null?null:typeof e.engineVersion))issue('Invalid replay environment');
        fields(n,['prefixFrames','futureFrames','expired','qc','maxStates','maxExpired','rootTitle','rootRandom']);
        if(!Number.isSafeInteger(n.maxStates)||n.maxStates<1||n.maxStates>10000||!(n.maxExpired===null||Number.isSafeInteger(n.maxExpired)&&n.maxExpired>=0)||typeof n.rootTitle!=='string'||!['string','number','boolean'].includes(typeof n.qc)||typeof n.qc==='number'&&!Number.isFinite(n.qc))issue('Invalid native history settings');
        fields(n.rootRandom,['enabled','seed','pull']);const r=n.rootRandom;
        if(typeof r.enabled!=='boolean'||(r.enabled?(!['string','number'].includes(typeof r.seed)||typeof r.seed==='number'&&!Number.isFinite(r.seed)||!Number.isSafeInteger(r.pull)||r.pull<0):r.seed!==null||r.pull!==null))issue('Invalid replay root random state');
        array(n.prefixFrames,v=>{if(typeof v!=='string')issue('Typed prefix frame wire required');});array(n.futureFrames,v=>{if(typeof v!=='string')issue('Typed future frame wire required');});
        if(n.prefixFrames.length+n.futureFrames.length+1>10000)issue('Initial native history exceeds parser frame limit');
        array(n.expired,v=>{if(typeof v!=='string')issue('Expired native title must be text');});
    }
    function root(value,rootWire){
        const decoded=moments.decode(rootWire);if(!decoded.ok)issue(decoded.details?.reason||decoded.code,decoded.code);
        const n=value.native,r=decoded.value.random;
        if(decoded.value.moment.title!==n.rootTitle||data.stringify(r)!==data.stringify(n.rootRandom))issue('Replay context root title or PRNG differs','REPLAY_ROOT_MISMATCH');return decoded.value;
    }
    function capture(rootWire){
        try{
            const s=host.State,h=s?.history,index=s?.activeIndex;
            if(!Array.isArray(h)||!h.length||!Number.isSafeInteger(index)||index<0||index>=h.length||h.length>10000)issue('Native source history unavailable','ENGINE_NOT_READY');
            const current=moments.capture();if(!current.ok)return current;if(current.value.wire!==rootWire)issue('Root moment changed before context capture','REPLAY_ROOT_MISMATCH');
            const decoded=moments.decode(rootWire);if(!decoded.ok)return decoded;const r=decoded.value.random,prefix=[],future=[],expired=[];
            let chars=0;const count=v=>{chars+=v.length;if(chars>maxChars)issue('Replay context capture exceeds parser limit');};
            array(h,(v,i)=>{if(i===index)return;const encoded=moments.encode(v,{enabled:r.enabled,seed:r.seed,pull:r.enabled?Object.getOwnPropertyDescriptor(v,'pull')?.value:null});
                if(!encoded.ok)issue('Native context frame '+i+': '+(encoded.details?.reason||encoded.code),encoded.code);count(encoded.value.wire);(i<index?prefix:future).push(encoded.value.wire);});
            array(s.expired,(v)=>{if(typeof v!=='string')issue('Invalid native expired title');count(v);expired.push(v);});
            const value={format:format,environment:environment(),native:{prefixFrames:prefix,futureFrames:future,expired:expired,qc:s.qc,maxStates:host.Config?.history?.maxStates,
                maxExpired:host.Config?.history?.maxExpired===Infinity?null:host.Config?.history?.maxExpired,rootTitle:decoded.value.moment.title,rootRandom:r}};
            validate(value);root(value,rootWire);
            const final=moments.capture();if(!final.ok||final.value.wire!==rootWire||s.history!==h||s.activeIndex!==index)issue('Source changed during synchronous context capture','SOURCE_CHANGED');
            const wire=data.stringify(value);if(wire.length>maxChars)issue('Replay context wire exceeds parser limit');
            return ok({format:format,wire:wire,charCount:wire.length,prefixCount:prefix.length,futureCount:future.length,expiredCount:expired.length,rootSlotIncluded:false,rootBinding:'title-and-PRNG; full result SHA must be bound by the container'});
        }catch(e){return fail(e,'capture-replay-context');}
    }
    function decode(wire,rootWire){
        try{
            if(typeof wire!=='string'||wire.length>maxChars)issue('Replay context parser limit exceeded');
            // Inert native parser: frame wires legitimately contain marker text.
            // Validate the JSON tree, then let only the finite moment codec revive frames.
            const value=data.parse(wire);data.validateNativeTree(value);validate(value);const current=root(value,rootWire),prefix=[],future=[];
            for(const [wires,result] of [[value.native.prefixFrames,prefix],[value.native.futureFrames,future]])for(const frameWire of wires){
                const frame=moments.decode(frameWire);if(!frame.ok)issue(frame.details?.reason||frame.code,frame.code);
                if(frame.value.random.enabled!==current.random.enabled||frame.value.random.seed!==current.random.seed)issue('Replay context contains another PRNG source','REPLAY_ROOT_MISMATCH');result.push(frame.value.moment);
            }
            return ok({format:format,environment:value.environment,prefixFrames:prefix,futureFrames:future,expired:value.native.expired,qc:value.native.qc,maxStates:value.native.maxStates,
                maxExpired:value.native.maxExpired===null?Infinity:value.native.maxExpired,rootTitle:value.native.rootTitle,rootRandom:current.random,rootSlotIncluded:false,rootBinding:'title-and-PRNG; full result SHA must be bound by the container'});
        }catch(e){return fail(e,'decode-replay-context');}
    }
    return Object.freeze({format:format,capture:capture,decode:decode});
}
