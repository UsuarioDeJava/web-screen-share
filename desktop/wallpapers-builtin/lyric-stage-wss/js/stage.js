/*
 * Lyric Stage WSS — the stage: the Kinetic lyrics (js/kinetic.js) and, around
 * them, the song card, the messages, the lyrics without timing and the
 * "♪ ♪ ♪" of an instrumental song, as HTML over the background. Styles in
 * css/stage.css.
 *
 * main.js calls update(dt, s) every frame with the song position and the
 * lyrics found. The DOM is only touched when something changes.
 *
 * The song card is big in the middle for the first seconds of a song (and
 * while there are no lyrics to show), then small in the bottom left corner.
 * It makes way early when the singing starts sooner: the lyrics are never
 * hidden behind it.
 *
 * In the room of Web Screen Share (js/room.js) the stage keeps clear of what
 * covers the wallpaper there: the cards and messages move to the biggest
 * empty space (.ls-spot) and the Kinetic layer gets the empty spaces for its
 * lines, with the corner card as one more thing to keep clear of. When no
 * space is big enough, nothing of the stage shows. Outside the app the
 * stage takes the whole screen.
 *
 * API: init(root), apply(cfg), update(dt, s), state() (for tests).
 */
(function (S) {
  'use strict';

  var CARD_TIME = 5;        // s: the big song card at the start of a song
  var CARD_LEAD = 1.2;      // s: it makes way this long before the first line
  var MSG_TIME = 8;         // s: how long a message (not found, error…) stays
  var SEARCH_AFTER = 0.6;   // s: "Looking for the lyrics…" only for slow lookups
  var ESTIMATED_AFTER = 4;  // s: no position reported this long → say timing is estimated
  var NO_MEDIA_AFTER = 3;   // s: no song info this long → say how to turn it on
  var PULSE = 0.02;         // the bass pulse of the big cover (2 %)

  var cfg = {
    songcard: 'corner', showcover: true, progress: true, coverstyle: 'square', sidecard: true,
    // The Kinetic lyrics (js/kinetic.js) and their settings
    kinmotion: 'mixed', kinlayout: 'auto', kinchaos: 35, kincamera: 'auto',
    kinreact: 60, kinwords: true, kinscreen: true, kincarry: true, kinchoreo: true, kinflashes: true, kinlight: true, kinticker: true
  };
  var applied = null;        // what the last apply() set: { key: value, …, lang }

  var root = null, wrap, spot, plainBox, plainText, statusEl, notes, notesLabel;
  var hero, heroCover, heroTitle, heroArtist, heroStatus;
  var corner, cornerCover, cornerTitle, cornerArtist;
  var progBox, progFill, progTime, progSet = -1, progSec = -1, progOn = false;
  var playing = true;
  // A wallpaper spanned across monitors: the stage on one screen, a "now
  // playing" panel on each of the others
  var sides = [], sideOn = false, sideSet = -1;
  var cctx = null;           // a 2D context that normalizes CSS colors

  // The song
  var now = 0, visible = false, opacity = -1;
  var track, title = '', artist = '', cover = null, cardTime = 0;
  var textColor = null, accentColor = null;
  var tRGB = [-1, -1, -1], aRGB = [-1, -1, -1];   // the colors set, 0–255
  var lines = null, firstText = -1;
  var dirty = true, pulse = 0, coverSet = 1;

  // Lyrics without timing
  var plain = null, plainEls = [], plainMid = [], plainH = 0, plainView = 0, plainY = NaN, plainHot = -1;

  // What shows
  var heroOn = false, cornerOn = false, notesOn = false, plainOn = false;
  // The Kinetic layer (Lyric.kinetic) draws the synced lines; kinS = what it
  // gets each frame (reused)
  var kin = null, kinOn = false, kinS = {};
  var status = '', statusAge = 0, msgKey = null, msgAt = '', noMedia = 0;

  // The room of the app (js/room.js): the space the cards take, whether a
  // corner card fits, whether there is any room at all
  var room = null, spotRect = null, cornerFits = true, noSpace = false, spotKey = '';

  function el(tag, cls, parent) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (parent) parent.appendChild(e);
    return e;
  }

  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

  function smooth(a, b, x) {
    var t = clamp01((x - a) / (b - a));
    return t * t * (3 - 2 * t);
  }

  function t(key) {
    return S.i18n && S.i18n.t ? S.i18n.t(key) : key;
  }

  // ---------------------------------------------------------------------------
  // Setup
  // ---------------------------------------------------------------------------

  function init(r) {
    if (wrap) return;        // built once
    root = r || document.getElementById('ls-stage');
    root.setAttribute('aria-hidden', 'true');
    wrap = el('div', 'ls-wrap ls-off', root);
    wrap.style.opacity = '0';

    if (S.kinetic) {
      kin = S.kinetic;
      kin.init(wrap);
    }
    spot = el('div', 'ls-spot', wrap);

    notes = el('div', 'ls-notes', spot);
    var row = el('div', 'ls-notes-row', notes);
    for (var n = 0; n < 3; n++) el('span', 'ls-n', row).textContent = '\u266A';
    notesLabel = el('div', 'ls-notes-label', notes);

    plainBox = el('div', 'ls-plain', spot);
    plainText = el('div', 'ls-plain-text', plainBox);

    hero = el('div', 'ls-hero', spot);
    heroCover = el('img', 'ls-hero-cover', hero);
    heroTitle = el('div', 'ls-hero-title', hero);
    heroArtist = el('div', 'ls-hero-artist', hero);
    heroStatus = el('div', 'ls-hero-status', hero);

    corner = el('div', 'ls-corner', wrap);
    cornerCover = el('img', 'ls-corner-cover', corner);
    var text = el('div', 'ls-corner-text', corner);
    cornerTitle = el('div', 'ls-corner-title', text);
    cornerArtist = el('div', 'ls-corner-artist', text);
    // How far into the song: a thin bar and the time
    progBox = el('div', 'ls-prog', text);
    progFill = el('div', 'ls-prog-fill', el('div', 'ls-prog-bar', progBox));
    progTime = el('div', 'ls-prog-time', progBox);
    [heroTitle, heroArtist, cornerTitle, cornerArtist].forEach(function (e) { e.dir = 'auto'; });
    heroCover.alt = cornerCover.alt = '';
    heroCover.onerror = function () { if (cover) wrap.classList.add('ls-nocover'); };

    statusEl = el('div', 'ls-status', spot);

    try { cctx = document.createElement('canvas').getContext('2d'); } catch (e) { cctx = null; }
    window.addEventListener('resize', function () { dirty = true; });
    // A font that loads late changes the widths: measure again
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { dirty = true; });
    if (S.room) {
      S.room.onChange(function (l) {
        room = l;
        dirty = true;
      });
      room = S.room.layout();
    }
    apply(cfg);
    colors('#ffffff', '#a9c1ff');
  }

  // c = typed settings: songcard, showcover, coverstyle, progress, sidecard
  // and the kin… ones. Also call it after a language change (it refreshes the
  // messages). Only what changed is redone: main may call it on any setting
  // change
  function apply(c) {
    Object.keys(cfg).forEach(function (k) { if (c && c[k] !== undefined) cfg[k] = c[k]; });
    if (kin) kin.apply(cfg);
    if (!wrap) return;
    var lang = S.i18n && S.i18n.lang ? S.i18n.lang() : '', was = applied;
    applied = { lang: lang };
    Object.keys(cfg).forEach(function (k) { applied[k] = cfg[k]; });
    if (!was || was.showcover !== cfg.showcover) cover = null;
    if (!was || was.lang !== lang) {
      msgKey = null;
      notesLabel.textContent = t('lyrics.instrumental');
    }
    if (!was || was.songcard !== cfg.songcard) dirty = true;
    wrap.dataset.cover = cfg.coverstyle === 'vinyl' ? 'vinyl' : 'square';
  }

  // A CSS color (or [r, g, b] from 0 to 1) → out as 0–255 integers; fb when
  // it cannot be read. Returns true when out changed
  function rgbInto(c, out, fb) {
    var r = fb[0], g = fb[1], b = fb[2];
    if (c && typeof c === 'object' && c.length >= 3) {
      r = c[0] * 255;
      g = c[1] * 255;
      b = c[2] * 255;
    } else if (c && cctx) {
      cctx.fillStyle = '#010203';
      cctx.fillStyle = String(c);
      var v = cctx.fillStyle, m;
      if (v.charAt(0) === '#') {
        if (v !== '#010203' || c === '#010203') {
          r = parseInt(v.substr(1, 2), 16);
          g = parseInt(v.substr(3, 2), 16);
          b = parseInt(v.substr(5, 2), 16);
        }
      } else if ((m = v.match(/[\d.]+/g)) && m.length >= 3) {
        r = +m[0];
        g = +m[1];
        b = +m[2];
      }
    }
    r = Math.round(Math.min(255, Math.max(0, r)) || 0);
    g = Math.round(Math.min(255, Math.max(0, g)) || 0);
    b = Math.round(Math.min(255, Math.max(0, b)) || 0);
    if (r === out[0] && g === out[1] && b === out[2]) return false;
    out[0] = r;
    out[1] = g;
    out[2] = b;
    return true;
  }

  function rgba(c, a) {
    return 'rgba(' + c[0] + ', ' + c[1] + ', ' + c[2] + ', ' + a + ')';
  }

  var WHITE = [255, 255, 255], ACCENT = [169, 193, 255];

  // The color variables. Strings are compared as they come; arrays (which
  // main may ease in place) by their values. The variables are only written
  // when a color really changed: they restyle the whole stage
  function colors(text, accent) {
    var arrays = typeof text === 'object' || typeof accent === 'object';
    if (!arrays && text === textColor && accent === accentColor) return;
    textColor = text;
    accentColor = accent;
    var st = wrap.style;
    if (rgbInto(text, tRGB, WHITE)) {
      kinS.text = rgba(tRGB, 1);
      st.setProperty('--ls-text', kinS.text);
      st.setProperty('--ls-dim', rgba(tRGB, 0.45));
    }
    if (rgbInto(accent, aRGB, ACCENT)) {
      kinS.accent = rgba(aRGB, 1);
      st.setProperty('--ls-accent', kinS.accent);
      st.setProperty('--ls-glow', rgba(aRGB, 0.5));
      st.setProperty('--ls-glow-soft', rgba(aRGB, 0.22));
      st.setProperty('--ls-halo', rgba(aRGB, 0.28));
    }
  }

  // ---------------------------------------------------------------------------
  // Lyrics without timing
  // ---------------------------------------------------------------------------

  function setPlain(text) {
    plain = text || '';
    plainText.textContent = '';
    plainEls = [];
    plainHot = -1;
    plainY = NaN;
    var rows = plain.replace(/\r\n?/g, '\n').split('\n');
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i].trim();
      if (!row) {
        // Blank lines between verses: one gap at most
        if (plainText.lastChild && plainText.lastChild.className === 'ls-pl') el('div', 'ls-pl-gap', plainText);
        continue;
      }
      var e = el('div', 'ls-pl', plainText);
      e.dir = 'auto';
      e.textContent = row;
      plainEls.push(e);
    }
    measurePlain();
  }

  function measurePlain() {
    plainView = plainBox.clientHeight;
    plainH = plainText.offsetHeight;
    plainMid = plainEls.map(function (e) { return e.offsetTop + e.offsetHeight / 2; });
    plainY = NaN;
  }

  // The text scrolls with the song: where the song is (pos / duration, the
  // lyrics usually start a bit in and end a bit before the end) is the part
  // in the middle, lit
  function scrollPlain(pos, duration) {
    if (!plainEls.length || !plainH) return;
    var f = duration > 0 ? pos / duration : pos / (plainEls.length * 3.5);
    f = clamp01((f - 0.06) / 0.86);
    var focus = plainView * 0.45, at = f * plainH, y = Math.round((focus - at) * 2) / 2;
    if (y !== plainY) {
      plainY = y;
      plainText.style.transform = 'translate3d(0, ' + y + 'px, 0)';
    }
    var lo = 0, hi = plainMid.length - 1;
    while (lo < hi) {
      var mid = (lo + hi) >> 1;
      if (plainMid[mid] < at) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0 && at - plainMid[lo - 1] < plainMid[lo] - at) lo--;
    if (lo !== plainHot) {
      if (plainHot >= 0 && plainEls[plainHot]) plainEls[plainHot].classList.remove('ls-hot');
      plainHot = lo;
      plainEls[lo].classList.add('ls-hot');
    }
  }

  // ---------------------------------------------------------------------------
  // The room of the app
  // ---------------------------------------------------------------------------

  // The room, in the stage's own coordinates (the stage is the whole window,
  // unless the wallpaper is spanned across monitors: then the room is left
  // out, it belongs to one screen)
  function roomNow() {
    return room && !sides.length ? room : null;
  }

  // The cards and messages go to the biggest empty space of the room
  function placeSpot() {
    var R = roomNow(), list = R ? S.room.spaces(R.free, R.avoid) : null;
    var best = list && list.length ? list[0] : null;
    noSpace = !!R && !best;
    wrap.classList.toggle('ls-nospace', noSpace);
    spotRect = R ? best : null;
    placeCorner(R);
    var key = spotRect ? [spotRect.x, spotRect.y, spotRect.w, spotRect.h].map(Math.round).join(',') : '';
    if (key === spotKey) return;
    // Moves smoothly once it shows; jumps while hidden
    spot.classList.toggle('ls-moving', !!spotKey && !!key && visible);
    spotKey = key;
    var st = spot.style;
    if (spotRect) {
      st.inset = 'auto';
      st.left = spotRect.x + 'px';
      st.top = spotRect.y + 'px';
      st.width = spotRect.w + 'px';
      st.height = spotRect.h + 'px';
      st.setProperty('--ls-vw', (spotRect.w / 100) + 'px');
      st.setProperty('--ls-vh', (spotRect.h / 100) + 'px');
      // the cards keep their size on screen, unless the space is too small
      st.setProperty('--ls-u', Math.min(winU(), spotRect.h / 62, spotRect.w / 92).toFixed(2) + 'px');
    } else {
      st.inset = st.left = st.top = st.width = st.height = '';
      st.removeProperty('--ls-vw');
      st.removeProperty('--ls-vh');
      st.removeProperty('--ls-u');
    }
  }

  // The unit of the cards on the whole screen (1 % of the height, narrower
  // on a portrait screen), as css/stage.css has it
  function winU() {
    return Math.min(wrap.clientHeight, wrap.clientWidth * 1.25) / 100 || 9;
  }

  // The small song card: in the bottom left corner of the free area when
  // nothing covers it there, else in the bottom left corner of the cards'
  // space; with no room for it, none
  function placeCorner(R) {
    var st = corner.style;
    cornerFits = true;
    if (!R) {
      st.left = st.top = st.bottom = '';
      return;
    }
    // the card grows once its progress bar shows: placed with that room
    var u = winU(), m = 4.5 * u, w = Math.max(corner.offsetWidth, 34 * u), h = Math.max(corner.offsetHeight, 10 * u), f = R.free, gap = 10;
    var spots = [{ x: f.x + m, y: f.y + f.h - m - h }];
    if (spotRect) spots.push({ x: spotRect.x + m * 0.5, y: spotRect.y + spotRect.h - m * 0.5 - h });
    var at = null;
    for (var i = 0; i < spots.length && !at; i++) {
      var c = spots[i], ok = c.x >= f.x && c.y >= f.y && c.x + w <= f.x + f.w && c.y + h <= f.y + f.h;
      for (var k = 0; ok && k < R.avoid.length; k++) {
        var a = R.avoid[k];
        if (c.x < a.x + a.w + gap && a.x < c.x + w + gap && c.y < a.y + a.h + gap && a.y < c.y + h + gap) ok = false;
      }
      if (ok) at = c;
    }
    cornerFits = !!at;
    if (at) {
      st.left = Math.round(at.x) + 'px';
      st.top = Math.round(at.y) + 'px';
      st.bottom = 'auto';
    }
  }

  // Measures again after a resize, a change in the room or a settings change
  function relayout() {
    dirty = false;
    placeSpot();
    if (plain) measurePlain();
    if (kinOn) kinLayout();
  }

  // The Kinetic layer's size. Outside the room: the whole stage, with the
  // band the corner card takes kept free at the bottom. In the room: its
  // empty spaces, the corner card being one more thing to keep clear of
  function kinLayout() {
    var R = roomNow();
    if (!R) {
      var band = cornerOn && corner.offsetHeight ? wrap.clientHeight - corner.offsetTop + 12 : 0;
      kin.layout(wrap.clientWidth, wrap.clientHeight, band, null);
      return;
    }
    var avoid = R.avoid.slice();
    if (cornerOn && corner.offsetHeight) {
      var cu = winU();
      avoid.push({ x: corner.offsetLeft, y: corner.offsetTop, w: Math.max(corner.offsetWidth, 34 * cu), h: Math.max(corner.offsetHeight, 10 * cu), kind: 'card' });
    }
    var list = S.room.spaces(R.free, avoid);
    kin.layout(wrap.clientWidth, wrap.clientHeight, 0, { free: R.free, avoid: avoid, spaces: S.room.turns(list) });
  }

  function hide() {
    visible = false;
    opacity = 0;
    wrap.style.opacity = '0';
    wrap.classList.add('ls-off');
    if (kinOn) kin.show(kinOn = false);
  }

  function toggle(e, on) { e.classList.toggle('ls-on', on); }

  // A new song: the card shows it, the old lines leave
  function song(s) {
    var tt = s.title || '', aa = s.artist || '';
    if (s.track !== track) {
      // A skip while a card shows: its content fades in anew
      if (track !== undefined && (heroOn || cornerOn)) {
        hero.classList.remove('ls-swap');
        corner.classList.remove('ls-swap');
        void hero.offsetWidth;
        hero.classList.add('ls-swap');
        corner.classList.add('ls-swap');
      }
      track = s.track;
      cardTime = 0;
      statusAge = 0;
    }
    if (tt !== title || aa !== artist) {
      title = tt;
      artist = aa;
      heroTitle.textContent = cornerTitle.textContent = tt;
      heroArtist.textContent = cornerArtist.textContent = aa;
      if (room) dirty = true;   // the corner card's size
      for (var i = 0; i < sides.length; i++) {
        sides[i].title.textContent = tt;
        sides[i].artist.textContent = aa;
      }
    }
    var c = (cfg.showcover && s.cover) || '';
    if (c !== cover) {
      cover = c;
      if (c) heroCover.src = cornerCover.src = c;
      for (var j = 0; j < sides.length; j++) if (c) sides[j].cover.src = c;
      wrap.classList.toggle('ls-nocover', !c);
    }
  }

  // The message to show (a key of i18n.js) or ''
  function message(s, on, hasTitle, dt) {
    if (hasTitle) {
      noMedia = 0;
    } else {
      // Only when Wallpaper Engine's media integration is off: a show of
      // sound alone (a music bot…) with it on needs no advice
      if (!s.mediaOff || (!on && cfg.songcard === 'off')) return '';
      noMedia += dt;
      return noMedia >= NO_MEDIA_AFTER && noMedia < NO_MEDIA_AFTER + 10 ? 'show.noMedia' : '';
    }
    if (!on) return '';
    switch (status) {
      case 'searching': return statusAge >= SEARCH_AFTER ? 'lyrics.searching' : '';
      case 'notfound': return statusAge < MSG_TIME ? 'lyrics.notFound' : '';
      case 'error': return statusAge < MSG_TIME ? 'lyrics.error' : '';
      case 'plain': return statusAge < MSG_TIME + 2 ? 'lyrics.plain' : '';
      case 'synced':
        return s.synced === false && statusAge >= ESTIMATED_AFTER && statusAge < ESTIMATED_AFTER + MSG_TIME ? 'lyrics.estimated' : '';
    }
    return '';
  }

  // s = { show, lyricsOn, track, title, artist, cover, status, lines, plain,
  //       pos, duration, synced, textColor, accentColor, bass, beat… }
  function update(dt, s) {
    if (!wrap || !s) return;
    dt = dt > 0 ? Math.min(dt, 0.25) : 0;
    now += dt;

    // Hidden while the show is under half way; fades in over the rest
    var v = smooth(0.5, 0.9, +s.show || 0);
    if (v <= 0) {
      if (visible) hide();
      return;
    }
    if (!visible) {
      visible = true;
      wrap.classList.remove('ls-off');
      cardTime = 0;          // the show starts: present the song
      noMedia = 0;
    }
    if (Math.abs(v - opacity) > 0.004 || (v === 1 && opacity !== 1)) {
      opacity = v;
      wrap.style.opacity = v === 1 ? '' : v.toFixed(3);
    }
    if (dirty) relayout();
    colors(s.textColor, s.accentColor);
    song(s);
    var pl = s.playing !== false;
    if (pl !== playing) {
      playing = pl;
      wrap.classList.toggle('ls-paused', !pl);   // the vinyl stops turning
    }
    cardTime += dt;

    // What the lyrics give
    var on = s.lyricsOn !== false;
    var st = on ? s.status || 'off' : 'off';
    if (st !== status) {
      status = st;
      statusAge = 0;
    }
    statusAge += dt;
    var mode = '';
    if (st === 'synced' && s.lines && s.lines.length) mode = 'synced';
    else if (st === 'plain' && s.plain) mode = 'plain';
    else if (st === 'instrumental') mode = 'inst';

    var list = mode === 'synced' ? s.lines : null;
    if (list !== lines) {
      lines = list;
      firstText = -1;
      for (var i = 0; list && i < list.length; i++) {
        if (list[i].text && String(list[i].text).trim()) { firstText = i; break; }
      }
    }
    var kinWant = !!kin && mode === 'synced';
    if (kin) kin.setLines(kinWant ? list : null);
    var pos = +s.pos || 0, duration = +s.duration || 0;
    var plainWant = mode === 'plain';
    if (plainWant && s.plain !== plain) setPlain(s.plain);

    // The big card, the small one, the lyrics
    var hasTitle = !!title;
    var early = cardTime < CARD_TIME &&
      !(mode === 'synced' && firstText >= 0 && pos >= lines[firstText].t - CARD_LEAD);
    var heroWant = cfg.songcard !== 'off' && hasTitle && (early || (!mode && cfg.songcard === 'corner'));
    var cornerWant = cfg.songcard === 'corner' && hasTitle && !heroWant && cornerFits;
    var notesWant = !heroWant && mode === 'inst';
    plainWant = plainWant && !heroWant;
    if (heroWant !== heroOn) toggle(hero, heroOn = heroWant);
    if (cornerWant !== cornerOn) {
      toggle(corner, cornerOn = cornerWant);
      if (kinOn) kinLayout();
    }
    if (notesWant !== notesOn) toggle(notes, notesOn = notesWant);
    if (plainWant !== plainOn) toggle(plainBox, plainOn = plainWant);
    if (plainOn) scrollPlain(pos, duration);
    if (kin) {
      kinWant = kinWant && !heroWant && !noSpace;
      if (kinWant !== kinOn) {
        kin.show(kinOn = kinWant);
        if (kinOn) kinLayout();
      }
      if (kinOn) {
        kinS.pos = pos;
        kinS.playing = s.playing !== false;
        kinS.title = title;
        kinS.artist = artist;
        kinS.bass = +s.bass || 0;
        kinS.mid = +s.mid || 0;
        kinS.treble = +s.treble || 0;
        kinS.volume = +s.volume || 0;
        kinS.beat = +s.beat || 0;
        kinS.beats = +s.beats || 0;
        kinS.hat = +s.hat || 0;
        kinS.drop = +s.drop || 0;
        kin.update(dt, kinS);
      }
    }

    // Messages
    var key = message(s, on, hasTitle, dt);
    var at = heroOn ? 'hero' : kinOn || plainOn || notesOn ? 'top' : 'center';
    if (key !== msgKey || (key && at !== msgAt)) {
      msgKey = key;
      msgAt = at;
      var target = at === 'hero' ? heroStatus : statusEl;
      if (key) {
        target.textContent = t(key);
        target.dir = S.i18n && S.i18n.dir ? S.i18n.dir() : 'ltr';
        if (target === statusEl) statusEl.dataset.at = at;
      }
      toggle(heroStatus, !!key && target === heroStatus);
      toggle(statusEl, !!key && target === statusEl);
    }

    progressBar(+s.pos || 0, +s.duration || 0);

    // The big cover breathes with the bass
    var aim = clamp01((+s.bass || 0) * 0.75 + (+s.beat || 0) * 0.35);
    pulse += (aim - pulse) * Math.min(1, dt * (aim > pulse ? 14 : 4));
    var sc = Math.round((1 + PULSE * 0.75 * pulse) * 2000) / 2000;
    if (heroOn && cover && sc !== coverSet) {
      coverSet = sc;
      heroCover.style.transform = sc === 1 ? '' : 'scale(' + sc + ')';
    }
  }

  // regions: the screens, in CSS px ({ x0, w }), left to right; index: the one
  // with the lyrics. One screen (or none given): the whole page
  function setScreens(regions, index) {
    if (!wrap) return;
    var n = regions && regions.length > 1 ? regions.length : 1;
    index = Math.min(n - 1, Math.max(0, index | 0));
    var st = wrap.style, r = n > 1 ? regions[index] : null;
    st.left = r ? r.x0 + 'px' : '';
    st.right = r ? 'auto' : '';
    st.width = r ? r.w + 'px' : '';
    st.overflow = r ? 'visible' : '';   // the panels sit on the other screens
    if (r) st.setProperty('--ls-vw', (r.w / 100) + 'px');
    else st.removeProperty('--ls-vw');
    while (sides.length) {
      var old = sides.pop();
      old.el.parentNode.removeChild(old.el);
    }
    for (var i = 0; r && i < n; i++) {
      if (i === index) continue;
      var o = regions[i], side = { el: el('div', 'ls-side', wrap) };
      side.el.style.left = (o.x0 - r.x0) + 'px';
      side.el.style.width = o.w + 'px';
      side.cover = el('img', 'ls-side-cover', side.el);
      side.cover.alt = '';
      side.title = el('div', 'ls-side-title', side.el);
      side.artist = el('div', 'ls-side-artist', side.el);
      side.title.dir = side.artist.dir = 'auto';
      var pr = el('div', 'ls-side-prog', side.el);
      side.fill = el('div', 'ls-prog-fill', el('div', 'ls-prog-bar', pr));
      side.time = el('div', 'ls-prog-time', pr);
      side.title.textContent = title;
      side.artist.textContent = artist;
      if (cover) side.cover.src = cover;
      sides.push(side);
    }
    sideOn = false;
    sideSet = -1;
    dirty = true;
  }

  // The song's progress in the corner card: the bar moves smoothly, the time
  // changes once a second; nothing without a known duration
  function progressBar(pos, duration) {
    // The other screens: the panel shows with a song, its bar with a duration
    var sw = sides.length > 0 && cfg.sidecard && !!title;
    if (sw !== sideOn) {
      sideOn = sw;
      for (var i = 0; i < sides.length; i++) sides[i].el.classList.toggle('ls-on', sw);
    }
    if (sideOn) {
      var known = duration > 0, sq = known ? Math.round(clamp01(pos / duration) * 1000) : -2;
      if (sq !== sideSet) {
        var sec2 = Math.floor(pos), txt = known ? clock(pos) + ' / ' + clock(duration) : '';
        for (var k = 0; k < sides.length; k++) {
          sides[k].fill.style.transform = 'scaleX(' + (known ? sq / 1000 : 0) + ')';
          if (sides[k].sec !== sec2 || !known) {
            sides[k].sec = sec2;
            sides[k].time.textContent = txt;
          }
          sides[k].el.classList.toggle('ls-noprog', !known);
        }
        sideSet = sq;
      }
    }
    var want = cornerOn && cfg.progress && duration > 0;
    if (want !== progOn) {
      progOn = want;
      progBox.classList.toggle('ls-on', want);
    }
    if (!want) return;
    var p = clamp01(pos / duration), q = Math.round(p * 1000);
    if (q !== progSet) {
      progSet = q;
      progFill.style.transform = 'scaleX(' + (q / 1000) + ')';
    }
    var sec = Math.floor(pos);
    if (sec !== progSec) {
      progSec = sec;
      progTime.textContent = clock(pos) + ' / ' + clock(duration);
    }
  }

  function clock(t) {
    t = Math.max(0, Math.floor(t));
    var m = Math.floor(t / 60), x = t % 60;
    return m + ':' + (x < 10 ? '0' : '') + x;
  }

  // For tests: what shows now
  function state() {
    return {
      visible: visible, hero: heroOn, corner: cornerOn, lyrics: kinOn, plain: plainOn, notes: notesOn,
      message: msgKey || '', messageAt: msgAt, sides: sides.length, sideOn: sideOn,
      room: !!roomNow(), noSpace: noSpace, spot: spotRect ? { x: spotRect.x, y: spotRect.y, w: spotRect.w, h: spotRect.h } : null
    };
  }

  S.stage = {
    init: init, apply: apply, update: update, state: state, setScreens: setScreens,
    heroOn: function () { return heroOn; }     // the big song card is on screen
  };
})(window.Lyric = window.Lyric || {});
