# Restaura EXCLUSIVAMENTE los elementos deshabilitados por disable_selected_items.ps1,
# usando el respaldo original_configuration/services_startup_backup.json.
# REQUIERE EJECUTARSE COMO ADMINISTRADOR. NO reinicia ni apaga el equipo.

#Requires -RunAsAdministrator
$ErrorActionPreference = 'Continue'

$root       = Split-Path -Parent $PSScriptRoot
$backupPath = Join-Path $root 'original_configuration\services_startup_backup.json'
$logPath    = Join-Path $root 'original_configuration\disabled_items_change_log.txt'
if (-not (Test-Path $backupPath)) { throw "No existe el respaldo: $backupPath" }

function Write-Log {
    param([string]$Message)
    $line = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')  RESTAURACION: $Message"
    Write-Host $line
    Add-Content -Path $logPath -Value $line -Encoding UTF8
}

$backup = Get-Content $backupPath -Raw -Encoding UTF8 | ConvertFrom-Json
Write-Log '=== INICIO: restaurar elementos autorizados ==='

# 1. Servicios: restaurar StartType y, si estaban en ejecucion, arrancarlos
foreach ($item in $backup.Services) {
    try {
        Set-Service -Name $item.Name -StartupType $item.StartType -ErrorAction Stop
        Write-Log "Restaurado StartType de $($item.Name) a $($item.StartType)"
        if ($item.Status -eq 'Running') {
            Start-Service -Name $item.Name -ErrorAction Stop
            Write-Log "Arrancado servicio: $($item.Name)"
        }
    } catch {
        Write-Log "ERROR servicio $($item.Name): $($_.Exception.Message)"
    }
}

# 2. Tareas: restaurar habilitacion y estado original
foreach ($item in $backup.Tasks) {
    try {
        Enable-ScheduledTask -TaskName $item.TaskName -TaskPath $item.TaskPath -ErrorAction Stop | Out-Null
        Write-Log "Rehabilitada tarea: $($item.TaskName)"
        if ($item.State -eq 'Running') {
            Start-ScheduledTask -TaskName $item.TaskName -TaskPath $item.TaskPath -ErrorAction Stop
            Write-Log "Arrancada tarea: $($item.TaskName)"
        }
    } catch {
        Write-Log "ERROR tarea $($item.TaskName): $($_.Exception.Message)"
    }
}

# 3. Entradas de inicio: recrear valores originales
foreach ($item in $backup.RunValues) {
    try {
        New-ItemProperty -Path $item.Path -Name $item.Name -Value $item.Value -PropertyType String -Force -ErrorAction Stop | Out-Null
        Write-Log "Restaurada entrada de inicio: $($item.Name)"
    } catch {
        Write-Log "ERROR entrada $($item.Name): $($_.Exception.Message)"
    }
}

Write-Log '=== FIN (no se ha reiniciado el equipo) ==='
