// @ts-check

/**
 * Collect installed mod metadata and available standalone .zip / .modpack bytes from ModLoader.
 * @param {any} host
 * @param {Array<{ name: string, path: string, bytes: Uint8Array }>} extras
 * @param {(stage: string, code: string, detail?: Record<string, any>) => void} log
 * @param {AbortSignal} [signal]
 */
async function collectPackages(host, extras, log, signal) {
    const u = host.modUtils;
    const loader = u.getModLoader().modIndexDBLoader;
    const cls = loader.constructor;
    const list = u.getModListNameNoAlias().filter(n=>!RESTORE_SHELLS.includes(n));
    /** @type {Array<Record<string, any>>} */
    const mods = [];
    let db;

    try {
        db = await openExistingSlotDatabase(host, cls.dbName || 'ModLoader_IndexDBLoader');
    } catch {
        log('mods', 'unavailable');
    }

    try {
        for (const [order, name] of list.entries()) {
            signal?.throwIfAborted();
            /** @type {Record<string, any>} */
            const entry = {
                name,
                order,
                version: loadedVersion(u,name) || '未知',
            };
            mods.push(entry);

            let bytes = loader.modList
                .find((/** @type {any} */ r) => r.modInfo?.name === name)
                ?.getZipFile?.()?.modPackBuffer;

            if (!bytes && db) {
                try {
                    const storeName = cls.storeName || 'ModLoader_IndexDBLoader';
                    const prefix = cls.modDataIndexDBZipPrefix || 'modDataIndexDBZip';
                    bytes = await new Promise((ok, no) => {
                        const q = db.transaction(storeName).objectStore(storeName).get(prefix + ':' + name);
                        q.onsuccess = () => ok(q.result);
                        q.onerror = () => no(q.error);
                    });
                    if (typeof bytes === 'string') {
                        bytes = Uint8Array.from(atob(bytes), c => c.charCodeAt(0));
                    }
                    if (bytes instanceof ArrayBuffer) {
                        bytes = new Uint8Array(bytes);
                    }
                    if (bytes instanceof Blob) {
                        bytes = new Uint8Array(await bytes.arrayBuffer());
                    }
                } catch (e) {
                    const err = /** @type {Error} */ (e);
                    log('mods', 'read-failed', { target: name, message: err.message });
                }
            }

            if (bytes instanceof Uint8Array) {
                const pack = new TextDecoder().decode(bytes.subarray(0, 16)) === 'JeremieModLoader';
                if (pack || (bytes[0] === 80 && bytes[1] === 75)) {
                    entry.path = 'mods/' + packageName(name, extras.length + 1, pack);
                    extras.push({ name, path: entry.path, bytes });
                    continue;
                }
            }

            entry.missing = true;
            entry.builtin = !loader.modList.some((/** @type {any} */ r) => r.modInfo?.name === name);
        }
    } finally {
        db?.close();
    }

    log('mods', 'collected', {
        count: extras.length,
        message: '已收集独立包 ' + extras.length + ' 个，清单共 ' + mods.length + ' 个',
    });
    return mods;
}

/**
 * Build a safe, ordered filename for an exported mod archive.
 * @param {string} name
 * @param {number} index
 * @param {boolean} pack
 * @returns {string}
 */
function packageName(name, index, pack) {
    const clean = name
        .replace(/[<>:"/\\|?*\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, '_')
        .trim()
        .slice(0, 160)
        .replace(/[. ]+$/, '');
    return String(index).padStart(2, '0') + '_' + (clean || 'Mod') + (pack ? '.modpack' : '.zip');
}

/**
 * Compare archive mod manifest entries against currently installed mods.
 * Splits missing vs. version-mismatch counts cleanly.
 * @param {any} data
 * @param {any} u
 */
function loadedVersion(u,name){
    const mod=u.getModAndFromInfo(name)?.mod;
    return mod?.bootJson?.version??mod?.version;
}
async function verifyOwnVersion(host,data){
    const c=host.modUtils?.getModLoadController?.();
    if(!c)return;
    for(const entry of data.meta?.mods||[]){
        if(!entry.path||!ownPackage(entry.name))continue;
        const file=data.mods.find(f=>f.path===entry.path);
        if(!file)throw Error('缺少本模组文件');
        const boot=await c.checkModZipFileIndexDB(file.bytes);
        if(boot?.name!==entry.name||!boot.version)throw Error('本模组身份核验失败');
        entry.version=boot.version;
    }
}
function parseModVersion(value){
    const m=/^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[\w.-]+)?$/.exec(String(value).trim());
    return m&&{core:m.slice(1,4).map(BigInt),pre:m[4]?.split('.')};
}
function compareModVersion(a,b){
    const x=parseModVersion(a),y=parseModVersion(b);
    const cmp=(l,r)=>l===r?0:l>r?1:-1;
    if(!x||!y)return cmp(String(a),String(b));
    for(let i=0;i<3;i++){
        const diff=cmp(x.core[i],y.core[i]);if(diff)return diff;
    }
    if(!x.pre||!y.pre)return cmp(!x.pre,!y.pre);
    for(const [i,l] of x.pre.entries()){
        const r=y.pre[i];if(r==null)return 1;
        if(l===r)continue;
        const n=/^\d+$/;
        if(n.test(l)&&n.test(r))return cmp(BigInt(l),BigInt(r));
        if(n.test(l)!==n.test(r))return n.test(l)?-1:1;
        return cmp(l,r);
    }
    return cmp(x.pre.length,y.pre.length);
}
function compareMods(data, u) {
    const statusEnum = typeof AB2_CONSTANTS !== 'undefined'
        ? AB2_CONSTANTS.MOD_STATUS
        : { MATCH: 0, MISSING: 1, VERSION_DIFF: 2, ORDER_DIFF: 3 };

    const names = u.getModListNameNoAlias();
    const files = new Map(data.mods.map((/** @type {any} */ f) => [f.path, f]));
    const seen = new Set();
    const counts = [0, 0, 0, 0];
    let n = 0;

    const rows = (data.meta?.mods || [])
        .slice()
        .sort((/** @type {any} */ a, /** @type {any} */ b) => a.order - b.order)
        .map((/** @type {any} */ m, /** @type {number} */ i) => {
            const { name, version, path } = m;
            if (typeof name !== 'string' || !name.trim() || seen.has(name) || m.order !== i) {
                throw Error('模组名称或顺序无效');
            }
            seen.add(name);
            const file = files.get(path);
            const builtin = m.builtin ?? (m.missing && !path);
            if (path && (!file || file.name !== name || !/^mods\/[^/]+\.(zip|modpack)$/i.test(path))) {
                throw Error('模组清单与文件不匹配 · ' + name);
            }
            files.delete(path);
            const now = loadedVersion(u,name);
            const status = !names.includes(name)
                ? statusEnum.MISSING
                : now !== version
                    ? statusEnum.VERSION_DIFF
                    : names[i] !== name
                        ? statusEnum.ORDER_DIFF
                        : statusEnum.MATCH;
            counts[status]++;
            const pack = /\.modpack$/i.test(path || '');
            return {
                name,
                version,
                now,
                status,
                file,
                builtin,
                pack,
                filename: file && packageName(name, ++n, pack),
            };
        });

    if (files.size) {
        throw Error('存在未列明的模组包');
    }
    const family=rows.filter(r=>r.file&&ownPackage(r.name));
    if(family.length>1)throw Error('全量包包含多个本模组变体');
    const row=family[0];
    const local=names.filter(ownPackage).map(name=>({name,version:loadedVersion(u,name)}))
        .sort((a,b)=>compareModVersion(b.version,a.version))[0];
    if(row&&local){
        const diff=compareModVersion(local.version,row.version);
        const warn=!parseModVersion(local.version)||!parseModVersion(row.version)?'非标准版本，按字符串比较 · ':'';
        row.localName=local.name;row.now=local.version;
        row.keepLocal=diff>=0;
        row.decision=warn+(diff>0?'本机版本更新（保留本机 v'+local.version+'，跳过包内旧版 v'+row.version+'）':
            diff<0?'包内版本更新（将从本机 v'+local.version+' 升级至包内 v'+row.version+'）':'同版本，保留本机');
        counts[row.status]--;
        row.status=diff===0?statusEnum.MATCH:statusEnum.VERSION_DIFF;
        counts[row.status]++;
    }
    return { rows, counts };
}

/**
 * Sequentially install missing or version-mismatched mods in exact source order after confirmation.
 * @param {any} host
 * @param {any[]} rows
 * @param {AbortSignal} signal
 * @param {(stage: string, code: string, detail?: Record<string, any>) => void} log
 * @param {(text: string) => void} say
 * @param {(message: string) => boolean} ask
 */
const RESTORE_SHELLS=['SaveTimeline-FullRestore','AutoBackup-FullRestore'],MOD_BATCH_LIMIT=20;
const ownPackage=name=>/^(?:SaveTimeline(?:-(?:backup-only|rewind-only))?|AutoBackup2?-(?:combined|backup-only|rewind-only))$/.test(name);
async function installOrdered(host, rows, signal, log, say, ask, archive) {
    const versionDiffStatus = typeof AB2_CONSTANTS !== 'undefined'
        ? AB2_CONSTANTS.MOD_STATUS.VERSION_DIFF
        : 2;

    const u = host.modUtils;
    const c = u.getModLoadController();
    const initial = await c.listModIndexDB();
    const external = rows.filter(r => r.file);
    const want = external.map(r => r.keepLocal?r.localName:r.name);
    const replaced=external.find(r=>r.localName&&!r.keepLocal&&r.name!==r.localName)?.localName;
    const plan = external.filter(r => !r.keepLocal&&(!initial.includes(r.name) || r.status === versionDiffStatus))
        .sort((a,b)=>Number(ownPackage(b.name))-Number(ownPackage(a.name)));
    const extra = initial.filter((/** @type {string} */ n) => !want.includes(n)&&n!==replaced);
    const ordered = want.concat(extra);
    /**
     * @param {string[]} a
     * @param {string[]} b
     */
    const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

    if (!plan.length && same(initial, ordered)) {
        say('顺序已一致，若刚安装请刷新页面生效');
        return log('install-mods', 'unchanged', { count: external.length });
    }

    const confirmText =
        '仅安装可信来源。按源顺序安装或更新 ' +
        plan.length +
        ' 个包，同名更新会替换原包，并同步加载顺序，保留包外模组。遇到框架前置需刷新后重选同一包续装。确认按顺序安装？';
    if (!ask(confirmText)) {
        return false;
    }

    let current = initial;
    let added = 0;

    for (const r of plan) {
        signal.throwIfAborted();
        const { name, file, pack } = r;
        const started = performance.now();
        if(added>=MOD_BATCH_LIMIT || (archive&&pack&&(!host.maplebirch||typeof u.parseModPack!=='function'))){
            const reason=added>=MOD_BATCH_LIMIT?'单次最多加载 20 个 Mod 包':'前置框架 maplebirch 需重载激活';
            const remainingModNames=plan.slice(added).map(r=>r.name);
            const partial=ordered.filter(n=>current.includes(n));
            if(!same(current,await c.listModIndexDB()))throw Error('安装列表已变化');
            if(!same(partial,current))await c.overwriteModIndexDBModList(partial);
            say(reason+'，本轮已写入 '+added+' 个包，请刷新后继续载入剩余 '+remainingModNames.length+' 个 Mod。');
            return {reason,remainingModNames,totalMods:external.length,installedMods:external.length-remainingModNames.length};
        }
        if (pack && (!host.maplebirch || typeof u.parseModPack !== 'function')) {
            const msg =
                '已写入 ' +
                added +
                ' 个包。请刷新激活 maplebirch，再选同一 ZIP 点击「一键按顺序加载全部 Mod」续装剩余 ' +
                (plan.length - added) +
                ' 个包。';
            say(msg);
            log('install-mods', 'refresh', { target: name, count: added, message: msg });
            return;
        }
        try {
            const bytes =
                file.bytes.byteOffset || file.bytes.byteLength !== file.bytes.buffer.byteLength
                    ? file.bytes.slice()
                    : file.bytes;
            const boot = pack ? await u.parseModPack(bytes) : await c.checkModZipFileIndexDB(bytes);
            if (boot?.name !== name || (ownPackage(name)&&boot.version!==r.version) || (pack && !boot.fileMeta?.['boot.json'])) {
                throw Error('包身份核验失败');
            }
            if (!same(current, await c.listModIndexDB())) {
                throw Error('安装列表发生变化，请刷新');
            }
            signal.throwIfAborted();
            await c.addModIndexDB(name, bytes);
            current = await c.listModIndexDB();
            if (!current.includes(name)) {
                throw Error('未能在安装列表中回读');
            }
            if(ownPackage(name)&&replaced&&current.includes(replaced)){
                await c.removeModIndexDB(replaced);
                current=await c.listModIndexDB();
                if(current.includes(replaced)||!current.includes(name))throw Error('旧变体切换失败');
            }
            added++;
            log('install-mods', 'installed', {
                target: name,
                count: added,
                durationMs: performance.now() - started,
                message: '已写入并回读 ' + r.filename,
            });
        } catch (e) {
            const err = /** @type {any} */ (e);
            err.target = name;
            throw err;
        }
    }

    signal.throwIfAborted();
    if (!same(current, await c.listModIndexDB()) || !same([...ordered].sort(), [...current].sort())) {
        throw Error('安装列表发生变化，请刷新');
    }
    if (!same(current, ordered)) {
        await c.overwriteModIndexDBModList(ordered);
    }
    if (!same(ordered, await c.listModIndexDB())) {
        throw Error('模组顺序回读不一致');
    }

    const msg =
        '顺序已核对，已写入 ' +
        added +
        ' 个包，跳过 ' +
        (external.length - added) +
        ' 个。请刷新页面使全部 Mod 生效。';
    say(msg);
    log('install-mods', 'verified', { message: msg, count: added });
}

/**
 * Render collapsed mod comparison summary, details toggle, and ordered installer button.
 * @param {any} api
 * @param {any} ctx
 * @param {any} data
 * @param {HTMLElement} box
 * @param {HTMLElement} actions
 */
function showMods(api, ctx, data, box, actions) {
    const { el, button, say, prepare, ask, setCount } = ctx;
    const log = api.audit.log;
    const modStatus = api.constants.MOD_STATUS;

    if (!data.meta?.mods?.length) return;
    const { rows, counts } = compareMods(data, window.modUtils);
    const built = rows.filter((/** @type {any} */ r) => r.builtin).length;
    const labels = modStatus.LABELS;
    const summary =
        '共 ' +
        rows.length +
        ' 个 Mod（玩家外部 Mod ' +
        (rows.length - built) +
        ' 个，游戏自带内置 ' +
        built +
        ' 个）' +
        labels.map((l, i) => l + ' ' + counts[i]).join(' · ');

    el(box, 'strong', summary);
    log('inspect', 'mods', { message: summary, count: rows.length });

    const controls = el(box, 'div');
    const toggle = button(
        controls,
        '展开 Mod 详情',
        () => {
            list.hidden = !list.hidden;
            more.hidden = list.hidden;
            toggle.textContent = (list.hidden ? '展开' : '收起') + ' Mod 详情';
        },
        'ab2-details',
    );
    const more = button(
        controls,
        '显示游戏自带 Mod（' + built + '）',
        () => {
            const hide = more.textContent.startsWith('隐藏');
            for (const n of list.querySelectorAll('[data-builtin]')) {
                /** @type {HTMLElement} */ (n).hidden = hide;
            }
            more.textContent = (hide ? '显示' : '隐藏') + '游戏自带 Mod（' + built + '）';
        },
        'ab2-builtins',
    );
    const list = el(box, 'div', '', 'ab2-mod-list');
    more.hidden = list.hidden = true;

    for (const r of rows) {
        const diffSuffix = r.status === modStatus.VERSION_DIFF ? '（本机 ' + r.now + '）' : '';
        const p = el(list, 'div', r.name + ' ' + r.version + ' · ' + (r.decision||labels[r.status] + diffSuffix) + ' ');
        if (r.builtin) {
            p.dataset.builtin = '1';
            p.hidden = true;
        }
        if (r.file) {
            button(p, '提取 ' + r.filename, () => prepare(r.file.bytes, r.filename));
        } else {
            p.append(r.builtin ? '内置，无独立包' : '未取得安装包');
        }
    }

    const installBtn = button(
        actions,
        '一键按顺序加载全部 Mod',
        (/** @type {AbortSignal} */ signal) => {
            setCount(0);
            return runModBatch(
                window,
                rows,
                signal,
                (stage, code, detail) => {
                    if (detail?.count != null) {
                        setCount(detail.count);
                    }
                    log(stage, code, detail);
                },
                say,
                ask,data,
            );
        },
        'ab2-install-mods',
    );
    installBtn.disabled = !data.mods.length;
}

function restoreCheckpoint(host){
    const store=createFirstExportStore(host),gameId='pendingModRestore:'+host.SugarCube.Story.domId;
    return async function pending(value){
        const old=await store.read(gameId);
        if(!arguments.length)return old&&passiveJSON(old.text);
        const text=wireJSON(value);
        const row=value?{gameId,schemaVersion:1,text,sha256:await createByteTools(host).sha256(new TextEncoder().encode(text))}:null;
        await store.replace(gameId,row,old);
    };
}
async function removeRestoreShell(host){
    const c=host.modUtils.getModLoadController();
    for(const RESTORE_SHELL of RESTORE_SHELLS)if((await c.listModIndexDB()).includes(RESTORE_SHELL)){
        await c.removeModIndexDB(RESTORE_SHELL);
        if((await c.listModIndexDB()).includes(RESTORE_SHELL))throw Error('引导包未移除');
    }
}
async function runModBatch(host,rows,signal,log,say,ask,data){
    const pending=restoreCheckpoint(host),old=await pending();
    if(old&&old.archiveSha256!==data.archiveSha256)throw Error('与上次压缩包不一致，请重新选择或先放弃原续装');
    if(old){
        const installed=await host.modUtils.getModLoadController().listModIndexDB();
        rows=rows.map(r=>old.remainingModNames.includes(r.name)||!installed.includes(r.name)?r:{...r,status:0});
    }
    const result=await installOrdered(host,rows,signal,log,say,ask,data);
    if(result===false)return false;
    await pending(result?.remainingModNames?{...result,archiveSha256:data.archiveSha256,archiveName:data.archiveName}:null);
    await removeRestoreShell(host);
    return result;
}
async function readRestoreShell(host,RESTORE_SHELL){
    const loader=host.modUtils.getModLoader().modIndexDBLoader,cls=loader.constructor;
    const db=await openExistingSlotDatabase(host,cls.dbName||'ModLoader_IndexDBLoader');
    try{
        const name=cls.storeName||'ModLoader_IndexDBLoader';
        const raw=await new Promise((resolve,reject)=>{
            const q=db.transaction(name).objectStore(name).get((cls.modDataIndexDBZipPrefix||'modDataIndexDBZip')+':'+RESTORE_SHELL);
            q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);
        });
        if(typeof raw==='string')return Uint8Array.from(atob(raw),c=>c.charCodeAt(0));
        return raw instanceof Uint8Array?raw:new Uint8Array(raw instanceof Blob?await raw.arrayBuffer():raw);
    }finally{db.close()}
}
async function detectFullRestore(host,api){
    if(!host.modUtils||!host.indexedDB)return;
    const c=host.modUtils.getModLoadController(),pending=restoreCheckpoint(host),old=await pending();
    const shell=(await c.listModIndexDB()).find(n=>RESTORE_SHELLS.includes(n));
    if(!shell&&!old)return;
    const doc=host.document;
    if(doc.getElementById('ab2-full-restore'))return;
    const dialog=doc.createElement('dialog');
    dialog.id='ab2-full-restore';
    dialog.style.cssText='position:fixed;inset:0;margin:auto;width:min(520px,85vw);box-sizing:border-box;background:var(--850,#111);color:var(--000,#eee);border:1px solid var(--150,#777);border-radius:0;padding:16px;box-shadow:0 0 0 100vmax #0009;font:inherit;line-height:1.6';
    doc.body.append(dialog);dialog.showModal();
    dialog.oncancel=e=>e.preventDefault();
    function make(tag,text){
        const el=doc.createElement(tag);el.textContent=text;dialog.append(el);return el;
    }
    const title=make('strong',old?'⚠️ 全量恢复尚未完成（还剩 '+old.remainingModNames.length+' 个 Mod 待载入）':'📦 检测到旁加载的全量备份包');
    title.style.cssText='display:block;background:var(--800,#222);color:var(--000,#eee);border-bottom:1px solid var(--600,#444);margin:-16px -16px 14px;padding:8px 16px;font-size:1.12em;text-align:center';
    const info=make('p',old?'受限于'+old.reason+'，上一轮已优先载入本模组等 '+old.installedMods+' 个 Mod。还需载入 '+old.remainingModNames.slice(0,5).join('、')+' 等。请重新载入一次刚才的全量备份压缩包以完成剩余安装！ '+old.archiveName:'正在校验全量包…');
    const msg=make('p',''),actions=make('div','');
    function action(label,fn,id){
        const btn=doc.createElement('button');actions.append(btn);
        btn.textContent=label;btn.id='ab2-restore-'+id;
        btn.style.cssText='padding:9px 12px;margin:4px;border-radius:0;color:var(--000,#eee);border:1px solid var(--600,#444);line-height:1.5;background:'+(id==='start'||id==='pick'?'#2457a4':'var(--800,#222)');
        btn.onclick=()=>guard(fn);
    }
    let busy=false;
    async function guard(fn){
        if(busy)return;
        busy=true;
        try{await fn()}catch(e){msg.textContent='未完成 · '+e.message}finally{busy=false}
    }
    function dismiss(){dialog.close();dialog.remove()}
    if(shell)action('取消（移除引导包）',async()=>{await removeRestoreShell(host);dismiss()},'cancel');
    if(old){
        action('稍后处理',dismiss,'later');
        action('放弃本次续装',async()=>{await pending(null);await removeRestoreShell(host);dismiss()},'abandon');
    }
    async function inspect(bytes,name){
        const data=api.service.historySources?await api.service.inspectFileBytes({bytes,name}):
            await createArchive(host,api.service.budget).inspect(bytes);
        if(!api.service.historySources)await verifyOwnVersion(host,data);
        data.archiveSha256 ||= await createByteTools(host).sha256(bytes);
        if(!data.meta?.full||data.problems.length||!data.archiveSha256)throw Error('全量包校验失败');
        if(old&&old.archiveSha256!==data.archiveSha256)throw Error('请选择上一次的全量包');
        data.archiveName=data.meta.archiveName||name;
        const {rows}=compareMods(data,host.modUtils);
        const decision=rows.find(r=>r.decision)?.decision;if(decision)make('p',decision);
        if(!rows.some(r=>r.file&&ownPackage(r.name)))throw Error('缺少本模组正式包');
        return {data,rows};
    }
    async function start({data,rows},inherit){
        msg.textContent='正在恢复，请勿刷新…';
        if(!old){
            const result=await api.service.importRecords({items:data.items,totalItemsCount:data.items.length,meta:data.meta,
                inheritSettings:inherit,normalizeLayout:api.shell.normalizeLayout});
            if(result.timelineCount!==(data.meta.chainFiles?.length||0))throw Error('时间线未全部导入');
        }
        const result=await runModBatch(host,rows,new AbortController().signal,api.audit.log,m=>msg.textContent=m,()=>true,data);
        actions.replaceChildren();
        title.textContent=result?.remainingModNames?'本轮安装完成 · 请刷新续装':'全量恢复完成 · 请刷新';
        info.textContent=result?.remainingModNames?'还剩 '+result.remainingModNames.length+' 个 Mod':'加载顺序已核对';
        action('重新载入游戏',()=>host.location.reload(),'reload');action('关闭',dismiss,'close');
    }
    if(old){
        const input=make('input','');input.type='file';input.accept='.zip';input.hidden=true;
        input.onchange=()=>guard(async()=>{
            const file=input.files[0];if(!file)return;
            input.value='';await start(await inspect(new Uint8Array(await file.arrayBuffer()),file.name));
        });
        action('📂 选择刚才的压缩包继续载入剩余 Mod',()=>input.click(),'pick');
    }
    if(shell)await guard(async()=>{
        const batch=await inspect(await readRestoreShell(host,shell),'SaveTimeline.zip');
        const {data}=batch;
        if(!old)info.textContent='存档 '+data.items.length+' 份 · 时间线 '+(data.meta.chainFiles?.length||0)+' 条 · Mod '+data.mods.length+' 个 · 设置 '+Object.keys(data.meta.settings||{}).length+' 项。请仅恢复可信来源。';
        const label=make('label','同时继承模组设置'),inherit=doc.createElement('input');
        inherit.type='checkbox';inherit.checked=true;label.prepend(inherit);label.hidden=!!old;
        dialog.insertBefore(label,actions);
        action(old?'继续载入剩余 Mod':'立即开始全量恢复',()=>start(batch,inherit.checked),'start');
    });
}
