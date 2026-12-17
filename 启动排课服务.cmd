@echo off
setlocal EnableExtensions DisableDelayedExpansion
cd /d "%~dp0" || exit /b 1
title Zhixu - Local Scheduler
set "NODE_EXE="
for %%I in (node.exe) do set "NODE_EXE=%%~$PATH:I"
if not defined NODE_EXE goto neednode
"%NODE_EXE%" -e "if (Number(process.versions.node.split('.')[0])<24) process.exit(1); require('node:sqlite')"
if errorlevel 1 goto neednode
if not exist "node_modules\@e965\xlsx\dist\xlsx.full.min.js" goto install
if not exist "node_modules\fflate\umd\index.js" goto install
goto start

:install
echo Installing dependencies from package-lock.json ...
for %%I in ("%NODE_EXE%") do set "NPM_CLI=%%~dpInode_modules\npm\bin\npm-cli.js"
if not exist "%NPM_CLI%" goto neednode
"%NODE_EXE%" "%NPM_CLI%" ci --ignore-scripts --no-audit --no-fund
if errorlevel 1 goto failed

:start
if /i "%~1"=="--check" goto check
echo Keep this window open while scheduling. Press Ctrl+C to stop.
"%NODE_EXE%" server.js --open
if errorlevel 1 goto failed
exit /b 0

:check
"%NODE_EXE%" -e "const app=require('./server').createService({file:':memory:'});app.server.listen(0,'127.0.0.1',async()=>{try{const r=await fetch('http://127.0.0.1:'+app.server.address().port+'/api/status');if(!(await r.json()).setup)throw Error('Setup check failed');console.log('Local service and SQLite OK')}finally{app.server.close()}})"
exit /b %errorlevel%

:neednode
echo Please install Node.js 24 LTS or later with npm from https://nodejs.org/ and try again.
:failed
echo The scheduler could not start. Please check the message above.
pause
exit /b 1
