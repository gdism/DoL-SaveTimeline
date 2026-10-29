const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const source=fs.readFileSync(path.join(__dirname,'private/jszip.cjs'));
if(crypto.createHash('sha256').update(source).digest('hex')!=='19109b99301b8e6ca6860abe941a2f56643d79238cf3e2429d316a054c877b23')throw Error('Pinned JSZip fixture hash mismatch');
const fixtureModule={exports:{}};
try{
    // The pinned webpack module expects only its original global-object binding.
    new Function('module','exports','__webpack_require__',source.toString('utf8'))(fixtureModule,fixtureModule.exports,{g:globalThis});
}catch(e){throw new Error('Pinned JSZip fixture environment unavailable: '+e.message);}
module.exports=fixtureModule.exports;
