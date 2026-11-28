@echo off
setlocal
if "%HARNESS_ALLOW_DESTRUCTIVE_GIT%"=="1" goto run_real

set "ARGS= %* "
echo %ARGS% | findstr /I /C:" reset " | findstr /I /C:" --hard" >nul && goto blocked
echo %ARGS% | findstr /I /C:" checkout -- ." >nul && goto blocked
echo %ARGS% | findstr /I /C:" checkout ." >nul && goto blocked
echo %ARGS% | findstr /I /C:" clean " | findstr /I /C:" -f" >nul && goto blocked
goto run_real

:blocked
echo ❌ [Harness Git Guard] Blocked destructive command: git %*
echo    Uncommitted work is protected. Use 'git restore --staged ^<file^>' instead.
exit /b 1

:run_real
for /f "delims=" %%i in ('where git.exe') do (
  "%%i" %*
  exit /b %errorlevel%
)
