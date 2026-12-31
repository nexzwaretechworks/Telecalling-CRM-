@echo off
setlocal EnableExtensions
title Telecalling CRM
cd /d "%~dp0"
echo.
echo  Telecalling CRM
echo  --------------------
echo.

where node >nul 2>nul
if errorlevel 1 goto :no_node
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=12)?0:1)"
if errorlevel 1 goto :old_node

if not exist ".env" (
  echo [1/5] Creating .env with a new secret key
  node -e "const fs=require('fs'),c=require('crypto');fs.writeFileSync('.env',fs.readFileSync('.env.example','utf8').replace(/^SESSION_SECRET=.*$/m,'SESSION_SECRET='+c.randomBytes(48).toString('base64url')))"
  if errorlevel 1 goto :failed
) else (
  echo [1/5] Using the existing .env
)

echo [2/5] Checking packages
if not exist "node_modules\.package-lock.json" (
  call npm install
  if errorlevel 1 goto :failed
)

echo [3/5] Starting PostgreSQL and Redis
docker info >nul 2>nul
if errorlevel 1 (
  node -e "process.loadEnvFile('.env');const n=require('net'),t=(u,d)=>new Promise(r=>{const x=new URL(u),s=n.connect(+x.port||d,x.hostname,()=>{s.destroy();r(1)});s.on('error',()=>r(0))});Promise.all([t(process.env.DATABASE_URL,5432),t(process.env.REDIS_URL||'redis://localhost:6379',6379)]).then(a=>process.exit(a.every(Boolean)?0:1))"
  if errorlevel 1 goto :no_docker
  echo       Docker is not running. Using the database and Redis from .env.
) else (
  docker compose up -d --wait
  if errorlevel 1 goto :failed
)

echo [4/5] Preparing the database
call npm run db:migrate
if errorlevel 1 goto :failed
call npm run db:seed
if errorlevel 1 goto :failed

echo [5/5] Starting the CRM. Keep this window open. Press Ctrl+C to stop.
echo.
echo       Address:  http://localhost:3000
echo.
start "" /b cmd /c "timeout /t 20 /nobreak >nul & start http://localhost:3000"
call npm run dev
goto :end

:no_node
echo  Node.js is not installed. Install the LTS version from https://nodejs.org and run this file again.
goto :stop
:old_node
echo  This Node.js is too old. Version 22.12 or newer is needed. Get it from https://nodejs.org
goto :stop
:no_docker
echo  Docker Desktop is not running, and no database answers at the address in .env.
echo  Start Docker Desktop, wait until it says it is running, and run this file again.
goto :stop
:failed
echo.
echo  A step failed. The message above says why. docs\WINDOWS_INSTALL.md lists common fixes.
:stop
echo.
pause
exit /b 1
:end
endlocal
