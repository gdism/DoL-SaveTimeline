const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const privateRoot = path.join(__dirname, 'private');
const source = fs.readFileSync(path.join(privateRoot, 'sugarcube.txt'), 'utf8');
function between(start, end) {
    const a = source.indexOf(start), b = source.indexOf(end, a);
    if (a < 0 || b <= a) throw new Error('Missing reviewed source boundary: ' + start);
    return source.slice(a, b);
}
function engine(options) {
    const effects = { onSave: 0, onLoad: 0, show: 0, alerts: 0, history: 0 };
    const context = vm.createContext({
        console,
        Config: { history: {maxStates: 200, maxExpired: 1000, maxSessionStates: 200}, saves: {id: 'degrees-of-lewdity'} },
        Story: { domId: 'degrees-of-lewdity' }, StartConfig: { version: '0.5.12.13' },
        jQuery: { event: { trigger() { effects.history++; } } },
        window: { addEventListener() {} },
        Engine: { show() { effects.show++; } },
        UI: { alert() { effects.alerts++; } }, L10n: { get(v) { return v; } },
        markSave() { effects.onSave++; throw new Error('onSave forbidden'); },
        markLoad() { effects.onLoad++; },
    });
    vm.runInContext([
        between('function clone(orig)', '},convertBreaks:') + ';',
        between('function enumFrom(O)', 'var Diff='),
        between('var Diff=', ',L10n=') + ';',
        'var ' + between('State=(()=>', 'const Perflog='),
        between('Object.defineProperty(Date.prototype,"toJSON"', ',Object.defineProperty(Array.prototype,"contains"') + ';',
    ].join('\n'), context, {timeout: 5000});
    vm.runInContext(fs.readFileSync(path.join(privateRoot, 'lz.cjs'), 'utf8').replace('module.exports = LZString;', ''), context);
    vm.runInContext('var _meta; const _onLoadHandlers = '+(options?.nativeLoadHandlers?'new Set([markLoad]);':'[markLoad];') +
        between('function _unmarshal(saveObj)', 'return Object.freeze(Object.defineProperties({},{init:') + ';' +
        between('function deserialize(base64Str)', 'function _appendSlots(') + ';' +
        'var Save = {serialize: markSave, slots: {save: markSave}};', context);
    for (const file of ['src/shared/result.js', 'src/adapters/game/target.js', 'src/shared/data.js', 'src/shared/bounded-lz.js', 'src/adapters/game/known-methods.js', 'src/adapters/game/native-save.js']) {
        vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context);
    }
    vm.runInContext('var host = {State, Config, Story, LZString, JSON};' +
        'var codec = createNativeSaveCodec(host); var dataTools = createDataTools(JSON);', context);
    return { context, effects, run(code) { return vm.runInContext(code, context, {timeout: 10000}); } };
}
function run(e, fn) { return e.run('(' + fn.toString() + ')()'); }
module.exports = { engine, run, root, privateRoot };
