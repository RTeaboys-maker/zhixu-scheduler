'use strict';
const E=require('../scheduler/engine');
const {createHash,randomUUID}=require('node:crypto');
const hash=value=>createHash('sha256').update(value).digest('hex');

// The queue contains only name hashes and the requested scope. The actual
// plan is read from the administrator's current, authenticated workspace.
function request(source,draft,includeNew){
 const payload=Buffer.from(JSON.stringify({source:hash(source),draft:hash(draft),includeNew}));
 return {hash:'plan:'+hash(payload),payload};
}
function complete(state,pending){
 const check=ok=>{if(!ok)throw Error('无法唯一匹配总表、草稿或任教任务')};
 check('plan:'+hash(pending.payload)===pending.hash);
 const {source,draft,includeNew}=JSON.parse(Buffer.from(pending.payload).toString());
 const find=id=>{
  const found=state.tables.filter(p=>hash(p.name)===id);
  check(found.length===1);
  return found[0];
 };
 const a=find(source),b=find(draft);
 check(typeof includeNew==='boolean'&&b.id===a.id+'_pre'&&a.grade===b.grade&&a.days.length===b.days.length&&!b.enabled);
 const classes=new Set([...(b.classes||[]),...b.tasks.flatMap(q=>E.split(q.c))]);
 if(includeNew)for(const c of [...(a.classes||[]),...a.tasks.flatMap(q=>E.split(q.c))])classes.add(c);
 const teachers={...b.teachers};
 for(const c of classes)if(!teachers[c]&&a.teachers?.[c])teachers[c]=a.teachers[c];
 const tasks=b.tasks.slice(),counts=E.allocation(a);
 const key=q=>JSON.stringify([q.c,q.s,q.t]);
 const targets=new Map();
 for(const q of a.tasks){
  if(!classes.has(q.c))continue;
  check(q.b===1&&E.split(q.c).length===1);
  const id=key(q);
  if(!targets.has(id))targets.set(id,{q,hours:[0,0,0]});
  const hours=targets.get(id).hours;
  counts.get(q.id).forEach((n,i)=>hours[i]+=n);
 }
 check(targets.size>0);
 let added=0;
 for(const [id,{q,hours}] of targets){
  const match=tasks.filter(v=>key(v)===id);
  const n=hours.reduce((s,v)=>s+v,0);
  check(match.length<=1&&n>0);
  const prev=match[0];
  if(prev){
   check(prev.b===1);
   if(prev.n>n||prev.source==='固定课')continue;
   check(!prev.period||hours[E.periods.indexOf(prev.period)]===n);
   tasks[tasks.indexOf(prev)]={...prev,n,...(prev.period?{}:{hours})};
  }else{
   tasks.push({id:randomUUID(),c:q.c,t:q.t,s:q.s,n,b:1,activity:!q.t,source:'总表补全',hours});
  }
  added+=n-(prev?.n||0);
 }
 const next={...b,classes:[...classes],teachers,tasks,subjects:[...new Set([...(b.subjects||[]),...tasks.map(q=>q.s)])],backup:{...b,backup:undefined}};
 const total=tasks.reduce((s,q)=>s+q.n,0);
 const errors=E.audit([next],state.rooms,next.use).errors.length;
 state.tables[state.tables.indexOf(b)]=next;
 return {classes:classes.size,added,total,errors};
}
module.exports={request,complete};
