# Run on the release Windows account with PowerShell 7. The key signs
# Folio's update manifest only. No certificate or system trust is installed.
[CmdletBinding()]
param([switch]$Initialize)

$ErrorActionPreference = 'Stop'
if (!$IsWindows) { throw 'Use the Windows release account and PowerShell 7.' }
$project = Split-Path -Parent $PSScriptRoot
$publicFile = Join-Path $project 'update-public.pem'
$keyFolder = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'FolioReleaseKeys'
$keyFile = Join-Path $keyFolder 'update-key.dpapi'
$scope = [Security.Cryptography.DataProtectionScope]::CurrentUser
$rsa = [Security.Cryptography.RSA]::Create(3072)
try {
    if ($Initialize) {
        if ((Test-Path -LiteralPath $publicFile) -or (Test-Path -LiteralPath $keyFile)) {
            throw 'A key already exists. Refusing to replace it.'
        }
        [void][IO.Directory]::CreateDirectory($keyFolder)
        $raw = $rsa.ExportPkcs8PrivateKey()
        try {
            $protected = [Security.Cryptography.ProtectedData]::Protect($raw, $null, $scope)
            $out = [IO.File]::Open($keyFile, [IO.FileMode]::CreateNew)
            try { $out.Write($protected, 0, $protected.Length) } finally { $out.Dispose() }
        } finally { [Array]::Clear($raw, 0, $raw.Length) }
        [IO.File]::WriteAllText($publicFile, $rsa.ExportSubjectPublicKeyInfoPem() + "`n")
        Write-Output 'Created the public verification key and a Windows account-protected release key.'
        return
    }
    $raw = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($keyFile), $null, $scope)
    try {
        $count = 0
        $rsa.ImportPkcs8PrivateKey($raw, [ref]$count)
        if ($count -ne $raw.Length) { throw 'Unexpected key length.' }
    } finally { [Array]::Clear($raw, 0, $raw.Length) }
    if ([IO.File]::ReadAllText($publicFile).Replace("`r",'').Trim() -cne $rsa.ExportSubjectPublicKeyInfoPem().Replace("`r",'').Trim()) {
        throw 'The release key does not match the public key included in Folio.'
    }
    $dist = Join-Path $project 'dist'
    $version = (Get-Content -Raw -LiteralPath (Join-Path $project 'package.json') | ConvertFrom-Json).version
    $assets = foreach ($name in 'Folio-Windows-x64-Setup.exe', 'Folio-Mac-Universal.zip') {
        $file = Get-Item -LiteralPath (Join-Path $dist $name)
        $hash = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
        [ordered]@{name=$name; size=$file.Length; sha256=$hash}
    }
    $manifest = [ordered]@{repo='gavinforsberg/Folio'; version=$version; assets=$assets}
    $payload = [Text.Encoding]::UTF8.GetBytes(($manifest | ConvertTo-Json -Depth 4 -Compress))
    $signature = $rsa.SignData($payload, [Security.Cryptography.HashAlgorithmName]::SHA256, [Security.Cryptography.RSASignaturePadding]::Pkcs1)
    $envelope = [ordered]@{payload=[Convert]::ToBase64String($payload);signature=[Convert]::ToBase64String($signature)}
    [IO.File]::WriteAllText((Join-Path $dist 'Folio-update.json'), ($envelope | ConvertTo-Json -Compress))
    Write-Output "Signed the Folio $version update manifest."
} finally { $rsa.Dispose() }
