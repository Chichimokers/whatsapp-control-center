# Restaura EXCLUSIVAMENTE la configuracion del archivo de paginacion
# a los valores guardados por apply_pagefile_to_nvme.ps1.
# REQUIERE EJECUTARSE COMO ADMINISTRADOR. NO reinicia el equipo.

#Requires -RunAsAdministrator
$ErrorActionPreference = 'Stop'

$root       = Split-Path -Parent $PSScriptRoot
$backupPath = Join-Path $root 'original_configuration\pagefile_backup.json'
$logPath    = Join-Path $root 'original_configuration\pagefile_change_log.txt'

if (-not (Test-Path $backupPath)) {
    throw "No existe el respaldo: $backupPath. No se puede restaurar sin el estado original."
}

$backup = Get-Content $backupPath -Raw -Encoding UTF8 | ConvertFrom-Json

function Write-Log {
    param([string]$Message)
    $line = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')  RESTAURACION: $Message"
    Write-Host $line
    Add-Content -Path $logPath -Value $line -Encoding UTF8
}

Write-Log '=== INICIO: restaurar configuracion original de pagefile ==='

# 1. Eliminar los ajustes actuales (los creados por el script de aplicacion)
foreach ($s in @(Get-CimInstance Win32_PageFileSetting)) {
    Remove-CimInstance -InputObject $s
    Write-Log "Eliminado ajuste actual: $($s.Name)"
}

# 2. Restaurar gestion automatica original
$cs = Get-CimInstance Win32_ComputerSystem
$cs.AutomaticManagedPagefile = [bool]$backup.AutomaticManagedPagefile
Set-CimInstance -InputObject $cs
Write-Log "AutomaticManagedPagefile restaurado a: $($backup.AutomaticManagedPagefile)"

# 3. Recrear los ajustes originales
foreach ($s in $backup.PageFileSettings) {
    New-CimInstance -ClassName Win32_PageFileSetting -Property @{
        Name        = [string]$s.Name
        InitialSize = [uint32]$s.InitialSize
        MaximumSize = [uint32]$s.MaximumSize
    } | Out-Null
    Write-Log "Recreado ajuste original: $($s.Name) Initial=$($s.InitialSize) Max=$($s.MaximumSize)"
}

# 4. Verificacion
$csAfter = Get-CimInstance Win32_ComputerSystem
Write-Log "Estado final AutomaticManagedPagefile: $($csAfter.AutomaticManagedPagefile)"
foreach ($s in @(Get-CimInstance Win32_PageFileSetting)) {
    Write-Log "  Ajuste final: $($s.Name) Initial=$($s.InitialSize) Max=$($s.MaximumSize)"
}
Write-Log 'RESTAURACION CONFIGURADA. Puede requerir reinicio para ser efectiva.'
Write-Log '=== FIN ==='
