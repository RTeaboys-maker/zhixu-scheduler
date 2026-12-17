'use strict';
let saving=false;
delete backend.state;
modal.addEventListener('close',()=>{
  for(const input of modal.querySelectorAll('input[type="password"]'))input.value='';
});
function accountMenu(){
  return '<b>账户与数据</b>'+
    (readonly?'':btn('版本与账号管理','adminPanel()')+btn('导出明文备份','downloadBackup()')+btn('导入旧版备份','restore()'))+
    btn('修改密码','passwordPanel()')+btn('退出登录','signout()')+
    `<small>本机服务版 · ${esc(backend.name)}<br>${readonly?'只读账号':'管理员'} · 数据版本 ${backend.version}<br>SQLite 加密存储</small>`;
}
async function saveServer(message){
  if(saving||readonly){db=JSON.parse(raw);render();return}
  saving=true;
  document.body.inert=true;
  const state=JSON.stringify(db);
  toast('正在保存到本机数据库…');
  try{
    const response=await backend.request('state','PUT',{version:backend.version,state:JSON.parse(state)});
    raw=state;backend.version=response.version;
    toast(message);
  }catch(e){
    db=JSON.parse(raw);selected.clear();toast('未确认保存');
    if($('modal'))report(e.message,'保存未确认，请刷新核对');
  }finally{
    saving=false;document.body.inert=false;
    if($('main')){picked=-1;render()}
  }
}
window.addEventListener('beforeunload',e=>{if(saving){e.preventDefault();e.returnValue=true}});
function serverWorker(){
  const abort=new AbortController();
  let timer,poll,job;
  function release(){
    if(job)backend.request('solve','DELETE',{job:job.id}).catch(()=>{});
    job=null;
  }
  return {
    terminate(){clearInterval(timer);clearTimeout(poll);abort.abort();release()},
    async postMessage({ps,use,secs,scope,resume}){
      const start=resume?.start||Date.now();
      timer=setInterval(()=>{
        if($('status'))$('status').textContent='正在本机服务计算 · '+Math.floor((Date.now()-start)/1000)+' 秒';
      },1000);
      const failed=e=>{
        clearInterval(timer);
        if(!abort.signal.aborted&&$('modal'))report(e.message+(job?'。刷新后可重新查看任务。':''),'排课中断');
      };
      const check=async()=>{
        try{
          const data=await backend.request('solve/status','GET',undefined,abort.signal);
          if(abort.signal.aborted)return;
          if(data.job.id!==job.id)throw Error('任务已变化');
          if(!data.result){poll=setTimeout(check,1200);return}
          const result=data.result;
          if(result.plan)result.best=[{...ps[0],plan:result.plan}];
          this.onmessage({data:{result}});
        }catch(e){failed(e)}
      };
      try{
        const unlimited=secs==='unlimited';
        const result=resume?{job:resume}:await backend.request('solve','POST',{version:backend.version,ids:ps.map(t=>t.id),use,seconds:secs,scope},unlimited?undefined:abort.signal);
        job=result.job;
        if(abort.signal.aborted){release();return}
        if(job)return check();
        this.onmessage({data:{result}});
      }catch(e){failed(e)}
    }
  };
}
function passwordField(title,id){
  return `<label>${title}<input id="${id}" type="password" autocomplete="new-password" minlength="12" maxlength="128" required></label>`;
}
function asyncDialog(title,html,fn,ok){
  show(title,html,()=>{
    const form=modal.querySelector('form'),error=$('err');
    form.querySelector('.primary').disabled=true;
    fn().catch(e=>{
      if(form.isConnected){error.textContent=e.message;form.querySelector('.primary').disabled=false}
    });
    return false;
  },ok);
}
function passwordPanel(){
  asyncDialog('修改密码',passwordField('原密码','oldPassword')+passwordField('新密码','newPassword')+passwordField('确认新密码','repeatNew'),async()=>{
    const password=$('newPassword').value;
    if(password!==$('repeatNew').value)throw Error('两次密码不一致');
    await backend.request('password','POST',{old:$('oldPassword').value,password});
    backend.clear();
  },'保存并重新登录');
}
async function adminPanel(){
  try{
    const {accounts,versions,events}=await backend.request('history');
    const viewers=accounts.filter(a=>a.role==='viewer');
    const date=t=>esc(new Date(t).toLocaleString('zh-CN'));
    show('版本与账号管理',
      '<h2>只读账号</h2><p>可以查看和导出课表，不能修改数据。只读账号不会收到学生编号及备份。</p>'+
      btn('添加只读账号','createViewer()')+
      table('账号 操作',viewers.map((a,i)=>row(esc(a.name),btn('撤销访问',`removeViewer(${i})`,'danger'))))+
      '<h2>最近 10 个版本</h2><p>恢复会生成新版本。每次保存只保留最新 10 份。</p>'+
      table('版本 保存时间 操作',versions.map(v=>row(v.version,date(v.saved),v.version===backend.version?'当前':btn('恢复',`recover(${v.version})`))))+
      '<h2>最近操作</h2>'+table('时间 账号 动作 版本',events.map(a=>row(date(a.at),esc(a.actor),esc(a.action),a.version))));
    actions.removeViewer=async i=>{
      const name=viewers[i].name;if(!confirm('撤销 '+name+' 的登录和访问权限？'))return;
      try{await backend.request('accounts','DELETE',{name});adminPanel()}catch(e){toast(e.message);$('err').textContent=e.message}
    };
  }catch(e){if($('modal'))report(e.message)}
}
function createViewer(){
  asyncDialog('添加只读账号',field('账号','newName')+passwordField('初始密码（至少 12 个字符）','viewerPassword'),async()=>{
    await backend.request('accounts','POST',{name:val('newName'),password:$('viewerPassword').value});
    await adminPanel();
  },'添加');
}
async function recover(target){
  if(!confirm('确定将课表和场地恢复至版本 '+target+'？'))return;
  try{await backend.request('restore','POST',{target,version:backend.version});location.reload()}
  catch(e){if($('err'))$('err').textContent=e.message}
}
Object.assign(actions,{
  adminPanel,createViewer,recover,passwordPanel,
  downloadBackup(){if(confirm('备份为未加密 JSON，可能含学生编号及教师信息。请保存到受保护的位置。继续？'))backup()},
  signout(){backend.logout().catch(()=>{})}
});
render();
if(backend.job){
  const job=backend.job;
  startSolve([db.tables.find(t=>t.id===job.table)],job.use,'unlimited',job.scope,job);
}
