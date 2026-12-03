# Empacota o app (dist\win-unpacked do electron-builder) pelo Velopack: Setup.exe, o pacote
# completo (.nupkg), o pacote só com a diferença para a versão anterior (quando ela está na
# pasta de saída) e o releases.win.json que o app lê para saber da versão nova.
# A janela da instalação é a janela de início do app em GIF (desktop/build/splash-gif.cjs).
param(
  [Parameter(Mandatory = $true)][string]$Version,
  [Parameter(Mandatory = $true)][string]$PackDir,
  [Parameter(Mandatory = $true)][string]$OutDir,
  [Parameter(Mandatory = $true)][string]$Splash,
  [string]$Icon = ''
)
$ErrorActionPreference = 'Stop'
$arguments = @(
  'pack',
  '--packId', 'WebScreenShare',
  '--packVersion', $Version,
  '--packDir', $PackDir,
  '--mainExe', 'Web Screen Share.exe',
  '--packTitle', 'Web Screen Share',
  '--packAuthors', 'Web Screen Share',
  '--shortcuts', 'Desktop,StartMenuRoot',
  '--aumid', 'com.webscreenshare.desktop',
  '--channel', 'win',
  '--noPortable',
  '--skipVeloAppCheck',
  '--splashImage', $Splash,
  '--splashProgressColor', 'None',
  '-o', $OutDir
)
if ($Icon -and (Test-Path -LiteralPath $Icon)) { $arguments += @('--icon', $Icon) }
& vpk @arguments
if ($LASTEXITCODE -ne 0) { throw "vpk pack falhou ($LASTEXITCODE)" }
$setup = Join-Path $OutDir 'WebScreenShare-win-Setup.exe'
if (-not (Test-Path -LiteralPath $setup)) { throw 'vpk pack não gerou o Setup' }
if (-not (Test-Path -LiteralPath (Join-Path $OutDir "WebScreenShare-$Version-full.nupkg"))) { throw 'vpk pack não gerou o pacote completo' }
Get-ChildItem -LiteralPath $OutDir | Format-Table Name, Length -AutoSize | Out-String | Write-Host
