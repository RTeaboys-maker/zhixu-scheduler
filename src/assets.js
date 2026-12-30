'use strict';
// Both editions load the shared modules in this order. Solver code is
// only bundled for the offline edition and runs in a worker in both.
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const core=['src/scheduler/period-limits.js','src/scheduler/engine.js'];
const shared=['src/scheduler/validation.js','src/io/xlsx-output.js','src/io/books.js','src/scheduler/rule-import.js'];
const ui=['src/web/app.js','src/web/workspace.js','src/web/actions.js'];
const libraries=['node_modules/@e965/xlsx/dist/xlsx.full.min.js','node_modules/fflate/umd/index.js'];
const bundle=files=>files.map(read).join('\n;\n');
module.exports={root,read,core,shared,ui,libraries,bundle};
