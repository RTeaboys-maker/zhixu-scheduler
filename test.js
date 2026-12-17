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
