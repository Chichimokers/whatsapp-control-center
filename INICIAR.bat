@echo off
chcp 65001 >nul
cd /d "%~dp0"
title WhatsApp Control Center - Logs en vivo

echo Deteniendo instancia anterior si existe...
if exist data\server.pid (
  set /p OLD_PID=<data\server.pid
  if defined OLD_PID taskkill /PID %OLD_PID% /F >nul 2>&1
)

if not exist dist\server\src\index.js (
  echo Compilando proyecto...
  call npm run build
  if errorlevel 1 goto :error
)

echo.
echo ============================================================
echo  WhatsApp Control Center
echo  URL: http://127.0.0.1:3001
echo  Logs en vivo: envios a grupos, estados, mensajes entrantes,
echo  respuestas del agente, cron jobs y errores.
echo  Para detener: CTRL+C
echo ============================================================
echo.

set WACC_PORT=3001
node dist/server/src/index.js

pause
exit /b 0

:error
echo ERROR: no se pudo compilar o iniciar el servidor.
pause
exit /b 1
