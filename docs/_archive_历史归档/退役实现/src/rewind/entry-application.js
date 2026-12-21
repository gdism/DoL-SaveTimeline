// Finite native entry semantics, distinct from a post-render complete-session overlay.
function createNativeEntryApplication(host,snapshotCodec){
    const data=createDataTools(host.JSON),moments=createMomentCodec(host),full=createNativeSessionApplication(host,snapshotCodec),uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,sha=/^[0-9a-f]{64}$/;
    function issue(code,reason){throw Object.assign(Error(reason),{code:code});}
    function fields(v,names){if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==names.length||Object.keys(v).some(k=>!names.includes(k)))issue('REPLAY_WINDOW_INVALID','Unexpected entry window fields');}
    function check(decoded){
        if(host.engineVersion!==dolTarget.engineVersion||host.StartConfig?.version!==dolTarget.gameVersion)issue('ENGINE_UNSUPPORTED','Native entry application not reviewed for this version');
        if(decoded.environment.namespace!==host.Config?.saves?.id||decoded.environment.gameVersion!==host.StartConfig.version||decoded.environment.engineVersion!==host.engineVersion)issue('ENVIRONMENT_MISMATCH','Entry environment differs from current game');
        if(decoded.nativeState.idx!==1||host.State?.qc!==1)issue('SESSION_QC_UNSUPPORTED','Only reviewed numeric QC=1 entry semantics supported');
        if(typeof host.State?.unmarshalForSave!=='function'||typeof host.Engine?.show!=='function'||!host.Engine?.isIdle?.())issue('ENGINE_NOT_READY','Idle native application unavailable');
        if(decoded.random.enabled!==!!host.State.prng?.isEnabled?.())issue('PRNG_MODE_MISMATCH','Entry and current PRNG modes differ');
        if(decoded.nativeState.history.some(m=>!host.Story?.has?.(m.title)))issue('TARGET_PASSAGE_MISSING','Entry window passage missing');
    }
    function prepare(wire){
        try{
            if(typeof wire!=='string'||wire.length>64*1024*1024)issue('REPLAY_WINDOW_INVALID','Entry window parser limit');const value=data.parse(wire);data.validateNativeTree(value);
            fields(value,['format','environment','native','target']);if(value.format!=='ab2-native-entry-window-v1')issue('REPLAY_WINDOW_INVALID','Unknown entry window format');
            fields(value.environment,['namespace','gameVersion','engineVersion']);fields(value.native,['frames','index','expired','qc']);fields(value.target,['nodeId','profileId','branchId','recordSha256','resultSha256','rootNodeId','rootContextSha256']);
            for(const k of ['nodeId','profileId','branchId','rootNodeId'])if(typeof value.target[k]!=='string'||!uuid.test(value.target[k]))issue('REPLAY_WINDOW_INVALID','Full entry reference UUID required');
            for(const k of ['recordSha256','resultSha256','rootContextSha256'])if(typeof value.target[k]!=='string'||!sha.test(value.target[k]))issue('REPLAY_WINDOW_INVALID','Entry reference SHA required');
            const n=value.native;if(!Array.isArray(n.frames)||!n.frames.length||n.frames.length>10000||!Number.isSafeInteger(n.index)||n.index<0||n.index>=n.frames.length||!Array.isArray(n.expired)||n.expired.some(v=>typeof v!=='string'))issue('REPLAY_WINDOW_INVALID','Invalid entry history or expired titles');
            const decoded=[];for(const frame of n.frames){const parsed=moments.decode(frame);if(!parsed.ok)issue(parsed.code,parsed.details?.reason||'Typed entry frame invalid');decoded.push(parsed.value);}
            const current=decoded[n.index];if(decoded.some(v=>v.random.enabled!==current.random.enabled||v.random.seed!==current.random.seed))issue('PRNG_MODE_MISMATCH','Entry history global PRNG source differs');
            const nativeState={history:decoded.map(v=>v.moment),index:n.index,expired:n.expired,idx:n.qc};if(current.random.enabled)nativeState.seed=current.random.seed;
            const result={environment:value.environment,nativeState:nativeState,random:current.random,selectedWire:n.frames[n.index],reference:value.target};check(result);return ok(result);
        }catch(e){return failure(e.code||'REPLAY_WINDOW_INVALID','prepare-native-entry',{reason:e.message});}
    }
    function apply(decoded){
        check(decoded);host.State.unmarshalForSave(decoded.nativeState);host.Engine.show();
        if(!host.Engine.isIdle()||host.State.qc!==1||host.document?.querySelectorAll?.('#passages .error').length)issue('RESTORE_RENDER_FAILED','Native entry redraw failed');
        const current=moments.capture();if(!current.ok||current.value.wire!==decoded.selectedWire)issue('RESTORE_VERIFY_FAILED','Activated native entry differs from verified target');
        // Active variables/current pull intentionally remain the native render result.
    }
    return Object.freeze({kind:'native-entry',prepare:prepare,apply:apply,compensate:(decoded)=>full.apply(decoded,true)});
}
