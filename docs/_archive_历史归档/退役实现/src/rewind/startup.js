// Event-driven default recording. This owns only readiness and its own source controller.
function createTimelineStartup(host,getRecorder,notify){
    const emit=(kind,details)=>{try{notify?.(kind,details);}catch(_){}};
    let phase='inactive',enabled=false,disposed=false,start=null,controller=null,problem=null,jqBound=false,domBound=false,reason=null;
    const namespace='.ab2AutomaticTimeline',domEvents=['DOMContentLoaded','readystatechange'];
    function detach(){if(jqBound){host.jQuery(host.document).off(namespace);jqBound=false;}if(domBound){for(const e of domEvents)host.document.removeEventListener(e,ready);domBound=false;}}
    function fail(result){emit('startup-failed',{code:result.code,phase:result.phase});phase='failed';problem={code:result.code,phase:result.phase,details:result.details||{}};detach();}
    function bind(){
        if(!jqBound&&host.document&&typeof host.jQuery==='function'){
            const target=host.jQuery(host.document);for(const type of ['storyready','passageinit','historyupdate','passageend'])target.on(':'+type+namespace,()=>attempt(type));jqBound=true;
        }
        if(!domBound&&host.document?.addEventListener&&host.document?.removeEventListener){for(const e of domEvents)host.document.addEventListener(e,ready);domBound=true;}
    }
    function ready(){attempt('document-ready');}
    function attempt(trigger){
        if(disposed||!enabled||phase!=='waiting-engine')return;
        try{
            bind();if(typeof host.Engine?.isIdle!=='function'||!host.State||!host.Config?.saves?.id||!host.StartConfig?.version||!host.engineVersion||!jqBound)return;
            reason=trigger;phase='starting';const recorder=getRecorder();
            let result;
            if(['historyupdate','passageend'].includes(trigger)&&Array.isArray(host.State.history)&&host.State.history.length)result=recorder.startSourceControllerAtNativeBoundary();
            else if(host.Engine.isIdle()&&Array.isArray(host.State.history)&&host.State.history.length)result=recorder.startSourceController();
            else result=recorder.armSourceController();
            if(!result.ok){fail(result);return;}
            start=result.value.start||null;controller=result.value.controller||null;phase=controller?'controlling':'armed';detach();emit('startup',{phase:phase,trigger:trigger});
        }catch(e){fail(failure(e.code||'AUTOMATIC_START_FAILED','automatic-timeline-start',{reason:e.message}));}
    }
    function inspect(){
        if(disposed)return failure('MODULE_DISPOSED','automatic-timeline-start');
        let nativeStart=null,sourceController=null,currentRecording=null,queues=null;
        if(start){const r=getRecorder().inspectNativeStart(start);if(r.ok){nativeStart=r.value;controller=r.value.controller||controller;if(r.value.phase==='failed'){phase='failed';problem=r.value.problem;}else if(r.value.phase==='cancelled')phase='cancelled';}}
        if(controller){const r=getRecorder().inspectSourceController(controller);if(r.ok){sourceController=r.value;if(!['cancelled','failed'].includes(phase))phase=r.value.phase==='failed'?'failed':r.value.phase==='cancelled'?'cancelled':'controlling';if(r.value.problem)problem=r.value.problem;const c=getRecorder().inspect(r.value.recording);if(c.ok)currentRecording=c.value;const q=getRecorder().inspectControllerQueues(controller);if(q.ok)queues=q.value;}}
        return ok({enabled:enabled,phase:phase,reason:reason,start:start,controller:controller,problem:problem?{code:problem.code,phase:problem.phase,details:Object.assign({},problem.details)}:null,nativeStart:nativeStart,sourceController:sourceController,currentRecording:currentRecording,queues:queues,automaticRetry:false,polling:false,defaultStartup:true});
    }
    function retryQueue(recording){if(disposed)return failure('MODULE_DISPOSED','automatic-timeline-start');inspect();return controller?getRecorder().retryControllerQueue(controller,recording):failure('OPERATION_INVALID','automatic-timeline-start',{reason:'No owned automatic queue exists'});}
    function enable(){if(disposed)return failure('MODULE_DISPOSED','automatic-timeline-start');if(enabled||phase==='cancelled')return inspect();enabled=true;phase='waiting-engine';attempt('enable');return inspect();}
    function cancel(){if(disposed)return failure('MODULE_DISPOSED','automatic-timeline-start');detach();if(start)getRecorder().cancelNativeStart(start);else if(controller)getRecorder().cancelSourceController(controller);enabled=false;phase='cancelled';return ok({cancelRequested:true,storedDataDeleted:false,automaticRetry:false});}
    return Object.freeze({enable:enable,inspect:inspect,cancel:cancel,retryQueue:retryQueue,dispose:function(){if(disposed)return;cancel();disposed=true;}});
}
