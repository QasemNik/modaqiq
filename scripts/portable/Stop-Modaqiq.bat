@echo off
setlocal
chcp 65001 >nul
set "PID_FILE=%~dp0.modaqiq.pid"

if not exist "%PID_FILE%" (
  echo [Modaqiq] No running portable server PID file found.
  exit /b 0
)

set /p SERVER_PID=<"%PID_FILE%"
for /f "delims=0123456789" %%A in ("%SERVER_PID%") do (
  echo [Modaqiq] Invalid PID file content. Removing stale PID file.
  del /q "%PID_FILE%" >nul 2>nul
  exit /b 1
)

echo [Modaqiq] Stopping server process tree (PID %SERVER_PID%)...
taskkill /PID %SERVER_PID% /T /F >nul 2>nul
del /q "%PID_FILE%" >nul 2>nul
echo [Modaqiq] Stopped.
exit /b 0
