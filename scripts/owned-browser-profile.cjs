// Task-local test infrastructure only. Never adopts a player or another task profile.
const fs=require('node:fs'),path=require('node:path');
const taskId=process.env.AB_TEST_OWNER || require('node:crypto').createHash('sha256').update(fs.realpathSync(__dirname)).digest('hex');
function leaseProfile(workspace,profile){
 if(!['backup-only','rewind-only','combined'].includes(profile))throw Error('Unknown test profile');
 const base=fs.realpathSync(workspace),root=path.join(base,'test-runs','browser-pool-v2'),folder=path.join(root,profile);
 for(const p of [path.join(base,'test-runs'),root,folder]){try{if(fs.lstatSync(p).isSymbolicLink()||fs.realpathSync(p)!==p)throw Error('Test profile links refused');}catch(e){if(e.code!=='ENOENT')throw e;}}
 const owner={schemaVersion:2,taskId,workspace:base},manifest=path.join(root,'owner.json');
 if(fs.existsSync(root)){if(!fs.existsSync(manifest)||fs.lstatSync(manifest).isSymbolicLink()||JSON.stringify(JSON.parse(fs.readFileSync(manifest,'utf8')))!==JSON.stringify(owner))throw Error('Test profile owner differs');}
 else{fs.mkdirSync(root);fs.writeFileSync(manifest,JSON.stringify(owner),'utf8');}
 const lock=path.join(root,profile+'.lock'),fd=fs.openSync(lock,'wx');let released=false;
 const registry=path.join(root,profile+'-origins.json');
 try{fs.writeFileSync(fd,JSON.stringify({taskId,pid:process.pid,profile}));if(!fs.existsSync(folder)){fs.writeFileSync(registry,'[]',{flag:'wx'});fs.mkdirSync(folder);}if(!fs.existsSync(registry)||fs.lstatSync(registry).isSymbolicLink())throw Error('Origin registry missing or linked');}
 catch(e){fs.closeSync(fd);fs.unlinkSync(lock);throw e;}
 return {folder,reserveOrigin(port){if(released)throw Error('Lease released');if(!Number.isSafeInteger(port)||port<1||port>65535)throw Error('Invalid local port');const used=JSON.parse(fs.readFileSync(registry,'utf8'));if(!Array.isArray(used)||new Set(used).size!==used.length||used.some(p=>!Number.isSafeInteger(p)||p<1||p>65535))throw Error('Invalid origin registry');if(used.includes(port))return false;fs.writeFileSync(registry,JSON.stringify([...used,port]));return true;},release(){if(released)return;fs.closeSync(fd);fs.unlinkSync(lock);released=true;}};
}
module.exports={leaseProfile};
