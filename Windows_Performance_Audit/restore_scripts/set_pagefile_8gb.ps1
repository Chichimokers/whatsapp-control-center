# Aplica: pagefile en D: con InitialSize=4096 MB y MaximumSize=8192 MB (maximo 8 GB).
# REQUIERE EJECUTARSE COMO ADMINISTRADOR. NO reinicia ni apaga el equipo.
# Respalda el estado anterior en original_configuration/pagefile_8gb_backup.json
# Para revertir: .\restore_pagefile_8gb.ps1

#Requires -RunAsAdministrator
$ErrorActionPreference = 'Stop'

$root       = Split-Path -Parent $PSScriptRoot
$backupDir  = Join-Path $root 'original_configuration'
$backupPath = Join-Path $backupDir 'pagefile_8gb_backup.json'
$logPath    = Join-Path $backupDir 'pagefile_8gb_change_log.txt'
if (-not (Test-Path $backupDir)) { New-Item -ItemType Directory -Force -Path $backupDir | Out-Null }

function Write-Log {
    param([string]$Message)
    $line = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')  $Message"
    Write-Host $line
    Add-Content -Path $logPath -Value $line -Encoding UTF8
}

Write-Log '=== INICIO: pagefile D: 4096/8192 MB ==='

# 1. Respaldo del estado actual
$originalAuto = [bool](Get-CimInstance Win32_ComputerSystem).AutomaticManagedPagefile
$originalSettings = @(Get-CimInstance Win32_PageFileSetting | ForEach-Object {
    [pscustomobject]@{
        Name        = [string]$_.Name
        InitialSize = [uint32]$_.InitialSize
        MaximumSize = [uint32]$_.MaximumSize
    }
})
[pscustomobject]@{
    Captured                 = (Get-Date -Format o)
    AutomaticManagedPagefile = $originalAuto
    PageFileSettings         = $originalSettings
} | ConvertTo-Json -Depth 5 | Set-Content -Path $backupPath -Encoding UTF8
Write-Log "Respaldo guardado: $backupPath"
foreach ($s in $originalSettings) { Write-Log "  Original: $($s.Name) Initial=$($s.InitialSize) Max=$($s.MaximumSize)" }

# 2. Aplicar los nuevos valores a la entrada existente de D:
$target = Get-CimInstance Win32_PageFileSetting | Where-Object { $_.Name -eq 'D:\pagefile.sys' }
if ($null -eq $target) {
    $target = New-CimInstance -ClassName Win32_PageFileSetting -Property @{
        Name        = 'D:\pagefile.sys'
        InitialSize = [uint32]4096
        MaximumSize = [uint32]8192
    }
    Write-Log 'Creada entrada D:\pagefile.sys'
} else {
    $target.InitialSize = [uint32]4096
    $target.MaximumSize = [uint32]8192
    Set-CimInstance -InputObject $target
    Write-Log 'Actualizada entrada D:\pagefile.sys'
}

# 3. Verificacion de la configuracion
Write-Log '--- Estado tras el cambio ---'
Get-CimInstance Win32_PageFileSetting | ForEach-Object {
    Write-Log "  $($_.Name) Initial=$($_.InitialSize) Max=$($_.MaximumSize)"
}
Write-Log 'CAMBIO CONFIGURADO. NO se ha reiniciado; sera efectivo tras el reinicio que autorices.'
Write-Log '=== FIN ==='
