// @ts-check
// Read scalar delta patches only. Never revive game objects during inspection.

/**
 * Extract lightweight display metadata from save state/details without executing any revivers.
 * @param {Record<string, any>} [state]
 * @param {Record<string, any>} [details]
 * @param {boolean} [markers]
 */
function saveSummary(state = {}, details = {}, markers = false) {
    const frames = state.history || state.delta || [];
    const end = state.index || 0;

    /** @param {any} x */
    const scalar = x => (typeof x === 'string' || Number.isFinite(x) ? String(x).slice(0, 180) : '');

    /** @param {string} key */
    function field(key) {
        for (let i = end; i >= 0; i--) {
            const f = frames[i];
            const v = key === 'title' ? f : f?.variables;
            if (!v || !Object.hasOwn(v, key)) continue;
            const x = v[key];
            return state.delta && i ? (x?.[0] === 2 ? x[1] : undefined) : x;
        }
        return undefined;
    }

    const seconds = field('timeStamp');
    const base = field('startDate');
    const day = Number.isFinite(seconds) ? Math.floor(seconds / 86400) + 1 : field('days');
    let gameTime = Number.isFinite(day) ? '第 ' + day + ' 天' : '时间未记录';
    if (Number.isFinite(seconds) && Number.isFinite(base)) {
        const d = new Date((base + seconds - 62135596800) * 1000);
        if (Number.isFinite(d.getTime())) {
            gameTime =
                d.getUTCFullYear() +
                '/' +
                (d.getUTCMonth() + 1) +
                '/' +
                d.getUTCDate() +
                ' ' +
                d.toISOString().slice(11, 16) +
                ' 星期' +
                '日一二三四五六'[d.getUTCDay()];
        }
    }

    const m = details.metadata;
    return {
        gameTime,
        day: Number.isFinite(day) ? day : null,
        passage: scalar(field('title')) || scalar(details.title),
        character: scalar(m?.saveName) || scalar(field('saveName')),
        saveId: scalar(m?.saveId) || scalar(field('saveId')),
        savedAt: Number.isFinite(details.date) ? details.date : null,
        marker: markers
            ? '(revive:*)'
            : frames.some((/** @type {any} */ f) => f?.baddies)
                ? 'state.delta[].baddies'
                : '',
    };
}

/**
 * Describe a stored save payload (IDB record or .save wrapper) without executing code.
 * @param {any} body
 */
function describeSave(body) {
    return body.info || saveSummary(body.saves?.data, body.details?.data, body.markers);
}

/**
 * Cross-device lossless archive packer and passive inspector (archiveFormat: 1).
 * @param {any} host
 * @param {{ maxEntries: number, maxEntryBytes: number, maxArchiveBytes: number, maxMs: number }} budget
 */
function createArchive(host, budget) {
    const protocol = typeof AB2_CONSTANTS !== 'undefined' ? AB2_CONSTANTS.STORAGE.protocol : null;
    const libraries = typeof AB2_CONSTANTS !== 'undefined' ? AB2_CONSTANTS.LIBRARIES : null;
    const limitsCfg = typeof AB2_CONSTANTS !== 'undefined' ? AB2_CONSTANTS.BUDGETS.limits : null;

    const archiveFormat = protocol?.archiveFormat ?? 1;
    const idbCopyKind = protocol?.idbCopyKind || 'ab2-idb-copy-v1';
    const saveKind = protocol?.saveKind || 'save';
    const modKind = protocol?.modKind || 'mod';
    const loadedLibrary = libraries?.LOADED || 'loaded';
    const implicitLibrary = libraries?.IMPLICIT || 'implicit';
    const graphMaxNodes = limitsCfg?.idbGraphMaxNodes || 16000000;

    const zip = createZipStore(host, budget);
    const tools = createByteTools(host);
    /** @param {Uint8Array} b */
    const decode = b => new TextDecoder('utf-8', { fatal: true }).decode(b);
    /** @param {any} x */
    const encode = x => tools.bytes(wireJSON(x));
    const next = () => new Promise(r => setTimeout(r, 0));

    /**
     * Passively decode and validate a standalone .save file without running revivers.
     * @param {Uint8Array} bytes
     */
    function saveFile(bytes) {
        const text = decode(bytes);
        const raw = decodeNativeBase64(text.trim(), budget.maxEntryBytes);
        const x = passiveJSON(raw);
        const frames = x?.state?.delta || x?.state?.history;
        if (
            !x?.id ||
            !Array.isArray(frames) ||
            !frames.length ||
            !Number.isInteger(x.state.index) ||
            x.state.index < 0 ||
            x.state.index >= frames.length
        ) {
            throw Error('无法识别存档');
        }
        const hasMarkers = raw.includes('(revive:');
        return {
            text,
            bytes,
            info: saveSummary(x.state, x, hasMarkers),
            summary: frames[0]?.title || '加载后由游戏解析',
            markers: hasMarkers,
        };
    }

    /**
     * Pack records, metadata, and optional mod files into a single archiveFormat: 1 ZIP.
     * @param {Array<{ header: any, read: () => any }>} rows
     * @param {Record<string, any>} [meta]
     * @param {Array<{ path: string, bytes: Uint8Array, name: string }>} [extras]
     * @param {{ signal?: AbortSignal, progress?: (text: string) => void, check?: () => void }} [options]
     */
    async function pack(rows, meta = {}, extras = [], options = {}) {
        /** @type {Array<{ path: string, bytes: Uint8Array }>} */
        const files = [];
        /** @type {Array<Record<string, any>>} */
        const entries = [];
        const started = Date.now();

        function check() {
            options.signal?.throwIfAborted();
            options.check?.();
            if (Date.now() - started > budget.maxMs) {
                throw budgetError('maxMs', Date.now() - started, budget.maxMs);
            }
        }

        /**
         * @param {string} path
         * @param {Uint8Array} bytes
         * @param {Record<string, any>} info
         */
        async function add(path, bytes, info) {
            check();
            if (bytes.length > budget.maxEntryBytes) {
                throw budgetError('maxEntryBytes', bytes.length, budget.maxEntryBytes);
            }
            if (files.length + 2 > budget.maxEntries) {
                throw budgetError('maxEntries', files.length + 2, budget.maxEntries);
            }
            files.push({ path, bytes });
            entries.push({ ...info, path, sha256: await tools.sha256(bytes) });
            options.progress?.(path);
            await next();
        }

        for (const row of rows) {
            check();
            const body = await row.read();
            const isTextSave = typeof body.text === 'string';
            const bytes = isTextSave
                ? body.bytes || tools.bytes(body.text)
                : await graphStream(
                      encode(encodeIDBRecordGraph(body, graphMaxNodes)),
                      false,
                      budget.maxEntryBytes,
                  );
            await add(
                'records/' + entries.length + (isTextSave ? '.save' : '.json.gz'),
                bytes,
                { kind: isTextSave ? saveKind : idbCopyKind, header: row.header },
            );
        }

        for (const item of extras) {
            await add(item.path, item.bytes, { kind: item.kind||modKind, name: item.name,backupId:item.backupId,live:item.live });
        }

        if(meta.full && typeof SaveTimelineRuntime==='function'){
            const path='script/SaveTimeline-restore-boot.js';
            const boot={name:'SaveTimeline-FullRestore',version:AB_VERSION,scriptFileList_preload:[path],
                scriptFileList:[],styleFileList:[],tweeFileList:[],imgFileList:[],
                dependenceInfo:[{modName:'ModLoader',version:'>=2.101.1'}]};
            files.push({path:'boot.json',bytes:encode(boot)},
                {path,bytes:tools.bytes('('+SaveTimelineRuntime.toString()+')();')});
        }
        files.push({
            path: 'manifest.json',
            bytes: encode({ archiveFormat, meta, entries }),
        });

        const result = await zip.build(files, { ...options, check });
        // JML 2.101.1 stringifies every ZIP byte before hashing. A Uint8Array
        // may exceed V8's string limit. Use its native binary reader for large ZIPs.
        if(meta.full&&result.bytes.length>=128*1024*1024&&files.some(f=>f.path==='boot.json')){
            result.bytes=await binaryRestoreZip(result.bytes,files,check,budget.maxArchiveBytes);
            result.sha256=await tools.sha256(result.bytes);
        }
        check();
        return result;
    }

    /**
     * Passively inspect an archiveFormat: 1 ZIP or a plain ZIP containing .save files.
     * @param {Uint8Array} input
     * @param {{ signal?: AbortSignal, check?: () => void }} [options]
     */
    async function inspect(input, options = {}) {
        const result = await zip.readPartial(input, budget, options);
        const files = new Map(result.files.map((/** @type {any} */ f) => [f.path, f]));
        const manifest = files.get('manifest.json');
        /** @type {Array<{ header: any, read: () => Promise<any> }>} */
        const items = [];
        /** @type {Array<any>} */
        const mods = [];
        const problems = result.problems;
        let json;

        if (manifest) {
            try {
                json = passiveJSON(decode(manifest.bytes));
            } catch {
                problems.push({ path: 'manifest.json', code: 'INVALID_MANIFEST' });
            }
        }

        if (json?.archiveFormat !== archiveFormat) {
            for (const f of files.values()) {
                if (!/\.save$/i.test(f.path)) continue;
                try {
                    const body = saveFile(f.bytes);
                    items.push({
                        header: { title: f.path, external: true, sha256: f.sha256 },
                        read: async () => body,
                    });
                } catch (e) {
                    const err = /** @type {any} */ (e);
                    problems.push({ path: f.path, code: err.code || 'INVALID_SAVE', message: err.message });
                }
                await next();
            }
            return { items, mods, problems, meta: null };
        }

        const over = problems.find((/** @type {any} */ p) => p.key);
        if (over) {
            throw Object.assign(Error(over.message), over);
        }
        if(files.has('boot.json')){
            const boot=passiveJSON(decode(files.get('boot.json').bytes));
            const script=boot.scriptFileList_preload?.[0];
            if(['SaveTimeline-FullRestore','AutoBackup-FullRestore'].includes(boot.name)&&/^script\/(?:AutoBackup2|SaveTimeline)-[a-z-]+\.js$/.test(script)&&files.has(script)){
                files.delete('boot.json');files.delete(script);
            }
        }
        if (!Array.isArray(json.entries) || json.entries.length !== files.size - 1 || problems.length) {
            throw Error('备份包不完整');
        }

        const chainFiles=[];
        if(json.meta)Object.defineProperty(json.meta,'chainFiles',{value:chainFiles});
        files.delete('manifest.json');
        for (const e of json.entries) {
            const f = files.get(e.path);
            if (e.kind==='ab2-timeline-v2'||e.kind===(protocol?.timelineKind||'ab2-timeline-v1')) {
                files.delete(e.path);
                if(!f||f.sha256!==e.sha256) problems.push({path:e.path,code:'TIMELINE_HASH'});
                else chainFiles.push({bytes:f.bytes,backupId:e.backupId,live:e.live===true});
                continue;
            }
            if (!f || f.sha256 !== e.sha256) {
                throw Error('条目缺失或校验失败');
            }
            files.delete(e.path);
            if (e.kind === modKind) {
                mods.push({ ...f, name: e.name });
                continue;
            }
            if (![saveKind, idbCopyKind].includes(e.kind)) {
                throw Error('未知存档格式');
            }
            const h = e.header;
            /** @type {Record<string, any>} */
            const header = {
                title: String(h.title).slice(0, 256),
                library: h.library === implicitLibrary ? implicitLibrary : loadedLibrary,
                external: true,
                sha256: f.sha256,
                pin: h.pin === true,
                protection: h.protection === true,
                note: String(h.note || '').slice(0, 512),
            };
            if (Number.isFinite(h.createdAt)) {
                header.createdAt = h.createdAt;
            }
            if (typeof h.backupId === 'string' && h.backupId.length <= 128) {
                header.backupId = h.backupId;
            }
            items.push({
                header,
                read: async () => {
                    if (e.kind === saveKind) {
                        return saveFile(f.bytes);
                    }
                    const data = await graphStream(f.bytes, true, budget.maxEntryBytes);
                    const text = decode(data);
                    const body = reconstructOwnIDBGraph(passiveJSON(text));
                    const state = body?.saves?.data;
                    const frames = state?.delta || state?.history;
                    if (
                        !Object.hasOwn(body, 'saves') ||
                        !Object.hasOwn(body, 'details') ||
                        !body?.details?.data ||
                        !Array.isArray(frames) ||
                        !Number.isInteger(state.index) ||
                        state.index < 0 ||
                        state.index >= frames.length
                    ) {
                        throw Error('存档结构不完整');
                    }
                    return {
                        saves: body.saves,
                        details: body.details,
                        markers: text.includes('(revive:'),
                    };
                },
            });
        }

        return { items, mods, problems, meta: json.meta };
    }

    return { pack, inspect, saveFile };
}

// XXH64 (seed 0) for the unencrypted ModPack v1 file checksum.
async function restoreChecksum(bytes,check){
    const p1=11400714785074694791n,p2=14029467366897019727n,p3=1609587929392839161n,
        p4=9650029242287828579n,p5=2870177450012600261n;
    const u=x=>BigInt.asUintN(64,x),rol=(x,n)=>u(x<<n|x>>(64n-n));
    const round=(acc,x)=>u(rol(u(acc+x*p2),31n)*p1);
    const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.length);
    let i=0,h=p5;
    if(bytes.length>=32){
        const lanes=[u(p1+p2),p2,0n,u(-p1)];
        for(;i+32<=bytes.length;i+=32){
            if(!(i%4194304)){check();await new Promise(ok=>setTimeout(ok,0))}
            for(let j=0;j<4;j++)lanes[j]=round(lanes[j],v.getBigUint64(i+j*8,true));
        }
        h=u(rol(lanes[0],1n)+rol(lanes[1],7n)+rol(lanes[2],12n)+rol(lanes[3],18n));
        for(const lane of lanes)h=u((h^round(0n,lane))*p1+p4);
    }
    h=u(h+BigInt(bytes.length));
    for(;i+8<=bytes.length;i+=8)h=u(rol(h^round(0n,v.getBigUint64(i,true)),27n)*p1+p4);
    if(i+4<=bytes.length){h=u(rol(h^u(BigInt(v.getUint32(i,true))*p1),23n)*p2+p3);i+=4}
    for(;i<bytes.length;i++)h=u(rol(h^u(BigInt(bytes[i])*p5),11n)*p1);
    h=u((h^(h>>33n))*p2);h=u((h^(h>>29n))*p3);
    return h^(h>>32n);
}

// Only the fixed, locally generated boot metadata uses BSON. Player records
// remain exclusively in the ZIP directory, with their original hashes.
function restoreBson(obj){
    const enc=new TextEncoder(),out=[0,0,0,0];
    const int=n=>out.push(n&255,(n>>>8)&255,(n>>>16)&255,n>>>24);
    for(const [key,val] of Object.entries(obj)){
        const type=typeof val==='number'?16:typeof val==='string'?2:typeof val==='boolean'?8:3;
        out.push(type,...enc.encode(key),0);
        if(type===16)int(val);
        else if(type===8)out.push(Number(val));
        else if(type===2){const b=enc.encode(val);int(b.length+1);out.push(...b,0)}
        else out.push(...restoreBson(val));
    }
    out.push(0);
    const bytes=Uint8Array.from(out);new DataView(bytes.buffer).setUint32(0,out.length,true);return bytes;
}
async function binaryRestoreZip(zip,files,check,max){
    const script=files.find(f=>f.path==='script/SaveTimeline-restore-boot.js');
    const tree=restoreBson({script:{[script.path.slice(7)]:{_f_:true}}});
    const parts=[files.find(f=>f.path==='boot.json').bytes,script.bytes,tree];
    const padded=n=>Math.ceil(n/64)*64;
    let length=0;
    const [bootJsonFile,js,fileTreeBlock]=parts.map(bytes=>{
        const b=length/64;length+=padded(bytes.length);
        return {b,e:length/64-1,l:bytes.length};
    });
    const meta=restoreBson({magicNumber:btoa('JeremieModLoader').replace(/=+$/,''),name:'SaveTimeline-FullRestore',
        protocolVersion:1,blockSize:64,bootJsonFile,fileTreeBlock,fileMeta:{[script.path]:js}});
    const dataStart=128+padded(meta.length),prefix=dataStart+length,total=prefix+zip.length+8;
    if(total>max)throw budgetError('maxArchiveBytes',total,max);
    const out=new Uint8Array(total),view=new DataView(out.buffer);
    out.set(new TextEncoder().encode('JeremieModLoader'));
    [128,128+meta.length,dataStart].forEach((n,i)=>view.setBigUint64(64+8*i,BigInt(n),true));
    out.set(meta,128);
    let pos=dataStart;
    for(const bytes of parts){out.set(bytes,pos);pos+=padded(bytes.length)}
    out.set(zip,prefix);
    // ZIP32 allows a prefix. Rebase directory and entry offsets, and use the
    // eight-byte EOCD comment for ModPack's mandatory trailing checksum.
    const end=total-30;
    const shift=p=>{const n=view.getUint32(p,true)+prefix;view.setUint32(p,n,true);return n};
    for(let i=shift(end+16);i<end;i+=46+view.getUint16(i+28,true))shift(i+42);
    view.setUint16(end+20,8,true);
    view.setBigUint64(total-8,await restoreChecksum(out.subarray(0,total-8),check),true);
    return out;
}
