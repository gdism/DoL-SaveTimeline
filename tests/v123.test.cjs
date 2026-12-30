const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const ui=fs.readFileSync('src/rewind/rewind-ui.js','utf8');
test('M1 inset grips and inward snap on four sides',()=>{
 const [snap,bounds]=Function(ui.slice(0,ui.indexOf('function birdBounds'))+ui.match(/function birdBounds[^]+?\n}/)[0]+';return [snapBird,birdBounds]')();
 assert.ok(!ui.includes('#83d8ec88')&&ui.includes('stroke-linecap="round"')&&ui.includes('.fold [data-resize]')&&ui.includes('height:22px!important'));
 for(const [x,y,e] of [[18,100,'left'],[414,100,'right'],[100,18,'top'],[100,252,'bottom']]){
  assert.equal(snap(x,y,68,30,500,300),e);
  assert.deepEqual(bounds(e,true,x,y,0,0,500,300).slice(2),y===100?[30,68]:[68,30]);
  const [l,t]=bounds(e,false,x,y,260,145,500,300);
  assert.ok(l>=0&&l<=240&&t>=0&&t<=155);
 }
});

test('M3 bands, projected dots and collision-free sticky labels',()=>{
 const [grid,labels]=Function(ui.slice(ui.indexOf('function timelineGrid'),ui.indexOf('function cameraPlane'))+'return [timelineGrid,gridLabels]')();
 const nodes=Array.from({length:30},(_,i)=>({main:100*i,ma:90,items:[{day:i,sourceSegmentId:i+1,capturedAt:i*86400000}]}));
 for(const mode of ['realDate','gameDay','saveSegment']){
  const b=grid(nodes,mode,.1,0,300);
  assert.equal(b.length,30);assert.equal(b[1].start*10,grid(nodes,mode,1,0,3000)[1].start);
  assert.equal(b[1].p,b[1].start/300);
  const xs=labels(b,0,300,()=>80).map(a=>a[0]);
  assert.ok(xs.length>1&&xs.every((x,i)=>!i||x-xs[i-1]>80));
 }
 assert.deepEqual(grid(nodes,'none',1,0,300),[]);
 for(const x of ["make(area,'div',undefined,'timeline-slider')",'len*span/extent','rgba(85,156,255,.34)','13px sans-serif',"c.fillStyle='#ffbb63'"])assert.ok(ui.includes(x));
 assert.ok(ui.indexOf("dots=make(slider")<ui.indexOf("thumb=make(slider"));
});

const mods=fs.readFileSync('src/adapters/loader/mods.js','utf8');
test('M4 self-booting ZIP remains inspectable',async()=>{
 const source=['shared/constants','shared/bytes','shared/graph-codec','shared/zip-store','backup/archive'].map(k=>fs.readFileSync('src/'+k+'.js','utf8')).join('\n');
 const archive=Function(source+';function SaveTimelineRuntime(){};const AB_VERSION="1.2.3";return createArchive(globalThis,AB2_CONSTANTS.BUDGETS.medium)')();
 const {bytes}=await archive.pack([],{full:true});
 const read=Function(source+';return bytes=>createZipStore(globalThis,AB2_CONSTANTS.BUDGETS.medium).readPartial(bytes,AB2_CONSTANTS.BUDGETS.medium)')();
 const zip=new Map((await read(bytes)).files.map(f=>[f.path,f.bytes]));
 const boot=JSON.parse(new TextDecoder().decode(zip.get('boot.json')));
 assert.equal(boot.name,'SaveTimeline-FullRestore');
 assert.ok(zip.get(boot.scriptFileList_preload[0]));
 assert.equal((await archive.inspect(bytes)).problems.length,0);
 const [wrap,sum]=Function(source+';return [binaryRestoreZip,restoreChecksum]')();
 const check=()=>{};
 assert.equal(await sum(new Uint8Array(),check),0xef46db3751d8e999n);
 const binary=await wrap(bytes,[...zip].map(([path,bytes])=>({path,bytes})),check,1000000);
 assert.equal((await archive.inspect(binary)).problems.length,0);
 binary[128]^=1;
 await assert.rejects(archive.inspect(binary),/校验/);
});
test('M4 preserve order, evict shell and resume exactly eight files',async()=>{
 const pending=new Map(),writes=[],shell='AutoBackup-FullRestore';
 const run=Function('createFirstExportStore','wireJSON','passiveJSON','createByteTools',mods+';return runModBatch')(
  ()=>({read:k=>pending.get(k),replace:(k,v)=>v?pending.set(k,v):pending.delete(k)}),JSON.stringify,JSON.parse,()=>({sha256:()=>''}));
 let list=[shell];
 const names=Array.from({length:27},(_,i)=>'mod'+i).concat('AutoBackup-combined');
 const c={listModIndexDB:()=>list.slice(),checkModZipFileIndexDB:b=>({name:names[b[0]],version:'1.2.3'}),
  addModIndexDB:n=>{writes.push(n);list.push(n)},overwriteModIndexDBModList:a=>list=a,removeModIndexDB:n=>list=list.filter(x=>x!==n)};
 const host={SugarCube:{Story:{domId:'test'}},modUtils:{getModLoadController:()=>c}};
 const call=()=>run(host,names.map((name,i)=>({name,file:{bytes:Uint8Array.of(i)},version:'1.2.3'})),new AbortController().signal,()=>{},()=>{},()=>true,{archiveSha256:'abc',archiveName:'test.zip'});
 const first=await call();
 assert.equal(writes[0],names.at(-1));assert.equal(list.length,20);assert.ok(!list.includes(shell));
 assert.equal(first.remainingModNames.length,8);assert.equal(pending.size,1);
 await call();assert.deepEqual(list,names);assert.equal(writes.length,28);assert.equal(pending.size,0);
});

test('M5 semantic precedence, no downgrade, variant upgrade and same version',async()=>{
 const [cmp,compare,install]=Function(mods+';return [compareModVersion,compareMods,installOrdered]')();
 assert.ok(cmp('1.10.0','1.2.3')>0&&cmp('1.2.3','1.2.3-rc')>0&&cmp('1.2.3-rc.10','1.2.3-rc.2')>0);
 for(const [now,version,upgrade] of [['1.2.3','1.0.0',false],['1.2.2','1.2.3',true],['1.2.3','1.2.3',false]]){
  for(const [old,name] of [['AutoBackup-backup-only','AutoBackup-combined'],['AutoBackup-combined','SaveTimeline'],['SaveTimeline','AutoBackup-combined']]){
  const path='mods/a.zip';
  let list=[old],writes=0;
  const c={listModIndexDB:()=>list.slice(),checkModZipFileIndexDB:()=>({name,version}),addModIndexDB:n=>{writes++;list.push(n)},removeModIndexDB:n=>list=list.filter(x=>x!==n)};
  const u={getModLoadController:()=>c,getModListNameNoAlias:()=>list,getModAndFromInfo:n=>n===old?{mod:{version:now}}:null};
  const {rows}=compare({meta:{mods:[{name,version,path,order:0}]},mods:[{name,path,bytes:new Uint8Array(1)}]},u);
  await install({modUtils:u},rows,new AbortController().signal,()=>{},()=>{},()=>true);
  assert.deepEqual(list,[upgrade?name:old]);assert.equal(writes,+upgrade);
  }
 }
});

test('M6 safe custom names and zip suffix',()=>{
 const name=Function(fs.readFileSync('src/backup/backup-service.js','utf8')+';return sanitizeArchiveFilename')();
 assert.equal(name(' 孤儿院 Day450.zip.ZIP '),'孤儿院 Day450.zip');
 assert.equal(name(''),'SaveTimeline.zip');
 assert.equal(name('CON'),'_CON.zip');
 assert.doesNotMatch(name('../a\\b:*?"<>|\x03. '),/[\\/:*?"<>|\x03]|\.\./);
 assert.ok(name('界'.repeat(200)).length<=120);
});

test('M4 reload automatically opens the continuation dialog and refuses unrelated archives',async()=>{
 const record={archiveSha256:'expected',archiveName:'旅行.zip',remainingModNames:['next'],installedMods:20,totalMods:21,reason:'分批'};
 const children=[];
 const document={getElementById:()=>null,body:{append(){}},createElement:tag=>{
  const node={tag,style:{},append(){},showModal(){this.visible=true}};
  children.push(node);return node;
 }};
 const host={document,indexedDB:{},SugarCube:{Story:{domId:'test'}},modUtils:{getModLoadController:()=>({listModIndexDB:()=>[]})}};
 const [boot,batch]=Function('createFirstExportStore','passiveJSON',mods+';return [detectFullRestore,runModBatch]')(
  ()=>({read:()=>({text:JSON.stringify(record)})}),JSON.parse);
 await boot(host,{});
 assert.ok(children.find(x=>x.tag==='dialog').visible);
 assert.ok(children.find(x=>x.id==='ab2-restore-pick'));
 assert.ok(children.some(x=>x.textContent?.includes('旅行.zip')));
 await assert.rejects(batch(host,[],null,null,null,null,{archiveSha256:'wrong'}),/不一致/);
});

test('M5 real loader bootJson and unknown legacy archive metadata',async()=>{
 const [version,verify]=Function(mods+';return [loadedVersion,verifyOwnVersion]')();
 const name='AutoBackup-combined';
 assert.equal(version({getModAndFromInfo:()=>({mod:{bootJson:{version:'1.10.0'}}})},name),'1.10.0');
 const entry={name,version:'未知',path:'mods/one.zip'};
 await verify({modUtils:{getModLoadController:()=>({checkModZipFileIndexDB:()=>({name,version:'1.0.0'})})}},
  {meta:{mods:[entry]},mods:[{path:entry.path,bytes:new Uint8Array()}]});
 assert.equal(entry.version,'1.0.0');
});
