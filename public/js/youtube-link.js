// Um link de vídeo do YouTube: o que o servidor aceita (server/youtube.js) e o que a sala
// reconhece no chat, no que é colado ou largado nela e num código QR.
//   WssYouTubeLink.parseVideo(texto) -> { id, start } ou null (aceita também só o id do vídeo)
//   WssYouTubeLink.link(texto) -> { id, start, url } ou null (só um endereço, sem nada em volta)
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WssYouTubeLink = api;
}(typeof self !== 'undefined' ? self : this, () => {
  const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
  const HOSTS = /^(?:www\.|m\.|music\.)?(?:youtube\.com|youtube-nocookie\.com)$/i;

  // "1h2m3s", "90", "90s" -> segundos (ou 0).
  function parseTime(raw) {
    if (typeof raw !== 'string' || !raw) return 0;
    if (/^\d+(?:\.\d+)?s?$/.test(raw)) return Math.floor(parseFloat(raw));
    const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(raw);
    return m && m[0] ? (Number(m[1] || 0) * 3600) + (Number(m[2] || 0) * 60) + Number(m[3] || 0) : 0;
  }

  // Um link do YouTube (ou só o id do vídeo) -> { id, start } ou null.
  function parseVideo(input) {
    const text = typeof input === 'string' ? input.trim() : '';
    if (!text || text.length > 2000) return null;
    if (VIDEO_ID.test(text)) return { id: text, start: 0 };
    let url;
    try { url = new URL(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`); } catch { return null; }
    if (!/^https?:$/.test(url.protocol)) return null;
    let id = null;
    if (/^(?:www\.)?youtu\.be$/i.test(url.hostname)) id = url.pathname.split('/')[1];
    else if (HOSTS.test(url.hostname)) {
      const parts = url.pathname.split('/').filter(Boolean);
      if (parts[0] === 'watch') id = url.searchParams.get('v');
      else if (['embed', 'shorts', 'live', 'v'].includes(parts[0])) id = parts[1];
    }
    if (!id || !VIDEO_ID.test(id)) return null;
    const start = Math.min(86400, parseTime(url.searchParams.get('t') || url.searchParams.get('start') || ''));
    return { id, start };
  }

  // O endereço limpo: sem o que o site do YouTube pendura nele (lista, rastreio).
  function link(input) {
    const text = typeof input === 'string' ? input.trim() : '';
    if (/\s/.test(text) || VIDEO_ID.test(text)) return null;
    const video = parseVideo(text);
    return video && { ...video, url: `https://youtu.be/${video.id}${video.start ? `?t=${video.start}` : ''}` };
  }
  return { parseVideo, parseTime, link };
}));
