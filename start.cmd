@echo off
title Vexel (close this window to stop it)
cd /d "%~dp0"
curl -s -o nul -m 3 http://localhost:5173/
if not errorlevel 1 (
  start "" http://localhost:5173/
  exit /b
)
if not exist node_modules (
  echo Installing for the first time...
  call npm install
)
echo Starting Vexel. Your browser will open. Keep this window open while you use it.
set OPEN=--open
:run
call npm run dev -- %OPEN%
set OPEN=
echo Vexel stopped. Restarting in 3 seconds. Close this window to stop it for good.
ping -n 4 127.0.0.1 >nul
goto run
