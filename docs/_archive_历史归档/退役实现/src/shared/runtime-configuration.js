// Current implemented runtime parameters only. No storage, activation or writer authority.
function createRuntimeConfigurationRecord(host){
 const data=createDataTools(host.JSON),bytes=createByteTools(host),copy=v=>data.parsePlain(data.stringify(data.nativeData(v)),65536),hash=v=>bytes.sha256(bytes.bytes(data.stringify(v))),issue=(code,reason)=>{throw Object.assign(Error(reason),{code});},exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k)),integer=(v,a,b)=>Number.isSafeInteger(v)&&v>=a&&v<=b;
 function limits(v){if(!exact(v,['maxEvents','maxBytes'])||!integer(v.maxEvents,1,10000)||!integer(v.maxBytes,1024,16777216))issue('SETTINGS_FORMAT_UNSUPPORTED','Unknown log admission limits');return v;}
 function settings(input,module){const v=copy(input);if(!exact(v,['logging','rewind'])||!['backup','rewind'].includes(module))issue('SETTINGS_FORMAT_UNSUPPORTED','Known module settings required');const l=v.logging;if(!exact(l,['enabled','automatic','intervalMs','sharedLimits','localLimits','usesSharedLimits'])||['enabled','automatic','usesSharedLimits'].some(k=>typeof l[k]!=='boolean')||!integer(l.intervalMs,100,600000)||l.enabled!==(l.localLimits!==null)||l.usesSharedLimits&&!l.enabled)issue('SETTINGS_FORMAT_UNSUPPORTED','Unknown logging settings');limits(l.sharedLimits);if(l.localLimits!==null)limits(l.localLimits);
  if(module==='backup'){if(v.rewind!==null)issue('SETTINGS_FORMAT_UNSUPPORTED','Backup settings cannot contain rewind settings');}
  else{const r=v.rewind;if(!exact(r,['historical','timelinePolicy','verifiedCache','automaticRecording','automaticHistorical'])||typeof r.automaticRecording!=='boolean'||typeof r.automaticHistorical!=='boolean')issue('SETTINGS_FORMAT_UNSUPPORTED','Unknown rewind runtime settings');r.historical=createHistoricalSettingsRecord(host).settings(r.historical);r.timelinePolicy=copyTimelinePolicy(r.timelinePolicy);if(r.verifiedCache!==null){const c=r.verifiedCache;if(!exact(c,['maxEntries','maxEncodedBytes'])||!integer(c.maxEntries,1,10000)||!integer(c.maxEncodedBytes,1,1073741824))issue('SETTINGS_FORMAT_UNSUPPORTED','Unknown verified cache limits');}}
  return v;
 }
 async function check(input){const r=copy(input),keys=['schemaVersion','module','scope','environment','capturedAt','settings','recordSha256'];if(!exact(r,keys)||r.schemaVersion!==1||!['backup','rewind'].includes(r.module)||!exact(r.environment,['namespace','gameVersion','engineVersion'])||Object.values(r.environment).some(v=>typeof v!=='string'||!v||v.length>256)||r.scope!==r.module+'|'+r.environment.namespace||typeof r.capturedAt!=='string'||!Number.isFinite(Date.parse(r.capturedAt))||new Date(r.capturedAt).toISOString()!==r.capturedAt)issue('SETTINGS_FORMAT_UNSUPPORTED','Unknown runtime configuration record');const checked=settings(r.settings,r.module);if(data.stringify(checked)!==data.stringify(r.settings))issue('SETTINGS_FORMAT_UNSUPPORTED','Noncanonical runtime settings');const {recordSha256,...body}=r;if(typeof recordSha256!=='string'||await hash(body)!==recordSha256)issue('HASH_MISMATCH','Runtime settings checksum differs');return r;}
 async function capture(module,input,environment){const env=copy(environment),body={schemaVersion:1,module,scope:module+'|'+env.namespace,environment:env,capturedAt:new Date().toISOString(),settings:settings(input,module)};return check({...body,recordSha256:await hash(body)});}
 return Object.freeze({settings,check,capture});
}
function createRuntimeConfigurationCapture(host,module,getSnapshot,isDisposed){
 const codec=createRuntimeConfigurationRecord(host),data=createDataTools(host.JSON);let active=false;
 const env=()=>({namespace:host.Config?.saves?.id,gameVersion:host.StartConfig?.version,engineVersion:host.engineVersion}),issue=(code,reason)=>{throw Object.assign(Error(reason),{code});};
 function freeze(v){if(v&&typeof v==='object'){Object.values(v).forEach(freeze);Object.freeze(v);}return v;}
 async function capture(options){if(active)return failure('OPERATION_BUSY','runtime-configuration');active=true;try{
  if(isDisposed())issue('MODULE_DISPOSED','Settings owner disposed');if(options?.signal?.aborted)issue('CANCELLED','Settings capture cancelled');const environment=env();if(Object.values(environment).some(v=>typeof v!=='string'||!v))issue('ENGINE_NOT_READY','Known runtime settings environment required');const snapshot=codec.settings(getSnapshot(),module),record=await codec.capture(module,snapshot,environment);
  if(isDisposed())issue('MODULE_DISPOSED','Settings owner disposed');if(options?.signal?.aborted)issue('CANCELLED','Settings capture cancelled');if(data.stringify(env())!==data.stringify(environment))issue('ENVIRONMENT_MISMATCH','Runtime settings environment changed');return ok(freeze({record,coverage:'implemented-runtime-parameters',snapshotAtStart:true,persistentDataWritten:false,settingsApplied:false,fullClone:false,sourceAuthenticated:false}));
 }catch(e){return failure(e.code||'SETTINGS_CAPTURE_FAILED','runtime-configuration',{reason:e.message});}finally{active=false;}}
 return Object.freeze({capture});
}

// Only the logging component is applied here. Complete rewind/cloning publication is separate.
function createRuntimeLoggingApplication(host,module,getCurrent,applySettings,isDisposed){
 const codec=createRuntimeConfigurationRecord(host),raw=createDataTools(host.JSON);let busy=false;
 const env=()=>({namespace:host.Config?.saves?.id,gameVersion:host.StartConfig?.version,engineVersion:host.engineVersion}),same=(a,b)=>raw.stringify(a)===raw.stringify(b),issue=(code,reason)=>{throw Object.assign(Error(reason),{code});};
 async function apply(input,options){if(busy)return failure('OPERATION_BUSY','apply-runtime-logging');busy=true;try{if(isDisposed())issue('MODULE_DISPOSED','Logging settings owner disposed');const environment=env(),before=raw.parsePlain(raw.stringify(raw.nativeData(getCurrent())),65536);if(isDisposed())issue('MODULE_DISPOSED','Logging settings owner disposed');if(options?.signal?.aborted)issue('CANCELLED','Logging settings cancelled');const selected=await codec.check(input);if(isDisposed())issue('MODULE_DISPOSED','Logging settings owner disposed');if(options?.signal?.aborted)issue('CANCELLED','Logging settings cancelled');if(!same(environment,env())||selected.module!==module||!same(selected.environment,environment))issue('ENVIRONMENT_MISMATCH','Compatible own-module logging settings required');if(!same(before,getCurrent()))issue('CONFIGURATION_CHANGED','Logging settings changed while checking selection');const p=host.rewindReadPriority;if(p!=null&&(!p.ok||p.value?.version!==1||typeof p.value.realtimeBusy!=='boolean'))issue('PRIORITY_UNAVAILABLE','Known runtime priority required');if(!host.Engine?.isIdle?.()||p?.value.realtimeBusy)issue('OPERATION_BUSY','Game and realtime recording have priority');const r=applySettings(selected.settings.logging);if(!r.ok)return r;return ok({...r.value,recordSha256:selected.recordSha256,scope:'logging-only',settingsApplied:false,rewindSettingsApplied:false,stateApplied:false,persistentDataWritten:false,fullClone:false});}catch(e){return failure(e.code||'SETTINGS_APPLY_FAILED','apply-runtime-logging',{reason:e.message,loggingApplied:false,settingsApplied:false,stateApplied:false});}finally{busy=false;}}
 return Object.freeze({apply});
}

// Explicit cache component only: persistent history and pending captures are never evicted.
function createRuntimeVerifiedCacheApplication(host,getCurrent,applyLimits,isDisposed){
 const codec=createRuntimeConfigurationRecord(host),data=createDataTools(host.JSON);let busy=false;
 const env=()=>({namespace:host.Config?.saves?.id,gameVersion:host.StartConfig?.version,engineVersion:host.engineVersion}),copy=v=>data.parsePlain(data.stringify(data.nativeData(v)),65536),same=(a,b)=>a===null||b===null?a===b:a.maxEntries===b.maxEntries&&a.maxEncodedBytes===b.maxEncodedBytes,sameEnv=(a,b)=>['namespace','gameVersion','engineVersion'].every(k=>a[k]===b[k]),issue=(code,reason)=>{throw Object.assign(Error(reason),{code});};
 const facts={scope:'verified-cache-only',settingsApplied:false,rewindSettingsApplied:false,loggingApplied:false,stateApplied:false,persistentDataWritten:false,fullClone:false};
 async function apply(input,options){
  if(busy)return failure('OPERATION_BUSY','apply-runtime-verified-cache',{...facts,verifiedCacheApplied:false});busy=true;let attempted=false;
  try{
   if(isDisposed())issue('MODULE_DISPOSED','Cache settings owner disposed');const environment=env(),before=copy(getCurrent());if(options?.signal?.aborted)issue('CANCELLED','Cache settings cancelled');
   const selected=await codec.check(input);
   if(isDisposed())issue('MODULE_DISPOSED','Cache settings owner disposed');if(options?.signal?.aborted)issue('CANCELLED','Cache settings cancelled');
   if(!sameEnv(environment,env())||selected.module!=='rewind'||!sameEnv(selected.environment,environment))issue('ENVIRONMENT_MISMATCH','Compatible rewind settings required');
   if(!same(before,getCurrent()))issue('CONFIGURATION_CHANGED','Cache settings changed while checking selection');
   const p=host.rewindReadPriority;if(p!=null&&(!p.ok||p.value?.version!==1||typeof p.value.realtimeBusy!=='boolean'))issue('PRIORITY_UNAVAILABLE','Known runtime priority required');
   if(!host.Engine?.isIdle?.()||p?.value.realtimeBusy)issue('OPERATION_BUSY','Game and realtime recording have priority');
   attempted=true;const r=applyLimits(selected.settings.rewind.verifiedCache);
   if(!r.ok){if(!same(before,getCurrent()))issue('SETTINGS_APPLY_UNCONFIRMED','Cache limits changed despite application failure');attempted=false;return {...r,details:{...r.details,...facts,verifiedCacheApplied:false}};}
   if(!same(selected.settings.rewind.verifiedCache,getCurrent()))issue('SETTINGS_APPLY_UNCONFIRMED','Effective cache limits differ from selection');
   return ok({...r.value,...facts,verifiedCacheApplied:true,recordSha256:selected.recordSha256});
  }catch(e){return failure(attempted?'SETTINGS_APPLY_UNCONFIRMED':e.code||'SETTINGS_APPLY_FAILED','apply-runtime-verified-cache',{...facts,reason:e.message,verifiedCacheApplied:attempted?null:false,verifiedCacheApplicationAttempted:attempted,cacheEvictionMayHaveOccurred:attempted});}
  finally{busy=false;}
 }
 return Object.freeze({apply});
}

// Policy activation advances the existing generation; old durable nodes remain unchanged.
function createRuntimeTimelinePolicyApplication(host,getCurrent,applyPolicy,isDisposed){
 const codec=createRuntimeConfigurationRecord(host),data=createDataTools(host.JSON);let busy=false;
 const env=()=>({namespace:host.Config?.saves?.id,gameVersion:host.StartConfig?.version,engineVersion:host.engineVersion}),copy=v=>data.parsePlain(data.stringify(data.nativeData(v)),65536),same=(a,b)=>data.stringify(a)===data.stringify(b),sameEnv=(a,b)=>['namespace','gameVersion','engineVersion'].every(k=>a[k]===b[k]),issue=(code,reason)=>{throw Object.assign(Error(reason),{code});};
 const facts={scope:'timeline-policy-only',settingsApplied:false,rewindSettingsApplied:false,loggingApplied:false,verifiedCacheApplied:false,stateApplied:false,persistentDataWritten:false,fullClone:false};
 async function apply(input,options){
  if(busy)return failure('OPERATION_BUSY','apply-runtime-timeline-policy',{...facts,timelinePolicyApplied:false});busy=true;let attempted=false;
  try{
   if(isDisposed())issue('MODULE_DISPOSED','Policy settings owner disposed');const environment=env(),before=copy(getCurrent());if(options?.signal?.aborted)issue('CANCELLED','Policy settings cancelled');
   const selected=await codec.check(input);
   if(isDisposed())issue('MODULE_DISPOSED','Policy settings owner disposed');if(options?.signal?.aborted)issue('CANCELLED','Policy settings cancelled');
   if(!sameEnv(environment,env())||selected.module!=='rewind'||!sameEnv(selected.environment,environment))issue('ENVIRONMENT_MISMATCH','Compatible rewind settings required');
   if(!same(before,getCurrent()))issue('CONFIGURATION_CHANGED','Policy or generation changed while checking selection');
   const p=host.rewindReadPriority;if(p!=null&&(!p.ok||p.value?.version!==1||typeof p.value.realtimeBusy!=='boolean'))issue('PRIORITY_UNAVAILABLE','Known runtime priority required');
   if(!host.Engine?.isIdle?.()||p?.value.realtimeBusy)issue('OPERATION_BUSY','Game and realtime recording have priority');
   attempted=true;const r=applyPolicy(selected.settings.rewind.timelinePolicy),after=copy(getCurrent());
   if(!r.ok){if(!same(before,after))issue('SETTINGS_APPLY_UNCONFIRMED','Policy changed despite application failure');attempted=false;return {...r,details:{...r.details,...facts,timelinePolicyApplied:false}};}
   if(!same(selected.settings.rewind.timelinePolicy,after.policy)||after.generation!==before.generation+1)issue('SETTINGS_APPLY_UNCONFIRMED','Effective policy or generation differs from selection');
   return ok({...r.value,...facts,timelinePolicyApplied:true,recordSha256:selected.recordSha256});
  }catch(e){return failure(attempted?'SETTINGS_APPLY_UNCONFIRMED':e.code||'SETTINGS_APPLY_FAILED','apply-runtime-timeline-policy',{...facts,reason:e.message,timelinePolicyApplied:attempted?null:false,timelinePolicyApplicationAttempted:attempted,policyMayHaveChanged:attempted});}
  finally{busy=false;}
 }
 return Object.freeze({apply});
}

// Parameter-only activation never cancels, releases or starts an automatic background.
function createRuntimeHistoricalApplication(host,getCurrent,applyParameters,isDisposed){
 const codec=createRuntimeConfigurationRecord(host),data=createDataTools(host.JSON);let busy=false;
 const env=()=>({namespace:host.Config?.saves?.id,gameVersion:host.StartConfig?.version,engineVersion:host.engineVersion}),copy=v=>data.parsePlain(data.stringify(data.nativeData(v)),65536),same=(a,b)=>data.stringify(a)===data.stringify(b),sameEnv=(a,b)=>['namespace','gameVersion','engineVersion'].every(k=>a[k]===b[k]),issue=(code,reason)=>{throw Object.assign(Error(reason),{code});};
 const facts={scope:'historical-parameters-only',settingsApplied:false,rewindSettingsApplied:false,timelinePolicyApplied:false,verifiedCacheApplied:false,loggingApplied:false,stateApplied:false,persistentDataWritten:false,automaticStartup:false,backgroundStarted:false,fullClone:false};
 function ready(s){if(s.enabled||s.backgroundPresent)issue('OPERATION_BUSY','Pause and release the owned automatic historical background before parameter application');if(s.ownerDisposed)issue('SOURCE_CHANGED','Settings owner disposed');if(s.activeMutation||s.recoveryPending)issue(s.recoveryPending?'RECOVERY_PENDING':'OPERATION_BUSY','Protected operation is active');}
 async function apply(input,options){
  if(busy)return failure('OPERATION_BUSY','apply-runtime-historical',{...facts,historicalParametersApplied:false});busy=true;let attempted=false;
  try{
   if(isDisposed())issue('MODULE_DISPOSED','Historical settings owner disposed');const environment=env(),before=copy(getCurrent());ready(before);if(options?.signal?.aborted)issue('CANCELLED','Historical settings cancelled');const selected=await codec.check(input);
   if(isDisposed())issue('MODULE_DISPOSED','Historical settings owner disposed');if(options?.signal?.aborted)issue('CANCELLED','Historical settings cancelled');if(!sameEnv(environment,env())||selected.module!=='rewind'||!sameEnv(selected.environment,environment))issue('ENVIRONMENT_MISMATCH','Compatible rewind settings required');
   const current=copy(getCurrent());ready(current);if(!same(before,current))issue('CONFIGURATION_CHANGED','Historical settings or owner changed during selection');
   const p=host.rewindReadPriority;if(p!=null&&(!p.ok||p.value?.version!==1||typeof p.value.realtimeBusy!=='boolean'))issue('PRIORITY_UNAVAILABLE','Known runtime priority required');if(!host.Engine?.isIdle?.()||p?.value.realtimeBusy)issue('OPERATION_BUSY','Game and realtime recording have priority');
   attempted=true;const r=applyParameters(selected.settings.rewind.historical),after=copy(getCurrent());
   if(!r.ok){if(!same(before,after))issue('SETTINGS_APPLY_UNCONFIRMED','Historical parameters changed despite application failure');attempted=false;return {...r,details:{...r.details,...facts,historicalParametersApplied:false}};}
   const expectedGeneration=before.pacingGeneration+(before.settings.historicalDelayMs===selected.settings.rewind.historical.historicalDelayMs?0:1);
   if(!same(after.settings,selected.settings.rewind.historical)||after.pacingGeneration!==expectedGeneration||after.enabled||after.backgroundPresent||after.ownerId!==before.ownerId)issue('SETTINGS_APPLY_UNCONFIRMED','Effective historical parameters or owner differ from selection');
   return ok({...r.value,...facts,historicalParametersApplied:true,recordSha256:selected.recordSha256});
  }catch(e){return failure(attempted?'SETTINGS_APPLY_UNCONFIRMED':e.code||'SETTINGS_APPLY_FAILED','apply-runtime-historical',{...facts,reason:e.message,historicalParametersApplied:attempted?null:false,historicalParametersApplicationAttempted:attempted,parametersMayHaveChanged:attempted});}
  finally{busy=false;}
 }
 return Object.freeze({apply});
}
