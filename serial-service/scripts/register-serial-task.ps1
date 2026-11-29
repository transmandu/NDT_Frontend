#Requires -Version 5.1
<#
    Registra el puente serial como tarea de Windows disparada al iniciar sesión.

    No almacena contraseñas: la tarea corre con el usuario actual en modo
    Interactive. En la PC de laboratorio hace falta auto-login (o que alguien
    inicie sesión) para que el servicio quede arriba.

    Ejemplos:
        .\scripts\register-serial-task.ps1
        .\scripts\register-serial-task.ps1 -NodePath 'C:\Program Files\nodejs\node.exe' -Force
        .\scripts\register-serial-task.ps1 -RunLevel Highest
        .\scripts\register-serial-task.ps1 -Unregister
#>
[CmdletBinding()]
param(
    [string]$TaskName = 'NdtSerialService',
    [string]$NodePath,
    [string]$ServiceDirectory,
    [string]$EntryPoint = 'dist\index.js',
    [string]$UserId = $env:USERNAME,
    [ValidateSet('Limited', 'Highest')]
    [string]$RunLevel = 'Limited',
    [switch]$Force,
    [switch]$StartNow,
    [switch]$Unregister
)

$ErrorActionPreference = 'Stop'

if ($Unregister) {
    $existing = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    if (-not $existing) {
        Write-Warning "La tarea '$TaskName' no existe; nada que desinstalar."
        return
    }
    Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
    Write-Host "Tarea '$TaskName' eliminada."
    return
}

if (-not $ServiceDirectory) {
    $ServiceDirectory = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
}
else {
    $ServiceDirectory = (Resolve-Path $ServiceDirectory).Path
}

$entryFull = Join-Path $ServiceDirectory $EntryPoint
if (-not (Test-Path $entryFull -PathType Leaf)) {
    throw "No existe '$entryFull'. Ejecutá 'npm run build' en '$ServiceDirectory' antes de registrar la tarea."
}

$envFile = Join-Path $ServiceDirectory '.env'
if (-not (Test-Path $envFile -PathType Leaf)) {
    throw "No existe '$envFile'. Copiá '.env.example' a '.env' y completá WS_AUTH_TOKEN, SCALE_FACTOR y SCALE_FACTOR_VALIDATION_ID."
}

if (-not $NodePath) {
    $nodeCommand = Get-Command node -CommandType Application -ErrorAction SilentlyContinue |
        Select-Object -First 1
    if (-not $nodeCommand) {
        throw "No se encontró node.exe en el PATH. Indicá la ruta con -NodePath, por ejemplo 'C:\Program Files\nodejs\node.exe'."
    }
    $NodePath = $nodeCommand.Source
}
$NodePath = (Resolve-Path $NodePath).Path
if ($NodePath -notmatch '\.exe$') {
    throw "El ejecutable debe ser node.exe (se obtuvo '$NodePath'). Si es un shim, pasá la ruta real con -NodePath."
}

$existing = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
if ($existing) {
    if (-not $Force) {
        throw "La tarea '$TaskName' ya existe. Usá -Force para reemplazarla o -Unregister para eliminarla."
    }
    Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
}

# WorkingDirectory es imprescindible: de lo contrario Task Scheduler ejecuta
# desde %windir%\system32 y no carga .env ni encuentra fixtures/.
$arguments = '"' + $entryFull + '"'
$action = New-ScheduledTaskAction -Execute $NodePath -Argument $arguments -WorkingDirectory $ServiceDirectory
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $UserId
$settings = New-ScheduledTaskSettingsSet `
    -MultipleInstances IgnoreNew `
    -RestartCount 3 `
    -RestartInterval (New-TimeSpan -Minutes 1) `
    -ExecutionTimeLimit ([TimeSpan]::Zero) `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -StartWhenAvailable `
    -Priority 7
$principal = New-ScheduledTaskPrincipal -UserId $UserId -LogonType Interactive -RunLevel $RunLevel

Register-ScheduledTask `
    -TaskName $TaskName `
    -Action $action `
    -Trigger $trigger `
    -Settings $settings `
    -Principal $principal `
    -Description 'NDT Serial Service - puente serial del comprobador de torque (127.0.0.1:8765)' `
    -Force:$Force | Out-Null

if ($StartNow) {
    Start-ScheduledTask -TaskName $TaskName
}

$task = Get-ScheduledTask -TaskName $TaskName
Write-Host "Tarea '$TaskName' registrada (Estado: $($task.State))."
Write-Host "Ejecuta: $NodePath $arguments"
Write-Host "Directorio de trabajo: $ServiceDirectory"
Write-Host "Disparador: al iniciar sesión de '$UserId'. Sin límite de ejecución; 3 reintentos; instancias duplicadas ignoradas."
Write-Host "Verificación: abrí el frontend y comprobá que el panel serial muestre el puerto y el factor configurado. Logs en '$ServiceDirectory\logs'."
