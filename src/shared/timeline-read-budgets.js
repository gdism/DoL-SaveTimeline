// Pure unchanged finite limits; no defaults, storage or writer creation.
function copyTimelineSnapshotBudget(value){
 const d=Object.getOwnPropertyDescriptors(value||{}),keys=['maxRecords','maxTableEncodedBytes','maxMs'];if(Reflect.ownKeys(d).length!==3||keys.some(k=>!d[k]||d[k].get||d[k].set||!Number.isSafeInteger(d[k].value)))throw Object.assign(Error('Explicit snapshot record/byte/time limits required'),{code:'REQUEST_INVALID'});const b=Object.fromEntries(keys.map(k=>[k,d[k].value]));if(b.maxRecords<1||b.maxRecords>1000000||b.maxTableEncodedBytes<1||b.maxTableEncodedBytes>1073741824||b.maxMs<1||b.maxMs>600000)throw Object.assign(Error('Snapshot budget outside finite range'),{code:'REQUEST_INVALID'});return b;
}

function copyTimelineRecordingFrontierBudget(input){
    const reject=reason=>{throw Object.assign(Error(reason),{code:'REQUEST_INVALID'});},d=Object.getOwnPropertyDescriptors(input||{}),keys=['maxQueues','maxPendingNodes','maxMs'];
    if(Reflect.ownKeys(d).length!==3||keys.some(k=>!d[k]||d[k].get||d[k].set||!Number.isSafeInteger(d[k].value)))reject('Explicit frontier queue/node/time limits required');
    const b=Object.fromEntries(keys.map(k=>[k,d[k].value]));if(b.maxQueues<1||b.maxQueues>100000||b.maxPendingNodes<1||b.maxPendingNodes>1000000||b.maxMs<1||b.maxMs>600000)reject('Frontier budget outside finite range');return b;
}

// Confirmed limits for a normal save's chain attachment only; live-library callers stay explicit.
function attachmentSnapshotDefaults(){return Object.freeze({maxRecords:100000,maxTableEncodedBytes:268435456,maxMs:120000});}
function copyAttachmentSnapshotBudget(input){
 const defaults=attachmentSnapshotDefaults(),invalid=()=>{throw Object.assign(Error('Known finite attachment snapshot budget required'),{code:'REQUEST_INVALID'});};
 if(input!==undefined&&(!input||typeof input!=='object'||Array.isArray(input)))invalid();
 const d=Object.getOwnPropertyDescriptors(input||{});if(Reflect.ownKeys(d).some(k=>!Object.hasOwn(defaults,k)||d[k].get||d[k].set))invalid();
 return copyTimelineSnapshotBudget(Object.fromEntries(Object.keys(defaults).map(k=>[k,Object.hasOwn(d,k)?d[k].value:defaults[k]])));
}

// Confirmed attachment cutoff limits; live-library callers remain explicit.
function attachmentFrontierDefaults(){return Object.freeze({maxQueues:1000,maxPendingNodes:10000,maxMs:120000});}
function copyAttachmentFrontierBudget(input){
 if(input!==undefined&&(!input||typeof input!=='object'||Array.isArray(input)))throw Object.assign(Error('Finite attachment frontier budget required'),{code:'REQUEST_INVALID'});
 const d=Object.getOwnPropertyDescriptors(input||{});
 if(Reflect.ownKeys(d).some(k=>!['maxQueues','maxPendingNodes','maxMs'].includes(k)||d[k].get||d[k].set))throw Object.assign(Error('Known attachment frontier fields required'),{code:'REQUEST_INVALID'});
 return copyTimelineRecordingFrontierBudget({...attachmentFrontierDefaults(),...Object.fromEntries(Object.keys(d).map(k=>[k,d[k].value]))});
}

function attachmentAuditDefaults(){return Object.freeze({maxReads:200000,maxPayloadBytes:268435456,maxMs:120000});}
function copyAttachmentAuditBudget(input){
 const defaults=attachmentAuditDefaults();
 if(input!==undefined&&(!input||typeof input!=='object'||Array.isArray(input)))throw Object.assign(Error('Finite attachment audit budget required'),{code:'REQUEST_INVALID'});
 const d=Object.getOwnPropertyDescriptors(input||{});if(Reflect.ownKeys(d).some(k=>!Object.hasOwn(defaults,k)||d[k].get||d[k].set))throw Object.assign(Error('Known attachment audit fields required'),{code:'REQUEST_INVALID'});
 return copyReconstructionBudget(Object.fromEntries(Object.keys(defaults).map(k=>[k,Object.hasOwn(d,k)?d[k].value:defaults[k]])));
}

function copyAttachmentFiniteBudget(input,defaults,limits){
 const bad=()=>{throw Object.assign(Error('Known finite attachment budget required'),{code:'REQUEST_INVALID'});};
 if(input!==undefined&&(!input||typeof input!=='object'||Array.isArray(input)))bad();
 const d=Object.getOwnPropertyDescriptors(input||{});if(Reflect.ownKeys(d).some(k=>!Object.hasOwn(limits,k)||d[k].get||d[k].set))bad();
 const b=Object.fromEntries(Object.keys(limits).map(k=>[k,Object.hasOwn(d,k)?d[k].value:defaults[k]]));
 if(Object.entries(limits).some(([k,max])=>!Number.isSafeInteger(b[k])||b[k]<1||b[k]>max))bad();return b;
}
function attachmentCompressionDefaults(){return Object.freeze({maxExpandedBytes:268435456,maxCompressedBytes:268435456,maxMs:120000});}
function copyAttachmentCompressionBudget(input){return copyAttachmentFiniteBudget(input,attachmentCompressionDefaults(),{maxExpandedBytes:1073741824,maxCompressedBytes:1073741824,maxMs:600000});}

function attachmentBindingDefaults(){return Object.freeze({maxNormalChars:8388608,maxChainChars:536870912,maxMs:120000});}
function copyAttachmentBindingBudget(input){return copyAttachmentFiniteBudget(input,attachmentBindingDefaults(),{maxNormalChars:8388608,maxChainChars:1073741824,maxMs:600000});}

// Selected under the user's routine-budget delegation; full-scale costs remain unverified.
function attachmentEnvelopeDefaults(){return Object.freeze({maxChars:536870912,maxMs:300000});}
function copyAttachmentEnvelopeBudget(input){return copyAttachmentFiniteBudget(input,attachmentEnvelopeDefaults(),{maxChars:1073741824,maxMs:600000});}
function copyAttachmentBudgets(input){
 const copies={snapshot:copyAttachmentSnapshotBudget,frontier:copyAttachmentFrontierBudget,audit:copyAttachmentAuditBudget,compression:copyAttachmentCompressionBudget,binding:copyAttachmentBindingBudget,envelope:copyAttachmentEnvelopeBudget};
 const invalid=()=>{throw Object.assign(Error('Known attachment budget groups required'),{code:'REQUEST_INVALID'});};
 if(input!==undefined&&(!input||typeof input!=='object'||Array.isArray(input)))invalid();
 const d=Object.getOwnPropertyDescriptors(input||{});if(Reflect.ownKeys(d).some(k=>!Object.hasOwn(copies,k)||d[k].get||d[k].set))invalid();
 return Object.fromEntries(Object.entries(copies).map(([k,copy])=>[k,copy(d[k]?.value)]));
}
