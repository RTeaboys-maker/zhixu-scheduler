'use strict';
// Explicit action list. Neither imported data nor HTML attributes are executed as code.
const actions={
  go,backup,restore,print:()=>window.print(),openTable,manage,editTable,importPanel,run,exportPanel,
  excelOut,batch,task,manual,removeTask,segments,mutex,room,extend,toggle,withdraw,clearFree,
  undo,inspectRule,unlockAt,saveRules,csv,slotNames,planCell,chief,
  markRuleLine,clearRuleSlots,importRules,removeAutoRule,
  lockLine,fixedPanel,readingPanel,periodLimitPanel,editPeriodLimits,
  toggleOverview,zoomBoard,toggleSwaps,swapTo,
  fixedClasses(select){modal.querySelectorAll('[name="fixedClass"]').forEach(el=>el.checked=select)},
  editChiefs(){byClassPlan=true;go(2)},
  planMode(mode){byClassPlan=mode;render()},
  switchView(index){view=index;who='';go(1)},
  switchRule(value){kind=value;item='';render()},
  close(){modal.close()},
};
function actionFor(text){
  const action=text==='modal.close()'?'close()':text;
  const m=/^([A-Za-z]+)\((.*)\)$/.exec(action);
  if(!m||!Object.hasOwn(actions,m[1]))throw Error('未知操作');
  const args=JSON.parse('['+m[2].replaceAll("'",'"')+']');
  return ()=>actions[m[1]](...args);
}
document.addEventListener('click',e=>{
  const menu=$('accountTools');
  if(menu?.open&&(!menu.contains(e.target)||e.target.closest('button')))menu.open=false;
  const element=e.target.closest('button[data-action],button[data-slot]');
  if(!element||element.disabled)return;
  if(element.dataset.slot)return mark(element,...element.dataset.slot.split(',').map(Number));
  actionFor(element.dataset.action)();
});
document.addEventListener('keydown',e=>{
  const menu=$('accountTools');
  if(e.key==='Escape'&&menu?.open){menu.open=false;menu.querySelector('summary').focus()}
});
document.addEventListener('change',e=>{
  const el=e.target;
  if(['consider','scope'].includes(el.id)&&$('timeEstimate'))$('timeEstimate').textContent=solveEstimate($('scope')?[p]:db.tables.filter(t=>selected.has(t.id)),$('consider').checked,$('scope')?.value||'');
  if(el.id==='unlimited')$('secs').disabled=el.checked;
  if(el.dataset.tableIndex!==undefined)choose(Number(el.dataset.tableIndex),el.checked);
  if(el.dataset.change==='table')openTable(el.selectedIndex,page);
  if(el.dataset.change==='who'){who=el.value;go(1)}
  if(el.dataset.change==='item'){item=el.value;render()}
  if(el.dataset.change==='ruleSource'){
    const source=db.tables.find(t=>t.id===el.value&&t!==p);
    $('ruleTypes').innerHTML=source?ruleChoices(source):'';
  }
});
document.addEventListener('input',e=>{
  if(e.target.dataset.filter==='tables')filterRows(e.target.value);
});
