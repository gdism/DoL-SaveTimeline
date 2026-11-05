// Complete internal protection state, distinct from a native .save and from one moment.
function createSessionSnapshotCodec(host,limits){
    const raw=createDataTools(host.JSON),typed=createDataTools(host.JSON,createKnownGameMethods(host)),moments=createMomentCodec(host),maxChars=limits?.maxChars??64*1024*1024;
    if(!Number.isSafeInteger(maxChars)||maxChars<64||maxChars>64*1024*1024)throw Error('Invalid complete-session parser limit');
    const format='ab2-native-session-v1';
    function problem(reason){const error=new Error(reason);error.code='SESSION_FORMAT_INVALID';throw error;}
    function fail(error,phase){return failure(error.code||'SESSION_FORMAT_INVALID',phase,{reason:error.message,path:error.path||null});}
    function environment(){return {namespace:host.Config?.saves?.id,gameVersion:host.StartConfig?.version||null,engineVersion:host.engineVersion||null};}
    function validate(value){
        if(!value||value.format!==format||Object.keys(value).length!==4)problem('Unsupported complete session format');
        const env=value.environment,native=value.native,active=value.active;
        if(!env||Object.keys(env).length!==3||typeof env.namespace!=='string'||!env.namespace||![null,'string'].includes(env.gameVersion===null?null:typeof env.gameVersion)||![null,'string'].includes(env.engineVersion===null?null:typeof env.engineVersion))problem('Invalid session environment');
        if(!native||Object.keys(native).length!==4||!Array.isArray(native.frames)||!native.frames.length||native.frames.length>10000||!Number.isSafeInteger(native.index)||native.index<0||native.index>=native.frames.length||!Array.isArray(native.expired)||native.expired.some(title=>typeof title!=='string')||!['string','number','boolean'].includes(typeof native.qc)||typeof native.qc==='number'&&!Number.isFinite(native.qc))problem('Invalid complete native history');
        if(!active||Object.keys(active).length!==3||typeof active.passage!=='string'||typeof active.variablesWire!=='string'||!active.random||Object.keys(active.random).length!==3||typeof active.random.enabled!=='boolean')problem('Invalid active session overlay');
        const random=active.random;
        if(random.enabled?(!['string','number'].includes(typeof random.seed)||typeof random.seed==='number'&&!Number.isFinite(random.seed)||!Number.isSafeInteger(random.pull)||random.pull<0):random.seed!==null||random.pull!==null)problem('Invalid active random state');
    }
    function capture(){
        try{
            const state=host.State,history=state?.history,env=environment();
            if(!Array.isArray(history)||!history.length)return failure('ENGINE_NOT_READY','capture-session');
            if(history.length>10000||!Number.isSafeInteger(state.activeIndex)||state.activeIndex<0||state.activeIndex>=history.length||Object.keys(history).length!==history.length||Object.keys(history).some((key,i)=>key!==String(i)))problem('Unsupported native history shape or size');
            if(!state.variables||typeof state.variables!=='object'||Array.isArray(state.variables))problem('Unsupported active variables');
            const enabled=state.prng?.isEnabled?.();if(typeof enabled!=='boolean')return failure('ENGINE_UNSUPPORTED','capture-session');
            const seed=enabled?state.prng.seed:null,frames=[];let totalChars=0;
            for(let i=0;i<history.length;i++){
                const descriptor=Object.getOwnPropertyDescriptor(history,String(i));if(!descriptor||descriptor.get||descriptor.set)problem('Native history contains an accessor');
                const frame=descriptor.value,encoded=moments.encode(frame,{enabled:enabled,seed:seed,pull:enabled?Object.getOwnPropertyDescriptor(frame,'pull')?.value:null});
                if(!encoded.ok)return failure(encoded.code,'capture-session',{frameIndex:i,...encoded.details});totalChars+=encoded.value.charCount;
                if(totalChars>maxChars)problem('Complete session parser limit exceeded during history capture');frames.push(encoded.value.wire);
            }
            const variablesWire=typed.stringify(typed.nativeData({variables:state.variables}));if(totalChars+variablesWire.length>maxChars)problem('Complete session parser limit exceeded with active overlay');
            const value={format:format,environment:env,native:{frames:frames,index:state.activeIndex,expired:Array.from(state.expired||[]),qc:state.qc},
                active:{passage:state.passage,variablesWire:variablesWire,random:{enabled:enabled,seed:seed,pull:enabled?state.prng.pull:null}}};
            validate(value);const wire=raw.stringify(value);if(wire.length>maxChars)problem('Complete session parser size limit exceeded');
            return ok({format:format,wire:wire,charCount:wire.length,historyCount:frames.length,activeIndex:value.native.index});
        }catch(error){return fail(error,'capture-session');}
    }
    function decode(wire){
        try{
            if(typeof wire!=='string'||wire.length>maxChars)problem('Complete session parser size limit exceeded');
            const value=raw.parse(wire);validate(value);
            if(raw.stringify(value.environment)!==raw.stringify(environment()))return failure('ENVIRONMENT_MISMATCH','decode-session');
            const history=[];
            for(let i=0;i<value.native.frames.length;i++){
                const frame=moments.decode(value.native.frames[i]);if(!frame.ok)return failure(frame.code,'decode-session',{frameIndex:i,...frame.details});
                if(frame.value.random.enabled!==value.active.random.enabled||frame.value.random.seed!==value.active.random.seed)problem('History/active random source mismatch');
                history.push(frame.value.moment);
            }
            if(value.active.random.enabled&&value.active.random.pull<history[value.native.index].pull)problem('Active random state precedes its native moment');
            const activeRaw=raw.parse(value.active.variablesWire);raw.validateNativeTree(activeRaw);const activeValue=typed.fromNativeData(activeRaw);
            if(!activeValue||Object.keys(activeValue).length!==1||!activeValue.variables||typeof activeValue.variables!=='object'||Array.isArray(activeValue.variables)||history[value.native.index].title!==value.active.passage)problem('Active overlay mismatch');
            const nativeState={history:history,index:value.native.index,expired:value.native.expired,idx:value.native.qc};if(value.active.random.enabled)nativeState.seed=value.active.random.seed;
            return ok({format:format,environment:value.environment,nativeState:nativeState,active:{passage:value.active.passage,variables:activeValue.variables,random:value.active.random},historyCount:history.length});
        }catch(error){return fail(error,'decode-session');}
    }
    // Entry extraction only: deliberately does not validate/revive the active overlay
    // or certify a complete restore. Each frame still requires the finite moment codec.
    function inspectHistory(wire){
        try{
            if(typeof wire!=='string'||wire.length>maxChars)problem('Complete session parser size limit exceeded');
            const value=raw.parse(wire);validate(value);
            if(raw.stringify(value.environment)!==raw.stringify(environment()))return failure('ENVIRONMENT_MISMATCH','inspect-session-history');
            if(value.native.frames.some(frame=>typeof frame!=='string'))problem('Native frame wires must be independent strings');
            return ok({environment:value.environment,frames:value.native.frames,index:value.native.index,expiredTitleCount:value.native.expired.length,expired:[...value.native.expired],qc:value.native.qc,
                activePassage:value.active.passage,random:value.active.random,activeOverlayImported:false,wholeSessionValidated:false});
        }catch(error){return fail(error,'inspect-session-history');}
    }
    return Object.freeze({capture:capture,decode:decode,inspectHistory:inspectHistory,format:format});
}
