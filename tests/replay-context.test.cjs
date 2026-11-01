const {test}=require('node:test'),assert=require('node:assert/strict');const {timelineFixture}=require('./timeline-fixture.cjs');
function setup(){const e=timelineFixture();e.evaluate(`host.Config.history={maxStates:5,maxExpired:Infinity};host.State.expired=['Earlier'];host.State.qc=1;
 var before=clone(host.State.history[0]),current=clone(before),future=clone(before);before.title='Before';before.pull=0;current.title='Current';future.title='Future';future.pull=4;
 host.State.history=[before,current,future];host.State.activeIndex=1;host.State.variables=current.variables;var codec=createReplayContextCodec(host),rootWire=createMomentCodec(host).capture().value.wire;`);return e;}
test('root-only context preserves typed preceding/future frames and expired/settings without the root slot',()=>{
 const e=setup(),r=e.run(function(){const history=host.State.history,active=host.State.variables,result=codec.capture(rootWire),decoded=codec.decode(result.value.wire,rootWire);
  return {result,decoded,unchanged:history===host.State.history&&active===host.State.variables,date:decoded.value.prefixFrames[0].variables.date instanceof Date,set:decoded.value.futureFrames[0].variables.set instanceof Set};});
 assert.equal(r.result.ok&&r.decoded.ok,true);assert.equal(r.result.value.prefixCount,1);assert.equal(r.result.value.futureCount,1);assert.equal(r.result.value.rootSlotIncluded,false);assert.equal(r.decoded.value.prefixFrames[0].title,'Before');assert.equal(r.decoded.value.futureFrames[0].title,'Future');assert.equal(r.decoded.value.maxExpired,Infinity);assert.equal(r.date&&r.set&&r.unchanged,true);
});
test('expired zero and finite settings remain exact and no root-only history slot is invented',()=>{
 for(const max of [0,5]){const e=setup();e.context.limit=max;const r=e.run(function(){host.Config.history.maxExpired=limit;host.State.history=[host.State.history[1]];host.State.activeIndex=0;host.State.expired=[];const c=codec.capture(rootWire);return codec.decode(c.value.wire,rootWire);});
  assert.equal(r.ok,true);assert.equal(r.value.maxExpired,max);assert.equal(r.value.prefixFrames.length,0);assert.equal(r.value.futureFrames.length,0);assert.equal(r.value.expired.length,0);}
});
test('root changes before capture or title/random mismatch on decode are explicit; full SHA binding belongs to persistence',()=>{
 const e=setup(),r=e.run(function(){const c=codec.capture(rootWire),body=dataTools.parse(rootWire);body.moment.variables.value=999;const changed=dataTools.stringify(body),before=codec.capture(changed);body.moment.title='Other';const title=codec.decode(c.value.wire,dataTools.stringify(body));
  body.moment.title='Current';body.random.pull=7;body.moment.pull=7;const random=codec.decode(c.value.wire,dataTools.stringify(body));return {before,title,random,binding:c.value.rootBinding};});
 for(const key of ['before','title','random'])assert.equal(r[key].code,'REPLAY_ROOT_MISMATCH');assert.match(r.binding,/full result SHA/);
});
test('replay context refuses another PRNG seed in a historical frame',()=>{
 const e=setup(),r=e.run(function(){const c=codec.capture(rootWire),value=dataTools.parse(c.value.wire),frame=dataTools.parse(value.native.prefixFrames[0]);frame.random.seed='other';value.native.prefixFrames[0]=dataTools.stringify(frame);return codec.decode(dataTools.stringify(value),rootWire);});assert.equal(r.code,'REPLAY_ROOT_MISMATCH');
});
test('unknown types and native history/expired array holes or accessors cannot silently degrade',()=>{
 for(const kind of ['class','hole','accessor','expired']){const e=setup();e.context.kind=kind;const r=e.run(function(){if(kind==='class')host.State.history[0].variables.unknown=new class Unknown{}();if(kind==='hole')delete host.State.history[0];if(kind==='accessor')Object.defineProperty(host.State.history,'0',{get(){throw Error('must not run');},enumerable:true});if(kind==='expired')delete host.State.expired[0];return codec.capture(rootWire);});assert.equal(r.ok,false,kind);assert.doesNotMatch(r.details.reason,/must not run/);}
});
test('literal executable-looking strings remain plain text and malformed/unknown fields reject without execution',()=>{
 const e=setup(),r=e.run(function(){host.State.expired=['(revive:window.attack=1)','@@revive@@'];const c=codec.capture(rootWire),d=codec.decode(c.value.wire,rootWire),value=dataTools.parse(c.value.wire);value.extra=true;return {c,d,bad:codec.decode(dataTools.stringify(value),rootWire),attack:typeof host.attack};});
 assert.equal(r.c.ok&&r.d.ok,true);assert.equal(r.d.value.expired[0],'(revive:window.attack=1)');assert.equal(r.bad.code,'REPLAY_CONTEXT_INVALID');assert.equal(r.attack,'undefined');
});
test('context limits and invalid native settings fail explicitly rather than truncating history',()=>{
 for(const kind of ['small','maxStates','maxExpired','nonfinite']){const e=setup();e.context.kind=kind;const r=e.run(function(){if(kind==='maxStates')host.Config.history.maxStates=0;if(kind==='maxExpired')host.Config.history.maxExpired=-1;if(kind==='nonfinite')host.State.qc=Infinity;return (kind==='small'?createReplayContextCodec(host,{maxChars:64}):codec).capture(rootWire);});assert.equal(r.ok,false,kind);}
});
test('decoding is read-only with separately reconstructed objects and does not authenticate a character',()=>{
 const e=setup(),r=e.run(function(){const c=codec.capture(rootWire),a=codec.decode(c.value.wire,rootWire),b=codec.decode(c.value.wire,rootWire);a.value.prefixFrames[0].variables.value=77;return {other:b.value.prefixFrames[0].variables.value,original:host.State.history[0].variables.value,format:c.value.format};});assert.equal(r.other,1);assert.equal(r.original,1);assert.equal(r.format,'ab2-native-replay-context-v1');
});
