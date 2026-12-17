'use strict';
const {parentPort,workerData}=require('node:worker_threads');
const {tables,rooms,use,seconds}=workerData;
const result=require('./engine').solve(tables,rooms,use,seconds==='unlimited'?Infinity:seconds*1000,undefined,workerData.scope);
parentPort.postMessage(result);
