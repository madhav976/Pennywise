$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
$expected = '3d0ccf672574db2f0b6a9be45f430cfe4f5c8de0d54a281c51cf8d7633201e99'
$tools = Join-Path $env:ANDROID_HOME 'build-tools\36.0.0'
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Expected a numeric release version' }
$dest = Join-Path (Get-Location) "release\v$version"
if (Test-Path $dest) { throw 'Version already staged. Check the release folder.' }
$apk = 'android\app\build\outputs\apk\release\app-release.apk'
$aab = 'android\app\build\outputs\bundle\release\app-release.aab'
$info = & "$tools\aapt.exe" dump badging $apk
if ($LASTEXITCODE -ne 0 -or $info -match '^application-debuggable' -or !($info -match "^package: name='com\.pennywise\.app' .*versionName='$([regex]::Escape($version))'")) {throw 'Unexpected application ID, version or debug flag'}
$signature = & "$tools\apksigner.bat" verify --verbose --print-certs $apk
if ($LASTEXITCODE -ne 0 -or !($signature -match "^Signer #1 certificate SHA-256 digest: $expected$") -or $signature -match 'CN=Android Debug') { throw 'APK signature mismatch' }
$bundle = & "$env:JAVA_HOME\bin\jarsigner.exe" '-J-Duser.language=en' -verify $aab
if ($LASTEXITCODE -ne 0 -or !($bundle -match 'jar verified\.') -or $bundle -match 'unsigned entries') {throw 'Bundle signature invalid'}
$bundleCert = & "$env:JAVA_HOME\bin\keytool.exe" '-J-Duser.language=en' -printcert -jarfile $aab
if ($LASTEXITCODE -ne 0 -or !(($bundleCert -replace ':','') -match "SHA256\s+$expected")) {throw 'Bundle certificate mismatch'}
$hash = (Get-FileHash -Algorithm SHA256 $apk).Hash.ToLowerInvariant()
$filename = "PennyWise-v$version.apk"
New-Item -ItemType Directory "$dest\github" | Out-Null
Copy-Item $apk "$dest\github\$filename"
Copy-Item $aab "$dest\PennyWise-v$version.aab"
Set-Content -Encoding ascii "$dest\github\SHA256SUMS.txt" "$hash  $filename"
Set-Content -Encoding ascii "$dest\github\certificate.txt" "PennyWise signing certificate SHA-256: $expected"
if ($info[0] -notmatch "versionCode='(\d+)'") { throw 'Missing versionCode' }
$versionCode = [int]$Matches[1]
New-Item -ItemType Directory -Force 'public\downloads' | Out-Null
Copy-Item $apk 'public\downloads\PennyWise.apk' -Force
foreach ($file in "$dest\github\$filename",'public\downloads\PennyWise.apk') {
  if ((Get-FileHash $file).Hash -ne $hash) {throw 'Copy integrity check failed'}
}
[ordered]@{
  version=$version
  versionCode=$versionCode
  size=(Get-Item $apk).Length
  sha256=$hash
  certificate=$expected
} | ConvertTo-Json | Set-Content -Encoding ascii 'distribution\release.json'
Write-Output "Verified and staged $filename. Review the APK and release.json together before publishing."
