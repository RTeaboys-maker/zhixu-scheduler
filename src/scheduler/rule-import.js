'use strict';
// Plan changes on a separate draft. Task IDs and clock times are local to each table.
function transferRules(E,source,target,rooms,types){
 if(source===target||source.id===target.id)throw Error('请选择另一张课表');
 const enabled=new Set(types),added=[],skipped=new Set(),warnings=[],affected=new Set();
 const next={...target,rules:(target.rules||[]).map(r=>({...r,slots:r.slots.slice()})),mutex:target.mutex.slice(),plan:target.plan.slice()};
 const from=E.slotInfo(source),to=E.slotInfo(target);
 const byDay=to.map(day=>new Map(day.map(x=>[x.key,x])));
 const slot=x=>x.d+'@'+x.time;
 const sourceSlots=new Map(from.flat().map(x=>[slot(x),x]));
 const translate=x=>byDay[x.d]?.get(x.key);
 const label=x=>'第 '+(x.d+1)+' 天 '+x.label;
 const sourceTasks=new Map(source.tasks.map(q=>[q.id,q]));
 const tasks=new Map(target.tasks.map(q=>[q.id,q]));
 const staff=new Set(target.tasks.map(q=>q.t).filter(Boolean)),group=E.chiefs(target);
 const subjects=new Set([...target.tasks.map(q=>q.s),...(target.subjects||[])]);
 const classes=new Set([...(target.classes||[]),...target.tasks.flatMap(q=>E.split(q.c))]);
 const number=c=>c.trim().match(/^0*(\d+)班?$/)?.[1];
 function matchClass(c){
  if(classes.has(c))return c;
  const id=number(c);
  if(!id)return;
  const candidates=[...classes].filter(v=>number(v)===id);
  if(candidates.length===1)return candidates[0];
 }
 const taskKey=(cs,q)=>JSON.stringify([cs.sort(),q.s,q.t]);
 const index=new Map();
 for(const q of target.tasks){
  const key=taskKey(E.split(q.c),q);
  if(!index.has(key))index.set(key,[]);
  index.get(key).push(q);
 }
 function matchTask(q,x){
  const cs=E.split(q.c).map(matchClass);
  if(cs.some(c=>!c))return;
  const band=E.category(target,x.d,x.k);
  if(q.period&&q.period!==band)return;
  const candidates=(index.get(taskKey(cs,q))||[]).filter(t=>!t.period||t.period===band);
  if(candidates.length===1)return candidates[0];
 }
 const occupied=new Map(),staffTimes=new Map();
 for(const x of target.plan){
  const q=tasks.get(x.id);
  for(const pos of to[x.d].slice(x.k,x.k+q.b)){
   const key=slot(pos);
   if(!occupied.has(key))occupied.set(key,[]);
   occupied.get(key).push(x);
   if(!staffTimes.has(q.t))staffTimes.set(q.t,new Map());
   const times=staffTimes.get(q.t);
   if(!times.has(key))times.set(key,[]);
   times.get(key).push(x);
  }
 }
 const ruleKey=(by,t)=>JSON.stringify([by,t]);
 const existing=new Map();
 for(const r of next.rules){
  const k=ruleKey(r.by,r.target);
  if(!existing.has(k))existing.set(k,new Set());
  for(const time of r.slots)existing.get(k).add(time);
 }
 const additions=new Map();
 function resolve(by,t){
  if(by==='school')return '全校';
  if(by==='grade')return next.rules.find(r=>r.by==='grade')?.target||target.grade+'级';
  if(by==='chief')return '班主任组';
  if(by==='c')return matchClass(t);
  if(by==='t'&&staff.has(t)||by==='s'&&subjects.has(t))return t;
 }
 function importBan(by,t,slots){
  const q=by==='id'?sourceTasks.get(t):null;
  const name=q?[q.c,q.s,q.t,q.period].filter(Boolean).join(' '):t;
  const resolved=resolve(by,t);
  if(!q&&!resolved){skipped.add(name+'：本表没有匹配对象');return}
  for(const old of slots){
   const original=sourceSlots.get(old),pos=original&&translate(original);
   if(!pos){skipped.add(name+'：本表缺少'+(original?label(original):old));continue}
   if(q?.period&&q.period!==E.category(source,original.d,original.k))continue;
   const dest=q?matchTask(q,pos)?.id:resolved;
   if(!dest){skipped.add(name+'：未找到唯一匹配的课程或时段');continue}
   const key=ruleKey(by,dest),time=slot(pos);
   if(existing.get(key)?.has(time))continue;
   const rule={by,target:dest};
   const hits=(occupied.get(time)||[]).filter(x=>E.matches(tasks.get(x.id),rule,group));
   if(hits.some(x=>x.lock)){skipped.add(name+'：'+label(pos)+' 已有固定课');continue}
   if(!additions.has(key))additions.set(key,{...rule,name,slots:new Set()});
   additions.get(key).slots.add(time);
   hits.forEach(x=>affected.add(x));
  }
 }
 for(const rule of source.rules||[])if(enabled.has(rule.by))importBan(rule.by,rule.target,rule.slots);
 if(enabled.has('id')&&source.tasks.some(q=>q.ban)){
  const {banned}=E.prepare([{...source,plan:[]}],[],false);
  for(const q of source.tasks)if(q.ban)importBan('id',q.id,from.flat().filter(x=>banned(q.ban,x.d,x.time)).map(slot));
 }
 const titles={t:'教师',chief:'班主任组',c:'班级',s:'学科',id:'课程',school:'全校',grade:'年级'};
 for(const {by,target:t,slots,name} of additions.values()){
  const old=next.rules.find(r=>r.by===by&&r.target===t);
  if(old)old.slots.push(...slots);
  else next.rules.push({by,target:t,slots:[...slots]});
  added.push(titles[by]+'禁排 · '+(by==='id'?name:t)+'，新增 '+slots.size+' 个时段');
  if(by==='chief'&&!group.size)warnings.push('本表尚未填写班主任，填写后组禁排才会生效。');
 }
 const unordered=a=>JSON.stringify([...a].sort());
 if(enabled.has('mutex')){
  const seen=new Set(next.mutex.map(unordered));
  for(const pair of source.mutex){
   const [a,b]=pair,k=unordered(pair),name=pair.join('、');
   if(seen.has(k))continue;
   seen.add(k);
   if(!staff.has(a)||!staff.has(b)){skipped.add('教师互斥 · '+name+'：本表缺少教师');continue}
   const clashes=[];
   for(const [pos,left] of staffTimes.get(a)||[]){
    const right=staffTimes.get(b)?.get(pos);
    if(right)clashes.push([left,right]);
   }
   const locked=items=>items.some(x=>x.lock);
   if(clashes.some(([left,right])=>locked(left)&&locked(right))){skipped.add('教师互斥 · '+name+'：固定课冲突');continue}
   for(const [left,right] of clashes){
    if(left.every(x=>affected.has(x))||right.every(x=>affected.has(x)))continue;
    for(const x of locked(left)?right:left)affected.add(x);
   }
   next.mutex.push(pair.slice());added.push('教师互斥 · '+name);
  }
 }
 if(enabled.has('reading')&&source.readingDays?.length){
  const dates=source.readingDays;
  if(source.days.length!==target.days.length||dates.some(d=>!to[d].some(x=>x.part==='早读')))skipped.add('早读日期：循环天数或时段不匹配');
  else if(target.readingDays!==undefined&&unordered(target.readingDays)!==unordered(dates))skipped.add('早读日期：保留本表已有的日期设置');
  else if(target.readingDays===undefined){
   // A calendar also limits each class to one reading on an open day.
   const hits=[],taken=new Set();
   for(const x of [...target.plan].sort((a,b)=>Number(!!b.lock)-Number(!!a.lock))){
    const q=tasks.get(x.id);
    const count=to[x.d].slice(x.k,x.k+q.b).filter(v=>v.part==='早读').length;
    if(!count||affected.has(x))continue;
    const keys=E.split(q.c).map(c=>x.d+'@'+c);
    if(count>1||!dates.includes(x.d)||keys.some(c=>taken.has(c)))hits.push(x);
    else keys.forEach(c=>taken.add(c));
   }
   if(hits.some(x=>x.lock))skipped.add('早读日期：与固定课冲突');
   else{
    next.readingDays=dates.slice();added.push('早读日期 · 第 '+dates.map(d=>d+1).join('、')+' 天');
    hits.forEach(x=>affected.add(x));
    const diff=E.readingReport(next).filter(v=>v.target!==dates.length);
    if(diff.length)warnings.push(diff.length+' 个班的早读计划数与日期数不同，请核对任教计划。');
   }
  }
 }
 const doubles=[...(target.autoRules?.doubles||[])],pairs=[...(target.autoRules?.pairs||[])];
 if(enabled.has('doubles'))for(const {s,n} of source.autoRules?.doubles||[]){
  const prev=doubles.find(v=>v.s===s);
  if(prev){if(prev.n!==n)skipped.add(s+'连排：保留本表已有次数');continue}
  if(!target.tasks.some(q=>q.s===s)){skipped.add(s+'连排：本表缺少该科目');continue}
  doubles.push({s,n});added.push(s+' · 双连排 '+n+' 次');
 }
 const pairKey=pair=>unordered(pair.map(({c,s})=>JSON.stringify([c,s])));
 const seen=new Set(pairs.map(pairKey));
 if(enabled.has('pairs'))for(const rule of source.autoRules?.pairs||[]){
  const pair=rule.map(({c,s})=>({c:matchClass(c),s})),name=rule.map(v=>v.c+' '+v.s).join(' / ');
  if(seen.has(pairKey(pair)))continue;
  if(pair.some(v=>!target.tasks.some(q=>q.c===v.c&&q.s===v.s))){skipped.add('同步课 · '+name+'：本表缺少班级或课程');continue}
  pairs.push(pair);seen.add(pairKey(pair));added.push('同步课 · '+name);
 }
 if(doubles.length||pairs.length){
  next.autoRules={doubles,pairs};
  // Introducing automatic rules must not trigger legacy clock reclassification.
  if(!target.autoRules&&to.some(day=>day.some(x=>x.part!==E.period(next,x.d,x.k))))next.customSegments=true;
 }
 if(enabled.has('fixed')){
  const state=E.prepare([next],rooms,next.use),dict=new Map(state.tasks.map(q=>[q.id,q]));
  for(const x of source.plan.filter(x=>x.lock)){
   const q=sourceTasks.get(x.id),old=from[x.d][x.k],pos=translate(old),t=pos&&matchTask(q,pos);
   const name='固定课 · '+q.c+' '+q.s+' '+label(old);
   if(!t||q.b!==t.b||from[x.d].slice(x.k,x.k+q.b).some((v,h)=>translate(v)?.k!==pos.k+h)){
    skipped.add(name+'：课程或时段不匹配');continue;
   }
   const {d,k}=pos,task=dict.get(t.id),i=next.plan.findIndex(v=>v.id===t.id&&v.d===d&&v.k===k);
   if(i>=0&&next.plan[i].lock)continue;
   const entry={q:task,d,k},why=state.check(entry,i<0?undefined:new Set([state.items[i]]))||
    i<0&&(state.rest?.conflict([],[entry])||state.limits?.conflict([],[entry]));
   if(why||state.roomErrors.has(task)){skipped.add(name+'：'+(why||'场地不匹配'));continue}
   const band=E.periods.indexOf(E.category(next,d,k));
   if(i>=0)next.plan[i]={...next.plan[i],lock:true};
   else{
    if(state.counts.get(task)>=t.n||t.hours&&next.plan.filter(v=>v.id===t.id&&E.category(next,v.d,v.k)===E.periods[band]).length>=t.hours[band]){
     skipped.add(name+'：该课程已排满');continue;
    }
    state.put(entry);state.counts.set(task,state.counts.get(task)+t.b);
    next.plan.push({id:t.id,d,k,lock:true});
   }
   added.push(name);
  }
 }
 const previous=new Set(E.classBanIssues(target));
 warnings.push(...E.classBanIssues(next).filter(v=>!previous.has(v)));
 return {next,added,skipped:[...skipped],warnings,affected:[...affected]};
}
if(typeof module!=='undefined')module.exports=transferRules;
