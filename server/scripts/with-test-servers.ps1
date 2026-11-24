# Starts PostgREST + the Node API on the TEST database, runs a command, then
# stops them again (even when the command fails).
#   powershell -File scripts/with-test-servers.ps1 "npx jest integration" <repo dir>
# Refuses to start when port 3000 or 3001 is already in use.
param(
  [Parameter(Mandatory = $true)][string]$Command,
  [string]$WorkDir = ''
)
$ErrorActionPreference = 'Stop'
$server = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
if (-not $WorkDir) { $WorkDir = (Resolve-Path (Join-Path $server '..')).Path }
$tmp = Join-Path $env:TEMP 'pharma-e2e'
New-Item -ItemType Directory -Force $tmp | Out-Null

foreach ($port in 3000, 3001) {
  if (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) {
    throw "Port $port is already in use: stop the program using it first."
  }
}

$env:PHARMA_DB = 'pharma_test'
$env:UPLOAD_DIR = Join-Path $tmp 'uploads'
$env:LOG_LEVEL = 'warn'
$procs = @()
try {
  Push-Location $server
  node scripts/db-setup.mjs --reset | Select-Object -Last 1
  node scripts/write-postgrest-conf.mjs $tmp | Out-Null
  $procs += Start-Process 'C:\PharmaServer\postgrest\postgrest.exe' -ArgumentList (Join-Path $tmp 'postgrest.conf') -PassThru -WindowStyle Hidden
  $procs += Start-Process node -ArgumentList 'src/index.js' -PassThru -WindowStyle Hidden -WorkingDirectory $server
  for ($i = 0; $i -lt 30; $i++) {
    try { if ((Invoke-RestMethod http://127.0.0.1:3000/health).ok) { break } } catch { Start-Sleep -Milliseconds 300 }
  }
  Pop-Location
  Push-Location $WorkDir
  $env:INTEGRATION_URL = 'http://127.0.0.1:3000'
  Invoke-Expression $Command
  $code = $LASTEXITCODE
  Pop-Location
} finally {
  foreach ($p in $procs) { if ($p -and -not $p.HasExited) { Stop-Process -Id $p.Id -Force } }
  Remove-Item Env:PHARMA_DB, Env:UPLOAD_DIR, Env:LOG_LEVEL, Env:INTEGRATION_URL -ErrorAction SilentlyContinue
}
exit $code
