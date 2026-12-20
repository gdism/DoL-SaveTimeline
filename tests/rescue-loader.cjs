'use strict';
// Guide order. No package after 22 is served until a framework-specific importer is proven.
const names=['ModHub','maplebirch','原版优化','DoLSims','DefrockMod','猫咖出租屋','NPC Avatars Mod',
 'BabyHawk','DOLI','Sydney Bare Study Mod',"Chimera's Blessing",'cheat extended','More Love Interests Mod',
 '露出拓展-请别露出惊讶的表情好吗','Dol-GUI','Dol-GUI-Scenes','Dynamicest','TfTitleChoice',
 '个人自用微修+贴吧扩展版BJ美化（适配5.11.9版本）','DoLQuestAssistant','DoL BSA Beauty Switcher','ReOverfits'];
const pause=require('node:timers/promises').setTimeout;
async function ready(client,previous){
 for(let i=0;i<360;i++){
  const id=(await client.send('Page.getFrameTree')).frameTree.frame.loaderId;
  if(id!==previous && await client.evaluate('document.readyState==="complete" && !!window.modUtils?.getModLoadController && !!window.SugarCube?.State'))return id;
  await pause(500);
 }
 throw Error('startup');
}
async function install(prefix,url,digest){
 const c=window.modUtils.getModLoadController();
 const exact=async expected=>{
  const list=await c.listModIndexDB(), hidden=await c.loadHiddenModList();
  return Array.isArray(list)&&list.length===expected.length&&list.every((name,i)=>name===expected[i])&&Array.isArray(hidden)&&!hidden.length;
 };
 const expected=prefix.at(-1);
 if(!await exact(prefix.slice(0,-1))||window.modUtils.getModListNameNoAlias().includes(expected))return 'prefix';
 const response=await fetch(url,{cache:'no-store',redirect:'error'});
 if(!response.ok)return 'file';
 const file=new File([await response.blob()],url.split('/').pop(),{type:'application/zip'});
 const bytes=new Uint8Array(await file.arrayBuffer());
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
 if(hash!==digest)return 'digest';
 const boot=await c.checkModZipFileIndexDB(bytes);
 if(boot?.name!==expected)return 'identity';
 if(!await exact(prefix.slice(0,-1)))return 'changed';
 await c.addModIndexDB(expected,bytes);
 return await exact(prefix)?'persisted':'order';
}
async function probe(expected){
 const u=window.modUtils,c=u.getModLoadController(),loaded=u.getModListNameNoAlias();
 const list=await c.listModIndexDB(),hidden=await c.loadHiddenModList();
 function signatures(obj){
  const keys=new Set();
  for(let n=0;obj&&obj!==Object.prototype&&n<4;n++,obj=Object.getPrototypeOf(obj)){
   for(const key of Object.getOwnPropertyNames(obj)){
    if(!/^[a-zA-Z_$][\w$]{0,90}$/.test(key)||!/import|pack|loader|install|upload|file/i.test(key))continue;
    const d=Object.getOwnPropertyDescriptor(obj,key);
    keys.add(key+' '+(d.get?'getter':typeof d.value));
   }
  }
  return [...keys].sort().slice(0,80);
 }
 const framework=Object.getOwnPropertyDescriptor(window,'maplebirch')?.value;
 return {storedOrder:list.length===expected.length&&list.every((x,i)=>x===expected[i]),hidden:hidden.length,
  runtimeOrder:loaded.filter(x=>expected.includes(x)).map(x=>expected.indexOf(x)+1),
  autoBackup:loaded.some(x=>/autobackup/i.test(x)),framework:!!framework,frameworkMembers:signatures(framework),
  controllerMembers:signatures(c),fileInputs:[...document.querySelectorAll('input[type=file]')].map(el=>({
   pack:/\.modpack/i.test(el.accept),zip:/\.zip/i.test(el.accept),framework:!!el.closest('[id*="maplebirch" i],[class*="maplebirch" i]')
  }))};
}
async function run(client,expose,report,save){
 report.phase='initial';save();
 const initial=await ready(client);
 const baseline=await client.evaluate('window.modUtils.getModListNameNoAlias()');
 report.embeddedCount=baseline.length;
 if(!baseline.includes('Lyra')||baseline.some(x=>names.includes(x)||/autobackup/i.test(x)))throw Error('baseline');
 for(let i=0;i<names.length;i++){
  report.phase='zip-'+(i+1);save();
  const {url,digest,file}=expose(i+1);
  const result=await client.evaluate('('+install.toString()+')('+[names.slice(0,i+1),url,digest].map(x=>JSON.stringify(x)).join(',')+')');
  if(result!=='persisted')throw Error('package-'+result);
  report.installed.push({number:i+1,file,digest,name:names[i]});save();
 }
 report.phase='reload';save();
 await client.send('Page.reload',{ignoreCache:true});
 await ready(client,initial);
 report.phase='probe';
 report.probe=await client.evaluate('('+probe.toString()+')('+JSON.stringify(names)+')');save();
 const p=report.probe;
 if(!p.storedOrder||p.hidden||p.autoBackup||p.runtimeOrder.length!==names.length||!p.runtimeOrder.every((n,i)=>n===i+1))throw Error('post-order');
 report.phase='stopped-before-23';save();
}
module.exports={run};
