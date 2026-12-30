'use strict';
function engine(){
 const split=x=>String(x||'').split(/[,，、+]/).map(s=>s.trim()).filter(Boolean);
 function period(p,d,k){
  const time=p.days[d]?.[k];
  if(!time)return '';
  // Older platform imports counted the morning study period as 上午1.
  if(k===0&&p.autoRules&&p.segments?.[time]==='上午'&&!p.customSegments&&p.days[d].length===13)return '早读';
  if(!p.segments?.[time]&&k===0&&time<'12:00'&&p.days[d].filter(t=>t<'12:00').length===5)return '早读';
  return p.segments?.[time]|| (time<'08:00'?'早读':time<'12:00'?'上午':time<'18:00'?'下午':'晚上');
 }
 const periods=['早自习','正课','晚自习'];
 const {periodLimits,combineLimits,limitBand,limitTracker,limitReport}=
  (typeof periodLimitRules==='function'?periodLimitRules:require('./period-limits'))({slotInfo,period,periods,allocation});
 const coreNames=new Set('语文 数学 外语 物理 化学 生物 政治 历史 地理'.split(' '));
 function coreSubject(s){
  const name=s.trim();
  if(/^(英语|日语|俄语|德语|法语|西班牙语|外语)([（(].+[）)])?$/.test(name))return '外语';
  if(name==='思想政治')return '政治';
  if(name==='生物学')return '生物';
  return coreNames.has(name)?name:'';
 }
 function dailyCoverage(p){
  const rows=new Map(),tasks=new Map(p.tasks.map(q=>[q.id,q])),counts=allocation(p);
  const bans=new Map(),common=new Set();
  for(const r of p.rules||[]){
   if(r.by==='c')bans.set(r.target,new Set(r.slots));
   if(r.by==='school'||r.by==='grade')for(const key of r.slots)common.add(key);
  }
  const days=p.days.map((day,d)=>day.map((t,k)=>category(p,d,k)==='正课'?d+'@'+t:null).filter(v=>v&&!common.has(v)));
  const key=(c,s)=>JSON.stringify([c,s]);
  for(const q of p.tasks){
   const s=coreSubject(q.s),n=counts.get(q.id)[1];
   if(!s||!n)continue;
   for(const c of split(q.c)){
    const id=key(c,s);
    if(!rows.has(id))rows.set(id,{c,s,n:0,covered:new Set()});
    rows.get(id).n+=n;
   }
  }
  for(const x of p.plan){
   const q=tasks.get(x.id),s=coreSubject(q.s);
   if(!s)continue;
   for(let h=0;h<q.b;h++)if(category(p,x.d,x.k+h)==='正课'){
    for(const c of split(q.c))rows.get(key(c,s))?.covered.add(x.d);
   }
  }
  return [...rows.values()].map(({c,s,n,covered})=>{
   const active=days.map((_,d)=>d).filter(d=>days[d].some(k=>!bans.get(c)?.has(k)));
   const missing=active.filter(d=>!covered.has(d));
   return {c,s,n,days:active.length,covered:active.length-missing.length,missing};
  }).filter(row=>row.days);
 }
 function slotInfo(p){
  const labels=new Map();
  return p.days.map((day,d)=>{
   const number={};let order=0;
   return day.map((time,k)=>{
    const part=period(p,d,k),i=number[part]=(number[part]||0)+1;
    const key=part+i,base=part==='早读'?'早自习'+(i===1?'':i):key;
    const custom=p.slotNames?.[key],label=custom||base;
    if(labels.has(label)&&labels.get(label)!==key)throw Error('节次名称重复，请为每一节设置不同的名称');
    labels.set(label,key);
    return {d,k,time,part,i,key,base,custom,label,order:part==='早读'?'':++order};
   });
  });
 }
 function category(p,d,k){
  const part=period(p,d,k);
  return part==='早读'?periods[0]:part==='晚上'?periods[2]:periods[1];
 }
 // Count actual lessons for the combined target, but dates for the two
 // day limits. Joint tables can have different start times on the same day.
 const middayLimits=Object.freeze({both:4,total:15});
 function middayCounter(marks){
  const staff=new Map(),limit=middayLimits;
  let excess=0;
  const over=r=>Math.max(0,r.both-limit.both)+Math.max(0,r.total-limit.total);
  function mark(q,d,k){
   const day=marks[q.i][d];
   let bits=0;
   for(let h=0;h<q.b;h++)bits|=day?.[k+h];
   return bits;
  }
  function add(q,d,k,step){
   if(!q.t)return;
   const bits=mark(q,d,k);
   if(!bits)return;
   if(!staff.has(q.t))staff.set(q.t,{am:new Int32Array(12),pm:new Int32Array(12),morning:0,afternoon:0,both:0,total:0});
   const row=staff.get(q.t),{am,pm}=row;
   excess-=over(row);
   if(am[d]&&pm[d])row.both--;
   if(bits&1){am[d]+=step;row.morning+=step;row.total+=step}
   if(bits&2){
    if(pm[d])row.afternoon--;
    pm[d]+=step;row.total+=step;
    if(pm[d])row.afternoon++;
   }
   if(am[d]&&pm[d])row.both++;
   excess+=over(row);
  }
  // Build some slack before the limits. The larger cost is charged only
  // for the actual increase in excess, including blocks spanning lunch.
  function penalty(q,d,k){
   if(!q.t)return 0;
   const bits=mark(q,d,k);
   if(!bits)return 0;
   const row=staff.get(q.t),n=bits===3?2:1;
   const am=row?.am[d],pm=row?.pm[d],total=row?.total||0;
   const both=!(am&&pm)&&(am||(bits&1))&&(pm||(bits&2));
   let cost=total+n+((bits&2)&&!pm?2*(row?.afternoon||0):0);
   if(both)cost+=(row?.both||0)>=limit.both?1200:25;
   return cost+1000*Math.max(0,n-Math.max(0,limit.total-total));
  }
  function priority({q,d,k}){
   const r=staff.get(q.t);
   return r&&(r.total>limit.total||r.both>limit.both&&r.am[d]&&r.pm[d])&&mark(q,d,k);
  }
  return {staff,add,penalty,priority,get excess(){return excess}};
 }
 // Each bit represents a teaching half-day, shared by date and part across
 // timetables even when their bell times differ. Keep counts for undo/swap.
 function restTracker(tables){
  if(!tables.length||tables.some(p=>p.days.length!==12))return null;
  const staff=new Map(),marks=[];
  const bits=tables.map(p=>{
   const common=new Set(),classes=classNames(p),bans=new Map();
   for(const r of p.rules||[]){
    if(r.by==='school'||r.by==='grade')for(const key of r.slots)common.add(key);
    if(r.by==='c')bans.set(r.target,new Set(r.slots));
   }
   let calendar=0;
   const noon=[];
   marks.push(noon);
   const grid=p.days.map((day,d)=>day.map((time,k)=>{
    const part=period(p,d,k),key=d+'@'+time;
    const slots=noon[d]??={am:0,pm:0};
    if(part==='上午'&&++slots.am===4)slots[k]=1;
    if(part==='下午'&&++slots.pm===1)slots[k]=2;
    if(part!=='上午'&&part!=='下午')return 0;
    const bit=1<<(2*d+Number(part==='下午'));
    if(!common.has(key)&&(!bans.size||classes.some(c=>!bans.get(c)?.has(key))))calendar|=bit;
    return bit;
   }));
   for(const q of p.tasks)if(q.t){
    if(!staff.has(q.t))staff.set(q.t,{teacher:q.t,calendar:0,busy:0,counts:new Int32Array(24)});
    if((!q.period||q.period==='正课')&&(!q.hours||q.hours[1]))staff.get(q.t).calendar|=calendar;
   }
   return grid;
  });
  const makeMidday=()=>middayCounter(marks),midday=makeMidday();
  function mask({q,d,k}){
   const day=bits[q.i]?.[d];
   let result=0;
   if(day)for(let h=0;h<q.b;h++)result|=day[k+h];
   return result;
  }
  function count(x,step){
   if(!x?.q.t)return;
   midday.add(x.q,x.d,x.k,step);
   const row=staff.get(x.q.t);
   for(let m=mask(x);m;m&=m-1){
    const bit=m&-m,index=31-Math.clz32(bit);
    row.counts[index]+=step;
    if(row.counts[index])row.busy|=bit;
    else row.busy&=~bit;
   }
  }
  const fails=row=>!!row.busy&&!(row.calendar&~row.busy);
  const message=t=>'教师 '+t+' 在 12 天内没有可调休的半天，请至少留出一个上午或下午不排正课';
  function errors(){
   return [...staff.values()].filter(fails).map(row=>message(row.teacher));
  }
  // Evaluate the whole exchange, including multiple moves by one teacher.
  // Existing problems in a legacy draft may be corrected incrementally.
  function assess(out,incoming){
   const affected=new Map(),before=midday.excess;
   for(const x of incoming)if(x?.q.t){
    const row=staff.get(x.q.t);
    affected.set(row,fails(row));
   }
   for(const x of out)count(x,-1);
   for(const x of incoming)count(x,1);
   let reason='';
   for(const [row,missing] of affected)if(!missing&&fails(row))reason=message(row.teacher);
   const gain=before-midday.excess;
   for(const x of incoming)count(x,-1);
   for(const x of out)count(x,1);
   return {reason,gain};
  }
  const conflict=(out,incoming)=>assess(out,incoming).reason;
  return {staff,mask,count,conflict,assess,errors,midday,makeMidday};
 }
 function regularTracker(tables){
  const rest=restTracker(tables);
  if(!rest)return null;
  tables.forEach((p,i)=>{
   const dict=new Map(p.tasks.map(q=>[q.id,{i,t:q.t,b:q.b}]));
   for(const x of p.plan){
    const q=dict.get(x.id);
    if(q)rest.count({q,d:x.d,k:x.k},1);
   }
  });
  return rest;
 }
 function teacherMidday(tables){
  const rest=regularTracker(tables),rows=[];
  if(!rest)return rows;
  for(const {teacher,busy} of rest.staff.values())if(busy){
   const row=rest.midday.staff.get(teacher);
   const morningDays=[],afternoonDays=[],bothDays=[];
   for(let d=0;d<12;d++){
    if(row?.am[d])morningDays.push(d+1);
    if(row?.pm[d])afternoonDays.push(d+1);
    if(row?.am[d]&&row.pm[d])bothDays.push(d+1);
   }
   rows.push({teacher,morning:row?.morning||0,afternoon:afternoonDays.length,both:bothDays.length,
    total:row?.total||0,morningDays,afternoonDays,bothDays});
  }
  return rows;
 }
 function teacherRest(tables){
  const rest=regularTracker(tables),rows=[];
  if(!rest)return rows;
  for(const {teacher,calendar,busy} of rest.staff.values())if(busy){
   const free=[];
   for(let i=0;i<24;i++)if(calendar&~busy&(1<<i))free.push('第 '+(1+(i>>1))+' 天'+(i%2?'下午':'上午'));
   rows.push({teacher,free});
  }
  return rows;
 }
 function allocation(p){
  const result=new Map(p.tasks.map(q=>[q.id,[0,0,0]]));
  const tasks=new Map(p.tasks.map(q=>[q.id,q]));
  const available=new Set(p.days.flatMap((day,d)=>day.map((_,k)=>category(p,d,k))));
  const fallback=available.size===1?[...available][0]:'正课';
  for(const x of p.plan){
   const q=tasks.get(x.id);
   if(!q||!p.days[x.d]?.[x.k])continue;
   if(!q.period&&!q.hours)for(let h=0;h<q.b;h++)result.get(q.id)[periods.indexOf(category(p,x.d,x.k+h))]++;
  }
  for(const q of p.tasks){
   if(q.hours){result.set(q.id,q.hours.slice());continue}
   const counts=result.get(q.id);
   counts[periods.indexOf(q.period||fallback)]+=Math.max(0,q.n-counts.reduce((a,b)=>a+b,0));
  }
  return result;
 }
 // Pair within a class by assigned teacher. Unstaffed activities never
 // match unrelated activities simply because both teacher fields are blank.
 const nightOwner=q=>q.t?'t:'+q.t:'s:'+q.s;
 function nightSubject(q){
  const s=(q.s||'').trim();
  return s==='晚自习'||s==='自习'||q.activity?'':coreSubject(s)||s;
 }
 // Dates are calendar positions in the cycle. An evening off is a gap.
 function nightNeighbors(d,n){
  if(n<2)return [];
  if(n===2)return [1-d];
  return [(d+n-1)%n,(d+1)%n];
 }
 // Count attendance once per teacher and date. A combined class uses
 // one period, and only disjoint groups can form a two-class evening.
 function teacherEvenings(tables){
  const staff=new Map();
  for(const p of tables){
   const tasks=new Map(p.tasks.map(q=>[q.id,q]));
   const slots=p.days.map((day,d)=>{
    let n=0;
    return day.map((_,k)=>period(p,d,k)==='晚上'?++n:0);
   });
   for(const x of p.plan){
    const q=tasks.get(x.id);
    if(!q?.t)continue;
    for(let k=x.k;k<x.k+q.b;k++){
     const slot=slots[x.d][k];
     if(!slot)continue;
     if(!staff.has(q.t))staff.set(q.t,{t:q.t,days:new Map(),classes:new Map(),total:0,full:0,over:0});
     const teacher=staff.get(q.t);
     teacher.total++;
     if(!teacher.days.has(x.d))teacher.days.set(x.d,[]);
     teacher.days.get(x.d).push({slot,c:q.c});
     teacher.classes.set(q.c,(teacher.classes.get(q.c)||0)+1);
    }
   }
  }
  for(const teacher of staff.values()){
   for(const row of teacher.days.values()){
    teacher.over+=Math.max(0,row.length-4);
    if(row.length!==4)continue;
    row.sort((a,b)=>a.slot-b.slot);
    if(row.every((x,j)=>x.slot===j+1)&&row[0].c===row[1].c&&row[2].c===row[3].c&&
       !split(row[0].c).some(c=>split(row[2].c).includes(c)))teacher.full++;
   }
  }
  return [...staff.values()];
 }
 function eveningRepeats(p){
  const n=p.days.length,byClass=new Map(),tasks=new Map(p.tasks.map(q=>[q.id,q]));
  if(n<2)return [];
  for(const x of p.plan){
   const q=tasks.get(x.id);
   if(!q||!p.days[x.d].slice(x.k,x.k+q.b).some((_,h)=>period(p,x.d,x.k+h)==='晚上'))continue;
   const s=nightSubject(q);
   if(!s)continue;
   for(const c of split(q.c)){
    const id=JSON.stringify([c,s]);
    if(!byClass.has(id))byClass.set(id,{c,s,days:new Set()});
    byClass.get(id).days.add(x.d);
   }
  }
  const repeats=[];
  for(const {c,s,days} of byClass.values())for(const d of days){
   const next=(d+1)%n;
   if(days.has(next)&&(n>2||d===0))repeats.push({c,s,d,next});
  }
  return repeats;
 }
 function nightKeys(q){
  const keys=q.t?['教师 '+q.t]:[];
  // Generic study supervision has no named academic subject.
  if(!q.t||!['自习','晚自习'].includes(q.s))keys.push('科目 '+q.s);
  return keys;
 }
 function eveningIssues(p){
  const dict=new Map(p.tasks.map(q=>[q.id,q])),groups=new Map();
  for(const x of p.plan){
   const q=dict.get(x.id);
   if(!q)continue;
   const n=p.days[x.d].slice(x.k,x.k+q.b).filter((_,h)=>period(p,x.d,x.k+h)==='晚上').length;
   if(!n)continue;
   for(const c of split(q.c))for(const what of nightKeys(q)){
    const key=JSON.stringify([x.d,c,what]);
    if(!groups.has(key))groups.set(key,{d:x.d,c,what,n:0});
    groups.get(key).n+=n;
   }
  }
  return [...groups.values()].filter(v=>v.n>2);
 }
 function nightRuns(keys,row,visit){
  // Match disjoint neighbors within a continuous run, preferring 1–2,
  // 3–4, etc. A run on 2–3 still counts when the outer slots are blocked.
  let offset=0;
  for(let i=0;i<keys.length;){
   if(i&&keys[i]!==keys[i-1]+1)offset=i;
   const x=row[keys[i]];
   if(!x){i++;continue}
   const owner=nightOwner(x.q);
   let end=i+1;
   while(end<keys.length&&keys[end]===keys[end-1]+1&&row[keys[end]]&&nightOwner(row[keys[end]].q)===owner)end++;
   if(end-i>2){
    // A legacy run of four is an over-limit assignment, not two good pairs.
    while(i<end)visit(row[keys[i++]]);
    continue;
   }
   visit(x,end===i+2?row[keys[i+1]]:undefined,(i-offset)%2===0);
   i=end;
  }
 }
 function eveningReport(p){
  const counts=allocation(p),tasks=new Map(p.tasks.map(q=>[q.id,q])),classes=new Map();
  const keys=p.days.map((day,d)=>day.map((_,k)=>k).filter(k=>period(p,d,k)==='晚上'));
  function record(c,q){
   if(!classes.has(c))classes.set(c,{groups:new Map(),rows:new Map()});
   const {groups}=classes.get(c),id=nightOwner(q);
   if(!groups.has(id))groups.set(id,{c,t:q.t,subjects:new Set(),n:0,placed:0,pairs:0,aligned:0,same:0,singles:[]});
   const group=groups.get(id);
   group.subjects.add(q.s);
   return group;
  }
  for(const q of p.tasks){
   const n=counts.get(q.id)[2];
   if(n)for(const c of split(q.c))record(c,q).n+=n;
  }
  for(const x of p.plan){
   const q=tasks.get(x.id);
   for(let k=x.k;k<x.k+q.b;k++)if(period(p,x.d,k)==='晚上')for(const c of split(q.c)){
    const group=record(c,q),{rows}=classes.get(c);
    group.placed++;
    if(!rows.has(x.d))rows.set(x.d,[]);
    const row=rows.get(x.d),entry={d:x.d,k,lock:!!x.lock};
    if(row[k])group.singles.push(entry);
    else row[k]={q,group,entry};
   }
  }
  const result=[];
  for(const {groups,rows} of classes.values()){
   for(const [d,row] of rows)nightRuns(keys[d],row,(x,y,aligned)=>{
    const g=x.group;
    if(!y){g.singles.push(x.entry);return}
    g.pairs++;if(aligned)g.aligned++;
    if(x.q.s===y.q.s)g.same++;
   });
   for(const g of groups.values())result.push({...g,subjects:[...g.subjects],even:!!g.t&&g.n>0&&g.n%2===0});
  }
  return result;
 }
 // Use the imported master's reading calendar for its related draft.
 // An explicit calendar, including [] to opt out, always takes priority.
 function upgradeReading(db){
  for(const source of db.tables){
   if(!source.platform||source.id.endsWith('_pre')||source.days.length!==12||!source.classes?.length)continue;
   const drafts=db.tables.filter(p=>p.id===source.id+'_pre'&&p.platform?.sourceId===source.platform.sourceId&&p.days.length===12&&p.readingDays===undefined);
   if(source.readingDays!==undefined&&!drafts.length)continue;
   const dates=source.days.map((_,d)=>d).filter(d=>d!==6);
   const counts=readingReport(source,dates);
   const complete=counts.length&&counts.every(v=>v.target===dates.length&&!v.missing.length&&!v.extra.length);
   if(complete&&source.readingDays===undefined)source.readingDays=dates.slice();
   for(const p of drafts){
    // A revised master may have moved a reading. Only fall back to the
    // completed draft if the two band budgets still agree for every class.
    const rows=readingReport(p,dates);
    const fromMaster=p.tasks.some(q=>q.source==='总表补全'&&q.hours)&&counts.every(v=>v.target===dates.length)&&
     counts.some(v=>!v.missing.length&&!v.extra.length)&&rows.every(v=>v.target===dates.length);
    if((complete||fromMaster)&&(!p.enabled||rows.every(v=>!v.missing.length&&!v.extra.length)))p.readingDays=dates.slice();
   }
  }
  return db;
 }
 function readingReport(p,dates=p.readingDays){
  if(!dates?.length)return [];
  const counts=allocation(p),tasks=new Map(p.tasks.map(q=>[q.id,q]));
  const classes=new Map(classNames(p).map(c=>[c,{c,target:0,days:[],missing:[],extra:[]}]));
  for(const q of p.tasks)for(const c of split(q.c))classes.get(c).target+=counts.get(q.id)[0];
  for(const x of p.plan){
   const q=tasks.get(x.id);
   if(!q||!p.days[x.d]?.[x.k])continue;
   for(let h=0;h<q.b;h++)if(period(p,x.d,x.k+h)==='早读')for(const c of split(q.c))classes.get(c).days.push(x.d);
  }
  for(const row of classes.values()){
   row.missing=dates.filter(d=>!row.days.includes(d));
   row.extra=row.days.filter((d,i)=>!dates.includes(d)||row.days.indexOf(d)!==i);
  }
  return [...classes.values()];
 }
 function classNames(p){
  return [...new Set([...(p.classes||[]),...p.tasks.flatMap(q=>split(q.c))])];
 }
 function scoped(p,scope,all=false){
  if(!periods.includes(scope))throw Error('请选择有效的排课时段');
  const budget=allocation(p),tasks=new Map(p.tasks.map(q=>[q.id,q]));
  const total=new Map(p.tasks.map(q=>[q.id,0]));
  const keep=[],plan=[],cross=[];
  for(const x of p.plan){
   const q=tasks.get(x.id);
   total.set(x.id,total.get(x.id)+q.b);
   if(total.get(x.id)>q.n&&!(all&&(q.hours||q.period)))throw Error('请先处理超排课时 · '+q.c+' '+q.s);
   let inside=0;
   for(let h=0;h<q.b;h++)if(category(p,x.d,x.k+h)===scope)inside++;
   if(inside===q.b&&(!q.period||q.period===scope))plan.push(x);
   else{
    keep.push(x);
    if((q.period===scope||q.period&&inside)&&(!all||x.lock))throw Error('请先核对跨时段的指定课程 · '+q.c+' '+q.s);
    if(!q.period&&inside){
     budget.get(q.id)[periods.indexOf(scope)]-=inside;
     cross.push({...x,lock:true});
    }
   }
  }
  const kept=new Map();
  for(const x of keep)kept.set(x.id,(kept.get(x.id)||0)+1);
  const selected=[];
  for(const q of p.tasks){
   const counts=budget.get(q.id),n=counts[periods.indexOf(scope)];
   if(!all&&q.hours&&n+(kept.get(q.id)||0)>q.n)throw Error(q.c+' '+q.s+' 的其他时段已超出计划，请先调整超排时段或选择全部时段排课');
   if(n)selected.push({...q,hours:undefined,n,period:scope});
  }
  const selectedIds=new Set(selected.map(q=>q.id));
  if(plan.some(x=>x.lock&&!selectedIds.has(x.id)))throw Error('锁定课时超过'+scope+'计划，请先核对锁定或课时');
  const autoRules=p.autoRules&&{...p.autoRules,doubles:scope==='正课'?p.autoRules.doubles:[]};
  const reserved=new Map();
  for(const x of cross){
   const q=tasks.get(x.id);
   if(!reserved.has(x.id))reserved.set(x.id,{...q,id:'cross_'+x.id,n:0});
   const extra=reserved.get(x.id);
   while(tasks.has(extra.id))extra.id='_'+extra.id;
   extra.n+=q.b;x.id=extra.id;
  }
  const ids=new Set([...reserved.values()].map(q=>q.id));
  const table={...p,tasks:[...selected,...reserved.values()],plan:[...plan.filter(x=>selectedIds.has(x.id)),...cross],autoRules};
  table.periodLimits=periodLimits(p).filter(r=>limitBand(r.key)===scope);
  if(scope!=='早自习')delete table.readingDays;
  else if(p.readingDays?.length)table.classes=classNames(p);
  return {table,keep,ids};
 }
 function chiefs(p){
  const group=new Map();
  for(const [c,value] of Object.entries(p.teachers||{})){
   const name=value.trim();
   if(!name)continue;
   if(!group.has(name))group.set(name,[]);
   group.get(name).push(c);
  }
  return group;
 }
 function chiefSource(entry){
  const m=entry.match(/^班主任\(([^)]+)\)：(.+)$/);
  if(!m)throw Error('班主任组规则格式无效');
  const slots=m[2].split(',').flatMap(x=>{
   const part=x.match(/^(周[一二三四五六日]|\d+)第([\d、]+)节$/);
   if(!part)throw Error('班主任禁排时段无效');
   const day=part[1].startsWith('周')?'一二三四五六日'.indexOf(part[1][1])+1:Number(part[1]);
   return part[2].split('、').map(k=>day+'-'+k);
  });
  return {names:m[1].split(','),slots};
 }
 // Recover only bans explicitly documented as group bans and still shared
 // by every original member. Individual exceptions remain on their teachers.
 function upgradeChiefs(db){
  for(const table of db.tables)for(const p of [table,table.backup]){
   if(!p?.platform||p.platform.chiefGroup)continue;
   p.platform={...p.platform,chiefGroup:true};
   if(!p.rules?.length||p.rules.some(r=>r.by==='chief'))continue;
   const source=p.platform.summary.find(([title])=>title==='教师不排课')?.[1]||[];
   const rows=source.filter(s=>s.startsWith('班主任('));
   if(rows.length!==1)continue;
   let group;
   try{group=chiefSource(rows[0])}catch{continue}
   const members=new Set(group.names);
   const original=new Set(p.platform.teaching.slice(1).map(r=>r[2]).filter(Boolean));
   if(!original.size||members.size!==original.size||[...members].some(t=>!original.has(t)))continue;
   const personal=new Map(p.rules.filter(r=>r.by==='t').map(r=>[r.target,new Set(r.slots)]));
   const shared=new Set();
   for(const pos of group.slots){
    const [d,k]=pos.split('-').map(Number),time=p.days[d-1]?.[k-1];
    const key=(d-1)+'@'+time;
    if(time&&group.names.every(t=>personal.get(t)?.has(key)))shared.add(key);
   }
   if(!shared.size)continue;
   p.rules=p.rules.flatMap(r=>{
    if(r.by!=='t'||!members.has(r.target))return [r];
    const slots=r.slots.filter(s=>!shared.has(s));
    return slots.length?[{...r,slots}]:[];
   });
   p.rules.push({by:'chief',target:'班主任组',slots:[...shared]});
  }
  return db;
 }
 // Check the shared class budget before searching. Each individual subject
 // may have enough options even if the class as a whole has too few.
 function classBanIssues(p,only){
  const errors=[];
  const bans=new Map((p.rules||[]).filter(r=>r.by==='c'&&(!only||only===r.target)).map(r=>[r.target,r.slots]));
  if(!bans.size)return errors;
  const common=new Set(p.rules.filter(r=>r.by==='school'||r.by==='grade').flatMap(r=>r.slots));
  const demand=new Map();
  let inferred;
  for(const q of p.tasks)for(const c of split(q.c)){
   if(!bans.has(c))continue;
   if(!demand.has(c))demand.set(c,[0,0,0,0]);
   const needs=demand.get(c);
   needs[3]+=q.n;
   const hours=q.hours||(!q.period&&q.b===1&&p.readingDays?.length&&(inferred??=allocation(p)).get(q.id));
   if(hours)hours.forEach((n,j)=>needs[j]+=n);
   else if(q.period)needs[periods.indexOf(q.period)]+=q.n;
  }
  for(const [c,needs] of demand){
   const blocked=new Set(bans.get(c)),free=[0,0,0,0],missed=[];
   for(const [d,day] of p.days.entries()){
    const before=free[0],required=p.readingDays?.includes(d);
    for(const [k,time] of day.entries()){
     const key=d+'@'+time,band=periods.indexOf(category(p,d,k));
     if(blocked.has(key)||common.has(key)||band===0&&p.readingDays?.length&&!required)continue;
     free[band]++;free[3]++;
    }
    if(required&&free[0]===before)missed.push(d+1);
   }
   const label=p.name+' · '+(/^\d+$/.test(c)?c+'班':c)+' 设置班级禁排后';
   if(missed.length)errors.push(label+'，第 '+missed.join('、')+' 天没有可用早读时段，请核对禁排和早读日期');
   else{
    const j=needs.findIndex((n,i)=>n>free[i]);
    if(j>=0)errors.push(label+'，'+(periods[j]||'全部时段')+'需 '+needs[j]+' 节，仅剩 '+free[j]+' 个可用位置，请调整禁排或任教计划');
   }
  }
  return errors;
 }
 function matches(q,r,group){
  if(r.by==='chief')return !!group?.has(q.t.trim());
  if(r.by==='c')return (q.groups||split(q.c)).includes(r.target);
  return r.by==='school'||r.by==='grade'||q[r.by]===r.target;
 }
 function restricted(p,q,d,k,group){
  const time=p.days[d][k];
  if(p.readingDays?.length&&period(p,d,k)==='早读'&&!p.readingDays.includes(d))return '当日不排早读';
  if(q.period&&q.period!==category(p,d,k))return '不属于'+q.period+'时段';
  const rule=p.rules?.find(r=>matches(q,r,r.by==='chief'?(group||chiefs(p)):null)&&r.slots.includes(d+'@'+time));
  if(rule)return ({t:'教师',c:'班级',s:'学科',id:'课程',school:'全校',grade:'年级',chief:'班主任组'})[rule.by]+'禁排';
  return '';
 }
 const overlap=(a,b)=>a.slice(0,5)<b.slice(6)&&b.slice(0,5)<a.slice(6);
 const valid=s=>/^(?:[01]\d|2[0-3]):[0-5]\d-(?:[01]\d|2[0-3]):[0-5]\d$/.test(s)&&s.slice(0,5)<s.slice(6);
 function prepare(tables,rooms,use,limitNights=false,requireRest=limitNights,requireLimits=limitNights||requireRest){
  const groups=tables.map(chiefs),roomErrors=new Map();
  const rest=restTracker(tables),limits=limitTracker(tables);
  const errors=[], tasks=[], days=[], items=[], pairs=[], counts=new Map();
  const err=x=>errors.push(x);
  for(const [i,p] of tables.entries()){
   if(!p.days.length||p.days.length!==tables[0].days.length)err('请先将各表循环天数及起点对齐');
   p.days.forEach((slots,d)=>{
    if(!days[d])days[d]=[];
    for(const time of slots){
     if(!valid(time))err('无效时间 '+time);
     if(!days[d].includes(time))days[d].push(time);
    }
   });
   pairs.push(...p.mutex);
   const dict=new Map();
   for(const a of p.tasks){
    const q={...a,i,groups:split(a.c),kids:split(a.students),room:rooms.find(r=>r.name===a.r),name:p.name+' · '+a.c+' '+a.s+' '+a.t};
    if(limitNights){q.nightKeys=nightKeys(q);q.nightSubject=nightSubject(q)}
    tasks.push(q);
    if(dict.has(a.id)||!a.id||!q.groups.length||!a.s||(!a.t&&!a.activity)||!Number.isInteger(a.n)||a.n<1||![1,2,3].includes(a.b)||a.n%a.b)err(q.name+'：任务或连排课时无效');
    if(use&&a.r&&(!q.room||!q.room.on||!(a.size>0)||Math.max(a.size,q.kids.length)>q.room.cap||q.room.subjects&&!split(q.room.subjects).includes(a.s))){
     roomErrors.set(q,'检查场地、人数、容量或适用科目');
     err(q.name+'：'+roomErrors.get(q));
    }
    dict.set(a.id,q);counts.set(q,0);
   }
   for(const x of p.plan){
    const q=dict.get(x.id);
    if(!q){err('存在无对应任务的排课记录');continue}
    items.push({...x,q});counts.set(q,counts.get(q)+q.b);
   }
  }
  days.forEach(a=>a.sort());
  const banned=(s,d,time)=>split(s).some(z=>{
   const [day,slot]=z.split('@');
   return (day==='*'||Number(day)===d+1)&&(slot==='*'||valid(slot)&&overlap(slot,time));
  });
  function times(q,d,k){
   const slots=tables[q.i].days[d];
   if(!slots||!Number.isInteger(k)||k<0||k+q.b>slots.length)return null;
   const list=slots.slice(k,k+q.b);
   if(q.windows&&!q.windows.some(w=>w.d===d&&w.times.join()===list.join()))return null;
   return list;
  }
  function choices(q){
   const out=[];
   tables[q.i].days.forEach((slots,d)=>slots.forEach((_,k)=>{
    const list=times(q,d,k);
    if(list&&!list.some((time,h)=>restricted(tables[q.i],q,d,k+h,groups[q.i])||banned(q.ban,d,time)||use&&q.room&&banned(q.room.ban,d,time)))out.push({q,d,k,list});
   }));
   return out;
  }
  const used=days.map(()=>[]);
  function check(x,skip){
   const {q,d,k}=x;
   const list=x.list||times(q,d,k);
   if(!list)return '时段不在任务范围内';
   const p=tables[q.i];
   if(limitNights){
    const n=list.filter((_,h)=>period(p,d,k+h)==='晚上').length;
    if(n)for(const c of q.groups)for(const what of q.nightKeys){
     let count=n;
     for(const y of used[d]){
      if(skip?.has(y)||!y.q.groups.includes(c)||!y.q.nightKeys.includes(what))continue;
      count+=y.list.filter((_,h)=>period(tables[y.q.i],d,y.k+h)==='晚上').length;
     }
     if(count>2)return '第 '+(d+1)+' 天 '+c+' · '+what+' 晚自习每晚最多 2 节';
    }
   }
   if(p.readingDays?.length&&p.readingDays.includes(d)){
    const count=list.filter((_,h)=>period(p,d,k+h)==='早读').length;
    if(count>1||count&&used[d].some(y=>!skip?.has(y)&&q.i===y.q.i&&q.groups.some(c=>y.q.groups.includes(c))&&
     y.list.some((_,h)=>period(p,d,y.k+h)==='早读')))return '第'+(d+1)+'天同班只能排一节早读';
   }
   for(const time of list){
    const label='第'+(d+1)+'天 '+time+' ';
    const rule=restricted(tables[q.i],q,d,k+list.indexOf(time),groups[q.i]);
    if(rule)return label+rule;
    if(banned(q.ban,d,time)||use&&q.room&&banned(q.room.ban,d,time))return label+'禁排';
    const shared=[];
    for(const y of used[d]){
     if(skip?.has(y))continue;
     const a=y.q;
     if(!y.list.some(t=>overlap(t,time)))continue;
     let reason='';
     if(q.t&&a.t===q.t)reason='教师冲突';
     else if(q.groups.some(c=>a.groups.includes(c)))reason='班级冲突';
     else if(q.kids.some(c=>a.kids.includes(c)))reason='学生冲突';
     else if(pairs.some(pair=>pair.includes(q.t)&&pair.includes(a.t)))reason='教师互斥';
     if(reason)return label+reason+' ↔ '+a.name;
     if(use&&q.room&&q.r===a.r)shared.push(y);
    }
    if(shared.length){
     const points=[time.slice(0,5),...shared.flatMap(y=>y.list.map(t=>t.slice(0,5)))];
     for(const point of points){
      if(point<time.slice(0,5)||point>=time.slice(6))continue;
      const active=shared.filter(y=>y.list.some(t=>t.slice(0,5)<=point&&t.slice(6)>point));
      const all=[q,...active.map(y=>y.q)];
      if(all.reduce((n,a)=>n+a.groups.length,0)>q.room.limit||all.reduce((n,a)=>n+Math.max(a.size,a.kids.length),0)>q.room.cap)return label+q.r+' 场地冲突 '+active.map(y=>y.q.name).join('、');
     }
    }else if(use&&q.room&&q.groups.length>q.room.limit)return label+'场地班数超限';
   }
   return '';
  }
  function put(x){
   x.list=times(x.q,x.d,x.k);used[x.d].push(x);
   rest?.count(x,1);limits?.add(x.q,x.d,x.k,1);
  }
  function remove(x){
   const day=used[x.d];
   if(day.at(-1)===x)day.pop();else day.splice(day.indexOf(x),1);
   rest?.count(x,-1);limits?.add(x.q,x.d,x.k,-1);
  }
  for(const x of items){
   const why=check(x);
   if(why)err(x.q.name+'：'+why);
   if(times(x.q,x.d,x.k))put(x);
  }
  const missing=[],actual=new Map();
  for(const x of items)if(x.q.hours){
   if(!actual.has(x.q))actual.set(x.q,[0,0,0]);
   actual.get(x.q)[periods.indexOf(category(tables[x.q.i],x.d,x.k))]++;
  }
  for(const q of tasks){
   const diff=q.n-counts.get(q);
   if(diff<0)err(q.name+' 超排 '+(-diff)+' 节');
   if(q.hours&&actual.has(q)){
    actual.get(q).forEach((n,i)=>{
     if(n>q.hours[i])missing.push(q.name+' '+periods[i]+' 实排 '+n+' 节，计划 '+q.hours[i]+' 节，请调整时段');
    });
   }
   if(diff>0)missing.push(q.name+' 缺 '+diff+' 节');
  }
  for(const p of tables)if(p.readingDays?.length){
   for(const row of readingReport(p)){
    if(row.missing.length)missing.push(p.name+' · '+row.c+' 班缺早读：第 '+row.missing.map(d=>d+1).join('、')+' 天');
    if(row.extra.length)missing.push(p.name+' · '+row.c+' 班早读多排：第 '+row.extra.map(d=>d+1).join('、')+' 天');
   }
  }
  if(!tasks.length)missing.push('请添加任教计划');
  if(requireRest&&rest)errors.push(...rest.errors());
  if(requireLimits&&limits)errors.push(...limits.errors());
  return {tasks,counts,errors,missing,items,choices,check,put,remove,used,days,banned,actual,roomErrors,rest,limits};
 }
 function audit(tables,rooms,use,requireRest=false,requireLimits=requireRest){
  const {errors,missing}=prepare(tables,rooms,use,false,requireRest,requireLimits);
  return {errors,missing,ok:!errors.length&&!missing.length};
 }
 function merge(ps,rooms,use,name,id){
  const re=audit(ps,rooms,use,true);
  if(!re.ok)throw Error([...re.errors,...re.missing].join('\n'));
  const {days}=prepare(ps,rooms,use);
  if(days.some(row=>row.some((s,i)=>i&&overlap(s,row[i-1]))))throw Error('作息时段交叠，请先统一各表的节次起止时间');
  const out={id,name,grade:[...new Set(ps.map(p=>p.grade))].join('/'),type:ps.some(p=>p.type==='走班')?'走班':'行政班',days,use,tasks:[],plan:[],mutex:ps.flatMap(p=>p.mutex)};
  out.rules=[];out.segments={};out.slotNames={};out.customSegments=true;out.teachers={};
  if(ps.some(p=>p.periodLimits!==undefined))out.periodLimits=combineLimits(ps);
  if(ps[0].readingDays?.length&&ps.every(p=>p.readingDays?.length===ps[0].readingDays.length&&p.readingDays.every(d=>ps[0].readingDays.includes(d))))out.readingDays=ps[0].readingDays.slice();
  const chiefSlots=ps.map(p=>(p.rules?.find(r=>r.by==='chief')?.slots||[]).slice().sort());
  const sameGroupRule=chiefSlots.every(slots=>slots.join()===chiefSlots[0].join());
  ps.forEach((p,i)=>{
   for(const [c,name] of Object.entries(p.teachers||{})){
    if(!name)continue;
    if(Object.hasOwn(out.teachers,c)&&out.teachers[c]!==name)throw Error('同一班级的班主任不一致，请核对 '+c);
    out.teachers[c]=name;
   }
   const group=chiefs(p);
   Object.assign(out.slotNames,p.slotNames);
   p.days.forEach((day,d)=>day.forEach((t,k)=>out.segments[t]=period(p,d,k)));
   for(const r of p.rules||[]){
    if(r.by==='grade'||r.by==='chief'&&!sameGroupRule){
     for(const q of p.tasks)if(matches(q,r,group))out.rules.push({...r,by:'id',target:i+'_'+q.id});
    }else out.rules.push({...r,target:r.by==='id'?i+'_'+r.target:r.target});
   }
   if(p.autoRules){
    out.autoRules??={pairs:[],doubles:[]};
    out.autoRules.pairs.push(...p.autoRules.pairs);
    out.autoRules.doubles.push(...p.autoRules.doubles);
   }
   for(const q of p.tasks){
    const windows=q.windows||p.days.flatMap((slots,d)=>slots.map((t,k)=>({d,times:slots.slice(k,k+q.b)})).filter(w=>w.times.length===q.b));
    out.tasks.push({...q,windows,id:i+'_'+q.id,source:q.source||p.name});
   }
   for(const x of p.plan)out.plan.push({...x,id:i+'_'+x.id,k:days[x.d].indexOf(p.days[x.d][x.k])});
  });
  out.rules=Array.from(out.rules.reduce((m,r)=>{
   const key=JSON.stringify([r.by,r.target]),prev=m.get(key);
   m.set(key,prev?{...r,slots:[...new Set([...prev.slots,...r.slots])]}:r);return m;
  },new Map()).values());
  slotInfo(out);
  const after=audit([out],rooms,use,true);
  if(!after.ok)throw Error('合并后时段或规则不兼容，请核对作息。'+after.errors.join('、'));
  return out;
 }
 function fixActivities(p,rooms,classes,times,subject,withChief,displace,uid){
  if(!classes.length||!times.length||!subject)throw Error('请填写课程名称、选择班级和固定时段');
  const next={...p,tasks:p.tasks.slice(),plan:p.plan.slice()},removed=new Set(),moves=new Set(),insert=[];
  let added=0;
  const tasks=new Map(p.tasks.map(q=>[q.id,q]));
  const selected=x=>times.some(([d,k])=>d===x.d&&k===x.k);
  for(const c of classes){
   const label=c+' · '+subject;
   const list=p.tasks.filter(q=>q.s===subject&&split(q.c).includes(c));
   if(list.some(q=>q.c!==c||q.b!==1))throw Error(label+' 为合班或连排任务，请在固定课程矩阵中操作');
   if(!list.length){
    const t=withChief?p.teachers?.[c]?.trim():'';
    if(withChief&&!t)throw Error(c+' 尚未填写班主任');
    const q={id:uid(),s:subject,c,t,activity:!t,n:times.length,b:1,source:'固定课'};
    next.tasks.push(q);list.push(q);added+=q.n;
   }
   const pool=list.map(q=>{
    const assigned=p.plan.filter(x=>x.id===q.id);
    return {q,left:q.n-assigned.length,free:assigned.filter(x=>!x.lock&&!selected(x))};
   });
   for(const [d,k] of times){
    const hits=p.plan.filter(x=>{
     const q=tasks.get(x.id);
     return x.d===d&&x.k<=k&&k<x.k+q.b&&split(q.c).includes(c);
    });
    const same=hits.find(x=>tasks.get(x.id).s===subject);
    const where=c+' 第'+(d+1)+'天第'+(k+1)+'节';
    for(const x of hits){
     if(x===same)continue;
     if(x.lock)throw Error(where+' 已锁定其他课程，请先解锁');
     if(!displace)throw Error(where+' 已有课程，请改选空位或允许撤回占位课');
     removed.add(x);
    }
    let id=same?.id;
    if(same)moves.add(same);
    else{
     const eligible=pool.filter(a=>!restricted(p,a.q,d,k));
     if(!eligible.length)throw Error(where+' 不符合时段或禁排规则');
     let target=eligible.find(a=>a.left>0)||eligible.find(a=>a.free.length);
     // Only extend activities created here. Imported teaching hours stay fixed.
     if(!target&&list.length===1&&list[0].source==='固定课'){
      target=eligible[0];
      const index=next.tasks.findIndex(q=>q.id===target.q.id);
      next.tasks[index]={...next.tasks[index],n:next.tasks[index].n+1};
      target.left++;added++;
     }
     if(!target)throw Error(label+' 没有可用课时，请先调整任教计划或解锁同名课程');
     id=target.q.id;
     if(target.left>0)target.left--;else moves.add(target.free.pop());
    }
    insert.push({id,d,k,lock:true});
   }
  }
  next.plan=next.plan.filter(x=>!removed.has(x)&&!moves.has(x));
  const state=prepare([next],rooms,p.use),dict=new Map(state.tasks.map(q=>[q.id,q]));
  for(const x of insert){
   const entry={...x,q:dict.get(x.id)},why=state.check(entry);
   if(why)throw Error(entry.q.c+' · '+subject+' '+why);
   state.put(entry);next.plan.push(x);
  }
  if(state.rest){
   const prior=regularTracker([p]);
   const old=new Set(prior.errors());
   const conflict=state.rest.errors().find(msg=>!old.has(msg));
   if(conflict)throw Error(conflict);
  }
  if(state.limits){
   const before=new Map(limitReport([p]).map(r=>[JSON.stringify([r.teacher,r.type,r.key]),r.violation]));
   for(const r of state.limits.report()){
    if(r.blocking&&r.violation>(before.get(JSON.stringify([r.teacher,r.type,r.key]))||0))throw Error(r.reason);
   }
  }
  return {next,added,removed:removed.size,moved:[...moves].filter(x=>!selected(x)).length};
 }
 function boardStatus(p,rooms){
  const state=prepare([p],rooms,p.use),group=chiefs(p);
  // Recheck against all placements, excluding only the entry itself. This
  // marks both parties to a clash regardless of their order in the plan.
  const conflicts=state.items.map(x=>state.check(x,new Set([x]))||state.roomErrors.get(x.q)||'');
  // A breached maximum affects that teacher's matching periods only. A
  // minimum shortfall has no offending placement and belongs in statistics.
  const excess=new Map();
  for(const r of state.limits?.report()||[])if(r.type==='max'&&r.blocking){
   if(!excess.has(r.teacher))excess.set(r.teacher,new Map());
   excess.get(r.teacher).set(r.key,r.reason);
  }
  const slots=excess.size?slotInfo(p):null;
  function issueAt(i,k){
   if(!slots||conflicts[i])return conflicts[i];
   const {q,d}=state.items[i];
   return excess.get(q.t)?.get(slots[d]?.[k]?.key)||'';
  }
  const issues=!slots?conflicts:state.items.map(({q,k},i)=>{
   for(let h=0;h<q.b;h++){
    const reason=issueAt(i,k+h);
    if(reason)return reason;
   }
   return '';
  });
  function empty(d,k,t='',r='',c=''){
   const why=restricted(p,{t,c},d,k,group);
   if(why)return why;
   if(p.use&&r){
    const room=rooms.find(a=>a.name===r);
    if(!room?.on||state.banned(room.ban,d,p.days[d][k]))return '场地禁排';
   }
   if(t&&p.mutex.some(pair=>pair.includes(t)&&state.used[d].some(y=>y.q.t!==t&&pair.includes(y.q.t)&&y.list.includes(p.days[d][k]))))return '教师互斥';
   return '';
  }
  return {issues,issueAt,empty,preview:index=>swapper(p,rooms,index,state,true)};
 }
 function swapper(p,rooms,index,state=prepare([p],rooms,p.use),ignoreLock=false){
  const {items,check,put,remove,rest}=state;
  const a=items[index];
  return (i,d,k)=>{
   const b=items[i];
   if(!a||a===b||!ignoreLock&&(a.lock||b?.lock))return '锁定或已选中';
   const skip=new Set([a,b]);
   const x={q:a.q,d:b?b.d:d,k:b?b.k:k};
   const reason=state.roomErrors.get(x.q)||check(x,skip);
   if(reason)return reason;
   const y=b&&{q:b.q,d:a.d,k:a.k};
   const conflict=rest?.conflict(skip,[x,y])||state.limits?.conflict(skip,[x,y]);
   if(conflict||!b)return conflict||'';
   put(x);
   const other=state.roomErrors.get(b.q)||check(y,skip);
   remove(x);
   return other;
  };
 }
 return {split,valid,overlap,audit,prepare,merge,period,slotInfo,periods,category,allocation,scoped,chiefs,chiefSource,upgradeChiefs,upgradeReading,readingReport,classBanIssues,matches,restricted,swapper,boardStatus,fixActivities,coreSubject,dailyCoverage,nightOwner,nightRuns,eveningReport,eveningIssues,nightNeighbors,eveningRepeats,teacherEvenings,teacherRest,teacherMidday,middayLimits,periodLimits,limitReport,combineLimits,limitBand};
}
if(typeof module!=='undefined'){const core=engine();module.exports={...core,solve:require('./solver')(core)}}
