// O que cada código lido numa transmissão é, e o que dá para fazer com ele (code-lens.js).
//   WssCodeActions.parse(texto, formato) ->
//     { kind, title, detail, primary: ação, extra: [ação] }
//   ação: { type: 'open', href, label } | { type: 'copy', text, label } | { type: 'save', name, mime, text, label }
//     | { type: 'watch' | 'queue', url, label } (um vídeo do YouTube)
// Só abre endereço http(s), e-mail e telefone: outro esquema (steam:, file:...) só copia.
if (typeof __ === 'undefined' && typeof require === 'function') require('../../desktop/shared/i18n.js');
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WssCodeActions = api;
}(typeof self !== 'undefined' ? self : this, () => {
  const copy = (text, label) => ({ type: 'copy', text, label });
  const open = (href, label) => ({ type: 'open', href, label });
  const line = (text) => String(text || '').replace(/\s+/g, ' ').trim();
  const isBarcode = (format) => /^(EAN|UPC|ISBN)/.test(format);

  // ---------- YouTube: assistir na sala ou pôr na fila (code-lens.js faz os dois) ----------
  const yt = () => (typeof WssYouTubeLink !== 'undefined' ? WssYouTubeLink : typeof require === 'function' ? require('./youtube-link') : null);
  function youtube(text) {
    const video = yt()?.link(text);
    if (!video) return null;
    return { kind: 'youtube', title: 'YouTube', detail: video.url.replace('https://', ''), primary: { type: 'watch', url: video.url, label: __('Assistir agora') },
      extra: [{ type: 'queue', url: video.url, label: __('Adicionar à fila') }, open(video.url, __('Abrir link')), copy(video.url, __('Copiar link'))] };
  }

  // ---------- links ----------
  function link(text) {
    let raw = text.trim();
    if (/^www\.[^\s/]+\.[^\s]+$/i.test(raw) || /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,24}\/\S*$/i.test(raw)) raw = `https://${raw}`;
    if (!/^https?:\/\/\S+$/i.test(raw)) return null;
    let url;
    try { url = new URL(raw); } catch { return null; }
    if (!url.hostname) return null;
    // O domínio de verdade em destaque: num QR, o começo do endereço engana (banco.com@outro.com).
    let rest = `${url.pathname}${url.search}${url.hash}`;
    try { rest = decodeURI(rest); } catch { /* fica codificado */ }
    return { kind: 'link', title: url.host.replace(/^www\./, ''), detail: rest === '/' ? '' : rest,
      primary: open(url.href, __('Abrir link')), extra: [copy(url.href, __('Copiar link'))] };
  }

  // ---------- Wi-Fi: WIFI:T:WPA;S:rede;P:senha;; ----------
  // Campos "CHAVE:valor;" com \ antes de ; , : " e \.
  function fields(body) {
    const out = {};
    for (const part of body.match(/(?:\\.|[^;\\])+/g) || []) {
      const at = part.indexOf(':');
      if (at < 1) continue;
      const key = part.slice(0, at).toUpperCase();
      const value = part.slice(at + 1).replace(/\\([\\;,:"])/g, '$1');
      if (!(key in out)) out[key] = value;
    }
    return out;
  }
  function wifi(text) {
    const m = /^WIFI:([\s\S]*)$/i.exec(text);
    if (!m) return null;
    const f = fields(m[1]);
    if (!f.S) return null;
    const open_ = !f.P || /^nopass$/i.test(f.T || '');
    return { kind: 'wifi', title: f.S, detail: __('Rede Wi-Fi'),
      primary: open_ ? copy(f.S, __('Copiar nome da rede')) : copy(f.P, __('Copiar senha do Wi-Fi')),
      extra: open_ ? [] : [copy(f.S, __('Copiar nome da rede'))] };
  }

  // ---------- Pix e outros pagamentos por QR (EMV): campos ID + tamanho + valor ----------
  function tlv(text) {
    const out = {};
    for (let i = 0; i < text.length;) {
      const id = text.slice(i, i + 2), n = Number(text.slice(i + 2, i + 4));
      if (!/^\d\d$/.test(id) || !Number.isInteger(n) || i + 4 + n > text.length) return null;
      out[id] = text.slice(i + 4, i + 4 + n);
      i += 4 + n;
    }
    return out;
  }
  function pix(text) {
    const raw = text.trim();
    if (!/^000201/.test(raw)) return null;
    const f = tlv(raw);
    if (!f || !f['63']) return null;
    const isPix = Object.entries(f).some(([id, v]) => id >= '26' && id <= '51' && /br\.gov\.bcb\.pix/i.test(v));
    const amount = Number(f['54']);
    const money = f['54'] && Number.isFinite(amount) && f['53'] === '986' ? new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(amount) : '';
    return { kind: 'pix', title: [isPix ? 'Pix' : __('Pagamento'), line(f['59'])].filter(Boolean).join(' · '), detail: [money, line(f['60'])].filter(Boolean).join(' · '),
      primary: copy(raw, isPix ? __('Copiar código Pix') : __('Copiar código')), extra: [] };
  }

  // ---------- boleto: 44 números no código de barras -> a linha digitável ----------
  const mod10 = (digits) => {
    let sum = 0;
    [...digits].reverse().forEach((d, i) => { const x = Number(d) * (i % 2 ? 1 : 2); sum += x > 9 ? x - 9 : x; });
    return (10 - (sum % 10)) % 10;
  };
  const mod11 = (digits) => {
    let sum = 0;
    [...digits].reverse().forEach((d, i) => { sum += Number(d) * (2 + (i % 8)); });
    return sum % 11;
  };
  function boleto(text, format) {
    const n = text.trim();
    if (!/^ITF/.test(format) || !/^\d{44}$/.test(n)) return null;
    let digits, value;
    if (n[0] === '8') { // conta de luz, água, imposto
      const check = /[67]/.test(n[2]) ? mod10 : (d) => { const r = mod11(d); return r < 2 ? 0 : 11 - r; };
      if (check(n.slice(0, 3) + n.slice(4)) !== Number(n[3])) return null;
      digits = [0, 11, 22, 33].map((at) => { const block = n.slice(at, at + 11); return `${block}-${check(block)}`; }).join(' ');
      value = /[68]/.test(n[2]) ? Number(n.slice(4, 15)) / 100 : 0;
    } else {
      const r = 11 - mod11(n.slice(0, 4) + n.slice(5));
      if ((r > 9 ? 1 : r) !== Number(n[4])) return null;
      const free = n.slice(19);
      const block = (d) => { const all = d + mod10(d); return `${all.slice(0, 5)}.${all.slice(5)}`; };
      digits = [block(n.slice(0, 4) + free.slice(0, 5)), block(free.slice(5, 15)), block(free.slice(15, 25)), n[4], n.slice(5, 19)].join(' ');
      value = Number(n.slice(9, 19)) / 100;
    }
    return { kind: 'pix', title: __('Boleto'), detail: value ? new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value) : digits,
      primary: copy(digits.replace(/\D/g, ''), __('Copiar linha digitável')), extra: [] };
  }

  // ---------- e-mail, telefone, mensagem ----------
  const mailOk = (v) => /^[^\s@:/?#]+@[^\s@:/?#]+\.[^\s@:/?#]+$/.test(v || '');
  function email(text) {
    let to = '', subject = '', body = '';
    const raw = text.trim();
    if (/^mailto:/i.test(raw)) {
      const [address, query = ''] = raw.slice(7).split('?');
      try { to = decodeURIComponent(address); } catch { to = address; }
      const q = new URLSearchParams(query);
      subject = q.get('subject') || ''; body = q.get('body') || '';
    } else if (/^MATMSG:/i.test(raw)) {
      const f = fields(raw.slice(7));
      to = f.TO || ''; subject = f.SUB || ''; body = f.BODY || '';
    } else if (mailOk(raw)) to = raw;
    if (!mailOk(to)) return null;
    const query = [subject && `subject=${encodeURIComponent(subject)}`, body && `body=${encodeURIComponent(body)}`].filter(Boolean).join('&');
    return { kind: 'email', title: to, detail: line(subject), primary: open(`mailto:${encodeURIComponent(to).replace('%40', '@')}${query ? `?${query}` : ''}`, __('Enviar e-mail')),
      extra: [copy(to, __('Copiar e-mail'))] };
  }
  function phone(text) {
    const m = /^(tel|smsto|sms|mmsto|mms):(\+?[\d\s().-]{3,30})(?:[:?](?:body=)?([\s\S]*))?$/i.exec(text.trim());
    if (!m) return null;
    const number = line(m[2]), dial = number.replace(/[^\d+]/g, '');
    const sms = !/^tel$/i.test(m[1]);
    let body = m[3] || '';
    try { body = decodeURIComponent(body); } catch { /* como veio */ }
    return { kind: 'phone', title: number, detail: sms ? line(body) : '', primary: copy(dial, __('Copiar número')),
      extra: [sms && body ? copy(body, __('Copiar mensagem')) : null, { ...open(sms ? `sms:${dial}` : `tel:${dial}`, sms ? __('Enviar mensagem') : __('Telefonar')), touch: true }].filter(Boolean) };
  }

  // ---------- contato (vCard, MECARD) e evento (iCalendar) ----------
  const unfold = (text) => text.replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '');
  const clean = (v) => line(String(v || '').replace(/\\n/gi, ' ').replace(/\\([\\;,:])/g, '$1'));
  const prop = (text, name) => { const m = new RegExp(`^(?:item\\d+\\.)?${name}(?:;[^:\\n]*)?:(.*)$`, 'im').exec(text); return m ? m[1].trim() : ''; };
  const fileName = (name, ext) => `${line(name).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').slice(0, 60) || 'wss'}.${ext}`;
  function contact(text) {
    let name, tel, mail, org, card;
    if (/^BEGIN:VCARD/i.test(text.trim())) {
      card = unfold(text.trim());
      name = clean(prop(card, 'FN')) || clean(prop(card, 'N').split(';').slice(0, 2).reverse().join(' '));
      tel = clean(prop(card, 'TEL')); mail = clean(prop(card, 'EMAIL')); org = clean(prop(card, 'ORG'));
      card = card.replace(/\n/g, '\r\n') + '\r\n';
    } else if (/^MECARD:/i.test(text.trim())) {
      const f = fields(text.trim().slice(7));
      name = line((f.N || '').split(',').reverse().join(' ')); tel = f.TEL || ''; mail = f.EMAIL || ''; org = f.ORG || '';
      const esc = (v) => String(v).replace(/([\\;,])/g, '\\$1');
      card = ['BEGIN:VCARD', 'VERSION:3.0', `N:${(f.N || '').split(',').map(esc).join(';')}`, `FN:${esc(name)}`, tel && `TEL:${esc(tel)}`, mail && `EMAIL:${esc(mail)}`, org && `ORG:${esc(org)}`, 'END:VCARD', ''].filter((x, i, all) => x || i === all.length - 1).join('\r\n');
    } else return null;
    tel = tel.replace(/^tel:/i, '');
    const title = name || org || tel || mail;
    if (!title) return null;
    return { kind: 'contact', title, detail: [tel, mail, name ? org : ''].filter(Boolean).join(' · '),
      primary: { type: 'save', name: fileName(title, 'vcf'), mime: 'text/vcard', text: card, label: __('Salvar contato') },
      extra: [copy([name, org, tel, mail].filter(Boolean).join('\n'), __('Copiar contato'))] };
  }
  function calendar(text) {
    const raw = text.trim();
    if (!/^BEGIN:V(EVENT|CALENDAR)/i.test(raw)) return null;
    const body = unfold(raw);
    const title = clean(prop(body, 'SUMMARY')) || __('Evento');
    const m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?/.exec(prop(body, 'DTSTART'));
    let when = '';
    if (m) {
      const at = m[7] ? new Date(Date.UTC(m[1], m[2] - 1, m[3], m[4], m[5])) : new Date(m[1], m[2] - 1, m[3], m[4] || 0, m[5] || 0);
      if (!Number.isNaN(at.getTime())) when = at.toLocaleString(m[4] ? WssI18n.times() : WssI18n.locale(), m[4] ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' });
    }
    const file = /^BEGIN:VCALENDAR/i.test(body) ? body : `BEGIN:VCALENDAR\nVERSION:2.0\nPRODID:-//Web Screen Share//QR//EN\n${body}\nEND:VCALENDAR`;
    return { kind: 'event', title, detail: [when, clean(prop(body, 'LOCATION'))].filter(Boolean).join(' · '),
      primary: { type: 'save', name: fileName(title, 'ics'), mime: 'text/calendar', text: `${file.replace(/\n/g, '\r\n')}\r\n`, label: __('Salvar evento') },
      extra: [copy([title, when].filter(Boolean).join('\n'), __('Copiar texto'))] };
  }

  // ---------- lugar, código de autenticação, produto ----------
  function place(text) {
    const m = /^geo:(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/i.exec(text.trim());
    if (!m || Math.abs(m[1]) > 90 || Math.abs(m[2]) > 180) return null;
    const at = `${m[1]},${m[2]}`;
    return { kind: 'place', title: `${m[1]}, ${m[2]}`, detail: __('Lugar no mapa'), primary: open(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(at)}`, __('Abrir no mapa')), extra: [copy(at, __('Copiar coordenadas'))] };
  }
  function otp(text) {
    const m = /^otpauth:\/\/(?:totp|hotp)\/([^?]*)\?(.*)$/i.exec(text.trim());
    if (!m) return null;
    const q = new URLSearchParams(m[2]);
    if (!q.get('secret')) return null;
    let label = m[1];
    try { label = decodeURIComponent(label); } catch { /* como veio */ }
    return { kind: 'key', title: line(q.get('issuer') || label.split(':')[0]) || __('Verificação em duas etapas'), detail: __('Verificação em duas etapas'),
      primary: copy(q.get('secret'), __('Copiar chave')), extra: [copy(text.trim(), __('Copiar código'))] };
  }
  function product(text, format) {
    const n = text.replace(/[\s-]/g, '');
    if (!isBarcode(format) || !/^\d{8,14}$/.test(n)) return null;
    return { kind: 'product', title: n, detail: /^97[89]/.test(n) ? __('Livro') : __('Produto'), primary: open(`https://www.google.com/search?q=${n}`, __('Pesquisar')), extra: [copy(n, __('Copiar número'))] };
  }

  const READERS = [youtube, link, wifi, pix, boleto, contact, calendar, email, phone, place, otp, product];
  function parse(value, format = '') {
    const text = String(value ?? '');
    if (!text.trim()) return null;
    for (const read of READERS) { const found = read(text, format); if (found) return found; }
    return { kind: 'text', title: line(text).slice(0, 300), detail: '', primary: copy(text, __('Copiar texto')), extra: [] };
  }

  // Leituras que valem a pena mostrar: num quadro qualquer, listras e textos às vezes parecem um
  // código de barras curto. Os de matriz (QR...) têm correção de erro: passam sempre.
  const MATRIX = /^(QRCode|MicroQRCode|RMQRCode|DataMatrix|Aztec|PDF417|MicroPDF417|CompactPDF417|MaxiCode)/;
  function trusted({ text, format, lineCount = 0 }) {
    if (!text) return false;
    if (MATRIX.test(format)) return true;
    if (isBarcode(format)) return lineCount >= 3;
    return lineCount >= 4 && text.trim().length >= (/^ITF/.test(format) ? 14 : 6);
  }
  return { parse, trusted };
}));
