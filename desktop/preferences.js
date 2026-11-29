const DEFAULT_PREFERENCES = Object.freeze({
  fullscreen: 'native', hardwareAcceleration: true, overlay: true,
  logging: true, logLimit: 2000, visualMode: 'normal', nativeVideo: false,
  // Captura nativa (tela, janela e jogo pela placa): a qualidade, a mesma pra quem assiste.
  // browserCapture: tela e janela pela captura do Chromium (a antiga).
  captureQuality: '1080p60', browserCapture: false,
});
const CAPTURE_QUALITIES = ['1440p60', '1080p60', '1080p30', '720p60', '720p30'];

function normalizePreferences(value = {}) {
  if (!value || typeof value !== 'object') value = {};
  const result = { ...DEFAULT_PREFERENCES };
  if (['native', 'borderless', 'windowed'].includes(value.fullscreen)) result.fullscreen = value.fullscreen;
  if (['normal', 'economy', 'auto'].includes(value.visualMode)) result.visualMode = value.visualMode;
  if (CAPTURE_QUALITIES.includes(value.captureQuality)) result.captureQuality = value.captureQuality;
  for (const key of ['hardwareAcceleration', 'overlay', 'logging', 'nativeVideo', 'browserCapture']) {
    if (typeof value[key] === 'boolean') result[key] = value[key];
  }
  if ([500, 1000, 2000, 5000].includes(value.logLimit)) result.logLimit = value.logLimit;
  return result;
}

function startupPreferences(saved, env = process.env) {
  const result = normalizePreferences(saved);
  if (env.WSS_WINDOWED_FULLSCREEN === '1') result.fullscreen = 'windowed';
  if (env.WSS_BORDERLESS_FULLSCREEN === '1') result.fullscreen = 'borderless';
  if (env.WSS_DISABLE_HARDWARE_ACCELERATION === '1') result.hardwareAcceleration = false;
  return result;
}

module.exports = { DEFAULT_PREFERENCES, CAPTURE_QUALITIES, normalizePreferences, startupPreferences };
