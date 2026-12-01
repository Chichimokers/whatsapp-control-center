@echo off
setlocal
cd /d "%~dp0.."
if not defined WACC_PORT set WACC_PORT=3001
echo Compilando...
call npm run build
if errorlevel 1 exit /b 1
echo Iniciando servicio en http://127.0.0.1:%WACC_PORT%
start "" http://127.0.0.1:%WACC_PORT%
node dist/server/src/index.js
