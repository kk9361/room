$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$sdkPath = Join-Path $env:LOCALAPPDATA 'Android\Sdk'
$javaPath = 'C:\Program Files\Android\Android Studio\jbr'
$env:JAVA_HOME = $javaPath
$buildTools = Join-Path $sdkPath 'build-tools\37.0.0'
$androidJar = Join-Path $sdkPath 'platforms\android-36\android.jar'
if (-not (Test-Path -LiteralPath $androidJar)) { throw 'Install Android SDK Platform 36 before building the emulator fixture.' }
$fixtureSource = Join-Path $projectRoot 'apps\mobile\tests\upi-fixture'
$fixtureBuild = Join-Path $projectRoot 'artifacts\upi-fixture'
New-Item -ItemType Directory -Path $fixtureBuild -Force | Out-Null
& "$javaPath\bin\javac.exe" --release 8 -classpath $androidJar -d $fixtureBuild "$fixtureSource\MainActivity.java"
if ($LASTEXITCODE -ne 0) { throw 'Fixture Java compilation failed.' }
& "$buildTools\d8.bat" --min-api 24 --lib $androidJar --output $fixtureBuild "$fixtureBuild\com\roommate\upifixture\MainActivity.class"
if ($LASTEXITCODE -ne 0) { throw 'Fixture DEX compilation failed.' }
& "$buildTools\aapt.exe" package -f -M "$fixtureSource\AndroidManifest.xml" -I $androidJar -F "$fixtureBuild\unsigned.apk"
if ($LASTEXITCODE -ne 0) { throw 'Fixture packaging failed.' }
Add-Type -AssemblyName System.IO.Compression.FileSystem
$fixtureArchive = [System.IO.Compression.ZipFile]::Open("$fixtureBuild\unsigned.apk", 'Update')
try { [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($fixtureArchive, "$fixtureBuild\classes.dex", 'classes.dex') | Out-Null } finally { $fixtureArchive.Dispose() }
& "$buildTools\zipalign.exe" -f 4 "$fixtureBuild\unsigned.apk" "$fixtureBuild\aligned.apk"
if ($LASTEXITCODE -ne 0) { throw 'Fixture alignment failed.' }
& "$buildTools\apksigner.bat" sign --ks "$projectRoot\apps\mobile\android\app\debug.keystore" --ks-pass pass:android --key-pass pass:android --out "$fixtureBuild\upi-test-bank.apk" "$fixtureBuild\aligned.apk"
if ($LASTEXITCODE -ne 0) { throw 'Fixture signing failed.' }
Write-Output 'Emulator fixture: artifacts/upi-fixture/upi-test-bank.apk. Never packaged in the production app.'
