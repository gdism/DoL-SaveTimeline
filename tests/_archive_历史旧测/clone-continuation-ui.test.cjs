const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{webcrypto}=require('node:crypto');
class Node {
 constructor(tag,doc){this.tagName=tag;this.doc=doc;this.children=[];this.listeners={};this.dataset={};this.value='';this.checked=false;this.disabled=false;this.hidden=false;this.textContent='';}
 appendChild(n){this.children.push(n);n.parent=this;return n;} setAttribute(k,v){this[k]=v;}
 addEventListener(k,f){(this.listeners[k]??=[]).push(f);} removeEventListener(k,f){this.listeners[k]=(this.listeners[k]||[]).filter(x=>x!==f);}
 dispatch(k,event={}){for(const f of this.listeners[k]||[])f({preventDefault(){},stopPropagation(){},...event});}
 click(){if(!this.disabled)this.dispatch('click');} focus(){this.doc.activeElement=this;}
 remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);}
}
function fixture(){
 const doc={createElement(tag){return new Node(tag,this);},getElementById(id){const find=n=>n.id===id?n:n.children.map(find).find(Boolean);return find(this.body);}};doc.body=new Node('body',doc);
 const control={},calls=[],host={document:doc,JSON,AbortController,crypto:webcrypto,TextEncoder,TextDecoder,setTimeout},ctx=vm.createContext({host,control,calls});
 for(const p of ['src/shared/result.js','src/shared/data.js','src/shared/bytes.js','src/shared/history-parameters.js','src/rewind/timeline-repository.js','src/shared/timeline-read-budgets.js','src/shared/live-timeline.js','src/backup/loaded-slots.js','src/backup/clone-admission-budget.js','src/backup/clone-transfer.js','src/backup/clone-target-inventory-ui.js','src/backup/clone-admission-budget-ui.js','src/backup/clone-coverage.js','src/backup/clone-continuation-ui.js'])vm.runInContext(fs.readFileSync(p,'utf8'),ctx);
 vm.runInContext(`
 var id='11111111-1111-4111-8111-111111111111',protection='22222222-2222-4222-8222-222222222222';
 var api={createCloneTransfer:()=>createCloneTransferFlow(host,api,()=>false),
 inspectCloneTargetExtras:async(id,b,o)=>{calls.push('inventory');control.inventorySignal=o.signal;if(control.inventoryWait)await control.inventoryWait;return failure('CLONE_INVENTORY_FAILED','fixture',{reason:'Owned inventory check'});},
 inspectCloneWorkflow:async key=>{calls.push('inspect');if(control.lookupWait)await control.lookupWait;if(control.missing)return failure('CLONE_WORKFLOW_NOT_FOUND','fixture');return ok({head:{phase:control.completed?"state-verified":"prepared",operationId:key,request:{protectionId:protection,budgets:{zipBudget:{maxEntries:4096,maxArchiveBytes:134217728,maxEntryBytes:134217728,maxMs:120000}},loadedArchiveBudget:{maxDepth:8,maxBytes:268435456,maxMs:120000},executionBudget:{maxSteps:200,maxMs:600000,idlePollMs:100}},sourceArchiveSha256:'a'.repeat(64)}});},
 runCloneWorkflow:async(key,o)=>{calls.push('apply');control.entered?.();if(control.applyWait)await control.applyWait;if(control.fail)return failure('RECOVERY_PENDING','fixture',{reason:'Owned failure'});return ok({operationId:key,phase:'state-verified',coreParticipantsVerified:true,continuityPublished:true,fullClone:false});},
 reviseCloneWorkflowExecutionBudget:async(key,b)=>{calls.push('revise');control.budget={...b};if(control.reviseFail)return failure('QUOTA_EXCEEDED','fixture');return ok({operationId:key,executionBudget:b,stateApplied:false,settingsApplied:false,executionBudgetRevised:true});},
 reviseCloneWorkflowAdmissionBudget:async(key,p)=>{calls.push('admission');control.patch=JSON.parse(JSON.stringify(p));if(control.admissionFail)return failure('QUOTA_EXCEEDED','fixture');const name=Object.keys(p)[0];return ok({operationId:key,component:name,budget:p[name],componentBudgetRevised:true,stateApplied:false,settingsApplied:false});},
 reprepareCloneWorkflowCurrent:async key=>{calls.push('reprepare');return ok({operationId:key,newCurrentPreparationVerified:true,stateApplied:false});}};
 var ui=installCloneContinuationUI(host,api,host.document.body);
 `,ctx);
 const by=id=>doc.getElementById('ab2-clone-'+id),flush=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
 async function lookup(){by('open').click();by('operation').value='11111111-1111-4111-8111-111111111111';by('operation').dispatch('input');by('lookup').click();await flush();}
 function confirm(){by('confirm').checked=true;by('confirm').dispatch('change');}
 return {doc,by,flush,lookup,confirm,calls,control,run:s=>vm.runInContext(s,ctx)};
}
test('mount and opening are inert; lookup only inspects and requires fresh confirmation',async()=>{
 const e=fixture();assert.equal(e.by('panel').hidden,true);assert.deepEqual(e.calls,[]);e.by('open').click();assert.deepEqual(e.calls,[]);
 await e.lookup();assert.deepEqual(e.calls,['inspect']);assert.equal(e.by('apply').disabled,true);
 e.by('apply').click();assert.deepEqual(e.calls,['inspect']);e.confirm();e.by('apply').click();e.by('apply').click();await e.flush();
 assert.deepEqual(e.calls,['inspect','apply']);assert.equal(e.by('panel').dataset.phase,'complete');assert.equal(e.by('panel').dataset.fullClone,'false');
 assert.ok(e.by('message').textContent.includes('原生槽位未改写'));
});
test('close/reopen retains operation but removes consent; reprepare cannot apply',async()=>{
 const e=fixture();await e.lookup();e.confirm();e.by('close').click();assert.equal(e.by('panel').hidden,true);e.by('open').click();
 assert.equal(e.by('apply').disabled,true);assert.ok(e.by('panel').dataset.operationId);e.by('reprepare').click();await e.flush();
 assert.deepEqual(e.calls,['inspect','reprepare']);assert.equal(e.by('apply').disabled,true);assert.equal(e.by('panel').dataset.phase,'ready');
});
test('participant failure retains identity and manual retry requires renewed consent',async()=>{
 const e=fixture();await e.lookup();e.control.fail=true;e.confirm();e.by('apply').click();await e.flush();
 assert.equal(e.by('panel').dataset.phase,'pending');assert.ok(e.by('message').textContent.includes('RECOVERY_PENDING'));assert.equal(e.by('apply').disabled,true);
 e.control.fail=false;e.confirm();e.by('apply').click();await e.flush();assert.deepEqual(e.calls,['inspect','apply','apply']);assert.equal(e.by('panel').dataset.phase,'complete');
});
test('closing an in-flight application requests cancellation and retains late real success',async()=>{
 const e=fixture();await e.lookup();let release,entered;
 e.control.applyWait=new Promise(r=>release=r);const started=new Promise(r=>entered=r);e.control.entered=entered;
 e.confirm();e.by('apply').click();await started;e.by('close').click();
 assert.equal(e.by('panel').hidden,false);assert.ok(e.by('message').textContent.includes('已请求取消'));
 release();await e.flush();assert.equal(e.by('panel').dataset.phase,'complete');assert.ok(e.by('message').textContent.includes('真实结果'));
});
test('invalid or missing lookup cannot apply and missing records do not strand the identifier',async()=>{
 const e=fixture();e.by('open').click();e.by('operation').value='<unsafe>';e.by('operation').dispatch('input');e.by('lookup').click();await e.flush();
 assert.deepEqual(e.calls,[]);assert.ok(e.by('message').textContent.includes('REQUEST_INVALID'));
 e.control.missing=true;await e.lookup();assert.equal(e.by('operation').disabled,false);assert.equal(e.by('apply').disabled,true);assert.equal(e.by('panel').dataset.operationId,'');
});
test('dispose removes listeners and late lookup cannot remount or apply',async()=>{
 const e=fixture();let release;e.control.lookupWait=new Promise(r=>release=r);e.by('open').click();e.by('operation').value='11111111-1111-4111-8111-111111111111';e.by('operation').dispatch('input');e.by('lookup').click();
 e.run('ui.dispose()');release();await e.flush();assert.equal(e.by('panel'),undefined);assert.deepEqual(e.calls,['inspect']);
});

test('budget editor loads actual resumed values and saving clears consent without running',async()=>{
 const e=fixture();await e.lookup();assert.equal(e.by('budget-steps').value,'200');assert.equal(e.by('budget-ms').value,'600000');assert.equal(e.by('budget-idle').value,'100');
 e.confirm();e.by('budget-ms').value='700000';e.by('budget-ms').dispatch('input');assert.equal(e.by('apply').disabled,true);
 e.by('budget-save').click();await e.flush();assert.deepEqual(e.calls,['inspect','revise']);assert.equal(e.control.budget.maxMs,700000);
 assert.equal(e.by('budget-ms').value,'700000');assert.equal(e.by('apply').disabled,true);
 e.confirm();e.by('apply').click();await e.flush();assert.deepEqual(e.calls,['inspect','revise','apply']);
});
test('invalid budget does no IO and failed save cannot claim success or trigger recovery',async()=>{
 const e=fixture();await e.lookup();e.by('budget-steps').value='0';e.by('budget-save').click();await e.flush();assert.deepEqual(e.calls,['inspect']);assert.ok(e.by('message').textContent.includes('REQUEST_INVALID'));
 e.by('budget-steps').value='201';e.control.reviseFail=true;e.by('budget-save').click();await e.flush();
 assert.deepEqual(e.calls,['inspect','revise']);assert.ok(e.by('message').textContent.includes('QUOTA_EXCEEDED'));assert.equal(e.by('apply').disabled,true);
});

test('component budget UI reads existing limits and saving clears consent without restoring',async()=>{const e=fixture();await e.lookup();assert.equal(e.by('admission-zipBudget-maxEntries').value,'4096');e.confirm();const input=e.by('admission-zipBudget-maxMs');input.value='130000';input.oninput();assert.equal(e.by('apply').disabled,true);e.by('admission-save').click();await e.flush();assert.deepEqual(e.calls,['inspect','admission']);assert.equal(e.control.patch.zipBudget.maxMs,130000);assert.equal(e.by('apply').disabled,true);assert.ok(e.by('message').textContent.includes('尚未继续恢复'));e.confirm();e.by('apply').click();await e.flush();assert.deepEqual(e.calls,['inspect','admission','apply']);});
test('component selector keeps missing values blank, invalid input does not call participant and failure preserves operation',async()=>{const e=fixture();await e.lookup();const selector=e.by('admission-group');selector.value='workingSlotBudget';selector.dispatch('change');assert.equal(e.by('admission-workingSlotBudget-maxEntries').value,'');e.by('admission-save').click();await e.flush();assert.deepEqual(e.calls,['inspect']);assert.ok(e.by('message').textContent.includes('REQUEST_INVALID'));for(const [key,value]of Object.entries({maxEntries:4096,maxBytes:134217728,maxMs:120000}))e.by('admission-workingSlotBudget-'+key).value=String(value);e.control.admissionFail=true;e.by('admission-save').click();await e.flush();assert.deepEqual(e.calls,['inspect','admission']);assert.ok(e.by('panel').dataset.operationId);assert.equal(e.by('apply').disabled,true);assert.ok(e.by('message').textContent.includes('QUOTA_EXCEEDED'));});

test('existing-operation inventory clears consent and close requests cancellation without starting continuation',async()=>{
 const e=fixture();await e.lookup();e.confirm();assert.equal(e.by('apply').disabled,false);let release;e.control.inventoryWait=new Promise(r=>release=r);e.by('inventory-read').click();assert.equal(e.by('confirm').checked,false);assert.equal(e.by('apply').disabled,true);e.by('close').click();assert.equal(e.control.inventorySignal.aborted,true);release();await e.flush();assert.deepEqual(e.calls,['inspect','inventory']);assert.ok(e.by('panel').dataset.operationId);assert.equal(e.by('apply').disabled,true);
});

test('verified history does not reapply; session undo requires new consent and a verified receipt',async()=>{
 const e=fixture();e.control.completed=true;
 e.run(`api.prepareCloneSessionUndo=async()=>{calls.push('protect');return ok({operationId:'undo',targetSha256:'target'});};
 api.applySessionRestore=async()=>{calls.push('undo');return ok({targetSha256:'target',receiptVerified:true,stateApplied:true});};
 api.releaseSafetyPreparation=()=>calls.push('release')`);
 await e.lookup();assert.ok(e.by('confirm').disabled);
 e.by('undo-prepare').click();await e.flush();assert.ok(e.by('undo-apply').disabled);
 e.by('close').click();assert.deepEqual(e.calls,['inspect','protect','release']);
 e.by('open').click();e.by('undo-prepare').click();await e.flush();
 e.by('undo-confirm').checked=true;e.by('undo-confirm').dispatch('change');
 e.by('undo-apply').click();await e.flush();
 assert.match(e.by('undo-message').textContent,/已核验会话撤回/);assert.equal(e.calls.join(),'inspect,protect,release,protect,undo,release');
});

test('pending operation lookup is read only and an uncertain undo does not claim compensation',async()=>{
 const e=fixture();e.control.completed=true;
 e.run(`api.prepareCloneSessionUndo=async()=>ok({operationId:'undo',targetSha256:'target'});
 api.applySessionRestore=async()=>failure('RECOVERY_PENDING','apply',{stateApplied:null,applicationAttempted:true});
 api.releaseSafetyPreparation=()=>calls.push('release');
 api.inspectPendingRecovery=async()=>ok({pending:[{operationId:'undo',phase:'recovery-pending',module:'backup'}]});`);
 await e.lookup();e.by('undo-prepare').click();await e.flush();e.by('undo-confirm').checked=true;e.by('undo-confirm').dispatch('change');
 e.by('undo-apply').click();await e.flush();
 assert.match(e.by('undo-message').textContent,/待核验.*undo/);
 assert.doesNotMatch(e.by('undo-message').textContent,/已核验补偿/);
 e.by('pending').click();await e.flush();assert.match(e.by('pending-result').textContent,/recovery-pending.*undo/);
 assert.equal(e.calls.join(),'inspect,release');
});
