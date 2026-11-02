// Simulated open/upgrade event guards, not an IndexedDB transaction proof.
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
test('unknown v1 layouts abort before any additive migration; unknown v2 layouts are read-only refusals',async()=>{
 for(const mode of ['profile-key','auto-increment','extra-index','nonunique-node','node-key','extra-table','v2-profile-key']){
  const c=vm.createContext({mode,queueMicrotask});vm.runInContext(fs.readFileSync(path.join(__dirname,'../src/rewind/timeline-store.js'),'utf8'),c);
  const r=await vm.runInContext(`(async()=>{let created=0,aborted=0,closed=0;const v2=mode.startsWith('v2'),tables=['profiles','branches','writers','nodes','payloads','jobs',...(v2?['replayContexts']:[])];if(mode==='extra-table')tables.push('unknown');
   const names=a=>Object.assign(a,{contains:v=>a.includes(v)}),key=t=>t==='profiles'?'profileId':t==='branches'?'branchId':t==='writers'?'writerId':t==='replayContexts'?'rootNodeId':'nodeId';
   const tx={abort:()=>aborted++,objectStore:t=>({keyPath:t==='profiles'&&mode.includes('profile-key')?'wrong':key(t),autoIncrement:mode==='auto-increment'&&t==='jobs',indexNames:names(t==='nodes'?['byBranchSeq']:mode==='extra-index'&&t==='profiles'?['unknown']:[]),index:()=>({unique:mode!=='nonunique-node',keyPath:mode==='node-key'?['seq','branchId']:['branchId','seq']})})};
   const db={objectStoreNames:names(tables),createObjectStore:()=>created++,close:()=>closed++,transaction:()=>tx};
   const host={JSON:JSON,indexedDB:{open:()=>{const r={result:db,transaction:tx};queueMicrotask(()=>v2?r.onsuccess():r.onupgradeneeded({oldVersion:1}));return r;}}};
   let code=null;try{await createTimelineStore(host).readSource({profileId:'x',branchId:'y',writerId:'z'});}catch(e){code=e.code;}return {created,aborted,closed,code,v2};})()`,c);
  assert.equal(r.code,'SCHEMA_UNSUPPORTED',mode);assert.equal(r.created,0,mode);assert.equal(r.aborted,r.v2?0:1,mode);
 }
});
