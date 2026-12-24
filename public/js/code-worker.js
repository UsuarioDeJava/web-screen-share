// Lê os códigos de um quadro (code-lens.js), fora da linha principal: a sala não engasga.
// { warm: true } só carrega o leitor. Recebe { id, frame: ImageBitmap }; responde { id, codes, done } em até duas passadas: o quadro
// como está e, para códigos pequenos, ampliado. A política da página (security-headers.js) só
// deixa WebAssembly rodar neste arquivo.
importScripts('../vendor/zxing/zxing-reader.js');
/* global ZXingWASM */
const LINEAR = ['EANUPC', 'Code128', 'Code39', 'ITF'];
const MATRIX = ['QRCode', 'MicroQRCode', 'RMQRCode', 'DataMatrix', 'Aztec', 'PDF417', 'MicroPDF417', 'MaxiCode'];
const MAX_SIDE = 4096; // ampliado, até aqui
const overrides = { locateFile: (file) => new URL(`../vendor/zxing/${file}`, self.location.href).href };
ZXingWASM.prepareZXingModule({ overrides });

function pixels(frame, scale) {
  const canvas = new OffscreenCanvas(Math.round(frame.width * scale), Math.round(frame.height * scale));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(frame, 0, 0, canvas.width, canvas.height);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}
async function read(frame, scale, formats) {
  const found = await ZXingWASM.readBarcodes(pixels(frame, scale), { formats, tryHarder: true, tryRotate: true, tryInvert: true, tryDownscale: true, minLineCount: 3, maxNumberOfSymbols: 24 });
  return found.filter((r) => r.isValid && r.text).map((r) => {
    const p = r.position;
    return { text: r.text, format: r.format, lineCount: r.lineCount || 0, inverted: Boolean(r.isInverted),
      corners: [p.topLeft, p.topRight, p.bottomRight, p.bottomLeft].map((c) => [c.x / scale, c.y / scale]) };
  });
}
self.onmessage = async ({ data }) => {
  if (data.warm) { ZXingWASM.prepareZXingModule({ overrides, fireImmediately: true }).catch(() => {}); return; }
  const { id, frame } = data;
  try {
    self.postMessage({ id, codes: await read(frame, 1, [...MATRIX, ...LINEAR]) });
    const zoom = Math.min(2, MAX_SIDE / Math.max(frame.width, frame.height));
    self.postMessage({ id, codes: zoom > 1.2 ? await read(frame, zoom, MATRIX) : [], done: true });
  } catch (error) {
    self.postMessage({ id, error: String((error && error.message) || error), done: true });
  } finally { frame.close(); }
};
