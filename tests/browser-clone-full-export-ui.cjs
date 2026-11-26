module.exports=async function fullExportUI(input){
 const a=AutoBackup2Backup,r=AutoBackup2Rewind,J=JSON._real_stringify.bind(JSON),by=id=>document.getElementById('ab2-full-export-'+id),ensure=(v,m)=>{if(!v)throw Error(m);},pause=ms=>new Promise(f=>setTimeout(f,ms));
 for(let n=0;n<10000;n++){const s=r.inspectAutomaticTimelineRecording().value,h=r.inspectAutomaticHistoricalExtraction().value;if(!r.inspectReadPriority().value.realtimeBusy&&s.queues.allCapturedVerified&&(!h.background||h.phase==='complete'||h.phase==='inactive'))break;await pause(10);}
 ensure(by('open')&&by('panel').hidden,'full export UI missing');by('open').click();const c={budgets:input.budgets,loadedArchiveBudget:input.nestedBudget};
 for(const n of by('panel').querySelectorAll('input[data-clone-budget]'))if(n.value===''&&(!n.dataset.cloneBudget.startsWith('budgets.workingSlotBudget.')||c.budgets.workingSlotBudget)){let value=c;for(const k of n.dataset.cloneBudget.split('.'))value=value?.[k];ensure(Number.isSafeInteger(value),'missing explicit full export parameter');n.value=String(value/Number(n.dataset.cloneBudgetScale));}
 const before=a.captureSessionSnapshot().value.wire,click=HTMLAnchorElement.prototype.click,attempts=[];let output;
 try{HTMLAnchorElement.prototype.click=function(){attempts.push({href:this.href,filename:this.download});return click.call(this);};
  by('prepare').click();for(let n=0;n<30000;n++){if(by('panel').dataset.active==='false')break;await pause(10);}ensure(by('panel').dataset.phase==='ready'&&!by('download').disabled&&attempts.length===0,'full UI prepare failed or downloaded '+by('message').textContent);
  ensure(a.captureSessionSnapshot().value.wire===before,'full export changed current');const byteCount=Number(by('message').textContent.match(/（([0-9]+)字节）/)[1]);window.__ab2PlayerExportClick=true;for(let n=0;n<1000;n++){if(by('panel').dataset.phase==='download-requested'||by('panel').dataset.phase==='error')break;await pause(10);}
  ensure(by('panel').dataset.phase==='download-requested'&&by('panel').dataset.diskConfirmed==='false'&&attempts.length===1&&attempts[0].href.startsWith('blob:'),'download request not reported truthfully '+by('message').textContent);
  output={status:'passed',byteCount,filename:attempts[0].filename,explicitBudgetFields:true,prepareDidNotDownload:true,downloadRequested:true,diskConfirmed:false,cdpUserGesture:true,currentUnchanged:true,fullClone:false};
 }finally{HTMLAnchorElement.prototype.click=click;}by('close').click();return output;
};
