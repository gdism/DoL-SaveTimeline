// Target-owned isolated checks, using the explicitly selected DoL Dev Tools CDP transport.
// Only a new browser profile + randomized localhost origin; no real player profile.
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const { spawn } = require('node:child_process');
const { createHash, randomUUID } = require('node:crypto');
const [gameArg, buildArg, outArg, toolArg] = process.argv.slice(2);
const cloneDataSourceArg=process.argv.find(v=>v.startsWith('--clone-data-source='));
const currentSessionSourceArg=process.argv.find(v=>v.startsWith('--current-session-source='));
const storedAttachmentImportArg=process.argv.find(v=>v.startsWith('--stored-attachment-import-source='));
const archiveLoadedSourceArg=process.argv.find(v=>v.startsWith('--archive-loaded-source='));
const loadedLibrarySourceArg=process.argv.find(v=>v.startsWith('--loaded-library-source='));
const cloneProtectionSourceArg=process.argv.find(v=>v.startsWith('--clone-protection-source='));
const cloneProtectionNormalsArg=process.argv.find(v=>v.startsWith('--clone-protection-normals='));
const logImportSourceArg=process.argv.find(v=>v.startsWith('--import-operation-logs='));
const normalLibrarySourceArg=process.argv.find(v=>v.startsWith('--import-normal-library='));
const inspectCloneCaseArg=process.argv.find(v=>v.startsWith('--inspect-clone-content='));
const exerciseNativeSlotDeferred=process.argv.includes('--native-slot-deferred');
const exercisePlayerPreheat = process.argv.includes('--player-preheat');
const exerciseWindowPressure = process.argv.includes('--window-pressure');
const exerciseWindowPreheat = process.argv.includes('--window-preheat');
const exercisePreheatPriority = process.argv.includes('--preheat-priority');
const exerciseTimelinePreheat = process.argv.includes('--timeline-preheat') || exercisePreheatPriority || exerciseWindowPreheat;
const exerciseTimelineAdjacent = process.argv.includes('--timeline-adjacent') || exerciseTimelinePreheat;
const exerciseTimelineCatalog = process.argv.includes('--timeline-catalog') || exerciseTimelineAdjacent || exerciseWindowPressure || exercisePlayerPreheat;
const exerciseWarmRestore = process.argv.includes('--warm-restore');
const exerciseLongerRestore = process.argv.includes('--longer-restore');
const exerciseTimelineNavigation = process.argv.includes('--timeline-navigation');
const exerciseRestoreUI = process.argv.includes('--restore-ui') || exerciseTimelineNavigation || exerciseLongerRestore || exerciseWarmRestore;
const exerciseLongRestore = process.argv.includes('--long-restore') || exerciseRestoreUI;
const exerciseDefaultAnchors = process.argv.includes('--default-anchors');
const exercisePeriodicAnchors = process.argv.includes('--periodic-anchors') || exerciseDefaultAnchors;
const exerciseTimelineAudit = process.argv.includes('--timeline-operation-audit');
const exerciseImportedRestore = process.argv.includes('--imported-restore') || exerciseTimelineAudit;
const exerciseTimelineImport = process.argv.includes('--timeline-import') || exerciseImportedRestore;
const exerciseTimelineArchive = process.argv.includes('--timeline-archive');
const exerciseNormalCompletion = process.argv.includes('--normal-completion');
const exerciseStoredDownload = process.argv.includes('--stored-download');
const exerciseStoredArchive = process.argv.includes('--stored-archive') || exerciseStoredDownload;
const exerciseAttachmentPersistence = process.argv.includes('--attachment-persistence') || exerciseStoredArchive || exerciseNormalCompletion;
const logBudgetMetricsOnly=process.argv.includes('--log-budget-boundary-metrics');
const exerciseLogBudgetBoundary=process.argv.includes('--log-budget-boundary') || logBudgetMetricsOnly;
const exerciseFullStoredRecords=process.argv.includes('--full-stored-records');
const exerciseFullChainRecords=process.argv.includes('--full-chain-records') || exerciseFullStoredRecords;
const exerciseFullChainContainer = process.argv.includes('--full-chain-container') || exerciseFullChainRecords;
const exerciseContentCollection=process.argv.includes('--content-collection');
const exerciseRewindExportBridge=process.argv.includes('--rewind-export-bridge');
const exerciseCoordinatedContent=process.argv.includes('--coordinated-content');
const exerciseCollectStored=process.argv.includes('--collect-stored')||exerciseCoordinatedContent;
const exerciseBackupStoredRead=process.argv.includes('--backup-stored-read')||exerciseCollectStored;
const inspectLiveCaseArg=process.argv.find(v=>v.startsWith('--inspect-live-container='));
const inspectChainCaseArg=process.argv.find(v=>v.startsWith('--inspect-chain-container='));
const exerciseTimelineAttachment = exerciseFullChainContainer || process.argv.includes('--timeline-attachment') || exerciseAttachmentPersistence || exerciseTimelineArchive || exerciseTimelineImport;
const exerciseFrozenTimeline = process.argv.includes('--frozen-timeline');
const exerciseTableSnapshot = process.argv.includes('--table-snapshot');
const exerciseHealthyLoad = process.argv.includes('--healthy-load');
const exerciseNativeBaseline = process.argv.includes('--native-baseline');
const exerciseSustained = process.argv.includes('--sustained-recording');
const exerciseLongChain = process.argv.includes('--long-chain') || exercisePeriodicAnchors || exerciseSustained || exerciseNativeBaseline || exerciseHealthyLoad || exerciseTableSnapshot || exerciseFrozenTimeline || exerciseTimelineAttachment;
const exerciseRuntimeJSONL = process.argv.includes('--runtime-jsonl');
const exerciseRuntimeDiagnostics = process.argv.includes('--runtime-diagnostics') || exerciseRuntimeJSONL;
const exerciseHistoricalScope = process.argv.includes('--historical-scope');
const exerciseAutomaticHistorical = process.argv.includes('--automatic-historical') || exerciseHistoricalScope;
const exerciseDefaultHistorical = process.argv.includes('--default-historical');
const exerciseHistoricalBackground = process.argv.includes('--historical-background') || exerciseAutomaticHistorical || exerciseDefaultHistorical;
const exerciseHistoricalPacing = process.argv.includes('--historical-pacing');
const exerciseHistoricalSourceReuse = process.argv.includes('--historical-source-reuse');
const exerciseHistoricalSourceProof = process.argv.includes('--historical-source-proof') || exerciseHistoricalSourceReuse;
const exerciseHistoricalSourceRecords = process.argv.includes('--historical-source-records') || exerciseHistoricalSourceProof;
const exerciseConfigurationApply = process.argv.includes('--configuration-apply');
const exerciseHistoricalConfiguration = process.argv.includes('--historical-configuration') || exerciseConfigurationApply;
const exerciseInventoryScale = process.argv.includes('--inventory-scale');
const exerciseInventoryHistoryExtraction = process.argv.includes('--inventory-history-extraction') || exerciseHistoricalSourceRecords || exerciseHistoricalPacing || exerciseInventoryScale || exerciseHistoricalConfiguration;
const exerciseHistoryInventoryDiff = process.argv.includes('--history-inventory-diff');
const exerciseHistoryInventory = process.argv.includes('--history-inventory');
const exerciseHistoryBatch = process.argv.includes('--history-batch');
const exerciseReverseSplitModules = process.argv.includes('--split-modules-reverse');
const exerciseSplitModules = process.argv.includes('--split-modules') || exerciseReverseSplitModules;
const exerciseBodyCancel = process.argv.includes('--body-cancel');
const exerciseImplicitHistory = process.argv.includes('--implicit-history') || exerciseBodyCancel || exerciseSplitModules;
const exerciseAtomicCutoff = process.argv.includes('--atomic-cutoff');
const exerciseRecordingFrontier = process.argv.includes('--recording-frontier');
const exerciseHealthyNativeSave = process.argv.includes('--healthy-native-save');
const exerciseCaptureVersion = process.argv.includes('--capture-version');
const exerciseSlots = process.argv.includes('--slots');
const exerciseLibrary = process.argv.includes('--library');
const exerciseManual = process.argv.includes('--manual');
const exerciseQuery = process.argv.includes('--query');
const exerciseFirstExportState = process.argv.includes('--first-export-state');
const exerciseAllNativeUI = process.argv.includes('--all-native-ui');
const exerciseAllNativeRecords = process.argv.includes('--all-native-records');
const exerciseAllNative = process.argv.includes('--all-native') || exerciseAllNativeUI || exerciseAllNativeRecords;
const exerciseDelete = process.argv.includes('--delete-single');
const exerciseDeleteBatchUI = process.argv.includes('--delete-batch-ui');
const exerciseDeleteBatch = process.argv.includes('--delete-batch') || exerciseDeleteBatchUI;
const reuseTestProfiles = process.argv.includes('--reuse-test-profiles');
const reuseGameInput = process.argv.includes('--reuse-game-input');
const backupProfilesOnly = process.argv.includes('--backup-profiles-only');
const exercisePin = process.argv.includes('--pin') || exerciseLibrary;
const exerciseRepository = process.argv.includes('--repository') || exercisePin;
const exerciseMods = process.argv.includes('--mods');
const exerciseArchiveMultiLog = process.argv.includes('--archive-multi-log');
const exerciseArchiveSettings = process.argv.includes('--archive-settings');
const exerciseArchiveLog = process.argv.includes('--archive-log') || exerciseArchiveSettings || exerciseArchiveMultiLog;
const exerciseArchive = process.argv.includes('--archive') || exerciseArchiveLog;
const exerciseCurrent = process.argv.includes('--current');
const exerciseUI = process.argv.includes('--ui') || exerciseCurrent;
const exerciseMomentCodec = process.argv.includes('--moment-codec');
const exerciseSessionSnapshot = process.argv.includes('--session-snapshot');
const exerciseCoreP1 = process.argv.includes('--core-p1') || exerciseMomentCodec || exerciseSessionSnapshot;
const exerciseOperationCoordinator = process.argv.includes('--operation-coordinator');
const exerciseRecoverySafety = process.argv.includes('--recovery-safety');
const exerciseRestoreSemantics = process.argv.includes('--restore-semantics');
const exerciseArchiveNativeRestore = process.argv.includes('--archive-native-restore');
const exerciseNativeSaveRestoreUI = process.argv.includes('--native-save-restore-ui');
const exerciseNativeSaveRestore = process.argv.includes('--legacy-migration') || process.argv.includes('--native-save-restore') || exerciseNativeSaveRestoreUI || exerciseArchiveNativeRestore;
const exerciseSessionRestore = process.argv.includes('--session-restore') || exerciseNativeSaveRestore;
const exerciseMomentDelta = process.argv.includes('--moment-delta');
const exerciseWindowCache = process.argv.includes('--window-cache');
const exerciseCacheGeneration = process.argv.includes('--cache-generation') || exerciseWindowCache;
const exerciseTimeline = process.argv.includes('--timeline') || exerciseCacheGeneration;
const exerciseTimelineFork = process.argv.includes('--timeline-fork');
const exerciseTimelineRecorder = process.argv.includes('--timeline-recorder');
const exerciseEntryReplay = process.argv.includes('--entry-replay');
const exerciseReplayContext = process.argv.includes('--replay-context');
const exerciseTimelineContext = process.argv.includes('--timeline-context');
const exerciseReplayWindow = process.argv.includes('--replay-window');
const exerciseEntryRestore = process.argv.includes('--timeline-restore');
const exerciseHistoryParallel = process.argv.includes('--history-parallel');
const exerciseSealedBatches = process.argv.includes('--sealed-batches');
const exerciseNativeSourceBoundaries = process.argv.includes('--native-source-boundaries');
const exerciseNativeBoundaryStart = process.argv.includes('--native-boundary-start');
const exerciseLegacyLoad = process.argv.includes('--legacy-load');
const exerciseNativeLoadCompatibility = process.argv.includes('--native-load-compatibility') || exerciseLegacyLoad;
const exerciseSlotHistory = process.argv.includes('--slot-history') || exerciseNativeLoadCompatibility;
const exerciseNativeHistory = process.argv.includes('--native-history');
const exerciseHistoricalWindow = process.argv.includes('--historical-window');
const exerciseAutomaticQueues = process.argv.includes('--automatic-queues');
const exerciseAutomaticStartup = process.argv.includes('--automatic-startup');
const exerciseArmedController = process.argv.includes('--armed-controller');
const exerciseSourceController = process.argv.includes('--source-controller');
const exerciseNativeDependency = process.argv.includes('--native-dependency');
const exerciseNativeNavigation = process.argv.includes('--native-navigation');
const exerciseSealedHeadRelease = process.argv.includes('--sealed-head-release');
const game = path.resolve(gameArg), build = path.resolve(buildArg), out = path.resolve(outArg);
const tool = path.resolve(toolArg);
const { connect, targets } = require(path.join(tool, 'scripts/lib/cdp.cjs'));
const browserFile = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const workspace = path.resolve(__dirname, '../..');
const relative = path.relative(workspace, out);
if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('Output must be inside this task workspace');
if (fs.existsSync(out)) throw new Error('Refusing existing output');
fs.mkdirSync(out, { recursive: true });
function builtScript(root,profile){
    const folder=path.join(root,profile);
    const declared=JSON.parse(fs.readFileSync(path.join(folder,'boot.json'),'utf8')).scriptFileList;
    const expected='script/AutoBackup2-'+profile+'.js';
    if(declared?.length!==1||declared[0]!==expected)throw Error('Unexpected boot script for '+profile);
    const file=path.join(folder,expected);
    if(fs.existsSync(file))return fs.readFileSync(file);
    // Old evidence directories stored the same bytes under a different filename.
    const proof=JSON.parse(fs.readFileSync(path.join(root,'build-report.json'),'utf8')).find(v=>v.profile===profile);
    const bytes=fs.readFileSync(path.join(folder,'script/entry.js'));
    if(proof?.scriptSha256!==digest(bytes))throw Error('Legacy build source differs');
    return bytes;
}
const digest = value => createHash('sha256').update(value).digest('hex');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const record = { startedAt: new Date().toISOString(), status: 'running', profiles: [],
    scope: 'Owned isolated desktop game/loader and explicitly selected fixture checks; not Android/full-game restore acceptance',
    tool: {root: tool, version: require(path.join(tool, 'package.json')).version} };
const save = () => fs.writeFileSync(path.join(out, 'game-check.json'), JSON.stringify(record, null, 2));
save();
async function waitFor(client, expression, seconds) {
    const deadline = performance.now() + seconds * 1000;
    let lastError = null;
    while (performance.now() < deadline) {
        try { if (await client.evaluate(expression)) return; } catch (error) { lastError = error.message; }
        await pause(200);
    }
    throw new Error('Observed-state timeout: ' + (lastError || expression));
}
// Long fault sequences run as observable page jobs; no single long CDP request.
async function observedProbe(client,expression,report,key,seconds=180,onPoll=null){
    const token='__ab2OwnedProbe'+randomUUID().replace(/-/g,''),quoted=JSON.stringify(token);
    await client.evaluate('(()=>{const job={status:"running"};window['+quoted+']=job;Promise.resolve().then(()=>'+expression+').then(value=>{job.value=value;job.status="passed";},error=>{job.status="failed";job.error={message:String(error.message),stack:String(error.stack||"").slice(0,3000)};});return true;})()');
    const deadline=performance.now()+seconds*1000;let lastStage=null;
    while(performance.now()<deadline){
        if(onPoll)await onPoll();
        const state=await client.evaluate('(()=>{const job=window['+quoted+'];return job?{status:job.status,error:job.error,progress:window.__ab2EntryRestoreProgress||null}:null;})()');
        if(!state)throw Error('Observed probe document/job disappeared');
        const stage=JSON.stringify(state.progress);
        if(stage!==lastStage){lastStage=stage;(report[key+'Progress']||(report[key+'Progress']=[])).push(state.progress);save();}
        if(state.status==='failed'){report[key+'Failure']=state.error;save();throw Error(state.error.message);}
        if(state.status==='passed'){const value=await client.evaluate('(()=>{const value=window['+quoted+'].value;delete window['+quoted+'];return value;})()');return value;}
        await pause(500);
    }
    throw Error('Observed probe exceeded explicit '+seconds+' second experiment limit; last stage '+lastStage);
}
async function waitForNewDocument(client, previous, seconds) {
    const deadline=performance.now()+seconds*1000;
    while(performance.now()<deadline){
        const frame=(await client.send('Page.getFrameTree')).frameTree.frame;
        if(frame.loaderId && frame.loaderId!==previous)return frame.loaderId;
        await pause(100);
    }
    throw new Error('New owned game document not observed');
}
function exitObserved(child, timeout) {
    if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve(true);
    return new Promise(resolve => {
        const timer = setTimeout(() => {child.off('exit', done); resolve(false);}, timeout);
        function done() {clearTimeout(timer); resolve(true);}
        child.once('exit', done);
    });
}
function readPhysicalCloneSource(directory,targetProfile){
 const dir=fs.realpathSync(path.resolve(directory)),allowed=fs.realpathSync(path.join(workspace,'test-runs','P4'))+path.sep;if(!dir.startsWith(allowed))throw Error('Physical clone source outside own P4');
 const source=JSON.parse(fs.readFileSync(path.join(dir,'game-check.json'),'utf8')),p=source.profiles.find(v=>v.profile==='combined'),initial=p?.fullPhysicalCollection,player=p?.playerFullExport,proof=initial?.status==='passed'?initial:player;
 const isInitial=proof===initial,artifact=isInitial?proof?.artifact?.path:proof?.artifact,expected=isInitial?'combined/physical-full-content.zip':'combined/downloads-player-full/'+proof?.filename;
 if(source.status!=='passed'||proof?.status!=='passed'||(isInitial?!proof.independentCRCAndAllEntryHashes:!proof.actualTaskLocalDownloadVerified||!proof.independentCRCAllEntriesAndInnerArchivesVerified)||artifact!==expected||(!isInitial&&path.basename(proof.filename)!==proof.filename)||p.browserProfile?.path===targetProfile||!process.argv.includes('--independent-clone-profile'))throw Error('Verified independent profile source required');
 const file=fs.realpathSync(path.join(dir,artifact));if(!file.startsWith(dir+path.sep)||fs.statSync(file).size>134217728)throw Error('Physical clone source file outside bound');const disk=fs.readFileSync(file),sourceSha=isInitial?proof.sourceSha256:proof.sha256;if(disk.length!==(isInitial?proof.artifact.bytes:proof.byteCount)||digest(disk)!==sourceSha||isInitial&&digest(disk)!==proof.artifact.sha256)throw Error('Physical clone original changed');
 const physicalRows=isInitial?proof.sourcePhysicalRows:proof.physicalRows,normalRecords=isInitial?proof.sourceNormalRecords:proof.originalNormalRecords;

 return {disk,meta:{coldSlotProof:proof.coldSlotProof,sourceCase:dir,sourceSha256:sourceSha,expectedPhysicalRows:physicalRows,expectedOriginalNormals:normalRecords,sourceBrowserProfile:p.browserProfile.path,targetBrowserProfile:targetProfile,independentProfiles:true,sourceOrigin:new URL(p.origin).origin}};
}
async function feedPhysicalCloneSource(client,source,pauseAfterDataPending=false){const base64=source.disk.toString('base64');await client.evaluate('window.__ab2PhysicalCloneInput=""');for(let at=0;at<base64.length;at+=120000)await client.evaluate('(window.__ab2PhysicalCloneInput+='+JSON.stringify(base64.slice(at,at+120000))+',true)');return {coldSlotProof:source.meta.coldSlotProof,sourceSha256:source.meta.sourceSha256,sourceOrigin:source.meta.sourceOrigin,base64Chars:base64.length,pauseAfterDataPending,expectedPhysicalRows:source.meta.expectedPhysicalRows,expectedOriginalNormals:source.meta.expectedOriginalNormals};}
async function check(profile, html) {
    const report = {profile, status:'running', stage:'create', cleanup:{}};
    record.profiles.push(report); save();
    const folder = path.join(out, profile);
    fs.mkdirSync(folder);
    const poolLabel=profile==='backup-only'&&process.argv.includes('--single-module-target-profile')?'combined':profile==='combined'&&process.argv.includes('--independent-clone-profile')&&!process.argv.includes('--reverse-clone-profile')?'backup-only':profile,lease=reuseTestProfiles?require('./owned-browser-profile.cjs').leaseProfile(workspace,poolLabel):null;
    const browserProfile=lease?lease.folder:path.join(folder,'browser-profile');
    if(!lease)fs.mkdirSync(browserProfile);
    report.browserProfile={path:browserProfile,reusedPool:!!lease};
    let server, browser, client, endpoint;
    try {
        const route = '/' + randomUUID();
        server = http.createServer((req, res) => {
            if (req.url !== route || req.method !== 'GET') {res.statusCode=404;res.end();return;}
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            res.setHeader('Cache-Control', 'no-store');
            res.setHeader('Content-Security-Policy',
                "default-src 'self' data: blob: 'unsafe-inline' 'unsafe-eval'; connect-src 'none'; img-src 'none'; frame-src 'none'; worker-src 'none'; form-action 'none'");
            res.end(html);
        });
        await new Promise((resolve, reject) => {server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
        if(lease){let attempts=0;while(!lease.reserveOrigin(server.address().port)){if(++attempts>100)throw Error('No unused local origin allocated within experiment limit');await new Promise(resolve=>server.close(resolve));await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});}}
        const url = 'http://127.0.0.1:' + server.address().port + route;
        const resolver='--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost';
        const priorMarker=path.join(browserProfile,'DevToolsActivePort');
        if(fs.existsSync(priorMarker)){const oldPort=fs.readFileSync(priorMarker,'utf8').split('\n')[0];if(!/^\d+$/.test(oldPort))throw Error('Unknown prior test endpoint marker');let gone=false;try{await targets('http://127.0.0.1:'+oldPort,600);}catch(_){gone=true;}if(!gone)throw Error('Prior pool endpoint still active; refusing adoption');fs.renameSync(priorMarker,path.join(folder,'DevToolsActivePort-before-start.txt'));}
        report.origin = url; save();
        browser = spawn(browserFile, [
            '--headless=new','--no-first-run','--disable-extensions','--disable-background-networking','--disable-component-update','--disk-cache-size=1048576','--media-cache-size=1048576',
            resolver,
            '--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+browserProfile,url
        ], {windowsHide:true,stdio:'ignore'});
        let spawnError;
        browser.on('error', error => {spawnError=error;});
        const active = path.join(browserProfile,'DevToolsActivePort');
        let port;
        for(let i=0;i<100 && !spawnError;i++) {
            try {const candidate=fs.readFileSync(active,'utf8').split('\n')[0];if(/^\d+$/.test(candidate)){port=candidate;break;}if(candidate)throw new Error('Invalid owned browser endpoint');}
            catch(error){if(!['ENOENT','EBUSY'].includes(error.code))throw error;}
            await pause(100);
        }
        if(spawnError || !port) throw spawnError || new Error('Owned browser startup failed');
        endpoint='http://127.0.0.1:'+port;
        let pages=[];
        for(let i=0;i<50;i++){
            pages=(await targets(endpoint)).filter(p=>p.type==='page'&&p.url===url);
            if(pages.length===1)break;
            await pause(100);
        }
        if(pages.length!==1)throw new Error('Owned target not unique');
        report.targetId=pages[0].id;
        const downloadEvents=[];
        async function verifyStoredDownload(result,label){
            const prepared=result?.downloadPreparation;if(!prepared)return;
            const target=path.join(folder,'downloads-'+label);fs.mkdirSync(target);const start=downloadEvents.length;
            await client.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:target,eventsEnabled:true});
            const point=await client.evaluate('(()=>{const r=document.getElementById("ab2-stored-pair-download").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()');
            if(downloadEvents.length!==start)throw Error('Stored ZIP downloaded before click');
            await client.send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point});await client.send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point});
            let begun;for(let n=0;n<150;n++){begun=downloadEvents.slice(start).find(e=>e.method==='Browser.downloadWillBegin');if(begun&&downloadEvents.some(e=>e.method==='Browser.downloadProgress'&&e.params.guid===begun.params.guid&&e.params.state==='completed'))break;await pause(100);}
            if(!begun||begun.params.suggestedFilename!==prepared.filename||!downloadEvents.some(e=>e.method==='Browser.downloadProgress'&&e.params.guid===begun.params.guid&&e.params.state==='completed'))throw Error('Stored ZIP completion not observed');
            const disk=fs.readFileSync(path.join(target,prepared.filename));if(digest(disk)!==prepared.sha256||disk.length!==prepared.byteCount)throw Error('Stored ZIP disk bytes differ');
            const Parser=require('../tests/jszip-fixture.cjs'),parsed=await Parser.loadAsync(disk,{checkCRC32:true}),manifest=JSON.parse(await parsed.file('manifest.json').async('string'));
            if(Object.keys(parsed.files).length!==3)throw Error('Stored ZIP contains unexpected entries');for(const e of manifest.entries){const bytes=await parsed.file(e.path).async('nodebuffer');if(bytes.length!==e.bytes||digest(bytes)!==e.sha256)throw Error('Stored ZIP entry differs');}
            const receipt=await client.evaluate('window.__ab2StoredPairReceipt');if(!receipt?.ok||receipt.value.diskConfirmed!==false||!receipt.value.downloadRequested)throw Error('Stored ZIP product receipt differs');
            const released=await client.evaluate('(()=>{const r=AutoBackup2Rewind.releaseStoredTimelineDownload(window.__ab2StoredPairHandle);document.getElementById("ab2-stored-pair-download").remove();return {released:r,state:AutoBackup2Rewind.inspectStoredTimelineDownloads()};})()');
            if(!released.released.ok||released.state.value.handles||released.state.value.reservedBytes)throw Error('Stored ZIP URL not released');
            report[label+'Download']={sha256:digest(disk),byteCount:disk.length,independentCrcAndEntryHashes:true,productDiskClaim:false,explicitClick:true,released:true,events:downloadEvents.slice(start)};save();
        }

        let fullChainDisk=null,fullChainProof=null;
        async function inspectFullChain(disk,proof){const exercise=require('../tests/browser-archive-attachment.cjs');return client.evaluate('('+exercise.toString()+')('+JSON.stringify({base64:disk.toString('base64'),sha256:proof.sha256,packageVersion:proof.manifest.packageVersion,budgets:proof.attachmentBudgets})+')');}
        async function verifyFullChainDownload(result){const prepared=result?.fullContainer;if(!prepared)return;const target=path.join(folder,'downloads-full-chain');fs.mkdirSync(target);const start=downloadEvents.length;await client.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:target,eventsEnabled:true});const point=await client.evaluate('(()=>{const b=document.createElement("button");b.id="ab2-full-chain-download";b.textContent="Owned full chain ZIP";Object.assign(b.style,{position:"fixed",left:"20px",top:"90px",width:"240px",height:"60px",zIndex:"2147483647"});b.onclick=()=>window.__ab2FullChainReceipt=AutoBackup2Backup.requestExportDownload('+JSON.stringify(prepared.handle)+');document.body.appendChild(b);const r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()');if(downloadEvents.length!==start)throw Error('Full chain downloaded before click');await client.send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point});await client.send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point});let begun;for(let i=0;i<150;i++){begun=downloadEvents.slice(start).find(e=>e.method==='Browser.downloadWillBegin');if(begun&&downloadEvents.some(e=>e.method==='Browser.downloadProgress'&&e.params.guid===begun.params.guid&&e.params.state==='completed'))break;await pause(100);}if(!begun||!downloadEvents.some(e=>e.method==='Browser.downloadProgress'&&e.params.guid===begun.params.guid&&e.params.state==='completed'))throw Error('Full chain download incomplete');const diskFile=path.join(target,prepared.filename),disk=fs.readFileSync(diskFile);if(digest(disk)!==prepared.sha256||disk.length!==prepared.byteCount)throw Error('Full chain disk identity differs');const Parser=require('../tests/jszip-fixture.cjs'),zip=await Parser.loadAsync(disk,{checkCRC32:true}),manifest=JSON.parse(await zip.file('manifest.json').async('string'));if(![4,5,6].includes(manifest.packageVersion)||Object.keys(zip.files).filter(p=>!zip.files[p].dir).length!==(manifest.packageVersion>=5?4:3)||manifest.timelineAttachments.entries.length!==1)throw Error('Independent full chain structure differs');for(const entry of manifest.entries){const data=await zip.file(entry.path).async('nodebuffer');if(data.length!==entry.bytes||digest(data)!==entry.sha256)throw Error('Independent full chain SHA differs');}const body=manifest.entries.find(e=>e.kind==='implicit-save'),meta=manifest.timelineAttachments.entries[0],wire=JSON.parse(await zip.file(meta.path).async('string')),{recordSha256,...content}=wire;if(meta.normalEntryId!==body.entryId||meta.normalSha256!==body.sha256||recordSha256!==meta.recordSha256||digest(Buffer.from(JSON.stringify(content),'utf8'))!==recordSha256)throw Error('Independent full chain normal/envelope binding differs');if(manifest.packageVersion>=5){const meta=manifest.implicitRecords.entries[0],row=JSON.parse(await zip.file(meta.path).async('string')),immutable=Object.fromEntries(Object.entries(row).filter(([k])=>!['status','verifiedAt','revision','recordSha256'].includes(k)));if(manifest.packageVersion===6){const stored=manifest.timelineAttachments.entries[0].storedRecord,{recordSha256,...content}=stored;if(digest(Buffer.from(JSON.stringify(content),'utf8'))!==recordSha256||stored.wireSha256!==digest(Buffer.from(JSON.stringify(wire),'utf8'))||stored.wireChars!==JSON.stringify(wire).length||row.attachmentRef.attachmentRecordSha256!==recordSha256||row.attachmentState!=='stored-verified'||row.status!=='ready')throw Error('Independent stored completion metadata differs');}if(!row.pinned||row.revision<2||row.backupId!==body.backupId||row.payloadSha256!==body.sha256||row.recordSha256!==meta.recordSha256||digest(Buffer.from(JSON.stringify(immutable),'utf8'))!==row.recordSha256)throw Error('Independent pinned normal record differs');}const receipt=await client.evaluate('window.__ab2FullChainReceipt');if(!receipt?.ok||receipt.value.diskConfirmed!==false)throw Error('Full chain download receipt differs');fullChainDisk=disk;fullChainProof=prepared;report.fullChainStartRead=await inspectFullChain(disk,prepared);const released=await client.evaluate('(()=>{document.getElementById("ab2-full-chain-download").remove();return AutoBackup2Backup.releaseExport('+JSON.stringify(prepared.handle)+');})()');if(!released.ok)throw Error('Full chain URL release failed');report.fullChainStartDownload={diskFile,sha256:digest(disk),byteCount:disk.length,independentCRCAndAllEntryHashes:true,normalEnvelopeBinding:true,released:true,explicitClick:true};save();}

        client=await connect(endpoint,(exerciseRecoverySafety||exerciseRestoreSemantics||exerciseSessionRestore||exerciseMomentDelta||exerciseTimeline)?60000:15000,(method,params)=>{if(method.startsWith('Browser.download'))downloadEvents.push({method,params});},pages[0].id);
        await client.send('Page.enable');
        report.stage='game-ready';save();
        await waitFor(client,"document.readyState==='complete' && !!window.SugarCube?.State && !!window.modUtils",45);
        const previous=(await client.send('Page.getFrameTree')).frameTree.frame.loaderId;
        const packageFile=path.join(build,'AutoBackup2-'+profile+'-0.1.0-m0.mod.zip');
        const packageBytes=fs.readFileSync(packageFile);
        const name='AutoBackup2-'+profile;
        report.packageSha256=digest(packageBytes);
        const split=exerciseSplitModules&&profile==='rewind-only',packages=[{name,base64:packageBytes.toString('base64')}];
        if(split){const extra=fs.readFileSync(path.join(build,'AutoBackup2-backup-only-0.1.0-m0.mod.zip'));packages[exerciseReverseSplitModules?'push':'unshift']({name:'AutoBackup2-backup-only',base64:extra.toString('base64')});report.splitModules={requestedOrder:packages.map(p=>p.name),reverseRequested:exerciseReverseSplitModules,backupPackageSha256:digest(extra),expectedBackupSourceSha256:digest(builtScript(build,'backup-only'))};}
        const persistExpression='(async()=>{const c=modUtils.getModLoadController();if((await c.listModIndexDB()).length || (await c.loadHiddenModList()).length)throw Error("Origin not empty");const packages='+JSON.stringify(packages)+';for(const p of packages){const boot=await c.checkModZipFileIndexDB(p.base64);if(boot.name!==p.name)throw Error("Wrong mod package");await c.addModIndexDB(p.name,p.base64);}return (await c.listModIndexDB()).length===packages.length;})()';
        report.stage='persist';save();
        if(!await client.evaluate(persistExpression))throw new Error('Mod write not confirmed');
        report.stage='reload';save();
        await client.send('Page.reload',{ignoreCache:true});
        await waitFor(client,
            '(typeof window.SugarCube?.State !== "undefined") && window.modUtils?.getMod('+JSON.stringify(name)+')?.version==="0.1.0-m0"',45);
        const current=(await client.send('Page.getFrameTree')).frameTree.frame.loaderId;
        if(current===previous)throw new Error('New game document not confirmed');
        report.loaderId=current;
        report.stage='loaded-program';save();
        const checkExpression='(()=>{const info=modUtils.getModAndFromInfo('+JSON.stringify(name)+');' +
            'return {from:info.from,version:info.mod.version,declaredScripts:info.mod.bootJson.scriptFileList,source:info.mod.cache.scriptFileItems.items,' +
            'backup:window.AutoBackup2Backup?.inspectGame(),rewind:window.AutoBackup2Rewind?.inspectGame(),' +
            (split?'extra:modUtils.getModAndFromInfo("AutoBackup2-backup-only").mod.cache.scriptFileItems.items,orderedModules:modUtils.getModListNameNoAlias(),':'')+
            'backupStatus:window.AutoBackup2Backup?.status(),rewindStatus:window.AutoBackup2Rewind?.status()};})()';
        const loaded=await client.evaluate(checkExpression);
        const expectedSource=builtScript(build,profile),expectedScript=JSON.parse(fs.readFileSync(path.join(build,profile,'boot.json'),'utf8')).scriptFileList[0];
        if(!Array.isArray(loaded.source)||loaded.source.length!==1||loaded.source[0].name!==expectedScript||
            JSON.stringify(loaded.declaredScripts)!==JSON.stringify([expectedScript]))throw new Error('Unexpected loaded script list');
        loaded.sourceSha256=digest(loaded.source[0].content);
        delete loaded.source;
        if(split){report.splitModules.observedOrder=loaded.orderedModules?.filter(n=>['AutoBackup2-backup-only','AutoBackup2-rewind-only'].includes(n));if(JSON.stringify(report.splitModules.observedOrder)!==JSON.stringify(report.splitModules.requestedOrder))throw Error('Split loader order differs from requested order');report.splitModules.observedExtra=Array.isArray(loaded.extra)?loaded.extra.map(x=>({name:x.name,sha256:digest(x.content),chars:x.content?.length})):typeof loaded.extra;report.splitModules.backupStarted=!!loaded.backup?.ok;save();if(!Array.isArray(loaded.extra)||loaded.extra.length!==1||digest(loaded.extra[0].content)!==report.splitModules.expectedBackupSourceSha256)throw Error('Split backup source differs');report.splitModules.loadedBackupSourceSha256=digest(loaded.extra[0].content);delete loaded.extra;}
        report.loaded=loaded;save();
        async function restartOwnedBrowser(restartKey,modSlots=false){
            report.stage=modSlots?'mod-slots-process-restart':'timeline-process-restart';report[restartKey]={oldProcessPid:browser.pid,oldEndpoint:endpoint};save();
            if(modSlots){
                const matches=(await targets(endpoint)).filter(page=>page.type==='page'&&page.url===url);
                if(browser.exitCode!==null||browser.signalCode!==null||!browser.pid||matches.length!==1||
                   await client.evaluate('location.href')!==url)throw Error('Owned mod target not verified');
                report[restartKey].oldTargetId=matches[0].id;
            }
            try{await client.send('Browser.close');}catch(_){}client.close();client=null;
            let closed=await exitObserved(browser,modSlots?15000:3000);if(!closed&&!modSlots){browser.kill();closed=await exitObserved(browser,3000);}
            report[restartKey].oldProcessClosed=closed;let endpointGone=false;
            if(modSlots){
                // A timeout or malformed HTTP response is not evidence of closure.
                for(let i=0;i<30&&!endpointGone;i++){
                    endpointGone=await new Promise(resolve=>{
                        const socket=require('node:net').connect({host:'127.0.0.1',port:Number(new URL(endpoint).port)});
                        const finish=gone=>{socket.destroy();resolve(gone);};
                        socket.once('connect',()=>finish(false));
                        socket.once('error',e=>finish(e.code==='ECONNREFUSED'));
                        socket.setTimeout(600,()=>finish(false));
                    });
                    if(!endpointGone)await pause(100);
                }
            }else for(let i=0;i<30;i++){try{await targets(endpoint,600);}catch(_){endpointGone=true;break;}await pause(100);}
            report[restartKey].oldEndpointGone=endpointGone;save();
            if(!closed||!endpointGone){record.cleanupUncertain=true;throw Error('Owned old process/endpoint closure unverified; restart refused');}
            // Preserve this task-generated port marker if Edge did not remove it itself; never reuse a stale endpoint.
            if(fs.existsSync(active)){const preserved=path.join(folder,modSlots?'DevToolsActivePort-before-mod-restart.txt':'DevToolsActivePort-before-restart.txt');if(fs.existsSync(preserved))throw Error('Marker evidence already exists');fs.renameSync(active,preserved);report[restartKey].oldMarkerPreserved=true;}
            browser=spawn(browserFile,[
                '--headless=new','--no-first-run','--disable-extensions','--disable-background-networking','--disable-component-update','--disk-cache-size=1048576','--media-cache-size=1048576',
                resolver,
                '--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+browserProfile,url
            ],{windowsHide:true,stdio:'ignore'});spawnError=null;browser.on('error',error=>{spawnError=error;});
            for(let i=0;i<100&&!fs.existsSync(active)&&!spawnError;i++)await pause(100);
            if(spawnError||!fs.existsSync(active))throw spawnError||Error('Owned browser restart failed');
            const restartPort=fs.readFileSync(active,'utf8').split('\n')[0];if(!/^\d+$/.test(restartPort))throw Error('New owned endpoint invalid');
            endpoint='http://127.0.0.1:'+restartPort;let restartedPages=[];
            for(let i=0;i<50;i++){restartedPages=(await targets(endpoint)).filter(page=>page.type==='page'&&page.url===url);if(restartedPages.length===1)break;await pause(100);}
            if(restartedPages.length!==1)throw Error('Owned restarted target not unique');
            if(modSlots){
                if(!browser.pid||browser.pid===report[restartKey].oldProcessPid||browser.exitCode!==null||
                   restartedPages[0].id===report[restartKey].oldTargetId)throw Error('Expected distinct Edge process and page');
                Object.assign(report[restartKey],{newEndpoint:endpoint,profilePath:browserProfile,sameOrigin:url});
            }
            report[restartKey].newProcessPid=browser.pid;report[restartKey].newTargetId=restartedPages[0].id;
            client=await connect(endpoint,60000,(method,params)=>{if(method.startsWith('Browser.download'))downloadEvents.push({method,params});},restartedPages[0].id);await client.send('Page.enable');
            await waitFor(client,'document.readyState==="complete" && !!window.SugarCube?.State && window.modUtils?.getMod('+JSON.stringify(name)+')?.version==="0.1.0-m0"',45);
            const reloaded=await client.evaluate(checkExpression);
            if(reloaded.from!=='IndexDB'||!Array.isArray(reloaded.source)||reloaded.source.length!==1||digest(reloaded.source[0].content)!==digest(expectedSource))throw Error('Restart loaded another package/source');
            if(split){report.splitModules.newProcessObservedOrder=reloaded.orderedModules?.filter(n=>['AutoBackup2-backup-only','AutoBackup2-rewind-only'].includes(n));if(JSON.stringify(report.splitModules.newProcessObservedOrder)!==JSON.stringify(report.splitModules.requestedOrder))throw Error('Cold split loader order changed');if(!Array.isArray(reloaded.extra)||reloaded.extra.length!==1||digest(reloaded.extra[0].content)!==report.splitModules.expectedBackupSourceSha256)throw Error('Cold split backup source differs');report.splitModules.newProcessIdentityVerified=true;}
            report[restartKey].loadedSourceSha256=digest(reloaded.source[0].content);report[restartKey].packageIdentityVerified=true;save();
        }
        if(process.argv.includes('--clone-extra-error-smoke')&&profile!=='rewind-only'){const probe=require('../tests/browser-clone-extra-error-smoke.cjs');report.cloneExtraErrorSmoke=await observedProbe(client,'('+probe.toString()+')()',report,'cloneExtraErrorSmoke',90);if(report.cloneExtraErrorSmoke.status!=='passed')throw Error('Clone symbolic error smoke failed');save();}
        if(process.argv.includes('--clone-defaults-smoke')&&profile!=='rewind-only'){const probe=require('../tests/browser-clone-defaults-smoke.cjs');report.cloneDefaultsSmoke=await observedProbe(client,'('+probe.toString()+')('+JSON.stringify(profile)+')',report,'cloneDefaultsSmoke',300);if(report.cloneDefaultsSmoke.status!=='passed')throw Error('Clone default smoke failed');save();}
        if(process.argv.includes('--first-export-ui')&&profile!=='rewind-only'){
            const probe=require('../tests/browser-first-export-ui.cjs');report.playerFirstExport={};
            for(const phase of ['seed','start','answer','resume']){
                if(phase!=='seed'){const previous=(await client.send('Page.getFrameTree')).frameTree.frame.loaderId;await client.send('Page.reload',{ignoreCache:true});await waitForNewDocument(client,previous,45);await waitFor(client,'!!window.AutoBackup2Backup?.readFirstExportRecord && !!document.getElementById("ab2-first-export-panel") && typeof JSON._real_stringify==="function"',45);}
                let previewInput=null;
                if(profile==='combined'&&phase==='start'){
                    const dir=path.join(out,'backup-only','downloads-first');
                    const disk=fs.readFileSync(path.join(dir,fs.readdirSync(dir)[0]));
                    if(digest(disk)!==record.profiles.find(p=>p.profile==='backup-only').playerFirstExport.answer.proof.disk.sha256)throw Error('Preview source changed');
                    previewInput=disk.toString('base64');
                }
                const q=report.playerFirstExport[phase]=await observedProbe(client,'('+probe.toString()+')('+JSON.stringify(phase)+','+JSON.stringify(profile)+','+JSON.stringify(previewInput)+')',report,'firstExport'+phase,60);if(q.status!=='passed')throw Error('Player first export '+phase+' failed');save();
                if (q.proof?.savedOnly) {
                    const target=path.join(folder,'downloads-first');
                    fs.mkdirSync(target);
                    await client.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:target,eventsEnabled:true});
                    const point=await client.evaluate(`(()=>{
                        const button=document.getElementById('ab2-backup-main');
                        button.scrollIntoView({block:'center'});
                        const r=button.getBoundingClientRect();
                        return {x:r.x+r.width/2,y:r.y+r.height/2};
                    })()`);
                    const clickDownload=async()=>{
                        for(const type of ['mousePressed','mouseReleased'])
                            await client.send('Input.dispatchMouseEvent',{type,button:'left',clickCount:1,...point});
                    };
                    await client.evaluate(`(()=>{
                        const click=HTMLAnchorElement.prototype.click;
                        window.__firstAttempts=[];
                        HTMLAnchorElement.prototype.click=function(){
                            window.__firstAttempts.push(this.href);
                            if(window.__firstAttempts.length===1)throw Error('owned download refusal');
                            return click.call(this);
                        };
                        Object.defineProperty(navigator,'userActivation',{configurable:true,value:undefined});
                    })()`);
                    await clickDownload();
                    const refused=await client.evaluate(`window.__firstAttempts.length===1&&document.getElementById('ab2-backup-message').textContent.includes('owned download refusal')&&!document.getElementById('ab2-backup-main').disabled`);
                    if(!refused||fs.readdirSync(target).length)throw Error('Expected retriable simulated download refusal');
                    await clickDownload();
                    q.proof.manualRetry=await client.evaluate('window.__firstAttempts.length===2&&window.__firstAttempts[0]===window.__firstAttempts[1]');
                    if(!q.proof.manualRetry)throw Error('Expected one retry with the same verified handle');
                    for(let i=0;i<100&&!fs.readdirSync(target).some(f=>f.endsWith('.zip'));i++)await new Promise(resolve=>setTimeout(resolve,100));
                    const files=fs.readdirSync(target);
                    if(files.length!==1||!files[0].endsWith('.zip'))throw Error('Expected one saved-only ZIP');
                    const bytes=fs.readFileSync(path.join(target,files[0]));
                    const zip=await require('../tests/jszip-fixture.cjs').loadAsync(bytes,{checkCRC32:true});
                    const manifest=JSON.parse(await zip.file('manifest.json').async('string'));
                    const entry=manifest.entries.find(e=>e.kind==='slot-save');
                    for(const item of manifest.entries){
                        const raw=await zip.file(item.path).async('nodebuffer');
                        if(raw.length!==item.bytes||digest(raw)!==item.sha256)throw Error('First download entry digest mismatch');
                    }
                    if(manifest.completion!=='partial'||manifest.missingItems.length!==1||manifest.missingItems[0].kind!=='current'||
                       manifest.entries.length!==2||!manifest.entries.some(e=>e.kind==='continuity')||entry?.slotRef?.id!=='2')throw Error('Saved-only ZIP failed independent inspection');
                    q.proof.disk={sha256:digest(bytes),bytes:bytes.length,slot:entry.slotRef.id,completion:manifest.completion};
                    save();
                }
            }
        }

        if(loaded.from!=='IndexDB'||loaded.sourceSha256!==digest(expectedSource))throw new Error('Loaded package/source identity mismatch');
        const names=profile==='backup-only'?['backup']:profile==='rewind-only'?['rewind']:['backup','rewind'];
        for(const module of names)if(!loaded[module]?.ok||!loaded[module].value.compatible)throw new Error('Module not compatible: '+module);
        if(!split&&(profile==='backup-only'&&loaded.rewind!==undefined||profile==='rewind-only'&&loaded.backup!==undefined))throw new Error('Absent module unexpectedly started');
        if(exerciseNativeSlotDeferred&&profile!=='rewind-only'){report.stage='native-slot-deferred';save();const probe=require('../tests/browser-native-slot-deferred.cjs');report.nativeSlotDeferred=await observedProbe(client,'('+probe.toString()+')()',report,'nativeSlotDeferred');if(report.nativeSlotDeferred?.status!=='passed')throw Error('Native slot deferral failed');save();}
        if(exerciseAtomicCutoff){report.stage='atomic-cutoff';save();const probe=require('../tests/browser-atomic-cutoff.cjs');report.atomicCutoff=await observedProbe(client,'('+probe.toString()+')()',report,'atomicCutoff');if(report.atomicCutoff?.status!=='passed')throw Error('Atomic cutoff check failed');save();}
        if(exerciseRecordingFrontier){report.stage='recording-frontier';save();const probe=require('../tests/browser-recording-frontier.cjs');report.recordingFrontier=await observedProbe(client,'('+probe.toString()+')()',report,'recordingFrontier');if(report.recordingFrontier?.status!=='passed')throw Error('Recording frontier check failed');save();}
        if(process.argv.includes('--legacy-store-reader')){
            report.stage='legacy-store-reader';save();const probe=require('../tests/browser-legacy-store-reader.cjs');
            report.legacyStoreReader=await observedProbe(client,'('+probe.toString()+')()',report,'legacyStoreReader');
            if(report.legacyStoreReader?.status!=='passed')throw Error('Legacy readonly source check failed');save();
        }
        if(process.argv.includes('--rewind-persistence')){
            report.stage='rewind-persistence';save();
            const probe=require('../tests/browser-rewind-persistence.cjs');
            const source=['shared/result','shared/data','shared/bytes','adapters/game/known-methods','rewind/moment-codec','rewind/replay-context','rewind/timeline-schema','backup/rewind-persistence']
                .map(name=>fs.readFileSync(path.join(__dirname,'../src',name+'.js'),'utf8')).join('\n');
            const foreign=await require('../tests/timeline-fixture.cjs').timelineFixture().run(async function(){
                const c=service.create({captureReplayContext:true}).value;
                await service.initialize(c.writer);
                await service.append(c.writer,c.initialCapture.capture);
                return Object.fromEntries(Object.entries(records).map(([name,table])=>[name,[...table.values()]]));
            });
            report.rewindPersistence=await observedProbe(client,'('+probe.toString()+')('+JSON.stringify(source)+','+JSON.stringify(foreign)+')',report,'rewindPersistence');
            if(report.rewindPersistence?.status!=='passed')throw Error('Rewind persistence check failed');save();
        }
        if(process.argv.includes('--backup-only-full-export')){
            report.stage='backup-only-full-export';save();
            const probe=require('../tests/browser-backup-only-full-export.cjs'),sourceArg=process.argv.find(v=>v.startsWith('--backup-only-source='));
            let sourceInput=null;
            if(sourceArg&&profile==='backup-only'){
                const sourceFolder=path.resolve(sourceArg.slice('--backup-only-source='.length)),allowed=path.join(workspace,'test-runs')+path.sep;
                if(!sourceFolder.startsWith(allowed))throw Error('Independent source must remain inside task evidence');
                const old=JSON.parse(fs.readFileSync(path.join(sourceFolder,'game-check.json'),'utf8')),producer=old.profiles.find(p=>p.profile==='backup-only');
                const disk=fs.readFileSync(path.join(sourceFolder,'backup-only/backup-only-source.zip'));
                if(old.status!=='passed'||digest(disk)!==producer?.backupOnlyFullExport?.sourceSha256)throw Error('Verified independent source required');
                sourceInput={base64:disk.toString('base64'),sha256:digest(disk)};
            }
            const args=[process.argv.includes('--backup-only-protection'),process.argv.includes('--backup-only-apply'),sourceInput,process.argv.includes('--save-backup-only-source')];
            report.backupOnlyFullExport=await observedProbe(client,'('+probe.toString()+')(...'+JSON.stringify(args)+')',report,'backupOnlyFullExport');
            if(report.backupOnlyFullExport?.status!=='passed')throw Error('Backup-only full export failed');
            if(report.backupOnlyFullExport.sourceBase64){
                const disk=Buffer.from(report.backupOnlyFullExport.sourceBase64,'base64');
                if(digest(disk)!==report.backupOnlyFullExport.sourceSha256)throw Error('Source bytes differ');
                fs.writeFileSync(path.join(folder,'backup-only-source.zip'),disk,{flag:'wx'});
                delete report.backupOnlyFullExport.sourceBase64;
            }
            save();
        }
        if(exerciseHealthyNativeSave){report.stage='healthy-native-save';save();const probe=require('../tests/browser-healthy-native-save.cjs');report.healthyNativeSave=await observedProbe(client,'('+probe.toString()+')()',report,'healthyNativeSave');if(report.healthyNativeSave?.status!=='passed')throw Error('Healthy native save check failed');save();}
        if(exerciseCaptureVersion){report.stage='capture-version';save();const probe=require('../tests/browser-capture-version.cjs');report.captureVersion=await observedProbe(client,'('+probe.toString()+')()',report,'captureVersion');if(report.captureVersion?.status!=='passed')throw Error('Native capture version check failed');save();}
        if(exerciseEntryRestore){
            const mode=process.argv.includes('--entry-receipt-failure')?'receipt':process.argv.includes('--entry-hash-failure')?'hash':'flow';
            report.stage='protected-native-entry';save();const probe=require('../tests/browser-entry-restore.cjs');
            report.entryRestore=await observedProbe(client,'('+probe.toString()+')('+JSON.stringify('start')+',null,'+JSON.stringify(mode)+')',report,'entryRestore');
            if(report.entryRestore?.status!=='passed')throw Error('Protected persistent native entry restore failed');save();
            if(report.entryRestore.reloadRequired){
                const previous=(await client.send('Page.getFrameTree')).frameTree.frame.loaderId;await client.send('Page.reload',{ignoreCache:true});report.entryReloadLoaderId=await waitForNewDocument(client,previous,45);
                await waitFor(client,'document.readyState==="complete" && !!window.AutoBackup2Rewind?.prepareTimelineRestore && typeof JSON._real_stringify==="function"',45);
                const reloaded=await client.evaluate(checkExpression);if(reloaded.from!=='IndexDB'||!Array.isArray(reloaded.source)||reloaded.source.length!==1||digest(reloaded.source[0].content)!==digest(expectedSource))throw Error('Entry restore reload changed package/source');
                report.entryReloadSourceSha256=digest(reloaded.source[0].content);report.stage='protected-native-entry-after-reload';save();
                report.entryRestoreResume=await observedProbe(client,'('+probe.toString()+')('+JSON.stringify('resume')+','+JSON.stringify(report.entryRestore)+','+JSON.stringify(mode)+')',report,'entryRestoreResume');
                if(report.entryRestoreResume?.status!=='passed')throw Error('Native entry pending guard failed after reload');save();
            }
        }
        if(exerciseSealedBatches){
            report.stage='sealed-source-batches';save();const probe=require('../tests/browser-sealed-batches.cjs');
            report.sealedBatches=await observedProbe(client,'('+probe.toString()+')('+JSON.stringify('start')+')',report,'sealedBatches');
            if(report.sealedBatches?.status!=='passed')throw Error('Sealed source batch experiment failed');save();
            if(report.sealedBatches.reloadRequired){
                const previous=(await client.send('Page.getFrameTree')).frameTree.frame.loaderId;await client.send('Page.reload',{ignoreCache:true});report.sealedReloadLoaderId=await waitForNewDocument(client,previous,45);
                await waitFor(client,'document.readyState==="complete" && !!window.AutoBackup2Rewind?.sealTimelineRecording && typeof JSON._real_stringify==="function"',45);
                const again=await client.evaluate(checkExpression);if(again.from!=='IndexDB'||!Array.isArray(again.source)||again.source.length!==1||digest(again.source[0].content)!==digest(expectedSource))throw Error('Sealed reload package differs');report.sealedReloadSourceSha256=digest(again.source[0].content);save();
                report.sealedBatchesResume=await observedProbe(client,'('+probe.toString()+')('+JSON.stringify('resume')+','+JSON.stringify(report.sealedBatches)+')',report,'sealedBatchesResume');
                if(report.sealedBatchesResume?.status!=='passed')throw Error('Sealed old/new reload reconstruction failed');save();
            }
        }
        if(exerciseHistoryParallel){
            report.stage='finite-history-parallel';save();const probe=require('../tests/browser-history-parallel.cjs');
            report.historyParallel=await observedProbe(client,'('+probe.toString()+')('+JSON.stringify('start')+')',report,'historyParallel');
            if(report.historyParallel?.status!=='passed')throw Error('Finite historical/realtime experiment failed');save();
            if(report.historyParallel.reloadRequired){
                const previous=(await client.send('Page.getFrameTree')).frameTree.frame.loaderId;await client.send('Page.reload',{ignoreCache:true});
                report.historyReloadLoaderId=await waitForNewDocument(client,previous,45);
                await waitFor(client,'document.readyState==="complete" && !!window.AutoBackup2Rewind?.startHistoryExtraction && typeof JSON._real_stringify==="function"',45);
                const loadedAgain=await client.evaluate(checkExpression);
                if(loadedAgain.from!=='IndexDB'||!Array.isArray(loadedAgain.source)||loadedAgain.source.length!==1||digest(loadedAgain.source[0].content)!==digest(expectedSource))throw Error('History reload package identity differs');
                report.historyReloadSourceSha256=digest(loadedAgain.source[0].content);save();
                const thin={historicalTargetNodeId:report.historyParallel.historicalTargetNodeId,historicalTargetSha256:report.historyParallel.historicalTargetSha256,historicalProfileId:report.historyParallel.historicalProfileId,sourceSha256:report.historyParallel.sourceSha256,history:report.historyParallel.history};
                report.historyParallelResume=await observedProbe(client,'('+probe.toString()+')('+JSON.stringify('resume')+','+JSON.stringify(thin)+')',report,'historyParallelResume');
                if(report.historyParallelResume?.status!=='passed')throw Error('Historical persistent reload failed');save();
            }
        }
        if(exerciseReplayWindow){
            report.stage='native-replay-window';save();const probe=require('../tests/browser-replay-window.cjs');
            report.replayWindow=await client.evaluate('('+probe.toString()+')()');
            if(report.replayWindow?.status!=='passed')throw Error('Persistent native replay window checks failed');save();
        }
        if(exerciseTimelineContext){
            report.stage='timeline-root-context';save();const probe=require('../tests/browser-timeline-context.cjs');
            report.timelineContext=await client.evaluate('('+probe.toString()+')('+JSON.stringify('start')+')');
            if(report.timelineContext?.status!=='passed')throw Error('Persistent root context checks failed');save();
            if(report.timelineContext.reloadRequired){
                const previous=(await client.send('Page.getFrameTree')).frameTree.frame.loaderId;await client.send('Page.reload',{ignoreCache:true});
                report.contextReloadLoaderId=await waitForNewDocument(client,previous,45);
                await waitFor(client,'document.readyState==="complete" && !!window.AutoBackup2Rewind?.readTimelineReplayContext && typeof JSON._real_stringify==="function"',45);
                report.timelineContextResume=await client.evaluate('('+probe.toString()+')('+JSON.stringify('resume')+','+JSON.stringify(report.timelineContext)+')');
                if(report.timelineContextResume?.status!=='passed')throw Error('Persistent root context reload checks failed');save();
            }
        }
        if(exerciseReplayContext){
            report.stage='root-replay-context';save();const probe=require('../tests/browser-replay-context.cjs');
            const input=fs.readFileSync((process.env.AB_SAMPLE || (()=>{throw Error('Set AB_SAMPLE')})()));
            if(digest(input)!==(process.env.AB_SAMPLE_SHA256 || (()=>{throw Error('Set AB_SAMPLE_SHA256')})()))throw new Error('Replay context fixed input changed');
            report.replayContext=await client.evaluate('('+probe.toString()+')('+JSON.stringify(input.toString('utf8'))+')');
            if(report.replayContext?.status!=='passed')throw Error('Root replay context checks failed');save();
        }
        if(exerciseAutomaticQueues){
            report.stage='automatic-queues';save();const probe=require('../tests/browser-automatic-queues.cjs');
            report.automaticQueues=await observedProbe(client,'('+probe.toString()+')()',report,'automaticQueues');
            if(report.automaticQueues?.status!=='passed')throw Error('Automatic queue diagnostics checks failed');save();
        }
        if(exerciseAutomaticStartup){
            report.stage='automatic-startup';save();const probe=require('../tests/browser-automatic-startup.cjs');
            report.automaticStartup=await observedProbe(client,'('+probe.toString()+')()',report,'automaticStartup');
            if(report.automaticStartup?.status!=='passed')throw Error('Default automatic recording checks failed');save();
        }
        if(exerciseArmedController){
            report.stage='armed-source-controller';save();const probe=require('../tests/browser-armed-controller.cjs');
            report.armedController=await observedProbe(client,'('+probe.toString()+')()',report,'armedController');
            if(report.armedController?.status!=='passed')throw Error('Armed controller handoff checks failed');save();
        }
        if(exerciseNativeDependency){
            report.stage='native-dependency';save();const probe=require('../tests/browser-native-dependency.cjs');
            report.nativeDependency=await observedProbe(client,'('+probe.toString()+')()',report,'nativeDependency');
            if(report.nativeDependency?.status!=='passed')throw Error('Unpublished parent dependency checks failed');save();
        }
        if(exerciseNativeNavigation){
            report.stage='native-navigation';save();const probe=require('../tests/browser-native-navigation.cjs');
            report.nativeNavigation=await observedProbe(client,'('+probe.toString()+')()',report,'nativeNavigation');
            if(report.nativeNavigation?.status!=='passed')throw Error('Native navigation fork checks failed');save();
        }
        if(exerciseSealedHeadRelease){
            report.stage='sealed-head-release';save();const probe=require('../tests/browser-sealed-head-release.cjs');
            report.sealedHeadRelease=await observedProbe(client,'('+probe.toString()+')()',report,'sealedHeadRelease');
            if(report.sealedHeadRelease?.status!=='passed')throw Error('Sealed head input release checks failed');save();
        }
        if(exerciseNativeBoundaryStart){
            report.stage='native-boundary-start';save();const probe=require('../tests/browser-native-boundary-start.cjs');
            report.nativeBoundaryStart=await observedProbe(client,'('+probe.toString()+')()',report,'nativeBoundaryStart');
            if(report.nativeBoundaryStart?.status!=='passed')throw Error('Native boundary start checks failed');save();
        }
        if(exerciseNativeSourceBoundaries){
            report.stage='native-source-boundaries';save();const probe=require('../tests/browser-native-source-boundaries.cjs');
            report.nativeSourceBoundaries=await observedProbe(client,'('+probe.toString()+')()',report,'nativeSourceBoundaries');
            if(report.nativeSourceBoundaries?.status!=='passed')throw Error('Native source boundary evidence failed');save();
        }
        if(exerciseEntryReplay){
            report.stage='entry-replay-semantics';save();const probe=require('../tests/browser-entry-replay.cjs');
            report.entryReplay=await client.evaluate('('+probe.toString()+')()');
            if(report.entryReplay?.status!=='passed')throw Error('Native entry replay semantics failed');save();
        }
        if(exerciseTimelineRecorder){
            report.stage='timeline-recorder';save();const exercise=require('../tests/browser-timeline-recorder.cjs');
            report.timelineRecorder=await client.evaluate('('+exercise.toString()+')()');
            if(report.timelineRecorder?.status!=='passed')throw Error('Native-step automatic producer checks failed');save();
        }
        if(exerciseHistoryInventoryDiff){report.stage='historyInventoryDiff';save();const exercise=require('../tests/browser-history-inventory-diff.cjs');report.historyInventoryDiff=await observedProbe(client,'('+exercise.toString()+')()',report,'historyInventoryDiff');if(report.historyInventoryDiff?.status!=='passed')throw Error('Historical inventory comparison checks failed');save();}
        if(exerciseHistoryInventory){report.stage='historyInventory';save();const exercise=require('../tests/browser-history-inventory.cjs');report.historyInventory=await observedProbe(client,'('+exercise.toString()+')()',report,'historyInventory');if(report.historyInventory?.status!=='passed')throw Error('Incremental historical inventory checks failed');save();}
        if(exerciseHistoricalBackground||exerciseTimelineCatalog||exerciseLongRestore||exerciseTimeline||exerciseTimelineFork||exerciseSourceController||exerciseHistoricalWindow||exerciseNativeHistory||exerciseSlotHistory||exerciseImplicitHistory||exerciseHistoryBatch||exerciseInventoryHistoryExtraction||exerciseRuntimeDiagnostics||exerciseLongChain){
            const key=exerciseDefaultHistorical?'defaultHistorical':exerciseNormalCompletion?'normalCompletion':exerciseStoredDownload?'storedDownload':exerciseTimelineAudit?'timelineOperationAudit':exerciseStoredArchive?'storedArchive':exerciseImportedRestore?'importedRestore':exerciseTimelineImport?'timelineImport':exerciseTimelineArchive?'timelineArchive':exerciseAttachmentPersistence?'attachmentPersistence':exerciseTimelineAttachment?'timelineAttachment':exerciseFrozenTimeline?'frozenTimeline':exerciseTableSnapshot?'tableSnapshot':exerciseHealthyLoad?'healthyLoad':exerciseNativeBaseline?'nativeBaseline':exerciseWarmRestore?'warmRestore':exerciseSustained?'sustainedRecording':exerciseWindowCache?'windowCache':exerciseBodyCancel?'bodyCancel':exerciseCacheGeneration?'cacheGeneration':exerciseLongerRestore?'longerRestore':exerciseHistoricalScope?'historicalScope':exercisePlayerPreheat?'playerPreheat':exerciseWindowPressure?'windowPressure':exerciseRuntimeJSONL?'runtimeJSONL':exerciseLegacyLoad?'legacyLoad':exerciseNativeLoadCompatibility?'nativeLoadCompatibility':exerciseWindowPreheat?'windowPreheat':exercisePreheatPriority?'preheatPriority':exerciseConfigurationApply?'configurationApply':exerciseHistoricalConfiguration?'historicalConfiguration':exerciseInventoryScale?'inventoryScale':exerciseTimelineNavigation?'timelineNavigation':exerciseTimelinePreheat?'timelinePreheat':exerciseTimelineAdjacent?'timelineAdjacent':exerciseAutomaticHistorical?'automaticHistorical':exerciseHistoricalBackground?'historicalBackground':exerciseRestoreUI?'restoreUI':exerciseTimelineCatalog?'timelineCatalog':exerciseLongRestore?'longRestore':exerciseDefaultAnchors?'defaultAnchors':exercisePeriodicAnchors?'periodicAnchors':exerciseLongChain?'longChain':exerciseRuntimeDiagnostics?'runtimeDiagnostics':exerciseHistoricalPacing?'historicalPacing':exerciseHistoricalSourceReuse?'historicalSourceReuse':exerciseHistoricalSourceProof?'historicalSourceProof':exerciseHistoricalSourceRecords?'historicalSourceRecords':exerciseInventoryHistoryExtraction?'inventoryHistoryExtraction':exerciseHistoryBatch?'historyBatch':exerciseImplicitHistory?'implicitHistory':exerciseSlotHistory?'slotHistory':exerciseNativeHistory?'nativeHistory':exerciseHistoricalWindow?'historicalWindow':exerciseSourceController?'sourceController':exerciseTimelineFork?'timelineFork':'timeline',restartKey=key+'Restart',resumeKey=key+'Resume';
            report.stage=key;save();const exercise=require(exerciseDefaultHistorical?'../tests/browser-default-historical.cjs':exerciseTimelineAttachment?'../tests/browser-timeline-attachment.cjs':exerciseFrozenTimeline?'../tests/browser-frozen-timeline.cjs':exerciseTableSnapshot?'../tests/browser-timeline-snapshot.cjs':exerciseHealthyLoad?'../tests/browser-healthy-load.cjs':exerciseNativeBaseline?'../tests/browser-native-baseline.cjs':exerciseSustained?'../tests/browser-sustained-recording.cjs':exerciseCacheGeneration?'../tests/browser-cache-generation.cjs':exerciseWindowPressure?'../tests/browser-window-pressure.cjs':exerciseHistoricalConfiguration?'../tests/browser-historical-configuration.cjs':exerciseInventoryScale?'../tests/browser-inventory-scale.cjs':exerciseHistoricalBackground?'../tests/browser-historical-background.cjs':exerciseTimelineCatalog?'../tests/browser-timeline-catalog.cjs':exerciseLongRestore?'../tests/browser-long-restore.cjs':exerciseLongChain?'../tests/browser-long-chain.cjs':exerciseRuntimeDiagnostics?'../tests/browser-runtime-diagnostics.cjs':exerciseInventoryHistoryExtraction?'../tests/browser-inventory-history-extraction.cjs':exerciseHistoryBatch?'../tests/browser-history-batch.cjs':exerciseImplicitHistory?'../tests/browser-implicit-history.cjs':exerciseSlotHistory?'../tests/browser-slot-history.cjs':exerciseNativeHistory?'../tests/browser-native-history.cjs':exerciseHistoricalWindow?'../tests/browser-historical-window.cjs':exerciseSourceController?'../tests/browser-source-controller.cjs':exerciseTimelineFork?'../tests/browser-timeline-fork.cjs':'../tests/browser-timeline.cjs');
            if(exerciseRewindExportBridge){const bridge=require('../tests/browser-rewind-export-bridge.cjs');report.rewindExportBridgeBeforeRestart=await client.evaluate('('+bridge.toString()+')()');if(report.rewindExportBridgeBeforeRestart.status!=='passed')throw Error('Export bridge before restart failed');save();}
            const initialExpression='('+exercise.toString()+')('+JSON.stringify('start')+',null,'+JSON.stringify(exerciseFullStoredRecords?'full-stored-records':exerciseFullChainRecords?'full-records':exerciseFullChainContainer?'full-container':exerciseNormalCompletion?'completion':exerciseStoredDownload?'stored-download':exerciseTimelineAudit?'audit-import':exerciseStoredArchive?'stored-archive':exerciseImportedRestore?'import-restore':exerciseTimelineImport?'import':exerciseTimelineArchive?'archive':exerciseAttachmentPersistence?'persistence':exerciseWarmRestore?'warm-restore':exerciseWindowCache?'window-cache':exerciseBodyCancel?'body-cancel':exerciseLongerRestore?'longer':exerciseHistoricalScope?'scope':exercisePlayerPreheat?'preheat-ui':exerciseRuntimeJSONL?'jsonl':exerciseLegacyLoad?'legacy-load':exerciseNativeLoadCompatibility?'load-compatibility':exerciseWindowPreheat?'window-preheat':exercisePreheatPriority?'preheat-priority':exerciseConfigurationApply?'apply':exerciseTimelineNavigation?'navigation':exerciseTimelinePreheat?'preheat':exerciseTimelineAdjacent?'adjacent':exerciseAutomaticHistorical?true:exerciseHistoricalPacing?'pacing':exerciseHistoricalSourceReuse?'reuse':exerciseHistoricalSourceProof?'proof':exerciseHistoricalSourceRecords?'records':exerciseDefaultAnchors?'default':exercisePeriodicAnchors||exerciseRestoreUI)+')';report[key]=exerciseHistoricalBackground||exerciseTimelineCatalog||exerciseLongRestore||exerciseTimelineFork||exerciseSourceController||exerciseHistoricalWindow||exerciseNativeHistory||exerciseSlotHistory||exerciseImplicitHistory||exerciseHistoryBatch||exerciseInventoryHistoryExtraction||exerciseRuntimeDiagnostics||exerciseLongChain?await observedProbe(client,initialExpression,report,key,exerciseLongRestore||exerciseHealthyLoad?240:180):await client.evaluate(initialExpression);
            if(exerciseStoredDownload)await verifyStoredDownload(report[key],'stored-start');
            if(exerciseFullChainContainer)await verifyFullChainDownload(report[key]);
            if(report[key]?.status!=='passed')throw Error('Explicit persistent timeline checks failed');save();
            if(report[key].restartRequired){
                await restartOwnedBrowser(restartKey);
                report.stage='timeline-after-process-restart';save();
                const resumeExpression='('+exercise.toString()+')('+JSON.stringify('resume')+','+JSON.stringify(report[key])+','+JSON.stringify(exerciseFullStoredRecords?'full-stored-records':exerciseFullChainRecords?'full-records':exerciseFullChainContainer?'full-container':exerciseNormalCompletion?'completion':exerciseStoredDownload?'stored-download':exerciseTimelineAudit?'audit-import':exerciseStoredArchive?'stored-archive':exerciseImportedRestore?'import-restore':exerciseTimelineImport?'import':exerciseTimelineArchive?'archive':exerciseAttachmentPersistence?'persistence':exerciseWarmRestore?'warm-restore':exerciseWindowCache?'window-cache':exerciseBodyCancel?'body-cancel':exerciseLongerRestore?'longer':exerciseHistoricalScope?'scope':exercisePlayerPreheat?'preheat-ui':exerciseRuntimeJSONL?'jsonl':exerciseLegacyLoad?'legacy-load':exerciseNativeLoadCompatibility?'load-compatibility':exerciseWindowPreheat?'window-preheat':exercisePreheatPriority?'preheat-priority':exerciseConfigurationApply?'apply':exerciseTimelineNavigation?'navigation':exerciseTimelinePreheat?'preheat':exerciseTimelineAdjacent?'adjacent':exerciseAutomaticHistorical?true:exerciseHistoricalPacing?'pacing':exerciseHistoricalSourceReuse?'reuse':exerciseHistoricalSourceProof?'proof':exerciseHistoricalSourceRecords?'records':exerciseDefaultAnchors?'default':exercisePeriodicAnchors||exerciseRestoreUI)+')';report[resumeKey]=exerciseHistoricalBackground||exerciseTimelineCatalog||exerciseLongRestore||exerciseTimelineFork||exerciseSourceController||exerciseHistoricalWindow||exerciseNativeHistory||exerciseSlotHistory||exerciseImplicitHistory||exerciseHistoryBatch||exerciseInventoryHistoryExtraction||exerciseRuntimeDiagnostics||exerciseLongChain?await observedProbe(client,resumeExpression,report,resumeKey,exerciseLongRestore||exerciseHealthyLoad?240:180):await client.evaluate(resumeExpression);
                if(exerciseStoredDownload)await verifyStoredDownload(report[resumeKey],'stored-resume');
                if(exerciseFullChainContainer&&fullChainDisk){report.fullChainColdRead=await inspectFullChain(fullChainDisk,fullChainProof);save();}
                if(report[resumeKey]?.status!=='passed')throw Error('Cache-free persistent reconstruction after process restart failed');save();
            }
        }
        if(exerciseMomentDelta){
            report.stage='moment-delta';save();const exercise=require('../tests/browser-moment-delta.cjs');
            report.momentDelta=await client.evaluate('('+exercise.toString()+')()');
            if(report.momentDelta?.status!=='passed')throw Error('Real moment delta checks failed');save();
        }
        if(exerciseSessionRestore){
            report.stage='session-restore';save();const exercise=require(exerciseNativeSaveRestore?'../tests/browser-native-save-restore.cjs':'../tests/browser-session-restore.cjs'),mode=process.argv.includes('--legacy-migration')?'legacy':exerciseArchiveNativeRestore?'archive':exerciseNativeSaveRestoreUI?'ui':process.argv.includes('--receipt-failure')?'receipt':'flow';
            report.sessionRestore=await client.evaluate('('+exercise.toString()+')('+JSON.stringify('start')+',null,'+JSON.stringify(mode)+')');
            if(report.sessionRestore?.status!=='passed')throw Error('Protected session restoration failed');save();
            const previous=(await client.send('Page.getFrameTree')).frameTree.frame.loaderId;await client.send('Page.reload',{ignoreCache:true});
            report.restoreReloadLoaderId=await waitForNewDocument(client,previous,45);
            await waitFor(client,'document.readyState==="complete" && !!(window.AutoBackup2Rewind||window.AutoBackup2Backup)?.prepareSessionRestore && typeof JSON._real_stringify==="function"',45);
            report.sessionRestoreResume=await client.evaluate('('+exercise.toString()+')('+JSON.stringify('resume')+','+JSON.stringify(report.sessionRestore)+','+JSON.stringify(mode)+')');
            if(report.sessionRestoreResume?.status!=='passed')throw Error('Persistent recovery guard failed after reload');save();
            if(mode==='legacy'){
                const outFile=path.join(folder,'migrated.save'),item=report.sessionRestoreResume.exported;
                fs.writeFileSync(outFile,item.body,{flag:'wx'});
                if(digest(fs.readFileSync(outFile))!==item.sha256)throw Error('Migration export mismatch');
                delete item.body;
                if(profile==='combined'){
                    const source=record.profiles.find(p=>p.profile==='backup-only');
                    if(source.browserProfile.path===report.browserProfile.path||source.origin===report.origin)throw Error('Independent migration target required');
                    const file=fs.readFileSync(path.join(out,'backup-only','migrated.save'),'utf8');
                    const expected=source.sessionRestoreResume.exported;
                    if(digest(file)!==expected.sha256)throw Error('Migration source changed');
                    async function loadMigrated(text,expected){
                        const api=window.AutoBackup2Backup,{State,Engine,Save}=SugarCube;
                        const prep=await api.prepareNativeSaveRestore(text);
                        if(!prep.ok||!(await api.readSafetyCopy(prep.value.operationId)).value?.usable)throw Error('Migration safety unavailable');
                        const result=await api.applySessionRestore(prep.value.operationId);
                        if(!result.ok||!result.value.receiptVerified||result.value.targetSha256!==expected.sha256||
                            State.variables.ab2MigratedStep!==expected.marker||State.activeIndex!==expected.index)throw Error('Migration cross-profile identity mismatch');
                        Engine.play(State.passage);
                        const index=State.activeIndex,next=Save.serialize();
                        State.variables.ab2MigratedStep='pre-load sentinel';
                        if(!next||Save.deserialize(next)===null||State.activeIndex!==index||State.variables.ab2MigratedStep!==expected.marker)throw Error('Migration resave failed');
                        return {status:'passed',operationId:prep.value.operationId,sourceSha256:expected.sha256};
                    }
                    report.crossMigration=await client.evaluate('('+loadMigrated.toString()+')('+JSON.stringify(file)+','+JSON.stringify(expected)+')');
                }
                save();
            }
        }
        if(exerciseRestoreSemantics){
            report.stage='restore-semantics';save();const exercise=require('../tests/browser-restore-semantics.cjs');
            const bytes=fs.readFileSync((process.env.AB_SAMPLE || (()=>{throw Error('Set AB_SAMPLE')})()));
            if(digest(bytes)!==(process.env.AB_SAMPLE_SHA256 || (()=>{throw Error('Set AB_SAMPLE_SHA256')})()))throw Error('Restore semantics save identity changed');
            report.restoreSemantics=await client.evaluate('('+exercise.toString()+')('+JSON.stringify(bytes.toString('utf8'))+','+JSON.stringify(process.argv.includes('--fresh-native'))+')');
            if(report.restoreSemantics?.status!=='passed')throw Error('Restore semantics checks failed');save();
        }
        if(exerciseRecoverySafety){
            report.stage='recovery-safety';save();const exercise=require('../tests/browser-recovery-safety.cjs');
            const bytes=fs.readFileSync((process.env.AB_SAMPLE || (()=>{throw Error('Set AB_SAMPLE')})()));
            if(digest(bytes)!==(process.env.AB_SAMPLE_SHA256 || (()=>{throw Error('Set AB_SAMPLE_SHA256')})()))throw Error('Recovery real save identity changed');
            report.recoverySafety=await client.evaluate('('+exercise.toString()+')('+JSON.stringify('start')+',null,'+JSON.stringify(bytes.toString('utf8'))+')');
            if(report.recoverySafety?.status!=='passed')throw Error('Recovery safety copy checks failed');save();
            const previous=(await client.send('Page.getFrameTree')).frameTree.frame.loaderId;await client.send('Page.reload',{ignoreCache:true});
            report.recoveryReloadLoaderId=await waitForNewDocument(client,previous,45);
            await waitFor(client,'document.readyState==="complete" && !!(window.AutoBackup2Rewind||window.AutoBackup2Backup)?.readSafetyCopy && typeof JSON._real_stringify==="function"',45);
            report.recoverySafetyResume=await client.evaluate('('+exercise.toString()+')('+JSON.stringify('resume')+','+JSON.stringify(report.recoverySafety)+')');
            if(report.recoverySafetyResume?.status!=='passed')throw Error('Recovery safety copy reload failed');save();
        }
        if(exerciseOperationCoordinator){
            report.stage='operation-coordinator';save();const exercise=require('../tests/browser-operation-coordinator.cjs');
            report.operationCoordinator=await client.evaluate('('+exercise.toString()+')()');
            if(report.operationCoordinator?.status!=='passed')throw Error('Real operation coordination failed');save();
        }
        if(exerciseCoreP1){
            const source=(process.env.AB_SAMPLE || (()=>{throw Error('Set AB_SAMPLE')})());
            const bytes=fs.readFileSync(source);if(digest(bytes)!==(process.env.AB_SAMPLE_SHA256 || (()=>{throw Error('Set AB_SAMPLE_SHA256')})()))throw Error('Reviewed real save identity changed');
            report.stage='core-p1-observation';report.coreP1Input={path:source,sha256:digest(bytes),bytes:bytes.length};save();
            const probe=require('../tests/browser-core-p1.cjs'),observed=await client.evaluate('('+probe.toString()+')('+JSON.stringify(bytes.toString('utf8'))+','+JSON.stringify(exerciseMomentCodec&&profile!=='backup-only')+','+JSON.stringify(exerciseSessionSnapshot)+')');
            if(observed?.status!=='observed')throw Error('P1 observation did not complete');
            for(const key of Object.keys(observed.wires)){
                const meta=observed.wires[key],chunks=[];
                for(let offset=0;offset<meta.chars;offset+=120000)chunks.push(await client.evaluate('window.__ab2P1Private['+JSON.stringify(key)+'].slice('+offset+','+(offset+120000)+')'));
                const bytes=Buffer.from(chunks.join(''),'utf8');if(bytes.length!==meta.bytes||digest(bytes)!==meta.sha256)throw Error('Private P1 evidence chunk checksum mismatch');
                fs.writeFileSync(path.join(folder,key+'.json'),bytes,{flag:'wx'});
            }
            await client.evaluate('delete window.__ab2P1Private');
            report.coreP1=observed;save();
        }
        if((exerciseSlots || exerciseArchive || exerciseUI || exerciseAllNative) && profile !== 'rewind-only') {
            report.stage='owned-slot-fixtures';save();
            const exercise=require('../tests/browser-slots.cjs');
            report.slotChecks=await client.evaluate('('+exercise.toString()+')()');
            if(report.slotChecks?.status!=='passed')throw new Error('Owned slot checks failed');
            save();
        }
        if(exerciseRepository && profile !== 'rewind-only') {
            report.stage='owned-backup-repository';save();
            const exercise=require('../tests/browser-repository.cjs');
            const downloadFolder=path.join(folder,'downloads');fs.mkdirSync(downloadFolder,{recursive:true});
            await client.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloadFolder,eventsEnabled:true});
            const first=await client.evaluate('('+exercise.toString()+')('+JSON.stringify('start')+',null,'+JSON.stringify(profile)+')');
            report.repositoryStart=first;save();
            const point=await client.evaluate('(()=>{const r=document.getElementById("ab2-owned-download").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()');
            await client.send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point});
            await client.send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point});
            const downloadFile=path.join(downloadFolder,first.filename);
            for(let n=0;n<100&&!fs.existsSync(downloadFile);n++)await pause(100);
            if(!fs.existsSync(downloadFile))throw new Error('Owned native .save download not observed');
            const disk=fs.readFileSync(downloadFile);
            if(digest(disk)!==first.sha256 || disk.length!==first.byteCount)throw new Error('Native .save disk content mismatch');
            report.nativeDownload={productReceipt:await client.evaluate('window.__ab2DownloadReceipt'),fileSha256:digest(disk),byteCount:disk.length,events:downloadEvents.slice()};
            if(!report.nativeDownload.productReceipt?.ok || report.nativeDownload.productReceipt.value.diskConfirmed!==false)throw new Error('Incorrect download receipt');
            await client.evaluate('AutoBackup2Backup.releaseNativeExport(window.__ab2DownloadHandle)');
            const beforeReload=(await client.send('Page.getFrameTree')).frameTree.frame.loaderId;
            await client.send('Page.reload',{ignoreCache:true});
            const afterReload=await waitForNewDocument(client,beforeReload,45);
            await waitFor(client,'document.readyState==="complete" && !!window.AutoBackup2Backup?.readImplicit && !!window.SugarCube?.State && typeof JSON._real_stringify==="function"',45);
            report.repositoryReloadLoaderId=afterReload;
            report.repositoryResume=await client.evaluate('('+exercise.toString()+')('+JSON.stringify('resume')+','+JSON.stringify(first)+','+JSON.stringify(profile)+')');
            save();
        }
        if(exercisePin && profile !== 'rewind-only') {
            report.stage='owned-pinned-management';save();
            const exercise=require('../tests/browser-pin.cjs');
            report.pinChecks=await client.evaluate('('+exercise.toString()+')('+JSON.stringify('start')+')');save();
            const previousDocument=(await client.send('Page.getFrameTree')).frameTree.frame.loaderId;
            await client.send('Page.reload',{ignoreCache:true});
            report.pinReloadLoaderId=await waitForNewDocument(client,previousDocument,45);
            await waitFor(client,'document.readyState==="complete" && !!window.AutoBackup2Backup?.setImplicitPinned && typeof JSON._real_stringify==="function"',45);
            report.pinResume=await client.evaluate('('+exercise.toString()+')('+JSON.stringify('resume')+','+JSON.stringify(report.pinChecks)+')');save();
        }
        if(exerciseLibrary && profile !== 'rewind-only') {
            report.stage='owned-library-ui';save();
            const exercise=require('../tests/browser-library.cjs');report.librarySeed=[];
            for(let batch=0;batch<4;batch++){report.librarySeed.push(await client.evaluate('('+exercise.toString()+')('+JSON.stringify('seed')+','+batch+')'));save();}
            const downloadFolder=path.join(folder,'downloads');fs.mkdirSync(downloadFolder,{recursive:true});
            await client.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloadFolder,eventsEnabled:true});
            const firstEvent=downloadEvents.length;
            report.libraryChecks=await client.evaluate('('+exercise.toString()+')('+JSON.stringify('page')+')');save();
            if(downloadEvents.length!==firstEvent)throw new Error('Library downloaded before explicit click');
            await client.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:false});
            const layout=await client.evaluate('(()=>{const d=document.getElementById("ab2-library-dialog");return {width:d.getBoundingClientRect().width,client:d.clientWidth,scroll:d.scrollWidth,viewport:innerWidth};})()');
            if(layout.width>390||layout.scroll>layout.client+1)throw new Error('Library narrow UI overflows');report.libraryLayout=layout;
            await client.evaluate('document.getElementById("ab2-library-download").scrollIntoView({block:"center"})');
            const screenshot=await client.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
            fs.writeFileSync(path.join(folder,'library-narrow.png'),Buffer.from(screenshot.data,'base64'),{flag:'wx'});
            const point=await client.evaluate('(()=>{const b=document.getElementById("ab2-library-download"),r=b.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;if(b.disabled||!b.contains(document.elementFromPoint(x,y)))throw Error("Library download obscured");return {x:x,y:y};})()');
            await client.send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point});
            await client.send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point});
            const diskFile=path.join(downloadFolder,report.libraryChecks.filename);
            for(let n=0;n<100&&!fs.existsSync(diskFile);n++)await pause(100);
            if(!fs.existsSync(diskFile))throw new Error('Library .save not observed');
            const disk=fs.readFileSync(diskFile);if(digest(disk)!==report.libraryChecks.sha256||disk.length!==report.libraryChecks.byteCount)throw new Error('Library .save bytes differ from verified payload');
            const lz=require('../tests/private/lz.cjs'),native=JSON.parse(lz.decompressFromBase64(disk.toString('utf8')));
            if(native.state.history.length!==2||native.state.history[1].variables.value!==2)throw new Error('Library native save body mismatch');
            report.libraryDownload={sha256:digest(disk),bytes:disk.length,events:downloadEvents.slice(firstEvent),nativePayloadVerified:true};
            report.libraryClose=await client.evaluate('('+exercise.toString()+')('+JSON.stringify('downloaded')+')');
            await client.evaluate('AutoBackup2Backup.dispose()');
            if(!await client.evaluate('!document.getElementById("ab2-backup-ui")&&!document.getElementById("ab2-library-dialog")'))throw new Error('Library dispose retained UI');
            report.libraryDisposed=true;save();
        }
        if(exerciseDeleteBatch && profile !== 'rewind-only') {
            report.stage='owned-batch-delete';save();const exercise=require('../tests/browser-delete-batch.cjs');
            report.batchDeleteStart=await client.evaluate('('+exercise.toString()+')('+JSON.stringify('start')+')');
            if(report.batchDeleteStart?.status!=='passed')throw Error('Owned batch deletion checks failed');save();
            if(exerciseDeleteBatchUI){
                const uiExercise=require('../tests/browser-delete-batch-ui.cjs');
                report.batchDeleteUI=await client.evaluate('('+uiExercise.toString()+')('+JSON.stringify('start')+','+JSON.stringify(report.batchDeleteStart)+')');
                if(report.batchDeleteUI?.status!=='passed')throw Error('Owned batch deletion UI checks failed');save();
                await client.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:false});
                report.batchDeleteLayout=await client.evaluate('(()=>{const d=document.getElementById("ab2-library-dialog");d.scrollTop=0;return {width:innerWidth,client:d.clientWidth,scroll:d.scrollWidth,confirmation:!document.getElementById("ab2-library-batch-confirm").hidden};})()');
                if(report.batchDeleteLayout.scroll>report.batchDeleteLayout.client+1||!report.batchDeleteLayout.confirmation)throw Error('Batch deletion narrow layout overflow');
                const shot=await client.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});fs.writeFileSync(path.join(folder,'batch-delete-narrow.png'),Buffer.from(shot.data,'base64'),{flag:'wx'});
                report.batchDeleteUIFinish=await client.evaluate('('+uiExercise.toString()+')('+JSON.stringify('finish')+')');
                if(report.batchDeleteUIFinish?.status!=='passed')throw Error('Batch UI final keep failed');save();
            }
            const previous=(await client.send('Page.getFrameTree')).frameTree.frame.loaderId;
            await client.send('Page.reload',{ignoreCache:true});
            report.batchDeleteReloadLoaderId=await waitForNewDocument(client,previous,45);
            await waitFor(client,'document.readyState==="complete" && !!window.AutoBackup2Backup?.deleteImplicitBatch && !!window.SugarCube?.State && typeof JSON._real_stringify==="function"',45);
            const resume=Object.assign({},report.batchDeleteStart,exerciseDeleteBatchUI?{remaining:report.batchDeleteUI.remaining}:{});
            report.batchDeleteResume=await client.evaluate('('+exercise.toString()+')('+JSON.stringify('resume')+','+JSON.stringify(resume)+')');
            if(report.batchDeleteResume?.status!=='passed')throw Error('Owned batch deletion reload checks failed');save();
        }
        if(exerciseDelete && profile !== 'rewind-only') {
            report.stage='owned-single-delete';save();const exercise=require('../tests/browser-delete.cjs');
            report.deleteStart=await client.evaluate('('+exercise.toString()+')('+JSON.stringify('start')+')');
            if(report.deleteStart?.status!=='passed')throw Error('Owned single deletion checks failed');save();
            const previous=(await client.send('Page.getFrameTree')).frameTree.frame.loaderId;
            await client.send('Page.reload',{ignoreCache:true});
            report.deleteReloadLoaderId=await waitForNewDocument(client,previous,45);
            await waitFor(client,'document.readyState==="complete" && !!window.AutoBackup2Backup?.deleteImplicit && !!window.SugarCube?.State && typeof JSON._real_stringify==="function"',45);
            report.deleteResume=await client.evaluate('('+exercise.toString()+')('+JSON.stringify('resume')+','+JSON.stringify(report.deleteStart)+')');
            if(report.deleteResume?.status!=='passed')throw Error('Owned single deletion reload checks failed');save();
        }
        if(exerciseAllNative && profile !== 'rewind-only') {
            report.stage='owned-all-native';save();const exercise=require('../tests/browser-all-native.cjs');report.allNativeSeed=[];
            const total=exerciseAllNativeUI?511:105;
            for(let batch=0;batch<Math.ceil(total/20);batch++){report.allNativeSeed.push(await client.evaluate('('+exercise.toString()+')('+JSON.stringify('seed')+','+batch+','+JSON.stringify(profile)+','+total+')'));save();}
            const result=await client.evaluate('('+exercise.toString()+')('+JSON.stringify('collect')+',null,'+JSON.stringify(profile)+','+total+','+exerciseAllNativeRecords+')');
            if(result?.status!=='passed')throw Error('All-native checks failed');
            const disk=Buffer.from(result.archiveBytes);delete result.archiveBytes;
            fs.writeFileSync(path.join(folder,'all-native.zip'),disk,{flag:'wx'});
            if(digest(disk)!==result.archiveSha256)throw Error('All-native ZIP hash mismatch');
            const Parser=require('../tests/jszip-fixture.cjs'),zip=await Parser.loadAsync(disk,{checkCRC32:true});
            const manifest=JSON.parse(await zip.file('manifest.json').async('string'));
            if(manifest.completion!=='complete'||manifest.coverage.fullClone!==false||manifest.entries.length!==total+4+(exerciseAllNativeRecords?total:0))throw Error('All-native ZIP coverage mismatch');
            if(exerciseAllNativeRecords&&(manifest.packageVersion!==5||manifest.implicitRecords.entries.length!==total))throw Error('Collected metadata selection incomplete');
            const actual=Object.keys(zip.files).filter(name=>!zip.files[name].dir).sort();
            if(JSON.stringify(actual)!==JSON.stringify(['manifest.json',...manifest.entries.map(entry=>entry.path)].sort()))throw Error('All-native ZIP content mismatch');
            for(const entry of manifest.entries){
                const bytes=await zip.file(entry.path).async('nodebuffer');
                if(bytes.length!==entry.bytes||digest(bytes)!==entry.sha256)throw Error('All-native entry hash mismatch');
                if(entry.kind==='implicit-record'){const record=JSON.parse(bytes.toString('utf8'));if(record.backupId===result.pinnedRecord.backupId&&JSON.stringify(record)!==JSON.stringify(result.pinnedRecord))throw Error('Independent pinned metadata differs');continue;}
                const native=JSON.parse(require('../tests/private/lz.cjs').decompressFromBase64(bytes.toString('utf8')));
                if(entry.kind==='current-save'){
                    if(native.state.history.length!==125||native.state.history[124].variables.value!==124)throw Error('All-native current lost full frozen history');
                }else if(native.state.history.length!==2||native.state.history[1].variables.value!==2)throw Error('All-native normal body mismatch');
            }
            report.allNativeChecks={...result,independentZipVerified:true,allSaveHashes:true};save();
            if(exerciseAllNativeUI){
                const downloadFolder=path.join(folder,'downloads');fs.mkdirSync(downloadFolder);
                await client.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloadFolder,eventsEnabled:true});
                report.allNativeUI=[];
                for(const phase of ['ui-selected','ui-all']){
                    const eventStart=downloadEvents.length;
                    const prepared=await client.evaluate('('+exercise.toString()+')('+JSON.stringify(phase)+')');
                    if(downloadEvents.length!==eventStart)throw Error('All-native UI downloaded before an explicit click');
                    await client.evaluate('document.getElementById("ab2-backup-main").scrollIntoView({block:"center"})');
                    report.allNativeHitObservations=report.allNativeHitObservations||[];
                    report.allNativeHitObservations.push(await client.evaluate('(()=>{const b=document.getElementById("ab2-backup-main"),r=b.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2,h=document.elementFromPoint(x,y);return {phase:'+JSON.stringify(phase)+',x,y,width:r.width,height:r.height,disabled:b.disabled,hitId:h?.id||null,hitTag:h?.tagName||null,barClass:document.getElementById("ui-bar").className,visibleHit:b.contains(h)};})()'));save();
                    // Sidebar CSS may still be opening; observe this exact owned control before dispatch.
                    await waitFor(client,'(()=>{const b=document.getElementById("ab2-backup-main"),r=b.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return !b.disabled&&r.width>0&&r.height>0&&b.contains(document.elementFromPoint(x,y));})()',5);
                    const point=await client.evaluate('(()=>{const b=document.getElementById("ab2-backup-main"),r=b.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;if(b.disabled||!b.contains(document.elementFromPoint(x,y)))throw Error("Owned all-native download obscured");return {x,y};})()');
                    await client.send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point});
                    await client.send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point});
                    let begun;
                    for(let n=0;n<150;n++){begun=downloadEvents.slice(eventStart).find(event=>event.method==='Browser.downloadWillBegin');if(begun&&downloadEvents.some(event=>event.method==='Browser.downloadProgress'&&event.params.guid===begun.params.guid&&event.params.state==='completed'))break;await pause(100);}
                    if(!begun||!downloadEvents.some(event=>event.method==='Browser.downloadProgress'&&event.params.guid===begun.params.guid&&event.params.state==='completed')||!/^[-0-9a-f]{36}\.zip$/.test(begun.params.suggestedFilename))throw Error('Owned all-native download not observed');
                    const disk=fs.readFileSync(path.join(downloadFolder,begun.params.suggestedFilename)),parsed=await Parser.loadAsync(disk,{checkCRC32:true});
                    const m=JSON.parse(await parsed.file('manifest.json').async('string')),expected=phase==='ui-all'?total+4:1;
                    if(m.entries.length!==expected||m.coverage.fullClone!==false||m.completion!=='complete')throw Error('All-native UI ZIP selection mismatch');
                    for(const entry of m.entries){
                        const bytes=await parsed.file(entry.path).async('nodebuffer');
                        if(bytes.length!==entry.bytes||digest(bytes)!==entry.sha256)throw Error('All-native UI ZIP hash mismatch');
                        const native=JSON.parse(require('../tests/private/lz.cjs').decompressFromBase64(bytes.toString('utf8')));
                        if(entry.kind==='current-save'?(native.state.history.length!==125||native.state.history[124].variables.value!==124):(native.state.history.length!==2||native.state.history[1].variables.value!==2))throw Error('All-native UI normal body mismatch');
                    }
                    report.allNativeUI.push({phase,prepared,filename:begun.params.suggestedFilename,saves:expected,sha256:digest(disk),independentCRC:true,allHashes:true});save();
                }
                report.allNativeUIReceipt=await client.evaluate('('+exercise.toString()+')('+JSON.stringify('ui-downloaded')+')');
                await client.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:false});
                report.allNativeUILayout=await client.evaluate('(()=>{const d=document.getElementById("ab2-backup-panel");return {width:d.getBoundingClientRect().width,client:d.clientWidth,scroll:d.scrollWidth};})()');
                if(report.allNativeUILayout.width>390||report.allNativeUILayout.scroll>report.allNativeUILayout.client+1)throw Error('All-native UI overflows narrow viewport');
                await client.evaluate('document.getElementById("ab2-backup-all-native").scrollIntoView({block:"center"})');
                const screenshot=await client.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
                fs.writeFileSync(path.join(folder,'all-native-narrow.png'),Buffer.from(screenshot.data,'base64'),{flag:'wx'});save();
            }
            report.allNativeDisposed=await client.evaluate('('+exercise.toString()+')('+JSON.stringify('dispose')+')');save();
        }
        if(exerciseFirstExportState && profile !== 'rewind-only') {
            report.stage='owned-first-export-state';save();
            const exercise=require('../tests/browser-first-export-state.cjs');
            const first=await client.evaluate('('+exercise.toString()+')('+JSON.stringify('start')+')');
            if(first?.status!=='passed')throw Error('First-export state checks failed');
            const disk=Buffer.from(first.archiveBytes);delete first.archiveBytes;
            fs.writeFileSync(path.join(folder,'state-export.zip'),disk,{flag:'wx'});
            if(digest(disk)!==first.archiveSha256)throw Error('State ZIP bytes/hash mismatch');
            const JSZip=require('../tests/jszip-fixture.cjs'),zip=await JSZip.loadAsync(disk,{checkCRC32:true});
            const manifest=JSON.parse(await zip.file('manifest.json').async('string'));
            if(manifest.continuity.state!=='included'||manifest.coverage.fullClone!==false)throw Error('Wrong state ZIP coverage');
            const actual=Object.keys(zip.files).filter(name=>!zip.files[name].dir).sort();
            if(JSON.stringify(actual)!==JSON.stringify(['manifest.json',...manifest.entries.map(entry=>entry.path)].sort()))throw Error('Unexpected state ZIP content');
            for(const entry of manifest.entries){
                const bytes=await zip.file(entry.path).async('nodebuffer');
                if(bytes.length!==entry.bytes||digest(bytes)!==entry.sha256)throw Error('State ZIP entry checksum mismatch');
            }
            if(JSON.stringify(JSON.parse(await zip.file('state/continuity.json').async('string')))!==JSON.stringify(first.record))throw Error('State export changed the saved prompt outcome');
            report.firstExportStart={...first,independentZipVerified:true};save();
            const beforeReload=(await client.send('Page.getFrameTree')).frameTree.frame.loaderId;
            await client.send('Page.reload',{ignoreCache:true});
            report.firstExportReloadLoaderId=await waitForNewDocument(client,beforeReload,45);
            await waitFor(client,'document.readyState==="complete" && !!window.AutoBackup2Backup?.readFirstExportRecord && !!window.SugarCube?.State && typeof JSON._real_stringify==="function"',45);
            report.firstExportResume=await client.evaluate('('+exercise.toString()+')('+JSON.stringify('resume')+','+JSON.stringify(first)+')');
            if(report.firstExportResume?.status!=='passed')throw Error('First-export state reload checks failed');
            save();
        }
        if(exerciseQuery && profile !== 'rewind-only') {
            report.stage='owned-library-query';save();const exercise=require('../tests/browser-query.cjs');report.querySeed=[];
            for(let batch=0;batch<21;batch++){report.querySeed.push(await client.evaluate('('+exercise.toString()+')('+JSON.stringify('seed')+','+batch+')'));save();}
            report.queryChecks=await client.evaluate('('+exercise.toString()+')('+JSON.stringify('query')+')');save();
            await client.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:false});
            report.queryLayout=await client.evaluate('(()=>{const d=document.getElementById("ab2-library-dialog");return {width:d.getBoundingClientRect().width,client:d.clientWidth,scroll:d.scrollWidth};})()');
            if(report.queryLayout.width>390||report.queryLayout.scroll>report.queryLayout.client+1)throw Error('Query UI overflows narrow viewport');
            await client.evaluate('document.getElementById("ab2-library-query").scrollIntoView({block:"center"})');
            const screenshot=await client.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
            fs.writeFileSync(path.join(folder,'query-narrow.png'),Buffer.from(screenshot.data,'base64'),{flag:'wx'});
            await client.evaluate('AutoBackup2Backup.dispose()');
            if(!await client.evaluate('!document.getElementById("ab2-backup-ui")&&!document.getElementById("ab2-library-dialog")'))throw Error('Query dispose retained UI');
            report.queryDisposed=true;save();
        }
        if(exerciseManual && profile !== 'rewind-only') {
            report.stage='owned-manual-current';save();
            const exercise=require('../tests/browser-manual.cjs');
            const downloadFolder=path.join(folder,'downloads');fs.mkdirSync(downloadFolder,{recursive:true});
            await client.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloadFolder,eventsEnabled:true});
            const firstEvent=downloadEvents.length;
            report.manualChecks=await client.evaluate('('+exercise.toString()+')('+JSON.stringify('saved')+','+JSON.stringify(profile)+')');save();
            if(downloadEvents.length!==firstEvent)throw Error('Manual save downloaded without an explicit click');
            await client.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:false});
            report.manualLayout=await client.evaluate('(()=>{const d=document.getElementById("ab2-library-dialog");return {width:d.getBoundingClientRect().width,client:d.clientWidth,scroll:d.scrollWidth};})()');
            if(report.manualLayout.width>390||report.manualLayout.scroll>report.manualLayout.client+1)throw Error('Manual UI overflows narrow viewport');
            await client.evaluate('document.getElementById("ab2-library-save").scrollIntoView({block:"center"})');
            const screenshot=await client.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
            fs.writeFileSync(path.join(folder,'manual-narrow.png'),Buffer.from(screenshot.data,'base64'),{flag:'wx'});
            await client.evaluate('document.getElementById("ab2-library-download").scrollIntoView({block:"center"})');
            const point=await client.evaluate('(()=>{const b=document.getElementById("ab2-library-download"),r=b.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;if(b.disabled||!b.contains(document.elementFromPoint(x,y)))throw Error("Manual download obscured");return {x:x,y:y};})()');
            await client.send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point});
            await client.send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point});
            const diskFile=path.join(downloadFolder,report.manualChecks.filename);
            for(let n=0;n<100&&!fs.existsSync(diskFile);n++)await pause(100);
            if(!fs.existsSync(diskFile))throw Error('Manual native .save not observed');
            const disk=fs.readFileSync(diskFile);
            if(digest(disk)!==report.manualChecks.sha256||disk.length!==report.manualChecks.byteCount)throw Error('Manual download hash/bytes mismatch');
            const lz=require('../tests/private/lz.cjs'),native=JSON.parse(lz.decompressFromBase64(disk.toString('utf8')));
            if(native.state.history.length!==125||native.state.history[124].variables.value!==124)throw Error('Independent manual .save history mismatch');
            report.manualDownload={sha256:digest(disk),bytes:disk.length,historyCount:125,nativePayloadVerified:true};save();
            report.manualRetry=await client.evaluate('('+exercise.toString()+')('+JSON.stringify('retry')+','+JSON.stringify(profile)+')');save();
            const previousDocument=(await client.send('Page.getFrameTree')).frameTree.frame.loaderId;
            await client.send('Page.reload',{ignoreCache:true});report.manualReloadLoaderId=await waitForNewDocument(client,previousDocument,45);
            await waitFor(client,'document.readyState==="complete" && !!window.AutoBackup2Backup?.saveCurrentImplicit && typeof JSON._real_stringify==="function"',45);
            report.manualResume=await client.evaluate('('+exercise.toString()+')('+JSON.stringify('resume')+','+JSON.stringify(profile)+','+JSON.stringify(report.manualRetry)+')');
            await client.evaluate('AutoBackup2Backup.dispose()');
            if(!await client.evaluate('!document.getElementById("ab2-backup-ui")&&!document.getElementById("ab2-library-dialog")'))throw Error('Manual dispose retained UI');
            report.manualDisposed=true;save();
        }
        if((exerciseMods || exerciseArchive || exerciseUI) && profile !== 'rewind-only') {
            report.stage='owned-loader-fixtures';save();
            for(const suffix of ['Z','A']){
                const fixtureBytes=fs.readFileSync(path.join(build,'owned-fixtures',suffix+'.zip')).toString('base64');
                const fixtureName='AutoBackup2-Owned-Fixture-'+suffix;
                await client.evaluate('(async()=>{const c=modUtils.getModLoadController();await c.addModIndexDB('+JSON.stringify(fixtureName)+','+JSON.stringify(fixtureBytes)+');})()');
            }
            const oldDocument=(await client.send('Page.getFrameTree')).frameTree.frame.loaderId;
            await client.send('Page.reload',{ignoreCache:true});
            report.modFixtureLoaderId=await waitForNewDocument(client,oldDocument,45);
            await waitFor(client,'document.readyState==="complete" && !!window.AutoBackup2Backup?.collectMods && !!window.SugarCube?.State && !!modUtils.getMod("AutoBackup2-Owned-Fixture-A") && typeof JSON._real_parse==="function"',45);
            const exercise=require('../tests/browser-mods.cjs');
            report.modChecks=await client.evaluate('('+exercise.toString()+')()');
            const Parser=require('../tests/jszip-fixture.cjs');
            for(let n=0;n<report.modChecks.receipts.length;n++){
                const receipt=report.modChecks.receipts[n],bytes=new Uint8Array(receipt._bytes);
                const parsed=await Parser.loadAsync(bytes,{checkCRC32:true});
                const boot=JSON.parse(await parsed.file('boot.json').async('string'));
                const content=await parsed.file('data/中文.txt').async('string');
                if(boot.name!==receipt.name||boot.version!=='1.0.0'||content!=='owned fixture '+boot.name.slice(-1))throw new Error('Independent mod ZIP verification failed');
                if(digest(bytes)!==receipt.sha256)throw new Error('Independent mod byte SHA mismatch');
                fs.writeFileSync(path.join(folder,'repacked-fixture-'+n+'.zip'),bytes,{flag:'wx'});
                delete receipt._bytes;receipt.independentZipParser='Pinned JSZip 3.10.1';
            }
            save();
        }
        if(exerciseLogBudgetBoundary){report.stage='log-budget-boundary';save();const exercise=require('../tests/browser-log-budget-boundary.cjs'),proof=await observedProbe(client,'('+exercise.toString()+')()',report,'logBudgetBoundary',300);if(proof.status!=='passed')throw Error('Boundary proof failed');report.logBudgetBoundary=proof;save();if(logBudgetMetricsOnly){const released=await client.evaluate('(()=>{document.getElementById("ab2-boundary-download").remove();return AutoBackup2Backup.releaseExport('+JSON.stringify(proof.handle)+');})()');if(!released.ok)throw Error('Metrics repeat URL release failed');report.logBudgetBoundaryMetricsOnly={downloadSkipped:true,released:true};save();}else{const target=path.join(folder,'downloads-log-boundary');fs.mkdirSync(target);const start=downloadEvents.length;await client.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:target,eventsEnabled:true});const point=await client.evaluate('(()=>{const r=document.getElementById("ab2-boundary-download").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()');if(downloadEvents.length!==start)throw Error('Boundary ZIP downloaded before explicit click');await client.send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point});await client.send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point});let begun;for(let i=0;i<150;i++){begun=downloadEvents.slice(start).find(e=>e.method==='Browser.downloadWillBegin');if(begun&&downloadEvents.some(e=>e.method==='Browser.downloadProgress'&&e.params.guid===begun.params.guid&&e.params.state==='completed'))break;await pause(100);}if(!begun||!downloadEvents.some(e=>e.method==='Browser.downloadProgress'&&e.params.guid===begun.params.guid&&e.params.state==='completed'))throw Error('Boundary download incomplete');const diskFile=path.join(target,proof.filename),disk=fs.readFileSync(diskFile);if(digest(disk)!==proof.sha256||disk.length!==proof.byteCount)throw Error('Boundary disk identity differs');const Parser=require('../tests/jszip-fixture.cjs'),zip=await Parser.loadAsync(disk,{checkCRC32:true}),manifestText=await zip.file('manifest.json').async('string'),manifest=JSON.parse(manifestText);if(digest(Buffer.from(manifestText,'utf8'))!==proof.manifestSha256||manifest.packageVersion!==3||manifest.runtimeLogs.totalEntries!==20000||manifest.runtimeLogs.totalBytes!==16777216)throw Error('Boundary manifest differs');for(const entry of manifest.entries){const body=await zip.file(entry.path).async('nodebuffer');if(body.length!==entry.bytes||digest(body)!==entry.sha256)throw Error('Boundary entry hash differs');}const logs=await zip.file('logs/backup.jsonl').async('string'),rows=logs.split('\n').filter(Boolean).map(JSON.parse),info=JSON.parse(await zip.file('logs/backup.json').async('string'));if(rows.length!==20000||Buffer.byteLength(logs,'utf8')!==16777216||digest(Buffer.from(logs,'utf8'))!==proof.packetSha256||info.sha256!==proof.packetSha256||rows.some(r=>r.scope!==proof.packetScope))throw Error('Independent boundary JSONL differs');const receipt=await client.evaluate('window.__ab2BoundaryReceipt');if(!receipt?.ok||receipt.value.diskConfirmed!==false)throw Error('Boundary receipt differs');const released=await client.evaluate('(()=>{document.getElementById("ab2-boundary-download").remove();return AutoBackup2Backup.releaseExport('+JSON.stringify(proof.handle)+');})()');if(!released.ok)throw Error('Boundary URL release failed');report.logBudgetBoundaryDownload={diskFile,sha256:digest(disk),byteCount:disk.length,independentCRCAndAllEntryHashes:true,independentJSONL:true,explicitClick:true,released:true};save();}}
        if(inspectChainCaseArg){if(profile!=='backup-only')throw Error('Standalone full-chain consumer requires backup-only profile');const sourceCase=path.resolve(inspectChainCaseArg.slice('--inspect-chain-container='.length)),allowed=path.join(workspace,'test-runs')+path.sep;if(!sourceCase.startsWith(allowed))throw Error('Chain fixture must remain inside this task evidence');const source=JSON.parse(fs.readFileSync(path.join(sourceCase,'game-check.json'),'utf8')),combined=source.profiles.find(p=>p.profile==='combined');if(source.status!=='passed'||!combined?.fullChainStartDownload?.independentCRCAndAllEntryHashes)throw Error('Verified producer missing');const file=combined.fullChainStartDownload.diskFile;if(!path.resolve(file).startsWith(sourceCase+path.sep))throw Error('Producer artifact outside case');const disk=fs.readFileSync(file),proof=combined.timelineAttachment.fullContainer;if(digest(disk)!==proof.sha256)throw Error('Producer artifact changed');report.stage='standalone-full-chain-read';report.standaloneFullChainRead=await inspectFullChain(disk,proof);report.standaloneFullChainRead.sourceCase=sourceCase;save();if(process.argv.includes('--import-stored-attachment')){const exercise=require('../tests/browser-archive-stored-import.cjs');report.stage='archive-stored-import';report.archiveStoredImport=await observedProbe(client,'('+exercise.toString()+')('+JSON.stringify({base64:disk.toString('base64'),sha256:proof.sha256,budgets:proof.attachmentBudgets})+')',report,'archiveStoredImport',180);if(report.archiveStoredImport.status!=='passed')throw Error('Original attachment import failed');save();}if(process.argv.includes('--import-normal-record')){const exercise=require('../tests/browser-archive-normal-import.cjs');report.stage='archive-normal-import';report.archiveNormalImport=await observedProbe(client,'('+exercise.toString()+')('+JSON.stringify({base64:disk.toString('base64'),sha256:proof.sha256,budgets:proof.attachmentBudgets})+')',report,'archiveNormalImport',180);if(report.archiveNormalImport.status!=='passed')throw Error('Original normal import failed');save();}if(exerciseBackupStoredRead){const exercise=require('../tests/browser-backup-stored-read.cjs');report.stage='backup-stored-read';report.backupStoredRead=await observedProbe(client,'('+exercise.toString()+')('+JSON.stringify({base64:disk.toString('base64'),sha256:proof.sha256,budgets:proof.attachmentBudgets,collect:exerciseCollectStored,coordinated:exerciseCoordinatedContent})+')',report,'backupStoredRead',180);if(report.backupStoredRead.status!=='passed')throw Error('Standalone stored read failed');if(exerciseCollectStored){const c=report.backupStoredRead.collection,disk=Buffer.from(c.base64,'base64');delete c.base64;if(digest(disk)!==c.sha256||disk.length!==c.byteCount)throw Error('Collected ZIP identity differs');const Parser=require('../tests/jszip-fixture.cjs'),z=await Parser.loadAsync(disk,{checkCRC32:true}),m=JSON.parse(await z.file('manifest.json').async('string'));if(m.packageVersion!==6||m.timelineAttachments.entries.length!==1||m.implicitRecords.entries.length!==1)throw Error('Independent collected selection differs');if(exerciseCoordinatedContent&&(!c.coordinated||JSON.stringify(m.selection.runtimeLogs)!==JSON.stringify(['backup'])||m.runtimeLogs.totalEntries<1))throw Error('Coordinated selected logs missing');for(const entry of m.entries){const bytes=await z.file(entry.path).async('nodebuffer');if(bytes.length!==entry.bytes||digest(bytes)!==entry.sha256)throw Error('Collected entry SHA differs');}fs.writeFileSync(path.join(folder,'collected-stored.zip'),disk,{flag:'wx'});c.independentCRCAndAllEntryHashes=true;}save();}}
        if(exerciseArchive && profile !== 'rewind-only') {
            report.stage='owned-full-archive';save();
            const exercise=require('../tests/browser-archive.cjs');
            const firstEvent=downloadEvents.length;
            const downloadFolder=path.join(folder,'downloads');fs.mkdirSync(downloadFolder,{recursive:true});
            await client.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloadFolder,eventsEnabled:true});
            const prepared=await client.evaluate('('+exercise.toString()+')('+JSON.stringify(exerciseArchiveMultiLog?'multi':exerciseArchiveSettings?'settings':exerciseArchiveLog?'log':null)+')');report.archiveChecks=prepared;save();
            if(!/^[0-9a-f-]{36}\.zip$/.test(prepared.filename))throw new Error('Unsafe generated archive filename');
            const point=await client.evaluate('(()=>{const r=document.getElementById("ab2-owned-archive-download").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()');
            await client.send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point});
            await client.send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point});
            const diskFile=path.join(downloadFolder,prepared.filename);
            for(let n=0;n<100&&!fs.existsSync(diskFile);n++)await pause(100);
            if(!fs.existsSync(diskFile))throw new Error('Full archive download not observed');
            const disk=fs.readFileSync(diskFile);
            if(digest(disk)!==prepared.sha256||disk.length!==prepared.byteCount)throw new Error('Full ZIP disk identity mismatch');
            const inspected=await client.evaluate('(async()=>{const bytes=Uint8Array.from(atob('+JSON.stringify(disk.toString('base64'))+'),x=>x.charCodeAt(0));const r=await AutoBackup2Backup.inspectFullArchive(bytes,{maxEntries:4096,maxArchiveBytes:134217728,maxEntryBytes:134217728,maxMs:60000});if(!r.ok)throw Error(JSON._real_stringify(r));return {sha256:r.value.sha256,byteCount:r.value.byteCount,saves:r.value.saves.length,contentVerified:r.value.contentVerified,completion:r.value.manifest.completion,fullGameClone:r.value.fullGameClone,stateApplied:r.value.stateApplied,persistentDataWritten:r.value.persistentDataWritten,modsInstalled:r.value.modsInstalled,logEntries:r.value.runtimeLog?.entries??null,logSha256:r.value.runtimeLog?.sha256??null,logSourceAuthenticated:r.value.runtimeLog?.sourceAuthenticated??null,logPackets:r.value.runtimeLogs.map(p=>({scope:p.scope,entries:p.entries,byteCount:p.byteCount,sha256:p.sha256,sourceAuthenticated:p.sourceAuthenticated})),settingsRecordSha256:r.value.historicalSettings?.record.recordSha256??null,settingsCoverage:r.value.historicalSettings?.coverage??null,settingsApplied:r.value.historicalSettings?.settingsApplied??null};})()');
            if(inspected.sha256!==digest(disk)||inspected.byteCount!==disk.length||inspected.saves!==3||!inspected.contentVerified||inspected.completion!=='partial'||inspected.fullGameClone||inspected.stateApplied||inspected.persistentDataWritten||inspected.modsInstalled)throw Error('Product read-only container admission failed');report.archiveInspection=inspected;save();
            const Parser=require('../tests/jszip-fixture.cjs'),parsed=await Parser.loadAsync(new Uint8Array(disk),{checkCRC32:true});
            const manifestText=await parsed.file('manifest.json').async('string'),manifest=JSON.parse(manifestText);
            if(exerciseArchiveLog&&!exerciseArchiveMultiLog){const logRoot=manifest.runtimeLog.path.replace(/\.jsonl$/,''),body=await parsed.file(logRoot+'.jsonl').async('string'),info=JSON.parse(await parsed.file(logRoot+'.json').async('string')),rows=body.split('\n').filter(Boolean).map(line=>JSON.parse(line));if(inspected.logEntries!==prepared.logEntries||inspected.logSha256!==prepared.logSha256||inspected.logSourceAuthenticated!==false||rows.length!==prepared.logEntries||digest(Buffer.from(body,'utf8'))!==prepared.logSha256||info.sha256!==prepared.logSha256||info.text!==undefined||info.pendingIncluded!==false)throw Error('Independent runtime log content mismatch');report.archiveLog={entries:rows.length,sha256:info.sha256,source:prepared.logSource,independentJSONL:true,sourceAuthenticated:false};save();}
            if(exerciseArchiveMultiLog){const modules=prepared.logPackets.map(p=>p.scope.split('|')[0]);if(manifest.packageVersion!==3||JSON.stringify(modules)!==JSON.stringify(manifest.selection.runtimeLogs)||inspected.logPackets.length!==modules.length)throw Error('Multi-module selection differs');let entries=0,totalBytes=0;for(const expected of prepared.logPackets){const module=expected.scope.split('|')[0],body=await parsed.file('logs/'+module+'.jsonl').async('string'),info=JSON.parse(await parsed.file('logs/'+module+'.json').async('string')),rows=body.split('\n').filter(Boolean).map(line=>JSON.parse(line)),product=inspected.logPackets.find(p=>p.scope===expected.scope);if(!product||product.sourceAuthenticated!==false||product.sha256!==expected.sha256||rows.length!==expected.entries||Buffer.byteLength(body,'utf8')!==expected.byteCount||digest(Buffer.from(body,'utf8'))!==expected.sha256||info.scope!==expected.scope||info.sha256!==expected.sha256||rows.some(r=>r.scope!==expected.scope))throw Error('Independent module log content mismatch');entries+=rows.length;totalBytes+=Buffer.byteLength(body,'utf8');}if(entries!==manifest.runtimeLogs.totalEntries||totalBytes!==manifest.runtimeLogs.totalBytes||entries>20000||totalBytes>16777216||manifest.runtimeLogs.budget.maxEntries!==20000||manifest.runtimeLogs.budget.maxBytes!==16777216)throw Error('Combined log admission budget differs');report.archiveMultiLog={modules,entries,byteCount:totalBytes,source:prepared.logSource,independentJSONL:true,sourceAuthenticated:false};save();}
            if(exerciseArchiveSettings){const row=JSON.parse(await parsed.file('settings/historical.json').async('string')),{recordSha256,...body}=row;if(recordSha256!==prepared.settingsSha256||digest(Buffer.from(JSON.stringify(body),'utf8'))!==recordSha256||row.settings.historicalDelayMs!==137||row.schemaVersion!==2||row.revision!==undefined||inspected.settingsRecordSha256!==recordSha256||inspected.settingsCoverage!=='historical-runtime-only'||inspected.settingsApplied!==false)throw Error('Independent historical settings mismatch');report.archiveSettings={recordSha256,scope:row.scope,coverage:inspected.settingsCoverage,source:prepared.settingsSource,currentSnapshotNoDatabaseWrite:prepared.settingsNoWrite,independentChecksum:true};save();}
            if(digest(Buffer.from(manifestText,'utf8'))!==prepared.manifestSha256||manifest.completion!=='partial')throw new Error('Full ZIP manifest mismatch');
            const actual=Object.keys(parsed.files).filter(p=>!parsed.files[p].dir).sort();
            if(JSON.stringify(actual)!==JSON.stringify(['manifest.json',...manifest.entries.map(e=>e.path)].sort()))throw new Error('Archive has undeclared/missing entries');
            let saves=0,mods=0;
            for(const entry of manifest.entries){
                const bytes=await parsed.file(entry.path).async('uint8array');
                if(bytes.length!==entry.bytes||digest(bytes)!==entry.sha256)throw new Error('Archive entry byte/hash mismatch');
                if(entry.path.endsWith('.save')){
                    const lz=require('../tests/private/lz.cjs'),native=JSON.parse(lz.decompressFromBase64(Buffer.from(bytes).toString('utf8')));
                    if(native.state.history.length!==2||native.state.index!==1||native.state.history[1].variables.value!==2)throw new Error('Independent save payload mismatch');saves++;
                }
                if(entry.kind==='mod-package'){
                    const inner=await Parser.loadAsync(new Uint8Array(bytes),{checkCRC32:true});
                    const boot=JSON.parse(await inner.file('boot.json').async('string'));
                    if(boot.name!=='AutoBackup2-Owned-Fixture-A'||await inner.file('data/中文.txt').async('string')!=='owned fixture A')throw new Error('Nested mod content mismatch');mods++;
                }
            }
            if(saves!==3||mods!==1)throw new Error('Full ZIP selected content count mismatch');
            const receipt=await client.evaluate('window.__ab2ArchiveDownloadReceipt');
            if(!receipt?.ok||receipt.value.diskConfirmed!==false||receipt.value.completion!=='partial')throw new Error('Partial archive download receipt mismatch');
            report.archiveDownload={productReceipt:receipt,sha256:digest(disk),byteCount:disk.length,saves:saves,mods:mods,allEntryHashes:true,independentCRC:true,events:downloadEvents.slice(firstEvent)};
            await client.evaluate('AutoBackup2Backup.releaseExport(window.__ab2ArchiveDownloadHandle)');save();
        }
        if(exerciseUI && profile !== 'rewind-only') {
            report.stage='owned-selection-ui';save();
            await client.evaluate('window.__ab2SelectComponentsUI='+JSON.stringify(process.argv.includes('--selected-components-ui')));
            const exercise=require('../tests/browser-ui.cjs');
            report.uiInitial=await client.evaluate('('+exercise.toString()+')('+JSON.stringify('initial')+')');save();
            // Task-owned fixture scene: retain the real sidebar/engine/slots; no gameplay or age attestation.
            report.uiScene=await client.evaluate('(()=>{const sc=window.SugarCube,stringify=JSON._real_stringify.bind(JSON);' +
                'const before=stringify({history:sc.State.history,variables:sc.State.variables,index:sc.State.activeIndex,qc:sc.State.qc});' +
                'const ageBefore=localStorage.getItem("verifiedAge"),dialogWasOpen=sc.Dialog.isOpen();' +
                'sc.Dialog.close();' +
                'document.getElementById("story").classList.remove("gateBlur");document.getElementById("ui-bar").classList.remove("gateBlur");' +
                'const text=document.createElement("p");text.textContent="AutoBackup 界面检查：本场景仅使用合成槽位与无业务脚本的测试 mod。";' +
                'document.getElementById("passages").replaceChildren(text);' +
                'if(before!==stringify({history:sc.State.history,variables:sc.State.variables,index:sc.State.activeIndex,qc:sc.State.qc})||ageBefore!==localStorage.getItem("verifiedAge"))throw Error("UI scene changed engine or age setting");' +
                'return {kind:"owned-inert-dom-scene",dialogWasOpen:dialogWasOpen,gameStateUnchanged:true,ageSettingUnchanged:true};})()');save();
            await client.evaluate('(()=>{const bar=document.getElementById("ui-bar");if(bar.classList.contains("stowed"))document.getElementById("ui-bar-toggle").click();})()');
            await waitFor(client,'getComputedStyle(document.getElementById("ab2-backup-advanced")).visibility==="visible"',5);
            const key=async (value,code,vkey)=>{
                const text=value==='Enter'?'\r':value===' '?' ':undefined;
                await client.send('Input.dispatchKeyEvent',{type:'keyDown',key:value,code:code,windowsVirtualKeyCode:vkey,text:text});
                await client.send('Input.dispatchKeyEvent',{type:'keyUp',key:value,code:code,windowsVirtualKeyCode:vkey});
            };
            await client.evaluate('document.getElementById("ab2-backup-advanced").focus()');
            if(!await client.evaluate('document.activeElement.id==="ab2-backup-advanced"'))throw new Error('Advanced button focus precondition failed');
            await key('Enter','Enter',13);
            if(!await client.evaluate('!document.getElementById("ab2-backup-panel").hidden'))throw new Error('Enter did not open advanced panel');
            await key('Escape','Escape',27);
            if(!await client.evaluate('document.getElementById("ab2-backup-panel").hidden && document.activeElement.id==="ab2-backup-advanced"'))throw new Error('Escape did not close and return focus');
            await key(' ','Space',32);
            if(exerciseCurrent){report.currentChecks=await client.evaluate('('+exercise.toString()+')('+JSON.stringify('current')+')');save();}
            const firstEvent=downloadEvents.length,downloadFolder=path.join(folder,'downloads');fs.mkdirSync(downloadFolder,{recursive:true});
            await client.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloadFolder,eventsEnabled:true});
            report.uiChecks=await client.evaluate('('+exercise.toString()+')('+JSON.stringify('select')+')');save();
            if(downloadEvents.length!==firstEvent)throw new Error('UI downloaded before an explicit click');
            await client.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:false});
            const layout=await client.evaluate('(()=>{const root=document.getElementById("ab2-backup-ui");const panel=document.getElementById("ab2-backup-panel");root.scrollIntoView();return {viewport:innerWidth,rootWidth:root.getBoundingClientRect().width,rootClient:root.clientWidth,rootScroll:root.scrollWidth,panelClient:panel.clientWidth,panelScroll:panel.scrollWidth};})()');
            if(layout.rootScroll>layout.rootClient+1||layout.panelScroll>layout.panelClient+1||layout.rootWidth>390)throw new Error('Narrow selection UI overflows horizontally');
            report.uiLayout=layout;report.uiKeyboard={enter:true,escapeFocusReturn:true,space:true};
            // Own narrow viewport may stow the native sidebar; expand it through the native control.
            await client.evaluate('(()=>{const bar=document.getElementById("ui-bar");if(bar.classList.contains("stowed"))document.getElementById("ui-bar-toggle").click();document.getElementById("ab2-backup-main").scrollIntoView({block:"center"});})()');
            await waitFor(client,'(()=>{const r=document.getElementById("ab2-backup-main").getBoundingClientRect();return r.left>=0 && r.right<=innerWidth;})()',5);
            const screenshot=await client.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
            fs.writeFileSync(path.join(folder,'ui-narrow.png'),Buffer.from(screenshot.data,'base64'),{flag:'wx'});
            const point=await client.evaluate('(()=>{const button=document.getElementById("ab2-backup-main"),r=button.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;' +
                'if(button.disabled||!button.contains(document.elementFromPoint(x,y)))throw Error("Owned download button is obscured");return {x:x,y:y};})()');
            await client.send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point});
            await client.send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point});
            const result=await client.evaluate('('+exercise.toString()+')('+JSON.stringify('downloaded')+')');
            const diskFile=path.join(downloadFolder,result.filename);
            for(let n=0;n<100&&!fs.existsSync(diskFile);n++)await pause(100);
            if(!fs.existsSync(diskFile))throw new Error('UI ZIP download not observed');
            const disk=fs.readFileSync(diskFile),Parser=require('../tests/jszip-fixture.cjs');
            const parsed=await Parser.loadAsync(new Uint8Array(disk),{checkCRC32:true});
            const manifest=JSON.parse(await parsed.file('manifest.json').async('string'));
            const actual=Object.keys(parsed.files).filter(name=>!parsed.files[name].dir).sort();
            if(JSON.stringify(actual)!==JSON.stringify(['manifest.json',...manifest.entries.map(entry=>entry.path)].sort()))throw new Error('UI ZIP undeclared entries');
            if(manifest.completion!=='partial'||manifest.entries.filter(entry=>entry.path.endsWith('.save')).length!==(exerciseCurrent?3:2)||manifest.entries.filter(entry=>entry.kind==='mod-package').length!==1||
                !manifest.missingItems.some(item=>item.ref==='AutoBackup2-Owned-Fixture-Z'))throw new Error('UI selection differs from downloaded scope');
            for(const entry of manifest.entries){const bytes=await parsed.file(entry.path).async('uint8array');if(bytes.length!==entry.bytes||digest(bytes)!==entry.sha256)throw new Error('UI entry hash mismatch');}
            if(process.argv.includes('--selected-components-ui')){
                if(manifest.confirmedCollection||manifest.coverage.fullClone!==false||
                    manifest.selection.runtimeLogs?.join()!=='backup'||manifest.selection.runtimeConfigurations?.join()!=='backup'||
                    manifest.selection.persistentRuntimeConfigurations?.join()!=='backup')throw Error('Selected components scope or false full receipt');
                const entry=manifest.entries.find(e=>e.kind==='runtime-configuration'&&e.module==='backup');
                const record=JSON.parse(await parsed.file(entry.path).async('string'));
                if(record.settings.logging.intervalMs!==report.uiChecks.frozenLogIntervalMs)throw Error('Partial retry recaptured runtime configuration');
                report.uiComponents={frozenPartialRetryVerified:true,selectedBackupComponents:true,noExpandedNativeSelection:true,noFullCloneReceipt:true,pureComponentsPrepared:report.uiChecks.pureComponentsPrepared};
                const check=await client.evaluate('(async()=>{const raw=atob('+JSON.stringify(disk.toString('base64'))+'),bytes=Uint8Array.from(raw,c=>c.charCodeAt(0)),r=await AutoBackup2Backup.inspectFullArchive(bytes,{maxEntries:4096,maxArchiveBytes:134217728,maxEntryBytes:134217728,maxMs:120000});return r.ok?{ok:true,contentVerified:r.value.contentVerified,fullGameClone:r.value.fullGameClone,saves:r.value.saves.length,modules:r.value.runtimeConfigurations.map(c=>c.record.module),persistentModules:r.value.persistentRuntimeConfigurations.map(c=>c.module)}:r;})()');
                if(!check.ok||check.contentVerified!==true||check.fullGameClone!==false||check.saves!==(exerciseCurrent?3:2)||check.modules.join()!=='backup'||check.persistentModules.join()!=='backup')throw Error('Selected component archive did not round-trip inspect: '+JSON.stringify(check));
                report.uiComponents.productArchiveInspection=check;

            }

            if(exerciseCurrent){
                const entry=manifest.entries.find(entry=>entry.kind==='current-save');if(!entry)throw new Error('Current progress missing from UI ZIP');
                const body=await parsed.file(entry.path).async('string'),lz=require('../tests/private/lz.cjs');
                const native=JSON.parse(lz.decompressFromBase64(body));
                if(native.state.history.length!==125||native.state.index!==124||native.state.history[124].variables.value!==124||native.state.expired[0]!=='owned-expired')throw new Error('Current capture was truncated or re-captured during partial decision');
                report.currentArchive={historyCount:125,activeIndex:124,frozenBeforePartialDecision:true,independentPayload:true};
            }
            report.uiDownload={...result,sha256:digest(disk),byteCount:disk.length,manifest:manifest,independentCRC:true,allEntryHashes:true,events:downloadEvents.slice(firstEvent)};
            await client.evaluate('AutoBackup2Backup.dispose()');
            if(!await client.evaluate('!document.getElementById("ab2-backup-ui") && AutoBackup2Backup.status().value.phase==="disposed"'))throw new Error('UI dispose left controls mounted');
            report.uiDisposed=true;save();
        }
        if(inspectLiveCaseArg){const sourceCase=path.resolve(inspectLiveCaseArg.slice('--inspect-live-container='.length)),allowed=path.join(workspace,'test-runs')+path.sep;if(!sourceCase.startsWith(allowed)||profile!=='backup-only')throw Error('Standalone source outside owned evidence');const source=JSON.parse(fs.readFileSync(path.join(sourceCase,'game-check.json'),'utf8')),producer=source.profiles.find(p=>p.profile==='combined')?.liveTimeline;if(source.status!=='passed'||!producer?.archive?.independentCRCAndAllEntryHashes)throw Error('Verified current library producer required');const disk=fs.readFileSync(path.join(sourceCase,'combined/current-library.zip'));if(digest(disk)!==producer.archive.sha256)throw Error('Current library producer changed');const exercise=require('../tests/browser-live-container-consumer.cjs');report.stage='standalone-live-container';report.standaloneLiveContainer=await observedProbe(client,'('+exercise.toString()+')('+JSON.stringify({base64:disk.toString('base64'),sha256:producer.archive.sha256,budgets:producer.archive.budgets,recordSha256:producer.recordSha256,counts:producer.counts,prepareNative:process.argv.includes('--prepare-live-native')})+')',report,'standaloneLiveContainer',180);if(report.standaloneLiveContainer.status!=='passed')throw Error('Standalone current library read failed');save();}
        if(process.argv.includes('--live-timeline')||process.argv.includes('--connected-live-timeline')||process.argv.includes('--import-live-timeline')||process.argv.includes('--import-live-recovery')){const exercise=require('../tests/browser-live-timeline.cjs');report.stage='live-timeline';report.liveTimeline=await observedProbe(client,'('+exercise.toString()+')('+JSON.stringify({coordinated:process.argv.includes('--connected-live-timeline'),importing:process.argv.includes('--import-live-timeline')||process.argv.includes('--import-live-recovery'),recovery:process.argv.includes('--import-live-recovery')})+')',report,'liveTimeline',180);if(report.liveTimeline.status!=='passed')throw Error('Current live library proof failed');const v=report.liveTimeline;if(v.wire){const record=JSON.parse(v.wire),{recordSha256,...body}=record;if(digest(Buffer.from(JSON.stringify(body),'utf8'))!==recordSha256||recordSha256!==v.recordSha256)throw Error('Independent live-library metadata digest differs');fs.writeFileSync(path.join(folder,'live-timeline.json'),v.wire,{flag:'wx'});delete v.wire;v.independentEnvelopeSha=true;}if(v.archive){const a=v.archive,disk=Buffer.from(a.base64,'base64');delete a.base64;if(digest(disk)!==a.sha256||disk.length!==a.byteCount)throw Error('Current library ZIP bytes differ');const Parser=require('../tests/jszip-fixture.cjs'),z=await Parser.loadAsync(disk,{checkCRC32:true}),m=JSON.parse(await z.file('manifest.json').async('string'));if(m.packageVersion!==8||m.selection.liveTimeline!==true||m.liveTimeline.recordSha256!==v.recordSha256)throw Error('Independent current library manifest differs');if(v.coordinated&&(!m.selection.saves.some(s=>s.kind==='current')||JSON.stringify(m.selection.runtimeConfigurations)!==JSON.stringify(['backup','rewind'])))throw Error('Common current/configuration selection missing');for(const e of m.entries){const body=await z.file(e.path).async('nodebuffer');if(body.length!==e.bytes||digest(body)!==e.sha256)throw Error('Current library entry digest differs');}fs.writeFileSync(path.join(folder,'current-library.zip'),disk,{flag:'wx'});a.independentCRCAndAllEntryHashes=true;}save();}
        if(process.argv.includes('--runtime-configuration')||process.argv.includes('--connected-runtime-configuration')){const exercise=require('../tests/browser-runtime-configuration.cjs');report.stage='runtime-configuration';report.runtimeConfiguration=await client.evaluate('('+exercise.toString()+')('+JSON.stringify({coordinated:process.argv.includes('--connected-runtime-configuration')})+')');if(report.runtimeConfiguration.status!=='passed')throw Error('Runtime settings proof failed');const a=report.runtimeConfiguration.archive;if(a){const disk=Buffer.from(a.base64,'base64');delete a.base64;if(digest(disk)!==a.sha256||disk.length!==a.byteCount)throw Error('Runtime settings ZIP identity differs');const Parser=require('../tests/jszip-fixture.cjs'),z=await Parser.loadAsync(disk,{checkCRC32:true}),m=JSON.parse(await z.file('manifest.json').async('string'));if(m.packageVersion!==7||JSON.stringify(m.selection.runtimeConfigurations)!==JSON.stringify(a.modules)||m.runtimeConfigurations.entries.length!==a.modules.length)throw Error('Independent settings selection differs');for(const entry of m.entries){const bytes=await z.file(entry.path).async('nodebuffer');if(bytes.length!==entry.bytes||digest(bytes)!==entry.sha256)throw Error('Runtime configuration entry hash differs');const record=JSON.parse(bytes.toString('utf8')),{recordSha256,...body}=record;if(digest(Buffer.from(JSON.stringify(body),'utf8'))!==recordSha256||!report.runtimeConfiguration.proof.some(p=>p.module===record.module&&p.recordSha256===recordSha256))throw Error('Independent settings record proof differs');}fs.writeFileSync(path.join(folder,'runtime-configuration.zip'),disk,{flag:'wx'});a.independentCRCAndAllHashes=true;}save();}
        if(process.argv.includes('--automatic-runtime-log')){const exercise=require('../tests/browser-automatic-runtime-log.cjs');report.stage='automatic-runtime-log';report.automaticRuntimeLog=await observedProbe(client,'('+exercise.toString()+')()',report,'automaticRuntimeLog',180);if(report.automaticRuntimeLog.status!=='passed')throw Error('Default logging proof failed');save();
                const restartKey='automaticRuntimeLogRestart';report.stage='automatic-log-process-restart';report[restartKey]={oldProcessPid:browser.pid,oldEndpoint:endpoint};save();
                try{await client.send('Browser.close');}catch(_){}client.close();client=null;
                let closed=await exitObserved(browser,3000);if(!closed){browser.kill();closed=await exitObserved(browser,3000);}
                report[restartKey].oldProcessClosed=closed;let endpointGone=false;
                for(let i=0;i<30;i++){try{await targets(endpoint,600);}catch(_){endpointGone=true;break;}await pause(100);}
                report[restartKey].oldEndpointGone=endpointGone;save();
                if(!closed||!endpointGone){record.cleanupUncertain=true;throw Error('Owned old process/endpoint closure unverified; restart refused');}
                // Preserve this task-generated port marker if Edge did not remove it itself; never reuse a stale endpoint.
                if(fs.existsSync(active)){const preserved=path.join(folder,'DevToolsActivePort-before-restart.txt');fs.renameSync(active,preserved);report[restartKey].oldMarkerPreserved=true;}
                browser=spawn(browserFile,[
                    '--headless=new','--no-first-run','--disable-extensions','--disable-background-networking','--disable-component-update','--disk-cache-size=1048576','--media-cache-size=1048576',
                    resolver,
                    '--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+browserProfile,url
                ],{windowsHide:true,stdio:'ignore'});spawnError=null;browser.on('error',error=>{spawnError=error;});
                for(let i=0;i<100&&!fs.existsSync(active)&&!spawnError;i++)await pause(100);
                if(spawnError||!fs.existsSync(active))throw spawnError||Error('Owned browser restart failed');
                const restartPort=fs.readFileSync(active,'utf8').split('\n')[0];if(!/^\d+$/.test(restartPort))throw Error('New owned endpoint invalid');
                endpoint='http://127.0.0.1:'+restartPort;let restartedPages=[];
                for(let i=0;i<50;i++){restartedPages=(await targets(endpoint)).filter(page=>page.type==='page'&&page.url===url);if(restartedPages.length===1)break;await pause(100);}
                if(restartedPages.length!==1)throw Error('Owned restarted target not unique');
                report[restartKey].newProcessPid=browser.pid;report[restartKey].newTargetId=restartedPages[0].id;
                client=await connect(endpoint,60000,(method,params)=>{if(method.startsWith('Browser.download'))downloadEvents.push({method,params});},restartedPages[0].id);await client.send('Page.enable');
                await waitFor(client,'document.readyState==="complete" && !!window.SugarCube?.State && window.modUtils?.getMod('+JSON.stringify(name)+')?.version==="0.1.0-m0"',45);
                const reloaded=await client.evaluate(checkExpression);
                if(reloaded.from!=='IndexDB'||!Array.isArray(reloaded.source)||reloaded.source.length!==1||digest(reloaded.source[0].content)!==digest(expectedSource))throw Error('Restart loaded another package/source');
                if(split){report.splitModules.newProcessObservedOrder=reloaded.orderedModules?.filter(n=>['AutoBackup2-backup-only','AutoBackup2-rewind-only'].includes(n));if(JSON.stringify(report.splitModules.newProcessObservedOrder)!==JSON.stringify(report.splitModules.requestedOrder))throw Error('Cold split loader order changed');if(!Array.isArray(reloaded.extra)||reloaded.extra.length!==1||digest(reloaded.extra[0].content)!==report.splitModules.expectedBackupSourceSha256)throw Error('Cold split backup source differs');report.splitModules.newProcessIdentityVerified=true;}
                report[restartKey].loadedSourceSha256=digest(reloaded.source[0].content);report[restartKey].packageIdentityVerified=true;save();
                const cold=require('../tests/browser-automatic-runtime-log-cold.cjs');report.automaticRuntimeLogCold=await observedProbe(client,'('+cold.toString()+')('+JSON.stringify(report.automaticRuntimeLog)+')',report,'automaticRuntimeLogCold',60);if(report.automaticRuntimeLogCold.status!=='passed')throw Error('Cold automatic logs failed');save();}

        const loadedSourceArg=process.argv.find(v=>v.startsWith('--loaded-saves-source='));if(loadedSourceArg){const dir=fs.realpathSync(path.resolve(loadedSourceArg.slice('--loaded-saves-source='.length))),allowed=fs.realpathSync(path.join(workspace,'test-runs'))+path.sep;if(!dir.startsWith(allowed))throw Error('Loaded-save source outside task evidence');const source=JSON.parse(fs.readFileSync(path.join(dir,'game-check.json'),'utf8')),proof=source.profiles.find(p=>p.profile==='combined')?.cloneContentExport;if(source.status!=='passed'||!proof?.independentCRCAndAllEntryHashes||!proof.collectionReceiptVerified)throw Error('Verified v9 loaded-save source required');const disk=fs.readFileSync(path.join(dir,'combined','clone-content.zip'));if(digest(disk)!==proof.sha256)throw Error('Loaded-save source differs');const exercise=require('../tests/browser-loaded-saves.cjs');report.stage='loaded-saves';report.loadedSaves=await observedProbe(client,'('+exercise.toString()+')('+JSON.stringify({base64:disk.toString('base64'),sha256:proof.sha256})+')',report,'loadedSaves',300);if(report.loadedSaves.status!=='passed')throw Error('Independent loaded-save import failed');save();}
        if(process.argv.includes('--loaded-save-restore')&&profile==='combined'){const exercise=require('../tests/browser-loaded-restore.cjs');report.stage='loaded-save-restore';report.loadedRestore=await observedProbe(client,'('+exercise.toString()+')('+JSON.stringify(report.loadedSaves)+',null)',report,'loadedRestore',300);if(report.loadedRestore.status!=='passed')throw Error('Loaded selected restoration failed');save();}
        if(process.argv.includes('--loaded-library-producer')){const exercise=require('../tests/browser-loaded-library-producer.cjs');report.stage='loaded-library-producer';report.loadedLibraryExport=await observedProbe(client,'('+exercise.toString()+')('+JSON.stringify(report.loadedSaves)+')',report,'loadedLibraryExport',300);const q=report.loadedLibraryExport;if(q.status!=='passed')throw Error('Loaded complete library snapshot failed');if(q.wire){const disk=Buffer.from(q.wire,'utf8');if(digest(disk)!==q.wireSha256)throw Error('Loaded library wire SHA differs');const parsed=JSON.parse(q.wire),{recordSha256,...body}=parsed;if(digest(Buffer.from(JSON.stringify(body),'utf8'))!==recordSha256)throw Error('Independent loaded library record SHA differs');fs.writeFileSync(path.join(folder,'loaded-library.json'),disk,{flag:'wx'});delete q.wire;q.independentWireAndRecordShaVerified=true;}save();}
        if(loadedLibrarySourceArg){const dir=fs.realpathSync(path.resolve(loadedLibrarySourceArg.slice('--loaded-library-source='.length))),allowed=fs.realpathSync(path.join(workspace,'test-runs'))+path.sep;if(!dir.startsWith(allowed))throw Error('Loaded library source outside task evidence');const source=JSON.parse(fs.readFileSync(path.join(dir,'game-check.json'),'utf8')),proof=source.profiles.find(p=>p.profile==='combined')?.loadedLibraryExport;if(source.status!=='passed'||!proof?.independentWireAndRecordShaVerified)throw Error('Verified loaded library producer required');const wire=fs.readFileSync(path.join(dir,'combined','loaded-library.json'),'utf8');if(digest(Buffer.from(wire,'utf8'))!==proof.wireSha256)throw Error('Loaded library source wire changed');const exercise=require('../tests/browser-loaded-library-consumer.cjs');report.stage='loaded-library-consumer';report.loadedLibraryImport=await observedProbe(client,'('+exercise.toString()+')('+JSON.stringify({wire,...proof})+')',report,'loadedLibraryImport',300);if(report.loadedLibraryImport.status!=='passed')throw Error('Portable loaded library import failed');save();}
        if(process.argv.includes('--archive-loaded-producer')||process.argv.includes('--shared-loaded-producer')){const exercise=require('../tests/browser-archive-loaded-producer.cjs');report.stage='archive-loaded-producer';report.archiveLoadedExport=await observedProbe(client,'('+exercise.toString()+')('+JSON.stringify(report.loadedSaves)+','+JSON.stringify(process.argv.includes('--shared-loaded-producer')?'shared':null)+')',report,'archiveLoadedExport',300);const q=report.archiveLoadedExport;if(q.status!=='passed')throw Error('v10 loaded archive export failed');if(q.artifactBuffered){const pieces=[];for(let offset=0;offset<q.byteCount;offset+=131072){const part=await client.evaluate('(()=>{const b=window.__ab2ArchiveLoadedBytes.subarray('+offset+','+Math.min(offset+131072,0x7fffffff)+');let raw="";for(let n=0;n<b.length;n+=32768)raw+=String.fromCharCode(...b.subarray(n,n+32768));return btoa(raw);})()');pieces.push(Buffer.from(part,'base64'));}const disk=Buffer.concat(pieces);await client.evaluate('delete window.__ab2ArchiveLoadedBytes');if(disk.length!==q.byteCount||digest(disk)!==q.sha256)throw Error('v10 source SHA differs');const Parser=require('../tests/jszip-fixture.cjs'),zip=await Parser.loadAsync(disk,{checkCRC32:true}),m=JSON.parse(await zip.file('manifest.json').async('string'));if(m.packageVersion!==10)throw Error('Expected v10');for(const e of m.entries){const body=await zip.file(e.path).async('nodebuffer');if(body.length!==e.bytes||digest(body)!==e.sha256)throw Error('v10 independent entry SHA differs');}const loaded=JSON.parse(await zip.file(m.loadedLibrary.path).async('string'));for(const a of loaded.archives)if(digest(Buffer.from(a.base64,'base64'))!==a.archiveSha256)throw Error('v10 inner archive SHA differs');fs.writeFileSync(path.join(folder,'loaded-container.zip'),disk,{flag:'wx'});delete q.base64;q.independentCRCAllEntriesAndInnerArchivesVerified=true;}save();}
        async function produceCurrentSessionProof(){const probe=require('../tests/browser-current-session-producer.cjs'),editable=process.argv.includes('--editable-slots-producer')?require('../tests/browser-editable-slots-producer.cjs'):null;report.currentSessionExport=await observedProbe(client,'('+probe.toString()+')('+JSON.stringify(process.argv.includes('--persistent-settings-source'))+','+JSON.stringify(process.argv.includes('--continuity-source'))+','+(editable?'('+editable.toString()+')':'undefined')+')',report,'currentSessionExport',300);const q=report.currentSessionExport;if(q.status!=='passed')throw Error('Current v11 export failed');const chunks=[];for(let offset=0;offset<q.byteCount;offset+=131072){const part=await client.evaluate('(()=>{const b=window.__ab2CurrentArchiveBytes.subarray('+offset+','+(offset+131072)+');let raw="";for(let n=0;n<b.length;n+=32768)raw+=String.fromCharCode(...b.subarray(n,n+32768));return btoa(raw);})()');chunks.push(Buffer.from(part,'base64'));}const disk=Buffer.concat(chunks);await client.evaluate('delete window.__ab2CurrentArchiveBytes');if(digest(disk)!==q.sha256||disk.length!==q.byteCount)throw Error('Current v11 artifact mismatch');const Parser=require('../tests/jszip-fixture.cjs'),zip=await Parser.loadAsync(disk,{checkCRC32:true}),m=JSON.parse(await zip.file('manifest.json').async('string'));if(![11,12].includes(m.packageVersion))throw Error('Expected current-session archive');for(const e of m.entries){const v=await zip.file(e.path).async('nodebuffer');if(v.length!==e.bytes||digest(v)!==e.sha256)throw Error('Current v11 independent entry mismatch');}const normal=await zip.file(m.entries.find(e=>e.kind==='current-save').path).async('string'),LZ=require('../tests/private/lz.cjs');if(LZ.decompressFromBase64(normal).includes(q.marker))throw Error('Marker not active only');fs.writeFileSync(path.join(folder,'current-container.zip'),disk,{flag:'wx'});if(m.loadedLibrary){const loaded=JSON.parse(await zip.file(m.loadedLibrary.path).async('string'));for(const a of loaded.archives)if(digest(Buffer.from(a.base64,'base64'))!==a.archiveSha256)throw Error('Current nested original ZIP checksum differs');if(q.editableSlots){if(loaded.format!=='ab2-loaded-library-v2'||loaded.slots.length!==q.editableSlots.entries.length)throw Error('Editable slots omitted from full export');for(const row of loaded.slots){const {recordSha256,...body}=row;if(digest(Buffer.from(JSON.stringify(body)))!==recordSha256)throw Error('Editable row checksum differs');}q.independentEditableSlotHashes=true;}q.independentNestedArchiveHashes=true;}q.independentCRCAndAllEntryHashes=true;save();}
        if(process.argv.includes('--current-session-producer')&&profile==='combined'&&!cloneDataSourceArg)await produceCurrentSessionProof();
        if(process.argv.includes('--normal-library-locks')&&profile==='combined'){const probe=require('../tests/browser-normal-library-access.cjs');report.normalLibraryAccess=await observedProbe(client,'('+probe.toString()+')()',report,'normalLibraryAccess',180);if(report.normalLibraryAccess.status!=='passed')throw Error('Normal library short coordination failed');save();}
        if(storedAttachmentImportArg&&profile==='combined'){const dir=fs.realpathSync(path.resolve(storedAttachmentImportArg.slice('--stored-attachment-import-source='.length))),allowed=fs.realpathSync(path.join(workspace,'test-runs','P4'))+path.sep;if(!dir.startsWith(allowed))throw Error('Attachment source outside own P4');const source=JSON.parse(fs.readFileSync(path.join(dir,'game-check.json'),'utf8')),p=source.profiles.find(v=>v.profile==='combined'),proof=p?.storedAttachmentSnapshot;if(source.status!=='passed'||proof?.status!=='passed'||proof.artifact?.path!=='combined/stored-attachment-snapshot.json')throw Error('Verified frozen attachment source required');const file=fs.realpathSync(path.join(dir,proof.artifact.path));if(!file.startsWith(dir+path.sep)||fs.statSync(file).size>268435456)throw Error('Attachment source file outside bound');const disk=fs.readFileSync(file);if(disk.length!==proof.artifact.bytes||digest(disk)!==proof.artifact.sha256||digest(disk)!==proof.snapshotWireSha256)throw Error('Frozen source identity differs');const input={wire:disk.toString('utf8'),wireSha256:digest(disk),sourceOrigin:new URL(p.origin).origin,checkFullCoverage:process.argv.includes('--stored-attachment-full-coverage')};report.storedAttachmentImportInput={sourceCase:dir,sourceOrigin:input.sourceOrigin,sourceWireSha256:input.wireSha256,bytes:disk.length};const target=require('../tests/browser-stored-attachment-import.cjs');report.storedAttachmentImport=await observedProbe(client,'('+target.toString()+')('+JSON.stringify(input)+')',report,'storedAttachmentImport',300);if(report.storedAttachmentImport.status!=='passed')throw Error('Sidecar snapshot staging failed');save();}if(process.argv.includes('--stored-attachment-snapshot')&&profile==='combined'){const snapshot=require('../tests/browser-stored-attachment-snapshot.cjs');report.storedAttachmentSnapshot=await observedProbe(client,'('+snapshot.toString()+')()',report,'storedAttachmentSnapshot',300);if(report.storedAttachmentSnapshot.status!=='passed')throw Error('Physical attachment snapshot failed');const proof=report.storedAttachmentSnapshot,disk=Buffer.from(proof.snapshotWire,'utf8');if(digest(disk)!==proof.snapshotWireSha256)throw Error('Frozen sidecar artifact differs');fs.writeFileSync(path.join(folder,'stored-attachment-snapshot.json'),disk,{flag:'wx'});proof.artifact={path:profile+'/stored-attachment-snapshot.json',bytes:disk.length,sha256:digest(disk)};delete proof.snapshotWire;save();if(process.argv.includes('--archive-stored-snapshot')){const exercise=require('../tests/browser-archive-stored-snapshot.cjs');report.archiveStoredSnapshot=await observedProbe(client,'('+exercise.toString()+')('+JSON.stringify({wire:disk.toString('utf8'),wireSha256:proof.snapshotWireSha256})+')',report,'archiveStoredSnapshot',300);const p=report.archiveStoredSnapshot;if(p.status!=='passed')throw Error('Physical archive roundtrip failed');const zipped=Buffer.from(p.zipBase64,'base64');if(digest(zipped)!==p.zipSha256)throw Error('Physical ZIP checksum differs');const Parser=require('../tests/jszip-fixture.cjs'),zip=await Parser.loadAsync(zipped,{checkCRC32:true}),manifest=JSON.parse(await zip.file('manifest.json').async('string'));for(const e of manifest.entries){const bytes=await zip.file(e.path).async('nodebuffer');if(bytes.length!==e.bytes||digest(bytes)!==e.sha256)throw Error('Independent physical ZIP entry differs');}fs.writeFileSync(path.join(folder,'physical-container.zip'),zipped,{flag:'wx'});delete p.zipBase64;p.independentCRCAndAllEntryHashes=true;p.artifact={path:profile+'/physical-container.zip',bytes:zipped.length,sha256:digest(zipped)};save();}}if(currentSessionSourceArg&&profile==='combined'){const dir=fs.realpathSync(path.resolve(currentSessionSourceArg.slice('--current-session-source='.length))),allowed=fs.realpathSync(path.join(workspace,'test-runs'))+path.sep;if(!dir.startsWith(allowed))throw Error('Current source outside own evidence');const source=JSON.parse(fs.readFileSync(path.join(dir,'game-check.json'),'utf8')),proof=source.profiles.find(p=>p.profile==='combined')?.currentSessionExport;if(source.status!=='passed'||!proof?.independentCRCAndAllEntryHashes)throw Error('Verified current source required');const file=fs.realpathSync(path.join(dir,'combined','current-container.zip'));if(!file.startsWith(dir+path.sep))throw Error('Current artifact outside case');const disk=fs.readFileSync(file);if(digest(disk)!==proof.sha256)throw Error('Current source bytes changed');report.currentSessionInput={...proof,pairColdPending:process.argv.includes('--clone-pair-cold-pending'),normalExtraPlayerUI:process.argv.includes('--clone-normal-player'),normalUnbound:process.argv.includes('--clone-normal-unbound'),importPersistentSettings:process.argv.includes('--import-persistent-settings'),applyEffectiveSettings:process.argv.includes('--apply-effective-settings'),bindSessionPlan:process.argv.includes('--bind-session-plan'),reviseBudget:process.argv.includes('--clone-budget-revision'),confirmedDefaults:process.argv.includes('--clone-confirmed-defaults'),reviseAdmissionBudget:process.argv.includes('--clone-admission-budget-revision'),testFirstExportUI:process.argv.includes('--first-export-ui'),useContinuationUI:process.argv.includes('--clone-continuation-ui'),reviseBudgetViaUI:process.argv.includes('--clone-player-budget'),componentBudgetUI:process.argv.includes('--clone-component-budget-ui'),logBusyRetry:process.argv.includes('--clone-log-busy-retry'),targetInventory:process.argv.includes('--clone-target-inventory'),targetInventoryUI:process.argv.includes('--clone-target-inventory-ui'),loadedExtraPlayerUI:process.argv.includes('--clone-loaded-extra-player'),loadedExtraColdPending:process.argv.includes('--clone-loaded-extra-cold-pending'),archiveExtraColdPending:process.argv.includes('--clone-loaded-archive-cold-pending'),archiveReceiptQuery:process.argv.includes('--clone-loaded-archive-receipts'),archiveExtraPlayerUI:process.argv.includes('--clone-loaded-archive-player'),nativeAdmissionInventoryOnly:process.argv.includes('--clone-native-admission-inventory-only'),protectionReuse:process.argv.includes('--clone-protection-reuse'),inventoryOnly:process.argv.includes('--clone-target-inventory-only'),useTransfer:process.argv.includes('--clone-transfer'),reprepareInterrupted:process.argv.includes('--clone-reprepare')};if(!report.currentSessionInput.sourceCounts){const Parser=require('../tests/jszip-fixture.cjs'),zip=await Parser.loadAsync(disk,{checkCRC32:true}),m=JSON.parse(await zip.file('manifest.json').async('string'));report.currentSessionInput.sourceCounts={nativeSaves:m.entries.filter(e=>['current-save','slot-save','implicit-save'].includes(e.kind)).length};}const probe=require(process.argv.includes('--clone-normal-pair-extras')?'../tests/browser-clone-normal-pair-extras.cjs':process.argv.includes('--clone-native-normal-extras')?'../tests/browser-clone-native-normal-extras.cjs':process.argv.includes('--clone-normal-extra-plan')?'../tests/browser-clone-normal-extra-plan.cjs':process.argv.includes('--clone-timeline-extra-plan')?'../tests/browser-clone-timeline-extra-plan.cjs':process.argv.includes('--clone-loaded-archive-extras')?'../tests/browser-clone-loaded-archive-extras.cjs':process.argv.includes('--loaded-library-locks')?'../tests/browser-loaded-dependency-locks.cjs':process.argv.includes('--clone-loaded-extras')?'../tests/browser-clone-loaded-extras.cjs':process.argv.includes('--clone-file-ui')?'../tests/browser-clone-import-ui.cjs':process.argv.includes('--clone-nonempty-path')?'../tests/browser-clone-nonempty-workflow.cjs':process.argv.includes('--clone-workflow')?'../tests/browser-clone-workflow.cjs':'../tests/browser-current-session-consumer.cjs');report.currentSessionImport=await observedProbe(client,'('+probe.toString()+')('+JSON.stringify({...report.currentSessionInput,base64:disk.toString('base64')})+')',report,'currentSessionImport',process.argv.includes('--clone-nonempty-path')?900:600);if(report.currentSessionImport.status!=='passed')throw Error('Current session actual import failed');save();if(process.argv.includes('--stored-attachment-inventory')){const inventory=require('../tests/browser-stored-attachment-inventory.cjs');report.storedAttachmentInventory=await observedProbe(client,'('+inventory.toString()+')()',report,'storedAttachmentInventory',300);if(report.storedAttachmentInventory.status!=='passed')throw Error('Physical attachment inventory failed');save();}if(process.argv.includes('--clone-normal-player')){const player=require('../tests/browser-clone-normal-player.cjs');report.normalExtraPlayer=await observedProbe(client,'('+player.toString()+')('+JSON.stringify(report.currentSessionImport)+')',report,'normalExtraPlayer',600);if(report.normalExtraPlayer.status!=='passed')throw Error('Protected normal player actions failed');save();}if(process.argv.includes('--clone-loaded-archive-player')){const player=require('../tests/browser-clone-loaded-archive-player.cjs');report.archiveExtraPlayer=await observedProbe(client,'('+player.toString()+')('+JSON.stringify(report.currentSessionImport)+')',report,'archiveExtraPlayer',600);if(report.archiveExtraPlayer.status!=='passed')throw Error('Protected archive player actions failed');save();}if(process.argv.includes('--clone-protection-reuse')){const reuse=require('../tests/browser-clone-protection-reuse.cjs');report.protectionReuse=await observedProbe(client,'('+reuse.toString()+')('+JSON.stringify(report.currentSessionImport)+')',report,'protectionReuse',600);if(report.protectionReuse.status!=='passed')throw Error('Fresh protected archive reuse failed');save();}}
        if(process.argv.includes('--loaded-slots-ui')&&profile==='combined'){const probe=require('../tests/browser-loaded-slots-ui.cjs');report.loadedSlotsUI=await observedProbe(client,'('+probe.toString()+')('+JSON.stringify(report.currentSessionInput)+',null)',report,'loadedSlotsUI',300);if(report.loadedSlotsUI.status!=='passed')throw Error('Player loaded slots failed');save();}
        if(process.argv.includes('--editable-slots-consumer')&&profile==='combined'){const probe=require('../tests/browser-editable-slots-consumer.cjs');report.editableSlotsImport=await observedProbe(client,'('+probe.toString()+')('+JSON.stringify(report.currentSessionInput)+',null)',report,'editableSlotsImport',300);if(report.editableSlotsImport.status!=='passed')throw Error('Editable slots hot restore failed');save();}

        if(process.argv.includes('--current-active-witness')){const exercise=require('../tests/browser-current-active-witness.cjs');report.stage='current-active-witness';report.currentActiveWitness=await observedProbe(client,'('+exercise.toString()+')()',report,'currentActiveWitness',180);if(report.currentActiveWitness.status!=='passed')throw Error('Current active witness failed');save();}
        if(process.argv.includes('--runtime-activation')){const probe=require('../tests/browser-runtime-activation.cjs');report.runtimeActivation=await observedProbe(client,'('+probe.toString()+')()',report,'runtimeActivation',300);if(report.runtimeActivation.status!=='passed')throw Error('Runtime activation failed');save();}
        if(process.argv.includes('--runtime-configuration-application')){const probe=require('../tests/browser-runtime-configuration-application.cjs');report.runtimeConfigurationApplication=await observedProbe(client,'('+probe.toString()+')()',report,'runtimeConfigurationApplication',300);if(report.runtimeConfigurationApplication.status!=='passed')throw Error('Whole runtime configuration failed');save();}
        if(process.argv.includes('--runtime-automatic-application')){const exercise=require('../tests/browser-runtime-automatic-application.cjs');report.stage='runtime-automatic-application';report.runtimeAutomaticApplication=await observedProbe(client,'('+exercise.toString()+')()',report,'runtimeAutomaticApplication',180);if(report.runtimeAutomaticApplication.status!=='passed')throw Error('Runtime automatic application failed');save();}
        if(cloneDataSourceArg&&profile==='combined'){const dir=fs.realpathSync(path.resolve(cloneDataSourceArg.slice('--clone-data-source='.length))),allowed=fs.realpathSync(path.join(workspace,'test-runs'))+path.sep;if(!dir.startsWith(allowed))throw Error('Clone data source outside task');const source=JSON.parse(fs.readFileSync(path.join(dir,'game-check.json'),'utf8'));let proof=source.profiles.find(p=>p.profile==='combined')?.archiveLoadedExport;if(source.status!=='passed'||!proof?.independentCRCAllEntriesAndInnerArchivesVerified)throw Error('Verified shared data source required');let disk=fs.readFileSync(path.join(dir,'combined','loaded-container.zip'));if(digest(disk)!==proof.sha256)throw Error('Clone data source changed');const legacyArg=process.argv.find(v=>v.startsWith('--clone-data-v9-source='));if(legacyArg){const d=fs.realpathSync(path.resolve(legacyArg.slice('--clone-data-v9-source='.length)));if(!d.startsWith(allowed))throw Error('Legacy data source outside task');const report=JSON.parse(fs.readFileSync(path.join(d,'game-check.json'),'utf8')),p=report.profiles.find(v=>v.profile==='combined')?.cloneContentExport;if(report.status!=='passed'||!p?.independentCRCAndAllEntryHashes||!p.collectionReceiptVerified)throw Error('Verified legacy whole source required');disk=fs.readFileSync(path.join(d,'combined','clone-content.zip'));if(digest(disk)!==p.sha256)throw Error('Legacy source changed');proof={...proof,sha256:p.sha256,expectedNonempty:false};}
const exercise=require('../tests/browser-clone-data-import.cjs');report.stage='clone-data-import';report.cloneData=await observedProbe(client,'('+exercise.toString()+')('+JSON.stringify({...proof,quick:process.argv.includes('--clone-data-quick'),base64:disk.toString('base64')})+')',report,'cloneData',600);if(report.cloneData.status!=='passed')throw Error('Coordinated data import failed');save();if(process.argv.includes('--export-clone-data')){const produce=require('../tests/browser-clone-data-export.cjs');report.archiveLoadedExport=await observedProbe(client,'('+produce.toString()+')('+JSON.stringify(report.cloneData)+')',report,'cloneDataFullExport',300);const q=report.archiveLoadedExport;if(q.status!=='passed')throw Error('Nonempty clone re-export failed');const pieces=[];for(let offset=0;offset<q.byteCount;offset+=131072){const part=await client.evaluate('(()=>{const b=window.__ab2ArchiveLoadedBytes.subarray('+offset+','+(offset+131072)+');let raw="";for(let n=0;n<b.length;n+=32768)raw+=String.fromCharCode(...b.subarray(n,n+32768));return btoa(raw);})()');pieces.push(Buffer.from(part,'base64'));}const disk=Buffer.concat(pieces);await client.evaluate('delete window.__ab2ArchiveLoadedBytes');if(disk.length!==q.byteCount||digest(disk)!==q.sha256)throw Error('Nonempty export bytes changed');const Parser=require('../tests/jszip-fixture.cjs'),zip=await Parser.loadAsync(disk,{checkCRC32:true}),m=JSON.parse(await zip.file('manifest.json').async('string'));if(m.packageVersion!==10)throw Error('Nonempty v10 required');for(const e of m.entries){const body=await zip.file(e.path).async('nodebuffer');if(body.length!==e.bytes||digest(body)!==e.sha256)throw Error('Nonempty entry hash mismatch');}const loaded=JSON.parse(await zip.file(m.loadedLibrary.path).async('string'));for(const a of loaded.archives)if(digest(Buffer.from(a.base64,'base64'))!==a.archiveSha256)throw Error('Nested source hash differs');fs.writeFileSync(path.join(folder,'loaded-container.zip'),disk,{flag:'wx'});q.independentCRCAllEntriesAndInnerArchivesVerified=true;save();}}
        if(process.argv.includes('--current-session-producer')&&profile==='combined'&&cloneDataSourceArg)await produceCurrentSessionProof();
        if(archiveLoadedSourceArg&&profile==='backup-only'){const dir=fs.realpathSync(path.resolve(archiveLoadedSourceArg.slice('--archive-loaded-source='.length))),allowed=fs.realpathSync(path.join(workspace,'test-runs'))+path.sep;if(!dir.startsWith(allowed))throw Error('v10 source outside task evidence');const source=JSON.parse(fs.readFileSync(path.join(dir,'game-check.json'),'utf8')),proof=source.profiles.find(p=>p.profile==='combined')?.archiveLoadedExport;if(source.status!=='passed'||!proof?.independentCRCAllEntriesAndInnerArchivesVerified)throw Error('Verified v10 source required');const disk=fs.readFileSync(path.join(dir,'combined','loaded-container.zip'));if(digest(disk)!==proof.sha256)throw Error('v10 artifact changed');const diagnostic=process.argv.includes('--v10-current-diagnostic'),exercise=require(diagnostic?'../tests/browser-v10-current-diagnostic.cjs':'../tests/browser-archive-loaded-consumer.cjs');report.stage=diagnostic?'v10-current-diagnostic':'archive-loaded-consumer';report.loadedLibraryImport=await observedProbe(client,'('+exercise.toString()+')('+JSON.stringify({...report.currentSessionInput,base64:disk.toString('base64')})+')',report,'archiveLoadedImport',300);if(report.loadedLibraryImport.status!=='passed')throw Error('v10 loaded archive import failed');save();}
        const idbSourceArg=process.argv.find(v=>v.startsWith('--clone-idb-source='));if(idbSourceArg){const dir=fs.realpathSync(path.resolve(idbSourceArg.slice('--clone-idb-source='.length))),allowed=fs.realpathSync(path.join(workspace,'test-runs'))+path.sep;if(!dir.startsWith(allowed))throw Error('IDB source outside task evidence');const source=JSON.parse(fs.readFileSync(path.join(dir,'game-check.json'),'utf8')),proof=source.profiles.find(p=>p.profile==='combined')?.cloneContentExport;if(source.status!=='passed'||!proof?.independentCRCAndAllEntryHashes||!proof.collectionReceiptVerified)throw Error('Verified v9 IDB source required');const disk=fs.readFileSync(path.join(dir,'combined','clone-content.zip'));if(digest(disk)!==proof.sha256)throw Error('IDB clone source differs');const exercise=require('../tests/browser-clone-idb.cjs');report.stage='clone-idb-slots';report.cloneIdb=await observedProbe(client,'('+exercise.toString()+')('+JSON.stringify({base64:disk.toString('base64'),sha256:proof.sha256})+')',report,'cloneIdb',300);if(report.cloneIdb.status!=='passed')throw Error('Protected IDB slot import failed');save();}
        const legacySourceArg=process.argv.find(v=>v.startsWith('--clone-legacy-source='));if(legacySourceArg){const dir=fs.realpathSync(path.resolve(legacySourceArg.slice('--clone-legacy-source='.length))),allowed=fs.realpathSync(path.join(workspace,'test-runs'))+path.sep;if(!dir.startsWith(allowed))throw Error('Legacy source outside task evidence');const source=JSON.parse(fs.readFileSync(path.join(dir,'game-check.json'),'utf8')),proof=source.profiles.find(p=>p.profile==='combined')?.cloneContentExport;if(source.status!=='passed'||!proof?.independentCRCAndAllEntryHashes||!proof.collectionReceiptVerified)throw Error('Verified v9 clone source required');const disk=fs.readFileSync(path.join(dir,'combined','clone-content.zip'));if(digest(disk)!==proof.sha256)throw Error('Legacy clone source differs');const exercise=require('../tests/browser-clone-legacy.cjs');report.stage='clone-legacy-slots';report.cloneLegacy=await observedProbe(client,'('+exercise.toString()+')('+JSON.stringify({base64:disk.toString('base64'),sha256:proof.sha256})+')',report,'cloneLegacy',300);if(report.cloneLegacy.status!=='passed')throw Error('Protected legacy slot import failed');save();}
        if(cloneProtectionSourceArg){if(!cloneProtectionNormalsArg)throw Error('Explicit owned normal fixture required');function ownedCase(arg,prefix){const dir=fs.realpathSync(path.resolve(arg.slice(prefix.length))),allowed=fs.realpathSync(path.join(workspace,'test-runs'))+path.sep;if(!dir.startsWith(allowed))throw Error('Protection source outside task evidence');const r=JSON.parse(fs.readFileSync(path.join(dir,'game-check.json'),'utf8'));if(r.status!=='passed')throw Error('Verified protection source required');return {dir,r};}const source=ownedCase(cloneProtectionSourceArg,'--clone-protection-source='),normals=ownedCase(cloneProtectionNormalsArg,'--clone-protection-normals='),a=source.r.profiles.find(p=>p.profile==='combined')?.cloneContentExport,n=normals.r.profiles.find(p=>p.profile==='backup-only')?.normalLibraryProducer;if(!a?.independentCRCAndAllEntryHashes||!n?.independentCRCAndAllEntryHashes)throw Error('Protection input proofs missing');function artifact(dir,relative,sha){const file=fs.realpathSync(path.join(dir,relative));if(!file.startsWith(dir+path.sep))throw Error('Protection input outside source case');const bytes=fs.readFileSync(file);if(digest(bytes)!==sha)throw Error('Protection input SHA differs');return bytes.toString('base64');}const input={sourceBase64:artifact(source.dir,'combined/clone-content.zip',a.sha256),sourceSha256:a.sha256,normalsBase64:artifact(normals.dir,'backup-only/normal-library.zip',n.sha256),normalsSha256:n.sha256},exercise=require('../tests/browser-clone-protection.cjs');report.stage='clone-protection';report.cloneProtection=await observedProbe(client,'('+exercise.toString()+')('+JSON.stringify(input)+')',report,'cloneProtection',300);if(report.cloneProtection.status!=='passed')throw Error('Whole supported target protection failed');save();}
        if(logImportSourceArg){const sourceCase=fs.realpathSync(path.resolve(logImportSourceArg.slice('--import-operation-logs='.length))),allowed=fs.realpathSync(path.join(workspace,'test-runs'))+path.sep;if(!sourceCase.startsWith(allowed))throw Error('Log source outside task evidence');const source=JSON.parse(fs.readFileSync(path.join(sourceCase,'game-check.json'),'utf8')),proof=source.profiles.find(p=>p.profile==='combined')?.contentCollection;if(source.status!=='passed'||!proof?.independentCRCAndAllEntryHashes)throw Error('Verified dual-module log source required');const file=fs.realpathSync(path.join(sourceCase,'combined','collected-content.zip'));if(!file.startsWith(sourceCase+path.sep))throw Error('Log archive outside producer');const disk=fs.readFileSync(file);if(digest(disk)!==proof.sha256)throw Error('Original log archive changed');const exercise=require('../tests/browser-archive-log-import.cjs');report.stage='archive-log-import';report.archiveLogImport=await observedProbe(client,'('+exercise.toString()+')('+JSON.stringify({base64:disk.toString('base64'),sha256:proof.sha256})+')',report,'archiveLogImport',180);if(report.archiveLogImport.status!=='passed')throw Error('Original log import failed');save();}
        if(normalLibrarySourceArg){const sourceCase=fs.realpathSync(path.resolve(normalLibrarySourceArg.slice('--import-normal-library='.length))),allowed=fs.realpathSync(path.join(workspace,'test-runs'))+path.sep;if(!sourceCase.startsWith(allowed))throw Error('Normal producer outside task evidence');const source=JSON.parse(fs.readFileSync(path.join(sourceCase,'game-check.json'),'utf8')),proof=source.profiles.find(p=>p.profile==='backup-only')?.normalLibraryProducer;if(source.status!=='passed'||!proof?.independentCRCAndAllEntryHashes)throw Error('Verified normal producer required');const file=fs.realpathSync(path.join(sourceCase,'backup-only','normal-library.zip'));if(!file.startsWith(sourceCase+path.sep))throw Error('Normal artifact outside case');const disk=fs.readFileSync(file);if(digest(disk)!==proof.sha256)throw Error('Normal library source changed');const exercise=require('../tests/browser-normal-library-import.cjs');report.stage='normal-library-import';report.normalLibraryImport=await observedProbe(client,'('+exercise.toString()+')('+JSON.stringify({base64:disk.toString('base64'),sha256:proof.sha256})+')',report,'normalLibraryImport',180);if(report.normalLibraryImport.status!=='passed')throw Error('Normal library import failed');save();}

        if(process.argv.includes('--cross-modules')&&profile!=='rewind-only'){
            let source;
            if(profile==='backup-only'){
                source=readPhysicalCloneSource(path.join(workspace,'test-runs/P4/game-repair-1216-forward-001'),report.browserProfile.path);
            }else{
                const dir=path.join(workspace,'test-runs/P4/game-single-module-source-20261204-001');
                const proof=JSON.parse(fs.readFileSync(path.join(dir,'game-check.json'),'utf8'));
                const from=proof.profiles.find(v=>v.profile==='backup-only');
                const disk=fs.readFileSync(path.join(dir,'backup-only/backup-only-source.zip'));
                if(proof.status!=='passed'||from.browserProfile.path===report.browserProfile.path||
                    digest(disk)!==from.backupOnlyFullExport.sourceSha256)throw Error('Invalid single-module source');
                source={disk,meta:{sourceSha256:digest(disk),sourceOrigin:new URL(from.origin).origin,sourceBrowserProfile:from.browserProfile.path}};
            }
            report.crossSource=source.meta;
            await feedPhysicalCloneSource(client,source);
            const probe=require('../tests/browser-cross-modules.cjs');
            const input={profile,close:process.argv.includes('--cross-close'),advance:process.argv.includes('--cross-advance'),faults:process.argv.includes('--cross-faults'),sha:source.meta.sourceSha256,origin:source.meta.sourceOrigin};
            report.crossModules=await observedProbe(client,'('+probe.toString()+')('+JSON.stringify(input)+')',report,'crossModules',600);
            if(report.crossModules.status!=='passed')throw Error('Module crossing failed');
            save();
        }
        const contrastArg=process.argv.find(v=>v.startsWith('--contrast-source='));
        if(contrastArg&&profile==='backup-only'){
            const source=readPhysicalCloneSource(contrastArg.slice('--contrast-source='.length),report.browserProfile.path);
            report.contrastSource=source.meta;
            await feedPhysicalCloneSource(client,source);
            const contrast=require('../tests/browser-environment-contrast.cjs');
            report.contrast=await observedProbe(client,'('+contrast.toString()+')()',report,'contrast',120);
            if(report.contrast.status!=='passed')throw Error('Cross-profile comparison unavailable');
            save();
        }
        const reselectArg=process.argv.find(v=>v.startsWith('--reselect-source='));
        if(reselectArg&&profile==='combined'){
            const source=readPhysicalCloneSource(reselectArg.slice('--reselect-source='.length),report.browserProfile.path);
            report.reselectInput=source.meta;
            await feedPhysicalCloneSource(client,source);
            const probe=require('../tests/browser-file-reselect.cjs');
            report.reselection=await observedProbe(client,'('+probe.toString()+')()',report,'reselection',180);
            if(report.reselection.status!=='passed')throw Error('File selection probe failed');
            save();
        }
        const physicalCloneSourceArg=process.argv.find(v=>v.startsWith('--physical-clone-source='));if(physicalCloneSourceArg&&profile==='combined'){const source=readPhysicalCloneSource(physicalCloneSourceArg.slice('--physical-clone-source='.length),report.browserProfile.path);report.physicalCloneInput=source.meta;const input=await feedPhysicalCloneSource(client,source,process.argv.includes('--cold-physical-clone')),ui=process.argv.includes('--physical-clone-ui'),key=ui?'physicalCloneUI':'physicalClone',exercise=require(ui?'../tests/browser-clone-physical-ui.cjs':'../tests/browser-clone-physical.cjs');if(process.argv.includes('--title-first'))input.titleFirst=true;
            report[key]=await observedProbe(client,'('+exercise.toString()+')('+JSON.stringify(input)+')',report,key,900);if(report[key].status!=='passed')throw Error('Protected physical clone failed');save();if(process.argv.includes('--clone-imported-history')){const historyInput=await feedPhysicalCloneSource(client,source),history=require('../tests/browser-clone-imported-history.cjs');report.importedHistory=await observedProbe(client,'('+history.toString()+')('+JSON.stringify(historyInput)+')',report,'importedHistory',300);if(report.importedHistory.status!=='passed')throw Error('Imported persistent history recovery failed');save();}}
        async function exportPlayerArchive(cold=false){
            report.stage='player-full-export';const probe=require('../tests/browser-clone-full-export-ui.cjs'),downloadFolder=path.join(folder,'downloads-player-full');fs.mkdirSync(downloadFolder);const downloadStart=downloadEvents.length;await client.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloadFolder,eventsEnabled:true});
            const q=report.playerFullExport=await observedProbe(client,'('+probe.toString()+')('+JSON.stringify(report.currentSessionInput)+')',report,'playerFullExport',300,async()=>{const point=await client.evaluate('(()=>{if(!window.__ab2PlayerExportClick)return null;delete window.__ab2PlayerExportClick;const b=document.getElementById("ab2-full-export-download");b.scrollIntoView({block:"center"});const r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()');if(point)await client.send('Runtime.evaluate',{expression:'document.getElementById("ab2-full-export-download").click()',userGesture:true,returnByValue:true});});
            if(q.status!=='passed')throw Error('Player full export failed');let begun;
            for(let n=0;n<150;n++){begun=downloadEvents.slice(downloadStart).find(e=>e.method==='Browser.downloadWillBegin');if(begun&&downloadEvents.some(e=>e.method==='Browser.downloadProgress'&&e.params.guid===begun.params.guid&&e.params.state==='completed'))break;await pause(100);}
            if(!begun||begun.params.suggestedFilename!==q.filename||!downloadEvents.some(e=>e.method==='Browser.downloadProgress'&&e.params.guid===begun.params.guid&&e.params.state==='completed'))throw Error('Player real download incomplete');
            const disk=fs.readFileSync(path.join(downloadFolder,q.filename));if(disk.length!==q.byteCount)throw Error('Player export disk size differs');q.sha256=digest(disk);q.actualTaskLocalDownloadVerified=true;
            const Parser=require('../tests/jszip-fixture.cjs'),zip=await Parser.loadAsync(disk,{checkCRC32:true}),m=JSON.parse(await zip.file('manifest.json').async('string'));
            for(const entry of m.entries)if(digest(Buffer.from(await zip.file(entry.path).async('uint8array')))!==entry.sha256)throw Error('Player export entry hash differs');
            if(m.packageVersion!==13||!m.storedAttachmentSnapshot||m.confirmedCollection?.collection?.format!=='ab2-confirmed-content-collection-v5'||m.completion!=='complete'||!m.currentSession||!m.persistentRuntimeConfigurations||!m.loadedLibrary)throw Error('Player full export misses confirmed scopes');
            const loaded=JSON.parse(await zip.file(m.loadedLibrary.path).async('string'));for(const a of loaded.archives)if(digest(Buffer.from(a.base64,'base64'))!==a.archiveSha256)throw Error('Player nested original archive differs');
            if(cold){
                const retained=report.postCloneSlotsCold.retained,deleted=report.postCloneSlotsCold.deleted;
                for(const row of [retained,deleted]){
                    if(!row||!loaded.slots?.some(v=>v.slotId===row.slotId&&v.status===row.status&&v.recordSha256===row.recordSha256))
                        throw Error('Exported independent slot differs from cold provider');
                }
                if(!loaded.archives.some(v=>v.archiveSha256===report.physicalCloneInput.sourceSha256))
                    throw Error('Cold export lost the incoming archive');
                q.coldSlotProof={retained,deleted,source:report.physicalCloneInput.sourceSha256};
            }
            q.independentCRCAllEntriesAndInnerArchivesVerified=true;q.packageVersion=m.packageVersion;q.normalSaveCount=m.entries.filter(e=>['current-save','slot-save','implicit-save'].includes(e.kind)).length;q.originalNormalRecords=m.implicitRecords?.entries.length||0;q.physicalRows=m.storedAttachmentSnapshot.sidecarRows;q.physicalCounts=m.confirmedCollection.collection.physicalAttachments.counts;if(report.physicalCloneUI){q.artifact='combined/downloads-player-full/'+q.filename;}else{fs.writeFileSync(path.join(folder,'player-full-container.zip'),disk,{flag:'wx'});q.artifact='combined/player-full-container.zip';}save();
        }
        if(process.argv.includes('--full-export-ui')&&profile==='combined')await exportPlayerArchive();
        if(process.argv.includes('--full-physical-collection')&&profile==='combined'){const exercise=require('../tests/browser-full-physical-collection.cjs');report.fullPhysicalCollection=await observedProbe(client,'('+exercise.toString()+')('+JSON.stringify({longHistory:process.argv.includes('--long-physical-source')})+')',report,'fullPhysicalCollection',900);const p=report.fullPhysicalCollection;if(p.status!=='passed')throw Error('Full physical collection failed');if(!Number.isSafeInteger(p.sourceBase64Chars)||p.sourceBase64Chars<1||p.sourceBase64Chars>180000000)throw Error('Bounded full physical wire length required');const chunks=[];for(let at=0;at<p.sourceBase64Chars;at+=120000)chunks.push(await client.evaluate('window.__ab2FullPhysicalPrivate.slice('+at+','+(at+120000)+')'));const disk=Buffer.from(chunks.join(''),'base64');if(digest(disk)!==p.sourceSha256)throw Error('Full physical source identity differs');const Parser=require('../tests/jszip-fixture.cjs'),zip=await Parser.loadAsync(disk,{checkCRC32:true}),m=JSON.parse(await zip.file('manifest.json').async('string'));for(const e of m.entries){const bytes=await zip.file(e.path).async('nodebuffer');if(bytes.length!==e.bytes||digest(bytes)!==e.sha256)throw Error('Independent full physical entry differs');}fs.writeFileSync(path.join(folder,'physical-full-content.zip'),disk,{flag:'wx'});await client.evaluate('delete window.__ab2FullPhysicalPrivate');p.independentCRCAndAllEntryHashes=true;p.artifact={path:profile+'/physical-full-content.zip',bytes:disk.length,sha256:digest(disk)};save();}
        if(process.argv.includes('--limited-host')&&profile==='backup-only'){
            const probe=require('../tests/browser-limited-host.cjs');
            const opened=await client.send('Runtime.evaluate',{expression:"!!(window.__ab2Peer=window.open('about:blank','_blank'))",userGesture:true,returnByValue:true});
            if(!opened.result.value)throw Error('Second tab unavailable');
            try{
                report.limitedHost=await observedProbe(client,'('+probe.toString()+')()',report,'limitedHost',120);
                if(report.limitedHost.status!=='passed')throw Error('Limited host probe failed');
            }finally{await client.evaluate('window.__ab2Peer.close();delete window.__ab2Peer');}
            save();
        }
        if(process.argv.includes('--advanced-selection')&&profile==='combined'){
            const probe=require('../tests/browser-advanced-selection.cjs');
            report.advancedSelection=await observedProbe(client,'('+probe.toString()+')()',report,'advancedSelection',300);
            if(report.advancedSelection.status!=='passed')throw Error('Advanced selection failed');
            save();
        }
        const partialRound=process.argv.includes('--partial-roundtrip')&&profile!=='rewind-only';
        const partialCold=partialRound&&profile==='backup-only';
        async function runPartial(phase){
            const probe=require('../tests/browser-partial-roundtrip.cjs');
            const dir=path.join(out,'backup-only'),artifact=path.join(dir,'partial-library.json');
            const seed=path.join(workspace,'test-runs','P4','game-t55-003','backup-only','migrated.save');
            const body=fs.readFileSync(seed,'utf8'),sha256=digest(body);
            if(sha256!=='643777e03f851ad27d10d0c06908c5992659f95f02887854fada32f8797793a6')throw Error('T55 fixture changed');
            const input={phase,sha256};
            if(phase==='seed'){
                const Zip=require('../tests/jszip-fixture.cjs'),z=new Zip();
                const state=JSON.parse(require('../tests/private/lz.cjs').decompressFromBase64(body)).state;
                const entryId=crypto.randomUUID(),name='saves/current/'+entryId+'.save';
                const entry={entryId,path:name,kind:'current-save',sha256,bytes:Buffer.byteLength(body),formatVersion:'dol-native-save-v1',historyCount:(state.delta||state.history).length,activeIndex:state.index};
                z.file(name,body);z.file('manifest.json',JSON.stringify({packageVersion:1,producerVersion:'owned-fixture',requestId:crypto.randomUUID(),coverage:{scope:'selected-content',fullClone:false},selection:{saves:[{kind:'current'}]},entries:[entry,{...entry,entryId:crypto.randomUUID(),path:'bad.save',kind:'slot-save'}],missingItems:[]}));
                input.packages=[];
                for(const compression of ['STORE','DEFLATE'])input.packages.push(await z.generateAsync({compression,type:'base64'}));
            }else if(phase==='target'){
                const source=record.profiles.find(v=>v.profile==='backup-only');
                if(source.status!=='passed'||source.browserProfile.path===report.browserProfile.path||source.origin===report.origin)throw Error('Independent source required');
                input.wire=fs.readFileSync(artifact,'utf8');input.wireSha256=source.partialCold.wireSha256;
                if(digest(input.wire)!==input.wireSha256)throw Error('Snapshot changed');
            }
            const result=await client.evaluate('('+probe.toString()+')('+JSON.stringify(input)+')');
            if(result.status!=='passed')throw Error('Partial roundtrip failed');
            if(phase==='cold'){
                fs.writeFileSync(artifact,result.wire,{flag:'wx'});delete result.wire;
                if(digest(fs.readFileSync(artifact))!==result.wireSha256)throw Error('Snapshot write differs');
            }
            report[phase==='cold'?'partialCold':'partialRound']=result;save();
        }
        if(partialRound)await runPartial(partialCold?'seed':'target');
        const coldPlayerSlots=profile==='combined'&&process.argv.includes('--cold-player-slots');
        async function checkPlayerSlots(previous){
            if(report.physicalCloneUI?.status!=='passed')throw Error('Completed player import required');
            const probe=require('../tests/browser-loaded-slots-ui.cjs');
            const key=previous?'postCloneSlotsCold':'postCloneSlots';
            report[key]=await observedProbe(client,'('+probe.toString()+')(null,'+JSON.stringify(previous)+','+JSON.stringify(process.argv.includes('--export-after-cold'))+')',report,key,600);
            if(report[key].status!=='passed')throw Error('Player independent slots failed');
            save();
        }
        if(coldPlayerSlots){
            if(process.argv.some(v=>v.startsWith('--cold-')&&v!=='--cold-player-slots'))throw Error('Use one restart scenario per run');
            if(!report.physicalCloneUI?.verifiedImportedSlots)throw Error('At least one imported native slot required');
            await checkPlayerSlots(null);
        }
        const closeCross=process.argv.includes('--cross-close')&&profile==='combined';
        if(closeCross||partialCold||coldPlayerSlots||(process.argv.includes('--cold-physical-clone')&&profile==='combined')||(process.argv.includes('--cold-stored-attachment-snapshot')&&profile==='combined')||process.argv.includes('--cold-runtime-activation')||((process.argv.includes('--cold-loaded-library')||process.argv.includes('--cold-stored-import')||process.argv.includes('--cold-normal-import')||process.argv.includes('--cold-normal-library')||process.argv.includes('--cold-operation-logs'))&&profile==='backup-only')||((process.argv.includes('--cold-current-session')||process.argv.includes('--cold-clone-data')||process.argv.includes('--cold-clone-loaded')||process.argv.includes('--cold-loaded-saves')||process.argv.includes('--cold-clone-idb')||process.argv.includes('--cold-clone-protection')||process.argv.includes('--cold-clone-legacy'))&&profile==='combined')){
                const restartKey=closeCross?'crossRestart':partialCold?'partialRestart':coldPlayerSlots?'postCloneRestart':process.argv.includes('--cold-physical-clone')?'physicalCloneRestart':process.argv.includes('--cold-stored-attachment-snapshot')?'storedAttachmentImportRestart':process.argv.includes('--cold-runtime-activation')?'runtimeActivationRestart':process.argv.includes('--cold-current-session')?'currentSessionRestart':process.argv.includes('--cold-clone-data')?'cloneDataRestart':process.argv.includes('--cold-clone-loaded')?'cloneLoadedProtectionRestart':process.argv.includes('--cold-loaded-library')?'loadedLibraryRestart':process.argv.includes('--cold-loaded-saves')?'loadedSavesRestart':process.argv.includes('--cold-clone-idb')?'cloneIdbRestart':process.argv.includes('--cold-clone-legacy')?'cloneLegacyRestart':process.argv.includes('--cold-clone-protection')?'cloneProtectionRestart':process.argv.includes('--cold-operation-logs')?'archiveLogImportRestart':process.argv.includes('--cold-normal-library')?'normalLibraryImportRestart':process.argv.includes('--cold-normal-import')?'archiveNormalImportRestart':'archiveStoredImportRestart';report.stage='archive-stored-import-process-restart';report[restartKey]={oldProcessPid:browser.pid,oldEndpoint:endpoint};save();
                try{await client.send('Browser.close');}catch(_){}client.close();client=null;
                let closed=await exitObserved(browser,3000);if(!closed){browser.kill();closed=await exitObserved(browser,3000);}
                report[restartKey].oldProcessClosed=closed;let endpointGone=false;
                for(let i=0;i<30;i++){try{await targets(endpoint,600);}catch(_){endpointGone=true;break;}await pause(100);}
                report[restartKey].oldEndpointGone=endpointGone;save();
                if(!closed||!endpointGone){record.cleanupUncertain=true;throw Error('Owned old process/endpoint closure unverified; restart refused');}
                // Preserve this task-generated port marker if Edge did not remove it itself; never reuse a stale endpoint.
                if(fs.existsSync(active)){const preserved=path.join(folder,'DevToolsActivePort-before-restart.txt');fs.renameSync(active,preserved);report[restartKey].oldMarkerPreserved=true;}
                browser=spawn(browserFile,[
                    '--headless=new','--no-first-run','--disable-extensions','--disable-background-networking','--disable-component-update','--disk-cache-size=1048576','--media-cache-size=1048576',
                    resolver,
                    '--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+browserProfile,url
                ],{windowsHide:true,stdio:'ignore'});spawnError=null;browser.on('error',error=>{spawnError=error;});
                for(let i=0;i<100&&!fs.existsSync(active)&&!spawnError;i++)await pause(100);
                if(spawnError||!fs.existsSync(active))throw spawnError||Error('Owned browser restart failed');
                const restartPort=fs.readFileSync(active,'utf8').split('\n')[0];if(!/^\d+$/.test(restartPort))throw Error('New owned endpoint invalid');
                endpoint='http://127.0.0.1:'+restartPort;let restartedPages=[];
                for(let i=0;i<50;i++){restartedPages=(await targets(endpoint)).filter(page=>page.type==='page'&&page.url===url);if(restartedPages.length===1)break;await pause(100);}
                if(restartedPages.length!==1)throw Error('Owned restarted target not unique');
                report[restartKey].newProcessPid=browser.pid;report[restartKey].newTargetId=restartedPages[0].id;
                client=await connect(endpoint,60000,(method,params)=>{if(method.startsWith('Browser.download'))downloadEvents.push({method,params});},restartedPages[0].id);await client.send('Page.enable');
                await waitFor(client,'document.readyState==="complete" && !!window.SugarCube?.State && window.modUtils?.getMod('+JSON.stringify(name)+')?.version==="0.1.0-m0"',45);
                const reloaded=await client.evaluate(checkExpression);
                if(reloaded.from!=='IndexDB'||!Array.isArray(reloaded.source)||reloaded.source.length!==1||digest(reloaded.source[0].content)!==digest(expectedSource))throw Error('Restart loaded another package/source');
                if(split){report.splitModules.newProcessObservedOrder=reloaded.orderedModules?.filter(n=>['AutoBackup2-backup-only','AutoBackup2-rewind-only'].includes(n));if(JSON.stringify(report.splitModules.newProcessObservedOrder)!==JSON.stringify(report.splitModules.requestedOrder))throw Error('Cold split loader order changed');if(!Array.isArray(reloaded.extra)||reloaded.extra.length!==1||digest(reloaded.extra[0].content)!==report.splitModules.expectedBackupSourceSha256)throw Error('Cold split backup source differs');report.splitModules.newProcessIdentityVerified=true;}
                report[restartKey].loadedSourceSha256=digest(reloaded.source[0].content);report[restartKey].packageIdentityVerified=true;save();
                if(closeCross){
                    if(!report.crossModules?.interrupted)throw Error('Missing confirmed interruption');
                    const check=require('../tests/browser-cross-resume.cjs');
                    report.crossResume=await observedProbe(client,'('+check.toString()+')('+JSON.stringify(report.crossModules)+')',report,'crossResume',600);
                    if(report.crossResume.status!=='passed')throw Error('Cold manual resume failed');
                    save();
                }else if(partialCold){await runPartial('cold');}else if(coldPlayerSlots){
                    await checkPlayerSlots(report.postCloneSlots);
                    if(process.argv.includes('--export-after-cold'))await exportPlayerArchive(true);
                    if(process.argv.includes('--verify-session-undo')){
                        const probe=require('../tests/browser-clone-undo.cjs');
                        report.sessionUndo=await observedProbe(client,'('+probe.toString()+')('+JSON.stringify(report.physicalCloneUI.operationId)+')',report,'sessionUndo',180);
                        if(report.sessionUndo.status!=='passed')throw Error('Session undo failed');
                        if(process.argv.includes('--undo-fault')){
                            const fault=require('../tests/browser-undo-fault.cjs');
                            report.undoFault=await observedProbe(client,'('+fault.toString()+')()',report,'undoFault',120);
                            save();
                            const old=(await client.send('Page.getFrameTree')).frameTree.frame.loaderId;
                            await client.send('Page.reload',{ignoreCache:true});
                            report.undoReload=await waitForNewDocument(client,old,45);
                            await waitFor(client,'document.readyState==="complete" && !!document.getElementById("ab2-clone-pending")',45);
                            report.undoAfterReload=await observedProbe(client,'('+fault.toString()+')('+JSON.stringify(report.undoFault)+')',report,'undoAfterReload',120);
                            if(report.undoAfterReload.status!=='passed')throw Error('Undo pending not retained');
                        }
                        save();
                    }
                }else if(process.argv.includes('--cold-physical-clone')){if(report.physicalClone?.dataPending!==true||!report.physicalCloneInput)throw Error('Bound pending physical clone checkpoint required');const source=readPhysicalCloneSource(report.physicalCloneInput.sourceCase,report.browserProfile.path);if(source.meta.sourceSha256!==report.physicalCloneInput.sourceSha256)throw Error('Cold physical source changed');const input=await feedPhysicalCloneSource(client,source),cold=require('../tests/browser-clone-physical-cold.cjs');report.physicalCloneCold=await observedProbe(client,'('+cold.toString()+')('+JSON.stringify(input)+','+JSON.stringify(report.physicalClone)+')',report,'physicalCloneCold',900);if(report.physicalCloneCold.status!=='passed')throw Error('Cold protected physical clone failed');save();}else if(process.argv.includes('--cold-stored-attachment-snapshot')){const hot=report.storedAttachmentImportInput;if(report.storedAttachmentImport?.status!=='passed'||!hot)throw Error('Explicit hot attachment source required');const file=fs.realpathSync(path.join(hot.sourceCase,'combined','stored-attachment-snapshot.json')),allowed=fs.realpathSync(path.join(workspace,'test-runs','P4'))+path.sep;if(!file.startsWith(allowed)||fs.statSync(file).size>268435456)throw Error('Cold source outside task bound');const disk=fs.readFileSync(file);if(digest(disk)!==hot.sourceWireSha256||disk.length!==hot.bytes)throw Error('Cold source changed');const input={wire:disk.toString('utf8'),wireSha256:hot.sourceWireSha256,sourceOrigin:hot.sourceOrigin},cold=require('../tests/browser-stored-attachment-import-cold.cjs');report.storedAttachmentImportCold=await observedProbe(client,'('+cold.toString()+')('+JSON.stringify(input)+','+JSON.stringify(report.storedAttachmentImport)+')',report,'storedAttachmentImportCold',300);if(report.storedAttachmentImportCold.status!=='passed')throw Error('Cold attachment receipt failed');save();}else if(process.argv.includes('--cold-runtime-activation')){const probe=require('../tests/browser-runtime-activation.cjs');report.runtimeActivationCold=await observedProbe(client,'('+probe.toString()+')('+JSON.stringify(report.runtimeActivation)+','+JSON.stringify(process.argv.includes('--automatic-runtime-adoption'))+')',report,'runtimeActivationCold',300);if(report.runtimeActivationCold.status!=='passed')throw Error('Cold explicit runtime activation failed');save();}else if(process.argv.includes('--cold-current-session')){const cold=require(process.argv.includes('--clone-normal-pair-extras')?'../tests/browser-clone-normal-pair-extras.cjs':process.argv.includes('--clone-native-normal-extras')?'../tests/browser-clone-native-normal-extras.cjs':process.argv.includes('--clone-loaded-archive-extras')?'../tests/browser-clone-loaded-archive-extras.cjs':process.argv.includes('--clone-loaded-extras')?'../tests/browser-clone-loaded-extras.cjs':process.argv.includes('--clone-file-ui')?'../tests/browser-clone-import-ui.cjs':process.argv.includes('--clone-nonempty-path')?'../tests/browser-clone-nonempty-workflow.cjs':process.argv.includes('--clone-workflow')?'../tests/browser-clone-workflow.cjs':'../tests/browser-current-session-consumer.cjs');report.currentSessionCold=await observedProbe(client,'('+cold.toString()+')('+JSON.stringify(report.currentSessionInput)+','+JSON.stringify(report.currentSessionImport)+')',report,'currentSessionCold',process.argv.includes('--clone-nonempty-path')?900:300);if(report.currentSessionCold.status!=='passed')throw Error('Cold current session failed');save();}else if(process.argv.includes('--cold-clone-data')){const cold=require('../tests/browser-clone-data-cold.cjs');report.cloneDataCold=await observedProbe(client,'('+cold.toString()+')('+JSON.stringify(report.cloneData)+')',report,'cloneDataCold',600);if(report.cloneDataCold.status!=='passed')throw Error('Cold coordinated data import failed');save();}else if(process.argv.includes('--cold-clone-loaded')){const cold=require('../tests/browser-clone-loaded-protection-cold.cjs');report.cloneLoadedProtectionCold=await observedProbe(client,'('+cold.toString()+')('+JSON.stringify(report.archiveLoadedExport)+')',report,'cloneLoadedProtectionCold',300);if(report.cloneLoadedProtectionCold.status!=='passed')throw Error('Cold shared loaded protection failed');save();}else if(process.argv.includes('--cold-loaded-library')){const cold=require('../tests/browser-loaded-library-cold.cjs');report.loadedLibraryCold=await observedProbe(client,'('+cold.toString()+')('+JSON.stringify(report.loadedLibraryImport)+')',report,'loadedLibraryCold',180);if(report.loadedLibraryCold.status!=='passed')throw Error('Cold loaded library failed');save();}else if(process.argv.includes('--cold-loaded-saves')){const cold=require('../tests/browser-loaded-saves-cold.cjs');report.loadedSavesCold=await observedProbe(client,'('+cold.toString()+')('+JSON.stringify(report.loadedSaves)+')',report,'loadedSavesCold',180);if(report.loadedSavesCold.status!=='passed')throw Error('Cold loaded-save validation failed');save();if(process.argv.includes('--loaded-save-restore')){const restore=require('../tests/browser-loaded-restore.cjs');report.loadedRestoreCold=await observedProbe(client,'('+restore.toString()+')('+JSON.stringify(report.loadedSaves)+','+JSON.stringify(report.loadedRestore)+')',report,'loadedRestoreCold',300);if(report.loadedRestoreCold.status!=='passed')throw Error('Cold loaded selected restoration failed');save();}}else if(process.argv.includes('--cold-clone-idb')){const cold=require('../tests/browser-clone-idb-cold.cjs');report.cloneIdbCold=await observedProbe(client,'('+cold.toString()+')('+JSON.stringify(report.cloneIdb)+')',report,'cloneIdbCold',180);if(report.cloneIdbCold.status!=='passed')throw Error('Cold IDB slot continuation failed');save();}else if(process.argv.includes('--cold-clone-legacy')){const cold=require('../tests/browser-clone-legacy-cold.cjs');report.cloneLegacyCold=await observedProbe(client,'('+cold.toString()+')('+JSON.stringify(report.cloneLegacy)+')',report,'cloneLegacyCold',180);if(report.cloneLegacyCold.status!=='passed')throw Error('Cold legacy slot continuation failed');save();}else if(process.argv.includes('--cold-clone-protection')){const cold=require('../tests/browser-clone-protection-cold.cjs');report.cloneProtectionCold=await observedProbe(client,'('+cold.toString()+')('+JSON.stringify(report.cloneProtection)+')',report,'cloneProtectionCold',180);if(report.cloneProtectionCold.status!=='passed')throw Error('Cold clone protection failed');save();}else if(process.argv.includes('--cold-operation-logs')){const cold=require('../tests/browser-archive-log-cold.cjs');report.archiveLogCold=await observedProbe(client,'('+cold.toString()+')('+JSON.stringify(report.archiveLogImport)+')',report,'archiveLogCold',60);if(report.archiveLogCold.status!=='passed')throw Error('Cold original logs failed');save();}else if(process.argv.includes('--cold-normal-library')){const cold=require('../tests/browser-normal-library-cold.cjs');report.normalLibraryCold=await observedProbe(client,'('+cold.toString()+')('+JSON.stringify(report.normalLibraryImport)+')',report,'normalLibraryCold',60);if(report.normalLibraryCold.status!=='passed')throw Error('Cold normal library failed');save();}else if(process.argv.includes('--cold-normal-import')){const cold=require('../tests/browser-archive-normal-import-cold.cjs');report.archiveNormalImportCold=await observedProbe(client,'('+cold.toString()+')('+JSON.stringify(report.archiveNormalImport)+')',report,'archiveNormalImportCold',60);if(report.archiveNormalImportCold.status!=='passed')throw Error('Cold original normal import failed');save();}else{const cold=require('../tests/browser-archive-stored-import-cold.cjs');report.archiveStoredImportCold=await observedProbe(client,'('+cold.toString()+')('+JSON.stringify(report.archiveStoredImport)+')',report,'archiveStoredImportCold',60);if(report.archiveStoredImportCold.status!=='passed')throw Error('Cold original sidecar import failed');save();}}

        if(process.argv.includes('--import-live-recovery')&&profile!=='backup-only'){const exercise=require('../tests/browser-live-import-recovery.cjs');report.stage='automatic-runtime-log';report.liveImportRecovery=await observedProbe(client,'('+exercise.toString()+')("initial",'+JSON.stringify({wire:fs.readFileSync(path.join(folder,'live-timeline.json'),'utf8'),budgets:report.liveTimeline.budgets})+')',report,'liveImportRecovery',180);if(report.liveImportRecovery.status!=='passed')throw Error('Default logging proof failed');save();
                const restartKey='liveImportRecoveryRestart';report.stage='live-import-recovery-process-restart';report[restartKey]={oldProcessPid:browser.pid,oldEndpoint:endpoint};save();
                try{await client.send('Browser.close');}catch(_){}client.close();client=null;
                let closed=await exitObserved(browser,3000);if(!closed){browser.kill();closed=await exitObserved(browser,3000);}
                report[restartKey].oldProcessClosed=closed;let endpointGone=false;
                for(let i=0;i<30;i++){try{await targets(endpoint,600);}catch(_){endpointGone=true;break;}await pause(100);}
                report[restartKey].oldEndpointGone=endpointGone;save();
                if(!closed||!endpointGone){record.cleanupUncertain=true;throw Error('Owned old process/endpoint closure unverified; restart refused');}
                // Preserve this task-generated port marker if Edge did not remove it itself; never reuse a stale endpoint.
                if(fs.existsSync(active)){const preserved=path.join(folder,'DevToolsActivePort-before-restart.txt');fs.renameSync(active,preserved);report[restartKey].oldMarkerPreserved=true;}
                browser=spawn(browserFile,[
                    '--headless=new','--no-first-run','--disable-extensions','--disable-background-networking','--disable-component-update','--disk-cache-size=1048576','--media-cache-size=1048576',
                    resolver,
                    '--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+browserProfile,url
                ],{windowsHide:true,stdio:'ignore'});spawnError=null;browser.on('error',error=>{spawnError=error;});
                for(let i=0;i<100&&!fs.existsSync(active)&&!spawnError;i++)await pause(100);
                if(spawnError||!fs.existsSync(active))throw spawnError||Error('Owned browser restart failed');
                const restartPort=fs.readFileSync(active,'utf8').split('\n')[0];if(!/^\d+$/.test(restartPort))throw Error('New owned endpoint invalid');
                endpoint='http://127.0.0.1:'+restartPort;let restartedPages=[];
                for(let i=0;i<50;i++){restartedPages=(await targets(endpoint)).filter(page=>page.type==='page'&&page.url===url);if(restartedPages.length===1)break;await pause(100);}
                if(restartedPages.length!==1)throw Error('Owned restarted target not unique');
                report[restartKey].newProcessPid=browser.pid;report[restartKey].newTargetId=restartedPages[0].id;
                client=await connect(endpoint,60000,(method,params)=>{if(method.startsWith('Browser.download'))downloadEvents.push({method,params});},restartedPages[0].id);await client.send('Page.enable');
                await waitFor(client,'document.readyState==="complete" && !!window.SugarCube?.State && window.modUtils?.getMod('+JSON.stringify(name)+')?.version==="0.1.0-m0"',45);
                const reloaded=await client.evaluate(checkExpression);
                if(reloaded.from!=='IndexDB'||!Array.isArray(reloaded.source)||reloaded.source.length!==1||digest(reloaded.source[0].content)!==digest(expectedSource))throw Error('Restart loaded another package/source');
                if(split){report.splitModules.newProcessObservedOrder=reloaded.orderedModules?.filter(n=>['AutoBackup2-backup-only','AutoBackup2-rewind-only'].includes(n));if(JSON.stringify(report.splitModules.newProcessObservedOrder)!==JSON.stringify(report.splitModules.requestedOrder))throw Error('Cold split loader order changed');if(!Array.isArray(reloaded.extra)||reloaded.extra.length!==1||digest(reloaded.extra[0].content)!==report.splitModules.expectedBackupSourceSha256)throw Error('Cold split backup source differs');report.splitModules.newProcessIdentityVerified=true;}
                report[restartKey].loadedSourceSha256=digest(reloaded.source[0].content);report[restartKey].packageIdentityVerified=true;save();
                const cold=require('../tests/browser-live-import-recovery.cjs');report.liveImportRecoveryCold=await observedProbe(client,'('+cold.toString()+')("resume")',report,'liveImportRecoveryCold',60);if(report.liveImportRecoveryCold.status!=='passed')throw Error('Cold automatic logs failed');save();}

        if(process.argv.includes('--runtime-settings-storage')){const exercise=require('../tests/browser-runtime-settings-storage.cjs');report.stage='automatic-runtime-log';report.runtimeSettingsStorage=await observedProbe(client,'('+exercise.toString()+')("initial")',report,'runtimeSettingsStorage',180);if(report.runtimeSettingsStorage.status!=='passed')throw Error('Default logging proof failed');save();
                const restartKey='runtimeSettingsStorageRestart';report.stage='runtime-settings-process-restart';report[restartKey]={oldProcessPid:browser.pid,oldEndpoint:endpoint};save();
                try{await client.send('Browser.close');}catch(_){}client.close();client=null;
                let closed=await exitObserved(browser,3000);if(!closed){browser.kill();closed=await exitObserved(browser,3000);}
                report[restartKey].oldProcessClosed=closed;let endpointGone=false;
                for(let i=0;i<30;i++){try{await targets(endpoint,600);}catch(_){endpointGone=true;break;}await pause(100);}
                report[restartKey].oldEndpointGone=endpointGone;save();
                if(!closed||!endpointGone){record.cleanupUncertain=true;throw Error('Owned old process/endpoint closure unverified; restart refused');}
                // Preserve this task-generated port marker if Edge did not remove it itself; never reuse a stale endpoint.
                if(fs.existsSync(active)){const preserved=path.join(folder,'DevToolsActivePort-before-restart.txt');fs.renameSync(active,preserved);report[restartKey].oldMarkerPreserved=true;}
                browser=spawn(browserFile,[
                    '--headless=new','--no-first-run','--disable-extensions','--disable-background-networking','--disable-component-update','--disk-cache-size=1048576','--media-cache-size=1048576',
                    resolver,
                    '--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+browserProfile,url
                ],{windowsHide:true,stdio:'ignore'});spawnError=null;browser.on('error',error=>{spawnError=error;});
                for(let i=0;i<100&&!fs.existsSync(active)&&!spawnError;i++)await pause(100);
                if(spawnError||!fs.existsSync(active))throw spawnError||Error('Owned browser restart failed');
                const restartPort=fs.readFileSync(active,'utf8').split('\n')[0];if(!/^\d+$/.test(restartPort))throw Error('New owned endpoint invalid');
                endpoint='http://127.0.0.1:'+restartPort;let restartedPages=[];
                for(let i=0;i<50;i++){restartedPages=(await targets(endpoint)).filter(page=>page.type==='page'&&page.url===url);if(restartedPages.length===1)break;await pause(100);}
                if(restartedPages.length!==1)throw Error('Owned restarted target not unique');
                report[restartKey].newProcessPid=browser.pid;report[restartKey].newTargetId=restartedPages[0].id;
                client=await connect(endpoint,60000,(method,params)=>{if(method.startsWith('Browser.download'))downloadEvents.push({method,params});},restartedPages[0].id);await client.send('Page.enable');
                await waitFor(client,'document.readyState==="complete" && !!window.SugarCube?.State && window.modUtils?.getMod('+JSON.stringify(name)+')?.version==="0.1.0-m0"',45);
                const reloaded=await client.evaluate(checkExpression);
                if(reloaded.from!=='IndexDB'||!Array.isArray(reloaded.source)||reloaded.source.length!==1||digest(reloaded.source[0].content)!==digest(expectedSource))throw Error('Restart loaded another package/source');
                if(split){report.splitModules.newProcessObservedOrder=reloaded.orderedModules?.filter(n=>['AutoBackup2-backup-only','AutoBackup2-rewind-only'].includes(n));if(JSON.stringify(report.splitModules.newProcessObservedOrder)!==JSON.stringify(report.splitModules.requestedOrder))throw Error('Cold split loader order changed');if(!Array.isArray(reloaded.extra)||reloaded.extra.length!==1||digest(reloaded.extra[0].content)!==report.splitModules.expectedBackupSourceSha256)throw Error('Cold split backup source differs');report.splitModules.newProcessIdentityVerified=true;}
                report[restartKey].loadedSourceSha256=digest(reloaded.source[0].content);report[restartKey].packageIdentityVerified=true;save();
                const cold=require('../tests/browser-runtime-settings-storage.cjs');report.runtimeSettingsStorageCold=await observedProbe(client,'('+cold.toString()+')("cold",'+JSON.stringify(report.runtimeSettingsStorage)+')',report,'runtimeSettingsStorageCold',60);if(report.runtimeSettingsStorageCold.status!=='passed')throw Error('Cold automatic logs failed');save();}

        if(process.argv.includes('--default-verified-cache')&&profile!=='backup-only'){const exercise=require('../tests/browser-default-verified-cache.cjs');report.stage='default-verified-cache';report.defaultVerifiedCache=await observedProbe(client,'('+exercise.toString()+')("initial")',report,'defaultVerifiedCache',180);if(report.defaultVerifiedCache.status!=='passed')throw Error('Default verified cache proof failed');save();
                const restartKey='defaultVerifiedCacheRestart';report.stage='default-cache-process-restart';report[restartKey]={oldProcessPid:browser.pid,oldEndpoint:endpoint};save();
                try{await client.send('Browser.close');}catch(_){}client.close();client=null;
                let closed=await exitObserved(browser,3000);if(!closed){browser.kill();closed=await exitObserved(browser,3000);}
                report[restartKey].oldProcessClosed=closed;let endpointGone=false;
                for(let i=0;i<30;i++){try{await targets(endpoint,600);}catch(_){endpointGone=true;break;}await pause(100);}
                report[restartKey].oldEndpointGone=endpointGone;save();
                if(!closed||!endpointGone){record.cleanupUncertain=true;throw Error('Owned old process/endpoint closure unverified; restart refused');}
                // Preserve this task-generated port marker if Edge did not remove it itself; never reuse a stale endpoint.
                if(fs.existsSync(active)){const preserved=path.join(folder,'DevToolsActivePort-before-restart.txt');fs.renameSync(active,preserved);report[restartKey].oldMarkerPreserved=true;}
                browser=spawn(browserFile,[
                    '--headless=new','--no-first-run','--disable-extensions','--disable-background-networking','--disable-component-update','--disk-cache-size=1048576','--media-cache-size=1048576',
                    resolver,
                    '--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+browserProfile,url
                ],{windowsHide:true,stdio:'ignore'});spawnError=null;browser.on('error',error=>{spawnError=error;});
                for(let i=0;i<100&&!fs.existsSync(active)&&!spawnError;i++)await pause(100);
                if(spawnError||!fs.existsSync(active))throw spawnError||Error('Owned browser restart failed');
                const restartPort=fs.readFileSync(active,'utf8').split('\n')[0];if(!/^\d+$/.test(restartPort))throw Error('New owned endpoint invalid');
                endpoint='http://127.0.0.1:'+restartPort;let restartedPages=[];
                for(let i=0;i<50;i++){restartedPages=(await targets(endpoint)).filter(page=>page.type==='page'&&page.url===url);if(restartedPages.length===1)break;await pause(100);}
                if(restartedPages.length!==1)throw Error('Owned restarted target not unique');
                report[restartKey].newProcessPid=browser.pid;report[restartKey].newTargetId=restartedPages[0].id;
                client=await connect(endpoint,60000,(method,params)=>{if(method.startsWith('Browser.download'))downloadEvents.push({method,params});},restartedPages[0].id);await client.send('Page.enable');
                await waitFor(client,'document.readyState==="complete" && !!window.SugarCube?.State && window.modUtils?.getMod('+JSON.stringify(name)+')?.version==="0.1.0-m0"',45);
                const reloaded=await client.evaluate(checkExpression);
                if(reloaded.from!=='IndexDB'||!Array.isArray(reloaded.source)||reloaded.source.length!==1||digest(reloaded.source[0].content)!==digest(expectedSource))throw Error('Restart loaded another package/source');
                if(split){report.splitModules.newProcessObservedOrder=reloaded.orderedModules?.filter(n=>['AutoBackup2-backup-only','AutoBackup2-rewind-only'].includes(n));if(JSON.stringify(report.splitModules.newProcessObservedOrder)!==JSON.stringify(report.splitModules.requestedOrder))throw Error('Cold split loader order changed');if(!Array.isArray(reloaded.extra)||reloaded.extra.length!==1||digest(reloaded.extra[0].content)!==report.splitModules.expectedBackupSourceSha256)throw Error('Cold split backup source differs');report.splitModules.newProcessIdentityVerified=true;}
                report[restartKey].loadedSourceSha256=digest(reloaded.source[0].content);report[restartKey].packageIdentityVerified=true;save();
                const cold=require('../tests/browser-default-verified-cache.cjs');report.defaultVerifiedCacheCold=await observedProbe(client,'('+cold.toString()+')("resume",'+JSON.stringify(report.defaultVerifiedCache)+')',report,'defaultVerifiedCacheCold',60);if(report.defaultVerifiedCacheCold.status!=='passed')throw Error('Cold default verified cache failed');save();}

        if(process.argv.includes('--normal-library-producer')){const exercise=require('../tests/browser-normal-library-producer.cjs');report.stage='normal-library-producer';const c=await observedProbe(client,'('+exercise.toString()+')()',report,'normalLibraryProducer',180);if(c.status!=='passed')throw Error('Normal library source failed');const disk=Buffer.from(c.base64,'base64');delete c.base64;if(digest(disk)!==c.sha256||disk.length!==c.byteCount)throw Error('Normal source ZIP differs');const Parser=require('../tests/jszip-fixture.cjs'),z=await Parser.loadAsync(disk,{checkCRC32:true}),m=JSON.parse(await z.file('manifest.json').async('string'));if(m.implicitRecords.entries.length!==3)throw Error('Source original metadata missing');for(const e of m.entries){const bytes=await z.file(e.path).async('nodebuffer');if(bytes.length!==e.bytes||digest(bytes)!==e.sha256)throw Error('Normal source entry differs');}fs.writeFileSync(path.join(folder,'normal-library.zip'),disk,{flag:'wx'});c.independentCRCAndAllEntryHashes=true;report.normalLibraryProducer=c;save();}
        if(inspectCloneCaseArg){const sourceCase=fs.realpathSync(path.resolve(inspectCloneCaseArg.slice('--inspect-clone-content='.length))),allowed=fs.realpathSync(path.join(workspace,'test-runs'))+path.sep;if(!sourceCase.startsWith(allowed))throw Error('Clone producer must remain inside task evidence');const source=JSON.parse(fs.readFileSync(path.join(sourceCase,'game-check.json'),'utf8')),proof=source.profiles.find(p=>p.profile==='combined')?.cloneContentExport;if(source.status!=='passed'||!proof?.independentCRCAndAllEntryHashes)throw Error('Verified clone producer required');const file=fs.realpathSync(path.join(sourceCase,'combined','clone-content.zip'));if(!file.startsWith(sourceCase+path.sep))throw Error('Clone artifact outside producer');const disk=fs.readFileSync(file);if(digest(disk)!==proof.sha256)throw Error('Clone producer identity differs');const exercise=require('../tests/browser-clone-content-inspection.cjs');report.stage='independent-clone-content-inspection';report.cloneContentInspection=await observedProbe(client,'('+exercise.toString()+')('+JSON.stringify({base64:disk.toString('base64'),sha256:proof.sha256})+')',report,'cloneContentInspection',180);if(report.cloneContentInspection.status!=='passed')throw Error('Independent clone content inspection failed');save();}
        if(process.argv.includes('--clone-content-export')){const normalArg=process.argv.find(v=>v.startsWith('--clone-export-normals='));let cloneInput={};if(normalArg){const dir=fs.realpathSync(path.resolve(normalArg.slice('--clone-export-normals='.length))),allowed=fs.realpathSync(path.join(workspace,'test-runs'))+path.sep;if(!dir.startsWith(allowed))throw Error('Clone normal fixture outside task evidence');const r=JSON.parse(fs.readFileSync(path.join(dir,'game-check.json'),'utf8')),proof=r.profiles.find(v=>v.profile==='backup-only')?.normalLibraryProducer;if(r.status!=='passed'||!proof?.independentCRCAndAllEntryHashes)throw Error('Verified normal source required');const disk=fs.readFileSync(path.join(dir,'backup-only','normal-library.zip'));if(digest(disk)!==proof.sha256)throw Error('Clone normal source differs');cloneInput={normalsBase64:disk.toString('base64'),normalsSha256:proof.sha256};}cloneInput.makeIdb=process.argv.includes('--clone-export-idb-fixture');const exercise=require('../tests/browser-clone-export.cjs');report.stage='clone-content-export';const c=await observedProbe(client,'('+exercise.toString()+')('+JSON.stringify(cloneInput)+')',report,'cloneContentExport',180);if(c.status!=='passed')throw Error('Unified clone content export failed');if(c.base64){const disk=Buffer.from(c.base64,'base64');delete c.base64;if(disk.length!==c.byteCount||digest(disk)!==c.sha256)throw Error('Clone content ZIP identity differs');const Parser=require('../tests/jszip-fixture.cjs'),z=await Parser.loadAsync(disk,{checkCRC32:true}),m=JSON.parse(await z.file('manifest.json').async('string'));if(m.packageVersion!==9||!m.confirmedCollection||m.coverage.fullClone!==false||!m.selection.liveTimeline||m.selection.runtimeConfigurations.length!==2||m.selection.runtimeLogs.length!==2||!m.selection.mods.packages||m.selection.mods.names!=='all')throw Error('Independent clone content selection differs');for(const e of m.entries){const bytes=await z.file(e.path).async('nodebuffer');if(bytes.length!==e.bytes||digest(bytes)!==e.sha256)throw Error('Clone content entry SHA differs');}fs.writeFileSync(path.join(folder,'clone-content.zip'),disk,{flag:'wx'});c.independentCRCAndAllEntryHashes=true;}report.cloneContentExport=c;save();}
        if(process.argv.includes('--apply-runtime-historical')){const exercise=require('../tests/browser-runtime-historical-application.cjs');report.stage='runtime-historical-application';report.runtimeHistoricalApplication=await observedProbe(client,'('+exercise.toString()+')()',report,'runtimeHistoricalApplication',180);if(report.runtimeHistoricalApplication.status!=='passed')throw Error('Runtime historical application failed');save();}
        if(process.argv.includes('--apply-runtime-policy')){const exercise=require('../tests/browser-runtime-timeline-policy-application.cjs');report.stage='runtime-policy-application';report.runtimePolicyApplication=await observedProbe(client,'('+exercise.toString()+')()',report,'runtimePolicyApplication',180);if(report.runtimePolicyApplication.status!=='passed')throw Error('Runtime policy application failed');save();}
        if(process.argv.includes('--apply-runtime-cache')){const exercise=require('../tests/browser-runtime-verified-cache-application.cjs');report.stage='runtime-cache-application';report.runtimeCacheApplication=await observedProbe(client,'('+exercise.toString()+')()',report,'runtimeCacheApplication',180);if(report.runtimeCacheApplication.status!=='passed')throw Error('Runtime cache application failed');save();}
        if(process.argv.includes('--apply-runtime-logging')){const exercise=require('../tests/browser-runtime-logging-application.cjs');report.stage='runtime-logging-application';report.runtimeLoggingApplication=await observedProbe(client,'('+exercise.toString()+')()',report,'runtimeLoggingApplication',180);if(report.runtimeLoggingApplication.status!=='passed')throw Error('Runtime logging application failed');save();}
        if(process.argv.includes('--shared-log-buffer')){const exercise=require('../tests/browser-shared-log-buffer.cjs');report.stage='shared-log-buffer';report.sharedLogBuffer=await client.evaluate('('+exercise.toString()+')()');if(report.sharedLogBuffer.status!=='passed')throw Error('Shared log buffer proof failed');save();}
        if(exerciseContentCollection){const exercise=require('../tests/browser-content-collection.cjs');report.stage='content-collection';const c=await client.evaluate('('+exercise.toString()+')()');if(c.status!=='passed')throw Error('Common content collection failed');if(c.base64){const disk=Buffer.from(c.base64,'base64');delete c.base64;if(disk.length!==c.byteCount||digest(disk)!==c.sha256)throw Error('Collected disk identity differs');const Parser=require('../tests/jszip-fixture.cjs'),z=await Parser.loadAsync(disk,{checkCRC32:true}),m=JSON.parse(await z.file('manifest.json').async('string'));if(m.packageVersion!==3||JSON.stringify(m.selection.runtimeLogs)!==JSON.stringify(c.logModules)||!!m.selection.historicalSettings!==c.historicalSettings||m.runtimeLogs.totalEntries!==c.logTotals.entries||m.runtimeLogs.totalBytes!==c.logTotals.byteCount)throw Error('Independent common content selection differs');for(const e of m.entries){const bytes=await z.file(e.path).async('nodebuffer');if(bytes.length!==e.bytes||digest(bytes)!==e.sha256)throw Error('Common content entry SHA differs');}fs.writeFileSync(path.join(folder,'collected-content.zip'),disk,{flag:'wx'});c.independentCRCAndAllEntryHashes=true;}report.contentCollection=c;save();}
        if(exerciseRewindExportBridge){const exercise=require('../tests/browser-rewind-export-bridge.cjs');report.stage='rewind-export-bridge';report.rewindExportBridge=await client.evaluate('('+exercise.toString()+')()');if(report.rewindExportBridge.status!=='passed')throw Error('Rewind export bridge failed');save();}
        if(process.argv.includes('--component-audit')){const exercise=require('../tests/browser-component-operation-audit.cjs');report.stage='component-operation-audit';report.componentOperationAudit=await observedProbe(client,'('+exercise.toString()+')('+JSON.stringify(process.argv.includes('--import-stored-attachment')?'sidecar':'logging')+')',report,'componentOperationAudit',60);if(report.componentOperationAudit.status!=='passed')throw Error('Component operation audit failed');save();}
        if(process.argv.includes('--editable-slots-consumer')&&profile==='combined'&&report.currentSessionCold){const probe=require('../tests/browser-editable-slots-consumer.cjs');report.editableSlotsCold=await observedProbe(client,'('+probe.toString()+')('+JSON.stringify(report.currentSessionInput)+','+JSON.stringify(report.editableSlotsImport)+')',report,'editableSlotsCold',300);if(report.editableSlotsCold.status!=='passed')throw Error('Editable slots cold restore failed');save();}
        if(process.argv.includes('--full-restore-recording-witness')&&profile==='combined'){const probe=require('../tests/browser-full-restore-recording-witness.cjs');report.fullRestoreRecordingWitness=await observedProbe(client,'('+probe.toString()+')('+JSON.stringify(process.argv.includes('--require-full-restore-recording'))+')',report,'fullRestoreRecordingWitness',180);if(report.fullRestoreRecordingWitness.status!=='passed')throw Error('Full restore count witness failed');save();}
        if(process.argv.includes('--loaded-slots-ui')&&profile==='combined'&&report.currentSessionCold){const probe=require('../tests/browser-loaded-slots-ui.cjs');report.loadedSlotsUICold=await observedProbe(client,'('+probe.toString()+')('+JSON.stringify(report.currentSessionInput)+','+JSON.stringify(report.loadedSlotsUI)+')',report,'loadedSlotsUICold',300);if(report.loadedSlotsUICold.status!=='passed')throw Error('Cold player loaded slots failed');save();}
        if(process.argv.includes('--module-removal')&&profile==='combined'){
            report.stage='module-removal';save();
            const standalone={name:'AutoBackup2-backup-only',
                base64:fs.readFileSync(path.join(build,'AutoBackup2-backup-only-0.1.0-m0.mod.zip')).toString('base64'),
                sha:digest(builtScript(build,'backup-only'))};
            report.moduleRemoval=await require('../tests/browser-module-removal.cjs')({
                client,waitFor,digest,combined:{...packages[0],sha:digest(expectedSource)},standalone});
            save();
        }
        if(process.argv.includes('--slot-first-save')&&profile==='combined'){
            const seed=async()=>{
                SugarCube.Engine.play('Start2');
                for(let i=0;i<4;i++)SugarCube.Engine.play('Orphanage Intro');
                for(let i=0;i<200&&!SugarCube.State.variables.weatherObj?.starSeed;i++)await new Promise(r=>setTimeout(r,20));
                if(await idb.saveState(2,'Owned first page fixture')!==true)throw Error('Fixture slot unavailable');
            };
            await client.evaluate('('+seed.toString()+')()');
            const probe=require('../tests/browser-loaded-slots-ui.cjs');
            report.firstPageSave=await observedProbe(client,'('+probe.toString()+')(null,null)',report,'firstPageSave',300);
            if(report.firstPageSave.status!=='passed')throw Error('First page save failed');
            save();
        }
        if(process.argv.includes('--slot-first-page')&&profile!=='rewind-only'){
            const check=async()=>{
                const by=id=>document.getElementById('ab2-loaded-'+id);
                by('open').click();by('close').click();by('open').click();
                for(let n=0;n<600;n++){
                    if(by('panel').dataset.phase!=='working')break;
                    await new Promise(f=>setTimeout(f,50));
                }
                if(!by('message').textContent.includes('已读取'))throw Error('No automatic list '+by('message').textContent);
                by('close').click();
                return {status:'passed',closed:by('panel').hidden};
            };
            report.firstPage=await client.evaluate('('+check.toString()+')()');
            if(!report.firstPage.closed)throw Error('Independent slot list did not close');
            save();
        }
        if(process.argv.includes('--mod-slots')&&profile!=='rewind-only'){
            const dir=path.resolve(folder,'idb-copy');fs.mkdirSync(dir);
            const externalDir=path.resolve(folder,'external-roundtrip');fs.mkdirSync(externalDir);
            const setTarget=downloadPath=>client.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath,eventsEnabled:true});
            await setTarget(dir);
            const probe=require('../tests/browser-mod-slots.cjs');
            let sourceSha=null;
            if(profile==='combined'){
                const producer=record.profiles.find(p=>p.profile==='backup-only');
                if(producer?.status!=='passed'||producer.browserProfile.path===report.browserProfile.path||
                    new URL(producer.origin).origin===new URL(report.origin).origin)throw Error('Independent mod source required');
                const sourceBytes=fs.readFileSync(path.join(path.dirname(folder),'backup-only','idb-copy',producer.modSlots.zipFile));
                sourceSha=digest(sourceBytes);
                if(sourceSha!==producer.modSlots.ownSha)throw Error('Downloaded source ZIP changed');
                await feedPhysicalCloneSource(client,{disk:sourceBytes,meta:{sourceSha256:sourceSha}});
            }
            const downloads=report.modDiskDownloads={};
            const actions=new Map([
                ['request-ui-download',['ordinary',dir,'ab2-backup-main','__modDownloadRequested']],
                ['request-external-zip',['externalZip',externalDir,'ab2-backup-main','__modExternalZipReady']],
                ['request-extracted-original',['extracted',externalDir,'ab2-original-extract','__modExtractedReady']]
            ]);
            report.modSlots=await observedProbe(client,'('+probe.toString()+')('+JSON.stringify(sourceSha)+')',report,'modSlots',300,async()=>{
                const progress=report.modSlotsProgress?.at(-1),action=actions.get(progress?.stage);
                if(!action)return;
                const [key,target,button,flag]=action;
                if(downloads[key])return;
                if(key==='externalZip')await setTarget(externalDir);
                const isSave=key==='extracted',expected=progress.expected;
                if(!/^[0-9a-f]{64}$/.test(expected?.sha256)||!Number.isSafeInteger(expected.bytes)||expected.bytes<0)
                    throw Error('Invalid expected download metadata: '+key);
                const prior=new Set(fs.readdirSync(target));
                const offset=downloadEvents.length,start=performance.now();
                const event=await client.send('Runtime.evaluate',{userGesture:true,returnByValue:true,
                    expression:'document.getElementById('+JSON.stringify(button)+').click();document.getElementById("ab2-backup-message").textContent'});
                if(event.exceptionDetails)throw Error('Download activation failed: '+key);
                if(key==='ordinary')report.modZipAction=event.result.value;
                const clickReturnMs=performance.now()-start;
                let begun,done,disk,file,completionObservedMs;
                while(performance.now()-start<20000){
                    const events=downloadEvents.slice(offset);
                    begun=events.find(e=>e.method==='Browser.downloadWillBegin'&&
                        (isSave?e.params.suggestedFilename==='AutoBackup-original-'+expected.sha256.slice(0,16)+'.save':
                            /^[a-f0-9-]{36}\.zip$/.test(e.params.suggestedFilename)));
                    if(begun){
                        const updates=events.filter(e=>e.method==='Browser.downloadProgress'&&e.params.guid===begun.params.guid);
                        if(updates.some(e=>e.params.state==='canceled'))throw Error('Download canceled: '+key);
                        done=updates.find(e=>e.params.state==='completed');
                        if(done){
                            completionObservedMs??=performance.now()-start;
                            file=begun.params.suggestedFilename;
                            const dest=path.join(target,file);
                            if(prior.has(file)||done.params.filePath&&path.resolve(done.params.filePath)!==dest)
                                throw Error('Unexpected download destination: '+key);
                            if(fs.existsSync(dest)){
                                if(!fs.lstatSync(dest).isFile())throw Error('Non-file download: '+key);
                                disk=fs.readFileSync(dest);break;
                            }
                        }
                    }
                    await pause(50);
                }
                if(!disk||disk.length!==expected.bytes||digest(disk)!==expected.sha256||
                    isSave&&!disk.equals(Buffer.from([239,187,191,255,0,13,10])))
                    throw Error('Missing or mismatched confirmed disk download: '+key);
                downloads[key]={folder:target,file,sha256:digest(disk),byteCount:disk.length,guid:begun.params.guid,
                    clickReturnMs,completionObservedMs,diskVerifiedMs:performance.now()-start,
                    explicitGesture:true,productDiskClaim:false};
                save();
                // The extraction input must be the completed disk download, not the URL Blob.
                if(key==='externalZip')await feedPhysicalCloneSource(client,{disk,meta:{sourceSha256:expected.sha256}});
                await client.evaluate('window.'+flag+'=true');
            });
            if(downloads.ordinary?.sha256!==report.modSlots.ownSha||
               downloads.externalZip?.sha256!==report.modSlots.externalEvidence.archiveSha256||
               downloads.extracted?.sha256!==report.modSlots.externalEvidence.sha256)throw Error('Disk proof differs from page');
            report.modSlots.zipFile=downloads.ordinary.file;
            if(report.modSlots.status!=='passed')throw Error('Mod slot compatibility failed');
            const file=fs.readdirSync(dir).find(v=>/^AutoBackup-IDB-[a-f0-9]{16}\.json$/.test(v));
            if(!file)throw Error('Missing IDB record download');
            const disk=JSON.parse(fs.readFileSync(path.join(dir,file),'utf8'));
            if(disk.format!=='ab2-idb-copy-v1'||digest(Buffer.from(disk.payload))!==disk.sha256||
                Buffer.byteLength(disk.payload)!==disk.byteCount)throw Error('IDB record digest mismatch');
            const [format,,ids,[root,nodes]]=JSON.parse(disk.payload);
            if(format!=='ab2-idb-records-v1'||ids.join(',')!=='1,2,4'||nodes[root[1]][1]!==3)throw Error('IDB records missing');
            const field=(ref,key)=>nodes[ref[1]].at(-1).find(([k])=>k===String(key))?.[1];
            for(let i=0;i<ids.length;i++){
                const pair=field(root,i),save=field(pair,0),details=field(pair,1);
                if(field(save,'slot')!==ids[i]||field(details,'slot')!==ids[i])throw Error('IDB slot binding');
                const vars=field(field(field(field(save,'data'),'delta'),0),'variables');
                const arr=field(field(field(field(vars,'outfit'),3),'colors'),'under_uppercustom');
                if((field(arr,1)===undefined)!==(i!==1)||(field(arr,'custom')==='extension')!==(i!==0))
                    throw Error('IDB array loss');
                const mod=field(vars,'ab2ModProbe');
                if(i>0&&field(mod,'a')[1]!==field(mod,'b')[1])throw Error('Lost alias');
            }
            const expected=Buffer.from([239,187,191,255,0,13,10]);
            const original='AutoBackup-original-'+digest(expected).slice(0,16)+'.save';
            const receipt=JSON.parse(fs.readFileSync(path.join(dir,original+'.json'),'utf8'));
            if(receipt.sha256!==digest(expected)||receipt.byteCount!==expected.length||receipt.parsed!==false||
                !fs.readFileSync(path.join(dir,original)).equals(expected))throw Error('Original file bytes differ');
            const loadedName='AutoBackup-loaded-'+report.modSlots.loadedSha.slice(0,16)+'.save';
            if(digest(fs.readFileSync(path.join(dir,loadedName)))!==report.modSlots.loadedSha)throw Error('Loaded download differs');
            const legacyName='AutoBackup-legacy-'+report.modSlots.legacySha.slice(0,16)+'.json';
            for(let i=0;i<100&&!fs.existsSync(path.join(dir,legacyName));i++)await new Promise(f=>setTimeout(f,50));
            if(digest(fs.readFileSync(path.join(dir,legacyName)))!==report.modSlots.legacySha)throw Error('Legacy text download differs');
            report.modSlots.originalDownload={original,sha256:receipt.sha256};
            report.modSlots.recordDownload={file,sha256:disk.sha256,byteCount:disk.byteCount};
            save();
            await restartOwnedBrowser('modSlotsRestart',true);
            report.stage='mod-slots-after-process-restart';save();
            await client.send('Browser.setDownloadBehavior',{behavior:'deny'});
            const cold=require('../tests/browser-mod-slots-cold.cjs');
            const witness={url,sha:sourceSha||report.modSlots.ownSha,rows:report.modSlots.coldEntries,
                mixedSha:report.modSlots.mixedEvidence.sha256,idbSha:disk.sha256,legacySha:report.modSlots.legacySha};
            report.modSlotsCold=await observedProbe(client,'('+cold.toString()+')('+JSON.stringify(witness)+')',report,'modSlotsCold',300);
            if(report.modSlotsCold.status!=='passed'||report.modSlotsCold.archiveSha256!==witness.sha)
                throw Error('Cold mod-slot checks incomplete');
            save();
        }
        if(process.argv.includes('--installation-check')){
            report.stage='installation-check';save();
            const extra=fs.readFileSync(path.join(build,'AutoBackup2-backup-only-0.1.0-m0.mod.zip'));
            report.installationCheck=await require('../tests/browser-installation.cjs')(client,profile,extra,waitFor);
            save();
        }
        report.status='passed';
        console.log(profile+': packaged source and independent startup passed');
    } catch(error) {
        report.status='failed';report.reason=error.message;
        report.errorCause={code:error.cause?.code||error.code||null,message:error.cause?.message||null};
        if(client)report.diagnostic=await client.evaluate('({state:!!window.SugarCube?.State,modUtils:!!window.modUtils,backup:!!window.AutoBackup2Backup,rewind:!!window.AutoBackup2Rewind})').catch(()=>null);
        if(client&&exerciseUI)report.uiDiagnostic=await client.evaluate('({bar:document.getElementById("ui-bar")?.className,active:document.activeElement?.id,expanded:document.getElementById("ab2-backup-advanced")?.getAttribute("aria-expanded"),message:document.getElementById("ab2-backup-message")?.textContent})').catch(()=>null);
        throw error;
    } finally {
        if(browser){
            try{await client?.send('Browser.close');}catch(_){}
            client?.close();
            let closed=await exitObserved(browser,3000);
            if(!closed){browser.kill();closed=await exitObserved(browser,3000);}
            report.cleanup.browser=closed?'closed':'unknown';
            if(!closed)record.cleanupUncertain=true;
        }
        if(server){
            report.cleanup.server=await new Promise(resolve=>{server.close(e=>resolve(e?'unknown':'closed'));server.closeAllConnections();});
        }
        if(lease){if(report.cleanup.browser==='closed'&&report.cleanup.server==='closed'){lease.release();report.browserProfile.leaseReleased=true;}else report.browserProfile.leaseRetained=true;}
        save();
    }
}
(async()=>{
    let input=path.join(out,'game-source.html');
    if(reuseGameInput){
        const actual=fs.realpathSync(game),relative=path.relative(fs.realpathSync(workspace),actual);
        if(!relative||relative.startsWith('..')||path.isAbsolute(relative)||!fs.statSync(actual).isFile())throw Error('Reused game input must be an existing file inside this task workspace');
        input=actual;record.gameInput={reused:true,workspaceRelativePath:relative};
    }else{
        fs.copyFileSync(game,input,fs.constants.COPYFILE_EXCL);
        record.gameInput={reused:false,outputRelativePath:'game-source.html'};
    }
    const original=fs.readFileSync(input);
    record.gameSha256=digest(original);
    const text=original.toString('utf8');
    const re=/<script\b[^>]*>\s*window\.modDataValueZipList\s*=\s*(\[[\s\S]*?\])\s*;?\s*<\/script>/g;
    const matches=[...text.matchAll(re)];
    if(matches.length!==1)throw new Error('Exactly one standard embedded mod registry required');
    const entries=JSON.parse(matches[0][1]);
    if(!Array.isArray(entries)||entries.some(v=>typeof v!=='string'))throw new Error('Unexpected mod registry');
    const html=Buffer.from(text.replace(re,'<script>window.modDataValueZipList=[];</script>'));
    record.excludedEmbeddedMods=entries.length;
    record.servedHtmlSha256=digest(html);
    const isolatedCandidate=path.join(path.dirname(input),'game-isolated.html');
    if(reuseGameInput&&fs.existsSync(isolatedCandidate)){
        const actual=fs.realpathSync(isolatedCandidate),relative=path.relative(fs.realpathSync(workspace),actual);
        if(!relative||relative.startsWith('..')||path.isAbsolute(relative)||!fs.readFileSync(actual).equals(html))throw Error('Existing isolated input must match this task-owned transformation byte for byte');
        record.servedGameInput={reused:true,workspaceRelativePath:relative};
    }else{
        fs.writeFileSync(path.join(out,'game-isolated.html'),html,{flag:'wx'});
        record.servedGameInput={reused:false,outputRelativePath:'game-isolated.html'};
    }
    save();
    for(const profile of (((process.argv.includes('--current-active-witness')||process.argv.includes('--current-session-producer')||currentSessionSourceArg)&&!process.argv.includes('--all-startup-profiles'))?['combined']:cloneDataSourceArg&&process.argv.includes('--clone-data-only')?['combined']:process.argv.includes('--all-startup-profiles')?['backup-only','rewind-only','combined']:archiveLoadedSourceArg||loadedLibrarySourceArg||logImportSourceArg||normalLibrarySourceArg||process.argv.includes('--normal-library-producer')||inspectCloneCaseArg||inspectChainCaseArg||inspectLiveCaseArg||exerciseLogBudgetBoundary?['backup-only']:backupProfilesOnly?['backup-only','combined']:['backup-only','rewind-only','combined']))await check(profile,html);
    record.status=record.cleanupUncertain?'partial':'passed';
})().catch(error=>{
    record.status='failed';record.reason=error.message;
    record.errorCause={code:error.cause?.code||error.code||null,message:error.cause?.message||null};
    process.exitCode=1;
    console.error(error.message);
}).finally(()=>{
    record.completedAt=new Date().toISOString();save();
    console.log(JSON.stringify({status:record.status,profiles:record.profiles.map(p=>({profile:p.profile,status:p.status,cleanup:p.cleanup}))}));
});
