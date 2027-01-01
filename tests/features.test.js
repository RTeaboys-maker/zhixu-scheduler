
const {test}=require('node:test'),assert=require('node:assert/strict'),X=require('@e965/xlsx'),Excel=require('../src/io/xlsx-output'),E=require('../src/scheduler/engine');
const B=require('../src/io/books')(E,X,Excel);
const transferRules=require('../src/scheduler/rule-import'),validateWorkspace=require('../src/scheduler/validation');
function sample(){
 const days=[['07:10-07:40','08:00-08:45','08:55-09:40','19:00-19:45']];
 const tasks=['语文','数学','物理','活动'].map((s,i)=>({id:'q'+i,c:'01',t:['甲','乙','丙',''][i],s,b:1,n:1,activity:i===3}));
 const plan=tasks.map((q,k)=>({id:q.id,d:0,k,lock:false}));
 return {days,tasks,plan,grade:'2025',name:'示例',mutex:[],use:false};
}
function importSample(id){
 return {...sample(),id,type:'行政班',name:id};
}
test('跨表导入按班号和节次合并禁排，不用来源编号覆盖任务，预览不改两张表',()=>{
 const a=importSample('from'),b=importSample('to');
 a.days.push([...a.days[0]]);
 a.tasks[1].id='src';a.plan[1].id='src';a.tasks[1].period='正课';
 a.rules=[
  {by:'id',target:'src',slots:['0@08:00-08:45','0@07:10-07:40','1@08:00-08:45']},
  {by:'c',target:'01',slots:['0@08:55-09:40']},
  {by:'s',target:'语文',slots:['0@19:00-19:45']},
  {by:'t',target:'无对应教师',slots:['0@19:00-19:45']}
 ];
 b.days[0][1]='08:05-08:50';b.slotNames={'上午1':'晨间第一节'};
 for(const q of b.tasks)q.c='1班';
 b.rules=[{by:'c',target:'1班',slots:['0@19:00-19:45']}];
 const original=structuredClone([a,b]),types=['id','c','t'];
 const {next,skipped,affected,added}=transferRules(E,a,b,[],types);
 assert.deepEqual([a,b],original);assert.equal(added.length,2);
 assert.match(skipped.join(),/缺少第 2 天/);assert.match(skipped.join(),/无对应教师/);
 assert.deepEqual(next.rules,[
  {by:'c',target:'1班',slots:['0@19:00-19:45','0@08:55-09:40']},
  {by:'id',target:'q1',slots:['0@08:05-08:50']}
 ]);
 assert.deepEqual(affected.map(x=>x.id),['q1','q2']);
 assert.equal(E.restricted(next,next.tasks[1],0,1),'课程禁排');
 validateWorkspace({tables:[a,next],rooms:[],current:b.id},E);
 assert.deepEqual(transferRules(E,a,next,[],types).added,[]);
 assert.throws(()=>transferRules(E,b,b,[],types),/请选择另一张/);
});
test('跨表导入拒绝不同教师的同号课程和含糊班名，任务禁排按目标作息约束自动排课',()=>{
 const a=importSample('a'),b=importSample('b');
 a.tasks[0].t='丁';a.tasks[1].ban='*@08:00-08:45';
 a.rules=[{by:'id',target:'q0',slots:['0@08:55-09:40']},{by:'c',target:'1',slots:['0@08:55-09:40']}];
 b.classes=['01','1班'];b.days[0][1]='08:05-08:50';
 const {next,added,skipped}=transferRules(E,a,b,[],['id','c']);
 assert.equal(added.length,1);assert.equal(skipped.length,2);
 assert.deepEqual(next.rules,[{by:'id',target:'q1',slots:['0@08:05-08:50']}]);
 const result=E.solve([next],[],false,1000);
 assert.ok(result.best,result.errors.join());
 assert.notEqual(result.best[0].plan.find(v=>v.id==='q1').k,1);
 assert.ok(E.audit(result.best,[],false).ok);
});
test('禁排和教师互斥避开锁定课，组禁排使用目标表班主任且只撤回未锁定项',()=>{
 const a=importSample('a'),b=importSample('b');
 a.teachers={'01':'甲'};b.teachers={'01':'乙'};
 a.rules=[
  {by:'chief',target:'班主任组',slots:['0@08:00-08:45']},
  {by:'school',target:'全校',slots:['0@07:10-07:40','0@19:00-19:45']},
  {by:'grade',target:'旧年级',slots:['0@07:10-07:40']},
  {by:'s',target:'语文',slots:['0@07:10-07:40']}
 ];
 a.mutex=[['甲','丙'],['丙','甲']];b.tasks[2].c='02';b.plan[2].k=0;
 b.plan[0].lock=b.plan[2].lock=true;
 const types=['school','grade','s','chief','mutex'];
 const r=transferRules(E,a,b,[],types);
 assert.equal(r.skipped.length,4);assert.equal(r.next.mutex.length,0);
 assert.deepEqual(r.affected.map(x=>x.id),['q1','q3']);
 assert.deepEqual(r.next.rules[1].slots,['0@19:00-19:45']);
 b.plan[2].lock=false;
 const m=transferRules(E,a,b,[],['mutex']);
 assert.deepEqual(m.next.mutex,[['甲','丙']]);assert.deepEqual(m.affected,[b.plan[2]]);
 assert.deepEqual(transferRules(E,a,m.next,[],['mutex']).added,[]);
});
test('早读日期、双连排与同步课跨表匹配，保留本表的明确设置',()=>{
 const a=importSample('a'),b=importSample('b');
 a.readingDays=[0];a.autoRules={doubles:[{s:'数学',n:1}],pairs:[[{c:'01',s:'数学'},{c:'02',s:'物理'}]]};
 b.tasks[2].c='2班';b.tasks[1].n=2;b.tasks[3].period='晚自习';b.plan=[];
 b.tasks[0].period='早自习';b.tasks.push({...b.tasks[0],id:'q4',c:'2班',t:'戊'});
 const types=['reading','doubles','pairs'],{next,added}=transferRules(E,a,b,[],types);
 assert.equal(added.length,3);assert.deepEqual(next.readingDays,[0]);
 assert.equal(next.autoRules.pairs[0][1].c,'2班');
 validateWorkspace({tables:[a,next],rooms:[],current:b.id},E);
 assert.deepEqual(transferRules(E,a,next,[],types).added,[]);
 const result=E.solve([next],[],false,1000);
 assert.ok(result.best,result.errors.join());
 const times=id=>result.best[0].plan.filter(v=>v.id===id).map(v=>v.k);
 assert.deepEqual(times('q1').sort(),[1,2]);assert.ok(times('q1').includes(times('q2')[0]));
 assert.equal(E.audit(result.best,[],false).ok,true);
 b.readingDays=[];b.autoRules={doubles:[{s:'数学',n:2}],pairs:[]};
 const again=transferRules(E,a,b,[],types);
 assert.equal(again.skipped.length,2);assert.deepEqual(again.next.readingDays,[]);
 assert.equal(again.next.autoRules.doubles[0].n,2);
});
test('按需导入固定课程，禁止超排、覆盖其他课程或越过目标表禁排',()=>{
 const a=importSample('a'),b=importSample('b');
 for(const x of a.plan)x.lock=true;
 b.plan=[b.plan[0],{...b.plan[1],k:2}];
 b.rules=[{by:'school',target:'全校',slots:['0@19:00-19:45']}];
 assert.deepEqual(transferRules(E,a,b,[],['school']).next.plan,b.plan);
 const result=transferRules(E,a,b,[],['fixed']);
 assert.equal(result.added.length,1);assert.equal(result.next.plan.length,2);
 assert.equal(result.next.plan[0].lock,true);assert.equal(b.plan[0].lock,false);
 for(const why of ['已排满','班级冲突','全校禁排'])assert.ok(result.skipped.join().includes(why));
 b.plan=[];b.rules=[];
 const r=transferRules(E,a,b,[],['fixed']);
 assert.equal(r.added.length,4);assert.ok(r.next.plan.every(x=>x.lock));
 assert.ok(E.audit([r.next],[],false).ok);
 assert.deepEqual(transferRules(E,a,r.next,[],['fixed']).added,[]);
});
test('禁排矩阵同时限制自动排课与交换的第二端',()=>{
 for(const by of ['t','s','id']){
 const p=sample(),q=p.tasks[2];p.rules=[{by,target:q[by],slots:['0@08:00-08:45']}];
 assert.equal(E.audit([p],[],false).ok,true);
 assert.match(E.swapper(p,[],1)(2),/禁排/);
 p.plan[1].lock=true;
 const result=E.solve([p],[],false,1000);
 assert.ok(result.best);assert.ok(result.best[0].plan.some(x=>x.lock&&x.id==='q1'&&x.k===1));
 assert.equal(E.audit(result.best,[],false).ok,true);
 }
});
test('比较两个方向的时间冲突和锁定，预览不改动源课表',()=>{
 const p=sample();p.tasks.push({...p.tasks[2],id:'other',c:'02'});p.plan.push({id:'other',k:1,d:0});
 const before=structuredClone(p),preview=E.swapper(p,[],1);
 assert.match(preview(2),/教师冲突/);assert.equal(preview(0),'');assert.deepEqual(p,before);
 p.plan[2].lock=true;assert.match(E.swapper(p,[],1)(2),/锁定/);
});
test('班级禁排按完整班名匹配，仅限制所选班以及包含该班的合班课',()=>{
 const p=sample(),ban={by:'c',target:'01',slots:['0@'+p.days[0][1]]};
 p.rules=[ban];p.plan.splice(1,1);
 const db={current:'a',tables:[Object.assign(p,{id:'a',type:'行政班'})],rooms:[]};
 require('../src/scheduler/validation')(db,E);
 const board=E.boardStatus(p,[]);
 assert.equal(board.empty(0,1,'','','01'),'班级禁排');
 assert.equal(board.empty(0,1,'','','010'),'');
 assert.equal(board.empty(0,1,'甲'),'');
 assert.equal(board.preview(0)(-1,0,1),'第1天 08:00-08:45 班级禁排');
 assert.throws(()=>E.fixActivities(p,[],['01'],[[0,1]],'活动课',false,false,()=>crypto.randomUUID()),/禁排/);
 p.tasks[2].c='02 + 01';p.tasks[0].c='02';p.plan[0].k=1;
 assert.equal(E.audit([p],[],false).errors.length,0);
 assert.match(E.swapper(p,[],0)(1),/班级禁排/);
 assert.match(E.swapper(p,[],1)(0),/班级禁排/);
 p.tasks[2].b=p.tasks[2].n=2;p.plan[1].k=0;
 assert.match(E.audit([p],[],false).errors.join(),/班级禁排/);
 assert.match(E.boardStatus(p,[]).issues[1],/班级禁排/);
 p.rules=[ban,ban];assert.throws(()=>require('../src/scheduler/validation')(db,E),/班级禁排重复/);
 p.rules=[{...ban,target:'01+02'}];assert.throws(()=>require('../src/scheduler/validation')(db,E),/班级禁排须指定/);
});
test('班级禁排支持全部及分时段排课，合并保留，课时或必排早读不可满足时提示',()=>{
 const p=sample();
 p.tasks=p.tasks.slice(0,2);p.tasks[0].period='早自习';p.tasks[1].period='正课';
 p.plan=p.plan.slice(0,2);p.readingDays=[0];
 p.rules=[{by:'c',target:'01',slots:['0@'+p.days[0][1]]}];
 for(const scope of ['','正课']){
  const result=E.solve([p],[],false,1000,undefined,scope);
  assert.ok(result.best,result.errors.join());
  const [a]=result.best;
  assert.equal(a.plan.find(x=>x.id==='q1').k,2);
  assert.ok(E.audit([a],[],false).ok);
  const other={...sample(),tasks:[{id:'other',t:'戊',s:'活动',c:'02',n:1,b:1}],plan:[{id:'other',d:0,k:1}]};
  const merged=E.merge([a,other],[],false,'总表','m');
  assert.equal(E.restricted(merged,merged.tasks[1],0,1),'班级禁排');
  assert.equal(E.restricted(merged,merged.tasks[2],0,1),'');
 }
 p.plan[1].lock=true;
 assert.match(E.solve([p],[],false,1000).errors.join(),/班级禁排/);
 p.plan[1].lock=false;
 p.tasks.push({...p.tasks[1],id:'q2',s:'物理',t:'丙'});
 assert.match(E.solve([p],[],false,1000,undefined,'正课').errors.join(),/01班.*班级禁排.*正课需 2 节，仅剩 1/);
 p.rules[0].slots=['0@'+p.days[0][0]];
 assert.match(E.solve([p],[],false,1000,undefined,'早自习').errors.join(),/01班.*第 1 天没有可用早读时段/);
});
test('教学计划模板含两级表头，xls 与 xlsx 读取保留前导零，区分早正晚',async()=>{
 const w=B.spreadsheet(sample(),'template'),s=w.worksheets[0];
 assert.equal(B.teaching(await w.xlsx.writeBuffer()).tasks.length,0);
 s.getCell('D3').value='甲';s.getCell('E3').value=1;s.getCell('F3').value=2;s.getCell('G3').value=1;
 const buf=await w.xlsx.writeBuffer();
 for(const data of [buf,X.write(X.read(buf),{bookType:'xls',type:'buffer'})]){
 const a=B.teaching(data);
 assert.equal(a.classes[0],'01');assert.deepEqual(a.tasks.map(q=>q.period),['早自习','正课','晚自习']);
 const p={...sample(),tasks:a.tasks,plan:[]};
 const r=E.solve([p],[],false,1000);
 assert.ok(r.best);assert.equal(r.best[0].plan.find(x=>x.id==='i2').k,3);
 assert.equal(B.teaching(data,'早自习').tasks.length,1);
 }
 s.getCell('D3').value='';const bad=await w.xlsx.writeBuffer();assert.throws(()=>B.teaching(bad),/缺教师/);
});
test('三类 XLSX 及教师课时统计可回读，空白教师不计，合班连排按节统计',async()=>{
 const p=sample();
 for(const mode of ['master','classes','staff','stats']){
 const bytes=await B.spreadsheet(p,mode).xlsx.writeBuffer(),w=X.read(bytes);
 if(mode==='master')assert.equal(B.master(bytes).plan.length,4);
 if(mode==='classes')assert.equal(w.Sheets['01班'].C3.v,'语文\n甲');
 if(mode==='staff'){assert.equal(w.Sheets['甲'].C3.v,'语文#01');assert.equal(w.SheetNames.length,4)}
 if(mode==='stats')assert.equal(w.Sheets['教师课时分布'].E2.v,1);
 }
 p.tasks[1].c='01+02';p.tasks[1].b=p.tasks[1].n=2;p.plan.splice(2,1);
 const stat=B.index(p).stats.find(x=>x.t==='乙');
 assert.equal(stat.total,2);assert.equal(stat.dist['上午1'],1);assert.equal(stat.dist['上午2'],1);
});
test('班级补充只补空位，已有不同内容时中止',async()=>{
 const p=sample(),w=B.spreadsheet(p,'classes'),s=w.worksheets[1];
 const dest=structuredClone(p);dest.plan.pop();dest.tasks.pop();
 assert.equal(B.supplement(dest,await w.xlsx.writeBuffer()).length,1);
 s.getCell('C3').value='冲突';const bad=await w.xlsx.writeBuffer();assert.throws(()=>B.supplement(p,bad),/不一致/);
});

test('分时段独立排课保留其他时段、锁定课、未选择的待排任务和混合任务原始课时',()=>{
 const p=sample();
 p.tasks[0].n=2;p.plan[1].id='q0';p.plan[1].lock=true;
 p.tasks[1].period='晚自习';p.tasks[3].period='晚自习';p.tasks[2].period='正课';
 p.days[0].push('20:00-20:45');
 assert.deepEqual(E.allocation(p).get('q0'),[1,1,0]);
 const before=structuredClone(p);
 for(const scope of E.periods){
  const r=E.solve([p],[],false,1000,undefined,scope);
  assert.ok(r.best,r.errors.join());const [out]=r.best;
  assert.deepEqual(out.tasks,p.tasks);
  assert.deepEqual(out.plan.filter(x=>E.category(p,x.d,x.k)!==scope),p.plan.filter(x=>E.category(p,x.d,x.k)!==scope));
  assert.ok(out.plan.some(x=>x.lock&&x.k===1&&x.id==='q0'));
  assert.equal(out.plan.length,scope==='晚自习'?5:4);
  assert.ok(E.audit([E.scoped(out,scope).table],[],false).ok);
 }
 assert.deepEqual(p,before);
});
test('跨时段连排保留原位置，单排时不能被其他课程占用',()=>{
 const p=sample();p.tasks[0].b=p.tasks[0].n=2;p.tasks.splice(1,1);p.plan.splice(1,1);
 const [out]=E.solve([p],[],false,1000,undefined,'正课').best;
 assert.ok(E.audit([out],[],false).ok);
 assert.deepEqual(out.plan.find(x=>x.id==='q0'),p.plan[0]);
 assert.equal(out.plan.find(x=>x.id==='q2').k,2);
});
test('旧平台上1自动归入早自习，节次改名同步统计和 Excel，改名不改变分类',async()=>{
 const p=sample();p.days=[B.preset];p.segments={[B.preset[0]]:'上午'};p.autoRules={pairs:[],doubles:[]};
 assert.equal(B.index(p).axis[0].label,'早自习');
 p.slotNames={'早读1':'上1','上午1':'阅读 课'};
 const a=B.index(p);assert.equal(a.stats.find(x=>x.t==='甲').dist['上1'],1);
 assert.equal(E.category(p,0,0),'早自习');
 for(const mode of ['classes','staff','master','stats']){
  const w=X.read(await B.spreadsheet(p,mode).xlsx.writeBuffer());
  assert.ok(Object.values(w.Sheets[w.SheetNames[0]]).some(x=>x.v==='阅读 课'));
 }
 p.customSegments=true;assert.equal(E.category(p,0,0),'正课');
 p.slotNames={'上午1':'上午2'};assert.throws(()=>B.index(p),/重复/);
});
test('从任教计划生成班主任组，去重、忽略空白并约束跨班教学和分时段排课',async()=>{
 const p={...sample(),classes:['01','02','03']},w=B.spreadsheet(p,'template'),s=w.worksheets[0];
 for(const [i,chief] of [' 甲 ','甲',''].entries()){
  const r=i+3;
  for(const [col,value] of Object.entries({A:'2025',B:'0'+(i+1),C:chief,D:['乙','丙','甲'][i],F:1}))s.getCell(col+r).value=value;
 }
 const info=B.teaching(await w.xlsx.writeBuffer());
 assert.deepEqual([...E.chiefs(info)],[['甲',['01','02']]]);
 const table={...p,...info,plan:[],rules:[{by:'chief',target:'班主任组',slots:['0@'+p.days[0][1]]}]};
 for(const scope of ['','正课']){
  const [best]=E.solve([table],[],false,1000,undefined,scope).best;
  assert.equal(best.plan.find(x=>x.id==='i2').k,2);
  assert.equal(E.audit([best],[],false).ok,true);
 }
 table.plan=[{id:'i2',d:0,k:1,lock:true}];
 assert.match(E.audit([table],[],false).errors[0],/班主任组禁排/);
 assert.equal(E.solve([table],[],false,1000).best,undefined);
 table.teachers={'01':'乙'};
 assert.equal(E.restricted(table,table.tasks[2],0,1),'');
 assert.equal(E.restricted(table,table.tasks[0],0,1),'班主任组禁排');
});
test('班主任禁排覆盖调换两端、连排第二节，合并时保留原表规则范围',()=>{
 const p=sample();p.teachers={'01':'甲'};p.rules=[{by:'chief',target:'班主任组',slots:['0@'+p.days[0][1]]}];
 assert.match(E.swapper(p,[],0)(1),/班主任组禁排/);
 assert.match(E.swapper(p,[],1)(0),/班主任组禁排/);
 const other={...sample(),teachers:{'02':'戊'},tasks:[{id:'other',t:'戊',s:'活动',c:'02',n:1,b:1}],plan:[{id:'other',d:0,k:1}]};
 const merged=E.merge([p,other],[],false,'总','m');
 assert.equal(E.chiefs(merged).size,2);
 assert.ok(E.restricted(merged,merged.tasks[0],0,1));
 assert.equal(E.restricted(merged,merged.tasks.at(-1),0,1),'');
 p.tasks[0].n=p.tasks[0].b=2;
 assert.match(E.audit([p],[],false).errors[0],/班主任组禁排/);
});
test('固定课支持自定义活动、多班多节、班主任、禁止覆盖和重复课时',()=>{
 const p={...sample(),tasks:[],plan:[],teachers:{'01':'甲','02':'乙'}};
 const classes=Object.keys(p.teachers),times=[[0,1],[0,2]];
 const fix=(p,s,chief=false,allow=false)=>E.fixActivities(p,[],classes,times,s,chief,allow,()=>crypto.randomUUID());
 const {next,added}=fix(p,'艺术鉴赏');
 assert.equal(added,4);assert.equal(next.tasks.length,2);
 assert.ok(next.plan.every(x=>x.lock));assert.ok(E.audit([next],[],false).ok);
 assert.deepEqual(E.solve([next],[],false,Infinity).best[0].plan,next.plan);
 assert.equal(fix(next,'艺术鉴赏').added,0);
 const more=E.fixActivities(next,[],classes,[[0,3]],'艺术鉴赏',false,false,()=>crypto.randomUUID());
 assert.equal(more.added,2);assert.ok(E.audit([more.next],[],false).ok);
 assert.equal(next.tasks[0].n,2);
 assert.throws(()=>fix(next,'班会',true,true),/锁定/);
 const meeting=fix(p,'班会',true).next;
 assert.deepEqual(meeting.tasks.map(q=>q.t),['甲','乙']);
 p.teachers['02']='甲';assert.throws(()=>fix(p,'班会',true),/教师冲突/);
 p.rules=[{by:'s',target:'观影',slots:['0@'+p.days[0][1]]}];
 assert.throws(()=>fix(p,'观影'),/禁排/);
 assert.deepEqual(p.plan,[]);
 const q=sample(),result=E.fixActivities(q,[],['01'],[[0,1]],'语文',false,true,()=>crypto.randomUUID());
 assert.equal(result.removed,1);assert.equal(result.moved,1);assert.equal(result.added,0);
 assert.equal(result.next.plan.find(x=>x.id==='q0').k,1);
});
test('离线包只含演示课表，实际打包的工作线程执行节次上下限',async()=>{
 const fs=require('node:fs'),vm=require('node:vm');
 const html=fs.readFileSync('排课工作台.html','utf8');
 const initial=JSON.parse(html.match(/const initial=(\{.+\});/)[1]);
 for(const p of initial.tables){
  assert.ok(E.audit([p],initial.rooms,true,true).ok);
  p.plan=[];
 }
 assert.deepEqual(initial,require('../src/scheduler/demo')());
 // Capture the exact Blob generated by the offline interface, then run it
 // in a fresh context without access to Node's module loader.
 const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]);
 const workerFactory=scripts.at(-1).match(/function offlineWorker\(\)\{[\s\S]*?\n\}/)[0];
 const blob=vm.runInNewContext(scripts[0]+'\n'+workerFactory+'\nofflineWorker()',{
  Blob,URL:{createObjectURL:b=>b,revokeObjectURL(){}},Worker:class{constructor(b){return b}}
 });
 let result;
 const worker={structuredClone,onmessage:null,postMessage:m=>{if(m.result)result=m.result}};
 vm.runInNewContext(await blob.text(),worker);
 const p=sample();
 p.tasks=[{id:'q',c:'01',s:'数学',t:'甲',n:1,b:1,period:'正课'}];
 p.plan=[];p.periodLimits=[{key:'上午1',type:'max',days:0},{key:'上午2',type:'min',days:1}];
 worker.onmessage({data:{ps:[p],rooms:[],use:false,secs:2,scope:'正课'}});
 assert.ok(result.best,result.errors.join());
 assert.equal(result.best[0].plan[0].k,2);
 assert.ok(E.audit(result.best,[],false,true).ok);
});
function offlinePage(table){
const fs=require('node:fs'),vm=require('node:vm');
const ui={main:{},topbar:{},modal:{showModal(){},querySelector(){return {}}},board:{scrollTo(){}},floaters:{},notice:{}};
const keydown=[];
let stored=table&&JSON.stringify({tables:[table],current:table.id,rooms:[]});
const localStorage={getItem(){return stored},setItem(key,value){stored=value}};
const context=vm.createContext({setImmediate,clearImmediate,document:{createElement(){return {}},getElementById:id=>ui[id],addEventListener(type,fn){if(type==='keydown')keydown.push(fn)}},localStorage,console,structuredClone,TextDecoder,TextEncoder,Blob,URL,setTimeout,clearTimeout,setInterval,clearInterval,queueMicrotask,crypto,atob,btoa});
context.self=context;context.window=context;
const run=code=>vm.runInContext(code,context,{displayErrors:false});
for(const [,code] of fs.readFileSync('排课工作台.html','utf8').matchAll(/<script>([\s\S]*?)<\/script>/g))run(code);
const targets=()=>[...ui.main.innerHTML.matchAll(/data-action="(swapTo\([^)]+\))"/g)].map(m=>m[1]).sort();
return {ui,context,keydown,run,targets};
}
test('教师视图的调课侧栏排除反向禁排、锁定和教师冲突，隐藏后重新选课自动展开',t=>{
 const p=importSample('swap');
 p.days=[B.preset.slice(1,7)];
 p.tasks[0].s='<语文>';
 p.rules=[{by:'t',target:'丙',slots:['0@'+p.days[0][1]]}];
 p.plan[3].lock=true;
 p.tasks.push({...p.tasks[1],id:'q4',c:'02'});
 p.plan.push({id:'q4',d:0,k:5,lock:false});
 const {ui,run,targets}=offlinePage(p);
 t.after(()=>run('clearTimeout(timer)'));
 run("actions.switchView(1);who='乙';go(1);cell(1,0,1)");
 assert.match(ui.main.innerHTML,/id="swapPanel"/);
 assert.match(ui.main.innerHTML,/&lt;语文&gt;/);
 assert.doesNotMatch(ui.main.innerHTML,/<语文>/);
 assert.deepEqual(targets(),['swapTo(-1,0,4)','swapTo(0,0,0)']);
 run('actions.swapTo(2,0,2)');
 assert.ok(run('picked===1&&p.plan[1].k===1&&!p.backup'));
 run('actions.toggleSwaps()');
 assert.equal(run('picked'),1);
 assert.doesNotMatch(ui.main.innerHTML,/id="swapPanel"/);
 run('actions.toggleSwaps()');
 assert.match(ui.main.innerHTML,/id="swapPanel"/);
 run('actions.toggleSwaps();cell(1,0,1);cell(1,0,1)');
 assert.match(ui.main.innerHTML,/id="swapPanel"/);
 run('actionFor("swapTo(-1,0,4)")()');
 assert.ok(run('picked===-1&&p.plan[1].k===4&&p.backup.plan[1].k===1&&audit().ok'));
 assert.doesNotMatch(ui.main.innerHTML,/id="swapPanel"/);
});
test('全局视图中合班连排目标只列一次，缩放和换课保留全局视图，退出恢复教师视图',t=>{
 const p=importSample('overview');
 p.days=[B.preset.slice(1,5)];
 p.tasks=p.tasks.slice(0,2).map(q=>({...q,c:'01+02',b:2,n:2}));
 p.plan=p.plan.slice(0,2).map((x,i)=>({...x,k:i*2}));
 const {ui,run,targets}=offlinePage(p);
 t.after(()=>run('clearTimeout(timer)'));
 run("actions.switchView(1);who='乙';go(1);actions.toggleOverview()");
 assert.equal(run('view'),4);
 assert.match(ui.main.innerHTML,/class="overview"/);
 assert.doesNotMatch(ui.main.innerHTML,/class="(metrics|tabs)"/);
 run('cell(1,0,3);actions.zoomBoard(10)');
 assert.equal(run('boardZoom'),110);
 assert.deepEqual(targets(),['swapTo(0,0,0)']);
 run('actionFor("swapTo(0,0,0)")()');
 assert.ok(run('picked===-1&&p.plan[0].k===2&&p.plan[1].k===0&&audit().ok'));
 assert.match(ui.main.innerHTML,/class="overview"/);
 assert.equal(run('boardZoom'),110);
 run('for(let i=0;i<10;i++)actions.zoomBoard(10)');
 assert.equal(run('boardZoom'),160);
 run('for(let i=0;i<15;i++)actions.zoomBoard(-10)');
 assert.equal(run('boardZoom'),50);
 run('actions.zoomBoard(0);actions.toggleOverview()');
 assert.equal(run('boardZoom'),100);
 assert.ok(run("view===1&&who==='乙'"));
 assert.match(ui.main.innerHTML,/class="metrics"/);
 run('p.plan[1].lock=true;go(1);cell(1,0,0)');
 assert.deepEqual(targets(),[]);
 assert.match(ui.main.innerHTML,/该课已锁定/);
 run('cell(1,0,0);actions.switchView(4);cell(0,0,2)');
 assert.deepEqual(targets(),[]);
 assert.match(ui.main.innerHTML,/暂无符合当前规则的可调课时/);
});
test('离线包初始化、双浮窗及页面切换',()=>{
const fs=require('node:fs'),{ui,context,keydown,run}=offlinePage();
assert.match(ui.topbar.innerHTML,/致知排课.*主要功能.*离线数据/);
assert.match(fs.readFileSync('排课工作台.html','utf8'),/rel="icon" href="data:image\/svg\+xml;base64,/);

for(let n=0;n<6;n++){run('go('+n+')');assert.ok(ui.main.innerHTML.length>200)}
run('go(3);actions.readingPanel()');
assert.match(ui.main.innerHTML,/早读日期/);
assert.match(ui.modal.innerHTML,/无早读时段/);
run('openTable(1,3);const originalReadingPlan=p.plan;p.plan=[];p.readingDays=[0,1,3];actions.readingPanel()');
assert.equal((ui.modal.innerHTML.match(/name="readingDate"[^>]*checked/g)||[]).length,3);
run('go(5)');assert.match(ui.main.innerHTML,/已排齐 0 \/ 3 个班/);
assert.match(ui.main.innerHTML,/第 3、5 天不排早读/);
run('p.plan=originalReadingPlan;delete p.readingDays;openTable(0,1)');
const review=run(`arrangementSummary({days:[['08:00-08:45','09:00-09:45','18:00-18:45','19:00-19:45','20:00-20:45']],
 tasks:[{id:'a',s:'示例',c:'01',b:1,t:'甲',n:5}],plan:[0,1,2,3,4].map(k=>({d:0,k,id:'a'}))})`);
assert.match(review,/正课共 1 组，已连排 1 组/);assert.match(review,/晚自习同班同师连排 0 对，另有 3 节未配对/);
assert.match(review,/晚自习超限.*01班 · 第 1 天 · 教师 甲 共 3 节/);
const pairReview=run(`arrangementSummary({days:[['18:00-18:45','19:00-19:45','20:00-20:45']],
 tasks:[{id:'a',s:'语文',c:'01',b:1,t:'甲',n:2},{id:'b',s:'数学',c:'01',b:1,t:'乙',n:1}],plan:['a','a','b'].map((id,k)=>({d:0,k,id}))})`);
assert.match(pairReview,/晚自习同班同师连排 1 对，另有 1 节未配对/);
assert.doesNotMatch(pairReview,/晚自习超限/);
const nightReview=run(`arrangementSummary({days:[['19:00-19:45'],['19:00-19:45']],slotNames:{'晚上1':'晚一'},
 tasks:[{id:'a',s:'语文',c:'01',b:1,t:'<甲>',n:2}],plan:[{id:'a',d:0,k:0,lock:true},{id:'a',d:1,k:0}]},'晚自习')`);
assert.match(nightReview,/偶数节晚自习计划 · 已连排 0 \/ 1 对/);
assert.match(nightReview,/01班 · &lt;甲&gt; · 语文.*第 1 天 晚一（锁定）.*第 2 天 晚一/);
assert.match(nightReview,/至少有 0 节单节。另有 2 节未配对/);
assert.match(nightReview,/同班同科连续两晚 · 1 处.*01班 · 语文.*第 1 天和第 2 天/);
assert.match(pairReview,/没有同班同科连续两晚/);
const wrapped=run(`arrangementSummary({days:[['19:00-19:45'],['19:00-19:45'],['19:00-19:45']],
 tasks:[{id:'a',s:'<数学>',c:'09',b:1,t:'甲',n:2}],plan:[{id:'a',d:2,k:0},{id:'a',d:0,k:0}]},'晚自习')`);
assert.match(wrapped,/09班 · &lt;数学&gt;.*第 3 天和第 1 天（跨循环）/);
const teachers=run(`arrangementSummary({days:[['08:00-08:45','18:00-18:45','19:00-19:45','20:00-20:45','21:00-21:45']],
 tasks:[{id:'a',s:'语文',c:'01',b:1,t:'<甲>',n:3},{id:'b',s:'语文',c:'02',b:2,t:'<甲>',n:2}],
 plan:[0,1,2,3].map(k=>({d:0,k,id:k<3?'a':'b'}))},'晚自习')`);
assert.match(teachers,/教师晚自习共 1 人晚，其中 1 人晚带两个班各两节/);
assert.match(teachers,/&lt;甲&gt;　共 4 节，分 1 晚，其中 1 晚带两个班各两节。第 1 天 4 节/);
const tooMany=run(`arrangementSummary({days:[['18:00-18:45','19:00-19:45','20:00-20:45','21:00-21:45']],
 tasks:[{id:'a',s:'数学',c:'06',b:1,t:'<甲>',n:4}],plan:[0,1,2,3].map(k=>({id:'a',d:0,k}))},'晚自习')`);
assert.match(tooMany,/晚自习超限.*06班 · 第 1 天 · 教师 &lt;甲&gt; 共 4 节/);
assert.match(tooMany,/已连排 0 \/ 2 对/);
const coverage=run(`arrangementSummary({days:[['07:00-07:45','08:00-08:45'],['08:00-08:45']],
 tasks:[{id:'a',s:'英语',c:'01',b:1,t:'甲',n:2,hours:[1,1,0]}],plan:[{id:'a',d:0,k:0},{id:'a',d:1,k:0}]})`);
assert.match(coverage,/正课每日覆盖 · 1 \/ 2/);
assert.match(coverage,/01班 · 外语.*缺第 1 天.*计划仅 1 节/);
run(`const noonTable={days:Array.from({length:12},()=>['07:00-07:40','08:00-08:45','09:00-09:45','10:00-10:45','11:00-11:45','14:00-14:45']),
 tasks:[{id:'a',s:'数学',c:'01',b:1,t:'<甲>',n:17}],mutex:[],
 plan:Array.from({length:17},(_,i)=>({id:'a',d:i%10,k:i<10?5:4}))}`);
const noon=run("arrangementSummary(noonTable,'正课')");
assert.match(noon,/下1超限 1 人　&lt;甲&gt;（10 天）/);
assert.match(noon,/同日超过 4 天的教师有 1 人，合计超过 15 节的有 1 人/);
assert.match(noon,/10 天（超 2 天）.*7 天（超 3 天）.*17 节（超 2 节）/);
assert.match(noon,/下1 第 1、2、3、4、5、6、7、8、9、10 天　同日 第 1、2、3、4、5、6、7 天/);
assert.doesNotMatch(run("arrangementSummary(noonTable,'晚自习')"),/教师上4与下1/);
const jointNoon=run(`teacherRegularSummary([4,5].map(k=>({...noonTable,plan:noonTable.plan.filter(x=>x.k===k)})))`);
assert.match(jointNoon,/联合校验 2 张课表.*同日超过 4 天的教师有 1 人/);
run(`const beforeNoon=p,saveNoon=change;p=noonTable;change=()=>{}`);
assert.throws(()=>run("accept([...p.plan.slice(0,-1),{id:'a',d:10,k:5}])"),/下午第一节/);
{
 const form={},original={...ui.modal};
 let values=[['上午4','max','6'],['上午4','min','7']];
 ui.modal.querySelector=()=>form;ui.modal.close=()=>{};ui.err={};
 ui.modal.querySelectorAll=()=>values.map(([limitKey,limitType,limitDays])=>({
  querySelector:selector=>({value:{limitKey,limitType,limitDays}[selector.split('"')[1]]})
 }));
 run("let limitEdit;change=t=>limitEdit=t;actions.periodLimitPanel()");
 assert.match(ui.modal.innerHTML,/下午第一节.*上限（最多）.*下限（至少）.*删除/);
 form.onsubmit({preventDefault(){}});
 assert.match(ui.err.textContent,/下限不能大于上限/);
 values=[['上午4','max','6'],['上午1','min','1']];
 form.onsubmit({preventDefault(){}});
 const result=run("arrangementSummary(limitEdit,'正课')");
 assert.match(result,/上午第四节最多 6 天，上午第一节至少 1 天/);
 assert.match(result,/上4超限 1 人.*上1不足 1 人/);
 assert.doesNotMatch(result,/下1超限/);
 assert.ok(run("limitEdit.plan===p.plan&&p.periodLimits===undefined"));
 values=[];form.onsubmit({preventDefault(){}});
 assert.equal(run("E.periodLimits(limitEdit).length"),0);
 ui.modal=Object.assign(ui.modal,original);delete ui.modal.querySelectorAll;delete ui.modal.close;
}
run("accept([{id:'a',d:11,k:4},...p.plan.slice(1)]);p=beforeNoon;change=saveNoon");
run('go(2)');assert.match(ui.main.innerHTML,/classplan/);
assert.match(ui.main.innerHTML,/教师姓名<\/th><th>早自习<\/th><th>正课<\/th><th>晚自习/);
assert.equal((ui.main.innerHTML.match(/data-action="chief\(/g)||[]).length,3);
run('planCell(0,0,1)');assert.match(ui.modal.innerHTML,/编辑/);
run('slotNames()');assert.match(ui.modal.innerHTML,/slotName0/);
run("run('solo')");assert.match(ui.modal.innerHTML,/只排早读.*只排正课.*只排晚自习/);
assert.match(ui.modal.innerHTML,/无限制/);
assert.match(ui.modal.innerHTML,/早读 → 正课 → 晚自习/);
const progressFields=['elapsed','solveProgress','stage','placed','round','status','estimate'];
for(const name of progressFields)ui[name]={};
ui.modal.addEventListener=()=>{};ui.modal.removeEventListener=()=>{};
run("let stopped=false,workerMock={terminate(){stopped=true},postMessage(){}};offlineWorker=()=>workerMock;startSolve([p],false,20,'')");
assert.match(ui.modal.innerHTML,/当前暂排课时/);
run("workerMock.onmessage({data:{data:{stage:'排课',phase:2,phases:3,band:'正课',placed:20,total:80,elapsed:234,task:{c:'3',s:'<数学>',t:'王'}}}})");
assert.match(ui.stage.textContent,/2 \/ 3.*正课/);
assert.equal(ui.solveProgress.value,20);assert.equal(ui.solveProgress.max,80);
assert.match(ui.placed.textContent,/25%/);assert.match(ui.status.textContent,/正在排.*3 班.*<数学>.*王老师/);
run("workerMock.onmessage({data:{result:{best:[p],elapsed:412,firstMs:360}}})");
assert.equal(run('stopped'),true);
assert.match(ui.modal.innerHTML,/查看最近排课进度/);assert.match(ui.modal.innerHTML,/&lt;数学&gt;/);
assert.match(ui.modal.innerHTML,/正课 90 节/);assert.match(ui.modal.innerHTML,/正课每日覆盖/);
assert.match(run("solveEstimate([p],false)"),/0.41 秒/);
run('fixedPanel()');assert.match(ui.modal.innerHTML,/收心会/);assert.match(ui.modal.innerHTML,/观影/);
run("go(1);lockLine('column',0,-1)");assert.match(ui.modal.innerHTML,/整列锁定设置/);
run("lockLine('row',p.plan[0].d,p.plan[0].k)");assert.match(ui.modal.innerHTML,/整行锁定设置/);
const form={};ui.modal.querySelector=()=>form;ui.modal.close=()=>{};ui.lockOp={value:'锁定'};
run("const oldChange=change;let modified;change=t=>{modified=t};p.plan.forEach(x=>x.lock=false);go(1);lockLine('column',0,-1)");
form.onsubmit({preventDefault(){}});
assert.ok(run('modified.plan.some(x=>x.lock)&&modified.plan.every(x=>x.lock===E.split(gridData.tasks.get(x.id).c).includes(gridData.classes[0]))'));
ui.lockOp.value='解除锁定';
run("p.plan.forEach(x=>x.lock=true);go(1);lockLine('row',p.plan[0].d,p.plan[0].k)");
form.onsubmit({preventDefault(){}});
assert.ok(run('!modified.plan[0].lock&&modified.plan.some(x=>x.lock)&&modified.plan.every((x,i)=>x.lock===!gridData.cells[p.plan[0].d][p.plan[0].k].some(y=>y.i===i))'));
run('change=oldChange;p.plan.forEach(x=>x.lock=false);go(1)');
const previews=run(`(()=>{
 const previous=p,selection=picked;
 const names=Array.from({length:19},(_,i)=>String(i+1)).concat('1+19','<测试班>');
 p={name:'浮窗示例',use:false,mutex:[],days:Array.from({length:22},()=>['08:00-08:45']),
  tasks:names.map((c,i)=>({id:String(i),c,s:'数学',t:'示例教师',n:1,b:1})),
  plan:names.map((_,d)=>({id:String(d),d,k:0})),rules:[{by:'grade',target:'级段',slots:['1@08:00-08:45']}]};
 picked=-1;grid();const preview=mini('示例教师',false);
 picked=0;grid();const fixed=mini('示例教师',true);
 p=previous;picked=selection;grid();
 return {preview,fixed};
})()`);
const chipColors=markup=>[...markup.matchAll(/class="class-chip (hue-\d+ tint-\d+)"/g)].map(m=>m[1]);
const colors=chipColors(previews.preview);
assert.equal(new Set(colors.slice(0,19)).size,19);
assert.deepEqual(colors.slice(19,21),[colors[0],colors[18]]);
assert.deepEqual(chipColors(previews.fixed),colors);
assert.match(previews.preview,/class="class-fill hue-\d+ tint-\d+"/);
assert.match(previews.preview,/&lt;测试班&gt;/);assert.doesNotMatch(previews.preview,/style=|<测试班>/);
for(const color of ['red','yellow','gray','blue'])assert.ok(previews.fixed.includes('<td class="'+color+'">'));
context.innerWidth=1200;
const over=(i,clientX)=>({clientX,target:{closest:()=>({dataset:{i:String(i)}})}});
ui.board.onmouseover(over(0,601));
assert.equal(ui.floaters.className,'left');assert.match(ui.floaters.innerHTML,/悬停预览/);
ui.board.onmousemove(over(0,599));
assert.equal(ui.floaters.className,'right');
for(const fn of keydown)fn({key:'F'});
ui.board.onmousemove(over(0,550));
assert.equal(ui.floaters.className,'left');
ui.board.onmouseleave();assert.equal(ui.floaters.innerHTML,'');
ui.board.onclick(over(0,5));
assert.equal(ui.floaters.className,'right');
assert.match(ui.main.innerHTML,/data-color="red"/);assert.match(ui.floaters.innerHTML,/已固定/);
const i=run('p.plan.findIndex(x=>gridData.tasks.get(x.id).t!==chosen.t)');
ui.board.onmouseover(over(i,1199));
assert.equal(ui.floaters.className,'left');
assert.match(ui.floaters.innerHTML,/悬停预览/);assert.match(ui.floaters.innerHTML,/已固定/);
context.document.documentElement={clientWidth:640};
ui.board.onmousemove(over(i,319));assert.equal(ui.floaters.className,'right');
ui.board.onmouseover(over(i,321));assert.equal(ui.floaters.className,'left');
ui.board.onmouseleave();assert.doesNotMatch(ui.floaters.innerHTML,/悬停预览/);
assert.match(ui.floaters.innerHTML,/已固定/);
run("const originalRules=p.rules;p.rules=[{by:'grade',target:p.grade,slots:['0@'+p.days[0][0]]}];go(1)");
assert.match(ui.main.innerHTML,/data-color="gray"[^>]*年级禁排/);
assert.match(ui.main.innerHTML,/禁排或冲突/);assert.doesNotMatch(ui.main.innerHTML,/class="green"/);
run('p.rules=originalRules');
run('go(3);kind="fixed";render()');assert.match(ui.main.innerHTML,/已排/);
assert.doesNotMatch(ui.main.innerHTML,/markRuleLine|clearRuleSlots/);
run('document.querySelector=()=>({classList:{toggle(){}}});document.querySelectorAll=()=>[]');
for(const type of ['t','chief','c','s','id','school','grade']){
 run('actions.switchRule("'+type+'")');
 assert.match(ui.main.innerHTML,/导入其他课表规则/);
 assert.match(ui.main.innerHTML,/上午1 · 整行/);assert.match(ui.main.innerHTML,/第 1 天 · 全天/);
 run('actions.markRuleLine("row",0)');assert.equal(run('draft.size'),5);
 run('actions.markRuleLine("day",0)');assert.equal(run('draft.size'),11);
 run('actions.markRuleLine("row",0)');assert.equal(run('draft.size'),6);
 run('actions.markRuleLine("day",0)');assert.equal(run('draft.size'),7);
 run('actions.markRuleLine("day",0)');assert.equal(run('draft.size'),0);
 run('actions.markRuleLine("row",1);actions.clearRuleSlots()');assert.equal(run('draft.size'),0);
}
run('const donor={...p,id:"donor",name:"来源样表",rules:[{by:"s",target:p.tasks[0].s,slots:["0@"+p.days[0][0]]}],plan:[{id:p.tasks[0].id,d:0,k:0,lock:true}]};db.tables.push(donor);actions.importRules("donor")');
assert.match(ui.modal.innerHTML,/来源样表/);assert.match(ui.modal.innerHTML,/value="s" checked/);
assert.doesNotMatch(ui.modal.innerHTML,/value="fixed" checked/);
ui.ruleSource={value:'donor'};ui.modal.querySelectorAll=()=>[{value:'s'}];
run('const savedPlan=p.plan;p.plan=[{id:p.tasks[0].id,d:0,k:0}];change=t=>{modified=t};modified=null');
form.onsubmit({preventDefault(){}});
assert.match(ui.modal.innerHTML,/核对导入规则/);assert.match(ui.modal.innerHTML,/撤回上述 1 项/);
assert.equal(run('modified'),null);
ui.withdrawImport={checked:true};form.onsubmit({preventDefault(){}});
assert.equal(run('modified.plan.length'),0);assert.equal(run('modified.rules[0].by'),'s');
assert.equal(run('p.plan.length'),1);assert.equal(run('donor.plan[0].lock'),true);
run('p.plan=savedPlan;db.tables.pop();change=oldChange');
run('p.teachers={"01":"甲","02":"甲","03":"乙"};actions.switchRule("chief")');
assert.match(ui.main.innerHTML,/班主任组 · 2 人/);
assert.match(ui.main.innerHTML,/01班、02班/);
assert.match(ui.main.innerHTML,/保存班主任组禁排/);
run('markRuleLine("row",0)');
assert.equal(run('draft.size'),5);
run('markRuleLine("row",0)');assert.equal(run('draft.size'),0);
run('markRuleLine("row",0);document.querySelectorAll=()=>[];clearRuleSlots()');assert.equal(run('draft.size'),0);
run('p.teachers={"01":p.tasks[0].t};p.plan=[{id:p.tasks[0].id,d:0,k:0,lock:true}];markRuleLine("row",0);saveRules()');
assert.match(ui.modal.innerHTML,/固定课程/);assert.equal(run('p.plan[0].lock'),true);
run('p.plan[0].lock=false;confirm=()=>false;saveRules()');
assert.equal(run('p.plan.length'),1);
run('confirm=()=>true;let changed;change=next=>{changed=next};saveRules()');
assert.equal(run('changed.plan.length'),0);assert.equal(run('changed.rules[0].by'),'chief');
assert.equal(run('changed.rules[0].slots.length'),5);
run('changed=null;actions.switchRule("c")');
assert.match(ui.main.innerHTML,/班级禁排/);
assert.match(ui.main.innerHTML,/选择班级/);assert.match(ui.main.innerHTML,/第 1 天 · 全天/);
assert.match(ui.main.innerHTML,/保存班级禁排/);
run('actions.markRuleLine("day",0)');
assert.equal(run('draft.size'),7);
run('let classWarning="";confirm=msg=>{classWarning=msg;return false};saveRules()');
assert.match(run('classWarning'),/班级禁排.*需 30 节，仅剩 28/);
assert.equal(run('changed'),null);
run('actions.markRuleLine("day",0)');assert.equal(run('draft.size'),0);
run('p.plan[0].lock=true;actions.markRuleLine("row",0);saveRules()');
assert.match(ui.modal.innerHTML,/固定课程/);assert.equal(run('changed'),null);
run('p.plan[0].lock=false;confirm=()=>false;saveRules()');assert.equal(run('changed'),null);
run('confirm=()=>true;saveRules()');
assert.equal(run('changed.rules[0].by'),'c');
assert.equal(run('changed.rules[0].target'),run('p.tasks[0].c'));
assert.equal(run('changed.plan.length'),0);
run('p.rules=changed.rules;p.plan=[];go(1)');
assert.equal((ui.main.innerHTML.match(/title="班级禁排"/g)||[]).length,5);
run('actions.switchView(0)');assert.equal((ui.main.innerHTML.match(/title="班级禁排"/g)||[]).length,5);
run('who=p.tasks.at(-1).c;render()');assert.doesNotMatch(ui.main.innerHTML,/title="班级禁排"/);
run('go(3);inspectRule(0)');assert.equal(run('draft.size'),5);
run('actions.clearRuleSlots();saveRules()');assert.equal(run('changed.rules.length'),0);
run('go(1);exportPanel()');assert.match(ui.modal.innerHTML,/教师课表_一师一表/);
});

test('课表灰格检查覆盖双方、空位禁排和教师浮窗，已锁定时仍能看到禁排原因',()=>{
 const p=sample();p.plan.pop();
 p.tasks.push({...p.tasks[0],id:'other',c:'02'});p.plan.push({id:'other',d:0,k:0});
 p.teachers={'01':'乙'};
 p.rules=[{by:'school',target:'全校',slots:['0@19:00-19:45']},{by:'chief',target:'班主任组',slots:['0@08:55-09:40']},{by:'id',target:'q1',slots:['0@07:10-07:40']}];
 p.plan[1].lock=true;
 const status=E.boardStatus(p,[]);
 assert.match(status.issues[0],/教师冲突/);assert.match(status.issues.at(-1),/教师冲突/);
 assert.equal(status.issues[1],'');assert.equal(status.empty(0,3),'全校禁排');
 assert.equal(status.empty(0,2,'乙'),'班主任组禁排');assert.equal(status.empty(0,2,'甲'),'');
 assert.match(status.preview(1)(0),/课程禁排/);
 assert.match(status.preview(1)(2),/班主任组禁排/);
 assert.match(E.swapper(p,[],1)(2),/锁定/);
 p.rules=[];p.mutex=[['甲','乙']];p.use=true;
 const rooms=[{name:'实验室',on:true,ban:'1@08:00-08:45'}],v=E.boardStatus(p,rooms);
 assert.equal(v.empty(0,0,'乙'),'教师互斥');
 assert.equal(v.empty(0,1,'','实验室'),'场地禁排');
});
test('分时段计划独立于实排位置，排课保留锁定并按时段分配，不允许超出时段计划',()=>{
 const p=sample();
 p.tasks=[{...p.tasks[0],n:3,hours:[1,1,1]}];p.plan=[{id:'q0',d:0,k:2,lock:true}];
 const db={current:'a',tables:[Object.assign(p,{id:'a',type:'行政班'})],rooms:[]};
 require('../src/scheduler/validation')(db,E);
 for(const dates of [[0,0],[1],[-1],['0']]){
  p.readingDays=dates;assert.throws(()=>require('../src/scheduler/validation')(db,E),/早读日期/);
 }
 p.readingDays=[0];require('../src/scheduler/validation')(db,E);delete p.readingDays;
 const result=E.solve([p],[],false,1000);
 assert.ok(result.best);
 assert.deepEqual(result.best[0].plan.map(x=>x.k).sort(),[0,2,3]);
 assert.ok(result.best[0].plan.some(x=>x.k===2&&x.lock));
 const am=E.solve([p],[],false,1000,undefined,'早自习');
 assert.deepEqual(am.best[0].plan.map(x=>x.k).sort(),[0,2]);
 p.tasks[0].hours=[1,0,2];
 assert.deepEqual(E.allocation(p).get('q0'),[1,0,2]);
 assert.match(E.audit([p],[],false).missing[0],/实排/);
 assert.match(E.solve([p],[],false,1000).errors.join(),/锁定课时/);
 p.tasks[0].hours=[0,0,1];assert.throws(()=>require('../src/scheduler/validation')(db,E),/分时段课时/);
});
