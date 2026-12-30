'use strict';
function makeSolver({prepare:buildState,period,scoped,category,periods,allocation,readingReport,classBanIssues,coreSubject,nightOwner,nightRuns,eveningReport,nightNeighbors,eveningRepeats,teacherEvenings},matchClasses){
 // Old drafts remain readable. Every automatic path checks the hard rules
 // for its scope, including repairs, individual moves and final checks.
 const prepare=(tables,rooms,use,requireRest=true)=>buildState(tables,rooms,use,true,requireRest);
 function complete(tables,rooms,use,requireRest=true){
  const state=prepare(tables,rooms,use,requireRest);
  return !state.errors.length&&!state.missing.length;
 }
 // An optimistic capacity bound. Count distinct clock slots so the same
 // option in several classes doesn't increase a teacher's available time.
 // Two schools' first afternoon periods may fall at different times.
 function afternoonFits(midday,teacher,group,need){
  const row=midday.staff.get(teacher),left=midday.limit.afternoon-(row?.afternoon||0);
  if(need<=left||left<0)return true;
  const other=new Set(),byDay=Array.from({length:12},()=>new Set());
  let forced=0;
  for(const {job,free} of group){
   let ordinary=0;
   for(const x of free){
    if(!(midday.mark(x.q,x.d,x.k)&2))ordinary++;
    for(let h=0;h<x.list.length;h++){
     const key=x.d+'@'+x.list[h];
     if(midday.afternoonSlot(x.q,x.d,x.k+h))byDay[x.d].add(key);
     else other.add(key);
    }
   }
   forced+=Math.max(0,job.left-ordinary);
  }
  if(byDay.filter((day,d)=>day.size&&!row?.pm[d]).length<=left)return true;
  const capacity=skipOther=>{
   const slots=byDay.map(day=>skipOther?[...day].filter(t=>!other.has(t)).length:day.size);
   const booked=slots.reduce((n,v,d)=>n+(row?.pm[d]?v:0),0);
   return booked+slots.filter((_,d)=>!row?.pm[d]).sort((a,b)=>b-a).slice(0,left).reduce((n,v)=>n+v,0);
  };
  return forced<=capacity(false)&&need<=other.size+capacity(true);
 }
 // Remove a half-day from consideration only if reserving it would leave
 // too few options for a task or too few distinct slots for the teacher.
 function restOptions(rest,open,errors){
  const choices=new Map(),groups=new Map();
  if(!rest)return choices;
  for(const [job,free] of open){
   const t=job.q.t;
   if(!t||!free.length)continue;
   if(!groups.has(t))groups.set(t,[]);
   groups.get(t).push({job,free});
  }
  for(const [teacher,group] of groups){
   const need=group.reduce((n,{job})=>n+job.left*job.q.b,0);
   if(!afternoonFits(rest.midday,teacher,group,need)){
    errors.push('教师 '+teacher+' 在下午第一节最多排 '+rest.midday.limit.afternoon+' 天的限制下可用位置不足，请核对课时、锁定和禁排。');
    continue;
   }
   const row=rest.staff.get(teacher),empty=row.calendar&~row.busy;
   if(!empty)continue; // No regular tasks, or already blocked by locks.
   const halves=[];
   for(let bits=empty;bits;bits&=bits-1)halves.push(bits&-bits);
   if(need<halves.length)continue;
   const slots=new Map();
   let possible=empty,touched=0;
   for(const {job,free} of group){
    const counts=new Map();
    for(const x of free){
     const bits=rest.mask(x);
     touched|=bits;
     for(let m=bits&possible;m;m&=m-1){
      const bit=m&-m,n=(counts.get(bit)||0)+1;
      counts.set(bit,n);
      if(free.length-n<job.left)possible&=~bit;
     }
     for(const time of x.list){
      const key=x.d+'@'+time;
      slots.set(key,slots.has(key)?slots.get(key)&bits:bits);
     }
    }
   }
   // An existing ban may already guarantee a half-day off.
   if(empty&~touched)continue;
   const options=[];
   for(const bit of halves)if(possible&bit){
    let loss=0;
    for(const bits of slots.values())if(bits&bit)loss++;
    if(slots.size-loss>=need)options.push({bit,loss});
   }
   if(!options.length){
    errors.push('教师 '+teacher+' 无法留出半天调休，请核对 12 天内的课时、锁定和禁排。');
    continue;
   }
   const mask=options.reduce((n,x)=>n|x.bit,0);
   choices.set(teacher,options.sort((a,b)=>a.loss-b.loss));
   for(const {job} of group){
    job.rest=row;
    job.halves=mask;
    for(const x of job.opts)x.halves=rest.mask(x);
   }
  }
  return choices;
 }
 // Compare complete schedules lexicographically. Spacing cannot buy a
 // better result at the expense of a pair, even on very large timetables.
 function nightRank(input){
  const tables=Array.isArray(input)?input:[input];
  const score=[0,0,0,0,0,0,0,0];
  for(const table of tables){
   score[2]+=eveningRepeats(table).length;
   for(const g of eveningReport(table)){
    const lost=Math.max(0,Math.floor(g.n/2)-g.pairs);
    score[0]+=lost;
    if(g.even)score[1]+=lost;
    score[6]+=g.pairs-g.aligned;
    score[7]+=g.pairs-g.same;
   }
  }
  // A teacher needs at least one evening per four periods, and one
  // per two periods of the largest class. Neither bound is a quota.
  for(const {classes,total,days,full,over} of teacherEvenings(tables)){
   const largest=Math.max(...classes.values());
   const minimum=Math.max(Math.ceil(total/4),Math.ceil(largest/2));
   const possible=Math.min(Math.floor(total/4),Math.floor((total-largest)/2));
   score[3]+=over;
   score[4]+=Math.max(0,days.size-minimum);
   score[5]+=possible-full;
  }
  return score;
 }
 function betterNight(a,b){
  const i=a.findIndex((v,i)=>v!==b[i]);
  return i>=0&&a[i]<b[i];
 }
 // Optimize only within each class and time band. A swap can change
 // the order of a day without changing the weekly subject totals.
 function compact(tables,rooms,use,end,report,requireRest){
  const state=prepare(tables,rooms,use,requireRest);
  if(state.errors.length||state.missing.length)return;
  const protectedItems=new Set(),classes=new Map(),bands=tables.map(p=>p.days.map((day,d)=>day.map((_,k)=>period(p,d,k))));
  const sizes=tables.map(p=>p.days.reduce((n,day)=>n+day.length,0));
  const total=state.items.reduce((n,x)=>n+x.q.b,0);
  const fixedDays=new Map();
  const fixedEvenings=new Map();
  const visits=new Map();
  function countNight(q,d,step){
   if(!q.t)return;
   if(!visits.has(q.t))visits.set(q.t,new Int32Array(state.used.length));
   visits.get(q.t)[d]+=step;
  }
  // Never open an extra night just to complete four periods elsewhere.
  // Use the real timetable for the final two-class check in nightRank.
  const burden=n=>n===0?0:n===4?9:10+100*Math.max(0,n-4);
  function saving(t,d,e){
   if(!t)return 0;
   const counts=visits.get(t),a=counts[d],b=counts[e];
   return burden(a)+burden(b)-burden(a-2)-burden(b+2);
  }
  const even=tables.map((t,i)=>new Set(bands[i].some(day=>day.includes('晚上'))?
   eveningReport(t).filter(g=>g.even).map(g=>JSON.stringify([g.c,g.t])):[]));
  for(const q of state.tasks)q.core=coreSubject(q.s);
  for(const x of state.items){
   const {q}=x,p=tables[q.i];
   for(let k=x.k;k<x.k+q.b;k++)if(bands[q.i][x.d][k]==='晚上')countNight(q,x.d,1);
   if(sizes[q.i]>1500)continue;
   if(q.groups.length!==1||q.b!==1){
    for(let k=x.k;k<x.k+q.b;k++)if(bands[q.i][x.d][k]==='晚上')for(const c of q.groups){
     const key=JSON.stringify([q.i,c]);
     if(!fixedEvenings.has(key))fixedEvenings.set(key,[]);
     fixedEvenings.get(key).push({q,d:x.d,k,lock:true});
    }
    // A combined class or a multi-period block contributes to coverage,
    // even though it cannot participate in a single-slot exchange.
    if(q.core&&bands[q.i][x.d].slice(x.k,x.k+q.b).some(v=>v==='上午'||v==='下午')){
     for(const c of q.groups){
      const key=JSON.stringify([q.i,c,x.d]);
      if(!fixedDays.has(key))fixedDays.set(key,new Set());
      fixedDays.get(key).add(q.core);
     }
    }
    continue;
   }
   if(x.lock||p.autoRules?.pairs?.some(pair=>pair.some(a=>a.c===q.c&&a.s===q.s)))protectedItems.add(x);
   const id=JSON.stringify([q.i,q.c]);
   if(!classes.has(id))classes.set(id,{p,i:q.i,entries:[]});
   classes.get(id).entries.push(x);
  }
  let changes=0;
  for(const {p,i,entries} of classes.values()){
   if(Date.now()>=end)break;
   const classKey=JSON.stringify([i,entries[0].q.c]);
   if(entries.length===1&&!fixedDays.size&&!fixedEvenings.has(classKey)&&!state.rest?.midday.priority(entries[0]))continue;
   const rows=p.days.map(day=>Array(day.length).fill(null));
   for(const x of entries)rows[x.d][x.k]=x;
   for(const x of fixedEvenings.get(classKey)||[]){rows[x.d][x.k]=x;protectedItems.add(x)}
   const priority=new Set(entries.filter(x=>even[i].has(JSON.stringify([x.q.c,x.q.t]))).map(x=>x.q.t));
   const parts=bands[i];
   const fixed=rows.map((_,d)=>fixedDays.get(JSON.stringify([i,entries[0].q.c,d])));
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
    const identity=x=>x&&(night?nightOwner(x.q):x.q.s);
    const neighbors=(d,k)=>[k-1,k+1].filter(j=>parts[d][j]===parts[d][k]);
    const partner=keys.map(ks=>{
     const peers=[];
     for(let i=1;i<ks.length;i++)if(ks[i]===ks[i-1]+1){
      peers[ks[i]]=ks[i-1];peers[ks[i-1]]=ks[i];i++;
     }
     return peers;
    });
    // One extra covered subject-day outranks all spacing changes on the
    // at most three days touched by an exchange (max 48 slots per day).
    const repeatCost=1000000;
    const hasSubject=(d,s,except)=>fixed[d]?.has(s)||keys[d].some(k=>rows[d][k]!==except&&rows[d][k]?.q.core===s);
    function score(d){
     const row=rows[d],ks=keys[d];
     let cost=0;
     if(night){
      const daily=new Map();
      for(const k of ks)if(row[k])for(const key of row[k].q.nightKeys){
       const count=(daily.get(key)||0)+1;
       if(count>2)return Infinity;
       daily.set(key,count);
      }
      nightRuns(ks,row,(x,y,aligned)=>{
       if(!y)cost+=1000000+(priority.has(x.q.t)?1000:0);
       else cost+=(aligned?0:5)+(x.q.s===y.q.s?0:1);
      });
      return cost;
     }
     const seen=new Set(fixed[d]);
     for(let a=0;a<ks.length;a++){
      const k=ks[a],s=row[k]?.q.s;
      if(!s)continue;
      const core=row[k].q.core;
      if(core){
       if(seen.has(core))cost+=repeatCost;
       seen.add(core);
      }
      for(let b=0;b<a;b++){
       const j=ks[b];
       if(s===row[j]?.q.s)cost+=k===j+1&&parts[d][k]===parts[d][j]?1:50;
      }
     }
     return cost;
    }
    const scores=keys.map((_,d)=>score(d));
    const unplace=x=>{
     state.remove(x);
     if(night)countNight(x.q,x.d,-1);
    };
    const move=(x,d,k)=>{
     x.d=d;x.k=k;state.put(x);
     if(night)countNight(x.q,d,1);
    };
    function swap(a,b,c,cover=false,midday=false){
     const {d,k}=a,{d:e,k:h}=b,x=rows[d][k],y=rows[e][h];
     if(!x||protectedItems.has(x)||protectedItems.has(y)||identity(x)===identity(y)&&(!midday||x.q.t===y?.q.t))return false;
     const z=c?rows[c.d][c.k]:y;
     if(c&&(protectedItems.has(z)||identity(z)===identity(y)||identity(z)===identity(x)))return false;
     rows[d][k]=z;rows[e][h]=x;
     if(c)rows[c.d][c.k]=y;
     const third=c&&c.d!==d&&c.d!==e;
     const first=score(d),second=e===d?0:score(e),last=third?score(c.d):0;
     const gain=scores[d]+(e===d?0:scores[e])+(third?scores[c.d]:0)-first-second-last;
     if(gain>(cover?repeatCost/2:midday?-repeatCost/2:0)){
      const skip=new Set([x,y,z]);
      const moves=[{q:x.q,d:e,k:h}];
      if(z)moves.push({q:z.q,d,k});
      if(c&&y)moves.push({q:y.q,...c});
      const load=!night&&state.rest?.assess(skip,moves);
      if(!load?.reason&&(midday?load.gain>0:!load||load.gain>=0)&&!moves.some(v=>state.check(v,skip))){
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
      const s=identity(x);
      if(!night&&x.q.core&&hasSubject(d,x.q.core,x)){
       const targets=keys.map((ks,e)=>e!==d&&ks.length&&!hasSubject(e,x.q.core));
       if(targets.some(Boolean)){
        report('优化正课每日覆盖',total,x.q,{feasible:true});
        if(slots.some(b=>targets[b.d]&&swap(a,b,null,true)))continue;
        // Move a blocking lesson via a third slot when both teachers
        // cannot exchange directly. Skip blocked destination days early.
        let moved=false;
        for(const b of slots){
         if(Date.now()>=end)break;
         if(!targets[b.d])continue;
         const y=rows[b.d][b.k];
         if(!y||protectedItems.has(y)||state.check({q:x.q,...b},new Set([y])))continue;
         if(slots.some(c=>c!==a&&c!==b&&swap(a,b,c,true))){moved=true;break}
        }
        if(moved)continue;
       }
      }
      if(night){
       if(identity(rows[d][partner[d][k]])===s)continue;
      }else if(!keys[d].some(h=>rows[d][h]?.q.s===s&&h!==k&&(Math.abs(h-k)>1||parts[d][k]!==parts[d][h])))continue;
      report(night?'晚自习连排':'同科连排',total,x.q,{feasible:true});
      // Reorder the same day first, then consider other days.
      if(keys[d].some(h=>swap(a,{d,k:h})))continue;
      if(slots.some(b=>b.d!==d&&(!night||neighbors(b.d,b.k).some(j=>identity(rows[b.d][j])===s))&&swap(a,b)))continue;
      // If a direct exchange blocks a teacher, try moving the displaced
      // lesson through a third slot. The destination must complete a pair.
      for(const b of slots){
       if(Date.now()>=end)break;
       const {d:e,k:h}=b,y=rows[e][h];
       if(!y||identity(y)===s||protectedItems.has(y))continue;
       if(!neighbors(e,h).some(j=>identity(rows[e][j])===s&&rows[e][j]!==x))continue;
       if(state.check({q:x.q,d:e,k:h},new Set([y])))continue;
       if(slots.some(c=>c!==a&&c!==b&&swap(a,b,c)))break;
      }
     }
     if(changes===before||Date.now()>=end)break;
    }
    // The old timetable may be complete and well spread, yet still have
    // too many lunch-time lessons. Move these independently of repeats.
    const noon=state.rest?.midday;
    if(!night&&requireRest&&noon?.excess){
     for(const a of slots){
      if(!noon.excess||Date.now()>=end)break;
      const x=rows[a.d][a.k];
      if(!x||protectedItems.has(x)||!noon.priority(x))continue;
      report('优化上午第四节与下午第一节',total,x.q,{feasible:true});
      if(keys[a.d].some(k=>swap(a,{d:a.d,k},null,false,true)))continue;
      slots.some(b=>b.d!==a.d&&swap(a,b,null,false,true));
     }
    }
    if(!night||rows.length<2)continue;
    // A single-slot swap cannot move a completed pair without breaking
    // it. Exchange entire runs of equal length (or use a vacant interval).
    const near=rows.map((_,d)=>nightNeighbors(d,rows.length));
    const subjects=d=>new Set(keys[d].map(k=>rows[d][k]?.q.nightSubject).filter(Boolean));
    const calendar=rows.map((_,d)=>subjects(d));
    function overlap(d,except){
     let count=0;
     for(const e of near[d])if(e!==except)for(const s of calendar[d])if(calendar[e].has(s))count++;
     return count;
    }
    function exchange(a,b){
     const d=a.d,e=b.d;
     if(d===e||a.ks.length!==b.ks.length)return false;
     const benefit=a.ks.length===2&&a.t!==b.t?saving(a.t,d,e)+saving(b.t,e,d):0;
     if(!a.repeat&&benefit<=0)return false;
     const left=a.ks.map(k=>rows[d][k]),right=b.ks.map(k=>rows[e][k]);
     const before=overlap(d)+overlap(e,d);
     function assign(xs,ys){
      a.ks.forEach((k,j)=>rows[d][k]=xs[j]);
      b.ks.forEach((k,j)=>rows[e][k]=ys[j]);
      calendar[d]=subjects(d);calendar[e]=subjects(e);
     }
     assign(right,left);
     const after=overlap(d)+overlap(e,d);
     if((after<before||after===before&&benefit>0)&&Number.isFinite(score(d)+score(e))){
      const skip=new Set([...left,...right]);
      const fits=(xs,to)=>xs.every((x,j)=>!x||!state.check({q:x.q,d:to.d,k:to.ks[j]},skip));
      if(fits(left,b)&&fits(right,a)){
       for(const x of skip)if(x)unplace(x);
       left.forEach((x,j)=>move(x,e,b.ks[j]));
       right.forEach((x,j)=>{if(x)move(x,d,a.ks[j])});
       changes++;return true;
      }
     }
     assign(left,right);
     return false;
    }
    while(Date.now()<end){
     const sources=[],targets=[];
     keys.forEach((ks,d)=>{
      const row=rows[d];
      nightRuns(ks,row,(x,y)=>{
       if(protectedItems.has(x)||protectedItems.has(y))return;
       const repeat=near[d].some(e=>calendar[e].has(x.q.nightSubject)||y&&calendar[e].has(y.q.nightSubject));
       const unit={d,ks:y?[x.k,y.k]:[x.k],t:x.q.t,repeat};
       targets.push(unit);
       if(repeat||y&&unit.t&&visits.get(unit.t)[d]!==4)sources.push(unit);
      });
      for(const k of ks)if(!row[k]){
       targets.push({d,ks:[k]});
       if(parts[d][k+1]==='晚上'&&!row[k+1])targets.push({d,ks:[k,k+1]});
      }
     });
     if(!sources.length)break;
     sources.sort((a,b)=>Number(b.repeat)-Number(a.repeat));
     report(sources[0].repeat?'优化晚自习学科间隔':'集中教师晚自习',total,rows[sources[0].d][sources[0].ks[0]].q,{feasible:true});
     if(!sources.some(a=>Date.now()<end&&targets.some(b=>exchange(a,b))))break;
    }
   }
  }
  if(!changes)return;
  const output=tables.map(p=>({...p,plan:[]}));
  for(const {q,d,k,lock} of state.items)output[q.i].plan.push({id:q.id,d,k,lock:!!lock});
  if(!complete(output,rooms,use,requireRest))return;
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
   const result=search([table],rooms,use,ms,progress,{requireRest:scope==='正课'});
   if(result.best){
    const plan=[...keep,...result.best[0].plan.filter(x=>!ids.has(x.id))];
    result.best=[{...original,plan}];
   }
   return result;
  }
  // Disjoint time bands use the same inputs as three independent runs.
  // Only the completed, jointly verified plan leaves this function.
  if(tables.length===1){
   const p=tables[0],bands=new Set(p.days.flatMap((day,d)=>day.map((_,k)=>category(p,d,k))));
   if(bands.size>1)return sequential(p,rooms,use,ms,progress);
  }
  return search(tables,rooms,use,ms,progress);
 }
 function sequential(p,rooms,use,ms,progress){
  const start=Date.now(),end=start+ms,total=p.tasks.reduce((n,q)=>n+q.n,0);
  const errors=classBanIssues(p);
  if(errors.length)return {errors};
  const dict=new Map(p.tasks.map(q=>[q.id,q]));
  // A block spanning two bands is reserved in both subproblems but
  // appears only once, with its original lock state, in the final plan.
  const plan=p.plan.filter(x=>{
   const q=dict.get(x.id);
   return !q.period&&q.b>1&&p.days[x.d].slice(x.k,x.k+q.b).some((_,h)=>category(p,x.d,x.k+h)!==category(p,x.d,x.k));
  });
  const phases=[];
  for(const band of periods){
   let part;
   try{part=scoped(p,band,true)}catch(e){return {errors:[band+'：'+e.message]}}
   const tasks=part.table.tasks.filter(q=>!part.ids.has(q.id));
   if(tasks.length)phases.push({band,...part,size:tasks.reduce((n,q)=>n+q.n,0)});
  }
  let done=plan.reduce((n,x)=>n+dict.get(x.id).b,0),peak=done,changes=0,nodes=0,attempt=0;
  const elapsed=()=>Date.now()-start;
  for(const [index,{table,ids,band,size}] of phases.entries()){
   const reserved=table.tasks.reduce((n,q)=>n+(ids.has(q.id)?q.n:0),0);
   const emit=v=>{
    const placed=done+Math.max(0,v.placed-reserved);
    peak=Math.max(peak,placed);
    progress({...v,stage:v.stage==='复核通过'?'时段复核通过':v.stage,band,phase:index+1,phases:phases.length,
     placed,peak,total,elapsed:elapsed()});
   };
   const remaining=end-Date.now();
   if(remaining<=0)return {errors:[band+'：时间已到，尚未完成全部时段']};
   // A hard search can use the remaining deadline. Limit optional
   // polishing so later bands still get time to build a solution.
   const polishUntil=index===phases.length-1?end:Date.now()+remaining*size/(total-done);
   const r=search([table],rooms,use,remaining,emit,{large:total>=80,polishUntil,requireRest:band==='正课'});
   if(!r.best)return {errors:r.errors.map(s=>band+'：'+s)};
   for(const x of r.best[0].plan)if(!ids.has(x.id))plan.push(x);
   done+=size;changes+=r.changes||0;nodes+=r.nodes||0;attempt+=r.attempt||0;
  }
  const best=[{...p,plan}];
  progress({stage:'全表复核',total,placed:done,peak,elapsed:elapsed()});
  const check=search(best,rooms,use,0,()=>{},{verifyOnly:true});
  if(check.errors.length)return {errors:check.errors};
  const duration=elapsed();
  progress({stage:'复核通过',total,placed:total,peak:total,elapsed:duration,feasible:true,changes});
  return {best,errors:[],elapsed:duration,firstMs:duration,changes,nodes,attempt};
 }
 function search(tables,rooms,use,ms,progress,options={}){
  const {verifyOnly,large,polishUntil=Infinity,requireRest=true}=options;
  // Keep unclassified platform assignments in their original time bands.
  if(tables.some(p=>p.readingDays?.length&&p.tasks.some(q=>!q.hours&&!q.period&&q.b===1))){
   const inputs=tables.map(p=>{
    if(!p.readingDays?.length)return p;
    const counts=allocation(p);
    return {...p,tasks:p.tasks.map(q=>q.hours||q.period||q.b!==1?q:{...q,hours:counts.get(q.id)})};
   });
   const result=search(inputs,rooms,use,ms,progress,options);
   if(result.best)result.best=result.best.map((v,i)=>({...tables[i],plan:v.plan}));
   return result;
  }
  const start=Date.now(), end=start+ms,optEnd=Math.min(end,polishUntil);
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
  const base=verifyOnly?tables:tables.map(p=>({...p,plan:p.plan.filter(x=>x.lock)}));
  const {tasks,counts,errors,missing,choices,check,put,remove,used,actual,rest}=prepare(base,rooms,use,requireRest&&verifyOnly===true);
  if(requireRest&&rest&&!verifyOnly){
   for(const reason of rest.errors())errors.push(reason+'。请先核对锁定课或跨时段连排的位置。');
  }
  const midday=requireRest?rest?.midday:null;
  const locked=tasks.reduce((n,q)=>n+counts.get(q),0);
  const jobs=verifyOnly?[]:tasks.flatMap(q=>{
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
  for(const rule of constraints)if(!satisfied(rule))errors.push((verifyOnly?'全表':'锁定安排')+'不满足连排或同步要求 · '+rule.groups[0][0].name);
  if(verifyOnly)return {errors:[...errors,...missing]};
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
  const nightDemand=new Map(),open=new Map();
  for(const j of jobs){
   const free=j.opts.filter(x=>!check(x)),q=j.q;
   if(requireRest&&rest&&q.t)open.set(j,free);
   if(free.length<j.left)errors.push(q.name+' 可用位置不足，请检查锁定、场地或禁排');
   if(!j.opts.length||!j.opts.every(x=>x.list.every((_,h)=>period(base[q.i],x.d,x.k+h)==='晚上')))continue;
   for(const c of q.groups)for(const what of q.nightKeys){
    const key=JSON.stringify([c,what]);
    if(!nightDemand.has(key))nightDemand.set(key,{c,what,n:0,days:new Map()});
    const demand=nightDemand.get(key);
    demand.n+=j.left*q.b;
    for(const x of free){
     if(!demand.days.has(x.d))demand.days.set(x.d,new Set());
     for(const t of x.list)demand.days.get(x.d).add(t);
    }
   }
  }
  for(const {c,what,n,days} of nightDemand.values()){
   let capacity=0;
   for(const [d,slots] of days){
    let left=2;
    for(const y of used[d])if(y.q.groups.includes(c)&&y.q.nightKeys.includes(what))
     left-=y.list.filter((_,h)=>period(base[y.q.i],d,y.k+h)==='晚上').length;
    capacity+=Math.min(slots.size,Math.max(0,left));
   }
   if(n>capacity)errors.push(c+' · '+what+' 晚自习每晚最多 2 节，待排 '+n+' 节，仅剩 '+capacity+' 个可用位置，请核对计划、锁定和禁排。');
  }
  const restChoices=restOptions(requireRest&&rest,open,errors);
  if(errors.length)return {errors};
  if(Date.now()>=end)return {errors:['时间已到，尚未找到合格方案，可增加时间重试']};
  report('排课',locked,jobs[0]?.q,{},true);
  const nightOnly=tables.length===1&&(tasks.every(q=>q.period==='晚自习')||
   tables[0].days.every((day,d)=>day.every((_,k)=>period(tables[0],d,k)==='晚上')));
  // Large, fully populated imported timetables can often be repaired with
  // single-class swaps. No mutation reaches the input or the fallback search.
  function repair(){
   if(tables.length!==1||(!nightOnly&&tables[0].plan.length<100)||tasks.some(q=>q.b!==1||q.groups.length!==1))return;
   const p=tables[0],dict=new Map(tasks.map(q=>[q.id,q]));
   const plan=p.plan.map(x=>({...x})),state=prepare([{...p,plan}],rooms,use,requireRest);
   if(state.missing.length||plan.length!==tasks.reduce((n,q)=>n+q.n,0))return;
   if(requireRest&&state.rest?.errors().length)return;
   const items=state.items;
   for(const x of items)x.q=dict.get(x.q.id);
   const movable=items.filter(x=>!x.lock);
   const days=state.used;
   const valid=x=>!state.check(x,new Set([x]))&&(!requireRest||!state.rest?.errors().length);
   const place=(x,d,k)=>{
    state.remove(x);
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
     for(let trial=0;!nightOnly&&trial<80&&movable.length&&Date.now()<Math.min(limit,optEnd);trial++){
      const a=movable[Math.floor(Math.random()*movable.length)];
      const pool=movable.filter(b=>b.q.c===a.q.c&&a.q!==b.q);
      const b=pool[Math.floor(Math.random()*pool.length)];
      if(!b||a.d===b.d&&a.k===b.k)continue;
      const before=penalty(a)+penalty(b),excess=state.rest?.midday.excess;
      swap(a,b);
      if(state.rest?.midday.excess>excess||penalty(a)+penalty(b)>before||!valid(a)||!valid(b)||constraints.some(r=>!satisfied(r,days)))swap(a,b);
      else if(trial>8)break;
     }
     const out=[{...p,plan:items.map((x,i)=>({...plan[i],d:x.d,k:x.k}))}];
     if(complete(out,rooms,use,requireRest))return {best:out,errors:[],elapsed:Date.now()-start,nodes:steps};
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
  function polish(result){
   const improved=Date.now()<optEnd&&compact(result.best,rooms,use,optEnd,report,requireRest);
   if(improved){
    // Recheck hard synchronized and consecutive-period requirements using
    // the original task identities, including locks and multi-slot items.
    const dict=new Map(tasks.map(q=>[JSON.stringify([q.i,q.id]),q]));
    const days=used.map(()=>[]);
    improved.output.forEach((p,i)=>p.plan.forEach(x=>days[x.d].push({...x,q:dict.get(JSON.stringify([i,x.id]))})));
    // Local reordering can improve alignment while spoiling a gap.
    // Retain the better complete evening plan in that case.
    if(constraints.every(r=>satisfied(r,days))&&
       (!nightOnly||!betterNight(nightRank(result.best[0]),nightRank(improved.output[0])))){
     result.best=improved.output;
     result.changes=(result.changes||0)+improved.changes;
    }
   }
   return result;
  }
  function finish(result,alternatives=[]){
   if(!result.best)return result;
   polish(result);
   // A raw candidate with more adjacent nights can sometimes fix all of
   // them by exchanging intact pairs. Compare again after those exchanges.
   if(alternatives.length){
    let rank=nightRank(result.best);
    for(const plan of alternatives){
     if(Date.now()>=optEnd||rank.every(v=>v===0))break;
     const other=polish({best:[{...tables[0],plan}],changes:0});
     const next=nightRank(other.best);
     if(betterNight(next,rank)){
      rank=next;result.best=other.best;result.changes=other.changes;
     }
    }
   }
   result.elapsed=Date.now()-start;
   report('复核通过',total,null,{feasible:true,changes:result.changes},true);
   return result;
  }
  const repaired=repair();
  const existing=repaired&&nightOnly?nightRank(repaired.best[0]):null;
  if(repaired&&(!nightOnly||existing.every(v=>v===0)))return finish(repaired);
  if(matchClasses&&tables.length===1&&(nightOnly||large||total>=80||restChoices.size)&&jobs.length&&Date.now()<end){
   const p=tables[0],dict=new Map(tasks.map(q=>[q.id,q]));
   const validate=plan=>{
    const s=prepare([{...p,plan}],rooms,use,requireRest);
    if(s.errors.length||s.missing.length)return false;
    for(const x of s.items)x.q=dict.get(x.q.id);
    return constraints.every(r=>satisfied(r,s.used));
   };
   const result=matchClasses({table:p,rooms,use,tasks,jobs,constraints,restChoices,makeMidday:midday&&rest.makeMidday,period,coreSubject,nightOwner,nightNeighbors,nightOnly,nightRank,betterNight,deadline:Date.now()+(end-Date.now())*0.7,optEnd,report,validate});
   if(result){
    const {plan,firstAt,changes,attempt,alternatives=[]}=result;
    if(existing&&!betterNight(result.rank,existing))return finish(repaired,[plan,...alternatives]);
    if(existing)alternatives.push(repaired.best[0].plan);
    return finish({best:[{...p,plan}],errors:[],elapsed:Date.now()-start,firstMs:firstAt-start,changes,attempt},alternatives);
   }
  }
  if(repaired)return finish(repaired);
  let best=null,score=Infinity,nodes=0,deep=0,placed=locked,firstMs,blocked='',timeout=false;
  const stack=[];
  for(const q of tasks)q.core=coreSubject(q.s);
  const includesNight=x=>x.list.some((_,h)=>period(base[x.q.i],x.d,x.k+h)==='晚上');
  const trackNights=jobs.some(j=>j.opts.some(includesNight));
  let bestRank;
  function cost(x){
   let v=midday?.penalty(x.q,x.d,x.k)||0;
   const core=x.q.core&&category(base[x.q.i],x.d,x.k)==='正课'?x.q.core:'';
   const evening=includesNight(x);
   let otherClassHours=0;
   const covered=new Set();
   if(x.q.nightSubject&&evening){
    for(const d of nightNeighbors(x.d,base[x.q.i].days.length)){
     if(used[d].some(y=>y.q.i===x.q.i&&y.q.nightSubject===x.q.nightSubject&&
      y.q.groups.some(c=>x.q.groups.includes(c))&&includesNight(y)))v+=12;
    }
   }
   for(const y of used[x.d]){
    if(core&&y.q.core===core&&category(base[y.q.i],y.d,y.k)==='正课'){
     for(const c of y.q.groups)if(x.q.groups.includes(c))covered.add(c);
    }
    if((y.q.s===x.q.s||x.q.t&&x.q.t===y.q.t)&&y.q.groups.some(c=>x.q.groups.includes(c))){
     const part=period(base[x.q.i],x.d,x.k),other=period(base[y.q.i],y.d,y.k);
     const match=part==='晚上'?nightOwner(x.q)===nightOwner(y.q):y.q.s===x.q.s;
     if(match&&part===other){
      const adjacent=x.k+x.q.b===y.k||y.k+y.q.b===x.k;
      v+=adjacent?(part==='晚上'?-95:-14):60;
     }else if(match&&['上午','下午'].includes(part)&&['上午','下午'].includes(other))v+=60;
    }
    if(y.q.t===x.q.t){
     if(evening&&x.q.t&&includesNight(y)){
      if(!y.q.groups.some(c=>x.q.groups.includes(c)))otherClassHours+=y.q.b;
     }else if(!evening)v+=2;
    }
    if(y.q.groups.some(c=>x.q.groups.includes(c)))v++;
    for(const {groups} of byTask.get(x.q)||[]){
     if(groups.length===2){
      if(groups.some(g=>g.includes(y.q)&&!g.includes(x.q))&&x.k===y.k)v-=40;
     }else if(groups[0].includes(y.q)&&Math.abs(x.k-y.k)===1&&period(base[x.q.i],x.d,x.k)===period(base[x.q.i],y.d,y.k))v-=25;
    }
   }
   if(otherClassHours&&otherClassHours+x.q.b<=4)v-=otherClassHours===2?8:4;
   return v+covered.size*10000;
  }
  function dfs(sum){
   nodes++;
   if(Date.now()>=(best?optEnd:end)){timeout=true;return true}
   if(stack.length>deep)deep=stack.length;
   report(best?'优化':'回溯搜索',placed,stack.at(-1)?.q||jobs[0]?.q,{nodes,feasible:!!best});
   let j=null,options,slack=Infinity;
   for(const z of jobs){
    if(!z.left)continue;
    if(Date.now()>=end){timeout=true;return true}
    const free=[];
    for(let i=z.prev+1;i<z.opts.length;i++){
     const x=z.opts[i];
     if(z.rest&&!(z.halves&~(z.rest.busy|x.halves)))continue;
     if(midday&&!midday.can(x.q,x.d,x.k))continue;
     if(!check(x))free.push({x,i});
    }
    if(free.length<z.left){blocked=z.q.name;return false}
    if(free.length-z.left<slack){j=z;options=free;slack=free.length-z.left}
   }
   if(!j){
    if(trackNights||sum<score){
     const out=base.map(p=>({...p,plan:p.plan.slice()}));
     for(const {q,d,k} of stack)out[q.i].plan.push({id:q.id,d,k,lock:false});
     const rank=trackNights?nightRank(out):[];
     if(!bestRank||betterNight(rank,bestRank)||sum<score&&!betterNight(bestRank,rank)){
      if(!complete(out,rooms,use,requireRest))return false;
      bestRank=rank;best=out;score=sum;firstMs??=Date.now()-start;
     }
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
    placed-=x.q.b;stack.pop();remove(x);j.prev=prev;j.left++;
    if(stop)return true;
   }
   return false;
  }
  for(let r=0;r<12&&!timeout;r++){
   for(const j of jobs)for(let i=j.opts.length-1;i>0;i--){const k=Math.floor(Math.random()*(i+1));[j.opts[i],j.opts[k]]=[j.opts[k],j.opts[i]]}
   if(!dfs(0)||(score===0&&bestRank.every(v=>v===0))||!jobs.length)break;
  }
  return finish({best,score,nodes,firstMs,elapsed:Date.now()-start,errors:best?[]:[timeout?'时间已到，尚未找到合格方案，可增加时间重试':'当前规则下未找到可行方案',blocked&&'受阻任务：'+blocked].filter(Boolean)});
 }
 return solve;
}
if(typeof module!=='undefined')module.exports=core=>makeSolver(core,require('./matching'));
