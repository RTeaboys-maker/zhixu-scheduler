const {test}=require('node:test'),assert=require('node:assert/strict'),E=require('./engine'),demo=require('./demo');
const one=(name='A',slot='08:00-08:45')=>({name,days:[[slot]],mutex:[],tasks:[{id:name,c:name,s:'语文',t:'张',n:1,b:1,size:30}],plan:[{id:name,d:0,k:0,lock:true}]});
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
