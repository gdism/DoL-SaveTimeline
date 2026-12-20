// Uploaded graphs are inert. Validate the packet binding, never reconstruct foreign objects.
async function verifyArchiveIDBCopy(host, wire, missing, saves) {
    const data=createDataTools(host.JSON), bytes=createByteTools(host);
    const invalid=()=>{throw Object.assign(Error('Invalid preservation-only IDB packet'),{code:'ARCHIVE_FORMAT_INVALID'});};
    if(typeof wire!=='string'||wire.length>96*1024*1024)invalid();
    const copy=data.parse(wire);
    if(!copy||copy.format!=='ab2-idb-copy-v1'||Object.keys(copy).length!==4||
        typeof copy.payload!=='string'||typeof copy.sha256!=='string')invalid();
    const content=bytes.bytes(copy.payload);
    if(copy.byteCount!==content.length||await bytes.sha256(content)!==copy.sha256)invalid();
    const packet=data.parse(copy.payload);
    if(!Array.isArray(packet)||packet.length!==4)invalid();
    const [format,name,ids,graph]=packet;
    if(format!=='ab2-idb-records-v1'||typeof name!=='string'||!name||!Array.isArray(ids)||
        !ids.length||ids.length>4093||new Set(ids).size!==ids.length||!Array.isArray(graph)||graph.length!==2||
        !Array.isArray(graph[0])||graph[0][0]!=='ref'||graph[0][1]!==0||!Array.isArray(graph[1])||
        graph[1][0]?.[0]!=='array'||graph[1][0][1]!==ids.length)invalid();
    function node(ref){
        if(!Array.isArray(ref)||ref.length!==2||ref[0]!=='ref'||!Number.isSafeInteger(ref[1])||
            !Array.isArray(graph[1][ref[1]]))invalid();
        return graph[1][ref[1]];
    }
    function rows(ref,count){
        const [kind,length,entries]=node(ref);
        if(kind!=='array'||length!==count||!Array.isArray(entries)||entries.length!==count||
            entries.some((p,i)=>!Array.isArray(p)||p.length!==2||p[0]!==String(i)))invalid();
        return entries;
    }
    const pairs=rows(graph[0],ids.length);
    const gaps=new Set(missing.filter(m=>m.kind==='slot').map(m=>m.ref));
    const converted=new Set(saves.filter(s=>s.slotRef?.backend==='idb').map(s=>s.slotRef.id));
    for(const [index,id] of ids.entries()){
        let present=false;
        for(const [,ref] of rows(pairs[index][1],2)){
            if(Array.isArray(ref)&&ref.length===1&&ref[0]==='undefined')continue;
            const [kind,fields]=node(ref);
            if(!['object','dictionary'].includes(kind)||!Array.isArray(fields))invalid();
            const keys=fields.filter(p=>Array.isArray(p)&&p[0]==='slot');
            if(keys.length!==1||keys[0][1]!==id)invalid();
            present=true;
        }
        if(!present)invalid();
        if(!Number.isSafeInteger(id)||id<0||id>=10000||
            gaps.has('idb:'+id)===converted.has(String(id)))invalid();
    }
    return {ids,sha256:copy.sha256,loadable:false,graphVerified:false};
}

function externalSaveName(name){
    return typeof name==='string'&&name.length<=512&&/^[^\\/\x00-\x1f\x7f]+\.save$/i.test(name);
}

function verifyArchiveLegacyCopy(host,wire,missing){
    const packet=createDataTools(host.JSON).parse(wire);
    if(!packet||Object.keys(packet).length!==5||packet.format!=='ab2-legacy-text-v1'||packet.key!=='saves'||
        typeof packet.domId!=='string'||!packet.domId||packet.domId!==host.Story?.domId||
        typeof packet.raw!=='string'||packet.raw.length>64*1024*1024||packet.raw.length!==packet.codeUnits||
        !missing.some(item=>item.kind==='legacy'&&item.ref==='saves'))
        throw Object.assign(Error('Invalid legacy preservation packet'),{code:'ARCHIVE_FORMAT_INVALID'});
    return {domId:packet.domId,codeUnits:packet.codeUnits,loadable:false};
}

function createFullArchive(host) {
    const data=createDataTools(host.JSON),byteTools=createByteTools(host),zip=createZipStore(host),validator=createNativeSaveValidator(host),continuity=createContinuityCodec(host);
    const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
    const shaPattern=/^[0-9a-f]{64}$/;
    function issue(code,message){const e=new Error(message);e.code=code;throw e;}
    function cancelled(signal){if(signal?.aborted)issue('CANCELLED','Full archive cancelled');}
    function uuid(value){if(typeof value!=='string'||!uuidPattern.test(value))issue('REQUEST_INVALID','Full UUID required');return value;}
    function slotRef(ref){
        if(!ref||Object.keys(ref).some(k=>!['backend','kind','id'].includes(k))||!['idb','legacy'].includes(ref.backend)||!['auto','manual'].includes(ref.kind)||typeof ref.id!=='string')issue('REQUEST_INVALID','Invalid archive slot reference');
        const numeric=/^(0|[1-9][0-9]{0,3})$/.test(ref.id);
        if(ref.backend==='idb'?!numeric||ref.kind!==(ref.id==='0'?'auto':'manual'):ref.kind==='auto'?ref.id!=='auto':!numeric)issue('REQUEST_INVALID','Invalid archive backend slot');
        return ref;
    }
    function freeze(request){
        // nativeData rejects accessors/functions/cycles and copies metadata without serializing all save bodies.
        // The opaque selection survives both service and writer freezes.
        let external;
        if(request&&Object.hasOwn(request,'externalOriginal')){
            const descriptors=Object.getOwnPropertyDescriptors(request);
            const d=descriptors.externalOriginal;
            external=d.value;
            const ready=preparedExternalOriginals.get(external);
            if(!d.enumerable||!ready||ready.host!==host||!externalSaveName(ready.receipt.name)||Array.isArray(request)||
                ![Object.prototype,null].includes(Object.getPrototypeOf(request)))
                issue('REQUEST_INVALID','Select a verified external .save');
            if(ready.receipt.byteCount>96*1024*1024)issue('ARCHIVE_LIMIT','Original exceeds archive budget');
            if(Object.hasOwn(descriptors,'confirmedCollection')||Object.hasOwn(descriptors,'storedAttachmentSnapshot'))
                issue('REQUEST_INVALID','External originals require ordinary export');
            delete descriptors.externalOriginal;
            request=Object.create(Object.getPrototypeOf(request),descriptors);
        }
        const input=data.nativeData(request);
        if(!input||Object.keys(input).some(k=>!['requestId','saves','mods','idbCopy','legacyCopy','missingPolicy','missingItems','continuity','runtimeLog','runtimeLogs','runtimeLogBudget','historicalSettings','timelineAttachments','implicitRecords','runtimeConfigurations','liveTimeline','confirmedCollection','loadedLibrary','currentSession','persistentRuntimeConfigurations','storedAttachmentSnapshot'].includes(k)))issue('REQUEST_INVALID','Unsupported full archive field');
        uuid(input.requestId);
        if(Object.hasOwn(input,'legacyCopy')&&(typeof input.legacyCopy!=='string'||!input.legacyCopy||
            input.confirmedCollection||input.storedAttachmentSnapshot))issue('REQUEST_INVALID','Legacy preservation requires ordinary export');
        if(Object.hasOwn(input,'idbCopy') && (typeof input.idbCopy!=='string'||!input.idbCopy||
            input.confirmedCollection||input.storedAttachmentSnapshot))issue('REQUEST_INVALID','IDB preservation packet requires a selected-content export');
        if(Object.hasOwn(input,'confirmedCollection'))input.confirmedCollection=createConfirmedCollectionReceipt(host).copy(input.confirmedCollection);
        if(!Array.isArray(input.saves)||!['stop','explicit-partial'].includes(input.missingPolicy))issue('REQUEST_INVALID','Explicit saves and missing policy required');
        if(input.saves.length>4093)issue('ARCHIVE_LIMIT','Normal-save count exceeds ZIP capacity reserved for required metadata');
        let total=0;const selected=new Set();
        for(const save of input.saves){
            if(!save||Object.keys(save).some(k=>!['kind','text','slotRef','backupId','nativeOnly','sourceRevision','profileRef'].includes(k))||
                !['current','slot','implicit'].includes(save.kind)||typeof save.text!=='string')issue('REQUEST_INVALID','Invalid frozen save selection');
            if(save.text.length>8*1024*1024)issue('ARCHIVE_LIMIT','Save input exceeds codec limit');
            total+=save.text.length;if(total>64*1024*1024)issue('ARCHIVE_LIMIT','Frozen saves total exceeds 64 Mi characters');
            if(save.sourceRevision!==undefined&&(typeof save.sourceRevision!=='string'||!shaPattern.test(save.sourceRevision)))issue('REQUEST_INVALID','Invalid source revision');
            if(save.profileRef!==undefined&&save.profileRef!==null){
                if(Object.keys(save.profileRef).some(k=>k!=='profileId'))issue('REQUEST_INVALID','Invalid profile reference');uuid(save.profileRef.profileId);
            }
            let key=save.kind;
            if(save.kind==='slot'){slotRef(save.slotRef);key+=':'+save.slotRef.backend+':'+save.slotRef.kind+':'+save.slotRef.id;}
            else if(save.slotRef!==undefined)issue('REQUEST_INVALID','Unexpected slot reference');
            if(save.kind==='implicit'){key+=':'+uuid(save.backupId);if(save.nativeOnly!==true&&!(save.nativeOnly===false&&Array.isArray(input.timelineAttachments)&&input.timelineAttachments.some(a=>a?.backupId===save.backupId)))issue('ARCHIVE_UNSUPPORTED','Implicit save requires explicit native-only or selected attachment');}
            else if(save.backupId!==undefined||save.nativeOnly!==undefined)issue('REQUEST_INVALID','Unexpected implicit export field');
            if(selected.has(key))issue('REQUEST_INVALID','Duplicate selected save source');selected.add(key);
        }
        if(Object.hasOwn(input,'persistentRuntimeConfigurations')){const v=input.persistentRuntimeConfigurations;if(!Array.isArray(v)||v.length<1||v.length>2||new Set(v.map(p=>p?.module)).size!==v.length||v.some(p=>!p||Object.keys(p).length!==2||!['backup','rewind'].includes(p.module)||typeof p.wire!=='string'||!p.wire.length||p.wire.length>1048576))issue('REQUEST_INVALID','Distinct bounded persistent configuration wires required');}
        if(Object.hasOwn(input,'currentSession')){input.currentSession=createArchiveCurrentSession(host).copy(input.currentSession);if(!input.saves.some(s=>s.kind==='current'))issue('REQUEST_INVALID','Complete session requires selected current native body');}
        if(input.mods!==null){
            if(!input.mods||Object.keys(input.mods).some(k=>!['packages','names','expectedRevision'].includes(k)))issue('REQUEST_INVALID','Invalid mod content selection');
        }
        if(input.missingItems===undefined)input.missingItems=[];
        data.parsePlain(data.stringify(input.missingItems),1048576);
        if(!Array.isArray(input.missingItems)||input.missingItems.length>4096)issue('REQUEST_INVALID','Invalid missing-item list');
        for(const item of input.missingItems){
            if(!item||Object.keys(item).some(k=>!['kind','ref','code'].includes(k))||
                ['kind','ref','code'].some(k=>typeof item[k]!=='string'||!item[k]||item[k].length>4096))issue('REQUEST_INVALID','Invalid missing-item descriptor');
        }
        if(Object.hasOwn(input,'implicitRecords')){if(!Array.isArray(input.implicitRecords)||!input.implicitRecords.length||input.implicitRecords.length>4093)issue('REQUEST_INVALID','Selected normal metadata list required');const ids=new Set(),codec=createArchiveImplicitRecord(host);input.implicitRecords=input.implicitRecords.map(v=>{if(!v||Object.keys(v).length!==2||!Object.hasOwn(v,'backupId')||!Object.hasOwn(v,'record'))issue('REQUEST_INVALID','Exact normal metadata selection required');uuid(v.backupId);if(ids.has(v.backupId)||!input.saves.some(s=>s.kind==='implicit'&&s.backupId===v.backupId))issue('REQUEST_INVALID','Duplicate or missing selected implicit body');ids.add(v.backupId);const record=codec.freeze(v.record);if(record.backupId!==v.backupId)issue('REQUEST_INVALID','Normal record identity differs');return {backupId:v.backupId,record};});}
        if(Object.hasOwn(input,'timelineAttachments')){
            if(!Array.isArray(input.timelineAttachments)||!input.timelineAttachments.length||input.timelineAttachments.length>4093)issue('REQUEST_INVALID','Explicit bounded attachment list required');const ids=new Set(),reader=createPortableTimelineVerifier(host);let chars=0;
            try{input.timelineAttachments=input.timelineAttachments.map(a=>{if(!a||Object.keys(a).some(k=>!['backupId','wire','budgets','storedRecord'].includes(k))||!['backupId','wire','budgets'].every(k=>Object.hasOwn(a,k)))issue('REQUEST_INVALID','Exact attachment selection required');uuid(a.backupId);if(ids.has(a.backupId)||typeof a.wire!=='string'||!a.wire.length||(chars+=a.wire.length)>96*1024*1024)issue('REQUEST_INVALID','Duplicate or oversized attachment selection');ids.add(a.backupId);const normal=input.saves.find(s=>s.kind==='implicit'&&s.backupId===a.backupId);if(!normal||normal.nativeOnly!==false)issue('REQUEST_INVALID','Attachment requires matching selected implicit body');return {backupId:a.backupId,wire:a.wire,budgets:reader.copyBudgets(a.budgets),...(Object.hasOwn(a,'storedRecord')?{storedRecord:createStoredAttachmentRecord(host).freeze(a.storedRecord)}:{})};});}finally{reader.dispose();}
        }
        if(Object.hasOwn(input,'storedAttachmentSnapshot'))input.storedAttachmentSnapshot=createArchiveStoredAttachmentSnapshot(host).copy(input.storedAttachmentSnapshot);
        if(Object.hasOwn(input,'loadedLibrary')){const v=input.loadedLibrary;if(!v||Object.keys(v).length!==3||!['wire','budgets','validationBudget'].every(k=>Object.hasOwn(v,k))||typeof v.wire!=='string'||!v.wire.length||v.wire.length>128*1024*1024)issue('REQUEST_INVALID','Exact bounded loaded-library selection required');input.loadedLibrary={wire:v.wire,budgets:data.parsePlain(data.stringify(v.budgets),65536),validationBudget:data.parsePlain(data.stringify(v.validationBudget),16384)};}
        if(Object.hasOwn(input,'liveTimeline')){const v=input.liveTimeline;if(!v||Object.keys(v).length!==2||!Object.hasOwn(v,'wire')||!Object.hasOwn(v,'budgets')||typeof v.wire!=='string'||!v.wire.length||v.wire.length>96*1024*1024)issue('REQUEST_INVALID','Exact bounded live-library selection required');input.liveTimeline={wire:v.wire,budgets:copyLiveTimelineBudgets(v.budgets)};}
        if(Object.hasOwn(input,'runtimeConfigurations')){const v=input.runtimeConfigurations;if(!Array.isArray(v)||v.length<1||v.length>2||new Set(v.map(r=>r?.module)).size!==v.length||v.some(r=>!['backup','rewind'].includes(r?.module)))issue('REQUEST_INVALID','Distinct selected module settings required');input.runtimeConfigurations=data.parsePlain(data.stringify(v),131072);}
        if(input.historicalSettings!==undefined&&input.historicalSettings!==null)input.historicalSettings=data.parsePlain(data.stringify(data.nativeData(input.historicalSettings)),65536);
        if(input.runtimeLog!==undefined&&input.runtimeLog!==null)input.runtimeLog=createArchiveLogContent(host).freeze(input.runtimeLog);
        if(Object.hasOwn(input,'runtimeLogs')){if(Object.hasOwn(input,'runtimeLog'))issue('REQUEST_INVALID','Choose legacy single or module-set logs, not both');const set=createArchiveLogSet(host).freeze(input.runtimeLogs,input.runtimeLogBudget);input.runtimeLogs=set.packets;input.runtimeLogBudget=set.budget;}
        else if(Object.hasOwn(input,'runtimeLogBudget'))issue('REQUEST_INVALID','Module-set budget requires runtimeLogs');
        if(input.continuity!==undefined&&input.continuity!==null)input.continuity=continuity.freeze(input.continuity);
        if(external)input.externalOriginal=external;
        return input;
    }
    async function build(request,options){
        const signal=options?.signal;
        try{
            cancelled(signal);const input=freeze(request);
            if(!input.externalOriginal&&!input.legacyCopy&&!input.idbCopy&&!input.saves.length&&input.mods===null&&!input.runtimeLog&&!input.runtimeLogs&&!input.historicalSettings&&!input.runtimeConfigurations&&!input.persistentRuntimeConfigurations&&!input.liveTimeline&&!input.loadedLibrary&&!input.storedAttachmentSnapshot)issue('EMPTY_SELECTION','Select exportable content');
            const files=[],entries=[],warnings=[],missingItems=input.missingItems.slice();let storedSnapshotProof=null;
            const manifest={packageVersion:input.externalOriginal?15:input.idbCopy||input.legacyCopy?14:input.storedAttachmentSnapshot?13:input.persistentRuntimeConfigurations?12:input.currentSession?11:input.loadedLibrary?10:input.confirmedCollection?9:input.liveTimeline?8:input.runtimeConfigurations?7:input.timelineAttachments?.some(a=>a.storedRecord)?6:input.implicitRecords?5:input.timelineAttachments?4:input.runtimeLogs?3:input.runtimeLog||input.historicalSettings?2:1,producerVersion:'0.1.0-m0',createdAt:new Date().toISOString(),requestId:input.requestId,
                selection:{saves:input.saves.map(({text,...metadata})=>metadata),mods:input.mods},completion:'complete',
                coverage:{scope:'selected-content',fullClone:false},
                continuity:{state:input.continuity?'included':'not-provided',path:input.continuity?'state/continuity.json':null},
                environment:{gameVersion:host.StartConfig?.version||'unknown',engineVersion:host.engineVersion||'unknown',loaderVersion:host.modUtils?.version||'unknown'},
                entries:entries,warnings:warnings,missingItems:missingItems};
            if(manifest.packageVersion===2){manifest.selection.runtimeLog=!!input.runtimeLog;manifest.runtimeLog={state:input.runtimeLog?'included':'not-provided',path:input.runtimeLog?'logs/'+input.runtimeLog.scope.split('|')[0]+'.jsonl':null,descriptorPath:input.runtimeLog?'logs/'+input.runtimeLog.scope.split('|')[0]+'.json':null};}
            if(manifest.packageVersion===3||manifest.packageVersion>=4&&(input.runtimeLogs||input.runtimeLog)){const set=createArchiveLogSet(host).freeze(input.runtimeLogs||[input.runtimeLog],input.runtimeLogBudget);manifest.selection.runtimeLogs=set.packets.map(p=>p.scope.split('|')[0]);manifest.runtimeLogs={state:'included',entries:set.packets.map(p=>{const module=p.scope.split('|')[0];return {module,scope:p.scope,state:'included',path:'logs/'+module+'.jsonl',descriptorPath:'logs/'+module+'.json'};}),budget:set.budget,totalEntries:set.entries,totalBytes:set.byteCount};}
            if(manifest.packageVersion>=2&&input.historicalSettings){manifest.selection.historicalSettings=true;manifest.historicalSettings={state:'included',path:'settings/historical.json',coverage:'historical-runtime-only'};}
            if(input.liveTimeline){manifest.selection.liveTimeline=true;manifest.liveTimeline={state:'included',path:'timeline/current.ab2live.json',scope:'all-persisted-timelines-all-branches'};}
            if(input.runtimeConfigurations){manifest.selection.runtimeConfigurations=input.runtimeConfigurations.map(r=>r.module);manifest.runtimeConfigurations={state:'included',coverage:'implemented-runtime-parameters',entries:[]};}
            if(input.timelineAttachments){manifest.selection.timelineAttachments=input.timelineAttachments.map(a=>a.backupId);manifest.timelineAttachments={state:'included',coverage:'selected-implicit-attachments',entries:[]};}
            if(input.implicitRecords){manifest.selection.implicitRecords=input.implicitRecords.map(r=>r.backupId);manifest.implicitRecords={state:'included',entries:[]};}
            if(input.persistentRuntimeConfigurations){manifest.selection.persistentRuntimeConfigurations=input.persistentRuntimeConfigurations.map(v=>v.module);manifest.persistentRuntimeConfigurations={state:'included',scope:'stored-snapshot-and-activation',entries:[]};}
            if(input.currentSession){manifest.selection.currentSession=true;}
            if(input.loadedLibrary){manifest.selection.loadedLibrary=true;manifest.loadedLibrary={state:'included',path:'loaded/library.ab2loaded.json',scope:'all-retained-loaded-archives-and-entries'};}
            async function add(path,bytes,metadata){
                if(files.reduce((sum,f)=>sum+f.bytes.length,0)+bytes.length>96*1024*1024)issue('ARCHIVE_LIMIT','Selected content byte limit exceeded');
                const sha256=await byteTools.sha256(bytes);cancelled(signal);
                files.push({path:path,bytes:bytes});entries.push(Object.assign({entryId:host.crypto.randomUUID(),kind:metadata.kind,path:path,bytes:bytes.length,sha256:sha256,formatVersion:metadata.formatVersion},metadata));
            }
            if(input.externalOriginal){
                const {source,receipt}=preparedExternalOriginals.get(input.externalOriginal);
                const content=new Uint8Array(await source.arrayBuffer());cancelled(signal);
                await add('originals/external.bin',content,{kind:'external-original',formatVersion:receipt.format});
                const entry=entries[entries.length-1];
                if(entry.sha256!==receipt.sha256||entry.bytes!==receipt.byteCount)
                    issue('HASH_MISMATCH','External original differs from its receipt');
                manifest.selection.externalOriginal={...receipt,entryId:entry.entryId,loadable:false};
            }
            if(input.legacyCopy){
                manifest.selection.legacyOriginal=verifyArchiveLegacyCopy(host,input.legacyCopy,missingItems);
                await add('originals/legacy.json',byteTools.bytes(input.legacyCopy),{
                    kind:'legacy-original',formatVersion:'ab2-legacy-text-v1'
                });
            }
            if(input.idbCopy){
                const copy=await verifyArchiveIDBCopy(host,input.idbCopy,missingItems,input.saves);
                cancelled(signal);
                manifest.selection.idbOriginals=copy.ids;
                const converted=new Set(input.saves.filter(s=>s.slotRef?.backend==='idb').map(s=>s.slotRef.id));
                for(const id of copy.ids)if(converted.has(String(id)))
                    warnings.push({code:'IDB_PROJECTION_WITH_ORIGINAL',slotId:id,reason:'普通档可能丢失结构；同时收录只读 IDB 结构副本。'});
                await add('originals/idb.json',byteTools.bytes(input.idbCopy),{
                    kind:'idb-originals',formatVersion:'ab2-idb-copy-v1',sourceRevision:copy.sha256
                });
            }
            for(let n=0;n<input.saves.length;n++){
                if(n&&typeof host.setTimeout==='function')await new Promise(resolve=>host.setTimeout(resolve,0));
                cancelled(signal);const save=input.saves[n],checked=validator.verifyForWrite(save.text);
                if(!checked.ok){
                    if(input.missingPolicy==='stop')return checked;
                    missingItems.push({kind:'save',ref:String(n),code:checked.code});continue;
                }
                const entryId=host.crypto.randomUUID();
                const path=save.kind==='implicit'?'implicit/'+entryId+'.save':save.kind==='slot'?'saves/slots/'+entryId+'.save':'saves/current/'+entryId+'.save';
                const metadata={entryId:entryId,kind:save.kind+'-save',formatVersion:'dol-native-save-v1',historyCount:checked.value.summary.historyCount,activeIndex:checked.value.summary.activeIndex};
                for(const key of ['slotRef','backupId','nativeOnly','profileRef','sourceRevision'])if(save[key]!==undefined)metadata[key]=save[key];
                await add(path,byteTools.bytes(save.text),metadata);
                for(const warning of checked.warnings)warnings.push(Object.assign({entryId:entryId},warning));
                options?.onProgress?.({phase:'verifying-saves',completed:n+1,total:input.saves.length,byteCount:entries[entries.length-1].bytes});
            }
            if(input.currentSession){const normal=input.saves.find(s=>s.kind==='current'),entry=entries.find(e=>e.kind==='current-save');if(!entry)issue('CURRENT_SESSION_INVALID','Current native body was not exported');const p=await createArchiveCurrentSession(host).verify(input.currentSession,normal.text,{signal});cancelled(signal);const path='state/current.ab2session.json';await add(path,byteTools.bytes(p.wire),{kind:'current-session',formatVersion:'ab2-native-session-v1'});manifest.currentSession={state:'included',path,scope:'complete-current-session',nativeEntryId:entry.entryId,nativeSha256:entry.sha256,sessionSha256:p.sessionSha256,capturedAt:p.capturedAt};}
            if(input.timelineAttachments){const reader=createPortableTimelineVerifier(host);try{for(const a of input.timelineAttachments){cancelled(signal);const normal=input.saves.find(s=>s.kind==='implicit'&&s.backupId===a.backupId),normalEntry=entries.find(e=>e.kind==='implicit-save'&&e.backupId===a.backupId);if(!normalEntry)issue('ATTACHMENT_NORMAL_MISSING','Selected attachment body was not exported');const verified=await reader.verify(a.wire,normal.text,a.budgets,{signal});if(!verified.ok)return verified;const proof=verified.value;if(proof.normal.backupId!==a.backupId||proof.normal.payloadSha256!==normalEntry.sha256)issue('ATTACHMENT_FORMAT_INVALID','Verified attachment normal identity differs');const storedRecord=a.storedRecord?await createStoredAttachmentRecord(host).verify(a.storedRecord,a.wire,proof.normal,{signal}):null;const path='attachments/'+a.backupId+'.ab2chain.json';await add(path,byteTools.bytes(a.wire),{kind:'timeline-attachment',backupId:a.backupId,formatVersion:'ab2-normal-timeline-attachment-v1'});manifest.timelineAttachments.entries.push({backupId:a.backupId,path,normalEntryId:normalEntry.entryId,normalSha256:normalEntry.sha256,recordSha256:proof.recordSha256,normalCapturedAt:proof.normalCapturedAt,normalStoredAt:proof.normalStoredAt,chainCutoffAt:proof.chainCutoffAt,counts:proof.counts,...(storedRecord?{storedRecord}:{})});}}finally{reader.dispose();}}
            if(input.storedAttachmentSnapshot){manifest.selection.storedAttachmentSnapshot=true;const physical=await createArchiveStoredAttachmentSnapshot(host).pack(input.storedAttachmentSnapshot,input.timelineAttachments||[],add,{signal},input.implicitRecords||[]);manifest.storedAttachmentSnapshot=physical.descriptor;storedSnapshotProof=physical.proof;cancelled(signal);}
            if(input.implicitRecords){const codec=createArchiveImplicitRecord(host);for(const selected of input.implicitRecords){cancelled(signal);const normal=input.saves.find(s=>s.kind==='implicit'&&s.backupId===selected.backupId),entry=entries.find(e=>e.kind==='implicit-save'&&e.backupId===selected.backupId);if(!entry)issue('IMPLICIT_RECORD_BODY_MISSING','Selected normal metadata body missing');const checked=await codec.verify(selected.record,normal.text,{signal}),record=checked.record;if(record.payloadSha256!==entry.sha256)issue('HASH_MISMATCH','Normal metadata body differs');const side=manifest.timelineAttachments?.entries.find(a=>a.backupId===record.backupId);if(side&&record.attachmentState==='stored-verified'){const a=input.timelineAttachments.find(a=>a.backupId===record.backupId),ref=record.attachmentRef;if(ref.wireChars!==a.wire.length||ref.wireSha256!==await byteTools.sha256(byteTools.bytes(a.wire))||ref.attachmentRecordSha256!==(side.storedRecord?.recordSha256||side.recordSha256))issue('HASH_MISMATCH','Stored attachment reference differs');}const path='implicit/records/'+record.backupId+'.json';await add(path,byteTools.bytes(data.stringify(record)),{kind:'implicit-record',backupId:record.backupId,formatVersion:'ab2-native-backup-record-v1'});manifest.implicitRecords.entries.push({backupId:record.backupId,path,normalEntryId:entry.entryId,normalSha256:entry.sha256,recordSha256:record.recordSha256,revision:record.revision,pinned:record.pinned,status:record.status});if(input.storedAttachmentSnapshot&&record.status==='pending-attachment')warnings.push({code:'SOURCE_PENDING_ATTACHMENT_PRESERVED',backupId:record.backupId,reason:'Original pending publication retained; no attachment completion is claimed'});if(!input.storedAttachmentSnapshot&&record.attachmentState!=='absent'&&!side)warnings.push({code:'IMPLICIT_ATTACHMENT_NOT_INCLUDED',backupId:record.backupId,reason:'Selected native body metadata retains its original attachment state; sidecar not selected'});}}
            if(input.mods!==null){
                const mods=await createModCollector(host).collect(Object.assign({},input.mods,{missingPolicy:input.missingPolicy}),options);
                if(!mods.ok)return mods;
                missingItems.push(...mods.value.manifest.missingItems.map(item=>({kind:item.kind,ref:item.name,code:item.code})));
                for(const pkg of mods.value.packages){
                    uuid(pkg.entryId);const path='mods/packages/'+pkg.entryId+'.zip';
                    const record=mods.value.manifest.entries.find(e=>e.entryId===pkg.entryId);
                    if(!record)issue('ARCHIVE_INVALID','Missing mod package manifest binding');record.packagePath=path;
                    await add(path,pkg.bytes,{kind:'mod-package',entryId:pkg.entryId,formatVersion:'zip32-store-utf8-v1',provenance:pkg.provenance});
                }
                const modManifestText=data.stringify(mods.value.manifest);data.parsePlain(modManifestText,8*1024*1024);
                await add('mods/manifest.json',byteTools.bytes(modManifestText),{kind:'mod-manifest',formatVersion:'autobackup-mod-manifest-v1'});
                warnings.push(...mods.warnings);
            }
            if(input.historicalSettings){
                const record=await createHistoricalSettingsRecord(host).check(input.historicalSettings,host.Config?.saves?.id);cancelled(signal);
                await add('settings/historical.json',byteTools.bytes(data.stringify(record)),{kind:'historical-settings',formatVersion:'ab2-historical-settings-record-v1-v2'});
                warnings.push({code:'SETTINGS_PARTIAL_SCOPE',reason:'Only implemented historical runtime settings are included'});
                if(record.environment.gameVersion!==host.StartConfig?.version||record.environment.engineVersion!==host.engineVersion)warnings.push({code:'SETTINGS_ENVIRONMENT_DIFFERS',reason:'Stored settings snapshot environment differs; no migration or application performed'});
            }
            if(input.liveTimeline){const reader=createPortableLiveTimelineVerifier(host,()=>cancelled(signal));try{const r=await reader.verify(input.liveTimeline.wire,input.liveTimeline.budgets,{signal});if(!r.ok)return r;cancelled(signal);const p=r.value;Object.assign(manifest.liveTimeline,{recordSha256:p.recordSha256,chainCutoffAt:p.chainCutoffAt,snapshotFrozenAt:p.snapshotFrozenAt,counts:p.counts});await add(manifest.liveTimeline.path,byteTools.bytes(input.liveTimeline.wire),{kind:'live-timeline',formatVersion:'ab2-live-timeline-v1'});}finally{reader.dispose();}}
            if(input.persistentRuntimeConfigurations){for(const selected of input.persistentRuntimeConfigurations){const p=await createPersistentRuntimeConfigurationCodec(host).verify(selected.wire,{signal});cancelled(signal);if(p.module!==selected.module)issue('PERSISTENT_SETTINGS_INVALID','Persistent configuration module differs');const path='settings/persistent/'+p.module+'.json';await add(path,byteTools.bytes(p.wire),{kind:'persistent-runtime-configuration',module:p.module,formatVersion:p.format});manifest.persistentRuntimeConfigurations.entries.push({module:p.module,path,recordSha256:p.recordSha256,wireSha256:p.wireSha256,storedRows:p.storedRows,activeRows:p.activeRows});}}
            if(input.runtimeConfigurations){for(const selected of input.runtimeConfigurations){cancelled(signal);const record=await createRuntimeConfigurationRecord(host).check(selected);cancelled(signal);if(record.environment.namespace!==host.Config?.saves?.id)issue('GAME_MISMATCH','Runtime settings belong to another game');const path='settings/runtime/'+record.module+'.json';await add(path,byteTools.bytes(data.stringify(record)),{kind:'runtime-configuration',module:record.module,formatVersion:'ab2-runtime-configuration-v1'});manifest.runtimeConfigurations.entries.push({module:record.module,path,recordSha256:record.recordSha256});}warnings.push({code:'SETTINGS_IMPLEMENTED_SCOPE',reason:'Only selected currently implemented module runtime parameters; no settings applied'});}
            const logPackets=input.runtimeLogs|| (input.runtimeLog?[input.runtimeLog]:[]);
            const logChecks=input.runtimeLogs?(await createArchiveLogSet(host).verify(logPackets,input.runtimeLogBudget,{signal})).checked:await Promise.all(logPackets.map(p=>createArchiveLogContent(host).verify(p,{signal})));
            for(const checked of logChecks){const {text,...descriptor}=checked.content,module=checked.content.scope.split('|')[0];
                await add('logs/'+module+'.jsonl',byteTools.bytes(text),{kind:'runtime-log',formatVersion:'ab2-runtime-log-jsonl-v1'});
                await add('logs/'+module+'.json',byteTools.bytes(data.stringify(descriptor)),{kind:'runtime-log-info',formatVersion:'ab2-runtime-log-info-v1'});
                if(checked.knownMissingDetails)warnings.push({code:'LOG_DETAILS_MISSING',module,reason:'Previously rejected log details cannot be reconstructed',count:checked.knownMissingDetails});if(checked.pendingExcluded)warnings.push(Object.assign({code:'LOG_PENDING_EXCLUDED',reason:'Pending diagnostic events are outside the durable snapshot'},input.runtimeLogs?{module}:{}));
            }
            if(input.loadedLibrary){
                const scope=createLoadedArchiveValidationScope(host,input.loadedLibrary.validationBudget),verified=await createLoadedLibraryArchiveVerifier(host).verifySnapshot(input.loadedLibrary.wire,input.loadedLibrary.budgets,{signal,loadedArchiveContext:scope});if(!verified.ok)return verified;cancelled(signal);const p=verified.value;
                Object.assign(manifest.loadedLibrary,{recordSha256:p.recordSha256,wireSha256:p.wireSha256,archiveCount:p.archiveCount,entryCount:p.entryCount});await add(manifest.loadedLibrary.path,byteTools.bytes(input.loadedLibrary.wire),{kind:'loaded-library',formatVersion:p.format||'ab2-loaded-library-v1'});
            }
            if(!files.length)issue('EMPTY_SELECTION','No selected content can be exported');
            if(missingItems.length&&input.missingPolicy==='stop')return failure('MISSING_CONTENT','build-archive',{missingItems:missingItems,reason:'Explicit partial decision required'});
            if(input.continuity)await add('state/continuity.json',byteTools.bytes(data.stringify(input.continuity)),{kind:'continuity',formatVersion:'autobackup-continuity-v1'});
            manifest.completion=missingItems.length?'partial':'complete';
            if(input.confirmedCollection){manifest.confirmedCollection=await createConfirmedCollectionReceipt(host).build(manifest,input.confirmedCollection,input.implicitRecords||[],logPackets,storedSnapshotProof);cancelled(signal);}
            const manifestText=data.stringify(manifest);data.parsePlain(manifestText,8*1024*1024);
            files.unshift({path:'manifest.json',bytes:byteTools.bytes(manifestText)});
            cancelled(signal);
            const output=await zip.build(files,options);cancelled(signal);
            const manifestSha256=await byteTools.sha256(byteTools.bytes(manifestText));cancelled(signal);
            return ok({bytes:output.bytes,sha256:output.sha256,byteCount:output.byteCount,filename:input.requestId+'.zip',manifest:manifest,manifestSha256:manifestSha256},warnings);
        }catch(e){return failure(typeof e.code==='string'?e.code:'ARCHIVE_BUILD_FAILED','build-archive',{reason:e.message});}
    }
    return Object.freeze({build:build,freeze:freeze});
}
