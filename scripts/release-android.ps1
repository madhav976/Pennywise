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
Invoke-CheckedCommand npm.cmd @('run','build:capacitor')
Invoke-CheckedCommand '.\node_modules\.bin\cap.cmd' @('sync','android')
Invoke-CheckedCommand '.\android\gradlew.bat' @('-p','android','--no-daemon',':app:assembleRelease',':app:bundleRelease')
& .\scripts\stage-android.ps1
Invoke-CheckedCommand npm.cmd @('test')
