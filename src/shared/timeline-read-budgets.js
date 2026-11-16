// Pure unchanged finite limits; no defaults, storage or writer creation.
function copyTimelineSnapshotBudget(value){
 const d=Object.getOwnPropertyDescriptors(value||{}),keys=['maxRecords','maxTableEncodedBytes','maxMs'];if(Reflect.ownKeys(d).length!==3||keys.some(k=>!d[k]||d[k].get||d[k].set||!Number.isSafeInteger(d[k].value)))throw Object.assign(Error('Explicit snapshot record/byte/time limits required'),{code:'REQUEST_INVALID'});const b=Object.fromEntries(keys.map(k=>[k,d[k].value]));if(b.maxRecords<1||b.maxRecords>1000000||b.maxTableEncodedBytes<1||b.maxTableEncodedBytes>1073741824||b.maxMs<1||b.maxMs>600000)throw Object.assign(Error('Snapshot budget outside finite range'),{code:'REQUEST_INVALID'});return b;
}

function copyTimelineRecordingFrontierBudget(input){
    const reject=reason=>{throw Object.assign(Error(reason),{code:'REQUEST_INVALID'});},d=Object.getOwnPropertyDescriptors(input||{}),keys=['maxQueues','maxPendingNodes','maxMs'];
    if(Reflect.ownKeys(d).length!==3||keys.some(k=>!d[k]||d[k].get||d[k].set||!Number.isSafeInteger(d[k].value)))reject('Explicit frontier queue/node/time limits required');
    const b=Object.fromEntries(keys.map(k=>[k,d[k].value]));if(b.maxQueues<1||b.maxQueues>100000||b.maxPendingNodes<1||b.maxPendingNodes>1000000||b.maxMs<1||b.maxMs>600000)reject('Frontier budget outside finite range');return b;
}
