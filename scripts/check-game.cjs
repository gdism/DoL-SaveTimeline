// Target-owned isolated checks, using the selected Paisley 6.1 CDP transport.
// Only a new browser profile + randomized localhost origin; no real player profile.
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const { spawn } = require('node:child_process');
const { createHash, randomUUID } = require('node:crypto');
const [gameArg, buildArg, outArg, toolArg] = process.argv.slice(2);
const exerciseSlots = process.argv.includes('--slots');
const exerciseRepository = process.argv.includes('--repository');
const exerciseMods = process.argv.includes('--mods');
const exerciseArchive = process.argv.includes('--archive');
const game = path.resolve(gameArg), build = path.resolve(buildArg), out = path.resolve(outArg);
const tool = path.resolve(toolArg);
const { connect, targets } = require(path.join(tool, 'scripts/lib/cdp.cjs'));
const browserFile = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const workspace = path.resolve(__dirname, '../..');
const relative = path.relative(workspace, out);
if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('Output must be inside this task workspace');
if (fs.existsSync(out)) throw new Error('Refusing existing output');
fs.mkdirSync(out, { recursive: true });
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
async function check(profile, html) {
    const report = {profile, status:'running', stage:'create', cleanup:{}};
    record.profiles.push(report); save();
    const folder = path.join(out, profile);
    fs.mkdirSync(folder);
    const browserProfile = path.join(folder, 'browser-profile');
    fs.mkdirSync(browserProfile);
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
        const url = 'http://127.0.0.1:' + server.address().port + route;
        report.origin = url; save();
        browser = spawn(browserFile, [
            '--headless=new','--no-first-run','--disable-extensions','--disable-background-networking',
            '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost',
            '--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--user-data-dir='+browserProfile,url
        ], {windowsHide:true,stdio:'ignore'});
        let spawnError;
        browser.on('error', error => {spawnError=error;});
        const active = path.join(browserProfile,'DevToolsActivePort');
        for(let i=0;i<100 && !fs.existsSync(active) && !spawnError;i++) await pause(100);
        if(spawnError || !fs.existsSync(active)) throw spawnError || new Error('Owned browser startup failed');
        const port=fs.readFileSync(active,'utf8').split('\n')[0];
        if(!/^\d+$/.test(port)) throw new Error('Invalid owned browser endpoint');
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
        client=await connect(endpoint,15000,(method,params)=>{if(method.startsWith('Browser.download'))downloadEvents.push({method,params});},pages[0].id);
        await client.send('Page.enable');
        report.stage='game-ready';save();
        await waitFor(client,"document.readyState==='complete' && !!window.SugarCube?.State && !!window.modUtils",45);
        const previous=(await client.send('Page.getFrameTree')).frameTree.frame.loaderId;
        const packageFile=path.join(build,'AutoBackup2-'+profile+'-0.1.0-m0.mod.zip');
        const packageBytes=fs.readFileSync(packageFile);
        const name='AutoBackup2-'+profile;
        report.packageSha256=digest(packageBytes);
        const persistExpression='(async()=>{const c=modUtils.getModLoadController();' +
            'if((await c.listModIndexDB()).length || (await c.loadHiddenModList()).length) throw Error("Origin not empty");' +
            'const bytes='+JSON.stringify(packageBytes.toString('base64'))+';' +
            'const boot=await c.checkModZipFileIndexDB(bytes);' +
            'if(boot.name!=='+JSON.stringify(name)+')throw Error("Wrong mod package");' +
            'await c.addModIndexDB('+JSON.stringify(name)+',bytes);' +
            'return (await c.listModIndexDB()).length===1;})()';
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
            'backupStatus:window.AutoBackup2Backup?.status(),rewindStatus:window.AutoBackup2Rewind?.status()};})()';
        const loaded=await client.evaluate(checkExpression);
        const expectedSource=fs.readFileSync(path.join(build,profile,'script/entry.js'));
        if(!Array.isArray(loaded.source)||loaded.source.length!==1||loaded.source[0].name!=='script/entry.js'||
            JSON.stringify(loaded.declaredScripts)!=='["script/entry.js"]')throw new Error('Unexpected loaded script list');
        loaded.sourceSha256=digest(loaded.source[0].content);
        delete loaded.source;
        report.loaded=loaded;save();
        if(loaded.from!=='IndexDB'||loaded.sourceSha256!==digest(expectedSource))throw new Error('Loaded package/source identity mismatch');
        const names=profile==='backup-only'?['backup']:profile==='rewind-only'?['rewind']:['backup','rewind'];
        for(const module of names)if(!loaded[module]?.ok||!loaded[module].value.compatible)throw new Error('Module not compatible: '+module);
        if(profile==='backup-only'&&loaded.rewind!==undefined||profile==='rewind-only'&&loaded.backup!==undefined)throw new Error('Absent module unexpectedly started');
        if((exerciseSlots || exerciseArchive) && profile !== 'rewind-only') {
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
        if((exerciseMods || exerciseArchive) && profile !== 'rewind-only') {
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
        if(exerciseArchive && profile !== 'rewind-only') {
            report.stage='owned-full-archive';save();
            const exercise=require('../tests/browser-archive.cjs');
            const firstEvent=downloadEvents.length;
            const downloadFolder=path.join(folder,'downloads');fs.mkdirSync(downloadFolder,{recursive:true});
            await client.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloadFolder,eventsEnabled:true});
            const prepared=await client.evaluate('('+exercise.toString()+')()');report.archiveChecks=prepared;save();
            if(!/^[0-9a-f-]{36}\.zip$/.test(prepared.filename))throw new Error('Unsafe generated archive filename');
            const point=await client.evaluate('(()=>{const r=document.getElementById("ab2-owned-archive-download").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()');
            await client.send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point});
            await client.send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point});
            const diskFile=path.join(downloadFolder,prepared.filename);
            for(let n=0;n<100&&!fs.existsSync(diskFile);n++)await pause(100);
            if(!fs.existsSync(diskFile))throw new Error('Full archive download not observed');
            const disk=fs.readFileSync(diskFile);
            if(digest(disk)!==prepared.sha256||disk.length!==prepared.byteCount)throw new Error('Full ZIP disk identity mismatch');
            const Parser=require('../tests/jszip-fixture.cjs'),parsed=await Parser.loadAsync(new Uint8Array(disk),{checkCRC32:true});
            const manifestText=await parsed.file('manifest.json').async('string'),manifest=JSON.parse(manifestText);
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
        report.status='passed';
        console.log(profile+': packaged source and independent startup passed');
    } catch(error) {
        report.status='failed';report.reason=error.message;
        report.errorCause={code:error.cause?.code||error.code||null,message:error.cause?.message||null};
        if(client)report.diagnostic=await client.evaluate('({state:!!window.SugarCube?.State,modUtils:!!window.modUtils,backup:!!window.AutoBackup2Backup,rewind:!!window.AutoBackup2Rewind})').catch(()=>null);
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
        save();
    }
}
(async()=>{
    fs.copyFileSync(game,path.join(out,'game-source.html'),fs.constants.COPYFILE_EXCL);
    const original=fs.readFileSync(path.join(out,'game-source.html'));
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
    fs.writeFileSync(path.join(out,'game-isolated.html'),html,{flag:'wx'});
    save();
    for(const profile of ['backup-only','rewind-only','combined'])await check(profile,html);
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
