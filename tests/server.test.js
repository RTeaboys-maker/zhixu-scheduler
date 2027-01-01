'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {once}=require('node:events');
const {randomBytes}=require('node:crypto');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {createService}=require('../src/server/server');
const {DatabaseSync}=require('node:sqlite');
const secret=()=>randomBytes(24).toString('hex');
async function launch(file,now=Date.now){
  const {server,setupTicket}=createService({file,now});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const url='http://127.0.0.1:'+server.address().port;
  const api=async(route,method='GET',data,session={},headers={})=>{
    const r=await fetch(url+route,{method,headers:{
      'Content-Type':'application/json',Origin:url,'X-Zhixu':'1',
      'X-Session':session.proof||'',Cookie:session.cookie||'',...headers
    },body:data?JSON.stringify(data):undefined});
    const value=r.headers.get('content-type').startsWith('application/json')?await r.json():await r.text();
    const set=r.headers.get('set-cookie');
    return {status:r.status,value,headers:r.headers,session:{cookie:set?.split(';')[0],proof:value.proof}};
  };
  return {api,ticket:setupTicket(),close:()=>new Promise(resolve=>server.close(resolve))};
}
test('服务端允许保存 12 天调休不足的草稿，启用时按教师跨表校验',async t=>{
 const srv=await launch(':memory:');t.after(srv.close);
 const user={name:'test',password:secret()};
 const auth=(await srv.api('/api/setup','POST',{...user,ticket:srv.ticket})).session;
 const tables=['a','b'].map((id,k)=>({
  id,name:id,grade:'高二',type:'行政班',use:false,enabled:false,mutex:[],
  days:Array.from({length:12},()=>['08:00-08:45','09:00-09:45','14:00-14:45','15:00-15:45']),
  tasks:[{id,c:id,s:'数学',t:'甲',b:1,n:12}],
  plan:Array.from({length:12},(_,d)=>({id,d,k:k*3,lock:false}))
 }));
 const state={current:'a',tables,rooms:[]};
 const save=version=>srv.api('/api/state','PUT',{version,state},auth);
 assert.equal((await save(1)).status,200);
 tables[0].enabled=true;
 assert.equal((await save(2)).status,200);
 tables[1].enabled=true;
 const denied=await save(3);
 assert.equal(denied.status,422);assert.match(JSON.stringify(denied.value),/调休.*甲/);
 tables[1].plan[0].k=1;
 assert.equal((await save(3)).status,200);
});
test('服务端拒绝跨表启用下午第一节九天，八天时可启用并允许午间软目标超额',async t=>{
 const srv=await launch(':memory:');t.after(srv.close);
 const auth=(await srv.api('/api/setup','POST',{name:'test',password:secret(),ticket:srv.ticket})).session;
 const tables=['a','b'].map((id,k)=>({
  id,name:id,grade:'高二',type:'行政班',use:false,enabled:true,mutex:[],
  days:Array.from({length:12},()=>['08:00-08:45','09:00-09:45','10:00-10:45','11:00-11:45','14:00-14:45','15:00-15:45']),
  tasks:[{id,c:id,s:'数学',t:'甲',b:1,n:k?4:5}],
  plan:Array.from({length:k?4:5},(_,d)=>({id,d:d+k*5,k:4,lock:true}))
 }));
 tables[0].tasks.push({id:'am',c:'a',s:'数学',t:'甲',b:1,n:12});
 for(let d=0;d<12;d++)tables[0].plan.push({id:'am',d,k:3,lock:true});
 const state={current:'a',tables,rooms:[]};
 const save=version=>srv.api('/api/state','PUT',{version,state},auth);
 tables[1].enabled=false;
 assert.equal((await save(1)).status,200);
 tables[1].enabled=true;
 const denied=await save(2);
 assert.equal(denied.status,422);assert.match(JSON.stringify(denied.value),/下午|下1/);
 tables[1].plan[3].k=5;
 assert.equal((await save(2)).status,200);
});
test('服务端保存节次限额，拒绝非法配置和不符合上下限的启用课表',async t=>{
 const srv=await launch(':memory:');t.after(srv.close);
 const auth=(await srv.api('/api/setup','POST',{name:'test',password:secret(),ticket:srv.ticket})).session;
 const p={id:'a',name:'示例',grade:'高二',type:'行政班',use:false,enabled:false,mutex:[],
  days:Array.from({length:3},()=>['08:00-08:45','09:00-09:45']),
  tasks:[{id:'m',c:'1',s:'数学',t:'甲',b:1,n:2,period:'正课'}],
  plan:[0,1].map(d=>({id:'m',d,k:0,lock:false}))};
 const save=version=>srv.api('/api/state','PUT',{version,state:{current:p.id,tables:[p],rooms:[]}},auth);
 const min={key:'上午2',type:'min',days:1},max={...min,type:'max'};
 for(const limits of [[{...min,key:'上课'}],[{...min,type:'other'}],[{...min,days:-1}],[{...min,days:1.5}],
  [{...min,days:4}],[min,min],[{...min,days:2},max]]){
  p.periodLimits=limits;
  assert.equal((await save(1)).status,422,JSON.stringify(limits));
 }
 p.days[2].pop();
 p.periodLimits=[{...min,days:3}];
 assert.equal((await save(1)).status,422);
 p.periodLimits=[min,max];
 assert.equal((await save(1)).status,200);
 const saved=(await srv.api('/api/state','GET',null,auth)).value;
 assert.deepEqual(saved.state.tables[0].periodLimits,p.periodLimits);
 p.enabled=true;
 assert.equal((await save(2)).status,422);
 p.plan.forEach(x=>x.k=1);
 assert.equal((await save(2)).status,422);
 p.plan[0].k=0;
 assert.equal((await save(2)).status,200);
});
test('独立排课可不限时，重登后读取结果、取消且不改动原表',async t=>{
 const srv=await launch(':memory:');t.after(srv.close);
 const user={name:'test',password:secret()};
 const a=(await srv.api('/api/setup','POST',{...user,ticket:srv.ticket})).session;
 const opts={version:1,ids:['am'],scope:'早自习',seconds:'unlimited',use:false};
 assert.equal((await srv.api('/api/solve','POST',{...opts,ids:['main','am'],scope:''},a)).status,400);
 const job=(await srv.api('/api/solve','POST',opts,a)).value.job;
 assert.ok(job.id);
 assert.equal((await srv.api('/api/solve/status')).status,401);
 assert.equal((await srv.api('/api/solve','POST',opts,a)).status,429);
 await srv.api('/api/logout','POST',{},a);
 const b=(await srv.api('/api/login','POST',user)).session;
 assert.equal((await srv.api('/api/state','GET',null,b)).value.job.id,job.id);
 let result;
 for(let i=0;i<100&&!result;i++){
  result=(await srv.api('/api/solve/status','GET',null,b)).value.result;
  if(!result)await new Promise(r=>setTimeout(r,20));
 }
 assert.equal(result.plan.length,9);
 assert.equal((await srv.api('/api/solve','DELETE',{job:job.id},b)).status,200);
 const running=(await srv.api('/api/solve','POST',{...opts,ids:['main'],scope:''},b)).value.job;
 assert.equal((await srv.api('/api/solve','DELETE',{job:running.id},b)).status,200);
 assert.equal((await srv.api('/api/solve/status','GET',null,b)).status,404);
 assert.equal((await srv.api('/api/state','GET',null,b)).value.version,1);
});
test('服务端保存和读取班级禁排，单排早读时避开该班禁排日',async t=>{
 const srv=await launch(':memory:');t.after(srv.close);
 const auth=(await srv.api('/api/setup','POST',{name:'admin',password:secret(),ticket:srv.ticket})).session;
 const {state,version}=(await srv.api('/api/state','GET',null,auth)).value;
 const p=state.tables.find(t=>t.id==='am'),c=p.tasks[0].c;
 p.plan=[];p.enabled=false;
 p.rules=[{by:'c',target:c,slots:[0,1].map(d=>d+'@'+p.days[d][0])}];
 assert.equal((await srv.api('/api/state','PUT',{state,version},auth)).status,200);
 const saved=(await srv.api('/api/state','GET',null,auth)).value;
 assert.deepEqual(saved.state.tables.find(t=>t.id===p.id).rules,p.rules);
 const result=await srv.api('/api/solve','POST',{version:saved.version,ids:[p.id],scope:'早自习',seconds:2,use:false},auth);
 assert.equal(result.status,200);
 const ids=new Set(p.tasks.filter(q=>q.c===c).map(q=>q.id));
 assert.deepEqual(result.value.best[0].plan.filter(x=>ids.has(x.id)).map(x=>x.d).sort(),[2,3,4]);
});
test('服务端会话、数据边界和 SQLite 持久化',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'zhixu-test-'));
 const file=path.join(dir,'test.sqlite'),account={name:'admin',password:secret()};
 let now=Date.now(),srv=await launch(file,()=>now),api=srv.api;
 t.after(async()=>{
   await srv.close();
   for(const suffix of ['','-wal','-shm'])if(fs.existsSync(file+suffix))fs.unlinkSync(file+suffix);
   fs.rmdirSync(dir);
 });
 const ticket=srv.ticket;
 const privatePaths=['server.js','solver.js','src/server/server.js','src/server/storage.js','src/server/solve-worker.js',
   'src/scheduler/solver.js','src/scheduler/matching.js','src/assets.js','scripts/build.js','data/zhixu.sqlite','.git/config','package.json'];
 await t.test('未登录不能读取课表和服务端源码，拒绝跨站写入与无效初始化链接',async()=>{
   const index=await api('/');
   assert.match(index.headers.get('content-security-policy'),/script-src 'self'/);
   assert.match(index.value,/<title>致知排课<\/title>/);
   assert.match(index.value,/rel="icon"[^>]+href="\/logo.svg"/);
   const logo=await api('/logo.svg');
   assert.equal(logo.status,200);assert.match(logo.headers.get('content-type'),/^image\/svg\+xml/);
   assert.match(logo.value,/^<svg /);
   assert.equal(index.value.includes(ticket),false);
   assert.equal((await api('/api/state')).status,401);
   assert.equal((await api('/app.bundle.js')).status,401);
   for(const name of privatePaths)assert.equal((await api('/'+name)).status,404,name);
   assert.equal((await api('/api/setup','POST',account)).status,403);
   assert.equal((await api('/api/setup','POST',{...account,ticket},nullSession(),{Origin:'https://example.invalid'})).status,403);
   assert.equal((await api('/api/setup','POST',{...account,ticket,password:'test'})).status,400);
 });
 const start=await api('/api/setup','POST',{...account,ticket}),admin=start.session;
 assert.equal(start.status,200);
 const asAdmin=(route,method,data)=>api('/api/'+route,method,data,admin);
 let state=(await asAdmin('state')).value.state;
 await t.test('仅允许一次初始化，Cookie 和会话校验值都必须有效',async()=>{
   assert.match(start.headers.get('set-cookie'),/HttpOnly; SameSite=Strict/);
   assert.equal((await api('/api/setup','POST',{...account,ticket})).status,403);
   assert.equal((await api('/api/state','GET',null,{cookie:admin.cookie})).status,401);
   const bundle=await api('/app.bundle.js','GET',null,admin);
   assert.equal(bundle.status,200);assert.doesNotMatch(bundle.value,/function dfs\(|function makeSolver\(|function matchClasses\(/);
   for(const name of privatePaths)assert.equal((await api('/'+name,'GET',null,admin)).status,404,name);
   assert.equal((await asAdmin('status')).value.authenticated,true);
   assert.equal((await api('/api/status','GET',null,{cookie:admin.cookie})).value.authenticated,false);
   assert.equal((await api('/api/state','GET',null,admin,{Origin:'https://example.invalid'})).status,403);
   assert.equal((await api('/api/state','PUT',{},admin,{'X-Zhixu':''})).status,403);
   assert.equal((await api('/api/state','PUT',{},admin,{'Content-Type':'text/plain'})).status,415);
   assert.equal((await api('/api/login','POST',{...account,password:secret()})).status,401);
 });
 await t.test('服务端独立排课并拒绝启用缺课课表、异常字段和过期写入',async()=>{
   const result=await asAdmin('solve','POST',{version:1,ids:['main'],use:true,seconds:2});
   assert.equal(result.status,200);assert.equal(result.value.best[0].plan.length,90);
   const scoped=await asAdmin('solve','POST',{version:1,ids:['am'],use:false,seconds:2,scope:'早自习'});
   assert.equal(scoped.status,200);assert.equal(scoped.value.best[0].plan.length,9);
   assert.equal((await asAdmin('solve','POST',{version:1,ids:['am'],use:false,seconds:2,scope:'无效'})).status,400);
   const broken=structuredClone(state);broken.tables[0].plan=[];broken.tables[0].enabled=true;
   assert.equal((await asAdmin('state','PUT',{state:broken,version:1})).status,422);
   assert.equal((await asAdmin('state','PUT',{state:{...state,bypass:1},version:1})).status,422);
   state.tables[0].name='加密存储验证课表';
   state.tables[0].teachers={'01':'TEST-CHIEF'};
   state.tables[0].backup=structuredClone(state.tables[0]);
   state.tables[0].backup.name='TEST-BACKUP';
   state.tables[0].tasks[0].students='EXAMPLE-STUDENT-01';
   const writes=await Promise.all([1,2].map(()=>asAdmin('state','PUT',{version:1,state})));
   assert.deepEqual(writes.map(x=>x.status).sort(),[200,409]);
   assert.equal((await asAdmin('state')).value.version,2);
 });
 await t.test('只读账号看不到学生编号，无法修改、排课或恢复，撤销后旧会话失效',async()=>{
   const v={name:'viewer',password:secret(),role:'admin'};
   assert.equal((await asAdmin('accounts','POST',v)).status,200);
   const viewer=(await api('/api/login','POST',v)).session;
   const read=await api('/api/state','GET',null,viewer);
   assert.equal(read.value.role,'viewer');
   for(const marker of ['EXAMPLE-STUDENT-01','TEST-CHIEF','TEST-BACKUP'])assert.ok(!JSON.stringify(read.value).includes(marker));
   const store=require('../src/server/storage').storage(file);
   try{
     const {key}=await store.verify(v.name,v.password);
     assert.throws(()=>store.read(key));
     assert.deepEqual(store.readViewer(key,2),read.value.state);
     key.fill(0);
   }finally{store.close()}
   for(const [path,method] of [['state','PUT'],['solve','POST'],['restore','POST'],['accounts','POST'],['history','GET']]){
     assert.equal((await api('/api/'+path,method,method==='GET'?null:{},viewer)).status,403);
   }
   assert.equal((await asAdmin('accounts','DELETE',{name:v.name})).status,200);
   assert.equal((await api('/api/state','GET',null,viewer)).status,401);
   assert.equal((await api('/api/session','GET',null,viewer)).status,401);
 });
 await t.test('版本轮转、恢复及审计可用，操作记录不含课表内容',async()=>{
   assert.equal((await asAdmin('restore','POST',{target:1,version:2})).status,200);
   assert.notEqual((await asAdmin('state')).value.state.tables[0].name,'加密存储验证课表');
   for(let version=3;version<13;version++)assert.equal((await asAdmin('state','PUT',{version,state})).status,200);
   const a=(await asAdmin('history')).value;
   assert.equal(a.versions.length,10);assert.equal(a.versions[0].version,13);
   assert.equal((await asAdmin('restore','POST',{target:1,version:13})).status,400);
   assert.ok(!JSON.stringify(a).includes('EXAMPLE-STUDENT-01'));
 });
 await t.test('重启后课表仍可解密，旧会话无效，修改密码后原密码失效',async()=>{
   await srv.close();
   const bytes=fs.readFileSync(file);
   for(const text of [account.password,'EXAMPLE-STUDENT-01','加密存储验证课表'])assert.ok(!bytes.includes(Buffer.from(text)));
   srv=await launch(file,()=>now);api=srv.api;assert.equal(srv.ticket,null);
   assert.equal((await asAdmin('state')).status,401);
   const s=(await api('/api/login','POST',account)).session;
   assert.equal((await api('/api/state','GET',null,s)).value.state.tables[0].name,'加密存储验证课表');
   const password=secret();
   assert.equal((await api('/api/password','POST',{old:account.password,password},s)).status,200);
   assert.equal((await api('/api/state','GET',null,s)).status,401);
   assert.equal((await api('/api/login','POST',account)).status,401);
   account.password=password;
   const fresh=(await api('/api/login','POST',account)).session;
   assert.equal((await api('/api/state','GET',null,fresh)).value.version,13);
   assert.equal((await api('/api/logout','POST',{},fresh)).status,200);
   assert.equal((await api('/api/state','GET',null,fresh)).status,401);
 });
 await t.test('限速、会话超时与加密记录完整性校验',async()=>{
   const user=(await api('/api/login','POST',account)).session;
   now+=29*60000;
   assert.equal((await api('/api/session','GET',null,user)).status,200);
   now+=2*60000;
   assert.equal((await api('/api/state','GET',null,user)).status,401);
   const newUser=(await api('/api/login','POST',account)).session;
   for(let i=0;i<7;i++)assert.equal((await api('/api/login','POST',{...account,password:'wrong'})).status,401);
   assert.equal((await api('/api/login','POST',account)).status,429);
   const db=new DatabaseSync(file);
   db.exec('UPDATE revisions SET payload=zeroblob(length(payload)) WHERE version=13');db.close();
   const bad=await api('/api/state','GET',null,newUser);assert.equal(bad.status,500);
   assert.ok(!bad.value.error.includes(file));
 });
});
function nullSession(){return {}}

test('服务版页面仅加载授权资源，管理员和只读菜单能正常切换',async t=>{
 const vm=require('node:vm');
 const srv=await launch(':memory:');
 t.after(srv.close);
 const {api}=srv;
 const admin=(await api('/api/setup','POST',{name:'admin',password:secret(),ticket:srv.ticket})).session;
 const account={name:'readonly',password:secret()};
 assert.equal((await api('/api/accounts','POST',account,admin)).status,200);
 const viewer=(await api('/api/login','POST',account)).session;
 for(const [session,readonly] of [[admin,false],[viewer,true]]){
   const backend=(await api('/api/state','GET',null,session)).value;
   const ui={main:{},topbar:{},modal:{addEventListener(){},showModal(){},querySelector(){return {}}}};
   const context=vm.createContext({
     backend,document:{getElementById:id=>ui[id],addEventListener(){},createElement(){return {}}},
     console,structuredClone,Blob,URL,setTimeout,clearTimeout,setInterval,clearInterval,crypto,atob,btoa,
     addEventListener(){}
   });
   context.self=context;context.window=context;
   const run=code=>vm.runInContext(code,context,{displayErrors:false});
   for(const asset of ['/sheets.js','/excel.js','/app.bundle.js']){
     const response=await api(asset,'GET',null,session);
     assert.equal(response.status,200);run(response.value);
   }
   assert.match(ui.main.innerHTML,/课表工作台/);
   assert.match(ui.topbar.innerHTML,/致知排课.*主要功能.*账户与数据/);
   assert.equal((ui.topbar.innerHTML.match(/data-action="go\(/g)||[]).length,readonly?2:6);
   assert.equal(ui.topbar.innerHTML.includes('作息与规则'),!readonly);
   assert.equal(run('typeof transferRules'),'function');
   assert.equal(ui.topbar.innerHTML.includes('版本与账号管理'),!readonly);
   assert.equal(ui.main.innerHTML.includes('独立排课'),!readonly);
   assert.equal(ui.main.innerHTML.includes('学生'),!readonly);
   assert.match(ui.main.innerHTML,/data-action="toggleOverview\(\)"/);
   run('actionFor("toggleOverview()")()');
   assert.equal(ui.topbar.hidden,true);
   assert.match(ui.main.innerHTML,/class="overview".*id="board"/s);
   assert.equal(ui.main.innerHTML.includes('class="line-lock"'),!readonly);
   if(readonly)assert.doesNotMatch(ui.main.innerHTML,/swapTo\(|toggleSwaps\(|undo\(|fixedPanel\(/);
   run('actionFor("toggleOverview()")()');
   assert.equal(ui.topbar.hidden,false);
   assert.throws(()=>run('actionFor("unknown()")'),/未知操作/);
   assert.throws(()=>run('actionFor("editTable(db.tables.indexOf(p))")'));
   for(let i=0;i<6;i++){
     run('go('+i+')');
     assert.equal((ui.topbar.innerHTML.match(/aria-current="page"/g)||[]).length,1);
     assert.equal(ui.main.innerHTML.includes('导入其他课表规则'),!readonly&&i===3);
     if(readonly)assert.ok([1,5].includes(run('page')));
     for(const [,attr] of (ui.topbar.innerHTML+ui.main.innerHTML).matchAll(/data-action="([^"]*)"/g)){
       const op=attr.replaceAll('&quot;','"').replaceAll('&#39;',"'");
       assert.equal(typeof run('actionFor('+JSON.stringify(op)+')'),'function');
     }
   }
   if(!readonly){
     run('go(3);actionFor("editTable(0)")()');
     assert.match(ui.modal.innerHTML,/循环天数/);
   }
 }
});
test('限时联合排课实时回传范围和进度，只允许发起人读取，不自动写入',async t=>{
 const srv=await launch(':memory:');t.after(srv.close);
 const a=(await srv.api('/api/setup','POST',{name:'test',password:secret(),ticket:srv.ticket})).session;
 const viewer={name:'readonly',password:secret()};
 await srv.api('/api/accounts','POST',viewer,a);
 const b=(await srv.api('/api/login','POST',viewer)).session;
 const ids=['am','pm'],opts={version:1,ids,seconds:3,use:false,live:true};
 const {job}= (await srv.api('/api/solve','POST',opts,a)).value;
 assert.deepEqual(job.ids,ids);assert.equal(job.seconds,3);
 assert.equal((await srv.api('/api/solve/status','GET',null,b)).status,404);
 assert.equal((await srv.api('/api/state','GET',null,b)).value.job,undefined);
 let status;
 for(let i=0;i<100&&!status?.result;i++){
  status=(await srv.api('/api/solve/status','GET',null,a)).value;
  if(!status.result)await new Promise(r=>setTimeout(r,20));
 }
 assert.equal(status.job.progress.feasible,true);
 assert.equal(status.job.progress.total,30);
 assert.equal(status.job.progress.placed,30);
 assert.ok(status.job.trace.some(x=>x.task.s&&x.task.t&&x.task.c));
 assert.deepEqual(status.result.plans.map(p=>p.length),[9,21]);
 assert.equal((await srv.api('/api/state','GET',null,a)).value.version,1);
 assert.equal((await srv.api('/api/solve','DELETE',{job:job.id},a)).status,200);
});
