# Restaura los archivos perf*.DAT copiados por rebuild_performance_counters.ps1.
# REQUIERE EJECUTARSE COMO ADMINISTRADOR. Puede requerir reinicio.

#Requires -RunAsAdministrator
$ErrorActionPreference = 'Stop'

$root      = Split-Path -Parent $PSScriptRoot
$backupDir = Join-Path $root 'original_configuration\counter_backup'
if (-not (Test-Path $backupDir)) { throw "No existe $backupDir" }

$latest = Get-ChildItem $backupDir -File | Sort-Object Name -Descending | Select-Object -First 1
if (-not $latest) { throw 'No hay copias de seguridad de contadores' }

Write-Host "Restaurando desde: $($latest.Name)"
$prefix = ($latest.Name -split '-')[0..1] -join '-'
$sys32 = Join-Path $env:WINDIR 'System32'
Get-ChildItem $backupDir -File | Where-Object { $_.Name -like "$prefix-*" } | ForEach-Object {
    $target = Join-Path $sys32 ($_.Name.Substring($prefix.Length + 1))
    Copy-Item -LiteralPath $_.FullName -Destination $target -Force
    Write-Host "  Restaurado: $target"
}
Write-Host 'Puede ser necesario reiniciar para que los contadores vuelvan a cargarse.'
