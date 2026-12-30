'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {storage,wrap,viewerKey}=require('../src/server/storage'),{randomBytes}=require('node:crypto');
const {append,convert}=require('../src/io/platform-import'),E=require('../src/scheduler/engine');
function fixture(){
 const actual=Array.from({length:13},()=>[['',false,false],['',false,false]]);
 actual[0][0]=['甲科1\n甲师',true,true];actual[0][1]=['乙科2\n乙师',false,true];
 actual[1][0]=['甲科1\n甲师',false,false];actual[2][0]=['活动1',false,false];
 const pre=actual.map(r=>[r[0][0]]);
 return {name:'示例',grade:'2099',type:'走班',id:'123',classes:['1','2'],actual,pre,homeNames:['甲师','乙师'],
 teaching:[['年级','班级','班主任'],['2099','01','甲师'],['2099','02','乙师']],schoolSlots:['1-13'],gradeSlots:['1-12'],
 subjects:{甲科:['1-11'],乙科:[],活动:[]},teachers:[],summary:[
 ['教师不排课',['班主任(甲师,乙师)：周一第6节','null：周一第1节']],['教师互斥',['1,2']],['科目不排课',['旧名：周一第1节']],
 ['连排课程',['2099级甲科连排1次']],['合班',['2099-甲科1,2099-乙科2']]]};
}
test('逐格保留锁定、活动和预排，禁排按平台节序生效，缺失身份不猜测',()=>{
 const [p,pre]=convert(fixture());
 assert.deepEqual(p.plan.map(x=>x.lock),[true,false,false,false]);
 assert.ok(pre.plan.every(x=>x.lock));assert.equal(pre.classes.length,1);
 assert.equal(p.platform.notes.length,3);assert.equal(p.mutex.length,0);
 assert.equal(p.tasks.at(-1).activity,true);
 for(const [k,label] of [[5,'班主任组'],[10,'学科'],[11,'年级'],[12,'全校']])assert.equal(E.restricted(p,p.tasks[0],0,k),label+'禁排');
 assert.equal(p.rules.filter(r=>r.by==='chief').length,1);
 assert.equal(E.chiefs(pre).size,1);
 const bad=fixture();bad.actual[0][0][0]='甲科2';assert.throws(()=>convert(bad));
});
test('旧平台按来源恢复共同禁排，保留个人补充，清空后不会恢复旧规则',()=>{
 const [p]=convert(fixture()),db={tables:[p],current:p.id,rooms:[]};
 delete p.platform.chiefGroup;
 const slot='0@'+p.days[0][5],extra='0@'+p.days[0][6];
 p.rules=[{by:'t',target:'甲师',slots:[slot,extra]},{by:'t',target:'乙师',slots:[slot]}];
 const modified=structuredClone(p);modified.rules[1].slots=[extra];
 E.upgradeChiefs({tables:[modified]});assert.equal(modified.rules.some(r=>r.by==='chief'),false);
 E.upgradeChiefs(db);
 assert.deepEqual(p.rules,[{by:'t',target:'甲师',slots:[extra]},{by:'chief',target:'班主任组',slots:[slot]}]);
 p.teachers['1']='丙师';
 assert.equal(E.restricted(p,p.tasks[0],0,5),'');
 assert.equal(E.restricted(p,p.tasks[0],0,6),'教师禁排');
 assert.equal(E.restricted(p,{t:'丙师'},0,5),'班主任组禁排');
 require('../src/scheduler/validation')(db,E);
 p.rules.push(p.rules[1]);assert.throws(()=>require('../src/scheduler/validation')(db,E),/禁排重复/);
 p.rules=p.rules.slice(0,1);
 E.upgradeChiefs(db);assert.equal(p.rules.length,1);
});
test('自动排课执行两节连排及异科同步，拒绝不符的锁定安排',()=>{
 const [p]=convert(fixture());
 assert.equal(E.category(p,0,0),'早自习');
 for(const x of p.plan)x.k++; // 首节为早自习，连排从上午第一节正课开始。
 const answer=E.solve([p],[],false,1000);
 assert.ok(answer.best);
 const plan=answer.best[0].plan;
 assert.deepEqual(plan.filter(x=>x.id==='q0').map(x=>x.k).sort(),[1,2]);
 assert.ok([1,2].includes(plan.find(x=>x.id==='q1').k));
 p.plan[1].lock=true;p.plan[1].k=3;p.plan[2].lock=true;
 assert.ok(!E.solve([p],[],false,1000).best);
 p.plan[1].k=1;p.plan[2].k=3;
 assert.ok(!E.solve([p],[],false,1000).best);
});
test('仅修复指定预排草稿，保留课时和新锁定，原稿可恢复',async t=>{
 const tables=convert(fixture()),p=tables[1];
 p.autoRules={pairs:[],doubles:[]};
 p.rules.push({by:'s',target:'甲科',slots:['0@'+p.days[0][1]]});
 const db=storage(':memory:');t.after(()=>db.close());
 const key=randomBytes(32),admin={role:'admin',name:'admin',key};
 db.setup(await wrap('admin','admin',randomBytes(32).toString('hex'),key),key,{tables,current:p.id,rooms:[]});
 db.enqueue('repair:sample',Buffer.from('sample'));
 assert.match(append(db,admin,()=>tables),/冲突 0/);
 const after=db.read(key);
 assert.deepEqual(after.tables[0],tables[0]);assert.deepEqual(after.tables[1].backup,p);
 assert.ok(E.audit([after.tables[1]],[],false).ok);assert.equal(db.pending(),undefined);
 const changed=structuredClone(p);changed.plan[0].k=5;
 assert.throws(()=>require('../src/io/draft-repair')(changed,p),/手动固定/);
});
test('导入只处理管理员，失败可重试，成功一次性追加并从只读副本移除源数据',async t=>{
 const db=storage(':memory:');t.after(()=>db.close());
 const key=randomBytes(32),admin={role:'admin',name:'admin',key};
 db.setup(await wrap('admin','admin',randomBytes(32).toString('hex'),key),key,require('../src/scheduler/demo')());
 const original=db.read(key),bytes=Buffer.from('sample');
 db.enqueue('sample',bytes);
 assert.equal(append(db,{role:'viewer'}),undefined);
 assert.throws(()=>append(db,admin,()=>{throw Error('invalid')}));
 assert.equal(db.version(),1);assert.ok(db.pending());
 assert.equal(append(db,admin,()=>convert(fixture())),true);
 assert.equal(db.enqueue('sample',bytes),0);assert.equal(append(db,admin),undefined);
 assert.equal(db.version(),2);assert.deepEqual(db.read(key,1),original);
 const next=db.read(key);assert.equal(next.current,'ydk_123');
 assert.deepEqual(next.tables.slice(0,-2),original.tables);assert.deepEqual(next.rooms,original.rooms);
 assert.ok(next.tables.at(-2).platform);
 const view=db.readViewer(viewerKey(key),2).tables.at(-2);
 assert.equal(view.platform,undefined);assert.equal(view.teachers,undefined);
 assert.equal(view.rules.some(r=>r.by==='chief'),false);
 assert.equal(E.restricted(view,view.tasks[0],0,5),'课程禁排');
});
test('按正式总表补全草稿，不改排课和锁定，不挪用来源表任务编号，重复操作不增加课时',async t=>{
 const {request,complete}=require('../src/io/draft-plan');
 const tables=convert(fixture()),[source,draft]=tables;
 source.name='正式总表';
 source.tasks[0].n=3;
 draft.tasks.push({id:'extra',s:'额外活动',t:'',c:'1',b:1,n:1,activity:true});
 draft.teachers['1']='自设班主任';
 const state={tables,current:source.id,rooms:[]};
 const req=request(source.name,draft.name,true);
 const db=storage(':memory:');t.after(()=>db.close());
 const key=randomBytes(32),admin={role:'admin',name:'admin',key};
 db.setup(await wrap('admin','admin',randomBytes(32).toString('hex'),key),key,state);
 db.enqueue(req.hash,req.payload);
 assert.equal(append(db,{role:'viewer'}),undefined);assert.ok(db.pending());
 assert.match(append(db,admin),/新增 2 节/);
 const after=db.read(key),next=after.tables[1];
 assert.equal(after.current,source.id);assert.deepEqual(after.tables[0],source);
 assert.deepEqual(next.backup,draft);assert.deepEqual(next.plan,draft.plan);
 assert.deepEqual(next.classes,['1','2']);assert.equal(next.teachers['1'],'自设班主任');
 assert.equal(next.teachers['2'],source.teachers['2']);assert.equal(next.tasks.find(q=>q.c==='2').t,'乙师');
 assert.deepEqual(E.allocation(next).get('q0'),[1,2,0]);assert.ok(next.tasks.some(q=>q.id==='extra'));
 assert.equal(db.pending(),undefined);assert.equal(complete(after,req).added,0);
 assert.throws(()=>complete(after,request('不存在',draft.name,true)));
 const limited=structuredClone(state);assert.equal(complete(limited,request(source.name,draft.name,false)).classes,1);
 assert.equal(limited.tables[1].tasks.some(q=>q.c==='2'),false);
});
