param([Parameter(Mandatory=$true)][string]$OutputDirectory,[switch]$TestCadence,[switch]$TestPipe,[switch]$Application,[switch]$GameCapture)
$ErrorActionPreference='Stop'
$framework=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
$metadata=Join-Path $env:WINDIR 'System32\WinMetadata'
$sources=@('wgc-encode-probe.cs','native-capture-policy.cs','wgc-persistent-probe.cs','wgc-live-capture.cs','native-frame-pipe.cs','frame-cadence.cs','encoder-events.cs','wgc-probe.cs','mft-encoder-probe.cs','d3d11-probe-device.cs','codec-probe-controls.cs','gpu-conversion-probe.cs','mft-texture-encode-probe.cs') | ForEach-Object { Join-Path $PSScriptRoot ('..\desktop\native\'+$_) }
New-Item -ItemType Directory -Path $OutputDirectory -Force | Out-Null
$output=Join-Path (Resolve-Path -LiteralPath $OutputDirectory).Path 'wgc-encode-probe.exe'
$references=@('System.Runtime.dll','System.Runtime.WindowsRuntime.dll','System.Runtime.InteropServices.WindowsRuntime.dll','System.Web.Extensions.dll') | ForEach-Object { '/reference:'+(Join-Path $framework $_) }
$references+=@('Windows.Foundation.winmd','Windows.Graphics.winmd') | ForEach-Object { '/reference:'+(Join-Path $metadata $_) }
# O probe de teste (WGC + codificador); o app só leva o worker da captura nativa.
if (-not $Application) {
  & (Join-Path $framework 'csc.exe') /nologo /target:exe /platform:x64 /optimize+ /main:WgcEncodeProbe ('/out:'+$output) $references $sources
  if ($LASTEXITCODE -ne 0) { throw 'Compilação do probe WGC/encoder falhou.' }
  Get-Item -LiteralPath $output | Select-Object FullName,Length
}
# Captura nativa (jogo pelo gancho do OBS, tela e janela pela WGC): o mesmo codificador.
if ($Application -or $GameCapture) {
  $gameOutput=Join-Path (Resolve-Path -LiteralPath $OutputDirectory).Path 'game-capture-worker.exe'
  $gameSources=@($sources)+(@('obs-game-hook.cs','game-compatibility.cs','game-detect.cs','game-capture-source.cs','wgc-capture-source.cs','follow-capture-source.cs','virtual-display.cs','game-capture-worker.cs') | ForEach-Object { Join-Path $PSScriptRoot ('..\desktop\native\'+$_) })
  & (Join-Path $framework 'csc.exe') /nologo /target:exe /platform:x64 /optimize+ /main:GameCaptureWorker ('/out:'+$gameOutput) $references $gameSources
  if ($LASTEXITCODE -ne 0) { throw 'Compilação da captura de jogo falhou.' }
  Get-Item -LiteralPath $gameOutput | Select-Object FullName,Length
}
# A janela da instalação (o instalador abre ela no lugar da janela padrão; build/installer.nsh).
if ($Application) {
  $splashOutput=Join-Path (Resolve-Path -LiteralPath $OutputDirectory).Path 'install-splash.exe'
  $icon=Join-Path $PSScriptRoot '..\desktop\pages\icon.png'
  & (Join-Path $framework 'csc.exe') /nologo /codepage:65001 /target:winexe /platform:anycpu /optimize+ ('/out:'+$splashOutput) /reference:System.Windows.Forms.dll /reference:System.Drawing.dll ('/resource:'+$icon+',icon.png') (Join-Path $PSScriptRoot '..\desktop\native\install-splash.cs')
  if ($LASTEXITCODE -ne 0) { throw 'Compilação da janela da instalação falhou.' }
  Get-Item -LiteralPath $splashOutput | Select-Object FullName,Length
}
if ($TestCadence) {
  $cadenceOutput=Join-Path (Resolve-Path -LiteralPath $OutputDirectory).Path 'frame-cadence-test.exe'
  $cadenceSources=@('frame-cadence.cs','frame-cadence-test.cs') | ForEach-Object { if ($_ -eq 'frame-cadence-test.cs') { Join-Path $PSScriptRoot '..\desktop\test\native\frame-cadence-test.cs' } else { Join-Path $PSScriptRoot ('..\desktop\native\'+$_) } }
  & (Join-Path $framework 'csc.exe') /nologo /target:exe /platform:x64 /optimize+ /main:FrameCadenceTest ('/out:'+$cadenceOutput) $cadenceSources
  if ($LASTEXITCODE -ne 0) { throw 'Compilação do teste de cadência falhou.' }
  & $cadenceOutput
  if ($LASTEXITCODE -ne 0) { throw 'Teste de cadência falhou.' }
}
if ($TestPipe) {
  $pipeOutput=Join-Path (Resolve-Path -LiteralPath $OutputDirectory).Path 'native-pipe-fixture.exe'
  $pipeSources=@('native-frame-pipe.cs','native-pipe-fixture.cs') | ForEach-Object { if ($_ -eq 'native-pipe-fixture.cs') { Join-Path $PSScriptRoot '..\desktop\test\native\native-pipe-fixture.cs' } else { Join-Path $PSScriptRoot ('..\desktop\native\'+$_) } }
  & (Join-Path $framework 'csc.exe') /nologo /target:exe /platform:x64 /optimize+ /main:NativePipeFixture ('/out:'+$pipeOutput) ('/reference:'+(Join-Path $framework 'System.Web.Extensions.dll')) $pipeSources
  if ($LASTEXITCODE -ne 0) { throw 'Compilação do fixture IPC nativo falhou.' }
  & node (Join-Path $PSScriptRoot '..\desktop\test\native-pipe-smoke.cjs') $pipeOutput
  if ($LASTEXITCODE -ne 0) { throw 'Teste IPC nativo falhou.' }
}
