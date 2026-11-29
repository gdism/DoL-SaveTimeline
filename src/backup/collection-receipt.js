// Transport producer-declared collection scope, with independently checked content bindings.
// This is neither source authentication nor permission to apply a clone.
function createConfirmedCollectionReceipt(host) {
    const data=createDataTools(host.JSON),bytes=createByteTools(host);
    const issue=reason=>{throw Object.assign(Error(reason),{code:'COLLECTION_RECEIPT_INVALID'});};
    const exact=(v,keys)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
    const same=(a,b)=>data.stringify(a)===data.stringify(b);
    const modules=v=>Array.isArray(v)&&v.length===2&&new Set(v).size===2&&['backup','rewind'].every(k=>v.includes(k));
    const digest=v=>bytes.sha256(bytes.bytes(data.stringify(v)));
    function copy(input) {
        const c=data.parsePlain(data.stringify(data.nativeData(input)),16384);
        if(!exact(c,['format','native','settingsScope','logScope','consistency','pendingLogsIncluded',...(['ab2-confirmed-content-collection-v3','ab2-confirmed-content-collection-v4'].includes(c?.format)?['currentSessionIncluded']:[]),...(c?.format==='ab2-confirmed-content-collection-v4'?['persistentSettingsIncluded']:[])])||
                !['ab2-confirmed-content-collection-v1','ab2-confirmed-content-collection-v2','ab2-confirmed-content-collection-v3','ab2-confirmed-content-collection-v4'].includes(c.format)||c.settingsScope!=='implemented-runtime-parameters'||
                c.logScope!==(c.format!=='ab2-confirmed-content-collection-v1'?'durable-and-frozen-pending':'durable-snapshot')||c.consistency!=='per-source-bookend-and-component-snapshots'||typeof c.pendingLogsIncluded!=='boolean'||
                !exact(c.native,['scope','consistency','counts','attachmentCoverage'])||c.native.scope!=='all-native-saves'||
                c.native.consistency!=='bookend-checked'||c.native.attachmentCoverage!=='stored-implicit-attachments'||
                !exact(c.native.counts,['current','slots','implicit'])||c.native.counts.current!==1||
                !['slots','implicit'].every(k=>Number.isSafeInteger(c.native.counts[k])&&c.native.counts[k]>=0&&c.native.counts[k]<=4093))
            issue('Known bounded confirmed-content collection scope required');
        if(c.pendingLogsIncluded!==(c.format!=='ab2-confirmed-content-collection-v1'))issue('Log coverage version differs');if(['ab2-confirmed-content-collection-v3','ab2-confirmed-content-collection-v4'].includes(c.format)&&c.currentSessionIncluded!==true)issue('Complete current coverage required');if(c.format==='ab2-confirmed-content-collection-v4'&&c.persistentSettingsIncluded!==true)issue('Persistent settings coverage required');return c;
    }
    function fromCollection(c) {
        if(!c||!modules(c.configurationModules)||!modules(c.logModules)||c.historicalSettings!=='historical-runtime-only'||
                c.latestLiveTimelineIncluded!==true||c.modsCollectedDuringPreparation!==true||typeof c.pendingLogsIncluded!=='boolean')
            issue('Forced collection did not include all implemented shared categories');
        return copy({format:c.persistentSettingsIncluded?'ab2-confirmed-content-collection-v4':c.currentSessionIncluded?'ab2-confirmed-content-collection-v3':c.pendingLogsIncluded?'ab2-confirmed-content-collection-v2':'ab2-confirmed-content-collection-v1',native:c.native,settingsScope:'implemented-runtime-parameters',
            logScope:c.pendingLogsIncluded?'durable-and-frozen-pending':'durable-snapshot',consistency:'per-source-bookend-and-component-snapshots',pendingLogsIncluded:c.pendingLogsIncluded,...(c.currentSessionIncluded?{currentSessionIncluded:true}:{}),...(c.persistentSettingsIncluded?{persistentSettingsIncluded:true}:{})});
    }
    function checkContents(m,c,originalRecords,logPackets) {
        if(c.pendingLogsIncluded&&(!Array.isArray(logPackets)||logPackets.length!==2||!modules(logPackets.map(p=>p.scope.split('|')[0]))||logPackets.some(p=>p.pendingIncluded!==true||p.format!=='ab2-runtime-log-jsonl-v2')))issue('Frozen pending coverage differs from actual log packets');const s=m.selection,normal=m.entries.filter(e=>e.kind==='implicit-save'),records=m.implicitRecords?.entries||[],sides=m.timelineAttachments?.entries||[];
        if(![9,10,11,12].includes(m.packageVersion)||m.completion!=='complete'||m.missingItems.length||m.coverage?.scope!=='selected-content'||m.coverage.fullClone!==false||
                c.native.counts.current!==m.entries.filter(e=>e.kind==='current-save').length||
                c.native.counts.slots!==m.entries.filter(e=>e.kind==='slot-save').length||c.native.counts.implicit!==normal.length||
                records.length!==normal.length||normal.some(e=>!records.some(r=>r.backupId===e.backupId))||
                s.mods?.packages!==true||s.mods.names!=='all'||!modules(s.runtimeConfigurations)||!modules(s.runtimeLogs)||
                s.historicalSettings!==true||s.liveTimeline!==true||m.liveTimeline?.state!=='included'||
                m.liveTimeline.scope!=='all-persisted-timelines-all-branches'||m.runtimeConfigurations?.state!=='included'||
                m.runtimeLogs?.state!=='included'||m.historicalSettings?.state!=='included')
            issue('Confirmed collection scope differs from actual container content');
        if((m.packageVersion===10||m.packageVersion>=11&&Object.hasOwn(m.selection,'loadedLibrary'))&&(m.selection.loadedLibrary!==true||m.loadedLibrary?.state!=='included'||m.loadedLibrary.scope!=='all-retained-loaded-archives-and-entries'))issue('Confirmed collection omits loaded-library content');
        if(c.currentSessionIncluded&&(m.packageVersion<11||m.selection.currentSession!==true||m.currentSession?.state!=='included'||m.entries.filter(e=>e.kind==='current-session').length!==1))issue('Complete current scope differs from actual container');
        if(c.persistentSettingsIncluded&&(m.packageVersion<12||!modules(m.selection.persistentRuntimeConfigurations)||m.persistentRuntimeConfigurations?.state!=='included'||m.persistentRuntimeConfigurations.scope!=='stored-snapshot-and-activation'||m.entries.filter(e=>e.kind==='persistent-runtime-configuration').length!==2))issue('Persistent settings scope differs from actual container');
        if(!Array.isArray(originalRecords)||originalRecords.length!==normal.length)issue('Exact original normal metadata required for collection receipt');
        for(const {record:r} of originalRecords){
            const n=normal.find(e=>e.backupId===r.backupId),side=sides.find(a=>a.backupId===r.backupId);
            if(!n||r.status!=='ready'||(r.attachmentState==='stored-verified'?(!side?.storedRecord||n.nativeOnly!==false):r.attachmentState!=='absent'||side||n.nativeOnly!==true))
                issue('Incomplete or unsupported implicit attachment cannot claim confirmed collection');
        }
    }
    function index(m) {return {requestId:m.requestId,environment:m.environment,selection:m.selection,entries:m.entries,continuity:m.continuity,...(m.packageVersion>=11?{currentSession:m.currentSession}:{}),...(m.packageVersion>=12?{persistentRuntimeConfigurations:m.persistentRuntimeConfigurations}:{}),...(m.packageVersion>=13?{storedAttachmentSnapshot:m.storedAttachmentSnapshot}:{})};}
    async function build(m,input,originalRecords,logPackets) {
        const collection=copy(input);checkContents(m,collection,originalRecords,logPackets);
        const body={collection,contentIndexSha256:await digest(index(m))};
        return {...body,recordSha256:await digest(body)};
    }
    async function verify(m,input,originalRecords,logPackets) {
        if(!exact(input,['collection','contentIndexSha256','recordSha256']))issue('Exact collection receipt required');
        const expected=await build(m,input.collection,originalRecords,logPackets);
        if(!same(input,expected))issue('Collection receipt checksum or content binding differs');
        return {collection:expected.collection,recordSha256:expected.recordSha256,contentBindingsVerified:true,
            producerDeclaredInventory:true,sourceAuthenticated:false,pendingLogsIncluded:expected.collection.pendingLogsIncluded,settingsScope:expected.collection.settingsScope,persistentSettingsIncluded:expected.collection.persistentSettingsIncluded===true,currentSessionIncluded:expected.collection.currentSessionIncluded===true,
            stateApplied:false,fullGameClone:false};
    }
    return Object.freeze({copy,fromCollection,build,verify});
}
