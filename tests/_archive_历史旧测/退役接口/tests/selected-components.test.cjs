const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
function setup(){const c=vm.createContext({});for(const f of ['src/shared/result.js','src/shared/data.js','src/rewind/runtime-log-store.js','src/backup/content-catalog.js','src/backup/selected-components.js'])vm.runInContext(fs.readFileSync(f,'utf8'),c);
 vm.runInContext(`var host={JSON,Config:{saves:{id:'owned-game'}}},seen=[],optionsSeen=null,fail=null,gate=null,api={collectExportContent:async(request,options)=>{
 seen.push(request);optionsSeen=options;if(gate)await gate;if(fail)return fail;
 return ok({request:{requestId:request.requestId,saves:[],mods:null,missingItems:[],missingPolicy:'stop',
 ...(request.logModules.length?{runtimeLogs:request.logModules.map(module=>({scope:module+'|owned-game',pendingIncluded:true})),runtimeLogBudget:request.runtimeLogBudget}:{}),
 ...(request.configurationModules.length?{runtimeConfigurations:request.configurationModules.map(module=>({module,frozen:true}))}:{}),
 ...(request.persistentConfigurationModules.length?{persistentRuntimeConfigurations:request.persistentConfigurationModules.map(module=>({module,wire:'frozen-snapshot'}))}:{})},coverage:{scope:'selected-content',fullClone:false}});
 }};`,c);return c;}
test('optional components never request native inventory and merge without replacing selected bodies or partial missing list',async()=>{
 const c=setup(),r=await vm.runInContext(`(async()=>{const a=await collectSelectedBackupComponents(host,api,'owned',['component:logs:backup','component:runtime:backup','component:persistent:backup'],undefined);
 const request={requestId:'owned',saves:[{kind:'slot',slotRef:{id:'one'}}],mods:{names:['chosen']},missingItems:[{code:'missing-body'}],...a.value.components};
 return {a,request,seen,optionsSeen};})()`,c);
 assert.equal(r.a.ok,true);assert.equal(r.seen.length,1);assert.equal(r.seen[0].native,null);assert.equal(r.seen[0].historicalSettings,false);
 assert.equal(r.request.saves.length,1);assert.equal(r.request.saves[0].slotRef.id,'one');assert.equal(r.request.mods.names[0],'chosen');
 assert.equal(r.request.missingItems[0].code,'missing-body');assert.equal(r.request.runtimeLogs.length,1);
 assert.equal(r.optionsSeen.includePendingLogs,true);assert.equal(Object.hasOwn(r.request,'confirmedCollection'),false);
});
test('empty unknown duplicate getter and bad shared log budgets cause no component reads',async()=>{
 const c=setup(),r=await vm.runInContext(`(async()=>{let hits=0;const results=[];
 results.push(await collectSelectedBackupComponents(host,api,'owned',[],undefined));
 for(const keys of [['other'],['component:logs:backup','component:logs:backup'],Object.defineProperty([],'0',{get(){hits++;return 'component:logs:backup';},enumerable:true})])
 results.push(await collectSelectedBackupComponents(host,api,'owned',keys,undefined));
 results.push(await collectSelectedBackupComponents(host,api,'owned',['component:logs:backup'],{maxEntries:20001,maxBytes:100}));
 return {results,hits,seen};})()`,c);
 assert.equal(r.results[0].ok,true);assert.equal(r.results.slice(1).every(x=>!x.ok),true);assert.equal(r.hits,0);assert.equal(r.seen.length,0);
});
test('two module log budgets are shared and frozen before asynchronous collection; failures keep their cause without partial fallback',async()=>{
 const c=setup(),r=await vm.runInContext(`(async()=>{let release;gate=new Promise(r=>release=r);const keys=['component:logs:backup','component:logs:rewind'],budget={maxEntries:20,maxBytes:500};
 const pending=collectSelectedBackupComponents(host,api,'owned',keys,budget);keys.length=0;budget.maxEntries=1;release();const value=await pending;
 gate=null;fail=failure('LOG_EXPORT_LIMIT','read-log',{reason:'over budget'});const bad=await collectSelectedBackupComponents(host,api,'owned',['component:logs:backup'],undefined);
 return {value,bad,seen};})()`,c);
 assert.equal(r.value.ok,true);assert.deepEqual(Array.from(r.seen[0].logModules),['backup','rewind']);assert.equal(r.seen[0].runtimeLogBudget.maxEntries,20);
 assert.equal(r.bad.code,'LOG_EXPORT_LIMIT');assert.equal(r.bad.details.reason,'over budget');assert.equal(r.bad.value,undefined);
});
test('component collector cannot publish a native body or full clone receipt',async()=>{
 const c=setup(),r=await vm.runInContext(`(async()=>{const results=[];for(const extra of [{saves:[{kind:'current'}]},{confirmedCollection:{claim:'full'}}]){
 api.collectExportContent=async r=>ok({request:{requestId:r.requestId,saves:[],mods:null,...extra},coverage:{}});
 results.push(await collectSelectedBackupComponents(host,api,'owned',['component:runtime:backup']));}return results;})()`,c);
 assert.equal(r.every(x=>x.code==='COLLECTION_RECEIPT_INVALID'),true);
});

test('missing extra or wrong-module components and unselected content never become complete selected output',async()=>{
 const c=setup(),r=await vm.runInContext(`(async()=>{const results=[];for(const extra of [
 {},{runtimeConfigurations:[{module:'backup'},{module:'rewind'}]},{runtimeConfigurations:[{module:'rewind'}]},
 {runtimeConfigurations:[{module:'backup'}],historicalSettings:{wrong:true}},
 {runtimeConfigurations:[{module:'backup'}],runtimeLogs:[]}
 ]){
 api.collectExportContent=async r=>ok({request:{requestId:r.requestId,saves:[],mods:null,missingItems:[],missingPolicy:'stop',...extra},coverage:{}});
 results.push(await collectSelectedBackupComponents(host,api,'owned',['component:runtime:backup']));}
 return results;})()`,c);
 assert.equal(r.every(x=>x.code==='COLLECTION_RECEIPT_INVALID'),true);
});
