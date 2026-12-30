const assert=require('node:assert/strict'),test=require('node:test'),fs=require('node:fs');
const ui=fs.readFileSync('src/rewind/rewind-ui.js','utf8');
const prefs=Function(ui+';return timelinePreferences')();
test('straight inner and outer defaults migrate only untouched old S',()=>{
 assert.equal(prefs({}).fold,'line');
 for(const saved of [{},{inner:'s'},{inner:'s',innerRevision:1}]){
  assert.equal(prefs(saved).inner,'line');assert.equal(prefs(saved).innerRevision,2);
 }
 for(const saved of [{inner:'s',innerEdited:true},{inner:'s',innerRevision:2},{inner:'w'},{inner:'point'}])
  assert.equal(prefs(saved).inner,saved.inner);
 assert.ok(ui.includes("innerN.disabled=pref.inner==='line'"));
 assert.ok(ui.includes("if(k==='inner')next.innerEdited=true"));
});

test('packaged tutorials contain exactly the offline PNGs for each edition',async()=>{
 const JSZip=require('./jszip-fixture.cjs');
 const dir='build/'+(process.env.AB_BUILD||require('../package.json').version)+'/';
 for(const entry of JSON.parse(fs.readFileSync(dir+'build-report.json'))){
  const zip=await JSZip.loadAsync(fs.readFileSync(dir+entry.package),{checkCRC32:true});
  const code=await zip.file(JSON.parse(await zip.file('boot.json').async('string')).scriptFileList_preload[0]).async('string');
  const images=JSON.parse(code.split('const AB_TUTORIAL=')[1].split(';\n')[0]);
  if(entry.profile==='backup-only')assert.ok(!entry.sources.some(x=>x.startsWith('src/rewind/')));
  for(const [key,excluded] of [['01-library','rewind-only'],['02-options','backup-only']]){
   assert.equal(images[key],entry.profile===excluded?undefined:'data:image/png;base64,'+fs.readFileSync('assets/tutorial/'+key+'.png').toString('base64'));
  }
 }
});
