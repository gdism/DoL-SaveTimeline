const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{webcrypto}=require('node:crypto');
class Element {
 constructor(tag,doc){this.tagName=tag;this.doc=doc;this.children=[];this.listeners={};this.dataset={};this.value='';this.checked=false;this.disabled=false;this.hidden=false;this.textContent='';}
 appendChild(n){this.children.push(n);n.parent=this;return n;}setAttribute(k,v){this[k]=v;}
 addEventListener(k,f){(this.listeners[k]??=[]).push(f);}removeEventListener(k,f){this.listeners[k]=(this.listeners[k]||[]).filter(x=>x!==f);}
 dispatch(k,e={}){for(const f of this.listeners[k]||[])f({preventDefault(){},stopPropagation(){},...e});}click(){if(!this.disabled)this.dispatch('click');}
 focus(){this.doc.activeElement=this;}remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);}
}
function fixture(){
 const doc={createElement(tag){return new Element(tag,this);},all(){const a=[];function walk(n){a.push(n);n.children.forEach(walk);}walk(this.body);return a;},getElementById(id){return this.all().find(n=>n.id===id);}};doc.body=new Element('body',doc);
 const calls=[],control={},ctx=vm.createContext({host:{document:doc,JSON,AbortController,crypto:webcrypto,TextEncoder,TextDecoder,setTimeout},calls,control});
 for(const p of ['src/shared/result.js','src/shared/data.js','src/shared/bytes.js','src/backup/loaded-slots.js','src/shared/history-parameters.js','src/rewind/timeline-repository.js','src/shared/timeline-read-budgets.js','src/shared/live-timeline.js','src/backup/clone-transfer.js','src/backup/clone-target-inventory-ui.js','src/backup/clone-coverage.js','src/backup/clone-import-ui.js'])vm.runInContext(fs.readFileSync(p,'utf8'),ctx);
 vm.runInContext(`var id='11111111-1111-4111-8111-111111111111',protection='22222222-2222-4222-8222-222222222222',liveFlow;
 var api={createCloneTransfer:()=>liveFlow=createCloneTransferFlow(host,api,()=>false),
 inspectCloneTargetExtras:async(id,b,o)=>{calls.push('inventory');control.inventorySignal=o.signal;if(control.inventoryWait)await control.inventoryWait;return failure('CLONE_INVENTORY_FAILED','fixture',{reason:'Owned inventory check'});},
 prepareCloneImportProtection:async(v,s,b,o)=>{calls.push('protect');control.budgets=b;if(control.wait)await control.wait;return ok({operationId:protection,phase:'protection-ready',supportedTargetContentProtected:true,sourceArchiveSha256:s.archiveSha256,stateApplied:false});},
 prepareCloneWorkflow:async r=>{calls.push('prepare');control.request=r;return ok({operationId:id,phase:'prepared',journalWritten:true,stateApplied:false});},
 runCloneWorkflow:async id=>{calls.push('apply');return ok({operationId:id,phase:'state-verified',coreParticipantsVerified:true,continuityPublished:true});}};
 var ui=installCloneImportUI(host,api,host.document.body);`,ctx);
 const run=s=>vm.runInContext(s,ctx),by=id=>doc.getElementById('ab2-import-'+id),fields=()=>doc.all().filter(n=>n.dataset.cloneBudget);
 async function settled(){for(let n=0;n<500;n++){await new Promise(r=>setTimeout(r,1));if(by('panel').dataset.active==='false')return;}throw Error('UI fixture did not settle');}
 async function selected(){by('open').click();by('file').files=[{name:'owned.zip',size:3,arrayBuffer:async()=>new Uint8Array([1,2,3]).buffer}];by('file').dispatch('change');await settled();}
 function configure(){for(const n of fields())if(n.value==='')n.value='1';by('extras').value='keep';by('extras').dispatch('change');by('collision').checked=true;by('collision').dispatch('change');}
 return {doc,run,by,fields,selected,settled,configure,calls,control};
}
test('new file UI is inert with complete finite defaults and still requires explicit policy',async()=>{
 const e=fixture();assert.deepEqual(e.calls,[]);assert.equal(e.fields().length,0);e.by('open').click();
 const a=e.fields();assert.ok(a.length>40);assert.ok(a.every(n=>n.value!==''));assert.deepEqual(e.calls,[]);
 assert.equal(a.find(n=>n.dataset.cloneBudget==='executionBudget.maxSteps').value,'200');
 assert.equal(a.find(n=>n.dataset.cloneBudget==='budgets.runtimeLogBudget.maxBytes').value,'16');
 assert.equal(a.find(n=>n.dataset.cloneBudget==='loadedArchiveBudget.maxDepth').value,'8');assert.equal(a.find(n=>n.dataset.cloneBudget==='loadedArchiveBudget.maxMs').value,'120');assert.equal(a.find(n=>n.dataset.cloneBudget==='loadedArchiveBudget.maxBytes').value,'256');
 assert.equal(a.find(n=>n.dataset.cloneBudget==='budgets.loadedSaveBudget.maxEntries').value,'4096');assert.equal(a.find(n=>n.dataset.cloneBudget==='budgets.loadedSaveBudget.maxBytes').value,'256');assert.equal(a.find(n=>n.dataset.cloneBudget==='budgets.loadedSaveBudget.maxMs').value,'120');
 await e.selected();e.by('extras').value='keep';e.by('extras').dispatch('change');e.by('collision').checked=true;e.by('collision').dispatch('change');
 assert.deepEqual(e.calls,[]);assert.equal(e.by('prepare').disabled,false);
});
test('file selection and protection cannot apply; explicit supported policy and separate confirmation required',async()=>{
 const e=fixture();await e.selected();assert.equal(e.by('prepare').disabled,true);e.configure();e.by('prepare').click();await e.settled();
 assert.deepEqual(e.calls,['protect','prepare']);assert.equal(e.by('panel').dataset.phase,'ready');assert.equal(e.by('apply').disabled,true);
 e.by('apply').click();assert.deepEqual(e.calls,['protect','prepare']);e.by('confirm').checked=true;e.by('confirm').dispatch('change');e.by('apply').click();await e.settled();
 assert.deepEqual(e.calls,['protect','prepare','apply']);assert.equal(e.by('panel').dataset.phase,'complete');assert.equal(e.by('panel').dataset.fullClone,'false');
});
test('closing ready file import retains protection/operation and clears consent',async()=>{
 const e=fixture();await e.selected();e.configure();e.by('prepare').click();await e.settled();
 e.by('confirm').checked=true;e.by('confirm').dispatch('change');e.by('close').click();e.by('open').click();
 assert.equal(e.by('apply').disabled,true);assert.ok(e.by('panel').dataset.operationId);assert.deepEqual(e.calls,['protect','prepare']);
});
test('file reader rejects oversized and mismatched files before selection, no protection calls',async()=>{
 const e=fixture(),result=await e.run(`(async()=>{let reads=0;const flow=api.createCloneTransfer(),reader=createCloneFileReader(host,flow,()=>2);
 const large=await reader.select({size:3,name:'big.zip',arrayBuffer:()=>{reads++;}}),bad=await reader.select({size:2,name:'bad.zip',arrayBuffer:async()=>new ArrayBuffer(1)});
 return {large,bad,reads,state:flow.inspect()};})()`);
 assert.equal(result.large.code,'REQUEST_INVALID');assert.equal(result.reads,0);assert.equal(result.bad.code,'FILE_READ_FAILED');assert.equal(result.state.selection,null);assert.deepEqual(e.calls,[]);
});
test('late file read, cancel and dispose cannot replace a newer selection or start any import',async()=>{
 const e=fixture(),r=await e.run(`(async()=>{let release;const f=api.createCloneTransfer(),reader=createCloneFileReader(host,f,()=>100);
 const old=reader.select({size:1,name:'old.zip',arrayBuffer:()=>new Promise(r=>release=r)});await reader.select({size:1,name:'new.zip',arrayBuffer:async()=>new Uint8Array([2]).buffer});release(new Uint8Array([1]).buffer);
 const late=await old,state=f.inspect();reader.cancel();const clear=f.inspect();reader.dispose();const refused=await reader.select({size:1,name:'after.zip',arrayBuffer:async()=>new Uint8Array([3]).buffer});return {late,state,clear,refused};})()`);
 assert.equal(r.late.code,'CANCELLED');assert.equal(r.state.selection.name,'new.zip');assert.equal(r.clear.selection,null);assert.equal(r.refused.code,'MODULE_DISPOSED');assert.deepEqual(e.calls,[]);
});

test('only attachment frozen tables receive confirmed numeric prefills',()=>{const e=fixture();e.by('open').click();const fields=e.fields(),find=p=>fields.find(n=>n.dataset.cloneBudget===p);assert.equal(find('budgets.attachmentBudgets.snapshot.maxRecords').value,'100000');assert.equal(find('budgets.attachmentBudgets.snapshot.maxTableEncodedBytes').value,'256');assert.equal(find('budgets.attachmentBudgets.snapshot.maxMs').value,'120');assert.equal(find('budgets.liveTimelineBudgets.snapshot.maxRecords').value,'100000');});

test('editable working slot defaults are displayed with independent units',()=>{const e=fixture();e.by('open').click();const find=p=>e.fields().find(n=>n.dataset.cloneBudget===p);assert.equal(find('budgets.workingSlotBudget.maxEntries').value,'4096');assert.equal(find('budgets.workingSlotBudget.maxBytes').value,'128');assert.equal(find('budgets.workingSlotBudget.maxMs').value,'120');});

test('attachment cutoff prefills remain isolated from live-library frontier',()=>{const e=fixture();e.by('open').click();const find=p=>e.fields().find(n=>n.dataset.cloneBudget===p);assert.equal(find('budgets.attachmentBudgets.frontier.maxQueues').value,'1000');assert.equal(find('budgets.attachmentBudgets.frontier.maxPendingNodes').value,'10000');assert.equal(find('budgets.attachmentBudgets.frontier.maxMs').value,'120');assert.equal(find('budgets.liveTimelineBudgets.frontier.maxQueues').value,'1000');});

test('attachment audit numeric defaults use explicit display units without filling live-library fields',()=>{const e=fixture();e.by('open').click();const find=p=>e.fields().find(n=>n.dataset.cloneBudget===p);assert.equal(find('budgets.attachmentBudgets.audit.maxReads').value,'200000');assert.equal(find('budgets.attachmentBudgets.audit.maxPayloadBytes').value,'256');assert.equal(find('budgets.attachmentBudgets.audit.maxMs').value,'120');assert.equal(find('budgets.liveTimelineBudgets.audit.maxReads').value,'200000');});

test('attachment compression defaults show independent MiB and seconds fields',()=>{const e=fixture();e.by('open').click();const find=p=>e.fields().find(n=>n.dataset.cloneBudget===p);assert.equal(find('budgets.attachmentBudgets.compression.maxExpandedBytes').value,'256');assert.equal(find('budgets.attachmentBudgets.compression.maxCompressedBytes').value,'256');assert.equal(find('budgets.attachmentBudgets.compression.maxMs').value,'120');assert.equal(find('budgets.liveTimelineBudgets.compression.maxMs').value,'120');});

test('binding defaults display exact text character counts and seconds',()=>{const e=fixture();e.by('open').click();const find=p=>e.fields().find(n=>n.dataset.cloneBudget===p);assert.equal(find('budgets.attachmentBudgets.binding.maxNormalChars').value,'8388608');assert.equal(find('budgets.attachmentBudgets.binding.maxChainChars').value,'536870912');assert.equal(find('budgets.attachmentBudgets.binding.maxMs').value,'120');});

test('attachment envelope prefills chosen finite defaults with seconds conversion',()=>{const e=fixture();e.by('open').click();const find=p=>e.fields().find(n=>n.dataset.cloneBudget===p);assert.equal(find('budgets.attachmentBudgets.envelope.maxChars').value,'536870912');assert.equal(find('budgets.attachmentBudgets.envelope.maxMs').value,'300');assert.equal(find('budgets.liveTimelineBudgets.envelope.maxMs').value,'300');});

test('all new-operation live inputs have finite editable defaults without replacing explicit policy',async()=>{const e=fixture();await e.selected();const fields=e.fields().filter(n=>n.dataset.cloneBudget.startsWith('budgets.liveTimelineBudgets.'));assert.equal(fields.length,14);assert.ok(fields.every(n=>n.value!==''));assert.equal(e.by('prepare').disabled,true);assert.deepEqual(e.calls,[]);});

test('file import inventory clears application consent and its cancel button aborts only the readonly lookup',async()=>{
 const e=fixture();await e.selected();e.configure();e.by('prepare').click();await e.settled();e.by('confirm').checked=true;e.by('confirm').dispatch('change');assert.equal(e.by('apply').disabled,false);
 let release;e.control.inventoryWait=new Promise(r=>release=r);e.by('inventory-read').click();assert.equal(e.by('confirm').checked,false);assert.equal(e.by('apply').disabled,true);assert.equal(e.by('inventory').dataset.phase,'reading');e.by('cancel').click();assert.equal(e.control.inventorySignal.aborted,true);release();await e.settled();assert.deepEqual(e.calls,['protect','prepare','inventory']);assert.ok(e.by('panel').dataset.operationId);assert.equal(e.by('apply').disabled,true);assert.notEqual(e.by('inventory').dataset.phase,'complete');
});

test('partial review requires a separate checkbox and confirmation without clone execution',async()=>{
 const f=fixture();await f.selected();
 f.run(`api.inspectPartialArchive=async()=>ok({sha256:'a'.repeat(64),problems:[],missingItems:[],saves:[{entryId:id,kind:'current'}]});
 api.importPartialSaves=async(bytes,q)=>{calls.push(q.entryIds[0]);return ok({added:1});};`);
 f.fields().find(n=>n.dataset.cloneBudget==='executionBudget.maxSteps').value='';
 f.by('partial-preview').click();await f.settled();
 f.by('cancel').click();assert.equal(f.by('partial-confirm').hidden,true);
 f.by('partial-preview').click();await f.settled();
 assert.equal(f.by('partial-confirm').disabled,true);
 const box=f.doc.all().find(n=>n.value==='11111111-1111-4111-8111-111111111111');
 assert.ok(box,f.by('message').textContent);box.checked=true;
 f.by('panel').dispatch('change',{target:box});
 f.by('partial-confirm').click();await f.settled();
 assert.deepEqual(f.calls,[box.value]);assert.equal(f.by('partial-confirm').hidden,true);
});

test('switching from partial review to protection allows cancellation in one click',async()=>{
 const f=fixture();await f.selected();f.configure();
 f.run(`api.inspectPartialArchive=async()=>ok({sha256:'a'.repeat(64),problems:[],missingItems:[],saves:[{entryId:id,kind:'current'}]});
 api.prepareCloneImportProtection=async(v,s,b,o)=>{control.signal=o.signal;return new Promise(resolve=>control.release=()=>resolve(failure('CANCELLED','fixture')));};`);
 f.by('partial-preview').click();await f.settled();
 f.by('prepare').click();
 for(let i=0;i<100&&!f.control.signal;i++)await new Promise(r=>setTimeout(r,5));
 f.by('cancel').click();f.control.release();await f.settled();
 assert.equal(f.control.signal.aborted,true);
});
