'use strict';
const backend=(()=>{
  const byId=id=>document.getElementById(id);
  const proofKey='zhixu-session';
  const ticket=new URLSearchParams(location.hash.slice(1)).get('setup');
  if(location.hash)history.replaceState(null,'','/');
  let proof=sessionStorage.getItem(proofKey),closing=false;
  function clear(){
    if(closing)return;
    closing=true;
    sessionStorage.removeItem(proofKey);
    document.body.replaceChildren();
    location.replace('/');
  }
  async function request(path,method='GET',payload,signal){
    let response;
    try{
      response=await fetch('/api/'+path,{
        method,signal,cache:'no-store',credentials:'same-origin',
        headers:{'Content-Type':'application/json','X-Zhixu':'1','X-Session':proof||''},
        body:payload===undefined?undefined:JSON.stringify(payload)
      });
    }catch(e){
      if(e.name==='AbortError')throw e;
      throw Error('无法连接本机服务，请检查服务窗口并刷新确认最新版本。');
    }
    if(response.status===401&&path!=='login'){clear();throw Error('请重新登录')}
    const result=await response.json();
    if(!response.ok)throw Error(result.error||'操作失败');
    return result;
  }
  async function logout(){
    try{await request('logout','POST',{})}finally{clear()}
  }
  async function loadApp(){
    const data=await request('state');
    Object.assign(backend,data);
    for(const src of ['/sheets.js','/excel.js','/app.bundle.js']){
      await new Promise((resolve,reject)=>{
        const tag=document.createElement('script');
        tag.src=src;tag.onload=resolve;tag.onerror=()=>reject(Error('页面资源读取失败，请重新登录。'));
        document.head.appendChild(tag);
      });
    }
    byId('auth').remove();
    byId('main').hidden=byId('topbar').hidden=false;
    let last=Date.now(),checked=last,checking=false;
    for(const evt of ['keydown','pointerdown'])document.addEventListener(evt,()=>last=Date.now());
    async function checkSession(){
      if(closing||checking)return;
      if(Date.now()-last>=backend.idleMs){clear();return}
      checking=true;
      const activity=last;
      try{
        await request('session',activity>checked?'POST':'GET',undefined,AbortSignal.timeout(5000));
        checked=activity;
      }catch{
        if(!closing)clear();
      }finally{checking=false}
    }
    setInterval(checkSession,15000);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkSession()});
    window.addEventListener('pageshow',event=>{if(event.persisted)location.reload()});
  }
  async function start(){
    const {setup,authenticated,pending,repair,plan}=await request('status');
    if(proof&&authenticated)return loadApp();
    sessionStorage.removeItem(proofKey);proof=null;
    byId('loginTitle').textContent=setup?'设置首位管理员':'登录排课工作台';
    if(setup&&!ticket){
      byId('help').textContent='请通过「启动排课服务」窗口中的一次性链接完成初始化。';return;
    }
    byId('help').textContent=setup?'请设置至少 12 个字符的密码并妥善保管。管理员密码丢失后无法通过重置密码解密课表。':'数据保存在本机 SQLite 数据库中。关闭服务后需重新登录。';
    if(pending)byId('help').textContent=plan?'管理员登录后将按正式总表补全预排任教计划，保留草稿备份、已排课程及锁定状态。':repair?'管理员登录后将校验并修复预排草稿，保留原稿备份，正式课表不变。':'有一份加密的平台课表待导入。管理员登录后将追加正式表和预排草稿，保留原课表。';
    const form=byId('loginForm'),submit=byId('signin');
    form.hidden=false;
    if(setup){
      byId('repeat').hidden=false;byId('repeatInput').required=true;
      byId('password').autocomplete='new-password';byId('password').minLength=12;
      submit.textContent='创建管理员并进入';
    }
    form.onsubmit=async event=>{
      event.preventDefault();submit.disabled=true;
      const password=byId('password').value;
      try{
        if(setup&&password!==byId('repeatInput').value)throw Error('两次密码不一致');
        const data=await request(setup?'setup':'login','POST',{name:byId('account').value.trim(),password,ticket});
        proof=data.proof;sessionStorage.setItem(proofKey,proof);
        form.reset();await loadApp();
        if(data.notice)alert(data.notice);
      }catch(e){byId('loginError').textContent=e.message;submit.disabled=false}
    };
  }
  return {start,request,logout,clear};
})();
backend.start().catch(e=>document.getElementById('loginError').textContent=e.message);
