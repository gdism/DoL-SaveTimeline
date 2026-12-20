const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{webcrypto}=require('node:crypto');
function fixture(){
 const calls=[],control={},ctx=vm.createContext({host:{JSON,AbortController,crypto:webcrypto},calls,control});
 for(const p of ['src/shared/result.js','src/shared/data.js','src/backup/clone-coverage.js','src/backup/content-catalog.js','src/backup/clone-export.js','src/backup/clone-full-export-ui.js'])vm.runInContext(fs.readFileSync(p,'utf8'),ctx);
 vm.runInContext(`var config={budgets:{attachmentBudgets:{explicit:true},liveTimelineBudgets:{explicit:true},runtimeLogBudget:{maxEntries:20000,maxBytes:16777216}},loadedArchiveBudget:{maxDepth:8}};
 var api={prepareCloneContentExport:async(request,o)=>{calls.push('prepare');control.request=request;control.started?.();if(control.wait)await control.wait;if(control.fail)return failure('MISSING_ITEMS','fixture',{missingItems:[{name:'owned'}]});
 return ok({handle:'owned-handle',filename:'owned.zip',sha256:'a'.repeat(64),byteCount:100,completion:control.partial?'partial':'complete',manifest:{requestId:request.requestId},cloneContentExport:{selectionForced:true,pendingLogsIncluded:true,completion:'complete',missingItems:[]}});},
 requestExportDownload:h=>{calls.push('download');if(control.downloadFail)return failure('DOWNLOAD_BLOCKED','fixture');return ok({status:'download-requested',diskConfirmed:false,sha256:'a'.repeat(64)});},releaseExport:h=>{calls.push('release:'+h);return ok({released:true});}};
 var flow=createCloneFullExportFlow(host,api);`,ctx);
 return {calls,control,run:s=>vm.runInContext(s,ctx)};
}
test('ready state reports lossy conversions before download without exposing arbitrary warning text',async()=>{
 const e=fixture();
 const r=await e.run(`(async()=>{
  const original=api.prepareCloneContentExport;
  api.prepareCloneContentExport=async(...args)=>({...await original(...args),
   warnings:[{code:'NATIVE_ARRAY_PROJECTED',reason:'secret'},{code:'NATIVE_ALIAS_PROJECTED'},{code:'NATIVE_HIDDEN_PROJECTED'}]});
  await flow.prepare(config);
  return flow.inspect().result;
 })()`);
 assert.match(r.value.conversionNotice,/数组空位/);
 assert.match(r.value.conversionNotice,/共享引用/);
 assert.match(r.value.conversionNotice,/非枚举自有字段/);
 assert.doesNotMatch(r.value.conversionNotice,/secret/);
});
test('full export freezes parameters; preparation cannot download and success requires independent click',{timeout:5000},async()=>{
 const e=fixture();const pending=e.run('var p=flow.prepare(config);config.budgets.runtimeLogBudget.maxEntries=1;p');const r=await pending;
 assert.equal(r.ok,true);assert.equal(e.control.request.runtimeLogBudget.maxEntries,20000);assert.deepEqual(e.calls,['prepare']);
 assert.equal(e.run('flow.inspect().canDownload'),true);assert.equal(e.run('flow.download()').value.diskConfirmed,false);assert.deepEqual(e.calls,['prepare','download']);
});
test('missing or partial result never enables a smaller full download and releases unverified handle',{timeout:5000},async()=>{
 const e=fixture();e.control.fail=true;assert.equal((await e.run('flow.prepare(config)')).code,'MISSING_ITEMS');assert.equal(e.run('flow.inspect().canDownload'),false);
 e.control.fail=false;e.control.partial=true;assert.equal((await e.run('flow.prepare(config)')).code,'EXPORT_PREPARATION_UNVERIFIED');assert.deepEqual(e.calls,['prepare','prepare','release:owned-handle']);assert.equal(e.run('flow.download()').ok,false);
});
test('late cancelled successful preparation releases once and never initiates download',{timeout:5000},async()=>{
 const e=fixture();let release,started;e.control.wait=new Promise(r=>release=r);const entered=new Promise(r=>started=r);e.control.started=started;
 const p=e.run('flow.prepare(config)');await entered;e.run('flow.cancel()');release();const result=await p;
 assert.equal(result.code,'CANCELLED');assert.deepEqual(e.calls,['prepare','release:owned-handle']);assert.equal(e.run('flow.inspect().canDownload'),false);
});
test('blocked download retains prepared handle for manual retry without recollecting',{timeout:5000},async()=>{
 const e=fixture();await e.run('flow.prepare(config)');e.control.downloadFail=true;assert.equal(e.run('flow.download()').code,'DOWNLOAD_BLOCKED');
 assert.equal(e.run('flow.inspect().canDownload'),true);e.control.downloadFail=false;assert.equal(e.run('flow.download()').ok,true);assert.deepEqual(e.calls,['prepare','download','download']);
});
test('getters do not execute, duplicate prepare is refused and disposal releases a late result',{timeout:5000},async()=>{
 const e=fixture();const bad=await e.run('var effects=0;flow.prepare({get budgets(){effects++;return {};}})');assert.equal(bad.ok,false);assert.equal(e.run('effects'),0);assert.deepEqual(e.calls,[]);
 let release,started;e.control.wait=new Promise(r=>release=r);const entered=new Promise(r=>started=r);e.control.started=started;
 const p=e.run('flow.prepare(config)');await entered;assert.equal((await e.run('flow.prepare(config)')).code,'OPERATION_BUSY');e.run('flow.dispose()');release();assert.equal((await p).code,'CANCELLED');assert.deepEqual(e.calls,['prepare','release:owned-handle']);
});

test('prepared and download inspection retain owned physical scope for truthful player summary',async()=>{const e=fixture(),r=await e.run(`(async()=>{const original=api.prepareCloneContentExport;api.prepareCloneContentExport=async(...args)=>{const r=await original(...args);r.value.cloneContentExport.physicalAttachmentCoverage={scope:'all-physical-sidecar-payload-rows',sidecarRows:1,localOperationReceiptsExcluded:0,counts:{bound:0,staged:0,unbound:0,orphan:1,pendingNormalRecords:0,pendingWithoutSidecar:0}};return r;};await flow.prepare(config);const first=flow.inspect();first.prepared.physicalAttachmentCoverage.counts.orphan=0;flow.download();return {current:flow.inspect()};})()`);assert.equal(r.current.prepared.physicalAttachmentCoverage.counts.orphan,1);assert.equal(r.current.phase,'download-requested');});

test('separate saved-only offer requires restriction or failed rewind coverage',()=>{
 const e=fixture();
 for(const [code,expected] of [['CAPTURE_RESTRICTED','current'],['REWIND_DATA_UNAVAILABLE','rewind'],['CANCELLED',null],['SOURCE_CHANGED',null],['PRESENCE_BLOCKED',null]])
  assert.equal(e.run("savedOnlyReason({ok:false,code:'"+code+"'})"),expected);
 assert.equal(e.run("savedOnlyReason({ok:false,code:'PRESENCE_BLOCKED',details:{rewindProbeFailed:true}})"),'rewind');
});

test('full export UI surfaces failing stage, frame index and sanitized path from nested cause',async()=>{
 const e=fixture();
 const msg=await e.run(`(async()=>{
  function node(tag){const el={tag,id:'',hidden:false,disabled:false,textContent:'',dataset:{},children:[],listeners:{},attributes:{},
   appendChild(c){this.children.push(c);return c;},setAttribute(k,v){this.attributes[k]=String(v);},
   addEventListener(t,f){(this.listeners[t]||=[]).push(f);},removeEventListener(){},remove(){},focus(){},
   click(){for(const f of this.listeners.click||[])f();}};return el;}
  const parent=node('div');
  host.document={createElement:node};
  globalThis.createCloneImportParameterForm=()=>({read:()=>ok({configuration:config}),setDisabled(){},dispose(){}});
  api.prepareCloneContentExport=async()=>failure('CODEC_UNSUPPORTED_TYPE','collect-export-content',{
   reason:'unsupported object prototype',cloneExportStage:'collect-confirmed-content',
   cause:{code:'CODEC_UNSUPPORTED_TYPE',phase:'capture-session',frameIndex:2,reason:'unsupported object prototype',path:'$.moment.variables.modThing.obj'}
  });
  let offers=0;
  const ui=installCloneFullExportUI(host,api,parent,null,()=>offers++);
  ui.open(true);
  for(let i=0;i<5;i++)await Promise.resolve();
  function findById(n,id){if(n.id===id)return n;for(const c of n.children){const h=findById(c,id);if(h)return h;}return null;}
  const text=findById(parent,'ab2-full-export-message').textContent;
  const action=findById(parent,'ab2-full-export-current-only');
  if(action.hidden||offers||!findById(parent,'ab2-full-export-download').disabled)
   throw Error('Unexpected automatic fallback or missing independent action');
  action.click();if(offers!==1)throw Error('Missing explicit callback');
  ui.dispose();
  return text;
 })()`);
 assert.match(msg,/CODEC_UNSUPPORTED_TYPE/);
 assert.match(msg,/unsupported object prototype/);
 assert.match(msg,/阶段：capture-session/);
 assert.match(msg,/第 2 帧/);
 assert.match(msg,/位置：\$\.moment\.variables\.modThing\.obj/);
});
