function demo(){
 const rooms=[{name:'物理实验室',limit:1,cap:56,subjects:'物理',ban:'',on:true},{name:'田径场',limit:4,cap:220,subjects:'体育',ban:'',on:true}];
 const day=['08:00-08:45','08:55-09:40','10:00-10:45','10:55-11:40','14:00-14:45','14:55-15:40','16:00-16:45'];
 const make=(id,name,slots,subjects)=>{
  const p={id,name,grade:'高一',type:'行政班',use:true,days:Array.from({length:5},()=>slots.slice()),tasks:[],plan:[],mutex:[]};
  for(let i=1;i<=3;i++)for(const [s,t,n,r=''] of subjects)p.tasks.push({id:id+'_'+p.tasks.length,c:'高一 '+i+' 班',s,t,n,b:1,size:45,r,students:'',ban:''});
  return p;
 };
 const p=make('main','高一 · 秋季正课',day,[['语文','林老师',5],['数学','周老师',5],['英语','陈老师',5],['物理','顾老师',3,'物理实验室'],['化学','许老师',3],['生物','沈老师',3],['历史','陆老师',2],['地理','吴老师',2],['体育','杨老师',2,'田径场']]);
 const am=make('am','高一 · 早读',['07:10-07:40'],[['英语','陈老师',1],['英语听力','王老师',1],['语文','林老师',1]]);
 const pm=make('pm','高一 · 晚自习',['18:30-19:15','19:25-20:10'],[['数学','周老师',3],['物理','顾老师',2],['化学','许老师',2]]);
 return {rooms,tables:[p,am,pm],current:p.id};
}
if(typeof module!=='undefined')module.exports=demo;

