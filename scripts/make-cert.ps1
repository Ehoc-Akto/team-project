$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$dir = Join-Path $root 'build'
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$password = ConvertTo-SecureString -String 'byteforge-local' -Force -AsPlainText
$specs = @(
  @{ Subject = 'CN=ByteForge, O=ByteForge, C=RU'; Friendly = 'ByteForge Code Signing'; File = 'byteforge.pfx' },
  @{ Subject = 'CN=Byte AI Installer, O=ByteForge, C=RU'; Friendly = 'Byte AI Installer Code Signing'; File = 'byteai-installer.pfx' }
)
foreach ($s in $specs) {
  $cert = Get-ChildItem Cert:\CurrentUser\My | Where-Object { $_.Subject -eq $s.Subject -and $_.HasPrivateKey } | Select-Object -First 1
  if (-not $cert) {
    $cert = New-SelfSignedCertificate -Type CodeSigningCert -Subject $s.Subject `
      -CertStoreLocation Cert:\CurrentUser\My -KeyUsage DigitalSignature `
      -KeyAlgorithm RSA -KeyLength 2048 -HashAlgorithm SHA256 `
      -FriendlyName $s.Friendly -NotAfter (Get-Date).AddYears(5)
  }
  $pfx = Join-Path $dir $s.File
  Export-PfxCertificate -Cert $cert -FilePath $pfx -Password $password | Out-Null
  Write-Output ('CERT ' + $cert.Thumbprint + ' ' + $cert.Subject)
}