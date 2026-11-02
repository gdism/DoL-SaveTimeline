// Real typed codecs and recovery protocol, memory IO and controlled native renderer.
const fs=require('node:fs'),path=require('node:path');const {timelineFixture}=require('./timeline-fixture.cjs');
async function entryRestoreFixture(){
 const e=timelineFixture();for(const file of ['src/shared/session-snapshot.js','src/shared/recovery-repository.js','src/shared/recovery-service.js','src/rewind/entry-application.js'])e.evaluate(fs.readFileSync(path.join(__dirname,'..',file),'utf8'));
 await e.run(async function(){var c=service.create({captureReplayContext:true}).value;await service.initialize(c.writer);await service.append(c.writer,c.initialCapture.capture);var ids=[c.initialCapture.nodeId];
  for(let i=1;i<10;i++){step('Step'+i);const n=service.capture(c.writer).value;await service.append(c.writer,n.capture);ids.push(n.nodeId);}globalThis.entryWindow=(await service.readReplayWindow(ids[2])).value.wire;});
 e.evaluate(`var nativeShows=0,recoveryCopies=new Map(),recoveryJobs=new Map();host.Story={has:()=>!fault.missingPassage};host.State.active={variables:clone(host.State.variables)};
 Object.defineProperty(host.State,'variables',{configurable:true,enumerable:true,get(){return this.active.variables;},set(v){this.active.variables=v;}});
 Object.defineProperty(host.State,'passage',{get(){return this.history[this.activeIndex].title;}});
 host.State.unmarshalForSave=function(n){this.history=clone(n.history);this.activeIndex=n.index;this.expired=[...n.expired];this.qc=n.idx;this.prng.seed=n.seed;this.prng.pull=this.history[this.activeIndex].pull;this.active.variables=clone(this.history[this.activeIndex].variables);emit(':historyupdate');};
 host.Engine.show=function(){nativeShows++;fault.playing=true;emit(':passageinit');if(fault.failEvery||fault.failFirst&&nativeShows===1)throw Error('Controlled entry renderer failure');host.State.variables.rendered=(host.State.variables.rendered||0)+1;host.State.prng.pull+=3;emit(':passageend');fault.playing=false;};
 const nativeCrypto=host.crypto;host.crypto={randomUUID:()=>nativeCrypto.randomUUID(),subtle:{digest:async(...args)=>{if(fault.failResultHash&&nativeShows){host.State.variables.newerAfterHash=77;throw Error('Controlled result hash failure');}return nativeCrypto.subtle.digest(...args);}}};
 var snapshot=createSessionSnapshotCodec(host),recoveryDriver={stage:async(copy,job)=>{recoveryCopies.set(copy.operationId,copy);recoveryJobs.set(job.operationId,job);return {existing:false};},read:async id=>({copy:copy(recoveryCopies.get(id)),job:copy(recoveryJobs.get(id))}),job:async id=>copy(recoveryJobs.get(id)),listJobs:async()=>[...recoveryJobs.values()].map(copy),
 publish:async(expected,next)=>{if(!same(recoveryJobs.get(next.operationId),expected.job))bad('recovery conflict');if(fault.failPhase===next.phase){fault.onReceiptFailure?.();throw Error('Controlled entry receipt failure');}recoveryJobs.set(next.operationId,copy(next));if(next.phase==='application-armed')fault.afterArm?.();}};
 var entryRepository=createRecoveryRepository(host,recoveryDriver,snapshot,'rewind'),nativeApplication=createNativeEntryApplication(host,snapshot),entryService=createRecoveryService(host,'rewind',snapshot,()=>actor,entryRepository,nativeApplication),beforeEntry=snapshot.capture().value.wire;`);
 return e;
}
module.exports={entryRestoreFixture};
