param(
  [int]$Port = 3000,
  [string]$HostName = "127.0.0.1",
  [switch]$NoBrowser
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$Root = Split-Path -Parent $PSScriptRoot
$LogDir = Join-Path $Root "tmp\logs"
$LogFile = Join-Path $LogDir "workbench-dev.log"
$PidFile = Join-Path $LogDir "workbench-dev.pid"

function Write-Info($Message) {
  Write-Host "[Literature Workbench] $Message" -ForegroundColor Cyan
}

function Test-WorkbenchHealth([int]$TargetPort) {
  try {
    $result = Invoke-RestMethod -Uri "http://localhost:$TargetPort/api/health" -TimeoutSec 3
    return [bool]$result.ok
  } catch {
    return $false
  }
}

function Test-PortBusy([int]$TargetPort) {
  try {
    $connections = Get-NetTCPConnection -LocalPort $TargetPort -State Listen -ErrorAction SilentlyContinue
    return [bool]$connections
  } catch {
    return $false
  }
}

function Find-UsablePort([int]$PreferredPort) {
  for ($candidate = $PreferredPort; $candidate -le ($PreferredPort + 10); $candidate++) {
    if (Test-WorkbenchHealth $candidate) {
      return @{ Port = $candidate; AlreadyRunning = $true }
    }
    if (-not (Test-PortBusy $candidate)) {
      return @{ Port = $candidate; AlreadyRunning = $false }
    }
  }
  throw "No free port found from $PreferredPort to $($PreferredPort + 10)."
}

New-Item -ItemType Directory -Force -Path $LogDir | Out-Null

$portInfo = Find-UsablePort $Port
$Port = [int]$portInfo.Port
$Url = "http://localhost:$Port"

if ($portInfo.AlreadyRunning) {
  Write-Info "App is already running: $Url"
  if (-not $NoBrowser) {
    Start-Process $Url
  }
  exit 0
}

if (-not (Test-Path (Join-Path $Root "node_modules"))) {
  Write-Info "node_modules not found. Running npm install first..."
  Push-Location $Root
  try {
    npm.cmd install
  } finally {
    Pop-Location
  }
}

Write-Info "Starting dev server on $Url"
Write-Info "Log file: $LogFile"

$escapedRoot = $Root.Replace("'", "''")
$escapedLogFile = $LogFile.Replace("'", "''")
$serverCommand = @"
`$Host.UI.RawUI.WindowTitle = 'Literature Workbench Logs'
Set-Location -LiteralPath '$escapedRoot'
`$env:NEXT_TELEMETRY_DISABLED = '1'
Write-Host 'Literature Workbench dev server is starting...'
Write-Host 'URL: $Url'
Write-Host 'Log file: $escapedLogFile'
npm.cmd run dev -- --hostname $HostName --port $Port 2>&1 | Tee-Object -FilePath '$escapedLogFile' -Append
"@

$process = Start-Process -FilePath "powershell.exe" -ArgumentList @("-NoExit", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", $serverCommand) -PassThru
Set-Content -Path $PidFile -Value $process.Id -Encoding UTF8

Write-Info "Waiting for health check..."
$deadline = (Get-Date).AddSeconds(90)
do {
  Start-Sleep -Seconds 2
  if (Test-WorkbenchHealth $Port) {
    Write-Info "Health check passed."
    if (-not $NoBrowser) {
      Start-Process $Url
    }
    Write-Info "If the app stops later, check this log: $LogFile"
    exit 0
  }
} while ((Get-Date) -lt $deadline)

Write-Host ""
Write-Host "The app did not become healthy within 90 seconds." -ForegroundColor Yellow
Write-Host "Open the log file to see the reason:" -ForegroundColor Yellow
Write-Host $LogFile -ForegroundColor Yellow
exit 1
