// O atalho "WSS" no Menu Iniciar, ao lado do "Web Screen Share": a pesquisa do Windows acha o
// app pela sigla. É só mais um atalho para o mesmo app; a lista de apps instalados do Windows
// vem do desinstalador, que continua um só.
// O AUMID é outro de propósito: o Iniciar junta os atalhos com o mesmo AUMID e mostraria só
// um. A janela continua com o AUMID do app (com.webscreenshare.desktop), então a barra de
// tarefas e as notificações não mudam.
//   ensureStartAlias({ shell, layout, appData, exists }) -> 'created' | 'updated' | 'ok' | 'skipped'
//   removeStartAlias({ appData, remove }) no desinstalar (gancho do Velopack).
const fs = require('node:fs');
const path = require('node:path');

const ALIAS = 'WSS.lnk';
const MAIN = 'Web Screen Share.lnk';
const ALIAS_AUMID = 'com.webscreenshare.desktop.wss';
const programs = (appData) => path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs');

function ensureStartAlias({ shell, layout, exe = 'Web Screen Share.exe', appData = process.env.APPDATA, exists = fs.existsSync } = {}) {
  if (!shell || !layout || !appData) return 'skipped';
  const dir = programs(appData);
  const alias = path.join(dir, ALIAS);
  // O mesmo destino do atalho principal (o executável da raiz da instalação, que não muda
  // de lugar entre as versões); sem ele, o da raiz ou o da versão atual.
  let main = null;
  try { if (exists(path.join(dir, MAIN))) main = shell.readShortcutLink(path.join(dir, MAIN)); } catch { /* atalho ilegível */ }
  const rootExe = path.join(layout.root, exe);
  const target = main?.target || (exists(rootExe) ? rootExe : layout.exe);
  if (!target) return 'skipped';
  const wanted = {
    target, cwd: main?.cwd || path.dirname(target), args: main?.args || '',
    icon: main?.icon || target, iconIndex: main?.icon ? main.iconIndex || 0 : 0,
    description: 'Web Screen Share', appUserModelId: ALIAS_AUMID,
  };
  let current = null;
  if (exists(alias)) { try { current = shell.readShortcutLink(alias); } catch { /* recria */ } }
  if (current && String(current.target).toLowerCase() === target.toLowerCase() && current.appUserModelId === ALIAS_AUMID) return 'ok';
  try { if (!exists(dir)) fs.mkdirSync(dir, { recursive: true }); } catch { return 'skipped'; }
  const ok = shell.writeShortcutLink(alias, current ? 'replace' : 'create', wanted);
  return ok ? (current ? 'updated' : 'created') : 'skipped';
}

function removeStartAlias({ appData = process.env.APPDATA, remove = (file) => fs.rmSync(file, { force: true }) } = {}) {
  if (!appData) return;
  try { remove(path.join(programs(appData), ALIAS)); } catch { /* já não existe */ }
}

module.exports = { ensureStartAlias, removeStartAlias, ALIAS, ALIAS_AUMID };
