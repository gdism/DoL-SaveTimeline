const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const settle=()=>new Promise(resolve=>setImmediate(resolve));
function setup(extra={}){
 const nodes=[];
 function createElement(tag){
  const n={tag,dataset:{},style:{},children:[],appendChild(child){this.children.push(child);},
   replaceChildren(){this.children=[];},setAttribute(){},focus(){},addEventListener(k,f){this[k]=f;},querySelectorAll(){return [];}};
  nodes.push(n);return n;
 }
 const bar=createElement('div'),host={document:{createElement,getElementById:()=>bar},crypto:require('node:crypto').webcrypto,AbortController,Blob};
 const context=vm.createContext({defaultRuntimeLogExportBudget:()=>({}),backupContentDescription:()=>'',backupSelectableComponents:()=>[]});
 for(const k of ['ImplicitManager','NativeRestoreUI','CloneContinuationUI','CloneImportUI','CloneFullExportUI','LoadedSlotsUI','FirstExportUI'])context['install'+k]=()=>{};
 for(const name of ['selection','ui'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../src/backup/'+name+'.js'),'utf8'),context);
 const ok=value=>({ok:true,value}),no={ok:false,code:'UNAVAILABLE'},requests=[],released=[];
 const state={revision:'a',change:false,missing:false};
 const api={inspectConnectedRewindExport:()=>no,inspectMods:()=>no,inspectCurrentProgress:()=>{throw Error('no deep inspection in listing');},
  observeOrdinaryCurrent:()=>no,listBackupChoices:()=>api.enumerateSlotRevisions(),listImplicit:()=>ok({entries:[]}),
  enumerateSlotRevisions:()=>ok({backends:[],slots:['1','2'].map(id=>({slotRef:{backend:'idb',kind:'manual',id},status:'observed',revision:state.revision}))}),
  readSlot:async ref=>state.missing&&ref.id==='2'?no:ok({revision:state.revision,text:'body'}),
  prepareFullExport:async request=>{requests.push(request);if(state.change)state.revision='b';return ok({handle:'h',byteCount:42});},
  releaseExport:h=>released.push(h)};
 Object.assign(api,extra);
 let shellHooks;
 context.installAutoBackupShell=(_host,_api,hooks)=>{shellHooks=hooks;return {};};
 context.installBackupUI(host,api);
 const by=id=>nodes.find(n=>n.id==='ab2-backup-'+id);
 return {by,state,requests,released,api,nodes,shellHooks};
}
test('revision change while packing prevents publication and clears old choices after refresh',async()=>{
 const {by,state,released}=setup();by('refresh').click();await settle();by('all').checked=true;by('all').onchange();
 state.change=true;by('main').click();assert.ok(by('all').disabled);await settle();
 assert.deepEqual(released,['h']);assert.match(by('message').textContent,/变更/);
 by('refresh').click();await settle();assert.equal(by('all').checked,false);assert.equal(by('main').disabled,true);
});
test('missing slot requires explicit retry with just retained body and gap',async()=>{
 const {by,state,requests}=setup({prepareIDBRecordCopy:async(ids,signal,listed,allow)=>{
  assert.deepEqual([...ids],[2]);assert.deepEqual([...listed],['a']);
  assert.equal(signal.aborted,false);assert.equal(allow,true);
  return {ok:true,value:{ids:[],graphVerified:false,omitted:[{id:2,code:'IDB_TYPE_UNSUPPORTED'}]}};
 }});by('refresh').click();await settle();by('all').checked=true;by('all').onchange();
 state.missing=true;by('main').click();await settle();assert.equal(requests.length,0);assert.equal(by('partial').hidden,false);
 by('partial').click();await settle();assert.equal(requests.length,1);
 assert.equal(requests[0].missingPolicy,'explicit-partial');assert.equal(requests[0].saves.length,1);
 assert.equal(requests[0].saves[0].slotRef.id,'1');assert.equal('idbCopy' in requests[0],false);
 assert.equal(requests[0].missingItems.length,2);
 assert.deepEqual({...requests[0].missingItems[1]},{kind:'idb-original',ref:'idb:2',code:'IDB_TYPE_UNSUPPORTED'});
 assert.equal(requests[0].missingItems[0].code,'UNAVAILABLE');assert.equal(by('main').textContent,'下载 ZIP');
});

test('failed slot shows the codec reason and path as text without dumping the save', async()=>{
 const {by,api,nodes}=setup();
 api.enumerateSlotRevisions=()=>({ok:true,value:{backends:[],slots:[{slotRef:{backend:'idb',kind:'manual',id:'4'},
  status:'failed',error:{code:'CODEC_UNSUPPORTED_TYPE',details:{reason:'accessor property',path:'$.variables.<mod>',secret:'body'}}}]}});
 by('refresh').click();await settle();
 assert.equal(nodes.find(n=>n.tag==='small'&&n.textContent.includes('CODEC_'))?.textContent,
  'CODEC_UNSUPPORTED_TYPE · accessor property · $.variables.<mod>');
});

test('metadata-only observation is never substituted for a frozen revision',async()=>{
 const {by,api,requests}=setup();
 api.listBackupChoices=()=>({ok:true,value:{backends:[{metadataOnly:true}],slots:[
  {slotRef:{backend:'idb',kind:'manual',id:'1'},status:'observed',revision:'listing',metadataOnly:true}]}});
 api.readListedSlot=async(_,token)=>{assert.equal(token,'listing');return {ok:true,value:{text:'body',revision:'a'}};};
 by('refresh').click();await settle();by('all').checked=true;by('all').onchange();
 by('main').click();await settle();assert.equal(requests[0].saves[0].sourceRevision,'a');
 assert.equal(by('main').textContent,'下载 ZIP');
});

test('external original selection is independent and stale reads cannot enable download',async()=>{
 const pending=[];
 const {nodes,requests}=setup({prepareOriginalFile:(file,o)=>new Promise(resolve=>pending.push({resolve,o}))});
 const by=id=>nodes.find(n=>n.id==='ab2-original-'+id);
 const choose=()=>{by('file').files=[{}];return by('file').change();};
 const a=choose(),b=choose();
 assert.equal(pending[0].o.signal.aborted,true);
 const result={ok:true,value:{receipt:{byteCount:2,sha256:'abc'}}};
 pending[0].resolve(result);await a;assert.equal(by('download').disabled,true);
 pending[1].resolve(result);await b;assert.equal(by('manifest').disabled,false);
 assert.match(by('status').textContent,/2 字节/);
 by('clear').click();assert.equal(by('download').disabled,true);
 assert.equal(requests.length,0);
});

test('selective recheck excludes unrelated slots and releases a stale handle',async()=>{
 const seen=[];
 const {by,released,api}=setup({checkSlotRevision:async(ref,expected)=>{
  seen.push(ref.id);return {ok:true,value:{status:'observed',revision:expected+'changed'}};
 }});
 by('refresh').click();await settle();
 api.enumerateSlotRevisions=()=>{throw Error('unexpected bulk recheck');};
 // Select only one row through its rendered checkbox.
 const item=by('list').children.flatMap(d=>d.children).flatMap(d=>d.children||[]).find(n=>n.dataset?.key==='slot:idb:manual:1');
 item.checked=true;item.onchange();by('main').click();await settle();
 assert.deepEqual(seen,['1']);assert.deepEqual(released,['h']);
});

test('ordinary all rejects a slot body changed while packing even when listing metadata stayed constant',async()=>{
 const {api,by,released}=setup();
 const ref={id:'1',backend:'idb',kind:'manual'};
 api.collectAllNativeSaves=async()=>({ok:true,value:{
  saves:[{kind:'slot',text:'frozen',slotRef:ref,sourceRevision:'before'}],
  counts:{current:0,slots:1,implicit:0}}});
 let checked=0;
 api.checkSlotRevision=async(s,revision)=>{
  assert.equal(s.id,'1');assert.equal(revision,'before');checked++;
  return {ok:true,value:{status:'observed',revision:'after'}};
 };
 by('all-native').click();await settle();
 assert.equal(checked,1);assert.deepEqual(released,['h']);assert.ok(by('main').disabled);
});

test('a cancelled IDB preservation cannot offer a late partial retry',async()=>{
 let finish,signal;
 const {by,state,requests}=setup({prepareIDBRecordCopy:(ids,s)=>new Promise(resolve=>{signal=s;finish=resolve;})});
 by('refresh').click();await settle();by('all').checked=true;by('all').onchange();
 state.missing=true;by('main').click();await settle();
 assert.equal(signal.aborted,false);by('cancel').click();assert.equal(signal.aborted,true);
 finish({ok:true,value:{ids:[],omitted:[{id:2,code:'IDB_TYPE_UNSUPPORTED'}],graphVerified:false}});
 await settle();assert.equal(by('partial').hidden,true);assert.equal(requests.length,0);
 assert.match(by('message').textContent,/已取消/);
});

test('a changed IDB listing while preserving originals stops before partial confirmation',async()=>{
 const {by,state,requests}=setup({prepareIDBRecordCopy:async()=>({
  ok:false,code:'IDB_COPY_FAILED',details:{reason:'槽位 2 的列表信息已变化，请刷新后重新选择'}
 })});
 by('refresh').click();await settle();by('all').checked=true;by('all').onchange();
 state.missing=true;by('main').click();await settle();
 assert.equal(requests.length,0);assert.equal(by('partial').hidden,true);
 assert.match(by('message').textContent,/槽位 2 的列表信息已变化/);
});

test('changed preserved originals release a confirmed partial ZIP before publication',async()=>{
 const {by,state,requests,released}=setup({
  prepareIDBRecordCopy:async()=>({ok:true,value:{ids:[2],graphVerified:true,blob:new Blob(['packet'])}}),
  prepareFullExport:async request=>{
   requests.push(request);
   return {ok:true,value:{handle:'h',manifest:{selection:{idbOriginals:[2]},
    entries:[{kind:'idb-originals',sourceRevision:'frozen'}]}}};
  },
  checkIDBRecordCopy:async(ids,sha)=>{
   assert.deepEqual(ids,[2]);assert.equal(sha,'frozen');return {ok:false,code:'SOURCE_CHANGED'};
  }
 });
 by('refresh').click();await settle();by('all').checked=true;by('all').onchange();
 state.missing=true;by('main').click();await settle();
 assert.equal(requests.length,0);assert.equal(by('partial').hidden,false);
 by('partial').click();await settle();
 assert.equal(requests.length,1);assert.equal(requests[0].idbCopy,'packet');
 assert.equal(requests[0].missingPolicy,'explicit-partial');assert.deepEqual(released,['h']);
 assert.match(by('message').textContent,/变更/);assert.equal(by('partial').hidden,true);
 assert.notEqual(by('main').textContent,'下载 ZIP');
});

function externalUI(extra={}){
 const ui=setup({
  prepareOriginalFile:async file=>({ok:true,value:{blob:file,receipt:{name:file.name,byteCount:file.size,sha256:'bound'}}}),
  createCloneTransfer:()=>({configure:()=>({ok:true}),dispose(){},inspect:()=>({
   admissionBudgets:{budgets:{zipBudget:{maxArchiveBytes:32}}}
  })}),...extra
 });
 const original=id=>ui.nodes.find(n=>n.id==='ab2-original-'+id);
 async function choose(name='data.save'){
  const file=new File(['abc'],name);
  original('file').files=[file];await original('file').change();return file;
 }
 function select(){
  original('include').checked=true;original('include').change();
 }
 return {...ui,original,choose,select};
}

test('only a verified explicitly chosen external save enables an otherwise empty ZIP and replacement releases it',async()=>{
 const {by,original,choose,select,requests,released}=externalUI();
 await choose('x.zip');assert.equal(original('include').disabled,true);
 const file=await choose();
 assert.equal(original('include').checked,false);assert.equal(by('main').disabled,true);
 select();assert.equal(by('main').disabled,false);
 by('main').click();await settle();
 assert.equal(requests[0].externalOriginal,file);assert.equal(requests[0].saves.length,0);
 assert.equal(by('main').textContent,'下载 ZIP');
 await choose('replacement.save');
 assert.deepEqual(released,['h']);assert.equal(by('main').disabled,true);
 assert.equal(original('include').checked,false);
});

test('ordinary all and custom selections keep their external original through explicit retries only',async()=>{
 for(const mode of ['all-native','main']){
  const {by,choose,select,requests,state,original}=externalUI({
   collectAllNativeSaves:async()=>({ok:true,value:{saves:[{kind:'current',text:'body'}],
    missingItems:[{kind:'slot',ref:'idb:2',code:'UNAVAILABLE'}],counts:{current:1,slots:0,implicit:0}}}),
   prepareIDBRecordCopy:async()=>({ok:true,value:{ids:[],omitted:[{id:2,code:'IDB_TYPE_UNSUPPORTED'}]}})
  });
  by('refresh').click();await settle();by('all').checked=true;by('all').onchange();
  state.missing=true;
  const file=await choose();select();by(mode).click();await settle();
  assert.equal(requests.length,0);assert.equal(by('partial').hidden,false);
  original('clear').click();assert.equal(by('partial').hidden,true);
  by('partial').click();await settle();assert.equal(requests.length,0);
  const replacement=await choose('another.save');select();by(mode).click();await settle();
  assert.equal(requests.length,0);assert.equal(by('partial').hidden,false);
  by('partial').click();await settle();
  assert.equal(requests.length,1);assert.equal(requests[0].externalOriginal,replacement);
  assert.notEqual(requests[0].externalOriginal,file);assert.equal(requests[0].saves.length,1);
  assert.equal(requests[0].missingPolicy,'explicit-partial');assert.equal(by('main').textContent,'下载 ZIP');
 }
});

test('clearing a selected external save aborts in-flight packaging and releases late handles',async()=>{
 let finish,signal;
 const {by,original,choose,select,released}=externalUI({
  prepareFullExport:(request,o)=>new Promise(resolve=>{finish=resolve;signal=o.signal;})
 });
 await choose();select();by('main').click();await settle();
 original('clear').click();assert.equal(signal.aborted,true);
 finish({ok:true,value:{handle:'late'}});await settle();
 assert.deepEqual(released,['late']);assert.equal(by('main').disabled,true);
 assert.notEqual(by('main').textContent,'下载 ZIP');
});

test('external extraction rejects excessive ZIPs, failed admission, stale results and cancelled reads',async()=>{
 const pending=[];
 const {original,requests}=externalUI({
  extractExternalOriginal:(bytes,b,o)=>new Promise(resolve=>pending.push({bytes,b,o,resolve}))
 });
 const input=original('zip'),save=original('extract'),clear=original('extract-clear');
 const choose=length=>{input.files=[new File([new Uint8Array(length)],'local.zip')];return input.change();};
 const accepted={ok:true,value:{receipt:{name:'ok.save',byteCount:3,sha256:'bound'}}};
 await choose(33);assert.equal(pending.length,0);assert.equal(save.disabled,true);
 const first=choose(8);await settle();const second=choose(10);await settle();
 assert.equal(pending[0].o.signal.aborted,true);assert.equal(pending[1].bytes.length,10);
 pending[0].resolve(accepted);await first;assert.equal(save.disabled,true);
 pending[1].resolve({ok:false,code:'HASH_MISMATCH'});await second;
 assert.match(original('extract-status').textContent,/HASH_MISMATCH/);assert.equal(save.disabled,true);
 const third=choose(8);await settle();clear.click();pending[2].resolve(accepted);await third;
 assert.equal(save.disabled,true);assert.equal(pending[2].o.signal.aborted,true);
 const last=choose(8);await settle();pending[3].resolve(accepted);await last;
 assert.equal(save.disabled,false);assert.equal(requests.length,0);clear.click();assert.equal(save.disabled,true);
});

test('session failure offers a fresh current-only request, preserves restrictions and refuses broadened receipts',async()=>{
 for(const mode of ['normal','restricted','broader']){
  let captured=0,sessions=0;
  const {by,choose,select,released,requests}=externalUI({
   observeOrdinaryCurrent:()=>({ok:true,value:{historyCount:1}}),
   captureSessionSnapshot:()=>{sessions++;return {ok:false,phase:'capture-session',code:'CODEC_UNSUPPORTED_TYPE',
    details:{reason:'unknown prototype',frameIndex:0,path:'$.moment.variables.NPCName[0]'}};},
   captureOrdinaryCurrent:()=>{captured++;return mode==='restricted'?{ok:false,code:'CAPTURE_RESTRICTED'}:
    {ok:true,value:{text:'fresh'},warnings:[{code:'NATIVE_CLASS_PROJECTED',reason:'prototype loss'}]};},
   prepareFullExport:async q=>{
    requests.push(q);
    const entries=[{kind:'current-save'}];if(mode==='broader')entries.push({kind:'external-original'});
    return {ok:true,value:{handle:'fresh',completion:'complete',byteCount:12,manifest:{
     completion:'complete',requestId:q.requestId,packageVersion:1,coverage:{fullClone:false},
     selection:{saves:[{kind:'current'}],mods:null},continuity:{state:'not-provided'},missingItems:[],entries}}};
   }
  });
  by('refresh').click();await settle();by('all').checked=true;by('all').onchange();await choose();select();
  by('main').click();await settle();
  assert.equal(sessions,1);assert.equal(captured,0);assert.equal(requests.length,0);
  assert.match(by('message').textContent,/capture-session.*NPCName\[0\]/);
  assert.equal(by('partial').hidden,true);assert.equal(by('current-only').hidden,false);
  by('current-only').click();await settle();
  assert.equal(captured,1);assert.equal(sessions,1);assert.equal(by('current-only').hidden,true);
  if(mode==='restricted'){
   assert.equal(requests.length,0);assert.match(by('message').textContent,/CAPTURE_RESTRICTED/);continue;
  }
  assert.equal(requests.length,1);
  assert.deepEqual(JSON.parse(JSON.stringify(requests[0])),{requestId:requests[0].requestId,continuity:null,
    saves:[{kind:'current',text:'fresh'}],mods:null,missingPolicy:'stop',missingItems:[]});
  if(mode==='broader'){
   assert.deepEqual(released,['fresh']);assert.notEqual(by('main').textContent,'下载 ZIP');continue;
  }
  assert.equal(by('main').textContent,'下载 ZIP');
  assert.match(by('message').textContent,/不能用于完整克隆.*prototype loss/);
  assert.match(by('summary').textContent,/仅当前普通/);
 }
});

async function failedSelectedSession(){
 let sessions=0,captures=0;
 const ui=externalUI({
  observeOrdinaryCurrent:()=>({ok:true,value:{historyCount:1}}),
  captureSessionSnapshot:()=>{sessions++;return {ok:false,phase:'capture-session',code:'CODEC_UNSUPPORTED_TYPE',
   details:{reason:'unknown prototype',frameIndex:0,path:'$.moment.variables.NPCName[0]'}};},
  captureOrdinaryCurrent:()=>{captures++;return {ok:true,value:{text:'fresh'}};}
 });
 const {by,choose,select,requests}=ui;
 by('refresh').click();await settle();by('all').checked=true;by('all').onchange();
 const file=await choose();select();by('main').click();await settle();
 const retry=by('without-session');
 assert.equal(retry.hidden,false);assert.equal(by('current-only').hidden,false);
 assert.equal(requests.length,0);assert.equal(sessions,1);assert.equal(captures,0);
 assert.equal(by('all').checked,true);
 return {...ui,file,retry,counts:()=>[sessions,captures]};
}

test('explicit retry removes only the strict session, keeps all other choices and captures anew',async()=>{
 const {by,file,retry,requests,counts}=await failedSelectedSession();
 retry.click();retry.click();await settle();
 assert.deepEqual(counts(),[1,1]);assert.equal(requests.length,1);
 const request=requests[0];assert.equal(request.externalOriginal,file);
 assert.equal('currentSession' in request,false);assert.equal(request.missingPolicy,'stop');
 assert.equal(request.saves[0].text,'fresh');
 assert.deepEqual(Array.from(request.saves,s=>s.slotRef?.id||s.kind),['current','1','2']);
 assert.equal(by('all').indeterminate,true);assert.equal(by('current-only').hidden,true);
 assert.equal(retry.hidden,true);assert.equal(by('main').textContent,'下载 ZIP');
});
test('changing selection, replacing external input or refreshing invalidates the session retry',async()=>{
 for(const action of ['unselect','replace','refresh']){
  const {by,choose,retry,requests,counts}=await failedSelectedSession();
  if(action==='unselect'){by('all').checked=false;by('all').onchange();}
  if(action==='replace')await choose('changed.save');
  if(action==='refresh'){by('refresh').click();await settle();}
  assert.equal(retry.hidden,true);retry.click();await settle();
  assert.deepEqual(counts(),[1,0]);assert.equal(requests.length,0);
 }
});
test('retry cannot bypass a changed source, restrictions, cancellation or post-build recheck',async()=>{
 for(const action of ['restricted','stale','cancel','changedDuringBuild']){
  const {by,retry,api,state,released,requests}=await failedSelectedSession();
  let finish;
  if(action==='restricted')api.captureOrdinaryCurrent=()=>({ok:false,code:'CAPTURE_RESTRICTED'});
  if(action==='stale')state.revision='b';
  if(action==='cancel')api.readSlot=()=>new Promise(resolve=>{finish=resolve;});
  if(action==='changedDuringBuild')state.change=true;
  retry.click();
  if(action==='cancel'){by('cancel').click();finish({ok:true,value:{revision:'a',text:'late'}});}
  await settle();
  assert.equal(requests.length,action==='changedDuringBuild'?1:0);
  if(action==='changedDuringBuild')assert.deepEqual(released,['h']);
  assert.notEqual(by('main').textContent,'下载 ZIP');assert.equal(by('partial').hidden,true);
  assert.equal(retry.hidden,true);
 }
});

test('quiet shell refresh preserves the failed session selection, explicit refresh invalidates it',async()=>{
 const {shellHooks,by,api,retry,counts}=await failedSelectedSession();
 let lists=0;
 api.listBackupChoices=()=>{lists++;return {ok:true,value:{slots:[],backends:[]}};};
 assert.equal(shellHooks.isBusy(),true);
 await shellHooks.refreshQuiet();
 assert.equal(lists,0);assert.equal(by('all').checked,true);
 assert.equal(retry.hidden,false);assert.equal(by('current-only').hidden,false);
 by('refresh').click();await settle();
 assert.equal(lists,1);assert.equal(retry.hidden,true);assert.equal(by('current-only').hidden,true);
 retry.click();assert.deepEqual(counts(),[1,0]);
});

async function warningFixture(mode){
 const warnings=[
  {source:'current',code:'NATIVE_CLASS_PROJECTED',reason:'prototype loss',path:'$.current.mod'},
  {source:'idb:manual:1',code:'NATIVE_ALIAS_PROJECTED',reason:'alias loss',path:'$.slot.outfit'}
 ];
 const ui=setup({
  observeOrdinaryCurrent:()=>({ok:true,value:{historyCount:1}}),
  captureOrdinaryCurrent:()=>({ok:true,value:{text:'current-body'},warnings:[warnings[0]]}),
  collectAllNativeSaves:async()=>({ok:true,value:{saves:[{kind:'current',text:'current-body'}],
   missingItems:[{kind:'slot',ref:'idb:2',code:'UNAVAILABLE'}]},warnings}),
  readSlot:async ref=>mode==='choice'&&ref.id==='2'?{ok:false,code:'UNAVAILABLE'}:
   {ok:true,value:{text:'slot-body',revision:'a'},warnings:ref.id==='1'?[warnings[1]]:[]},
  prepareIDBRecordCopy:async()=>({ok:true,value:{ids:[],omitted:[{id:2,code:'IDB_TYPE_UNSUPPORTED'}]}})
 });
 ui.api.prepareFullExport=async request=>{
  ui.requests.push(request);
  if(mode==='build'&&ui.requests.length<=2)return {ok:false,code:'MISSING_CONTENT',
   details:{missingItems:[{kind:'mod',ref:'missing',code:'UNAVAILABLE'}]}};
  return {ok:true,value:{handle:'zip',byteCount:444,completion:'partial'}};
 };
 ui.by('refresh').click();await settle();
 ui.by('all').checked=true;ui.by('all').onchange();
 ui.by(mode==='all'?'all-native':'main').click();await settle();
 return ui;
}
test('all, custom and repeated builder gaps retain concrete losses before consent and before download only in the UI',async()=>{
 for(const mode of ['all','choice','build']){
  const {by,requests}=await warningFixture(mode);
  const check=()=>{
   const msg=by('message').textContent;
   assert.match(msg,/当前进度 prototype loss \$\.current\.mod/);
   assert.match(msg,/alias loss \$\.slot\.outfit/);
   assert.equal(msg.split('alias loss').length,2);assert.doesNotMatch(msg,/current-body|slot-body/);
  };
  for(let i=0;i<(mode==='build'?2:1);i++){
   assert.equal(by('partial').hidden,false);check();by('partial').click();await settle();
  }
  assert.equal(by('partial').hidden,true);assert.equal(by('main').textContent,'下载 ZIP');check();
  assert.equal(requests.at(-1).missingPolicy,'explicit-partial');
  assert.doesNotMatch(JSON.stringify(requests),/alias loss|prototype loss|slot\.outfit|current\.mod/);
 }
});
test('clearing choices and cancelling late partial preparation cannot carry old warnings into another ZIP',async()=>{
 for(const cancel of [false,true]){
  const {by,api}=await warningFixture('all');
  if(cancel){
   let finish;
   api.prepareFullExport=()=>new Promise(resolve=>{finish=resolve;});
   by('partial').click();await settle();by('cancel').click();
   finish({ok:true,value:{handle:'late'}});await settle();
  }else{by('all').checked=false;by('all').onchange();}
  assert.equal(by('partial').hidden,true);
  assert.doesNotMatch(by('message').textContent,/prototype loss|alias loss|slot\.outfit/);
  api.collectAllNativeSaves=async()=>({ok:true,value:{saves:[{kind:'current',text:'clean'}],
   counts:{current:1,slots:0,implicit:0}}});
  api.prepareFullExport=async()=>({ok:true,value:{handle:'new',completion:'complete',byteCount:42}});
  by('all-native').click();await settle();assert.equal(by('main').textContent,'下载 ZIP');
  assert.doesNotMatch(by('message').textContent,/prototype loss|alias loss|NATIVE_CLASS_PROJECTED|slot\.outfit/);
 }
});
