const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const common = ['src/shared/installation.js', 'src/shared/result.js', 'src/adapters/game/target.js', 'src/shared/data.js', 'src/adapters/game/known-methods.js','src/rewind/moment-codec.js','src/shared/session-snapshot.js','src/shared/operation-coordinator.js','src/shared/bytes.js','src/shared/history-parameters.js','src/shared/historical-settings.js','src/shared/timeline-read-budgets.js','src/rewind/moment-delta.js','src/rewind/replay-context.js','src/rewind/timeline-schema.js','src/rewind/timeline-repository.js','src/rewind/frozen-timeline.js','src/rewind/timeline-compression.js','src/rewind/normal-chain-binding.js','src/rewind/timeline-attachment.js','src/shared/portable-timeline.js','src/shared/live-timeline.js','src/shared/runtime-configuration.js','src/shared/runtime-configuration-application.js','src/shared/runtime-automatic-application.js','src/shared/runtime-configuration-activation.js','src/shared/runtime-configuration-startup.js','src/shared/persistent-runtime-configuration.js','src/shared/runtime-configuration-storage.js','src/rewind/runtime-log-store.js','src/rewind/runtime-diagnostics.js','src/shared/zip-store.js','src/shared/recovery-store.js','src/shared/recovery-repository.js','src/shared/recovery-service.js', 'src/shared/bounded-lz.js', 'src/shared/host.js','src/shared/historical-backup-bridge.js','src/shared/rewind-export-bridge.js','src/shared/runtime-configuration-bridge.js','src/shared/live-timeline-bridge.js', 'src/adapters/game/native-save.js', 'src/adapters/game/capabilities.js', 'src/adapters/game/slots.js'];
function start(names, profile, withEngine = true) {
    const effects = [];
    const forbid = (name) => () => { effects.push(name); throw new Error(name); };
    const context = vm.createContext({
        console: { error: (...args) => effects.push(['error', ...args]) },
        indexedDB: { open: forbid('database') },
        localStorage: { setItem: forbid('storage') },
        fetch: forbid('network'), setInterval: forbid('timer'), setTimeout: forbid('timer'),
    });
    vm.runInContext('window = globalThis', context);
    if (withEngine) vm.runInContext(
        'State = { history: [{ title:"Start", variables:{} }], marshalForSave(){}, deltaEncode(){}, deltaDecode(){} };' +
        'Config = { saves: {id:"dol"} }; Story = {domId:"dol"};' +
        'StartConfig = {version:"0.5.12.13"}; LZString = {compressToBase64(){}};' +
        'Save = {slots:{get(){}}};', context
    );
    const files = common.concat(names.includes('backup') ? ['src/adapters/game/native-validation.js','src/adapters/loader/mods.js','src/adapters/game/slots.js','src/backup/idb-store.js','src/backup/repository.js','src/backup/record-content.js','src/backup/continuity.js','src/backup/first-export-store.js','src/backup/first-export-state.js','src/backup/log-content.js', 'src/backup/archive-inspection.js','src/backup/archive.js','src/backup/operation-audit.js','src/backup/services.js','src/backup/current.js','src/backup/manual.js','src/backup/first-export-upgrade.js','src/backup/content-catalog.js','src/backup/selection.js','src/backup/library-ui.js','src/backup/native-restore-ui.js', 'src/backup/ui.js','src/backup/all-native.js','src/backup/content-collection.js','src/backup/native-session.js', 'src/backup/archive-native-restore.js', 'src/backup/archive-stored-import.js', 'src/backup/archive-normal-import.js'] : [], names.flatMap(n => n==='rewind'?['src/rewind/timeline-operation-audit.js', 'src/rewind/entry-application.js','src/rewind/timeline-store.js','src/rewind/timeline-snapshot.js','src/rewind/attachment-store.js','src/rewind/attachment-persistence.js','src/rewind/normal-timeline-completion.js','src/rewind/timeline-archive.js','src/rewind/stored-timeline-archive.js','src/rewind/timeline-download.js','src/rewind/timeline-import.js','src/rewind/timeline-service.js','src/rewind/timeline-preheat.js','src/rewind/timeline-preheat-ui.js','src/rewind/timeline-recorder.js','src/rewind/native-history-source.js', 'src/rewind/history-service.js', 'src/rewind/history-slot-source.js', 'src/rewind/history-backup-source.js', 'src/rewind/history-batch.js', 'src/rewind/history-inventory.js', 'src/rewind/history-inventory-extraction.js','src/rewind/historical-background.js', 'src/rewind/historical-configuration.js','src/rewind/startup.js','src/rewind/restore-ui.js','src/rewind/entry.js']:['src/'+n+'/entry.js']), ['src/profiles/' + profile + '.js']);
    const code = files.map(p => fs.readFileSync(path.join(root, p), 'utf8')).join('\n');
    vm.runInContext('(function(){ "use strict"; ' + code + '\n})()', context);
    return { context, effects, code };
}
for (const [profile, names] of [
    ['backup-only', ['backup']], ['rewind-only', ['rewind']], ['combined', ['backup', 'rewind']]
]) {
    test(profile + ' starts independently without premature writes when engine is unavailable', () => {
        const { context, effects, code } = start(names, profile);
        assert.deepEqual(effects, []);
        for (const name of names) {
            const api = context[name === 'backup' ? 'AutoBackup2Backup' : 'AutoBackup2Rewind'];
            assert.equal(api.inspectGame().value.ready, true);
            assert.equal(api.inspectGame().value.compatible, true);
            if (name === 'backup') {
                const decision = vm.runInContext('AutoBackup2Backup.inspectFirstExportUpgrade({previousModVersion:"1.0",currentModVersion:"99.0"})', context);
                assert.equal(decision.ok, true, JSON.stringify(decision));
                assert.equal(decision.value.shouldReask, false);
            }
            api.dispose();
            assert.equal(api.inspectGame().code, 'MODULE_DISPOSED');
            if (name === 'backup') assert.equal(api.inspectFirstExportUpgrade().code, 'MODULE_DISPOSED');
            if (name === 'rewind') {assert.equal(api.captureMoment().code,'MODULE_DISPOSED');assert.equal(api.decodeMoment('{}').code,'MODULE_DISPOSED');}
            if (name === 'backup') {
                assert.equal(typeof api.readFirstExportRecord, 'function');
                assert.equal(typeof api.recordFirstExportOutcome, 'function');
                assert.equal(code.includes('createFirstExportStore'), true);
            }
        }
        if (profile === 'backup-only') {
            assert.equal(context.AutoBackup2Rewind, undefined);
            assert.equal(code.includes('createRewindModule'), false);
        }
        if (profile === 'rewind-only') {
            assert.equal(context.AutoBackup2Backup, undefined);
            assert.equal(code.includes('createBackupModule'), false);
            assert.equal(code.includes('AutoBackup2.BackupState'), false);
        }
        assert.deepEqual(effects, []);
    });
    test(profile + ' tolerates absent game and reports unsupported capability', () => {
        const { context, effects } = start(names, profile, false);
        const api = context[names[0] === 'backup' ? 'AutoBackup2Backup' : 'AutoBackup2Rewind'];
        assert.equal(api.inspectGame().value.compatible, false);
        assert.deepEqual(effects, []);
    });
}

for(const [profile,names] of [['rewind-only',['rewind']],['combined',['backup','rewind']]])test(profile+' default historical configuration waits for engine without touching storage or timers',()=>{const {context,effects}=start(names,profile),api=context.AutoBackup2Rewind,gate=api.inspectAutomaticHistoricalExtraction();assert.equal(gate.value.enabled,true);assert.equal(gate.value.phase,'waiting-engine');assert.equal(gate.value.missingParameters.length,0);assert.equal(gate.value.parameterSource,'confirmed-defaults');assert.equal(gate.value.parameters.budget.reuse.reconstructionBudget.maxMs,120000);assert.equal(gate.value.hasExplicitParameters,false);assert.equal(api.inspectHistoricalPacing().value.delayMs,100);assert.deepEqual(effects,[]);api.dispose();assert.equal(api.inspectAutomaticHistoricalExtraction().code,'MODULE_DISPOSED');});

function installPage(context){
    const nodes=new Map();
    const element=()=>({style:{},setAttribute(){},addEventListener(k,f){this[k]=f;},
        appendChild(v){this.last=v;if(v.id)nodes.set(v.id,v);},remove(){nodes.delete(this.id);}});
    context.document={body:element(),getElementById:id=>nodes.get(id),createElement:element};
    return nodes;
}
function installAgain(context,code){
    vm.runInContext('(function(){ "use strict"; '+code+'\n})()',context);
}
test('v1 global and loader lists warn without changing the old object or starting duplicate v2',()=>{
    const {code}=start(['backup'],'backup-only');
    for(const mode of ['global','list']){
        const context=vm.createContext({});
        vm.runInContext('window=globalThis',context);
        const nodes=installPage(context),old=Object.freeze({v:1});
        if(mode==='global')context.DolAutoBackup=old;
        else context.modUtils={getModListNameNoAlias:()=>['DolAutoBackup']};
        installAgain(context,code);
        if(mode==='global')assert.equal(context.DolAutoBackup,old);
        const api=context.AutoBackup2Backup,warning=nodes.get('ab2-legacy-conflict');
        assert.ok(api);assert.match(warning.textContent,/DolAutoBackup/);
        assert.throws(()=>installAgain(context,code),/备份模块已加载/);
        assert.equal(context.AutoBackup2Backup,api);
        assert.ok(nodes.get('ab2-conflict-backup-only'));
        warning.last.click();assert.equal(nodes.has('ab2-legacy-conflict'),false);
    }
});
test('split modules can coexist in either order, combined conflicts in either order',()=>{
    const backup=start(['backup'],'backup-only').code,rewind=start(['rewind'],'rewind-only').code;
    const both=start(['backup','rewind'],'combined').code;
    for(const [one,two] of [[backup,rewind],[rewind,backup]]){
        const c=vm.createContext({});vm.runInContext('window=globalThis',c);
        const nodes=installPage(c);
        installAgain(c,one);
        assert.throws(()=>installAgain(c,both),/模块已加载/);
        assert.equal(!!c.AutoBackup2Backup,one===backup);
        assert.equal(!!c.AutoBackup2Rewind,one===rewind);
        installAgain(c,two);
        assert.ok(c.AutoBackup2Backup&&c.AutoBackup2Rewind);
        assert.equal(nodes.size,2);
        const installed=start(['backup','rewind'],'combined').context;
        installPage(installed);
        assert.throws(()=>installAgain(installed,one),/模块已加载/);
    }
});
