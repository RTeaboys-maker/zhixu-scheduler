const {test}=require('node:test'),assert=require('node:assert/strict'),E=require('../src/scheduler/engine'),demo=require('../src/scheduler/demo');
const one=(name='A',slot='08:00-08:45')=>({name,days:[[slot]],mutex:[],tasks:[{id:name,c:name,s:'语文',t:'张',n:1,b:1,size:30}],plan:[{id:name,d:0,k:0,lock:true}]});
function threeBands(){
 const p=one();
 p.days=Array.from({length:3},()=>['07:00-07:40','08:00-08:45','09:00-09:45','19:00-19:45','20:00-20:45']);
 p.readingDays=[0,2];
 p.tasks=[
  {id:'night',c:'1',s:'化学',t:'丙',n:6,b:1,period:'晚自习'},
  {id:'math',c:'1',s:'数学',t:'乙',n:3,b:1,period:'正课'},
  {id:'mixed',c:'1',s:'语文',t:'甲',n:5,b:1,hours:[2,3,0]}
 ];
 p.plan=[{id:'mixed',d:0,k:0,lock:true},{id:'math',d:2,k:1,lock:true},{id:'night',d:1,k:4,lock:true}];
 return p;
}
test('全部时段按早读、正课、晚自习顺序求解，累计进度并只返回一次完整结果',()=>{
 const p=threeBands(),original=structuredClone(p),events=[];
 const r=E.solve([p],[],false,2000,v=>events.push(v));
 assert.ok(r.best,r.errors.join());assert.ok(E.audit(r.best,[],false).ok);
 assert.deepEqual(p,original);assert.deepEqual(r.best[0].tasks,p.tasks);
 assert.deepEqual(events.filter(v=>v.stage==='检查规则').map(v=>v.band),E.periods);
 assert.deepEqual(events.filter(v=>v.stage==='时段复核通过').map(v=>v.placed),[2,8,14]);
 assert.equal(events.filter(v=>v.stage==='复核通过').length,1);
 assert.ok(events.every(v=>v.total===14&&v.placed>=0&&v.placed<=14));
 assert.ok(events.every((v,i)=>!i||v.peak>=events[i-1].peak));
 const next=r.best[0];
 for(const lock of p.plan)assert.deepEqual(next.plan.find(x=>x.id===lock.id&&x.lock),lock);
 assert.deepEqual(E.dailyCoverage(next).map(v=>v.covered),[3,3]);
 assert.ok(!next.plan.some(x=>x.k===0&&x.d===1));
 // The last stage cannot place the required six lessons. Neither earlier
 // phase may leak into the saved draft or be offered as a partial result.
 p.rules=[{by:'t',target:'丙',slots:['0@19:00-19:45']}];
 const before=structuredClone(p),failed=E.solve([p],[],false,Infinity);
 assert.equal(!!failed.best,false);assert.match(failed.errors.join(),/晚自习/);assert.deepEqual(p,before);
 assert.match(E.solve([p],[],false,0).errors.join(),/时间已到/);
});
test('整表重排可纠正未锁定的时段超排，保留跨时段连排并跳过空阶段',()=>{
 const p=threeBands();
 p.tasks.pop();p.tasks[1].hours=[0,3,0];delete p.tasks[1].period;
 p.plan=p.plan.slice(1);p.plan.push({id:'math',d:0,k:0});delete p.readingDays;
 const events=[],r=E.solve([p],[],false,1000,v=>events.push(v));
 assert.ok(r.best,r.errors.join());
 assert.deepEqual(events.filter(v=>v.stage==='检查规则').map(v=>v.band),['正课','晚自习']);
 assert.ok(r.best[0].plan.every(x=>x.k!==0));
 p.tasks.push({id:'cross',c:'2',s:'活动',t:'丁',b:2,n:2});
 const block={id:'cross',d:1,k:0,lock:false};p.plan.push(block);
 const next=E.solve([p],[],false,1000);
 assert.ok(next.best,next.errors.join());
 assert.deepEqual(next.best[0].plan.filter(x=>x.id==='cross'),[block]);
 assert.ok(E.audit(next.best,[],false).ok);
});
test('全部时段复核发现跨段同步要求未满足时拒绝采用',()=>{
 const p=threeBands();
 p.tasks[0].c='2';delete p.readingDays;
 p.autoRules={doubles:[],pairs:[[{c:'1',s:'数学'},{c:'2',s:'化学'}]]};
 const r=E.solve([p],[],false,1000);
 assert.ok(!r.best);assert.match(r.errors.join(),/全表.*同步/);
});
test('九门学科每天优先覆盖正课，外语和政治别名、分教师授课、合班及整日禁排',()=>{
 const subjects='语文 数学 英语 物理 化学 生物学 思想政治 历史 地理'.split(' ');
 const p=threeBands();
 p.days=Array.from({length:5},()=>['07:00-07:40','08:00-08:45','09:00-09:45','10:00-10:45','11:00-11:45','13:00-13:45','14:00-14:45','15:00-15:45','16:00-16:45','17:00-17:45','19:00-19:45']);
 p.plan=[];delete p.readingDays;
 p.tasks=subjects.map((s,i)=>({id:'q'+i,c:'1',s,t:'师'+i,n:4,b:1,period:'正课'}));
 p.tasks[2].n=2;p.tasks.push({...p.tasks[2],id:'language',s:'外语',t:'替课'});
 p.tasks.push({...p.tasks[0],id:'reading',period:'早自习',n:5},{...p.tasks[0],id:'night',period:'晚自习',n:5});
 p.rules=[{by:'c',target:'1',slots:p.days[2].slice(1,-1).map(t=>'2@'+t)}];
 p.plan=[{id:'q1',d:0,k:1,lock:true}];
 for(const scope of ['','正课']){
  const r=E.solve([p],[],false,2000,undefined,scope);
  assert.ok(r.best,r.errors.join());
  const rows=E.dailyCoverage(r.best[0]);
  assert.deepEqual(rows.map(v=>v.s),'语文 数学 外语 物理 化学 生物 政治 历史 地理'.split(' '));
  assert.ok(rows.every(v=>v.covered===4&&v.days===4&&v.n===4));
 }
 p.tasks[0].c='1+2';p.plan.push({id:'q0',d:0,k:2});
 const both=E.dailyCoverage(p).filter(v=>v.s==='语文');
 assert.deepEqual(both.map(v=>v.missing),[[1,3,4],[1,2,3,4]]);
});
test('正课课时不足则覆盖尽量多的日期，早晚同科不抵扣，禁排与强制连排优先',()=>{
 const p=threeBands();
 p.tasks[0].s='语文';p.tasks[2].hours=[2,2,0];p.tasks[2].n=4;
 p.rules=[{by:'s',target:'语文',slots:['0@08:00-08:45','0@09:00-09:45']}];
 const result=E.solve([p],[],false,2000);
 assert.ok(result.best,result.errors.join());
 const rows=E.dailyCoverage(result.best[0]);
 assert.deepEqual(rows.find(v=>v.s==='语文'),{c:'1',s:'语文',n:2,days:3,covered:2,missing:[0]});
 assert.equal(rows.find(v=>v.s==='数学').covered,3);
 p.autoRules={pairs:[],doubles:[{s:'数学',n:1}]};
 const r=E.solve([p],[],false,2000);
 assert.ok(r.best,r.errors.join());
 assert.equal(E.dailyCoverage(r.best[0]).find(v=>v.s==='数学').covered,2);
 assert.ok(E.audit(r.best,[],false).ok);
});
function restCycle(){
 const days=Array.from({length:12},()=>['07:00-07:40','08:00-08:45','09:00-09:45','14:00-14:45','15:00-15:45','19:00-19:45']);
 const rules=[{by:'grade',target:'年级',slots:days[6].map(t=>'6@'+t)}];
 const tasks=['1','2'].map(c=>({id:c,c,t:'甲',s:'数学',b:1,n:11,period:'正课'}));
 const plan=[];
 for(let d=0;d<12;d++)if(d!==6)plan.push({id:'1',d,k:1,lock:true},{id:'2',d,k:4,lock:true});
 for(const [id,k] of [['早自习',0],['晚自习',5]]){
  tasks.push({id,c:'1',t:'甲',s:'数学',b:1,n:1,period:id});
  plan.push({id,d:11,k,lock:true});
 }
 return {name:'调休示例',days,rules,tasks,plan,mutex:[]};
}
function allowRest(p,id){
 p.plan.find(x=>x.id===id&&x.d===11).lock=false;
 // The only alternative repeats this subject on day 1, leaving day 12
 // free for half a day despite locked early reading and evening study.
 p.tasks.find(q=>q.id===id).windows=[
  ...p.plan.filter(x=>x.id===id).map(x=>({d:x.d,times:[p.days[x.d][x.k]]})),
  {d:0,times:[p.days[0][2]]}
 ];
}
test('12 天调休优先于每日学科覆盖，单排正课和全排都能留出最后一个上午或下午',()=>{
 for(const id of ['1','2']){
  const p=restCycle();
  allowRest(p,id);
  const before=structuredClone(p);
  for(const scope of ['正课','']){
   const r=E.solve([p],[],false,1000,undefined,scope);
   assert.ok(r.best,r.errors.join());assert.ok(E.audit(r.best,[],false).ok);
   const [row]=E.teacherRest(r.best);
   assert.equal(row.teacher,'甲');assert.equal(row.free.length,1);
   assert.match(row.free[0],id==='1'?/上午/:/下午/);
   const plan=r.best[0].plan;
   assert.equal(plan.length,before.plan.length);
   for(const x of before.plan.filter(x=>x.lock))assert.ok(plan.some(y=>y.lock&&y.id===x.id&&y.d===x.d&&y.k===x.k));
   assert.ok(plan.some(x=>x.id===id&&x.d===0&&x.k===2));
   assert.deepEqual(p,before);
  }
 }
});
test('大表有 110 节正课时，旧表重排与从锁定课开始排都给每名教师留出调休',()=>{
 const p={...restCycle(),tasks:[],plan:[]};
 for(let i=0;i<5;i++){
  const part=restCycle();
  allowRest(part,i%2?'1':'2');
  for(const q of part.tasks)p.tasks.push({...q,id:i+'_'+q.id,c:i+'_'+q.c,t:'教师'+i});
  for(const x of part.plan)p.plan.push({...x,id:i+'_'+x.id});
 }
 for(const plan of [p.plan,p.plan.filter(x=>x.lock)]){
  const r=E.solve([{...p,plan}],[],false,2000,undefined,'正课');
  assert.ok(r.best,r.errors.join());assert.ok(E.audit(r.best,[],false).ok);
  const rows=E.teacherRest(r.best);
  assert.equal(rows.length,5);
  for(const row of rows){
   assert.equal(row.free.length,1);
   assert.match(row.free[0],/[13]$/.test(row.teacher)?/上午/:/下午/);
  }
 }
});
test('12 天调休不计年级休息日，所有教学半天均锁定有课时应提示教师，单排晚自习不受影响',()=>{
 const p=restCycle(),before=structuredClone(p);
 assert.ok(E.audit([p],[],false).ok);
 assert.deepEqual(E.teacherRest([p]).map(v=>[v.teacher,v.free]),[['甲',[]]]);
 for(const scope of ['正课','']){
  const r=E.solve([p],[],false,1000,undefined,scope);
  assert.ok(!r.best);assert.match(r.errors.join(),/甲/);assert.match(r.errors.join(),/调休|半天/);
 }
 const night=E.solve([p],[],false,1000,undefined,'晚自习');
 assert.ok(night.best,night.errors.join());
 assert.deepEqual(night.best[0].plan,p.plan);assert.deepEqual(p,before);
});
test('联合排课按同名教师跨表检查调休，只有早晚时段的日期不算教学半天',()=>{
 const tables=['1','2'].map(id=>{
  const p=restCycle();
  p.rules=[];p.days[6]=[p.days[6][0],p.days[6][5]];
  return {...p,name:id,tasks:p.tasks.filter(q=>q.id===id),plan:p.plan.filter(x=>x.id===id)};
 });
 for(const p of tables){
  assert.ok(E.solve([p],[],false,1000).best);
  assert.equal(E.teacherRest([p])[0].free.length,11);
 }
 assert.deepEqual(E.teacherRest(tables).map(v=>[v.teacher,v.free]),[['甲',[]]]);
 const r=E.solve(tables,[],false,1000);
 assert.ok(!r.best);assert.match(r.errors.join(),/甲/);assert.match(r.errors.join(),/调休|半天/);
});
test('调休按完整教学半天计算，不能用所有班共同禁排或连排跨过的空档抵扣',()=>{
 const p=restCycle();
 p.rules=['1','2'].map(target=>({...p.rules[0],by:'c',target}));
 p.tasks[0].n--;p.tasks[1].n--;
 p.tasks.push({id:'block',s:'实验',t:'甲',c:'1+2',n:2,b:2,period:'正课'});
 p.plan=p.plan.filter(x=>x.d!==0);
 p.plan.push({id:'block',d:0,k:2,lock:true});
 assert.equal(E.teacherRest([p])[0].free.length,0);
 assert.match(E.audit([p],[],false,true).errors.join(),/甲.*调休/);
 p.segments={'14:00-14:45':'上午'};
 assert.deepEqual(E.teacherRest([p])[0].free,['第 1 天下午']);
});
test('调休不能被固定课、跨表固定规则或手动调课占满，允许把调休换到另一半天',()=>{
 const p=restCycle(),source={...structuredClone(p),id:'from'};
 p.id='to';
 p.plan=p.plan.filter(x=>x.id!=='1'||x.d!==11);
 p.teachers={'1':'甲'};
 const imported=require('../src/scheduler/rule-import')(E,source,p,[],['fixed']);
 assert.match(imported.skipped.join(),/调休/);
 assert.deepEqual(imported.next.plan,p.plan);
 assert.throws(()=>E.fixActivities(p,[],['1'],[[11,1]],'班会',true,false,()=>'fixed'),/调休/);
 p.plan.push({id:'1',d:0,k:2,lock:false});
 assert.ok(E.audit([p],[],false,true).ok);
 const board=E.boardStatus(p,[]),blocked=board.preview(p.plan.length-1);
 for(let i=0;i<3;i++){
  assert.match(blocked(-1,11,1),/调休/);
  assert.equal(board.preview(p.plan.findIndex(x=>x.id==='1'&&x.d===1))(-1,11,1),'');
 }
});
test('正课调休容量不足提前告知，个人禁排完整半天可以作为调休',()=>{
 // Only eight afternoons have classes, so this isolates the rest constraint.
 const days=Array.from({length:12},(_,d)=>['08:00-08:45','09:00-09:45','14:00-14:45','15:00-15:45'].slice(0,d<8?4:2));
 const p={...one(),days,plan:[]};p.tasks[0].n=39;
 const bad=E.solve([p],[],false,1000);
 assert.ok(!bad.best);assert.match(bad.errors.join(),/张.*调休/);
 p.tasks[0].n=38;
 p.rules=[{by:'t',target:'张',slots:days[2].slice(2).map(t=>'2@'+t)}];
 const good=E.solve([p],[],false,1000);
 assert.ok(good.best,good.errors.join());
 assert.deepEqual(E.teacherRest(good.best),[{teacher:'张',free:['第 3 天下午']}]);
});
function middayCycle(morning,afternoon){
 const days=Array.from({length:12},()=>['07:00-07:40','08:00-08:45','09:00-09:45','10:00-10:45','11:00-11:45','14:00-14:45','15:00-15:45','19:00-19:45']);
 const tasks=[],plan=[];
 for(const [id,c,s,k,dates] of [['am','1','语文',4,morning],['pm','2','数学',5,afternoon]]){
  if(!dates.length)continue;
  tasks.push({id,c,s,t:'甲',n:dates.length,b:1,period:'正课'});
  for(const d of dates)plan.push({id,d,k,lock:true});
 }
 return {name:'午间示例',days,tasks,plan,mutex:[],slotNames:{上午4:'午前',下午1:'午后'}};
}
test('午间统计按正课分段和连排实际位置计算，固定超出两条软目标仍可排齐',()=>{
 const p=middayCycle([0,1,2,3,4,5,6,7,8,9,10,11],[0,1,2,3,4,5,6,7]);
 p.tasks[0].n*=2;p.tasks[0].b=2;p.tasks[0].c='1+3';
 for(const x of p.plan)if(x.id==='am')x.k--;
 const r=E.solve([p],[],false,1000);
 assert.ok(r.best,r.errors.join());assert.ok(E.audit(r.best,[],false,true).ok);
 const [row]=E.teacherMidday(r.best);
 assert.deepEqual([row.teacher,row.morning,row.afternoon,row.both,row.total],['甲',12,8,8,20]);
 assert.deepEqual(row.afternoonDays,[1,2,3,4,5,6,7,8]);assert.deepEqual(row.bothDays,row.afternoonDays);
});
test('下午第一节锁定九天时点名提示，解除一节后只调正课，全排也不超过八天',()=>{
 const p=middayCycle([0,1,2],[0,1,2,3,4,5,6,7,8]);
 p.tasks.push({id:'night',c:'1',s:'数学',t:'甲',n:1,b:1,period:'晚自习'});
 p.plan.push({id:'night',d:9,k:7,lock:true});
 assert.ok(E.audit([p],[],false).ok);assert.ok(!E.audit([p],[],false,true).ok);
 for(const scope of ['正课','']){
  const bad=E.solve([p],[],false,1000,undefined,scope);
  assert.ok(!bad.best);assert.match(bad.errors.join(),/甲/);assert.match(bad.errors.join(),/下午第?一节|下午第?1节?|下1/);
  assert.match(bad.errors.join(),/8/);
 }
 const night=E.solve([p],[],false,1000,undefined,'晚自习');
 assert.ok(night.best,night.errors.join());assert.deepEqual(night.best[0].plan,p.plan);
 p.plan.find(x=>x.id==='pm'&&x.d===8).lock=false;
 const before=structuredClone(p);
 for(const scope of ['正课','']){
  const r=E.solve([p],[],false,1000,undefined,scope);
  assert.ok(r.best,r.errors.join());assert.ok(E.audit(r.best,[],false,true).ok);
  assert.deepEqual(E.teacherMidday(r.best)[0].afternoonDays,[1,2,3,4,5,6,7,8]);
  for(const lock of p.plan.filter(x=>x.lock))assert.ok(r.best[0].plan.some(x=>x.id===lock.id&&x.lock&&x.d===lock.d&&x.k===lock.k));
 }
 assert.deepEqual(p,before);
});
test('下午第一节跨表按天去重，不同时刻同日只占一天，九天不能联合排课或合并',()=>{
 const a=middayCycle([],[0,1,2,3,4]),b=middayCycle([],[0,5,6,7]);
 b.tasks[0].c='3';b.days[0][5]='13:00-13:45';
 assert.equal(E.teacherMidday([a,b])[0].afternoon,8);
 assert.ok(E.audit([a,b],[],false,true).ok);
 b.tasks[0].n++;b.plan.push({id:'pm',d:8,k:5,lock:true});
 for(const p of [a,b])assert.ok(E.audit([p],[],false,true).ok);
 assert.equal(E.teacherMidday([a,b])[0].afternoon,9);
 assert.ok(!E.solve([a,b],[],false,1000).best);
 assert.throws(()=>E.merge([a,b],[],false,'合并','all'),/下午|下1/);
});
test('下午第一节只有八天额度，跨科待排九天时提前提示，放开一个下二后可解',()=>{
 const p=middayCycle([0,1,2,3],[4,5,6,7,8]);
 p.plan=[];
 for(const q of p.tasks)q.windows=p.days.map((day,d)=>({d,times:[day[5]]}));
 const bad=E.solve([p],[],false,1000);
 assert.ok(!bad.best);assert.match(bad.errors.join(),/甲.*下午第一节.*8/);
 p.tasks[0].windows.push({d:0,times:[p.days[0][6]]});
 const result=E.solve([p],[],false,1000);
 assert.ok(result.best,result.errors.join());
 assert.equal(E.teacherMidday(result.best)[0].afternoon,8);
 assert.ok(result.best[0].plan.some(v=>v.d===0&&v.k===6));
});
test('午间两节跨午休连排时分别计入，老平台上1早读不占上午节序',()=>{
 const p=middayCycle([0],[]);
 const day=[...p.days[0].slice(0,-1),'16:00-16:45','17:00-17:45','18:00-18:45','19:00-19:45','20:00-20:45','21:00-21:45'];
 p.days=p.days.map(()=>day.slice());p.autoRules={pairs:[],doubles:[]};
 p.segments={[day[0]]:'上午'};
 p.tasks[0].b=p.tasks[0].n=2;
 const [r]=E.teacherMidday([p]);
 assert.deepEqual([r.morning,r.afternoon,r.both,r.total],[1,1,1,2]);
 assert.deepEqual(r.bothDays,[1]);
});
test('下午第一节手动调课按交换后统计，不能新增第九天或把固定班会放进第九天',()=>{
 const p=middayCycle([9],[0,1,2,3,4,5,6,7]);
 p.teachers={'1':'甲'};
 const board=E.boardStatus(p,[]);
 for(let i=0;i<2;i++){
  assert.match(board.preview(0)(-1,8,5),/下午|下1/);
  assert.equal(board.preview(1)(-1,8,5),'');
 }
 assert.throws(()=>E.fixActivities(p,[],['1'],[[8,5]],'班会',true,false,()=>'fixed'),/下午|下1/);
});
test('旧表已排齐时，分别优化午间两节的同日天数和总节数，锁定课程不动',()=>{
 for(const [am,pm,expected] of [
  [[0,1,2,3,4],[0,1,2,3,4],[4,9]],
  [[0,1,2,3,4,5,6,7,8],[5,6,7,8,9,10,11],[4,15]]
 ]){
  const p=middayCycle(am,pm);
  const last=p.plan.at(-1);last.lock=false;
  p.tasks[1].windows=[...pm.map(d=>({d,times:[p.days[d][5]]})),{d:last.d,times:[p.days[last.d][6]]}];
  // Exercise the fast path for an already-complete timetable of 100+ lessons.
  for(const id of ['3','4']){
   p.tasks.push({id,c:id,s:'活动',t:'',activity:true,n:48,b:1,period:'正课'});
   for(let d=0;d<12;d++)for(let k=1;k<=4;k++)p.plan.push({id,d,k,lock:true});
  }
  const before=structuredClone(p),r=E.solve([p],[],false,2000,undefined,'正课');
  assert.ok(r.best,r.errors.join());assert.ok(E.audit(r.best,[],false,true).ok);
  const [row]=E.teacherMidday(r.best);
  assert.deepEqual([row.both,row.total],expected);
  assert.ok(r.best[0].plan.some(x=>x.id==='pm'&&x.d===last.d&&x.k===6));
  for(const lock of p.plan.filter(x=>x.lock))assert.ok(r.best[0].plan.some(x=>x.id===lock.id&&x.lock&&x.d===lock.d&&x.k===lock.k));
  assert.deepEqual(p,before);
 }
});
test('节次限额可替换或停用旧表默认下1上限，仍保留午间统计和调休',()=>{
 const p=middayCycle([0,1,2],[0,1,2,3,4,5,6,7,8]);
 assert.deepEqual(E.periodLimits(p),[{key:'下午1',type:'max',days:8}]);
 assert.deepEqual(E.periodLimits(threeBands()),[]);
 for(const limits of [[],[{key:'上午4',type:'max',days:3}]]){
  p.periodLimits=limits;
  const before=structuredClone(p),r=E.solve([p],[],false,1000);
  assert.ok(r.best,r.errors.join());assert.ok(E.audit(r.best,[],false,true).ok);
  assert.deepEqual(E.periodLimits(r.best[0]),limits);
  assert.equal(E.teacherMidday(r.best)[0].afternoon,9);
  assert.ok(E.teacherRest(r.best)[0].free.length);
  assert.deepEqual(p,before);
 }
 p.periodLimits[0].days=2;
 assert.equal(E.limitReport([p])[0].violation,1);
 const failed=E.solve([p],[],false,1000,undefined,'正课');
 assert.ok(!failed.best);assert.match(failed.errors.join(),/甲/);
});
test('节次限额按教师跨班计数，已排齐的旧表也能满足同节次上下限',()=>{
 const p=middayCycle([0,1],[2,3]);
 p.slotNames.上午2='晨间第二节';
 p.periodLimits=['min','max'].map(type=>({key:'上午2',type,days:2}));
 for(const x of p.plan)x.lock=x.d%2===0;
 // Trigger the fast path for existing full schedules without adding new teachers.
 for(const id of ['3','4']){
  p.tasks.push({id,c:id,t:'',activity:true,s:'活动',b:1,n:48,period:'正课'});
  for(let d=0;d<12;d++)for(let k=1;k<=4;k++)p.plan.push({id,d,k,lock:true});
 }
 const low=E.limitReport([p]).find(r=>r.type==='min');
 assert.deepEqual([low.teacher,low.band,low.actual,low.violation],['甲','正课',0,2]);
 assert.ok(!E.audit([p],[],false,true).ok);
 const before=structuredClone(p);
 for(const scope of ['正课','']){
  const r=E.solve([p],[],false,2000,undefined,scope);
  assert.ok(r.best,r.errors.join());assert.ok(E.audit(r.best,[],false,true).ok);
  const lessons=r.best[0].plan.filter(x=>['am','pm'].includes(x.id)&&x.k===2);
  assert.equal(new Set(lessons.map(x=>x.d)).size,2);
  const report=E.limitReport(r.best);
  assert.equal(report.length,2);
  assert.ok(report.every(row=>row.teacher==='甲'&&row.actual===2&&row.violation===0));
  for(const row of report)assert.deepEqual(row.dates,lessons.map(x=>x.d+1).sort((a,b)=>a-b));
  assert.deepEqual(p,before);
 }
 p.plan.forEach(x=>x.lock=true);
 const bad=E.solve([p],[],false,1000);
 assert.ok(!bad.best);assert.match(bad.errors.join(),/甲/);
});
test('工作台仅标记超限教师对应的节次，连排逐节判断，下限不足不误标已有课',()=>{
 const p=middayCycle([0,1],[2]);
 p.tasks[0].b=2;p.tasks[0].n=4;
 for(const x of p.plan)if(x.id==='am')x.k--;
 p.tasks.push({id:'other',c:'3',t:'乙',s:'语文',n:1,b:1,period:'正课'});
 p.plan.push({id:'other',d:0,k:4});
 p.periodLimits=[{key:'上午4',type:'max',days:1},{key:'下午1',type:'min',days:2}];
 const board=E.boardStatus(p,[]);
 assert.ok(E.limitReport([p]).some(r=>r.type==='min'&&r.blocking));
 for(const i of [0,1]){
  assert.match(board.issues[i],/甲.*午前.*超过 1 天/);
  assert.equal(board.issueAt(i,3),'');
  assert.equal(board.issueAt(i,4),board.issues[i]);
 }
 assert.deepEqual(board.issues.slice(2),['','']);
 p.periodLimits[0].days=0;
 assert.match(E.boardStatus(p,[]).issues[3],/乙.*超过 0 天/);
 p.periodLimits=[];
 assert.ok(E.boardStatus(p,[]).issues.every(why=>!why));
});
test('节次限额在手动预览中检查下限，允许同节次跨日移动和草稿继续补排',()=>{
 const p=middayCycle([0,1],[]);
 p.periodLimits=[{key:'上午4',type:'min',days:2}];
 const preview=E.boardStatus(p,[]).preview(0);
 for(let i=0;i<2;i++){
  assert.ok(preview(-1,0,2));
  assert.equal(preview(-1,2,4),'');
 }
 p.plan.pop();
 assert.equal(E.audit([p],[],false,true).errors.length,0);
 assert.equal(E.limitReport([p])[0].violation,1);
 const result=E.solve([p],[],false,1000,undefined,'正课');
 assert.ok(result.best,result.errors.join());
 assert.equal(E.limitReport(result.best)[0].actual,2);
});
test('节次限额支持单排早读和晚自习，未选时段保持原位且教师按时段分开检查',()=>{
 const p=threeBands();
 p.periodLimits=[{key:'早读1',type:'min',days:2},{key:'晚上1',type:'max',days:2},{key:'上午1',type:'max',days:0}];
 const reading=E.solve([p],[],false,1000,undefined,'早自习');
 assert.ok(reading.best,reading.errors.join());
 const readers=E.limitReport(reading.best).filter(v=>v.key==='早读1');
 assert.deepEqual(readers.map(v=>[v.teacher,v.actual,v.dates]),[['甲',2,[1,3]]]);
 const night=E.solve([p],[],false,1000,undefined,'晚自习');
 assert.ok(!night.best);
 p.periodLimits[1].days=3;
 const placed=E.solve([p],[],false,1000,undefined,'晚自习');
 assert.ok(placed.best,placed.errors.join());
 assert.ok(placed.best[0].plan.some(x=>x.id==='math'&&x.d===2&&x.k===1&&x.lock));
 const rows=E.limitReport(placed.best).filter(v=>v.key==='晚上1');
 assert.deepEqual(rows.map(v=>[v.teacher,v.actual]),[['丙',3]]);
 assert.ok(!E.solve([p],[],false,1000).best);
});
test('节次限额跨表按同一教师和日期去重，跨表合计超过上限不能启用',()=>{
 const tables=['1','2'].map((id,i)=>({
  name:id,mutex:[],days:Array.from({length:4},()=>[i?'09:00-09:45':'08:00-08:45','10:00-10:45']),
  tasks:[{id,c:id,s:'数学',t:'甲',n:2,b:1,period:'正课'}],
  plan:[0,1+i].map(d=>({id,d,k:0,lock:true})),periodLimits:[{key:'上午1',type:'max',days:2}]
 }));
 assert.ok(tables.every(p=>E.audit([p],[],false,true).ok));
 assert.ok(!E.audit(tables,[],false,true).ok);
 assert.ok(!E.solve(tables,[],false,1000).best);
 assert.deepEqual(E.limitReport(tables)[0].dates,[1,2,3]);
 tables[1].plan[1].d=1;
 assert.ok(E.audit(tables,[],false,true).ok);
 assert.ok(E.solve(tables,[],false,1000).best);
});
test('9天循环，每日节次可不同，锁定保留',()=>{
 const a=one();a.days=Array.from({length:9},(_,d)=>d<8?['08:00-08:45','09:00-09:45']:['08:00-08:45']);a.tasks[0].n=17;
 const r=E.solve([a],[],false,1000);
 assert.equal(r.best[0].plan.length,17);assert.deepEqual(r.best[0].plan[0],a.plan[0]);
});
test('同一教师跨表重叠15分钟，独立通过但合并失败',()=>{
 const a=one(),b=one('B','08:30-09:15');
 assert.ok([a,b].every(t=>E.audit([t],[],false).ok));assert.throws(()=>E.merge([a,b],[],false,'总','总'),/教师冲突/);
});
test('场地开关以及总人数、同时班数',()=>{
 const a=one(),b=one('B');b.tasks[0].t='李';a.tasks[0].r=b.tasks[0].r='机房';
 const rooms=[{name:'机房',on:true,limit:1,cap:60}];
 assert.ok(E.audit([a,b],rooms,false).ok);
 assert.ok(!E.audit([a,b],rooms,true).ok);
 rooms[0].limit=2;assert.ok(E.audit([a,b],rooms,true).ok);
 rooms[0].cap=59;assert.ok(!E.audit([a,b],rooms,true).ok);
});
test('教师互斥、走班学生及合班占用',()=>{
 const a=one(),b=one('B');b.tasks[0].t='李';a.mutex=[['张','李']];
 assert.match(E.audit([a,b],[],false).errors[0],/互斥/);
 a.mutex=[];a.tasks[0].students=b.tasks[0].students='001';
 assert.match(E.audit([a,b],[],false).errors[0],/学生/);
 a.tasks[0].students='';a.tasks[0].c='A+B';
 assert.match(E.audit([a,b],[],false).errors[0],/班级/);
});
test('逐项检查超排和缺排',()=>{
 const a=one();a.days[0].push('09:00-09:45');a.plan.push({id:'A',d:0,k:1});
 a.tasks.push(one('B').tasks[0]);const r=E.audit([a],[],false);
 assert.match(r.errors[0],/超排/);assert.match(r.missing[0],/缺/);assert.ok(!r.ok);
});
test('连排第二节与禁排时段部分重叠',()=>{
 const a=one();a.days[0].push('09:00-09:45');Object.assign(a.tasks[0],{n:2,b:2,ban:'1@09:30-10:00'});
 assert.match(E.audit([a],[],false).errors[0],/禁排/);
});
test('拒绝5个早读内排同一教师6节课',()=>{
 const d=demo(),p=d.tables[1];p.tasks.filter(a=>a.t==='陈老师').forEach(q=>q.n=2);
 assert.match(E.solve([p],[],false).errors.join(''),/需 6 节，可用 5 节/);
});
test('联合排课、合并、重新校验、保留来源和原始输入',()=>{
 const {tables,rooms}=demo(),original=structuredClone(tables),r=E.solve(tables,rooms,true,3000);
 assert.deepEqual(tables,original);assert.deepEqual(r.errors,[]);
 const before=structuredClone(r.best),out=E.merge(r.best,rooms,true,'合并','m');
 assert.deepEqual(before,r.best);assert.equal(out.plan.length,120);
 assert.ok(out.tasks.every(q=>q.source));assert.ok(E.audit([out],rooms,true).ok);
});
test('超时不能给出未经验证的成功方案',()=>{
 const a=one();a.plan=[];const r=E.solve([a],[],false,0);
 assert.ok(!r.best);assert.match(r.errors[0],/时间已到/);
});

test('大表匹配同时保持分时段课时、双连排、同步课、锁定、教师互斥和场地容量',()=>{
 const p={name:'样例',days:Array.from({length:10},()=>['07:10-07:45','08:00-08:45','09:00-09:45','10:00-10:45','11:00-11:45','19:00-19:45']),
  tasks:[],plan:[{id:'1A',d:0,k:1,lock:true}],rules:[{by:'s',target:'A',slots:['1@08:00-08:45']}],
  autoRules:{pairs:[[{c:'1',s:'A'},{c:'2',s:'B'}]],doubles:[{s:'A',n:2}]},mutex:[['1B','3B']]};
 const rooms=[{name:'场地',cap:50,limit:1,on:true}];
 for(const c of ['1','2','3','4'])for(const s of ['A','B','C','D']){
  const hours=s==='C'?[2,2,2]:[0,6,0];
  p.tasks.push({id:c+s,s,t:c+s,c,n:6,b:1,hours,
   students:s==='D'?'sample-id':'',size:45,r:s==='C'?'场地':''});
 }
 const source=structuredClone(p),events=[];
 const result=E.solve([p],rooms,true,3000,v=>events.push(v));
 assert.ok(result.best);assert.ok(result.attempt);assert.deepEqual(source,p);
 const next=result.best[0];
 assert.ok(E.audit([next],rooms,true).ok);
 assert.deepEqual(next.plan.find(x=>x.lock),p.plan[0]);
 assert.ok(E.solve([{...next,plan:next.plan.map(x=>({...x,lock:true}))}],rooms,true,1000).best);
 assert.ok(events.some(x=>x.stage==='排课'&&x.task?.c&&x.task.s&&x.task.t));
 assert.ok(events.some(x=>x.stage==='优化'&&x.feasible));
 assert.ok(events.every(x=>x.placed>=0&&x.placed<=x.total&&x.total===96));
 assert.equal(events.at(-1).placed,96);assert.equal(events.at(-1).stage,'复核通过');
 assert.ok(!JSON.stringify(events).includes('sample-id'));
});
test('进度按课时而非课组统计，回溯计算只上报当前范围',()=>{
 const p=one();
 p.plan=[];p.tasks[0].b=p.tasks[0].n=2;p.days[0].push('09:00-09:45','19:00-19:45');
 p.tasks.push({...p.tasks[0],id:'night',b:1,n:1,period:'晚自习'});
 const trace=[];
 const answer=E.solve([p],[],false,1000,x=>trace.push(x),'正课');
 assert.ok(answer.best);assert.ok(trace.every(v=>v.total===2));
 assert.equal(trace.at(-1).placed,2);assert.ok(trace.at(-1).feasible);
});

function calendar(){
 const classes=Array.from({length:19},(_,i)=>String(i+1)),platform={sourceId:'example'};
 const p={id:'master',name:'示例',classes,platform,mutex:[],days:Array.from({length:12},()=>['07:00-07:40','08:00-08:45']),tasks:[],plan:[]};
 for(const c of classes){
  p.tasks.push({id:c,c,s:'阅读',t:'教师'+c,b:1,n:12});
  for(let d=0;d<12;d++)p.plan.push({id:c,d,k:d===6?1:0,lock:false});
 }
 const draft=structuredClone(p);
 draft.id+='_pre';
 for(const q of draft.tasks)q.hours=[11,1,0];
 draft.plan[0].d=6;
 E.upgradeReading({tables:[p,draft]});
 return {p,draft};
}
test('正式表与预排共用早读日期，12 天第 7 天休息，19 班逐日排齐 209 节',()=>{
 const {p,draft}=calendar(),days=[0,1,2,3,4,5,7,8,9,10,11];
 assert.deepEqual(p.readingDays,days);assert.deepEqual(draft.readingDays,days);
 assert.equal(E.boardStatus(draft,[]).empty(6,0),'当日不排早读');
 assert.equal(E.boardStatus(draft,[]).empty(6,1),'');
 const bad=E.audit([draft],[],false);
 assert.match(bad.errors.join(),/当日不排早读/);assert.match(bad.missing.join(),/1 班缺早读：第 1 天/);
 const before=structuredClone(draft);
 for(const scope of ['','早自习']){
  const r=E.solve([draft],[],false,2000,undefined,scope);
  assert.ok(r.best,r.errors.join());
  const [out]=r.best;
  assert.ok(E.audit([out],[],false).ok);
  assert.equal(out.plan.filter(x=>x.k===0).length,209);
  for(const c of out.classes)assert.deepEqual(out.plan.filter(x=>x.id===c&&x.k===0).map(x=>x.d).sort((a,b)=>a-b),days);
  if(scope)assert.deepEqual(out.plan.filter(x=>x.k===1),draft.plan.filter(x=>x.k===1));
 }
 assert.deepEqual(draft,before);
 const [master]=E.solve([p],[],false,2000).best;
 assert.deepEqual(master.tasks,p.tasks);assert.ok(E.audit([master],[],false).ok);
 draft.readingDays=[];E.upgradeReading({tables:[p,draft]});
 assert.deepEqual(draft.readingDays,[]);
});
test('不移动休息日锁定早读，计划缺额按班提示，单排正课保留早读原位',()=>{
 const {draft}=calendar();
 draft.plan[0].lock=true;
 assert.match(E.solve([draft],[],false,1000).errors.join(),/当日不排早读/);
 draft.tasks[0].hours=[10,2,0];
 assert.match(E.solve([draft],[],false,1000).errors.join(),/1 班需早读 11 节，任教计划为 10 节/);
 draft.tasks[0].hours=[11,1,0];
 const [next]=E.solve([draft],[],false,1000,undefined,'正课').best;
 assert.deepEqual(next.plan.filter(x=>x.k===0),draft.plan.filter(x=>x.k===0));
 assert.equal(E.audit([next],[],false).ok,false);
 draft.plan.push({id:'unknown',d:13,k:0});
 assert.match(E.audit([draft],[],false).errors.join(),/无对应任务/);
});
test('同一天有多个早读时段时不重复占用，合班早读计入各班',()=>{
 const p=one();
 p.days=Array.from({length:2},()=>['06:30-07:00','07:00-07:40']);
 p.readingDays=[0,1];p.tasks[0].n=2;p.tasks[0].c='A+B';
 p.plan.push({id:'A',d:0,k:1});
 assert.match(E.audit([p],[],false).errors.join(),/同班只能排一节早读/);
 const [next]=E.solve([p],[],false,1000).best;
 assert.deepEqual(E.readingReport(next).map(v=>v.days),[[0,1],[0,1]]);
});
test('只排早读也核对仅有正课、未单独登记班名的班级',()=>{
 const p=one('A','07:00-07:40');
 p.readingDays=[0];p.days[0].push('08:00-08:45');
 p.tasks.push({...one('B').tasks[0],period:'正课'});
 const result=E.solve([p],[],false,1000,undefined,'早自习');
 assert.ok(!result.best);assert.match(result.errors.join(),/B 班需早读 1 节，任教计划为 0 节/);
});
test('旧表晚自习四连不能充作两对，单排和全排均拆到不同晚上，固定三节须提示',()=>{
 const p={name:'四连',mutex:[],days:Array.from({length:2},()=>['08:00-08:45','18:00-18:45','19:00-19:45','20:00-20:45','21:00-21:45']),
  tasks:[{id:'a',s:'数学',t:'甲',c:'06',b:1,n:5,hours:[0,1,4]},{id:'b',s:'语文',t:'乙',c:'06',b:1,n:4,period:'晚自习'}],
  plan:[{id:'a',d:0,k:0,lock:true}]};
 for(const d of [0,1])for(let k=1;k<=4;k++)p.plan.push({id:d?'b':'a',d,k,lock:k===1});
 const original=structuredClone(p);
 assert.ok(E.eveningReport(p).every(v=>v.pairs===0&&v.singles.length===4));
 assert.equal(E.eveningIssues(p).length,4);
 for(const scope of ['','晚自习']){
  const r=E.solve([p],[],false,2000,undefined,scope);
  assert.ok(r.best,r.errors.join());
  assert.deepEqual(E.eveningIssues(r.best[0]),[]);
  assert.ok(E.eveningReport(r.best[0]).every(v=>v.pairs===2&&v.aligned===2));
  for(const locked of p.plan.filter(v=>v.lock))assert.ok(r.best[0].plan.some(x=>x.lock&&x.id===locked.id&&x.d===locked.d&&x.k===locked.k));
 }
 assert.deepEqual(p,original);
 p.plan[2].lock=p.plan[4].lock=true;
 const blocked=E.solve([p],[],false,Infinity,undefined,'晚自习');
 assert.ok(!blocked.best);assert.match(blocked.errors.join(),/第 1 天 06.*教师 甲.*最多 2 节/);
});
test('晚自习上限跨任务、班级组合和学科检查，白天课和其他班另计',()=>{
 const p={name:'合班',mutex:[],days:[['08:00-08:45','18:00-18:45','19:00-19:45','20:00-20:45','21:00-21:45']],
  tasks:[{id:'a',s:'数学',t:'甲',c:'1+2',b:2,n:2,period:'晚自习'},{id:'b',s:'语文',t:'甲',c:'2',b:1,n:1,period:'晚自习'}],plan:[]};
 for(const [s,t,reason] of [['语文','甲','教师 甲'],['数学','乙','科目 数学']]){
  Object.assign(p.tasks[1],{s,t});
  const result=E.solve([p],[],false,1000);
  assert.ok(!result.best);assert.ok(result.errors.join().includes(reason));assert.match(result.errors.join(),/最多 2 节/);
 }
 Object.assign(p.tasks[1],{s:'数学',t:'甲',c:'3',n:2});
 assert.ok(E.solve([p],[],false,1000).best);
 p.tasks=[{...p.tasks[0],n:3,b:3}];
 assert.ok(!E.solve([p],[],false,1000).best);
});
test('晚自习已成对但分散两晚，单排和全排都尽量集中为同师前后各一班',()=>{
 const p={name:'跨班集中',mutex:[],days:Array.from({length:3},()=>['08:00-08:45','18:00-18:45','19:00-19:45','20:00-20:45','21:00-21:45']),
  tasks:[{id:'day',c:'1',s:'数学',t:'甲',n:1,b:1,period:'正课'},
   ...['1','2'].map(c=>({id:c,c,s:'数学',t:'甲',n:2,b:1,period:'晚自习'}))]};
 for(const start of [1,3])for(const scope of ['晚自习','']){
  p.plan=[{id:'day',d:1,k:0,lock:true},...[0,1].flatMap(i=>[
   {id:'1',d:0,k:start+i,lock:true},{id:'2',d:1,k:4-start+i,lock:false}])];
  const original=structuredClone(p);
  assert.ok(E.eveningReport(p).every(g=>g.pairs===1));
  const r=E.solve([p],[],false,1500,undefined,scope);
  assert.ok(r.best,r.errors.join());assert.ok(E.audit(r.best,[],false).ok);
  const [out]=r.best;
  const night=out.plan.filter(x=>x.id!=='day').sort((a,b)=>a.k-b.k);
  assert.deepEqual(night.map(x=>[x.d,x.k]),[[0,1],[0,2],[0,3],[0,4]]);
  assert.deepEqual(night.map(x=>x.id),start===1?['1','1','2','2']:['2','2','1','1']);
  assert.deepEqual(E.eveningIssues(out),[]);
  for(const x of original.plan.filter(x=>x.lock))assert.deepEqual(out.plan.find(y=>y.id===x.id&&y.k===x.k),x);
  assert.deepEqual(p,original);
 }
});
test('晚自习同师跨班四节为软偏好，受禁排限制仍可分晚排齐双节',()=>{
 const days=Array.from({length:2},()=>['18:00-18:45','19:00-19:45','20:00-20:45','21:00-21:45']);
 const p={name:'错开晚课',mutex:[],days,rules:[{by:'t',target:'甲',slots:['0@21:00-21:45']}],
  tasks:['1','2'].map(c=>({id:c,c,s:'语文',t:'甲',n:2,b:1,period:'晚自习'})),
  plan:[0,1].map(k=>({id:'1',d:0,k,lock:true}))};
 const r=E.solve([p],[],false,1500);
 assert.ok(r.best,r.errors.join());assert.ok(E.audit(r.best,[],false).ok);
 const [out]=r.best;
 assert.deepEqual(out.plan.filter(x=>x.id==='2').map(x=>x.d),[1,1]);
 assert.ok(E.eveningReport(out).every(g=>g.pairs===1));
 for(const x of p.plan)assert.deepEqual(out.plan.find(y=>y.id===x.id&&y.k===x.k),x);
});
test('晚自习同师跨班从四晚集中到两晚时，仍保持同班同科隔天和每晚两节上限',()=>{
 const p={name:'集中与隔天',mutex:[],days:Array.from({length:4},()=>['18:00-18:45','19:00-19:45','20:00-20:45','21:00-21:45']),
  tasks:['1','2'].map(c=>({id:c,c,s:'物理',t:'甲',n:4,b:1,period:'晚自习'})),plan:[]};
 for(const d of [0,2])for(const k of [0,1])p.plan.push({id:'1',d,k,lock:true},{id:'2',d:d+1,k:k+2});
 assert.deepEqual(E.eveningRepeats(p),[]);
 const r=E.solve([p],[],false,1500,undefined,'晚自习');
 assert.ok(r.best,r.errors.join());assert.ok(E.audit(r.best,[],false).ok);
 const [out]=r.best;
 assert.deepEqual(E.eveningRepeats(out),[]);assert.deepEqual(E.eveningIssues(out),[]);
 assert.ok(E.eveningReport(out).every(g=>g.aligned===2));
 for(const d of [0,2])assert.deepEqual(out.plan.filter(x=>x.d===d).sort((a,b)=>a.k-b.k).map(x=>x.id),['1','1','2','2']);
});
test('晚自习按实际夜晚统计同师跨班，联合表、合班和普通四连不会重复计数',()=>{
 const days=[['08:00-08:45','18:00-18:45','19:00-19:45','20:00-20:45','21:00-21:45']];
 const first={days,tasks:[{id:'a',t:'甲',c:'1+2',b:2},{id:'b',t:'甲',c:'3',b:1}],plan:[{id:'a',d:0,k:1},{id:'b',d:0,k:0}]};
 const second={days,tasks:[{id:'a',t:'甲',c:'3',b:2}],plan:[{id:'a',d:0,k:3}]};
 const [v]=E.teacherEvenings([first,second]);
 assert.equal(v.days.size,1);assert.equal(v.total,4);assert.equal(v.full,1);
 for(const c of ['1+2','2','2+3']){
  second.tasks[0].c=c;
  assert.equal(E.teacherEvenings([first,second])[0].full,0);
 }
});
test('晚自习同班同科换老师仍尽量隔天，已配对的旧表也优化相邻日和循环首尾',()=>{
 const p={name:'隔天',mutex:[],days:Array.from({length:4},()=>['08:00-08:45','18:00-18:45','19:00-19:45']),
  tasks:[{id:'day',s:'数学',t:'甲',c:'1',b:1,n:1,period:'正课'},
   ...['甲','乙'].map(t=>({id:t,s:'数学',t,c:'1',b:1,n:2,period:'晚自习'}))],plan:[]};
 const locked=[{id:'day',d:1,k:0,lock:true},...[1,2].map(k=>({id:'甲',d:0,k,lock:true}))];
 for(const d of [1,3,null])for(const scope of ['晚自习','']){
  p.plan=d===null?locked:[...locked,...[1,2].map(k=>({id:'乙',d,k}))];
  const r=E.solve([p],[],false,1000,undefined,scope);
  assert.ok(r.best,r.errors.join());assert.ok(E.audit(r.best,[],false).ok);
  const [out]=r.best;
  assert.deepEqual(out.plan.filter(x=>x.id==='乙').map(x=>x.d),[2,2]);
  assert.ok(E.eveningReport(out).every(g=>g.pairs===1));
  for(const x of locked)assert.ok(out.plan.some(y=>y.lock&&x.id===y.id&&x.d===y.d&&x.k===y.k));
 }
});
test('合班晚自习双节计入各班，同科独立双节优先隔天',()=>{
 const p={name:'合班隔天',mutex:[],days:Array.from({length:4},()=>['18:00-18:45','19:00-19:45']),
  tasks:[{id:'joint',s:'物理',t:'甲',c:'1+2',b:2,n:2,period:'晚自习'},
   {id:'solo',s:'物理',t:'甲',c:'2',b:2,n:2,period:'晚自习'}],
  plan:[{id:'joint',d:0,k:0,lock:true}]};
 const r=E.solve([p],[],false,1000);
 assert.ok(r.best,r.errors.join());assert.ok(E.audit(r.best,[],false).ok);
 assert.equal(r.best[0].plan.find(x=>x.id==='solo').d,2);
 assert.deepEqual(r.best[0].plan.find(x=>x.id==='joint'),p.plan[0]);
});
test('晚自习双节优先于隔天，禁排使整对无处可放时允许拆单节',()=>{
 const days=Array.from({length:6},()=>['18:00-18:45','19:00-19:45']);
 const slots=[2,4].map(d=>d+'@'+days[d][1]);
 for(const d of [3,5])for(const time of days[d])slots.push(d+'@'+time);
 const p={name:'双节优先',mutex:[],days,rules:[{by:'t',target:'甲',slots}],
  tasks:[{id:'a',s:'语文',t:'甲',c:'1',b:1,n:4,period:'晚自习'}],
  plan:[0,1].map(k=>({id:'a',d:0,k,lock:true}))};
 for(const pairs of [2,1]){
  if(pairs===1)for(const time of days[1])slots.push('1@'+time);
  const r=E.solve([p],[],false,1000);
  assert.ok(r.best,r.errors.join());assert.ok(E.audit(r.best,[],false).ok);
  const [out]=r.best;
  assert.equal(E.eveningReport(out)[0].pairs,pairs);
  assert.deepEqual(out.plan.filter(x=>!x.lock).map(x=>x.d).sort(),pairs===2?[1,1]:[2,4]);
 }
});
test('走班同步晚自习只有晚二晚三可用时，保留双节并隔天，兼容半对锁定',()=>{
 const days=Array.from({length:4},()=>['18:00-18:45','19:00-19:45','20:00-20:45','21:00-21:45']);
 const tasks=['历史','物理'].map((s,i)=>({s,c:String(11+i),t:'师'+i,id:'课'+i,b:1,n:4,period:'晚自习'}));
 const p={name:'走班',mutex:[],tasks,plan:[],days,autoRules:{pairs:[tasks.map(({c,s})=>({c,s}))],doubles:[]},
  rules:[{by:'school',slots:days.flatMap((day,d)=>[d+'@'+day[0],d+'@'+day[3]])}]};
 for(const plan of [[],[{id:'课0',d:0,k:1,lock:true}]]){
  const r=E.solve([{...p,plan}],[],false,1500,undefined,'晚自习');
  assert.ok(r.best,r.errors.join());
  const [out]=r.best;
  assert.ok(E.audit(r.best,[],false).ok);
  assert.ok(E.eveningReport(out).every(g=>g.pairs===2));
  assert.deepEqual(E.eveningRepeats(out),[]);
  const times=id=>out.plan.filter(x=>x.id===id).map(x=>x.d+'@'+x.k).sort();
  assert.deepEqual(times('课0'),times('课1'));
  if(plan.length)assert.ok(out.plan.some(x=>x.id==='课0'&&x.d===0&&x.k===1&&x.lock));
 }
});
test('相邻晚按班级学科去重，区分白天、休息日、跨循环以及一两天短周期',()=>{
 const p={days:Array.from({length:5},()=>['08:00-08:45','18:00-18:45','19:00-19:45']),
  tasks:[{id:'a',s:'外语',t:'甲',c:'1+2',b:2},{id:'b',s:'英语',t:'乙',c:'1',b:1},{id:'c',s:'自习',t:'丙',c:'3',b:1}],
  plan:[{id:'a',d:0,k:1},{id:'b',d:1,k:0},{id:'a',d:2,k:1},{id:'b',d:4,k:1},{id:'c',d:1,k:2},{id:'c',d:2,k:2}]};
 assert.deepEqual(E.eveningRepeats(p),[{c:'1',s:'外语',d:4,next:0}]);
 p.days.length=2;
 p.plan=[{id:'a',d:0,k:1},{id:'b',d:1,k:1},{id:'b',d:1,k:2}];
 assert.deepEqual(E.eveningRepeats(p),[{c:'1',s:'外语',d:0,next:1}]);
 assert.deepEqual(E.eveningRepeats({...p,days:p.days.slice(0,1),plan:p.plan.slice(0,1)}),[]);
});
test('19 班 12 天 892 节晚自习，半对锁定、教师跨班与禁排下无超限且尽量只留奇数单节',()=>{
 const p={name:'样本',mutex:[],tasks:[],plan:[],rules:[],days:Array.from({length:12},()=>['18:00-18:45','19:00-19:45','20:00-20:45','21:00-21:45'])};
 for(let c=0;c<19;c++){
  const hours=c<14?[10,8,8,6,6,5,5]:[8,8,8,6,6,5,3];
  for(const [j,n] of hours.entries())p.tasks.push({id:'c'+c+'_'+j,c:String(c+1),s:'科'+j,t:'师'+Math.floor(c/3)+'_'+j,n,b:1,period:'晚自习'});
  if(c>=14)p.rules.push({by:'c',target:String(c+1),slots:p.days[6].map(t=>'6@'+t)});
  for(const d of [1,4])p.plan.push({id:'c'+c+'_'+((c+d)%5),d,k:(d+c)%4,lock:true});
 }
 for(let i=0;i<7;i++)p.rules.push({by:'t',target:'师'+i+'_0',slots:['0@18:00-18:45','2@20:00-20:45','8@21:00-21:45']});
 const r=E.solve([p],[],false,5000);
 assert.ok(r.best,r.errors.join());assert.ok(E.audit(r.best,[],false).ok);
 const t=r.best[0],groups=E.eveningReport(t);
 assert.equal(t.plan.length,892);assert.deepEqual(E.eveningIssues(t),[]);
 assert.equal(t.plan.filter(x=>x.lock).length,38);
 assert.equal(groups.filter(g=>g.even).reduce((a,g)=>a+g.pairs,0),356);
 assert.equal(groups.reduce((a,g)=>a+g.singles.length,0),38);
});
test('晚自习按班级和教师汇总计划，同科换老师不算连排，跨任务和合班按实际教师计入',()=>{
 const p={days:[['08:00-08:45','18:00-18:45','19:00-19:45','20:00-20:45','21:00-21:45']],tasks:[],plan:[]};
 for(const [k,t] of ['甲','甲','乙','甲','甲'].entries()){
  const id=String(k);
  p.tasks.push({id,c:'1+2',s:k===4?'阅读':'语文',t,n:1,b:1,hours:k?[0,0,1]:[0,1,0]});
  p.plan.push({id,d:0,k,lock:k===1});
 }
 const report=E.eveningReport(p);
 assert.equal(report.length,4);
 for(const g of report){
  assert.equal(g.n,g.t==='甲'?3:1);
  assert.equal(g.pairs,g.t==='甲'?1:0);
  assert.equal(g.singles.length,1);
  assert.equal(g.singles[0].k,g.t==='甲'?1:2);
  assert.equal(g.singles[0].lock,g.t==='甲');
  assert.equal(g.even,false);
 }
});
test('已有零散的晚自习按偶数计划重新配对，跨班教师、锁定及白天课时不变',()=>{
 const p={name:'晚课',mutex:[],tasks:[],plan:[],days:Array.from({length:6},()=>['08:00-08:45','18:00-18:45','19:00-19:45','20:00-20:45','21:00-21:45'])};
 for(let c=0;c<6;c++){
  for(let i=0;i<4;i++)p.tasks.push({id:c+'_'+i,c:String(c),s:['数学','语文','外语','物理'][i],t:'师'+Math.floor(c/2)+'_'+i,n:6,b:1,hours:[0,0,6]});
  for(let d=0;d<6;d++)for(let k=1;k<=4;k++)p.plan.push({id:c+'_'+((k+c)%4),d,k,lock:d===0&&k===1});
  p.tasks.push({id:'day'+c,c:String(c),s:'数学',t:'师'+Math.floor(c/2)+'_0',n:1,b:1,period:'正课'});
  p.plan.push({id:'day'+c,d:c,k:0,lock:false});
 }
 const original=structuredClone(p);
 assert.ok(E.audit([p],[],false).ok);
 assert.ok(E.eveningReport(p).every(g=>g.pairs===0));
 for(const scope of ['晚自习','']){
  const result=E.solve([p],[],false,2000,undefined,scope);
  assert.ok(result.best,result.errors.join());
  assert.ok(E.audit(result.best,[],false).ok);
  const [out]=result.best;
  assert.ok(E.eveningReport(out).every(g=>g.even&&g.n===6&&g.pairs===3&&g.aligned===3));
  for(const x of p.plan.filter(x=>x.lock))assert.deepEqual(out.plan.find(y=>y.id===x.id&&y.lock),x);
  if(scope)assert.deepEqual(out.plan.filter(x=>x.k===0),p.plan.filter(x=>x.k===0));
 }
 assert.deepEqual(p,original);
});
test('只有一个完整晚自习时段时优先分配给偶数计划，不用奇数计划抢占',()=>{
 const p={name:'只余一对',mutex:[],days:Array.from({length:4},()=>['18:00-18:45','19:00-19:45']),tasks:[],plan:[]};
 for(const [id,n] of [['甲',3],['乙',2],['丙',1],['丁',1],['戊',1]])p.tasks.push({id,t:id,s:'自习',c:'1',b:1,n});
 p.plan=['丙','丁','戊'].map((id,d)=>({id,d,k:0,lock:true}));
 const r=E.solve([p],[],false,1000);
 assert.ok(r.best,r.errors.join());assert.ok(E.audit(r.best,[],false).ok);
 const [odd,even]=E.eveningReport(r.best[0]);
 assert.equal(odd.pairs,0);assert.equal(even.pairs,1);
});
test('晚自习保留禁排、锁定单节和奇数余课，偶数计划无法配对时仍排齐',()=>{
 const p={name:'优先',mutex:[],days:Array.from({length:3},()=>['18:00-18:45','19:00-19:45']),tasks:[],plan:[]};
 for(const [id,n] of [['甲',2],['乙',3],['丙',1]])p.tasks.push({id,t:id,s:'自习',c:'1',b:1,n,period:'晚自习'});
 p.plan=[{id:'丙',d:0,k:0,lock:true},{id:'乙',d:1,k:1,lock:true}];
 p.rules=[{by:'t',target:'甲',slots:['0@19:00-19:45']}];
 const r=E.solve([p],[],false,1000);
 assert.ok(r.best,r.errors.join());assert.ok(E.audit(r.best,[],false).ok);
 const [a,b,c]=E.eveningReport(r.best[0]);
 assert.equal(a.pairs,1);assert.equal(b.pairs,1);assert.equal(b.singles.length,1);assert.equal(c.singles.length,1);
 assert.ok(c.singles[0].lock);
 p.rules.push({by:'t',target:'甲',slots:['2@18:00-18:45']});
 const limited=E.solve([p],[],false,1000);
 assert.ok(limited.best,limited.errors.join());assert.ok(E.audit(limited.best,[],false).ok);
 assert.equal(E.eveningReport(limited.best[0])[0].singles.length,2);
});
test('同一位老师跨两项任务补齐锁定半对，只有晚二晚三可用时仍识别连续两节',()=>{
 const p={name:'错位',mutex:[],tasks:[],plan:[],days:[['18:00-18:45','19:00-19:45','20:00-20:45','21:00-21:45']]};
 for(const id of ['a','b'])p.tasks.push({id,t:'甲',s:'语文',c:'1',b:1,n:1,period:'晚自习'});
 p.plan=[{id:'a',d:0,k:1,lock:true}];
 const regular=E.solve([p],[],false,1000);
 assert.equal(E.eveningReport(regular.best[0])[0].aligned,1);
 p.rules=[{by:'c',target:'1',slots:['0@18:00-18:45','0@21:00-21:45']}];
 const [out]=E.solve([p],[],false,1000).best;
 assert.ok(E.audit([out],[],false).ok);
 const [g]=E.eveningReport(out);
 assert.equal(g.pairs,1);assert.equal(g.aligned,0);
});
test('晚自习按晚一晚二、晚三晚四配对，保留奇数单节和其他时段',()=>{
 const p={name:'示例',mutex:[],days:Array.from({length:6},()=>['09:00-09:45','18:00-18:45','19:00-19:45','20:00-20:45','21:00-21:45']),tasks:[],plan:[]};
 for(const c of ['1','2','3','4']){
  for(const [s,n] of [['甲',8],['乙',8],['丙',5],['丁',3]])p.tasks.push({id:c+s,c,s,t:c+s,b:1,n,period:'晚自习'});
  p.tasks.push({id:c,c,s:'正课',t:c,b:1,n:1,period:'正课'});
  p.plan.push({id:c,d:0,k:0,lock:true});
 }
 for(const scope of ['','晚自习']){
  const r=E.solve([p],[],false,2000,undefined,scope);
  assert.ok(r.best,r.errors.join());assert.ok(E.audit(r.best,[],false).ok);
  const {plan}=r.best[0];
  for(const lock of p.plan)assert.deepEqual(plan.find(x=>x.id===lock.id),lock);
  for(const c of ['1','2','3','4']){
   let pairs=0;
   for(let d=0;d<6;d++){
    const row=plan.filter(x=>x.id.startsWith(c)&&x.d===d&&x.k>0).sort((a,b)=>a.k-b.k);
    assert.equal(row.length,4);
    for(const k of [0,2])if(row[k].id===row[k+1].id)pairs++;
   }
   assert.equal(pairs,11);
  }
 }
});
test('正课优先同半日连排，午休两侧不算连排，禁排和锁定优先',()=>{
 const p=one();
 p.days=[['08:00-08:45','09:00-09:45','14:00-14:45','15:00-15:45']];
 p.tasks[0].n=2;p.plan[0].k=1;
 p.tasks.push({...p.tasks[0],id:'B',s:'数学',t:'王'});
 const check=expected=>{
  const [next]=E.solve([p],[],false,1000).best;
  assert.ok(E.audit([next],[],false).ok);
  assert.deepEqual(next.plan.find(x=>x.lock),p.plan[0]);
  assert.deepEqual(next.plan.filter(x=>x.id==='A').map(x=>x.k).sort(),expected);
 };
 check([0,1]);
 p.tasks[0].ban='1@08:00-08:45,1@15:00-15:45';
 check([1,2]);
});
