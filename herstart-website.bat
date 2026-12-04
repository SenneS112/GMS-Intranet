@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
echo Website stoppen: het Node-proces op poort 3000...
powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue } | Where-Object { $_.ProcessName -eq 'node' } | Stop-Process -Force"
timeout /t 2 /nobreak >nul
call "start-website.bat"
