// Explicit frozen lookup; scoped C removal needs a separate confirmation after completed import.
function installCloneTargetInventoryUI(host,parent,api,flow,perform,clearConsent,prefix){
 if(typeof api.inspectCloneTargetExtras!=='function')return {render(){},cancel(){},dispose(){}};
 const data=createDataTools(host.JSON),doc=host.document,el=(tag,text,p)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;p?.appendChild(n);return n;};
 const labels={'implicit-records':'隐式备份','stored-attachments':'备份链附件','loaded-archives':'已导入的原 ZIP','loaded-entries':'已载入存档来源映射','loaded-slots':'已载入可变槽位（含删除标记）','runtime-logs':'操作日志','timeline.profiles':'回溯来源','timeline.branches':'回溯分支','timeline.writers':'回溯写入身份记录','timeline.nodes':'回溯节点','timeline.payloads':'回溯节点正文','timeline.jobs':'回溯校验记录','timeline.replayContexts':'回溯原生上下文','native-slots':'原生存档槽位'};
 const root=el('details',undefined,parent);root.id=prefix+'-inventory';el('summary','核对保护时点的额外记录',root);
 el('p','明确点击后读取已保存的完整保护。这里只核对保护冻结时点；之后的新步和新存档不在这份清单内，清单包含接收来源原包及正常存档所需的原件和映射。查看不会恢复或移除任何记录。',root);
 const readButton=el('button','查看已保存保护中的记录差异',root);readButton.type='button';readButton.id=prefix+'-inventory-read';
 const status=el('p',undefined,root);status.id=prefix+'-inventory-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 const table=el('table',undefined,root),head=el('tr',undefined,el('thead',undefined,table));for(const title of ['记录范围','包外额外记录 C','同 ID 冲突','相同','来源独有','无法分类'])el('th',title,head);const body=el('tbody',undefined,table);table.hidden=true;
 let disposed=false,controller=null,context=null,result=null,preview=null,activity='read',removeAck=null,removeButton=null;
 if(typeof api.removeCloneLoadedSlotExtras==='function'){
  el('p','导入完成后，可以另行移除这批额外可变槽位的正文。其他额外记录保留；完整原件仍在保护包中。',root);
  removeAck=el('input',undefined,el('label','我确认只移除保护时点包外的已载入可变槽位正文，保留删除标记和完整后台原件',root));removeAck.type='checkbox';removeAck.id=prefix+'-inventory-remove-confirm';
  removeButton=el('button','仅移除这批额外可变槽位的正文',root);removeButton.type='button';removeButton.id=prefix+'-inventory-remove';removeButton.addEventListener('click',removeClick);removeAck.addEventListener('change',ackChanged);
 }
 const archiveUI=typeof installCloneLoadedArchiveExtrasUI==='function'?installCloneLoadedArchiveExtrasUI(host,root,api,flow,perform,clearConsent,prefix):{render(){},cancel(){},dispose(){}};
 const normalUI=typeof installCloneNormalExtrasUI==='function'?installCloneNormalExtrasUI(host,root,api,flow,perform,clearConsent,prefix):{render(){},cancel(){},dispose(){}};
 const key=s=>data.stringify({operationId:s.operationId,protectionId:s.protectionId,sourceArchiveSha256:s.sourceArchiveSha256,admissionBudgets:s.admissionBudgets});
 const valid=s=>!!s.operationId&&!!s.protectionId&&!!s.admissionBudgets?.budgets&&!!s.admissionBudgets?.loadedArchiveBudget;
 function cancel(){controller?.abort();archiveUI.cancel();normalUI.cancel();}
 function canRemove(s){const g=preview?.slots;return result?.ok&&!result.removedScope&&s.phase==='complete'&&g?.sourceScope==='declared'&&g.targetScope==='declared'&&g.counts.targetOnly>0&&g.counts.conflict===0;}
 function render(active){if(disposed)return;const s=flow.inspect(),current=key(s);if(context!==null&&context!==current){cancel();result=null;preview=null;context=null;if(removeAck)removeAck.checked=false;}readButton.disabled=active||!!controller||!valid(s);table.hidden=!result?.ok;root.dataset.phase=controller?activity==='remove'?'removing':'reading':result?.ok?'complete':result?'error':'idle';
  if(removeAck){removeAck.disabled=!!active||!!controller||!canRemove(s);removeButton.disabled=removeAck.disabled||!removeAck.checked;}
  if(controller)status.textContent=controller.signal.aborted?'已请求取消，等待真实结果；保护材料和回执保留。':activity==='remove'?'正在重新核验保护和当前槽位，再移除限定范围的正文；其他记录保留。':'正在重新校验原件和保护覆盖，尚未恢复或移除。';
  else if(result?.removedScope)status.textContent='已核验 '+result.inactive+' 条额外可变槽位处于删除状态；完整后台原件保留，其他 C 尚未处理。当前进度未恢复或回滚。'+(result.lateCancel?'取消到达时本分项已完成，以核验结果为准。':'');
  else if(result?.ok)status.textContent='已核对保护时点共 '+result.rowsChecked+' 行。未声明或仅部分声明的范围不当作空库；原生槽位和日志当前不提供移除。此结果不是当前使用库的实时清单，仍未执行移除。';
  else if(result)status.textContent='未完成：'+result.code+(result.reason?'：'+result.reason:'')+'。保护材料保留，可处理原因后手动重查。';
  else status.textContent=valid(s)?'尚未读取差异；查看后仍需重新勾选恢复确认。':'请先完成保护准备，或按操作编号查看已有导入记录。';
  archiveUI.render(!!active||!!controller);
  normalUI.render(!!active||!!controller);
 }
 async function read(){let own;try{if(disposed||controller)return failure('OPERATION_BUSY','clone-target-inventory-preview');const s=flow.inspect();if(!valid(s))return failure('CLONE_PROTECTION_INCOMPLETE','clone-target-inventory-preview');context=key(s);result=null;preview=null;activity='read';if(removeAck)removeAck.checked=false;own=controller=new host.AbortController();
   const c=data.nativeData(s.admissionBudgets),budgets={...c.budgets,loadedLibraryBudgets:data.nativeData(c.budgets),loadedArchiveBudget:c.loadedArchiveBudget};delete budgets.loadedSaveBudget;delete budgets.workingSlotBudget;
   render(true);const reply=await api.inspectCloneTargetExtras(s.protectionId,budgets,{signal:own.signal});if(disposed||own.signal.aborted||context!==key(flow.inspect()))return failure('CANCELLED','clone-target-inventory-preview');
   if(!reply?.ok){result={ok:false,code:reply?.code||'CLONE_INVENTORY_FAILED',reason:reply?.details?.reason||''};return reply||failure(result.code,'clone-target-inventory-preview');}
   const v=reply.value,sha=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x),fields=['sourceOnly','targetOnly','identical','conflict','unclassified'];
   if(v?.format!=='ab2-clone-target-inventory-v1'||v.operationId!==s.protectionId||v.sourceArchiveSha256!==s.sourceArchiveSha256||!sha(v.headerSha256)||!sha(v.targetArchiveSha256)||v.recordsRemoved!==0||v.stateApplied!==false||v.persistentDataWritten!==false||v.removalAuthorized!==false||v.liveStateRevalidated!==false||!Number.isSafeInteger(v.rowsChecked)||v.rowsChecked<0||!Array.isArray(v.groups)||v.groups.length!==Object.keys(labels).length||new Set(v.groups.map(g=>g.name)).size!==v.groups.length||v.groups.some(g=>!Object.hasOwn(labels,g.name)||!g.counts||fields.some(k=>!Number.isSafeInteger(g.counts[k])||g.counts[k]<0)))throw Object.assign(Error('保护库存结果与当前操作绑定不一致'),{code:'CLONE_PARTICIPANT_UNVERIFIED'});
   const groups=data.nativeData(v.groups.map(g=>({name:g.name,counts:Object.fromEntries(fields.map(k=>[k,g.counts[k]])),sourceScope:g.sourceScope,targetScope:g.targetScope})));
   for(const child of Array.from(body.children))child.remove();for(const g of groups){const row=el('tr',undefined,body),unknown=g.sourceScope!=='declared'||g.targetScope!=='declared';el('td',labels[g.name]+(unknown?'（有未完整声明范围）':''),row);for(const k of ['targetOnly','conflict','identical','sourceOnly','unclassified'])el('td',String(g.counts[k]),row);}
   preview={headerSha256:v.headerSha256,sourceArchiveSha256:v.sourceArchiveSha256,slots:groups.find(g=>g.name==='loaded-slots')};result={ok:true,rowsChecked:v.rowsChecked};return ok({frozenInventoryPreviewVerified:true,stateApplied:false,persistentDataWritten:false,recordsRemoved:0});
  }catch(e){if(!disposed)result={ok:false,code:e.code||'CLONE_INVENTORY_FAILED',reason:String(e.message)};return failure(e.code||'CLONE_INVENTORY_FAILED','clone-target-inventory-preview',{reason:e.message,stateApplied:false});}
  finally{if(controller===own)controller=null;if(!disposed)render(false);}
 }
 function ackChanged(){render(flow.inspect().active);}
 function removeClick(){if(!removeAck?.checked||!canRemove(flow.inspect())||controller)return;removeAck.checked=false;clearConsent();void perform(remove);}
 async function remove(){let own;try{const s=flow.inspect();if(disposed||controller||!canRemove(s)||context!==key(s))return failure('OPERATION_BUSY','clone-loaded-extra-removal-ui');activity='remove';own=controller=new host.AbortController();render(true);const c=data.nativeData(s.admissionBudgets),reply=await api.removeCloneLoadedSlotExtras(s.protectionId,{headerSha256:preview.headerSha256,sourceArchiveSha256:preview.sourceArchiveSha256,extraRecords:'remove',scope:'loaded-slots'},c.budgets,{signal:own.signal,loadedArchiveBudget:c.loadedArchiveBudget});
   if(disposed||context!==key(flow.inspect()))return reply;if(!reply?.ok){result={ok:false,code:reply?.code||'CLONE_EXTRA_REMOVAL_FAILED',reason:reply?.details?.reason||''};return reply||failure(result.code,'clone-loaded-extra-removal-ui');}
   const v=reply.value;if(v?.scope!=='loaded-slots-only'||v.operationId!==s.protectionId||v.protectionHeaderSha256!==preview.headerSha256||v.phase!=='verified'||v.protectedOriginalsRetained!==true||v.stateApplied!==false||v.settingsApplied!==false||v.nativeSlotsWritten!==false||v.allTargetExtrasRemoved!==false||v.deletedMarkersRetained!==true||v.targetExtraSlots!==preview.slots.counts.targetOnly||v.inactiveSlotsVerified!==v.targetExtraSlots)throw Object.assign(Error('槽位分项移除结果未核验'),{code:'CLONE_PARTICIPANT_UNVERIFIED'});
   result={ok:true,removedScope:true,inactive:v.inactiveSlotsVerified,lateCancel:own.signal.aborted};return reply;
  }catch(e){if(!disposed)result={ok:false,code:e.code||'CLONE_EXTRA_REMOVAL_FAILED',reason:String(e.message)};return failure(e.code||'CLONE_EXTRA_REMOVAL_FAILED','clone-loaded-extra-removal-ui',{reason:e.message,stateApplied:false,persistentDataWritten:null});}
  finally{if(controller===own)controller=null;if(!disposed)render(false);}
 }
 const click=()=>{clearConsent();void perform(read);};readButton.addEventListener('click',click);render(false);
 return {render,cancel,dispose(){disposed=true;cancel();readButton.removeEventListener('click',click);removeButton?.removeEventListener('click',removeClick);removeAck?.removeEventListener('change',ackChanged);archiveUI.dispose();normalUI.dispose();root.remove();}};
}
