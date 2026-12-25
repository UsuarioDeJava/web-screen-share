// Um emoji: o que vale numa reação (servidor, sala e Configurações) e os que aparecem para escolher
// em Configurações › Aparência › Reações.
//   clean(texto) -> o emoji, ou '' se não for um só
//   list(valor, quantos) -> a lista, se tiver essa quantidade de emojis sem repetir; senão, null
//   STREAM, CHAT: os de sempre nas transmissões e no chat; ALL: os que dá para escolher
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WssEmoji = api;
})(typeof globalThis === 'object' ? globalThis : this, () => {
  const graphemes = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('pt', { granularity: 'grapheme' }) : null; // navegador antigo: sem a conta
  function clean(raw) {
    if (typeof raw !== 'string' || raw.length > 32) return '';
    const text = raw.trim();
    if (!text || (graphemes && [...graphemes.segment(text)].length !== 1)) return '';
    if (!/^[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\u200d\ufe0f\u20e3#*0-9\u{e0020}-\u{e007f}]+$/u.test(text)) return '';
    return /[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u.test(text) ? text : '';
  }
  const list = (value, size) => (Array.isArray(value) && value.length === size && value.every((e) => clean(e) === e && e) && new Set(value).size === size ? [...value] : null);
  const STREAM = Object.freeze(['🔥', '😂', '😮', '👏', '❤️', '💀']);
  const CHAT = Object.freeze(['👍', '❤️', '😂', '😮', '😢', '🔥', '👏', '🎉', '💀', '🤔', '👀', '✅']);
  const ALL = Object.freeze([...new Set([...CHAT, ...STREAM, ...['👎', '🙏', '🤝', '✌️', '👌', '🤙', '💪', '🫡', '🙌', '🫶', '👋', '😀', '😅', '🤣', '😊', '😍', '😘', '😎', '🤩', '🥳', '😏', '😴', '🥱', '😭', '😤', '😡', '🤬', '🤯', '🥶', '😱', '😬', '🙄', '🤨', '😐', '🤡', '👻', '👽', '🤖', '💩', '😈', '🧠', '👑', '💯', '💥', '✨', '⭐', '⚡', '💎', '🏆', '🎮', '🎯', '🎧', '🎵', '🚀', '🍿', '🍕', '🍺', '☕', '🐐', '🐍', '🐔', '🦆', '🧡', '💛', '💚', '💙', '💜', '🖤', '💔', '❌', '❓', '❗', '⏰', '🚨']])]);
  return Object.freeze({ clean, list, STREAM, CHAT, ALL });
});
