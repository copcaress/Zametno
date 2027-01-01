@echo off
setlocal DisableDelayedExpansion
if not "%ZAMETNO_ACTION%"=="start" if not "%ZAMETNO_ACTION%"=="stop" exit /b 1
set "ZAMETNO_ROOT=%~dp0.."
if defined ZAMETNO_NODE goto launch
if exist "%ZAMETNO_ROOT%\..\manifest.json" if exist "%ZAMETNO_ROOT%\..\node.exe" (
  set "ZAMETNO_NODE=%ZAMETNO_ROOT%\..\node.exe"
  goto launch
)
if exist "%ZAMETNO_ROOT%\manifest.json" if exist "%ZAMETNO_ROOT%\node.exe" (
  set "ZAMETNO_NODE=%ZAMETNO_ROOT%\node.exe"
  goto launch
)
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Node.js 22+ is required for a source checkout. Use the complete release bundle.
  exit /b 1
)
set "ZAMETNO_NODE=node.exe"
:launch
"%ZAMETNO_NODE%" "%ZAMETNO_ROOT%\scripts\session.mjs" "%ZAMETNO_ACTION%" %*
exit /b %ERRORLEVEL%
