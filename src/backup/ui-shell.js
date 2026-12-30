// DoL-vanilla standalone UI shell for SaveTimeline (BBBA layout).
/**
 * Install the DoL-vanilla standalone overlay shell and optional native saves overlay tabs.
 * @param {any} host
 * @param {any} api
 * @param {Record<string, any>} hooks
 */
function installAutoBackupShell(host, api, hooks) {
    const doc = host?.document;
    if (!doc?.createElement || !doc.body) return { open() {}, close() {}, afterBackupRender() {}, dispose() {} };
    const win = doc.defaultView || (typeof window !== 'undefined' ? window : host);
    const brand = typeof AB2_CONSTANTS !== 'undefined' ? AB2_CONSTANTS.BRAND : null;
    const brandTitle = brand?.displayTitle || 'SaveTimeline（存档与时间线）';
    const timelineNotice = brand?.timelineNotice || '回溯模块待 1.0.0 启用。其他页签（全量备份、恢复与导入、备份库等）均可正常使用。';
    const setTimer = (fn, ms) => (host.setTimeout || setTimeout)(fn, ms);
    const clearTimer = id => (host.clearTimeout || clearTimeout)(id);
    const nowMs = () => (win?.performance?.now ? win.performance.now() : typeof performance !== 'undefined' ? performance.now() : Date.now());
    const emitAudit = (stage, code, detail) => {
        if (typeof api?.audit?.log === 'function') api.audit.log(stage, code, detail);
        else if (typeof api?.audit === 'function') api.audit(stage, code, detail);
    };
    const SHELL_ID = 'ab2-shell';
    const launcher = api.timeline || typeof mountTimeline === 'function' ? '时间链' : '备份与恢复';
    const TABS = [
        { key: 'rewind', label: '时间链', get hint(){return api.timeline?'查看可视时间轴、多选筛选并回溯到任意已记录步骤。':'回溯功能暂未启用。'} },
        { key: 'library', label: '备份库', hint: '页内切换查看「已载入存档」和「自动备份库」，不做独立弹窗，不改原生槽位。' },
        { key: 'backup', label: '全量备份', hint: '换机完整备份包在上，自选打包清单在下。仅读取与打包，不会修改游戏原生槽位。' },
        { key: 'restore', label: '恢复与导入', hint: '导入全量备份 ZIP、导入单个 .save 存档，或核对/继续/撤回之前的导入操作。' },
        { key: 'settings', label: '设置', hint: '调整入口、页签顺序和默认页面。' },
        { key: 'other', label: '其他', hint: '导出运行日志 (.jsonl)、集中管理全部性能与额度参数、查看首次使用提示状态。' },
        { key: 'help', label: '教程与帮助', hint: '查看离线图文教程与常见疑问。' }
    ];

    const TIPS = {
        'ab2-shell-launch': [launcher, '打开或关闭「' + launcher + '」' + brandTitle + ' 独立管理窗口。不会立刻写入或改动游戏存档。'],
        'ab2-shell-close': ['关闭窗口', '隐藏管理窗口，不影响已保存的备份文件或游戏进度。'],
        'ab2-full-export-prepare': ['准备完整备份包', '固定打包全部 9 类数据（当前进度、全部存档位、自动备份、独立库、回溯、模组与配置），适合换机。不会改原生槽位。'],
        'ab2-full-export-download': ['下载完整备份包', '把已准备好的换机完整备份包下载到本地磁盘。'],
        'ab2-full-export-cancel': ['取消准备', '中止当前换机包打包流程，不会删除已有存档。'],
        'ab2-full-export-saved-only': ['准备仅含已有存档的应急包', '禁存页自动跳过当前进度，保留已有槽位与独立库。'],
        'ab2-backup-all': ['全选可用项', '一键勾选或取消下方清单里所有当前可读取的项目。'],
        'ab2-backup-refresh': ['刷新来源', '重新检查当前进度、游戏存档位、自动备份和模组清单；不会创建或改动存档。'],
        'ab2-backup-all-native': ['一键备份全部正常存档', '直接打包当前进度、全部游戏存档位和自动备份正文；不含模组、配置和回溯链。'],
        'ab2-backup-more': ['载入更多自动备份', '继续读取下一页自动备份记录。'],
        'ab2-backup-main': ['导出全量备份 / 下载 ZIP', '第 1 次点击按下方勾选内容打包准备；就绪后变为「下载 ZIP」，点击保存到本地。不改原生槽位。'],
        'ab2-backup-cancel': ['取消准备', '停止当前正在进行的打包，不会生成未完成的下载。'],
        'ab2-backup-partial': ['导出不完整备份', '当个别来源无法读取时，明确接受跳过缺项并导出其余可用内容。'],
        'ab2-import-file': ['选择全量备份 ZIP', '仅读取所选 ZIP 文件，不会自动恢复或覆盖游戏存档。'],
        'ab2-import-preview': ['只读预览 ZIP', '仅检查包内包含多少存档以及游戏/引擎/模组版本差异，不会写入任何数据。'],
        'ab2-import-partial-preview': ['仅导入可用存档（先检查）', '适合损坏包或旧版 ZIP：先扫描其中完好的存档供你勾选入库，不改当前进度和原生槽位。'],
        'ab2-import-partial-confirm': ['确认加入已载入存档', '只把勾选的完好存档写入独立的「已载入存档」库，不动当前进度和原生槽位。'],
        'ab2-import-prepare': ['校验并保存保险备份', '第 1 步：核验 ZIP 并先为本机现有数据保存保险备份，此时尚未修改当前进度。'],
        'ab2-import-apply': ['确认导入并恢复', '第 2 步：勾完确认框后执行导入，存档进独立库，绝不覆盖游戏原生槽位。'],
        'ab2-import-cancel': ['请求取消', '中止正在进行的预览、保护或导入流程。'],
        'ab2-native-restore-file': ['选择 .save 文件', '选择单个正常 .save 存档文件，选择本身不会修改当前进度。'],
        'ab2-native-restore-prepare': ['检查并保存保险备份', '第 1 步：校验 .save 文件并为当前进度保存恢复前保险副本。'],
        'ab2-native-restore-apply': ['确认恢复当前进度', '第 2 步：把当前这一局替换为所选 .save，不修改游戏原生槽位。'],
        'ab2-clone-lookup': ['查看导入记录', '按操作编号只读查询本机留存的导入记录，不会开始恢复。'],
        'ab2-clone-pending': ['只读查询未确认恢复', '检查是否有中断或结果待核验的恢复操作，仅只读查询。'],
        'ab2-clone-reprepare': ['重新准备未应用进度', '为尚未应用的当前进度重新保存保险备份，不自动恢复。'],
        'ab2-clone-apply': ['确认继续导入', '勾选确认后继续未完成的导入，不覆盖游戏原生槽位。'],
        'ab2-clone-undo-prepare': ['准备撤回当前进度', '第 1 步：保护现在进度并准备撤回至本次导入前的会话；备份库、设置和原生槽位均保留。'],
        'ab2-clone-undo-apply': ['确认撤回当前进度', '第 2 步：仅撤回当前这一局会话，保留已导入的存档库、设置和原生槽位。'],
        'ab2-rewind-refresh': ['刷新来源', '重新读取已记录的回溯时间线分支。'],
        'ab2-rewind-back': ['返回来源', '回到时间线分支列表重新选择。'],
        'ab2-rewind-previous-step': ['前一步', '切换到当前所选步骤的前一步。'],
        'ab2-rewind-next-step': ['后一步', '切换到当前所选步骤的后一步。'],
        'ab2-rewind-prepare': ['准备恢复', '第 1 步：核验目标步骤并保存恢复前保险备份，不会立刻跳转。'],
        'ab2-rewind-apply': ['确认恢复到所选步骤', '第 2 步：确认把当前进度恢复到所选步骤，不覆盖原生槽位。'],
        'ab2-preheat-start': ['预热所选窗口', '按「其他」页填写的 10 项参数手动预热回溯缓存，不会恢复游戏。'],
        'ab2-preheat-refresh': ['刷新预热进度', '手动查看当前预热读取与解码进度。'],
        'ab2-preheat-cancel': ['取消预热', '停止正在进行的窗口预热。'],
        'ab2-lib-tab-loaded': ['已载入存档', '查看从备份导入或手动存入独立库的存档位，不覆盖游戏原生槽位。'],
        'ab2-lib-tab-implicit': ['自动备份库', '查看、保护、导出 .save 或删除自动备份库里的正常存档，不改原生槽位。'],
        'ab2-loaded-refresh': ['刷新列表', '重新读取独立的已载入存档列表。'],
        'ab2-loaded-new': ['保存到新位置', '把当前游戏进度保存到新的独立位置，不动原生槽位。'],
        'ab2-loaded-commit': ['确认执行', '勾选确认后执行本次读取、覆盖保存或删除操作，不改原生槽位。'],
        'ab2-library-save': ['保存当前进度到自动备份库', '把当前这一局写入自动备份库，不改动游戏原生槽位。'],
        'ab2-library-query': ['按条件查全库', '按角色与原因分页检索整个自动备份库。'],
        'ab2-library-pin': ['保护 / 取消保护', '保护中的条目不能被误删；可随时取消保护。'],
        'ab2-library-prepare': ['准备导出 .save', '验证条目正文并准备单个 .save 文件下载。'],
        'ab2-library-download': ['下载 .save', '将准备好的单个 .save 文件下载到本地。'],
        'ab2-library-delete': ['删除此条', '展开两步确认以删除当前未保护的条目，无法撤回。'],
        'ab2-export-log': ['导出运行日志 (.jsonl)', '把 ' + brandTitle + ' 运行记录导出为 .jsonl 文件，便于排查问题。']
    };

    // Plain-language replacements. NEVER add bare "全量 -> 完整".
    const COPY = [
        ['隐式备份管理', '自动备份库管理'],
        ['更多隐式备份', '载入更多自动备份'],
        ['隐式正常存档', '自动备份正常存档'],
        ['隐式备份', '自动备份'],
        ['隐式存档', '自动备份存档'],
        ['隐式主体', '自动备份主体'],
        ['隐式保存', '自动备份保存'],
        ['隐式库', '自动备份库'],
        ['另行准备缺件 ZIP（仅槽位和隐式存档正文）', '另行准备仅含已有存档的应急包'],
        ['导出当前可取得内容（缺件包）', '导出不完整备份'],
        ['缺件包', '不完整备份包'],
        ['缺件 ZIP', '不完整备份包'],
        ['接续全量导入', '导入进度核对与撤回'],
        ['CODEC_UNSUPPORTED_TYPE', '含不兼容模组数据（并非存档损坏）'],
        ['CAPTURE_RESTRICTED', '当前页面或模式禁止保存'],
        ['REWIND_EXPORT_UNAVAILABLE', '当前未启用回溯模块'],
        ['MOD_METADATA_UNAVAILABLE', '模组信息暂不可读取'],
        ['manifest', '清单'],
        ['revision', '版本标记'],
        ['legacy /', '旧存档接口 /'],
        ['idb /', '新存档接口 /']
    ];

    const CSS = [
        '#ab2-shell-launch{display:block;width:100%;margin:0;padding:.4em .5em;font:inherit;cursor:pointer;text-align:center}',
        '#ab2-loaded-menu-item{display:none!important}',
        '#ab2-shell.customOverlayContainer{position:fixed;z-index:999;top:0;right:0;left:0;width:auto;height:100%;pointer-events:all;backdrop-filter:blur(3px);text-align:left;box-sizing:border-box}',
        '#ab2-shell.customOverlayContainer.ab2-bar-stowed{left:0}',
        '#ab2-shell[hidden]{display:none!important}',
        '#ab2-shell *{box-sizing:border-box}',
        '#ab2-shell .customOverlay.ab2-overlay{position:absolute;z-index:1000;top:10px;right:10px;bottom:10px;left:10px;width:auto;max-width:1000px;height:auto;display:flex;flex-direction:column;line-height:1.5em;text-align:left;font:inherit}',
        '#ab2-shell .ab2-overlay-title{display:flex;align-items:stretch;gap:0;margin:.5rem .5rem 0;border:1px solid var(--150,#777);border-bottom:0;background:var(--800,#222);position:relative}',
        '#ab2-shell #ab2-overlay-tabs.tab{display:flex;flex-wrap:wrap;gap:0;min-width:0;flex:1 1 0%;width:auto!important;margin:0!important;padding:0!important;border:0!important;background:transparent!important}',
        '#ab2-shell #ab2-overlay-tabs button{font:inherit;background:transparent;color:var(--200,#ccc);border:0;border-right:1px solid var(--600,#444);white-space:nowrap!important;padding:6px clamp(6px,1.4vw,14px)!important;cursor:pointer;margin:0;width:auto!important;min-width:0!important;flex:0 0 auto}',
        '#ab2-shell #ab2-overlay-tabs button:hover{background:var(--750,#2a2a2a);color:var(--000,#fff)}',
        '#ab2-shell #ab2-overlay-tabs button.tab-selected{background:var(--850,#111);color:var(--000,#fff);font-weight:bold}',
        '#ab2-shell .ab2-title-right{display:flex;align-items:center;gap:8px;flex:0 0 auto;white-space:nowrap;margin-left:auto;padding:0 34px 0 0}',
        '#ab2-shell #ab2-refresh-badge{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}',
        '#ab2-shell .customOverlayClose{position:absolute;top:50%;transform:translateY(-50%);right:8px;width:24px;height:24px;padding:0;margin:0;border:0;background:transparent;cursor:pointer;opacity:.6}',
        '#ab2-shell .customOverlayClose:hover{opacity:1;background:transparent;border:0}',
        '#ab2-shell .ab2-overlay-content{flex:1;position:relative;padding:.65rem .9rem 1rem;margin:0 .5rem .5rem;border:1px solid var(--150,#777);border-top:1px solid var(--600,#444);background-color:var(--850,#111);color:var(--000,#eee);overflow-y:auto;overflow-wrap:anywhere}',
        '#ab2-shell .ab2-page{display:none}',
        '#ab2-shell .ab2-page[data-active="true"]{display:block}',
        '#ab2-shell .settingsGrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-bottom:12px}',
        '#ab2-shell .settingsHeader.options{grid-column:1 / -1;background:#222;border:1px solid #444;padding:6px 10px;font-weight:bold;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px}',
        '#ab2-shell .settingsToggleItem{background:#181818;border:1px solid #333;padding:8px 10px;min-width:0}',
        '#ab2-shell .settingsToggleItemWide{grid-column:1 / -1;background:#181818;border:1px solid #333;padding:8px 10px;min-width:0}',
        '#ab2-shell .card-title{font-weight:bold;color:#ddd;border-bottom:1px solid #2e2e2e;padding-bottom:4px;margin-bottom:6px}',
        '#ab2-shell button{font:inherit;border-radius:0;color:var(--000,#eee);background:var(--800,#222);border:1px solid var(--600,#444);padding:4px 9px;margin:2px 4px 2px 0;cursor:pointer;max-width:100%;white-space:normal}',
        '#ab2-shell button:hover:not(:disabled){background:#333;border-color:var(--150,#777)}',
        '#ab2-shell button:disabled{opacity:.45;cursor:not-allowed}',
        '#ab2-shell input,#ab2-shell select{font:inherit;color:#eee;background:#151515;border:1px solid #444;padding:3px 6px;max-width:100%}',
        '#ab2-shell #ab2-native-list,#ab2-shell .ab2-export-options{display:flex;flex-wrap:wrap;align-items:center;gap:4px 16px;margin:6px 0}',
        '#ab2-shell #ab2-native-list>label,#ab2-shell .ab2-export-options>label{display:inline-flex;align-items:center;flex:0 1 auto;min-width:0;width:auto;max-width:100%;margin:0;min-height:2em;cursor:pointer;overflow-wrap:anywhere}',
        '#ab2-shell #ab2-native-list input,#ab2-shell .ab2-export-options input{flex:none;margin:0}',
        '#ab2-shell .ab2-export-options select,#ab2-shell #ab2-export-filename{min-width:0;max-width:100%}',
        '#ab2-shell label{display:flex;align-items:flex-start;gap:6px;margin:4px 0}',
        '#ab2-shell input[type="checkbox"]{flex:0 0 auto;margin-top:4px}',
        '#ab2-shell details{border:1px solid #333;background:#151515;padding:6px 9px;margin:6px 0}',
        '#ab2-shell summary{cursor:pointer;font-weight:bold;color:#ddd}',
        '#ab2-shell pre{background:#151515;border:1px solid #333;padding:6px 8px;white-space:pre-wrap;overflow-wrap:anywhere;max-height:18em;overflow:auto}',
        '#ab2-shell .ab2-hide-toggle{display:none!important}',
        '#ab2-shell .ab2-hint-row{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:6px 8px;margin:6px 0;background:#161616;border:1px solid #333;font-size:.9em;color:#bbb}',
        '#ab2-shell .ab2-bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:8px 10px;margin-top:8px;background:#1e1e1e;border:1px solid #444}',
        '#ab2-shell .ab2-bar #ab2-backup-main{background:#35a;border-color:#57c;font-weight:bold;padding:5px 14px}',
        '#ab2-shell .ab2-bar #ab2-backup-summary{flex:1 1 240px;margin:0;font-size:.9em;color:#ccc}',
        '#ab2-shell .ab2-subtabs{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px}',
        '#ab2-shell .ab2-subtabs button.active{background:#35a;border-color:#57c;font-weight:bold}',
        '#ab2-shell .ab2-subpage[hidden]{display:none!important}',
        '#ab2-shell #ab2-backup-panel,#ab2-shell #ab2-rewind-panel{border:0;padding:0;margin:0;max-height:none;overflow:visible}',
        '#ab2-shell #ab2-backup-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:8px 0}',
        '#ab2-shell #ab2-backup-list>div,#ab2-shell #ab2-backup-list>details{background:#181818;border:1px solid #333;padding:8px 10px;margin:0;min-width:0}',
        '#ab2-shell #ab2-backup-list>p,#ab2-shell #ab2-backup-list>label{grid-column:1 / -1;margin:2px 0}',
        '#ab2-shell .ab2-legacy-empty-note{font-size:.9em;color:#aaa;margin-top:6px}',
        '#ab2-loaded-panel[data-inpage]{position:static!important;inset:auto!important;z-index:auto!important;background:transparent!important;border:0!important;padding:0!important;overflow:visible!important}',
        '#ab2-loaded-panel[data-inpage]>h2{display:none}',
        '#ab2-loaded-panel[data-inpage] .savesListRow{min-width:0!important;border:1px solid #333;border-top:none;background:#181818;padding:6px 8px}',
        '#ab2-loaded-panel[data-inpage] .savesListRow:first-child{border-top:1px solid #333;background:#222;font-weight:bold}',
        '#ab2-loaded-panel[data-inpage] .saveGroup{display:grid;grid-template-columns:2.4em auto minmax(7em,1fr) minmax(9em,2fr) auto;gap:8px;align-items:center}',
        '#ab2-library-dialog[data-inline]{position:static!important;width:auto!important;max-width:100%!important;max-height:none!important;background:transparent!important;border:0!important;padding:0!important;overflow:visible!important}',
        '#ab2-first-export-panel{background:#181818!important;color:#eee!important;border:1px solid #555!important;padding:14px!important;z-index:10000!important}',
        '#ab2-first-export-panel button{font:inherit;color:#eee;background:#222;border:1px solid #555;padding:4px 10px;margin:4px 6px 0 0;cursor:pointer}',
        '#ab2-tip{position:fixed;z-index:2147483600;max-width:min(360px,92vw);background:var(--850,#111);color:var(--000,#eee);border:1px solid var(--150,#777);border-radius:0;padding:16px;padding:8px 10px;font-size:12px;line-height:1.5;pointer-events:none}',
        '#ab2-tip[hidden]{display:none!important}',
        '#ab2-tip .ab2-tip-t{font-weight:bold;color:var(--200,#ccc);margin-bottom:3px}',
        '@media (max-width:780px){#ab2-shell.customOverlayContainer{left:0!important}#ab2-shell .settingsGrid,#ab2-shell #ab2-backup-list{grid-template-columns:1fr}#ab2-loaded-panel[data-inpage] .saveGroup{grid-template-columns:1fr}}'
    ].join('\n');

    let shell = null, tip = null, launchBtn = null, badge = null, backupBar = null;
    let tipTimer = null, tipOwner = null;
    let activeTab = 'library', activeLibSub = 'loaded', disposed = false;
    const cleanup = [], slots = {};

    function el(tag, text, parent, cls) {
        const n = doc.createElement(tag);
        if (text !== undefined) n.textContent = text;
        if (cls) n.className = cls;
        if (parent) parent.appendChild(n);
        return n;
    }
    function on(node, type, fn) {
        if (!node?.addEventListener) return;
        node.addEventListener(type, fn);
        cleanup.push(() => node.removeEventListener(type, fn));
    }
    function pageEl(key) { return shell?.querySelector?.('.ab2-page[data-page="' + key + '"]') || null; }

    function makeBudgetHint(parent, text, sectionId) {
        const row = el('div', undefined, parent, 'ab2-hint-row');
        el('span', text, row);
        const btn = el('button', '去「其他」页调整', row);
        btn.type = 'button';
        btn.setAttribute('data-ab2-jump-budget', sectionId);
        on(btn, 'click', () => jumpToOtherBudget(sectionId));
        return row;
    }

    function jumpToOtherBudget(sectionId) {
        if (nativeKey && layout.native.includes('other')) embed('other');
        else if (nativeKey) openShell('other');
        else selectTab('other');
        const target = doc.getElementById(sectionId);
        if (target) {
            const det = target.querySelector?.('details');
            if (det) det.open = true;
            target.scrollIntoView?.({ block: 'start' });
        }
    }

    function makeSection(parent, title, wide) {
        const grid = el('div', undefined, parent, 'settingsGrid');
        el('div', title, grid, 'settingsHeader options');
        const box = el('div', undefined, grid, wide === false ? 'settingsToggleItem' : 'settingsToggleItemWide');
        return { grid, box };
    }

    const keys = TABS.map(t => t.key);
    const label = key => TABS.find(t => t.key === key)?.label;
    function normalizeLayout(value) {
        const data = value || {};
        const valid = list => [...new Set(Array.isArray(list) ? list.filter(k => keys.includes(k)) : [])];
        const old = ['library','backup','restore','settings','other','help','rewind'];
        const legacy = data.mainEdited!==true && Array.isArray(data.main) && data.main.length===old.length &&
            [old,['library','rewind','backup','restore','settings','other','help'],['backup','restore','rewind','library','settings','other','help']].some(order=>order.every((k,i)=>data.main[i]===k));
        const main = legacy ? keys.slice() : [...new Set([...valid(data.main), ...keys])];
        const native = Array.isArray(data.native) ? valid(data.native) : ['settings'];
        const allowed = (key, list) => list.includes(key === 'library-implicit' ? 'library' : key);
        return { main, native, ...(data.mainEdited===true?{mainEdited:true}:{}), sidebar: data.sidebar !== false,
            ...(data.homeEdited===true?{homeEdited:true}:{}),
            home: data.homeEdited!==true&&(!data.home||data.home==='library'&&(legacy||!data.main)||legacy&&data.home==='backup')
                ? 'rewind' : allowed(data.home,main)?data.home:'library',
            first: allowed(data.first, native) ? data.first : 'original' };
    }
    let layout = normalizeLayout(), nativeKey = '', nativeHost, currentTabs;
    const pages = new Map(), anchors = new Map();
    function record(code, message, target, start) {
        emitAudit('layout', code, { message, target, durationMs: nowMs() - start });
    }
    function configure(data) {
        layout = normalizeLayout(data);
        const bar = doc.getElementById('ab2-overlay-tabs');
        for (const key of layout.main) bar.appendChild(doc.getElementById('ab2-tab-' + key));
        renderSettings();
        ensureLauncher();
        syncNative();
    }
    function update(patch, message) {
        const start = nowMs();
        try {
            const nextLayout = patch ? { ...layout, ...patch, ...(patch.home?{homeEdited:true}:{}), ...(patch.main?{mainEdited:true}:{}) } : normalizeLayout();
            if (typeof api?.service?.saveLayout === 'function') {
                api.service.saveLayout(nextLayout, normalizeLayout);
            } else if (typeof api?.saveLayout === 'function') {
                api.saveLayout(nextLayout);
            }
            record('saved', message, Object.keys(patch || {})[0] || 'reset', start);
        } catch (error) {
            renderSettings();
            record('error', '保存界面设置失败 ' + error.message, 'RuntimeSettings', start);
            (hooks?.say || api?.say)?.('无法保存界面设置，请检查浏览器存储空间');
        }
    }
    function renderSettings() {
        const page = pages.get('settings');
        page.replaceChildren();
        if(api.timeline?.optionsBox) page.appendChild(api.timeline.optionsBox);
        if(api.timeline?.depthBox) page.appendChild(api.timeline.depthBox);
        const general = makeSection(page, '入口与默认页面').box;
        function check(parent, id, title, value, change) {
            const row = el('label', undefined, parent);
            const input = el('input', undefined, row);
            input.id = 'ab2-' + id;
            input.type = 'checkbox';
            input.checked = value;
            input.dataset.label = title;
            input.onchange = () => change(input.checked);
            el('span', title, row);
        }
        function choice(key, title, list) {
            const row = el('label', undefined, general);
            el('span', title, row);
            const select = el('select', undefined, row);
            select.id = 'ab2-' + key;
            select.dataset.label = title;
            if (key === 'first') el('option', '游戏原版「存档」页', select).value = 'original';
            for (const k of list) {
                if (k === 'library') {
                    el('option', '备份库（已载入存档）', select).value = k;
                    el('option', '备份库（自动备份库）', select).value = 'library-implicit';
                } else el('option', label(k), select).value = k;
            }
            select.value = layout[key];
            select.onchange = () => update({[key]:select.value}, title + ' → ' + select.selectedOptions[0].textContent);
        }
        choice('home', '点击侧栏「' + launcher + '」时打开', layout.main);
        choice('first', '点击游戏「存档」时打开', layout.native);
        check(general, 'sidebar', '在游戏进行过程中显示侧栏「' + launcher + '」按钮', layout.sidebar,
            sidebar => update({sidebar}, '游戏内侧栏入口' + (sidebar ? '显示' : '隐藏')));
        el('small', '游戏主菜单页将始终保留显示该按钮，防止误关全部入口。', general);
        const grid = el('div', undefined, page, 'settingsGrid');
        for (const scope of ['main', 'native']) {
            const list = layout[scope], mapped = scope === 'native';
            const title = mapped ? '原生存档窗 · 勾选并排序' : '独立窗口 · 页签排序';
            const box = el('div', undefined, grid, 'settingsToggleItem');
            el('div', title, box, 'card-title');
            for (const k of [...list, ...keys.filter(k => !list.includes(k))]) {
                const row = el('div', undefined, box, 'ab2-order');
                const i = list.indexOf(k);
                if (mapped) check(row, 'map-' + k, label(k), i >= 0, enabled => {
                    const native = enabled ? [...list,k] : list.filter(v => v !== k);
                    const fallback = normalizeLayout({...layout,native}).first !== layout.first;
                    update({native}, (enabled ? '映射' : '取消映射') + label(k) + (fallback ? '，默认页回到游戏存档' : ''));
                });
                else el('span', label(k), row);
                if (i < 0) continue;
                for (const d of [-1,1]) {
                    const btn = el('button', d < 0 ? '上移' : '下移', row);
                    btn.id = 'ab2-' + scope + '-' + k + (d < 0 ? '-up' : '-down');
                    btn.type = 'button';
                    btn.disabled = !list[i+d];
                    btn.onclick = () => {
                        const order = list.slice();
                        [order[i],order[i+d]] = [order[i+d],order[i]];
                        update({[scope]:order}, title + ' → ' + order.map(label).join('、'));
                    };
                }
            }
        }
        const reset = el('button', '恢复默认界面设置', page);
        reset.id = 'ab2-layout-reset';
        reset.type = 'button';
        reset.onclick = () => update(null, '恢复默认界面设置');
    }
    function releasePage(restoreOriginalSelection = true) {
        if (!nativeKey) return;
        const start = nowMs(), key = nativeKey;
        hideTip();
        anchors.get(key).after(pages.get(key));
        nativeHost.parentElement?.classList.remove('ab2-embedded');
        nativeHost.remove();
        nativeKey = '';
        for (const b of currentTabs?.children || []) {
            if (b.dataset.ab2Selected) {
                if (restoreOriginalSelection) b.classList.add('tab-selected');
                delete b.dataset.ab2Selected;
            }
            if (b.dataset.ab2Page) b.classList.remove('tab-selected');
        }
        record('return', '页面归还独立窗口 · ' + label(key), key, start);
    }
    function embed(key) {
        const start = nowMs();
        releasePage();
        if (!layout.native.includes(key)) return;
        if (!shell.hidden) closeShell();
        const content = doc.getElementById('customOverlayContent');
        if (!nativeHost) {
            nativeHost = el('div');
            nativeHost.id = 'ab2-native-overlay-host';
            installTipDelegation(nativeHost);
        }
        content.classList.add('ab2-embedded');
        content.appendChild(nativeHost);
        nativeHost.appendChild(pages.get(key));
        nativeKey = key;
        syncSelection();
        selectTab(key);
        content.scrollTop = 0;
        record('mount', '原生窗口显示 · ' + label(key) + (key === 'library' ? '/' + activeLibSub : ''), key, start);
    }
    // SugarCube sets its initial selection asynchronously after rendering the title.
    function syncSelection() {
        if (!nativeKey || !currentTabs) return;
        for (const b of currentTabs.children) {
            if (b.dataset.ab2Page) b.classList.toggle('tab-selected', b.dataset.ab2Page === nativeKey);
            else if (b.classList.contains('tab-selected')) {
                b.dataset.ab2Selected = '1';
                b.classList.remove('tab-selected');
            }
        }
    }
    function syncNative() {
        const bar = doc.querySelector?.('#customOverlay:not(.hidden)[data-overlay="saves"] #overlayTabs');
        const start = nowMs();
        const opening = bar && bar !== currentTabs;
        if (bar !== currentTabs) {
            releasePage();
            currentTabs?.querySelectorAll('[data-ab2-page]').forEach(b => b.remove());
            currentTabs = bar;
        }
        if (!bar) return;
        if (opening && !shell.hidden) closeShell();
        if (nativeKey && (!layout.native.includes(nativeKey) || !nativeHost.isConnected)) releasePage();
        const order = [...bar.querySelectorAll('[data-ab2-page]')].map(b => b.dataset.ab2Page);
        if (order.join() !== layout.native.join()) {
            bar.querySelectorAll('[data-ab2-page]').forEach(b => b.remove());
            for (const key of layout.native) {
                const b = el('button', label(key), bar, 'link-internal macro-button');
                b.type = 'button';
                b.id = 'ab2-native-' + key;
                b.dataset.ab2Page = key;
                b.classList.toggle('tab-selected', key === nativeKey);
                b.onclick = () => embed(key);
            }
            record('tabs', '更新存档窗口子页 · ' + layout.native.map(label).join('、'), 'native', start);
        }
        syncSelection();
        if (opening) {
            record('open', '打开原生存档窗口，默认页 ' + layout.first, layout.first, start);
            if (layout.first !== 'original') embed(resolvePage(layout.first));
        }
    }
    function resolvePage(value) {
        if(value==='rewind'&&!api.timeline)return 'library';
        if (value === 'library-implicit') { activeLibSub = 'implicit'; return 'library'; }
        if (value === 'library') activeLibSub = 'loaded';
        return value;
    }
    function ensureLauncher() {
        if (disposed) return;
        const start = win.performance?.now() || 0;
        const menu = doc.getElementById('overlayButtons');
        const startMenu = doc.getElementById('startCaption');
        const parent = win.SugarCube?.State?.passage === 'Start' && startMenu || menu || startMenu;
        const save = [...(parent?.querySelectorAll('button') || [])].find(b =>
            b.id !== 'ab2-shell-launch' && (b.dataset?.overlay === 'saves' ||
            /^(存档|存檔|保存|saves?|save game)$/i.test(b.textContent.trim())));
        const anchor = save?.closest?.('.sidebarButtonSplit') || save;
        const sidebar = anchor?.parentNode || parent || doc.getElementById('story-caption') || doc.getElementById('ui-bar-body') || doc.body;
        if (!launchBtn) {
            launchBtn = el('button', launcher);
            launchBtn.id = 'ab2-shell-launch';
            launchBtn.type = 'button';
            launchBtn.title = TIPS['ab2-shell-launch'][1];
            launchBtn.setAttribute('aria-controls', 'ab2-shell');
            launchBtn.setAttribute('aria-expanded', String(!!shell && !shell.hidden));
            on(launchBtn, 'click', () => {
                if (shell && !shell.hidden) closeShell();
                else openShell(resolvePage(layout.home));
            });
        }
        const visible = win.SugarCube?.State?.passage === 'Start' || layout.sidebar;
        const changed = (anchor && anchor.nextElementSibling !== launchBtn) || launchBtn.parentNode !== sidebar || launchBtn.hidden === visible;
        if (!changed) return;
        const stale = doc.getElementById(launchBtn.id);
        if (stale && stale !== launchBtn) stale.remove();
        launchBtn.hidden = !visible;
        if (anchor) anchor.after(launchBtn);
        else if (launchBtn.parentNode !== sidebar) sidebar.appendChild(launchBtn);
        record('sidebar', '侧栏入口' + (visible ? '显示' : '隐藏') + ' · ' + sidebar.id, sidebar.id, start);
    }
    function buildBackupPage(page) {
        const top = makeSection(page, '换机完整备份包 · 固定打包全部 9 类数据（一键换机首选）');
        slots.fullExport = el('div', undefined, top.box);
        makeBudgetHint(top.box, '默认 512 MiB。大型整合包可在「其他」页另存并激活更大额度。', 'ab2-other-budget-full-export');

        const bottom = makeSection(page, '自选打包清单 · 勾什么打什么');
        slots.backupUI = el('div', undefined, bottom.box);
        makeBudgetHint(bottom.box, '自选日志导出条数与字节额度已收进「其他」页管理。', 'ab2-other-budget-log');
        backupBar = el('div', undefined, bottom.box, 'ab2-bar');
        backupBar.id = 'ab2-backup-bar';
        slots.backupBar = backupBar;
    }

    function buildRestorePage(page) {
        const s1 = makeSection(page, '一、从全量备份 ZIP 导入（不覆盖游戏原生槽位）');
        slots.cloneImport = el('div', undefined, s1.box);
        makeBudgetHint(s1.box, '导入处理额度与校验预算已收进「其他」页管理。', 'ab2-other-budget-import');

        const s2 = makeSection(page, '二、导入单个 .save 存档（不修改游戏原生槽位）');
        slots.nativeRestore = el('div', undefined, s2.box);

        const s3 = makeSection(page, '三、恢复与撤回');
        slots.cloneContinuation = el('div', undefined, s3.box);
        makeBudgetHint(s3.box, '继续导入的执行预算与分项组件预算已收进「其他」页管理。', 'ab2-other-budget-continuation');
    }

    function buildRewindPage(page) {
        const sec = makeSection(page, '时间链');
        slots.rewindUI = el('div', undefined, sec.box);
        const absent = el('p', timelineNotice, sec.box);
        absent.id = 'ab2-rewind-absent-note';
        slots.rewindAbsent = absent;
    }

    function buildLibraryPage(page) {
        const bar = el('div', undefined, page, 'ab2-subtabs');
        bar.setAttribute('role', 'tablist');
        const t1 = el('button', '已载入存档', bar);
        t1.type = 'button'; t1.id = 'ab2-lib-tab-loaded'; t1.setAttribute('role', 'tab');
        on(t1, 'click', () => selectLibrarySubtab('loaded'));
        const t2 = el('button', '自动备份库', bar);
        t2.type = 'button'; t2.id = 'ab2-lib-tab-implicit'; t2.setAttribute('role', 'tab');
        on(t2, 'click', () => selectLibrarySubtab('implicit'));

        const p1 = el('div', undefined, page, 'ab2-subpage');
        p1.id = 'ab2-lib-page-loaded';
        const s1 = makeSection(p1, '已载入存档 · 独立库存放，不覆盖游戏原生槽位');
        makeBudgetHint(s1.box, '已载入存档的处理额度已收进「其他」页管理。', 'ab2-other-budget-loaded');
        slots.loadedPanel = el('div', undefined, s1.box);

        const p2 = el('div', undefined, page, 'ab2-subpage');
        p2.id = 'ab2-lib-page-implicit'; p2.hidden = true;
        const s2 = makeSection(p2, '自动备份库 · 查看、保护、导出 .save 与删除');
        slots.implicitHost = el('div', undefined, s2.box);
        slots.implicitHost.id = 'ab2-library-inline-host';
    }

    function buildOtherPage(page) {
        const logSec = makeSection(page, '运行日志与诊断');
        el('p', '把 ' + brandTitle + ' 运行记录导出为 .jsonl 文本文件，排查问题时可发给开发者核对。', logSec.box);
        const logBtn = el('button', '导出运行日志 (.jsonl)', logSec.box);
        logBtn.type = 'button'; logBtn.id = 'ab2-export-log';

        const logNote = el('p', '', logSec.box);
        logNote.id = 'ab2-export-log-note'; logNote.setAttribute('role', 'status');

        const budgetGrid = el('div', undefined, page, 'settingsGrid');
        el('div', '性能与导入/导出额度设置（统一集中管理）', budgetGrid, 'settingsHeader options');
        const intro = el('div', '这里的数值均直接绑定对应功能的真实控件，一般保持默认即可；调大可能增加卡顿，超限时只会明确报错，不会截断或删数据。', budgetGrid, 'settingsToggleItemWide');
        intro.id = 'ab2-other-budget-intro';

        function budgetSlot(id, title, wide) {
            const box = el('div', undefined, budgetGrid, wide ? 'settingsToggleItemWide' : 'settingsToggleItem');
            box.id = id;
            el('div', title, box, 'card-title');
            return box;
        }
        slots.budgetLog = budgetSlot('ab2-other-budget-log', '自选备份 · 日志导出额度');
        slots.budgetFullExport = budgetSlot('ab2-other-budget-full-export', '换机完整备份包 · 处理额度');
        slots.budgetImport = budgetSlot('ab2-other-budget-import', '全量备份 ZIP 导入 · 校验与保护额度');
        slots.budgetLoaded = budgetSlot('ab2-other-budget-loaded', '已载入存档 · 独立库处理额度');
        slots.budgetContinuation = budgetSlot('ab2-other-budget-continuation', '导入核对与继续 · 执行及分项额度', true);
        slots.budgetPreheat = budgetSlot('ab2-other-budget-preheat', '时间链 · 预热恢复窗口参数（10 项）', true);
        slots.budgetPreheatEmpty = el('p', '当前未加载回溯模块，无预热窗口参数。', slots.budgetPreheat);

        const feSec = makeSection(page, '首次使用提示状态');
        const feText = el('p', '状态待查询。', feSec.box);
        feText.id = 'ab2-other-first-export-status';
        const feBtn = el('button', '刷新状态 / 重新检查首次提示', feSec.box);
        feBtn.type = 'button'; feBtn.id = 'ab2-other-first-export-refresh';
        on(feBtn, 'click', () => { hooks?.refreshFirstExport?.(); void refreshFirstExportStatus(); });

        const infoSec = makeSection(page, '安装检测与后续版本预留');
        const conflictText = el('p', '安装冲突检测已启用：若同时加载重复版本或早期 Demo 测试版（旧 DolAutoBackup），页面顶部会自动弹出醒目提示。', infoSec.box);
        conflictText.id = 'ab2-other-conflict-status';
        const ul = el('ul', undefined, infoSec.box);
        for (const item of [
            '早期 Demo 测试版（旧 DolAutoBackup） 可在恢复与导入页迁入。',
            '手动云接口只在主动调用时工作。'
        ]) el('li', item, ul);
    }

    function buildHelpPage(page) {
        renderTutorial(doc,page,launcher==='时间链',true);
        const s2 = makeSection(page, '常见疑问');
        const faq = el('ul', undefined, s2.box);
        for (const q of [
            '游戏原生槽位安全吗？安全。本工具所有导入、恢复、保存与撤回均不覆盖游戏原生槽位，导入的存档统一放在独立的「已载入存档」库中。',
            '标题页与禁存页可打包已有槽位和备份库，自动跳过当前局。',
            '预览未解析的字段由游戏加载时处理，请确认存档来源可信。',
            '把鼠标停在任意页签或按钮上 0.5 秒，会弹出该按钮的作用与风险说明。'
        ]) el('li', q, faq);

    }

    async function refreshFirstExportStatus() {
        const box = doc.getElementById('ab2-other-first-export-status');
        if (!box || disposed || typeof api?.readFirstExportRecord !== 'function') return;
        try {
            const r = await api.readFirstExportRecord();
            if (disposed) return;
            if (!r?.ok) { box.textContent = '读取首次提示状态失败：' + (r?.code || '未知原因'); return; }
            if (r.value?.state === 'unrecorded' || !r.value?.record) {
                box.textContent = '当前状态：尚未决定（首次加载时会弹出备份询问窗口）。';
            } else {
                const ans = r.value.record.firstExport?.answer;
                const map = { accepted: '已同意先进行全量备份', declined: '已选择暂不备份', dismissed: '已关闭首次提示' };
                box.textContent = '当前状态：' + (map[ans] || String(ans || '已记录')) +
                    (r.value.record.firstExport?.answeredAt ? '（记录时间：' + r.value.record.firstExport.answeredAt + '）' : '');
            }
        } catch (error) {
            if (!disposed) box.textContent = '读取首次提示状态失败：' + String(error?.message || error);
        }
    }

    function buildShell() {
        ensureLauncher();
        const existing = doc.getElementById(SHELL_ID);
        if (existing) existing.remove();

        shell = el('div', undefined, doc.body, 'customOverlayContainer');
        shell.id = SHELL_ID;
        shell.hidden = true;
        shell.setAttribute('role', 'dialog');
        shell.setAttribute('aria-modal', 'false');
        shell.setAttribute('aria-label', brandTitle + ' ' + launcher);

        const style = el('style', CSS.replaceAll('#ab2-shell ', ':is(#ab2-shell,#ab2-native-overlay-host) ') + `
            #ab2-shell-launch[hidden]{display:none!important}
            #overlayButtons #ab2-shell-launch{grid-column:1/-1;margin:0!important;width:100%!important}
            .ab2-order{display:flex;align-items:center;gap:4px;min-height:36px}
            .ab2-order>:first-child{flex:1}
            #customOverlayContent.ab2-embedded>:not(#ab2-native-overlay-host),
            #customOverlay:has(.ab2-embedded) .dgs-titlebar{display:none!important}
            #customOverlay[data-overlay="saves"] #overlayTabs:has([data-ab2-page]){display:flex!important;flex-wrap:wrap;flex:1 1 100%;width:100%!important;min-width:0;box-sizing:border-box;padding-right:36px!important}
            #ab2-native-overlay-host{padding:8px;overflow:auto;color:var(--000,#fff)}
        `, shell);
        style.id = 'ab2-shell-style';

        const overlay = el('div', undefined, shell, 'customOverlay ab2-overlay');
        overlay.setAttribute('data-overlay', 'ab2');
        const titleBar = el('div', undefined, overlay, 'ab2-overlay-title');
        const tabs = el('div', undefined, titleBar, 'tab');
        tabs.id = 'ab2-overlay-tabs';
        tabs.setAttribute('role', 'tablist');

        const right = el('div', undefined, titleBar, 'ab2-title-right');
        badge = el('span', '自动刷新待命', right);
        badge.id = 'ab2-refresh-badge';
        badge.setAttribute('role', 'status');
        const closeBtn = el('button', '', titleBar, 'customOverlayClose');
        closeBtn.type = 'button';
        closeBtn.id = 'ab2-shell-close';
        closeBtn.setAttribute('aria-label', '关闭窗口');
        on(closeBtn, 'click', closeShell);

        const content = el('div', undefined, overlay, 'ab2-overlay-content');
        for (const tab of TABS) {
            const btn = el('button', tab.label, tabs, 'ab2-tab');
            btn.type = 'button';
            btn.id = 'ab2-tab-' + tab.key;
            btn.setAttribute('role', 'tab');
            btn.setAttribute('aria-selected', 'false');
            btn.setAttribute('data-tab', tab.key);
            on(btn, 'click', () => selectTab(tab.key));
            on(btn, 'mouseenter', () => showTipFor(btn, tab.label, tab.hint));
            on(btn, 'mouseleave', hideTip);

            const page = el('div', undefined, content, 'ab2-page');
            page.setAttribute('data-page', tab.key);
            pages.set(tab.key,page);
            if (doc.createComment) {
                const anchor = doc.createComment('ab2-' + tab.key);
                content.insertBefore(anchor,page);
                anchors.set(tab.key,anchor);
            }
            if (tab.key === 'backup') buildBackupPage(page);
            else if (tab.key === 'restore') buildRestorePage(page);
            else if (tab.key === 'rewind') buildRewindPage(page);
            else if (tab.key === 'library') buildLibraryPage(page);
            else if (tab.key === 'other') buildOtherPage(page);
            else if (tab.key === 'help') buildHelpPage(page);
        }

        const oldTip = doc.getElementById('ab2-tip');
        if (oldTip) oldTip.remove();
        tip = el('div', undefined, doc.body);
        tip.id = 'ab2-tip';
        tip.hidden = true;
        el('div', '', tip, 'ab2-tip-t');
        el('div', '', tip, 'ab2-tip-b');

        on(shell, 'keydown', event => {
            if (event.key === 'Escape') { event.preventDefault(); closeShell(); }
        });
        on(shell, 'click', event => { if (event.target === shell) closeShell(); });
        installTipDelegation();
    }

    function moveNode(node, target) {
        if (!node || !target || node.parentNode === target) return;
        target.appendChild(node);
    }

    function hideToggle(id) {
        const node = doc.getElementById(id);
        if (node) node.classList?.add('ab2-hide-toggle');
    }

    function syncBackupBar() {
        const main = doc.getElementById('ab2-backup-main');
        const summary = doc.getElementById('ab2-backup-summary');
        const cancel = doc.getElementById('ab2-backup-cancel');
        const partial = doc.getElementById('ab2-backup-partial');
        if (slots.backupBar) {
            moveNode(main, slots.backupBar);
            moveNode(cancel, slots.backupBar);
            moveNode(partial, slots.backupBar);
            moveNode(summary, slots.backupBar);
        }
        if (main && main.textContent === '备份') main.textContent = '导出全量备份';
    }

    function gridify() {
        const list = doc.getElementById('ab2-backup-list');
        if (!list) return;
        list.classList?.add('settingsGrid');
        for (const child of Array.from(list.children || [])) {
            if (child.tagName === 'DETAILS' || (child.tagName === 'DIV' && child.dataset?.group)) {
                child.classList?.add('settingsToggleItem');
            }
        }
    }

    function relocate() {
        if (!shell || disposed) return;
        ensureLauncher();
        const prevFocus = doc.activeElement;

        // Initialize sub-panels once without stealing focus so real budget inputs exist.
        hooks?.openCloneFullExport?.();
        hooks?.openCloneImport?.();
        hooks?.ensureLoadedParams?.();
        hooks?.expandBackupPanel?.();
        for (const id of ['ab2-native-restore-open', 'ab2-clone-open']) {
            const btn = doc.getElementById(id);
            if (btn && btn.getAttribute?.('aria-expanded') !== 'true') {
                try { btn.click(); } catch (_) {}
            }
        }
        if (prevFocus && prevFocus !== doc.activeElement && typeof prevFocus.focus === 'function') {
            try { prevFocus.focus(); } catch (_) {}
        }

        // Move business panels into BBBA tab structure.
        moveNode(doc.getElementById('ab2-full-export-root'), slots.fullExport);
        moveNode(doc.getElementById('ab2-backup-ui'), slots.backupUI);
        moveNode(doc.getElementById('ab2-import-root'), slots.cloneImport);
        moveNode(doc.getElementById('ab2-native-restore-root'), slots.nativeRestore);
        moveNode(doc.getElementById('ab2-clone-root'), slots.cloneContinuation);

        const loadedPanel = doc.getElementById('ab2-loaded-panel');
        if (loadedPanel) {
            loadedPanel.setAttribute('data-inpage', '1');
            loadedPanel.hidden = false;
            moveNode(loadedPanel, slots.loadedPanel);
        }

        const rewindUI = doc.getElementById('ab2-rewind-ui');
        if (rewindUI) {
            moveNode(rewindUI, slots.rewindUI);
            if (slots.rewindAbsent) slots.rewindAbsent.hidden = true;
            const preheatParams = doc.getElementById('ab2-preheat-params');
            if (preheatParams) {
                moveNode(preheatParams, slots.budgetPreheat);
                if (slots.budgetPreheatEmpty) slots.budgetPreheatEmpty.hidden = true;
            }
            const heatBox = doc.getElementById('ab2-rewind-heat');
            if (heatBox && !heatBox.getAttribute?.('data-ab2-hint-added')) {
                heatBox.setAttribute('data-ab2-hint-added', '1');
                makeBudgetHint(heatBox, '下方锚点和高级性能参数与「其他」页同步。', 'ab2-other-budget-preheat');
            }
        } else {
            if (slots.rewindAbsent) slots.rewindAbsent.hidden = false;
            if (slots.budgetPreheatEmpty) slots.budgetPreheatEmpty.hidden = false;
        }

        // Option 2 = B: relocate REAL budget DOM containers into 「其他」 tab.
        moveNode(doc.getElementById('ab2-backup-log-budget'), slots.budgetLog);
        moveNode(doc.getElementById('ab2-full-export-budget-host'), slots.budgetFullExport);
        moveNode(doc.getElementById('ab2-import-budget-host'), slots.budgetImport);
        const loadedBudget = doc.getElementById('ab2-loaded-budget-host');
        if (loadedBudget) {
            const sum = loadedBudget.querySelector?.('summary');
            if (sum && sum.textContent === '本次全量导出处理预算') sum.textContent = '已载入存档处理预算';
        }
        moveNode(loadedBudget, slots.budgetLoaded);
        moveNode(doc.getElementById('ab2-clone-exec-budget-host'), slots.budgetContinuation);
        moveNode(doc.getElementById('ab2-clone-admission-budget-host'), slots.budgetContinuation);

        // Hide redundant per-panel open/close toggles & legacy sidebar entries.
        for (const id of [
            'ab2-loaded-menu-item', 'ab2-loaded-close', 'ab2-settings', 'ab2-backup-advanced',
            'ab2-full-export-open', 'ab2-full-export-close',
            'ab2-import-open', 'ab2-import-close',
            'ab2-native-restore-open', 'ab2-native-restore-close',
            'ab2-clone-open', 'ab2-clone-close',
            'ab2-rewind-open', 'ab2-rewind-close'
        ]) hideToggle(id);

        syncBackupBar();
        gridify();
    }

    function selectLibrarySubtab(sub) {
        activeLibSub = sub === 'implicit' ? 'implicit' : 'loaded';
        const t1 = doc.getElementById('ab2-lib-tab-loaded');
        const t2 = doc.getElementById('ab2-lib-tab-implicit');
        const p1 = doc.getElementById('ab2-lib-page-loaded');
        const p2 = doc.getElementById('ab2-lib-page-implicit');
        if (t1) { t1.classList?.toggle('active', activeLibSub === 'loaded'); t1.setAttribute('aria-selected', String(activeLibSub === 'loaded')); }
        if (t2) { t2.classList?.toggle('active', activeLibSub === 'implicit'); t2.setAttribute('aria-selected', String(activeLibSub === 'implicit')); }
        if (p1) p1.hidden = activeLibSub !== 'loaded';
        if (p2) p2.hidden = activeLibSub !== 'implicit';
        if (!shell || (shell.hidden && !nativeKey)) return;
        if (activeLibSub === 'loaded') hooks?.activateLoadedSlots?.();
        else hooks?.openLibraryInline?.(slots.implicitHost);
        applyCopy();
    }

    function selectTab(key) {
        if (!shell || disposed) return;
        activeTab = TABS.some(t => t.key === key) ? key : 'backup';
        for (const btn of Array.from(shell.querySelectorAll?.('.ab2-tab') || [])) {
            const onTab = btn.getAttribute('data-tab') === activeTab;
            btn.classList?.toggle('tab-selected', onTab);
            btn.setAttribute('aria-selected', String(onTab));
        }
        for (const page of pages.values()) {
            page.setAttribute('data-active', String(page.getAttribute('data-page') === activeTab));
        }
        hideTip();
        if (!shell.hidden || nativeKey) {
            if (activeTab === 'rewind') api.timeline?.refresh?.();
            if (activeTab === 'backup') runQuietRefresh();
            else if (activeTab === 'library') selectLibrarySubtab(activeLibSub);
            else if (activeTab === 'other') void refreshFirstExportStatus();
            else if (activeTab === 'rewind') {
                const rp = doc.getElementById('ab2-rewind-panel');
                const ro = doc.getElementById('ab2-rewind-open');
                if (rp?.hidden && ro) { try { ro.click(); } catch (_) {} }
            }
            applyCopy();
        }
    }

    function replaceTextNode(node) {
        const text = node?.nodeValue;
        if (!text || text.length < 2) return;
        const parent = node.parentElement || node.parentNode;
        if (parent && /^(SCRIPT|STYLE|TEXTAREA|INPUT)$/.test(parent.tagName || '')) return;
        let out = text;
        for (let i = 0; i < COPY.length; i++) {
            if (out.indexOf(COPY[i][0]) >= 0) out = out.split(COPY[i][0]).join(COPY[i][1]);
        }
        if (out !== text) node.nodeValue = out;
    }

    function applyCopy() {
        if (!shell || (shell.hidden && !nativeKey) || disposed) return;
        syncBackupBar();
        if (typeof doc.createTreeWalker === 'function') {
            const walker = doc.createTreeWalker(nativeKey ? nativeHost : shell, 4, null);
            let n;
            while ((n = walker.nextNode())) replaceTextNode(n);
        } else {
            const walk = node => {
                if (!node) return;
                if (node.nodeType === 3) { replaceTextNode(node); return; }
                for (const child of Array.from(node.childNodes || node.children || [])) walk(child);
            };
            walk(nativeKey ? nativeHost : shell);
        }
    }

    function runQuietRefresh() {
        if (!shell || (shell.hidden && !nativeKey) || disposed || doc.hidden) return;
        if (activeTab !== 'backup' || hooks?.isBusy?.()) return;
        if (badge) badge.textContent = '静默刷新中…';
        Promise.resolve(hooks?.refreshQuiet?.()).then(() => {
            if (badge && !disposed) badge.textContent = '需要时可手动刷新来源';
        }, () => {
            if (badge && !disposed) {
                badge.textContent = '刷新失败，请手动重试';
                hooks.say?.(badge.textContent);
            }
        });
    }

    function tipInfoFor(node) {
        let elNode = node;
        while (elNode && elNode !== shell) {
            if (elNode.id && TIPS[elNode.id]) return { el: elNode, info: TIPS[elNode.id] };
            const tag = (elNode.tagName || '').toUpperCase();
            if (tag === 'BUTTON' || tag === 'SUMMARY' || tag === 'LABEL') {
                const text = (elNode.textContent || '').trim().slice(0, 32);
                for (const key of Object.keys(TIPS)) {
                    if (key !== 'ab2-shell-launch' && TIPS[key][0] === text) return { el: elNode, info: TIPS[key] };
                }
                break;
            }
            elNode = elNode.parentElement || elNode.parentNode;
        }
        return null;
    }

    function showTipFor(target, title, body) {
        if (!tip || disposed) return;
        if (tipTimer) { clearTimer(tipTimer); tipTimer = null; }
        tipOwner = target;
        tipTimer = setTimer(() => {
            tipTimer = null;
            if (disposed || !tip || tipOwner !== target) return;
            const tEl = tip.querySelector?.('.ab2-tip-t');
            const bEl = tip.querySelector?.('.ab2-tip-b');
            if (tEl) tEl.textContent = title || '';
            if (bEl) bEl.textContent = body || '';
            tip.hidden = false;
            const rect = target?.getBoundingClientRect ? target.getBoundingClientRect() : { left: 40, top: 80, bottom: 104 };
            const vw = win?.innerWidth || 1024, vh = win?.innerHeight || 768;
            const w = tip.offsetWidth || 300, h = tip.offsetHeight || 72;
            let left = rect.left, top = rect.bottom + 8;
            if (left + w > vw - 8) left = Math.max(8, vw - w - 8);
            if (top + h > vh - 8) top = Math.max(8, rect.top - h - 8);
            if (tip.style) { tip.style.left = Math.round(left) + 'px'; tip.style.top = Math.round(top) + 'px'; }
        }, 500);
    }

    function hideTip() {
        if (tipTimer) { clearTimer(tipTimer); tipTimer = null; }
        tipOwner = null;
        if (tip) tip.hidden = true;
    }

    function installTipDelegation(root = shell) {
        on(root, 'mouseover', event => {
            const found = tipInfoFor(event.target);
            if (!found || found.el === tipOwner) return;
            showTipFor(found.el, found.info[0], found.info[1]);
        });
        on(root, 'mouseout', event => {
            if (tipOwner && (event.target === tipOwner || tipOwner.contains?.(event.target))) {
                if (!event.relatedTarget || !tipOwner.contains?.(event.relatedTarget)) hideTip();
            }
        });
        on(root, 'mousedown', hideTip);
        on(root, 'focusin', event => {
            const found = tipInfoFor(event.target);
            if (found) showTipFor(found.el, found.info[0], found.info[1]);
        });
        on(root, 'focusout', hideTip);
    }

    let watchedBar,resizeBar,observeBar;
    function stopWatchingBar(){
        resizeBar?.disconnect();observeBar?.disconnect();
        watchedBar?.removeEventListener?.('transitionend',syncShellOffset);
    }
    cleanup.push(stopWatchingBar);
    function syncShellOffset(){
        if(!shell||disposed)return;
        const bar=doc.getElementById('ui-bar');
        if(watchedBar!==bar){
            stopWatchingBar();watchedBar=bar;
            if(bar){
                if(win.ResizeObserver)(resizeBar=new win.ResizeObserver(syncShellOffset)).observe(bar);
                if(win.MutationObserver)(observeBar=new win.MutationObserver(syncShellOffset)).observe(bar,{attributes:true,attributeFilter:['class','style','hidden']});
                bar.addEventListener?.('transitionend',syncShellOffset);
            }
        }
        const css=bar&&win.getComputedStyle?.(bar);
        const hidden=!bar||bar.hidden||bar.classList?.contains('stowed')||win.innerWidth<=780||css?.display==='none'||css?.visibility==='hidden';
        const right=hidden?0:bar.getBoundingClientRect?.().right;
        shell.classList?.toggle('ab2-bar-stowed',!right);
        if(shell.style){
            const target=right>0?Math.ceil(right):0;
            shell.style.left=target+'px';
            // A theme can zoom the entire containing block. Measure CSS px in viewport coordinates.
            if(target&&!shell.hidden&&shell.getBoundingClientRect){
                const actual=shell.getBoundingClientRect().left;
                if(actual>0&&Math.abs(actual-target)>.01){
                    shell.style.left='0px';
                    const zero=shell.getBoundingClientRect().left;
                    if(actual>zero)shell.style.left=(target-zero)*target/(actual-zero)+'px';
                }
            }
        }
    }

    function openShell(key) {
        if (!shell || disposed) return;
        releasePage();
        try { if (typeof win?.closeOverlay === 'function') win.closeOverlay(); } catch (_) {}
        relocate();
        shell.hidden = false;
        syncShellOffset();
        launchBtn?.setAttribute('aria-expanded', 'true');
        selectTab(key || resolvePage(layout.home));
        const activeBtn = shell.querySelector?.('.ab2-tab.tab-selected');
        activeBtn?.focus?.();
    }

    function closeShell() {
        if (!shell || disposed) return;
        hideTip();
        shell.hidden = true;
        launchBtn?.setAttribute('aria-expanded', 'false');
        hooks?.deactivateLoadedSlots?.();
        hooks?.closeLibraryInline?.();
    }

        if (win.MutationObserver) {
        const observer = new win.MutationObserver(changes => {
            let menu = false, overlay = false;
            for (const change of changes) {
                const node = change.target;
                menu ||= node === doc.body || !!node.closest?.('#ui-bar');
                overlay ||= node === doc.body || !!node.closest?.('#customOverlayContainer,#customOverlay');
                if (menu && overlay) break;
            }
            if (menu) ensureLauncher();
            if (overlay) syncNative();
        });
        observer.observe(doc.body, {childList:true,subtree:true,attributes:true,attributeFilter:['class','data-overlay']});
        cleanup.push(() => observer.disconnect());
        const originalTab = e => {
            const trigger = e.target.closest?.('#overlayButtons button, #customOverlayTitle .customOverlayClose');
            if (trigger && (/^(存档|Saves)$/.test(trigger.textContent.trim()) || (currentTabs && trigger.classList.contains('customOverlayClose')))) {
                emitAudit('user', 'click', { target: 'saves', message: trigger.closest('#overlayButtons') ? '点击原生存档入口' : '点击关闭存档窗口' });
            }
            const button = e.target.closest?.('#overlayTabs button');
            if (button && currentTabs?.contains(button) && !button.dataset.ab2Page) {
                const start = nowMs();
                // Do not restore prior tab-selected onto an unrelated tab when switching to vanilla or another mod's tab.
                releasePage(false);
                record('original', '切换游戏页签 · ' + button.textContent, 'original', start);
            }
        };
        doc.addEventListener('click', originalTab, true);
        cleanup.push(() => doc.removeEventListener('click', originalTab, true));
    }

    buildShell();
    relocate();
    selectTab(resolvePage(layout.home));
    selectLibrarySubtab('loaded');
    on(win, 'resize', () => { if (!disposed && !shell.hidden) syncShellOffset(); });
    on(doc.body, 'click', event => {
        if (!shell || (shell.hidden && !nativeKey) || disposed) return;
        const bar = doc.getElementById('ui-bar');
        if (!bar?.contains?.(event.target)) return;
        if (event.target?.id === 'ab2-shell-launch') return;
        if (event.target?.id === 'ui-bar-toggle') { setTimer(syncShellOffset, 60); return; }
        if (event.target?.closest?.('#ui-bar-body button, #ui-bar-body a')) closeShell();
    });
    if (host.jQuery) {
        const target = host.jQuery(doc), ev = ':storyready.ab2Shell';
        target.on(ev, relocate);
        const redraw = ':passagedisplay.ab2Shell :passageend.ab2Shell';
        target.on(redraw, ensureLauncher);
        target.on(':oncloseoverlay.ab2Shell', releasePage);
        cleanup.push(() => target.off(redraw, ensureLauncher).off(':oncloseoverlay.ab2Shell', releasePage));
        const passage = ':passageend.ab2Shell';
        target.on(passage, runQuietRefresh);
        cleanup.push(() => target.off(passage, runQuietRefresh));
        cleanup.push(() => target.off(ev, relocate));
    }

    return {
        slots, normalizeLayout, configure, open: openShell,
        close() {
            if (nativeKey) { releasePage(); win.closeOverlay?.(); }
            closeShell();
        },
        selectTab,
        selectLibrarySubtab,
        relocate,
        applyCopy,
        afterBackupRender() {
            syncBackupBar();
            gridify();
            if (shell && (!shell.hidden || nativeKey)) applyCopy();
        },
        dispose() {
            if (disposed) return;
            releasePage();
            disposed = true;
            hideTip();
            for (const fn of cleanup) try { fn(); } catch (_) {}
            shell?.remove();
            tip?.remove();
            launchBtn?.remove();
        }
    };
}
