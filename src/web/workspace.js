
const Books=bookTools(E,XLSX,xlsxOutput(fflate,XLSX));
let byClassPlan=true;
function planTabs(){
 return '<div class="row"><div class="tabs">'+btn('按班级','planMode(true)',byClassPlan?'selected':'')+btn('任务明细','planMode(false)',byClassPlan?'':'selected')+'</div>'+
  (byClassPlan?'<input type="search" aria-label="查找班级或教师" placeholder="查找班级或教师" data-filter="tables"><small>补全的课时按总表计划显示。未分类课时按实排分布，待排部分默认计入正课。</small>':'')+'</div>';
}
function classPlan(){
 const {classes}=Books.index(p),subjects=Books.subjects(p),counts=E.allocation(p);
 if(!classes.length)return '<div class="card">请导入教学计划或添加任教任务。</div>';
 const groups=new Map();
 for(const q of p.tasks)for(const c of E.split(q.c)){
  const key=JSON.stringify([c,q.s]);
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(q);
 }
 const head='<tr><th rowspan="2">级段</th><th rowspan="2">班级</th><th rowspan="2">班主任</th>'+
   subjects.map(s=>'<th colspan="4">'+esc(s)+'</th>').join('')+'</tr><tr>'+
   subjects.map(()=>'<th>教师姓名</th><th>早自习</th><th>正课</th><th>晚自习</th>').join('')+'</tr>';
 const rows=classes.map((c,i)=>{
  const cells=subjects.map((s,j)=>{
   const list=groups.get(JSON.stringify([c,s]))||[];
   const values=[unique(list.map(q=>q.t||'活动')).join('、'),...E.periods.map((_,k)=>list.reduce((n,q)=>n+counts.get(q.id)[k],0))];
   return values.map((v,k)=>'<td><button type="button" title="'+esc(c+' · '+s+' · '+(E.periods[k-1]||'教师姓名'))+'" data-action="planCell('+i+','+j+','+(k-1)+')">'+(v?esc(v):'<span>＋</span>')+'</button></td>').join('');
  }).join('');
  return '<tr><th>'+esc(p.grade)+'</th><th>'+esc(c)+'</th><th>'+btn(esc(p.teachers?.[c]||'＋'),'chief('+i+')','link')+'</th>'+cells+'</tr>';
 }).join('');
 return '<section class="classplan"><table><thead>'+head+'</thead><tbody>'+rows+'</tbody></table></section>';
}
function chief(i){
 const c=Books.index(p).classes[i];
 show('班主任 · '+c,field('姓名','chief',p.teachers?.[c]),()=>{
  if(['__proto__','constructor','prototype'].includes(c))throw Error('班级名称无效');
  const next={...p,teachers:{...p.teachers,[c]:val('chief')}};
  const rule=p.rules?.find(r=>r.by==='chief');
  if(rule&&val('chief')&&!E.chiefs(p).has(val('chief'))){
   const hits=affectedSlots(next,rule,new Set(rule.slots)).filter(x=>p.tasks.find(q=>q.id===x.id).t.trim()===val('chief'));
   if(hits.length&&!confirm('新班主任有 '+hits.length+' 项安排与班主任组禁排冲突，其中 '+hits.filter(x=>x.lock).length+' 项已固定。保留原安排并作为草稿保存，稍后在「统计与校验」处理？'))return false;
  }
  change(next,'已更新班主任组');
 });
}
function planCell(i,j,band){
 const c=Books.index(p).classes[i],s=Books.subjects(p)[j];
 const list=p.tasks.map((q,n)=>({q,n})).filter(({q})=>E.split(q.c).includes(c)&&q.s===s);
 if(!list.length)return task(-1,i,j,band);
 const counts=E.allocation(p);
 show(c+' · '+s,table('班级 教师 早自习 正课 晚自习 操作',list.map(({q,n})=>
  row(esc(q.c),esc(q.t||'活动'),...counts.get(q.id),btn('编辑','task('+n+')','link')+btn('预排','manual('+n+')','link')+btn('移除','removeTask('+n+')','link'))))+
  btn('新增'+(E.periods[band]||'任教')+'任务','task(-1,'+i+','+j+','+band+')','primary'));
}
function slotNames(){
 const {axis}=Books.index(p);
 show('节次名称','<p>同一节次在各循环日使用相同名称。留空恢复默认，改名不改变时段分类和已排课程。</p><div class="fields">'+
  axis.map((a,i)=>'<label>'+esc(a.base)+' · '+esc(a.time)+'<input maxlength="24" id="slotName'+i+'" value="'+esc(a.label)+'" placeholder="'+esc(a.base)+'"></label>').join('')+'</div>',()=>{
   const slotNames={};
   axis.forEach((a,i)=>{const name=val('slotName'+i);if(name&&name!==a.base)slotNames[a.key]=name});
   const next={...p,slotNames};Books.index(next);change(next,'节次名称已保存');
  });
}
function fixedPanel(){
 const {classes,slots,axis}=Books.index(p);
 if(!classes.length)return toast('请先在任教计划中添加班级');
 const subjects=unique(['班会','收心会','观影',...p.tasks.map(q=>q.s)]);
 const names=subjects.map(s=>'<option value="'+esc(s)+'"></option>').join('');
 const checks=classes.map((c,i)=>'<label class="row"><input name="fixedClass" type="checkbox" value="'+i+'" checked>'+esc(c)+'</label>').join('');
 const matrix=axis.map(a=>'<tr><th>'+esc(a.label)+'</th>'+slots.map((day,d)=>{
  const x=day.find(x=>x.key===a.key);
  return x?'<td><label title="'+x.time+'"><input name="fixedSlot" type="checkbox" value="'+d+','+x.k+'"></label></td>':'<td>—</td>';
 }).join('')+'</tr>').join('');
 show('排课前设置固定课',`<div class="fields"><label>课程名称<input id="activityName" list="activityNames" maxlength="300" required placeholder="选择或自定义课程"><datalist id="activityNames">${names}</datalist></label>
 <label>新建课程的教师<select id="activityTeacher"><option>无教师活动</option><option>各班班主任</option></select></label></div>
 <p>优先使用任教计划中的同名课程及教师。没有对应任务时按所选节数新建课程。已排满时可移动同名未锁定课，锁定课保持不动。通过本窗口新建的固定课可追加节次。</p>
 <div class="row"><b class="grow">适用班级</b>${btn('全选','fixedClasses(true)','link')}${btn('清空','fixedClasses(false)','link')}</div>
 <div class="row fixed-classes">${checks}</div>
 <b>固定时段（可多选）</b><section class="fixed-times"><table class="rules"><thead><tr><th>节次</th>${slots.map((_,d)=>'<th>第'+(d+1)+'天</th>').join('')}</tr></thead><tbody>${matrix}</tbody></table></section>
 ${check('displace','允许将占位的未锁定课程撤回待排区',false)}`,()=>{
  const cs=[...modal.querySelectorAll('[name="fixedClass"]:checked')].map(el=>classes[+el.value]);
  const times=[...modal.querySelectorAll('[name="fixedSlot"]:checked')].map(el=>el.value.split(',').map(Number));
  const {next,added,removed,moved}=E.fixActivities(p,db.rooms,cs,times,val('activityName'),$('activityTeacher').selectedIndex===1,$('displace').checked,uid);
  if(!confirm('固定 '+cs.length*times.length+' 节「'+val('activityName')+'」，其中新增 '+added+' 节，移动 '+moved+' 节，另撤回 '+removed+' 项占位课。确定保存？'))return false;
  change(next,'已固定所选课程');
 },'检查并固定');
}
let gridData,paint,chosen,focusSide='right';
let overview=null,boardZoom=100,swapsOpen=true;
function boardOffset(){
 const board=$('board');
 return board?[board.scrollLeft,board.scrollTop]:[0,0];
}
function toggleOverview(){
 if(overview){
  const previous=overview;
  overview=null;
  view=previous.view;who=previous.who;
  if(view!==4&&picked!==previous.picked)picked=-1;
  render();
  $('board')?.scrollTo(...previous.offset);
  window.scrollTo?.(0,previous.top);
  if(picked!==previous.picked)revealSelection();
 }else{
  overview={view,who,picked,offset:boardOffset(),top:window.scrollY};
  view=4;
  render();
  const offset=overview.view===4?overview.offset.map(n=>n*boardZoom/100):[0,0];
  $('board')?.scrollTo(...offset);
  revealSelection();
 }
}
function zoomBoard(step){
 if(!overview)return;
 const before=boardZoom,offset=boardOffset();
 boardZoom=step?Math.min(160,Math.max(50,boardZoom+step)):100;
 applyZoom();
 $('board')?.scrollTo(...offset.map(n=>n*boardZoom/before));
}
function applyZoom(){
 const table=$('board')?.querySelector?.('.board');
 if(table)table.style.zoom=boardZoom+'%';
 const value=$('zoomValue');
 if(value){
  value.textContent=boardZoom+'%';
  $('zoomOut').disabled=boardZoom===50;
  $('zoomIn').disabled=boardZoom===160;
 }
}
function revealSelection(){
 const board=$('board');
 if(picked<0||!board)return;
 board.querySelector?.('.period.red')?.scrollIntoView({block:'nearest',inline:'nearest'});
 const panel=$('swapPanel');
 if(!overview&&panel&&panel.getBoundingClientRect().top>window.innerHeight-240){
  board.parentElement.scrollIntoView({block:'nearest'});
 }
}
function toggleSwaps(){
 if(readonly||!chosen)return;
 swapsOpen=!swapsOpen;
 render();
 if(swapsOpen)revealSelection();
}
function swapTo(i,d,k){
 if(readonly||!chosen||!swapsOpen||!gridData.swaps?.has(i+':'+d+':'+k))return;
 cell(i,d,k);
}
function swapPanel(classes){
 const {slots,cells}=gridData,source=p.plan[picked];
 const swaps=gridData.swaps=new Set();
 const period=(d,k)=>esc(slots[d][k].label+(chosen.b>1?' – '+slots[d][k+chosen.b-1].label:''));
 const rows=[];
 // Look up the selected classes even on the teacher, room and student tabs.
 // An empty teacher slot may still contain a class that can swap with us.
 if(!source.lock)slots.forEach((day,d)=>{
  let items='';
  day.forEach(({k,time})=>{
   const matches=cells[d][k].filter(x=>x.cs.some(c=>classes.includes(c)));
   for(const x of matches.length?matches:[null]){
    if(x&&p.plan[x.i].k!==k)continue; // One entry per block, at its start.
    if(paint(x,d,k)[0]!=='blue')continue;
    const i=x?.i??-1,q=x?.q;
    swaps.add(i+':'+d+':'+k);
    const target=q?esc([q.s,q.t,q.c===chosen.c?'':q.c].filter(Boolean).join(' · ')):'移入空位';
    const range=chosen.b>1?time.slice(0,5)+'-'+day[k+chosen.b-1].time.slice(-5):time;
    items+=btn('<span><b>'+period(d,k)+'</b><small>'+esc(range)+'</small></span>'+
     '<span>'+target+'</span>'+icon(q?'M3 7h17l-4-4M21 17H4l4 4':'M4 12h16m-6-6 6 6-6 6'),
     'swapTo('+[i,d,k]+')','swap-option');
   }
  });
  if(items)rows.push('<h3>'+esc(Books.dayName(p,d))+'</h3>'+items);
 });
 const info=esc([chosen.t,chosen.s,chosen.c].filter(Boolean).join(' · '));
 const when=esc(Books.dayName(p,source.d))+' · '+period(source.d,source.k);
 const empty=source.lock?'该课已锁定，解锁后可调课。':'暂无符合当前规则的可调课时。';
 return '<aside id="swapPanel" aria-label="可调课时"><div class="swap-head">'+
  '<div class="row"><h2 class="grow">可调课时 <span>'+swaps.size+'</span></h2>'+btn('隐藏','toggleSwaps()','link')+'</div>'+
  '<strong>'+info+'</strong><small>'+when+'</small></div>'+
  (rows.length?'<small>点击下方课时直接调换或移入空位</small><div class="swap-list">'+rows.join('')+'</div>':'<p>'+empty+'</p>')+'</aside>';
}
function boardTools(tabs,list){
 const selection=chosen?(!swapsOpen?btn('显示可调课时','toggleSwaps()'):'')+
  btn('取消选中','go(1)')+btn(p.plan[picked].lock?'解锁':'锁定','toggle()')+btn('撤回','withdraw()'):'';
 const undoButton=btn('还原上一步','undo()');
 if(overview)return '<div class="overview-tools row">'+
  btn(icon('M10 5l-7 7 7 7M3 12h18')+' 返回工作台','toggleOverview()','back')+
  '<h1 class="grow">总课表 · '+esc(p.name)+'</h1>'+
  '<div class="zoom-controls" role="group" aria-label="课表显示比例">'+
  '<button id="zoomOut" data-action="zoomBoard(-10)" aria-label="缩小">−</button>'+
  '<button id="zoomValue" data-action="zoomBoard(0)" title="恢复 100%">'+boardZoom+'%</button>'+
  '<button id="zoomIn" data-action="zoomBoard(10)" aria-label="放大">＋</button></div>'+
  (readonly?'':'<div class="row">'+(selection||undoButton)+'</div>')+'</div>';
 const selector=view===4?'':'<select data-change="who">'+options(list,who)+'</select>';
 return '<div class="row"><div class="tabs">'+tabs+'</div>'+selector+
  btn(icon('M9 3H3v6M15 3h6v6M3 15v6h6M21 15v6h-6')+' 全局视图','toggleOverview()','expand-board')+
  '<span class="grow"></span>'+(readonly?'':selection||btn('添加固定课','fixedPanel()')+btn('手工预排','go(2)')+btn('清空未锁定','clearFree()')+undoButton)+'</div>';
}
function lockLine(axis,index,k){
 if(readonly)return;
 const a=gridData,row=axis==='row';
 const label=view===4?(row?Books.dayName(p,index)+' · '+a.slots[index][k].label:a.classes[index]):
  who+' · '+(row?a.axis[index].label:Books.dayName(p,index));
 const indexes=new Set(a.entries.filter(x=>{
  if(view===4)return row?x.d===index&&x.k===k:x.cs.includes(a.classes[index]);
  const visible=[x.cs,[x.q.t],[x.q.r],E.split(x.q.students)][view].includes(who);
  return visible&&(row?a.slots[x.d][x.k].key===a.axis[index].key:x.d===index);
 }).map(x=>x.i));
 if(!indexes.size)return toast('这一'+(row?'行':'列')+'没有已排课程');
 const locked=[...indexes].filter(i=>p.plan[i].lock).length;
 show((row?'整行':'整列')+'锁定设置',`<h3>${esc(label)}</h3><p>共 ${indexes.size} 项安排，已锁定 ${locked} 项。空格不受影响，合班及连排课程会整体处理。</p><label>操作<select id="lockOp">${options(['锁定','解除锁定'],locked===indexes.size?'解除锁定':'锁定')}</select></label>`,()=>{
  const lock=val('lockOp')==='锁定';
  const count=lock?indexes.size-locked:locked;
  if(!count)return toast('锁定状态没有变化');
  const plan=p.plan.map((x,i)=>indexes.has(i)?{...x,lock}:x);
  change({...p,plan},'已'+(lock?'锁定':'解除锁定')+count+' 项安排');
 },'确认');
}
function grid(){
 const a=gridData=Books.index(p);
 // Share colors across the pinned and hover tables. Use a golden-angle
 // step so neighboring classes are easy to tell apart. Only numeric CSS
 // classes reach the markup, including for custom class names.
 a.classColors=new Map(a.classes.map((c,i)=>{
  const tone=(84+55*i)%144;
  return [c,'hue-'+Math.floor(tone/12)+' tint-'+tone%12];
 }));
 const group=q=>[E.split(q.c),[q.t],[q.r],E.split(q.students)][view];
 const list=view===4?[]:view===0?a.classes:unique(p.tasks.flatMap(group));
 if(!list.includes(who))who=list[0]||'';
 const tabs=(readonly?[4,0,1,2]:[4,0,1,2,3]).map(i=>btn(['班级','教师','场地','学生','总表'][i],`switchView(${i})`,view===i?'selected':'')).join('');
 chosen=picked<0?null:a.tasks.get(p.plan[picked].id);
 const status=a.status=E.boardStatus(p,db.rooms);
 const preview=chosen?status.preview(picked):null;
 const classes=chosen?E.split(chosen.c):[];
 const cache=new Map();
 paint=(x,d,k,c)=>{
  const actual=x?status.issueAt(x.i,k):status.empty(d,k,view===1?who:'',view===2?who:'',c);
  const normal=actual?['gray',actual]:['',''];
  if(!chosen)return normal;
  if(x?.i===picked)return ['red',actual||'选中'];
  const other=(c&&!classes.includes(c))||x&&!x.cs.some(v=>classes.includes(v));
  const sameTeacher=chosen.t&&x?.q.t===chosen.t;
  if(other)return actual?normal:sameTeacher?['yellow','该教师的其他安排']:['','其他班级'];
  const key=x?x.i:d+':'+k;
  if(cache.has(key))return cache.get(key);
  const why=preview(x?.i??-1,d,k);
  const locked=p.plan[picked].lock||x?.lock;
  const result=why?['gray',why]:actual&&locked?normal:sameTeacher?['yellow','该教师的其他安排']:
   locked?['','请先解锁']:['blue',x?'可以直接调换':'可移入空位'];
  cache.set(key,result);return result;
 };
 let html=boardTools(tabs,list);
 if(!overview)html+=`<div class="legend row"><span class="red">选中</span><span class="blue">可直接调换</span><span class="gray">禁排或冲突</span><span class="yellow">该教师其他课</span><span>未标记</span><small>点击行列标题批量锁定或解锁。教师浮窗用彩色标签区分班级，显示在鼠标另一侧，按 F 临时换边。点蓝格调课，按 Esc 取消。</small></div>`;
 if(view!==4&&!who||!a.classes.length)return html+'<div class="card">暂无数据，请先在任教计划中设置。</div>';
 const button=(x,d,k,c='')=>{
  const [color,why]=paint(x,d,k,c),q=x?.q;
  return `<button data-i="${x?.i??-1}" data-d="${d}" data-k="${k}" data-color="${color}" class="period ${color}" title="${esc(why)}">${x?(x.lock?'🔒 ':'')+esc(q.s)+`<small>${esc(view===0||view===4?q.t:q.c)}${q.r&&view!==2?' · '+esc(q.r):''}</small>`:'＋'}</button>`;
 };
 const heading=(label,axis,i,k=-1)=>readonly?esc(label):`<button class="line-lock" data-action="lockLine('${axis}',${i},${k})" title="整${axis==='row'?'行':'列'}锁定或解除锁定">${esc(label)} <span>⌄</span></button>`;
 const title=(space,i)=>`<th>${heading(space,'column',i)}</th>`;
 html+='<div class="board-area"><section id="board" aria-label="课表" tabindex="0"><table class="board'+(view===4?' total':'')+'">';
 if(view===4){
  html+='<thead><tr><th>循环日</th><th>节次</th>'+a.classes.map(title).join('')+'</tr></thead><tbody>';
  a.slots.forEach((slots,d)=>slots.forEach(({k,label,time})=>{
   html+=`<tr>${k?'':`<th rowspan="${slots.length}"><span>${esc(Books.dayName(p,d))}</span></th>`}<th title="${time}">${heading(label,'row',d,k)}</th>`;
   for(const c of a.classes){
    const arr=a.cells[d][k].filter(x=>x.cs.includes(c));
    html+='<td>'+(arr.length?arr.map(x=>button(x,d,k,c)).join(''):button(null,d,k,c))+'</td>';
   }
   html+='</tr>';
  }));
 }else{
  html+=`<thead><tr><th>${esc(who)}</th>${a.slots.map((_,d)=>title(Books.dayName(p,d),d)).join('')}</tr></thead><tbody>`;
  for(const [i,{label,time}] of a.axis.entries()){
   html+=`<tr><th>${heading(label,'row',i)}<small>${time}</small></th>`;
   a.slots.forEach((day,d)=>{
    const k=day.findIndex(x=>x.label===label),arr=a.cells[d][k]?.filter(x=>group(x.q).includes(who));
    html+='<td>'+(k<0?'—':arr.length?arr.map(x=>button(x,d,k)).join(''):button(null,d,k,view===0?who:''))+'</td>';
   });
   html+='</tr>';
  }
 }
 const panel=chosen&&!readonly&&swapsOpen?swapPanel(classes):'';
 return html+'</tbody></table></section>'+panel+'<div id="floaters"></div></div>';
}
function mini(t,pin){
 if(!t)return '';
 const {slots,cells,axis,classColors}=gridData;
 const content=axis.map(({label})=>'<tr><th>'+esc(label)+'</th>'+slots.map((day,d)=>{
  const k=day.findIndex(x=>x.label===label);
  if(k<0)return '<td>—</td>';
  const x=cells[d][k].find(v=>v.q.t===t);
  const reason=x?gridData.status.issueAt(x.i,k):gridData.status.empty(d,k,t);
  let color=x?.i===picked?'red':reason?'gray':x&&pin?'yellow':'';
  if(!x&&!reason&&chosen&&pin){
   const other=cells[d][k].find(y=>y.cs.includes(E.split(chosen.c)[0]));
   color=paint(other,d,k)[0];
  }
  if(!x)return `<td class="${color}"></td>`;
  // Keep the whole cell for the swap status and give every member of a
  // combined class its own badge, even on selected and blocked lessons.
  const labels=x.cs.map(c=>`<span class="class-chip ${classColors.get(c)}">${esc(c)}</span>`).join('+');
  const fill=color||(x.cs.length===1?'class-fill '+classColors.get(x.cs[0]):'');
  return `<td class="${fill}">${esc(x.q.s)} ${labels}</td>`;
 }).join('')+'</tr>').join('');
 return `<div class="mini"><b>${esc(t)}　${pin?'已固定':'悬停预览'}</b><table><thead><tr><th>节次</th>${slots.map((_,d)=>`<th>${d+1}</th>`).join('')}</tr></thead><tbody>${content}</tbody></table></div>`;
}
function attachBoard(offset){
 const el=$('board');if(!el)return;
 if(overview)applyZoom();
 if(offset.some(Boolean))el.scrollTo(...offset);
 el.onclick=e=>{
  const node=e.target.closest('.period');if(!node||readonly)return;
  const {i,d,k,color}=node.dataset;
  if(!chosen&&i==='-1'&&color==='gray'){toast(node.title);return}
  if(chosen&&color!=='blue'&&color!=='red'){toast(node.title||'该位置不可排课');return}
  if(!overview&&!chosen&&i!=='-1'&&e.detail!==0)position(e);
  cell(+i,+d,+k);
 };
 // Keep the full-page timetable clear of overlays, including on touch screens.
 if(overview)return;
 const layer=$('floaters'),pin=mini(chosen?.t,true);
 let prev,autoSide;
 function position(e){
  if(!Number.isFinite(e.clientX))return;
  const width=document.documentElement?.clientWidth||window.innerWidth;
  if(!width)return;
  const rect=el.getBoundingClientRect?.();
  const middle=rect?rect.left+rect.width/2:width/2;
  const side=e.clientX<middle?'right':'left';
  // Keep an F-key override until the pointer crosses the midpoint or changes teachers.
  if(side===autoSide)return;
  autoSide=side;
  if(focusSide!==side)layer.className=focusSide=side;
 }
 function display(t){
  if(t===prev&&prev!==undefined)return;
  prev=t;layer.innerHTML=pin+(t!==chosen?.t?mini(t,false):'');
  layer.className=focusSide;
 }
 display('');
 el.onmouseover=e=>{
  const node=e.target.closest('.period');
  const x=node&&p.plan[+node.dataset.i];
  const teacher=x?gridData.tasks.get(x.id)?.t:'';
  if(teacher!==prev)autoSide=undefined;
  if(pin||teacher)position(e);
  display(teacher);
 };
 el.onmousemove=e=>{if(pin||prev)position(e)};
 el.onmouseleave=()=>{autoSide=undefined;display('')};
}
document.addEventListener('keydown',e=>{
 if(page!==1||modal.open||e.ctrlKey||e.altKey||e.metaKey)return;
 if(e.key==='Escape'&&overview&&picked<0)return toggleOverview();
 if(!$('board'))return;
 if(e.key==='Escape'&&picked>=0)go(1);
 if(!overview&&e.key.toLowerCase()==='f')$('floaters').className=focusSide=focusSide==='right'?'left':'right';
});
function readingPanel(){
 const selected=new Set(p.readingDays||[]);
 const rows=p.days.map((day,d)=>{
  const slot=day.findIndex((_,k)=>E.period(p,d,k)==='早读');
  return '<label class="row"><input name="readingDate" type="checkbox" value="'+d+'" '+(selected.has(d)?'checked ':'')+(slot<0?'disabled':'')+'>第 '+(d+1)+' 天 · '+(slot<0?'无早读时段':day[slot])+'</label>';
 });
 show('早读日期','<p>选中的日期要求每班安排一节早读，其他日期不安排早读。全部取消勾选则仅按任教计划排课。修改日期不会增加课时或移动已排课程。</p><div class="fields">'+rows.join('')+'</div>',()=>{
  const readingDays=[...modal.querySelectorAll('[name="readingDate"]:checked')].map(el=>Number(el.value));
  const next={...p,readingDays};
  const mismatch=E.readingReport(next).filter(v=>v.target!==readingDays.length);
  if(mismatch.length&&!confirm(mismatch.length+' 个班的计划早读课时和所选日期数不一致。保存后需先调整任教计划，继续吗？'))return false;
  change(next,'已更新早读日期');
 });
}
function readingSummary(t){
 if(!t.readingDays?.length)return '';
 const off=t.days.map((_,d)=>d).filter(d=>!t.readingDays.includes(d)).map(d=>d+1);
 return '每班早读 '+t.readingDays.length+' 节，每个早读日一节'+(off.length?'，第 '+off.join('、')+' 天不排早读':'')+'。';
}
function periodLimitName(key){
 const n=Number(key.match(/\d+$/)[0]),part=key.replace(/\d+$/,'');
 return part==='早读'&&n===1?'早读':part+'第'+('〇一二三四五六七八九十'[n]||n)+'节';
}
function limitSlots(t){
 const slots=new Map();
 for(const {key,part,i,label,custom} of E.slotInfo(t).flat()){
  if(!slots.has(key))slots.set(key,{key,part,i,label:custom?label+'（'+periodLimitName(key)+'）':periodLimitName(key),count:0});
  slots.get(key).count++;
 }
 return slots;
}
function checkLimitSlots(t){
 const slots=limitSlots(t);
 for(const rule of t.periodLimits||[]){
  if(!slots.has(rule.key)||rule.days>t.days.length||rule.type==='min'&&rule.days>slots.get(rule.key).count)
   throw Error('新作息与「'+periodLimitName(rule.key)+'」的限制不兼容，请先在「教师节次上下限」修改或删除该规则。');
 }
}
function periodLimitRows(rules){
 const slots=[...limitSlots(p).values()].sort((a,b)=>'早读上午下午晚上'.indexOf(a.part)-'早读上午下午晚上'.indexOf(b.part)||a.i-b.i);
 return rules.map(({key,type,days},i)=>{
  const choices=slots.map(s=>'<option value="'+esc(s.key)+'" '+(key===s.key?'selected':'')+'>'+esc(s.label)+'</option>').join('');
  return '<div class="row" data-limit-row><label class="grow">节次<select name="limitKey">'+choices+'</select></label>'+
   '<label>限制<select name="limitType"><option value="max">上限（最多）</option><option value="min" '+(type==='min'?'selected':'')+'>下限（至少）</option></select></label>'+
   '<label>天数<input name="limitDays" type="number" min="0" max="'+p.days.length+'" step="1" required value="'+esc(days)+'"></label>'+
   btn('删除',"editPeriodLimits('remove',"+i+")",'danger')+'</div>';
 }).join('')||'<p>未设置节次限制。添加一条规则后，可选择节次和天数。</p>';
}
function periodLimitValues(){
 return [...modal.querySelectorAll('[data-limit-row]')].map(node=>({
  key:node.querySelector('[name="limitKey"]').value,type:node.querySelector('[name="limitType"]').value,days:node.querySelector('[name="limitDays"]').value
 }));
}
function editPeriodLimits(action,i){
 const container=$('periodLimitRows');
 if(readonly||!container)return;
 let rules=periodLimitValues();
 if(action==='reset')rules=E.periodLimits({...p,periodLimits:undefined});
 if(action==='remove')rules.splice(i,1);
 if(action==='add'){
  const keys=[...limitSlots(p).keys()];
  let next;
  for(const type of ['max','min']){
   const key=keys.find(k=>!rules.some(r=>r.type===type&&r.key===k));
   if(key){next={key,type,days:type==='max'?p.days.length:1};break}
  }
  if(!next){$('err').textContent='所有节次均已有上限和下限，请修改现有规则。';return}
  rules.push(next);
 }
 $('err').textContent='';
 container.innerHTML=periodLimitRows(rules);
 if(action==='add')container.querySelector('[data-limit-row]:last-child select').focus();
}
function periodLimitPanel(){
 if(readonly)return;
 const current=E.periodLimits(p),defaults=E.periodLimits({...p,periodLimits:undefined});
 show('教师节次上下限','<p>每 '+p.days.length+' 天为一个循环，按教师跨班、跨学科统计。同一节次每天最多计 1 天。下限适用于该时段有任教计划的教师。</p>'+
  '<div class="row">'+btn('＋ 添加规则',"editPeriodLimits('add')")+
  btn('恢复默认',"editPeriodLimits('reset')",'link')+'<small>默认'+(defaults.length?'下午第一节最多 '+defaults[0].days+' 天':'不限制节次')+'</small></div>'+
  '<div id="periodLimitRows">'+periodLimitRows(current)+'</div>'+
  '<p>同一节次可同时设置上限和下限。上限为 0 表示该节次不安排教师。删除全部规则后不再限制节次。修改后课表保存为草稿，已有课程保持原位。</p>',()=>{
   const slots=limitSlots(p),bounds=new Map(),periodLimits=[];
   for(const r of periodLimitValues()){
    const slot=slots.get(r.key),days=Number(r.days);
    if(!slot||!['max','min'].includes(r.type))throw Error('请选择有效节次及限制类型。');
    const min=r.type==='min'?1:0;
    if(!r.days||!Number.isInteger(days)||days<min||days>p.days.length)throw Error(slot.label+'的天数应为 '+min+' 至 '+p.days.length+' 的整数。');
    if(min&&days>slot.count)throw Error('作息中仅有 '+slot.count+' 天设有'+slot.label+'，请降低下限。');
    const range=bounds.get(r.key)||{};
    if(range[r.type]!==undefined)throw Error(slot.label+'的'+(min?'下限':'上限')+'重复，请合并为一条。');
    range[r.type]=days;
    if(range.min>range.max)throw Error(slot.label+'的下限不能大于上限。');
    bounds.set(r.key,range);
    periodLimits.push({key:r.key,type:r.type,days});
   }
   const same=rules=>rules.length===periodLimits.length&&rules.every(({key,type,days})=>periodLimits.some(r=>r.key===key&&r.type===type&&r.days===days));
   if(same(current))return;
   const next={...p,periodLimits};
   if(same(defaults))delete next.periodLimits;
   change(next,'已更新教师节次上下限，原排课位置保留');
  },'保存规则');
}
function periodLimitText(tables,scope=''){
 const rules=E.combineLimits(tables).filter(r=>!scope||E.limitBand(r.key)===scope);
 if(!rules.length)return '';
 const slots=tables.length===1?limitSlots(tables[0]):null;
 const lines=rules.map(r=>(slots?.get(r.key)?.label||periodLimitName(r.key))+(r.type==='max'?'最多 ':'至少 ')+r.days+' 天');
 return '<p><b>硬性限制</b>　'+esc(lines.join('，'))+'。'+(tables.length>1?'同一教师跨表合计，同一节次取较严格的限制。':'')+'</p>';
}
function teacherLimitSummary(tables,scope){
 const edit=!readonly&&tables.length===1&&tables[0]===p&&page===5;
 const text=periodLimitText(tables,scope);
 if(!text&&!edit)return '';
 const reports=E.limitReport(tables).filter(r=>!scope||scope===r.band);
 const groups=new Map();
 for(const r of reports){
  const id=r.key+r.type;
  if(!groups.has(id))groups.set(id,[]);
  groups.get(id).push(r);
 }
 let html='<div class="card"><div class="row"><b class="grow">教师节次上下限</b>'+(edit?btn('设置节次上下限','periodLimitPanel()'):'')+'</div>'+
  (text||'<p>当前课表未设置教师节次限制。</p>');
 if(text&&!groups.size)html+='<p>暂无对应时段的任教计划。</p>';
 for(const list of groups.values()){
  list.sort((a,b)=>b.violation-a.violation||a.teacher.localeCompare(b.teacher,'zh'));
  const {key,type,days,label}=list[0],max=type==='max';
  const name=esc(label===key?key.replace('上午','上').replace('下午','下').replace('晚上','晚'):label);
  const bad=list.filter(r=>r.violation>0);
  if(bad.length){
   const blocked=bad.some(r=>r.blocking);
   html+='<p'+(blocked?' class="warning"':'')+'>'+name+(max?'超限 ':'不足 ')+bad.length+' 人　'+esc(bad.map(r=>r.teacher+'（'+r.actual+' 天）').join('、'))+'。'+(blocked?'请调整后再启用。':'该时段尚未排齐，可继续补排。')+'</p>';
  }
  const rows=list.map(r=>row(esc(r.teacher),r.actual+' 天',r.violation?'<span class="pill '+(r.blocking?'c4':'c2')+'">'+(max?'超 ':'少 ')+r.violation+' 天</span>':'达标',r.dates.length?'第 '+esc(r.dates.join('、'))+' 天':'无'));
  html+='<details><summary>'+name+(max?'上限 ':'下限 ')+days+' 天 · 达标 '+(list.length-bad.length)+' / '+list.length+' 人 · 查看教师及日期</summary>'+table('教师 实排 差额 有课日期',rows)+'</details>';
 }
 return html+'</div>';
}
function teacherRestSummary(tables){
 const staff=E.teacherRest(tables);
 if(!staff.length)return '';
 staff.sort((a,b)=>a.free.length-b.free.length||a.teacher.localeCompare(b.teacher,'zh'));
 const missing=staff.filter(r=>!r.free.length).map(r=>r.teacher);
 const passed=staff.length-missing.length;
 const rate=missing.length?Math.min(99.9,Math.round(passed*1000/staff.length)/10):100;
 const range=tables.length===1?'本表':'联合校验 '+tables.length+' 张课表，同一教师跨表合计';
 const list=staff.map(({teacher,free})=>teacher+'　'+(free.length?free.length+' 个半天　'+free.join('、'):'未达标，暂无空半天'));
 return '<div class="card"><b>教师正课调休 · 达标 '+passed+' / '+staff.length+' 人（'+rate+'%）</b>'+
  '<p>'+range+'。按已排正课统计，每位教师每 12 天至少有一个教学日上午或下午没有正课。早读、晚自习和集体休息时段不计。</p>'+
  (missing.length?'<p class="warning">未达标 '+missing.length+' 人　'+esc(missing.join('、'))+'。请核对锁定课和禁排，调整正课后再启用。</p>':'')+
  '<details><summary>查看每位教师可调休的半天</summary><pre>'+esc(list.join('\n'))+'</pre></details></div>';
}
function teacherMiddaySummary(tables){
 const staff=E.teacherMidday(tables);
 if(!staff.length)return '';
 const limit=E.middayLimits;
 const pm=E.combineLimits(tables).find(r=>r.key==='下午1'&&r.type==='max')?.days??Infinity;
 const hard=r=>r.afternoon>pm,paired=r=>r.both>limit.both,combined=r=>r.total>limit.total;
 const priority=r=>4*hard(r)+paired(r)+combined(r);
 staff.sort((a,b)=>priority(b)-priority(a)||b.afternoon-a.afternoon||b.both-a.both||b.total-a.total||a.teacher.localeCompare(b.teacher,'zh'));
 const range=tables.length===1?'本表':'联合校验 '+tables.length+' 张课表，同一教师跨表合计';
 const amount=(n,limit,unit,color)=>n<=limit?n+' '+unit:
  '<span class="pill '+color+'">'+n+' '+unit+'（超 '+(n-limit)+' '+unit+'）</span>';
 const rows=staff.map(r=>row(esc(r.teacher),r.morning+' 节',amount(r.afternoon,pm,'天','c4'),amount(r.both,limit.both,'天','c2'),amount(r.total,limit.total,'节','c2')));
 const dates=days=>days.length?'第 '+days.join('、')+' 天':'无';
 const list=staff.map(r=>r.teacher+'　上4 '+dates(r.morningDays)+'　下1 '+dates(r.afternoonDays)+'　同日 '+dates(r.bothDays));
 return '<div class="card"><b>教师上4与下1 · '+range+'</b>'+
  '<p>按 12 天大周统计。上4指上午第四节，下1指下午第一节。同日两节都有课时，计 1 天、合计 2 节。</p>'+
  '<div>排课偏好　上4与下1同日尽量不超过 '+limit.both+' 天，两节合计尽量不超过 '+limit.total+' 节。</div>'+
  '<p>同日超过 '+limit.both+' 天的教师有 '+staff.filter(paired).length+' 人，合计超过 '+limit.total+' 节的有 '+staff.filter(combined).length+' 人。超出偏好不计入硬性冲突。</p>'+
  '<details><summary>查看每位教师的节数、天数与超出情况</summary>'+table('教师 上4 下1 同日 合计',rows)+'</details>'+
  '<details><summary>核对上4、下1和同日的日期</summary><pre>'+esc(list.join('\n'))+'</pre></details></div>';
}
function teacherRegularSummary(tables,scope=''){
 const regular=!scope||scope==='正课';
 return teacherLimitSummary(tables,scope)+(regular?teacherRestSummary(tables)+teacherMiddaySummary(tables):'');
}
function arrangementSummary(t,scope=''){
 const {classes,cells}=Books.index(t);
 const readings=E.readingReport(t),lines=[];
 if(readings.length&&(!scope||scope==='早自习')){
  const complete=readings.filter(v=>!v.missing.length&&!v.extra.length).length;
  lines.push(readingSummary(t)+'已排齐 '+complete+' / '+readings.length+' 个班。');
 }
 let reg=0,joined=0;
 for(const [d,day] of cells.entries())for(const c of classes){
  const regular=new Map();
  for(const [k,cell] of day.entries()){
   const part=E.period(t,d,k),s=cell.find(x=>x.cs.includes(c))?.q.s;
   if(!s||part==='早读'||part==='晚上')continue;
   if(!regular.has(s))regular.set(s,[]);
   regular.get(s).push({k,part});
  }
  for(const slots of regular.values())if(slots.length>1){
   reg++;
   if(slots.every((x,i)=>x.k===slots[0].k+i&&x.part===slots[0].part))joined++;
  }
 }
 if(reg&&(!scope||scope==='正课'))lines.push('同班同日重复的正课共 '+reg+' 组，已连排 '+joined+' 组。');
 const coverage=!scope||scope==='正课'?E.dailyCoverage(t):[];
 let details='';
 if(coverage.length){
  const miss=coverage.filter(x=>x.missing.length);
  const total=coverage.reduce((n,x)=>n+x.days,0),covered=coverage.reduce((n,x)=>n+x.covered,0);
  lines.push('正课每日覆盖 · '+covered+' / '+total+' 项（每班每科每天至少一节计 1 项，早读和晚自习不计）。');
  if(miss.length){
   const list=miss.map(x=>classLabel(x.c)+' · '+x.s+'　覆盖 '+x.covered+' / '+x.days+' 天，缺第 '+x.missing.map(d=>d+1).join('、')+' 天'+(x.n<x.days?'（正课计划仅 '+x.n+' 节）':''));
   details='<details><summary>查看未覆盖日期（'+miss.length+' 项班级学科组合，不计作硬性冲突）</summary><pre>'+esc(list.join('\n'))+'</pre></details>';
  }
 }
 const evening=!scope||scope==='晚自习'?E.eveningReport(t):[];
 if(evening.length){
  const sum=(rows,key)=>rows.reduce((v,g)=>v+g[key],0);
  const pairs=sum(evening,'pairs'),singles=sum(evening,'placed')-2*pairs,even=evening.filter(g=>g.even);
  const excess=E.eveningIssues(t);
  if(excess.length){
   const problems=excess.map(x=>classLabel(x.c)+' · 第 '+(x.d+1)+' 天 · '+x.what+' 共 '+x.n+' 节');
   details+='<details open class="warning"><summary>晚自习超限 · 同班同师或同科每晚最多 2 节</summary><p>可单排晚自习重新调整。若超限课程已锁定，请先核对锁定位置。</p><pre>'+esc(problems.join('\n'))+'</pre></details>';
  }
  lines.push('晚自习同班同师连排 '+pairs+' 对，另有 '+singles+' 节未配对。无教师活动按同名配对，合班分班计。');
  const staff=E.teacherEvenings([t]);
  if(staff.length){
   const nights=staff.reduce((n,r)=>n+r.days.size,0);
   const visits=staff.sort((a,b)=>b.days.size-a.days.size||a.t.localeCompare(b.t,'zh')).map(r=>{
    const days=[...r.days].sort(([a],[b])=>a-b).map(([d,row])=>'第 '+(d+1)+' 天 '+row.length+' 节');
    return r.t+'　共 '+r.total+' 节，分 '+r.days.size+' 晚，其中 '+r.full+' 晚带两个班各两节。'+days.join('、');
   });
   details+='<details><summary>教师晚自习共 '+nights+' 人晚，其中 '+sum(staff,'full')+' 人晚带两个班各两节</summary><p>一位老师同一晚上课计 1 人晚。晚一、晚二在一个班，晚三、晚四在另一个班，计为带两个班各两节。</p><pre>'+esc(visits.join('\n'))+'</pre></details>';
  }
  const repeats=E.eveningRepeats(t);
  if(!repeats.length)lines.push('已排晚自习中，没有同班同科连续两晚的安排。');
  else{
   const dates=repeats.sort((a,b)=>a.c.localeCompare(b.c,'zh',{numeric:true})||a.d-b.d)
    .map(x=>classLabel(x.c)+' · '+x.s+'　第 '+(x.d+1)+' 天和第 '+(x.next+1)+' 天'+(x.next<x.d?'（跨循环）':''));
   details+='<details><summary>同班同科连续两晚 · '+repeats.length+' 处</summary><p>优先两节连排，再尽量隔天。每班每科每两晚计一次，含循环首尾，不计作硬性冲突。</p><pre>'+esc(dates.join('\n'))+'</pre></details>';
  }
  if(even.length)lines.push('偶数节晚自习计划 · 已连排 '+sum(even,'pairs')+' / '+sum(even,'n')/2+' 对（按班级和教师统计）。');
  if(singles&&evening.every(g=>g.placed===g.n)){
   const odd=evening.filter(g=>g.n%2).length;
   lines.push('按计划奇偶性，至少有 '+odd+' 节单节。另有 '+(singles-odd)+' 节未配对，需结合禁排和锁定核对。');
  }
  const loose=evening.filter(g=>g.singles.length).sort((a,b)=>Number(b.even)-Number(a.even)||b.singles.length-a.singles.length);
  if(loose.length){
   const slots=E.slotInfo(t);
   const list=loose.map(g=>{
    const when=g.singles.sort((a,b)=>a.d-b.d||a.k-b.k).map(x=>'第 '+(x.d+1)+' 天 '+slots[x.d][x.k].label+(x.lock?'（锁定）':''));
    return classLabel(g.c)+' · '+(g.t||'无教师活动')+' · '+g.subjects.join('/')+'　计划 '+g.n+' 节，已连排 '+g.pairs+' 对，单节 '+when.join('、')+(g.n%2&&g.placed===g.n&&g.singles.length===1?'（奇数余课）':'');
   });
   details+='<details><summary>查看晚自习未配对明细（偶数节计划优先）</summary><p>单节可能受奇数课时、锁定或禁排等限制，不计作硬性冲突。</p><pre>'+esc(list.join('\n'))+'</pre></details>';
  }
 }
 const regular=teacherRegularSummary([t],scope);
 return regular+(lines.length?'<div class="card"><b>早读、正课与连排核对</b>'+lines.map(s=>'<div>'+esc(s)+'</div>').join('')+details+'</div>':'');
}
function statsView(){
 const {stats,axis}=Books.index(p);
 return '<h2>教师课时分布</h2><p>按循环内每一节实际授课计数，连排逐节计，合班只计一次。</p>'+table('编号 姓名 计划 实排 '+axis.map(a=>esc(a.label).replaceAll(' ','&#32;')).join(' ')+' 每日分布',stats.map((x,i)=>row(i+1,esc(x.t),x.target,x.total,...axis.map(a=>x.dist[a.label]),x.daily.join(' · '))));
}
let kind='t',item='',draft,ruleGrid;
function platformView(){
 const a=p.platform;
 if(!a)return '';
 const rows=a.summary.map(([name,values])=>'<details><summary>'+esc(name)+' · '+values.length+' 条</summary><pre>'+esc(values.join('\n'))+'</pre></details>').join('');
 const plan=a.teaching.map(r=>row(...r.map(esc))).join('');
 return '<details class="card"><summary>平台导入核对 · 导入时有 '+a.notes.length+' 条未匹配规则</summary><p>按原表节序导入，第 1 节为早自习，其余上午、下午、晚上各 4 节。钟点暂用模板。任务课时依据本表实排统计，原任教计划单独保留。预排草稿独立锁定。</p>'+
  '<p>导入时的自动排课规则为同一时段内每班各科至少满足指定次数的两节连排，合班按两门课较少的课时数同步。手工调课不强制这两类规则。</p>'+
  '<h3>导入时未匹配的规则</h3><pre>'+esc(a.notes.join('\n')||'无')+'</pre>'+
  '<details><summary>原始规则汇总 · '+esc(a.sourceId)+'</summary>'+rows+'</details>'+
  '<details><summary>平台原始任教计划</summary><section><table><tbody>'+plan+'</tbody></table></section></details></details>';
}
function groupPanel(group,classes){
 const roster=[...group].map(([name,cs])=>'<span class="chief-member">'+esc(name)+'<small>'+esc(cs.map(c=>/班$/.test(c)?c:c+'班').join('、'))+'</small></span>').join('');
 const missing=classes.filter(c=>!p.teachers?.[c]?.trim());
 const info=missing.length?'<p class="warning">未填班主任的班级　'+esc(missing.join('、'))+'</p>':'';
 return '<div class="card chief-panel"><div class="row"><h2 class="grow">班主任组 · '+group.size+' 人</h2>'+
  btn('在任教计划中修改','editChiefs()','link')+'</div>'+
  '<p>成员来自本表任教计划。禁排适用于组员在本表所教的所有班级，与个人禁排同时生效。</p>'+
  (roster?'<div class="row chief-members">'+roster+'</div>':'<p>暂无成员。导入含班主任的教学计划，或在任教计划中填写班主任后自动加入。</p>')+info+'</div>';
}
const classLabel=c=>/^\d+$/.test(c)?c+'班':c;
const ruleNames={t:'教师禁排',chief:'班主任组禁排',c:'班级禁排',s:'学科禁排',id:'课程禁排',school:'全校禁排',grade:'年级禁排',fixed:'固定课程'};
function rulesView(){
 const {axis,slots,staff,classes}=Books.index(p),group=E.chiefs(p),isGroup=kind==='chief',isClass=kind==='c';
 ruleGrid={axis,slots};
 const targets=(p.rules||[]).filter(r=>r.by===kind).map(r=>r.target);
 const items=isGroup?['班主任组']:isClass?unique([...classes,...targets]):kind==='t'?unique([...staff,...targets]):kind==='s'?unique([...p.tasks.map(q=>q.s),...targets]):
  kind==='school'?['全校']:kind==='grade'?[targets[0]||p.grade+'级']:p.tasks.map(q=>q.id);
 const label=v=>{
  if(isClass)return classLabel(v);
  const q=(kind==='id'||kind==='fixed')&&p.tasks.find(q=>q.id===v);
  return q?`${q.c} · ${q.s} ${q.t} ${q.period||''}`:v;
 };
 if(!items.includes(item))item=items[0]||'';
 const fixed=kind==='fixed';
 const old=(p.rules||[]).find(r=>r.by===kind&&r.target===item);
 draft=new Set(old?.slots);
 const titles=ruleNames;
 const controls=Object.entries(titles).map(([v,n])=>btn(v==='chief'?'班主任组（'+group.size+'）':n,`switchRule('${v}')`,kind===v?'selected':'')).join('');
 const active=p.plan.filter(x=>x.lock);
 const fixedState=fixed&&item?E.prepare([p],db.rooms,p.use):null;
 const task=fixedState?.tasks.find(q=>q.id===item);
 const matrix=axis.map((a,i)=>'<tr><th>'+(fixed?esc(a.label):btn(esc(a.label)+' · 整行',`markRuleLine('row',${i})`,'link'))+'</th>'+slots.map((day,d)=>{
  const x=day.find(z=>z.label===a.label);
  if(!x)return '<td>—</td>';
  const hit=task&&fixedState.items.find(y=>y.id===item&&y.d===d&&y.k===x.k);
  const set=fixed?hit?.lock:draft.has(d+'@'+x.time);
  const candidate=task&&{q:task,d,k:x.k};
  const why=task&&(fixedState.check(candidate,hit?new Set([hit]):undefined)||!hit&&(fixedState.rest?.conflict([],[candidate])||fixedState.limits?.conflict([],[candidate])));
  return `<td><button class="mark ${why?'gray':set?'marked':''}" title="${esc(why||x.time)}" data-slot="${d},${x.k}">${set?fixed?'固定':'禁排':hit?'已排':why?'不可排':'＋'}</button></td>`;
 }).join('')+'</tr>').join('');
 const summary=(p.rules||[]).map((r,i)=>row(titles[r.by],esc(r.by==='id'?labelFor(r.target):r.by==='c'?classLabel(r.target):r.target),r.slots.length+' 个时段',btn('查看',`inspectRule(${i})`,'link')));
 const levels=limitSlots(p);
 for(const {key,type,days} of E.periodLimits(p)){
  const label=levels.get(key)?.label||periodLimitName(key);
  summary.push(row(type==='max'?'节次上限':'节次下限',esc(label),'每位教师每个循环'+(type==='max'?'最多 ':'至少 ')+days+' 天',btn('修改','periodLimitPanel()','link')));
 }
 if(p.days.length===12){
  const stats=btn('查看统计','go(5)','link'),limit=E.middayLimits;
  summary.push(row('正课调休','全体正课教师','每 12 天至少空出一个教学日上午或下午',stats),
   row('上午第四节与下午第一节','全体正课教师','排课偏好 · 每 12 天同日尽量不超过 '+limit.both+' 天，合计尽量不超过 '+limit.total+' 节',stats));
 }
 if(p.readingDays?.length)summary.push(row('早读日期','全部班级','第 '+p.readingDays.map(d=>d+1).join('、')+' 天',btn('查看','readingPanel()','link')));
 for(const pair of p.mutex)summary.push(row('教师互斥',esc(pair.join(' / ')),'整个循环',btn('查看','mutex()','link')));
 for(const [i,v] of (p.autoRules?.doubles||[]).entries())summary.push(row('双连排',esc(v.s),'自动排课 · 每班至少 '+v.n+' 次',btn('移除',`removeAutoRule("doubles",${i})`,'link')));
 for(const [i,pair] of (p.autoRules?.pairs||[]).entries())summary.push(row('同步课',esc(pair.map(v=>classLabel(v.c)+' '+v.s).join(' / ')),'自动排课 · 按较少课时同步',btn('移除',`removeAutoRule("pairs",${i})`,'link')));
 for(const x of active)summary.push(row('固定课程',esc(labelFor(x.id)),'第 '+(x.d+1)+' 天 '+p.days[x.d][x.k],btn('解锁',`unlockAt(${p.plan.indexOf(x)})`,'link')));
 const target=isGroup?'':`<select aria-label="${isClass?'选择班级':'选择对象'}" data-change="item">${items.map(v=>`<option value="${esc(v)}" ${v===item?'selected':''}>${esc(label(v))}</option>`).join('')}</select>`;
 const count=fixed?'':'<strong class="grow" id="ruleCount">'+esc(ruleCount())+'</strong>'+btn('清空选择','clearRuleSlots()');
 const saveButton=fixed?'':btn('保存'+titles[kind],'saveRules()','primary');
 const help=fixed?'灰格表示禁排或冲突。点击格子立即固定或解锁。若已排满，先选中一节原课撤回再固定。':
  '点击节次选整行，点击日期选整列，再点一次可取消。切换对象前请先保存。'+(isClass?'合班课同样受限。':'');
 const days=slots.map((_,i)=>{
  const day='第 '+(i+1)+' 天';
  return '<th>'+(fixed?day:btn(day+' · 全天',`markRuleLine('day',${i})`,'link'))+'</th>';
 }).join('');
 const editor=!items.length?'<p>请先在任教计划中添加或导入'+(isClass?'班级':'任教任务')+'。</p>':
  `<div class="row rule-target">${target}${count}${saveButton}</div><p>${help}</p><section class="rule-grid"><table class="rules"><thead><tr><th>节次</th>${days}</tr></thead><tbody>${matrix}</tbody></table></section>`;
 return `<div class="tabs row">${controls}</div>${isGroup?groupPanel(group,classes):'<br>'}${editor}<h2>规则汇总</h2>`+table('类型 对象 范围 操作',summary);
}
function ruleCount(){
 return (kind==='chief'?'班主任组不排课':kind==='c'?classLabel(item)+'不排课':'已选择')+' · '+draft.size+' 个时段';
}
function markRuleLine(line,i){
 if(kind==='fixed'||!item)return;
 const {axis,slots}=ruleGrid;
 const cells=line==='day'?slots[i]:slots.flat().filter(x=>x.key===axis[i].key);
 const select=cells.some(x=>!draft.has(x.d+'@'+x.time));
 for(const {d,k,time} of cells)if(draft.has(d+'@'+time)!==select)mark(document.querySelector('[data-slot="'+d+','+k+'"]'),d,k);
}
function clearRuleSlots(){
 if(kind==='fixed'||!item)return;
 draft.clear();
 for(const node of document.querySelectorAll('.rules [data-slot].marked')){
  node.classList.remove('marked');node.textContent='＋';
 }
 if($('ruleCount'))$('ruleCount').textContent=ruleCount();
}
function labelFor(id){const q=p.tasks.find(a=>a.id===id);return q?[q.c,q.s,q.t,q.period].join(' '):'已移除'}
function inspectRule(i){const r=p.rules[i];kind=r.by;item=r.target;render()}
function removeAutoRule(type,i){
 if(readonly||!['doubles','pairs'].includes(type)||!p.autoRules?.[type][i])return;
 if(!confirm('移除此条'+(type==='doubles'?'双连排':'同步课')+'规则？已有课程位置会保留，当前课表将保存为草稿。'))return;
 const autoRules={...p.autoRules,[type]:p.autoRules[type].filter((_,j)=>i!==j)};
 change({...p,autoRules},'已移除自动排课规则');
}
function unlockAt(i){const plan=structuredClone(p.plan);plan[i].lock=false;change({...p,plan})}
function mark(node,d,k){
 if(!item)return toast('请先添加任教任务');
 if(kind==='fixed'){
  const hit=p.plan.findIndex(y=>y.id===item&&y.d===d&&y.k===k);
  if(hit>=0&&p.plan[hit].lock)return unlockAt(hit);
  const plan=structuredClone(p.plan);
  if(hit>=0)plan[hit].lock=true;else plan.push({id:item,d,k,lock:true});
  try{accept(plan)}catch(e){report(e.message,'固定失败')}return;
 }
 const key=d+'@'+p.days[d][k];
 if(draft.has(key))draft.delete(key);else draft.add(key);
 node.classList.toggle('marked',draft.has(key));node.textContent=draft.has(key)?'禁排':'＋';
 if($('ruleCount'))$('ruleCount').textContent=ruleCount();
}
function affectedSlots(table,rule,slots){
 const group=E.chiefs(table),tasks=new Map(table.tasks.map(q=>[q.id,q]));
 return table.plan.filter(x=>{
  const q=tasks.get(x.id);
  return E.matches(q,rule,group)&&table.days[x.d].slice(x.k,x.k+q.b).some(time=>slots.has(x.d+'@'+time));
 });
}
function saveRules(){
 if(!item)return;
 const old=new Set(p.rules?.find(r=>r.by===kind&&r.target===item)?.slots);
 const added=new Set([...draft].filter(key=>!old.has(key)));
 if(!added.size&&draft.size===old.size)return toast('禁排时段没有变化');
 const rules=(p.rules||[]).filter(r=>r.by!==kind||r.target!==item);
 if(draft.size)rules.push({by:kind,target:item,slots:[...draft]});
 const affected=affectedSlots(p,{by:kind,target:item},added);
 if(affected.some(x=>x.lock))return report('所选时段已有固定课程，请先解锁或修改禁排时段。');
 const warnings=kind==='c'&&added.size?E.classBanIssues({...p,rules},item):[];
 if(affected.length)warnings.push('有 '+affected.length+' 项安排违反新规则，保存后这些安排将撤回待排区。');
 if(warnings.length&&!confirm(warnings.join('\n')+'\n继续保存？'))return;
 change({...p,rules,plan:p.plan.filter(x=>!affected.includes(x))});
}
function availableRules(t){
 const counts={};
 for(const r of t.rules||[])if(r.slots.length)counts[r.by]=(counts[r.by]||0)+1;
 counts.id=(counts.id||0)+t.tasks.filter(q=>q.ban).length;
 counts.reading=t.readingDays?.length?1:0;
 counts.mutex=t.mutex.length;counts.fixed=t.plan.filter(x=>x.lock).length;
 counts.doubles=t.autoRules?.doubles.length;counts.pairs=t.autoRules?.pairs.length;
 const labels={...ruleNames,reading:'早读日期',mutex:'教师互斥',doubles:'双连排',pairs:'同步课'};
 return Object.entries(labels).filter(([type])=>counts[type]).map(([type,title])=>({type,title,count:counts[type]}));
}
function ruleChoices(t,selectedTypes){
 return availableRules(t).map(({type,title,count})=>
  `<label class="row"><input name="ruleType" type="checkbox" value="${type}" ${(selectedTypes?selectedTypes.includes(type):type!=='fixed')?'checked':''}>${title}（${count}）</label>`
 ).join('')||'<p>这张课表还没有可导入的规则。</p>';
}
function importRules(preferred,selectedTypes){
 if(readonly)return;
 const candidates=db.tables.filter(t=>t!==p);
 if(!candidates.length)return report('请先创建或导入另一张课表。','导入其他课表规则');
 const first=candidates.find(t=>t.id===preferred)||candidates.find(t=>availableRules(t).length)||candidates[0];
 const names=candidates.map(t=>`<option value="${esc(t.id)}" ${t===first?'selected':''}>${esc(t.name)}（${t.days.length} 天）</option>`).join('');
 show('导入其他课表规则',`<p>导入到「${esc(p.name)}」（${p.days.length} 天循环）</p>
  <label>来源课表<select id="ruleSource" data-change="ruleSource">${names}</select></label>
  <b>选择规则类型</b><div id="ruleTypes" class="import-options">${ruleChoices(first,selectedTypes)}</div>
  <p>按第几天、时段和节次对应。班主任组使用本表名单，课程按班级、学科和教师匹配。重复规则自动合并。固定课程需单独勾选，只固定本表已有的任教任务。</p>`,()=>{
  const source=candidates.find(t=>t.id===val('ruleSource'));
  const types=[...modal.querySelectorAll('[name="ruleType"]:checked')].map(el=>el.value);
  if(!source||!types.length)throw Error('请选择来源课表和至少一种规则');
  previewImport(source,types);
  return false;
 },'预览导入');
}
function previewImport(source,types){
 const {next,added,skipped,warnings,affected}=transferRules(E,source,p,db.rooms,types);
 const details=(name,lines,open=false)=>lines.length?`<details ${open?'open':''}><summary>${name}（${lines.length}）</summary><pre>${esc(lines.join('\n'))}</pre></details>`:'';
 const slots=E.slotInfo(p);
 const list=affected.map(x=>'第 '+(x.d+1)+' 天 '+slots[x.d][x.k].label+'　'+labelFor(x.id));
 const back=btn('重新选择',`importRules("${source.id}",${JSON.stringify(types)})`,'link');
 const saved=new Set(p.rules?.find(r=>r.by===kind&&r.target===item)?.slots);
 if(draft&&(draft.size!==saved.size||[...draft].some(s=>!saved.has(s))))warnings.push('本页有尚未保存的禁排选择。确认导入将丢弃这些选择，可取消后先保存。');
 if(p.enabled)warnings.push('本表正在启用，确认导入后将停用并转为草稿。');
 const notice=source.days.length===p.days.length?'':'两表周期不同，只匹配共同的循环日，不重复套用。';
 const html=`<p>从「${esc(source.name)}」导入到「${esc(p.name)}」</p><div class="import-preview">
  <strong>${added.length?'可新增或合并 '+added.length+' 项规则':'没有可新增的规则'}，跳过 ${skipped.length} 项。已有相同规则不重复导入。</strong>
  <div class="warning">${esc([notice,...warnings].filter(Boolean).join('\n'))}</div>
  ${details('将导入',added,true)}${details('跳过原因',skipped,!added.length)}${details('受影响的未锁定课程',list,true)}</div>
  ${affected.length?check('withdrawImport','撤回上述 '+affected.length+' 项未锁定课程，放回待排区',false)+'<p>不勾选会保留这些课程，冲突位置将在草稿中标灰。</p>':''}
  <p>保留本表原有规则和锁定课，保存为草稿。可在课表工作台还原上一步。</p>${back}`;
 show('核对导入规则',html,added.length?()=>{
  if(affected.length&&$('withdrawImport').checked){
   const remove=new Set(affected);
   next.plan=next.plan.filter(x=>x.lock||!remove.has(x));
  }
  validateWorkspace({...db,tables:db.tables.map(t=>t===p?{...next,enabled:false,backup:undefined}:t)},E);
  change(next,'已导入 '+added.length+' 项规则');
 }:null,'确认导入');
}
function segments(){
 const times=unique(p.days.flat()).sort();
 const parts=new Map(Books.index(p).slots.flat().map(s=>[s.time,s.part]));
 show('时段分类',`<p>用于统计、按时段排课和导出。请按实际作息选择。</p><div class="fields">${times.map((t,i)=>`<label>${t}<select id="part${i}">${options(['早读','上午','下午','晚上'],parts.get(t))}</select></label>`).join('')}</div>`,()=>{
 const next={...p,customSegments:true,segments:Object.fromEntries(times.map((t,i)=>[t,val('part'+i)]))};
 checkLimitSlots(next);Books.index(next);
 const prior=audit(p).errors,added=audit(next).errors.filter(msg=>!prior.includes(msg));
 if(added.length)throw Error(added.join('\n'));change(next);
 });
}

const titles={master:'总表',classes:'班级课表_一班一表',staff:'教师课表_一师一表',template:'教学计划模板',stats:'教师课时分布'};
async function excelOut(mode){
 const teacher=$('showTeacher')?.checked??true;
 try{
 const file=Books.spreadsheet(p,mode,teacher);
 const bytes=await file.xlsx.writeBuffer();
 download(titles[mode]+'.xlsx',bytes);
 if(modal.open)modal.close();
 toast('已生成 '+titles[mode]+'.xlsx');
 }catch(e){if(modal.open)$('err').textContent=e.message;else report(e.message)}
}
function exportPanel(){
 show('导出 Excel',`<p>${esc(p.name)} · ${p.days.length} 天循环 · ${audit().ok?'合格':'草稿，存在待排或冲突'}</p>${check('showTeacher','总表和班级课表显示教师',true)}<div class="fields">${['master','classes','staff','stats'].map(m=>btn(titles[m],`excelOut('${m}')`,'primary')).join('')}${btn('CSV 明细','csv()')}</div><p>班级与教师文件均包含汇总页和每个对象的独立工作表。</p>`);
}
function importPanel(total){
 show(total?'从总表建立课表':'导入任教计划',`<label>${total?'总表':'教学计划'}文件<input type="file" id="src" accept=".xls,.xlsx"></label>`+(total?`<label>可选 · 用一班一表补充空白单元格<input type="file" id="supp" accept=".xlsx"></label><p>按早读和上、下、晚各四节识别。请核对默认时间。每行按原时段顺序设置一个时间。</p><textarea rows="5" id="clock">${Books.preset.join('\n')}</textarea>`:`<p>第 1 行是学科，第 2 行是级段、班级、班主任和各科的教师姓名、早自习、正课、晚自习。课时按整个循环填写。</p><div class="fields"><label>读取时段<select id="filter">${options(['全部','早自习','正课','晚自习'])}</select></label><label>作息来源<select id="calendar"><option>12 天 · 早读及上、下、晚各四节</option><option>沿用当前课表作息</option></select></label></div>`)+field('新课表名称','newName',total?'导入的总课表':'教学计划排课')+'<p>导入会新建独立课表，原表保持不变。</p>',()=>{
  const file=$('src').files[0],name=val('newName');
  if(!file||!name)throw Error('请选择文件并填写新课表名称');
  if(file.size>20*1024*1024)throw Error('请选择不超过 20 MB 的文件');
  const form=modal.querySelector('form'),submit=form.querySelector('.primary');
  submit.disabled=true;
  (async()=>{
   const data=await file.arrayBuffer();if(!form.isConnected||!modal.open)return;
   let a,extra='';
   if(total){
    a=Books.master(data);
    const supplement=$('supp').files[0],times=val('clock').split(/\s+/);
    if(times.length!==Books.preset.length||times.some((t,i)=>!E.valid(t)||i&&(t<times[i-1]||E.overlap(times[i-1],t))))throw Error('请按时间顺序填写 13 个有效时段');
    if(supplement){
     if(supplement.size>20*1024*1024)throw Error('班级课表文件不能超过 20 MB');
     const added=Books.supplement(a,await supplement.arrayBuffer());
     extra='班级表补充 '+added.length+' 节\n'+added.map(x=>`${x.c}班 · 第${x.d+1}天 第${x.k+1}时段 ${x.s} ${x.t}`).join('\n');
    }
    a.days=a.days.map(day=>day.map(t=>times[Books.preset.indexOf(t)]));
    a.segments=Object.fromEntries(times.map((t,i)=>[t,i===0?'早读':i<=4?'上午':i<=8?'下午':'晚上']));
   }else{
    const info=Books.teaching(data,val('filter')),inherit=$('calendar').selectedIndex;
    if(!info.classes.length)throw Error('模板没有班级记录');
    a={...info,type:'行政班',use:false,mutex:[],plan:[],days:inherit?structuredClone(p.days):Array.from({length:12},()=>Books.preset.slice()),segments:inherit?Object.fromEntries(Books.index(p).slots.flat().map(x=>[x.time,x.part])):{},slotNames:inherit?{...p.slotNames}:{},customSegments:!!inherit};
    if(!a.tasks.length)extra='当前选择没有课时。将保留班级、班主任和学科，暂不生成排课任务。';
    else{
     const count={};for(const day of a.days.keys())a.days[day].forEach((_,k)=>{const part=E.period(a,day,k),key=part==='早读'?'早自习':part==='晚上'?'晚自习':'正课';count[key]=(count[key]||0)+1});
     extra=unique(a.tasks.filter(q=>!count[q.period]).map(q=>q.period+' 无可用时段，请调整作息')).join('\n');
    }
   }
   if(!form.isConnected||!modal.open)return;
   a.id=uid();a.name=name;
   const check=audit(a),index=Books.index(a);
   const groupInfo=total?'':'班主任组 '+E.chiefs(a).size+' 人 · '+a.classes.filter(c=>!a.teachers[c]).length+' 个班未填班主任\n';
   const summary=`${a.classes.length} 个班 · ${index.staff.length} 位教师 · ${a.days.length} 天循环\n${groupInfo}${a.tasks.length} 项任务 · 计划 ${a.tasks.reduce((n,q)=>n+q.n,0)} 节 · 已排 ${a.plan.length} 节\n${extra}\n${check.errors.slice(0,8).join('\n')}`;
   show('确认导入 · '+name,`<pre>${esc(summary)}</pre>`+table('班级 学科 教师 类型 课时',a.tasks.slice(0,6).map(q=>row(esc(q.c),esc(q.s),esc(q.t||'—'),q.period||'全部',q.n))),()=>{
    db.tables.push(a);db.current=a.id;view=4;who='';page=total?1:2;item='';save('已导入新课表');
   },check.errors.length?'作为草稿导入':'确认导入');
  })().catch(e=>{if(form.isConnected){$('err').textContent=e.message;submit.disabled=false}});
  return false;
 },'读取并预览');
}

