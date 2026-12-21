// Optional display metadata. Never revive the native markers or run onLoad.
function loadedSlotSummary(host,text){
 const clean=v=>typeof v==='string'?v.trim().slice(0,256):'';
 const decoded=createNativeSaveCodec(host).decode(text,host.Config.saves.id,host.Story.domId,{passiveOnly:true});
 if(!decoded.ok)return null;
 const v=decoded.value,save=v.normalizedNativeEnvelope||v.nativeEnvelope,state=save.state;
 const title=clean(save.metadata?.saveName)||clean(save.title);
 const time=Number.isSafeInteger(save.date)&&Number.isFinite(new Date(save.date).getTime())?save.date:null;
 let passage='',days=null;
 if(!v.dolCompressed||v.normalizedNativeEnvelope){
  if(state.history){
   const frame=state.history[state.index];
   passage=clean(frame?.title);
   const d=frame?.variables?.days;
   if(Number.isSafeInteger(d)&&d>=0)days=d;
  }else{
   const scan=inspectNativeDelta(host,createDataTools(host.JSON),state);
   if(scan.ok){passage=clean(scan.value.activeTitle);days=scan.value.activeDays;}
  }
 }
 return {title,time,passage,days};
}

// The first player-facing slot actions; native storage callbacks are deliberately not reused.
function createLoadedSlotRestoreFlow(host,api,notify){
 const data=createDataTools(host.JSON);let selected=null,budgets=null,nested=null,phase='idle',operationId=null,result=null,controller=null,revision=0,disposed=false,blocked=false;
 const release=id=>{if(id)try{api.releaseSafetyPreparation(id);}catch(_){}},inspect=()=>({phase,operationId,result,blocked,canPrepare:!disposed&&!blocked&&!!selected&&!['preparing','ready','applying'].includes(phase),canApply:!disposed&&!blocked&&phase==='ready'&&!!operationId}),changed=()=>{if(!disposed)notify?.(inspect());};
 function select(s,b,n){if(disposed||blocked||phase==='applying')return failure(disposed?'MODULE_DISPOSED':'OPERATION_BUSY','select-loaded-slot');revision++;controller?.abort();release(operationId);operationId=null;selected=s===null?null:data.nativeData(s);budgets=b?data.nativeData(b):null;nested=n?data.nativeData(n):null;phase=selected?'selected':'idle';result=null;changed();return ok({selected:!!selected});}
 async function prepare(){if(!inspect().canPrepare)return failure('OPERATION_BUSY','prepare-loaded-slot');const token=++revision,abort=controller=new host.AbortController();phase='preparing';result=null;changed();let r;try{r=await api.prepareLoadedSlotRestore(selected,budgets.workingSlotBudget,budgets,{signal:abort.signal,loadedArchiveBudget:nested});}catch(e){r=failure('PREPARATION_FAILED','prepare-loaded-slot',{reason:String(e.message)});}const id=r?.value?.operationId||r?.details?.operationId;
  if(disposed||token!==revision||abort.signal.aborted){release(id);return failure('CANCELLED','prepare-loaded-slot');}controller=null;
  if(r?.ok&&(!id||r.value.safetyReady!==true||r.value.prepared!==true||r.value.stateApplied!==false||r.value.loadedSlotRecordSha256!==selected.recordSha256||!/^[0-9a-f]{64}$/.test(r.value.targetSha256||''))){r=failure('PREPARATION_INVALID','prepare-loaded-slot');}
  result=r;phase=r?.ok?'ready':'error';if(r?.ok)operationId=id;else release(id);changed();return r;
 }
 async function apply(){if(!inspect().canApply)return failure('OPERATION_BUSY','apply-loaded-slot');const id=operationId,abort=controller=new host.AbortController();phase='applying';changed();let r;try{r=await api.applySessionRestore(id,{signal:abort.signal});}catch(e){r=failure('RECOVERY_PENDING','apply-loaded-slot',{reason:String(e.message),operationId:id,applicationAttempted:true,stateApplied:null});}
  if(!r||r.ok&&(r.value?.stateApplied!==true||r.value?.receiptVerified!==true))r=failure('RECOVERY_PENDING','apply-loaded-slot',{operationId:id,applicationAttempted:true,stateApplied:r?.value?.stateApplied??null});
  const facts=r.ok?r.value:r.details||{};blocked=r.code==='RECOVERY_PENDING'&&(facts.applicationAttempted||facts.stateApplied!==false||facts.pending?.length);result=r;phase=r.ok?'done':'error';controller=null;release(id);if(!blocked)operationId=null;changed();return r;
 }
 function cancel(){if(phase==='applying'){controller?.abort();return ok({cancelRequested:true,inFlight:true});}if(blocked)return ok({cancelled:false,resultRetained:true});revision++;controller?.abort();controller=null;release(operationId);operationId=null;phase='idle';selected=null;changed();return ok({cancelled:true});}
 return {inspect,select,prepare,apply,cancel,dispose(){if(disposed)return;cancel();disposed=true;}};
}
async function copyPreparedLoadedText(host,prepared){
 if(!prepared?.text)return '请先准备普通存档。';
 try{
  const clipboard=host.navigator?.clipboard;
  if(typeof clipboard?.writeText!=='function')return '浏览器不支持写入剪贴板，请下载 .save。';
  await clipboard.writeText(prepared.text);
  return '普通存档正文已复制，请注意剪贴板隐私。';
 }catch{return '浏览器未允许复制，请重试或下载 .save。';}
}

async function prepareLoadedSlotFile(host,api,config,row,signal){
 const ref={slotId:row.slotId,recordSha256:row.recordSha256};
 const result=await api.readLoadedSlot(ref,config.budgets.workingSlotBudget,config.budgets,
  {signal,loadedArchiveBudget:config.nested});
 if(!result.ok)return result;
 if(signal.aborted)return failure('CANCELLED','loaded-file');
 const v=result.value;
 if(v.slotId!==ref.slotId||v.recordSha256!==ref.recordSha256||typeof v.text!=='string'||!v.text)
  return failure('TARGET_CHANGED','loaded-file');
 const blob=new host.Blob([v.text],{type:'application/octet-stream'});
 if(await blob.text()!==v.text)return failure('HASH_MISMATCH','loaded-file');
 const sha256=await createByteTools(host).sha256(new Uint8Array(await blob.arrayBuffer()));
 if(signal.aborted)return failure('CANCELLED','loaded-file');
 return ok({blob,text:v.text,sha256,filename:'AutoBackup-loaded-'+sha256.slice(0,16)+'.save'});
}

async function populateLoadedSummaries(host,api,config,entries,signal){
 for(const {row,show} of entries){
  if(signal.aborted)return;
  try{
   const result=await api.readLoadedSlot({slotId:row.slotId,recordSha256:row.recordSha256},
    config.budgets.workingSlotBudget,config.budgets,{signal,loadedArchiveBudget:config.nested});
   if(signal.aborted)return;
   if(result.ok&&result.value.recordSha256===row.recordSha256){
    const info=loadedSlotSummary(host,result.value.text);
    if(info)show(info);
   }
  }catch{ /* A preview is optional. Keep the original row and its controls. */ }
  if(signal.aborted)return;
  await new Promise(resolve=>host.setTimeout(resolve,100));
 }
}

// Only repeat metadata reads. No mutation or restore callback enters this loop.
async function readLoadedSlotPage(host, api, budgets, after, options, onBusy, delayMs=100){
 const {signal}=options;
 while(!signal.aborted){
  const overrides=await api.listLoadedSlotOverrides(budgets.workingSlotBudget,options);
  if(signal.aborted)return null;
  const originals=overrides.ok?await api.listLoadedSaves({after,limit:50},budgets,options):null;
  if(signal.aborted)return null;
  const problem=!overrides.ok?overrides:!originals.ok?originals:null;
  if(problem?.code!=='OPERATION_BUSY')return {overrides,originals,problem};
  onBusy();
  if(signal.aborted)return null;
  await new Promise(resolve=>{
   const finish=()=>{host.clearTimeout(timer);signal.removeEventListener('abort',finish);resolve();};
   const timer=host.setTimeout(finish,delayMs);
   signal.addEventListener('abort',finish,{once:true});
  });
 }
 return null;
}
function installLoadedSlotsUI(host,api,fallback){
 const doc=host.document;if(!doc?.createElement||!doc.body||doc.getElementById('ab2-loaded-panel'))return {dispose(){}};
 const cleanup=[],el=(tag,text,parent)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;parent?.appendChild(n);return n;},on=(n,t,f)=>{n.addEventListener(t,f);cleanup.push(()=>n.removeEventListener(t,f));};
 let disposed=false,busy=false,listing=false,token=0,abort=null,config=null,parameters=null,metadata=new Map(),cursor=null,hasMore=false,page=0,pendingAction=null,lastResult=null;
 const menu=el('li'),toggle=el('button','已载入存档',menu);menu.id='ab2-loaded-menu-item';toggle.type='button';toggle.id='ab2-loaded-open';
 const panel=el('section',undefined,doc.body);panel.id='ab2-loaded-panel';panel.hidden=true;panel.setAttribute('role','dialog');panel.setAttribute('aria-label','已载入存档');toggle.setAttribute('aria-controls',panel.id);toggle.setAttribute('aria-expanded','false');
 const style=el('style',undefined,panel);style.textContent='#ab2-loaded-panel{position:fixed;inset:6vh 4vw;z-index:10050;background:#222;color:#eee;border:1px solid #aaa;padding:1em;overflow:auto;text-align:left}#ab2-loaded-panel[hidden]{display:none!important}#ab2-loaded-panel .savesListRow{min-width:42em;border-bottom:1px solid #555;padding:.4em}#ab2-loaded-panel .saveGroup{display:grid;grid-template-columns:2em 10em minmax(8em,1fr) minmax(10em,2fr) 4em;gap:.5em}#ab2-loaded-panel .saveName,#ab2-loaded-panel .saveDetails{overflow-wrap:anywhere}#ab2-loaded-panel button{margin:.2em;font:inherit}#ab2-loaded-panel label{display:block;margin:.5em 0}#ab2-loaded-panel :focus-visible{outline:2px solid currentColor}';
 el('h2','已载入存档',panel);el('p','存档使用独立库，原生槽位不覆盖。列表为元数据观察，读档时完整核验并先保护当前进度。删除清空独立槽位，来源ZIP继续保留；完整原生页面其余功能仍待接入。',panel);
 const budgetParent=el('div',undefined,panel),title=el('input',undefined,el('label','保存说明（最多256字符）',panel));budgetParent.id='ab2-loaded-budget-host';title.id='ab2-loaded-title';title.maxLength=256;
 const controls=el('div',undefined,panel),button=(text,id,parent,fn)=>{const n=el('button',text,parent);n.type='button';n.id='ab2-loaded-'+id;if(/^(save|load|delete|export|preview)-/.test(id))n.onclick=fn;else on(n,'click',fn);return n;};
 const message=el('p','请核对可修改的处理预算后刷新列表。',panel);message.id='ab2-loaded-message';message.setAttribute('role','status');message.setAttribute('aria-live','polite');
 const list=el('div',undefined,panel);list.id='ab2-loaded-list';const confirmBox=el('section',undefined,panel),prompt=el('p',undefined,confirmBox),ack=el('input',undefined,el('label','我已核对以上操作并确认',confirmBox));ack.type='checkbox';ack.id='ab2-loaded-confirm';confirmBox.hidden=true;
 const describe=r=>r?.ok?'操作完成':(r?.code||'OPERATION_FAILED')+(r?.details?.reason?'：'+r.details.reason:'');
 const allowed=()=>{try{return !!host.Config?.saves&&(typeof host.Config.saves.isAllowed!=='function'||!!host.Config.saves.isAllowed());}catch(_){return false;}};
 const flow=createLoadedSlotRestoreFlow(host,api,()=>render());
 function mount(){if(disposed)return;const native=doc.getElementById('menu-item-saves');if(native?.parentNode)native.insertAdjacentElement('afterend',menu);else fallback?.appendChild(menu);}
 function render(){if(disposed)return;const s=flow.inspect();panel.dataset.phase=busy?'working':s.phase;panel.dataset.blocked=String(!!s.blocked);toggle.disabled=false;refresh.disabled=busy||s.phase==='applying'||!!s.blocked;create.disabled=busy||!config||!allowed()||!!s.blocked||s.phase==='applying';more.disabled=busy||!config||!hasMore||!!s.blocked||s.phase==='applying';prev.disabled=busy||page===0;next.disabled=busy||(page+1)*10>=metadata.size;commit.disabled=busy||!ack.checked||(!pendingAction&&!s.canApply)||!!s.blocked;confirmBox.hidden=!pendingAction&&!['preparing','ready','applying'].includes(s.phase);if(s.result)message.textContent=describe(s.result)+(s.result.ok&&s.phase==='done'?'；实际应用及回执已核验。':s.blocked?'；保留保护材料和操作编号 '+s.operationId+'，等待人工处理。':'');}
 let previews,exportJob,preparedFile;
 const output=el('section',undefined,panel);output.hidden=true;
 const outputLabel=el('p',undefined,output);
 button('下载 .save','download',output,()=>{
  if(!preparedFile)return;
  try{
   const url=host.URL.createObjectURL(preparedFile.blob);
   try{
    const link=doc.createElement('a');link.href=url;link.download=preparedFile.filename;link.click();
    message.textContent='已请求下载，请检查文件是否落盘。';
   }finally{host.setTimeout(()=>host.URL.revokeObjectURL(url),4000);}
  }catch{message.textContent='下载失败，请检查浏览器设置后重试。';}
 });
 button('复制普通存档正文','copy',output,async()=>{
  const selected=preparedFile;
  if(!selected)return;
  const status=await copyPreparedLoadedText(host,selected);
  if(!disposed&&preparedFile===selected)message.textContent=status;
 });
 function stopPreviews(){
  previews?.abort();previews=null;exportJob?.abort();exportJob=null;preparedFile=null;output.hidden=true;
 }
 async function exportRow(row){
  if(!config||busy||disposed||flow.inspect().blocked||flow.inspect().phase==='applying')return;
  clear();
  const job=exportJob=new host.AbortController();
  message.textContent='正在核对所选独立槽位…';
  try{
   const result=await prepareLoadedSlotFile(host,api,config,row,job.signal);
   if(job.signal.aborted||disposed||job!==exportJob)return;
   if(!result.ok){message.textContent='无法导出，请刷新后重试。'+describe(result);return;}
   preparedFile=result.value;
   outputLabel.textContent=(row.title||'独立存档')+' · '+preparedFile.blob.size+' 字节 · '+preparedFile.filename;
   output.hidden=false;
   message.textContent='普通存档已准备，仅包含该次读取的 .save 正文，不含完整会话或附件。';
   output.querySelector('button').focus();
  }catch{if(!job.signal.aborted)message.textContent='独立槽位读取或文件核对失败，请重试。';}
 }
 function clear(){stopPreviews();pendingAction=null;ack.checked=false;flow.cancel();render();}
 function configure(){const r=parameters.read();if(!r.ok)throw Object.assign(Error(describe(r)),{code:r.code});const f=api.createCloneTransfer();try{const q=f.configure(r.value.configuration);if(!q.ok)throw Object.assign(Error(describe(q)),{code:q.code});const view=f.inspect().admissionBudgets;return {budgets:view.budgets,nested:view.loadedArchiveBudget};}finally{f.dispose();}}
 async function refreshRows(append=false){
  if(busy||flow.inspect().blocked||flow.inspect().phase==='applying')return;
  clear();
  const t=++token;
  abort=new host.AbortController();
  busy=listing=true;
  config=null;
  message.textContent='正在读取独立槽位…';
  render();
  try{
   const nextConfig=configure();
   const result=await readLoadedSlotPage(host,api,nextConfig.budgets,append?cursor:null,
    {signal:abort.signal,loadedArchiveBudget:nextConfig.nested},
    ()=>{if(t===token)message.textContent='游戏或实时记录正忙，空闲后继续读取。';});
   if(!result||disposed||t!==token)return;
   const {overrides,originals,problem}=result;
   if(problem)throw Object.assign(Error(describe(problem)),{code:problem.code});
   config=nextConfig;
   if(!append){metadata.clear();page=0;}for(const row of originals.value.entries)metadata.set(row.loadedSaveId,{slotId:row.loadedSaveId,recordSha256:row.recordSha256,title:row.kind+' / '+(row.slotRef?row.slotRef.backend+':'+row.slotRef.id:row.entryId),updatedAt:row.format==='ab2-partial-save-v1'?'部分导入普通档，读取时复核原包和正文摘要':'来源原包',status:'saved'});for(const row of overrides.value.entries)metadata.set(row.slotId,row);cursor=originals.value.after;hasMore=originals.value.hasMore;draw();message.textContent='已读取 '+metadata.size+' 条独立槽记录（含空标记）'+(hasMore?'；仍有来源，请继续读取。':'。');}catch(e){if(t===token)message.textContent=(e.code||'LIST_FAILED')+'：'+e.message;}finally{if(!disposed&&t===token){listing=busy=false;abort=null;render();}}}
 function choose(kind,row){if(busy||!config||flow.inspect().blocked||flow.inspect().phase==='applying')return;clear();if(kind==='load'){flow.select({slotId:row.slotId,recordSha256:row.recordSha256},config.budgets,config.nested);prompt.textContent='准备该槽位的完整保护；准备成功后仍需勾选确认并点击“确认执行”。';void flow.prepare();}else{pendingAction={kind,row};prompt.textContent=kind==='save'?'确认保存当前完整进度到独立槽位 '+row.slotId+'？已有内容会被覆盖，原始来源ZIP保留。':'确认清空独立槽位 '+row.slotId+'？不会删除来源ZIP或原生存档。';}ack.checked=false;render();}
 function draw(){
  stopPreviews();
  list.replaceChildren();
  const rows=[...metadata.values()].sort((a,b)=>a.slotId.localeCompare(b.slotId));
  const header=el('div',undefined,list);header.className='savesListRow';
  const group=el('div',undefined,header);group.className='saveGroup';
  for(const text of ['#','保存/读取','存档名称','段落 / 天数 / 时间','删除'])el('div',text,group);
  for(const [offset,row]of rows.slice(page*10,page*10+10).entries()){
   const n=el('div',undefined,list);n.className='savesListRow';n.dataset.slotId=row.slotId;
   const g=el('div',undefined,n);g.className='saveGroup';
   el('div',String(page*10+offset+1),g).className='saveId';
   const actions=el('div',undefined,g);actions.className='saveButton';
   const save=button('保存','save-'+row.slotId,actions,()=>choose('save',row));save.disabled=!allowed();
   const empty=row.status==='deleted';
   const load=button('读取','load-'+row.slotId,actions,()=>choose('load',row));load.disabled=empty;
   if(!empty)button('导出','export-'+row.slotId,actions,()=>void exportRow(row));
   const name=el('div',empty?'空槽位（已清空）':row.title||'独立存档',g);name.className='saveName';
   const details=el('div',undefined,g);details.className='saveDetails';
   const summary=el('div',row.updatedAt||'',details);
   const more=el('details',undefined,details);el('summary','详情',more);
   el('div','位置 '+row.slotId,more);
   el('div','记录 SHA-256 '+row.recordSha256,more);
   if(row.updatedAt)el('div',row.updatedAt,more);
   if(!empty&&config&&api.readLoadedSlot){
    const preview=button('预览','preview-'+row.slotId,details,async()=>{
     if(busy||disposed||preview.disabled)return;
     previews?.abort();
     const job=previews=new host.AbortController();
     preview.disabled=true;
     try{
      await populateLoadedSummaries(host,api,config,[{row,show:info=>{
       if(info.title&&!row.revision)name.textContent=info.title;
       const time=info.time===null?row.updatedAt:new Date(info.time).toLocaleString();
       summary.textContent=[info.passage,info.days===null?'':'第 '+info.days+' 天',time].filter(Boolean).join(' · ');
       n.dataset.preview='ready';
      }}],job.signal);
      if(!job.signal.aborted&&n.dataset.preview!=='ready')summary.textContent='预览不可用，原件保留';
     }finally{preview.disabled=false;}
    });
   }
   const remove=button('删除','delete-'+row.slotId,g,()=>choose('delete',row));remove.disabled=empty;
  }
 }
 const refresh=button('刷新列表','refresh',controls,()=>void refreshRows()),create=button('保存到新的独立位置','new',controls,()=>{if(config)choose('save',{slotId:host.crypto.randomUUID(),recordSha256:null});}),more=button('继续读取来源','more',controls,()=>void refreshRows(true)),prev=button('上一页','prev',controls,()=>{page--;clear();draw();}),next=button('下一页','next',controls,()=>{page++;clear();draw();});
 const commit=button('确认执行','commit',confirmBox,async()=>{if(busy||!ack.checked||flow.inspect().blocked)return;if(!pendingAction){if(flow.inspect().canApply)await flow.apply();render();return;}const action=pendingAction,c=config,titleAtClick=title.value,actionToken=++token;pendingAction=null;ack.checked=false;busy=true;abort=new host.AbortController();render();try{if(action.kind==='save'&&!allowed())throw Object.assign(Error('当前游戏不允许保存'),{code:'SAVES_NOT_ALLOWED'});const selection={slotId:action.row.slotId,recordSha256:action.row.recordSha256},o={signal:abort.signal,loadedArchiveBudget:c.nested};lastResult=action.kind==='save'?await api.saveLoadedSlot(selection,titleAtClick,c.budgets.workingSlotBudget,c.budgets,o):await api.deleteLoadedSlot(selection,c.budgets.workingSlotBudget,c.budgets,o);if(disposed||actionToken!==token)return;message.textContent=describe(lastResult)+(lastResult?.details?.committed?'；已有写入，需重新读取核对。':'');if(lastResult.ok){metadata.set(lastResult.value.slotId,{...action.row,...lastResult.value,title:action.kind==='save'?titleAtClick:'',updatedAt:new Date().toISOString()});draw();}}catch(e){if(!disposed)message.textContent=(e.code||'OPERATION_FAILED')+'：'+e.message;}finally{busy=false;abort=null;render();}});
 function ensureParameters(){if(!parameters&&!disposed)parameters=createCloneImportParameterForm(host,budgetParent,true);}
 function activateInPage(){if(disposed)return;panel.hidden=false;toggle.setAttribute('aria-expanded','true');ensureParameters();if(!lastResult&&!metadata.size)message.textContent='核对预算并刷新列表；保存限制遵循游戏当前状态。';render();if(!pendingAction&&!flow.inspect().blocked&&!busy)void refreshRows();}
 function deactivateInPage(){if(disposed)return;stopPreviews();if(busy){token++;abort?.abort();if(listing){listing=busy=false;abort=null;}}flow.cancel();pendingAction=null;ack.checked=false;render();}
 on(ack,'change',render);function close(){stopPreviews();panel.hidden=true;toggle.setAttribute('aria-expanded','false');if(busy){token++;abort?.abort();if(listing){listing=busy=false;abort=null;}}flow.cancel();pendingAction=null;ack.checked=false;render();toggle.focus();}button('取消当前操作','cancel',confirmBox,()=>{clear();});button('关闭','close',panel,close);
 on(toggle,'click',()=>{if(!panel.hidden)return;panel.hidden=false;toggle.setAttribute('aria-expanded','true');ensureParameters();message.textContent=lastResult?describe(lastResult):'核对预算并刷新列表；保存限制遵循游戏当前状态。';refresh.focus();render();if(!pendingAction&&!flow.inspect().blocked)void refreshRows();});on(panel,'keydown',e=>{if(e.key==='Escape'){e.preventDefault();close();}});
 mount();if(host.jQuery){const target=host.jQuery(doc),event=':storyready.ab2LoadedSlotsMenu';target.on(event,mount);cleanup.push(()=>target.off(event,mount));}render();return {ensureParameters,activateInPage,deactivateInPage,dispose(){if(disposed)return;disposed=true;stopPreviews();token++;abort?.abort();flow.dispose();for(const fn of cleanup)fn();menu.remove();panel.remove();}};
}
