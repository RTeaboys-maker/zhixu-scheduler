const fs=require('node:fs'),e=require('./engine'),data=require('./demo')();
for(const p of data.tables){
 const result=e.solve([p],data.rooms,true,3000);
 if(!result.best)throw Error(result.errors);
 p.plan=result.best[0].plan;
}
const read=file=>fs.readFileSync(file,'utf8');
const libs=['@e965/xlsx/dist/xlsx.full.min.js','fflate/umd/index.js'].map(file=>'<script>'+read('node_modules/'+file).replace(/<\/script/gi,'<\\/script')+'\n</script>').join('');
fs.writeFileSync('排课工作台.html',`<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>知序 · 排课工作台</title><style>${read('style.css')}</style><body><aside id="side"></aside><main id="main"></main><dialog id="modal"></dialog><div id="notice"></div><script>${read('engine.js')}
${read('matching.js')}
${read('solver.js')}
const initial=${JSON.stringify(data)};
</script>${libs}<script>
${read('xlsx-output.js')}
${read('books.js')}
${read('validation.js')}
${read('offline.js')}
${read('app.js')}
${read('workspace.js')}
${read('actions.js')}
render();
</script></body></html>`);
