[CmdletBinding()]
param(
  [switch]$NoIniciarDocker
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$BackendEnv = Join-Path $Root 'backend\.env'
$ApertiumDir = Join-Path $Root 'services\apertium'
$ApertiumEnv = Join-Path $ApertiumDir '.env'

function New-Secret([int]$Bytes = 48) {
  $buffer = New-Object byte[] $Bytes
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try { $rng.GetBytes($buffer) } finally { $rng.Dispose() }
  return ([BitConverter]::ToString($buffer).Replace('-', '').ToLowerInvariant())
}

function Read-EnvValue([string[]]$Lines, [string]$Name) {
  $pattern = '^\s*' + [regex]::Escape($Name) + '\s*=\s*(.*?)\s*$'
  for ($i = $Lines.Length - 1; $i -ge 0; $i--) {
    if ($Lines[$i] -match $pattern) {
      $value = $Matches[1].Trim()
      if (($value.StartsWith('"') -and $value.EndsWith('"')) -or ($value.StartsWith("'") -and $value.EndsWith("'"))) {
        $value = $value.Substring(1, $value.Length - 2)
      }
      return $value
    }
  }
  return $null
}

function Set-EnvValue([string[]]$Lines, [string]$Name, [string]$Value) {
  $pattern = '^\s*' + [regex]::Escape($Name) + '\s*='
  $found = $false
  $result = foreach ($line in $Lines) {
    if ($line -match $pattern) {
      if (-not $found) { $found = $true; "$Name=$Value" }
    } else { $line }
  }
  if (-not $found) { $result += "$Name=$Value" }
  return ,([string[]]$result)
}

function Write-EnvLines([string]$Path, [string[]]$Lines) {
  $directory = Split-Path -Parent $Path
  if (-not (Test-Path $directory)) { New-Item -ItemType Directory -Path $directory -Force | Out-Null }
  $content = ($Lines -join "`n").TrimEnd() + "`n"
  [System.IO.File]::WriteAllText($Path, $content, (New-Object System.Text.UTF8Encoding($false)))
}

if (-not (Test-Path $BackendEnv)) {
  throw 'No existe backend\.env. Crea ese archivo a partir de backend\.env.example y vuelve a ejecutar el asistente.'
}

$backendLines = [System.IO.File]::ReadAllLines($BackendEnv)
$jwt = Read-EnvValue $backendLines 'JWT_SECRET'
if (-not $jwt -or $jwt.Length -lt 32) {
  $jwt = New-Secret 48
  $backendLines = Set-EnvValue $backendLines 'JWT_SECRET' $jwt
  Write-Host 'Se generó un JWT_SECRET local seguro porque faltaba o era demasiado corto.'
}

$tokenBackend = Read-EnvValue $backendLines 'APERTIUM_SERVICE_TOKEN'
$apertiumLines = if (Test-Path $ApertiumEnv) { [System.IO.File]::ReadAllLines($ApertiumEnv) } else { @() }
$tokenApertium = Read-EnvValue $apertiumLines 'APERTIUM_SERVICE_TOKEN'

# Keep an existing valid backend token authoritative; otherwise reuse the sidecar token.
if ($tokenBackend -and $tokenBackend.Length -ge 32) {
  $token = $tokenBackend
} elseif ($tokenApertium -and $tokenApertium.Length -ge 32) {
  $token = $tokenApertium
} else {
  $token = New-Secret 48
}

$backendLines = Set-EnvValue $backendLines 'APERTIUM_SERVICE_TOKEN' $token
$backendLines = Set-EnvValue $backendLines 'APERTIUM_URL' 'http://127.0.0.1:2737'
Write-EnvLines $BackendEnv $backendLines

$apertiumLines = Set-EnvValue $apertiumLines 'APERTIUM_SERVICE_TOKEN' $token
$apertiumLines = Set-EnvValue $apertiumLines 'APERTIUM_PAIR_MODE' 'spa-quz'
$apertiumLines = Set-EnvValue $apertiumLines 'APERTIUM_PORT' '2737'
Write-EnvLines $ApertiumEnv $apertiumLines

# Cuando se ejecuta mediante dot-sourcing, también actualiza esta sesión de PowerShell.
$env:JWT_SECRET = $jwt
$env:APERTIUM_SERVICE_TOKEN = $token
$env:APERTIUM_URL = 'http://127.0.0.1:2737'

Write-Host 'Configuración local actualizada. Los secretos no se muestran.'
Write-Host 'Comprueba que Docker Desktop esté iniciado antes de continuar.'

if (-not $NoIniciarDocker) {
  Push-Location $Root
  try {
    docker compose -f .\compose.apertium.yaml up -d --build
    if ($LASTEXITCODE -ne 0) { throw 'Docker Compose no pudo iniciar Apertium.' }

    $ready = $false
    for ($attempt = 1; $attempt -le 40; $attempt++) {
      try {
        $health = Invoke-RestMethod -Uri 'http://127.0.0.1:2737/health' -TimeoutSec 3
        if ($health.status -eq 'ok' -and $health.pair -eq 'spa-quz') { $ready = $true; break }
      } catch { }
      Start-Sleep -Seconds 2
    }
    if (-not $ready) { throw 'Apertium no quedó listo. Revisa Docker Desktop y los registros del contenedor wydovibe-apertium.' }

    $headers = @{ 'X-Internal-Token' = $token }
    $body = @{ texts = @('Hola') } | ConvertTo-Json -Compress
    $null = Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:2737/translate' -Headers $headers -ContentType 'application/json; charset=utf-8' -Body $body -TimeoutSec 20
    Write-Host 'Apertium está disponible y aceptó la clave compartida con NestJS.'
  } finally {
    Pop-Location
  }
}

Write-Host 'Ahora reinicia NestJS desde la carpeta backend para que vuelva a leer backend\.env.'
Write-Host 'Comprobación adicional: GET http://localhost:3013/api/traduccion/estado (solo desarrollo).'
