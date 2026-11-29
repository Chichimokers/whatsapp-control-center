@echo off
setlocal
cd /d "%~dp0.."
echo [1/2] Instalando dependencias...
call npm install
if errorlevel 1 goto :error
echo [2/2] Aplicando migraciones de SQLite...
call npx prisma migrate deploy
if errorlevel 1 goto :error
echo Instalacion completada. Ejecuta start.bat o dev.bat.
goto :end
:error
echo ERROR: la instalacion no se completo.
exit /b 1
:end
