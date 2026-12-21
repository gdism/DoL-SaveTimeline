// Ordinary .save application. Preview preserves wire data and never invokes native load hooks.
function createNativeFileApplication(host, snapshotCodec) {
    const validator = createNativeSaveValidator(host), raw = createDataTools(host.JSON);
    const compensation = createNativeSessionApplication(host, snapshotCodec);
    const issue = (code, reason) => { throw Object.assign(new Error(reason), {code}); };
    // Inspect inert JSON only. A native deserialize may execute SugarCube expressions.
    function containsExecutable(value,path='$') {
        if (typeof value==='string') return value.startsWith('@@revive@@');
        if (!value || typeof value!=='object') return false;
        if (Array.isArray(value) && value[0]==='(revive:eval)') {
            const expression=value[1];
            if (value.length!==2||typeof expression!=='string') return true;
            if (['undefined','-0','NaN','Infinity','-Infinity'].includes(expression)) return false;
            if (expression.startsWith('/')) {
                // Only allow an entire RegExp literal, never a trailing JS expression.
                try {
                    const end=expression.lastIndexOf('/');
                    const re=new RegExp(expression.slice(1,end),expression.slice(end+1));
                    return RegExp.prototype.toString.call(re)!==expression;
                } catch (_) { return true; }
            }
            return !createKnownGameMethods(host,true).decode(expression,path);
        }
        return Object.keys(value).some(key=>containsExecutable(value[key],path+'.'+key));
    }
    function prepare(text) {
        try {
            if (host.engineVersion !== dolTarget.engineVersion || host.StartConfig?.version !== dolTarget.gameVersion)
                issue('ENGINE_UNSUPPORTED','Native file loading requires the reviewed game and engine');
            const checked = validator.verify(text);
            if (!checked.ok) return checked;
            const envelope = checked.value.normalizedNativeEnvelope || checked.value.nativeEnvelope;
            const state = envelope.state;
            if (state.loadedVersion !== host.StartConfig.version)
                issue('ENVIRONMENT_MISMATCH','Native file version is missing or differs');
            if (state.history) raw.validateNativeTree(state.history);
            const title = state.history ? state.history[state.index]?.title : checked.value.activeTitle;
            if (typeof title !== 'string')
                issue('SAVE_FORMAT_INVALID','Native active frame is invalid');
            if (typeof host.Story?.has !== 'function' || !host.Story.has(title))
                issue('TARGET_PASSAGE_MISSING','Native active passage is unavailable');
            if (envelope.idx !== 1) issue('SESSION_QC_UNSUPPORTED','Native file QC requires the reviewed path');
            const loader = host.Save?.deserialize, onLoad = host.Save?.onLoad;
            if (typeof loader !== 'function' || typeof onLoad?.add !== 'function' ||
                    typeof onLoad?.delete !== 'function' || !(onLoad.handlers instanceof Set))
                issue('ENGINE_UNSUPPORTED','Reviewed native deserialize and onLoad registry required');
            const loadRestricted=containsExecutable(envelope)||
                (envelope!==checked.value.nativeEnvelope&&containsExecutable(checked.value.nativeEnvelope));
            return ok({text,loader,onLoad,loadRestricted,historyCount:checked.value.summary.historyCount,
                environment:{namespace:host.Config.saves.id,gameVersion:host.StartConfig.version,engineVersion:host.engineVersion},
                active:{random:{enabled:Object.hasOwn(state,'seed')}}});
        } catch (error) { return failure(typeof error.code==='string'?error.code:'SAVE_FORMAT_INVALID','prepare-native-file',{reason:error.message}); }
    }
    function apply(decoded) {
        if(decoded.loadRestricted)issue('NATIVE_LOAD_RESTRICTED','Unverified revival expressions retained for backup only');
        const registry = decoded.onLoad, handlers = registry.handlers;
        if (host.Save?.deserialize !== decoded.loader || host.Save?.onLoad !== registry)
            issue('SOURCE_CHANGED','Native loader changed after preparation');
        let observed = null, expected, original, markerOwner = null, markerInstalled = false, moves = 0;
        const sentinel = Object.freeze({});
        function observe(save) {
            if (Array.from(handlers).at(-1) !== observe) {
                if (++moves > 100) issue('NATIVE_LOAD_UNVERIFIED','Load observer could not reach a stable end');
                registry.delete(observe); registry.add(observe);
                return;
            }
            if (observed) issue('NATIVE_LOAD_UNVERIFIED','Native load observer ran twice');
            const descriptor = Object.getOwnPropertyDescriptor(save,'metadata');
            if (descriptor && !Object.hasOwn(descriptor,'value'))
                issue('NATIVE_LOAD_UNVERIFIED','Native metadata accessor cannot be observed safely');
            expected = descriptor?.value;
            if (expected === null) {
                original = descriptor;
                Object.defineProperty(save,'metadata',{...descriptor,value:sentinel});
                markerOwner = save; markerInstalled = true; expected = sentinel;
            }
            observed = save;
        }
        let result, problem, cleanupProblem;
        try {
            registry.add(observe);
            if (!handlers.has(observe)) issue('NATIVE_LOAD_UNVERIFIED','Native load observer was not installed');
            result = decoded.loader.call(host.Save, decoded.text);
            if (!observed || !handlers.has(observe) || !Object.is(result,expected) || result === null)
                issue('NATIVE_LOAD_UNVERIFIED','Native loader did not confirm a completed load');
            if(host.Config?.saves?.id!==decoded.environment.namespace || host.StartConfig?.version!==decoded.environment.gameVersion ||
                    host.engineVersion!==decoded.environment.engineVersion || observed.id!==decoded.environment.namespace || host.State.qc!==1)
                issue('ENVIRONMENT_MISMATCH','Native load changed the reviewed environment or QC');
            const state = observed.state, frame = state?.history?.[state.index];
            if (!frame || host.State.passage !== frame.title || host.State.activeIndex !== state.index ||
                    host.State.history.length !== state.history.length || !host.Engine.isIdle() ||
                    host.document?.querySelectorAll?.('#passages .error').length)
                issue('RESTORE_RENDER_FAILED','Native loaded state or rendering differs from the completed load');
        } catch (error) { problem = error; }
        finally {
            try {
                registry.delete(observe);
                if (handlers.has(observe)) issue('NATIVE_LOAD_UNVERIFIED','Native load observer cleanup failed');
            } catch (error) { cleanupProblem = error; }
            try {
                if (markerInstalled) {
                    const current = Object.getOwnPropertyDescriptor(markerOwner,'metadata');
                    if (current && Object.hasOwn(current,'value') && current.value === sentinel &&
                            current.writable===original.writable && current.enumerable===original.enumerable && current.configurable===original.configurable)
                        Object.defineProperty(markerOwner,'metadata',original);
                    else if (Object.is(result,sentinel))
                        issue('NATIVE_LOAD_UNVERIFIED','Native metadata marker cleanup could not be confirmed');
                }
            } catch (error) { cleanupProblem = cleanupProblem || error; }
        }
        if (cleanupProblem) issue('NATIVE_LOAD_UNVERIFIED',cleanupProblem.message);
        if (problem) throw problem;
        return {nativeLoadCompleted:true,nativeLoadHooksExecuted:true};
    }
    return Object.freeze({kind:'native-save',prepare,apply,
        compensate:decoded=>compensation.apply(decoded,true)});
}
