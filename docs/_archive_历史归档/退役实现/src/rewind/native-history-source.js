// Read-only native .save history adapter. Never calls native load/save hooks or evaluates revival code.
function createNativeHistorySource(host){
    const raw=createDataTools(host.JSON),typed=createDataTools(host.JSON,createKnownGameMethods(host)),codec=createNativeSaveCodec(host),moments=createMomentCodec(host);
    function prepare(text,budget){
        try{
            if(host.StartConfig?.version!==dolTarget.gameVersion||host.engineVersion!==dolTarget.engineVersion)return failure('ENGINE_UNSUPPORTED','native-history-source',{reason:'Native history adapter requires reviewed game and engine versions'});
            const decoded=codec.decode(text,host.Config?.saves?.id,host.Story?.domId,{requireExpanded:true});if(!decoded.ok)return decoded;
            const native=decoded.value.normalizedNativeEnvelope||decoded.value.nativeEnvelope,state=native.state;
            if(state.loadedVersion!==host.StartConfig.version)return failure('ENVIRONMENT_MISMATCH','native-history-source',{reason:'Native state.loadedVersion is missing or differs; migrations are not executed'});
            const count=(state.history||state.delta).length;if(count>budget.maxFrames)return failure('HISTORY_BUDGET_EXCEEDED','native-history-source',{reason:'Explicit frame budget exceeded; source was not truncated'});
            let frames=state.history;
            if(!frames){if(typeof host.State?.deltaDecode!=='function')return failure('ENGINE_UNSUPPORTED','native-history-source',{reason:'Reviewed native delta decoder unavailable'});frames=host.State.deltaDecode(state.delta);}
            if(!Array.isArray(frames)||frames.length!==count||Object.keys(frames).length!==count||frames.some(f=>!f||typeof f.title!=='string'))throw Error('Native delta expansion changed frame shape/count');
            const enabled=Object.hasOwn(state,'seed'),seed=enabled?state.seed:null,qc=native.idx||'',expired=state.expired||[];
            if(!['string','number','boolean'].includes(typeof qc)||typeof qc==='number'&&!Number.isFinite(qc))throw Error('Unsupported native QC');
            if(enabled&&(!['string','number'].includes(typeof seed)||typeof seed==='number'&&!Number.isFinite(seed)))throw Error('Unsupported native seed');
            return ok({environment:{namespace:native.id,gameVersion:state.loadedVersion,engineVersion:host.engineVersion},frames:frames,index:state.index,expired:expired,expiredTitleCount:expired.length,qc:qc,
                activePassage:frames[state.index].title,random:{enabled:enabled,seed:seed,pull:enabled?frames[state.index].pull:null},
                nativeSource:{format:'dol-native-save-v1',versionEvidence:'state.loadedVersion',sourceEngineVersion:null,slot:null}});
        }catch(e){return failure(e.code||'SAVE_FORMAT_INVALID','native-history-source',{reason:e.message,path:e.path||null});}
    }
    function frame(value,random){
        try{
            raw.validateNativeTree(value);const moment=typed.fromNativeData(value),r=moments.encode(moment,{enabled:random.enabled,seed:random.seed,pull:random.enabled?moment.pull:null});return r;
        }catch(e){return failure(e.code||'MOMENT_FORMAT_INVALID','native-history-frame',{reason:e.message,path:e.path||null});}
    }
    return Object.freeze({prepare:prepare,frame:frame});
}
