
const Books=bookTools(E,XLSX,ExcelJS);
let gridData,paint,chosen,focusSide='right';
function grid(){
 const a=gridData=Books.index(p);
 const group=q=>[E.split(q.c),[q.t],[q.r],E.split(q.students)][view];
 const list=view===4?[]:view===0?a.classes:unique(p.tasks.flatMap(group));
 if(!list.includes(who))who=list[0]||'';
 const tabs=[4,0,1,2,3].map(i=>btn(['班级','教师','场地','学生','总表'][i],`view=${i};who='';go(1)`,view===i?'selected':'')).join('');
 chosen=picked<0?null:a.tasks.get(p.plan[picked].id);
 const preview=chosen?E.swapper(p,db.rooms,picked):null;
 const classes=chosen?E.split(chosen.c):[];
 const cache=new Map();
 paint=(x,d,k,c)=>{
  if(!chosen)return ['',''];
  if(x?.i===picked)return ['red','选中'];
  if(chosen.t&&x?.q.t===chosen.t)return ['yellow','该教师的其他安排'];
  if((c&&!classes.includes(c))||x&&!x.cs.some(v=>classes.includes(v)))return ['','其他班级'];
  const key=x?x.i:d+':'+k;
  if(cache.has(key))return cache.get(key);
  const why=preview(x?.i??-1,d,k);
  const status=!why?['blue',x?'可以直接调换':'可移入空位']:[/冲突|互斥|超限/.test(why)?'green':'',why];
  cache.set(key,status);return status;
 };
 let html=`<div class="row"><div class="tabs">${tabs}</div>${view===4?'':`<select onchange="who=this.value;go(1)">${options(list,who)}</select>`}<span class="grow"></span>${chosen?btn('取消选中','go(1)')+btn(p.plan[picked].lock?'解锁':'锁定','toggle()')+btn('撤回','withdraw()'):btn('手工预排','go(2)')+btn('清空未锁定','clearFree()')+btn('还原上一步','undo()')}</div>`;
 html+=`<div class="legend row"><span class="red">选中</span><span class="blue">可直接调换</span><span class="green">有冲突</span><span class="yellow">该教师其他课</span><span>不可排课</span><small>悬停看教师课表，单击固定，点蓝格调课。按 Esc 取消，F 切换浮窗位置。</small></div>`;
 if(view!==4&&!who||!a.classes.length)return html+'<div class="card">暂无数据，请先在任教计划中设置。</div>';
 const button=(x,d,k,c='')=>{
  const [color,why]=paint(x,d,k,c),q=x?.q;
  return `<button data-i="${x?.i??-1}" data-d="${d}" data-k="${k}" data-color="${color}" class="period ${color}" title="${esc(why)}">${x?(x.lock?'🔒 ':'')+esc(q.s)+`<small>${esc(view===0||view===4?q.t:q.c)}${q.r&&view!==2?' · '+esc(q.r):''}</small>`:'＋'}</button>`;
 };
 const title=space=>`<th>${esc(space)}</th>`;
 html+='<section id="board"><table class="board">';
 if(view===4){
  html+='<thead><tr><th>循环日</th><th>节次</th>'+a.classes.map(title).join('')+'</tr></thead><tbody>';
  a.slots.forEach((slots,d)=>slots.forEach(({k,label,time})=>{
   html+=`<tr>${k?'':`<th rowspan="${slots.length}">${esc(Books.dayName(p,d))}</th>`}<th title="${time}">${label}</th>`;
   for(const c of a.classes){
    const arr=a.cells[d][k].filter(x=>x.cs.includes(c));
    html+='<td>'+(arr.length?arr.map(x=>button(x,d,k,c)).join(''):button(null,d,k,c))+'</td>';
   }
   html+='</tr>';
  }));
 }else{
  html+=`<thead><tr>${title(who)}${a.slots.map((_,d)=>title(Books.dayName(p,d))).join('')}</tr></thead><tbody>`;
  for(const {label,time} of a.axis){
   html+=`<tr><th>${label}<small>${time}</small></th>`;
   a.slots.forEach((day,d)=>{
    const k=day.findIndex(x=>x.label===label),arr=a.cells[d][k]?.filter(x=>group(x.q).includes(who));
    html+='<td>'+(k<0?'—':arr.length?arr.map(x=>button(x,d,k)).join(''):button(null,d,k,view===0?who:''))+'</td>';
   });
   html+='</tr>';
  }
 }
 return html+'</tbody></table></section><div id="floaters"></div>';
}
function mini(t,pin){
 if(!t)return '';
 const {slots,cells,axis}=gridData;
 const content=axis.map(({label})=>'<tr><th>'+label+'</th>'+slots.map((day,d)=>{
  const k=day.findIndex(x=>x.label===label);
  if(k<0)return '<td>—</td>';
  const x=cells[d][k].find(v=>v.q.t===t);
  let color=x?(x.i===picked?'red':'yellow'):'';
  if(!x&&chosen&&pin){
   const other=cells[d][k].find(y=>y.cs.includes(E.split(chosen.c)[0]));
   color=paint(other,d,k)[0];
  }
  return `<td class="${color}">${x?esc(x.q.s+' '+x.q.c):''}</td>`;
 }).join('')+'</tr>').join('');
 return `<div class="mini"><b>${esc(t)}　${pin?'已固定':'悬停预览'}</b><table><thead><tr><th>节次</th>${slots.map((_,d)=>`<th>${d+1}</th>`).join('')}</tr></thead><tbody>${content}</tbody></table></div>`;
}
function attachBoard(){
 const el=$('board');if(!el)return;
 const layer=$('floaters'),pin=mini(chosen?.t,true);
 let prev;
 function display(t){
  if(t===prev&&prev!==undefined)return;
  prev=t;layer.innerHTML=pin+(t!==chosen?.t?mini(t,false):'');
  layer.className=focusSide;
 }
 display('');
 el.onmouseover=e=>{
  const node=e.target.closest('.period');
  const x=node&&p.plan[+node.dataset.i];
  display(x?gridData.tasks.get(x.id)?.t:'');
 };
 el.onmouseleave=()=>display('');
 el.onclick=e=>{
  const node=e.target.closest('.period');if(!node)return;
  const {i,d,k,color}=node.dataset;
  if(chosen&&color!=='blue'&&color!=='red'){toast(node.title||'该位置不可排课');return}
  cell(+i,+d,+k);
 };
}
document.addEventListener('keydown',e=>{
 if(page!==1||modal.open||!$('board')||e.ctrlKey||e.altKey||e.metaKey)return;
 if(e.key==='Escape'&&picked>=0)go(1);
 if(e.key.toLowerCase()==='f')$('floaters').className=focusSide=focusSide==='right'?'left':'right';
});
function statsView(){
 const {stats,axis}=Books.index(p);
 return '<h2>教师课时分布</h2><p>按循环内每一节实际授课计数，连排逐节计，合班只计一次。</p>'+table('编号 姓名 计划 实排 '+axis.map(a=>a.label).join(' ')+' 每日分布',stats.map((x,i)=>row(i+1,esc(x.t),x.target,x.total,...axis.map(a=>x.dist[a.label]),x.daily.join(' · '))));
}
let kind='t',item='',draft;
function rulesView(){
 const {axis,slots,staff}=Books.index(p);
 const items=kind==='t'?staff:kind==='s'?unique(p.tasks.map(q=>q.s)):p.tasks.map(q=>q.id);
 const label=v=>{
  const q=p.tasks.find(q=>q.id===v);
  return (kind==='t'||kind==='s'||!q)?v:`${q.c} · ${q.s} ${q.t} ${q.period||''}`;
 };
 if(!items.includes(item))item=items[0]||'';
 const fixed=kind==='fixed';
 const old=(p.rules||[]).find(r=>r.by===kind&&r.target===item);
 draft=new Set(old?.slots);
 const controls=[['t','教师禁排'],['s','学科禁排'],['id','课程禁排'],['fixed','固定课程']].map(([v,n])=>btn(n,`kind='${v}';item='';render()`,kind===v?'selected':'')).join('');
 const active=p.plan.filter(x=>x.lock);
 const hasTask=(d,k)=>p.plan.some(x=>x.id===item&&x.d===d&&x.k===k);
 const matrix=axis.map(a=>'<tr><th>'+a.label+'</th>'+slots.map((day,d)=>{
  const x=day.find(z=>z.label===a.label);
  if(!x)return '<td>—</td>';
  const set=fixed?active.some(y=>y.id===item&&y.d===d&&y.k===x.k):draft.has(d+'@'+x.time);
  return `<td><button class="mark ${set?'marked':''}" title="${x.time}" onclick="mark(this,${d},${x.k})">${set?fixed?'固定':'禁排':fixed&&hasTask(d,x.k)?'已排':'＋'}</button></td>`;
 }).join('')+'</tr>').join('');
 const summary=(p.rules||[]).map((r,i)=>row(({t:'教师禁排',s:'学科禁排',id:'课程禁排'})[r.by],esc(r.by==='id'?labelFor(r.target):r.target),r.slots.length+' 个时段',btn('查看',`inspectRule(${i})`,'link')));
 for(const x of active)summary.push(row('固定课程',esc(labelFor(x.id)),'第 '+(x.d+1)+' 天 '+p.days[x.d][x.k],btn('解锁',`unlockAt(${p.plan.indexOf(x)})`,'link')));
 return `<div class="tabs row">${controls}</div><br><div class="row"><select onchange="item=this.value;render()">${items.map(v=>`<option value="${esc(v)}" ${v===item?'selected':''}>${esc(label(v))}</option>`).join('')}</select>${fixed?'':btn('保存禁排','saveRules()','primary')}</div><p>${fixed?'点击格子立即固定或解锁。若已排满，先选中一节原课撤回再固定。':'点击切换禁排时段，保存后生效。修改选项前请先保存。'}</p><section><table class="rules"><thead><tr><th>节次</th>${slots.map((_,i)=>`<th>第 ${i+1} 天</th>`).join('')}</tr></thead><tbody>${matrix}</tbody></table></section><h2>规则汇总</h2>`+table('类型 对象 范围 操作',summary);
}
function labelFor(id){const q=p.tasks.find(a=>a.id===id);return q?[q.c,q.s,q.t,q.period].join(' '):'已移除'}
function inspectRule(i){const r=p.rules[i];kind=r.by;item=r.target;render()}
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
}
function saveRules(){
 if(!item)return;
 const rules=(p.rules||[]).filter(r=>r.by!==kind||r.target!==item);
 if(draft.size)rules.push({by:kind,target:item,slots:[...draft]});
 const affected=p.plan.filter(x=>{
  const q=p.tasks.find(a=>a.id===x.id);
  return q[kind]===item&&p.days[x.d].slice(x.k,x.k+q.b).some(time=>draft.has(x.d+'@'+time));
 });
 if(affected.some(x=>x.lock))return report('所选时段已有固定课程，请先解锁或修改禁排时段。');
 if(affected.length&&!confirm('有 '+affected.length+' 项安排违反新规则，保存后这些安排将撤回待排区。继续？'))return;
 change({...p,rules,plan:p.plan.filter(x=>!affected.includes(x))});
}
function segments(){
 const times=unique(p.days.flat()).sort();
 show('时段分类',`<p>用于统计、按时段排课和导出。请按实际作息选择。</p><div class="fields">${times.map((t,i)=>`<label>${t}<select id="part${i}">${options(['早读','上午','下午','晚上'],p.segments?.[t]||E.period({days:[times]},0,i))}</select></label>`).join('')}</div>`,()=>{
 const next={...p,segments:Object.fromEntries(times.map((t,i)=>[t,val('part'+i)]))};
 const r=audit(next);if(r.errors.length)throw Error(r.errors.join('\n'));change(next);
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
     const added=Books.supplement(a,await supplement.arrayBuffer());
     extra='班级表补充 '+added.length+' 节\n'+added.map(x=>`${x.c}班 · 第${x.d+1}天 第${x.k+1}时段 ${x.s} ${x.t}`).join('\n');
    }
    a.days=a.days.map(day=>day.map(t=>times[Books.preset.indexOf(t)]));
    a.segments=Object.fromEntries(times.map((t,i)=>[t,i===0?'早读':i<=4?'上午':i<=8?'下午':'晚上']));
   }else{
    const info=Books.teaching(data,val('filter')),inherit=$('calendar').selectedIndex;
    if(!info.classes.length)throw Error('模板没有班级记录');
    a={...info,type:'行政班',use:false,mutex:[],plan:[],days:inherit?structuredClone(p.days):Array.from({length:12},()=>Books.preset.slice()),segments:inherit?{...p.segments}:{}};
    if(!a.tasks.length)extra='当前选择没有课时。将保留班级、班主任和学科，暂不生成排课任务。';
    else{
     const count={};for(const day of a.days.keys())a.days[day].forEach((_,k)=>{const part=E.period(a,day,k),key=part==='早读'?'早自习':part==='晚上'?'晚自习':'正课';count[key]=(count[key]||0)+1});
     extra=unique(a.tasks.filter(q=>!count[q.period]).map(q=>q.period+' 无可用时段，请调整作息')).join('\n');
    }
   }
   if(!form.isConnected||!modal.open)return;
   a.id=uid();a.name=name;
   const check=audit(a),index=Books.index(a);
   const summary=`${a.classes.length} 个班 · ${index.staff.length} 位教师 · ${a.days.length} 天循环\n${a.tasks.length} 项任务 · 计划 ${a.tasks.reduce((n,q)=>n+q.n,0)} 节 · 已排 ${a.plan.length} 节\n${extra}\n${check.errors.slice(0,8).join('\n')}`;
   show('确认导入 · '+name,`<pre>${esc(summary)}</pre>`+table('班级 学科 教师 类型 课时',a.tasks.slice(0,6).map(q=>row(esc(q.c),esc(q.s),esc(q.t||'—'),q.period||'全部',q.n))),()=>{
    db.tables.push(a);db.current=a.id;view=4;who='';page=total?1:2;item='';save('已导入新课表');
   },check.errors.length?'作为草稿导入':'确认导入');
  })().catch(e=>{if(form.isConnected){$('err').textContent=e.message;submit.disabled=false}});
  return false;
 },'读取并预览');
}

