module.exports=async function installation(client,profile,extra,waitFor){
 const legacy=profile==='backup-only',split=profile==='rewind-only';
 const name=legacy?'DolAutoBackup':'AutoBackup2-backup-only';
 let bytes=extra.toString('base64');
 if(legacy){
  const Zip=require('./jszip-fixture.cjs'),zip=new Zip();
  zip.file('boot.json',JSON.stringify({name,version:'1.0.0',scriptFileList:['script/fixture.js'],
   styleFileList:[],tweeFileList:[],imgFileList:[],dependenceInfo:[]}));
  zip.file('script/fixture.js','window.DolAutoBackup=Object.freeze({fixture:true});');
  bytes=await zip.generateAsync({type:'base64'});
 }
 const add=async(name,bytes)=>{
  const c=modUtils.getModLoadController();
  if((await c.listModIndexDB()).length!==1||(await c.checkModZipFileIndexDB(bytes)).name!==name)
   throw Error('Unexpected test installation');
  await c.addModIndexDB(name,bytes);
 };
 await client.evaluate('('+add.toString()+')('+JSON.stringify(name)+','+JSON.stringify(bytes)+')');
 await client.send('Page.reload',{ignoreCache:true});
 await waitFor(client,'!!window.SugarCube?.State&&!!window.modUtils?.getMod('+JSON.stringify(name)+')',45);
 const read=()=>({
  mods:modUtils.getModListNameNoAlias().filter(n=>n.startsWith('AutoBackup2-')||n==='DolAutoBackup'),
  backup:!!window.AutoBackup2Backup,rewind:!!window.AutoBackup2Rewind,legacyFixture:window.DolAutoBackup?.fixture===true,
  alerts:Array.from(document.querySelectorAll('#ab2-install-notices [role=alert]'),n=>n.textContent)
 });
 const result=await client.evaluate('('+read.toString()+')()');
 if(result.mods.length!==2||!result.backup||result.legacyFixture!==legacy||
    (split&&(!result.rewind||result.alerts.length))||
    (!split&&(result.alerts.length!==1||!result.alerts[0].includes(legacy?'DolAutoBackup':'备份模块已加载'))))
  throw Error('Wrong installation result '+JSON.stringify(result));
 if(!split&&!await client.evaluate('(()=>{document.querySelector("#ab2-install-notices button").click();return !document.querySelector("#ab2-install-notices [role=alert]");})()'))
  throw Error('Notice could not be closed');
 return {status:'passed',...result};
};
