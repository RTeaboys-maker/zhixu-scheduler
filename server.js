'use strict';
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const {randomBytes,createHash}=require('node:crypto');
const {Worker}=require('node:worker_threads');
const {isDeepStrictEqual}=require('node:util');
const {storage,wrap,viewerKey}=require('./storage');
const validate=require('./validation');
const E=require('./engine');
const demo=require('./demo');
const platform=require('./platform-import');

const token=()=>randomBytes(32).toString('base64url');
const digest=s=>createHash('sha256').update(s).digest('hex');
const read=file=>fs.readFileSync(path.join(__dirname,file),'utf8');
const maxBody=12*1024*1024;
function requireThat(ok,status=400,message='请求格式有误'){
  if(!ok)throw Object.assign(new Error(message),{status});
}
function accountName(name){
  requireThat(typeof name==='string'&&/^[\p{L}\p{N}_.-]{2,40}$/u.test(name),400,'账号为 2 至 40 个字，可用中文、字母、数字、点、横线和下划线');
  return name.toLowerCase();
}
function checkPassword(pass){
  requireThat(typeof pass==='string'&&pass.trim().length>=12&&pass.length<=128,400,'密码需要 12 至 128 个字符');
}
async function body(req,limit){
  requireThat(req.headers['content-type']?.split(';')[0]==='application/json',415,'仅接受 JSON');
  requireThat(!(Number(req.headers['content-length'])>limit),413,'请求过大');
  let size=0;const chunks=[];
  for await(const chunk of req){
    size+=chunk.length;requireThat(size<=limit,413,'请求过大');chunks.push(chunk);
  }
  let value;
  try{value=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{requireThat(false)}
  requireThat(value&&typeof value==='object'&&!Array.isArray(value));
  return value;
}
function initialState(){
  const state=demo();
  state.tables=state.tables.map(p=>{
    const r=E.solve([p],state.rooms,true,1500);
    return r.best?.[0]||p;
  });
  return state;
}
function createService({file,idleMs=30*60*1000,now=Date.now,readImport}){
  const store=storage(file),sessions=new Map();
  let first=store.version()?null:token(),loginAttempts=[],busy=false,computing=false;
  let background;
  function cancelJob(){
    clearTimeout(background?.timer);
    background?.worker?.terminate();
    background=undefined;
  }
  function jobInfo(s){
    if(background&&background.version!==store.version())cancelJob();
    if(!background||s.role!=='admin'||s.name!==background.owner)return;
    const {id,table,ids,seconds,scope,use,start,progress,trace}=background;
    return {id,table,ids,seconds,scope,use,start,progress,trace};
  }
  const assets=new Map([
    ['/', ['text/html',read('index.html')]],
    ['/style.css',['text/css',read('style.css')]],
    ['/logo.svg',['image/svg+xml',read('logo.svg')]],
    ['/login.js',['text/javascript',read('login.js')]],
    ['/app.bundle.js',['text/javascript',['engine.js','validation.js','xlsx-output.js','books.js','rule-import.js','app.js','workspace.js','actions.js','client.js'].map(read).join('\n;\n')]],
    ['/sheets.js',['text/javascript',read('node_modules/@e965/xlsx/dist/xlsx.full.min.js')]],
    ['/excel.js',['text/javascript',read('node_modules/fflate/umd/index.js')]]
  ]);
  function drop(id){
    const s=sessions.get(id);
    if(s){s.key.fill(0);sessions.delete(id)}
  }
  function revoke(name){
    for(const [id,s] of sessions)if(s.name===name)drop(id);
  }
  function expire(){
    const t=now();
    for(const [id,s] of sessions)if(t-s.last>=idleMs||t>=s.end)drop(id);
  }
  const sweep=setInterval(expire,30000);sweep.unref();
  const server=http.createServer({requestTimeout:30000,headersTimeout:10000,maxHeaderSize:8192},(req,res)=>{
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'");
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
    route(req,res).catch(e=>{
      if(!res.headersSent&&!res.destroyed){
        res.writeHead(e.status||500,{'Content-Type':'application/json; charset=utf-8'});
        res.end(JSON.stringify({error:e.status?e.message:'服务内部错误，未能完成操作'}));
      }
    });
  });
  server.on('close',()=>{cancelJob();clearInterval(sweep);for(const id of sessions.keys())drop(id);store.close()});
  async function route(req,res){
    const host='127.0.0.1:'+server.address().port;
    const method=req.method,url=req.url;
    requireThat(req.headers.host===host,403,'无效主机');
    requireThat(!req.headers.origin||req.headers.origin==='http://'+host,403,'拒绝跨站请求');
    if(method!=='GET')requireThat(req.headers.origin==='http://'+host&&req.headers['x-zhixu']==='1',403,'来源校验未通过');
    const cookie='zhixu_'+server.address().port;
    const id=digest((req.headers.cookie||'').split(';').map(x=>x.trim()).find(s=>s.startsWith(cookie+'='))?.slice(cookie.length+1)||'');
    expire();
    const s=sessions.get(id);
    function send(v){
      res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'});
      res.end(JSON.stringify(v));
    }
    function setCookie(v,seconds){
      res.setHeader('Set-Cookie',`${cookie}=${v}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${seconds}`);
    }
    if(method==='GET'&&assets.has(url)){
      if(!['/','/style.css','/logo.svg','/login.js'].includes(url))requireThat(s,401,'请先登录');
      const [type,text]=assets.get(url);
      res.writeHead(200,{'Content-Type':type+'; charset=utf-8'});res.end(text);return;
    }
    const active=s&&req.headers['x-session']===s.proof;
    if(method==='GET'&&url==='/api/status'){
      const pending=store.pending();
      return send({setup:!!first,authenticated:!!active,pending:!!pending,repair:pending?.hash.startsWith('repair:'),plan:pending?.hash.startsWith('plan:')});
    }
    requireThat(url.startsWith('/api/'),404,'页面不存在');
    if(method==='POST'&&(url==='/api/login'||url==='/api/setup')){
      const input=await body(req,4096);
      const setup=url==='/api/setup';
      if(setup)requireThat(first&&input.ticket===first,403,'初始化链接已失效，请使用启动窗口的首次设置链接');
      const name=accountName(input.name),password=input.password;
      requireThat(typeof password==='string'&&password.length<=128);
      if(setup)checkPassword(password);
      loginAttempts=loginAttempts.filter(t=>now()-t<60000);
      requireThat(!busy&&loginAttempts.length<8,429,'尝试过于频繁，请稍后再试');
      loginAttempts.push(now());busy=true;
      try{
        let user;
        if(setup){
          const key=randomBytes(32),account=await wrap(name,'admin',password,key);
          requireThat(store.setup(account,key,initialState()),409,'管理员已经存在');
          first=null;user={name,role:'admin',key};
        }else user=await store.verify(name,password);
        requireThat(user,401,'账号或密码错误');
        let notice='';
        if(!setup&&user.role==='admin'){
          try{
            const saved=platform.append(store,user,readImport);
            if(saved)notice=typeof saved==='string'?saved:'已追加平台课表和预排草稿，请在作息与规则中核对。';
          }catch{
            const hash=store.pending()?.hash;
            notice=hash?.startsWith('plan:')?'任教计划未补全，原表已保留。请核对正式表与预排草稿名称、班级和任教任务。':
             hash?.startsWith('repair:')?'预排草稿未通过修复校验，已保留原稿。请检查课时、手动锁定和禁排规则。':'平台课表未导入，已保留原表和待导入数据。请检查 Windows 用户及来源文件。'}
        }
        store.log(name,'登录');
        drop(id);
        const session=token(),proof=token();
        sessions.set(digest(session),{...user,proof,last:now(),end:now()+8*3600000});
        setCookie(session,8*3600);
        return send({proof,notice});
      }finally{busy=false}
    }
    requireThat(active,401,'登录已失效，请重新登录');
    // Passive status checks must not extend the idle timeout.
    if(method==='GET'&&url==='/api/session')return send({});
    if(method==='GET'&&url==='/api/solve/status'){
      const job=jobInfo(s);
      requireThat(job,404,'计算已取消或课表已更改');
      return send({job,result:background.result});
    }
    s.last=now();
    if(method==='POST'&&url==='/api/session')return send({});
    const admin=s.role==='admin';
    const ensureActive=()=>{expire();requireThat(sessions.get(id)===s,401,'请重新登录')};
    if(method==='POST'&&url==='/api/logout'){
      drop(id);setCookie('',0);store.log(s.name,'退出');return send({});
    }
    if(method==='GET'&&url==='/api/state'){
      const version=store.version(),state=admin?store.read(s.key,version):store.readViewer(s.key,version);
      return send({version,state,role:s.role,name:s.name,idleMs,job:jobInfo(s)});
    }
    if(method==='POST'&&url==='/api/password'){
      const input=await body(req,4096);checkPassword(input.password);
      requireThat(typeof input.old==='string'&&input.old.length<=128);
      loginAttempts=loginAttempts.filter(t=>now()-t<60000);
      requireThat(!busy&&loginAttempts.length<8,429,'请稍后再试');
      busy=true;loginAttempts.push(now());
      try{
        const verified=await store.verify(s.name,input.old);
        requireThat(verified,403,'原密码有误');verified.key.fill(0);
        const updated=await wrap(s.name,s.role,input.password,s.key);
        ensureActive();store.changePassword(updated);revoke(s.name);setCookie('',0);return send({});
      }finally{busy=false}
    }
    requireThat(admin,403,'只有管理员可以执行此操作');
    if(method==='GET'&&url==='/api/history')return send(store.history());
    if(method==='POST'&&url==='/api/accounts'){
      const input=await body(req,4096),name=accountName(input.name);
      checkPassword(input.password);requireThat(!busy,429,'请稍后再试');
      const limited=viewerKey(s.key);
      busy=true;
      try{
        const user=await wrap(name,'viewer',input.password,limited);ensureActive();
        requireThat(store.add(s.name,user),409,'该账号已存在');return send({});
      }finally{limited.fill(0);busy=false}
    }
    if(method==='DELETE'&&url==='/api/accounts'){
      const name=accountName((await body(req,4096)).name);ensureActive();
      requireThat(store.remove(s.name,name),400,'只能撤销已存在的只读账号');
      revoke(name);return send({});
    }
    const saving=method==='PUT'&&url==='/api/state',restoring=method==='POST'&&url==='/api/restore';
    if(saving||restoring){
      const {version,state,target}=await body(req,saving?maxBody:4096);ensureActive();
      requireThat(Number.isSafeInteger(version)&&version===store.version(),409,'已有更新，未覆盖其他窗口的数据。请刷新页面。');
      if(restoring)requireThat(Number.isSafeInteger(target)&&target>0);
      const next=restoring?store.read(s.key,target):state;
      requireThat(next,400,'该版本不存在');
      try{validate(next,E)}catch{requireThat(false,422,'数据格式不正确，或启用课表存在冲突、缺排')}
      if(saving){
        const live=next.tables.filter(p=>p.enabled);
        const missing=E.teacherRest(live).filter(r=>!r.free.length);
        const over=E.teacherMidday(live).filter(r=>r.afternoon>E.middayLimits.afternoon);
        if(missing.length||over.length){
          // An unchanged legacy schedule must not prevent unrelated draft edits.
          const old=store.read(s.key,version).tables.filter(p=>p.enabled);
          const issues=[];
          if(missing.length)issues.push('未留出半天正课调休的教师有 '+missing.map(r=>r.teacher).join('、'));
          if(over.length)issues.push('下午第一节超过 '+E.middayLimits.afternoon+' 天的教师有 '+over.map(r=>r.teacher).join('、'));
          requireThat(live.every(p=>old.some(t=>p.id===t.id&&isDeepStrictEqual(p,t))),422,issues.join('。'));
        }
      }
      requireThat(store.save(s.name,s.key,version,next,restoring?'恢复版本 '+target:'保存课表'),409,'数据已更新，请刷新');
      cancelJob();
      return send({version:version+1});
    }
    if(method==='DELETE'&&url==='/api/solve'){
      const {job}=await body(req,4096);ensureActive();
      requireThat(typeof job==='string'&&jobInfo(s)?.id===job,404,'任务已结束');
      cancelJob();return send({});
    }
    if(method==='POST'&&url==='/api/solve'){
      const {version,ids,use,seconds,scope='',live=false}=await body(req,65536);ensureActive();
      requireThat(version===store.version(),409,'数据已更新，请刷新');
      requireThat(Array.isArray(ids)&&ids.length&&ids.length<=300&&ids.every(i=>typeof i==='string')&&new Set(ids).size===ids.length&&
        typeof use==='boolean'&&(Number.isInteger(seconds)&&seconds>=1&&seconds<=300||ids.length===1&&seconds==='unlimited'),400,'请设置 1 至 300 秒的时限，独立排课也可选无限制');
      jobInfo(s);
      requireThat(!computing&&!background,429,'已有排课任务，请刷新查看进度');
      requireThat(scope===''||ids.length===1&&E.periods.includes(scope),400,'独立排课时段无效');
      const state=store.read(s.key,version);
      const tables=ids.map(i=>state.tables.find(p=>p.id===i));
      requireThat(tables.every(Boolean),400,'所选课表不存在');
      for(const t of tables)delete t.backup;
      if(seconds==='unlimited'||live===true){
        const worker=solveWorker({tables,rooms:state.rooms,use,seconds,scope,live:true});
        const job=background={worker,id:token(),owner:s.name,version,table:ids[0],ids,seconds,scope,use,start:now(),trace:[]};
        // Keep only placements and recent progress, never the key or full workspace.
        const finish=result=>{
          if(background!==job||job.result)return;
          clearTimeout(job.timer);delete job.timer;job.result=result;delete job.worker;worker.terminate();
        };
        if(seconds!=='unlimited')job.timer=setTimeout(()=>finish({errors:['达到计算时限，未覆盖原课表']}),(seconds+3)*1000);
        worker.on('message',r=>{
          if(background!==job||job.result)return;
          if(r.progress){
            job.progress=r.progress;
            if(r.progress.task){
              job.trace.push(r.progress);
              if(job.trace.length>4)job.trace.shift();
            }
            return;
          }
          const {elapsed,errors,changes,firstMs}=r;
          const placements=ids.length===1?{plan:r.best?.[0].plan}:{plans:r.best?.map(p=>p.plan)};
          finish({...placements,elapsed,errors,changes,firstMs});
        });
        worker.once('error',()=>finish({errors:['计算失败，未改变原课表']}));
        worker.once('exit',()=>finish({errors:['计算中断，未改变原课表']}));
        return send({job:jobInfo(s)});
      }
      computing=true;
      try{
        const answer=await calculate(res,{tables,rooms:state.rooms,use,seconds,scope});
        ensureActive();requireThat(version===store.version(),409,'计算期间课表已变更，请刷新后重试');
        return send(answer);
      }finally{computing=false}
    }
    requireThat(false,404,'接口不存在');
  }
  return {server,setupTicket:()=>first};
}
function solveWorker(workerData){
  return new Worker(path.join(__dirname,'solve-worker.js'),{workerData,resourceLimits:{maxOldGenerationSizeMb:256}});
}
function calculate(res,workerData){
  return new Promise((resolve,reject)=>{
    const w=solveWorker(workerData);
    const timer=setTimeout(()=>finish({errors:['达到计算时限，未覆盖原课表']}),(workerData.seconds+3)*1000);
    const abort=()=>finish({errors:['已取消']});
    function finish(v,error){
      clearTimeout(timer);res.off('close',abort);w.terminate();
      if(error)reject(error);else resolve(v);
    }
    res.once('close',abort);
    w.once('error',err=>finish(null,err));
    w.once('message',v=>finish(v));
  });
}
module.exports={createService};
if(require.main===module){
  const dir=path.join(__dirname,'data');
  fs.mkdirSync(dir,{mode:0o700,recursive:true});
  const app=createService({file:path.join(dir,'zhixu.sqlite')});
  app.server.on('error',err=>{console.error(err.code==='EADDRINUSE'?'端口 4386 已占用，请确认是否已启动排课服务。':'服务启动失败');process.exitCode=1});
  app.server.listen(4386,'127.0.0.1',()=>{
    const ticket=app.setupTicket();
    const url='http://127.0.0.1:4386/'+(ticket?'#setup='+ticket:'');
    console.log(ticket?'请在本机使用以下一次性链接设置管理员，勿分享该链接。':'服务已启动，仅限本机访问。');
    console.log(url);
    if(process.argv.includes('--open')&&process.platform==='win32'){
      const exe=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
      const child=require('node:child_process').spawn(exe,['-NoProfile','-NonInteractive','-Command',
        'Start-Process -FilePath $env:ZHIXU_LOCAL_URL -ErrorAction Stop'],{
        env:{...process.env,ZHIXU_LOCAL_URL:url},windowsHide:true,stdio:'ignore'
      });
      const manual=()=>console.error('请手动在浏览器中打开上方网址。');
      child.on('error',manual);child.on('exit',code=>{if(code)manual()});
    }
  });
}
