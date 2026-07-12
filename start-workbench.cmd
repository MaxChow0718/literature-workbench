@echo off
chcp 65001 >nul
setlocal

set "ROOT=%~dp0"
echo Starting Literature Workbench...
echo.

powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%ROOT%scripts\start-workbench.ps1"

echo.
echo If the browser did not open, visit:
echo http://localhost:3000
echo.
echo Press any key to close this launcher window. The separate log window keeps the app running.
pause >nul
