'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {storage,wrap,viewerKey}=require('./storage'),{randomBytes}=require('node:crypto');
const {append,convert}=require('./platform-import'),E=require('./engine');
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
 for(const [k,label] of [[5,'教师'],[10,'学科'],[11,'年级'],[12,'全校']])assert.equal(E.restricted(p,p.tasks[0],0,k),label+'禁排');
 const bad=fixture();bad.actual[0][0][0]='甲科2';assert.throws(()=>convert(bad));
});
test('自动排课执行两节连排及异科同步，拒绝不符的锁定安排',()=>{
 const [p]=convert(fixture());
 assert.equal(E.category(p,0,0),'早自习');
 for(const x of p.plan)x.k++; // 首节为早自习，连排从上午第一节正课开始。
 const answer=E.solve([p],[],false,1000);
 assert.ok(answer.best);
 const plan=answer.best[0].plan;
 assert.deepEqual(plan.filter(x=>x.id==='q0').map(x=>x.k).sort(),[1,2]);
 assert.equal(plan.find(x=>x.id==='q1').k,1);
 p.plan[1].lock=true;p.plan[1].k=3;p.plan[2].lock=true;
 assert.ok(!E.solve([p],[],false,1000).best);
 p.plan[1].k=1;p.plan[2].k=3;
 assert.ok(!E.solve([p],[],false,1000).best);
});
test('导入只处理管理员，失败可重试，成功一次性追加并从只读副本移除源数据',async t=>{
 const db=storage(':memory:');t.after(()=>db.close());
 const key=randomBytes(32),admin={role:'admin',name:'admin',key};
 db.setup(await wrap('admin','admin',randomBytes(32).toString('hex'),key),key,require('./demo')());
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
 assert.ok(next.tables.at(-2).platform);assert.equal(db.readViewer(viewerKey(key),2).tables.at(-2).platform,undefined);
});
