'use strict';
const E=engine(),$=id=>document.getElementById(id),key='zhixu.1',modal=$('modal');
const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const uid=()=>crypto.randomUUID(),unique=a=>[...new Set(a.filter(Boolean))];
let raw=localStorage.getItem(key),db=raw?JSON.parse(raw):structuredClone(initial),p,page=1,view=4,who='',picked=-1,selected=new Set(),timer;
const icon=path=>`<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="${path}"/></svg>`;
const btn=(title,action,cls='')=>`<button type="button" class="${cls}" onclick="${esc(action)}">${title}</button>`;
const field=(label,id,value='',type='text')=>`<label>${label}<input id="${id}" type="${type}" value="${esc(value)}" ${type==='number'?'min="1" required':''}></label>`;
const val=id=>$(id).value.trim(),num=id=>Number(val(id));
const options=(arr,x)=>arr.map(a=>`<option ${a===x?'selected':''}>${esc(a)}</option>`).join('');
const check=(id,s,x)=>`<label class="row" style="flex-direction:row"><input type="checkbox" id="${id}" ${x?'checked':''}>${s}</label>`;
const table=(head,rows)=>`<section><table><thead><tr>${head.split(' ').map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')||'<tr><td colspan="12">暂无记录</td></tr>'}</tbody></table></section>`;
const row=(...a)=>`<tr>${a.map(s=>`<td>${s}</td>`).join('')}</tr>`;
function toast(s){$('notice').textContent=s;clearTimeout(timer);timer=setTimeout(()=>$('notice').textContent='',3800)}
function show(title,html,fn,ok='保存'){
 modal.innerHTML=`<form><div class="row"><h2 class="grow">${esc(title)}</h2>${btn('✕','modal.close()','link')}</div>${html}<div class="warning" id="err"></div><footer>${btn(fn?'取消':'关闭','modal.close()')}${fn?`<button class="primary">${ok}</button>`:''}</footer></form>`;
 modal.querySelector('form').onsubmit=e=>{e.preventDefault();try{if(fn&&fn()!==false)modal.close()}catch(ex){$('err').textContent=ex.message}};
 modal.showModal();
}
function report(s,title='校验报告'){show(title,`<pre>${esc(s)}</pre>`)}
function save(msg='已保存'){
 if(localStorage.getItem(key)!==raw){alert('其他窗口已修改数据，请刷新后再操作');location.reload();return}
 const data=JSON.stringify(db);
 try{localStorage.setItem(key,data);raw=data}catch{db=raw?JSON.parse(raw):structuredClone(initial);render();throw Error('本地空间不足，请先导出备份')}
 picked=-1;render();toast(msg);
}
function change(next,msg){
 next.backup={...p,backup:undefined};next.enabled=false;
 db.tables[db.tables.indexOf(p)]=next;save(msg);
}
function openTable(i,n=1){db.current=db.tables[i].id;who='';view=4;item='';go(n)}
function go(n){page=n;picked=-1;render()}
function audit(a=p){return E.audit([a],db.rooms,a.use)}
function result(a){const r=audit(a);return `<span class="pill ${r.ok?'c0':'c2'}">${r.ok?'本表合格':r.errors.length?'存在冲突':'待排课'}</span>`}
function download(name,data){
 const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([data]));link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),2000);
}
function backup(){download('排课备份.json',JSON.stringify(db,null,2))}
function restore(){
 show('恢复本地数据','<p>将替换全部课表和场地，请先导出当前数据备份。仅使用本软件生成的可信备份。</p><input id="file" type="file" accept=".json">',()=>{
 const f=$('file').files[0];if(!f)throw Error('请选择文件');
 f.text().then(s=>{
 const a=JSON.parse(s);if(!a.tables.length||!Array.isArray(a.rooms))throw Error();
 for(const t of a.tables)E.audit([t],a.rooms,t.use);
 db=a;selected.clear();page=0;save('已恢复备份');modal.close();
 }).catch(()=>$('err').textContent='无法读取此备份');return false;
 },'确认覆盖');
}
const names=['课表管理','课表工作台','任教计划','作息与规则','场地管理','统计与校验'];
const paths=['M3 5h18v15H3z M3 10h18 M8 5v15','M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z','M5 4h14v17H5z M9 3h6v4H9z M9 12h6 M9 16h5','M3 6h7m4 0h7M3 17h11m4 0h3M10 3h4v6h-4zM14 14h4v6h-4z','M4 21V4h11v17M15 10h5v11H2M8 8h3M8 12h3','M4 20V10h4v10z M10 20V4h4v16z M16 20v-7h4v7z'];
function render(){
 const previous=$('board'),offset=previous?[previous.scrollTop,previous.scrollLeft]:null;
 p=db.tables.find(a=>a.id===db.current)||db.tables[0];
 $('side').innerHTML=`<strong><svg width="33" height="33" viewBox="0 0 32 32"><rect width="32" height="32" rx="9" fill="#69deb5"/><path d="M7 9h18L7 23h18M8 16h16" fill="none" stroke="#132942" stroke-width="3"/></svg>知序</strong><b>排课管理</b>`+names.map((n,i)=>btn(icon(paths[i])+n,`go(${i})`,page===i?'active':'')).join('')+'<b>数据维护</b>'+btn('导出全部备份','backup()')+btn('恢复本地备份','restore()')+'<small>本地版 · 0.2<br>数据保存在当前浏览器<br>请定期导出备份</small>';
 const select=`<select onchange="openTable(this.selectedIndex,page)">${db.tables.map(a=>`<option ${a===p?'selected':''}>${esc(a.name)}</option>`).join('')}</select>`;
 const top=`<div class="row"><span class="muted grow">教务排课　 /　 ${names[page]}</span>${page!==0&&page!==4?select+result(p):''}</div>`;
 const header=(title,subtitle,actions)=>`<header><div><h1>${esc(title)}</h1><p>${esc(subtitle)}</p></div><div class="row">${actions}</div></header>`;
 let html='';
 if(page===0){
 html=header('课表管理','勾选多张课表，可联合计算或合并现有结果。',btn('导入总表','importPanel(true)')+btn('联合排课','run("joint")')+btn('合并课表','run("merge")')+btn('＋ 新建课表','editTable(-1)','primary'))+
 '<input placeholder="搜索名称、级段或类型" oninput="filterRows(this.value)">'+table('选择 课表名称 级段 类型 周期 状态 操作',db.tables.map((a,i)=>row(`<input type="checkbox" ${selected.has(a.id)?'checked':''} onchange="choose(${i},this.checked)">`,btn(esc(a.name),`openTable(${i})`,'link'),esc(a.grade),esc(a.type),a.days.length+' 天',result(a)+(a.enabled?' 已启用':''),['编辑','复制',a.enabled?'停用':'启用','删除'].map((s,k)=>btn(s,`manage(${i},${k})`,'link')).join(''))));
 }else if(page===1){
 html=header(p.name,`${p.grade}　·　${p.type}　·　${p.days.length} 天循环　·　${p.use?'校验场地':'场地未校验'}`,btn('导入总表','importPanel(true)')+btn('导出 Excel','exportPanel()')+btn('打印','print()')+btn('独立排课','run("solo")','primary'))+metrics()+grid();
 }else if(page===2){
 html=header('任教计划','每行对应一项周期教学任务。合班用 + 分隔，教师同名时请附编号。',btn('下载模板','excelOut("template")')+btn('导入教学计划','importPanel(false)','primary')+btn('批量录入','batch()')+btn('＋ 添加任务','task(-1)','primary'))+table('班级 科目 教师 已排/计划 连排 场地 来源 操作',p.tasks.map((q,i)=>row(esc(q.c),esc(q.s),esc(q.t),done(q)+' / '+q.n,q.b+' 节',esc(q.r||'—'),esc(q.period||q.source||'本表'),btn('编辑',`task(${i})`,'link')+btn('预排',`manual(${i})`,'link')+btn('移除',`removeTask(${i})`,'link'))));
 }else if(page===3){
 html=header('作息与规则','禁排、合班、连排和指定场地在任教计划中设置。',btn('时段分类','segments()')+btn('教师互斥','mutex()')+btn('编辑周期作息','editTable(db.tables.indexOf(p))','primary'))+rulesView()+table('循环日 时段',p.days.map((a,d)=>row('第 '+(d+1)+' 天',esc(a.join('　')))))+`<div class="card">互斥教师　${esc(p.mutex.map(a=>a.join(' / ')).join('、')||'未设置')}</div>`;
 }else if(page===4){
 html=header('场地管理','场地由全部课表共享。每次排课可单独选择是否考虑场地。',btn('＋ 添加场地','room(-1)','primary'))+table('名称 人数容量 同时班数 适用科目 禁排 状态 操作',db.rooms.map((r,i)=>row(esc(r.name),r.cap,r.limit,esc(r.subjects||'不限'),esc(r.ban||'—'),r.on?'可用':'停用',btn('编辑',`room(${i})`,'link'))));
 }else{
 const a=audit(),stats=unique(p.tasks.map(q=>q.t));
 html=header('统计与校验',p.name+' · 仅本表校验 · '+(p.use?'已考虑场地':'场地未校验'),btn('导出统计','excelOut("stats")','primary')+btn('导出课表','exportPanel()'))+metrics()+`<div class="card"><h2>${a.ok?'已通过本表硬性规则校验':'待处理问题'}</h2><pre>${esc([...a.errors,...a.missing].join('\n'))}</pre></div>`+statsView();
 }
 $('main').innerHTML=top+html;
 attachBoard();if(offset&&$('board'))$('board').scrollTo(offset[1],offset[0]);
}
function done(q,d){return p.plan.filter(x=>x.id===q.id&&(d==null||d===x.d)).length*q.b}
function metrics(){
 const sum=p.tasks.reduce((n,q)=>n+q.n,0),placed=p.tasks.reduce((n,q)=>n+done(q),0);
 return '<div class="metrics">'+[['计划课时',sum,'节'],['已排课时',placed,'节'],['待排课时',p.tasks.reduce((n,q)=>n+Math.max(0,q.n-done(q)),0),'节'],['任课教师',unique(p.tasks.map(q=>q.t)).length,'人'],['硬性冲突',audit().errors.length,'项']].map(([s,n,u])=>`<div>${s}<strong>${n}<small>${u}</small></strong></div>`).join('')+'</div>';
}
function choose(i,b){selected[b?'add':'delete'](db.tables[i].id)}
function filterRows(s){document.querySelectorAll('tbody tr').forEach(r=>r.hidden=!r.textContent.includes(s))}
function manage(i,k){
 const a=db.tables[i];
 if(!k)return editTable(i);
 if(k===1)db.tables.push({...structuredClone(a),id:uid(),name:a.name+'（副本）',enabled:false,backup:undefined});
 if(k===2){
 if(!a.enabled){
 const active=db.tables.filter(t=>t.enabled);
 const r=E.audit([...active,a],db.rooms,a.use||active.some(t=>t.use));
 if(!r.ok)return report([...r.errors,...r.missing].join('\n'),'与启用课表共同校验未通过');
 }
 a.enabled=!a.enabled;
 }
 if(k===3){
 if(db.tables.length===1)return toast('请至少保留一张课表');
 if(!confirm('删除课表 '+a.name+'？请先导出备份。'))return;
 db.tables.splice(i,1);selected.delete(a.id);
 }
 save();
}
function editTable(i){
 const a=db.tables[i]||{name:'',type:'行政班',grade:'高一',use:false,days:initial.tables[0].days,plan:[],tasks:[],mutex:[]};
 show(i<0?'新建课表':'课表设置',`<div class="fields">${field('课表名称','nm',a.name)}${field('级段','grade',a.grade)}<label>类型<select id="type">${options(['行政班','走班'],a.type)}</select></label>${field('循环天数','count',a.days.length,'number')}</div>${check('use','考虑场地',a.use)}<p>每行对应一个循环日，时段用空格分隔。可用“扩展作息”将末行复制到剩余天数。调整作息会清空本表原有排课和锁定，请先备份。</p>${btn('扩展作息','extend()')}<textarea id="days" rows="7">${esc(a.days.map(r=>r.join(' ')).join('\n'))}</textarea>`,()=>{
 const name=val('nm'),grade=val('grade'),days=val('days').split('\n').map(r=>r.trim().split(/\s+/));
 if(!name||!grade||days.length!==num('count'))throw Error('请填写名称和级段，并核对作息行数');
 days.forEach((r,d)=>{if(r.some((s,k)=>!E.valid(s)||k&&(s<=r[k-1]||E.overlap(s,r[k-1]))))throw Error('第 '+(d+1)+' 天时段格式、顺序或重叠有误')});
 const next={...a,name,grade,type:val('type'),use:$('use').checked,days,enabled:false};
 if(i<0){next.id=uid();db.tables.push(next);db.current=next.id;page=2}
 else{
 if(JSON.stringify(a.days)!==JSON.stringify(days)){
 if(a.tasks.some(q=>q.windows))throw Error('合并表请在源表调整作息后重新合并');
 if((a.plan.length||a.rules?.length)&&!confirm('调整作息将清空本表 '+a.plan.length+' 项安排（含锁定）和时段禁排矩阵，确定继续？'))return false;
 next.plan=[];next.rules=[];next.labels=[];
 }
 next.backup={...a,backup:undefined};db.tables[i]=next;
 }
 save();
 });
}
function extend(){
 const a=val('days').split('\n'),n=num('count');
 if(!Number.isSafeInteger(n)||n<1||n>10000)return toast('请检查天数');
 while(a.length<n)a.push(a.at(-1));$('days').value=a.slice(0,n).join('\n');
}
const hint='禁排格式：1@08:00-08:45 表示第 1 天该时段，2@* 表示第 2 天全天，多个用逗号分隔。';
function ban(){
 const s=val('ban');
 for(const z of E.split(s)){
 const [d,t,...rest]=z.split('@');
 if(rest.length||!(d==='*'||/^[1-9]\d*$/.test(d))||!(t==='*'||E.valid(t)))throw Error('禁排格式错误：'+z);
 }
 return s;
}
function task(i){
 const q=p.tasks[i]||{id:uid(),n:1,b:1,size:45};
 show('任教任务',`<div class="fields">${field('班级（合班用 + 分隔）','cl',q.c)}${field('科目','sub',q.s)}${field('教师','teacher',q.t)}${field('周期总课时','qty',q.n,'number')}${field('每次连排节数（1–3）','block',q.b,'number')}${field('总人数','size',q.size||1,'number')}<label>指定场地<select id="room">${options(['不指定',...db.rooms.map(r=>r.name)],q.r||'不指定')}</select></label>${field('学生编号（逗号分隔）','kids',q.students)}</div>${field('本任务禁排','ban',q.ban)}<label>课时分类<select id="period">${options(['不限','早自习','正课','晚自习'],q.period||'不限')}</select></label><p>${hint}</p>`,()=>{
 const a={...q,c:val('cl'),s:val('sub'),t:val('teacher'),n:num('qty'),b:num('block'),size:num('size'),students:val('kids'),r:$('room').selectedIndex?val('room'):'',ban:ban(),period:val('period')==='不限'?'':val('period')};
 if(!E.split(a.c).length||!a.s||(!a.t&&!a.activity)||a.b>3||a.n%a.b)throw Error('请填全班级、科目和教师，并确保课时可整除连排节数');
 if(q.windows&&q.b!==a.b)throw Error('请在源表调整连排');
 const next=structuredClone(p);
 if(i<0)next.tasks.push(a);else next.tasks[i]=a;
 if(a.b!==q.b||done(q)>a.n){
 if(done(q)&&!confirm('将撤回本任务已排课时（含锁定），继续？'))return false;
 next.plan=next.plan.filter(x=>x.id!==q.id);
 }
 change(next);
 });
}
function removeTask(i){
 const q=p.tasks[i];if(!confirm('删除 '+q.c+' '+q.s+' 及已排的 '+done(q)+' 节课（含锁定）？'))return;
 change({...p,rules:(p.rules||[]).filter(r=>r.by!=='id'||r.target!==q.id),tasks:p.tasks.filter(a=>a!==q),plan:p.plan.filter(x=>x.id!==q.id)});
}
function batch(){
 show('批量追加任教计划',`<p>从 Excel 复制 4 列，不含表头，每行一项。依次为班级、科目、教师、周期课时。可选第 5、6 列为场地、人数。</p><textarea id="paste" rows="10" placeholder="高一1班&#9;语文&#9;陈老师&#9;5"></textarea>`,()=>{
 const tasks=p.tasks.slice();let count=0;
 val('paste').split('\n').forEach((line,i)=>{
 const [c,s,t,n,r='',size='45',...more]=line.split('\t').map(x=>x.trim());
 if(!E.split(c).length||!s||!t||!Number.isSafeInteger(+n)||+n<1||!Number.isSafeInteger(+size)||+size<1||more.length||r&&!db.rooms.some(a=>a.name===r))throw Error('第 '+(i+1)+' 行格式或场地有误');
 if(tasks.some(q=>q.c===c&&q.t===t&&q.s===s))throw Error('第 '+(i+1)+' 行重复');
 tasks.push({id:uid(),c,s,t,n:+n,r,size:+size,b:1,ban:'',students:''});count++;
 });
 if(!confirm('追加 '+count+' 项任务？'))return false;change({...p,tasks});
 },'检查并追加');
}
function room(i){
 const a=db.rooms[i]||{cap:50,limit:1,on:true};
 show('场地设置',`${field('场地名称','rn',a.name)}<div class="fields">${field('人数容量','cap',a.cap,'number')}${field('同时使用班数','limit',a.limit,'number')}</div>${field('适用科目（逗号分隔，留空不限）','subjects',a.subjects)}${field('场地禁排','ban',a.ban)}<p>${hint}</p>${check('on','场地可用',a.on)}`,()=>{
 const name=val('rn');
 if(!name||db.rooms.some(r=>r!==a&&r.name===name))throw Error('名称为空或重复');
 const b={name,cap:num('cap'),limit:num('limit'),subjects:val('subjects'),ban:ban(),on:$('on').checked};
 if(i<0)db.rooms.push(b);else{
 db.rooms[i]=b;
 for(const t of db.tables)for(const tab of [t,t.backup].filter(Boolean))for(const q of tab.tasks)if(q.r===a.name){q.r=name;if(t.use)t.enabled=false}
 }
 save();
 });
}
function mutex(){
 show('教师互斥',`<p>每行两名教师，以逗号分隔。两人不能同时上课。</p><textarea rows="7" id="pairs">${esc(p.mutex.map(a=>a.join(',')).join('\n'))}</textarea>`,()=>{
 const pairs=val('pairs').split('\n').filter(Boolean).map(E.split);
 if(pairs.some(a=>a.length!==2||a[0]===a[1]))throw Error('请每行填写两位不同教师');
 change({...p,mutex:pairs});
 });
}
function accept(plan){
 const next={...p,plan},r=audit(next);
 if(r.errors.length)throw Error(r.errors.join('\n'));
 change(next);
}
function manual(i,d=0,k=0){
 const list=p.tasks.filter(q=>done(q)<q.n);
 if(!list.length)return toast('任务已全部排完');
 show('手工预排',`<label>待排任务<select id="what">${list.map(q=>`<option ${p.tasks[i]===q?'selected':''}>${esc(q.c+' '+q.s+' '+q.t)} · 剩 ${q.n-done(q)} 节</option>`).join('')}</select></label><label>开始时段<select id="when">${p.days.map((r,j)=>r.map((s,l)=>`<option value="${j},${l}" ${d===j&&k===l?'selected':''}>第 ${j+1} 天 ${s}</option>`).join('')).join('')}</select></label>${check('fixed','锁定该安排',true)}`,()=>{
 const [d,k]=val('when').split(',').map(Number);
 accept([...p.plan,{id:list[$('what').selectedIndex].id,d,k,lock:$('fixed').checked}]);
 });
}
function cell(i,d,k){
 if(picked<0){if(i<0)return manual(-1,d,k);picked=i;render();return}
 if(i===picked)return go(1);
 const plan=structuredClone(p.plan),a=plan[picked],b=plan[i];
 if(a.lock||b?.lock)return toast('请先解锁');
 const prev={d:a.d,k:a.k};Object.assign(a,b?{d:b.d,k:b.k}:{d,k});if(b)Object.assign(b,prev);
 try{accept(plan)}catch(e){report(e.message,'无法调课')}
}
function toggle(){const plan=structuredClone(p.plan);plan[picked].lock=!plan[picked].lock;change({...p,plan})}
function withdraw(){if(p.plan[picked].lock)return toast('请先解锁');change({...p,plan:p.plan.filter((_,i)=>i!==picked)})}
function clearFree(){if(confirm('撤回 '+p.plan.filter(x=>!x.lock).length+' 项安排？锁定项保留。'))change({...p,plan:p.plan.filter(x=>x.lock)})}
function undo(){if(!p.backup)return toast('暂无上一步备份');change({...p.backup},'已还原')}
function csv(){
 const rows=[['课表','循环日','时段','班级','科目','教师','场地','状态']];
 for(const x of p.plan.slice().sort((a,b)=>a.d-b.d||a.k-b.k)){
 const q=p.tasks.find(q=>q.id===x.id);
 for(const t of p.days[x.d].slice(x.k,x.k+q.b))rows.push([p.name,x.d+1,t,q.c,q.s,q.t,q.r,p.use?'考虑场地':'场地未校验']);
 }
 download(p.name+'.csv','\ufeff'+rows.map(a=>a.map(x=>'"'+String(x).replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"').join(',')).join('\r\n'));
}
function run(mode){
 const ps=mode==='solo'?[p]:db.tables.filter(a=>selected.has(a.id));
 if(mode!=='solo'&&ps.length<2)return toast('请先勾选至少两张课表');
 const merge=mode==='merge';
 show(merge?'合并课表':mode==='joint'?'联合排课':'独立排课',`<p>${esc(ps.map(a=>a.name).join('、'))}</p>${merge?field('总表名称','merged','合并总课表'):field('计算时间上限（秒）','secs',20,'number')}${check('consider','考虑指定场地及容量',ps.some(a=>a.use))}<p>${merge?'保留源表和已有时间，校验通过后生成新表。':'仅保留锁定安排。复核通过后可选择采用，原表保留上一步备份。'}${ps.length>1?'各表须以相同日期为循环第 1 天。':'仅校验当前表。'}</p>${ps.length>1?check('aligned','已确认各表循环起点一致',false):''}`,()=>{
 if(ps.length>1&&!$('aligned').checked)throw Error('请核对循环起点');
 const use=$('consider').checked;
 if(merge){
 if(!val('merged'))throw Error('请填写总表名称');
 const out=E.merge(ps,db.rooms,use,val('merged'),uid());
 db.tables.push(out);selected.clear();db.current=out.id;page=1;who='';save('已生成总表');return;
 }
 const secs=num('secs');
 const worker=new Worker(URL.createObjectURL(new Blob([engine.toString(),`
 onmessage=e=>{try{
 const {ps,rooms,use,secs}=e.data;
 const result=engine().solve(ps,rooms,use,secs*1000,data=>postMessage({data}));
 postMessage({result})
 }catch(err){postMessage({result:{errors:[err.message]}})}}`],{type:'text/javascript'})));
 show('正在排课','<progress></progress><p id="status">正在检查课时、锁定安排和资源占用…</p>');
 const stop=()=>worker.terminate();
 modal.addEventListener('close',stop,{once:true});
 worker.onerror=()=>{stop();report('计算线程出错，请检查浏览器支持或缩小排课范围','计算中断')};
 worker.onmessage=({data:{data,result}})=>{
 if(data){$('status').textContent='已搜索 '+data.nodes+' 个节点 · 最深安排 '+data.deep+' 个课组'+(Number.isFinite(data.score)?' · 已有合格方案，继续优化':'');return}
 stop();
 if(!result.best)return report(result.errors.join('\n'),'未生成合格方案');
 const best=result.best.map(t=>({...t,use,enabled:false}));
 const r=E.audit(best,db.rooms,use);
 if(!r.ok)return report([...r.errors,...r.missing].join('\n'));
 show('排课复核通过',`<p>${ps.length} 张课表 · ${use?'已考虑场地':'场地未校验'} · 耗时 ${(result.elapsed/1000).toFixed(2)} 秒</p><div class="card">课时全部完成　硬性冲突 0 项</div><p>将替换所选课表的未锁定安排，需重新启用课表。</p>`,()=>{
 best.forEach((t,i)=>{t.backup={...ps[i],backup:undefined};db.tables[db.tables.indexOf(ps[i])]=t});
 db.current=best[0].id;page=1;who='';save('合格方案已保存');
 },'采用方案');
 };
 worker.postMessage({ps,rooms:db.rooms,use,secs});
 return false;
 },merge?'校验并合并':'开始排课');
}
