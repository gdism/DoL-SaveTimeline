'use strict';
// Guide order. Separate explicit invocations gate the framework packs and optional ZIP files.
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
async function install(prefix,url,digest,pack=false){
 const c=window.modUtils.getModLoadController();
 const exact=async expected=>{
  const list=await c.listModIndexDB(), hidden=await c.loadHiddenModList();
  return Array.isArray(list)&&list.length===expected.length&&list.every((name,i)=>name===expected[i])&&Array.isArray(hidden)&&!hidden.length;
 };
 const before=pack?prefix:prefix.slice(0,-1);
 if(!await exact(before))return 'prefix';
 const response=await fetch(url,{cache:'no-store',redirect:'error'});
 if(!response.ok)return 'file';
 const file=new File([await response.blob()],url.split('/').pop(),{type:pack?'application/octet-stream':'application/zip'});
 const bytes=new Uint8Array(await file.arrayBuffer());
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
 if(hash!==digest)return 'digest';
 let expected=prefix.at(-1);
 if(pack){
  const framework=window.maplebirch;
  if(!url.endsWith('.modpack')||framework?.modUtils!==window.modUtils||
    framework.modLoader!==window.modUtils.getModLoader()||framework.modUtils.getModLoadController()!==c||
    typeof framework.modUtils.parseModPack!=='function')return 'dispatch';
  if(new TextDecoder().decode(bytes.subarray(0,16))!=='JeremieModLoader')return 'magic';
  let meta;
  try{meta=await framework.modUtils.parseModPack(bytes);}catch{return 'parse';}
  expected=meta?.name;
  if(typeof expected!=='string'||!expected.trim()||expected!==expected.trim()||expected.length>160||
    /[\x00-\x1f\x7f]|autobackup/i.test(expected)||!meta.bootJsonFile||!meta.fileMeta?.['boot.json'])return 'identity';
  if(Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('')!==digest)return 'changed';
 }else{
  if(!url.endsWith('.zip'))return 'dispatch';
  const boot=await c.checkModZipFileIndexDB(bytes);
  if(boot?.name!==expected)return 'identity';
 }
 if(before.includes(expected)||window.modUtils.getModListName().includes(expected)||!await exact(before))return 'changed';
 await c.addModIndexDB(expected,bytes);
 if(!await exact([...before,expected]))return 'order';
 return {name:expected,format:pack?'JeremieModLoader':'zip'};
}
async function probe(expected,digests){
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
 const frameworkUtils=framework?.modUtils;
 const frameworkLoader=framework?.modLoader;
 // IndexDBLoader.load pushes the original ModZipReader into modList.
 // getModZip resolves the final alias cache, which need not hold this reader.
 const readers=u.getModLoader().modIndexDBLoader?.modList??[];
 const packReaders=[];
 for(const [i,name] of expected.slice(22,25).entries()){
  const matches=readers.filter(r=>r.modInfo?.name===name);
  const reader=matches.length===1?matches[0]:undefined;
  const raw=reader?.getZipFile?.();
  const bytes=raw?.modPackBuffer;
  const hash=bytes instanceof Uint8Array?
   Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join(''):null;
  packReaders.push({number:23+i,matches:matches.length,sameCache:!!reader&&reader===u.getModZip(name),
   readerPack:!!raw&&reader.isModPack===true,readerNotZip:!!raw&&reader.isJsZip===false,
   adaptorPack:raw?.is_JeremieModLoader_ModPack===true,metaName:raw?.modMeta?.name===name,
   hashMatches:hash!==null&&hash===digests[i]});
 }
 const packFormats=packReaders.map(r=>r.readerPack&&r.readerNotZip&&r.adaptorPack&&r.metaName&&r.hashMatches);
 return {packFormats,packReaders,storedOrder:list.length===expected.length&&list.every((x,i)=>x===expected[i]),hidden:hidden.length,
  dispatch:{sameLoader:frameworkLoader===u.getModLoader(),sameUtils:frameworkUtils===u,
   sameController:frameworkUtils?.getModLoadController()===c,
   nativeParser:typeof u.parseModPack==='function',
   frameworkParser:typeof frameworkUtils?.parseModPack==='function'&&frameworkUtils.parseModPack===u.parseModPack,
   loaderMembers:signatures(frameworkLoader),utilityMembers:signatures(frameworkUtils)},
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
 for(const name of names)await addOne(client,expose,report,save,name);
 report.phase='reload';save();
 await client.send('Page.reload',{ignoreCache:true});
 await ready(client,initial);
 await verify(client,report,save);
}
async function addOne(client,expose,report,save,name){
 const number=report.installed.length+1,pack=number>=23&&number<=25;
 if(pack!==(name===undefined))throw Error('sequence');
 report.phase=(pack?'pack-':'zip-')+number;save();
 const {url,digest,file}=expose(number);
 const prefix=report.installed.map(x=>x.name);
 if(!pack)prefix.push(name);
 const result=await client.evaluate('('+install.toString()+')('+[prefix,url,digest,pack].map(x=>JSON.stringify(x)).join(',')+')');
 if(!result?.name)throw Error('package-'+result);
 report.installed.push({number,file,digest,name:result.name,format:result.format});save();
}
async function verify(client,report,save){
 const expected=report.installed.map(x=>x.name);
 report.phase='probe';
 const digests=report.installed.slice(22,25).map(x=>x.digest);
 report.probe=await client.evaluate('('+probe.toString()+')('+JSON.stringify(expected)+','+JSON.stringify(digests)+')');save();
 const p=report.probe;
 if(!p.storedOrder||p.hidden||p.autoBackup||p.runtimeOrder.length!==expected.length||!p.runtimeOrder.every((n,i)=>n===i+1)||
   !p.packFormats.every(Boolean))throw Error('post-order');
 report.phase=expected.length===22?'stopped-before-23':expected.length===25?'stopped-before-26':'stopped-after-27';save();
}
const optionalNames=['LongerCombat','DoLGameUI'];
async function resumeProbe(client,report,save,expose){
 await ready(client);
 await verify(client,report,save);
 if(report.mode==='packs'){
  if(report.installed.length!==22||!report.probe.dispatch.frameworkParser)throw Error('sequence');
  for(let i=23;i<=25;i++)await addOne(client,expose,report,save);
 }else if(report.mode==='optional'){
  if(report.installed.length!==25)throw Error('sequence');
  for(const name of optionalNames)await addOne(client,expose,report,save,name);
 }else return;
 report.phase='await-cold';save();
}
module.exports={run,resumeProbe,names,optionalNames};
