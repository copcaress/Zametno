@echo off
setlocal DisableDelayedExpansion
set "ZAMETNO_ACTION=start"
call "%~dp0scripts\launcher.cmd" %*
set "ZAMETNO_EXIT=%ERRORLEVEL%"
if not "%ZAMETNO_EXIT%"=="0" if "%~1"=="" pause
exit /b %ZAMETNO_EXIT%
