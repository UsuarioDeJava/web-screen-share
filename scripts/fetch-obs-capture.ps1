# Arquivos do gancho de captura de jogo do OBS Studio 32.2.2 (GPL-2.0), sem alteração:
# graphics-hook32/64.dll, inject-helper32/64.exe, get-graphics-offsets32/64.exe e a lista
# de compatibilidade do OBS. Vêm do pacote oficial do GitHub, conferidos pelo SHA-256 do
# pacote e de cada arquivo, e pela assinatura digital (os anti-cheats liberam o gancho
# pela assinatura do OBS: nunca alterar, recompilar ou assinar de novo).
# Código-fonte correspondente: https://github.com/obsproject/obs-studio/tree/32.2.2
param([Parameter(Mandatory=$true)][string]$OutputDirectory,[string]$Cache=$env:RUNNER_TEMP)
$ErrorActionPreference='Stop'
$version='32.2.2'
$zipName="OBS-Studio-$version-Windows-x64.zip"
$zipUrl="https://github.com/obsproject/obs-studio/releases/download/$version/$zipName"
$zipHash='4d6e40e3ab155f56b30de517380566a206d74b63cdf5ad49aa596924768f97e1'
$files=[ordered]@{
  'graphics-hook32.dll'='566b095dd1de495a3f0233cb08d75ab3e7d7b184c80e2fc23f23f22ca8558632'
  'graphics-hook64.dll'='49c0ddeac72b130d4f8ae90510219949022c1f992adb48d81a4972f2cd6c2585'
  'inject-helper32.exe'='226da6b414470d17a4b4d368bb55916ab3922b1ae10bb2325ea627f63b1aea71'
  'inject-helper64.exe'='a785ae14b5debae83404942d5ef7a51c83a53c603d6f5a23162d7f52ff96d9ff'
  'get-graphics-offsets32.exe'='4627f12b8295b1ebafd9909dfd0eaa46583e68e8976c8fef76e64122fd2149b6'
  'get-graphics-offsets64.exe'='79ed6d2a983cc93a7ad6b96eb9d0fae21871988a2823cce11d4060ace35753fb'
  'compatibility.json'='2d0b0d8005caef5e823fd9baf9361df473ba264b7be38233e08c1312f9d39f12'
}
New-Item -ItemType Directory -Path $OutputDirectory -Force | Out-Null
$out=(Resolve-Path -LiteralPath $OutputDirectory).Path
# SHA-256 pelo .NET: o Get-FileHash às vezes nem carrega (PowerShell 5 chamado de dentro do 7).
function Hash($path){
  $stream=[IO.File]::OpenRead($path)
  try { $sha=[Security.Cryptography.SHA256]::Create(); try { -join ($sha.ComputeHash($stream) | ForEach-Object { $_.ToString('x2') }) } finally { $sha.Dispose() } } finally { $stream.Dispose() }
}

# Já está tudo aqui e confere: nada a fazer.
$ready=$true
foreach($name in $files.Keys){ $p=Join-Path $out $name; if(-not (Test-Path -LiteralPath $p) -or (Hash $p) -ne $files[$name]){ $ready=$false } }
if($ready -and (Test-Path -LiteralPath (Join-Path $out 'LICENSE-OBS-GPL-2.0.txt'))){ Write-Host "Gancho do OBS $version já presente."; return }

if(-not $Cache){ $Cache=[IO.Path]::GetTempPath() }
$zip=Join-Path $Cache $zipName
if(-not (Test-Path -LiteralPath $zip) -or (Hash $zip) -ne $zipHash){
  Write-Host "Baixando $zipUrl"
  $ProgressPreference='SilentlyContinue'
  Invoke-WebRequest -Uri $zipUrl -OutFile $zip -UseBasicParsing
}
if((Hash $zip) -ne $zipHash){ throw "SHA-256 do pacote do OBS não confere." }

Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive=[IO.Compression.ZipFile]::OpenRead($zip)
try {
  $wanted=@{}
  foreach($name in $files.Keys){ $wanted["data/obs-plugins/win-capture/$name"]=$name }
  $wanted['data/obs-studio/license/gplv2.txt']='LICENSE-OBS-GPL-2.0.txt'
  foreach($entry in $archive.Entries){
    $target=$wanted[$entry.FullName]
    if($target){ [IO.Compression.ZipFileExtensions]::ExtractToFile($entry,(Join-Path $out $target),$true) }
  }
} finally { $archive.Dispose() }

foreach($name in $files.Keys){
  $p=Join-Path $out $name
  if(-not (Test-Path -LiteralPath $p)){ throw "Faltou $name no pacote do OBS." }
  if((Hash $p) -ne $files[$name]){ throw "SHA-256 de $name não confere." }
  if($name -like '*.dll' -or $name -like '*.exe'){
    Import-Module Microsoft.PowerShell.Security -ErrorAction SilentlyContinue
    $signature=Get-AuthenticodeSignature -LiteralPath $p
    if($signature.Status -ne 'Valid'){ throw "Assinatura de $name inválida: $($signature.Status)" }
    Write-Host "$name assinado por: $($signature.SignerCertificate.Subject)"
  }
}
Set-Content -LiteralPath (Join-Path $out 'NOTICE.txt') -Encoding UTF8 -Value @"
Gancho de captura de jogo do OBS Studio $version (https://obsproject.com), sem alteração.
Licença: GNU GPL versão 2 (LICENSE-OBS-GPL-2.0.txt).
Código-fonte correspondente: https://github.com/obsproject/obs-studio/tree/$version
(plugins/win-capture: graphics-hook, inject-helper, get-graphics-offsets).
"@
Write-Host "Gancho do OBS $version pronto em $out"
