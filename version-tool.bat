@echo off
setlocal
chcp 65001 > nul
title RadShift_K34 Git and Version Manager
cd /d "%~dp0"

where node > nul 2>&1
if %ERRORLEVEL% neq 0 (
    echo [ERROR] Node.js is not installed or not in PATH.
    echo Please install Node.js LTS from https://nodejs.org
    echo.
    pause
    exit /b 1
)

where git > nul 2>&1
if %ERRORLEVEL% neq 0 (
    echo [ERROR] Git is not installed or not in PATH.
    echo Please install Git from https://git-scm.com
    echo.
    pause
    exit /b 1
)

cls
call node "%~dp0scripts\version-manager.mjs" %*
if %ERRORLEVEL% neq 0 (
    echo.
    echo [ERROR] Command failed. Please check the message above.
)
echo.
pause
endlocal
