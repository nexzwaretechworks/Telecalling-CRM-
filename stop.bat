@echo off
setlocal EnableExtensions
title Telecalling CRM - Stop
cd /d "%~dp0"
echo.
echo  Stopping Telecalling CRM
echo  -------------------------
echo.

rem Stops only the Node.js programs started from this folder (web, API and worker). Other Node.js programs keep running.
echo [1/2] Stopping the web app, API and worker
powershell -NoProfile -ExecutionPolicy Bypass -Command "$d=(Resolve-Path '.').Path; $p=Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($d) }; if(-not $p){ Write-Host '      Nothing was running.' } else { $p | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; Write-Host ('      Stopped ' + @($p).Count + ' program(s).') }"

echo [2/2] Stopping PostgreSQL and Redis
docker info >nul 2>nul
if errorlevel 1 (
  echo       Docker is not running, so there is nothing to stop.
) else (
  docker compose stop
)

echo.
echo  Stopped. Your data is kept. Double-click start.bat to open the CRM again.
echo.
pause
