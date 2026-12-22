// Monitor virtual (Windows): um monitor de mentira que a pessoa transmite. O driver (Virtual
// Display Driver, MIT, em native/vdd) é instalado uma vez, com permissão de administrador. Ao
// transmitir, o monitor liga na área de trabalho na resolução escolhida (à direita das telas);
// ao parar, desliga. Quem faz é o worker nativo (game-capture-worker.exe --vdisplay ...).
require('./shared/i18n'); // __ e __n (textos traduzidos)
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

// O que dá pra escolher (o mesmo que vai no arquivo do driver: native/virtual-display.cs).
const RESOLUTIONS = [
  [1280, 720], [1366, 768], [1600, 900], [1920, 1080], [1920, 1200], [2560, 1080],
  [2560, 1440], [2560, 1600], [3440, 1440], [3840, 2160]];
const RATES = [30, 60, 75, 90, 100, 120, 144, 165, 240];
const DEFAULT_MODE = { width: 1920, height: 1080, refresh: 60 };

function cleanMode(value) {
  const width = Number(value?.width), height = Number(value?.height), refresh = Number(value?.refresh);
  if (!RESOLUTIONS.some(([w, h]) => w === width && h === height) || !RATES.includes(refresh)) return null;
  return { width, height, refresh };
}

const unpacked = (p) => p.replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep);
const powershell = () => path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');

// Instala como administrador (um pedido do Windows, "Sim/Não"): o worker cria o aparelho e
// instala o driver; a resposta vem num arquivo (o processo elevado não tem saída pra cá).
// Reinstalar (WSS_VD_COMMAND=reinstall): remove o aparelho e instala de novo.
const INSTALL = `
$ErrorActionPreference = 'Stop'
try {
  try { $p = Start-Process -FilePath $env:WSS_VD_WORKER -ArgumentList @('--vdisplay',$env:WSS_VD_COMMAND,('"' + $env:WSS_VD_DRIVER + '"'),('"' + $env:WSS_VD_RESULT + '"')) -Verb RunAs -WindowStyle Hidden -Wait -PassThru }
  catch { Write-Output 'CANCELLED'; exit 0 }
  Write-Output ('EXIT:' + $p.ExitCode)
} catch { Write-Output ('FAILED:' + $_.Exception.Message); exit 1 }
`;

function createVirtualDisplay({ executable = unpacked(path.join(__dirname, 'native/bin/game-capture-worker.exe')),
  driverDir = unpacked(path.join(__dirname, 'native/vdd')), log = () => {}, platform = process.platform,
  fake = process.env.WSS_FAKE_VDISPLAY === '1', fakeBounds = () => null } = {}) {
  // Testes (Linux): monitor virtual de mentira. "Liga" na área da tela principal.
  const fakeState = { installed: false, attached: false, mode: null };

  function available() {
    if (fake) return true;
    return platform === 'win32' && fs.existsSync(executable) && fs.existsSync(path.join(driverDir, 'MttVDD.inf'))
      && fs.existsSync(path.join(driverDir, 'MttVDD.dll')) && fs.existsSync(path.join(driverDir, 'mttvdd.cat'));
  }

  async function run(args, timeout = 20000) {
    if (fake) {
      const [command, w, h, r] = args;
      if (command === 'status') return { ok: true, installed: fakeState.installed, ready: fakeState.installed, attached: fakeState.attached, ...(fakeState.attached ? fakeState.mode : {}) };
      if (command === 'on') {
        if (!fakeState.installed) return { ok: false, error: __('O monitor virtual não está instalado.') };
        const b = fakeBounds() || { x: 0, y: 0 };
        fakeState.attached = true;
        fakeState.mode = { left: b.x, top: b.y, width: Number(w), height: Number(h), refresh: Number(r) };
        return { ok: true, installed: true, ready: true, attached: true, ...fakeState.mode };
      }
      if (command === 'off') { fakeState.attached = false; return { ok: true, attached: false }; }
      return { ok: false, error: 'comando' }; // i18n-ok
    }
    const { stdout } = await promisify(execFile)(executable, ['--vdisplay', ...args.map(String)], { windowsHide: true, timeout })
      .catch((error) => ({ stdout: error.stdout || '' }));
    const line = String(stdout || '').trim().split('\n').at(-1) || '';
    try { return JSON.parse(line); } catch { return { ok: false, error: __('O monitor virtual não respondeu.') }; }
  }

  const status = () => run(['status']);

  // Uma instalação por vez: quem pedir no meio (a transmissão, o botão) espera a mesma.
  let installing = null;
  function install({ repair = false } = {}) {
    if (!installing) installing = runInstall(repair).finally(() => { installing = null; });
    return installing;
  }
  async function runInstall(repair) {
    if (fake) {
      await new Promise((r) => setTimeout(r, 300));
      fakeState.installed = true; fakeState.attached = false;
      log(repair ? __('Monitor virtual: reinstalação.') : __('Monitor virtual: instalação.'));
      return { ok: true, ready: true };
    }
    const result = path.join(os.tmpdir(), `wss-vdisplay-${crypto.randomUUID()}.json`);
    const env = { ...process.env, WSS_VD_WORKER: executable, WSS_VD_DRIVER: driverDir, WSS_VD_RESULT: result, WSS_VD_COMMAND: repair ? 'reinstall' : 'install' };
    for (const key of Object.keys(env)) if (key.toLowerCase() === 'psmodulepath') delete env[key];
    let stdout = '';
    try {
      ({ stdout } = await promisify(execFile)(powershell(), ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(INSTALL, 'utf16le').toString('base64')],
        { env, windowsHide: true, timeout: 600000 }));
    } catch (error) {
      throw new Error(error.stdout?.match(/FAILED:(.+)/)?.[1]?.trim() || __('O Windows não concluiu a instalação do monitor virtual.'));
    }
    if (/^CANCELLED$/m.test(stdout)) throw new Error(__('Instalação do monitor virtual cancelada.'));
    let answer = null;
    try { answer = JSON.parse(fs.readFileSync(result, 'utf8')); } catch {}
    try { fs.rmSync(result, { force: true }); } catch {}
    log(`${repair ? __('Monitor virtual: reinstalação.') : __('Monitor virtual: instalação.')} ${JSON.stringify(answer || stdout.trim()).slice(0, 600)}`);
    if (!answer) throw new Error(__('A instalação do monitor virtual não respondeu.'));
    if (!answer.ok) throw new Error(answer.error || __('O monitor virtual não instalou.'));
    if (answer.reboot && !answer.ready) throw new Error(__('Reinicie o computador para terminar de instalar o monitor virtual.'));
    return answer;
  }

  // Liga (instalando antes, se precisar). say(texto): avisos pra sala.
  async function on(mode, say = () => {}) {
    const wanted = cleanMode(mode) || DEFAULT_MODE;
    let now = await status();
    if (!now.installed || !now.ready) {
      say(__('Instalando o monitor virtual. Confirme o aviso do Windows.'));
      await install();
      now = await status();
      if (!now.ready) throw new Error(__('O monitor virtual foi instalado, mas não ligou. Reinicie o computador e tente de novo.'));
    }
    const result = await run(['on', wanted.width, wanted.height, wanted.refresh]);
    log(`Monitor virtual: ligar ${wanted.width}x${wanted.height}@${wanted.refresh} -> ${JSON.stringify(result).slice(0, 400)}`);
    if (!result.ok) throw new Error(result.error || __('O Windows não ligou o monitor virtual.'));
    return result;
  }

  async function off() {
    const result = await run(['off']);
    log(`Monitor virtual: desligar -> ${JSON.stringify(result).slice(0, 300)}`);
    return result;
  }

  // Ao fechar o app (não dá pra esperar uma promessa).
  function offSync() {
    if (fake) { fakeState.attached = false; return; }
    require('node:child_process').execFileSync(executable, ['--vdisplay', 'off'], { windowsHide: true, timeout: 4000, stdio: 'ignore' });
  }

  return { available, status, install, on, off, offSync };
}

module.exports = { createVirtualDisplay, RESOLUTIONS, RATES, DEFAULT_MODE, cleanMode };
