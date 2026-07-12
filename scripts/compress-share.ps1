param(
  [Parameter(Mandatory = $true)]
  [string]$Source,
  [Parameter(Mandatory = $true)]
  [string]$Destination
)

$ErrorActionPreference = "Stop"
$SourceFull = [System.IO.Path]::GetFullPath($Source)
$DestinationFull = [System.IO.Path]::GetFullPath($Destination)

if (-not (Test-Path -LiteralPath $SourceFull -PathType Container)) {
  throw "Share package directory does not exist: $SourceFull"
}
if ([System.IO.Path]::GetExtension($DestinationFull) -ne ".zip") {
  throw "Share archive destination must end in .zip: $DestinationFull"
}

Compress-Archive -LiteralPath $SourceFull -DestinationPath $DestinationFull -Force
