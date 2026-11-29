# Aplica el cambio autorizado: mover el archivo de paginacion de D: (HDD) a C: (NVMe).
# REQUIERE EJECUTARSE COMO ADMINISTRADOR. NO reinicia el equipo.
# Guarda el estado original en original_configuration/pagefile_backup.json
# y un registro en original_configuration/pagefile_change_log.txt
# Para revertir: .\restore_pagefile.ps1

#Requires -RunAsAdministrator
$ErrorActionPreference = 'Stop'

$root    = Split-Path -Parent $PSScriptRoot
$backupDir = Join-Path $root 'original_configuration'
$backupPath = Join-Path $backupDir 'pagefile_backup.json'
$logPath = Join-Path $backupDir 'pagefile_change_log.txt'
if (-not (Test-Path $backupDir)) { New-Item -ItemType Directory -Force -Path $backupDir | Out-Null }

function Write-Log {
    param([string]$Message)
    $line = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')  $Message"
    Write-Host $line
    Add-Content -Path $logPath -Value $line -Encoding UTF8
}

Write-Log '=== INICIO: mover pagefile a C: (NVMe) ==='

# --- 1. Respaldo del estado original -------------------------------------------------
$cs = Get-CimInstance Win32_ComputerSystem
$originalAuto = [bool]$cs.AutomaticManagedPagefile
$originalSettings = @(Get-CimInstance Win32_PageFileSetting | ForEach-Object {
    [pscustomobject]@{
        Name        = [string]$_.Name
        InitialSize = [int]$_.InitialSize
        MaximumSize = [int]$_.MaximumSize
    }
})

$backup = [pscustomobject]@{
    Captured                   = (Get-Date -Format o)
    AutomaticManagedPagefile   = $originalAuto
    PageFileSettings           = $originalSettings
}
$backup | ConvertTo-Json -Depth 5 | Set-Content -Path $backupPath -Encoding UTF8
Write-Log "Respaldo guardado en: $backupPath"
Write-Log "  AutomaticManagedPagefile original: $originalAuto"
foreach ($s in $originalSettings) { Write-Log "  Pagefile original: $($s.Name) Initial=$($s.InitialSize) Max=$($s.MaximumSize)" }

# --- 2. Desactivar gestion automatica para poder elegir la unidad ---------------------
$cs.AutomaticManagedPagefile = $false
Set-CimInstance -InputObject $cs
Write-Log 'AutomaticManagedPagefile = False'

# --- 3. Quitar los ajustes de paginacion existentes ----------------------------------
foreach ($s in $originalSettings) {
    $current = Get-CimInstance Win32_PageFileSetting | Where-Object { $_.Name -eq $s.Name }
    if ($current) {
        Remove-CimInstance -InputObject $current
        Write-Log "Eliminado ajuste: $($s.Name)"
    }
}

# --- 4. Crear pagefile gestionado por el sistema en C: (NVMe) -------------------------
# InitialSize=0 y MaximumSize=0 => Windows gestiona el tamano automaticamente en C:
New-CimInstance -ClassName Win32_PageFileSetting -Property @{
    Name        = 'C:\pagefile.sys'
    InitialSize = [uint32]0
    MaximumSize = [uint32]0
} | Out-Null
Write-Log 'Creado ajuste: C:\pagefile.sys (tamano gestionado por el sistema)'

# --- 5. Verificacion de la configuracion (no del efecto, que requiere reinicio) -------
$csAfter = Get-CimInstance Win32_ComputerSystem
Write-Log "Estado final AutomaticManagedPagefile: $($csAfter.AutomaticManagedPagefile)"
$final = @(Get-CimInstance Win32_PageFileSetting)
if ($final.Count -eq 0) { Write-Log 'AVISO: no hay ajustes de pagefile visibles' }
foreach ($s in $final) { Write-Log "  Ajuste final: $($s.Name) Initial=$($s.InitialSize) Max=$($s.MaximumSize)" }

Write-Log 'CAMBIO CONFIGURADO. NO se ha reiniciado el equipo.'
Write-Log 'El cambio sera efectivo tras el reinicio que autorices.'
Write-Log '=== FIN ==='
