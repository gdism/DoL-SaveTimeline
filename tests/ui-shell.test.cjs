const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

class MiniElement {
    constructor(tag, doc) {
        this.tagName = String(tag).toUpperCase();
        this.nodeType = 1;
        this.doc = doc;
        this.children = [];
        this.childNodes = this.children;
        this.parentNode = null;
        this.parentElement = null;
        this.attributes = {};
        this.dataset = {};
        this.style = {};
        this.listeners = {};
        this._classes = new Set();
        this.classList = {
            add: (...names) => names.forEach(n => n && this._classes.add(n)),
            remove: (...names) => names.forEach(n => this._classes.delete(n)),
            contains: n => this._classes.has(n),
            toggle: (n, force) => {
                const on = force === undefined ? !this._classes.has(n) : !!force;
                if (on) this._classes.add(n); else this._classes.delete(n);
                return on;
            }
        };
        this.id = '';
        this.hidden = false;
        this.disabled = false;
        this.checked = false;
        this.value = '';
        this._text = '';
    }
    get className() { return Array.from(this._classes).join(' '); }
    set className(v) { this._classes = new Set(String(v || '').split(/\s+/).filter(Boolean)); }
    get textContent() {
        if (this.children.length) return this.children.map(c => c.nodeType === 3 ? c.nodeValue : c.textContent).join('');
        return this._text;
    }
    set textContent(v) {
        this._text = String(v ?? '');
        this.children.length = 0;
        if (this._text) {
            const t = { nodeType: 3, nodeValue: this._text, parentNode: this, parentElement: this };
            this.children.push(t);
        }
    }
    appendChild(child) {
        if (child.parentNode && child.parentNode.children) {
            const i = child.parentNode.children.indexOf(child);
            if (i >= 0) child.parentNode.children.splice(i, 1);
        }
        child.parentNode = this;
        child.parentElement = this;
        this.children.push(child);
        return child;
    }
    replaceChildren(...nodes) {
        this.children.length = 0;
        for (const n of nodes) this.appendChild(n);
    }
    remove() {
        if (this.parentNode?.children) {
            const i = this.parentNode.children.indexOf(this);
            if (i >= 0) this.parentNode.children.splice(i, 1);
        }
        this.parentNode = null;
        this.parentElement = null;
    }
    setAttribute(k, v) { this.attributes[k] = String(v); }
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attributes, k) ? this.attributes[k] : null; }
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
    removeEventListener(type, fn) { this.listeners[type] = (this.listeners[type] || []).filter(f => f !== fn); }
    dispatch(type, extra = {}) {
        const event = { type, target: this, preventDefault() {}, stopPropagation() {}, ...extra };
        for (const fn of [...(this.listeners[type] || [])]) fn(event);
    }
    click() { if (!this.disabled) { this.onclick?.(); this.dispatch('click'); } }
    focus() { this.doc.activeElement = this; }
    contains(other) {
        let cur = other;
        while (cur) { if (cur === this) return true; cur = cur.parentNode; }
        return false;
    }
    matches(sel) {
        if (sel.startsWith('.')) return this._classes.has(sel.slice(1).split('[')[0]);
        if (sel.startsWith('#')) return this.id === sel.slice(1);
        return this.tagName === sel.toUpperCase();
    }
    querySelectorAll(sel) {
        const out = [];
        const walk = node => {
            for (const c of node.children || []) {
                if (c.nodeType !== 1) continue;
                let ok = false;
                if (sel === '.ab2-tab') ok = c.classList.contains('ab2-tab');
                else if (sel === '.ab2-tab.tab-selected') ok = c.classList.contains('ab2-tab') && c.classList.contains('tab-selected');
                else if (sel === '.ab2-page') ok = c.classList.contains('ab2-page');
                else if (sel.startsWith('.ab2-page[data-page="')) ok = c.classList.contains('ab2-page') && c.getAttribute('data-page') === sel.slice(21, -2);
                else if (sel === '.ab2-tip-t' || sel === '.ab2-tip-b') ok = c.classList.contains(sel.slice(1));
                else if (sel === 'details[open]') ok = c.tagName === 'DETAILS' && !!c.open;
                else if (sel === 'details') ok = c.tagName === 'DETAILS';
                else if (sel === 'input') ok = c.tagName === 'INPUT';
                else if (sel === 'input[type=checkbox]') ok = c.tagName === 'INPUT' && c.type === 'checkbox';
                if (ok) out.push(c);
                walk(c);
            }
        };
        walk(this);
        return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}

function createMockEnv(withRewind = true) {
    const doc = {
        hidden: false,
        activeElement: null,
        createElement(tag) { return new MiniElement(tag, this); },
        createTextNode(text) { return { nodeType: 3, nodeValue: String(text), parentNode: null, parentElement: null }; },
        getElementById(id) {
            const walk = node => {
                if (!node || node.nodeType !== 1) return null;
                if (node.id === id) return node;
                for (const c of node.children || []) {
                    const hit = walk(c);
                    if (hit) return hit;
                }
                return null;
            };
            return walk(this.body);
        }
    };
    doc.body = new MiniElement('body', doc);
    const sidebar = doc.createElement('div');
    sidebar.id = 'ui-bar-body';
    doc.body.appendChild(sidebar);

    // Seed realistic module nodes to verify BBBA relocation + real DOM inputs
    const makeNode = (id, parent, tag = 'div', text) => {
        const n = doc.createElement(tag); n.id = id;
        if (text !== undefined) n.textContent = text;
        parent.appendChild(n); return n;
    };
    const backupUI = makeNode('ab2-backup-ui', sidebar, 'section');
    const backupMain = makeNode('ab2-backup-main', backupUI, 'button', '备份');
    makeNode('ab2-backup-summary', backupUI, 'p', '已选 0 项');
    makeNode('ab2-backup-cancel', backupUI, 'button', '取消准备');
    makeNode('ab2-backup-partial', backupUI, 'button', '导出当前可取得内容（缺件包）');
    const logBudget = makeNode('ab2-backup-log-budget', backupUI, 'details');
    const logInput = makeNode('ab2-backup-log-max-entries', logBudget, 'input'); logInput.value = '20000';
    const fullExportRoot = makeNode('ab2-full-export-root', backupUI, 'section');
    const fullExportBudget = makeNode('ab2-full-export-budget-host', fullExportRoot, 'div');
    const fullExportInput = makeNode('ab2-fe-input', fullExportBudget, 'input'); fullExportInput.value = '128';
    const importRoot = makeNode('ab2-import-root', backupUI, 'section');
    const importBudget = makeNode('ab2-import-budget-host', importRoot, 'div');
    makeNode('ab2-import-sample', importRoot, 'p', '含隐式备份、缺件包、manifest 与 CODEC_UNSUPPORTED_TYPE');
    makeNode('ab2-native-restore-root', backupUI, 'section');
    const cloneRoot = makeNode('ab2-clone-root', backupUI, 'section');
    makeNode('ab2-clone-exec-budget-host', cloneRoot, 'details');
    makeNode('ab2-clone-admission-budget-host', cloneRoot, 'details');
    const loadedMenu = makeNode('ab2-loaded-menu-item', sidebar, 'li');
    makeNode('ab2-loaded-open', loadedMenu, 'button', '已载入存档');
    const loadedPanel = makeNode('ab2-loaded-panel', doc.body, 'section');
    makeNode('ab2-loaded-budget-host', loadedPanel, 'div');

    if (withRewind) {
        const rewindUI = makeNode('ab2-rewind-ui', sidebar, 'section');
        const heat = makeNode('ab2-rewind-heat', rewindUI, 'details');
        const preheatParams = makeNode('ab2-preheat-params', heat, 'div');
        const pInput = makeNode('ab2-preheat-maxMs', preheatParams, 'input'); pInput.value = '5000';
    }

    const timers = new Map(), intervals = new Map();
    let nextId = 1, downloads = [];
    const BlobCtor = function (parts) { this.parts = parts; };
    const host = {
        document: doc,
        Blob: BlobCtor,
        URL: {
            createObjectURL(blob) { downloads.push(blob); return 'blob:owned-log'; },
            revokeObjectURL() {}
        },
        setTimeout(fn, ms) { const id = nextId++; timers.set(id, { fn, ms }); return id; },
        clearTimeout(id) { timers.delete(id); },
        setInterval(fn, ms) { const id = nextId++; intervals.set(id, { fn, ms }); return id; },
        clearInterval(id) { intervals.delete(id); }
    };
    const api = {
        timeline: withRewind ? {} : null,
        readFirstExportRecord: async () => ({ ok: true, value: { state: 'unrecorded', record: null } }),
        prepareRuntimeLogJSONL: async () => ({ ok: true, value: { text: '{"event":"ok"}\n', entries: 1, byteCount: 15 } })
    };
    const calls = { quiet: 0, loadedActive: 0, libInline: 0, libClosed: 0, busy: false };
    const hooks = {
        refreshQuiet: () => { calls.quiet++; },
        isBusy: () => calls.busy,
        activateLoadedSlots: () => { calls.loadedActive++; },
        deactivateLoadedSlots: () => {},
        openLibraryInline: container => { calls.libInline++; makeNode('ab2-library-dialog', container, 'div').setAttribute('data-inline', 'true'); },
        closeLibraryInline: () => { calls.libClosed++; }
    };

    const ctx = vm.createContext({ host, api, hooks });
    vm.runInContext(fs.readFileSync('src/shared/tutorial.js','utf8')+fs.readFileSync(path.join(__dirname, '../src/backup/ui-shell.js'), 'utf8'), ctx);
    const shell = vm.runInContext('installAutoBackupShell(host, api, hooks)', ctx);
    return { host, doc, sidebar, shell, calls, timers, intervals, downloads, logInput, fullExportInput, backupMain };
}

test('BBBA layout: single sidebar entry, backup tab order, centralized real budgets, inline library sub-tabs', async () => {
    const env = createMockEnv(true);
    const { doc, sidebar, shell, calls, logInput, fullExportInput } = env;

    // Option 1 = B: single visible sidebar launcher; loaded shortcut hidden
    const launch = doc.getElementById('ab2-shell-launch');
    assert.ok(launch);
    assert.equal(launch.parentNode, sidebar);
    assert.equal(launch.textContent, '时间链');
    assert.equal(doc.getElementById('ab2-loaded-menu-item').classList.contains('ab2-hide-toggle'), true);

    // Option 3 = B: backup tab puts full-export ABOVE backup-ui, main CTA in .ab2-bar
    const backupPage = doc.getElementById('ab2-shell').querySelector('.ab2-page[data-page="backup"]');
    const grids = backupPage.children;
    assert.equal(grids[0].contains(doc.getElementById('ab2-full-export-root')), true);
    assert.equal(grids[1].contains(doc.getElementById('ab2-backup-ui')), true);
    assert.equal(doc.getElementById('ab2-backup-bar').contains(doc.getElementById('ab2-backup-main')), true);
    assert.equal(doc.getElementById('ab2-backup-main').textContent, '导出全量备份');

    // Option 2 = B: ALL real budget DOM nodes relocated into 「其他」 tab (same object reference)
    const otherPage = doc.getElementById('ab2-shell').querySelector('.ab2-page[data-page="other"]');
    for (const id of [
        'ab2-backup-log-budget', 'ab2-full-export-budget-host', 'ab2-import-budget-host',
        'ab2-loaded-budget-host', 'ab2-clone-exec-budget-host', 'ab2-clone-admission-budget-host', 'ab2-preheat-params'
    ]) {
        assert.equal(otherPage.contains(doc.getElementById(id)), true, id + ' should be in other tab');
    }
    doc.getElementById('ab2-backup-log-max-entries').value = '1234';
    assert.equal(logInput.value, '1234');
    doc.getElementById('ab2-fe-input').value = '64';
    assert.equal(fullExportInput.value, '64');

    // Option 4 = A: library sub-tabs switch inline without modal dialog
    shell.open('library');
    assert.equal(calls.loadedActive, 1);
    assert.equal(doc.getElementById('ab2-loaded-panel').getAttribute('data-inpage'), '1');
    shell.selectLibrarySubtab('implicit');
    assert.equal(calls.libInline, 1);
    assert.equal(doc.getElementById('ab2-library-dialog').getAttribute('data-inline'), 'true');
    assert.equal(doc.getElementById('ab2-library-inline-host').contains(doc.getElementById('ab2-library-dialog')), true);

    shell.dispose();
    assert.equal(doc.getElementById('ab2-shell'), null);
    assert.equal(doc.getElementById('ab2-shell-launch'), null);
});

test('plain copy avoids 全量->完整 corruption, 0.5s hover tip, event-driven quiet refresh, and log export work', async () => {
    const env = createMockEnv(false);
    const { doc, shell, calls, timers, intervals, downloads } = env;

    // Backup-only shows clear rewind absent notice
    assert.equal(doc.getElementById('ab2-rewind-absent-note').hidden, false);

    shell.open('backup');
    assert.equal(doc.getElementById('ab2-tab-backup').textContent, '全量备份');
    const sample = doc.getElementById('ab2-import-sample').textContent;
    assert.ok(!sample.includes('隐式备份') && !sample.includes('缺件包') && !sample.includes('manifest') && !sample.includes('CODEC_UNSUPPORTED_TYPE'));
    assert.ok(sample.includes('自动备份') && sample.includes('不完整备份包') && sample.includes('清单') && sample.includes('并非存档损坏'));

    // Opening and selecting the tab refresh on demand. No polling of game or DOM.
    assert.equal(intervals.size, 0);
    assert.equal(calls.quiet, 1);
    calls.busy = true;
    shell.selectTab('backup');
    assert.equal(calls.quiet, 1);

    // 0.5s hover tip appears after 500ms and hides on mousedown
    const tip = doc.getElementById('ab2-tip');
    assert.equal(tip.hidden, true);
    doc.getElementById('ab2-shell').dispatch('mouseover', { target: doc.getElementById('ab2-backup-main') });
    assert.equal(tip.hidden, true);
    const tipJob = [...timers.values()].find(t => t.ms === 500);
    assert.ok(tipJob);
    tipJob.fn();
    assert.equal(tip.hidden, false);
    doc.getElementById('ab2-shell').dispatch('mousedown', { target: doc.getElementById('ab2-backup-main') });
    assert.equal(tip.hidden, true);

    // The shell alone must never start an asynchronous download.
    assert.ok(doc.getElementById('ab2-export-log'));
    assert.equal(downloads.length, 0);
    shell.dispose();
    assert.equal(intervals.size, 0);
});

test('rewind-only build profile excludes ui-shell.js', () => {
    const version=require('../package.json').version;
    const report=JSON.parse(fs.readFileSync(path.join(__dirname,'../build',process.env.AB_BUILD||version,'build-report.json'),'utf8'));
    for(const r of report)assert.equal(r.sources.includes('src/backup/ui-shell.js'), r.profile!=='rewind-only');
});
test('layout defaults, independent orders and safe fallback for removed library routes', () => {
    const {shell} = createMockEnv(true);
    const defaults = shell.normalizeLayout();
    assert.equal(defaults.main.join(), 'rewind,library,backup,restore,settings,other,help');
    assert.equal(defaults.native.join(), 'settings');
    assert.equal(defaults.home, 'rewind');
    assert.equal(defaults.first, 'original');
    assert.equal(defaults.sidebar, true);
    const custom = shell.normalizeLayout({main:['settings','settings','unknown'],native:['library','settings','library'],first:'library-implicit',home:'library',sidebar:false});
    assert.equal(custom.main[0], 'settings');
    assert.equal(custom.main.length, 7);
    assert.equal(custom.native.join(), 'library,settings');
    assert.equal(custom.first, 'library-implicit');
    assert.equal(custom.sidebar, false);
    assert.equal(shell.normalizeLayout({...custom,native:[]}).first,'original');
    assert.equal(shell.normalizeLayout({...custom,native:[]}).home,'library');
});

test('narrow shell uses full width even with open sidebar',()=>{
    assert.match(fs.readFileSync('src/backup/ui-shell.js','utf8'),/@media [(]max-width:780px[)]\{#ab2-shell.customOverlayContainer\{left:0!important/);
});

test('only migrate exact unmarked trailing rewind order',()=>{
    const {shell}=createMockEnv(true);
    const main='library,backup,restore,settings,other,help,rewind'.split(',');
    const layout={main,home:'settings',sidebar:false,native:['other']};
    const next=shell.normalizeLayout(layout);
    assert.equal(next.main[0],'rewind');assert.equal(next.home,'settings');
    assert.equal(next.sidebar,false);assert.equal(next.native.join(),'other');
    assert.equal(shell.normalizeLayout({...layout,mainEdited:true}).main.join(),main.join());
    [main[1],main[2]]=[main[2],main[1]];
    assert.equal(shell.normalizeLayout(layout).main.join(),main.join());
});

test('sidebar launcher toggles the open shell without changing programmatic open',()=>{
    const {doc,shell}=createMockEnv(true);
    const launch=doc.getElementById('ab2-shell-launch'),panel=doc.getElementById('ab2-shell');
    assert.equal(panel.hidden,true);
    launch.click();assert.equal(panel.hidden,false);
    shell.open('backup');assert.equal(panel.hidden,false);
    launch.click();assert.equal(panel.hidden,true);
    launch.click();assert.equal(panel.hidden,false);
    launch.click();assert.equal(panel.hidden,true);
    shell.dispose();
});

test('M6 0.5.x defaults and late timeline registration',()=>{
 const {shell}=createMockEnv(true),main='backup,restore,rewind,library,settings,other,help'.split(',');
 assert.equal(shell.normalizeLayout({main}).main.join(),'rewind,library,backup,restore,settings,other,help');
 assert.equal(shell.normalizeLayout({main,mainEdited:true}).main.join(),main.join());
 const src=fs.readFileSync('src/backup/ui-shell.js','utf8'),api={};
 const tabs=Function('api',src.slice(src.indexOf('const TABS ='),src.indexOf('];',src.indexOf('const TABS ='))+2)+'return TABS')(api);
 assert.match(tabs[0].hint,/暂未启用/);api.timeline={};assert.match(tabs[0].hint,/可视时间轴/);
});

test('M3 preserve user decisions independently',()=>{
 const {shell}=createMockEnv(true),main='library,rewind,backup,restore,settings,other,help'.split(',');
 assert.equal(shell.normalizeLayout({main,home:'library'}).home,'rewind');
 assert.equal(shell.normalizeLayout({main,home:'library',homeEdited:true}).home,'library');
 assert.equal(shell.normalizeLayout({main,mainEdited:true}).main[0],'library');
});

test('M4 dynamic sidebar',()=>{
 const {doc,shell,host}=createMockEnv(true),bar=doc.createElement('div');
 bar.id='ui-bar';doc.body.appendChild(bar);bar.getBoundingClientRect=()=>({right:299.8});
 const left=()=>{shell.open('backup');return doc.getElementById('ab2-shell').style.left};
 host.innerWidth=1300;assert.equal(left(),'300px');
 bar.classList.add('stowed');assert.equal(left(),'0px');
 bar.classList.remove('stowed');host.innerWidth=780;assert.equal(left(),'0px');
});

test('M4 CSS zoom on containing block still clears actual sidebar',()=>{
 const {doc,shell,host}=createMockEnv(true),bar=doc.createElement('div'),overlay=doc.getElementById('ab2-shell');
 bar.id='ui-bar';doc.body.appendChild(bar);bar.getBoundingClientRect=()=>({right:211});
 overlay.getBoundingClientRect=()=>({left:.75*parseFloat(overlay.style.left)});
 host.innerWidth=1920;shell.open('backup');assert.equal(overlay.getBoundingClientRect().left,211);
});

test('launcher names match the installed capabilities',()=>{
 for(const enabled of [true,false]){
  const {doc,shell}=createMockEnv(enabled), button=doc.getElementById('ab2-shell-launch');
  assert.equal(button.textContent,enabled?'时间链':'备份与恢复');
  assert.ok(button.title.includes(button.textContent));
  button.click();assert.equal(doc.getElementById('ab2-shell').hidden,false);
  button.click();assert.equal(doc.getElementById('ab2-shell').hidden,true);
  shell.dispose();
 }
});

test('offline tutorial chapters and zoom controls',()=>{
 const {doc,shell}=createMockEnv();
 const book=doc.getElementById('ab2-tutorial');
 assert.equal(book.tagName,'DETAILS');
 assert.equal(book.children.filter(n=>n.tagName==='DETAILS').length,8);
 assert.match(book.parentNode.textContent,/常见疑问/);
 assert.doesNotMatch(book.parentNode.textContent,/常用按钮速查|三步上手/);
 assert.equal(doc.getElementById('ab2-tab-help').textContent,'教程与帮助');
 const page=doc.createElement('div');
 const create=doc.createElement.bind(doc);
 doc.createElement=tag=>{const n=create(tag);n.showModal=()=>n.open=true;n.close=()=>n.onclose();return n};
 Function('AB_TUTORIAL',fs.readFileSync('src/shared/tutorial.js','utf8')+';return renderTutorial')({'01-library':'data:image/png;base64,AA'})(doc,page,false,true);
 const button=page.children[2].children[2].children[2];
 for(const close of [d=>d.children[0].children[0].click(),d=>d.onclick({target:d}),d=>d.onkeydown({key:'Escape',stopPropagation(){},preventDefault(){}})]){
  button.click();const d=page.children.at(-1);assert.ok(d.open);close(d);assert.equal(d.parentNode,null);
 }
 shell.dispose();
});
