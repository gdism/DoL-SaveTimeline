const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
function setup() {
    const context = vm.createContext({});
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/backup/selection.js'), 'utf8') + ';var model=createBackupSelection();', context);
    const items = [
        {key:'slot:1',group:'slots',available:true,revision:'one',slotRef:{backend:'idb',kind:'manual',id:'1'}},
        {key:'slot:bad',group:'slots',available:false,revision:'bad'},
        {key:'mod-info',group:'info',available:true,revision:'mods'},
        {key:'mod:A',group:'mods',available:true,revision:'mods'},
        {key:'mod:bad',group:'mods',available:false,revision:'mods'}
    ];
    const m = context.model; m.replace(items); return {m,items};
}
test('explicit choice, all three states and unavailable sources', () => {
    const {m} = setup();
    assert.equal(m.state().count,0); assert.equal(m.state().checked,false);
    m.choose('slot:1',true); assert.equal(m.state().indeterminate,true);
    m.chooseAll(true); assert.equal(m.state().checked,true); assert.equal(m.state().count,3);
    assert.equal(m.has('slot:bad'),false); assert.equal(m.has('mod:bad'),false);
    m.chooseAll(false); assert.equal(m.state().count,0); assert.equal(m.state().indeterminate,false);
});
test('mod bodies require metadata; cancelling metadata clears bodies and recomputes groups', () => {
    const {m} = setup(); m.choose('mod:A',true);
    assert.equal(m.has('mod-info'),true); assert.equal(m.state('mods').checked,true);
    m.choose('mod-info',false); assert.equal(m.has('mod:A'),false);
    m.chooseAll(true,'mods'); assert.equal(m.has('mod-info'),true);
    m.chooseAll(false,'mods'); assert.equal(m.has('mod-info'),true);
});
test('refresh never auto-selects new or changed sources; frozen selection stays independent', () => {
    const {m,items} = setup(); m.chooseAll(true); const snapshot=m.snapshot();
    const next=items.map(item=>Object.assign({},item)); next[0].revision='changed'; next[2].revision='newmods'; next[3].revision='newmods';
    next.push({key:'slot:2',group:'slots',available:true,revision:'two'}); m.replace(next);
    assert.equal(m.state().count,0); assert.equal(snapshot.length,3); assert.equal(snapshot[0].revision,'one');
    snapshot[0].slotRef.id='99'; assert.equal(items[0].slotRef.id,'1');
});
test('unavailable groups are disabled and removing a source removes its choice', () => {
    const {m,items} = setup(); m.choose('slot:1',true);
    m.replace(items.filter(item=>item.key!=='slot:1'));
    assert.equal(m.state('slots').disabled,true); assert.equal(m.has('slot:1'),false);
    assert.equal(m.choose('slot:bad',true),false); assert.equal(m.choose('missing',true),false);
});

test('advanced refresh and publication check revisions without converting slot bodies',async()=>{
 const c=vm.createContext({});
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../src/backup/selection.js'),'utf8'),c);
 const slotRef={backend:'idb',kind:'manual',id:'1'},selected=[{kind:'slot',slotRef,sourceRevision:'a'}];
 let revision='a',calls=0;
 const api={enumerateSlots(){throw Error('unexpected conversion');},enumerateSlotRevisions:async()=>{
   calls++;return {ok:true,value:{slots:[{slotRef,status:'observed',nativeBodyVerified:false,revision}]}};
 }};
 await c.enumerateBackupChoices(api);
 assert.equal(await c.verifySelectedSlotRevisions(api,selected),true);
 revision='b';assert.equal(await c.verifySelectedSlotRevisions(api,selected),false);
 assert.equal(calls,3);
});

test('session requires current body and loses selection on body revision change',()=>{
 const {m}=setup(),body={key:'current',available:true,revision:'1'},session={key:'current-session',available:true,requires:'current'};
 m.replace([body,session]);m.choose(session.key,true);assert.equal(m.state().checked,true);
 m.choose(body.key,false);assert.equal(m.snapshot().length,0);
 m.choose(body.key,true);assert.equal(m.has(session.key),false);
 m.chooseAll(true);m.replace([{...body,revision:'2'},session]);assert.equal(m.snapshot().length,0);
 m.replace([session]);assert.equal(m.choose(session.key,true),false);
});

test('attachment follows exact record, refuses pending and nonimmutable results',async()=>{
 const c=vm.createContext({});
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../src/backup/selection.js'),'utf8'),c);
 const r={backupId:'a',revision:3,status:'ready',attachmentState:'stored-verified',recordSha256:'b'};
 assert.notEqual(c.implicitChoiceRevision(r),c.implicitChoiceRevision({...r,recordSha256:'c'}));
 await assert.rejects(c.selectedFrozenAttachment({}, {},{...r,status:'pending-attachment'}),/ATTACHMENT_UNAVAILABLE/);
 await assert.rejects(c.selectedFrozenAttachment({}, {readStoredTimelineAttachment:async b=>{
  assert.equal(b.revision,3);return {ok:true,value:{storedPreparedChainVerified:true,immutable:false,wire:'x'}};
 }},r),/ATTACHMENT_UNAVAILABLE/);
});

test('live selection requires proof of all persisted branches',async()=>{
 const c=vm.createContext({});
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../src/backup/selection.js'),'utf8'),c);
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../src/shared/data.js'),'utf8'),c);
 let scope='one';
 const api={prepareConnectedLiveTimelineArchive:async()=>({ok:true,value:{wire:'live'}}),
 verifyLiveTimelineArchive:async wire=>({ok:true,value:{preparedLibraryVerified:wire==='live',scope}})};
 await assert.rejects(c.selectedLiveLibrary(api,{},{}),/LIVE_TIMELINE_FORMAT_INVALID/);
 scope='all-persisted-timelines-all-branches';
 const b=vm.runInContext('({audit:{maxMs:1}})',c),v=await c.selectedLiveLibrary(api,b,{});
 assert.equal(v.wire,'live');assert.notEqual(v.budgets.audit,b.audit);
});

test('cancel releases unpublished handle immediately even if slot backend stalls',async()=>{
 const c=vm.createContext({});
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../src/backup/selection.js'),'utf8'),c);
 let resume;const releases=[],controller=new AbortController();
 const api={releaseExport:h=>releases.push(h),enumerateSlotRevisions:()=>new Promise(r=>resume=r)};
 const pending=c.recheckAdvancedHandle(api,[{kind:'slot'}],'h',controller.signal,()=>true);
 controller.abort();assert.deepEqual(releases,['h']);
 resume({ok:false});assert.equal(await pending,false);assert.deepEqual(releases,['h']);
});

test('preservation binds listed IDs and releases prepared ZIP if original records changed',async()=>{
 const context=vm.createContext({});
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../src/backup/selection.js'),'utf8'),context);
 const released=[],signal=new AbortController().signal;
 const api={
  prepareIDBRecordCopy:async(ids,s,listed)=>{
   assert.equal(ids.join(','),'4');assert.equal(listed.join(','),'v4');assert.equal(s,signal);
   return {ok:true,value:{graphVerified:true,blob:new Blob(['inert'])}};
  },
  checkIDBRecordCopy:async(ids,hash)=>({ok:ids[0]===4&&hash==='same'}),
  releaseExport:(h,cause)=>released.push([h,cause])
 };
 const wire=await context.preserveFailedIDBChoices(api,[{slotRef:{id:'4'},revision:'v4'}],signal);
 assert.equal(wire,'inert');
 for(const hash of ['same','different']){
  const keep=await context.recheckAdvancedHandle(api,[],hash,signal,()=>true,{ids:[4],sha256:hash});
  assert.equal(keep,hash==='same');
 }
 assert.deepEqual(released,[['different','original-recheck']]);
});

test('ordinary hidden loss requires inert IDB retention',()=>{
 const check=vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../src/backup/selection.js'),'utf8')+';needsIDBOriginal');
 assert.equal(check({warnings:[{code:'NATIVE_HIDDEN_PROJECTED'}]}),true);
 assert.equal(check({warnings:[{code:'NATIVE_SLOT_MARKER_PRESERVED'}]}),false);
});
