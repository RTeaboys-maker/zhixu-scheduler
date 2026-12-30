'use strict';
const {execFileSync}=require('node:child_process');
const path=require('node:path');
const {createHash}=require('node:crypto');
const E=require('../scheduler/engine'),validate=require('../scheduler/validation');
const {preset,index}=require('./books')(E);
function check(ok){if(!ok)throw Error('平台快照内容不完整或格式不支持')}
function decode(bytes){
 const ps=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
 const command='Add-Type -AssemblyName System.Security; $ErrorActionPreference="Stop"; $v=[Convert]::FromBase64String([Console]::In.ReadToEnd()); $b=[Security.Cryptography.ProtectedData]::Unprotect($v,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser); [Console]::Write([Convert]::ToBase64String($b))';
 const raw=execFileSync(ps,['-NoProfile','-NonInteractive','-Command',command],{windowsHide:true,timeout:15000,maxBuffer:5000000,input:Buffer.from(bytes).toString('base64')});
 return JSON.parse(Buffer.from(raw.toString(),'base64').toString());
}
function convert(y){
 check(/^\d{1,30}$/.test(y.id)&&y.type==='走班'&&y.actual.length%preset.length===0&&y.actual.length===y.pre.length);
 const count=y.actual.length/preset.length;
 check(count>0&&count<=366&&y.classes.every((c,i)=>c===String(i+1))&&y.classes.length===y.teaching.length-1);
 const days=Array.from({length:count},()=>preset.slice());
 const segments=Object.fromEntries(preset.map((t,k)=>[t,k===0?'早读':k<5?'上午':k<9?'下午':'晚上']));
 const source=Object.fromEntries(y.summary);
 const rules=[],notes=[],pairs=[],doubles=[];
 function rule(by,target,positions){
  if(!positions.length)return;
  const slots=positions.map(pos=>{
   const [d,k]=pos.split('-').map(Number);
   check(pos===d+'-'+k&&days[d-1]?.[k-1]);
   return (d-1)+'@'+days[d-1][k-1];
  });
  const old=rules.find(r=>r.by===by&&r.target===target);
  if(old)old.slots=[...new Set([...old.slots,...slots])];
  else rules.push({by,target,slots:[...new Set(slots)]});
 }
 rule('school','全校',y.schoolSlots);
 rule('grade',y.grade+'级',y.gradeSlots);
 for(const [s,slots] of Object.entries(y.subjects))rule('s',s,slots);
 for(const [name,slots] of y.teachers)rule('t',name,slots);
 for(const entry of source['科目不排课']){
  const s=entry.split('：')[0];
  if(!Object.hasOwn(y.subjects,s))notes.push('“'+s+'”未匹配到同名学科，未套用到其他学科。');
 }
 const homes=Object.fromEntries(y.teaching.slice(1).map((row,i)=>{
  check(Number(row[1])===i+1&&row[2]===y.homeNames[i]);return [y.classes[i],row[2]];
 }));
 for(const entry of source['教师不排课']){
  if(entry.startsWith('班主任(')){
   const {names,slots}=E.chiefSource(entry);
   const expected=new Set(y.homeNames.filter(Boolean)),actual=new Set(names);
   check(actual.size===expected.size&&names.every(t=>expected.has(t)));
   rule('chief','班主任组',slots);
  }else if(entry.startsWith('null：'))notes.push('教师未识别，暂未执行禁排 · '+entry.slice(5));
 }
 for(const pair of source['教师互斥'])notes.push('互斥仅有编号，未绑定教师 · '+pair);
 for(const row of source['连排课程']){
  const m=row.match(/^(\d+)级(.+)连排(\d+)次$/);check(m&&m[1]===y.grade);
  doubles.push({s:m[2],n:Number(m[3])});
 }
 for(const row of source['合班']){
  const sides=row.split(',').map(v=>{
   const m=v.match(/^(\d+)-(.+?)(\d+)$/);check(m&&m[1]===y.grade);return {s:m[2],c:m[3]};
  });
  check(sides.length===2);pairs.push(sides);
 }
 const platform={sourceId:y.id,notes,summary:y.summary,teaching:y.teaching,marks:[],chiefGroup:true};
 function table(pre){
  const grid=pre?y.pre:y.actual,classes=y.classes.slice(0,grid[0].length);
  check(classes.length&&(pre||classes.length===y.classes.length));
  const tasks=[],plan=[],dict=new Map();
  for(const [i,row] of grid.entries()){
   check(row.length===classes.length);
   for(const [j,cell] of row.entries()){
    const [value,lock,joined]=pre?[cell,!!cell,false]:cell;
    check(typeof value==='string'&&typeof lock==='boolean'&&typeof joined==='boolean');
    if(!value){check(!lock&&!joined);continue}
    const [label,t='',...extra]=value.split('\n'),c=classes[j],s=label.replace(/\d+$/,'');
    check(!extra.length&&label===s+c&&s&&Object.hasOwn(y.subjects,s));
    if(joined)platform.marks.push([String(i+1),c]);
    const key=JSON.stringify([c,s,t]);
    if(!dict.has(key)){
     const q={id:'q'+tasks.length,c,s,t,n:0,b:1,activity:!t,source:pre?'平台预排':'平台实排'};
     tasks.push(q);dict.set(key,q);
    }
    const q=dict.get(key);q.n++;
    plan.push({id:q.id,d:Math.floor(i/preset.length),k:i%preset.length,lock});
   }
  }
  const p={id:'ydk_'+y.id+(pre?'_pre':''),name:y.name+(pre?'（预排草稿）':''),grade:y.grade,type:y.type,classes,
   days,segments,labels:days.map((_,i)=>'第'+(i+1)+'天'),subjects:Object.keys(y.subjects),teachers:Object.fromEntries(classes.map(c=>[c,homes[c]])),
   use:false,enabled:false,mutex:[],rules,tasks,plan,platform,autoRules:{doubles,pairs}};
  // Reconstruct each cell through the same index used by the timetable view.
  const {cells}=index(p);
  for(const [i,row] of grid.entries()){
   const entries=cells[Math.floor(i/preset.length)][i%preset.length];
   for(const [j,cell] of row.entries()){
    const found=entries.filter(x=>x.q.c===classes[j]),q=found[0]?.q;
    const text=q?[q.s+q.c,q.t].filter(Boolean).join('\n'):'';
    check(found.length<=1&&text===(pre?cell:cell[0])&&!!found[0]?.lock===(pre?!!cell:cell[1]));
   }
  }
  return p;
 }
 const tables=[table(false),table(true)];
 validate({current:tables[0].id,tables,rooms:[]},E);
 return tables;
}
function unpack(bytes,hash){
 check(bytes.length<=4000000&&createHash('sha256').update(bytes).digest('hex')===hash);
 return convert(decode(bytes));
}
function append(store,user,read=unpack){
 if(user.role!=='admin')return;
 const pending=store.pending();
 if(!pending)return;
 const version=store.version(),state=store.read(user.key,version);
 if(pending.hash.startsWith('plan:')){
  const {classes,added,total,errors}=require('./draft-plan').complete(state,pending);
  validate(state,E);
  check(Buffer.byteLength(JSON.stringify(state))<12*1024*1024);
  check(store.save(user.name,user.key,version,state,'补全预排任教计划',pending.hash));
  return '已补全预排任教计划，共 '+classes+' 个班，新增 '+added+' 节，计划共 '+total+' 节。已排课程及锁定状态保留。'+
   (errors?'当前存在 '+errors+' 项冲突，灰格显示原因。':'')+'请在「统计与校验」核对待排课时及各时段差异。';
 }
 if(pending.hash.startsWith('repair:')){
  const [,original]=read(pending.payload,pending.hash.slice(7));
  const index=state.tables.findIndex(p=>p.id===original.id);
  const current=state.tables[index];
  const {next,moved}=require('./draft-repair')(current,original,state.rooms);
  next.backup={...current,backup:undefined};
  state.tables[index]=next;
  validate(state,E);
  check(Buffer.byteLength(JSON.stringify(state))<12*1024*1024);
  check(store.save(user.name,user.key,version,state,'修复预排草稿冲突',pending.hash));
  return '已校验预排草稿，调整 '+moved+' 节，硬性冲突 0 项。原稿可通过「还原上一步」查看。';
 }
 const tables=read(pending.payload,pending.hash);
 check(!state.tables.some(p=>tables.some(t=>t.id===p.id)));
 state.tables.push(...tables);state.current=tables[0].id;
 validate(state,E);
 check(Buffer.byteLength(JSON.stringify(state))<11*1024*1024);
 check(store.save(user.name,user.key,version,state,'导入平台课表和规则',pending.hash));
 return true;
}
module.exports={convert,unpack,append};
