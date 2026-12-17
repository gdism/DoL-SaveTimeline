const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{timelineFixture}=require('./timeline-fixture.cjs');
function setup(){const e=timelineFixture();e.evaluate(fs.readFileSync('src/shared/live-timeline.js','utf8'));e.evaluate(fs.readFileSync('src/backup/clone-admission-budget.js','utf8'));e.evaluate(fs.readFileSync('src/backup/loaded-slots.js','utf8'));e.evaluate(fs.readFileSync('src/backup/clone-transfer.js','utf8'));e.evaluate(`
var control={},calls=[],applications=0,sourceHash=null,protection=host.crypto.randomUUID(),workflow=host.crypto.randomUUID(),dead=false;
var configuration={budgets:{zipBudget:{maxArchiveBytes:128},attachmentBudgets:{},liveTimelineBudgets:{},runtimeLogBudget:{maxEntries:10,maxBytes:10000},storageBudget:{maxMs:60000},loadedSaveBudget:{maxEntries:10}},loadedArchiveBudget:{maxDepth:8},executionBudget:{maxSteps:10,maxMs:60000,idlePollMs:1}};
var api={
 prepareCloneImportProtection:async(input,selection,b,o)=>{calls.push('protect');control.started?.();sourceHash=selection.archiveSha256;if(control.wait)await control.wait;if(o.signal.aborted)return failure('CANCELLED','fixture');return ok({environmentReport:control.report||null,operationId:protection,phase:'protection-ready',supportedTargetContentProtected:true,sourceArchiveSha256:sourceHash,stateApplied:false});},
 prepareCloneWorkflow:async(r,o)=>{calls.push('prepare');control.request=copy(r);return ok({operationId:workflow,phase:'prepared',journalWritten:true,stateApplied:false});},
 inspectCloneWorkflow:async id=>{calls.push('inspect');return ok({head:{operationId:id,request:{protectionId:protection},sourceArchiveSha256:sourceHash}});},
 runCloneWorkflow:async(id,o)=>{calls.push('run');if(control.runWait)await control.runWait;if(control.fail)return failure('RECOVERY_PENDING','fixture',{cause:'CLONE_REPREPARATION_REQUIRED'});applications++;if(control.lateCancel)flow.cancel();return ok({operationId:id,phase:'state-verified',coreParticipantsVerified:true,continuityPublished:true,needsFirstExportInquiry:true,fullClone:false});},
 reviseCloneWorkflowExecutionBudget:async(id,b)=>{calls.push('revise-budget');return ok({operationId:id,executionBudget:copy(b),stateApplied:false,settingsApplied:false,executionBudgetRevised:true});},
 reprepareCloneWorkflowCurrent:async id=>{calls.push('reprepare');return ok({operationId:id,newCurrentPreparationVerified:true,stateApplied:false});}
};
var flow=createCloneTransferFlow(host,api,()=>dead),policy={extraRecords:'keep',collisionPolicy:'reject-different'};
function configured(){const c=flow.configure(configuration);if(!c.ok)throw Error(JSON.stringify(c));return flow.select(new Uint8Array([1,2,3]),'owned.zip');}
`);return e;}
test('configured file and budget freeze; prepare cannot apply until explicit action',async()=>{
 const e=setup(),r=await e.run(async function(){flow.configure(configuration);configuration.executionBudget.maxSteps=999;const input=new Uint8Array([1,2,3]);flow.select(input,'owned.zip');input.fill(0);const p=await flow.prepare(policy),before=applications,s=flow.inspect(),done=await flow.apply();return {p,before,s,done,calls,request:control.request,hash:sourceHash,again:await flow.apply()};});
 assert.equal(r.p.ok,true);assert.equal(r.before,0);assert.equal(r.s.phase,'ready');assert.equal(r.s.maxFileBytes,134217728);assert.equal(r.s.canApply,true);
 assert.equal(r.request.executionBudget.maxSteps,10);assert.equal(r.hash,require('node:crypto').createHash('sha256').update(Buffer.from([1,2,3])).digest('hex'));
 assert.equal(r.done.ok,true);assert.equal(r.again.code,'OPERATION_BUSY');assert.deepEqual(Array.from(r.calls),['protect','prepare','run']);
});
test('explicit policy and valid file limit are required; no implicit remove or writes on rejected input',async()=>{
 const e=setup(),r=await e.run(async function(){const absent=flow.configure({maxFileBytes:10}),tooLarge=flow.configure({...configuration,maxFileBytes:134217729});flow.configure({...configuration,maxFileBytes:2});const rejected=flow.select(new Uint8Array([1,2,3]),'big.zip');configured();const noPolicy=await flow.prepare(),remove=await flow.prepare({extraRecords:'remove',collisionPolicy:'reject-different'});return {absent,tooLarge,rejected,noPolicy,remove,calls};});
 for(const k of ['absent','tooLarge','rejected'])assert.equal(r[k].code,'REQUEST_INVALID');assert.equal(r.noPolicy.ok,false);assert.equal(r.remove.code,'FEATURE_DEFERRED');assert.equal(r.calls.length,0);
});
test('ready or pending workflow cannot be replaced silently by another file/configuration',async()=>{
 const e=setup(),r=await e.run(async function(){configured();await flow.prepare(policy);return {select:flow.select(null),config:flow.configure(configuration),preparedAgain:await flow.prepare(policy),calls};});
 assert.equal(r.select.code,'OPERATION_BUSY');assert.equal(r.config.code,'OPERATION_BUSY');assert.equal(r.preparedAgain.code,'OPERATION_BUSY');assert.equal(r.calls.length,2);
});
test('cancellation while protection is pending cannot start workflow or application',async()=>{
 const e=setup(),r=await e.run(async function(){configured();let release,started;control.wait=new Promise(r=>release=r);const entered=new Promise(r=>started=r);control.started=started;const pending=flow.prepare(policy);await entered;const cancelled=flow.cancel();release();return {cancelled,result:await pending,state:flow.inspect(),calls,applications};});
 assert.equal(r.result.code,'CANCELLED');assert.equal(r.applications,0);assert.equal(r.calls.includes('prepare'),false);assert.equal(r.state.phase,'error');
});
test('pending application retains identity; reprepare and retry are separate explicit actions',async()=>{
 const e=setup(),r=await e.run(async function(){configured();await flow.prepare(policy);control.fail=true;const failed=await flow.apply(),state=flow.inspect(),prepared=await flow.reprepare(),before=applications;control.fail=false;const done=await flow.apply();return {failed,state,prepared,before,done,calls};});
 assert.equal(r.failed.code,'RECOVERY_PENDING');assert.equal(r.state.phase,'pending');assert.ok(r.state.operationId);assert.equal(r.prepared.ok,true);assert.equal(r.before,0);assert.equal(r.done.ok,true);
 assert.deepEqual(Array.from(r.calls),['protect','prepare','run','reprepare','run']);
});
test('cold resume only inspects a durable ID and requires explicit full revalidation',async()=>{
 const e=setup(),r=await e.run(async function(){const resumed=await flow.resume(workflow),before=applications,c=copy(calls),state=flow.inspect(),done=await flow.apply();return {resumed,before,c,state,done,calls};});
 assert.equal(r.resumed.value.historicalReceiptOnly,true);assert.equal(r.before,0);assert.deepEqual(Array.from(r.c),['inspect']);assert.equal(r.state.phase,'pending');assert.equal(r.done.ok,true);
});
test('late cancellation cannot replace actual success with a false nothing-applied result',async()=>{
 const e=setup(),r=await e.run(async function(){configured();await flow.prepare(policy);control.lateCancel=true;return {result:await flow.apply(),state:flow.inspect(),applications};});
 assert.equal(r.result.ok,true);assert.equal(r.state.phase,'complete');assert.equal(r.state.cancelRequested,true);assert.equal(r.applications,1);
});
test('unverified completion stays pending; listener and owner disposal do not discard durable identity',async()=>{
 const e=setup(),r=await e.run(async function(){let notifications=0;const off=flow.subscribe(()=>notifications++);configured();await flow.prepare(policy);api.runCloneWorkflow=async()=>ok({operationId:workflow,coreParticipantsVerified:true,continuityPublished:false,phase:'core-verified'});
 const invalid=await flow.apply();off();flow.dispose();return {invalid,state:flow.inspect(),notifications,again:await flow.apply()};});
 assert.equal(r.invalid.code,'RECOVERY_PENDING');assert.equal(r.state.phase,'disposed');assert.ok(r.state.operationId);assert.ok(r.notifications>0);assert.equal(r.again.code,'MODULE_DISPOSED');
});

test('confirmed defaults fill only new missing protection/file/whole-execution values and freeze them',async()=>{
 const e=setup(),r=await e.run(async function(){delete configuration.budgets.storageBudget;delete configuration.executionBudget.maxMs;
 const configured=flow.configure(configuration),before=flow.inspect();configuration.executionBudget.maxMs=1;configuration.budgets.loadedSaveBudget.maxEntries=999;
 flow.select(new Uint8Array([1]),'owned.zip');await flow.prepare(policy);return {configured,before,request:control.request};});
 assert.equal(r.configured.ok,true);assert.equal(r.before.maxFileBytes,134217728);
 assert.equal(r.before.protectionStorageBudget.maxBytes,536870912);assert.equal(r.before.protectionStorageBudget.maxMs,300000);assert.equal(r.before.executionBudget.maxMs,600000);
 assert.equal(r.request.budgets.storageBudget.maxBytes,536870912);assert.equal(r.request.executionBudget.maxMs,600000);assert.equal(r.request.budgets.loadedSaveBudget.maxEntries,10);
});
test('explicit overrides survive and invalid remaining resource budgets fail without IO',async()=>{
 const e=setup(),r=await e.run(async function(){const c={...configuration,maxFileBytes:1024,executionBudget:{maxSteps:10,maxMs:5000,idlePollMs:2}};c.budgets.storageBudget={maxBytes:4000000,maxMs:90000};
 const valid=flow.configure(c),state=flow.inspect(),invalid=flow.configure({...c,executionBudget:{...c.executionBudget,maxMs:3600001}});
 const missing=copy(c);missing.budgets.attachmentBudgets=null;const refused=flow.configure(missing);let effects=0;
 const getter=flow.configure({get budgets(){effects++;return {};}});return {valid,state,invalid,refused,getter,effects,calls};});
 assert.equal(r.valid.ok,true);assert.equal(r.state.maxFileBytes,1024);assert.equal(r.state.protectionStorageBudget.maxBytes,4000000);assert.equal(r.state.protectionStorageBudget.maxMs,90000);assert.equal(r.state.executionBudget.maxMs,5000);
 assert.equal(r.invalid.code,'REQUEST_INVALID');assert.equal(r.refused.code,'REQUEST_INVALID');assert.equal(r.getter.ok,false);assert.equal(r.effects,0);assert.equal(r.calls.length,0);
});

test('transfer budget revision requires an existing operation and never starts continuation itself',async()=>{
 const e=setup(),r=await e.run(async function(){const absent=await flow.reviseExecutionBudget({maxSteps:10,maxMs:700000,idlePollMs:1});configured();await flow.prepare(policy);control.fail=true;await flow.apply();const before=applications,revised=await flow.reviseExecutionBudget({maxSteps:10,maxMs:700000,idlePollMs:1});return {absent,revised,before,applications,state:flow.inspect(),calls};});
 assert.equal(r.absent.code,'OPERATION_BUSY');assert.equal(r.revised.ok,true);assert.equal(r.before,r.applications);assert.equal(r.state.phase,'pending');assert.equal(r.state.executionBudget.maxMs,700000);assert.equal(r.calls.at(-1),'revise-budget');
});


test('confirmed 200 stage default fills only missing new request and never rewrites frozen operation',async()=>{
 const e=setup(),r=await e.run(async function(){
 delete configuration.executionBudget.maxSteps;delete configuration.executionBudget.maxMs;
 const configured=flow.configure(configuration),before=flow.inspect();
 configuration.executionBudget.maxSteps=400;flow.select(new Uint8Array([1]),'owned.zip');
 await flow.prepare(policy);
 const rejected=flow.configure({...configuration,executionBudget:{maxSteps:500,maxMs:700000,idlePollMs:10}});
 return {configured,before,request:control.request,rejected,state:flow.inspect()};
 });
 assert.equal(r.configured.ok,true);assert.equal(r.before.executionBudget.maxSteps,200);
 assert.equal(r.before.executionBudget.maxMs,600000);assert.equal(r.request.executionBudget.maxSteps,200);
 assert.equal(r.rejected.code,'OPERATION_BUSY');assert.equal(r.state.executionBudget.maxSteps,200);
});
test('confirmed idle and ZIP defaults fill only missing fields, reject invalid explicit values and retain other budgets',()=>{
 const e=setup(),r=e.run(function(){
 const missing=copy(configuration);delete missing.executionBudget.maxSteps;delete missing.executionBudget.idlePollMs;
 const ready=flow.configure(missing),state=flow.inspect(),bad=flow.configure({...configuration,executionBudget:{maxSteps:0,maxMs:600000,idlePollMs:10}});
 const badZip=copy(configuration);badZip.budgets.zipBudget.maxEntries=4097;const rejectedZip=flow.configure(badZip);
 const explicit=copy(configuration);explicit.executionBudget.idlePollMs=25;explicit.budgets.zipBudget.maxEntries=100;
 const override=flow.configure(explicit),overrideState=flow.inspect();return {ready,state,bad,rejectedZip,override,overrideState,calls};
 });
 assert.equal(r.ready.ok,true);assert.equal(r.state.executionBudget.maxSteps,200);assert.equal(r.state.executionBudget.idlePollMs,100);
 assert.equal(r.bad.code,'REQUEST_INVALID');assert.equal(r.rejectedZip.code,'REQUEST_INVALID');assert.equal(r.override.ok,true);
 assert.equal(r.overrideState.executionBudget.idlePollMs,25);assert.equal(r.calls.length,0);
});
test('confirmed ZIP defaults freeze into the new workflow without changing explicit overrides',async()=>{
 const e=setup(),r=await e.run(async function(){
 delete configuration.executionBudget.idlePollMs;delete configuration.budgets.zipBudget.maxEntries;
 flow.configure(configuration);configuration.budgets.zipBudget.maxEntries=1;flow.select(new Uint8Array([1]),'owned.zip');await flow.prepare(policy);
 return {request:control.request};
 });
 assert.equal(r.request.budgets.zipBudget.maxEntries,4096);assert.equal(r.request.executionBudget.idlePollMs,100);
 assert.equal(r.request.budgets.zipBudget.maxArchiveBytes,128);assert.equal(r.request.budgets.zipBudget.maxEntryBytes,134217728);assert.equal(r.request.budgets.zipBudget.maxMs,120000);
});

test('resumed execution budget is an independent copy and updates only after verified explicit revision',async()=>{
 const e=setup(),r=await e.run(async function(){
 api.inspectCloneWorkflow=async id=>ok({head:{operationId:id,request:{protectionId:protection,executionBudget:{maxSteps:200,maxMs:600000,idlePollMs:100}},sourceArchiveSha256:'a'.repeat(64)}});
 await flow.resume(workflow);const viewed=flow.inspect();viewed.executionBudget.maxMs=1;
 const before=flow.inspect();await flow.reviseExecutionBudget({maxSteps:201,maxMs:700000,idlePollMs:100});
 return {before,after:flow.inspect(),calls};
 });
 assert.equal(r.before.executionBudget.maxMs,600000);assert.equal(r.after.executionBudget.maxMs,700000);assert.equal(r.calls.includes('run'),false);
});

test('entire missing ZIP group uses only confirmed defaults and explicit invalid input cannot fall back',async()=>{
 const e=setup(),r=await e.run(async function(){
 delete configuration.budgets.zipBudget;flow.configure(configuration);flow.select(new Uint8Array([1]),'owned.zip');await flow.prepare(policy);
 return {request:control.request};
 });
 assert.deepEqual(JSON.parse(JSON.stringify(r.request.budgets.zipBudget)),{maxEntries:4096,maxArchiveBytes:134217728,maxEntryBytes:134217728,maxMs:120000});
 const f=setup(),v=f.run(function(){const result=[];for(const zip of [null,{maxEntryBytes:0},{maxMs:600001},{maxArchiveBytes:134217729},{extra:1}]){
  const c=copy(configuration);c.budgets.zipBudget=zip;result.push(flow.configure(c));}return {result,calls};});
 for(const result of v.result)assert.equal(result.code,'REQUEST_INVALID');assert.equal(v.calls.length,0);
});

test('confirmed log receive defaults fill missing group while explicit overrides and invalid values remain distinct',async()=>{
 const e=setup(),r=await e.run(async function(){
 delete configuration.budgets.runtimeLogBudget;flow.configure(configuration);flow.select(new Uint8Array([1]),'owned.zip');await flow.prepare(policy);return {request:control.request};});
 assert.equal(r.request.budgets.runtimeLogBudget.maxEntries,20000);assert.equal(r.request.budgets.runtimeLogBudget.maxBytes,16777216);
 const f=setup(),v=f.run(function(){const x=copy(configuration);x.budgets.runtimeLogBudget={maxEntries:5,maxBytes:1000};flow.configure(x);
 const y=copy(x);y.budgets.runtimeLogBudget.maxEntries=20001;return {bad:flow.configure(y),calls};});
 assert.equal(v.bad.code,'REQUEST_INVALID');assert.equal(v.calls.length,0);
});


test('independent library confirmed defaults fill missing fields, freeze and preserve explicit overrides',async()=>{
 const e=setup(),r=await e.run(async function(){
 delete configuration.budgets.loadedSaveBudget;const configured=flow.configure(configuration);flow.select(new Uint8Array([1]),'owned.zip');await flow.prepare(policy);
 const revised=flow.configure({...configuration,budgets:{...configuration.budgets,loadedSaveBudget:{maxEntries:1,maxBytes:1,maxMs:1}}});return {configured,request:control.request,revised};});
 assert.equal(r.configured.ok,true);assert.deepEqual(JSON.parse(JSON.stringify(r.request.budgets.loadedSaveBudget)),{maxEntries:4096,maxBytes:268435456,maxMs:120000});assert.equal(r.revised.code,'OPERATION_BUSY');
 const f=setup(),v=await f.run(async function(){configuration.budgets.loadedSaveBudget={maxEntries:2,maxBytes:2000,maxMs:30};flow.configure(configuration);configuration.budgets.loadedSaveBudget.maxBytes=1;flow.select(new Uint8Array([1]),'owned.zip');await flow.prepare(policy);return control.request.budgets.loadedSaveBudget;});
 assert.equal(v.maxEntries,2);assert.equal(v.maxBytes,2000);assert.equal(v.maxMs,30);
});
test('invalid explicit independent and live budgets never silently fall back',()=>{
 const e=setup(),r=e.run(function(){const outcomes=[];for(const v of [null,[],{unknown:1},{maxEntries:4097},{maxBytes:1073741825},{maxMs:300001},{maxBytes:0}]){const c=copy(configuration);c.budgets.loadedSaveBudget=v;outcomes.push(flow.configure(c));}const c=copy(configuration);c.budgets.liveTimelineBudgets=null;outcomes.push(flow.configure(c));return {outcomes,calls};});
 for(const v of r.outcomes)assert.equal(v.code,'REQUEST_INVALID');assert.equal(r.calls.length,0);
});


test('confirmed nested depth fills only missing new value, freezes and cannot rewrite an operation',async()=>{
 const e=setup(),r=await e.run(async function(){delete configuration.loadedArchiveBudget.maxDepth;flow.configure(configuration);configuration.loadedArchiveBudget.maxDepth=16;flow.select(new Uint8Array([1]),'owned.zip');await flow.prepare(policy);return {request:control.request,again:flow.configure(configuration)};});
 assert.equal(r.request.loadedArchiveBudget.maxDepth,8);assert.equal(r.request.loadedArchiveBudget.maxBytes,268435456);assert.equal(r.request.loadedArchiveBudget.maxMs,120000);assert.equal(r.again.code,'OPERATION_BUSY');
 const f=setup(),v=await f.run(async function(){configuration.loadedArchiveBudget.maxDepth=16;flow.configure(configuration);flow.select(new Uint8Array([1]),'owned.zip');await flow.prepare(policy);return control.request.loadedArchiveBudget;});assert.equal(v.maxDepth,16);
});
test('invalid explicit nested depths never fall back or perform IO',()=>{const e=setup(),r=e.run(function(){const result=[];for(const n of [null,0,33,'8',1.5]){const c=copy(configuration);c.loadedArchiveBudget.maxDepth=n;result.push(flow.configure(c));}return {result,calls};});for(const v of r.result)assert.equal(v.code,'REQUEST_INVALID');assert.equal(r.calls.length,0);});

test('entire nested budget may be omitted; confirmed totals freeze and explicit values remain bounded',async()=>{
 const e=setup(),r=await e.run(async function(){delete configuration.loadedArchiveBudget;const configured=flow.configure(configuration);flow.select(new Uint8Array([1]),'owned.zip');await flow.prepare(policy);return {configured,request:control.request};});assert.equal(r.configured.ok,true);assert.deepEqual(JSON.parse(JSON.stringify(r.request.loadedArchiveBudget)),{maxDepth:8,maxBytes:268435456,maxMs:120000});
 const f=setup(),v=await f.run(async function(){configuration.loadedArchiveBudget={maxDepth:16,maxBytes:12345,maxMs:12001};flow.configure(configuration);configuration.loadedArchiveBudget.maxBytes=1;flow.select(new Uint8Array([1]),'owned.zip');await flow.prepare(policy);return control.request.loadedArchiveBudget;});assert.equal(v.maxBytes,12345);assert.equal(v.maxMs,12001);
});
test('invalid explicit complete nested budget never uses a fallback or invokes IO',()=>{const e=setup(),r=e.run(function(){const result=[];for(const v of [null,[],{extra:1},{maxBytes:1073741825},{maxMs:600001},{maxBytes:0}]){const c=copy(configuration);c.loadedArchiveBudget=v;result.push(flow.configure(c));}return {result,calls};});for(const v of r.result)assert.equal(v.code,'REQUEST_INVALID');assert.equal(r.calls.length,0);});

test('admission controller revision is explicit, returns copied effective budgets and never runs current',async()=>{
 const e=setup(),r=await e.run(async function(){api.reviseCloneWorkflowAdmissionBudget=async(id,p)=>ok({operationId:id,component:'loadedArchiveBudget',budget:p.loadedArchiveBudget,componentBudgetRevised:true,stateApplied:false,settingsApplied:false});configured();await flow.prepare(policy);const patch={loadedArchiveBudget:{maxDepth:16,maxBytes:268435456,maxMs:120000}},revised=await flow.reviseAdmissionBudget(patch),before=applications,view=flow.inspect();view.admissionBudgets.loadedArchiveBudget.maxDepth=1;return {revised,before,state:flow.inspect(),calls};});assert.equal(r.revised.ok,true);assert.equal(r.before,0);assert.equal(r.state.admissionBudgets.loadedArchiveBudget.maxDepth,16);assert.equal(r.state.canApply,true);assert.equal(r.calls.includes('run'),false);
});
test('cold admission revision retains operation identity and unverified receipt cannot change displayed budget',async()=>{
 const e=setup(),r=await e.run(async function(){api.inspectCloneWorkflow=async id=>ok({head:{operationId:id,request:{protectionId:protection,budgets:{},loadedArchiveBudget:{maxDepth:8,maxBytes:1000,maxMs:1000}},sourceArchiveSha256:'a'.repeat(64)}});api.reviseCloneWorkflowAdmissionBudget=async(id,p)=>ok({operationId:id,component:'loadedArchiveBudget',budget:{...p.loadedArchiveBudget,maxDepth:1},componentBudgetRevised:true,stateApplied:false,settingsApplied:false});await flow.resume(workflow);const invalid=await flow.reviseAdmissionBudget({loadedArchiveBudget:{maxDepth:16,maxBytes:268435456,maxMs:120000}});return {invalid,state:flow.inspect(),applications};});assert.equal(r.invalid.code,'RECOVERY_PENDING');assert.equal(r.invalid.details.cause,'CLONE_PARTICIPANT_UNVERIFIED');assert.equal(r.state.admissionBudgets.loadedArchiveBudget.maxDepth,8);assert.ok(r.state.operationId);assert.equal(r.applications,0);
});

test('attachment snapshot defaults freeze for new operations without changing live-library budgets',async()=>{const e=setup(),r=await e.run(async function(){flow.configure(configuration);configuration.budgets.attachmentBudgets.snapshot={maxMs:1};flow.select(new Uint8Array([1]),'owned.zip');await flow.prepare(policy);return control.request;});assert.equal(r.budgets.attachmentBudgets.snapshot.maxRecords,100000);assert.equal(r.budgets.attachmentBudgets.snapshot.maxMs,120000);assert.equal(r.budgets.liveTimelineBudgets.snapshot.maxRecords,100000);});

test('editable working budget defaults are copied and frozen for new operations',async()=>{const e=setup(),r=await e.run(async function(){flow.configure(configuration);configuration.budgets.workingSlotBudget={maxEntries:1};flow.select(new Uint8Array([1]),'owned.zip');await flow.prepare(policy);return control.request.budgets.workingSlotBudget;});assert.deepEqual(JSON.parse(JSON.stringify(r)),{maxEntries:4096,maxBytes:134217728,maxMs:120000});});

test('existing transfer accepts and independently copies working-slot admission revisions without applying',async()=>{const e=setup(),r=await e.run(async function(){api.reviseCloneWorkflowAdmissionBudget=async(id,p)=>ok({operationId:id,component:'workingSlotBudget',budget:p.workingSlotBudget,componentBudgetRevised:true,stateApplied:false,settingsApplied:false});configured();await flow.prepare(policy);const revised=await flow.reviseAdmissionBudget({workingSlotBudget:{maxEntries:4000,maxBytes:100000000,maxMs:130000}}),view=flow.inspect();view.admissionBudgets.budgets.workingSlotBudget.maxEntries=1;return {revised,state:flow.inspect(),applications,calls};});assert.equal(r.revised.ok,true,JSON.stringify(r));assert.equal(r.state.admissionBudgets.budgets.workingSlotBudget.maxEntries,4000);assert.equal(r.applications,0);assert.equal(r.calls.includes('run'),false);});

test('new attachment cutoff defaults freeze without changing live-library budgets',async()=>{const e=setup(),r=await e.run(async function(){delete configuration.budgets.attachmentBudgets.frontier;const configured=flow.configure(configuration);configuration.budgets.attachmentBudgets.frontier={maxQueues:1};return {configured,view:flow.inspect()};});assert.equal(r.configured.ok,true);const a=r.view.admissionBudgets.budgets;assert.equal(a.attachmentBudgets.frontier.maxQueues,1000);assert.equal(a.attachmentBudgets.frontier.maxPendingNodes,10000);assert.equal(a.attachmentBudgets.frontier.maxMs,120000);assert.equal(a.liveTimelineBudgets.frontier.maxQueues,1000);});

function chainRevisionBudget(binding){const b={snapshot:{maxRecords:100000,maxTableEncodedBytes:268435456,maxMs:120000},frontier:{maxQueues:1000,maxPendingNodes:10000,maxMs:120000},audit:{maxReads:20000,maxPayloadBytes:268435456,maxMs:120000},compression:{maxExpandedBytes:134217728,maxCompressedBytes:134217728,maxMs:120000},envelope:{maxChars:134217728,maxMs:120000}};if(binding)b.binding={maxNormalChars:8388608,maxChainChars:134217728,maxMs:120000};return b;}

test('chain admission revision updates only its independent group after exact verified receipt',async()=>{for(const group of ['attachmentBudgets','liveTimelineBudgets']){const e=setup();e.context.group=group;e.context.chainPatch=JSON.stringify(chainRevisionBudget(group==='attachmentBudgets'));const r=await e.run(async function(){chainPatch=JSON.parse(chainPatch);api.reviseCloneWorkflowAdmissionBudget=async(id,p)=>ok({operationId:id,component:group,budget:p[group],componentBudgetRevised:true,stateApplied:false,settingsApplied:false});configured();await flow.prepare(policy);const revised=await flow.reviseAdmissionBudget({[group]:chainPatch}),view=flow.inspect();view.admissionBudgets.budgets[group].snapshot.maxRecords=1;return {revised,state:flow.inspect(),applications,calls};});assert.equal(r.revised.ok,true,JSON.stringify(r));assert.equal(r.state.admissionBudgets.budgets[group].snapshot.maxRecords,100000);assert.equal(r.applications,0);assert.equal(r.calls.includes('run'),false);}});

test('confirmed attachment audit defaults freeze independently from explicit live-library budgets',async()=>{const e=setup(),r=await e.run(async function(){flow.configure(configuration);configuration.budgets.attachmentBudgets.audit={maxReads:1};return flow.inspect().admissionBudgets.budgets;});assert.deepEqual(JSON.parse(JSON.stringify(r.attachmentBudgets.audit)),{maxReads:200000,maxPayloadBytes:268435456,maxMs:120000});assert.equal(r.liveTimelineBudgets.audit.maxReads,200000);});

test('attachment compression defaults freeze for a new operation without filling live-library compression',async()=>{const e=setup(),r=await e.run(async function(){flow.configure(configuration);configuration.budgets.attachmentBudgets.compression={maxMs:1};return flow.inspect().admissionBudgets.budgets;});assert.equal(r.attachmentBudgets.compression.maxMs,120000);assert.equal(r.attachmentBudgets.compression.maxCompressedBytes,268435456);assert.equal(r.liveTimelineBudgets.compression.maxMs,120000);});

test('new attachment binding defaults freeze independently from live-library budgets',async()=>{const e=setup(),r=await e.run(async function(){flow.configure(configuration);configuration.budgets.attachmentBudgets.binding={maxMs:1};return flow.inspect().admissionBudgets.budgets;});assert.equal(r.attachmentBudgets.binding.maxMs,120000);assert.equal(r.attachmentBudgets.binding.maxNormalChars,8388608);assert.equal(r.liveTimelineBudgets.binding,undefined);});

test('new operations can omit all attachment budgets with frozen bounded defaults and strict explicit values',async()=>{const e=setup(),r=await e.run(async function(){delete configuration.budgets.attachmentBudgets;const configured=flow.configure(configuration);configuration.budgets.attachmentBudgets={envelope:{maxMs:1}};const first=flow.inspect();const bad=flow.configure({...configuration,budgets:{...configuration.budgets,attachmentBudgets:{unknown:1}}});return {configured,first,bad};});assert.equal(r.configured.ok,true);assert.equal(r.first.admissionBudgets.budgets.attachmentBudgets.envelope.maxMs,300000);assert.equal(r.first.admissionBudgets.budgets.attachmentBudgets.binding.maxNormalChars,8388608);assert.equal(r.bad.ok,false);});

test('new clone live defaults are independent complete and strict while direct readers stay explicit',async()=>{const e=setup(),r=await e.run(async function(){delete configuration.budgets.liveTimelineBudgets;const configured=flow.configure(configuration),first=flow.inspect();configuration.budgets.liveTimelineBudgets={snapshot:{maxMs:7}};const override=flow.configure(configuration),second=flow.inspect();let invalid=0,effects=0,direct;for(const v of [null,[],{extra:{}},{snapshot:null},{frontier:{maxQueues:0}},{get audit(){effects++;return {};}}]){const q=flow.configure({...configuration,budgets:{...configuration.budgets,liveTimelineBudgets:v}});if(!q.ok)invalid++;}try{copyLiveTimelineBudgets();}catch(e){direct=e.code;}return {configured,first,override,second,invalid,effects,direct};});assert.equal(r.configured.ok,true);assert.equal(r.first.admissionBudgets.budgets.liveTimelineBudgets.envelope.maxMs,300000);assert.equal(r.override.ok,true);assert.equal(r.second.admissionBudgets.budgets.liveTimelineBudgets.snapshot.maxMs,7);assert.equal(r.first.admissionBudgets.budgets.liveTimelineBudgets.snapshot.maxMs,120000);assert.equal(r.invalid,6);assert.equal(r.effects,0);assert.equal(r.direct,'REQUEST_INVALID');});

test('partial preview has no authority to protect or apply',async()=>{
 const r=await setup().run(async function(){
  configured();
  api.inspectFullArchive=async(input,b,o)=>ok({manifest:{completion:'partial',missingItems:[{}],entries:[{kind:'slot-save'}]}});
  const result=await flow.preview();
  return {result,calls,s:flow.inspect()};
 });
 assert.equal(r.result.value.slots,1);assert.equal(r.result.value.current,false);
 assert.equal(r.calls.length,0);assert.equal(r.s.canApply,false);assert.equal(r.s.protectionId,null);
});
test('cancel rejects a late successful preview',async()=>{
 const r=await setup().run(async function(){
  configured();api.inspectFullArchive=async()=>{flow.cancel();return ok({});};
  return flow.preview();
 });
 assert.equal(r.code,'CANCELLED');
});

test('preview compares shared relative order independently from missing and extra mods',async()=>{
 const r=await setup().run(async function(){
  configured();
  const m=(name,version='1',packageStatus='repacked')=>({name,version,packageStatus});
  api.inspectFullArchive=async()=>ok({manifest:{environment:{gameVersion:'other'},completion:'complete',missingItems:[],entries:[]},
    modManifest:{entries:[m('A'),m('B','1','unavailable'),m('C',null,'not-selected'),m('D')]}});
  api.inspectMods=async()=>ok({entries:[m('X'),m('A','2'),m('C'),m('D')]});
  const first=await flow.preview();
  api.inspectMods=async()=>ok({entries:[m('D'),m('C'),m('A')]});
  const second=await flow.preview();api.inspectMods=async()=>{throw Error('denied');};
  const third=await flow.preview();api.inspectMods=async()=>{flow.cancel();return ok({entries:[]});};
  return {first,second,third,cancel:await flow.preview(),calls};
 });
 const e=r.first.value.environment;
 assert.equal(e.orderChanged,false);assert.equal(e.sourceOnly.join(),'B');assert.equal(e.targetOnly.join(),'X');
 assert.equal(e.unknown.join(),'C');assert.equal(e.different[0].name,'A');assert.equal(e.packages.unavailable.join(),'B');
 assert.equal(r.second.value.environment.orderChanged,true);
 assert.equal(r.third.value.environment.targetKnown,false);assert.equal(r.third.value.environment.sourceOnly.length,0);
 assert.equal(r.cancel.code,'CANCELLED');assert.equal(r.calls.length,0);
});

test('direct preparation exposes detached protection-time comparison without preview or application',async()=>{
 const x=await setup().run(async function(){
  configured();control.report={sourceOnly:['example']};
  const prepared=await flow.prepare(policy);
  const v=flow.inspect();v.environmentReport.sourceOnly.length=0;
  return {prepared,s:flow.inspect(),calls};
 });
 assert.equal(x.prepared.ok,true);assert.equal(x.s.environmentReport.sourceOnly.join(),'example');
 assert.equal(x.calls.join(),'protect,prepare');
});

test('environment event only after protection, counts without mod names, rejection is visible',async()=>{
 const x=await setup().run(async function(){
  const events=[];
  flow=createCloneTransferFlow(host,api,()=>dead,d=>{events.push(d);return failure('LOG_BUFFER_FULL','log');});
  configured();
  const archive={manifest:{environment:{},missingItems:[],entries:[]},modManifest:{entries:[{name:'private-name',packageStatus:'unavailable'}]}};
  api.inspectFullArchive=async()=>ok(archive);api.inspectMods=async()=>ok({entries:[]});
  control.report=(await flow.preview()).value.environment;
  const before=events.length,ready=await flow.prepare(policy);
  return {before,events,ready,s:flow.inspect()};
 });
 assert.equal(x.before,0);assert.equal(x.ready.ok,true);assert.equal(x.events.length,1);
 assert.equal(x.events[0].counts.sourceOnly,1);assert.ok(!JSON.stringify(x.events).includes('private-name'));
 assert.equal(x.s.environmentReport.logStatus,'LOG_BUFFER_FULL');
});

test('changed target requires renewed consent and restart recovers comparison without executing',async()=>{
 const x=await setup().run(async function(){
  configured();
  const source={contentVerified:true,manifest:{environment:{}},modManifest:{entries:[]}};
  const target={revision:'before',entries:[]};
  control.report=compareCloneEnvironment(host,source,target);
  api.inspectMods=async()=>ok(target);
  api.readCloneImportProtection=async id=>ok({operationId:id,protectionVerified:true,verifiedArchives:{source:{...source,sha256:sourceHash}}});
  const prepared=await flow.prepare(policy);
  target.revision='after';target.entries=[{name:'new'}];
  const denied=await flow.apply(),state=flow.inspect(),before=calls.slice();
  const next=createCloneTransferFlow(host,api,()=>dead);
  const resumed=await next.resume(workflow),reloaded=next.inspect();
  target.revision='after-restart';
  const stopped=await next.apply();
  return {prepared,denied,state,before,resumed,reloaded,stopped,calls};
 });
 assert.ok(x.prepared.ok);assert.equal(x.denied.code,'ENVIRONMENT_CHANGED');assert.equal(x.before.join(),'protect,prepare');
 assert.equal(x.denied.details.stateApplied,false);
 assert.equal(x.stopped.code,'ENVIRONMENT_CHANGED');assert.equal(x.stopped.details.stateApplied,null);
 assert.equal(x.stopped.details.applicationAttempted,false);
 assert.equal(x.state.environmentReport.targetOnly.join(),'new');assert.ok(x.state.canApply);
 assert.ok(x.resumed.ok);assert.equal(x.reloaded.environmentReport.targetRevision,'after');assert.equal(x.calls.join(),'protect,prepare,inspect');
});

test('resumed operation cannot run with a foreign verified source or a cancelled read',async()=>{
 for(const mode of ['foreign','cancel']){
  const e=setup();
  const x=await e.run(mode==='foreign'?async function(){
   configured();await flow.prepare(policy);
   const next=createCloneTransferFlow(host,api,()=>dead);
   api.inspectMods=async()=>ok({revision:'same',entries:[]});
   api.readCloneImportProtection=async id=>ok({operationId:id,protectionVerified:true,
    verifiedArchives:{source:{contentVerified:true,sha256:'f'.repeat(64),manifest:{environment:{}}}}});
   const resumed=await next.resume(workflow),retry=await next.apply();
   return {resumed,retry,calls};
  }:async function(){
   configured();await flow.prepare(policy);
   const next=createCloneTransferFlow(host,api,()=>dead);
   api.inspectMods=async()=>ok({revision:'same',entries:[]});
   api.readCloneImportProtection=async id=>{
    next.cancel();
    return ok({operationId:id,protectionVerified:true,
     verifiedArchives:{source:{contentVerified:true,sha256:sourceHash,manifest:{environment:{}}}}});
   };
   const resumed=await next.resume(workflow),retry=await next.apply();
   return {resumed,retry,calls};
  });
  assert.equal(x.resumed.code,mode==='foreign'?'CLONE_PARTICIPANT_UNVERIFIED':'CANCELLED');
  assert.equal(x.retry.ok,false);
  assert.equal(x.calls.join(),'protect,prepare,inspect');
 }
});
