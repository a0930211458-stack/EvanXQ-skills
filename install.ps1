[CmdletBinding()]
param([string]$Destination)
$ErrorActionPreference = 'Stop'
try {
    if (-not $Destination) {
        $codexBase = if ($env:CODEX_HOME) { $env:CODEX_HOME } else { Join-Path ([Environment]::GetFolderPath('UserProfile')) '.codex' }
        $Destination = Join-Path $codexBase 'skills'
    }
    $resolvedDestination = [IO.Path]::GetFullPath($Destination)
    $names = @('shopify-store-connect', 'shopify-theme-replica')
    foreach ($name in $names) {
        $sourceFolder = Join-Path $PSScriptRoot $name
        if (-not (Test-Path -LiteralPath (Join-Path $sourceFolder 'SKILL.md') -PathType Leaf)) { throw "Missing packaged skill: $name" }
        $targetFolder = Join-Path $resolvedDestination $name
        if (Test-Path -LiteralPath $targetFolder) { throw "Already exists; nothing overwritten. Back up the existing skill first: $targetFolder" }
    }
    New-Item -ItemType Directory -Path $resolvedDestination -Force | Out-Null
    foreach ($name in $names) {
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot $name) -Destination (Join-Path $resolvedDestination $name) -Recurse -ErrorAction Stop
    }
    Write-Output "Installed both Shopify skills to: $resolvedDestination"
    Write-Output 'Open a new Codex chat. If the skills are not listed, restart Codex.'
    Write-Output 'No Shopify credentials were read and no store was contacted.'
    exit 0
} catch {
    Write-Error -Message $_.Exception.Message -ErrorAction Continue
    exit 1
}
