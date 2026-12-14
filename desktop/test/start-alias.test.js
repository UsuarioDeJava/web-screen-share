const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ensureStartAlias, removeStartAlias, ALIAS_AUMID } = require('../start-alias');
const vp = require('../velopack');

// Um "shell" do Electron que grava os atalhos como arquivos e guarda os detalhes.
function fakeShell() {
  const links = new Map();
  return {
    links,
    readShortcutLink(file) { if (!links.has(file)) throw new Error('não existe'); return { ...links.get(file) }; },
    writeShortcutLink(file, operation, options) {
      if (operation === 'create' && fs.existsSync(file)) return false;
      fs.writeFileSync(file, '');
      links.set(file, { ...options });
      return true;
    },
  };
}
function setup(t) {
  const appData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-alias-'));
  t.after(() => fs.rmSync(appData, { recursive: true, force: true }));
  const programs = path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs');
  const root = path.join(appData, 'Local', 'WebScreenShare');
  const layout = { root, current: path.join(root, 'current'), exe: path.join(root, 'current', 'Web Screen Share.exe') };
  return { appData, programs, layout, alias: path.join(programs, 'WSS.lnk'), main: path.join(programs, 'Web Screen Share.lnk') };
}

test('atalho WSS: o mesmo destino do atalho principal, com AUMID próprio', (t) => {
  const { appData, programs, layout, alias, main } = setup(t);
  const shell = fakeShell();
  fs.mkdirSync(programs, { recursive: true });
  const stub = path.join(layout.root, 'Web Screen Share.exe');
  shell.writeShortcutLink(main, 'create', { target: stub, cwd: layout.root, icon: stub, iconIndex: 0, appUserModelId: 'com.webscreenshare.desktop' });
  assert.equal(ensureStartAlias({ shell, layout, appData }), 'created');
  const made = shell.links.get(alias);
  assert.equal(made.target, stub);
  assert.equal(made.cwd, layout.root);
  assert.equal(made.description, 'Web Screen Share');
  assert.equal(made.appUserModelId, ALIAS_AUMID);
  assert.notEqual(made.appUserModelId, 'com.webscreenshare.desktop', 'com o mesmo AUMID o Iniciar mostraria só um');
  assert.equal(ensureStartAlias({ shell, layout, appData }), 'ok', 'na segunda vez não mexe');
  // A instalação mudou de lugar: o atalho acompanha.
  const moved = path.join(appData, 'Outro', 'Web Screen Share.exe');
  shell.links.set(main, { ...shell.links.get(main), target: moved });
  assert.equal(ensureStartAlias({ shell, layout, appData }), 'updated');
  assert.equal(shell.links.get(alias).target, moved);
});

test('atalho WSS: sem o atalho principal, aponta para o app da instalação; fora dela, nada', (t) => {
  const { appData, layout, alias } = setup(t);
  const shell = fakeShell();
  assert.equal(ensureStartAlias({ shell, layout, appData }), 'created', 'cria a pasta do Menu Iniciar se faltar');
  assert.equal(shell.links.get(alias).target, layout.exe);
  assert.equal(ensureStartAlias({ shell, layout: null, appData }), 'skipped');
  assert.equal(ensureStartAlias({ shell: null, layout, appData }), 'skipped');
});

test('desinstalar tira o atalho WSS pelo gancho do Velopack', (t) => {
  const { appData, programs, alias } = setup(t);
  fs.mkdirSync(programs, { recursive: true });
  fs.writeFileSync(alias, '');
  removeStartAlias({ appData });
  assert.equal(fs.existsSync(alias), false);
  removeStartAlias({ appData }); // já não existe: sem erro
  let uninstall = null; let ran = false; let removed = 0;
  const builder = { onBeforeUninstallFastCallback(cb) { uninstall = cb; return this; }, setAutoApplyOnStartup() { return this; }, run() { ran = true; } };
  const quit = vp.runVelopackHooks({ platform: 'win32', argv: ['x', '--veloapp-uninstall', '4.15.1'], env: {}, load: () => ({ VelopackApp: { build: () => builder } }),
    onUninstall: () => { removed += 1; } });
  assert.equal(quit, true);
  assert.equal(ran, true);
  assert.equal(typeof uninstall, 'function');
  uninstall();
  assert.equal(removed, 1);
});
