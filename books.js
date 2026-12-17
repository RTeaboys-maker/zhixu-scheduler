
'use strict';
function bookTools(E,X,Excel){
 const distinct=a=>[...new Set(a.filter(Boolean))],str=x=>String(x??'').trim();
 const preset=['07:10-07:40','08:00-08:45','08:55-09:40','10:00-10:45','10:55-11:40','14:00-14:45','14:55-15:40','16:00-16:45','16:55-17:40','18:20-19:05','19:15-20:00','20:10-20:55','21:05-21:50'];
 const subs='语文 数学 外语 物理 历史 化学 生物 政治 地理 体育 信息技术 班会 心理健康 观影 收心会'.split(' ');
 const times=['早自习','正课','晚自习'];
 function rows(data,total){
  const w=X.read(data,{type:'array',cellFormula:false,sheetRows:5001});
  const sheet=w.Sheets[w.SheetNames[0]],range=X.utils.decode_range(sheet['!fullref']||sheet['!ref']||'A1');
  if(range.e.r>=5000)throw Error('表格超过 5000 行，请拆分导入');
  // Some WPS files have a large formatted but empty range to the right.
  const cols=Object.keys(sheet).filter(c=>/^[A-Z]+[12]$/.test(c)&&str(sheet[c].v)).map(c=>X.utils.decode_cell(c).c);
  const last=Math.max(...cols);
  if(last<3||last>1000)throw Error('请检查第一张工作表的表头');
  range.s={r:0,c:0};range.e.c=last;
  return X.utils.sheet_to_json(sheet,{header:1,range,defval:'',raw:false,blankrows:true}).map(r=>r.map(str));
 }
 function teaching(data,filter='全部'){
  const [sub,head,...body]=rows(data),tasks=[],issues=[],groups=[],classes=[],teachers={},grades=new Set(),marks=new Set();
  if(!['级段','年级'].includes(head?.[0])||head[1]!=='班级')throw Error('第 2 行须以级段、班级、班主任开头');
  for(let j=3;j<head.length;j+=4){
   if(!sub[j]&&!head[j])continue;
   if(!/教师/.test(head[j])||!['早读','早自习'].includes(head[j+1])||head[j+2]!=='正课'||head[j+3]!=='晚自习')throw Error('第 '+(j+1)+' 列起应为教师姓名、早自习、正课、晚自习');
   groups.push(j);
  }
  if(!groups.length)throw Error('请检查学科分组');
  body.forEach((r,i)=>{
   if(!r.some(Boolean))return;
   const [grade,c,chief]=r,err=s=>issues.push('第 '+(i+3)+' 行 · '+s);
   if(!grade||!c)return err('级段或班级未填');
   if(classes.includes(c))return err('班级重复 '+c);
   classes.push(c);grades.add(grade);if(chief)teachers[c]=chief;
   for(const j of groups){
    const s=sub[j],t=r[j];
    if(t&&!r.slice(j+1,j+4).some(a=>a&&a!=='0'))err((s||'未命名学科')+' 有教师但未填写课时');
    times.forEach((period,h)=>{
     const value=r[j+1+h];
     if(!value||value==='0'||filter!=='全部'&&filter!==period)return;
     if(!s)return err('课时所在的学科名称为空');
     if(!/^\d+$/.test(value)||+value<1||!Number.isSafeInteger(+value))return err(s+period+' 课时须为正整数');
     if(!t&&!['观影','收心会','自习','班会'].includes(s))return err(s+' 缺教师姓名');
     const mark=JSON.stringify([c,s,t,period]);
     if(marks.has(mark))return err(s+period+' 重复');
     marks.add(mark);
     tasks.push({id:'i'+tasks.length,c,s,t,period,n:+value,b:1,activity:!t,size:0,r:'',ban:'',students:''});
    });
   }
  });
  if(grades.size>1)issues.push('请按级段分别导入');
  if(issues.length)throw Error(issues.join('\n'));
  return {tasks,teachers,classes,grade:[...grades][0],subjects:groups.map(j=>sub[j]).filter(Boolean)};
 }
 const short=c=>String(c).replace(/班$/,'').trim(),tag=c=>short(c).match(/\d+$/)?.[0].replace(/^0+(?=\d)/,'')||short(c);
 function master(data){
  const [header,...r]=rows(data,true);
  if(header.slice(0,3).join()!=='周次,时间,节次')throw Error('总表前 3 列应为周次、时间、节次');
  const names=header.slice(3).map(v=>v.split(/\s+/)),classes=names.map(a=>a.at(-1));
  if(distinct(classes).length!==classes.length)throw Error('总表班级为空或重复，请分年级导入');
  const grade=names[0][0],tasks=[],plan=[],days=[],labels=[],segments={},seen=new Map();
  let d=-1,part='',idx=0;
  for(const line of r){
   if(!line.some(Boolean))continue;
   if(line[0]){d++;days.push([]);labels.push(line[0]);part='';idx=0}
   if(d<0)throw Error('缺少循环日名称');
   if(line[1]){const v=line[1].replace(/\s/g,'');if(part!==v)idx=0;part=v}
   const group={'早读':0,'早自习':0,'上午':1,'下午':5,'晚上':9,'晚自习':9}[part];
   if(group==null||idx>=(group?4:1))throw Error('该总表时段超出标准早读及上、下、晚各四节的布局');
   const time=preset[group+idx++],k=days[d].length;
   if(k&&days[d][k-1]>=time)throw Error('时段顺序有误');
   days[d].push(time);segments[time]=['早读','上午','下午','晚上'][Math.ceil(group/4)];
   for(const [j,c] of classes.entries()){
    const v=line[3+j];if(!v)continue;
    const [text,t='',...other]=v.split(/[\n\r]+/).map(str),suffix=tag(c);
    const s=text.endsWith(suffix)&&text!==suffix?text.slice(0,-suffix.length):text;
    if(!s||other.length)throw Error('第 '+(d+1)+' 天 '+c+' 班单元格格式不支持');
    const key=JSON.stringify([c,s,t]);
    if(!seen.has(key)){
     const a={id:'m'+tasks.length,c,s,t,activity:!t,n:0,b:1,size:0,r:'',students:'',ban:''};
     tasks.push(a);seen.set(key,a);
    }
    const q=seen.get(key);q.n++;plan.push({id:q.id,d,k,lock:false});
   }
  }
  if(!days.length||!plan.length)throw Error('未找到排课数据');
  return {grade,days,labels,classes,segments,tasks,plan,type:'行政班',mutex:[],use:false};
 }
 function supplement(p,data){
  const w=X.read(data,{type:'array',cellFormula:false}),a=index(p),diff=[],adds=[];
  for(const c of a.classes){
   const sh=w.Sheets[c.replace(/班$/,'')+'班'];
   if(!sh)throw Error('缺少班级工作表 '+c);
   const at=(r,j)=>str(sh[X.utils.encode_cell({r,c:j})]?.v);
   if(at(1,1)||!at(1,0).includes('节次'))throw Error('班级表头不匹配');
   a.slots.forEach((day,d)=>{
    if(at(1,d+2)!==String(d+1))throw Error('班级表周期不一致');
    for(const {label,k} of day){
     const r=a.axis.findIndex(x=>x.label===label)+2;
     if(at(r,1)!==label.replace('上午','上').replace('下午','下').replace('晚上','晚'))throw Error('班级表节次不匹配');
     const v=at(r,d+2).replaceAll('\r',''),old=a.cells[d][k].find(x=>x.cs.includes(c))?.q;
     if(old){
      if(v!==[old.s,old.t].filter(Boolean).join('\n'))diff.push(c+'班 第'+(d+1)+'天 '+label);
     }else if(v){
      const [s,t='',...more]=v.split('\n').map(str);
      if(more.length||!s)throw Error('补充课程格式有误');
      adds.push({c,s,t,d,k});
     }
    }
   });
  }
  if(diff.length)throw Error('两表已有安排不一致，请先核对：'+diff.slice(0,8).join('、'));
  for(const {c,s,t,d,k} of adds){
   let q=p.tasks.find(x=>x.c===c&&x.s===s&&x.t===t);
   if(!q){q={id:'m'+p.tasks.length,c,s,t,n:0,b:1,activity:!t,size:0};p.tasks.push(q)}
   q.n++;p.plan.push({id:q.id,d,k,lock:false});
  }
  return adds;
 }
 function index(p){
  const tasks=new Map(p.tasks.map(q=>[q.id,q])),classes=distinct([...(p.classes||[]),...p.tasks.flatMap(q=>E.split(q.c))]),staff=distinct(p.tasks.map(q=>q.t));
  const order=distinct([...(p.subjects||[]),...subs,...p.tasks.map(q=>q.s)]);
  const first=new Map();
  for(const q of p.tasks)if(q.t)first.set(q.t,Math.min(first.get(q.t)??Infinity,order.indexOf(q.s)));
  staff.sort((a,b)=>first.get(a)-first.get(b));
  const cells=p.days.map(a=>a.map(()=>[])),entries=[];
  p.plan.forEach((x,i)=>{
   const q=tasks.get(x.id);
   for(let h=0;h<q.b;h++){
    const a={q,i,d:x.d,k:x.k+h,cs:E.split(q.c),lock:x.lock};
    cells[x.d]?.[x.k+h]?.push(a);entries.push(a);
   }
  });
  const slots=p.days.map((day,d)=>{
   const n={};let order=0;
   return day.map((time,k)=>{
    const part=E.period(p,d,k),i=n[part]=(n[part]||0)+1;
    const label=part==='早读'?'早读'+(i===1?'':i):part+i;
    return {d,k,time,part,i,label,order:part==='早读'?'':++order};
   });
  });
  const axis=Array.from(new Map(slots.flat().map(x=>[x.label,x])).values()).sort((a,b)=>a.time.localeCompare(b.time));
  const stats=staff.map(t=>{
   const daily=p.days.map(()=>0),dist=Object.fromEntries(axis.map(a=>[a.label,0]));
   for(const x of entries)if(x.q.t===t){daily[x.d]++;dist[slots[x.d][x.k].label]++}
   return {t,daily,dist,total:daily.reduce((a,b)=>a+b,0),target:p.tasks.filter(q=>q.t===t).reduce((n,q)=>n+q.n,0)};
  });
  return {tasks,classes,staff,cells,entries,slots,axis,stats};
 }
 function dayName(p,d){return p.labels?.[d]||(p.days.length===12?(d<7?'大周':'小周')+'一二三四五六日'[d%7]:'第'+(d+1)+'天')}
 function spreadsheet(p,mode,withTeacher=true){
  const w=new Excel.Workbook(),{staff,classes,cells,slots,axis,stats}=index(p);
  const border={style:'thin',color:{argb:'FF87919F'}};
  function make(name,widths,frozen=2,left=2){
   const raw=name.replace(/[\\/*?:[\]']/g,'_').slice(0,31)||'课表';
   let safe=raw;
   for(let i=2;w.worksheets.some(s=>s.name.toLowerCase()===safe.toLowerCase());i++)safe=raw.slice(0,25)+'_'+i;
   const sheet=w.addWorksheet(safe,{views:[{state:'frozen',xSplit:left,ySplit:frozen,showGridLines:false}],pageSetup:{orientation:'landscape',paperSize:9,fitToPage:true,fitToWidth:1,fitToHeight:0}});
   sheet.columns=widths.map(width=>({width}));
   return sheet;
  }
  function line(s,values,height=24,style=0){
   const r=s.addRow(values);r.height=height;
   for(let c=1;c<=values.length;c++){
    const cell=r.getCell(c);
    cell.alignment={vertical:'middle',horizontal:'center',wrapText:true};
    cell.font={name:'微软雅黑',size:style===2?15:10,bold:!!style};
    cell.border={left:border,right:border,top:border,bottom:border};
    if(style)cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:style===2?'FFE1EDF8':'FFF0F5FB'}};
   }
   return r.number;
  }
  function group(s,col,start,parts){
   for(let j=0;j<parts.length;){
    let end=j;
    while(end+1<parts.length&&parts[end+1]===parts[j])end++;
    if(end>j)s.mergeCells(start+j,col,start+end,col);
    j=end+1;
   }
  }
  if(mode==='template'){
   const subjects=distinct([...(p.subjects||[]),...p.tasks.map(q=>q.s),...subs]);
   const s=make('教学计划',[11,12,14,...subjects.flatMap(()=>[14,10,9,10])],2,3);
   line(s,['','','',...subjects.flatMap(a=>[a,'','',''])],24,1);
   subjects.forEach((_,i)=>s.mergeCells(1,4+i*4,1,7+i*4));
   line(s,['级段','班级','班主任',...subjects.flatMap(()=>['教师姓名',...times])],24,1);
   for(const c of classes.length?classes:['01'])line(s,[p.grade,c,p.teachers?.[c]||'',...subjects.flatMap(()=>['','','',''])]);
  }else if(mode==='stats'){
   const s=make('教师课时分布',[9,15,12,12,...axis.map(()=>12)],1);
   line(s,['编号','姓名','计划','总课时',...axis.map(x=>x.label)],28,1);
   stats.forEach((a,i)=>line(s,[i+1,a.t,a.target,a.total,...axis.map(x=>a.dist[x.label])]));
  }else if(mode==='master'){
   const s=make('Sheet1',[13,8,7,...classes.map(c=>Math.max(13,c.length*2+3))],1,3);
   s.pageSetup.printTitlesRow='1:1';
   line(s,['周次','时间','节次',...classes.map(c=>p.grade+'\n'+c)],32,1);
   slots.forEach((day,d)=>{
    const start=s.rowCount+1;
    for(const {part,k,order} of day){
     line(s,[dayName(p,d),part==='早读'?part:part.split('').join('\n'),order,...classes.map(c=>cells[d][k].filter(x=>x.cs.includes(c)).map(({q})=>q.s+tag(c)+(withTeacher&&q.t?'\n'+q.t:'')).join('\n'))],32);
    }
    if(day.length>1)s.mergeCells(start,1,s.rowCount,1);
    group(s,2,start,day.map(x=>x.part));
   });
  }else{
   const byClass=mode==='classes',widths=[7,11,...slots.map(()=>byClass?15:14)];
   const all=make(byClass?'班级总课表':'教师总课表',widths,0,0);
   const groups=axis.map(x=>x.part==='早读'?'上午':x.part);
   function block(s,v){
    const start=line(s,[(byClass?v.replace(/班$/,'')+'班':v+'教师')+'课表',...widths.slice(1).map(()=> '')],28,2);
    s.mergeCells(start,1,start,widths.length);
    line(s,['时段 / 节次','',...slots.map((_,i)=>i+1)],24,1);
    s.mergeCells(start+1,1,start+1,2);
    axis.forEach((a,i)=>{
     const data=slots.map((day,d)=>{
      const pos=day.find(x=>x.label===a.label);
      if(!pos)return '';
      return cells[d][pos.k].filter(x=>byClass?x.cs.includes(v):x.q.t===v).map(({q})=>q.s+(byClass?(withTeacher&&q.t?'\n'+q.t:''):'#'+q.c)).join('\n');
     });
     line(s,[groups[i].split('').join('\n'),a.label.replace('上午','上').replace('下午','下').replace('晚上','晚'),...data],byClass?32:24);
    });
    group(s,1,start+2,groups);
   }
   (byClass?classes:staff).forEach((v,i)=>{
    if(i)all.addRow([]);block(all,v);all.lastRow.addPageBreak();
    const individual=make(byClass?v.replace(/班$/,'')+'班':v,widths);
    individual.pageSetup.fitToHeight=1;block(individual,v);
   });
  }
  return w;
 }
 return {index,dayName,preset,teaching,master,supplement,spreadsheet};
}
if(typeof module!=='undefined')module.exports=bookTools;

