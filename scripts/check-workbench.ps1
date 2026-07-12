param(
  [int]$Port = 3000
)

$ErrorActionPreference = "Continue"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$Root = Split-Path -Parent $PSScriptRoot
$LogFile = Join-Path $Root "tmp\logs\workbench-dev.log"
$Url = "http://localhost:$Port"
$Failed = $false

Write-Host "Checking Literature Workbench at $Url ..." -ForegroundColor Cyan

try {
  $health = Invoke-RestMethod -Uri "$Url/api/health" -TimeoutSec 5
  if ($health.ok) {
    Write-Host "OK: app, database, and local storage are healthy." -ForegroundColor Green
  } else {
    $Failed = $true
    Write-Host "WARN: app responded, but one or more checks failed." -ForegroundColor Yellow
  }
  $health | ConvertTo-Json -Depth 6
} catch {
  $Failed = $true
  Write-Host "DOWN: cannot reach $Url" -ForegroundColor Red
  Write-Host $_.Exception.Message
}

if (Test-Path $LogFile) {
  Write-Host ""
  Write-Host "Latest log lines:" -ForegroundColor Cyan
  Get-Content -Path $LogFile -Tail 80
} else {
  Write-Host ""
  Write-Host "No log file found yet: $LogFile" -ForegroundColor Yellow
}

if ($Failed) { exit 1 }
