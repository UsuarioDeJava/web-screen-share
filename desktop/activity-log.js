const { EventEmitter } = require('node:events');
const fs = require('node:fs');

function safeMessage(value) {
  return String(value || '').slice(0, 1600)
    .replace(/([a-z]+:\/\/)[^\s/@]+:[^\s/@]+@/gi, '$1[oculto]@')
    .replace(/([?&](?:token|secret|password|credential|key|auth)=)[^\s&#]+/gi, '$1[oculto]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+\/=-]+/gi, 'Bearer [oculto]')
    .replace(/\b(password|credential|authorization|secret|token)(["']?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;]+)/gi, '$1$2[oculto]');
}

// Com `file`, o log também fica no disco (a cada poucos segundos, e logo depois de um erro):
// se o PC travar e o app for reaberto, a exportação leva junto a sessão anterior.
function readPrevious(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!data || !Array.isArray(data.rows)) return null;
    return { startedAt: String(data.startedAt || ''), savedAt: String(data.savedAt || ''), version: String(data.version || ''),
      closed: data.closed === true, rows: data.rows.filter((row) => row && typeof row.message === 'string').slice(-5000) };
  } catch { return null; }
}

function createActivityLog({ enabled = true, limit = 2000, file = null, version = '', saveDelay = 3000, errorDelay = 250 } = {}) {
  const events = new EventEmitter();
  const startedAt = new Date().toISOString();
  let previous = file ? readPrevious(file) : null;
  let saveTimer = null;
  let saveDue = 0;
  let rows = new Array(limit);
  let start = 0;
  let size = 0;
  let epoch = 0;
  let sequence = 0;
  let omitted = 0;
  let windowAt = Date.now();
  let count = 0;
  const ordered = (offset = 0) => Array.from({ length: size - offset }, (_, i) => ({ ...rows[(start + offset + i) % limit] }));
  const metadata = () => ({ epoch, lastId: sequence, firstId: size ? rows[start].id : sequence + 1, total: size, omitted, enabled, limit });
  function save(closed = false) {
    clearTimeout(saveTimer); saveTimer = null; saveDue = 0;
    if (!file) return;
    try {
      const temporary = `${file}.tmp`;
      fs.writeFileSync(temporary, JSON.stringify({ startedAt, savedAt: new Date().toISOString(), version, closed, rows: enabled ? ordered() : [] }));
      fs.renameSync(temporary, file);
    } catch {}
  }
  function scheduleSave(delay) {
    if (!file) return;
    const due = Date.now() + delay;
    if (saveTimer && saveDue <= due) return;
    clearTimeout(saveTimer);
    saveDue = due;
    saveTimer = setTimeout(() => save(), delay);
    saveTimer.unref?.();
  }
  return {
    add(entry) {
      if (!enabled || !entry || typeof entry.message !== 'string') return;
      if (Date.now() - windowAt >= 1000) { windowAt = Date.now(); count = 0; }
      if (++count > 100) { omitted++; events.emit('change'); return; }
      const row = {
        id: ++sequence, at: new Date().toISOString(),
        level: ['info', 'warn', 'error'].includes(entry.level) ? entry.level : 'info',
        category: ['people', 'stream', 'connection', 'error', 'system'].includes(entry.category) ? entry.category : 'system',
        direction: ['in', 'out', 'local'].includes(entry.direction) ? entry.direction : 'local',
        message: safeMessage(entry.message),
        // A mesma linha sem o que é da pessoa (o nome da janela), para o que vai à administração.
        ...(typeof entry.safe === 'string' ? { safe: safeMessage(entry.safe) } : {}),
      };
      rows[(start + size) % limit] = row;
      if (size < limit) size++;
      else start = (start + 1) % limit;
      scheduleSave(row.level === 'info' ? saveDelay : errorDelay);
      events.emit('change');
    },
    configure(options) {
      enabled = Boolean(options.logging);
      const next = [500, 1000, 2000, 5000].includes(options.logLimit) ? options.logLimit : 2000;
      if (next !== limit) {
        const keep = ordered().slice(-next);
        limit = next; rows = new Array(limit); start = 0; size = keep.length;
        keep.forEach((row, i) => { rows[i] = row; });
        epoch++;
      }
      scheduleSave(saveDelay);
      events.emit('change');
    },
    snapshot() { return { ...metadata(), rows: ordered() }; },
    // O que vai no arquivo exportado: esta sessão e, se houver, a anterior (que pode ter
    // terminado num travamento: `closed` falso).
    exported() {
      return { ...metadata(), startedAt, version, rows: ordered(),
        previous: previous ? { ...previous, rows: previous.rows.map((row) => ({ ...row })) } : null };
    },
    // A sessão anterior não chegou a fechar o app (travou, faltou energia, foi encerrada à força).
    previousEndedAbruptly() { return Boolean(previous && !previous.closed && previous.rows.length); },
    previousSummary() { return previous ? { startedAt: previous.startedAt, savedAt: previous.savedAt, version: previous.version, closed: previous.closed, rows: previous.rows.length } : null; },
    // O app está fechando normalmente.
    close() { save(true); },
    // Grava agora (antes de algo que pode travar o processo: o log normal espera uns segundos).
    flush() { save(); },
    changes(cursor) {
      const first = size ? rows[start].id : sequence + 1;
      const reset = !cursor || cursor.epoch !== epoch || !Number.isSafeInteger(cursor.lastId)
        || cursor.lastId < first - 1 || cursor.lastId > sequence;
      const offset = reset ? 0 : Math.min(size, Math.max(0, cursor.lastId - first + 1));
      return { ...metadata(), reset, rows: ordered(offset) };
    },
    clear() { rows = new Array(limit); start = size = 0; epoch++; omitted = 0; previous = null; save(); events.emit('change'); },
    subscribe(callback) { events.on('change', callback); return () => events.off('change', callback); },
  };
}

module.exports = { createActivityLog, safeMessage };
