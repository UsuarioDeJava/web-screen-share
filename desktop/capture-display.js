// Resolve uma identidade na escolha da fonte. Depois disso, não faz fallback
// para outro monitor: ausência do escolhido significa indisponibilidade.
function resolveCaptureDisplay(choice, displays) {
  if (choice?.kind !== 'screen') return null;
  const id = String(choice.displayId ?? '');
  return displays.find(display => String(display.id) === id) || (!id && displays.length === 1 ? displays[0] : null);
}
function findSelectedDisplay(displayId, displays) {
  if (displayId == null || displayId === '') return null;
  return displays.find(display => String(display.id) === String(displayId)) || null;
}
// Snapshot da geometria do monitor selecionado. Não mantém referências mutáveis
// ao objeto do evento e nunca escolhe outro monitor como fallback.
function snapshotInputDisplay(display) {
  const b = display?.bounds;
  if (!Number.isInteger(display?.id) || display.id < 0 || !b
    || ![b.x, b.y, b.width, b.height].every(Number.isFinite) || b.width <= 0 || b.height <= 0) return null;
  return Object.freeze({ id: display.id, bounds: Object.freeze({ x: b.x, y: b.y, width: b.width, height: b.height }) });
}
// Monitor guardado na configuração (o das marcações do OBS). No Windows, o id do monitor
// vem da numeração das telas (\\.\DISPLAY1, DISPLAY2...), que muda entre uma abertura e
// outra (monitor religado, monitor virtual, placa reiniciada): guarda também o nome, a
// posição e o tamanho, para achar o mesmo monitor quando o id mudar.
function displayMemory(display) {
  const b = display.bounds || {};
  return { id: String(display.id), label: typeof display.label === 'string' ? display.label : '',
    bounds: { x: b.x, y: b.y, width: b.width, height: b.height }, scaleFactor: display.scaleFactor };
}
// saved: o guardado (o id em texto, de antes, ou o de displayMemory). Devolve o monitor ou null.
function findSavedDisplay(saved, displays) {
  if (saved == null || saved === '' || saved === 'off' || !Array.isArray(displays)) return null;
  const memory = typeof saved === 'object' ? saved : { id: String(saved) };
  const byId = displays.find((d) => String(d.id) === String(memory.id));
  if (byId) return byId;
  const b = memory.bounds;
  if (!b) return null;
  const sameBounds = (d) => d.bounds && d.bounds.x === b.x && d.bounds.y === b.y && d.bounds.width === b.width && d.bounds.height === b.height;
  const samePlace = (d) => d.bounds && d.bounds.x === b.x && d.bounds.y === b.y;
  const named = memory.label ? displays.filter((d) => d.label === memory.label) : [];
  // O mesmo nome: se só tem um, é ele (mesmo que tenha mudado de lugar ou de resolução);
  // dois iguais, o que está no mesmo lugar.
  if (named.length === 1) return named[0];
  return named.find(sameBounds) || named.find(samePlace) || displays.find(sameBounds) || displays.find(samePlace) || null;
}
module.exports = { resolveCaptureDisplay, findSelectedDisplay, snapshotInputDisplay, displayMemory, findSavedDisplay };
