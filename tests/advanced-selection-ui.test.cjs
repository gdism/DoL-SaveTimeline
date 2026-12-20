const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const settle=()=>new Promise(resolve=>setImmediate(resolve));
function setup(extra={}){
 const nodes=[];
 function createElement(tag){
  const n={tag,dataset:{},style:{},children:[],appendChild(child){this.children.push(child);},
   replaceChildren(){this.children=[];},setAttribute(){},focus(){},addEventListener(k,f){this[k]=f;},querySelectorAll(){return [];}};
  nodes.push(n);return n;
 }
 const bar=createElement('div'),host={document:{createElement,getElementById:()=>bar},crypto:require('node:crypto').webcrypto,AbortController};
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
 context.installBackupUI(host,api);
 const by=id=>nodes.find(n=>n.id==='ab2-backup-'+id);
 return {by,state,requests,released,api,nodes};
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
