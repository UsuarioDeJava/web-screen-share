const { test } = require('node:test');
const assert = require('node:assert/strict');
const { normalizePreferences, startupPreferences } = require('../preferences');
const { createActivityLog } = require('../activity-log');
const { validateRoomAction } = require('../room-settings');

test('preferências inválidas não desativam opções por acidente; ambiente sobrescreve só a execução', () => {
  assert.deepEqual(normalizePreferences({ fullscreen: 'bad', hardwareAcceleration: 'false', logLimit: Infinity }), normalizePreferences());
  const saved = normalizePreferences({ fullscreen: 'native', hardwareAcceleration: true });
  const active = startupPreferences(saved, { WSS_BORDERLESS_FULLSCREEN: '1', WSS_DISABLE_HARDWARE_ACCELERATION: '1' });
  assert.equal(active.fullscreen, 'borderless');
  assert.equal(active.hardwareAcceleration, false);
  assert.equal(saved.fullscreen, 'native');
  assert.equal(saved.hardwareAcceleration, true);
});

test('log limita memória, mantém sequência depois de limpar e não grava conteúdo arbitrário', () => {
  const log = createActivityLog({ limit: 2 });
  log.add({ category: 'people', message: 'Ana entrou', payload: { credential: 'não copiar' } });
  log.add({ message: 'B' }); log.add({ message: 'C' });
  const data = log.snapshot();
  assert.deepEqual(data.rows.map((row) => row.message), ['B', 'C']);
  assert.equal('payload' in data.rows[0], false);
  data.rows[0].message = 'mutado';
  assert.equal(log.snapshot().rows[0].message, 'B');
  log.clear(); log.add({ message: 'Depois de limpar' });
  assert.equal(log.snapshot().rows[0].id, 4);
});

test('desativar o registro preserva histórico, bloqueia novos eventos e respeita limite de frequência', () => {
  const log = createActivityLog();
  log.add({ message: 'Antes' });
  log.configure({ logging: false, logLimit: 500 });
  log.add({ message: 'Não registrar' });
  assert.equal(log.snapshot().rows.length, 1);
  log.configure({ logging: true, logLimit: 500 });
  for (let i = 0; i < 150; i++) log.add({ message: String(i) });
  assert.equal(log.snapshot().rows.length, 100);
  assert.equal(log.snapshot().omitted, 51);
});

test('mensagens exportáveis ocultam credenciais em URLs e campos conhecidos', () => {
  const log = createActivityLog();
  log.add({ message: 'https://ana:senha@host/path?token=secreto password=outra Authorization: Bearer abc.def.ghi {"credential": "chave-privada"}' });
  const message = log.snapshot().rows[0].message;
  assert.equal(message.includes('senha'), false);
  assert.equal(message.includes('secreto'), false);
  assert.equal(message.includes('outra'), false);
  assert.equal(message.includes('abc.def.ghi'), false);
  assert.equal(message.includes('chave-privada'), false);
});

test('log entrega somente novos eventos e ressincroniza após perda de histórico ou limpeza', () => {
  const log = createActivityLog({ limit: 2 });
  log.add({ message: 'A' });
  const first = log.changes();
  log.add({ message: 'B' });
  const next = log.changes(first);
  assert.equal(next.reset, false);
  assert.deepEqual(next.rows.map((row) => row.message), ['B']);
  assert.deepEqual(log.changes(next).rows, []);
  log.add({ message: 'C' }); log.add({ message: 'D' });
  assert.equal(log.changes(first).reset, true);
  assert.deepEqual(log.snapshot().rows.map((row) => row.message), ['C', 'D']);
  log.clear();
  const empty = log.changes(next);
  assert.equal(empty.reset, true); assert.equal(empty.total, 0);
  log.add({ message: 'E' });
  assert.deepEqual(log.changes(empty).rows.map((row) => row.message), ['E']);
});

test('ações da sala aceitam só comandos conhecidos e fotos limitadas', () => {
  assert.throws(() => validateRoomAction({ type: 'evaluate', code: 'qualquer código' }));
  assert.throws(() => validateRoomAction({ type: 'color', color: 'url(javascript:bad)' }));
  assert.throws(() => validateRoomAction({ type: 'cursor', field: 'share', enabled: 'false' }));
  assert.throws(() => validateRoomAction({ type: 'photo', mime: 'text/html', data: 'YQ==' }));
  assert.deepEqual(validateRoomAction({ type: 'color', color: '#12AB34', unrelated: 'ignorar' }), { type: 'color', color: '#12ab34', commit: true });
  assert.deepEqual(validateRoomAction({ type: 'color', color: '#12ab34', commit: false }), { type: 'color', color: '#12ab34', commit: false });
  assert.deepEqual(validateRoomAction({ type: 'obs-display', value: 'off' }), { type: 'obs-display', value: 'off' });
  assert.throws(() => validateRoomAction({ type: 'obs-display', value: 'qualquer monitor' }));
  assert.deepEqual(validateRoomAction({ type: 'mic-list', extra: 1 }), { type: 'mic-list' });
  assert.deepEqual(validateRoomAction({ type: 'mic', deviceId: 'abc123' }), { type: 'mic', deviceId: 'abc123' });
  assert.deepEqual(validateRoomAction({ type: 'mic', deviceId: '' }), { type: 'mic', deviceId: '' }, 'o padrão do sistema');
  assert.throws(() => validateRoomAction({ type: 'mic', deviceId: 42 }));
  assert.throws(() => validateRoomAction({ type: 'mic', deviceId: 'x'.repeat(600) }));
  assert.deepEqual(validateRoomAction({ type: 'image-get', which: 'cursor' }), { type: 'image-get', which: 'cursor' });
  assert.throws(() => validateRoomAction({ type: 'image-get', which: '../../etc' }));
});

test('toda opção da sala nas Configurações passa no filtro do app (senão: "Configuração inválida")', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const page = fs.readFileSync(path.join(__dirname, '..', 'pages', 'settings.js'), 'utf8');
  const fields = [.../const PREF_FIELDS = \[([\s\S]*?)\n\];/.exec(page)[1].matchAll(/\['[a-z-]+', '([a-zA-Z]+)', '([a-z]+)'/g)];
  assert.ok(fields.length > 15, `achou as opções (${fields.length})`);
  const filter = /const ROOM_PREFS = \{([\s\S]*?)\n\};/.exec(fs.readFileSync(path.join(__dirname, '..', 'room-settings.js'), 'utf8'))[1];
  const known = new Set([...filter.matchAll(/([a-zA-Z]+): \(v\) =>/g)].map((m) => m[1]));
  assert.deepEqual(fields.map((m) => m[1]).filter((key) => !known.has(key)), []);
  for (const [, key, kind] of fields) {
    if (kind !== 'check') continue;
    for (const on of [true, false]) assert.deepEqual(validateRoomAction({ type: 'prefs-set', prefs: { [key]: on } }), { type: 'prefs-set', prefs: { [key]: on } });
  }
});

test('toda ação que as Configurações mandam passa no filtro do app (senão: "Configuração inválida")', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const page = fs.readFileSync(path.join(__dirname, '..', 'pages', 'settings.js'), 'utf8');
  const filter = fs.readFileSync(path.join(__dirname, '..', 'room-settings.js'), 'utf8').split('function validateRoomAction')[1];
  const sent = new Set([...page.matchAll(/roomAction\(\{\s*type:\s*'([a-z-]+)'/g)].map((m) => m[1]));
  const known = new Set([...filter.matchAll(/value\.type === '([a-z-]+)'/g)].map((m) => m[1]));
  for (const list of filter.matchAll(/\[([^\]]+)\]\.includes\(value\.type\)/g)) for (const t of list[1].matchAll(/'([a-z-]+)'/g)) known.add(t[1]);
  assert.ok(sent.size > 10, `achou as ações (${[...sent]})`);
  assert.deepEqual([...sent].filter((type) => !known.has(type)), []);
  assert.deepEqual(validateRoomAction({ type: 'now-playing-place', place: 'float' }), { type: 'now-playing-place', place: 'float' });
  // Cada lugar da lista "Tocando agora" passa no filtro (e é o mesmo da sala).
  const html = fs.readFileSync(path.join(__dirname, '..', 'pages', 'settings.html'), 'utf8');
  const select = /<select id="now-playing-place"[^>]*>([\s\S]*?)<\/select>/.exec(html)[1];
  const places = [...select.matchAll(/value="([a-z]+)"/g)].map((m) => m[1]);
  assert.ok(places.length >= 5, `achou os lugares (${places})`);
  for (const place of places) assert.deepEqual(validateRoomAction({ type: 'now-playing-place', place }), { type: 'now-playing-place', place });
  const room = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'js', 'app.js'), 'utf8');
  const roomPlaces = /const NP_PLACES = \[([^\]]+)\]/.exec(room)[1].match(/[a-z]+/g);
  assert.deepEqual([...roomPlaces].sort(), [...places].sort());
  assert.throws(() => validateRoomAction({ type: 'now-playing-place', place: 'meio' }), /^Error: Configuração inválida\.$/);
  assert.throws(() => validateRoomAction({ type: 'photo', mime: 'text/html', data: 'YQ==' }), /Fotos devem ser/);
});

test('log salvo no disco: a sessão seguinte exporta a anterior e sabe se ela travou', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-log-'));
  const file = path.join(dir, 'activity-log.json');
  try {
    const first = createActivityLog({ file, version: '3.3.2', saveDelay: 5, errorDelay: 1 });
    first.add({ message: 'Assistindo', level: 'info' });
    first.add({ message: 'Processo GPU caiu', level: 'error', category: 'error' });
    await new Promise((resolve) => setTimeout(resolve, 30));
    // Sem fechar (o PC travou): a próxima abertura acha a sessão sem `closed`.
    const second = createActivityLog({ file, version: '3.3.2' });
    assert.equal(second.previousEndedAbruptly(), true);
    const exported = second.exported();
    assert.deepEqual(exported.previous.rows.map((row) => row.message), ['Assistindo', 'Processo GPU caiu']);
    assert.equal(exported.previous.closed, false);
    assert.deepEqual(exported.rows, []);
    second.add({ message: 'Abriu de novo' });
    second.close();
    const third = createActivityLog({ file });
    assert.equal(third.previousEndedAbruptly(), false);
    assert.deepEqual(third.exported().previous.rows.map((row) => row.message), ['Abriu de novo']);
    third.clear();
    assert.equal(third.exported().previous, null);
    // Arquivo estragado não impede o app de abrir.
    fs.writeFileSync(file, '{ quebrado');
    assert.equal(createActivityLog({ file }).exported().previous, null);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('uso do app no log: junta processos por tipo e registra na hora quando pedido', () => {
  const { summarize, createHealthLog, describeGpu } = require('../health-log');
  const usage = summarize([
    { type: 'GPU', cpu: { percentCPUUsage: 12.4 }, memory: { workingSetSize: 350 * 1024 } },
    { type: 'Tab', cpu: { percentCPUUsage: 3 }, memory: { workingSetSize: 200 * 1024 } },
    { type: 'Tab', cpu: { percentCPUUsage: 5 }, memory: { workingSetSize: 220 * 1024 } },
    { type: 'Utility', serviceName: 'audio.mojom.AudioService', cpu: { percentCPUUsage: 1 }, memory: { workingSetSize: 30 * 1024 } },
  ]);
  assert.equal(usage.text, 'interface (2) 8% · 420 MB; GPU 12% · 350 MB; AudioService 1% · 30 MB');
  assert.equal(usage.total, 800);
  assert.match(describeGpu({ gpuDevice: [{ vendorId: 0x1002, deviceId: 0x744c, driverVersion: '32.0.1', active: true }] }, { video_decode: 'enabled' }),
    /^Placa de vídeo: AMD 0x744c, driver 32\.0\.1 \(em uso\) · decodificação enabled/);
  const lines = [];
  let clock = 1000;
  const app = { getAppMetrics: () => [{ type: 'GPU', cpu: { percentCPUUsage: 1 }, memory: { workingSetSize: 1024 } }] };
  const health = createHealthLog({ app, log: (category, message, level) => lines.push({ message, level }), now: () => clock });
  health.now('Com a interface sem responder');
  assert.match(lines[0].message, /^Com a interface sem responder\. Uso do app: GPU 1% · 1 MB; total 1 MB · PC com/);
  assert.equal(lines[0].level, 'warn');
});

test('uso do app no log: o relógio do app atrasado vira uma linha (o PC travou)', async () => {
  const { createHealthLog } = require('../health-log');
  const lines = [];
  const app = { getAppMetrics: () => [], getGPUFeatureStatus: () => ({ video_decode: 'enabled' }), getGPUInfo: async () => ({ gpuDevice: [] }) };
  const health = createHealthLog({ app, log: (category, message) => lines.push(message), tick: 10, stallAfter: 80 });
  await health.start();
  try {
    await new Promise((resolve) => setTimeout(resolve, 30));
    const until = Date.now() + 150;
    while (Date.now() < until); // o processo parado
    await new Promise((resolve) => setTimeout(resolve, 40));
  } finally { health.stop(); }
  assert.match(lines[0], /^Placa de vídeo: não informada · decodificação enabled/);
  assert.ok(lines.some((line) => /^O app ficou 0,\d s sem conseguir rodar\. Uso do app: ; total 0 MB/.test(line)), lines.join('\n'));
});

test('moldura personalizada: o filtro do app aceita PNG, WebP e GIF até 10 MB', () => {
  const data = Buffer.from('imagem').toString('base64');
  assert.deepEqual(validateRoomAction({ type: 'frame-image', data, mime: 'image/png', name: 'moldura.png' }), { type: 'frame-image', data, mime: 'image/png', name: 'moldura.png' });
  assert.deepEqual(validateRoomAction({ type: 'frame-image-remove', extra: 1 }), { type: 'frame-image-remove' });
  assert.throws(() => validateRoomAction({ type: 'frame-image', data, mime: 'image/jpeg' }), /PNG, WebP ou GIF/);
  assert.throws(() => validateRoomAction({ type: 'frame-image', data: 'não é base64!', mime: 'image/png' }), /PNG, WebP ou GIF/);
  assert.throws(() => validateRoomAction({ type: 'frame-image', data: 'A'.repeat(13981020), mime: 'image/gif' }), /até 10 MB/);
});

test('opções da sala e sons: só chaves e valores conhecidos', () => {
  assert.deepEqual(validateRoomAction({ type: 'prefs-set', prefs: { echo: false, camera: '1080p', gamepadLimit: 2 } }),
    { type: 'prefs-set', prefs: { echo: false, camera: '1080p', gamepadLimit: 2 } });
  assert.throws(() => validateRoomAction({ type: 'prefs-set', prefs: { camera: '4k' } }));
  assert.throws(() => validateRoomAction({ type: 'prefs-set', prefs: { gamepadLimit: 5 } }));
  assert.throws(() => validateRoomAction({ type: 'prefs-set', prefs: { qualquer: true } }));
  assert.throws(() => validateRoomAction({ type: 'prefs-set', prefs: {} }));
  assert.deepEqual(validateRoomAction({ type: 'sounds-set', change: { volume: 0.4, events: { join: false, leave: false } } }),
    { type: 'sounds-set', change: { volume: 0.4, events: { join: false, leave: false } } });
  assert.throws(() => validateRoomAction({ type: 'sounds-set', change: { volume: 2 } }));
  assert.throws(() => validateRoomAction({ type: 'sounds-set', change: { events: { explosao: true } } }));
  assert.deepEqual(validateRoomAction({ type: 'notify-set', key: 'messages', on: true }), { type: 'notify-set', key: 'messages', on: true });
  assert.deepEqual(validateRoomAction({ type: 'notify-set', key: 'preview', on: false }), { type: 'notify-set', key: 'preview', on: false });
  assert.throws(() => validateRoomAction({ type: 'notify-set', key: 'tudo', on: true }));
});

test('opções da sala: o app aceita os valores da tela e recusa o resto', () => {
  const { STREAM, CHAT } = require('../shared/emoji');
  const ok = (prefs) => assert.deepEqual(validateRoomAction({ type: 'prefs-set', prefs }), { type: 'prefs-set', prefs });
  const no = (prefs) => assert.throws(() => validateRoomAction({ type: 'prefs-set', prefs }), undefined, JSON.stringify(prefs));
  for (const v of [{ clock: '12' }, { fsHide: 2.5 }, { fsHide: 0 }, { chatPeek: 0 }, { chatLeave: 0.3 }, { micVolume: 200 }, { voiceVolume: 0 }, { cameraFps: 60 }, { outputStreams: 'same' }, { dnd: 'game' },
    { noticeAt: 'bottom-left', noticeTime: 'long' }, { watchVolume: 5 }, { clipToast: 'off' }, { fileName: 'game-date' }, { clipSpace: 500 }, { jpgQuality: 80 }, { reactEmojis: [...STREAM].reverse() }, { chatEmojis: [...CHAT] }]) ok(v);
  for (const v of [{ clock: 12 }, { fsHide: 3 }, { chatPeek: -1 }, { micVolume: 0 }, { micVolume: 201 }, { voiceVolume: 50.5 }, { cameraFps: 120 }, { dnd: true }, { noticeAt: 'off' }, { watchVolume: 0 }, { clipToast: 'meio' },
    { fileName: '../x' }, { clipSpace: 3 }, { jpgQuality: 1 }, { reactEmojis: ['a', 'b', 'c', 'd', 'e', 'f'] }, { reactEmojis: STREAM.slice(1) }, { chatEmojis: [...STREAM] }, { outra: true }]) no(v);
});
