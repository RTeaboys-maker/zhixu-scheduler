'use strict';
function makeSolver({prepare,audit}){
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
 return solve;
}
if(typeof module!=='undefined')module.exports=makeSolver;
