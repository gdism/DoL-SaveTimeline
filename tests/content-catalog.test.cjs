const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
function setup(){const c=vm.createContext({});vm.runInContext(fs.readFileSync('src/backup/content-catalog.js','utf8'),c);return c;}
test('full export and its player descriptions share all confirmed scopes without claiming collection evidence',()=>{
 const c=setup(),items=vm.runInContext('backupContentCatalog()',c);
 assert.equal(items.length,9);assert.equal(new Set(items.map(i=>i.id)).size,items.length);
 assert.equal(items.find(i=>i.id==='environment').alwaysIncluded,true);
 assert.equal(items.every(i=>i.requiredForFullExport&&!Object.hasOwn(i,'available')&&!Object.hasOwn(i,'verified')),true);
 assert.equal(Object.isFrozen(items)&&items.every(Object.isFrozen),true);
 assert.throws(()=>vm.runInContext("'use strict';backupContentCatalog()[0].label='forged'",c));
 const next=vm.runInContext('backupContentCatalog()',c);assert.equal(next[0].label,'游戏环境信息');
});
test('full recipe requires complete native session, physical sidecars, module settings and frozen-log collection inputs',()=>{
 const c=setup(),v=vm.runInContext("backupFullContentSelection({requestId:'owned',attachmentBudgets:{keep:1},liveTimelineBudgets:{keep:2},runtimeLogBudget:{maxEntries:20000,maxBytes:16777216}})",c);
 assert.equal(v.native.includeCurrentSession,true);assert.equal(v.native.includePhysicalAttachments,true);
 assert.equal(v.native.includeImplicitRecords&&v.native.includeStoredAttachments,true);
 assert.deepEqual(Array.from(v.logModules),['backup','rewind']);
 assert.deepEqual(Array.from(v.persistentConfigurationModules),['backup','rewind']);
 assert.equal(v.historicalSettings,true);assert.equal(v.mods.names,'all');assert.equal(v.missingPolicy,'stop');
 assert.equal(Object.hasOwn(v,'confirmedCollection'),false);assert.equal(Object.hasOwn(v,'fullClone'),false);
});
