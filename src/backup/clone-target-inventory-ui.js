// Explicit frozen-protection lookup. The preview never supplies restoration or removal consent.
function installCloneTargetInventoryUI(host,parent,api,flow,perform,clearConsent,prefix){
 if(typeof api.inspectCloneTargetExtras!=='function')return {render(){},cancel(){},dispose(){}};
 const data=createDataTools(host.JSON),doc=host.document,el=(tag,text,p)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;p?.appendChild(n);return n;};
 const labels={'implicit-records':'隐式备份','stored-attachments':'备份链附件','loaded-archives':'已导入的原 ZIP','loaded-entries':'已载入存档来源映射','loaded-slots':'已载入可变槽位（含删除标记）','runtime-logs':'操作日志','timeline.profiles':'回溯来源','timeline.branches':'回溯分支','timeline.writers':'回溯写入身份记录','timeline.nodes':'回溯节点','timeline.payloads':'回溯节点正文','timeline.jobs':'回溯校验记录','timeline.replayContexts':'回溯原生上下文','native-slots':'原生存档槽位'};
 const root=el('details',undefined,parent);root.id=prefix+'-inventory';el('summary','核对保护时点的额外记录',root);
 el('p','明确点击后读取已保存的完整保护。这里只核对保护冻结时点；之后的新步和新存档不在这份清单内，查看不会恢复或移除任何记录。',root);
 const readButton=el('button','查看已保存保护中的记录差异',root);readButton.type='button';readButton.id=prefix+'-inventory-read';
 const status=el('p',undefined,root);status.id=prefix+'-inventory-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 const table=el('table',undefined,root),head=el('tr',undefined,el('thead',undefined,table));for(const title of ['记录范围','包外额外记录 C','同 ID 冲突','相同','来源独有','无法分类'])el('th',title,head);const body=el('tbody',undefined,table);table.hidden=true;
 let disposed=false,controller=null,context=null,result=null;
 const key=s=>data.stringify({operationId:s.operationId,protectionId:s.protectionId,sourceArchiveSha256:s.sourceArchiveSha256,admissionBudgets:s.admissionBudgets});
 const valid=s=>!!s.operationId&&!!s.protectionId&&!!s.admissionBudgets?.budgets&&!!s.admissionBudgets?.loadedArchiveBudget;
 function cancel(){controller?.abort();}
 function render(active){if(disposed)return;const s=flow.inspect(),current=key(s);if(context!==null&&context!==current){cancel();result=null;context=null;}readButton.disabled=active||!!controller||!valid(s);table.hidden=!result?.ok;root.dataset.phase=controller?'reading':result?.ok?'complete':result?'error':'idle';
  if(controller)status.textContent=controller.signal.aborted?'已请求取消核对，等待原读取结束；尚未恢复或移除。':'正在重新校验原件和保护覆盖，尚未恢复或移除。';
  else if(result?.ok)status.textContent='已核对保护时点共 '+result.rowsChecked+' 行。未声明或仅部分声明的范围不当作空库；原生槽位和日志当前不提供移除。此结果不是当前使用库的实时清单，仍未执行移除。';
  else if(result)status.textContent='未完成：'+result.code+(result.reason?'：'+result.reason:'')+'。保护材料保留，可处理原因后手动重查。';
  else status.textContent=valid(s)?'尚未读取差异；查看后仍需重新勾选恢复确认。':'请先完成保护准备，或按操作编号查看已有导入记录。';
 }
 async function read(){let own;try{if(disposed||controller)return failure('OPERATION_BUSY','clone-target-inventory-preview');const s=flow.inspect();if(!valid(s))return failure('CLONE_PROTECTION_INCOMPLETE','clone-target-inventory-preview');context=key(s);result=null;own=controller=new host.AbortController();
   const c=data.nativeData(s.admissionBudgets),budgets={...c.budgets,loadedLibraryBudgets:data.nativeData(c.budgets),loadedArchiveBudget:c.loadedArchiveBudget};delete budgets.loadedSaveBudget;delete budgets.workingSlotBudget;
   render(true);const reply=await api.inspectCloneTargetExtras(s.protectionId,budgets,{signal:own.signal});if(disposed||own.signal.aborted||context!==key(flow.inspect()))return failure('CANCELLED','clone-target-inventory-preview');
   if(!reply?.ok){result={ok:false,code:reply?.code||'CLONE_INVENTORY_FAILED',reason:reply?.details?.reason||''};return reply||failure(result.code,'clone-target-inventory-preview');}
   const v=reply.value,sha=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x),fields=['sourceOnly','targetOnly','identical','conflict','unclassified'];
   if(v?.format!=='ab2-clone-target-inventory-v1'||v.operationId!==s.protectionId||v.sourceArchiveSha256!==s.sourceArchiveSha256||!sha(v.headerSha256)||!sha(v.targetArchiveSha256)||v.recordsRemoved!==0||v.stateApplied!==false||v.persistentDataWritten!==false||v.removalAuthorized!==false||v.liveStateRevalidated!==false||!Number.isSafeInteger(v.rowsChecked)||v.rowsChecked<0||!Array.isArray(v.groups)||v.groups.length!==Object.keys(labels).length||new Set(v.groups.map(g=>g.name)).size!==v.groups.length||v.groups.some(g=>!Object.hasOwn(labels,g.name)||!g.counts||fields.some(k=>!Number.isSafeInteger(g.counts[k])||g.counts[k]<0)))throw Object.assign(Error('保护库存结果与当前操作绑定不一致'),{code:'CLONE_PARTICIPANT_UNVERIFIED'});
   const groups=data.nativeData(v.groups.map(g=>({name:g.name,counts:Object.fromEntries(fields.map(k=>[k,g.counts[k]])),sourceScope:g.sourceScope,targetScope:g.targetScope})));
   for(const child of Array.from(body.children))child.remove();for(const g of groups){const row=el('tr',undefined,body),unknown=g.sourceScope!=='declared'||g.targetScope!=='declared';el('td',labels[g.name]+(unknown?'（有未完整声明范围）':''),row);for(const k of ['targetOnly','conflict','identical','sourceOnly','unclassified'])el('td',String(g.counts[k]),row);}
   result={ok:true,rowsChecked:v.rowsChecked};return ok({frozenInventoryPreviewVerified:true,stateApplied:false,persistentDataWritten:false,recordsRemoved:0});
  }catch(e){if(!disposed)result={ok:false,code:e.code||'CLONE_INVENTORY_FAILED',reason:String(e.message)};return failure(e.code||'CLONE_INVENTORY_FAILED','clone-target-inventory-preview',{reason:e.message,stateApplied:false});}
  finally{if(controller===own)controller=null;if(!disposed)render(false);}
 }
 const click=()=>{clearConsent();void perform(read);};readButton.addEventListener('click',click);render(false);
 return {render,cancel,dispose(){disposed=true;cancel();readButton.removeEventListener('click',click);root.remove();}};
}
