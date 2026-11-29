@echo off
setlocal
cd /d "%~dp0.."
echo Compilando...
call npm run build
if errorlevel 1 exit /b 1
echo Iniciando servicio en http://127.0.0.1:3000
start "" http://127.0.0.1:3000
node dist/server/src/index.js
