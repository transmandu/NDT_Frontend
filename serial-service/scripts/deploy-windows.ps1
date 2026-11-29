#Requires -Version 5.1
<#
    Prepara el puente serial en la PC de laboratorio y lo registra como tarea.

    Idempotente: si .env ya existe, no lo toca salvo que se pase -Reconfigure.
    Con -Reconfigure, los valores actuales se usan como defaults y se pueden
    reemplazar por parámetro o respondiendo las preguntas.

    Ejemplos:
        .\scripts\deploy-windows.ps1
        .\scripts\deploy-windows.ps1 -Reconfigure -SerialPort COM4 -ScaleFactor 0.1 -ScaleFactorValidationId VAL-2026-11-29 -Provisional:$false
        .\scripts\deploy-windows.ps1 -Reconfigure -NonInteractive -WriteFrontendEnv -NodePath 'C:\Program Files\nodejs\node.exe'
        .\scripts\deploy-windows.ps1 -SkipInstall -SkipTests
#>
[CmdletBinding()]
param(
    [string]$ServiceDirectory,
    [string]$NodePath,
    [string]$TaskName = 'NdtSerialService',
    [ValidateSet('Limited', 'Highest')]
    [string]$RunLevel = 'Limited',
    [switch]$Reconfigure,
    [switch]$NonInteractive,
    [switch]$WriteFrontendEnv,
    [string]$FrontendEnvPath,
    [string]$SerialPort,
    [string]$ScaleFactor,
    [string]$ScaleFactorValidationId,
    [switch]$Provisional,
    [string]$MeasurementUnit,
    [string]$AllowedOrigins,
    [string]$WsAuthToken,
    [string]$WsPort,
    [switch]$SkipInstall,
    [switch]$SkipTests,
    [switch]$SkipTask
)

$ErrorActionPreference = 'Stop'
$bound = $PSBoundParameters

function Get-EnvValue {
    param([string[]]$Lines, [string]$Key)

    $pattern = '^\s*' + [regex]::Escape($Key) + '\s*='
    $line = $Lines | Where-Object { $_ -match $pattern } | Select-Object -First 1
    if (-not $line) { return $null }
    return ($line -split '=', 2)[1].Trim()
}

function Set-EnvEntries {
    param([string[]]$Lines, [hashtable]$Entries)

    $result = @($Lines)
    foreach ($key in $Entries.Keys) {
        $pattern = '^\s*' + [regex]::Escape($key) + '\s*='
        $index = -1
        for ($i = 0; $i -lt $result.Count; $i++) {
            if ($result[$i] -match $pattern) { $index = $i; break }
        }
        $line = "$key=$($Entries[$key])"
        if ($index -ge 0) { $result[$index] = $line } else { $result += $line }
    }
    return $result
}

function Write-EnvFile {
    param([string]$Path, [string[]]$Lines)

    # UTF8 sin BOM: dotenv no tolera bien el BOM que escribe PowerShell 5.1.
    [System.IO.File]::WriteAllLines($Path, [string[]]$Lines, (New-Object System.Text.UTF8Encoding -ArgumentList $false))
}

function Resolve-Value {
    param(
        [hashtable]$Bound,
        [string]$Name,
        [string]$Current,
        [string]$Default,
        [string]$Prompt
    )

    if ($Bound.ContainsKey($Name)) { return [string](Get-Variable -Name $Name -ValueOnly) }
    $initial = if ($Current) { $Current } else { $Default }
    if ($NonInteractive -or (-not $Current -and -not $Reconfigure)) { return $initial }

    $answer = Read-Host "$Prompt [$initial]"
    if ([string]::IsNullOrWhiteSpace($answer)) { return $initial }
    return $answer
}

function New-LocalToken {
    $bytes = New-Object byte[] 24
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    return -join ($bytes | ForEach-Object { $_.ToString('x2') })
}

function Invoke-Checked {
    param([string]$Command, [string[]]$Arguments, [string]$Label)

    Write-Host "`n== $Label =="
    & $Command @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Label falló con código de salida $LASTEXITCODE" }
}

if ($ServiceDirectory) {
    $serviceRoot = (Resolve-Path $ServiceDirectory).Path
}
else {
    $serviceRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
}

$envFile = Join-Path $serviceRoot '.env'
$templateFile = Join-Path $serviceRoot '.env.example'
if (-not (Test-Path (Join-Path $serviceRoot 'package.json') -PathType Leaf)) {
    throw "No se encontró package.json en '$serviceRoot'. Indicá la carpeta con -ServiceDirectory."
}
if (-not (Test-Path $templateFile -PathType Leaf)) {
    throw "No se encontró '$templateFile'. No se puede generar .env sin la plantilla."
}

$existingLines = if (Test-Path $envFile -PathType Leaf) { @(Get-Content $envFile) } else { @() }
$needsEnv = $existingLines.Count -eq 0
if (-not $needsEnv -and -not $Reconfigure) {
    Write-Host "Conservando .env existente '$envFile' (usá -Reconfigure para cambiarlo)."
}

$current = @{}
foreach ($key in @('SERIAL_PORT', 'SCALE_FACTOR', 'SCALE_FACTOR_VALIDATION_ID', 'SCALE_FACTOR_PROVISIONAL',
                   'MEASUREMENT_UNIT', 'ALLOWED_ORIGINS', 'WS_AUTH_TOKEN', 'WS_PORT')) {
    $current[$key] = Get-EnvValue -Lines $existingLines -Key $key
}

$serialPortValue = Resolve-Value -Bound $bound -Name 'SerialPort' -Current $current['SERIAL_PORT'] -Default 'COM3' -Prompt 'Puerto COM'
$scaleValue = Resolve-Value -Bound $bound -Name 'ScaleFactor' -Current $current['SCALE_FACTOR'] -Default '0.1' -Prompt 'SCALE_FACTOR'
$validationValue = Resolve-Value -Bound $bound -Name 'ScaleFactorValidationId' -Current $current['SCALE_FACTOR_VALIDATION_ID'] -Default 'PROVISIONAL-3-SAMPLES-2026-11-28' -Prompt 'SCALE_FACTOR_VALIDATION_ID'
$provisionalValue = Resolve-Value -Bound $bound -Name 'Provisional' -Current $current['SCALE_FACTOR_PROVISIONAL'] -Default 'true' -Prompt 'SCALE_FACTOR_PROVISIONAL (true/false)'
$unitValue = Resolve-Value -Bound $bound -Name 'MeasurementUnit' -Current $current['MEASUREMENT_UNIT'] -Default 'N·m' -Prompt 'MEASUREMENT_UNIT'
$originsValue = Resolve-Value -Bound $bound -Name 'AllowedOrigins' -Current $current['ALLOWED_ORIGINS'] -Default 'http://localhost:3000,http://127.0.0.1:3000' -Prompt 'ALLOWED_ORIGINS'
$wsPortValue = Resolve-Value -Bound $bound -Name 'WsPort' -Current $current['WS_PORT'] -Default '8765' -Prompt 'WS_PORT'

if ($bound.ContainsKey('WsAuthToken')) { $tokenValue = [string]$WsAuthToken }
elseif ($current['WS_AUTH_TOKEN']) { $tokenValue = $current['WS_AUTH_TOKEN'] }
else {
    $tokenValue = New-LocalToken
    Write-Host 'WS_AUTH_TOKEN generado automáticamente (48 caracteres hexadecimales).'
}

$parsedScale = 0.0
if (-not [double]::TryParse($scaleValue, [ref]$parsedScale) -or $parsedScale -le 0) {
    throw "SCALE_FACTOR debe ser un número positivo (se obtuvo '$scaleValue')."
}
if ([string]::IsNullOrWhiteSpace($validationValue)) {
    throw 'SCALE_FACTOR_VALIDATION_ID es obligatorio; identifica la validación documentada del coeficiente.'
}
if ($tokenValue.Length -lt 16 -or $tokenValue -match 'cambia-este-token|reemplazar-por-token') {
    throw 'WS_AUTH_TOKEN es un placeholder o tiene menos de 16 caracteres. Reemplazarlo antes de desplegar.'
}
$isProvisional = $provisionalValue -match '^(?i:true|1|yes)$'
if ($isProvisional -or $validationValue -match '^PROVISIONAL-') {
    Write-Warning 'El factor es provisional: el frontend exigirá la confirmación del operador. No apto para certificar hasta validar el coeficiente.'
}

if ($needsEnv -or $Reconfigure) {
    $lines = if ($needsEnv) { @(Get-Content $templateFile) } else { $existingLines }
    $entries = @{
        'SERIAL_PORT'                = $serialPortValue
        'SCALE_FACTOR'               = $scaleValue
        'SCALE_FACTOR_VALIDATION_ID' = $validationValue
        'SCALE_FACTOR_PROVISIONAL'   = if ($isProvisional) { 'true' } else { 'false' }
        'MEASUREMENT_UNIT'           = $unitValue
        'ALLOWED_ORIGINS'            = $originsValue
        'WS_AUTH_TOKEN'              = $tokenValue
        'WS_PORT'                    = $wsPortValue
    }
    Write-EnvFile -Path $envFile -Lines (Set-EnvEntries -Lines $lines -Entries $entries)
    Write-Host ".env actualizado: '$envFile' (ignorado por git; no se commitea)."
}

if ($WriteFrontendEnv) {
    if (-not $FrontendEnvPath) {
        $FrontendEnvPath = Join-Path (Split-Path $serviceRoot -Parent) '.env.local'
    }
    $frontendFile = [System.IO.Path]::GetFullPath($FrontendEnvPath)
    $frontendLines = if (Test-Path $frontendFile -PathType Leaf) { @(Get-Content $frontendFile) } else { @() }
    $frontendEntries = @{
        'NEXT_PUBLIC_SERIAL_WS_URL'   = "ws://127.0.0.1:$wsPortValue"
        'NEXT_PUBLIC_SERIAL_WS_TOKEN' = $tokenValue
    }
    Write-EnvFile -Path $frontendFile -Lines (Set-EnvEntries -Lines $frontendLines -Entries $frontendEntries)
    Write-Host ".env.local del frontend actualizado: '$frontendFile'. Hay que rebuildear el frontend para que NEXT_PUBLIC_* tome efecto."
}

if ($NodePath) {
    $nodeExe = (Resolve-Path $NodePath).Path
}
else {
    $nodeCommand = Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $nodeCommand) { throw 'No se encontró node.exe en el PATH. Indicá la ruta con -NodePath.' }
    $nodeExe = $nodeCommand.Source
}
$versionText = & $nodeExe --version
if ($LASTEXITCODE -ne 0) { throw "No se pudo ejecutar '$nodeExe'." }
$versionNumber = [version](($versionText.Trim() -replace '^v', '') -split '-')[0]
if ($versionNumber -lt [version]'20.0.0') {
    throw "Node $versionNumber no es soportado; se requiere 20 LTS o superior."
}
Write-Host "Node $versionNumber OK: $nodeExe"

$npmCommand = Get-Command npm -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $npmCommand) { throw 'No se encontró npm en el PATH.' }

Push-Location $serviceRoot
try {
    if (-not $SkipInstall) {
        Invoke-Checked -Command $npmCommand.Source -Arguments @('ci') -Label 'Instalando dependencias (npm ci)'
    }
    Invoke-Checked -Command $npmCommand.Source -Arguments @('run', 'build') -Label 'Compilando (npm run build)'
    if (-not $SkipTests) {
        Invoke-Checked -Command $npmCommand.Source -Arguments @('test') -Label 'Pruebas y simulación (npm test)'
    }
}
finally {
    Pop-Location
}

if (-not $SkipTask) {
    $registerScript = Join-Path $PSScriptRoot 'register-serial-task.ps1'
    if (-not (Test-Path $registerScript -PathType Leaf)) {
        throw "No se encontró '$registerScript'."
    }
    Write-Host "`n== Registrando tarea programada =="
    & $registerScript -TaskName $TaskName -NodePath $nodeExe -ServiceDirectory $serviceRoot -RunLevel $RunLevel -Force -StartNow

    try {
        $info = Get-ScheduledTaskInfo -TaskName $TaskName
        # 267009 (0x41301) = "la tarea está ejecutándose", estado esperado tras -StartNow.
        if ($info.LastTaskResult -notin @(0, 267009)) {
            Write-Warning "LastTaskResult = $($info.LastTaskResult). Revisá logs/ y Get-ScheduledTaskInfo."
        }
    }
    catch {
        Write-Warning "No se pudo leer Get-ScheduledTaskInfo: $($_.Exception.Message)"
    }
}

Write-Host "`nDespliegue listo. Verificá en el frontend que el panel serial muestre el puerto '$serialPortValue' y el factor configurado."
