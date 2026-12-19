@echo off
rem Trigger an Android build entirely on GitHub for the repo this file lives in (its 'origin' remote):
rem merge master -> dev/<platform>, then move the release branch to it.
rem Never touches the local checkout, so uncommitted work stays as-is.
rem Usage: trigger-build.bat [android] [source branch, default master]. This game has no iOS build.
rem One input: confirm Y/N.

rem Run the real work in a child cmd so the window always pauses, even if the script dies on an error.
setlocal
if defined TRIGGER_BUILD_CHILD goto main
set TRIGGER_BUILD_CHILD=1
cmd /c ""%~f0" %*"
pause
exit /b

:main
cd /d "%~dp0"
set SRC=master
if not "%~2"=="" set SRC=%~2

where git >nul 2>nul
if errorlevel 1 (
  echo Git is not installed or not on PATH. Install Git for Windows: winget install --id Git.Git
  exit /b 1
)
where gh >nul 2>nul
if errorlevel 1 (
  echo GitHub CLI is not installed. Install it with: winget install --id GitHub.cli
  echo Then open a new window, run: gh auth login, and run this again.
  exit /b 1
)
gh auth status >nul 2>nul
if errorlevel 1 (
  echo GitHub CLI is not logged in. Run: gh auth login, then run this again.
  exit /b 1
)

rem owner/repo from the origin URL, e.g. git@github.com:iecgames/water-nut-sort.git
set URL=
for /f "delims=" %%u in ('git remote get-url origin 2^>nul') do set URL=%%u
if "%URL%"=="" (
  echo This folder is not in a git repo with an 'origin' remote.
  exit /b 1
)
set REPO=%URL:git@github.com:=%
set REPO=%REPO:ssh://git@github.com/=%
set REPO=%REPO:https://github.com/=%
if /i "%REPO:~-4%"==".git" set REPO=%REPO:~0,-4%

echo Repo: %REPO%
echo This runs on GitHub, NOT on your local branches. Your local checkout and uncommitted changes are not touched.
echo.
set DEV=dev/android
set REL=release/aab

choice /m "Merge origin/%SRC% into origin/%DEV% and build origin/%REL%"
if errorlevel 2 exit /b

:run
rem Abort if the release branch has commits of its own: then a real rebase is needed, not a ref move.
set AHEAD=
for /f %%a in ('gh api "repos/%REPO%/compare/%DEV%...%REL%" --jq .ahead_by') do set AHEAD=%%a
rem Delayed expansion: on a gh error AHEAD holds GitHub's JSON error, whose quotes would break a plain if.
setlocal enabledelayedexpansion
if not "!AHEAD!"=="0" (
  echo Stopped, nothing was changed. Either see the gh error above,
  echo or %REL% has commits of its own on top of %DEV% and needs a rebase by hand. GitHub returned: !AHEAD!
  exit /b 1
)
endlocal

rem Fails with 409 on conflict, leaving both branches untouched.
gh api "repos/%REPO%/merges" -f base=%DEV% -f head=%SRC% -f "commit_message=Merge branch '%SRC%' into %DEV%" --silent || exit /b 1

set SHA=
for /f %%s in ('gh api "repos/%REPO%/git/ref/heads/%DEV%" --jq .object.sha') do set SHA=%%s
if "%SHA%"=="" exit /b 1
gh api -X PATCH "repos/%REPO%/git/refs/heads/%REL%" -f sha=%SHA% -F force=false --silent || exit /b 1
echo %REL% -^> %SHA:~0,9%, build triggered.
