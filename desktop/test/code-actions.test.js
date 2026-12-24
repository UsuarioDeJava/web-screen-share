// Códigos lidos numa transmissão (public/js/code-actions.js): o que cada um é e o que os botões fazem.
const { test } = require('node:test');
const assert = require('node:assert');
const { parse, trusted } = require('../../public/js/code-actions');

const brief = (text, format = 'QRCode') => { const c = parse(text, format); return c && { kind: c.kind, title: c.title, type: c.primary.type, does: c.primary.href || c.primary.text }; };

test('códigos: link abre no domínio de verdade', () => {
  assert.deepEqual(brief('https://www.exemplo.com/sala?a=1'), { kind: 'link', title: 'exemplo.com', type: 'open', does: 'https://www.exemplo.com/sala?a=1' });
  assert.equal(parse('https://banco.com.br@golpe.com/entrar').title, 'golpe.com');
  assert.equal(brief('www.exemplo.com/a').does, 'https://www.exemplo.com/a');
  assert.equal(brief('exemplo.com/a').does, 'https://exemplo.com/a');
  assert.equal(parse('HTTPS://EXEMPLO.COM').primary.type, 'open');
});
test('códigos: vídeo do YouTube toca na sala ou vai para a fila', () => {
  const c = parse('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL1&t=90');
  assert.deepEqual([c.kind, c.title, c.primary.type, c.primary.url], ['youtube', 'YouTube', 'watch', 'https://youtu.be/dQw4w9WgXcQ?t=90']);
  assert.deepEqual(c.extra.map((a) => a.type), ['queue', 'open', 'copy']);
  assert.equal(c.extra[0].url, c.primary.url);
  assert.equal(parse('https://www.youtube.com/@canal').kind, 'link');
  assert.equal(parse('dQw4w9WgXcQ').kind, 'text');
});
test('códigos: outro esquema nunca abre, só copia', () => {
  for (const text of ['javascript:alert(1)', 'file:///C:/Windows/system.ini', 'steam://run/440', 'data:text/html,oi', 'wssmobile://pair?c=abc', 'ms-settings:display']) {
    const c = parse(text);
    assert.deepEqual([c.kind, c.primary.type, c.extra.length], ['text', 'copy', 0], text);
  }
});
test('códigos: Wi-Fi, com os caracteres escapados e a rede aberta', () => {
  const c = parse('WIFI:T:WPA;S:Casa\\;1;P:se\\:nha\\\\;H:false;;');
  assert.deepEqual([c.kind, c.title, c.primary.text, c.extra[0].text], ['wifi', 'Casa;1', 'se:nha\\', 'Casa;1']);
  assert.deepEqual(brief('WIFI:T:nopass;S:Praça;;'), { kind: 'wifi', title: 'Praça', type: 'copy', does: 'Praça' });
});
test('códigos: pagamento por QR copia o código inteiro, com quem recebe e o valor', () => {
  const field = (id, value) => id + String(value.length).padStart(2, '0') + value;
  const code = field('00', '01') + field('26', field('00', 'br.gov.bcb.pix') + field('01', 'chave-de-exemplo')) + field('53', '986') + field('54', '10.50') + field('59', 'LOJA EXEMPLO') + field('60', 'CIDADE') + '6304ABCD';
  const c = parse(code);
  assert.deepEqual([c.kind, c.title, c.primary.type, c.primary.text], ['pix', 'Pix · LOJA EXEMPLO', 'copy', code]);
  assert.match(c.detail, /^R\$\s10,50 · CIDADE$/);
  assert.equal(parse('000201 isto não é um pagamento').kind, 'text');
});
test('códigos: boleto vira a linha digitável; dígito errado fica como texto', () => {
  const bars = '23799755200003700003381260007827139500006330';
  const c = parse(bars, 'ITF');
  assert.equal(c.primary.text, '23793381286000782713695000063305975520000370000');
  assert.match(c.detail, /3\.700,00$/);
  assert.equal(parse(bars.replace(/^2379./, '23791'), 'ITF').kind, 'text');
  assert.equal(parse(bars, 'Code128').kind, 'text');
});
test('códigos: e-mail, telefone, mensagem, lugar, autenticação e produto', () => {
  assert.equal(brief('mailto:ana@exemplo.com?subject=Oi%20tudo').does, 'mailto:ana@exemplo.com?subject=Oi%20tudo');
  assert.equal(brief('MATMSG:TO:ana@exemplo.com;SUB:Oi;BODY:tudo bem;;').does, 'mailto:ana@exemplo.com?subject=Oi&body=tudo%20bem');
  assert.equal(brief('tel:+55 (11) 99999-8888').does, '+5511999998888');
  const sms = parse('SMSTO:+5511999998888:chego já');
  assert.deepEqual([sms.detail, sms.extra[0].text, sms.extra[1].touch], ['chego já', 'chego já', true]);
  assert.match(brief('geo:-23.55,-46.63').does, /^https:\/\/www\.google\.com\/maps\/.*-23\.55%2C-46\.63$/);
  assert.equal(parse('geo:123,456').kind, 'text');
  assert.deepEqual(brief('otpauth://totp/Exemplo:ana?secret=ABCDEF&issuer=Exemplo'), { kind: 'key', title: 'Exemplo', type: 'copy', does: 'ABCDEF' });
  assert.deepEqual(brief('7891000315507', 'EAN13'), { kind: 'product', title: '7891000315507', type: 'open', does: 'https://www.google.com/search?q=7891000315507' });
  assert.equal(parse('7891000315507', 'QRCode').kind, 'text');
});
test('códigos: contato e evento viram arquivo', () => {
  const vcard = parse('BEGIN:VCARD\nVERSION:3.0\nN:Silva;Ana\nFN:Ana Silva\nTEL;TYPE=CELL:+55119\nEMAIL:ana@exemplo.com\nEND:VCARD');
  assert.deepEqual([vcard.kind, vcard.title, vcard.primary.type, vcard.primary.name, vcard.extra[0].text], ['contact', 'Ana Silva', 'save', 'Ana Silva.vcf', 'Ana Silva\n+55119\nana@exemplo.com']);
  const me = parse('MECARD:N:Silva,Ana;TEL:119;EMAIL:ana@exemplo.com;;');
  assert.equal(me.title, 'Ana Silva');
  assert.equal(me.primary.text, 'BEGIN:VCARD\r\nVERSION:3.0\r\nN:Silva;Ana\r\nFN:Ana Silva\r\nTEL:119\r\nEMAIL:ana@exemplo.com\r\nEND:VCARD\r\n');
  const event = parse('BEGIN:VEVENT\nSUMMARY:Festa/2026\nDTSTART:20261231T220000\nLOCATION:Casa\nEND:VEVENT');
  assert.deepEqual([event.kind, event.title, event.primary.name], ['event', 'Festa/2026', 'Festa_2026.ics']);
  assert.match(event.detail, /2026.*22:00 · Casa$/);
  assert.match(event.primary.text, /^BEGIN:VCALENDAR\r\nVERSION:2\.0\r\n[\s\S]*END:VCALENDAR\r\n$/);
});
test('códigos: listras que parecem um código de barras não aparecem', () => {
  assert.equal(trusted({ text: 'x', format: 'QRCode' }), true);
  assert.equal(trusted({ text: '', format: 'QRCode' }), false);
  assert.equal(trusted({ text: '7891000315507', format: 'EAN13', lineCount: 5 }), true);
  assert.equal(trusted({ text: '7891000315507', format: 'EAN13', lineCount: 2 }), false);
  assert.equal(trusted({ text: '1234', format: 'ITF', lineCount: 9 }), false);
  assert.equal(trusted({ text: 'AB', format: 'Code39', lineCount: 9 }), false);
});
