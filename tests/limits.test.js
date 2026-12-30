const {test}=require('node:test'),assert=require('node:assert/strict');
const E=require('../src/scheduler/engine');

const task=(id,c='1',n=1)=>({id,c,s:'数学',t:'教师'+id,n,b:1,period:'正课'});
const table=(count,tasks,type='min',days=1)=>({
 name:'容量测试',mutex:[],tasks,plan:[],
 days:Array.from({length:count},()=>['08:00-08:45','14:00-14:45']),
 periodLimits:[{key:'下午1',type,days}]
});
function preflightError(p,pattern){
 const events=[],before=structuredClone(p);
 const result=E.solve([p],[],false,1000,v=>events.push(v.stage),'正课');
 assert.ok(!result.best);
 assert.match(result.errors.join(),pattern);
 assert.ok(!events.includes('排课'));
 assert.deepEqual(p,before);
}
function feasible(...tables){
 const result=E.solve(tables,[],false,1500);
 assert.ok(result.best,result.errors.join());
 assert.ok(E.audit(result.best,[],false,true).ok);
 return result.best;
}

test('节次下限按班级和实际可用时刻统算，单人均可满足但全校容量不足时提前提示',()=>{
 const p=table(12,Array.from({length:48},(_,i)=>task('q'+i,String(i%19+1),5)),'min',5);
 p.rules=[{by:'grade',target:'年级',slots:p.days[6].map(t=>'6@'+t)}];
 preflightError(p,/下午第一节.*下限.*240 个位置.*209 个/);
});

test('下限预检扣除锁定和班级禁排，合班课只需占用一次教师名额',()=>{
 const p=table(3,[task('a','1+2'),task('b'),task('c')]);
 p.plan=[{id:'a',d:0,k:1,lock:true}];
 p.rules=[{by:'c',target:'1',slots:['2@14:00-14:45']}];
 preflightError(p,/下限.*2 个位置.*1 个/);
 p.rules=[];
 const [result]=feasible(p);
 assert.equal(result.plan.filter(x=>x.k===1).length,3);
 assert.ok(E.limitReport([result]).every(v=>v.actual===1));
});

test('全校节次上限不足时提前提示，增加一节其他时段后可以排齐',()=>{
 const p=table(3,[task('a','1',3),task('b','1',3)],'max',1);
 preflightError(p,/下午第一节.*还需排 3 节.*上限.*2 节/);
 p.days[1].push('15:00-15:45');
 const [result]=feasible(p);
 assert.equal(result.plan.filter(x=>x.k===1).length,2);
});

test('跨表同班不同时刻分开占位，同一教师同天授两节时按一天扣减上限',()=>{
 const a=table(1,[task('a')]),b=table(1,[task('b')]);
 b.days[0][1]='15:00-15:45';
 assert.equal(E.limitReport(feasible(a,b)).length,2);
 for(const p of [a,b]){
  p.days[0].shift();
  p.tasks[0].t='教师甲';
  p.periodLimits.push({key:'下午1',type:'max',days:1});
 }
 assert.ok(E.limitReport(feasible(a,b)).every(v=>v.actual===1));
});

test('联合排课中无时段要求的任务可全部排到早读，不能误报正课下限不足',()=>{
 const a=table(1,[task('a')]),b=table(1,[task('b')]);
 a.days[0]=['07:00-07:45','08:00-08:45'];
 delete a.tasks[0].period;
 const [result]=feasible(a,b);
 assert.equal(result.plan[0].k,0);
});
