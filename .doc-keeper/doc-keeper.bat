@echo off
REM Single unified doc-keeper launcher (Windows):
REM - Double-click (no arguments): opens the interactive fallback menu (menu.mjs) and pauses on exit.
REM - With arguments (for agents & terminal): runs setup.mjs (when first arg is "setup") or cli.mjs directly with no pause.
REM No jumps/labels so LF line endings work reliably on Windows.
setlocal
set "NODE=node"
node -e "process.exit(+(+process.versions.node.split('.')[0]<22))" >nul 2>nul || set "NODE="
if not defined NODE where winget >nul 2>nul || (echo Node.js 22 or newer is needed and winget is missing: install Node.js from https://nodejs.org, then run this again.& if "%~1"=="" pause& exit /b 2)
if not defined NODE echo doc-keeper: installing Node.js: winget install --id OpenJS.NodeJS.LTS -e --silent --accept-package-agreements --accept-source-agreements
if not defined NODE winget install --id OpenJS.NodeJS.LTS -e --silent --accept-package-agreements --accept-source-agreements
if not defined NODE set "NODE=%ProgramFiles%\nodejs\node.exe"
if not exist "%NODE%" if not "%NODE%"=="node" (echo Node.js could not be installed: install it from https://nodejs.org, then run this again.& if "%~1"=="" pause& exit /b 2)
if not "%NODE%"=="node" "%NODE%" -e "process.exit(+(+process.versions.node.split('.')[0]<22))" >nul 2>nul || (echo Node.js 22 or newer could not be installed: install it from https://nodejs.org, then run this again.& if "%~1"=="" pause& exit /b 2)
if "%~1"=="" (
  "%NODE%" "%~dp0menu.mjs"
  set "RC=%ERRORLEVEL%"
  pause
  exit /b %ERRORLEVEL%
)
if /i "%~1"=="setup" (
  shift
  "%NODE%" "%~dp0setup.mjs" %1 %2 %3 %4 %5 %6 %7 %8 %9
  exit /b %ERRORLEVEL%
)
"%NODE%" "%~dp0cli.mjs" %*
exit /b %ERRORLEVEL%
