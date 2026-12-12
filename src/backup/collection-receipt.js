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
        const c=data.parsePlain(data.stringify(data.nativeData(input)),16384),formats=['ab2-confirmed-content-collection-v1','ab2-confirmed-content-collection-v2','ab2-confirmed-content-collection-v3','ab2-confirmed-content-collection-v4','ab2-confirmed-content-collection-v5','ab2-confirmed-content-collection-v6'],v=formats.indexOf(c?.format)+1;
        if(!v||!exact(c,['format','native','settingsScope','logScope','consistency','pendingLogsIncluded',...(v>=3?['currentSessionIncluded']:[]),...(v>=4?['persistentSettingsIncluded']:[]),...(v>=5?['physicalAttachments']:[]),...(v===6?['rewindPresence']:[])])||c.settingsScope!=='implemented-runtime-parameters'||c.logScope!==(v>1?'durable-and-frozen-pending':'durable-snapshot')||c.consistency!=='per-source-bookend-and-component-snapshots'||c.pendingLogsIncluded!==(v>1)||v>=3&&c.currentSessionIncluded!==true||v>=4&&c.persistentSettingsIncluded!==true||!exact(c.native,['scope','consistency','counts','attachmentCoverage'])||c.native.scope!=='all-native-saves'||c.native.consistency!=='bookend-checked'||c.native.attachmentCoverage!=='stored-implicit-attachments'||!exact(c.native.counts,['current','slots','implicit'])||c.native.counts.current!==1||!['slots','implicit'].every(k=>Number.isSafeInteger(c.native.counts[k])&&c.native.counts[k]>=0&&c.native.counts[k]<=4093))issue('Known bounded confirmed-content collection scope required');
        if(v>=5){const p=c.physicalAttachments,keys=['bound','staged','unbound','orphan','pendingNormalRecords','pendingWithoutSidecar'],integer=n=>Number.isSafeInteger(n)&&n>=0&&n<=1000000,sha=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);if(!exact(p,['scope','recordSha256','wireSha256','sidecarRows','localOperationReceiptsExcluded','counts'])||p.scope!=='all-physical-sidecar-payload-rows'||!sha(p.recordSha256)||!sha(p.wireSha256)||!integer(p.sidecarRows)||!integer(p.localOperationReceiptsExcluded)||!exact(p.counts,keys)||keys.some(k=>!integer(p.counts[k]))||['bound','staged','unbound','orphan'].reduce((n,k)=>n+p.counts[k],0)!==p.sidecarRows||p.counts.pendingNormalRecords!==p.counts.staged+p.counts.pendingWithoutSidecar||p.counts.pendingNormalRecords>c.native.counts.implicit)issue('Known physical attachment coverage and original publication counts required');}
        if(v===6){
            const p=c.rewindPresence, databases=['AutoBackup2.Timeline','AutoBackup2.RuntimeLog','AutoBackup2.RuntimeSettings','AutoBackup2.ActiveRuntimeSettings'];
            if(!exact(p,['namespace','scope','state','ranges','consistency','inspectedAt','persistentDataWritten','sourceAuthenticated','timelineScope','logAndSettingsScope'])||
                    typeof p.namespace!=='string'||!p.namespace||p.namespace.length>256||p.scope!=='rewind|'+p.namespace||
                    p.state!=='verified-absent'||p.consistency!=='per-database-readonly-transactions'||p.persistentDataWritten!==false||p.sourceAuthenticated!==false||
                    p.timelineScope!==(p.ranges?.[0]?.reason==='only-foreign-namespaces'?'verified-foreign-excluded':'all-rows-conservative')||p.logAndSettingsScope!=='current-namespace-rewind'||
                    typeof p.inspectedAt!=='string'||!Number.isFinite(Date.parse(p.inspectedAt))||new Date(p.inspectedAt).toISOString()!==p.inspectedAt||
                    !Array.isArray(p.ranges)||p.ranges.length!==4||p.ranges.some((r,i)=>!exact(r,['database','state','reason'])||
                        r.database!==databases[i]||r.state!=='verified-absent'||!(i===0&&r.reason==='only-foreign-namespaces')&&!['database-not-present','known-layout-inspected'].includes(r.reason)))
                issue('Exact producer-declared verified absence scope required');
        }
        return c;
    }
    function fromCollection(c) {
        const absent=!!c?.rewindPresence, selected=absent?v=>Array.isArray(v)&&v.length===1&&v[0]==='backup':modules;
        if(!c||!selected(c.configurationModules)||!selected(c.logModules)||
                (absent?(c.historicalSettings!==null||c.latestLiveTimelineIncluded!==false||!selected(c.persistentConfigurationModules)):
                    (c.historicalSettings!=='historical-runtime-only'||c.latestLiveTimelineIncluded!==true))||
                c.modsCollectedDuringPreparation!==true||typeof c.pendingLogsIncluded!=='boolean')
            issue('Forced collection did not include all implemented shared categories');
        return copy({format:absent?'ab2-confirmed-content-collection-v6':c.physicalAttachmentCoverage?'ab2-confirmed-content-collection-v5':c.persistentSettingsIncluded?'ab2-confirmed-content-collection-v4':c.currentSessionIncluded?'ab2-confirmed-content-collection-v3':c.pendingLogsIncluded?'ab2-confirmed-content-collection-v2':'ab2-confirmed-content-collection-v1',native:c.native,settingsScope:'implemented-runtime-parameters',
            logScope:c.pendingLogsIncluded?'durable-and-frozen-pending':'durable-snapshot',consistency:'per-source-bookend-and-component-snapshots',pendingLogsIncluded:c.pendingLogsIncluded,...(c.currentSessionIncluded?{currentSessionIncluded:true}:{}),...(c.persistentSettingsIncluded?{persistentSettingsIncluded:true}:{}),...(c.physicalAttachmentCoverage?{physicalAttachments:c.physicalAttachmentCoverage}:{}),...(absent?{rewindPresence:c.rewindPresence}:{})});
    }
    function checkContents(m,c,originalRecords,logPackets,physicalProof) {
        const absent=c.format==='ab2-confirmed-content-collection-v6',expectedModules=absent?['backup']:['backup','rewind'];
        const selected=v=>Array.isArray(v)&&v.length===expectedModules.length&&expectedModules.every(k=>v.includes(k));
        if(absent&&(physicalProof?.snapshot?.environment?.namespace!==c.rewindPresence.namespace||!Array.isArray(logPackets)||logPackets.some(p=>p.scope!=='backup|'+c.rewindPresence.namespace)||m.historicalSettings!=null||m.liveTimeline!=null))
            issue('Absent rewind declaration conflicts with archive environment or content');
        if(c.pendingLogsIncluded&&(!Array.isArray(logPackets)||!selected(logPackets.map(p=>p.scope.split('|')[0]))||logPackets.some(p=>p.pendingIncluded!==true||p.format!=='ab2-runtime-log-jsonl-v2')))issue('Frozen pending coverage differs from actual log packets');const s=m.selection,normal=m.entries.filter(e=>e.kind==='implicit-save'),records=m.implicitRecords?.entries||[],sides=m.timelineAttachments?.entries||[];
        if(![9,10,11,12,13].includes(m.packageVersion)||m.completion!=='complete'||m.missingItems.length||m.coverage?.scope!=='selected-content'||m.coverage.fullClone!==false||
                c.native.counts.current!==m.entries.filter(e=>e.kind==='current-save').length||
                c.native.counts.slots!==m.entries.filter(e=>e.kind==='slot-save').length||c.native.counts.implicit!==normal.length||
                records.length!==normal.length||normal.some(e=>!records.some(r=>r.backupId===e.backupId))||
                s.mods?.packages!==true||s.mods.names!=='all'||!selected(s.runtimeConfigurations)||!selected(s.runtimeLogs)||
                (absent?(s.historicalSettings!==undefined||s.liveTimeline!==undefined):
                    (s.historicalSettings!==true||s.liveTimeline!==true||m.liveTimeline?.state!=='included'||
                    m.liveTimeline.scope!=='all-persisted-timelines-all-branches'||m.historicalSettings?.state!=='included'))||
                m.runtimeConfigurations?.state!=='included'||m.runtimeLogs?.state!=='included')
            issue('Confirmed collection scope differs from actual container content');
        if((m.packageVersion===10||m.packageVersion>=11&&Object.hasOwn(m.selection,'loadedLibrary'))&&(m.selection.loadedLibrary!==true||m.loadedLibrary?.state!=='included'||m.loadedLibrary.scope!=='all-retained-loaded-archives-and-entries'))issue('Confirmed collection omits loaded-library content');
        if(c.currentSessionIncluded&&(m.packageVersion<11||m.selection.currentSession!==true||m.currentSession?.state!=='included'||m.entries.filter(e=>e.kind==='current-session').length!==1))issue('Complete current scope differs from actual container');
        if(c.persistentSettingsIncluded&&(m.packageVersion<12||!selected(m.selection.persistentRuntimeConfigurations)||m.persistentRuntimeConfigurations?.state!=='included'||m.persistentRuntimeConfigurations.scope!=='stored-snapshot-and-activation'||m.entries.filter(e=>e.kind==='persistent-runtime-configuration').length!==expectedModules.length))issue('Persistent settings scope differs from actual container');
        if(!Array.isArray(originalRecords)||originalRecords.length!==normal.length)issue('Exact original normal metadata required for collection receipt');
        const physical=['ab2-confirmed-content-collection-v5','ab2-confirmed-content-collection-v6'].includes(c.format);if(physical){if(m.packageVersion!==13||m.selection.storedAttachmentSnapshot!==true||!m.storedAttachmentSnapshot||!physicalProof)issue('Physical collection requires original snapshot content');const checked=createArchiveStoredAttachmentSnapshot(host).normalCoverage(physicalProof,originalRecords);if(!same(checked,c.physicalAttachments)||['scope','recordSha256','wireSha256','sidecarRows','localOperationReceiptsExcluded'].some(k=>m.storedAttachmentSnapshot[k]!==checked[k]))issue('Physical collection differs from exact snapshot and normal publication states');}else if(m.packageVersion===13)issue('v13 full collection requires explicit physical coverage');
        for(const {record:r} of originalRecords){
            const n=normal.find(e=>e.backupId===r.backupId),side=sides.find(a=>a.backupId===r.backupId);
            if(physical&&r.status==='pending-attachment'){if(!n||r.attachmentState!=='required-unavailable'||side||n.nativeOnly!==true)issue('Pending original state cannot claim normal attachment completion');continue;}
            if(!n||r.status!=='ready'||(r.attachmentState==='stored-verified'?(!side?.storedRecord||n.nativeOnly!==false):r.attachmentState!=='absent'||side||n.nativeOnly!==true))
                issue('Incomplete or unsupported implicit attachment cannot claim confirmed collection');
        }
    }
    function index(m) {return {requestId:m.requestId,environment:m.environment,selection:m.selection,entries:m.entries,continuity:m.continuity,...(m.packageVersion>=11?{currentSession:m.currentSession}:{}),...(m.packageVersion>=12?{persistentRuntimeConfigurations:m.persistentRuntimeConfigurations}:{}),...(m.packageVersion>=13?{storedAttachmentSnapshot:m.storedAttachmentSnapshot}:{})};}
    async function build(m,input,originalRecords,logPackets,physicalProof) {
        const collection=copy(input);checkContents(m,collection,originalRecords,logPackets,physicalProof);
        const body={collection,contentIndexSha256:await digest(index(m))};
        return {...body,recordSha256:await digest(body)};
    }
    async function verify(m,input,originalRecords,logPackets,physicalProof) {
        if(!exact(input,['collection','contentIndexSha256','recordSha256']))issue('Exact collection receipt required');
        const expected=await build(m,input.collection,originalRecords,logPackets,physicalProof);
        if(!same(input,expected))issue('Collection receipt checksum or content binding differs');
        return {collection:expected.collection,recordSha256:expected.recordSha256,contentBindingsVerified:true,
            producerDeclaredInventory:true,sourceAuthenticated:false,pendingLogsIncluded:expected.collection.pendingLogsIncluded,settingsScope:expected.collection.settingsScope,persistentSettingsIncluded:expected.collection.persistentSettingsIncluded===true,currentSessionIncluded:expected.collection.currentSessionIncluded===true,
            ...(['ab2-confirmed-content-collection-v5','ab2-confirmed-content-collection-v6'].includes(expected.collection.format)?{physicalAttachmentsIncluded:true,physicalAttachmentCoverage:expected.collection.physicalAttachments}:{}),...(expected.collection.rewindPresence?{rewindPresence:expected.collection.rewindPresence}:{}),stateApplied:false,fullGameClone:false};
    }
    return Object.freeze({copy,fromCollection,build,verify});
}
