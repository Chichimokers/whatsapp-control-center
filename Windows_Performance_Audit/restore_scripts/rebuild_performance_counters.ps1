# Reconstruye los contadores de rendimiento de Windows (lodctr /r).
# REQUIERE EJECUTARSE COMO ADMINISTRADOR. NO reinicia el equipo.
# Hace una copia de seguridad de perfc*.DAT / perfh*.DAT antes de ejecutar lodctr /r.
# Para revertir: .\restore_performance_counters.ps1

#Requires -RunAsAdministrator
$ErrorActionPreference = 'Stop'

$root      = Split-Path -Parent $PSScriptRoot
$backupDir = Join-Path $root 'original_configuration\counter_backup'
$stamp     = Get-Date -Format 'yyyyMMdd-HHmmss'
if (-not (Test-Path $backupDir)) { New-Item -ItemType Directory -Force -Path $backupDir | Out-Null }

Write-Host '=== Respaldo de archivos de contadores ==='
$copied = @()
Get-ChildItem (Join-Path $env:WINDIR 'System32') -Filter 'perf*.DAT' -ErrorAction SilentlyContinue | ForEach-Object {
    $dest = Join-Path $backupDir "$stamp-$($_.Name)"
    Copy-Item -LiteralPath $_.FullName -Destination $dest -Force
    $copied += "$($_.Name) -> $dest"
    Write-Host "  $($_.Name) respaldado"
}
if ($copied.Count -eq 0) { Write-Warning 'No se encontraron archivos perf*.DAT para respaldar' }

Write-Host '=== Ejecutando lodctr /r ==='
Push-Location (Join-Path $env:WINDIR 'System32')
try {
    $out = & lodctr /r 2>&1
    $out | ForEach-Object { Write-Host "  $_" }
} finally {
    Pop-Location
}

Write-Host '=== Verificacion ==='
$sets = @(Get-Counter -ListSet * -ErrorAction SilentlyContinue | Select-Object -ExpandProperty CounterSetName)
foreach ($name in @('Processor','Memory','PhysicalDisk','LogicalDisk','Process','Procesador','Memoria','Disco f')) {
    if ($sets -contains $name) { Write-Host "  PRESENTE: $name" }
}
Write-Host 'Si faltan conjuntos, puede ser necesario reiniciar el equipo (NO se hace automaticamente).'
