#Requires -Version 5.1
<#
    Prepara el puente serial en la PC de laboratorio y lo registra como tarea.

    Idempotente: si .env ya existe, no lo toca salvo que se pase -Reconfigure,
    -DeviceProfile o un override metrológico explícito.
    Con -Reconfigure, los valores actuales se usan como defaults y se pueden
    reemplazar por parámetro o respondiendo las preguntas.

    Ejemplos:
        .\scripts\deploy-windows.ps1
        .\scripts\deploy-windows.ps1 -Reconfigure -DeviceProfile torque_comparator@1 -SerialPort COM4
        .\scripts\deploy-windows.ps1 -Reconfigure -NonInteractive -NodePath 'C:\Program Files\nodejs\node.exe' -ShowToken
        .\scripts\deploy-windows.ps1 -SkipInstall -SkipTests

    Los factores, prefijos y actas se declaran en profiles/<perfil>.v<N>.json.
    Los parámetros -ScaleFactor, -ScaleFactorValidationId, -Provisional y
    -MeasurementUnit son overrides opcionales solo del factor por defecto.
#>
[CmdletBinding()]
param(
    [string]$ServiceDirectory,
    [string]$NodePath,
    [string]$TaskName = 'NdtSerialService',
    [ValidateSet('Limited', 'Highest')]
    [string]$RunLevel = 'Limited',
    [string]$DeviceProfile,
    [switch]$Reconfigure,
    [switch]$NonInteractive,
    [switch]$ShowToken,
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
$hasEnvOverrides = $bound.ContainsKey('DeviceProfile') -or $bound.ContainsKey('ScaleFactor') -or
    $bound.ContainsKey('ScaleFactorValidationId') -or $bound.ContainsKey('Provisional') -or
    $bound.ContainsKey('MeasurementUnit')
if (-not $needsEnv -and -not $Reconfigure -and -not $hasEnvOverrides) {
    Write-Host "Conservando .env existente '$envFile' (usá -Reconfigure, -DeviceProfile o un override para cambiarlo)."
}

$current = @{}
foreach ($key in @('DEVICE_PROFILE', 'SERIAL_PORT', 'SCALE_FACTOR', 'SCALE_FACTOR_VALIDATION_ID', 'SCALE_FACTOR_PROVISIONAL',
                   'MEASUREMENT_UNIT', 'ALLOWED_ORIGINS', 'WS_AUTH_TOKEN', 'WS_PORT')) {
    $current[$key] = Get-EnvValue -Lines $existingLines -Key $key
}

$deviceProfileValue = Resolve-Value -Bound $bound -Name 'DeviceProfile' -Current $current['DEVICE_PROFILE'] -Default 'torque_comparator@1' -Prompt 'DEVICE_PROFILE (<perfil>@<version>)'
$profileMatch = [regex]::Match($deviceProfileValue, '^([A-Za-z0-9][A-Za-z0-9_-]*)@([1-9]\d*)$')
if (-not $profileMatch.Success) {
    throw "DEVICE_PROFILE inválido: '$deviceProfileValue'. Formato esperado: <profile_id>@<version> (ej. torque_comparator@1)."
}
$profileFile = Join-Path (Join-Path $serviceRoot 'profiles') "$($profileMatch.Groups[1].Value).v$($profileMatch.Groups[2].Value).json"
if (-not (Test-Path $profileFile -PathType Leaf)) {
    throw "No se encontró el perfil '$profileFile'. Ejecutá 'npm run profile:validate' para ver los perfiles disponibles."
}
$serialPortValue = Resolve-Value -Bound $bound -Name 'SerialPort' -Current $current['SERIAL_PORT'] -Default 'COM3' -Prompt 'Puerto COM'
$originsValue = Resolve-Value -Bound $bound -Name 'AllowedOrigins' -Current $current['ALLOWED_ORIGINS'] -Default 'http://localhost:3000,http://127.0.0.1:3000' -Prompt 'ALLOWED_ORIGINS'
$wsPortValue = Resolve-Value -Bound $bound -Name 'WsPort' -Current $current['WS_PORT'] -Default '8765' -Prompt 'WS_PORT'

if ($bound.ContainsKey('WsAuthToken')) { $tokenValue = [string]$WsAuthToken }
elseif ($current['WS_AUTH_TOKEN']) { $tokenValue = $current['WS_AUTH_TOKEN'] }
else {
    $tokenValue = New-LocalToken
    Write-Host "WS_AUTH_TOKEN generado: $tokenValue"
    Write-Host 'Copialo en el panel del frontend (Puente Serial > Autorizar); se guarda solo en ese navegador.'
}
if ($ShowToken) {
    Write-Host "WS_AUTH_TOKEN actual: $tokenValue"
}

if ($tokenValue.Length -lt 16 -or $tokenValue -match 'cambia-este-token|reemplazar-por-token') {
    throw 'WS_AUTH_TOKEN es un placeholder o tiene menos de 16 caracteres. Reemplazarlo antes de desplegar.'
}

# Overrides opcionales del factor por defecto: solo se escriben si se pasaron
# explícitamente. Los factores por prefijo y las actas viven en profiles/*.json.
$overrideEntries = @{}
if ($bound.ContainsKey('ScaleFactor')) {
    $parsedScale = 0.0
    if (-not [double]::TryParse([string]$ScaleFactor, [ref]$parsedScale) -or $parsedScale -le 0) {
        throw "SCALE_FACTOR debe ser un número positivo (se obtuvo '$ScaleFactor')."
    }
    $overrideEntries['SCALE_FACTOR'] = [string]$ScaleFactor
}
if ($bound.ContainsKey('ScaleFactorValidationId')) {
    if ([string]::IsNullOrWhiteSpace([string]$ScaleFactorValidationId)) {
        throw 'SCALE_FACTOR_VALIDATION_ID es obligatorio; identifica la validación documentada del coeficiente.'
    }
    $overrideEntries['SCALE_FACTOR_VALIDATION_ID'] = [string]$ScaleFactorValidationId
}
if ($bound.ContainsKey('Provisional')) {
    $overrideEntries['SCALE_FACTOR_PROVISIONAL'] = if ($Provisional) { 'true' } else { 'false' }
}
if ($bound.ContainsKey('MeasurementUnit')) {
    $overrideEntries['MEASUREMENT_UNIT'] = [string]$MeasurementUnit
}
$profileObject = Get-Content $profileFile -Raw -Encoding UTF8 | ConvertFrom-Json
$metrologyEntries = @($profileObject.metrology.frame_profiles.PSObject.Properties | ForEach-Object { $_.Value })
$metrologyEntries += $profileObject.metrology.default
$provisionalInProfile = @($metrologyEntries | Where-Object {
    $_.scale_factor_provisional -eq $true -or
    ([string]$_.scale_factor_validation_id) -match '^PROVISIONAL-'
}).Count -gt 0
$validationForWarning = if ($overrideEntries.ContainsKey('SCALE_FACTOR_VALIDATION_ID')) {
    $overrideEntries['SCALE_FACTOR_VALIDATION_ID']
} else {
    $current['SCALE_FACTOR_VALIDATION_ID']
}
$provisionalForWarning = $provisionalInProfile -or
    ($overrideEntries.ContainsKey('SCALE_FACTOR_PROVISIONAL') -and $overrideEntries['SCALE_FACTOR_PROVISIONAL'] -eq 'true') -or
    ($validationForWarning -match '^PROVISIONAL-')
if ($provisionalForWarning) {
    Write-Warning 'Hay factores provisionales declarados: el frontend exigirá la confirmación del operador. Revisá docs/protocol-registry.md antes de certificar.'
}
if (-not $needsEnv -and $current['DEVICE_PROFILE'] -and $current['DEVICE_PROFILE'] -ne $deviceProfileValue) {
    $legacyKeys = @('SCALE_FACTOR', 'SCALE_FACTOR_VALIDATION_ID', 'SCALE_FACTOR_PROVISIONAL', 'MEASUREMENT_UNIT', 'DEVICE_ID') |
        Where-Object { $current[$_] -ne $null }
    if ($legacyKeys.Count -gt 0) {
        Write-Warning "El .env actual conserva overrides del perfil anterior ($($legacyKeys -join ', ')): tienen prioridad sobre el factor por defecto del perfil '$deviceProfileValue'. Quitálos del .env si querés usar los valores del perfil."
    }
}

$updateEnv = $needsEnv -or $Reconfigure -or $bound.ContainsKey('DeviceProfile') -or $overrideEntries.Count -gt 0
if ($updateEnv) {
    $lines = if ($needsEnv) { @(Get-Content $templateFile) } else { $existingLines }
    $entries = @{
        'DEVICE_PROFILE'  = $deviceProfileValue
        'SERIAL_PORT'     = $serialPortValue
        'ALLOWED_ORIGINS' = $originsValue
        'WS_AUTH_TOKEN'   = $tokenValue
        'WS_PORT'         = $wsPortValue
    }
    foreach ($key in $overrideEntries.Keys) { $entries[$key] = $overrideEntries[$key] }
    Write-EnvFile -Path $envFile -Lines (Set-EnvEntries -Lines $lines -Entries $entries)
    Write-Host ".env actualizado: '$envFile' (ignorado por git; no se commitea)."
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
    Invoke-Checked -Command $npmCommand.Source -Arguments @('run', 'profile:validate') -Label 'Validando perfiles y actas (npm run profile:validate)'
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

Write-Host "`nDespliegue listo. Perfil activo: '$deviceProfileValue'. En el frontend, abrí la calibración correspondiente, ingresá el token en el panel serial y verificá que muestre el puerto '$serialPortValue', el perfil y el factor configurado. El origen '$originsValue' debe incluir la URL exacta de Vercel."
