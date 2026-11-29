@echo off
setlocal
cd /d "%~dp0.."
set PIDFILE=data\server.pid
if not exist %PIDFILE% (
  echo No hay archivo de PID; el servicio no esta en ejecucion.
  goto :end
)
set /p PID=<%PIDFILE%
if "%PID%"=="" goto :end
taskkill /PID %PID% /F >nul 2>&1
if errorlevel 1 (
  echo El proceso %PID% no estaba activo.
) else (
  echo Servicio detenido.
  del %PIDFILE% >nul 2>&1
)
:end
