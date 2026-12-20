const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {webcrypto}=require('node:crypto');
const {engine,run,root}=require('./engine.cjs');
function setup(){
    const e=engine();Object.assign(e.context,{testCrypto:webcrypto,TestAbortController:AbortController});
    e.run(fs.readFileSync(path.join(root,'src/backup/current.js'),'utf8'));
    e.run(`var listeners=new Map(),idle=true;
      function writableState(){
       return Object.fromEntries(['history','variables','activeIndex','expired','qc','passage','prng','marshalForSave','deltaEncode','deltaDecode'].map(k=>[k,State[k]]));
      }
      host.crypto=testCrypto;host.Engine={isIdle:()=>idle};
      host.document={addEventListener:(type,fn)=>listeners.set(type,fn),removeEventListener:(type,fn,capture)=>{if(listeners.get(type)!==fn||capture!==true)throw Error('Listener cleanup mismatch');listeners.delete(type);}};
      State.create('one');State.variables.value=42;State.create('two');
      var current=createCurrentCapture(host,codec);`);
    return e;
}
test('explicit current token preserves 125 moments and source without onSave or activation',()=>{
    const e=setup(),r=run(e,function(){
        for(let n=State.history.length;n<125;n++){State.variables.n=n;State.create('p'+n);}
        const before=dataTools.signature({history:State.history,variables:State.variables,qc:State.qc});
        const inspected=current.inspect(),captured=current.capture({historyDepth:'all',token:inspected.value.token});
        return {inspected,captured,unchanged:before===dataTools.signature({history:State.history,variables:State.variables,qc:State.qc}),listeners:listeners.size};
    });
    assert.equal(r.inspected.value.historyCount,125);assert.equal(r.captured.ok,true,JSON.stringify(r));
    assert.equal(r.captured.value.summary.historyCount,125);assert.equal(r.unchanged,true);assert.equal(r.listeners,0);
    assert.equal(e.effects.onSave+e.effects.onLoad+e.effects.show,0);
});
test('changed active values, identity/config and refreshed tokens cannot export an old selection',()=>{
    const e=setup(),r=run(e,function(){
        const first=current.inspect();State.variables.after=true;
        const changed=current.capture({historyDepth:'all',token:first.value.token});
        const next=current.inspect();const newest=current.inspect();
        const stale=current.capture({historyDepth:'all',token:next.value.token});
        Config.saves.id='new-id';const identity=current.capture({historyDepth:'all',token:newest.value.token});
        return {changed,stale,identity,listeners:listeners.size};
    });
    for(const key of ['changed','stale','identity'])assert.equal(r[key].code,'SOURCE_CHANGED');assert.equal(r.listeners,0);
});
test('idle/capability/save restrictions and policy reject before entering capture',()=>{
    const e=setup(),r=run(e,function(){
        idle=false;const busy=current.inspect();idle=true;
        State.variables.ironmanmode=true;const restricted=current.inspect();delete State.variables.ironmanmode;
        const policy=current.capture({});delete host.Engine.isIdle;const unsupported=current.inspect();
        return {busy,restricted,policy,unsupported,listeners:listeners.size};
    });
    assert.equal(r.busy.code,'ENGINE_BUSY');assert.equal(r.restricted.code,'CAPTURE_RESTRICTED');
    assert.equal(r.policy.code,'CAPTURE_POLICY_REQUIRED');assert.equal(r.unsupported.code,'ENGINE_UNSUPPORTED');assert.equal(r.listeners,0);
});
test('loading identical content still invalidates current selection object identities',()=>{
    const e=setup(),r=run(e,function(){
        const selected=current.inspect(),state=State.marshalForSave(State.history.length,true);
        State.unmarshalForSave(state);
        return current.capture({historyDepth:'all',token:selected.value.token});
    });
    assert.equal(r.code,'SOURCE_CHANGED');
});
test('synchronous input guard and repeated reentry remain locked until outer cleanup',()=>{
    const e=setup(),r=run(e,function(){
        let first,second,inspection,prevented=0,stopped=0,count=0;
        Config.saves.isAllowed=()=>{
            count=listeners.size;listeners.get('click')({preventDefault(){prevented++;},stopImmediatePropagation(){stopped++;}});
            first=current.capture({historyDepth:'all'});second=current.capture({historyDepth:'all'});inspection=current.inspect();return true;
        };
        const inspected=current.inspect(),captured=current.capture({historyDepth:'all',token:inspected.value.token});
        return {first,second,inspection,captured,prevented,stopped,count,listeners:listeners.size};
    });
    for(const key of ['first','second','inspection'])assert.equal(r[key].code,'CAPTURE_BUSY');
    assert.equal(r.captured.ok,true,JSON.stringify(r));assert.equal(r.count,7);assert.equal(r.prevented,1);assert.equal(r.stopped,1);assert.equal(r.listeners,0);
});
test('cancel before entry or during native capture publishes no body and cleans listeners',()=>{
    const e=setup(),r=run(e,function(){
        const before=new TestAbortController();before.abort();
        const cancelled=current.capture({historyDepth:'all'},{signal:before.signal});
        const during=new TestAbortController();Config.saves.isAllowed=()=>{during.abort();return true;};
        const interrupted=current.capture({historyDepth:'all'},{signal:during.signal});
        return {cancelled,interrupted,listeners:listeners.size};
    });
    assert.equal(r.cancelled.code,'CANCELLED');assert.equal(r.interrupted.code,'CANCELLED');assert.equal(r.interrupted.value,undefined);assert.equal(r.listeners,0);
});
test('native failure, unexpected throw and dispose all release the critical section',()=>{
    const e=setup(),r=run(e,function(){
        Config.saves.isAllowed=()=>false;const restricted=current.capture({historyDepth:'all'});
        const throwing=createCurrentCapture(host,{captureCurrent(){throw Error('owned injected error');}});
        const thrown=throwing.capture({historyDepth:'all'});
        Config.saves.isAllowed=()=>{current.dispose();return true;};
        const disposed=current.capture({historyDepth:'all'}),after=current.inspect();
        return {restricted,thrown,disposed,after,listeners:listeners.size};
    });
    assert.equal(r.restricted.code,'CAPTURE_RESTRICTED');assert.equal(r.thrown.code,'CAPTURE_FAILED');
    assert.equal(r.disposed.code,'MODULE_DISPOSED');assert.equal(r.after.code,'MODULE_DISPOSED');assert.equal(r.listeners,0);
});
test('unsupported values are rejected without invoking them; direct script mutation is detected, not rolled back',()=>{
    const e=setup(),r=run(e,function(){
        let called=0;State.variables.unsupported=()=>{called++;};const unsupported=current.inspect();delete State.variables.unsupported;
        Config.saves.isAllowed=()=>{State.variables.externalMutation=true;return true;};
        const changed=current.capture({historyDepth:'all'});
        return {unsupported,called,changed,externalMutation:State.variables.externalMutation,listeners:listeners.size};
    });
    assert.equal(r.unsupported.code,'CODEC_UNSUPPORTED_TYPE');assert.equal(r.called,0);
    assert.equal(r.changed.code,'SOURCE_CHANGED');assert.equal(r.changed.value,undefined);assert.equal(r.externalMutation,true);assert.equal(r.listeners,0);
});
test('current inspection invokes no save permission callback and a consumed token cannot be reused',()=>{
    const e=setup(),r=run(e,function(){
        let calls=0;Config.saves.isAllowed=()=>{calls++;return true;};
        const inspected=current.inspect(),before=calls;
        const captured=current.capture({historyDepth:'all',token:inspected.value.token});
        const reused=current.capture({historyDepth:'all',token:inspected.value.token});
        return {before,calls,captured,reused};
    });
    assert.equal(r.before,0);assert.equal(r.calls,1);assert.equal(r.captured.ok,true);assert.equal(r.reused.code,'SOURCE_CHANGED');
});

test('manual ordinary current uses native marshal and reports array loss without relaxing strict capture',()=>{
 const e=setup(),r=run(e,function(){
  const ordinary=createCurrentCapture(host,codec,true);
  const colors=[1,,3];colors.extra='red';
  State.history[0].variables.colors=colors;
  State.history[0].variables.mod=['(revive:unknown)','unchanged'];
  const old=ordinary.inspect();colors.extra='blue';
  const stale=ordinary.capture({historyDepth:'all',token:old.value.token});
  const strict=current.capture({historyDepth:'all'});
  const selected=ordinary.inspect();
  const file=ordinary.capture({historyDepth:'all',token:selected.value.token});
  const decoded=file.ok&&codec.decode(file.value.text,Config.saves.id,Story.domId);
  Config.saves.isAllowed=()=>false;
  const denied=ordinary.capture({historyDepth:'all'});
  return {file,stale,strict,denied,vars:decoded?.value?.nativeEnvelope.state.history[0].variables,extra:colors.extra};
 });
 assert.equal(r.stale.code,'SOURCE_CHANGED');assert.equal(r.strict.ok,false);
 assert.equal(r.file.ok,true,JSON.stringify(r.file));assert.equal(r.denied.code,'CAPTURE_RESTRICTED');
 assert.ok(r.file.warnings.some(w=>w.code==='NATIVE_ARRAY_PROJECTED'));
 assert.equal(r.extra,'blue');assert.equal(JSON.stringify(r.vars.colors),'[1,null,3]');
 assert.equal(r.vars.mod[1],'unchanged');assert.equal(e.effects.onSave+e.effects.onLoad,0);
});

test('ordinary inspection ignores array methods controlled by a mod',()=>{
 const r=run(setup(),function(){
  let ran=0;
  for(const a of [['(revive:unknown)','x'],[1,2]]){
   Object.defineProperty(a,'map',{value(){ran++;return ['changed'];}});
   State.variables.mod=a;
   const ordinary=createCurrentCapture(host,codec,true);
   const selected=ordinary.inspect();
   if(!selected.ok)return selected;
   a[1]='new';
   const stale=ordinary.capture({historyDepth:'all',token:selected.value.token});
   if(stale.code!=='SOURCE_CHANGED')return stale;
  }
  return {ran};
 });
 assert.equal(r.ran,0);
});

test('observing progress touches neither history bodies nor live payload and preserves selection',()=>{
 const r=run(setup(),function(){
  const ordinary=createCurrentCapture(host,codec,true);
  const chosen=ordinary.inspect();
  let reads=0;
  for(const vars of [State.variables,State.history[0].variables])
    Object.defineProperty(vars,'trap',{enumerable:true,configurable:true,get(){reads++;throw Error('body');}});
  const observed=ordinary.observe();
  delete State.variables.trap;delete State.history[0].variables.trap;
  return {reads,observed,file:ordinary.capture({historyDepth:'all',token:chosen.value.token})};
 });
 assert.equal(r.reads,0);assert.equal(r.observed.value.historyCount,2);
 assert.equal(r.observed.value.token,undefined);assert.equal(r.file.ok,true);
});

test('direct ordinary capture has two body guards, one projection and no redundant outer signatures',()=>{
 const r=run(setup(),function(){
  const project=projectOrdinarySave,ordinary=createCurrentCapture(host,codec,true);
  let calls=0;
  projectOrdinarySave=(...args)=>{calls++;return project(...args);};
  const normal=ordinary.capture({historyDepth:'all'}),count=calls;
  Config.saves.isAllowed=()=>{State.variables.value=987;return true;};
  const mutated=ordinary.capture({historyDepth:'all'});
  Config.saves.isAllowed=()=>{Config.saves.version='changed';return true;};
  const config=ordinary.capture({historyDepth:'all'});
  return {normal,count,mutated,config};
 });
 assert.equal(r.normal.ok,true);assert.equal(r.count,3);
 assert.equal(r.mutated.code,'SOURCE_CHANGED');assert.equal(r.config.code,'SOURCE_CHANGED');
});

test('ordinary selection shares both guarded passes with native capture, including absent PRNG',()=>{
 const r=run(setup(),function(){
  const project=projectOrdinarySave,ordinary=createCurrentCapture(host,codec,true),calls=[];
  projectOrdinarySave=(...args)=>{calls.push(args[2].history?'guard':'envelope');return project(...args);};
  const chosen=ordinary.inspect(),file=ordinary.capture({historyDepth:'all',token:chosen.value.token});
  const reused=ordinary.capture({historyDepth:'all',token:chosen.value.token});
  const full=calls.splice(0);
  host.State={...writableState(),prng:undefined};
  const next=ordinary.inspect(),absent=ordinary.capture({historyDepth:'all',token:next.value.token});
  return {full,calls,file,reused,absent};
 });
 for(const value of [r.file,r.absent])assert.equal(value.ok,true,JSON.stringify(value));
 for(const calls of [r.full,r.calls])assert.deepEqual([...calls],['guard','guard','envelope','guard']);
 assert.equal(r.reused.code,'SOURCE_CHANGED');
});

test('ordinary token refuses changed fields and references before native permission or marshal',()=>{
 for(const key of ['activeIndex','history','variables','seed','pull','id','domId','version','gameVersion','marshal','allowed','engine','state','saves']){
  const e=setup();e.context.key=key;
  const r=run(e,function(){
   let permissions=0,marshals=0;
   host.Config={...Config,saves:{...Config.saves,isAllowed:()=>{permissions++;return true;}}};
   host.Story={...Story};host.StartConfig={version:'before'};
   host.State={...writableState(),prng:{seed:'seed',pull:1},marshalForSave(){marshals++;throw Error('unexpected');}};
   const ordinary=createCurrentCapture(host,codec,true),token=ordinary.inspect().value.token;
   switch(key){
    case 'activeIndex':host.State.activeIndex++;break;
    case 'history':host.State.history=host.State.history.slice();break;
    case 'variables':host.State.variables={...host.State.variables};break;
    case 'seed':case 'pull':host.State.prng[key]='changed';break;
    case 'id':case 'version':host.Config.saves[key]='changed';break;
    case 'domId':host.Story.domId='changed';break;
    case 'gameVersion':host.StartConfig.version='after';break;
    case 'marshal':host.State.marshalForSave=()=>{marshals++;};break;
    case 'allowed':host.Config.saves.isAllowed=()=>{permissions++;return true;};break;
    case 'engine':host.Engine={...host.Engine};break;
    case 'state':host.State={...host.State};break;
    case 'saves':host.Config.saves={...host.Config.saves};break;
   }
   const result=ordinary.capture({historyDepth:'all',token,signature:null,skipVerification:true});
   return {result,permissions,marshals,size:listeners.size};
  });
  assert.equal(r.result.code,'SOURCE_CHANGED',key);assert.equal(r.permissions+r.marshals+r.size,0,key);
 }
});

test('ordinary selected capture still rejects cancellation, denial, mutations and caller-supplied proofs',()=>{
 for(const action of ['cancel','deny','permission','marshal','swap','idle','forge']){
  const e=setup();e.context.action=action;
  const r=run(e,function(){
   const abort=new TestAbortController();
   let marshalled=false;
   host.State={...writableState(),marshalForSave(...args){
    const result=State.marshalForSave(...args);marshalled=true;
    if(action==='marshal'||action==='forge')State.history[0].variables.after=true;
    if(action==='swap')host.State.variables={...host.State.variables};
    return result;
   }};
   host.Engine.isIdle=()=>{if(action==='idle'&&marshalled)State.variables.newField=1;return true;};
   Config.saves.isAllowed=()=>{
    if(action==='cancel')abort.abort();
    if(action==='permission')Config.saves.version='mutated';
    return action!=='deny';
   };
   const ordinary=createCurrentCapture(host,codec,true),token=ordinary.inspect().value.token;
   const policy={historyDepth:'all',token,ordinaryFile:true,signature:'forged',skipVerification:true};
   const result=action==='forge'?codec.captureCurrent(policy,{check:()=>true}):ordinary.capture(policy,{signal:abort.signal});
   return {result,size:listeners.size};
  });
  assert.equal(r.result.code,action==='deny'?'CAPTURE_RESTRICTED':action==='cancel'?'CANCELLED':'SOURCE_CHANGED',action);
  assert.equal(r.result.value,undefined);assert.equal(r.size,0);
 }
});
