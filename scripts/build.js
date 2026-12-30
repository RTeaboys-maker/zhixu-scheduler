'use strict';
const fs=require('node:fs'),path=require('node:path');
const {root,read,core,shared,ui,libraries,bundle}=require('../src/assets');
const e=require('../src/scheduler/engine'),data=require('../src/scheduler/demo')();
for(const p of data.tables){
 const result=e.solve([p],data.rooms,true,3000);
 if(!result.best)throw Error(result.errors);
 p.plan=result.best[0].plan;
}
const libs=libraries.map(file=>'<script>'+read(file).replace(/<\/script/gi,'<\\/script')+'\n</script>').join('');
const logo='data:image/svg+xml;base64,'+Buffer.from(read('src/web/logo.svg')).toString('base64');
const css=read('src/web/style.css').replaceAll('/logo.svg',logo);
const solver=bundle([...core,'src/scheduler/matching.js','src/scheduler/solver.js']);
const workspace=bundle([...shared,'src/web/offline.js',...ui]);
fs.writeFileSync(path.join(root,'排课工作台.html'),`<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>致知排课 · 离线工作台</title><link rel="icon" href="${logo}"><style>${css}</style><body><div id="topbar"></div><main id="main"></main><dialog id="modal"></dialog><div id="notice"></div><script>${solver}
const initial=${JSON.stringify(data)};
</script>${libs}<script>
${workspace}
render();
</script></body></html>`);
