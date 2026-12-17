'use strict';
function engine(){
 const split=x=>String(x||'').split(/[,，、+]/).map(s=>s.trim()).filter(Boolean);
 function period(p,d,k){
  const time=p.days[d]?.[k];
  if(!time)return '';
  return p.segments?.[time]|| (time<'08:00'?'早读':time<'12:00'?'上午':time<'18:00'?'下午':'晚上');
 }
 function matches(q,r){return q[r.by]===r.target}
 function restricted(p,q,d,k){
  const time=p.days[d][k],part=period(p,d,k);
  if(q.period&&q.period!==(part==='早读'?'早自习':part==='晚上'?'晚自习':'正课'))return '不属于'+q.period+'时段';
  const rule=p.rules?.find(r=>matches(q,r)&&r.slots.includes(d+'@'+time));
  if(rule)return ({t:'教师',s:'学科',id:'课程'})[rule.by]+'禁排';
  return '';
 }
 const overlap=(a,b)=>a.slice(0,5)<b.slice(6)&&b.slice(0,5)<a.slice(6);
 const valid=s=>/^(?:[01]\d|2[0-3]):[0-5]\d-(?:[01]\d|2[0-3]):[0-5]\d$/.test(s)&&s.slice(0,5)<s.slice(6);
 function prepare(tables,rooms,use){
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
    tasks.push(q);
    if(dict.has(a.id)||!a.id||!q.groups.length||!a.s||(!a.t&&!a.activity)||!Number.isInteger(a.n)||a.n<1||![1,2,3].includes(a.b)||a.n%a.b)err(q.name+'：任务或连排课时无效');
    if(use&&a.r&&(!q.room||!q.room.on||!(a.size>0)||Math.max(a.size,q.kids.length)>q.room.cap||q.room.subjects&&!split(q.room.subjects).includes(a.s)))err(q.name+'：检查场地、人数、容量或适用科目');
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
    if(list&&!list.some((time,h)=>restricted(tables[q.i],q,d,k+h)||banned(q.ban,d,time)||use&&q.room&&banned(q.room.ban,d,time)))out.push({q,d,k,list});
   }));
   return out;
  }
  const used=days.map(()=>[]);
  function check(x,skip){
   const {q,d,k}=x;
   const list=x.list||times(q,d,k);
   if(!list)return '时段不在任务范围内';
   for(const time of list){
    const label='第'+(d+1)+'天 '+time+' ';
    const rule=restricted(tables[q.i],q,d,k+list.indexOf(time));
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
  function put(x){x.list=times(x.q,x.d,x.k);used[x.d].push(x)}
  for(const x of items){
   const why=check(x);
   if(why)err(x.q.name+'：'+why);
   if(times(x.q,x.d,x.k))put(x);
  }
  const missing=[];
  for(const q of tasks){
   const diff=q.n-counts.get(q);
   if(diff<0)err(q.name+' 超排 '+(-diff)+' 节');
   if(diff>0)missing.push(q.name+' 缺 '+diff+' 节');
  }
  if(!tasks.length)missing.push('请添加任教计划');
  return {tasks,counts,errors,missing,items,choices,check,put,used,days};
 }
 function audit(tables,rooms,use){
  const {errors,missing}=prepare(tables,rooms,use);
  return {errors,missing,ok:!errors.length&&!missing.length};
 }
 function solve(tables,rooms,use,ms=5000,progress=()=>{}){
  const start=Date.now(), end=start+ms;
  const base=tables.map(p=>({...p,plan:p.plan.filter(x=>x.lock)}));
  const {tasks,counts,errors,choices,check,put,used}=prepare(base,rooms,use);
  const jobs=tasks.map(q=>({q,left:(q.n-counts.get(q))/q.b,opts:choices(q),prev:-1})).filter(j=>j.left>0);
  if(!tasks.length)errors.push('请先添加任教任务');
  const loads=new Map();
  for(const q of tasks){
   for(const key of [...(q.t?['教师 '+q.t]:[]),...q.groups.map(c=>'班级 '+c),...q.kids.map(c=>'学生 '+c)]){
    if(!loads.has(key))loads.set(key,{n:0,set:new Set()});
    const a=loads.get(key);a.n+=q.n;
    base[q.i].days.forEach((slots,d)=>slots.forEach(t=>a.set.add(d+'@'+t)));
   }
  }
  for(const [key,a] of loads)if(a.n>a.set.size)errors.push(key+' 需 '+a.n+' 节，可用 '+a.set.size+' 节');
  for(const j of jobs)if(j.opts.filter(x=>!check(x)).length<j.left)errors.push(j.q.name+' 可用位置不足，请检查锁定、场地或禁排');
  if(errors.length)return {errors};
  let best=null,score=Infinity,nodes=0,deep=0,last=start,blocked='',timeout=false;
  const stack=[];
  function cost(x){
   let v=0;
   for(const y of used[x.d]){
    if(y.q.s===x.q.s&&y.q.groups.some(c=>x.q.groups.includes(c)))v+=15;
    if(y.q.t===x.q.t)v+=2;
    if(y.q.groups.some(c=>x.q.groups.includes(c)))v++;
   }
   return v;
  }
  function dfs(sum){
   nodes++;
   if(Date.now()>=end){timeout=true;return true}
   if(stack.length>deep)deep=stack.length;
   if(Date.now()-last>500){last=Date.now();progress({nodes,deep,score})}
   let j=null,options,slack=Infinity;
   for(const z of jobs){
    if(!z.left)continue;
    const free=[];
    for(let i=z.prev+1;i<z.opts.length;i++){
     const x=z.opts[i];
     if(!check(x))free.push({x,i});
    }
    if(free.length<z.left){blocked=z.q.name;return false}
    if(free.length-z.left<slack){j=z;options=free;slack=free.length-z.left}
   }
   if(!j){
    if(sum<score){
     const out=base.map(p=>({...p,plan:p.plan.slice()}));
     for(const {q,d,k} of stack)out[q.i].plan.push({id:q.id,d,k,lock:false});
     if(audit(out,rooms,use).ok){best=out;score=sum}
    }
    return true;
   }
   for(const a of options)a.weight=cost(a.x)+Math.random()*3;
   options.sort((a,b)=>a.weight-b.weight);
   const prev=j.prev;
   for(const {x,i} of options){
    const extra=cost(x);
    j.left--;j.prev=i;put(x);stack.push(x);
    const stop=dfs(sum+extra);
    stack.pop();used[x.d].pop();j.prev=prev;j.left++;
    if(stop)return true;
   }
   return false;
  }
  for(let r=0;r<12&&!timeout;r++){
   for(const j of jobs)for(let i=j.opts.length-1;i>0;i--){const k=Math.floor(Math.random()*(i+1));[j.opts[i],j.opts[k]]=[j.opts[k],j.opts[i]]}
   if(!dfs(0)||score===0||!jobs.length)break;
  }
  return {best,score,nodes,elapsed:Date.now()-start,errors:best?[]:[timeout?'时间已到，尚未找到合格方案，可增加时间重试':'当前规则下未找到可行方案',blocked&&'受阻任务：'+blocked].filter(Boolean)};
 }
 function merge(ps,rooms,use,name,id){
  const re=audit(ps,rooms,use);
  if(!re.ok)throw Error([...re.errors,...re.missing].join('\n'));
  const {days}=prepare(ps,rooms,use);
  if(days.some(row=>row.some((s,i)=>i&&overlap(s,row[i-1]))))throw Error('作息时段交叠，请先统一各表的节次起止时间');
  const out={id,name,grade:[...new Set(ps.map(p=>p.grade))].join('/'),type:ps.some(p=>p.type==='走班')?'走班':'行政班',days,use,tasks:[],plan:[],mutex:ps.flatMap(p=>p.mutex)};
  out.rules=[];out.segments={};
  ps.forEach((p,i)=>{
   Object.assign(out.segments,p.segments);
   for(const r of p.rules||[])out.rules.push({...r,target:r.by==='id'?i+'_'+r.target:r.target});
   for(const q of p.tasks){
    const windows=q.windows||p.days.flatMap((slots,d)=>slots.map((t,k)=>({d,times:slots.slice(k,k+q.b)})).filter(w=>w.times.length===q.b));
    out.tasks.push({...q,windows,id:i+'_'+q.id,source:q.source||p.name});
   }
   for(const x of p.plan)out.plan.push({...x,id:i+'_'+x.id,k:days[x.d].indexOf(p.days[x.d][x.k])});
  });
  const after=audit([out],rooms,use);
  if(!after.ok)throw Error('合并后连排或时段不兼容，请对齐作息');
  return out;
 }
 function swapper(p,rooms,index){
  const {items,check,put,used}=prepare([p],rooms,p.use);
  const a=items[index];
  return (i,d,k)=>{
   const b=items[i];
   if(!a||a.lock||b?.lock||a===b)return '锁定或已选中';
   const skip=new Set([a,b]);
   const x={q:a.q,d:b?b.d:d,k:b?b.k:k};
   const reason=check(x,skip);
   if(reason||!b)return reason;
   put(x);
   const other=check({q:b.q,d:a.d,k:a.k},skip);
   used[x.d].pop();
   return other;
  };
 }
 return {split,valid,overlap,audit,solve,merge,period,matches,restricted,swapper};
}
if(typeof module!=='undefined')module.exports=engine();
