// Convert an owned native .save into the existing complete protection/application format.
// Reviewed current-version state only; never calls Save.deserialize, revival eval or onLoad hooks.
function createNativeSaveSession(host){
    const raw=createDataTools(host.JSON),typed=createDataTools(host.JSON,createKnownGameMethods(host)),native=createNativeSaveCodec(host),moments=createMomentCodec(host),sessions=createSessionSnapshotCodec(host),bytes=createByteTools(host),limit=64*1024*1024;
    const error=(code,reason)=>{throw Object.assign(Error(reason),{code});},env=()=>({namespace:host.Config?.saves?.id,gameVersion:host.StartConfig?.version||null,engineVersion:host.engineVersion||null});
    async function convert(input,options){try{
        const environment=env(),check=()=>{if(options?.signal?.aborted)error('CANCELLED','Native restore conversion cancelled');options?.check?.();if(raw.stringify(env())!==raw.stringify(environment))error('ENVIRONMENT_MISMATCH','Native restore environment changed');if(typeof host.Engine?.isIdle==='function'&&!host.Engine.isIdle())error('OPERATION_BUSY','Game has priority');const p=host.rewindReadPriority;if(p!==null&&p!==undefined){if(!p.ok||p.value?.version!==1||typeof p.value.realtimeBusy!=='boolean')error('PRIORITY_UNAVAILABLE','Known readonly priority protocol required');if(p.value.realtimeBusy)error('OPERATION_BUSY','Realtime recording has priority');}};
        check();if(environment.gameVersion!==dolTarget.gameVersion||environment.engineVersion!==dolTarget.engineVersion)error('ENGINE_UNSUPPORTED','Native restore conversion requires reviewed versions');
        if(typeof input!=='string')error('SAVE_FORMAT_INVALID','Native save text required');const decoded=native.decode(input,environment.namespace,host.Story?.domId,{requireExpanded:true});if(!decoded.ok)return decoded;check();
        const envelope=decoded.value.normalizedNativeEnvelope||decoded.value.nativeEnvelope,state=envelope.state;if(state.loadedVersion!==environment.gameVersion)error('ENVIRONMENT_MISMATCH','Native state.loadedVersion differs or is absent; migrations are not executed');
        let history=state.history,typedHistory=false;if(!history){if(typeof host.State?.deltaDecode!=='function')error('ENGINE_UNSUPPORTED','Reviewed native delta decoder unavailable');history=host.State.deltaDecode(typed.fromNativeData(state.delta));typedHistory=true;}
        if(!Array.isArray(history)||history.length!==(state.history||state.delta).length||Object.keys(history).length!==history.length)error('SAVE_FORMAT_INVALID','Native history expansion differs');
        const enabled=Object.hasOwn(state,'seed'),seed=enabled?state.seed:null,frames=[];let total=0,active;
        if(typeof host.setTimeout!=='function')error('ENGINE_UNSUPPORTED','Task yielding unavailable');
        for(let i=0;i<history.length;i++){
            check();const moment=typedHistory?history[i]:typed.fromNativeData(history[i]),random={enabled,seed,pull:enabled?moment?.pull:null},encoded=moments.encode(moment,random);if(!encoded.ok)return failure(encoded.code,'convert-native-save-session',{frameIndex:i,...encoded.details,stateApplied:false});
            total+=encoded.value.charCount;if(total>limit)error('SESSION_FORMAT_INVALID','Complete native session parser limit exceeded');frames.push(encoded.value.wire);
            if(i===state.index)active={passage:moment.title,variablesWire:typed.stringify(typed.nativeData({variables:moment.variables})),random};
            await new Promise(r=>host.setTimeout(r,0));
        }
        check();if(!active||total+active.variablesWire.length>limit)error('SESSION_FORMAT_INVALID','Native active session exceeds parser limit');
        const value={format:sessions.format,environment,native:{frames,index:state.index,expired:state.expired||[],qc:envelope.idx||''},active},wire=raw.stringify(value);if(wire.length>limit)error('SESSION_FORMAT_INVALID','Complete native session parser limit exceeded');
        const verified=sessions.decode(wire);if(!verified.ok)return verified;check();const nativeSha256=await bytes.sha256(bytes.bytes(input));check();
        return ok({wire,nativeSha256,historyCount:history.length,activeIndex:state.index,completeNativeHistory:true,dolCompressionExpanded:!!decoded.value.dolCompressed,nativeLoadHooksExecuted:false,migrationsExecuted:false,stateApplied:false,persistentDataWritten:false,fullGameClone:false});
    }catch(e){return failure(typeof e.code==='string'?e.code:'SAVE_FORMAT_INVALID','convert-native-save-session',{reason:e.message,stateApplied:false,persistentDataWritten:false,fullGameClone:false});}}
    return Object.freeze({convert});
}
