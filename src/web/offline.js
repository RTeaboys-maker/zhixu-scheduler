function offlineWorker(){
 const url=URL.createObjectURL(new Blob([periodLimitRules.toString(),'\n',engine.toString(),'\n',matchClasses.toString(),'\n',makeSolver.toString(),`
 onmessage=e=>{try{
 const {ps,rooms,use,secs}=e.data;
 const result=makeSolver(engine(),matchClasses)(ps,rooms,use,secs==='unlimited'?Infinity:secs*1000,data=>postMessage({data}),e.data.scope);
 postMessage({result})
 }catch(err){postMessage({result:{errors:[err.message]}})}}`],{type:'text/javascript'}));
 const worker=new Worker(url);
 URL.revokeObjectURL(url);
 return worker;
}
