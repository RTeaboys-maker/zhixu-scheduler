'use strict';
const E=require('./engine');

// Only original platform pre-arrangements may be moved while locked.
// A new or repositioned lock wins over imported assignments.
function repairDraft(p,original,rooms=[]){
 const fail=msg=>{throw Error(msg)};
 if(!p||p.id!==original.id||!p.id.endsWith('_pre'))fail('未找到对应的平台预排草稿');
 if(!p.plan.length||p.tasks.some(q=>q.b!==1))fail('草稿结构已改变，未改动原表');
 const key=(q,x)=>JSON.stringify([q.c,q.s,q.t,x.d,x.k]);
 const source=new Map(original.tasks.map(q=>[q.id,q]));
 const initial=new Set(original.plan.map(x=>key(source.get(x.id),x)));
 const state=E.prepare([{...p,plan:[]}],rooms,p.use);
 if(state.errors.length)fail('请核对任教任务及场地');
 const {check,put,used,choices}=state,byId=new Map(state.tasks.map(q=>[q.id,q]));
 const jobs=p.plan.map((x,i)=>{
  const q=byId.get(x.id);
  return {...x,q,i,pinned:!!x.lock&&!initial.has(key(q,x))};
 });
 const cache=new Map(state.tasks.map(q=>[q,choices(q)]));
 const priority=x=>x.pinned?-1:cache.get(x.q).length;
 const free=[];
 for(const x of jobs.slice().sort((a,b)=>priority(a)-priority(b))){
  if(!check(x)){put(x);continue}
  if(x.pinned)fail('手动固定课存在冲突，原稿已保留');
  free.push(x);
 }
 function score(x,pos){
  const {d,k}=pos;
  const same=used[d].filter(y=>y.q===x.q);
  const adjacent=same.some(y=>Math.abs(y.k-k)===1&&E.period(p,d,k)===E.period(p,d,y.k));
  const double=p.autoRules?.doubles.some(r=>r.s===x.q.s);
  return (E.category(p,d,k)===E.category(p,x.d,x.k)?0:100)
    +(d===x.d?0:8)+Math.abs(d-x.d)+Math.abs(k-x.k)
    +same.length*25-(double&&adjacent?50:0);
 }
 function place(x,pos){x.d=pos.d;x.k=pos.k;put(x)}
 function remove(x){const a=used[x.d];a.splice(a.indexOf(x),1)}
 for(const x of free){
  const options=cache.get(x.q).filter(pos=>!check(pos));
  // If the class has no free morning slot with this teacher, exchange
  // morning slots within that class before using a regular lesson.
  const morning=pos=>E.category(p,pos.d,pos.k)==='早自习';
  if(morning(x)&&!options.some(morning)){
   let best;
   for(const y of used.flat()){
    if(y.pinned||y.q.c!==x.q.c||!morning(y)||y.q===x.q)continue;
    const pos={q:x.q,d:y.d,k:y.k};
    remove(y);
    if(!check(pos)){
     put(pos);
     for(const alt of cache.get(y.q)){
      if(!morning(alt)||check(alt))continue;
      const cost=score(y,alt)+(y.d===p.plan[y.i].d&&y.k===p.plan[y.i].k?100:0);
      if(!best||cost<best.cost)best={y,pos,alt,cost};
     }
     remove(pos);
    }
    put(y);
   }
   if(best){
    remove(best.y);place(best.y,best.alt);place(x,best.pos);continue;
   }
  }
  if(!options.length)fail('没有足够的可用位置，原稿已保留');
  options.sort((a,b)=>score(x,a)-score(x,b));
  place(x,options[0]);
 }
 // Complete double periods without crossing a break or moving a manual lock.
 for(const {s,n} of p.autoRules?.doubles||[]){
  const classes=new Set(jobs.filter(x=>x.q.s===s).map(x=>x.q.c));
  for(const c of classes){
   const group=jobs.filter(x=>x.q.s===s&&x.q.c===c);
   function pairs(){
    const paired=new Set();
    for(const x of group.slice().sort((a,b)=>a.k-b.k)){
     if(paired.has(x))continue;
     const y=group.find(y=>y.d===x.d&&y.k===x.k+1&&E.period(p,y.d,y.k)===E.period(p,x.d,x.k));
     if(y){paired.add(x);paired.add(y)}
    }
    return paired;
   }
   for(let paired=pairs();paired.size<2*n;paired=pairs()){
    let best;
    for(const x of group){
     if(x.pinned||paired.has(x))continue;
     remove(x);
     for(const y of group){
      if(y===x||paired.has(y))continue;
      for(const k of [y.k-1,y.k+1]){
       const pos={d:y.d,k,q:x.q};
       if(E.period(p,y.d,y.k)!==E.period(p,y.d,k)||check(pos))continue;
       const cost=score(x,pos);
       if(!best||cost<best.cost)best={x,pos,cost};
      }
     }
     put(x);
    }
    if(!best)fail('无法满足连排要求，原稿已保留');
    remove(best.x);place(best.x,best.pos);
    if(pairs().size<=paired.size)fail('连排校验失败，原稿已保留');
   }
  }
 }
 const plan=jobs.map(({i,d,k})=>({...p.plan[i],d,k}));
 const next={...p,plan,enabled:false};
 const audit=E.audit([next],rooms,p.use);
 if(!audit.ok)fail('未通过课时或冲突校验，原稿已保留');
 const frozen={...next,plan:plan.map(x=>({...x,lock:true}))};
 if(!E.solve([frozen],rooms,p.use,Infinity).best)fail('未通过自动排课规则校验，原稿已保留');
 const moved=plan.filter((x,i)=>p.plan[i].d!==x.d||p.plan[i].k!==x.k).length;
 return {next,moved};
}
module.exports=repairDraft;
