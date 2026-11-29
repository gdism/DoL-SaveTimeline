const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
function setup(){const c=vm.createContext({});vm.runInContext(fs.readFileSync('src/backup/clone-coverage.js','utf8'),c);vm.runInContext(require('./clone-physical-source-fixture.cjs').toString(),c);vm.runInContext(`
var policy={extraRecords:'keep',collisionPolicy:'reject-different'},source={contentVerified:true,confirmedCollection:{contentBindingsVerified:true},sha256:'a'.repeat(64),manifest:{entries:[{kind:'current-save'},{kind:'slot-save'},{kind:'slot-save'},{kind:'mod-package'}],warnings:[{code:'SETTINGS_IMPLEMENTED_SCOPE'}],missingItems:[]},saves:Array.from({length:7},()=>({})),implicitRecords:Array.from({length:4},()=>({})),timelineAttachments:[{}],runtimeLogs:[{scope:'backup|dol',entries:100,pendingCutoff:{rejectedEvents:0,unreportedRejectedEvents:0}},{scope:'rewind|dol',entries:109,pendingCutoff:{rejectedEvents:0,unreportedRejectedEvents:0}}],loadedLibrary:{entryCount:13},continuity:{formatVersion:1}};
`,c);return {run:s=>vm.runInContext(s,c)};}
test('source coverage separates retained content from installation, native writeback and whole clone claims',()=>{
 const e=setup(),r=e.run('createCloneCoverageReport(source,policy)');assert.equal(r.counts.nativeSaveEntriesArchived,7);assert.equal(r.counts.implicitRecords,4);assert.equal(r.counts.storedAttachments,1);assert.equal(r.counts.sourceLoadedLibraryEntries,13);assert.equal(r.counts.logEvents,209);
 assert.equal(r.modsInstalled,false);assert.equal(r.nativeSlotsWritten,false);assert.equal(r.wholeGameCloneVerified,false);assert.equal(r.sourceAuthenticated,false);assert.equal(r.targetExtraRecords,'kept');assert.equal(r.sourceWarningCount,1);assert.ok(r.limitations.includes('IMPLEMENTED_MODULE_SETTINGS_ONLY'));
});
test('undeclared loaded library is never converted to verified empty and missing inquiry requires asking',()=>{
 const e=setup(),r=e.run('source.loadedLibrary=null;source.continuity=null;createCloneCoverageReport(source,policy)');
 assert.equal(r.counts.sourceLoadedLibraryEntries,null);assert.equal(r.sourceLoadedLibrary,'not-declared');assert.equal(r.sourceContinuity,'record-absent');assert.equal(r.inquiryRequiredAfterSuccessfulPublication,true);assert.ok(r.limitations.includes('SOURCE_LOADED_LIBRARY_NOT_DECLARED'));
});
test('rejection counters stay per packet and do not invent missing detail or aggregate duplicate shared counters',()=>{
 const e=setup(),r=e.run('source.runtimeLogs.forEach(p=>{p.pendingCutoff.rejectedEvents=5;p.pendingCutoff.unreportedRejectedEvents=2;});createCloneCoverageReport(source,policy)');
 assert.equal(r.sourceSessionLogRejectionCounters.length,2);assert.equal(r.sourceSessionLogRejectionCounters[0].rejectedEvents,5);assert.equal(Object.hasOwn(r,'totalMissingLogDetails'),false);assert.ok(r.limitations.includes('SOURCE_SESSION_LOG_REJECTIONS_PRESENT'));
});
test('unverified sources or unsupported policies cannot receive a coverage report',()=>{
 const e=setup();assert.throws(()=>e.run('source.contentVerified=false;createCloneCoverageReport(source,policy)'),{code:'CLONE_SOURCE_INCOMPLETE'});
 assert.throws(()=>e.run("source.contentVerified=true;policy.extraRecords='remove';createCloneCoverageReport(source,policy)"),{code:'CLONE_SOURCE_INCOMPLETE'});
});
test('coverage objects contain copied primitives and cannot mutate verified source metadata',()=>{
 const e=setup();e.run("var r=createCloneCoverageReport(source,policy);r.counts.implicitRecords=0;r.sourceSessionLogRejectionCounters[0].rejectedEvents=999;r.limitations.length=0");
 const r=e.run('createCloneCoverageReport(source,policy)');assert.equal(r.counts.implicitRecords,4);assert.equal(r.sourceSessionLogRejectionCounters[0].rejectedEvents,0);assert.ok(r.limitations.length>0);
});

test('editable slots including tombstones are reported separately from immutable imported mappings',()=>{const e=setup(),r=e.run('source.loadedLibrary.slotCount=3;createCloneCoverageReport(source,policy)');assert.equal(r.counts.sourceEditableSlots,3);assert.equal(r.counts.sourceLoadedLibraryEntries,13);});

test('unverified physical snapshot cannot receive a complete clone coverage report',()=>{const e=setup();assert.throws(()=>e.run('source.storedAttachmentSnapshot={};createCloneCoverageReport(source,policy)'),{code:'CLONE_SOURCE_INCOMPLETE'});});

test('v13 coverage counts all original physical rows separately from completed normal attachments and preserves pending limitations',()=>{const e=setup(),r=e.run("physicalSourceFixture(source,3,{namespace:'dol',gameVersion:'game',engineVersion:'engine'},(()=>{let n=0;return()=>['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333'][n++];})());createCloneCoverageReport(source,policy)");assert.equal(r.counts.physicalAttachmentRows,3);assert.equal(r.counts.storedAttachments,1);assert.equal(r.physicalAttachmentCoverage.counts.orphan,3);assert.equal(r.wholeGameCloneVerified,false);assert.ok(r.limitations.includes('UNPUBLISHED_PHYSICAL_ATTACHMENTS_RETAINED'));});

test('player summary distinguishes physical states and originally unfinished records without declaring them complete',()=>{const e=setup(),r=e.run("describeClonePhysicalAttachmentCoverage({scope:'all-physical-sidecar-payload-rows',sidecarRows:4,localOperationReceiptsExcluded:1,counts:{bound:1,staged:1,unbound:1,orphan:1,pendingNormalRecords:2,pendingWithoutSidecar:1}})");for(const text of ['物理附件 4 条','已绑定 1','暂存 1','无完成声明 1','孤立 1','待完成正常记录 2 份','尚无附件 1 份','未改报为正常已完成备份','回执 1 条不迁移'])assert.ok(r.includes(text),text);});
test('legacy absent or inconsistent physical summaries cannot be presented as verified empty',()=>{const e=setup();assert.ok(e.run('describeClonePhysicalAttachmentCoverage(null)').includes('未声明'));assert.ok(e.run("describeClonePhysicalAttachmentCoverage({scope:'all-physical-sidecar-payload-rows',sidecarRows:0,localOperationReceiptsExcluded:0,counts:{bound:1,staged:0,unbound:0,orphan:0,pendingNormalRecords:0,pendingWithoutSidecar:0}})").includes('尚未核验'));});
