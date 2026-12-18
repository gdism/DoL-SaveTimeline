// Resource limits for one existing operation; editing never authorizes restoration.
function installCloneAdmissionBudgetEditor(host,parent,flow,perform,edited){
 const doc=host.document,limits=cloneAdmissionBudgetLimits(),labels={zipBudget:'全量ZIP校验',runtimeLogBudget:'操作日志接收',loadedSaveBudget:'已载入存档原包库',loadedArchiveBudget:'原ZIP逐层核验',workingSlotBudget:'可变已载入槽位',storageBudget:'恢复前保护读取',attachmentBudgets:'存档完整回溯链附件',liveTimelineBudgets:'整个回溯库'};
 const names={snapshot:'冻结清单',frontier:'运行记录截止核对',audit:'完整链审核',compression:'链压缩/解压',binding:'正常存档与链绑定',envelope:'完整封装',maxEntries:'条目数量',maxArchiveBytes:'整个ZIP字节',maxEntryBytes:'单条目字节',maxBytes:'累计编码字节',maxMs:'耗时（毫秒）',maxDepth:'嵌套层数',maxRecords:'记录行数',maxTableEncodedBytes:'各表累计编码字节',maxQueues:'运行队列数',maxPendingNodes:'待落盘校验节点数',maxReads:'存储读取次数',maxPayloadBytes:'累计正文编码字节',maxExpandedBytes:'解压内容字节',maxCompressedBytes:'压缩内容字节',maxNormalChars:'正常存档文本字符',maxChainChars:'链文本字符',maxChars:'封装文本字符'};
 const el=(tag,text,p)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;p?.appendChild(n);return n;};
 const root=el('details',undefined,parent);root.id='ab2-clone-admission-budget-host';el('summary','调整此操作的组件预算',root);
 el('p','一次只保存一组完整预算；数量、字节、字符和毫秒分别计量。不会自动继续恢复。原操作缺少的值保持空白，请明确填写；本表不改变历史保留数量。',root);
 const selector=el('select',undefined,el('label','要调整的内容',root));selector.id='ab2-clone-admission-group';
 for(const [key,title]of Object.entries(labels)){const option=el('option',title,selector);option.value=key;}selector.value='zipBudget';
 const fieldsBox=el('div',undefined,root),save=el('button','只保存本组预算',root);save.type='button';save.id='ab2-clone-admission-save';
 let fields=[],displayed=null,disposed=false,lastState=null,lastActive=false;
 function selectedBudget(s){return selector.value==='loadedArchiveBudget'?s.admissionBudgets?.loadedArchiveBudget:s.admissionBudgets?.budgets?.[selector.value];}
 function build(s){while(fieldsBox.children.length)fieldsBox.children[0].remove();fields=[];const budget=selectedBudget(s),spec=limits[selector.value];
  function walk(maxima,current,path,p){for(const [key,max]of Object.entries(maxima)){const next=[...path,key];if(typeof max==='object'){const box=el('fieldset',undefined,p);el('legend',names[key],box);walk(max,current?.[key],next,box);}else{const n=el('input',undefined,el('label',names[key]+'（1—'+max+'）',p));n.type='number';n.min='1';n.max=String(max);n.step='1';n.id='ab2-clone-admission-'+selector.value+'-'+next.join('-');n.value=Number.isSafeInteger(current?.[key])?String(current[key]):'';n.oninput=edited;fields.push({n,path:next});}}}
  if(spec)walk(spec,budget,[],fieldsBox);
 }
 function render(s,active){if(disposed)return;lastState=s;lastActive=active;const key=selector.value+':'+(s.operationId||'')+':'+host.JSON.stringify(selectedBudget(s)??null);if(key!==displayed){displayed=key;build(s);}const enabled=!!s.operationId&&['ready','pending'].includes(s.phase)&&!active;selector.disabled=!enabled;save.disabled=!enabled;for(const {n}of fields)n.disabled=!enabled;}
 function change(){displayed=null;edited();if(lastState)render(lastState,lastActive);}
 function submit(){if(save.disabled||disposed)return;const budget={};try{for(const {n,path}of fields){const value=/^[1-9][0-9]*$/.test(n.value.trim())?Number(n.value):NaN;if(!Number.isSafeInteger(value)||value>Number(n.max))throw Object.assign(Error('请填写范围内的正整数：'+path.join('.')),{code:'REQUEST_INVALID'});let target=budget;for(const key of path.slice(0,-1))target=target[key]??={};target[path.at(-1)]=value;}const patch={[selector.value]:budget};copyCloneAdmissionBudgetPatch(host,patch);void perform(()=>flow.reviseAdmissionBudget(patch));}catch(e){void perform(()=>failure(e.code||'REQUEST_INVALID','edit-clone-admission-budget',{reason:e.message,stateApplied:false}));}}
 selector.addEventListener('change',change);save.addEventListener('click',submit);
 return {render,dispose(){disposed=true;selector.removeEventListener('change',change);save.removeEventListener('click',submit);for(const {n}of fields)n.oninput=null;root.remove();}};
}
