@echo off
setlocal EnableExtensions
title Telecalling CRM - Setup
cd /d "%~dp0"
echo.
echo  Telecalling CRM - first-time setup
echo  -----------------------------------
echo  Run this once. Afterwards use start.bat to open the CRM and stop.bat to close it.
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
  echo [1/5] Keeping the existing .env
)

echo [2/5] Installing packages. The first time takes a few minutes.
call npm install
if errorlevel 1 goto :failed

rem Browser notifications need a VAPID key pair. The private key stays in .env and never reaches the browser.
node -e "process.loadEnvFile('.env');process.exit(process.env.VAPID_PUBLIC_KEY?0:1)"
if errorlevel 1 (
  echo       Creating keys for browser notifications
  node -e "const fs=require('fs'),k=require('web-push').generateVAPIDKeys();let s=fs.readFileSync('.env','utf8');const set=(n,v)=>{s=new RegExp('^'+n+'=.*$','m').test(s)?s.replace(new RegExp('^'+n+'=.*$','m'),n+'='+v):s+'\n'+n+'='+v};set('VAPID_PUBLIC_KEY',k.publicKey);set('VAPID_PRIVATE_KEY',k.privateKey);if(!/^VAPID_SUBJECT=.+$/m.test(s))set('VAPID_SUBJECT','mailto:hello@nexzware.com');fs.writeFileSync('.env',s)"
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

echo [4/5] Creating the database tables
call npm run db:migrate
if errorlevel 1 goto :failed

echo [5/5] First account
echo.
echo   1. Create my administrator account (for real use)
echo   2. Load invented demo data to try the CRM
echo   3. Skip, the database already has my data
echo.
choice /c 123 /n /m "  Choose 1, 2 or 3: "
if errorlevel 3 goto :done
if errorlevel 2 goto :demo

set /p "ADMIN_NAME=  Your name: "
set /p "ADMIN_EMAIL=  Your email: "
echo   Password: at least 10 characters, with letters and at least one number. It is shown while you type, so check nobody is watching.
set /p "ADMIN_PASSWORD=  Password: "
call npm run create-admin
set "ADMIN_PASSWORD="
if errorlevel 1 goto :failed
goto :done

:demo
call npm run db:seed
if errorlevel 1 goto :failed

:done
echo.
echo  Setup finished. Double-click start.bat to open the CRM at http://localhost:3000
echo.
pause
exit /b 0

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
