# Restaura el pagefile a los valores guardados por set_pagefile_8gb.ps1.
# REQUIERE EJECUTARSE COMO ADMINISTRADOR. NO reinicia ni apaga el equipo.

#Requires -RunAsAdministrator
$ErrorActionPreference = 'Stop'

$root       = Split-Path -Parent $PSScriptRoot
$backupPath = Join-Path $root 'original_configuration\pagefile_8gb_backup.json'
$logPath    = Join-Path $root 'original_configuration\pagefile_8gb_change_log.txt'
if (-not (Test-Path $backupPath)) { throw "No existe el respaldo: $backupPath" }

function Write-Log {
    param([string]$Message)
    $line = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')  RESTAURACION: $Message"
    Write-Host $line
    Add-Content -Path $logPath -Value $line -Encoding UTF8
}

$backup = Get-Content $backupPath -Raw -Encoding UTF8 | ConvertFrom-Json
Write-Log '=== INICIO: restaurar pagefile anterior ==='

foreach ($s in $backup.PageFileSettings) {
    $target = Get-CimInstance Win32_PageFileSetting | Where-Object { $_.Name -eq $s.Name }
    if ($null -ne $target) {
        $target.InitialSize = [uint32]$s.InitialSize
        $target.MaximumSize = [uint32]$s.MaximumSize
        Set-CimInstance -InputObject $target
        Write-Log "Restaurado: $($s.Name) Initial=$($s.InitialSize) Max=$($s.MaximumSize)"
    } else {
        New-CimInstance -ClassName Win32_PageFileSetting -Property @{
            Name        = [string]$s.Name
            InitialSize = [uint32]$s.InitialSize
            MaximumSize = [uint32]$s.MaximumSize
        } | Out-Null
        Write-Log "Recreado: $($s.Name) Initial=$($s.InitialSize) Max=$($s.MaximumSize)"
    }
}

$cs = Get-CimInstance Win32_ComputerSystem
$cs.AutomaticManagedPagefile = [bool]$backup.AutomaticManagedPagefile
Set-CimInstance -InputObject $cs
Write-Log "AutomaticManagedPagefile restaurado a: $($backup.AutomaticManagedPagefile)"

Write-Log '--- Estado tras la restauracion ---'
Get-CimInstance Win32_PageFileSetting | ForEach-Object {
    Write-Log "  $($_.Name) Initial=$($_.InitialSize) Max=$($_.MaximumSize)"
}
Write-Log 'Puede requerir reinicio. === FIN ==='
