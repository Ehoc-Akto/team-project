param([ValidateSet('app', 'installer', 'all')][string]$Stage = 'all')
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$password = ConvertTo-SecureString -String 'byteforge-local' -Force -AsPlainText
$jobs = @()
if ($Stage -in 'app', 'all') { $jobs += @{ File = 'release\Byte AI-win32-x64\Byte AI.exe'; Pfx = 'build\byteforge.pfx' } }
if ($Stage -in 'installer', 'all') { $jobs += @{ File = 'installer-output\Byte AI Installer.exe'; Pfx = 'build\byteai-installer.pfx' } }
foreach ($j in $jobs) {
  $pfx = Join-Path $root $j.Pfx
  if (!(Test-Path $pfx)) { & (Join-Path $PSScriptRoot 'make-cert.ps1') }
  $cert = New-Object System.Security.Cryptography.X509Certificates.X509Certificate2($pfx, $password)
  $t = Join-Path $root $j.File
  if (!(Test-Path $t)) { throw "Missing file: $t" }
  $signed = $false
  try {
    Set-AuthenticodeSignature -FilePath $t -Certificate $cert -HashAlgorithm SHA256 -TimestampServer 'http://timestamp.digicert.com' -ErrorAction Stop | Out-Null
    $signed = $true
  } catch {
    Write-Output ('TIMESTAMP_FALLBACK ' + $_.Exception.Message)
  }
  if (-not $signed) {
    Set-AuthenticodeSignature -FilePath $t -Certificate $cert -HashAlgorithm SHA256 | Out-Null
  }
  $sig = Get-AuthenticodeSignature $t
  Write-Output ('SIGNED ' + $t + ' | status=' + $sig.Status + ' | signer=' + $sig.SignerCertificate.Subject)
}