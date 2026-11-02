// Real extracted codec/diff, controlled State events and fault-injectable memory IO.
// This fixture does not prove real IndexedDB or persistent reconstruction.
const fs=require('node:fs'),path=require('node:path'),{webcrypto}=require('node:crypto');
const {engine,run,root}=require('./engine.cjs');
function timelineFixture(){
 const e=engine();Object.assign(e.context,{testCrypto:webcrypto,TestTextEncoder:TextEncoder,TestAbortController:AbortController});
 for(const file of ['src/shared/bytes.js','src/adapters/game/known-methods.js','src/rewind/moment-codec.js','src/rewind/moment-delta.js','src/rewind/replay-context.js','src/shared/operation-coordinator.js','src/rewind/timeline-schema.js','src/rewind/timeline-repository.js','src/rewind/timeline-service.js','src/rewind/timeline-recorder.js'])e.run(fs.readFileSync(path.join(root,file),'utf8'));
 e.run(`var realState=host.State,handlers=[],fault={},io=[],stages=0,publishes=0,records=Object.fromEntries(['profiles','branches','writers','nodes','payloads','jobs','replayContexts'].map(k=>[k,new Map()]));
 var scheduled=new Map(),timerId=0;host.setTimeout=fn=>{scheduled.set(++timerId,fn);return timerId;};host.clearTimeout=id=>scheduled.delete(id);host.Engine={isIdle:()=>!fault.playing};host.crypto=testCrypto;host.TextEncoder=TestTextEncoder;host.AbortController=TestAbortController;host.StartConfig={version:'0.5.12.13'};host.engineVersion='2.36.1+34';host.document={};
 host.jQuery=()=>{const wrapper={on:(names,fn)=>{for(const name of names.split(' '))handlers.push({name,fn});return wrapper;},off:namespace=>{handlers=handlers.filter(row=>!row.name.includes(namespace));return wrapper;}};return wrapper;};host.navigator={locks:{request:async(name,opt,fn)=>fn({name})}};
 host.Config.history={maxStates:5,maxExpired:Infinity};const first={title:'Start',variables:{value:1,date:new Date('2026-11-02T00:00:00.000Z'),set:new Set([1,2])},pull:1};
 host.State={history:[first],activeIndex:0,expired:[],qc:1,variables:first.variables,prng:{seed:0.7,pull:1,isEnabled:()=>true},deltaEncode:realState.deltaEncode,deltaDecode:realState.deltaDecode};
 function emit(type){for(const row of [...handlers])if(row.name.split('.')[0]===type)row.fn({type});}
 function step(){emit(':passageinit');const current=host.State.history[host.State.activeIndex],next=clone(current);next.variables.value++;next.pull+=2;host.State.history.splice(host.State.activeIndex+1);host.State.history.push(next);if(host.State.history.length>5)host.State.history.shift();host.State.activeIndex=host.State.history.length-1;host.State.variables=next.variables;host.State.prng.pull=next.pull;emit(':historyupdate');emit(':passageend');}
 function back(index){host.State.activeIndex=index;host.State.variables=host.State.history[index].variables;emit(':historyupdate');emit(':passageinit');emit(':passageend');}
 const copy=v=>v==null?v:dataTools.parse(dataTools.stringify(v)),same=(a,b)=>dataTools.stringify(a)===dataTools.stringify(b),bad=(reason,code)=>{throw Object.assign(Error(reason),{code:code||'WRITE_CONFLICT'});};
 function source(ids){return {profile:copy(records.profiles.get(ids.profileId)),branch:copy(records.branches.get(ids.branchId)),writer:copy(records.writers.get(ids.writerId))};}
 function checkSource(expected,cap,live){if(live&&!live())bad('owner closed','OPERATION_INVALID');const current=source({profileId:expected.profile.profileId,branchId:expected.branch.branchId,writerId:expected.writer.writerId});
  if(!same(current,expected)||current.writer.ownerId!==cap.ownerId||current.writer.leaseSha256!==cap.leaseSha256||current.branch.writerId!==cap.writerId||current.writer.status!=='active'||current.branch.status!=='open')bad('stale source');}
 var driver={storage:'memory-fixture',readReplayContext:async id=>{const record=copy(records.replayContexts.get(id));if(record&&fault.corruptContextRead)record.wire+=' ';return record;},readSource:async ids=>{const value=source(ids);if(fault.corruptSourceRead&&value.profile)value.profile.source.namespace='corrupt';return value;},
  initialize:async(value,cap,signal,live)=>{if(signal?.aborted)bad('cancelled','CANCELLED');if(live&&!live())bad('closed','OPERATION_INVALID');if(fault.quota)throw Object.assign(Error('quota'),{name:'QuotaExceededError'});
   const ids={profileId:value.profile.profileId,branchId:value.branch.branchId,writerId:value.writer.writerId},current=source(ids);if(current.profile||current.branch||current.writer){if(!same(current,value))bad('source collision');return {existing:true};}
   for(const [table,key,record] of [['profiles','profileId',value.profile],['branches','branchId',value.branch],['writers','writerId',value.writer]])records[table].set(record[key],copy(record));fault.afterInitialize?.();return {existing:false};},
  readNode:async(id,body)=>{io.push({nodeId:id,body,via:'id'});const node=copy(records.nodes.get(id)),result=node?Object.assign({node:node,job:copy(records.jobs.get(id))},source(node)):{node:node,job:copy(records.jobs.get(id))};
   if(body){result.payload=copy(records.payloads.get(id));if(result.payload&&fault.corruptBodyRead)result.payload.wire+=' ';}return result;},
  readNodeAt:async(branchId,seq,body)=>{const node=[...records.nodes.values()].find(v=>v.branchId===branchId&&v.seq===seq);io.push({branchId,seq,body,via:'index'});return node?driver.readNode(node.nodeId,body):{};},
  stage:async(expected,node,payload,job,pending,parent,cap,signal,live,replayContext)=>{if(signal?.aborted)bad('cancelled','CANCELLED');checkSource(expected,cap,live);if(fault.stageFail)throw Object.assign(Error('quota'),{name:'QuotaExceededError'});
   if(records.nodes.has(node.nodeId)){if(!same(records.nodes.get(node.nodeId),node)||!same(records.payloads.get(node.nodeId),payload))bad('node conflict');if(replayContext&&!same(records.replayContexts.get(node.nodeId),replayContext))bad('context conflict');return {existing:true};}
   if(expected.branch.pendingNodeId!==null||expected.branch.headNodeId!==node.parentNodeId||expected.branch.headSeq!==node.seq-1)bad('head differs');
   if(parent&&(!same(parent.node,records.nodes.get(parent.node.nodeId))||records.jobs.get(parent.node.nodeId)?.phase!=='verified'))bad('parent unavailable','DEPENDENCY_INVALID');
   if(replayContext){if(records.replayContexts.has(node.nodeId))bad('context collision');records.replayContexts.set(node.nodeId,copy(replayContext));}records.nodes.set(node.nodeId,copy(node));records.payloads.set(node.nodeId,copy(payload));records.jobs.set(node.nodeId,copy(job));records.branches.set(pending.branchId,copy(pending));stages++;fault.afterStage?.();return {existing:false};},
  publish:async(expected,bundle,nextBranch,nextJob,parent,cap,signal,live,replayContext)=>{if(signal?.aborted)bad('cancelled','CANCELLED');checkSource(expected,cap,live);if(fault.publishFail)bad('publish failure','WRITE_FAILED');
   if(!same(records.nodes.get(bundle.node.nodeId),bundle.node)||!same(records.jobs.get(bundle.node.nodeId),bundle.job)||!same(records.payloads.get(bundle.node.nodeId),bundle.payload))bad('staged data differs');if(replayContext&&!same(records.replayContexts.get(bundle.node.nodeId),replayContext))bad('context differs');
   records.branches.set(nextBranch.branchId,copy(nextBranch));records.jobs.set(nextJob.nodeId,copy(nextJob));publishes++;fault.afterPublish?.();return {published:true};},
  close:async(expected,branch,writer,cap)=>{checkSource(expected,cap,null);records.branches.set(branch.branchId,copy(branch));records.writers.set(writer.writerId,copy(writer));return {closed:true};}};
 var actor=acquireOperationSession(host,'rewind'),repository=createTimelineRepository(host,driver),guard=async()=>fault.recoveryPending?failure('RECOVERY_PENDING','guard'):ok({pending:[]});
 var service=createTimelineService(host,()=>actor,guard,repository);`);
 return {context:e.context,run:fn=>run(e,fn),evaluate:text=>e.run(text),effects:e.effects};
}
module.exports={timelineFixture};
