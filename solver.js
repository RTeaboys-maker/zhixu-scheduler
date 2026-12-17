'use strict';
function makeSolver({prepare,audit,period,scoped,category,periods},matchClasses){
 function solve(tables,rooms,use,ms=5000,progress=()=>{},scope=''){
  if(scope){
   if(tables.length!==1)return {errors:['分时段排课仅支持独立排课']};
   const original=tables[0];
   let part;
   try{part=scoped(original,scope)}catch(e){return {errors:[e.message]}}
   const {table,keep,ids}=part;
   if(!table.tasks.some(q=>!ids.has(q.id)))return {errors:[scope+'没有可排任务，请核对任教计划和时段分类']};
   const result=solve([table],rooms,use,ms,progress);
   if(result.best){
    const plan=[...keep,...result.best[0].plan.filter(x=>!ids.has(x.id))];
    result.best=[{...original,plan}];
   }
   return result;
  }
  const start=Date.now(), end=start+ms;
  const total=tables.reduce((n,p)=>n+p.tasks.reduce((s,q)=>s+q.n,0),0);
  let lastUpdate=-Infinity,peak=0,milestone=0;
  function report(stage,placed,q,extra={},force=false){
   peak=Math.max(peak,placed);
   const now=Date.now();
   const step=total?Math.floor(placed*5/total):0;
   if(!force&&now-lastUpdate<150&&step<=milestone)return;
   milestone=Math.max(step,milestone);
   lastUpdate=now;
   progress({stage,placed,peak,total,elapsed:now-start,task:q?{c:q.c,s:q.s,t:q.t}:null,...extra});
  }
  report('检查规则',0,null);
  const base=tables.map(p=>({...p,plan:p.plan.filter(x=>x.lock)}));
  const {tasks,counts,errors,choices,check,put,used,actual}=prepare(base,rooms,use);
  const locked=tasks.reduce((n,q)=>n+counts.get(q),0);
  const jobs=tasks.flatMap(q=>{
   report('核对可用时段',locked,q);
   const opts=choices(q);
   if(!q.hours)return [{q,left:(q.n-counts.get(q))/q.b,opts,prev:-1}];
   return q.hours.map((n,i)=>{
    const left=n-(actual.get(q)?.[i]||0);
    if(left<0)errors.push(q.name+' 锁定课时超过'+periods[i]+'计划');
    return {q,left,band:i,opts:opts.filter(x=>category(base[q.i],x.d,x.k)===periods[i]),prev:-1};
   });
  }).filter(j=>j.left>0);
  // Imported pair and double-period rules only constrain automatic scheduling.
  const constraints=[],byTask=new Map();
  function add(groups,n){
   if(groups.some(g=>!g.length))return;
   const all=new Set(groups.flat()),rule={groups,n,jobs:jobs.filter(j=>all.has(j.q))};
   constraints.push(rule);
   for(const q of all){
    if(!byTask.has(q))byTask.set(q,[]);
    byTask.get(q).push(rule);
   }
  }
  base.forEach((p,i)=>{
   if(!p.autoRules)return;
   const local=tasks.filter(q=>q.i===i);
   const group=({c,s})=>local.filter(q=>q.c===c&&q.s===s);
   for(const {s,n} of p.autoRules.doubles){
    for(const c of new Set(local.filter(q=>q.s===s).map(q=>q.c)))add([group({c,s})],n);
   }
   for(const pair of p.autoRules.pairs)add(pair.map(group));
  });
  function satisfied({groups,n,jobs},schedule=used){
   if(schedule===used&&jobs.some(j=>j.left))return true;
   const slots=groups.map(group=>{
    const set=new Set();
    schedule.forEach((day,d)=>{
     for(const x of day)if(group.includes(x.q))for(let h=0;h<x.q.b;h++)set.add(d*100+x.k+h);
    });
    return set;
   });
   if(groups.length===2){
    const [a,b]=slots.sort((x,y)=>x.size-y.size);
    return [...a].every(v=>b.has(v));
   }
   const p=base[groups[0][0].i],set=slots[0];
   for(const v of [...set].sort((a,b)=>a-b)){
    const d=Math.floor(v/100),k=v%100;
    if(set.has(v)&&set.has(v+1)&&period(p,d,k)===period(p,d,k+1)){
     set.delete(v+1);if(--n===0)return true;
    }
   }
   return false;
  }
  for(const rule of constraints)if(!satisfied(rule))errors.push('锁定安排不满足连排或同步要求 · '+rule.groups[0][0].name);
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
  if(Date.now()>=end)return {errors:['时间已到，尚未找到合格方案，可增加时间重试']};
  report('排课',locked,jobs[0]?.q,{},true);
  // Large, fully populated imported timetables can often be repaired with
  // single-class swaps. No mutation reaches the input or the fallback search.
  function repair(){
   if(tables.length!==1||tables[0].plan.length<100||tasks.some(q=>q.b!==1||q.groups.length!==1))return;
   const p=tables[0],dict=new Map(tasks.map(q=>[q.id,q]));
   const plan=p.plan.map(x=>({...x})),state=prepare([{...p,plan}],rooms,use);
   if(state.missing.length||plan.length!==tasks.reduce((n,q)=>n+q.n,0))return;
   const items=state.items;
   for(const x of items)x.q=dict.get(x.q.id);
   const movable=items.filter(x=>!x.lock);
   const days=state.used;
   const valid=x=>!state.check(x,new Set([x]));
   const place=(x,d,k)=>{
    const list=days[x.d];
    list.splice(list.indexOf(x),1);
    x.d=d;x.k=k;state.put(x);
   };
   function swap(a,b){
    const d=a.d,k=a.k;
    place(a,b.d,b.k);place(b,d,k);
   }
   const first=Date.now(),limit=first+Math.max(0,(end-first)/2);
   let steps=0;
   while(Date.now()<limit&&steps++<80){
    const bad=movable.find(x=>!valid(x));
    report('调整冲突',items.length,bad?.q||movable[0]?.q,{attempt:steps},steps===1);
    const failed=constraints.filter(r=>!satisfied(r,days));
    if(!bad&&!failed.length){
     // Keep daily subject and teacher loads at least as balanced.
     const penalty=x=>days[x.d].reduce((sum,y)=>sum+(y.q.s===x.q.s&&x.q.c===y.q.c?15:0)+(x.q.t&&x.q.t===y.q.t?2:0),0);
     for(let trial=0;trial<80&&movable.length&&Date.now()<limit;trial++){
      const a=movable[Math.floor(Math.random()*movable.length)];
      const pool=movable.filter(b=>b.q.c===a.q.c&&a.q!==b.q);
      const b=pool[Math.floor(Math.random()*pool.length)];
      if(!b||a.d===b.d&&a.k===b.k)continue;
      const before=penalty(a)+penalty(b);
      swap(a,b);
      if(penalty(a)+penalty(b)>before||!valid(a)||!valid(b)||constraints.some(r=>!satisfied(r,days)))swap(a,b);
      else if(trial>8)break;
     }
     const out=[{...p,plan:items.map((x,i)=>({...plan[i],d:x.d,k:x.k}))}];
     if(audit(out,rooms,use).ok)return {best:out,errors:[],elapsed:Date.now()-start,nodes:steps};
     return;
    }
    const focus=bad?[bad]:movable.filter(x=>failed[0].groups.some(g=>g.includes(x.q)));
    let changed=false;
    search:for(const a of focus)for(const b of movable){
     if(a.q.c!==b.q.c||a.q===b.q)continue;
     if(Date.now()>=limit)return;
     swap(a,b);
     if(valid(a)&&valid(b)&&constraints.filter(r=>!satisfied(r,days)).length<failed.length+(bad?1:0)){
      changed=true;break search;
     }
     swap(a,b);
    }
    if(!changed)return;
   }
  }
  const repaired=repair();
  if(repaired){report('复核通过',total,null,{feasible:true},true);return repaired}
  if(matchClasses&&tables.length===1&&total>=80&&jobs.length&&Date.now()<end){
   const p=tables[0],dict=new Map(tasks.map(q=>[q.id,q]));
   const validate=plan=>{
    const s=prepare([{...p,plan}],rooms,use);
    if(s.errors.length||s.missing.length)return false;
    for(const x of s.items)x.q=dict.get(x.q.id);
    return constraints.every(r=>satisfied(r,s.used));
   };
   const result=matchClasses({table:p,rooms,use,tasks,jobs,constraints,period,deadline:Date.now()+(end-Date.now())*0.7,report,validate});
   if(result){
    const {plan,firstAt,changes,attempt}=result;
    report('复核通过',total,null,{feasible:true,changes,attempt},true);
    return {best:[{...p,plan}],errors:[],elapsed:Date.now()-start,firstMs:firstAt-start,changes,attempt};
   }
  }
  let best=null,score=Infinity,nodes=0,deep=0,placed=locked,firstMs,blocked='',timeout=false;
  const stack=[];
  function cost(x){
   let v=0;
   for(const y of used[x.d]){
    if(y.q.s===x.q.s&&y.q.groups.some(c=>x.q.groups.includes(c)))v+=15;
    if(y.q.t===x.q.t)v+=2;
    if(y.q.groups.some(c=>x.q.groups.includes(c)))v++;
    for(const {groups} of byTask.get(x.q)||[]){
     if(groups.length===2){
      if(groups.some(g=>g.includes(y.q)&&!g.includes(x.q))&&x.k===y.k)v-=40;
     }else if(groups[0].includes(y.q)&&Math.abs(x.k-y.k)===1&&period(base[x.q.i],x.d,x.k)===period(base[x.q.i],y.d,y.k))v-=25;
    }
   }
   return v;
  }
  function dfs(sum){
   nodes++;
   if(Date.now()>=end){timeout=true;return true}
   if(stack.length>deep)deep=stack.length;
   report(best?'优化':'回溯搜索',placed,stack.at(-1)?.q||jobs[0]?.q,{nodes,feasible:!!best});
   let j=null,options,slack=Infinity;
   for(const z of jobs){
    if(!z.left)continue;
    if(Date.now()>=end){timeout=true;return true}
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
     if(audit(out,rooms,use).ok){best=out;score=sum;firstMs??=Date.now()-start}
    }
    return true;
   }
   for(const a of options)a.weight=cost(a.x)+Math.random()*3;
   options.sort((a,b)=>a.weight-b.weight);
   const prev=j.prev;
   for(const {x,i} of options){
    const extra=cost(x);
    j.left--;j.prev=i;put(x);stack.push(x);placed+=x.q.b;
    const stop=(j.left||!byTask.has(j.q)||byTask.get(j.q).every(rule=>satisfied(rule)))&&dfs(sum+extra);
    placed-=x.q.b;stack.pop();used[x.d].pop();j.prev=prev;j.left++;
    if(stop)return true;
   }
   return false;
  }
  for(let r=0;r<12&&!timeout;r++){
   for(const j of jobs)for(let i=j.opts.length-1;i>0;i--){const k=Math.floor(Math.random()*(i+1));[j.opts[i],j.opts[k]]=[j.opts[k],j.opts[i]]}
   if(!dfs(0)||score===0||!jobs.length)break;
  }
  if(best)report('复核通过',total,null,{feasible:true,nodes},true);
  return {best,score,nodes,firstMs,elapsed:Date.now()-start,errors:best?[]:[timeout?'时间已到，尚未找到合格方案，可增加时间重试':'当前规则下未找到可行方案',blocked&&'受阻任务：'+blocked].filter(Boolean)};
 }
 return solve;
}
if(typeof module!=='undefined')module.exports=core=>makeSolver(core,require('./matching'));
