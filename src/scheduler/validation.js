'use strict';
// The same checks run before displaying a backup and at the database boundary.
function validateWorkspace(db, E) {
  function ensure(ok, message='课表字段无效，请检查数据格式') {
    if (!ok) throw new Error(message);
  }
  const list=(a,max)=>Array.isArray(a)&&a.length<=max;
  const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
  const str=(s,max=300)=>typeof s==='string'&&s.length<=max;
  const number=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
  const id=s=>str(s,200)&&/^[\w-]+$/.test(s);
  const strings=(a,n)=>list(a,n)&&a.every(s=>str(s));
  const unique=(a,k)=>new Set(a.map(v=>v[k])).size===a.length;
  const flags=(a,keys)=>keys.every(k=>a[k]===undefined||typeof a[k]==='boolean');
  const optional=(a,keys)=>keys.every(k=>a[k]===undefined||str(a[k],10000));
  function fields(o,keys){
    ensure(obj(o)&&Object.keys(o).every(k=>keys.split(' ').includes(k)));
  }
  fields(db,'current tables rooms');
  ensure(list(db.tables,300)&&db.tables.length&&list(db.rooms,2000)&&id(db.current));
  ensure(unique(db.tables,'id')&&unique(db.rooms,'name'));
  for(const room of db.rooms){
    fields(room,'name cap limit subjects ban on');
    ensure(str(room.name)&&room.name&&number(room.cap,1,100000)&&number(room.limit,1,10000)&&
      optional(room,['subjects','ban'])&&typeof room.on==='boolean','场地设置无效');
  }
  function table(p,backup=false){
    fields(p,'name id grade type days tasks plan use enabled mutex rules segments labels subjects teachers classes backup platform autoRules slotNames customSegments readingDays periodLimits');
    ensure(flags(p,['customSegments']));
    if(p.slotNames!==undefined){
      ensure(obj(p.slotNames)&&Object.entries(p.slotNames).every(([k,v])=>/^(早读|上午|下午|晚上)([1-9]|[1-3]\d|4[0-8])$/.test(k)&&str(v,24)&&v.trim()===v&&v.length>0&&!/[\r\n\t]/.test(v)),'节次名称无效');
    }
    if(p.platform!==undefined){
      const a=p.platform;
      fields(a,'sourceId notes summary teaching marks chiefGroup');
      ensure(flags(a,['chiefGroup']));
      ensure(id(a.sourceId)&&list(a.notes,500)&&a.notes.every(v=>str(v,5000)));
      ensure(list(a.summary,50)&&a.summary.every(r=>list(r,2)&&str(r[0])&&list(r[1],5000)&&r[1].every(v=>str(v,20000))));
      ensure(list(a.teaching,5000)&&a.teaching.every(r=>strings(r,500)));
      ensure(list(a.marks,50000)&&a.marks.every(r=>strings(r,2)&&r.length===2));
    }
    if(p.autoRules!==undefined){
      const a=p.autoRules;
      fields(a,'doubles pairs');
      ensure(list(a.doubles,500)&&list(a.pairs,500));
      for(const v of a.doubles){fields(v,'s n');ensure(str(v.s)&&number(v.n,1,50000))}
      for(const pair of a.pairs){
        ensure(list(pair,2)&&pair.length===2);
        for(const v of pair){fields(v,'c s');ensure(str(v.c)&&str(v.s))}
      }
    }
    ensure(id(p.id)&&str(p.name)&&p.name&&str(p.grade)&&['行政班','走班'].includes(p.type)&&
      typeof p.use==='boolean'&&flags(p,['enabled']));
    ensure(list(p.days,366)&&p.days.length>0&&list(p.tasks,10000)&&list(p.plan,50000)&&list(p.mutex,1000),'课表规模或作息无效');
    if(p.readingDays!==undefined)ensure(list(p.readingDays,p.days.length)&&new Set(p.readingDays).size===p.readingDays.length&&
      p.readingDays.every(d=>number(d,0,p.days.length-1)),'早读日期无效');
    for(const day of p.days){
      ensure(list(day,48)&&day.length&&day.every((s,i)=>str(s)&&E.valid(s)&&
        (!i||day[i-1]<=s&&!E.overlap(day[i-1],s))),'作息时间无效或重叠');
    }
    if(p.segments!==undefined)ensure(obj(p.segments)&&Object.entries(p.segments).every(([t,v])=>E.valid(t)&&['早读','上午','下午','晚上'].includes(v)));
    if(p.slotNames)E.slotInfo(p);
    if(p.periodLimits!==undefined){
      ensure(list(p.periodLimits,384),'节次限制格式无效');
      const available=new Map(),bounds=new Map();
      for(const {key} of E.slotInfo(p).flat())available.set(key,(available.get(key)||0)+1);
      for(const r of p.periodLimits){
        fields(r,'key type days');
        ensure(available.has(r.key)&&['min','max'].includes(r.type)&&number(r.days,r.type==='max'?0:1,p.days.length),'节次限制或天数无效');
        ensure(r.type!=='min'||r.days<=available.get(r.key),'节次下限超过作息中该节次的可用天数');
        if(!bounds.has(r.key))bounds.set(r.key,{});
        const pair=bounds.get(r.key);
        ensure(pair[r.type]===undefined,'同一节次的同方向限制重复');
        pair[r.type]=r.days;
        ensure(!(pair.min>pair.max),'节次下限不能大于上限');
      }
    }
    if(p.teachers!==undefined)ensure(obj(p.teachers)&&Object.entries(p.teachers).every(([k,v])=>str(k)&&str(v)&&!['__proto__','constructor','prototype'].includes(k)));
    for(const k of ['classes','subjects','labels'])if(p[k]!==undefined)ensure(strings(p[k],5000));
    for(const pair of p.mutex)ensure(strings(pair,2)&&pair.length===2);
    const tasks=new Map();
    for(const q of p.tasks){
      fields(q,'id c s t b n r size students ban activity source windows period hours');
      ensure(id(q.id)&&!tasks.has(q.id)&&str(q.c)&&E.split(q.c).length&&str(q.s)&&q.s&&str(q.t)&&
        (q.t||q.activity===true)&&flags(q,['activity'])&&number(q.b,1,3)&&number(q.n,1,50000)&&q.n%q.b===0&&
        (q.size===undefined||number(q.size,0,100000))&&optional(q,['r','students','ban','source'])&&
        [undefined,'','早自习','正课','晚自习'].includes(q.period),'任教任务或课时无效');
      if(q.hours!==undefined)ensure(!q.period&&q.b===1&&list(q.hours,3)&&q.hours.length===3&&
        q.hours.every(n=>number(n,0,50000))&&q.hours.reduce((n,v)=>n+v,0)===q.n,'分时段课时与总课时不一致');
      if(q.windows!==undefined){
        ensure(list(q.windows,18000));
        for(const w of q.windows){
          fields(w,'d times');
          ensure(number(w.d,0,p.days.length-1)&&strings(w.times,3)&&w.times.length===q.b&&
            w.times.every(t=>E.valid(t)&&p.days[w.d].includes(t)));
        }
      }
      tasks.set(q.id,q);
    }
    if(p.rules!==undefined){
      ensure(list(p.rules,10000));
      ensure(p.rules.filter(r=>r?.by==='chief').length<=1,'班主任组禁排重复');
      ensure(unique(p.rules.filter(r=>r?.by==='c'),'target'),'班级禁排重复');
      for(const r of p.rules){
        fields(r,'by target slots');
        ensure(['s','t','c','id','school','grade','chief'].includes(r.by)&&str(r.target)&&(r.by!=='chief'||r.target==='班主任组')&&strings(r.slots,18000)&&r.slots.every(s=>{
          const [day,time]=s.split('@');
          return /^\d+$/.test(day)&&p.days[day]?.includes(time)&&s===day+'@'+time;
        }),'禁排规则无效');
        if(r.by==='c')ensure(E.split(r.target).length===1&&E.split(r.target)[0]===r.target,'班级禁排须指定一个班级');
      }
    }
    for(const x of p.plan){
      fields(x,'id d k lock');
      const q=tasks.get(x.id);
      ensure(q&&number(x.d,0,p.days.length-1)&&number(x.k,0,p.days[x.d].length-q.b)&&flags(x,['lock']),'课表位置无效或缺少对应的任教任务');
    }
    if(p.backup!==undefined){ensure(!backup);table(p.backup,true)}
  }
  for(const p of db.tables)table(p);
  ensure(db.tables.some(p=>p.id===db.current),'当前课表不存在');
  const live=db.tables.filter(p=>p.enabled);
  if(live.length)ensure(E.audit(live,db.rooms,live.some(p=>p.use)).ok,'启用课表存在冲突或缺排，请先停用并调整');
}
if(typeof module!=='undefined')module.exports=validateWorkspace;
