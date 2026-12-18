'use strict';
function makeSolver({prepare,audit,period,scoped,category,periods,allocation,readingReport,classBanIssues},matchClasses){
 // Optimize only within each class and time band. A swap can change
 // the order of a day without changing the weekly subject totals.
 function compact(tables,rooms,use,end,report){
  const state=prepare(tables,rooms,use);
  if(state.errors.length||state.missing.length)return;
  const protectedItems=new Set(),classes=new Map(),bands=tables.map(p=>p.days.map((day,d)=>day.map((_,k)=>period(p,d,k))));
  const sizes=tables.map(p=>p.days.reduce((n,day)=>n+day.length,0));
  const total=state.items.reduce((n,x)=>n+x.q.b,0);
  for(const x of state.items){
   const {q}=x,p=tables[q.i];
   if(q.groups.length!==1||q.b!==1||sizes[q.i]>1500)continue;
   if(x.lock||p.autoRules?.pairs?.some(pair=>pair.some(a=>a.c===q.c&&a.s===q.s)))protectedItems.add(x);
   const id=JSON.stringify([q.i,q.c]);
   if(!classes.has(id))classes.set(id,{p,i:q.i,entries:[]});
   classes.get(id).entries.push(x);
  }
  let changes=0;
  for(const {p,i,entries} of classes.values()){
   if(Date.now()>=end)break;
   if(entries.length<2)continue;
   const rows=p.days.map(day=>Array(day.length).fill(null));
   for(const x of entries)rows[x.d][x.k]=x;
   const parts=bands[i];
   // Keep enough actual pairs for explicit double-period rules.
   for(const {s,n} of p.autoRules?.doubles||[]){
    let remaining=n;
    for(const [d,row] of rows.entries())for(let k=1;remaining&&k<row.length;k++){
     if(row[k]?.q.s!==s||row[k-1]?.q.s!==s||parts[d][k]!==parts[d][k-1])continue;
     protectedItems.add(row[k]);protectedItems.add(row[k-1]);remaining--;k++;
    }
   }
   for(const night of [true,false]){
    const keys=rows.map((row,d)=>row.map((_,k)=>k).filter(k=>night?parts[d][k]==='晚上':['上午','下午'].includes(parts[d][k])));
    const slots=keys.flatMap((ks,d)=>ks.map(k=>({d,k})));
    if(!slots.length)continue;
    const peer=rows.map(()=>[]);
    if(night)for(const [d,ks] of keys.entries()){
     for(let j=1;j<ks.length;j++)if(ks[j]===ks[j-1]+1){
      peer[d][ks[j]]=ks[j-1];peer[d][ks[j-1]]=ks[j];j++;
     }
    }
    function score(d){
     const row=rows[d],ks=keys[d];
     let cost=0;
     if(night){
      for(const k of ks)if(row[k]&&row[k]?.q.s!==row[peer[d][k]]?.q.s)cost++;
      return cost;
     }
     for(let a=0;a<ks.length;a++){
      const k=ks[a],s=row[k]?.q.s;
      if(!s)continue;
      for(let b=0;b<a;b++){
       const j=ks[b];
       if(s===row[j]?.q.s)cost+=k===j+1&&parts[d][k]===parts[d][j]?1:50;
      }
     }
     return cost;
    }
    const scores=keys.map((_,d)=>score(d));
    const unplace=x=>{const list=state.used[x.d];list.splice(list.indexOf(x),1)};
    const move=(x,d,k)=>{x.d=d;x.k=k;state.put(x)};
    function swap(a,b,c){
     const {d,k}=a,{d:e,k:h}=b,x=rows[d][k],y=rows[e][h];
     if(!x||protectedItems.has(x)||protectedItems.has(y)||x.q.s===y?.q.s)return false;
     const z=c?rows[c.d][c.k]:y;
     if(c&&(protectedItems.has(z)||z?.q.s===y?.q.s||z?.q.s===x.q.s))return false;
     rows[d][k]=z;rows[e][h]=x;
     if(c)rows[c.d][c.k]=y;
     const third=c&&c.d!==d&&c.d!==e;
     const first=score(d),second=e===d?0:score(e),last=third?score(c.d):0;
     if(first+second+last<scores[d]+(e===d?0:scores[e])+(third?scores[c.d]:0)){
      const skip=new Set([x,y,z]);
      if(!state.check({q:x.q,d:e,k:h},skip)&&(!z||!state.check({q:z.q,d,k},skip))&&(!c||!y||!state.check({q:y.q,...c},skip))){
       unplace(x);if(z)unplace(z);if(c&&y)unplace(y);
       move(x,e,h);if(z)move(z,d,k);if(c&&y)move(y,c.d,c.k);
       scores[d]=first;if(e!==d)scores[e]=second;if(third)scores[c.d]=last;
       changes++;return true;
      }
     }
     rows[d][k]=x;rows[e][h]=y;
     if(c)rows[c.d][c.k]=z;
     return false;
    }
    for(let round=0;round<4;round++){
     const before=changes;
     for(const a of slots){
      if(Date.now()>=end)break;
      const {d,k}=a,x=rows[d][k];
      if(!x||protectedItems.has(x)||scores[d]<(night?1:50))continue;
      const s=x.q.s;
      if(night){
       if(rows[d][peer[d][k]]?.q.s===s)continue;
      }else if(!keys[d].some(h=>rows[d][h]?.q.s===s&&h!==k&&(Math.abs(h-k)>1||parts[d][k]!==parts[d][h])))continue;
      report(night?'晚自习连排':'同科连排',total,x.q,{feasible:true});
      // Reorder the same day first, then consider other days.
      if(keys[d].some(h=>swap(a,{d,k:h})))continue;
      if(slots.some(b=>b.d!==d&&(!night||rows[b.d][peer[b.d][b.k]]?.q.s===s)&&swap(a,b)))continue;
      // If a direct exchange blocks a teacher, try moving the displaced
      // lesson through a third slot. The destination must complete a pair.
      for(const b of slots){
       if(Date.now()>=end)break;
       const {d:e,k:h}=b,y=rows[e][h];
       if(!y||y.q.s===s||protectedItems.has(y))continue;
       const neighbors=night?[peer[e][h]]:[h-1,h+1].filter(j=>parts[e][h]===parts[e][j]);
       if(!neighbors.some(j=>rows[e][j]?.q.s===s&&rows[e][j]!==x))continue;
       if(state.check({q:x.q,d:e,k:h},new Set([y])))continue;
       if(slots.some(c=>c!==a&&c!==b&&swap(a,b,c)))break;
      }
     }
     if(changes===before||Date.now()>=end)break;
    }
   }
  }
  if(!changes)return;
  const output=tables.map(p=>({...p,plan:[]}));
  for(const {q,d,k,lock} of state.items)output[q.i].plan.push({id:q.id,d,k,lock:!!lock});
  if(!audit(output,rooms,use).ok)return;
  return {output,changes};
 }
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
  // Keep unclassified platform assignments in their original time bands.
  if(tables.some(p=>p.readingDays?.length&&p.tasks.some(q=>!q.hours&&!q.period&&q.b===1))){
   const inputs=tables.map(p=>{
    if(!p.readingDays?.length)return p;
    const counts=allocation(p);
    return {...p,tasks:p.tasks.map(q=>q.hours||q.period||q.b!==1?q:{...q,hours:counts.get(q.id)})};
   });
   const result=solve(inputs,rooms,use,ms,progress);
   if(result.best)result.best=result.best.map((v,i)=>({...tables[i],plan:v.plan}));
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
  const ruleErrors=tables.flatMap(p=>classBanIssues(p));
  for(const p of tables)if(p.readingDays?.length){
   for(const v of readingReport(p))if(v.target!==p.readingDays.length)
    ruleErrors.push(v.c+' 班需早读 '+p.readingDays.length+' 节，任教计划为 '+v.target+' 节，请核对早读课时');
   for(const d of p.readingDays)if(!p.days[d].some((_,k)=>period(p,d,k)==='早读'))
    ruleErrors.push('第 '+(d+1)+' 天作息没有早读时段');
  }
  if(ruleErrors.length)return {errors:ruleErrors};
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
  function finish(result){
   if(!result.best)return result;
   const improved=Date.now()<end&&compact(result.best,rooms,use,end,report);
   if(improved){
    // Recheck hard synchronized and consecutive-period requirements using
    // the original task identities, including locks and multi-slot items.
    const dict=new Map(tasks.map(q=>[JSON.stringify([q.i,q.id]),q]));
    const days=used.map(()=>[]);
    improved.output.forEach((p,i)=>p.plan.forEach(x=>days[x.d].push({...x,q:dict.get(JSON.stringify([i,x.id]))})));
    if(constraints.every(r=>satisfied(r,days))){
     result.best=improved.output;
     result.changes=(result.changes||0)+improved.changes;
    }
   }
   result.elapsed=Date.now()-start;
   report('复核通过',total,null,{feasible:true,changes:result.changes},true);
   return result;
  }
  const repaired=repair();
  if(repaired)return finish(repaired);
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
    return finish({best:[{...p,plan}],errors:[],elapsed:Date.now()-start,firstMs:firstAt-start,changes,attempt});
   }
  }
  let best=null,score=Infinity,nodes=0,deep=0,placed=locked,firstMs,blocked='',timeout=false;
  const stack=[];
  function cost(x){
   let v=0;
   for(const y of used[x.d]){
    if(y.q.s===x.q.s&&y.q.groups.some(c=>x.q.groups.includes(c))){
     const part=period(base[x.q.i],x.d,x.k),other=period(base[y.q.i],y.d,y.k);
     if(part===other){
      const adjacent=x.k+x.q.b===y.k||y.k+y.q.b===x.k;
      v+=adjacent?(part==='晚上'?-95:-14):60;
     }else if(['上午','下午'].includes(part)&&['上午','下午'].includes(other))v+=60;
    }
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
  return finish({best,score,nodes,firstMs,elapsed:Date.now()-start,errors:best?[]:[timeout?'时间已到，尚未找到合格方案，可增加时间重试':'当前规则下未找到可行方案',blocked&&'受阻任务：'+blocked].filter(Boolean)});
 }
 return solve;
}
if(typeof module!=='undefined')module.exports=core=>makeSolver(core,require('./matching'));
