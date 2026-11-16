// Detached chain verification only. No database opener, writer grant, import or state application.
function createPortableTimelineVerifier(host,externalCheck){
 let disposed=false,services=null;
 function realtimeBusy(){externalCheck?.();const p=host.rewindReadPriority;if(p==null)return false;if(!p.ok||p.value?.version!==1||typeof p.value.realtimeBusy!=='boolean')throw Object.assign(Error('Known readonly rewind priority protocol required'),{code:'PRIORITY_UNAVAILABLE'});return p.value.realtimeBusy;}
 function get(){if(services)return services;const frozen=createFrozenTimelineService(host,()=>disposed,realtimeBusy),compression=createTimelineCompression(host,()=>disposed,realtimeBusy),binding=createNormalChainBinding(host,()=>disposed,realtimeBusy),attachment=createTimelineAttachment(host,()=>disposed,realtimeBusy,{open:(...a)=>frozen.open(...a),audit:(...a)=>frozen.audit(...a),release:r=>frozen.release(r),decode:(...a)=>compression.decode(...a),verifyBinding:(...a)=>binding.verify(...a)});return services={frozen,compression,binding,attachment};}
 async function verify(wire,normal,budgets,options){if(disposed)return failure('MODULE_DISPOSED','verify-portable-timeline');const r=await get().attachment.verify(wire,normal,budgets,options);if(r.ok)Object.assign(r.value,{fullGameClone:false,writerCapabilitiesImported:false});return r;}
 return Object.freeze({verify,copyBudgets:b=>get().attachment.copyBudgets(b),dispose:()=>{disposed=true;if(services){services.attachment.dispose();services.binding.dispose();services.compression.dispose();services.frozen.dispose();}}});
}
