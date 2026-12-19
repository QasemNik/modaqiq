@echo off
setlocal
chcp 65001 >nul
title Modaqiq Portable Server

set "APP_DIR=%~dp0"
set "NODE_EXE=%APP_DIR%runtime\node.exe"

if exist "%NODE_EXE%" (
  set "RUNNER=%NODE_EXE%"
) else (
  where node >nul 2>nul
  if errorlevel 1 (
    echo [ERROR] Bundled runtime\node.exe was not found and Node.js is not installed.
    echo Please extract the full Portable Bundle ZIP before running this script.
    pause
    exit /b 1
  )
  set "RUNNER=node"
)

"%RUNNER%" "%APP_DIR%launcher.mjs" %*
set "EXIT_CODE=%ERRORLEVEL%"

if not "%EXIT_CODE%"=="0" (
  echo.
  echo [Modaqiq] Server stopped with exit code %EXIT_CODE%.
  pause
)
exit /b %EXIT_CODE%
