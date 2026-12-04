@echo off
setlocal EnableExtensions
chcp 65001 >nul
title GMS Portal
cd /d "%~dp0"

rem --- Node.js zoeken (minimaal 22.13, nodig voor de ingebouwde database) ---
set "NODE=node"
set "NPM=npm"
node -e "require('node:sqlite')" >nul 2>nul
if not errorlevel 1 goto installeren
set "NODE=%~dp0.node\node.exe"
set "NPM=%~dp0.node\npm.cmd"
set "PATH=%~dp0.node;%PATH%"
if exist "%NODE%" goto installeren

echo.
echo Node.js versie 22.13 of nieuwer is niet gevonden op deze computer.
echo Ik kan een portable versie van nodejs.org downloaden, ca. 30 MB, naar de map .node
echo Er wordt niets op je systeem geinstalleerd.
echo.
choice /c JN /m "Portable Node.js downloaden"
if errorlevel 2 goto geennode
echo Node.js downloaden...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; [Net.ServicePointManager]::SecurityProtocol='Tls12'; $ProgressPreference='SilentlyContinue'; $lijst=@(Invoke-RestMethod 'https://nodejs.org/dist/index.json') | ForEach-Object { $_ }; $v=($lijst | Where-Object { $_.lts -ne $false } | Select-Object -First 1).version; $f='node-'+$v+'-win-x64'; Write-Host ('Versie '+$v); if (Test-Path node.zip) { Remove-Item node.zip }; Invoke-WebRequest ('https://nodejs.org/dist/'+$v+'/'+$f+'.zip') -OutFile node.zip; Expand-Archive -Force node.zip .; if (Test-Path .node) { Remove-Item -Recurse -Force .node }; Rename-Item $f .node; Remove-Item node.zip"
if not exist "%NODE%" goto mislukt

:installeren
cd /d "%~dp0web"
if exist "node_modules\express" goto starten
echo Onderdelen installeren, dit gebeurt maar een keer...
call "%NPM%" install --omit=dev --no-audit --no-fund
if errorlevel 1 goto mislukt

:starten
echo Website starten op http://localhost:3000
echo Laat dit venster open. Sluiten = website stoppen.
echo.
start "" /min powershell -NoProfile -Command "Start-Sleep 3; Start-Process 'http://localhost:3000'"
"%NODE%" --disable-warning=ExperimentalWarning server.js
echo.
echo De website is gestopt.
pause
exit /b 0

:geennode
echo Gestopt. Installeer Node.js LTS via https://nodejs.org en start dit bestand opnieuw.
pause
exit /b 1

:mislukt
echo Er ging iets mis. Controleer je internetverbinding of installeer Node.js LTS via https://nodejs.org
pause
exit /b 1
