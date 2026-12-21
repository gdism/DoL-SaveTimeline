const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {timelineFixture}=require('./timeline-fixture.cjs');
function setup(){const e=timelineFixture();for(const f of ['src/rewind/runtime-log-store.js','src/rewind/runtime-diagnostics.js','src/backup/operation-audit.js','src/backup/services.js'])e.evaluate(fs.readFileSync(path.join(__dirname,'..',f),'utf8'));e.evaluate(`var rows=new Map(),writes=0,opens=0,blocked=false,ownedResult=ok({backupId:host.crypto.randomUUID(),committed:true,text:'PRIVATE SAVE BODY',variables:{secret:1}}),logStore={append:async r=>{if(blocked)throw Object.assign(Error('full'),{name:'QuotaExceededError'});writes++;rows.set(r.id,copy(r));return {record:r,transition:null};},read:async id=>copy(rows.get(id)),page:async scope=>({entries:[...rows.values()].filter(r=>r.scope===scope),nextCursor:null}),collect:async(scope,budget,signal,guard)=>{guard();const all=[...rows.values()].filter(r=>r.scope===scope).sort((a,b)=>(a.createdAt+'|'+a.id).localeCompare(b.createdAt+'|'+b.id)),text=all.map(r=>dataTools.stringify(r)+'\\n').join('');return {entries:all.length,text,byteCount:new host.TextEncoder().encode(text).length,indexCoverageVerified:true};}};createRuntimeLogStore=()=>{opens++;return logStore;};var createBackupStore=()=>({}),createBackupRepository=()=>({save:async(r,o)=>o.signal.aborted?failure('CANCELLED','save-implicit'):ownedResult,read:async()=>failure('READ_CONFLICT','read-implicit',{text:'PRIVATE ERROR BODY'})});var svc=createBackupServices(host,'backup-only');`);return e;}

test('backup logger is lazy and preserves exact core results while auditing only whitelisted metadata',async()=>{const e=setup(),r=await e.run(async function(){const before=await svc.save({}),off=svc.inspectRuntimeDiagnostics();svc.enableRuntimeDiagnostics({maxEvents:32,maxBytes:65536});const saved=await svc.save({text:'PRIVATE REQUEST BODY'}),failed=await svc.read('id'),flush=await svc.flushRuntimeDiagnostics(),page=await svc.readRuntimeLogPage({limit:100}),packet=await svc.prepareRuntimeLogJSONL(),download=svc.download('missing');return {same:before===ownedResult&&saved===ownedResult,off,failed,flush,page,packet,download,sync:!(download instanceof Promise),opens,writes};});assert.equal(r.same,true);assert.equal(r.off.value.enabled,false);assert.equal(r.failed.code,'READ_CONFLICT');assert.equal(r.flush.ok,true);assert.equal(r.packet.ok,true);assert.equal(r.packet.value.scope,'backup|'+r.page.value.entries[0].environment.namespace);assert.equal(r.packet.value.entries,5);assert.equal(r.sync,true);assert.equal(r.download.code,'EXPORT_HANDLE_INVALID');assert.equal(r.opens,1);const text=JSON.stringify(r.page);assert.ok(!text.includes('PRIVATE')&&!text.includes('secret')&&!text.includes('variables'));const finished=r.page.value.entries.filter(x=>x.kind==='backup-data-operation-finished');assert.equal(finished.length,2);assert.equal(finished[0].details.facts.committed,true);assert.equal(finished[1].details.code,'READ_CONFLICT');});

test('backup log buffer and storage failures cannot fail saves or discard original events',async()=>{const e=setup(),r=await e.run(async function(){svc.enableRuntimeDiagnostics({maxEvents:2,maxBytes:65536});const saved=await svc.save({}),state=svc.inspectRuntimeDiagnostics();blocked=true;const full=await svc.flushRuntimeDiagnostics(),after=svc.inspectRuntimeDiagnostics();blocked=false;const retry=await svc.flushRuntimeDiagnostics();return {same:saved===ownedResult,state,full,after,retry};});assert.equal(r.same,true);assert.equal(r.state.value.pendingEvents,2);assert.equal(r.state.value.rejectedEvents,1);assert.equal(r.full.code,'QUOTA_EXCEEDED');assert.equal(r.after.value.pendingEvents,2);assert.equal(r.retry.ok,true);});

test('backup diagnostics respects live realtime priority and cancellation without starting a rewind module',async()=>{const e=setup(),r=await e.run(async function(){svc.enableRuntimeDiagnostics({maxEvents:16,maxBytes:65536});host.rewindReadPriority=ok({version:1,realtimeBusy:true});const busy=await svc.flushRuntimeDiagnostics(),read=await svc.prepareRuntimeLogJSONL();host.rewindReadPriority=ok({version:99,realtimeBusy:false});const unknown=await svc.flushRuntimeDiagnostics();host.rewindReadPriority=null;const ac=new host.AbortController();ac.abort();const cancel=await svc.flushRuntimeDiagnostics({signal:ac.signal});const restored=await svc.flushRuntimeDiagnostics();svc.dispose();return {busy,read,unknown,cancel,restored,dead:svc.inspectRuntimeDiagnostics(),late:await svc.prepareRuntimeLogJSONL()};});assert.equal(r.busy.code,'DIAGNOSTICS_DEFERRED');assert.equal(r.read.code,'DIAGNOSTICS_DEFERRED');assert.equal(r.unknown.code,'DIAGNOSTICS_DEFERRED');assert.equal(r.cancel.code,'CANCELLED');assert.equal(r.restored.ok,true);assert.equal(r.dead.code,'MODULE_DISPOSED');assert.equal(r.late.code,'MODULE_DISPOSED');});

test('backup and rewind share storage but never query or export each other scope',async()=>{const e=setup(),r=await e.run(async function(){const rewind=createRuntimeDiagnostics(host,()=>({}),logStore);rewind.enable({maxEvents:16,maxBytes:65536});await rewind.flush();svc.enableRuntimeDiagnostics({maxEvents:16,maxBytes:65536});await svc.flushRuntimeDiagnostics();const b=await svc.prepareRuntimeLogJSONL(),w=await rewind.prepare();return {b,w,namespace:host.Config.saves.id,all:rows.size};});assert.equal(r.b.ok,true);assert.equal(r.w.ok,true);assert.equal(r.b.value.entries,1);assert.equal(r.w.value.entries,1);assert.equal(r.all,2);assert.ok(r.b.value.text.includes('backup|'+r.namespace));assert.ok(!r.b.value.text.includes('rewind|'+r.namespace));assert.ok(!r.w.value.text.includes('backup|'+r.namespace));});

test('slot failures deduplicate until recovery and omit mod keys, expressions and source data',async()=>{
 const r=await setup().run(async function(){
  svc.enableRuntimeDiagnostics({maxEvents:32,maxBytes:65536});
  const slotRef={backend:'idb',kind:'manual',id:'2'};
  const error=failure('CODEC_UNSUPPORTED_TYPE','read-slot',{reason:'unsupported marker PRIVATE()',path:'$.envelope.state.delta[0].variables.PRIVATE.options.maplebirch.DeadwoodReblooms.LongerCombat'});
  const inventory=ok({backends:[{backend:'idb'}],slots:[{slotRef,error}]});
  const same=svc.reportSlotResult('inventory',inventory)===inventory;
  svc.reportSlotResult('inventory',inventory);
  svc.reportSlotResult('inventory',ok({backends:[],slots:[{slotRef}]}));
  svc.reportSlotResult('inventory',inventory);
  await svc.flushRuntimeDiagnostics();
  return {same,events:[...rows.values()].filter(v=>v.kind==='backup-slot-failed')};
 });
 assert.ok(r.same);assert.equal(r.events.length,2);
 assert.equal(r.events[0].details.category,'marker');assert.equal(r.events[0].details.slot,'2');
 assert.match(r.events[0].details.path,/LongerCombat$/);
 assert.doesNotMatch(JSON.stringify(r.events),/PRIVATE/);
});

test('slot and export reporters distinguish baddies/prototype, hash unknown mod keys and log clone/current failures',async()=>{
 const r=await setup().run(async function(){
  svc.enableRuntimeDiagnostics({maxEvents:32,maxBytes:65536});
  const slotRef={backend:'idb',kind:'manual',id:'4'};
  const baddiesErr=failure('SLOT_READ_FAILED','read-slot',{reason:'unsupported baddies path SECRET_EXPR',path:"$.state.history[0].variables.SecretModA['Avery's'].fn"});
  svc.reportSlotResult('selected',baddiesErr,slotRef);
  const cloneErr=failure('CODEC_UNSUPPORTED_TYPE','collect-export-content',{
   reason:'unsupported object prototype SECRET_BODY',cloneExportStage:'collect-confirmed-content',
   cause:{code:'CODEC_UNSUPPORTED_TYPE',phase:'capture-session',frameIndex:3,reason:'unsupported object prototype',path:'$.moment.variables.SecretModB[1].state'}
  });
  const same=svc.reportExportResult('clone-export',cloneErr)===cloneErr;
  svc.reportExportResult('inspect-ordinary-current',cloneErr,{deduplicate:true});
  svc.reportExportResult('inspect-ordinary-current',cloneErr,{deduplicate:true});
  svc.reportExportResult('inspect-ordinary-current',ok({token:'t'}),{deduplicate:true});
  svc.reportExportResult('inspect-ordinary-current',cloneErr,{deduplicate:true});
  await svc.flushRuntimeDiagnostics();
  return {
   same,
   slotEvents:[...rows.values()].filter(v=>v.kind==='backup-slot-failed'),
   exportEvents:[...rows.values()].filter(v=>v.kind==='backup-export-failed')
  };
 });
 assert.equal(r.same,true);
 assert.equal(r.slotEvents.length,1);
 assert.equal(r.slotEvents[0].details.category,'baddies');
 assert.match(r.slotEvents[0].details.path,/^\$\.state\.history\[0\]\.variables\.\*#[0-9a-f]{6}\.\*#[0-9a-f]{6}\.\*#[0-9a-f]{6}$/);
 assert.equal(r.exportEvents.length,3);
 assert.equal(r.exportEvents[0].details.stage,'clone-export');
 assert.equal(r.exportEvents[0].details.cloneExportStage,'collect-confirmed-content');
 assert.equal(r.exportEvents[0].details.phase,'capture-session');
 assert.equal(r.exportEvents[0].details.category,'prototype');
 assert.equal(r.exportEvents[0].details.frameIndex,3);
 assert.match(r.exportEvents[0].details.path,/^\$\.moment\.variables\.\*#[0-9a-f]{6}\[1\]\.state$/);
 assert.doesNotMatch(JSON.stringify(r),/SecretModA|SecretModB|Avery|SECRET_EXPR|SECRET_BODY/);
});
