// A complete active overlay accompanies, but never changes, the ordinary native current .save.
function createArchiveCurrentSession(host){
 const raw=createDataTools(host.JSON),bytes=createByteTools(host),sessions=createSessionSnapshotCodec(host),native=createNativeSaveSession(host),sha=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
 const issue=(code,reason)=>{throw Object.assign(Error(reason),{code});};
 function copy(input){const v=raw.nativeData(input);if(!v||Object.keys(v).length!==3||!['wire','nativeSha256','capturedAt'].every(k=>Object.hasOwn(v,k))||typeof v.wire!=='string'||!v.wire.length||v.wire.length>64*1024*1024||!sha(v.nativeSha256)||typeof v.capturedAt!=='string'||!Number.isFinite(Date.parse(v.capturedAt))||new Date(v.capturedAt).toISOString()!==v.capturedAt)issue('CURRENT_SESSION_INVALID','Exact bounded complete current session selection required');return v;}
 async function verify(input,text,options){const v=copy(input),check=()=>{if(options?.signal?.aborted)issue('CANCELLED','Current session validation cancelled');options?.check?.();};check();
  if(await bytes.sha256(bytes.bytes(text))!==v.nativeSha256)issue('HASH_MISMATCH','Current native body binding differs');check();const decoded=sessions.decode(v.wire);if(!decoded.ok)issue(decoded.code,decoded.details?.reason||decoded.code);
  const converted=await native.convert(text,options);if(!converted.ok)issue(converted.code,converted.details?.reason||converted.code);check();const complete=raw.parse(v.wire),normal=raw.parse(converted.value.wire);
  // The normal codec intentionally serializes audited ClothesItem instances as plain native objects.
  // Compare every history value in that exact native representation; transport the original typed
  // complete session unchanged, including its independent active overlay and prototypes.
  const known=createKnownGameMethods(host),projection=createDataTools(host.JSON,{encode:known.encode,decode:known.decode,encodePrototype:known.encodePrototype,plainGameObjects:true}),normalDecoded=sessions.decode(converted.value.wire);
  if(!normalDecoded.ok)issue(normalDecoded.code,normalDecoded.details?.reason||normalDecoded.code);const a=decoded.value,b=normalDecoded.value;
  if(raw.stringify(complete.environment)!==raw.stringify(normal.environment)||['index','expired','qc'].some(k=>raw.stringify(complete.native[k])!==raw.stringify(normal.native[k]))||a.active.random.enabled!==b.active.random.enabled||a.active.random.seed!==b.active.random.seed||a.nativeState.history.length!==b.nativeState.history.length)issue('CURRENT_SESSION_INVALID','Complete current native context differs from its ordinary save');
  for(let i=0;i<a.nativeState.history.length;i++){check();if(projection.signature(a.nativeState.history[i])!==projection.signature(b.nativeState.history[i]))issue('CURRENT_SESSION_INVALID','Complete current native history projection differs at frame '+i);}
  const sessionSha256=await bytes.sha256(bytes.bytes(v.wire));check();return {...v,sessionSha256,activeOverlayIncluded:true,nativeHistoryBindingVerified:true,nativeHistoryBinding:'native-wire-projection'};
 }
 return Object.freeze({copy,verify});
}
