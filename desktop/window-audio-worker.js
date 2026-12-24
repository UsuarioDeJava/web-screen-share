// Som só do programa da janela transmitida (Windows 10 2004+ / 11): o "loopback por
// processo" do Windows (WASAPI, AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK) pega o que
// aquele programa (e os processos filhos dele) toca, e nada do resto do PC.
//
// Roda num processo separado (filho do app): se algo der errado aqui, o app
// continua e a transmissão fica com o som do PC. Conversa com o app por mensagens:
//   recebe { start: { hwnd } } (o som do programa da janela), { start: { excludePid } } (o som
//   do PC menos o desse processo e dos filhos: a tela sem a voz da sala), { start: { includePid } }
//   (só o som desse processo e dos filhos: o próprio app, para o wallpaper) e { stop: true }
//   manda  { ready: { rate, channels } }, { error: '...' }, { pcm } (PCM 16 bits, estéreo
//   intercalado, em pedaços de ~20 ms) e { reopened: { holes, times } } ou { retry: '...' } quando
//   a captura estraga e é trocada (steady-capture.js)
// Com WSS_FAKE_WINDOW_AUDIO=1 (testes fora do Windows), manda um tom de 440 Hz; com
// WSS_FAKE_WINDOW_AUDIO=error, finge que o Windows recusou.
const { createSteadyCapture } = require('./steady-capture');
const RATE = 48000;
const CHANNELS = 2;
const BYTES_PER_FRAME = CHANNELS * 2;
// Processo Node filho do app (mensagens por process.send). Ainda aceita o parentPort do
// utilityProcess do Electron, se for rodado assim.
const port = process.parentPort || {
  postMessage: (message) => { if (process.connected) process.send(message); },
  on: (name, fn) => process.on(name, (data) => fn({ data })),
};
process.on('disconnect', () => { if (running) running.stop(); process.exit(0); });
let running = null; // { stop() }

function send(message) {
  try { port.postMessage(message); } catch {}
}

// A captura ligada (de open), lida a cada 10 ms e mandada em pedaços de ~20 ms. Se estragar, é
// trocada por uma nova. WSS_AUDIO_REOPEN_MS troca de tempos em tempos (teste no Windows).
async function steady(open, info = {}) {
  let pending = [];
  let pendingBytes = 0;
  let failed = false;
  const capture = createSteadyCapture({
    open,
    onPcm(chunk) { pending.push(chunk); pendingBytes += chunk.length; },
    onReopen: (reopened) => send({ reopened }),
    onRetry: (error) => send({ retry: error.message || String(error) }),
  });
  await capture.start();
  send({ ready: { rate: RATE, channels: CHANNELS, ...info } });
  const timer = setInterval(() => {
    if (failed) return;
    try {
      capture.tick();
      if (pendingBytes < (RATE / 50) * BYTES_PER_FRAME) return;
      send({ pcm: new Uint8Array(Buffer.concat(pending, pendingBytes)) });
      pending = [];
      pendingBytes = 0;
    } catch (err) {
      failed = true;
      send({ error: err.message });
    }
  }, 10);
  const every = Number(process.env.WSS_AUDIO_REOPEN_MS) || 0;
  const forced = every ? setInterval(() => capture.reopen(), every) : null;
  return { stop() { clearInterval(timer); clearInterval(forced); capture.stop(); } };
}

// ---------- tom de teste ----------

// WSS_FAKE_AUDIO_PPM atrasa (negativo) ou adianta o relógio do tom, como uma placa de som de
// verdade contra o relógio do PC. WSS_FAKE_AUDIO_BREAKS=ms: a primeira captura estraga depois
// desse tempo, como a do Windows (20 ms de zeros a cada 200 ms), até ser trocada.
function fakeCapture() {
  const frames = RATE / 50; // 20 ms
  const stepMs = 20 / (1 + (Number(process.env.WSS_FAKE_AUDIO_PPM) || 0) / 1e6);
  const breaks = Number(process.env.WSS_FAKE_AUDIO_BREAKS) || 0;
  const origin = performance.now(); // o mesmo som para todas as capturas
  let opened = 0;
  return steady(async () => {
    const first = (opened += 1) === 1, started = performance.now();
    let sent = Math.floor((started - origin) / stepMs);
    return {
      read() {
        const list = [];
        for (; sent < (performance.now() - origin) / stepMs; sent += 1) {
          const pcm = Buffer.alloc(frames * BYTES_PER_FRAME);
          list.push(pcm);
          if (first && breaks && performance.now() - started > breaks && sent % 10 === 0) continue;
          for (let i = 0; i < frames; i += 1) {
            const v = Math.round(Math.sin((2 * Math.PI * 440 * (sent * frames + i + 0.5)) / RATE) * 0.3 * 32767);
            pcm.writeInt16LE(v, i * 4);
            pcm.writeInt16LE(v, i * 4 + 2);
          }
        }
        return list;
      },
      close() {},
    };
  });
}

// ---------- Windows ----------

const hresult = (hr) => `0x${(hr >>> 0).toString(16).padStart(8, '0')}`;
function guid(text) {
  const h = text.replace(/[{}-]/g, '');
  const b = Buffer.alloc(16);
  b.writeUInt32LE(parseInt(h.slice(0, 8), 16), 0);
  b.writeUInt16LE(parseInt(h.slice(8, 12), 16), 4);
  b.writeUInt16LE(parseInt(h.slice(12, 16), 16), 6);
  Buffer.from(h.slice(16), 'hex').copy(b, 8);
  return b;
}

async function windowsCapture(target) {
  const koffi = require('koffi');
  const PTR = koffi.sizeof('void *');
  const ole32 = koffi.load('ole32.dll');
  const mmdevapi = koffi.load('mmdevapi.dll');
  const user32 = koffi.load('user32.dll');
  const kernel32 = koffi.load('kernel32.dll');
  const CoInitializeEx = ole32.func('__stdcall', 'CoInitializeEx', 'int32', ['void *', 'uint32']);
  const ActivateAudioInterfaceAsync = mmdevapi.func('__stdcall', 'ActivateAudioInterfaceAsync', 'int32', ['str16', 'void *', 'void *', 'void *', koffi.out(koffi.pointer('void *'))]);
  const GetWindowThreadProcessId = user32.func('__stdcall', 'GetWindowThreadProcessId', 'uint32', ['void *', koffi.out(koffi.pointer('uint32'))]);
  const CreateEventW = kernel32.func('__stdcall', 'CreateEventW', 'void *', ['void *', 'int', 'int', 'void *']);
  const CloseHandle = kernel32.func('__stdcall', 'CloseHandle', 'int', ['void *']);

  const IID_IUnknown = guid('00000000-0000-0000-C000-000000000046');
  const IID_IAgileObject = guid('94EA2B94-E9CC-49E0-C0FF-EE64CA8F5B90');
  const IID_CompletionHandler = guid('41D949AB-9862-444A-80F6-C261334DA5EB');
  const IID_IAudioClient = guid('1CB9AD4C-DBFA-4C32-B178-C2F568A703B2');
  const IID_IAudioCaptureClient = guid('C8ADBD64-E71E-48A0-A4DE-185C395CD317');

  // Métodos COM: a função na posição index da tabela do objeto.
  const proto = (name, result, args) => koffi.proto('__stdcall', `WssWa${name}`, result, ['void *', ...args]);
  const P = {
    Release: proto('Release', 'uint32', []),
    GetActivateResult: proto('GetActivateResult', 'int32', [koffi.out(koffi.pointer('int32')), koffi.out(koffi.pointer('void *'))]),
    Initialize: proto('Initialize', 'int32', ['int32', 'uint32', 'int64', 'int64', 'void *', 'void *']),
    SetEventHandle: proto('SetEventHandle', 'int32', ['void *']),
    GetService: proto('GetService', 'int32', ['void *', koffi.out(koffi.pointer('void *'))]),
    Start: proto('Start', 'int32', []),
    Stop: proto('Stop', 'int32', []),
    GetBuffer: proto('GetBuffer', 'int32', [koffi.out(koffi.pointer('void *')), koffi.out(koffi.pointer('uint32')), koffi.out(koffi.pointer('uint32')), 'void *', 'void *']),
    ReleaseBuffer: proto('ReleaseBuffer', 'int32', ['uint32']),
    GetNextPacketSize: proto('GetNextPacketSize', 'int32', [koffi.out(koffi.pointer('uint32'))]),
  };
  const call = (obj, index, type, ...args) => {
    const table = koffi.decode(obj, 'void *');
    return koffi.call(koffi.decode(table, index * PTR, 'void *'), type, obj, ...args);
  };
  // Cópia dos bytes da memória do Windows. Nunca koffi.view: no Node do Electron ela aborta o
  // processo (código 134), porque o Electron não deixa criar memória "externa" no JS.
  const copy = (pointer, length) => koffi.decode(pointer, koffi.array('uint8', length, 'Typed'));
  const check = (hr, what) => {
    if (hr < 0) throw new Error(`${what} (${hresult(hr)})`);
    return hr;
  };

  // O processo dono da janela (o som dele e dos filhos dele), o que fica de fora, ou o próprio
  // processo dado (o app).
  const exclude = Boolean(target.excludePid);
  let pid = exclude ? Number(target.excludePid) : Number(target.includePid) || 0;
  if (!exclude && !pid) {
    const pidOut = [0];
    GetWindowThreadProcessId(BigInt(target.hwnd), pidOut);
    pid = pidOut[0];
    if (!pid) throw new Error('janela não encontrada');
  }
  CoInitializeEx(null, 0); // COINIT_MULTITHREADED (já iniciado também serve)

  // Quem recebe o "pronto" da ativação: um objeto COM mínimo (IUnknown + IAgileObject +
  // IActivateAudioInterfaceCompletionHandler). O Windows chama de outra thread; a koffi
  // traz a chamada pra cá.
  let activated = false;
  const QI = koffi.proto('__stdcall', 'WssWaQI', 'int32', ['void *', 'void *', 'void *']);
  const REF = koffi.proto('__stdcall', 'WssWaRef', 'uint32', ['void *']);
  const DONE = koffi.proto('__stdcall', 'WssWaDone', 'int32', ['void *', 'void *']);
  const callbacks = [
    koffi.register((self, riid, ppv) => {
      const id = Buffer.from(copy(riid, 16));
      const ok = [IID_IUnknown, IID_IAgileObject, IID_CompletionHandler].some((g) => g.equals(id));
      koffi.encode(ppv, 'void *', ok ? self : null);
      return ok ? 0 : -2147467262; // E_NOINTERFACE
    }, koffi.pointer(QI)),
    koffi.register(() => 1, koffi.pointer(REF)),
    koffi.register(() => 1, koffi.pointer(REF)),
    koffi.register(() => { activated = true; return 0; }, koffi.pointer(DONE)),
  ];
  const vtable = koffi.alloc('void *', callbacks.length);
  koffi.encode(vtable, koffi.array('void *', callbacks.length), callbacks);
  const handler = koffi.alloc('void *', 1);
  koffi.encode(handler, 'void *', vtable);

  // PROPVARIANT (VT_BLOB) com AUDIOCLIENT_ACTIVATION_PARAMS: loopback do processo e filhos.
  const params = Buffer.alloc(12);
  params.writeInt32LE(1, 0); // AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK
  params.writeUInt32LE(pid, 4);
  params.writeInt32LE(exclude ? 1 : 0, 8); // PROCESS_LOOPBACK_MODE_EXCLUDE_ / INCLUDE_TARGET_PROCESS_TREE
  const variant = Buffer.alloc(24);
  variant.writeUInt16LE(65, 0); // VT_BLOB
  variant.writeUInt32LE(params.length, 8);

  // PCM 16 bits, 48 kHz, estéreo (o Windows converte o que o programa tocar).
  const format = Buffer.alloc(18);
  format.writeUInt16LE(1, 0); // WAVE_FORMAT_PCM
  format.writeUInt16LE(CHANNELS, 2);
  format.writeUInt32LE(RATE, 4);
  format.writeUInt32LE(RATE * BYTES_PER_FRAME, 8);
  format.writeUInt16LE(BYTES_PER_FRAME, 12);
  format.writeUInt16LE(16, 14);
  const FLAGS = 0x00020000 | 0x00040000 | 0x80000000 | 0x08000000; // LOOPBACK | EVENTCALLBACK | AUTOCONVERTPCM | SRC_DEFAULT_QUALITY

  return steady(async () => {
    activated = false;
    variant.writeBigUInt64LE(koffi.address(params), 16); // aqui: prende params na memória até a próxima troca
    const opOut = [null];
    check(ActivateAudioInterfaceAsync('VAD\\Process_Loopback', IID_IAudioClient, variant, handler, opOut), 'ativar o som do programa');
    const op = opOut[0];
    const started = Date.now();
    while (!activated) {
      if (Date.now() - started > 5000) throw new Error('o Windows não respondeu');
      await new Promise((resolve) => setTimeout(resolve, 15));
    }
    const hrOut = [0];
    const clientOut = [null];
    check(call(op, 3, P.GetActivateResult, hrOut, clientOut), 'resultado da ativação');
    call(op, 2, P.Release);
    check(hrOut[0], 'ativação do som do programa');
    const client = clientOut[0];

    check(call(client, 3, P.Initialize, 0, FLAGS, 2000000, 0, format, null), 'preparar o som do programa'); // 200 ms de folga
    const event = CreateEventW(null, 0, 0, null);
    check(call(client, 13, P.SetEventHandle, event), 'evento do som');
    const captureOut = [null];
    check(call(client, 14, P.GetService, IID_IAudioCaptureClient, captureOut), 'captura do som');
    const capture = captureOut[0];
    check(call(client, 10, P.Start), 'começar o som do programa');
    return {
      read() {
        const list = [];
        for (let guard = 0; guard < 64; guard += 1) {
          const next = [0];
          check(call(capture, 5, P.GetNextPacketSize, next), 'tamanho do pedaço');
          if (!next[0]) break;
          const data = [null];
          const frames = [0];
          const flags = [0];
          const hr = check(call(capture, 3, P.GetBuffer, data, frames, flags, null, null), 'ler o som');
          if (hr !== 0 || !frames[0]) break; // AUDCLNT_S_BUFFER_EMPTY
          const bytes = frames[0] * BYTES_PER_FRAME;
          // AUDCLNT_BUFFERFLAGS_SILENT: o que vem ali não vale, é silêncio.
          list.push(flags[0] & 2 ? Buffer.alloc(bytes) : Buffer.from(copy(data[0], bytes)));
          call(capture, 4, P.ReleaseBuffer, frames[0]);
        }
        return list;
      },
      close() {
        try { call(client, 11, P.Stop); } catch {}
        try { call(capture, 2, P.Release); } catch {}
        try { call(client, 2, P.Release); } catch {}
        try { CloseHandle(event); } catch {}
      },
    };
  }, { pid });
}

// ---------- mensagens do app ----------

port.on('message', async (event) => {
  const msg = event.data || {};
  if (msg.stop) {
    if (running) running.stop();
    running = null;
    process.exit(0);
  }
  if (msg.start && !running) {
    // Nos testes: qual som foi pedido, uma linha por captura.
    if (process.env.WSS_FAKE_AUDIO_LOG) require('fs').appendFileSync(process.env.WSS_FAKE_AUDIO_LOG, `${JSON.stringify(msg.start)}\n`);
    try {
      if (process.env.WSS_FAKE_WINDOW_AUDIO === '1') {
        require('koffi'); // nos testes também: a koffi tem que carregar aqui (inclusive no app empacotado)
        running = await fakeCapture();
      }
      else if (process.env.WSS_FAKE_WINDOW_AUDIO === 'error') throw new Error('teste: o Windows recusou');
      else if (process.platform === 'win32' && /^\d+$/.test(String(msg.start.hwnd))) running = await windowsCapture({ hwnd: String(msg.start.hwnd) });
      else if (process.platform === 'win32' && Number.isSafeInteger(msg.start.excludePid) && msg.start.excludePid > 0) running = await windowsCapture({ excludePid: msg.start.excludePid });
      else if (process.platform === 'win32' && Number.isSafeInteger(msg.start.includePid) && msg.start.includePid > 0) running = await windowsCapture({ includePid: msg.start.includePid });
      else throw new Error('só no Windows');
    } catch (err) {
      send({ error: err.message || String(err) });
    }
  }
});
