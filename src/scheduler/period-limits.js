'use strict';
// The identity of a period is its section and ordinal, never its clock time
// or user-facing label. Counts are shared across classes and joint tables.
function periodLimitRules({slotInfo,period,periods,allocation}){
 const limitBand=key=>key.startsWith('早读')?'早自习':key.startsWith('晚上')?'晚自习':'正课';
 function periodLimits(p){
  if(p.periodLimits!==undefined)return p.periodLimits;
  if(p.days.length!==12||!p.days.some((day,d)=>day.some((_,k)=>period(p,d,k)==='下午')))return [];
  return [{key:'下午1',type:'max',days:8}];
 }
 function combineLimits(tables){
  const rules=new Map();
  for(const p of tables)for(const r of periodLimits(p)){
   const id=r.key+r.type,prev=rules.get(id);
   if(!prev||(r.type==='max'?r.days<prev.days:r.days>prev.days))rules.set(id,{...r});
  }
  return [...rules.values()];
 }
 function limitTracker(tables){
  const rules=combineLimits(tables);
  if(!rules.length)return null;
  const targets=new Map(),definitions=new Map();
  for(const {key,type,days} of rules){
   const band=limitBand(key);
   if(!definitions.has(key))definitions.set(key,{key,band,index:periods.indexOf(band),label:key,min:0,max:Infinity});
   definitions.get(key)[type]=days;
  }
  const axes=tables.map(p=>{
   const counts=allocation(p);
   for(const q of p.tasks)if(q.t){
    if(!targets.has(q.t))targets.set(q.t,[0,0,0]);
    counts.get(q.id).forEach((n,i)=>targets.get(q.t)[i]+=n);
   }
   return slotInfo(p).map(day=>day.map(({key,label})=>{
    const def=definitions.get(key);
    if(def&&def.label===key)def.label=label;
    return {key,def,band:periods.indexOf(limitBand(key))};
   }));
  });
  const title=r=>r.key==='下午1'?'下午第一节'+(r.label===r.key?'':'（'+r.label+'）'):r.label;
  const message=(t,r,type)=>'教师 '+t+' 的'+title(r)+(type==='max'?'超过 '+r.max:'不足 '+r.min)+' 天，请调整'+r.band;
  function fresh(){
   const staff=new Map();
   let deficit=0;
   for(const [teacher,planned] of targets){
    const rows=new Map();
    for(const r of definitions.values()){
     rows.set(r.key,{...r,actual:0,visits:new Map()});
     if(planned[r.index])deficit+=r.min;
    }
    staff.set(teacher,{teacher,planned,taught:[0,0,0],rows});
   }
   function add(q,d,k,step){
    if(!q.t)return;
    const {taught,planned,rows}=staff.get(q.t);
    for(let h=0;h<q.b;h++){
     const slot=axes[q.i][d]?.[k+h];
     if(!slot)continue;
     taught[slot.band]+=step;
     if(!slot.def)continue;
     const row=rows.get(slot.key),old=row.visits.get(d)||0,n=old+step;
     if(n)row.visits.set(d,n);else row.visits.delete(d);
     if(!old||!n){
      if(planned[row.index]&&Math.min(row.actual,row.actual+step)<row.min)deficit-=step;
      row.actual+=step;
     }
    }
   }
   function can(q,d,k){
    if(!q.t)return true;
    for(let h=0;h<q.b;h++){
     const def=axes[q.i][d]?.[k+h]?.def;
     if(!def||def.max===Infinity)continue;
     const row=staff.get(q.t).rows.get(def.key);
     if(row.actual>=def.max&&!row.visits.has(d))return false;
    }
    return true;
   }
   function penalty(q,d,k){
    if(!q.t)return 0;
    let result=0;
    for(let h=0;h<q.b;h++){
     const def=axes[q.i][d]?.[k+h]?.def;
     if(!def?.min)continue;
     const row=staff.get(q.t).rows.get(def.key);
     if(!row.visits.has(d))result+=row.actual<row.min?-100000*(row.min-row.actual):20;
    }
    return result;
   }
   const active=(s,r)=>s.planned[r.index]||s.taught[r.index];
   const short=(s,r)=>active(s,r)&&s.taught[r.index]>=s.planned[r.index]&&r.actual<r.min;
   function errors(){
    const issues=[];
    for(const s of staff.values())for(const r of s.rows.values()){
     if(r.actual>r.max)issues.push(message(s.teacher,r,'max'));
     if(short(s,r))issues.push(message(s.teacher,r,'min'));
    }
    return issues;
   }
   // Evaluate the final exchange as a unit. A draft may still need lessons,
   // and a previously over-limit teacher can be corrected incrementally.
   function conflict(out,incoming){
    const affected=new Map();
    for(const x of [...out,...incoming])if(x?.q.t){
     const s=staff.get(x.q.t);
     if(!affected.has(s))affected.set(s,[...s.rows.values()].map(r=>[r,r.actual,short(s,r)]));
    }
    const apply=(xs,n)=>{for(const x of xs)if(x)add(x.q,x.d,x.k,n)};
    apply(out,-1);apply(incoming,1);
    let why='';
    for(const [s,rows] of affected)for(const [r,old,wasShort] of rows){
     if(r.actual>Math.max(old,r.max))why=message(s.teacher,r,'max');
     if(short(s,r)&&(!wasShort||r.actual<old))why=message(s.teacher,r,'min');
    }
    apply(incoming,-1);apply(out,1);
    return why;
   }
   function report(){
    const result=[];
    for(const s of staff.values())for(const {key,type,days} of rules){
     const row=s.rows.get(key);
     if(!active(s,row))continue;
     const {label,band,actual}=row,dates=[...row.visits.keys()].map(d=>d+1).sort((a,b)=>a-b);
     const violation=Math.max(0,type==='min'?days-actual:actual-days);
     const blocking=violation>0&&(type==='max'||short(s,row));
     result.push({key,label,band,type,days,teacher:s.teacher,actual,dates,violation,blocking,reason:blocking?message(s.teacher,row,type):''});
    }
    return result;
   }
   // Bound distinct possible dates from above, and mandatory uses from
   // below. A day may offer multiple clocks across joint tables.
   function preflight(open){
    const issues=[],groups=new Map();
    for(const [job,free] of open){
     if(!groups.has(job.q.t))groups.set(job.q.t,[]);
     groups.get(job.q.t).push({job,free});
    }
    for(const def of definitions.values()){
     if(def.min>def.max){issues.push(title(def)+' 的下限大于上限，请核对所选课表的节次限制');continue}
     const minimumSlots=new Set(),ordinarySlots=new Set();
     let demand=0,totalHours=0,allowed=0;
     for(const [t,group] of groups){
      const s=staff.get(t),r=s.rows.get(def.key);
      if(r.actual>r.max||short(s,r))continue;
      const left=r.max-r.actual,need=r.min-r.actual;
      const capped=group.reduce((n,{job})=>n+job.left,0)>left;
      if(need<=0&&!capped)continue;
      const dates=new Map(),ordinary=new Set();
      const targets=new Set(),alternatives=new Set();
      let mandatory=0,possible=0,hours=0,mustTeach=!!s.taught[r.index];
      for(const {job,free} of group){
       let others=0,eligible=0,outside=0;
       hours+=job.left*job.q.b;
       for(const x of free){
        let required=false,inBand=false;
        for(let h=0;h<x.q.b;h++){
         const id=x.d+'@'+x.list[h],slot=axes[x.q.i][x.d][x.k+h];
         if(slot.band===r.index)inBand=true;
         // One representative class per lesson gives a safe upper bound
         // even for combined classes and joint tables with different clocks.
         if(slot.key!==r.key||r.visits.has(x.d)){
          ordinary.add(id);
          if(capped)alternatives.add(id+'@'+x.q.groups[0]);
          continue;
         }
         if(need>0)targets.add(id+'@'+x.q.groups[0]);
         required=true;
         if(!dates.has(x.d))dates.set(x.d,new Set());
         dates.get(x.d).add(id);
        }
        if(!inBand)outside++;
        if(required)eligible++;else others++;
       }
       // Unclassified tasks in a joint search may land in another band.
       if(outside<job.left)mustTeach=true;
       mandatory+=Math.max(0,job.left-others);
       possible+=Math.min(job.left,eligible);
      }
      if(mustTeach&&need>0){
       if(need>Math.min(possible,dates.size))issues.push(message(t,r,'min')+'，可用日期不足，请核对锁定、禁排和计划');
       demand+=need;
       for(const id of targets)minimumSlots.add(id);
      }
      if(dates.size<=left)continue;
      const capacity=unique=>[...dates.values()].map(v=>unique?[...v].filter(id=>!ordinary.has(id)).length:v.size)
       .sort((a,b)=>b-a).slice(0,left).reduce((a,b)=>a+b,0);
      const cap=capacity(false);
      if(mandatory>cap||hours>ordinary.size+capacity(true))issues.push(message(t,r,'max')+'，请核对课时、锁定和禁排');
      if(capped){
       totalHours+=hours;allowed+=cap;
       for(const id of alternatives)ordinarySlots.add(id);
      }
     }
     if(demand>minimumSlots.size)issues.push(title(def)+' 下限要求还需 '+demand+' 个位置，最多可用 '+minimumSlots.size+' 个，请降低下限或调整锁定、禁排和计划');
     const required=totalHours-ordinarySlots.size;
     if(required>allowed)issues.push(title(def)+' 至少还需排 '+required+' 节，上限仅允许再排 '+allowed+' 节，请提高上限或调整锁定、禁排和计划');
    }
    return issues;
   }
   return {add,can,penalty,errors,report,conflict,preflight,fresh,get deficit(){return deficit}};
  }
  return fresh();
 }
 function limitReport(tables){
  const limits=limitTracker(tables);
  if(!limits)return [];
  tables.forEach((p,i)=>{
   const tasks=new Map(p.tasks.map(q=>[q.id,{i,t:q.t,b:q.b}]));
   for(const x of p.plan)if(tasks.has(x.id))limits.add(tasks.get(x.id),x.d,x.k,1);
  });
  return limits.report();
 }
 return {periodLimits,combineLimits,limitBand,limitTracker,limitReport};
}
if(typeof module!=='undefined')module.exports=periodLimitRules;
