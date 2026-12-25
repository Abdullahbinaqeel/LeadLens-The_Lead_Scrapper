@echo off
rem Double-click to install everything LeadLens needs. Safe to run again: it repairs what is missing.
rem   install.cmd /y           installs without asking first
rem   install.cmd from-start   used by start.cmd
setlocal
title LeadLens setup
cd /d "%~dp0"
set "VENV=%LOCALAPPDATA%\LeadLens\venv"
set "PYTHONDONTWRITEBYTECODE=1"

echo.
echo [1/5] Python, Node.js and Google Chrome
call :check
if not defined MISSING goto programsready
echo.
echo   Missing:%MISSING%
where winget >nul 2>nul || goto nowinget
echo   They will be downloaded from their official publishers using winget, which is part of Windows.
echo   Installing them accepts their licence terms. Windows may ask for permission.
if /i "%~1"=="/y" goto programs
choice /c YN /n /m "  Install them now? [Y/N] "
if errorlevel 2 goto declined
if not errorlevel 1 goto declined
:programs
if defined NOPYTHON call :get Python.Python.3.11
if defined NONODE call :get OpenJS.NodeJS.LTS
if defined NOCHROME call :get Google.Chrome
rem Pick up the new programs without having to open a new window.
for /f "usebackq delims=" %%P in (`powershell -NoProfile -Command "[Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')"`) do set "PATH=%%P;%PATH%"
call :check
if defined MISSING goto stillmissing
:programsready
echo   Ready.

echo.
echo [2/5] Python packages. The first time can take a few minutes.
"%VENV%\Scripts\python.exe" -c "" >nul 2>nul && goto venvready
python -m venv --clear "%VENV%" || goto failed
:venvready
"%VENV%\Scripts\python.exe" -m pip install -q --disable-pip-version-check -r backend\requirements.txt || goto failed
copy /y backend\requirements.txt "%VENV%\installed.txt" >nul
echo   Ready.

echo.
echo [3/5] Google Maps reader
call npm install --no-fund --no-audit --no-update-notifier --loglevel=error || goto failed

echo.
echo [4/5] Web pages
if exist web\dist\index.html goto webready
echo   Building them. This can take a few minutes.
call npm --prefix web ci --no-fund --no-audit --no-update-notifier --loglevel=error || goto failed
call npm --prefix web run build || goto failed
:webready
echo   Ready.

echo.
echo [5/5] Settings and final check
if exist backend\.env goto envready
copy backend\.env.example backend\.env >nul || goto failed
echo   Created backend\.env. AI suggestions stay off until you add a Groq key there.
:envready
"%VENV%\Scripts\python.exe" -c "import sys; sys.path.insert(0, 'backend'); import uvicorn, playwright, app.main" || goto failed
node -e "require('playwright')" || goto failed
echo   Everything works.

echo.
if /i "%~1"=="from-start" goto done
echo LeadLens is installed. Double-click start.cmd to run it.
if /i not "%~1"=="/y" pause
:done
rem Hand the refreshed PATH back to start.cmd.
endlocal & set "PATH=%PATH%"
exit /b 0

:check
set "MISSING=" & set "NOPYTHON=" & set "NONODE=" & set "NOCHROME="
python -c "import sys; sys.exit(sys.version_info < (3, 11))" >nul 2>nul || (set "NOPYTHON=1" & set "MISSING=%MISSING% Python")
node -e "const [a, b] = process.versions.node.split('.').map(Number); process.exit(a > 22 || (a === 22 && b >= 12) || (a === 20 && b >= 19) ? 0 : 1)" >nul 2>nul || set "NONODE=1"
if defined NONODE set "MISSING=%MISSING% Node.js"
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" exit /b 0
if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" exit /b 0
if exist "%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe" exit /b 0
set "NOCHROME=1"
set "MISSING=%MISSING% Chrome"
exit /b 0

:get
echo.
echo   Installing %1
call winget install --id %1 --exact --source winget --silent --accept-package-agreements --accept-source-agreements
exit /b 0

:nowinget
echo   winget is not available on this PC, so please install them yourself, then run this again:
goto links
:declined
echo   Nothing was installed. You can install them yourself, then run this again:
goto links
:stillmissing
echo.
echo   Still missing:%MISSING%
echo   Restart the PC and run this again. If that does not help, install them yourself:
:links
if defined NOPYTHON echo     Python 3.11 or later   https://www.python.org   tick "Add python.exe to PATH"
if defined NONODE echo     Node.js LTS            https://nodejs.org
if defined NOCHROME echo     Google Chrome          https://www.google.com/chrome
goto stop
:failed
echo.
echo Setup stopped because of the problem shown above. Check the internet connection and run this again.
:stop
if /i not "%~1"=="/y" pause
exit /b 1
