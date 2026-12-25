@echo off
rem Double-click to run LeadLens. If something is missing, install.cmd runs first.
setlocal
title LeadLens
cd /d "%~dp0"
set "URL=http://127.0.0.1:8420"
rem Python packages live on this PC's own disk: faster than a USB drive, and correct for each PC.
set "VENV=%LOCALAPPDATA%\LeadLens\venv"
set "PYTHONDONTWRITEBYTECODE=1"

rem Already running? Then just open it.
curl -s -m 3 %URL%/api/v1/health 2>nul | findstr /c:"pagespeed" >nul && goto running
netstat -ano -p tcp | findstr /c:"127.0.0.1:8420 " /c:"0.0.0.0:8420 " | findstr /c:"LISTENING" >nul && goto busy

rem Anything missing? install.cmd adds it.
if not exist node_modules\playwright goto install
if not exist web\dist\index.html goto install
where node >nul 2>nul || goto install
"%VENV%\Scripts\python.exe" -c "" >nul 2>nul || goto install
fc /b backend\requirements.txt "%VENV%\installed.txt" >nul 2>nul && goto ready
:install
echo Some parts are missing or out of date. Setting them up first.
call "%~dp0install.cmd" from-start || exit /b 1
title LeadLens
:ready

echo.
echo LeadLens is starting at %URL%
echo The browser opens when it is ready.
echo Keep this window open. Close it to stop LeadLens.
echo.
if not defined LEADLENS_NO_BROWSER start "" /b powershell -NoProfile -Command "foreach ($i in 1..90) { try { $null = Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 %URL%/api/v1/health; Start-Process %URL%; break } catch { Start-Sleep 1 } }"
"%VENV%\Scripts\python.exe" -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8420 --no-access-log || goto failed
exit /b 0

:running
echo LeadLens is already running. Opening %URL%
if not defined LEADLENS_NO_BROWSER start "" %URL%
exit /b 0

:busy
echo Another program is using port 8420, so LeadLens cannot start. Close that program and try again.
pause
exit /b 1

:failed
echo.
echo LeadLens stopped because of the problem shown above.
pause
exit /b 1
