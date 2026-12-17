'use strict';
const {parentPort,workerData}=require('node:worker_threads');
const {tables,rooms,use,seconds}=workerData;
const result=require('./engine').solve(tables,rooms,use,seconds*1000);
parentPort.postMessage(result);
