[CmdletBinding()]
param(
    [string]$Shop,
    [string]$CredentialsFile,
    [string]$Report,
    [string[]]$RequireScope = @(),
    [string]$ApiVersion,
    [switch]$Doctor
)
$ErrorActionPreference = 'Stop'
$script:BootstrapStage = 'find_runtime'

function Find-DownloadPython {
    $pythonCandidates = @($env:SHOPIFY_PYTHON_PATH,
        (Join-Path $env:USERPROFILE '.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe'))
    foreach ($pythonName in @('python', 'python3')) {
        $found = Get-Command $pythonName -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($found -and $found.Source -notmatch 'WindowsApps') { $pythonCandidates += $found.Source }
    }
    foreach ($candidate in ($pythonCandidates | Select-Object -Unique)) {
        if (-not $candidate -or -not (Test-Path -LiteralPath $candidate -PathType Leaf)) { continue }
        try {
            & $candidate -c 'import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)' 2>$null
            if ($LASTEXITCODE -eq 0) { return $candidate }
        } catch { }
    }
}

function Save-OfficialNodeFile([string]$Url, [string]$Destination) {
    try {
        $downloadResponse = Invoke-WebRequest -UseBasicParsing -Uri $Url -OutFile $Destination -PassThru -MaximumRedirection 0 -TimeoutSec 60
        if ([int]$downloadResponse.StatusCode -ne 200) { throw 'Unexpected download status.' }
        return
    } catch {
        # Optional existing Python provides an OpenSSL transport on Windows machines
        # where the OS HTTP/TLS stack cannot reach the official distribution server.
        $downloadPython = Find-DownloadPython
        if ($downloadPython) {
            & $downloadPython (Join-Path $PSScriptRoot 'download-runtime.py') $Url $Destination 2>$null
            if ($LASTEXITCODE -eq 0) { return }
        }
        # Windows curl uses a different transport; it may work when PowerShell's HTTP stack does not.
        # Both transports retain TLS verification and reject redirects.
        $curlPath = Join-Path $env:SystemRoot 'System32/curl.exe'
        if (-not (Test-Path -LiteralPath $curlPath -PathType Leaf)) { throw 'Runtime download failed.' }
        $curlStatus = & $curlPath --silent --fail --proto '=https' --tlsv1.2 --connect-timeout 15 --max-time 60 --output $Destination --write-out '%{http_code}' $Url 2>$null
        if ($LASTEXITCODE -ne 0 -or $curlStatus -ne '200') { throw 'Runtime download failed.' }
    }
}

function Test-NodeRuntime([string]$Candidate) {
    if (-not $Candidate -or -not (Test-Path -LiteralPath $Candidate -PathType Leaf)) { return $false }
    try {
        $version = & $Candidate -p 'process.versions.node' 2>$null
        return ($LASTEXITCODE -eq 0 -and [int]($version.Split('.')[0]) -ge 22)
    } catch { return $false }
}

function Get-OfficialPortableNode {
    $runtimeRoot = Join-Path (Get-Location).Path '.shopify-connect-runtime'
    New-Item -ItemType Directory -Force -Path $runtimeRoot | Out-Null
    $arch = [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString().ToLowerInvariant()
    if ($arch -notin @('x64', 'arm64')) { throw 'Unsupported CPU; provide a supported Node 22+ runtime through SHOPIFY_NODE_PATH.' }
    $baseUrl = 'https://nodejs.org/dist/latest-v24.x/'
    $manifestPath = Join-Path $runtimeRoot 'SHASUMS256.txt'
    # No credentials are sent to the runtime distribution service. Do not follow redirects.
    $script:BootstrapStage = 'download_manifest'
    Save-OfficialNodeFile ($baseUrl + 'SHASUMS256.txt') $manifestPath
    $pattern = '^([a-fA-F0-9]{64})\s+(node-v24\.\d+\.\d+-win-' + $arch + '\.zip)$'
    $matchesFound = @(Get-Content -LiteralPath $manifestPath | ForEach-Object {
        if ($_ -match $pattern) { [pscustomobject]@{ Hash=$Matches[1]; File=$Matches[2] } }
    })
    if ($matchesFound.Count -ne 1) { throw 'Official Node manifest does not contain exactly one matching Windows runtime.' }
    $entry = $matchesFound[0]
    $archive = Join-Path $runtimeRoot $entry.File
    $script:BootstrapStage = 'download_runtime'
    Save-OfficialNodeFile ($baseUrl + $entry.File) $archive
    $script:BootstrapStage = 'verify_checksum'
    if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $entry.Hash) { throw 'Node archive SHA256 verification failed; runtime was not executed.' }
    $script:BootstrapStage = 'extract_runtime'
    Expand-Archive -LiteralPath $archive -DestinationPath $runtimeRoot -Force
    return Join-Path (Join-Path $runtimeRoot ([IO.Path]::GetFileNameWithoutExtension($entry.File))) 'node.exe'
}

try {
    $candidates = @()
    if ($env:SHOPIFY_NODE_PATH) { $candidates += $env:SHOPIFY_NODE_PATH }
    $pathNode = Get-Command node -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($pathNode) { $candidates += $pathNode.Source }
    $candidates += @(
        (Join-Path $env:USERPROFILE '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node.exe'),
        (Join-Path $env:LOCALAPPDATA 'Programs/nodejs/node.exe')
    )
    if ($env:ProgramFiles) { $candidates += Join-Path $env:ProgramFiles 'nodejs/node.exe' }
    $cached = Join-Path (Get-Location).Path '.shopify-connect-runtime'
    if (Test-Path -LiteralPath $cached) {
        $candidates += @(Get-ChildItem -LiteralPath $cached -Directory -Filter 'node-v24.*-win-*' | ForEach-Object { Join-Path $_.FullName 'node.exe' })
    }
    $nodePath = $candidates | Select-Object -Unique | Where-Object { Test-NodeRuntime $_ } | Select-Object -First 1
    if (-not $nodePath) { $nodePath = Get-OfficialPortableNode }
    if (-not (Test-NodeRuntime $nodePath)) { throw 'No working Node 22+ runtime was found.' }
    $script:BootstrapStage = 'run_connection'
    $arguments = @((Join-Path $PSScriptRoot 'connect.mjs'))
    if ($Doctor) { $arguments += '--doctor' }
    if ($Shop) { $arguments += @('--shop', $Shop) }
    if ($CredentialsFile) { $arguments += @('--credentials-file', $CredentialsFile) }
    if ($Report) { $arguments += @('--report', $Report) }
    if ($ApiVersion) { $arguments += @('--api-version', $ApiVersion) }
    foreach ($scope in $RequireScope) { $arguments += @('--require-scope', $scope) }
    $previousProxyFlag = $env:NODE_USE_ENV_PROXY
    try {
        # Node 24.5+ can use already configured proxy settings without printing them.
        $nodeSemver = (& $nodePath -p 'process.versions.node').Split('.')
        if (([int]$nodeSemver[0] -gt 24) -or ([int]$nodeSemver[0] -eq 24 -and [int]$nodeSemver[1] -ge 5)) { $env:NODE_USE_ENV_PROXY = '1' }
        & $nodePath @arguments
        $connectionExit = $LASTEXITCODE
    } finally { $env:NODE_USE_ENV_PROXY = $previousProxyFlag }
    exit $connectionExit
} catch {
    # Exceptions may contain proxy details; provide a fixed, safe diagnostic instead.
    @{ connected=$false; readyForRequestedWork=$false; stage='prepare_environment'; environmentStage=$script:BootstrapStage;
       error=@{ code='RUNTIME_SETUP_FAILED'; message='Check platform network permission, nodejs.org access, workspace write access and official archive checksum; or supply Node 22+ via SHOPIFY_NODE_PATH. No Shopify credentials were printed.' }
    } | ConvertTo-Json -Depth 4
    exit 1
}
