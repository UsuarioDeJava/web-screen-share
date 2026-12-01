# Monitor virtual do app: o Virtual Display Driver 25.7.23 (MIT), sem alteração: MttVDD.inf,
# MttVDD.dll e mttvdd.cat (assinado). Vem do pacote oficial do GitHub, conferido pelo SHA-256
# do pacote e de cada arquivo. O app instala uma vez (com administrador) e liga o monitor só
# enquanto transmite. Código-fonte: https://github.com/VirtualDrivers/Virtual-Display-Driver/tree/25.7.23
param([Parameter(Mandatory=$true)][string]$OutputDirectory,[string]$Cache=$env:RUNNER_TEMP)
$ErrorActionPreference='Stop'
$version='25.7.23'
$zipName='VirtualDisplayDriver-x86.Driver.Only.zip'
$zipUrl="https://github.com/VirtualDrivers/Virtual-Display-Driver/releases/download/$version/$zipName"
$zipHash='e24210692b442b39af763536330ce78b423f19342b7a7792c26de3944e418b3a'
$licenseUrl="https://raw.githubusercontent.com/VirtualDrivers/Virtual-Display-Driver/$version/LICENSE"
$licenseHash='c2285c867ddc9b88f43b4f8fa2c77a9eec66207166c1217b37353a2ccd62ac03'
$files=[ordered]@{
  'MttVDD.inf'='550d211fe481e74dfe3f9d724ed78be48b3a9113405965d683d9373e8d672f5d'
  'MttVDD.dll'='c9ca837f57a98fbd43bc416a7f535a95843626e7759eaf85cf0cd7ce334dbb05'
  'mttvdd.cat'='08a0093fc9b2e32b287a6f8a77ca4de0a31830d29fc33d2b13a918dc859468f6'
}
New-Item -ItemType Directory -Path $OutputDirectory -Force | Out-Null
$out=(Resolve-Path -LiteralPath $OutputDirectory).Path
function Hash($path){
  $stream=[IO.File]::OpenRead($path)
  try { $sha=[Security.Cryptography.SHA256]::Create(); try { -join ($sha.ComputeHash($stream) | ForEach-Object { $_.ToString('x2') }) } finally { $sha.Dispose() } } finally { $stream.Dispose() }
}

$license=Join-Path $out 'LICENSE-VirtualDisplayDriver.txt'
$ready=(Test-Path -LiteralPath $license) -and (Hash $license) -eq $licenseHash
foreach($name in $files.Keys){ $p=Join-Path $out $name; if(-not (Test-Path -LiteralPath $p) -or (Hash $p) -ne $files[$name]){ $ready=$false } }
if($ready){ Write-Host "Monitor virtual $version já presente."; return }

if(-not $Cache){ $Cache=[IO.Path]::GetTempPath() }
$ProgressPreference='SilentlyContinue'
$zip=Join-Path $Cache "vdd-$version.zip"
if(-not (Test-Path -LiteralPath $zip) -or (Hash $zip) -ne $zipHash){
  Write-Host "Baixando $zipUrl"
  Invoke-WebRequest -Uri $zipUrl -OutFile $zip -UseBasicParsing
}
if((Hash $zip) -ne $zipHash){ throw 'SHA-256 do pacote do monitor virtual não confere.' }
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive=[IO.Compression.ZipFile]::OpenRead($zip)
try {
  foreach($entry in $archive.Entries){
    $name=[IO.Path]::GetFileName($entry.FullName)
    foreach($wanted in $files.Keys){ if($name -ieq $wanted){ [IO.Compression.ZipFileExtensions]::ExtractToFile($entry,(Join-Path $out $wanted),$true) } }
  }
} finally { $archive.Dispose() }
foreach($name in $files.Keys){
  $p=Join-Path $out $name
  if(-not (Test-Path -LiteralPath $p)){ throw "Faltou $name no pacote do monitor virtual." }
  if((Hash $p) -ne $files[$name]){ throw "SHA-256 de $name não confere." }
}
Invoke-WebRequest -Uri $licenseUrl -OutFile $license -UseBasicParsing
if((Hash $license) -ne $licenseHash){ throw 'SHA-256 da licença do monitor virtual não confere.' }
Write-Host "Monitor virtual $version pronto em $out"
