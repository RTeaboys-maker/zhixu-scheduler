'use strict';
const {parentPort,workerData}=require('node:worker_threads');
const {tables,rooms,use,seconds}=workerData;
const progress=workerData.live?progress=>parentPort.postMessage({progress}):undefined;
const result=require('../scheduler/engine').solve(tables,rooms,use,seconds==='unlimited'?Infinity:seconds*1000,progress,workerData.scope);
parentPort.postMessage(result);
