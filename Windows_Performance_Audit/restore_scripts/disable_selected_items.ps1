# Deshabilita EXCLUSIVAMENTE los elementos autorizados por el usuario (2026-11-26).
# REQUIERE EJECUTARSE COMO ADMINISTRADOR. NO reinicia ni apaga el equipo.
# Guarda el estado exacto anterior en original_configuration/services_startup_backup.json
# Para revertir: .\restore_selected_items.ps1

#Requires -RunAsAdministrator
$ErrorActionPreference = 'Continue'

$root       = Split-Path -Parent $PSScriptRoot
$backupDir  = Join-Path $root 'original_configuration'
$backupPath = Join-Path $backupDir 'services_startup_backup.json'
$logPath    = Join-Path $backupDir 'disabled_items_change_log.txt'
if (-not (Test-Path $backupDir)) { New-Item -ItemType Directory -Force -Path $backupDir | Out-Null }

function Write-Log {
    param([string]$Message)
    $line = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')  $Message"
    Write-Host $line
    Add-Content -Path $logPath -Value $line -Encoding UTF8
}

$services = @(
    'DiagTrack',
    'GoogleUpdaterInternalService159.0.8140.0',
    'GoogleUpdaterService159.0.8140.0',
    'edgeupdate',
    'edgeupdatem',
    'PrivateInternetAccessService',
    'TeamViewer',
    'UltraViewService'
)
$tasks = @(
    'WpsExternal_erne_interval',
    'WpsUpdateLogonTask_erne',
    'WpsUpdateTask_erne'
)
$runValues = @(
    @{ Path='HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'; Name='MicrosoftEdgeAutoLaunch_53A60A01DC1FFF5D79FAC94A31E3670E' },
    @{ Path='HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Run'; Name='Adobe CCXProcess' },
    @{ Path='HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Run'; Name='SunJavaUpdateSched' }
)

Write-Log '=== INICIO: deshabilitar elementos autorizados ==='

# ---------- 1. RESPALDO -------------------------------------------------------------
$backup = [pscustomobject]@{
    Captured = (Get-Date -Format o)
    Services = @()
    Tasks    = @()
    RunValues = @()
}

foreach ($name in $services) {
    $s = Get-Service -Name $name -ErrorAction SilentlyContinue
    if ($null -ne $s) {
        $backup.Services += [pscustomobject]@{
            Name        = $s.Name
            Status      = [string]$s.Status
            StartType   = [string]$s.StartType
            DisplayName = $s.DisplayName
        }
    }
}
foreach ($name in $tasks) {
    $t = Get-ScheduledTask -TaskName $name -TaskPath '\' -ErrorAction SilentlyContinue
    if ($null -ne $t) {
        $backup.Tasks += [pscustomobject]@{
            TaskName = $t.TaskName
            TaskPath = $t.TaskPath
            State    = [string]$t.State
            Enabled  = [bool]$t.Settings.Enabled
        }
    }
}
foreach ($rv in $runValues) {
    if (Test-Path $rv.Path) {
        $item = Get-ItemProperty -Path $rv.Path -Name $rv.Name -ErrorAction SilentlyContinue
        if ($null -ne $item) {
            $backup.RunValues += [pscustomobject]@{
                Path  = $rv.Path
                Name  = $rv.Name
                Value = [string]$item.($rv.Name)
            }
        }
    }
}
$backup | ConvertTo-Json -Depth 6 | Set-Content -Path $backupPath -Encoding UTF8
Write-Log "Respaldo guardado: $backupPath"

# ---------- 2. SERVICIOS ------------------------------------------------------------
foreach ($item in $backup.Services) {
    try {
        $s = Get-Service -Name $item.Name -ErrorAction Stop
        if ($s.Status -eq 'Running') {
            Stop-Service -Name $item.Name -Force -ErrorAction Stop
            Write-Log "Detenido servicio: $($item.Name)"
        }
        Set-Service -Name $item.Name -StartupType Disabled -ErrorAction Stop
        Write-Log "Deshabilitado servicio: $($item.Name)"
    } catch {
        Write-Log "ERROR servicio $($item.Name): $($_.Exception.Message)"
    }
}

# ---------- 3. TAREAS PROGRAMADAS --------------------------------------------------
foreach ($item in $backup.Tasks) {
    try {
        if ($item.State -eq 'Running') {
            Stop-ScheduledTask -TaskName $item.TaskName -TaskPath $item.TaskPath -ErrorAction Stop
            Write-Log "Detenida tarea: $($item.TaskName)"
        }
        Disable-ScheduledTask -TaskName $item.TaskName -TaskPath $item.TaskPath -ErrorAction Stop | Out-Null
        Write-Log "Deshabilitada tarea: $($item.TaskName)"
    } catch {
        Write-Log "ERROR tarea $($item.TaskName): $($_.Exception.Message)"
    }
}

# ---------- 4. ENTRADAS DE INICIO (Run) --------------------------------------------
foreach ($item in $backup.RunValues) {
    try {
        Remove-ItemProperty -Path $item.Path -Name $item.Name -ErrorAction Stop
        Write-Log "Eliminada entrada de inicio: $($item.Name)"
    } catch {
        Write-Log "ERROR entrada $($item.Name): $($_.Exception.Message)"
    }
}

# ---------- 5. VERIFICACION --------------------------------------------------------
Write-Log '--- Estado tras el cambio ---'
foreach ($name in $services) {
    $s = Get-Service -Name $name -ErrorAction SilentlyContinue
    if ($s) { Write-Log "  $($s.Name): Status=$($s.Status) StartType=$($s.StartType)" }
}
foreach ($name in $tasks) {
    $t = Get-ScheduledTask -TaskName $name -TaskPath '\' -ErrorAction SilentlyContinue
    if ($t) { Write-Log "  $($t.TaskName): State=$($t.State)" }
}
foreach ($rv in $runValues) {
    $exists = (Get-ItemProperty -Path $rv.Path -Name $rv.Name -ErrorAction SilentlyContinue) -ne $null
    Write-Log "  $($rv.Name): presente=$exists"
}
Write-Log '=== FIN (no se ha reiniciado el equipo) ==='
