// Passar de monitor por coordenada: o mouse de quem transmite encostou num lado da tela em
// que está. Se outro monitor está colado nesse lado, naquela altura (ou largura), o mouse
// vai para ele, um pouco para dentro (para não ficar na borda e voltar). Sem vizinho ali,
// nada: como no Windows, o mouse para na borda.
const PROBE = 4; // DIP além da borda
const INSET = 16; // DIP para dentro do monitor vizinho

function inside(b, p) {
  return p.x >= b.x && p.y >= b.y && p.x < b.x + b.width && p.y < b.y + b.height;
}

// displays: [{ id, bounds }] (DIP); point: o mouse agora (DIP); dir: left, right, up ou down.
// Devolve { display, point } ou null.
function crossTarget(displays, point, dir) {
  if (!Array.isArray(displays) || !point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
  const from = displays.find((d) => inside(d.bounds, point));
  if (!from) return null;
  const b = from.bounds;
  const probe = dir === 'right' ? { x: b.x + b.width - 1 + PROBE, y: point.y }
    : dir === 'left' ? { x: b.x - PROBE, y: point.y }
    : dir === 'down' ? { x: point.x, y: b.y + b.height - 1 + PROBE }
    : dir === 'up' ? { x: point.x, y: b.y - PROBE } : null;
  if (!probe) return null;
  const target = displays.find((d) => d !== from && inside(d.bounds, probe));
  if (!target) return null;
  const t = target.bounds;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const inset = (lo, size) => lo + Math.min(INSET, Math.floor((size - 1) / 2));
  const x = dir === 'right' ? inset(t.x, t.width) : dir === 'left' ? t.x + t.width - 1 - (inset(0, t.width))
    : clamp(Math.round(probe.x), t.x, t.x + t.width - 1);
  const y = dir === 'down' ? inset(t.y, t.height) : dir === 'up' ? t.y + t.height - 1 - (inset(0, t.height))
    : clamp(Math.round(probe.y), t.y, t.y + t.height - 1);
  return { display: target, point: { x, y } };
}

module.exports = { crossTarget, PROBE, INSET };
