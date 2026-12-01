const path=require('node:path'),{execFileSync}=require('node:child_process');
function build(context){
  const platform=context?.electronPlatformName||process.platform;if(platform!=='win32')return;
  if(context?.arch!==undefined&&context.arch!==1&&context.arch!=='x64')return;
  execFileSync('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',path.join(__dirname,'../scripts/build-wgc-encode-probe.ps1'),'-OutputDirectory',path.join(__dirname,'native/bin'),'-Application'],{windowsHide:true,stdio:'inherit'});
  // Captura de jogo: os arquivos do gancho do OBS (baixados e conferidos, sem alteração).
  // Sem o PSModulePath do PowerShell 7 (quando o build vem dele), o 5 acha os próprios módulos.
  execFileSync('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',path.join(__dirname,'../scripts/fetch-obs-capture.ps1'),'-OutputDirectory',path.join(__dirname,'native/obs-capture')],{windowsHide:true,stdio:'inherit',env:{...process.env,PSModulePath:undefined}});
  // Monitor virtual: o Virtual Display Driver (baixado e conferido, sem alteração).
  execFileSync('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',path.join(__dirname,'../scripts/fetch-virtual-display.ps1'),'-OutputDirectory',path.join(__dirname,'native/vdd')],{windowsHide:true,stdio:'inherit',env:{...process.env,PSModulePath:undefined}});
}
module.exports=build;if(require.main===module)build();
