'use strict';
// Single timetable with one class per single-period lesson. Match a class's
// occurrences to slots via augmenting paths, reserving cross-class constraints
// first. More general resources are handled by the main solver.
function matchClasses({table,use,tasks,jobs,constraints,restChoices,makeMidday,makeLimits,period,coreSubject,nightOwner,nightNeighbors,nightOnly,nightRank,betterNight,deadline,optEnd,report,validate}){
 if(tasks.some(q=>q.b!==1||q.groups.length!==1))return;
 const shared=table.mutex.length||tasks.some(q=>q.kids.length||use&&q.r);
 const mutex=new Map(tasks.map(q=>[q.t,table.mutex.filter(pair=>pair.includes(q.t)).flat().filter(t=>t!==q.t)]));
 const students=new Map(tasks.filter(q=>q.kids.length).map(q=>[q,new Set(q.kids)]));
 if(constraints.some(rule=>rule.groups.some(g=>g.length!==1)))return;
 const slots=[],index=table.days.map((day,d)=>day.map((_,k)=>{
  const id=slots.length;
  const part=period(table,d,k);
  const half=restChoices.size&&(part==='上午'||part==='下午')?1<<(2*d+Number(part==='下午')):0;
  slots.push({id,d,k,part,half});
  return id;
 }));
 if(slots.length>1500)return;
 const starts=new Set(),buddy=[];
 for(const day of index){
  let offset=0;
  for(const id of day){
   if(slots[id].part!=='晚上'){offset=0;continue}
   if(offset++%2===0&&slots[id+1]?.d===slots[id].d&&slots[id+1].part==='晚上'){
    starts.add(id);buddy[id]=id+1;buddy[id+1]=id;
   }
  }
 }
 const night=j=>j.ids.length&&j.ids.every(i=>slots[i].part==='晚上');
 const eveningSlots=index.map(day=>day.filter(i=>slots[i].part==='晚上'));
 const neighbors=table.days.map((_,d)=>nightNeighbors(d,table.days.length));
 const adjacent=i=>[buddy[i],i-1,i+1].filter((k,h,a)=>a.indexOf(k)===h&&slots[k]?.d===slots[i].d&&slots[k].part==='晚上');
 const dict=new Map(tasks.map(q=>[q.id,q]));
 // Count regular lessons by class and subject even for split teacher assignments.
 const distribution=new Map(),subjects=new Map();
 for(const q of tasks){
  const s=coreSubject(q.s),key=JSON.stringify([q.c,s]);
  if(s&&!subjects.has(key))subjects.set(key,{});
  distribution.set(q,s?subjects.get(key):q);
 }
 const original=new Map(tasks.map(q=>[q,new Set()]));
 for(const x of table.plan)original.get(dict.get(x.id)).add(index[x.d][x.k]);
 const pairs=constraints.filter(r=>r.groups.length===2).map(r=>r.groups.map(g=>g[0]));
 const doubles=new Map(constraints.filter(r=>r.n).map(r=>[r.groups[0][0],r.n]));
 const paired=new Set(pairs.flat());
 if(paired.size!==2*pairs.length)return;
 const rows=new Map();
 for(const j of jobs){
  if(!rows.has(j.q.c))rows.set(j.q.c,[]);
  const ids=j.opts.map(pos=>index[pos.d][pos.k]);
  rows.get(j.q.c).push({q:j.q,n:j.left,ids,allowed:new Set(ids),band:j.band});
 }
 const all=[...rows.values()].flat();
 const classes=[...rows.keys()];
 const choose=xs=>xs[Math.floor(Math.random()*xs.length)];
 const randomize=xs=>{
  for(let i=xs.length-1;i>0;i--){
   const j=Math.floor(Math.random()*(i+1));[xs[i],xs[j]]=[xs[j],xs[i]];
  }
  return xs;
 };
 const hours=new Map(),teacherKey=q=>JSON.stringify([q.c,nightOwner(q)]);
 if(nightOnly)for(const q of tasks)hours.set(teacherKey(q),(hours.get(teacherKey(q))||0)+q.n);
 const priority=q=>nightOnly&&q.t&&hours.get(teacherKey(q))%2===0;
 const finalists=[];
 let first,winner;
 for(let attempt=1;attempt<=42&&Date.now()<deadline;attempt++){
  if(winner&&(Date.now()>=optEnd||attempt>winner.attempt+10))break;
  const result=build(attempt);
  if(!result)continue;
  if(!nightOnly)return result;
  result.rank=nightRank({...table,plan:result.plan});
  const place=finalists.findIndex(x=>betterNight(result.rank,x.rank));
  finalists.splice(place<0?finalists.length:place,0,result);
  if(finalists.length>4)finalists.pop();
  if(!winner||betterNight(result.rank,winner.rank)){
   result.firstAt=winner?.firstAt??result.firstAt;
   winner=result;
   if(result.rank.every(v=>v===0))break;
  }
 }
 if(winner)return {...winner,alternatives:finalists.slice(1).map(x=>x.plan)};
 function build(attempt){
  const occupied=new Map(),daily=new Map(),entries=[],movable=new Map();
  const midday=makeMidday?.(),quota=makeLimits?.();
  // Reserve before matching so that augmenting paths, synchronized blocks
  // and later swaps all respect the same day off. Vary it across retries.
  const reserved=new Map();
  for(const [teacher,options] of restChoices){
   const pool=attempt===1?options.filter(v=>v.loss===options[0].loss):options;
   reserved.set(teacher,choose(pool).bit);
  }
  function resource(key){
   if(!occupied.has(key))occupied.set(key,new Set());
   return occupied.get(key);
  }
  function load(key){
   if(!daily.has(key))daily.set(key,new Int32Array(table.days.length));
   return daily.get(key);
  }
  const subjectLoad=q=>load(distribution.get(q));
  for(const job of all)job.left=job.n;
  const regular=i=>slots[i].part==='上午'||slots[i].part==='下午';
  const canAdd=(q,i)=>!quota||!q.t||quota.can(q,slots[i].d,slots[i].k);
  const quotaCost=(q,i)=>quota&&q.t?quota.penalty(q,slots[i].d,slots[i].k):0;
  function countSlot(q,i,step){
   const {d,k}=slots[i];
   if(q.t)quota?.add(q,d,k,step);
   if(!regular(i))return;
   subjectLoad(q)[d]+=step;
   if(q.t)midday?.add(q,d,k,step);
  }
  const classSet=q=>resource('c'+q.c);
  const staffSet=q=>q.t&&resource('t'+q.t);
  const occupants=shared?slots.map(()=>new Set()):null;
  const limits=new Map(),counters=new Map(),calendar=new Map(),nightStaff=new Map();
  // Only count evening assignments. Lessons earlier in the day do not
  // make a teacher available for an extra visit in the evening.
  for(const q of tasks)if(q.t&&!nightStaff.has(q.t))nightStaff.set(q.t,new Int32Array(table.days.length));
  function attendanceBonus(q,i,n){
   if(!q.t)return 0;
   const d=slots[i].d,load=nightStaff.get(q.t)[d];
   if(!load||load+n>4)return 0;
   if(n===2&&load===2){
    const row=eveningSlots[d],other=i===row[0]?2:i===row[2]?0:-1;
    if(other>=0&&staffSet(q).has(row[other])&&staffSet(q).has(row[other+1]))return 0.45;
   }
   return 0.25;
  }
  // Subject spacing is independent of who teaches each of its tasks.
  for(const q of tasks)if(q.nightSubject){
   const key=JSON.stringify([q.c,'间隔',q.nightSubject]);
   if(!counters.has(key))counters.set(key,new Int32Array(table.days.length));
   calendar.set(q,counters.get(key));
  }
  function repeat(q,d){
   const days=calendar.get(q);
   return !days||days[d]?0:neighbors[d].reduce((n,e)=>n+Number(days[e]>0),0);
  }
  for(const q of tasks)limits.set(q,q.nightKeys.map(key=>{
   const id=JSON.stringify([q.c,key]);
   if(!counters.has(id))counters.set(id,new Int32Array(table.days.length));
   return counters.get(id);
  }));
  const roomFor=(q,d,n)=>limits.get(q).every(v=>v[d]+n<=2);
  function available(q,i){
   if(slots[i].half&&reserved.get(q.t)===slots[i].half)return false;
   if(!canAdd(q,i))return false;
   if(slots[i].part==='晚上'&&!roomFor(q,slots[i].d,1))return false;
   if(q.t&&staffSet(q).has(i))return false;
   if(!shared)return true;
   for(const t of mutex.get(q.t))if(resource('t'+t).has(i))return false;
   if(!q.kids.length&&!(use&&q.room))return true;
   let size=Math.max(q.size||0,q.kids.length),classes=1;
   for(const other of occupants[i]){
    if(q.kids.length&&other.kids.some(id=>students.get(q).has(id)))return false;
    if(use&&q.room&&q.r===other.r){
     size+=Math.max(other.size,other.kids.length);classes++;
    }
   }
   return !(use&&q.room&&(classes>q.room.limit||size>q.room.cap));
  }
  const free=(j,i)=>j.left>0&&j.allowed.has(i)&&!classSet(j.q).has(i)&&available(j.q,i);
  function account(q,i,step){
   const d=slots[i].d;
   if(slots[i].part==='晚上'){
    if(q.t)nightStaff.get(q.t)[d]+=step;
    for(const counts of limits.get(q))counts[d]+=step;
    if(calendar.has(q))calendar.get(q)[d]+=step;
   }
   countSlot(q,i,step);
   if(shared){
    if(step>0)occupants[i].add(q);else occupants[i].delete(q);
   }
   if(q.t){
    load(q.t)[d]+=step;
    if(step>0)staffSet(q).add(i);else staffSet(q).delete(i);
   }
  }
  function place(q,i,job,lock=false){
   entries.push({q,i,job,lock});
   classSet(q).add(i);account(q,i,1);
  }
  function reserve(j,i,flexible=false){
   place(j.q,i,flexible?j:undefined);j.left--;
  }
  for(const x of table.plan)if(x.lock){
   const q=dict.get(x.id),i=index[x.d][x.k];
   if(!canAdd(q,i))return;
   place(q,i,null,true);
  }
  const samePart=(i,k)=>slots[k]&&slots[i].d===slots[k].d&&slots[i].part===slots[k].part;
  const penalty=(q,i,n=1)=>{
   const d=slots[i].d;
   let extra=quotaCost(q,i)+(n===2?quotaCost(q,i+1):0);
   if(slots[i].part==='晚上')return extra+40*(repeat(q,d)-attendanceBonus(q,i,n));
   const repeats=regular(i)?subjectLoad(q)[d]:0;
   // Double blocks stay in one part of the day, but their second slot
   // can be the fourth morning period.
   if(midday&&q.t&&regular(i))for(let h=0;h<n;h++)extra+=midday.penalty(q,d,slots[i+h].k);
   return extra+(repeats&&distribution.get(q)!==q?10000:0)+18*repeats+(q.t?2*load(q.t)[d]:0)-(original.get(q).has(i)?2:0);
  };
  function best(xs,cost){
   let score=Infinity,answer;
   for(const x of xs){
    const v=cost(x)+Math.random()*5;
    if(v<score){answer=x;score=v}
   }
   return answer;
  }
  // Allocate synchronized classes together, including their double periods.
  function block(group,n){
   for(let z=0;z<n;z++){
    if(group.some(j=>j.left<2))return false;
    const opts=group[0].ids.filter(i=>samePart(i,i+1)&&(slots[i].part!=='晚上'||group.every(j=>roomFor(j.q,slots[i].d,2)))&&group.every(j=>free(j,i)&&free(j,i+1)));
    const i=best(opts,x=>group.reduce((v,j)=>v+penalty(j.q,x,2),0)+(slots[x].part==='晚上'&&!starts.has(x)?8:0));
    if(i===undefined)return false;
    for(const j of group){reserve(j,i);reserve(j,i+1)}
   }
   return true;
  }
  for(const pair of pairs){
   const [small,large]=pair.slice().sort((a,b)=>a.n-b.n);
   if(small.t&&large.t===small.t||small.c===large.c)return;
   // Honor frozen synchronized times on either side before filling new pairs.
   const frozen=q=>entries.filter(x=>x.lock&&x.q===q).map(x=>x.i);
   const left=frozen(small),right=frozen(large);
   for(const i of left){
    if(right.includes(i))continue;
    const j=all.find(j=>j.q===large&&free(j,i));
    if(!j)return;
    reserve(j,i);
   }
   for(const i of right){
    if(left.includes(i))continue;
    const j=all.find(j=>j.q===small&&free(j,i));
    if(j)reserve(j,i);
   }
   let n=Math.max(doubles.get(small)||0,doubles.get(large)||0);
   if(nightOnly&&attempt<=32){
    for(const i of [...new Set([...left,...right])]){
     for(const pos of adjacent(i)){
      const a=all.find(j=>j.q===small&&free(j,pos)),b=all.find(j=>j.q===large&&free(j,pos));
      if(a&&b){reserve(a,pos);reserve(b,pos);break}
     }
    }
   }
   for(const j of all.filter(j=>j.q===small&&j.left).sort((a,b)=>b.left-a.left)){
    const other=all.find(v=>v.q===large&&v.band===j.band&&v.left>=j.left);
    if(!other)return;
    const normalDays=new Set(j.ids.filter(regular).map(i=>slots[i].d)).size;
    if(normalDays&&j.left>=2*n){
     const count=attempt<=12?Math.max(n,Math.min(Math.floor(j.left/2),j.left-normalDays)):n;
     if(count&&!block([j,other],count))return;
     n=0;
    }
    if(night(j)&&attempt<=36){
     while(j.left>=2&&block([j,other],1)){}
    }
    while(j.left){
     const i=best(j.ids.filter(i=>free(j,i)&&free(other,i)),i=>penalty(small,i)+penalty(large,i));
     if(i===undefined)return;
     reserve(j,i);reserve(other,i);
    }
   }
   if(n)return;
  }
  for(const [q,n] of doubles){
   if(paired.has(q))continue;
   const options=all.filter(j=>j.q===q&&j.left>=2*n).sort((a,b)=>b.left-a.left);
   if(!options.length||!block([options[0]],n))return;
  }
  // Other classes are fixed during this search. Place pairs as units and
  // backtrack over both positions together, tracking nightly capacity as
  // well as vacant slots. Only split a pair if an intact placement fails.
  function fillEvening(group){
   const units=[],odd=new Map(),open=new Map(),taken=classSet(group[0].q);
   for(const j of group)open.set(j,new Set(j.ids.filter(i=>free(j,i))));
   function unit(a,b,count){
    const choices=[];
    for(const i of open.get(a)){
     if(!b)choices.push({i,d:slots[i].d});
     else for(const k of [i+1,i-1]){
      if((a===b&&k<i)||!open.get(b).has(k)||slots[k].d!==slots[i].d)continue;
      choices.push({i,k,d:slots[i].d});
     }
    }
    randomize(choices);
    if(b)choices.sort((x,y)=>Number(buddy[y.i]===y.k)-Number(buddy[x.i]===x.k));
    const loads=limits.get(a.q).map(v=>[v,1]);
    if(b)for(const v of limits.get(b.q)){
     const prev=loads.find(x=>x[0]===v);
     if(prev)prev[1]++;else loads.push([v,1]);
    }
    const subjects=[...new Set([calendar.get(a.q),b&&calendar.get(b.q)].filter(Boolean))];
    units.push({a,b,left:count,choices,loads,subjects});
   }
   for(const j of group){
    if(j.left>=2)unit(j,j,Math.floor(j.left/2));
    if(j.left%2){
     const key=nightOwner(j.q);
     if(odd.has(key)){unit(odd.get(key),j,1);odd.delete(key)}
     else odd.set(key,j);
    }
   }
   for(const j of odd.values())unit(j,null,1);
   let budget,blocked;
   const chosen=[];
   function search(){
    if(--budget<0||Date.now()>=deadline)return false;
    let selected,options,slack=Infinity;
    for(const u of units){
     if(!u.left)continue;
     const free=u.choices.filter(x=>!taken.has(x.i)&&canAdd(u.a.q,x.i)&&
      (!u.b||!taken.has(x.k)&&canAdd(u.b.q,x.k))&&u.loads.every(([v,n])=>v[x.d]+n<=2));
     const available=u.b?new Set(free.map(x=>x.d)).size:free.length;
     if(available<u.left){if(u.b)blocked=u;return false}
     const delta=available-u.left;
     if(delta<slack||delta===slack&&free.length<options.length){selected=u;options=free;slack=delta}
    }
    if(!selected)return true;
    const {a,b,loads,subjects}=selected;
    // Prefer a gap only among placements of the same unit. A consecutive
    // night is always preferable to splitting a feasible double period.
    for(const opt of options){
     opt.cost=quotaCost(a.q,opt.i)+(b?quotaCost(b.q,opt.k):0)+
      repeat(a.q,opt.d)+(b&&a.q.nightSubject!==b.q.nightSubject?repeat(b.q,opt.d):0);
     if(!b&&buddy[opt.i]!==undefined&&!taken.has(buddy[opt.i]))opt.cost+=0.5;
    }
    if(b&&subjects.length&&selected.left>1){
     // Preserve as many separated dates as possible for the remaining pairs.
     const freeDays=new Set(options.filter(x=>!x.cost).map(x=>x.d));
     for(const opt of options)opt.cost+=neighbors[opt.d].filter(d=>freeDays.has(d)).length*0.1;
    }
    for(const opt of options)opt.cost-=attendanceBonus(a.q,b?Math.min(opt.i,opt.k):opt.i,b?2:1);
    options.sort((x,y)=>x.cost-y.cost);
    for(const {i,k,d} of options){
     selected.left--;taken.add(i);if(b)taken.add(k);
     for(const [v,n] of loads)v[d]+=n;
     for(const v of subjects)v[d]++;
     countSlot(a.q,i,1);if(b)countSlot(b.q,k,1);
     chosen.push([a,i]);if(b)chosen.push([b,k]);
     const found=search();
     countSlot(a.q,i,-1);if(b)countSlot(b.q,k,-1);
     for(const v of subjects)v[d]--;
     for(const [v,n] of loads)v[d]-=n;
     taken.delete(i);if(b)taken.delete(k);selected.left++;
     if(found)return true;
     chosen.pop();if(b)chosen.pop();
     if(budget<0||Date.now()>=deadline)return false;
    }
    return false;
   }
   for(;;){
    budget=120+2*group.reduce((n,j)=>n+j.left,0);
    blocked=null;
    if(search()){
     for(const [j,i] of chosen)reserve(j,i,true);
     return true;
    }
    if(Date.now()>=deadline)return false;
    const candidates=units.filter(u=>u.b&&u.left);
    if(!candidates.length)return false;
    const split=candidates.find(u=>new Set(u.choices.map(x=>x.d)).size<u.left)||
     candidates.sort((a,b)=>Number(!!priority(a.a.q))-Number(!!priority(b.a.q))||
     Number(b===blocked)-Number(a===blocked)||a.choices.length-b.choices.length)[0];
    split.left--;
    unit(split.a,null,1);unit(split.b,null,1);
   }
  }
  const order=randomize(classes.slice());
  if(first)order.unshift(...order.splice(order.indexOf(first),1));
  for(const c of order){
   if(Date.now()>=deadline)return;
   // First match whole evening pairs to adjacent slots (1–2, 3–4, ...).
   // Complete half-locked pairs before reserving new pairs. Later attempts
   // can release these preferences if an individual lesson needs that slot.
   if(nightOnly||attempt<=36){
    const evening=rows.get(c).filter(j=>night(j)&&j.left);
    if(nightOnly&&attempt<=32){
     const occupied=entries.filter(x=>x.q.c===c&&slots[x.i].part==='晚上');
     for(const x of occupied){
      for(const pos of adjacent(x.i)){
       const candidates=evening.filter(j=>nightOwner(j.q)===nightOwner(x.q)&&free(j,pos));
       const j=candidates.find(j=>j.q.s===x.q.s)||candidates[0];
       if(j){reserve(j,pos,true);break}
      }
     }
    }
    if(nightOnly){
     const group=evening.filter(j=>j.left);
     if(group.length){
      report('晚自习连排',entries.length,group[0].q,{attempt});
      if(!fillEvening(group)){first=c;return}
     }
     continue;
    }
    const requests=[],singles=[],leftovers=new Map();
    function addPair(a,b){
     const options=[];
     for(const i of starts){
      if(free(a,i)&&free(b,i+1))options.push({i,a,b});
      else if(a!==b&&free(b,i)&&free(a,i+1))options.push({i,a:b,b:a});
     }
     const same=nightOwner(a.q)===nightOwner(b.q);
     requests.push({options:randomize(options),order:same?(priority(a.q)?0:1):2});
    }
    for(const j of evening){
     for(let n=0;n<Math.floor(j.left/2);n++)addPair(j,j);
     if(j.left%2){
      const key=nightOwner(j.q);
      if(leftovers.has(key)){addPair(leftovers.get(key),j);leftovers.delete(key)}
      else leftovers.set(key,j);
     }
    }
    singles.push(...leftovers.values());
    randomize(singles);
    while(singles.length>=2)addPair(singles.pop(),singles.pop());
    const pairs=new Map(),visited=new Set();
    function allocate(options){
     const slot=options.find(v=>!pairs.has(v.i));
     if(slot){pairs.set(slot.i,{slot,options});return true}
     for(const slot of options){
      if(visited.has(slot.i))continue;
      visited.add(slot.i);
      if(allocate(pairs.get(slot.i).options)){pairs.set(slot.i,{slot,options});return true}
     }
     return false;
    }
    for(const {options} of requests.sort((a,b)=>a.order-b.order||a.options.length-b.options.length)){
     visited.clear();allocate(options);
    }
    for(const {slot:{i,a,b}} of pairs.values()){
     // The pair options are cached. Earlier reservations may have used up
     // this teacher's last day at the selected period. Match leftovers below.
     if(!free(a,i)||!free(b,i+1))continue;
     reserve(a,i,true);reserve(b,i+1,true);
    }
   }
   const group=rows.get(c).filter(j=>j.left);
   for(const j of group){
    const taken=classSet(j.q);
    j.open=j.ids.filter(i=>!taken.has(i)&&available(j.q,i));
   }
   group.sort((a,b)=>(a.open.length-a.left)-(b.open.length-b.left));
   const owner=new Map(),seen=new Set();
   function assign(j){
    // Prefer a free period. When all are taken, relocate an earlier
    // assignment along an alternating path within this class.
    const i=best(j.open.filter(x=>!owner.has(x)&&canAdd(j.q,x)),x=>penalty(j.q,x));
    if(i!==undefined){
     owner.set(i,j);countSlot(j.q,i,1);return true;
    }
    for(const x of j.open){
     if(seen.has(x))continue;
     const prev=owner.get(x);
     if(!prev||prev===j)continue;
     // The provisional owner map can span many lessons for one teacher.
     // Reserve the replacement before recursing, and undo a failed path.
     countSlot(prev.q,x,-1);
     if(canAdd(j.q,x)){
      seen.add(x);countSlot(j.q,x,1);
      if(assign(prev)){owner.set(x,j);return true}
      countSlot(j.q,x,-1);
     }
     countSlot(prev.q,x,1);
    }
    return false;
   }
   for(const j of group){
    report('排课',entries.length+owner.size,j.q,{attempt});
    randomize(j.open);
    for(let n=0;n<j.left;n++){
     seen.clear();
     if(!assign(j)){first=c;return}
    }
   }
   const list=[];
   for(const [i,j] of owner){
    countSlot(j.q,i,-1);
    place(j.q,i,j);
    if(!paired.has(j.q))list.push(entries.at(-1));
   }
   if(list.length>=2)movable.set(c,list);
  }
  // A minimum may still be short after another class took the preferred
  // times. Try a vacancy or a two-way exchange within this class and band.
  // Entries without a job are locked or reserved for a hard block.
  if(quota?.deficit){
   const byClass=new Map();
   for(const x of entries){
    if(!byClass.has(x.q.c))byClass.set(x.q.c,new Map());
    byClass.get(x.q.c).set(x.i,x);
   }
   const flexible=x=>x.job&&!paired.has(x.q);
   function improve(a,i,row){
    const old=a.i,b=row.get(i),before=quota.deficit;
    if(b&&(!flexible(b)||b.q.t===a.q.t||!b.job.allowed.has(old)))return false;
    account(a.q,old,-1);if(b)account(b.q,i,-1);
    if(available(a.q,i)){
     account(a.q,i,1);
     if(!b||available(b.q,old)){
      if(b)account(b.q,old,1);
      if(quota.deficit<before){
       if(b){b.i=old;row.set(old,b)}
       else{row.delete(old);classSet(a.q).delete(old);classSet(a.q).add(i)}
       a.i=i;row.set(i,a);
       return true;
      }
      if(b)account(b.q,old,-1);
     }
     account(a.q,i,-1);
    }
    account(a.q,old,1);if(b)account(b.q,i,1);
    return false;
   }
   for(let round=0;round<3&&quota.deficit;round++){
    const before=quota.deficit;
    for(const a of entries){
     if(!quota.deficit||Date.now()>=deadline)break;
     if(!a.q.t||!flexible(a))continue;
     const row=byClass.get(a.q.c),from=slots[a.i];
     const targets=a.job.ids.filter(i=>(from.part===slots[i].part||regular(a.i)&&regular(i))&&quotaCost(a.q,i)<0);
     if(!targets.length)continue;
     report('补足教师节次下限',entries.length,a.q,{attempt});
     if(!targets.some(i=>slots[i].d===from.d&&improve(a,i,row)))targets.some(i=>slots[i].d!==from.d&&improve(a,i,row));
    }
    if(quota.deficit>=before)break;
   }
  }
  if(quota?.errors().length)return;
  const plan=()=>entries.map(({q,i,lock})=>({id:q.id,d:slots[i].d,k:slots[i].k,lock}));
  report('复核',entries.length,null,{attempt},true);
  const initial=plan();
  if(!validate(initial))return;
  const firstAt=Date.now();
  if(nightOnly){
   // Per-teacher daily load smoothing would split completed pairs again.
   report('优化',entries.length,all[0]?.q,{attempt,feasible:true},attempt===1);
   return {plan:initial,firstAt,changes:0,attempt};
  }
  // Only accept swaps that reduce repeated subjects or teacher load
  // imbalance. Locked, synchronized and reserved double periods stay put.
  const pools=[...movable.values()];
  let changes=0;
  const iterations=Math.min(100000,entries.length*30);
  for(let z=0;pools.length&&z<iterations;z++){
   if(z%128===0&&Date.now()>=Math.min(deadline,optEnd))break;
   const pool=choose(pools),a=choose(pool),b=choose(pool);
   if(z%128===0)report('优化',entries.length,a.q,{attempt,changes,feasible:true},z===0);
   const sameDay=slots[a.i].d===slots[b.i].d;
   if(a.q===b.q||sameDay&&!(midday&&regular(a.i)&&regular(b.i))||!a.job.allowed.has(b.i)||!b.job.allowed.has(a.i))continue;
   account(a.q,a.i,-1);account(b.q,b.i,-1);
   const swap=available(a.q,b.i)&&available(b.q,a.i)&&penalty(a.q,b.i)+penalty(b.q,a.i)<penalty(a.q,a.i)+penalty(b.q,b.i);
   if(swap)[a.i,b.i]=[b.i,a.i];
   account(a.q,a.i,1);account(b.q,b.i,1);
   if(swap&&quota?.deficit){
    account(a.q,a.i,-1);account(b.q,b.i,-1);
    [a.i,b.i]=[b.i,a.i];
    account(a.q,a.i,1);account(b.q,b.i,1);
   }else if(swap)changes++;
  }
  const improved=plan();
  if(changes&&validate(improved))return {plan:improved,firstAt,changes,attempt};
  return {plan:initial,firstAt,changes:0,attempt};
 }
}
if(typeof module!=='undefined')module.exports=matchClasses;
