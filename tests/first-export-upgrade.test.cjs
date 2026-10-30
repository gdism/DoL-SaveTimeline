const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
function setup(){
    const context=vm.createContext({});
    for(const file of ['src/shared/result.js','src/shared/data.js','src/backup/first-export-upgrade.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'..',file),'utf8'),context);
    return code=>vm.runInContext(code,context);
}
test('default is off across ordinary or large version/format changes, without touching the host',()=>{
    const run=setup(),r=run(`var effects=0,host={JSON:JSON};
        for(const key of ['State','Config','indexedDB','document','fetch'])Object.defineProperty(host,key,{get(){effects++;throw Error('Unexpected host read');}});
        var policy=createFirstExportUpgradePolicy(host);
        ({empty:policy.inspect(),change:policy.inspect({previousModVersion:'1.0',currentModVersion:'99.0',previousSaveMechanism:'v1',currentSaveMechanism:'v99'}),effects:effects})`);
    assert.equal(r.empty.value.shouldReask,false);assert.equal(r.change.value.shouldReask,false);assert.equal(r.change.value.reason,'upgrade-reask-disabled');assert.equal(r.effects,0);
});
test('explicit future policy receives frozen independent identifiers and may request reconfirmation',()=>{
    const run=setup(),r=run(`var input={previousSaveMechanism:'old',currentSaveMechanism:'new'},seen;
        var policy=createFirstExportUpgradePolicy({JSON:JSON},facts=>{seen=facts;return {shouldReask:facts.previousSaveMechanism!==facts.currentSaveMechanism,reason:'explicit-breaking-save-change'};});
        var first=policy.inspect(input);input.currentSaveMechanism='changed-later';
        ({first:first,frozen:Object.isFrozen(seen),isolated:seen.currentSaveMechanism==='new',different:seen!==input})`);
    assert.equal(r.first.ok,true);assert.equal(r.first.value.shouldReask,true);assert.equal(r.frozen&&r.isolated&&r.different,true);
});
test('invalid context and accessors fail without invoking a policy or accessor',()=>{
    const run=setup(),r=run(`var calls=0,getters=0,policy=createFirstExportUpgradePolicy({JSON:JSON},()=>{calls++;return {shouldReask:true,reason:'not expected'};});
        var accessor={};Object.defineProperty(accessor,'currentModVersion',{enumerable:true,get(){getters++;return 'x';}});
        ({results:[policy.inspect(null),policy.inspect([]),policy.inspect({unknown:true}),policy.inspect({currentModVersion:5}),policy.inspect({currentModVersion:'x'.repeat(129)}),policy.inspect(accessor)],calls:calls,getters:getters})`);
    for(const result of r.results)assert.equal(result.ok,false);assert.equal(r.calls,0);assert.equal(r.getters,0);
});
test('invalid, throwing or asynchronous policy results never become a positive decision',()=>{
    const run=setup(),r=run(`var results=[];
        for(const provider of [null,()=>true,()=>({shouldReask:'yes',reason:'bad'}),()=>({shouldReask:true,reason:''}),()=>({shouldReask:true,reason:'x',extra:true}),()=>Promise.resolve({shouldReask:true,reason:'later'}),()=>{throw Error('owned policy error');}])results.push(createFirstExportUpgradePolicy({JSON:JSON},provider).inspect());
        results`);
    for(const result of r){assert.equal(result.ok,false);assert.equal(result.value,undefined);}
});
test('result data is detached and output getters are not evaluated',()=>{
    const run=setup(),r=run(`var answer={shouldReask:true,reason:'explicit'},called=0;
        var policy=createFirstExportUpgradePolicy({JSON:JSON},()=>answer),first=policy.inspect();answer.shouldReask=false;
        var getter={shouldReask:false,reason:'no'};Object.defineProperty(getter,'then',{enumerable:true,get(){called++;return ()=>{};}});
        ({first:first,invalid:createFirstExportUpgradePolicy({JSON:JSON},()=>getter).inspect(),called:called})`);
    assert.equal(r.first.value.shouldReask,true);assert.equal(r.invalid.ok,false);assert.equal(r.called,0);
});
