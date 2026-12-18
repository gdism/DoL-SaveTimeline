const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const settle=()=>new Promise(resolve=>setImmediate(resolve));
function setup(){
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
 const api={inspectConnectedRewindExport:()=>no,inspectMods:()=>no,inspectCurrentProgress:()=>no,listImplicit:()=>ok({entries:[]}),
  enumerateSlotRevisions:()=>ok({backends:[],slots:['1','2'].map(id=>({slotRef:{backend:'idb',kind:'manual',id},status:'observed',revision:state.revision}))}),
  readSlot:async ref=>state.missing&&ref.id==='2'?no:ok({revision:state.revision,text:'body'}),
  prepareFullExport:async request=>{requests.push(request);if(state.change)state.revision='b';return ok({handle:'h',byteCount:42});},
  releaseExport:h=>released.push(h)};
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
 const {by,state,requests}=setup();by('refresh').click();await settle();by('all').checked=true;by('all').onchange();
 state.missing=true;by('main').click();await settle();assert.equal(requests.length,0);assert.equal(by('partial').hidden,false);
 by('partial').click();await settle();assert.equal(requests.length,1);
 assert.equal(requests[0].missingPolicy,'explicit-partial');assert.equal(requests[0].saves.length,1);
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
