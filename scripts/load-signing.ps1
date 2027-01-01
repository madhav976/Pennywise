# Dot-source this script under the Windows account that created the release key.
param([Parameter(Mandatory=$true)][string]$Directory)
$location = (Resolve-Path -LiteralPath $Directory).Path
$env:PENNYWISE_KEYSTORE = Join-Path $location 'PennyWise.p12'
if (!(Test-Path -LiteralPath $env:PENNYWISE_KEYSTORE)) {throw 'Release key missing.'}
Add-Type -AssemblyName System.Security
$encrypted = [IO.File]::ReadAllBytes((Join-Path $location 'password.dpapi'))
$plain = [Security.Cryptography.ProtectedData]::Unprotect($encrypted,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
$env:PENNYWISE_STORE_PASSWORD = [Convert]::ToBase64String($plain)
[Array]::Clear($plain,0,$plain.Length)
$env:PENNYWISE_KEY_PASSWORD = $env:PENNYWISE_STORE_PASSWORD
$env:PENNYWISE_KEY_ALIAS = 'pennywise'
$env:PENNYWISE_CERT_SHA256 = '3d0ccf672574db2f0b6a9be45f430cfe4f5c8de0d54a281c51cf8d7633201e99'
