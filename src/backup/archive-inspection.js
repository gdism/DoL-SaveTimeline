// Read-only admission for the existing selected-content container. No restore or installation.
function createFullArchiveInspector(host){
    const raw=createDataTools(host.JSON),bytes=createByteTools(host),zip=createZipStore(host),validator=createNativeSaveValidator(host),continuity=createContinuityCodec(host);
    const sha=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v),uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v),error=(code,reason)=>{throw Object.assign(Error(reason),{code});};
    const exact=(v,keys,optional=[])=>{if(!v||typeof v!=='object'||Array.isArray(v)||keys.some(k=>!Object.hasOwn(v,k))||Object.keys(v).some(k=>!keys.includes(k)&&!optional.includes(k)))error('ARCHIVE_FORMAT_INVALID','Unknown or missing container fields');};
    const same=(a,b)=>raw.stringify(a)===raw.stringify(b),text=v=>typeof v==='string'&&v.length>0&&v.length<=4096,utc=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
    function verifyExternal(m,files){
        const path='originals/external.bin',choice=m.selection.externalOriginal;
        const entries=m.entries.filter(e=>e?.kind==='external-original'||e?.path===path);
        if(m.packageVersion!==15){
            if(entries.length||Object.hasOwn(m.selection,'externalOriginal')||files.has(path))
                error('ARCHIVE_FORMAT_INVALID','Unexpected external original');
            return null;
        }
        if(m.coverage?.fullClone!==false||Object.hasOwn(m,'confirmedCollection')||
            Object.hasOwn(m,'storedAttachmentSnapshot')||Object.hasOwn(m.selection,'storedAttachmentSnapshot')||
            entries.length!==1)error('ARCHIVE_FORMAT_INVALID','External original requires ordinary export');
        const e=entries[0],file=files.get(path);
        exact(e,['entryId','kind','path','bytes','sha256','formatVersion']);
        exact(choice,['entryId','format','name','byteCount','sha256','parsed','sourceAuthenticated','loadable']);
        if(e.path!==path||e.kind!=='external-original'||e.formatVersion!=='ab2-original-v1'||
            choice.format!==e.formatVersion||choice.entryId!==e.entryId||!uuid(e.entryId)||
            m.entries.filter(other=>other?.entryId===e.entryId).length!==1||
            !externalSaveName(choice.name)||choice.parsed!==false||choice.sourceAuthenticated!==false||
            choice.loadable!==false||!sha(e.sha256)||e.bytes>96*1024*1024)
            error('ARCHIVE_FORMAT_INVALID','Invalid external original binding');
        if(!file||e.bytes!==file.bytes.length||e.sha256!==file.sha256||
            e.bytes!==choice.byteCount||e.sha256!==choice.sha256)
            error('HASH_MISMATCH','External original bytes differ');
        return choice;
    }
    async function inspect(input,budget,options,extract=false){let nestedScope=null,leaveNested=null;try{
        if(options?.loadedArchiveContext!==undefined||options?.loadedArchiveBudget!==undefined){nestedScope=createLoadedArchiveValidationScope(host,options?.loadedArchiveBudget,options?.loadedArchiveContext);leaveNested=nestedScope.enter(input?.length);}
        const descriptors=Object.getOwnPropertyDescriptors(budget||{}),maxMs=descriptors.maxMs?.value,now=()=>host.performance?.now?.()??Date.now(),started=now();
        const check=()=>{nestedScope?.check();if(options?.signal?.aborted)error('CANCELLED','Container inspection cancelled');options?.check?.();if(typeof host.Engine?.isIdle==='function'&&!host.Engine.isIdle())error('OPERATION_BUSY','Game has priority over container inspection');const priority=host.rewindReadPriority;if(priority!==undefined&&priority!==null){if(!priority.ok||priority.value?.version!==1||typeof priority.value.realtimeBusy!=='boolean')error('PRIORITY_UNAVAILABLE','Known readonly rewind priority protocol required');if(priority.value.realtimeBusy)error('OPERATION_BUSY','Realtime recording has priority over container inspection');}if(Number.isSafeInteger(maxMs)&&now()-started>maxMs)error('ARCHIVE_BUDGET_EXCEEDED','Whole container inspection elapsed budget exceeded');};
        // Caller-owned budgets freeze before the first await; archive metadata cannot enlarge admission.
        let attachmentBudget=null;if(options?.attachmentBudgets!==undefined){const reader=createPortableTimelineVerifier(host);try{attachmentBudget=reader.copyBudgets(options.attachmentBudgets);}finally{reader.dispose();}}
        const liveBudget=options?.liveTimelineBudgets===undefined?null:copyLiveTimelineBudgets(options.liveTimelineBudgets);
        const physicalInput=options?.storedAttachmentBudget??attachmentBudget?.snapshot,physicalBudget=physicalInput===undefined?null:copyTimelineSnapshotBudget(raw.nativeData(physicalInput));
        const loadedBudget=options?.loadedLibraryBudgets===undefined?null:raw.parsePlain(raw.stringify(raw.nativeData(options.loadedLibraryBudgets)),65536);
        const parsed=await zip.read(input,budget,{signal:options?.signal,check});check();const files=new Map(parsed.files.map(f=>[f.path,f])),used=new Set(['manifest.json']),decoder=new host.TextDecoder('utf-8',{fatal:true});
        function json(path,limit){const f=files.get(path);if(!f||f.bytes.length>limit)error('ARCHIVE_FORMAT_INVALID','Required JSON entry missing or too large');try{return raw.parsePlain(decoder.decode(f.bytes),limit);}catch(_){error('ARCHIVE_FORMAT_INVALID','Invalid bounded UTF-8 JSON entry');}}
        const m=json('manifest.json',8*1024*1024);exact(m,['packageVersion','producerVersion','createdAt','requestId','selection','completion','coverage','continuity','environment','entries','warnings','missingItems'],m.packageVersion===2?['runtimeLog','historicalSettings']:m.packageVersion===3?['runtimeLogs','historicalSettings']:m.packageVersion===4?['runtimeLogs','historicalSettings','timelineAttachments']:m.packageVersion>=12?[...(m.packageVersion===13?['storedAttachmentSnapshot']:[]),'persistentRuntimeConfigurations','currentSession','loadedLibrary','runtimeLogs','historicalSettings','timelineAttachments','implicitRecords','runtimeConfigurations','liveTimeline','confirmedCollection']:m.packageVersion>=11?['currentSession','loadedLibrary','runtimeLogs','historicalSettings','timelineAttachments','implicitRecords','runtimeConfigurations','liveTimeline','confirmedCollection']:m.packageVersion>=10?['loadedLibrary','runtimeLogs','historicalSettings','timelineAttachments','implicitRecords','runtimeConfigurations','liveTimeline','confirmedCollection']:m.packageVersion>=9?['runtimeLogs','historicalSettings','timelineAttachments','implicitRecords','runtimeConfigurations','liveTimeline','confirmedCollection']:m.packageVersion>=8?['runtimeLogs','historicalSettings','timelineAttachments','implicitRecords','runtimeConfigurations','liveTimeline']:m.packageVersion>=7?['runtimeLogs','historicalSettings','timelineAttachments','implicitRecords','runtimeConfigurations']:m.packageVersion>=5?['runtimeLogs','historicalSettings','timelineAttachments','implicitRecords']:[]);
        if(![1,2,3,4,5,6,7,8,9,10,11,12,13,14,15].includes(m.packageVersion)||!text(m.producerVersion)||!uuid(m.requestId)||!utc(m.createdAt)||!['complete','partial'].includes(m.completion))error('ARCHIVE_FORMAT_INVALID','Unsupported selected-content container');
        exact(m.coverage,['scope','fullClone']);if(m.coverage.scope!=='selected-content'||m.coverage.fullClone!==false)error('ARCHIVE_FORMAT_INVALID','Container coverage claim unsupported');
        exact(m.environment,['gameVersion','engineVersion','loaderVersion']);if(Object.values(m.environment).some(v=>!text(v)))error('ARCHIVE_FORMAT_INVALID','Invalid recorded environment');
        exact(m.selection,['saves','mods'],m.packageVersion===2?['runtimeLog','historicalSettings']:m.packageVersion===3?['runtimeLogs','historicalSettings']:m.packageVersion===4?['runtimeLogs','historicalSettings','timelineAttachments']:m.packageVersion>=12?[...(m.packageVersion===15?['externalOriginal']:[]),...(m.packageVersion>=14?['legacyOriginal','idbOriginals']:[]),...(m.packageVersion===13?['storedAttachmentSnapshot']:[]),'persistentRuntimeConfigurations','currentSession','loadedLibrary','runtimeLogs','historicalSettings','timelineAttachments','implicitRecords','runtimeConfigurations','liveTimeline']:m.packageVersion>=11?['currentSession','loadedLibrary','runtimeLogs','historicalSettings','timelineAttachments','implicitRecords','runtimeConfigurations','liveTimeline']:m.packageVersion>=10?['loadedLibrary','runtimeLogs','historicalSettings','timelineAttachments','implicitRecords','runtimeConfigurations','liveTimeline']:m.packageVersion>=8?['runtimeLogs','historicalSettings','timelineAttachments','implicitRecords','runtimeConfigurations','liveTimeline']:m.packageVersion>=7?['runtimeLogs','historicalSettings','timelineAttachments','implicitRecords','runtimeConfigurations']:m.packageVersion>=5?['runtimeLogs','historicalSettings','timelineAttachments','implicitRecords']:[]);if(m.packageVersion===2&&(!Object.hasOwn(m,'runtimeLog')||typeof m.selection.runtimeLog!=='boolean'||Object.hasOwn(m.selection,'historicalSettings')&&m.selection.historicalSettings!==true))error('ARCHIVE_FORMAT_INVALID','Missing v2 runtime log selection');if(!Array.isArray(m.selection.saves)||!Array.isArray(m.entries)||m.entries.length!==parsed.entryCount-1||!Array.isArray(m.warnings)||!Array.isArray(m.missingItems)||m.missingItems.length>4096)error('ARCHIVE_FORMAT_INVALID','Invalid manifest collections');
        if(m.completion!==(m.missingItems.length?'partial':'complete'))error('ARCHIVE_FORMAT_INVALID','Missing content contradicts completion');
        for(const v of m.missingItems){exact(v,['kind','ref','code']);if(![v.kind,v.ref,v.code].every(text))error('ARCHIVE_FORMAT_INVALID','Invalid missing item');}
        const selection=createFullArchive(host).freeze({requestId:m.requestId,saves:m.selection.saves.map(v=>({...v,...(m.packageVersion>=4&&v.kind==='implicit'?{nativeOnly:true}:{}),text:''})),mods:m.selection.mods,missingPolicy:'stop',continuity:null});
        if(m.selection.saves.some(v=>Object.hasOwn(v,'text')))error('ARCHIVE_FORMAT_INVALID','Unexpected body in selection');
        const key=s=>s.kind==='slot'?s.kind+':'+s.slotRef.backend+':'+s.slotRef.kind+':'+s.slotRef.id:s.kind==='implicit'?s.kind+':'+s.backupId:s.kind;
        const wanted=new Map(selection.saves.map((s,i)=>[key(s),{metadata:m.selection.saves[i],index:i}])),seen=new Set(),ids=new Set(),saves=[],packages=new Map();let modManifest=null,continuityRecord=null,runtimeLog=null,historicalSettings=null,liveFile=null,liveTimeline=null,loadedFile=null,loadedFormat=null,loadedLibrary=null,currentFile=null,currentSession=null,storedAttachmentIndex=null,storedAttachmentSnapshot=null;const storedAttachmentBodies=new Map(),logFiles=new Map(),runtimeLogs=[],logPackets=[],attachmentFiles=new Map(),timelineAttachments=[],recordFiles=new Map(),implicitRecords=[],configurationFiles=new Map(),runtimeConfigurations=[],persistentConfigurationFiles=new Map(),persistentRuntimeConfigurations=[];
        const externalOriginal=verifyExternal(m,files);
        let idbOriginals=null,legacyOriginal=null;
        for(const e of m.entries){check();exact(e,['entryId','kind','path','bytes','sha256','formatVersion'],['historyCount','activeIndex','slotRef','backupId','nativeOnly','profileRef','sourceRevision','provenance',...(m.packageVersion>=7&&['runtime-configuration','persistent-runtime-configuration'].includes(e.kind)?['module']:[])]);
            if(!uuid(e.entryId)||ids.has(e.entryId)||!sha(e.sha256)||!Number.isSafeInteger(e.bytes)||e.bytes<0||used.has(e.path))error('ARCHIVE_FORMAT_INVALID','Duplicate or invalid entry binding');ids.add(e.entryId);
            const f=files.get(e.path);if(!f||f.sha256!==e.sha256||f.bytes.length!==e.bytes)error('HASH_MISMATCH','Declared entry bytes differ');used.add(e.path);
            if(externalOriginal&&e.kind==='external-original'){
                continue; // Already verified as opaque bytes, never decode as a save.
            }else if(m.packageVersion>=14&&e.kind==='legacy-original'){
                exact(e,['entryId','kind','path','bytes','sha256','formatVersion']);
                if(e.path!=='originals/legacy.json'||e.formatVersion!=='ab2-legacy-text-v1'||m.confirmedCollection)
                    error('ARCHIVE_FORMAT_INVALID','Invalid preservation-only legacy entry');
                legacyOriginal=verifyArchiveLegacyCopy(host,decoder.decode(f.bytes),m.missingItems);
                if(!same(legacyOriginal,m.selection.legacyOriginal))error('HASH_MISMATCH','Legacy source differs');
            }else if(m.packageVersion>=14&&e.kind==='idb-originals'){
                exact(e,['entryId','kind','path','bytes','sha256','formatVersion','sourceRevision']);
                if(e.path!=='originals/idb.json'||e.formatVersion!=='ab2-idb-copy-v1'||m.confirmedCollection)
                    error('ARCHIVE_FORMAT_INVALID','Invalid preservation-only entry');
                idbOriginals=await verifyArchiveIDBCopy(host,decoder.decode(f.bytes),m.missingItems,selection.saves);
                if(!same(idbOriginals.ids,m.selection.idbOriginals)||idbOriginals.sha256!==e.sourceRevision)
                    error('HASH_MISMATCH','Original IDB source differs');
            }else if(['current-save','slot-save','implicit-save'].includes(e.kind)){
                const kind=e.kind.slice(0,-5),expected=(kind==='implicit'?'implicit/':kind==='slot'?'saves/slots/':'saves/current/')+e.entryId+'.save';
                if(e.path!==expected||e.formatVersion!=='dol-native-save-v1'||Object.hasOwn(e,'provenance'))error('ARCHIVE_FORMAT_INVALID','Save entry path or format differs');
                const metadata={kind};for(const k of ['slotRef','backupId','nativeOnly','profileRef','sourceRevision'])if(Object.hasOwn(e,k))metadata[k]=e[k];
                const selected=wanted.get(key(metadata));if(!selected||seen.has(key(metadata))||Object.keys(selected.metadata).length!==Object.keys(metadata).length||Object.keys(metadata).some(k=>!same(metadata[k],selected.metadata[k])))error('ARCHIVE_FORMAT_INVALID','Save selection binding differs');
                let normal;try{normal=decoder.decode(f.bytes);}catch(_){error('ARCHIVE_FORMAT_INVALID','Native save text is not UTF-8');}const valid=validator.verifyForArchive(normal);if(!valid.ok)error(valid.code,valid.details?.reason||valid.code);
                if(e.historyCount!==valid.value.summary.historyCount||e.activeIndex!==valid.value.summary.activeIndex)error('HASH_MISMATCH','Native summary differs');seen.add(key(metadata));saves.push({...metadata,text:normal,entryId:e.entryId,sha256:e.sha256});
            }else if(m.packageVersion>=4&&e.kind==='timeline-attachment'){
                exact(e,['entryId','kind','path','bytes','sha256','formatVersion','backupId']);if(!uuid(e.backupId)||attachmentFiles.has(e.backupId)||e.path!=='attachments/'+e.backupId+'.ab2chain.json'||e.formatVersion!=='ab2-normal-timeline-attachment-v1')error('ARCHIVE_FORMAT_INVALID','Unknown selected attachment entry');attachmentFiles.set(e.backupId,{entry:e,wire:decoder.decode(f.bytes)});
            }else if(m.packageVersion===13&&e.kind==='stored-attachment-index'){
                exact(e,['entryId','kind','path','bytes','sha256','formatVersion']);if(storedAttachmentIndex!==null||e.path!=='attachments/stored/index.json'||e.formatVersion!=='ab2-stored-attachment-archive-index-v1')error('ARCHIVE_FORMAT_INVALID','Unknown physical snapshot index entry');if(!physicalBudget)error('REQUEST_INVALID','Caller physical snapshot budget required');storedAttachmentIndex=json(e.path,physicalBudget.maxTableEncodedBytes);
            }else if(m.packageVersion===13&&e.kind==='stored-attachment-body'){
                exact(e,['entryId','kind','path','bytes','sha256','formatVersion','backupId']);if(!uuid(e.backupId)||storedAttachmentBodies.has(e.backupId)||e.path!=='attachments/stored/'+e.backupId+'.ab2chain.json'||e.formatVersion!=='ab2-normal-timeline-attachment-v1')error('ARCHIVE_FORMAT_INVALID','Unknown physical attachment body');storedAttachmentBodies.set(e.backupId,{wire:decoder.decode(f.bytes)});
            }else if(m.packageVersion>=5&&e.kind==='implicit-record'){
                exact(e,['entryId','kind','path','bytes','sha256','formatVersion','backupId']);if(!uuid(e.backupId)||recordFiles.has(e.backupId)||e.path!=='implicit/records/'+e.backupId+'.json'||e.formatVersion!=='ab2-native-backup-record-v1')error('ARCHIVE_FORMAT_INVALID','Unknown normal metadata entry');recordFiles.set(e.backupId,{entry:e,record:json(e.path,65536)});
            }else if(e.kind==='mod-package'){
                exact(e,['entryId','kind','path','bytes','sha256','formatVersion','provenance']);if(e.path!=='mods/packages/'+e.entryId+'.zip'||e.formatVersion!=='zip32-store-utf8-v1'||e.provenance!=='repacked')error('ARCHIVE_FORMAT_INVALID','Unknown mod package binding');packages.set(e.entryId,f);
            }else if(e.kind==='mod-manifest'){
                exact(e,['entryId','kind','path','bytes','sha256','formatVersion']);if(modManifest||e.path!=='mods/manifest.json'||e.formatVersion!=='autobackup-mod-manifest-v1')error('ARCHIVE_FORMAT_INVALID','Unknown mod manifest');modManifest=json(e.path,8*1024*1024);
            }else if(m.packageVersion>=11&&e.kind==='current-session'){
                exact(e,['entryId','kind','path','bytes','sha256','formatVersion']);if(currentFile!==null||e.path!=='state/current.ab2session.json'||e.formatVersion!=='ab2-native-session-v1'||e.bytes>64*1024*1024)error('ARCHIVE_FORMAT_INVALID','Unknown complete current session entry');currentFile=decoder.decode(f.bytes);
            }else if(m.packageVersion>=10&&e.kind==='loaded-library'){
                exact(e,['entryId','kind','path','bytes','sha256','formatVersion']);if(loadedFile!==null||e.path!=='loaded/library.ab2loaded.json'||!['ab2-loaded-library-v1','ab2-loaded-library-v2'].includes(e.formatVersion))error('ARCHIVE_FORMAT_INVALID','Unknown loaded-library entry');loadedFile=decoder.decode(f.bytes);loadedFormat=e.formatVersion;
            }else if(m.packageVersion>=8&&e.kind==='live-timeline'){
                exact(e,['entryId','kind','path','bytes','sha256','formatVersion']);if(liveFile||e.path!=='timeline/current.ab2live.json'||e.formatVersion!=='ab2-live-timeline-v1')error('ARCHIVE_FORMAT_INVALID','Unknown current library entry');liveFile=decoder.decode(f.bytes);
            }else if(m.packageVersion>=12&&e.kind==='persistent-runtime-configuration'){
                exact(e,['entryId','kind','path','bytes','sha256','formatVersion','module']);if(!['backup','rewind'].includes(e.module)||persistentConfigurationFiles.has(e.module)||e.path!=='settings/persistent/'+e.module+'.json'||e.formatVersion!=='ab2-persistent-runtime-configuration-v1')error('ARCHIVE_FORMAT_INVALID','Unknown persistent configuration entry');const p=await createPersistentRuntimeConfigurationCodec(host).verify(decoder.decode(f.bytes),{signal:options?.signal,check});check();if(p.module!==e.module)error('PERSISTENT_SETTINGS_INVALID','Persistent configuration module differs');persistentConfigurationFiles.set(e.module,{packet:p,path:e.path});
            }else if(m.packageVersion>=7&&e.kind==='runtime-configuration'){
                exact(e,['entryId','kind','path','bytes','sha256','formatVersion','module']);if(!['backup','rewind'].includes(e.module)||configurationFiles.has(e.module)||e.path!=='settings/runtime/'+e.module+'.json'||e.formatVersion!=='ab2-runtime-configuration-v1')error('ARCHIVE_FORMAT_INVALID','Unknown module configuration entry');const r=await createRuntimeConfigurationRecord(host).check(json(e.path,65536));check();if(r.module!==e.module||r.environment.namespace!==host.Config?.saves?.id)error('GAME_MISMATCH','Runtime configuration source differs');configurationFiles.set(e.module,{record:r,path:e.path});
            }else if(m.packageVersion>=2&&e.kind==='historical-settings'){
                exact(e,['entryId','kind','path','bytes','sha256','formatVersion']);if(historicalSettings||e.path!=='settings/historical.json'||e.formatVersion!=='ab2-historical-settings-record-v1-v2')error('ARCHIVE_FORMAT_INVALID','Unknown historical settings entry');historicalSettings=await createHistoricalSettingsRecord(host).check(json(e.path,65536),host.Config?.saves?.id);check();
            }else if(m.packageVersion>=2&&['runtime-log','runtime-log-info'].includes(e.kind)){
                exact(e,['entryId','kind','path','bytes','sha256','formatVersion']);const body=e.kind==='runtime-log',match=/^logs\/(backup|rewind)\.(jsonl|json)$/.exec(e.path);if(!match||match[2]!== (body?'jsonl':'json')||e.formatVersion!==(body?'ab2-runtime-log-jsonl-v1':'ab2-runtime-log-info-v1')||e.bytes>(body?16777216:16384))error('ARCHIVE_FORMAT_INVALID','Unknown module log entry');const module=match[1],pair=logFiles.get(module)||{};if(Object.hasOwn(pair,body?'text':'info'))error('ARCHIVE_FORMAT_INVALID','Duplicate module log body or descriptor');if(body)pair.text=decoder.decode(f.bytes);else pair.info=json(e.path,16384);logFiles.set(module,pair);
            }else if(e.kind==='continuity'){
                exact(e,['entryId','kind','path','bytes','sha256','formatVersion']);if(continuityRecord||e.path!=='state/continuity.json'||e.formatVersion!=='autobackup-continuity-v1')error('ARCHIVE_FORMAT_INVALID','Unknown continuity entry');continuityRecord=continuity.freeze(json(e.path,16384));
            }else error('ARCHIVE_FORMAT_INVALID','Unsupported selected-content entry kind');
        }
        async function readLog(meta,module){const pair=logFiles.get(module);if(!['backup','rewind'].includes(module)||!pair||meta.state!=='included'||meta.path!=='logs/'+module+'.jsonl'||meta.descriptorPath!=='logs/'+module+'.json'||typeof pair.text!=='string'||!pair.info||Object.hasOwn(pair.info,'text'))error('ARCHIVE_FORMAT_INVALID','Runtime log coverage differs');const checked=await createArchiveLogContent(host).verify({...pair.info,text:pair.text},{signal:options?.signal,check});if(checked.content.scope.split('|')[0]!==module)error('ARCHIVE_FORMAT_INVALID','Log module paths differ from verified scope');const value={...checked.content,recordsVerified:true,sourceAuthenticated:false,durableOriginAuthenticated:false};runtimeLogs.push(value);logPackets.push(checked.content);return value;}
        if(m.packageVersion===2){exact(m.runtimeLog,['state','path','descriptorPath']);if(m.selection.runtimeLog){const match=/^logs\/(backup|rewind)\.jsonl$/.exec(m.runtimeLog.path);runtimeLog=await readLog(m.runtimeLog,match?.[1]);if(logFiles.size!==1)error('ARCHIVE_FORMAT_INVALID','Undeclared module logs');}else if(m.runtimeLog.state!=='not-provided'||m.runtimeLog.path!==null||m.runtimeLog.descriptorPath!==null||logFiles.size)error('ARCHIVE_FORMAT_INVALID','Unselected runtime log present');}
        if(m.packageVersion===3||m.packageVersion>=4&&Object.hasOwn(m.selection,'runtimeLogs')){
            const modules=m.selection.runtimeLogs;if(!Array.isArray(modules)||modules.length<1||modules.length>2||new Set(modules).size!==modules.length||modules.some(v=>!['backup','rewind'].includes(v)))error('ARCHIVE_FORMAT_INVALID','Known unique selected log modules required');exact(m.runtimeLogs,['state','entries','budget','totalEntries','totalBytes']);const set=m.runtimeLogs;
            if(set.state!=='included'||!Array.isArray(set.entries)||set.entries.length!==modules.length||logFiles.size!==modules.length)error('ARCHIVE_FORMAT_INVALID','Module log set coverage differs');
            for(let i=0;i<modules.length;i++){const meta=set.entries[i];exact(meta,['module','scope','state','path','descriptorPath']);if(meta.module!==modules[i])error('ARCHIVE_FORMAT_INVALID','Selected module order differs');const value=await readLog(meta,meta.module);if(meta.scope!==value.scope)error('ARCHIVE_FORMAT_INVALID','Declared module source differs');}
            const verified=createArchiveLogSet(host).freeze(logPackets,set.budget);if(!same(verified.budget,set.budget)||set.totalEntries!==verified.entries||set.totalBytes!==verified.byteCount)error('ARCHIVE_FORMAT_INVALID','Combined log budget or totals differ');
        }
        if(m.packageVersion>=4){
            if(!Object.hasOwn(m.selection,'runtimeLogs')&&(logFiles.size||Object.hasOwn(m,'runtimeLogs')))error('ARCHIVE_FORMAT_INVALID','Undeclared module log set');
            if(m.packageVersion===4||Object.hasOwn(m.selection,'timelineAttachments')){
            const selected=m.selection.timelineAttachments;exact(m.timelineAttachments,['state','coverage','entries']);const set=m.timelineAttachments;if(!Array.isArray(selected)||!selected.length||selected.some(v=>!uuid(v))||new Set(selected).size!==selected.length||set.state!=='included'||set.coverage!=='selected-implicit-attachments'||!Array.isArray(set.entries)||set.entries.length!==selected.length||attachmentFiles.size!==selected.length)error('ARCHIVE_FORMAT_INVALID','Selected attachment coverage differs');
            if(!attachmentBudget)error('REQUEST_INVALID','Explicit caller attachment budgets required');const reader=createPortableTimelineVerifier(host,check);try{for(let i=0;i<selected.length;i++){check();const meta=set.entries[i];exact(meta,['backupId','path','normalEntryId','normalSha256','recordSha256','normalCapturedAt','normalStoredAt','chainCutoffAt','counts'],m.packageVersion>=6?['storedRecord']:[]);const file=attachmentFiles.get(selected[i]),normal=saves.find(s=>s.kind==='implicit'&&s.backupId===selected[i]);if(meta.backupId!==selected[i]||!file||meta.path!==file.entry.path||!normal||normal.nativeOnly!==false||meta.normalEntryId!==normal.entryId||meta.normalSha256!==normal.sha256)error('ARCHIVE_FORMAT_INVALID','Attachment normal entry binding differs');const r=await reader.verify(file.wire,normal.text,attachmentBudget,{signal:options?.signal});if(!r.ok)error(r.code,r.details?.reason||r.code);check();const p=r.value;if(p.normal.backupId!==normal.backupId||p.normal.payloadSha256!==normal.sha256||['recordSha256','normalCapturedAt','normalStoredAt','chainCutoffAt','counts'].some(k=>!same(meta[k],p[k])))error('ARCHIVE_FORMAT_INVALID','Attachment proof facts differ');const storedRecord=Object.hasOwn(meta,'storedRecord')?await createStoredAttachmentRecord(host).verify(meta.storedRecord,file.wire,p.normal,{signal:options?.signal,check}):null;timelineAttachments.push({...p,...(storedRecord?{storedRecord}:{}),backupId:meta.backupId,normalEntryId:normal.entryId,wire:file.wire});}}finally{reader.dispose();}
            for(const normal of m.selection.saves.filter(s=>s.kind==='implicit'))if(typeof normal.nativeOnly!=='boolean'||normal.nativeOnly!==!selected.includes(normal.backupId))error('ARCHIVE_FORMAT_INVALID','Implicit native-only declaration differs from attachment selection');
            }else{if(attachmentFiles.size||Object.hasOwn(m,'timelineAttachments')||m.selection.saves.some(s=>s.kind==='implicit'&&s.nativeOnly!==true))error('ARCHIVE_FORMAT_INVALID','Undeclared attachments');}
        }
        if(m.packageVersion===7||m.packageVersion>=8&&Object.hasOwn(m.selection,'runtimeConfigurations')){const selected=m.selection.runtimeConfigurations,set=m.runtimeConfigurations;exact(set,['state','coverage','entries']);if(!Array.isArray(selected)||!selected.length||selected.length>2||selected.some(v=>!['backup','rewind'].includes(v))||new Set(selected).size!==selected.length||set.state!=='included'||set.coverage!=='implemented-runtime-parameters'||!Array.isArray(set.entries)||set.entries.length!==selected.length||configurationFiles.size!==selected.length)error('ARCHIVE_FORMAT_INVALID','Runtime configuration selection incomplete');for(let i=0;i<selected.length;i++){const meta=set.entries[i];exact(meta,['module','path','recordSha256']);const f=configurationFiles.get(selected[i]);if(!f||meta.module!==selected[i]||meta.path!==f.path||meta.recordSha256!==f.record.recordSha256)error('ARCHIVE_FORMAT_INVALID','Runtime configuration proof differs');runtimeConfigurations.push({record:f.record,coverage:set.coverage,compatible:f.record.environment.gameVersion===host.StartConfig?.version&&f.record.environment.engineVersion===host.engineVersion,settingsApplied:false,sourceAuthenticated:false});}}
        if(m.packageVersion===8||m.packageVersion===9||m.packageVersion>=10&&Object.hasOwn(m.selection,'liveTimeline')){exact(m.liveTimeline,['state','path','scope','recordSha256','chainCutoffAt','snapshotFrozenAt','counts']);const meta=m.liveTimeline;if(m.selection.liveTimeline!==true||!liveFile||meta.state!=='included'||meta.path!=='timeline/current.ab2live.json'||meta.scope!=='all-persisted-timelines-all-branches')error('ARCHIVE_FORMAT_INVALID','Selected current library coverage differs');if(!liveBudget)error('REQUEST_INVALID','Explicit caller liveTimelineBudgets required');const reader=createPortableLiveTimelineVerifier(host,check);try{const r=await reader.verify(liveFile,liveBudget,{signal:options?.signal});if(!r.ok)error(r.code,r.details?.reason||r.code);check();for(const key of ['recordSha256','chainCutoffAt','snapshotFrozenAt','counts','scope'])if(!same(meta[key],r.value[key]))error('ARCHIVE_FORMAT_INVALID','Current library proof differs');liveTimeline=r.value;}finally{reader.dispose();}}
        if(m.packageVersion===10||m.packageVersion>=11&&Object.hasOwn(m.selection,'loadedLibrary')){
            exact(m.loadedLibrary,['state','path','scope','recordSha256','wireSha256','archiveCount','entryCount']);const meta=m.loadedLibrary;
            if(m.selection.loadedLibrary!==true||loadedFile===null||meta.state!=='included'||meta.path!=='loaded/library.ab2loaded.json'||meta.scope!=='all-retained-loaded-archives-and-entries'||!nestedScope||loadedBudget===null)error('REQUEST_INVALID','Explicit caller loaded-library and nested validation budgets required');
            const r=await createLoadedLibraryArchiveVerifier(host).verifySnapshot(loadedFile,loadedBudget,{signal:options?.signal,check,loadedArchiveContext:nestedScope});if(!r.ok)error(r.code,r.details?.reason||r.code);check();
            if((r.value.format||'ab2-loaded-library-v1')!==loadedFormat)error('ARCHIVE_FORMAT_INVALID','Loaded-library declared format differs from body');
            for(const k of ['recordSha256','wireSha256','archiveCount','entryCount'])if(meta[k]!==r.value[k])error('HASH_MISMATCH','Loaded-library manifest binding differs');loadedLibrary={wire:loadedFile,...r.value};
        }
        if(m.packageVersion>=11){for(const [key,present]of [['loadedLibrary',loadedFile!==null],['liveTimeline',liveFile!==null],['currentSession',currentFile!==null]])if(present!==Object.hasOwn(m.selection,key)||present!==Object.hasOwn(m,key))error('ARCHIVE_FORMAT_INVALID','Undeclared optional v11 component');}
        if(m.packageVersion===11||m.packageVersion>=12&&Object.hasOwn(m.selection,'currentSession')){exact(m.currentSession,['state','path','scope','nativeEntryId','nativeSha256','sessionSha256','capturedAt']);const meta=m.currentSession,normal=saves.find(s=>s.kind==='current');if(m.selection.currentSession!==true||currentFile===null||meta.state!=='included'||meta.path!=='state/current.ab2session.json'||meta.scope!=='complete-current-session'||!normal||meta.nativeEntryId!==normal.entryId||meta.nativeSha256!==normal.sha256)error('ARCHIVE_FORMAT_INVALID','Complete current native entry binding differs');const p=await createArchiveCurrentSession(host).verify({wire:currentFile,nativeSha256:meta.nativeSha256,capturedAt:meta.capturedAt},normal.text,{signal:options?.signal,check});check();if(meta.sessionSha256!==p.sessionSha256)error('HASH_MISMATCH','Complete current session checksum differs');currentSession={...p,nativeEntryId:normal.entryId};}
        if(m.packageVersion===12||m.packageVersion>=13&&Object.hasOwn(m.selection,'persistentRuntimeConfigurations')){const selected=m.selection.persistentRuntimeConfigurations,set=m.persistentRuntimeConfigurations;exact(set,['state','scope','entries']);if(!Array.isArray(selected)||!selected.length||selected.length>2||selected.some(v=>!['backup','rewind'].includes(v))||new Set(selected).size!==selected.length||set.state!=='included'||set.scope!=='stored-snapshot-and-activation'||!Array.isArray(set.entries)||set.entries.length!==selected.length||persistentConfigurationFiles.size!==selected.length)error('ARCHIVE_FORMAT_INVALID','Persistent configuration selection differs');for(let i=0;i<selected.length;i++){const meta=set.entries[i];exact(meta,['module','path','recordSha256','wireSha256','storedRows','activeRows']);const f=persistentConfigurationFiles.get(selected[i]);if(!f||meta.module!==selected[i]||meta.path!==f.path||['recordSha256','wireSha256','storedRows','activeRows'].some(k=>meta[k]!==f.packet[k]))error('HASH_MISMATCH','Persistent configuration manifest binding differs');persistentRuntimeConfigurations.push(f.packet);}}
        if(m.packageVersion===6&&!timelineAttachments.some(a=>a.storedRecord))error('ARCHIVE_FORMAT_INVALID','v6 requires stored attachment metadata');
        if(m.packageVersion>=2){if(Object.hasOwn(m.selection,'historicalSettings')&&m.selection.historicalSettings!==true)error('ARCHIVE_FORMAT_INVALID','Unknown settings selection');if(m.selection.historicalSettings){exact(m.historicalSettings,['state','path','coverage']);if(!historicalSettings||m.historicalSettings.state!=='included'||m.historicalSettings.path!=='settings/historical.json'||m.historicalSettings.coverage!=='historical-runtime-only')error('ARCHIVE_FORMAT_INVALID','Settings coverage differs');}else if(historicalSettings||Object.hasOwn(m,'historicalSettings'))error('ARCHIVE_FORMAT_INVALID','Unselected settings present');}
        if(m.packageVersion===5||m.packageVersion>=6&&Object.hasOwn(m.selection,'implicitRecords')){const selected=m.selection.implicitRecords;exact(m.implicitRecords,['state','entries']);const set=m.implicitRecords;if(!Array.isArray(selected)||!selected.length||selected.some(v=>!uuid(v))||new Set(selected).size!==selected.length||set.state!=='included'||!Array.isArray(set.entries)||set.entries.length!==selected.length||recordFiles.size!==selected.length)error('ARCHIVE_FORMAT_INVALID','Selected normal metadata coverage differs');for(let i=0;i<selected.length;i++){check();const meta=set.entries[i];exact(meta,['backupId','path','normalEntryId','normalSha256','recordSha256','revision','pinned','status']);const file=recordFiles.get(selected[i]),normal=saves.find(s=>s.kind==='implicit'&&s.backupId===selected[i]);if(!file||!normal||meta.backupId!==selected[i]||meta.path!==file.entry.path||meta.normalEntryId!==normal.entryId||meta.normalSha256!==normal.sha256)error('ARCHIVE_FORMAT_INVALID','Normal metadata body binding differs');const checked=await createArchiveImplicitRecord(host).verify(file.record,normal.text,{signal:options?.signal,check}),r=checked.record;check();if(r.backupId!==meta.backupId||r.payloadSha256!==normal.sha256||['recordSha256','revision','pinned','status'].some(k=>!same(meta[k],r[k])))error('ARCHIVE_FORMAT_INVALID','Normal metadata proof differs');const side=timelineAttachments.find(a=>a.backupId===r.backupId);if(side&&r.attachmentState==='stored-verified'&&(r.attachmentRef.wireChars!==side.wire.length||r.attachmentRef.wireSha256!==await bytes.sha256(bytes.bytes(side.wire))||r.attachmentRef.attachmentRecordSha256!==(side.storedRecord?.recordSha256||side.recordSha256)))error('HASH_MISMATCH','Stored sidecar reference differs');implicitRecords.push({record:r,normalEntryId:normal.entryId,sourceAuthenticated:false,metadataApplied:false});}}
        if(used.size!==files.size)error('ARCHIVE_FORMAT_INVALID','Undeclared container files');
        for(const [k,w] of wanted)if(!seen.has(k)&&!m.missingItems.some(x=>x.kind==='save'&&x.ref===String(w.index)))error('ARCHIVE_FORMAT_INVALID','Selected save missing without a declared failure');
        exact(m.continuity,['state','path']);if(continuityRecord?m.continuity.state!=='included'||m.continuity.path!=='state/continuity.json':m.continuity.state!=='not-provided'||m.continuity.path!==null)error('ARCHIVE_FORMAT_INVALID','Continuity coverage differs');
        if(m.selection.mods===null){if(modManifest||packages.size)error('ARCHIVE_FORMAT_INVALID','Unselected mod contents');}
        else{
            if(!modManifest)error('ARCHIVE_FORMAT_INVALID','Selected mod manifest absent');const sm=m.selection.mods;exact(sm,['packages','names'],['expectedRevision']);if(typeof sm.packages!=='boolean'||!(sm.names==='all'||Array.isArray(sm.names)&&sm.names.every(text)&&new Set(sm.names).size===sm.names.length))error('ARCHIVE_FORMAT_INVALID','Invalid mod selection');
            const mm=modManifest;exact(mm,['schemaVersion','loaderVersion','revision','completion','entries','missingItems']);if(mm.schemaVersion!==1||mm.loaderVersion!==m.environment.loaderVersion||!text(mm.loaderVersion)||!sha(mm.revision)||!Array.isArray(mm.entries)||mm.entries.length>2048||!Array.isArray(mm.missingItems)||mm.completion!==(mm.missingItems.length?'partial':'complete'))error('ARCHIVE_FORMAT_INVALID','Unknown mod manifest format');
            const names=new Set(),entryIds=new Set(),base=[];let included=0;
            for(let i=0;i<mm.entries.length;i++){check();const e=mm.entries[i];exact(e,['name','version','order','source','metadataStatus','entryId','packageStatus','byteSha256','contentSha256'],['byteCount','packagePath','packageError']);
                if(!text(e.name)||names.has(e.name)||e.order!==i||!text(e.source)||!uuid(e.entryId)||entryIds.has(e.entryId)||!['available','unavailable'].includes(e.metadataStatus)||e.metadataStatus==='available'&&!text(e.version)||e.metadataStatus==='unavailable'&&e.version!==null||e.contentSha256!==null)error('ARCHIVE_FORMAT_INVALID','Invalid ordered mod metadata');names.add(e.name);entryIds.add(e.entryId);base.push({name:e.name,version:e.version,order:e.order,source:e.source,metadataStatus:e.metadataStatus});
                const selected=sm.packages&&(sm.names==='all'||sm.names.includes(e.name));if(!selected&&e.packageStatus!=='not-selected'||selected&&!['repacked','unavailable','incompatible-api'].includes(e.packageStatus))error('ARCHIVE_FORMAT_INVALID','Mod selection contradicts package status');
                if(e.packageStatus==='repacked'){
                    const f=packages.get(e.entryId);if(!f||e.byteSha256!==f.sha256||e.byteCount!==f.bytes.length||e.packagePath!=='mods/packages/'+e.entryId+'.zip')error('HASH_MISMATCH','Mod manifest package binding differs');
                    const inner=await zip.read(f.bytes,budget,{signal:options?.signal,check});check();const boot=inner.files.find(f=>f.path==='boot.json');if(!boot||boot.bytes.length>1048576)error('ARCHIVE_FORMAT_INVALID','Mod boot manifest missing');const b=raw.parsePlain(decoder.decode(boot.bytes),1048576);if(b.name!==e.name||b.version!==e.version)error('HASH_MISMATCH','Mod body identity differs');included++;
                }else if(packages.has(e.entryId)||e.byteSha256!==null||Object.hasOwn(e,'packagePath')||Object.hasOwn(e,'byteCount'))error('ARCHIVE_FORMAT_INVALID','Unexpected unselected mod package');
                if(e.metadataStatus==='unavailable'&&!mm.missingItems.some(x=>x.kind==='mod-metadata'&&x.name===e.name&&x.order===i)||selected&&e.packageStatus!=='repacked'&&!mm.missingItems.some(x=>x.kind==='mod-package'&&x.name===e.name&&x.order===i&&x.code===e.packageError))error('ARCHIVE_FORMAT_INVALID','Undeclared mod failure');
            }
            if(included!==packages.size||Array.isArray(sm.names)&&sm.names.some(n=>!names.has(n))||sm.expectedRevision!==undefined&&sm.expectedRevision!==mm.revision)error('ARCHIVE_FORMAT_INVALID','Mod set differs from selection');
            if(await bytes.sha256(bytes.bytes(raw.stringify({loaderVersion:mm.loaderVersion,entries:base})))!==mm.revision)error('HASH_MISMATCH','Ordered mod inventory checksum differs');check();
            for(const v of mm.missingItems)if(!m.missingItems.some(x=>x.kind===v.kind&&x.ref===v.name&&x.code===v.code))error('ARCHIVE_FORMAT_INVALID','Outer manifest omits mod failures');
        }
        if(m.packageVersion>=14&&(!externalOriginal&&!idbOriginals&&!legacyOriginal||
            !!idbOriginals!==Object.hasOwn(m.selection,'idbOriginals')||!!legacyOriginal!==Object.hasOwn(m.selection,'legacyOriginal')))
            error('ARCHIVE_FORMAT_INVALID','Missing preservation entry');
        if(m.packageVersion>=13){for(const [key,present]of [['timelineAttachments',attachmentFiles.size>0],['implicitRecords',recordFiles.size>0],['runtimeConfigurations',configurationFiles.size>0],['persistentRuntimeConfigurations',persistentConfigurationFiles.size>0],['runtimeLogs',logFiles.size>0]])if(present!==Object.hasOwn(m.selection,key)||present!==Object.hasOwn(m,key))error('ARCHIVE_FORMAT_INVALID','Undeclared optional v13 component');}
        if(m.packageVersion===13){if(m.selection.storedAttachmentSnapshot!==true||!m.storedAttachmentSnapshot||!storedAttachmentIndex)error('ARCHIVE_FORMAT_INVALID','Required physical snapshot selection missing');storedAttachmentSnapshot=await createArchiveStoredAttachmentSnapshot(host).unpack(storedAttachmentIndex,m.storedAttachmentSnapshot,timelineAttachments,storedAttachmentBodies,physicalBudget,m.environment,{signal:options?.signal,check},implicitRecords);check();}
        let confirmedCollection=null;if(m.packageVersion===9||m.packageVersion>=10&&Object.hasOwn(m,'confirmedCollection')){confirmedCollection=await createConfirmedCollectionReceipt(host).verify(m,m.confirmedCollection,implicitRecords,logPackets,storedAttachmentSnapshot);check();}
        check();
        if(extract){
            if(!externalOriginal)error('MISSING_CONTENT','No external original in this archive');
            const file=files.get('originals/external.bin');
            const copy=await prepareOriginalBlob(host,new host.Blob([file.bytes]),
                {signal:options?.signal},externalOriginal.name);
            check();
            if(!copy.ok)return copy;
            if(copy.value.receipt.sha256!==externalOriginal.sha256)error('HASH_MISMATCH','Extracted original differs');
            return ok({...copy.value,archiveSha256:parsed.sha256,loadable:false,stateApplied:false,persistentDataWritten:false});
        }
        return ok({manifest:m,...(externalOriginal?{externalOriginal}:{}),sha256:parsed.sha256,byteCount:parsed.byteCount,saves,...(legacyOriginal?{legacyOriginal}:{}),...(idbOriginals?{idbOriginals}:{}),modManifest,runtimeLog,runtimeLogs,runtimeConfigurations,persistentRuntimeConfigurations,liveTimeline,timelineAttachments,implicitRecords,historicalSettings:historicalSettings?{record:historicalSettings,coverage:'historical-runtime-only',compatible:historicalSettings.environment.gameVersion===host.StartConfig?.version&&historicalSettings.environment.engineVersion===host.engineVersion,settingsApplied:false,sourceAuthenticated:false}:null,continuity:continuityRecord,contentVerified:true,confirmedCollection,loadedLibrary,currentSession,...(storedAttachmentSnapshot?{storedAttachmentSnapshot}:{}),compatibility:{gameVersion:m.environment.gameVersion===host.StartConfig?.version,engineVersion:m.environment.engineVersion===host.engineVersion,loaderVersion:m.environment.loaderVersion===host.modUtils?.version},sourceAuthenticated:false,fullGameClone:false,persistentDataWritten:false,stateApplied:false,settingsApplied:false,modsInstalled:false});
    }catch(e){return failure(typeof e.code==='string'?e.code:'ARCHIVE_FORMAT_INVALID','inspect-full-archive',{reason:e.message,partialResultReturned:false,persistentDataWritten:false,stateApplied:false,fullGameClone:false});}finally{leaveNested?.();}}
    async function inspectPartial(input,budget,options){
        try{
            const started=Date.now(),maxMs=Object.getOwnPropertyDescriptor(budget||{},'maxMs')?.value;
            const check=()=>{
                if(options?.signal?.aborted)error('CANCELLED','Partial inspection cancelled');
                options?.check?.();
                if(host.Engine?.isIdle&&!host.Engine.isIdle())error('OPERATION_BUSY','Game has priority');
                if(Date.now()-started>maxMs)error('ZIP_BUDGET_EXCEEDED','Partial inspection timed out');
            };
            const byteCount=input?.length;
            const parsed=await zip.readPartial(input,budget,{signal:options?.signal,check});
            const files=new Map(parsed.files.map(f=>[f.path,f])),decoder=new host.TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
            const manifest=files.get('manifest.json');
            if(!manifest||manifest.bytes.length>8388608)error('ARCHIVE_FORMAT_INVALID','Missing or oversized manifest');
            const m=raw.parsePlain(decoder.decode(manifest.bytes),8388608);
            if(!Number.isInteger(m.packageVersion)||m.packageVersion<1||m.packageVersion>15||
                (m.packageVersion===14&&(!Array.isArray(m.entries)||!m.entries.some(e=>
                    e?.kind==='idb-originals'&&e.path==='originals/idb.json'&&Array.isArray(m.selection?.idbOriginals)&&m.selection.idbOriginals.length||
                    e?.kind==='legacy-original'&&e.path==='originals/legacy.json'&&m.selection?.legacyOriginal?.loadable===false)))||
                !uuid(m.requestId)||!text(m.producerVersion)||m.coverage?.scope!=='selected-content'||
                !Array.isArray(m.entries)||!Array.isArray(m.selection?.saves)||m.entries.length>4096||m.selection.saves.length>4096)
                error('ARCHIVE_FORMAT_INVALID','Unrecognized AutoBackup container');
            const externalOriginal=verifyExternal(m,files);
            const problems=parsed.problems.slice(),saves=[],paths=new Map(),ids=new Map();
            const count=(map,k)=>map.set(k,(map.get(k)||0)+1);
            for(const e of m.entries){count(paths,e?.path);count(ids,e?.entryId);}
            const selected=new Map(),matched=new Set();
            const identity=v=>v?.kind==='slot'?['slot',v.slotRef?.backend,v.slotRef?.kind,v.slotRef?.id]:
                v?.kind==='implicit'?['implicit',v.backupId]:[v?.kind];
            for(const v of m.selection.saves){
                const k=raw.stringify(identity(v));
                selected.set(k,selected.has(k)?null:v);
            }
            function equalMetadata(a,b){
                if(a===b)return true;
                if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)||Array.isArray(b))return false;
                return Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&a[k]===b[k]);
            }
            const sourceCounts=new Map(),builder=createFullArchive(host);
            for(const e of m.entries)if(['current-save','slot-save','implicit-save'].includes(e?.kind))
                count(sourceCounts,raw.stringify(identity({...e,kind:e.kind.slice(0,-5)})));
            for(const e of m.entries){
                check();
                const path=e?.path,f=files.get(path);
                const problem=code=>problems.push({path:typeof path==='string'?path:null,code});
                if(!uuid(e?.entryId)||ids.get(e.entryId)!==1||paths.get(path)!==1){problem('ARCHIVE_FORMAT_INVALID');continue;}
                if(!f||f.sha256!==e.sha256||f.bytes.length!==e.bytes){problem(f?'HASH_MISMATCH':'MISSING_ENTRY');continue;}
                if(!['current-save','slot-save','implicit-save'].includes(e.kind))continue;
                const kind=e.kind.slice(0,-5),metadata={kind};
                for(const k of ['slotRef','backupId','nativeOnly','profileRef','sourceRevision'])if(Object.hasOwn(e,k))metadata[k]=e[k];
                const key=raw.stringify(identity(metadata)),choice=selected.get(key);
                const expected=(kind==='implicit'?'implicit/':kind==='slot'?'saves/slots/':'saves/current/')+e.entryId+'.save';
                if(path!==expected||e.formatVersion!=='dol-native-save-v1'||!choice||sourceCounts.get(key)!==1||matched.has(key)||
                    Object.keys(choice).length!==Object.keys(metadata).length||Object.keys(metadata).some(k=>!equalMetadata(choice[k],metadata[k]))){
                    problem('SAVE_BINDING_INVALID');continue;
                }
                try{
                    if(kind==='implicit'&&typeof metadata.nativeOnly!=='boolean')throw Error();
                    builder.freeze({requestId:m.requestId,mods:null,missingPolicy:'stop',
                        saves:[{...metadata,text:'',...(kind==='implicit'?{nativeOnly:true}:{})}]});
                }catch(_){problem('SAVE_BINDING_INVALID');continue;}
                let normal;
                try{normal=decoder.decode(f.bytes);}catch(_){problem('SAVE_FORMAT_INVALID');continue;}
                const valid=validator.verifyForArchive(normal);
                if(!valid.ok){problem(valid.code);continue;}
                const {summary,nativeEnvelope}=valid.value;
                if(e.historyCount!==summary.historyCount||e.activeIndex!==summary.activeIndex){problem('HASH_MISMATCH');continue;}
                if(nativeEnvelope.state.loadedVersion!==dolTarget.gameVersion||host.StartConfig?.version!==dolTarget.gameVersion){
                    problem('ENVIRONMENT_MISMATCH');continue;
                }
                matched.add(key);
                saves.push({...metadata,text:normal,entryId:e.entryId,sha256:e.sha256});
            }
            for(const key of selected.keys())if(!matched.has(key))problems.push({code:'SELECTION_UNAVAILABLE',key});
            check();
            return ok({sha256:parsed.sha256,byteCount,packageVersion:m.packageVersion,saves,problems,...(externalOriginal?{externalOriginal}:{}),
                missingItems:Array.isArray(m.missingItems)?m.missingItems:[],originalRetainable:true,loadVerified:false,
                sourceAuthenticated:false,fullGameClone:false,stateApplied:false,persistentDataWritten:false});
        }catch(e){return failure(typeof e.code==='string'?e.code:'ARCHIVE_FORMAT_INVALID','inspect-partial-archive',
            {reason:e.message,persistentDataWritten:false,stateApplied:false});}
    }
    return Object.freeze({inspect,inspectPartial});
}
