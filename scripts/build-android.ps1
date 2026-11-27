param(
    [string]$ApiUrl = 'https://roommate-ledger-api.onrender.com/api/v1',
    [string]$ArtifactName = 'RoomMate-Ledger.apk',
    [string]$ReactNativeArchitectures = 'arm64-v8a,x86_64'
)
$ErrorActionPreference = 'Stop'
if ($ArtifactName -notmatch '^RoomMate-Ledger(?:-[A-Za-z0-9]+)?\.apk$') { throw 'ArtifactName must be a RoomMate-Ledger APK filename without a directory.' }
if ($ReactNativeArchitectures -notmatch '^(arm64-v8a|x86_64|x86)(,(arm64-v8a|x86_64|x86))*$') { throw 'ReactNativeArchitectures may contain only arm64-v8a, x86_64, and x86.' }
function Invoke-BuildTool {
    param([string]$Command, [string[]]$Arguments)
    # Windows PowerShell treats redirected native stderr as ErrorRecords.
    # Expo and Java write warnings there even when the command succeeds.
    $previousPreference = $ErrorActionPreference
    try {
        $ErrorActionPreference = 'Continue'
        & $Command @Arguments 2>&1 | ForEach-Object { $_.ToString() }
        $toolExitCode = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $previousPreference
    }
    if ($toolExitCode -ne 0) { throw "Build command failed with exit code $toolExitCode." }
}
$projectRoot = Split-Path -Parent $PSScriptRoot
$nodeCommand = Join-Path $projectRoot '.tools/node_modules/node/bin/node.exe'
if (-not (Test-Path -LiteralPath $nodeCommand)) { $nodeCommand = (Get-Command node -ErrorAction Stop).Source }
$nodeVersion = [version]((& $nodeCommand --version).Trim().TrimStart('v').Split('-')[0])
if ($nodeVersion -lt [version]'22.13.0') { throw 'Use Node.js 22.13 or newer to build this app.' }
$env:PATH = (Split-Path -Parent $nodeCommand) + ';' + $env:PATH
Push-Location -LiteralPath (Join-Path $projectRoot 'apps/mobile')
try {
    $backendAddress = $null
    if (-not [Uri]::TryCreate($ApiUrl.Trim().TrimEnd('/'), [UriKind]::Absolute, [ref]$backendAddress) -or
        $backendAddress.Scheme -notin @('https', 'http') -or
        $backendAddress.UserInfo -or $backendAddress.Query -or $backendAddress.Fragment -or
        $backendAddress.AbsolutePath.TrimEnd('/') -notin @('', '/api/v1')) {
        throw 'Use the backend origin or /api/v1 base without credentials, query strings or endpoint paths.'
    }
    $env:EXPO_PUBLIC_API_URL = $backendAddress.GetLeftPart([UriPartial]::Authority) + '/api/v1'
    if ($backendAddress.Scheme -eq 'https') {
        $ready = Invoke-RestMethod -Uri "$env:EXPO_PUBLIC_API_URL/health/ready" -TimeoutSec 90
        if ($ready.status -ne 'ready') { throw 'The backend database is not ready. APK build stopped.' }
        Write-Output 'PASS: Hosted backend database is ready.'
    }
    if (-not $env:JAVA_HOME) { throw 'Set JAVA_HOME to JDK 21+ (Android Studio bundled JDK is supported by Gradle 9.4).' }
    if (-not $env:ANDROID_HOME) { throw 'Set ANDROID_HOME to your Android SDK directory.' }
    Invoke-BuildTool -Command $nodeCommand -Arguments @('node_modules/expo/bin/cli', 'prebuild', '--platform', 'android', '--no-install', '--no-clean')
    Set-Location -LiteralPath (Join-Path $projectRoot 'apps/mobile/android')
    Invoke-BuildTool -Command '.\gradlew.bat' -Arguments @('assembleRelease', "-PreactNativeArchitectures=$ReactNativeArchitectures", '--max-workers=2', '--no-daemon', '--console=plain')
    New-Item -ItemType Directory -Path (Join-Path $projectRoot 'artifacts') -Force | Out-Null
    $apkPath = Join-Path (Join-Path $projectRoot 'artifacts') $ArtifactName
    Copy-Item -LiteralPath 'app/build/outputs/apk/release/app-release.apk' -Destination $apkPath
    $apkHash = (Get-FileHash -LiteralPath $apkPath -Algorithm SHA256).Hash.ToLowerInvariant()
    [System.IO.File]::WriteAllText("$apkPath.sha256", "$apkHash  $ArtifactName`n", [System.Text.Encoding]::ASCII)
    Write-Output "APK: artifacts/$ArtifactName. This uses the existing development signing key; use EAS production and your release signing identity for store distribution."
} finally {
    Pop-Location
}
