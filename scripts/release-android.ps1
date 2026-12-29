# Run from PowerShell with a protected, backed-up release key and JDK 21.
$ErrorActionPreference = 'Stop'
$env:NEXT_PUBLIC_PENNYWISE_TEST_AUTH = '0'
Set-Location (Split-Path $PSScriptRoot -Parent)
function Invoke-CheckedCommand {
  param([string]$Executable, [string[]]$Arguments)
  & $Executable @Arguments
  if ($LASTEXITCODE -ne 0) { throw "Failed to run $Executable" }
}
foreach ($name in 'JAVA_HOME','ANDROID_HOME','PENNYWISE_KEYSTORE','PENNYWISE_KEY_ALIAS','PENNYWISE_STORE_PASSWORD','PENNYWISE_KEY_PASSWORD','PENNYWISE_CERT_SHA256') {
  if (![Environment]::GetEnvironmentVariable($name)) { throw "Missing $name" }
}
$key = (Resolve-Path -LiteralPath $env:PENNYWISE_KEYSTORE).Path
if ($key.StartsWith((Get-Location).Path + '\',[StringComparison]::OrdinalIgnoreCase)) { throw 'Keep the release key outside this repository.' }
$env:PENNYWISE_KEYSTORE = $key
$expected = $env:PENNYWISE_CERT_SHA256.Replace(':','').ToLowerInvariant()
if ($expected -notmatch '^[0-9a-f]{64}$') { throw 'Invalid signing certificate fingerprint' }
$tools = Join-Path $env:ANDROID_HOME 'build-tools\36.0.0'
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Expected a numeric release version' }
$dest = Join-Path (Get-Location) "release\v$version"
if (Test-Path $dest) { throw 'Version already staged. Check the release folder.' }
Invoke-CheckedCommand npm.cmd @('audit','--omit=dev','--audit-level=high')
Invoke-CheckedCommand npm.cmd @('run','typecheck')
Invoke-CheckedCommand npm.cmd @('test')
Invoke-CheckedCommand npm.cmd @('run','build:capacitor')
Invoke-CheckedCommand '.\node_modules\.bin\cap.cmd' @('sync','android')
Invoke-CheckedCommand '.\android\gradlew.bat' @('-p','android','--no-daemon',':app:assembleRelease',':app:bundleRelease')
$apk = 'android\app\build\outputs\apk\release\app-release.apk'
$aab = 'android\app\build\outputs\bundle\release\app-release.aab'
$info = & "$tools\aapt.exe" dump badging $apk
if ($LASTEXITCODE -ne 0 -or $info -match '^application-debuggable' -or !($info -match "^package: name='com\.pennywise\.app' .*versionName='$([regex]::Escape($version))'")) {throw 'Unexpected application ID, version or debug flag'}
$signature = & "$tools\apksigner.bat" verify --verbose --print-certs $apk
if ($LASTEXITCODE -ne 0 -or !($signature -match "^Signer #1 certificate SHA-256 digest: $expected$") -or $signature -match 'CN=Android Debug') { throw 'APK signature mismatch' }
$bundle = & "$env:JAVA_HOME\bin\jarsigner.exe" -J-Duser.language=en -verify $aab
if ($LASTEXITCODE -ne 0 -or !($bundle -match 'jar verified\.') -or $bundle -match 'unsigned entries') {throw 'Bundle signature invalid'}
$bundleCert = & "$env:JAVA_HOME\bin\keytool.exe" -J-Duser.language=en -printcert -jarfile $aab
if ($LASTEXITCODE -ne 0 -or !(($bundleCert -replace ':','') -match "SHA256\s+$expected")) {throw 'Bundle certificate mismatch'}
$hash = (Get-FileHash -Algorithm SHA256 $apk).Hash.ToLowerInvariant()
$filename = "PennyWise-v$version.apk"
New-Item -ItemType Directory "$dest\github" | Out-Null
Copy-Item -LiteralPath 'Pennywise Website' -Destination "$dest\website" -Recurse
New-Item -ItemType Directory "$dest\website\downloads" | Out-Null
Copy-Item $apk "$dest\github\$filename"
Copy-Item $apk "$dest\website\downloads\$filename"
Copy-Item $aab "$dest\PennyWise-v$version.aab"
foreach ($folder in "$dest\github","$dest\website\downloads") {
  if ((Get-FileHash "$folder\$filename").Hash -ne $hash) {throw 'Copy integrity check failed'}
  Set-Content -Encoding ascii "$folder\SHA256SUMS.txt" "$hash  $filename"
  Set-Content -Encoding ascii "$folder\certificate.txt" "Signing certificate SHA-256 $expected"
}
$json = @{version=$version;sha256=$hash;certificate=$expected} | ConvertTo-Json -Compress
Set-Content -Encoding ascii "$dest\website\release.js" "window.pennywiseRelease = $json;"
Write-Output "Verified and staged in $dest. No uploads performed."
