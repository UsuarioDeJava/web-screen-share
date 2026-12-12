/*
 * Lyric Stage — the "Kinetic" lyrics style: every line becomes a typographic
 * poster. Its words take mixed typefaces, sizes, angles and outlines in one
 * of about forty compositions, come in with one of twenty-two moves, light up
 * as they are sung (some act out what they mean), and leave when the next
 * line comes. The song's sections (verse, pre-chorus, chorus, bridge) are
 * scenes with their own layouts, moves and light; the camera follows the
 * words, streams along them or punches on the beat.
 *
 * The engine below is Kinetic Lyrics, a Wallpaper Engine wallpaper, used and
 * adapted with its creator's permission. Its rendering code is kept as it
 * was; what Lyric Stage already does was taken out: finding and syncing the
 * lyrics, the backgrounds, the song card, the idle clock, the song mood
 * lookup and the display roles. The adapter at the end feeds it from the
 * stage: our synced lines and song position, the album colors and the audio.
 * Lyric Stage also added to it: words that act out what they mean, in ten
 * languages (js/kinwords.js, played from wordFx and applyPhrases), and the
 * layers behind and in front of the words for the whole-screen ones.
 * Styles in css/kinetic.css (scoped under .ls-kin).
 *
 * API (stage.js): init(parent), apply(cfg), setLines(lines), layout(w, h,
 * bottom), show(on), update(dt, s), clear(), state() (for tests).
 */
(function (Lyric) {
  'use strict';

  // The layer and its parts (built by init)
  let root = null,
    stage = null,
    lightEl = null,
    tickerEl = null,
    fxUnder = null,
    fxOver = null;
  // The original's background: its fades land here, unseen (ours is the shader)
  const bgEl = document.createElement('div');
  // The scene's size: the compositions use W and H as their canvas
  let W = 1920,
    H = 1080;
  const VIS = { main: true };
  const S = {
    title: '',
    artist: '',
    playing: false,
    lines: [],
    idx: -99,
    beat: 0,
    beatS: 0,
    autoAccent: true,
    manualAccent: '#ff4d6d',
    lastComp: '',
    cur: null,
    low: false,
    words: true,
    screen: true,
    showInfo: false,
    scene: null,
    hud: null,
    region: null,
  };

  let RNG = null;
  const RR = () => (RNG ? RNG() : Math.random());
  const FONT_W = {
    calm: { 'f-serif': 3, 'f-mono': 2, 'f-cond': 2, 'f-black': 0.6, 'f-impact': 0.3 },
    intense: { 'f-impact': 3, 'f-black': 2.5, 'f-cond': 2, 'f-serif': 0.4, 'f-mono': 0.5 },
  };
  const rnd = (a, b) => a + RR() * (b - a),
    pick = (a) => {
      // mood-weighted choice when picking fonts
      const fb = S.fontBias;
      if (fb && a.length > 1 && typeof a[0] === 'string' && a[0].startsWith('f-')) {
        const w = a.map((f) => FONT_W[fb][f] ?? 1),
          t = w.reduce((x, y) => x + y, 0);
        let r = RR() * t;
        for (let i = 0; i < a.length; i++) {
          r -= w[i];
          if (r <= 0) return a[i];
        }
        return a[a.length - 1];
      }
      return a[Math.floor(RR() * a.length)];
    };
  const hashStr = (t) => {
    let h = 2166136261;
    for (const c of t) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    return h >>> 0;
  };
  const seeded = (seed) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const shuffle = (a) => {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(RR() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const T = (x, y, r = 0, s = 1) => `translate(${x}px,${y}px) translate(-50%,-50%) rotate(${r}deg) scale(${s})`;

  /* ---------- measuring ---------- */
  // A measure makes the browser lay the page out, and fitting a line asks for
  // the same words dozens of times: each text is measured once per font (at
  // 100px it always measures the same), in a box of its own so laying it out
  // never touches the rest of the page
  const meas = document.createElement('span'),
    measBox = document.createElement('div'),
    MEAS = new Map();
  measBox.style.cssText =
    'position:absolute;left:0;top:0;width:0;height:0;overflow:hidden;visibility:hidden;contain:strict;pointer-events:none';
  meas.style.cssText = 'position:absolute;white-space:nowrap;font-size:100px;line-height:.9;left:0;top:0';
  measBox.appendChild(meas);
  const NONE = Object.freeze({ w: 1, h: 1 });
  // one text, measured once; null while the layer is hidden (nothing
  // measures then)
  function one(text, font) {
    const k = font + '\n' + text;
    let m = MEAS.get(k);
    if (m) return m;
    meas.className = font;
    meas.textContent = text;
    const w = meas.offsetWidth;
    if (!w) return null;
    m = Object.freeze({ w, h: Math.max(1, meas.offsetHeight) });
    if (MEAS.size > 3000) MEAS.clear();
    MEAS.set(k, m);
    return m;
  }
  // Several words measure as their words plus the spaces between them, so a
  // line's rows cost nothing once its words are known (warm() measures the
  // song's words ahead of time)
  function measure(text, font) {
    const m = MEAS.get(font + '\n' + text);
    if (m) return m;
    const parts = text.split(' ');
    if (parts.length > 1 && parts.every(Boolean)) {
      const x = one('x', font),
        xx = one('x x', font);
      let w = x && xx ? (xx.w - 2 * x.w) * (parts.length - 1) : NaN,
        h = 1;
      for (const p of parts) {
        const q = one(p, font);
        if (!q) {
          w = NaN;
          break;
        }
        w += q.w;
        h = Math.max(h, q.h);
      }
      if (w > 0) return { w, h };
    }
    return one(text, font) || NONE;
  }
  // This song's words measured ahead of time in every font the layouts use,
  // a few at each idle moment while the layer shows (update() keeps it going)
  const FONTS = ['f-black', 'f-cond', 'f-impact', 'f-serif', 'f-mono'];
  let warmQ = [],
    warmBusy = false;
  function warm(lines) {
    const seen = new Set();
    warmQ = [];
    for (const L of lines)
      if (L.text)
        for (const w of tokenize(L.text))
          if (!seen.has(w)) {
            seen.add(w);
            warmQ.push(w);
          }
    warmQ.reverse(); // the first lines first
  }
  function warmNext() {
    warmBusy = true;
    const go = (dl) => {
      warmBusy = false;
      const t0 = performance.now();
      do {
        const w = warmQ[warmQ.length - 1];
        if (w == null) return;
        for (const f of FONTS) if (!one(w, f)) return; // hidden: on again later
        warmQ.pop();
      } while (warmQ.length && (dl && !dl.didTimeout ? dl.timeRemaining() > 3 : performance.now() - t0 < 4));
    };
    if (window.requestIdleCallback) requestIdleCallback(go, { timeout: 1000 });
    else setTimeout(go, 50);
  }
  // a font that arrives later measures differently
  if (document.fonts && document.fonts.addEventListener)
    document.fonts.addEventListener('loadingdone', () => MEAS.clear());
  function chunk(ids, words, max) {
    const rows = [];
    let cur = [],
      len = 0;
    for (const i of ids) {
      const l = words[i].length;
      if (cur.length && len + l > max) {
        rows.push(cur);
        cur = [];
        len = 0;
      }
      cur.push(i);
      len += l + 1;
    }
    if (cur.length) rows.push(cur);
    return rows;
  }

  /* ---------- compositions ---------- */
  // Stream path: the lyrics run as one continuous path through space — a sideways run, then it turns and drops down,
  // cuts a diagonal, runs vertically, or wraps round a spinning flywheel — and the camera rides along it word by word
  const PHASES = ['right', 'down', 'diag', 'vert', 'wheel', 'wave', 'crescendo', 'rise', 'slam', 'arc'];
  const PH_VERT = ['down', 'vert', 'slam'];
  function compStream(words) {
    S.lastComp = 'stream';
    let P = ST.path;
    if (!P || !ST.live.length) {
      const h = hashStr((S.title || '') + '|path' + S.idx) >>> 0;
      P = ST.path = {
        x: 0,
        y: 0,
        phase: ['right', 'diag', 'right', 'down'][h % 4],
        n: 0,
        len: 2 + (h % 2),
        font: ['f-cond', 'f-impact', 'f-black'][(h >>> 3) % 3],
        lastWheel: -99,
        k: 0,
      };
    } else if (P.n >= P.len) {
      const h = hashStr(words.join(' ') + '|ph' + S.idx) >>> 0;
      let opts = PHASES.filter(
        (p) =>
          p !== P.phase &&
          !(p === 'wheel' && (S.idx - P.lastWheel < 10 || P.phase === 'vert')) &&
          !(p === 'slam' && (S.idx - (P.lastSlam ?? -99) < 6 || words.length > 4)) &&
          !((p === 'down' || p === 'vert') && words.length > 8) &&
          !(p === 'arc' && S.idx - (P.lastArc ?? -99) < 5),
      );
      // read the moment: builds climb, big moments slam, calm stretches drift
      const L = S.lines[S.idx],
        nx = S.lines[S.idx + 1],
        sec = L && L.sec && L.sec.type,
        nsec = nx && nx.sec && nx.sec.type;
      const build = sec === 'pre' || (nsec === 'chorus' && sec !== 'chorus'),
        big = sec === 'chorus' || S.fontBias === 'intense',
        calm = sec === 'verse' && S.fontBias === 'calm';
      const pref = build
        ? ['crescendo', 'rise']
        : big
          ? ['slam', 'diag', 'wave', 'crescendo']
          : calm
            ? ['wave', 'arc', 'down', 'right']
            : null;
      const pp = pref && opts.filter((p) => pref.includes(p));
      let np = pp && pp.length && (h >>> 8) % 10 < 7 ? pp[(h >>> 12) % pp.length] : opts[h % opts.length];
      if (S.forcePh && S.forcePh.length) np = S.forcePh.shift();
      if (np === 'slam' && words.length > 4) np = 'crescendo';
      // turn the corner from where the last line ended
      const b = H * 0.15,
        wasV = PH_VERT.includes(P.phase),
        isV = PH_VERT.includes(np);
      if (isV) {
        P.y += b * 1.25;
        if (!wasV) P.x -= H * 0.3;
      } else {
        P.y += b * 0.9;
        if (P.phase === 'wheel' || P.phase === 'arc') P.y -= b * 0.9;
        if (wasV) P.x = Math.max(P.x, P.ex || P.x) + b * 0.4;
        if (np === 'rise') P.y += b * 1.2;
      }
      P.phase = np;
      P.n = 0;
      P.len = np === 'wheel' || np === 'arc' ? 1 : np === 'slam' ? 1 + ((h >>> 4) % 2) : 1 + ((h >>> 4) % 3);
      if (np === 'wheel') P.lastWheel = S.idx;
      if (np === 'slam') P.lastSlam = S.idx;
      if (np === 'arc') P.lastArc = S.idx;
    }
    P.n++;
    P.k++;
    if ((P.phase === 'wheel' || P.phase === 'arc') && P.n === 1) P.x = Math.max(P.x, P.ex || P.x) + H * 0.15;
    const font = P.font || 'f-black',
      base = H * 0.15,
      us = [],
      mm = words.map((w) => measure(w, font));
    let longest = 0;
    words.forEach((w, i) => {
      if (w.length > words[longest].length) longest = i;
    });
    const unit = (i, fs, x, y, r, mods, fx, fy) => ({
      ids: [i],
      font,
      fs,
      x,
      y,
      r,
      mods,
      from: { x: x + fx, y: y + fy, r, s: 1 },
    });
    const ph = P.phase;
    let wheel = null;
    if (ph === 'right') {
      let x = P.x;
      words.forEach((w, i) => {
        const fs = base * (i === longest ? 1.45 : 1),
          ww = (mm[i].w * fs) / 100;
        us.push(unit(i, fs, x + ww / 2, P.y, 0, i === longest ? 'acc' : '', W * 0.08, 0));
        x += ww * (i === longest ? 1.12 : 1) + base * 0.32;
      });
      P.x = x + base * 0.25;
    } else if (ph === 'down') {
      let y = P.y;
      words.forEach((w, i) => {
        const fs = Math.min(H * 0.2, ((W * 0.3) / mm[i].w) * 100),
          ww = (mm[i].w * fs) / 100,
          hh = (mm[i].h * fs) / 100;
        us.push(
          unit(
            i,
            fs,
            P.x + ww / 2,
            y + hh * 0.42,
            0,
            i === longest ? 'acc' : i % 3 === 2 ? 'outline' : '',
            0,
            H * 0.08,
          ),
        );
        y += hh * 0.84;
      });
      P.y = y + base * 0.1;
    } else if (ph === 'diag') {
      let x = P.x,
        y = P.y;
      words.forEach((w, i) => {
        const fs = base * (i === longest ? 1.3 : 1),
          ww = (mm[i].w * fs) / 100,
          hh = (mm[i].h * fs) / 100;
        us.push(unit(i, fs, x + ww / 2, y, 0, i === longest ? 'acc' : '', W * 0.05, H * 0.05));
        x += ww * (i === longest ? 0.75 : 0.66) + base * 0.18;
        y += hh * 0.74;
      });
      P.x = x;
      P.y = y;
    } else if (ph === 'vert') {
      let y = P.y;
      words.forEach((w, i) => {
        const fs = base * (i === longest ? 1.35 : 1.05),
          ww = (mm[i].w * fs) / 100;
        us.push(unit(i, fs, P.x, y + ww / 2, 90, i === longest ? 'acc' : '', 0, H * 0.1));
        y += ww + base * 0.3;
      });
      P.y = y + base * 0.2;
    } else if (ph === 'wave') {
      // words ride a sine wave, tilting with the slope
      let x = P.x,
        a = P.wv || 0;
      const amp = H * 0.11;
      words.forEach((w, i) => {
        const fs = base * (i === longest ? 1.3 : 0.95),
          ww = (mm[i].w * fs) / 100,
          mid = a + ww / (base * 2.2);
        const y = P.y + Math.sin(mid) * amp,
          sl = ((Math.atan((Math.cos(mid) * amp) / (base * 2.2)) * 180) / Math.PI) * 0.7;
        us.push(unit(i, fs, x + ww / 2, y, sl, i === longest ? 'acc' : '', 0, H * 0.08));
        x += ww * 1.06 + base * 0.42;
        a += (ww * 1.06 + base * 0.42) / (base * 2.2);
      });
      P.x = x + base * 0.2;
      P.wv = a;
    } else if (ph === 'crescendo') {
      // each word bigger than the last, bottoms lined up, the last one lands huge
      let x = P.x;
      const n = words.length;
      words.forEach((w, i) => {
        const fs = base * (0.55 + 1.35 * (n > 1 ? i / (n - 1) : 1)),
          ww = (mm[i].w * fs) / 100,
          hh = (mm[i].h * fs) / 100;
        us.push(unit(i, fs, x + ww / 2, P.y + base * 0.45 - hh * 0.45, 0, i === n - 1 ? 'acc' : '', W * 0.04, 0));
        x += ww + fs * 0.22;
      });
      P.x = x + base * 0.3;
    } else if (ph === 'rise') {
      // staircase climbing up to the right
      let x = P.x,
        y = P.y;
      words.forEach((w, i) => {
        const fs = base * (i === longest ? 1.3 : 1),
          ww = (mm[i].w * fs) / 100,
          hh = (mm[i].h * fs) / 100;
        us.push(unit(i, fs, x + ww / 2, y, 0, i === longest ? 'acc' : '', 0, H * 0.06));
        x += ww * (i === longest ? 0.75 : 0.66) + base * 0.18;
        y -= hh * 0.74;
      });
      P.x = x;
      P.y = y;
    } else if (ph === 'slam') {
      // one giant word per beat, stacked, the camera cuts hard to each
      let y = P.y;
      words.forEach((w, i) => {
        const fs = Math.min(H * 0.34, ((W * 0.6) / mm[i].w) * 100),
          ww = (mm[i].w * fs) / 100,
          hh = (mm[i].h * fs) / 100;
        us.push(unit(i, fs, P.x + ww / 2, y + hh * 0.42, 0, i % 2 ? 'outline' : 'acc', 0, -H * 0.05));
        y += hh * 0.86;
      });
      P.y = y + base * 0.1;
    } else if (ph === 'arc') {
      // a rainbow: up and over the top, words follow the curve
      let fs = base * 0.95,
        arc = words.reduce((a, w, i) => a + ((mm[i].w * fs) / 100) * (i === longest ? 1.12 : 1) + fs * 0.6, 0),
        R = Math.max(H * 0.3, arc / (Math.PI * 0.92));
      if (R > H * 0.55) {
        fs *= (H * 0.55) / R;
        arc *= (H * 0.55) / R;
        R = H * 0.55;
      }
      const cx = P.x + R,
        cy = P.y + R * 0.35;
      let th = Math.PI + (Math.PI - arc / R) / 2;
      words.forEach((w, i) => {
        const ww = ((mm[i].w * fs) / 100) * (i === longest ? 1.12 : 1),
          step = (ww + fs * 0.6) / R;
        th += step / 2;
        const t = th;
        th += step / 2;
        us.push(
          unit(
            i,
            fs,
            cx + R * Math.cos(t),
            cy + R * Math.sin(t),
            (t * 180) / Math.PI + 90,
            i === longest ? 'acc' : '',
            0,
            H * 0.05,
          ),
        );
      });
      P.x = cx + R + base * 0.5;
      P.y = cy;
    } else {
      // flywheel: words round a rim, the wheel spins each word up to the top as it's sung
      let fs = base * 0.95,
        arc = words.reduce((a, w, i) => a + (mm[i].w * fs) / 100 + fs * 0.45, 0),
        R = Math.max(H * 0.26, arc / (2 * Math.PI * 0.82));
      if (R > H * 0.4) {
        fs *= (H * 0.4) / R;
        arc *= (H * 0.4) / R;
        R = H * 0.4;
      }
      const cx = P.x + R,
        cy = P.y;
      let th = -Math.PI / 2;
      wheel = { cx, cy, R };
      words.forEach((w, i) => {
        const ww = (mm[i].w * fs) / 100,
          step = (ww + fs * 0.45) / R;
        th += step / 2;
        const t = th;
        th += step / 2;
        const u = unit(
          i,
          fs,
          cx + R * Math.cos(t),
          cy + R * Math.sin(t),
          (t * 180) / Math.PI + 90,
          i === longest ? 'acc' : '',
          0,
          0,
        );
        u.theta = (t * 180) / Math.PI;
        us.push(u);
      });
      P.x = cx + R + base * 0.6;
      P.y = cy;
    }
    P.ex = Math.max(
      P.ex || -1e9,
      ...us.map((u) => u.x + (u.r === 90 ? u.fs * 0.5 : (measure(words[u.ids[0]], font).w * u.fs) / 200)),
    );
    // keep each line's own coordinates local (near its words) so its layer never stretches back to the world origin
    let ox = 1e9,
      oy = 1e9;
    for (const u of us) {
      ox = Math.min(ox, u.x);
      oy = Math.min(oy, u.y);
    }
    ox = Math.round(ox - W * 0.15);
    oy = Math.round(oy - H * 0.15);
    for (const u of us) {
      u.x -= ox;
      u.y -= oy;
      u.from.x -= ox;
      u.from.y -= oy;
    }
    if (wheel) {
      wheel.cx -= ox;
      wheel.cy -= oy;
    }
    S.pathLine = { phase: ph, wheel, ox, oy };
    return us;
  }
  function compStack(words) {
    const font = pick(['f-cond', 'f-impact', 'f-black']);
    const rows = chunk(
      words.map((_, i) => i),
      words,
      words.length > 6 ? 14 : 9,
    );
    const bw = W * rnd(0.48, 0.64);
    const us = rows.map((r) => {
      const m = measure(r.map((i) => words[i]).join(' '), font);
      const fs = Math.min((100 * bw) / m.w, H * 0.34);
      return { ids: r, font, fs, w: (m.w * fs) / 100, h: (m.h * fs) / 100 };
    });
    let tot = us.reduce((a, u) => a + u.h, 0);
    const k = Math.min(1, (H * 0.78) / tot);
    us.forEach((u) => {
      u.fs *= k;
      u.w *= k;
      u.h *= k;
    });
    tot *= k;
    const align = pick(['left', 'center', 'right']),
      left = (W - bw * k) / 2,
      acc = Math.floor(Math.random() * us.length);
    let y = (H - tot) / 2;
    us.forEach((u, i) => {
      u.y = y + u.h / 2;
      y += u.h;
      u.x = align === 'left' ? left + u.w / 2 : align === 'right' ? left + bw * k - u.w / 2 : W / 2;
      u.r = 0;
      u.mods = (i === acc ? 'acc ' : '') + (i % 2 && Math.random() < 0.6 ? 'outline' : '');
      const side = i % 2 ? 1 : -1;
      u.from = { x: u.x + side * W * 0.7, y: u.y, r: 0, s: 1 };
    });
    return us;
  }
  function compHero(words) {
    let hi = 0;
    words.forEach((w, i) => {
      if (w.length > words[hi].length) hi = i;
    });
    const font = pick(['f-impact', 'f-cond', 'f-black', 'f-serif']);
    const m = measure(words[hi], font),
      fs = Math.min((100 * W * 0.84) / m.w, (100 * H * 0.5) / m.h),
      h = (m.h * fs) / 100,
      r = words.length > 4 ? pick([0, 0, -4, 4]) : pick([0, 0, -4, 4, -90]);
    const vert = r === -90,
      fsv = vert ? Math.min(fs, (100 * H * 0.85) / m.w) : fs,
      hx = vert ? W * 0.5 : W / 2;
    const us = [
      {
        ids: [hi],
        font,
        fs: fsv,
        x: hx,
        y: H / 2,
        r,
        mods: pick(['', 'acc', 'outline', 'outline acc']),
        from: { x: hx, y: H / 2, r: r + rnd(-20, 20), s: 2.8 },
      },
    ];
    const sm = 'f-mono',
      ids = words.map((_, i) => i),
      before = ids.slice(0, hi),
      after = ids.slice(hi + 1),
      hw = (m.w * fs) / 100,
      off = vert ? 0 : h / 2 + (Math.abs(Math.sin((r * Math.PI) / 180)) * hw) / 2,
      vh = (m.h * fsv) / 100;
    const side = (grp, dir) => {
      if (!grp.length) return;
      const mm = measure(grp.map((i) => words[i]).join(' '), sm);
      const f = Math.min(H * 0.045, (100 * W * 0.7) / mm.w);
      const sw = (mm.w * f) / 100,
        y = vert ? H / 2 : H / 2 + dir * (off + f * 0.9),
        x = vert ? W / 2 + dir * (vh / 2 + sw / 2 + W * 0.02) : W / 2;
      us.push({ ids: grp, font: sm, fs: f, x, y, r: 0, mods: '', from: { x, y: y + dir * 70, r: 0, s: 1 } });
    };
    side(before, -1);
    side(after, 1);
    return us;
  }
  function compScatter(words) {
    const cols = 3,
      rows = 3,
      cw = (W * 0.8) / cols,
      ch = (H * 0.76) / rows,
      cells = shuffle([...Array(9).keys()]);
    return words.map((w, i) => {
      const c = cells[i % 9],
        cx = W * 0.1 + ((c % cols) + 0.5) * cw + rnd(-0.06, 0.06) * cw,
        cy = H * 0.12 + (Math.floor(c / cols) + 0.5) * ch + rnd(-0.05, 0.05) * ch;
      const r = pick([0, 0, 0, -90, 90, -7, 7]),
        font = pick(['f-cond', 'f-serif', 'f-impact', 'f-black', 'f-mono']),
        m = measure(w, font),
        vert = Math.abs(r) === 90;
      const fs = Math.min((100 * (vert ? ch * 0.9 : cw * 0.88)) / m.w, (100 * (vert ? cw : ch) * 0.7) / m.h, H * 0.3);
      return {
        ids: [i],
        font,
        fs,
        x: cx,
        y: cy,
        r,
        mods: pick(['', '', 'outline', 'acc']),
        from: { x: cx + rnd(-120, 120), y: cy + rnd(-120, 120), r: r + rnd(-50, 50), s: 0 },
      };
    });
  }
  function compDiag(words) {
    const t = words.join(' '),
      font = pick(['f-cond', 'f-impact', 'f-black']),
      m = measure(t, font),
      r = pick([-12, -8, 8, 12]);
    const fs = Math.min((100 * W * 0.95) / m.w, (100 * H * 0.26) / m.h),
      rad = (r * Math.PI) / 180,
      dx = Math.cos(rad) * W,
      dy = Math.sin(rad) * W;
    const ox = ((-Math.sin(rad) * m.h * fs) / 100) * 1.02,
      oy = ((Math.cos(rad) * m.h * fs) / 100) * 1.02;
    const us = [
      {
        ids: words.map((_, i) => i),
        font,
        fs,
        x: W / 2,
        y: H / 2,
        r,
        mods: pick(['', 'acc']),
        from: { x: W / 2 - dx, y: H / 2 - dy, r, s: 1 },
      },
    ];
    for (const k of [-2, -1, 1, 2])
      us.push({
        deco: true,
        text: t,
        font,
        fs,
        x: W / 2 + k * ox,
        y: H / 2 + k * oy,
        r,
        op: 0.32 / Math.abs(k),
        mods: 'ghost',
        from: { x: W / 2 + k * ox + k * dx * 0.5, y: H / 2 + k * oy + k * dy * 0.5, r, s: 1 },
      });
    return us;
  }
  const SMALL = new Set(
    "a an the to of in on at by for and or but so if is am are was be i my me you your we our it its it's i'm i'll you're that this with from as up oh ooh yeah no do don't can just like".split(
      ' ',
    ),
  );
  const isSmall = (w) => SMALL.has(w.toLowerCase().replace(/[^\p{L}']/gu, ''));
  // one clean line
  function compCenter(words) {
    const f = pick(['f-cond', 'f-black']),
      t = words.join(' '),
      m = measure(t, f),
      fs = Math.min((100 * W * 0.86) / m.w, (100 * H * 0.32) / m.h);
    if (fs < H * 0.07 && words.length > 3) return compStack(words);
    return [
      {
        ids: words.map((_, i) => i),
        font: f,
        fs,
        x: W / 2,
        y: H / 2,
        r: 0,
        mods: '',
        from: { x: W / 2, y: H / 2, r: 0, s: 1 },
      },
    ];
  }
  // poster flow: content words big, little words small, wrapped and centred
  function compFlow(words) {
    const bigF = pick(['f-cond', 'f-black', 'f-impact']),
      smF = pick(['f-serif', 'f-mono']),
      maxW = W * 0.84;
    const lay = (base) => {
      const rows = [];
      let row = [],
        rw = 0;
      words.forEach((w, i) => {
        const sm = isSmall(w) && words.length > 2,
          f = sm ? smF : bigF,
          fs = sm ? base * 0.42 : base,
          m = measure(w, f),
          ww = (m.w * fs) / 100,
          hh = (m.h * fs) / 100,
          gap = base * 0.16;
        if (row.length && rw + gap + ww > maxW) {
          rows.push({ row, rw });
          row = [];
          rw = 0;
        }
        row.push({ i, f, fs, ww, hh });
        rw += (row.length > 1 ? gap : 0) + ww;
      });
      if (row.length) rows.push({ row, rw });
      return rows;
    };
    let base = H * 0.4,
      rows;
    for (let k = 0; k < 30; k++) {
      rows = lay(base);
      const th = rows.reduce((a, r) => a + Math.max(...r.row.map((x) => x.hh)), 0) * 1.02;
      if (th <= H * 0.8 && rows.every((r) => r.rw <= maxW)) break;
      base *= 0.9;
    }
    const tot = rows.reduce((a, r) => a + Math.max(...r.row.map((x) => x.hh)) * 1.02, 0),
      us = [];
    let y = (H - tot) / 2,
      longest = -1,
      lw = 0;
    words.forEach((w, i) => {
      if (!isSmall(w) && w.length > lw) {
        lw = w.length;
        longest = i;
      }
    });
    for (const r of rows) {
      const rh = Math.max(...r.row.map((x) => x.hh));
      let x = (W - r.rw) / 2;
      for (const c of r.row) {
        us.push({
          ids: [c.i],
          font: c.f,
          fs: c.fs,
          x: x + c.ww / 2,
          y: y + rh - c.hh / 2,
          r: 0,
          mods: c.i === longest ? 'acc' : '',
          from: { x: x + c.ww / 2, y: y + rh - c.hh / 2, r: 0, s: 1 },
        });
        x += c.ww + base * 0.16;
      }
      y += rh * 1.02;
    }
    return us;
  }
  // staircase: one word per step, stepping right and down
  function compStair(words) {
    const f = pick(['f-cond', 'f-black']),
      n = words.length,
      ms = words.map((w) => measure(w, f));
    const pad = Math.min(W, H) * 0.03;
    let fs = Math.min((100 * (H * 0.84 - pad * n)) / n / ms[0].h, H * 0.3);
    for (let k = 0; k < 30; k++) {
      const mw = (Math.max(...ms.map((m) => m.w)) * fs) / 100;
      if (mw <= W * 0.84 - (n - 1) * W * 0.03 && n * ((ms[0].h * fs) / 100 + pad) <= H * 0.86) break;
      fs *= 0.92;
    }
    const rowH = (ms[0].h * fs) / 100 + pad,
      step = Math.max(0, (W * 0.84 - (Math.max(...ms.map((m) => m.w)) * fs) / 100) / Math.max(1, n - 1)),
      top = (H - rowH * n) / 2;
    return words.map((w, i) => {
      const ww = (ms[i].w * fs) / 100,
        x = W * 0.08 + i * step + ww / 2,
        y = top + rowH * (i + 0.5);
      return {
        ids: [i],
        font: f,
        fs,
        x,
        y,
        r: 0,
        mods: i % 2 ? 'outline' : i === n - 1 ? 'acc' : '',
        from: { x, y, r: 0, s: 1 },
      };
    });
  }
  // column: every word stretched to the same width
  function compColumn(words) {
    const f = pick(['f-cond', 'f-impact', 'f-black']),
      colW = W * rnd(0.3, 0.42),
      cx = pick([W * 0.3, W / 2, W * 0.7]);
    let us = words.map((w, i) => {
      const m = measure(w, f);
      const fs = (100 * colW) / m.w;
      return { ids: [i], font: f, fs, h: (m.h * fs) / 100 };
    });
    const pad = Math.min(W, H) * 0.025;
    let tot = us.reduce((a, u) => a + u.h + pad, 0);
    const k = Math.min(1, (H * 0.86) / tot);
    us.forEach((u) => {
      u.fs *= k;
      u.h *= k;
    });
    tot = us.reduce((a, u) => a + u.h + pad, 0);
    let y = (H - tot) / 2;
    return us.map((u, i) => {
      const yy = y + u.h / 2 + pad / 2;
      y += u.h + pad;
      return {
        ids: u.ids,
        font: f,
        fs: u.fs,
        x: cx,
        y: yy,
        r: 0,
        mods: i % 3 === 1 ? 'outline' : u.h === Math.max(...us.map((q) => q.h)) ? 'acc' : '',
        from: { x: cx, y: yy, r: 0, s: 1 },
      };
    });
  }
  // split: first half top-left, second half bottom-right in a contrasting face
  function compSplit(words) {
    const h = Math.ceil(words.length / 2),
      A = words.slice(0, h),
      B = words.slice(h),
      fa = pick(['f-serif', 'f-cond']),
      fb = fa === 'f-serif' ? pick(['f-cond', 'f-black']) : 'f-serif';
    const ma = measure(A.join(' '), fa),
      mb = measure(B.join(' '), fb),
      fsa = Math.min((100 * W * 0.66) / ma.w, H * 0.3),
      fsb = Math.min((100 * W * 0.66) / mb.w, H * 0.3);
    const wa = (ma.w * fsa) / 100,
      wb = (mb.w * fsb) / 100;
    return [
      {
        ids: A.map((_, i) => i),
        font: fa,
        fs: fsa,
        x: W * 0.07 + wa / 2,
        y: H * 0.33,
        r: 0,
        mods: '',
        from: { x: W * 0.07 + wa / 2, y: H * 0.33, r: 0, s: 1 },
      },
      {
        ids: B.map((_, i) => i + h),
        font: fb,
        fs: fsb,
        x: W * 0.93 - wb / 2,
        y: H * 0.67,
        r: 0,
        mods: 'acc',
        from: { x: W * 0.93 - wb / 2, y: H * 0.67, r: 0, s: 1 },
      },
    ];
  }
  // grid: words in reading order on a tidy grid, alternating upright / turned
  function compGrid(words) {
    const n = words.length,
      cols = n <= 4 ? 2 : 3,
      rows = Math.ceil(n / cols),
      cw = (W * 0.84) / cols,
      ch = (H * 0.8) / rows,
      f = pick(['f-cond', 'f-black']);
    return words.map((w, i) => {
      const c = i % cols,
        r = Math.floor(i / cols),
        turned = i % 4 === 3 && w.length > 3,
        m = measure(w, f);
      const fs = Math.min((100 * (turned ? ch : cw) * 0.86) / m.w, (100 * (turned ? cw : ch) * 0.72) / m.h),
        x = W * 0.08 + (c + 0.5) * cw,
        y = H * 0.1 + (r + 0.5) * ch;
      return {
        ids: [i],
        font: f,
        fs,
        x,
        y,
        r: turned ? -90 : 0,
        mods: i % 3 === 2 ? 'outline' : '',
        from: { x, y, r: turned ? -90 : 0, s: 1 },
      };
    });
  }
  // ---- controlled chaos ----
  // words alternate horizontal / vertical, laid out left to right
  function compZigzag(words) {
    const f = pick(['f-cond', 'f-black', 'f-impact']),
      dir = pick([-90, 90]),
      ms = words.map((w) => measure(w, f)),
      n = words.length,
      gap = 0.12;
    const foot = (fs) => {
      let w = 0,
        h = 0;
      ms.forEach((m, i) => {
        const v = i % 2 === 1;
        w += ((v ? m.h : m.w) * fs) / 100 + (i ? gap * fs : 0);
        h = Math.max(h, ((v ? m.w : m.h) * fs) / 100);
      });
      return { w, h };
    };
    let fs = H * 0.5;
    for (let k = 0; k < 40; k++) {
      const F = foot(fs);
      if (F.w <= W * 0.88 && F.h <= H * 0.84) break;
      fs *= 0.92;
    }
    const F = foot(fs);
    let x = (W - F.w) / 2;
    return words.map((w, i) => {
      const v = i % 2 === 1,
        m = ms[i],
        fw = ((v ? m.h : m.w) * fs) / 100;
      const cx = x + fw / 2;
      x += fw + gap * fs;
      return {
        ids: [i],
        font: f,
        fs,
        x: cx,
        y: H / 2,
        r: v ? dir : 0,
        mods: v ? (i % 4 === 1 ? 'acc' : 'outline') : '',
        from: { x: cx, y: H / 2, r: v ? dir : 0, s: 1 },
      };
    });
  }
  // longest word runs vertically through the middle, the rest crosses it
  function compCross(words) {
    let li = 0;
    words.forEach((w, i) => {
      if (w.length > words[li].length) li = i;
    });
    const sf = pick(['f-cond', 'f-impact']),
      hf = pick(['f-serif', 'f-black', 'f-mono']),
      dir = pick([-90, 90]);
    const sm = measure(words[li], sf),
      sfs = Math.min((100 * H * 0.9) / sm.w, (100 * W * 0.22) / sm.h),
      thick = (sm.h * sfs) / 100;
    const sx = W * pick([0.38, 0.5, 0.62]);
    const L = words.slice(0, li),
      Rr = words.slice(li + 1),
      side = (arr, room) => {
        if (!arr.length) return 0;
        const m = measure(arr.join(' '), hf);
        return Math.min((100 * room) / m.w, (100 * H * 0.18) / m.h);
      };
    const roomL = sx - thick / 2 - W * 0.06,
      roomR = W - (sx + thick / 2) - W * 0.06,
      fl = side(L, roomL),
      fr = side(Rr, roomR),
      gap = W * 0.02;
    const us = [
      { ids: [li], font: sf, fs: sfs, x: sx, y: H / 2, r: dir, mods: 'acc', from: { x: sx, y: H / 2, r: dir, s: 1 } },
    ];
    if (L.length) {
      const w = (measure(L.join(' '), hf).w * fl) / 100,
        x = sx - thick / 2 - gap - w / 2;
      us.push({
        ids: L.map((_, i) => i),
        font: hf,
        fs: fl,
        x,
        y: H / 2,
        r: 0,
        mods: '',
        from: { x, y: H / 2, r: 0, s: 1 },
      });
    }
    if (Rr.length) {
      const w = (measure(Rr.join(' '), hf).w * fr) / 100,
        x = sx + thick / 2 + gap + w / 2;
      us.push({
        ids: Rr.map((_, i) => i + li + 1),
        font: hf,
        fs: fr,
        x,
        y: H / 2,
        r: 0,
        mods: '',
        from: { x, y: H / 2, r: 0, s: 1 },
      });
    }
    return us;
  }
  // one big word in the middle, the rest runs round the edges like a border
  function compFrame(words) {
    let li = 0;
    words.forEach((w, i) => {
      if (w.length > words[li].length) li = i;
    });
    const rest = words.map((_, i) => i).filter((i) => i !== li),
      f = pick(['f-mono', 'f-cond']),
      cf = pick(['f-black', 'f-serif', 'f-impact']);
    const mx = W * 0.06,
      my = H * 0.07,
      band = Math.min(W, H) * 0.1;
    const sides = [[], [], [], []];
    rest.forEach((id, k) => sides[Math.min(3, Math.floor((k * 4) / rest.length))].push(id));
    const geo = [
      { x: W / 2, y: my + band / 2, r: 0, len: W - 2 * mx - 2 * band },
      { x: W - mx - band / 2, y: H / 2, r: 90, len: H - 2 * my - 2 * band },
      { x: W / 2, y: H - my - band / 2, r: 0, len: W - 2 * mx - 2 * band },
      { x: mx + band / 2, y: H / 2, r: -90, len: H - 2 * my - 2 * band },
    ];
    const us = [];
    sides.forEach((ids, k) => {
      if (!ids.length) return;
      const t = ids.map((i) => words[i]).join(' '),
        m = measure(t, f),
        g = geo[k];
      const fs = Math.min((100 * g.len * 0.9) / m.w, (100 * band * 0.8) / m.h);
      us.push({
        ids,
        font: f,
        fs,
        x: g.x,
        y: g.y,
        r: g.r,
        mods: k === 1 ? 'acc' : '',
        from: { x: g.x, y: g.y, r: g.r, s: 1 },
      });
    });
    const cm = measure(words[li], cf),
      cfs = Math.min((100 * (W - 2 * mx - 2 * band) * 0.8) / cm.w, (100 * (H - 2 * my - 2 * band) * 0.75) / cm.h);
    us.push({
      ids: [li],
      font: cf,
      fs: cfs,
      x: W / 2,
      y: H / 2,
      r: 0,
      mods: pick(['', 'outline']),
      from: { x: W / 2, y: H / 2, r: 0, s: 1 },
    });
    return us;
  }
  // giant vertical word on one side, the rest stacked beside it
  function compTower(words) {
    let li = 0;
    words.forEach((w, i) => {
      if (w.length > words[li].length) li = i;
    });
    const f = pick(['f-cond', 'f-impact']),
      left = pick([true, false]),
      m = measure(words[li], f),
      fs = Math.min((100 * H * 0.92) / m.w, (100 * W * 0.24) / m.h),
      thick = (m.h * fs) / 100;
    const tx = left ? W * 0.05 + thick / 2 : W * 0.95 - thick / 2;
    const us = [
      {
        ids: [li],
        font: f,
        fs,
        x: tx,
        y: H / 2,
        r: left ? -90 : 90,
        mods: 'acc',
        from: { x: tx, y: H / 2, r: left ? -90 : 90, s: 1 },
      },
    ];
    const rest = words.map((_, i) => i).filter((i) => i !== li);
    if (!rest.length) return us;
    const rx0 = left ? tx + thick / 2 + W * 0.04 : W * 0.06,
      rx1 = left ? W * 0.94 : tx - thick / 2 - W * 0.04,
      rw = rx1 - rx0;
    const sub = rest.map((i) => words[i]),
      w0 = W,
      h0 = H;
    W = rw;
    H = h0 * 0.86;
    let st;
    try {
      st = compStack(sub);
    } finally {
      W = w0;
      H = h0;
    }
    for (const u of st) {
      u.ids = u.ids.map((k) => rest[k]);
      u.x += rx0;
      u.y += H * 0.07;
      u.from = { x: u.x, y: u.y, r: u.r || 0, s: 1 };
      us.push(u);
    }
    return us;
  }
  // mixed angles, faces and sizes — seeded, so it's the same every time
  function compChaos(words) {
    const n = words.length,
      cols = n <= 4 ? 2 : n <= 6 ? 3 : 4,
      rows = Math.ceil(n / cols),
      cw = (W * 0.86) / cols,
      ch = (H * 0.82) / rows,
      cells = shuffle([...Array(cols * rows).keys()]);
    return words.map((w, i) => {
      const c = cells[i],
        r = pick([0, 0, 0, 90, -90, -7, 7]),
        f = pick(['f-cond', 'f-serif', 'f-impact', 'f-black', 'f-mono']),
        m = measure(w, f),
        vert = Math.abs(r) === 90;
      const big = 0.55 + Math.min(0.45, w.length / 14);
      const fs = Math.min((100 * (vert ? ch : cw) * 0.92 * big) / m.w, (100 * (vert ? cw : ch) * 0.8 * big) / m.h);
      const x = W * 0.07 + ((c % cols) + 0.5) * cw,
        y = H * 0.09 + (Math.floor(c / cols) + 0.5) * ch;
      return { ids: [i], font: f, fs, x, y, r, mods: pick(['', '', 'outline', 'acc']), from: { x, y, r, s: 1 } };
    });
  }
  // ---- new layouts ----
  // arc: the line bends along an arch (or a smile), every word tilted to follow the curve
  function compArc(words) {
    const f = pick(['f-cond', 'f-black', 'f-impact']),
      down = Math.random() < 0.35,
      ms = words.map((w) => measure(w, f)),
      n = words.length;
    const span = (Math.min(100, 46 + n * 9) * Math.PI) / 180,
      gap = 0.26;
    let fs = H * 0.42,
      R,
      L,
      hh;
    for (let k = 0; k < 50; k++) {
      hh = (ms[0].h * fs) / 100;
      L = ms.reduce((a, m) => a + (m.w * fs) / 100, 0) + gap * fs * (n - 1);
      R = L / span;
      const ew = 2 * R * Math.sin(span / 2) + hh * 1.1,
        eh = R * (1 - Math.cos(span / 2)) + hh * 1.5;
      if (ew <= W * 0.92 && eh <= H * 0.8) break;
      fs *= 0.95;
    }
    const eh = R * (1 - Math.cos(span / 2)) + hh,
      top = (H - eh) / 2,
      us = [];
    const cy = down ? top + eh - hh / 2 - R : top + hh / 2 + R;
    let acc = -span / 2,
      big = 0;
    ms.forEach((m, i) => {
      if (m.w > ms[big].w) big = i;
    });
    ms.forEach((m, i) => {
      const ww = (m.w * fs) / 100,
        a = acc + ww / 2 / R;
      acc += (ww + gap * fs) / R;
      const x = W / 2 + R * Math.sin(a),
        y = down ? cy + R * Math.cos(a) : cy - R * Math.cos(a),
        r = ((down ? -a : a) * 180) / Math.PI;
      us.push({
        ids: [i],
        font: f,
        fs,
        x,
        y,
        r,
        mods: i === big ? 'acc' : i % 3 === 1 ? 'outline' : '',
        from: { x: W / 2, y: down ? cy : cy, r: 0, s: 0.2 },
      });
    });
    return us;
  }
  // pyramid: a tip of one word widening into a base, each row a little bigger
  function compPyramid(words) {
    const f = pick(['f-cond', 'f-black', 'f-impact']),
      n = words.length,
      sizes = [];
    let left = n,
      k = 1;
    while (left > 0) {
      sizes.push(Math.min(k, left));
      left -= k;
      k++;
    }
    if (sizes.length > 1 && sizes[sizes.length - 1] < sizes[sizes.length - 2] - 1) {
      const l = sizes.pop();
      sizes[sizes.length - 1] += l;
    }
    const inv = Math.random() < 0.3;
    if (inv) sizes.reverse(); // upside-down: wide rows first, but words stay in reading order
    const rows = [];
    let i = 0;
    for (const z of sizes) {
      rows.push(words.slice(i, i + z).map((_, j) => i + j));
      i += z;
    }
    const R = rows.length,
      us = rows.map((r, j) => {
        const t = r.map((q) => words[q]).join(' '),
          m = measure(t, f),
          frac = R > 1 ? (inv ? 1 - j / (R - 1) : j / (R - 1)) : 1,
          tw = W * (0.34 + 0.58 * frac);
        const fs = Math.min((100 * tw) / m.w, (100 * H * 0.3) / m.h);
        return { ids: r, font: f, fs, w: (m.w * fs) / 100, h: (m.h * fs) / 100 };
      });
    let tot = us.reduce((a, u) => a + u.h, 0) * 1.04;
    const sc = Math.min(1, (H * 0.84) / tot);
    us.forEach((u) => {
      u.fs *= sc;
      u.w *= sc;
      u.h *= sc;
    });
    tot *= sc;
    let y = (H - tot) / 2;
    const tip = inv ? R - 1 : 0;
    return us.map((u, j) => {
      const yy = y + u.h / 2;
      y += u.h * 1.04;
      return {
        ids: u.ids,
        font: u.font,
        fs: u.fs,
        x: W / 2,
        y: yy,
        r: 0,
        mods: j === tip ? 'acc' : j % 2 ? 'outline' : '',
        from: { x: W / 2, y: inv ? -H * 0.2 : H * 1.2, r: 0, s: 1 },
      };
    });
  }
  // big initial: the first letter as a giant drop-cap, the line set in a block beside it
  function compInitial(words) {
    const cf = pick(['f-serif', 'f-black', 'f-impact']),
      ch = (words[0].match(/\p{L}|\p{N}/u) || [words[0][0]])[0],
      cm = measure(ch, cf);
    const cfs = Math.min((100 * H * 0.86) / cm.h, (100 * W * 0.34) / cm.w),
      cw = (cm.w * cfs) / 100,
      left = Math.random() < 0.65;
    const cx = left ? W * 0.05 + cw / 2 : W * 0.95 - cw / 2;
    const us = [
      {
        deco: true,
        text: ch,
        font: cf,
        fs: cfs,
        x: cx,
        y: H / 2,
        r: 0,
        op: 0.9,
        mods: 'acc',
        from: { x: cx, y: H / 2, r: 0, s: 1.4 },
      },
    ];
    const rx0 = left ? cx + cw / 2 + W * 0.04 : W * 0.05,
      rx1 = left ? W * 0.95 : cx - cw / 2 - W * 0.04,
      rw = rx1 - rx0,
      w0 = W,
      h0 = H;
    let st;
    W = rw;
    H = h0 * 0.8;
    try {
      st = words.length <= 3 ? compStair(words) : compStack(words);
    } finally {
      W = w0;
      H = h0;
    }
    for (const u of st) {
      u.x += rx0;
      u.y += H * 0.1;
      u.from = { x: u.x, y: u.y, r: u.r || 0, s: 1 };
      u.mods = (u.mods || '').replace('acc', '').trim();
      us.push(u);
    }
    return us;
  }
  // caps: one word per row like a magazine cover, rows alternate face, width and side
  function compCaps(words) {
    const fa = pick(['f-black', 'f-impact', 'f-cond']),
      fb = pick(['f-serif', 'f-mono']),
      n = words.length,
      pad = H * 0.012;
    let us = words.map((w, i) => {
      const sm = isSmall(w) && n > 2,
        f = sm ? fb : i % 2 ? fb : fa,
        m = measure(w, f),
        tw = sm ? W * 0.22 : i % 2 ? W * 0.5 : W * 0.78;
      const fs = Math.min((100 * tw) / m.w, (100 * H * 0.34) / m.h);
      return { ids: [i], font: f, fs, w: (m.w * fs) / 100, h: (m.h * fs) / 100, sm };
    });
    let tot = us.reduce((a, u) => a + u.h + pad, 0);
    const k = Math.min(1, (H * 0.78) / tot);
    us.forEach((u) => {
      u.fs *= k;
      u.w *= k;
      u.h *= k;
    });
    tot = us.reduce((a, u) => a + u.h + pad, 0);
    let y = (H - tot) / 2 - H * 0.03,
      big = 0;
    us.forEach((u, i) => {
      if (u.fs * u.w > us[big].fs * us[big].w) big = i;
    });
    return us.map((u, i) => {
      const yy = y + u.h / 2;
      y += u.h + pad;
      const side = u.sm ? 0.5 : i % 2 ? 0.72 : 0.32,
        x = Math.min(W * 0.95 - u.w / 2, Math.max(W * 0.05 + u.w / 2, W * side));
      return {
        ids: u.ids,
        font: u.font,
        fs: u.fs,
        x,
        y: yy,
        r: 0,
        mods: i === big ? 'acc' : u.font === fb && !u.sm ? '' : i % 3 === 2 ? 'outline' : '',
        from: { x: i % 2 ? W * 1.3 : -W * 0.3, y: yy, r: 0, s: 1 },
      };
    });
  }
  // climb: words step up diagonally from one corner to the other, growing as they go
  function compClimb(words) {
    const f = pick(['f-cond', 'f-black', 'f-impact']),
      n = words.length,
      ms = words.map((w) => measure(w, f)),
      up = false,
      mir = Math.random() < 0.4,
      grow = (i) => 0.55 + (0.45 * i) / Math.max(1, n - 1);
    let fs = H * 0.3;
    for (let k = 0; k < 40; k++) {
      const mw = Math.max(...ms.map((m, i) => (m.w * fs * grow(i)) / 100)),
        th = ms.reduce((a, m, i) => a + (m.h * fs * grow(i)) / 100, 0) * 1.02;
      if (mw <= W * 0.62 && th <= H * 0.78) break;
      fs *= 0.93;
    }
    const hs = ms.map((m, i) => ((m.h * fs * grow(i)) / 100) * 1.02),
      ws = ms.map((m, i) => (m.w * fs * grow(i)) / 100),
      tot = hs.reduce((a, b) => a + b, 0);
    let y = up ? (H + tot) / 2 : (H - tot) / 2 - H * 0.03;
    return words.map((w, i) => {
      const t0 = n > 1 ? i / (n - 1) : 0.5,
        t = mir ? 1 - t0 : t0,
        x0 = W * 0.06 + ws[i] / 2,
        x1 = W * 0.94 - ws[i] / 2,
        x = x0 + (x1 - x0) * t,
        yy = up ? y - hs[i] / 2 : y + hs[i] / 2;
      y += up ? -hs[i] : hs[i];
      return {
        ids: [i],
        font: f,
        fs: fs * grow(i),
        x,
        y: yy,
        r: 0,
        mods: i === n - 1 ? 'acc' : i % 2 ? 'outline' : '',
        from: { x: x - W * 0.15, y: yy + (up ? H * 0.2 : -H * 0.2), r: 0, s: 1 },
      };
    });
  }
  // wave: one row of words riding a gentle wave, tilted with the slope
  function compWave(words) {
    const f = pick(['f-cond', 'f-black', 'f-impact', 'f-serif']),
      n = words.length,
      ms = words.map((w) => measure(w, f)),
      gap = 0.42,
      ph = rnd(0, Math.PI);
    let fs = H * 0.3;
    for (let k = 0; k < 40; k++) {
      const tw = ms.reduce((a, m) => a + (m.w * fs) / 100, 0) + gap * fs * (n - 1);
      if (tw <= W * 0.9 && (ms[0].h * fs) / 100 <= H * 0.3) break;
      fs *= 0.94;
    }
    const tw = ms.reduce((a, m) => a + (m.w * fs) / 100, 0) + gap * fs * (n - 1),
      A = Math.min(H * 0.2, (H * 0.86 - (ms[0].h * fs) / 100) / 2);
    let x = (W - tw) / 2,
      big = 0;
    ms.forEach((m, i) => {
      if (m.w > ms[big].w) big = i;
    });
    return words.map((w, i) => {
      const ww = (ms[i].w * fs) / 100,
        cx = x + ww / 2;
      x += ww + gap * fs;
      const t = (cx / W) * Math.PI * 1.6 + ph,
        y = H / 2 + A * Math.sin(t),
        r = Math.cos(t) * 5;
      return {
        ids: [i],
        font: f,
        fs,
        x: cx,
        y,
        r,
        mods: i === big ? 'acc' : i % 3 === 2 ? 'outline' : '',
        from: { x: cx, y: y + (i % 2 ? H * 0.3 : -H * 0.3), r: 0, s: 1 },
      };
    });
  }
  // sandwich: first and last word huge top and bottom, the rest small in between
  function compSandwich(words) {
    const n = words.length,
      bf = pick(['f-black', 'f-impact', 'f-cond']),
      sf = pick(['f-mono', 'f-serif']);
    const big = (i, yf, fromY) => {
      const m = measure(words[i], bf),
        fs = Math.min((100 * W * 0.84) / m.w, (100 * H * 0.34) / m.h);
      return {
        ids: [i],
        font: bf,
        fs,
        x: W / 2,
        y: H * yf,
        r: 0,
        h: (m.h * fs) / 100,
        mods: '',
        from: { x: W / 2, y: fromY, r: 0, s: 1 },
      };
    };
    const top = big(0, 0.25, -H * 0.3),
      bot = big(n - 1, 0.75, H * 1.3);
    bot.mods = 'acc';
    const mid = words.map((_, i) => i).slice(1, -1),
      room = H * 0.5 - (top.h + bot.h) / 2,
      us = [top, bot];
    if (mid.length) {
      const rows = chunk(mid, words, 18),
        rh = Math.max(H * 0.03, (room * 0.8) / rows.length);
      rows.forEach((r, j) => {
        const m = measure(r.map((i) => words[i]).join(' '), sf),
          fs = Math.min((100 * W * 0.7) / m.w, (100 * rh * 0.9) / m.h),
          y = H / 2 + (j - (rows.length - 1) / 2) * rh;
        us.push({ ids: r, font: sf, fs, x: W / 2, y, r: 0, mods: '', from: { x: W / 2, y, r: 0, s: 0 } });
      });
    }
    // keep the big words clear of the middle if it got crowded
    const midH = us.slice(2).reduce((a, u) => a, 0);
    top.y = Math.min(top.y, H / 2 - room / 2 - top.h / 2 + top.h * 0.02);
    bot.y = Math.max(bot.y, H / 2 + room / 2 + bot.h / 2 - bot.h * 0.02);
    return us.map((u) => {
      delete u.h;
      return u;
    });
  }
  // billboard: the key word printed huge and faint behind, the full line crisp on top
  function compBillboard(words) {
    let k = 0;
    words.forEach((w, i) => {
      if ((!isSmall(w) && w.length > words[k].length) || isSmall(words[k])) k = i;
    });
    const df = pick(['f-black', 'f-impact']),
      dm = measure(words[k], df),
      dfs = Math.min((100 * W * 0.96) / dm.w, (100 * H * 0.7) / dm.h);
    const us = [
      {
        deco: true,
        text: words[k],
        font: df,
        fs: dfs,
        x: W / 2,
        y: H / 2,
        r: 0,
        op: 0.16,
        mods: 'outline',
        from: { x: W / 2, y: H / 2, r: 0, s: 1.15 },
      },
    ];
    const w0 = W,
      h0 = H;
    let st;
    W = w0 * 0.86;
    H = h0 * 0.62;
    try {
      st = words.length <= 3 ? compCenter(words) : compStack(words);
    } finally {
      W = w0;
      H = h0;
    }
    for (const u of st) {
      u.x += W * 0.07;
      u.y += H * 0.19;
      u.from = { x: u.x, y: u.y, r: 0, s: 1 };
      us.push(u);
    }
    return us;
  }
  const upr = (d) => {
    d = ((((d + 180) % 360) + 360) % 360) - 180;
    return Math.abs(d) > 90 ? d + (d > 0 ? -180 : 180) : d;
  };
  // ===== 15 prototype layouts =====
  // spiral: the line winds inward, each word following the curve
  function compSpiral(words) {
    const f = pick(['f-cond', 'f-black', 'f-impact']),
      ms = words.map((w) => measure(w, f)),
      n = words.length,
      cx = W / 2,
      cy = H / 2,
      R0 = Math.min(W, H) * 0.36,
      gap = 0.4,
      sx = Math.min(1.3, (W * 0.4) / (Math.min(W, H) * 0.36));
    let fs = H * 0.16,
      ok = false;
    for (let k = 0; k < 50 && !ok; k++) {
      let th = -Math.PI * 0.95,
        R = R0;
      ok = true;
      for (const m of ms) {
        const ww = (m.w * fs) / 100 + gap * fs;
        th += ww / R;
        R = R0 * (1 - (0.42 * (th + Math.PI * 0.95)) / (Math.PI * 2));
        if (R < R0 * 0.4) ok = false;
      }
      if (!ok) fs *= 0.93;
    }
    let th = -Math.PI * 0.95,
      R = R0;
    const us = [];
    ms.forEach((m, i) => {
      const ww = (m.w * fs) / 100;
      const a = th + ww / 2 / R;
      th += (ww + gap * fs) / R;
      R = R0 * (1 - (0.42 * (th + Math.PI * 0.95)) / (Math.PI * 2));
      const rr = R0 * (1 - (0.42 * (a + Math.PI * 0.95)) / (Math.PI * 2)),
        x = cx + rr * Math.cos(a) * sx,
        y = cy + rr * Math.sin(a);
      us.push({
        ids: [i],
        font: f,
        fs,
        x,
        y,
        r: upr((a * 180) / Math.PI + 90),
        mods: i === n - 1 ? 'acc' : i % 3 === 1 ? 'outline' : '',
        from: { x: cx, y: cy, r: 0, s: 0.1 },
      });
    });
    return us;
  }
  // corner: the line runs along the top edge and turns down the right side
  function compCorner(words) {
    const f = pick(['f-cond', 'f-black', 'f-impact']),
      n = words.length,
      h = Math.ceil(n / 2),
      A = words.map((_, i) => i).slice(0, h),
      B = words.map((_, i) => i).slice(h);
    const ma = measure(A.map((i) => words[i]).join(' '), f),
      fa = Math.min((100 * W * 0.72) / ma.w, (100 * H * 0.24) / ma.h),
      ha = (ma.h * fa) / 100,
      wa = (ma.w * fa) / 100;
    const us = [
      {
        ids: A,
        font: f,
        fs: fa,
        x: W * 0.05 + wa / 2,
        y: H * 0.07 + ha / 2,
        r: 0,
        mods: '',
        from: { x: -W * 0.3, y: H * 0.07 + ha / 2, r: 0, s: 1 },
      },
    ];
    if (B.length) {
      const mb = measure(B.map((i) => words[i]).join(' '), f),
        fb = Math.min((100 * (H * 0.88 - ha)) / mb.w, (100 * W * 0.2) / mb.h),
        hb = (mb.h * fb) / 100,
        wb = (mb.w * fb) / 100;
      us.push({
        ids: B,
        font: f,
        fs: fb,
        x: W * 0.95 - hb / 2,
        y: H * 0.07 + ha + H * 0.03 + wb / 2,
        r: 90,
        mods: 'acc',
        from: { x: W * 0.95 - hb / 2, y: H * 1.3, r: 90, s: 1 },
      });
    }
    return us;
  }
  // echo: the line three times, small and faint growing to big and solid
  function compEcho(words) {
    const f = pick(['f-cond', 'f-black', 'f-impact']),
      t = words.join(' '),
      m = measure(t, f),
      fs = Math.min((100 * W * 0.86) / m.w, (100 * H * 0.22) / m.h),
      h = (m.h * fs) / 100;
    const us = [],
      y3 = H * 0.5 + h * 0.9;
    [
      [0.5, 0.22, 2.3],
      [0.72, 0.45, 1.25],
    ].forEach(([k, op, d]) => {
      us.push({
        deco: true,
        text: t,
        font: f,
        fs: fs * k,
        x: W / 2,
        y: y3 - h * d,
        r: 0,
        op,
        mods: '',
        from: { x: W / 2, y: y3, r: 0, s: k },
      });
    });
    us.push({
      ids: words.map((_, i) => i),
      font: f,
      fs,
      x: W / 2,
      y: y3,
      r: 0,
      mods: 'acc',
      from: { x: W / 2, y: H * 0.5, r: 0, s: 0.5 },
    });
    return us;
  }
  // mirror: the line, with a faint upside-down reflection under it
  function compMirror(words) {
    const f = pick(['f-cond', 'f-black', 'f-serif', 'f-impact']),
      t = words.join(' '),
      m = measure(t, f),
      fs = Math.min((100 * W * 0.86) / m.w, (100 * H * 0.3) / m.h),
      h = (m.h * fs) / 100,
      y = H * 0.42;
    return [
      {
        ids: words.map((_, i) => i),
        font: f,
        fs,
        x: W / 2,
        y,
        r: 0,
        mods: '',
        from: { x: W / 2, y: y - H * 0.2, r: 0, s: 1 },
      },
      {
        deco: true,
        text: t,
        font: f,
        fs,
        x: W / 2,
        y: y + h * 1.02,
        r: 0,
        op: 0.28,
        mods: 'mirror',
        from: { x: W / 2, y: y + h * 1.02 + H * 0.2, r: 0, s: 1 },
      },
    ];
  }
  // quote: oversized quotation marks framing the line in a serif face
  function compQuote(words) {
    const f = 'f-serif',
      sw = measure(words.join(' '), f),
      rows = chunk(
        words.map((_, i) => i),
        words,
        words.length > 6 ? 16 : 12,
      );
    const qm = measure('“', f),
      qfs = Math.min(H * 0.55, (100 * H * 0.5) / qm.h),
      qw = (qm.w * qfs) / 100;
    const tw = W * 0.9 - 2 * qw,
      us = [];
    let tot = 0;
    const rs = rows.map((r) => {
      const m = measure(r.map((i) => words[i]).join(' '), f),
        fs = Math.min((100 * tw) / m.w, (100 * H * 0.22) / m.h);
      tot += (m.h * fs) / 100;
      return { r, fs, h: (m.h * fs) / 100 };
    });
    const k = Math.min(1, (H * 0.66) / tot);
    let y = (H - tot * k) / 2;
    rs.forEach((o, j) => {
      const hh = o.h * k;
      us.push({
        ids: o.r,
        font: f,
        fs: o.fs * k,
        x: W / 2,
        y: y + hh / 2,
        r: 0,
        mods: j === rs.length - 1 ? 'acc' : '',
        from: { x: W / 2, y: y + hh / 2 + H * 0.05, r: 0, s: 1 },
      });
      y += hh;
    });
    us.push({
      deco: true,
      text: '“',
      font: f,
      fs: qfs,
      x: W * 0.05 + qw / 2,
      y: H * 0.3,
      r: 0,
      op: 0.5,
      mods: 'acc',
      from: { x: W * 0.05 + qw / 2, y: H * 0.3, r: 0, s: 1.3 },
    });
    us.push({
      deco: true,
      text: '”',
      font: f,
      fs: qfs,
      x: W * 0.95 - qw / 2,
      y: H * 0.72,
      r: 0,
      op: 0.5,
      mods: 'acc',
      from: { x: W * 0.95 - qw / 2, y: H * 0.72, r: 0, s: 1.3 },
    });
    return us;
  }
  // typewriter: small mono text set left like a page, with a block cursor at the end
  function compTypewriter(words) {
    const f = 'f-mono',
      rows = chunk(
        words.map((_, i) => i),
        words,
        14,
      );
    let fs = H * 0.14;
    for (let k = 0; k < 40; k++) {
      const mw = (Math.max(...rows.map((r) => measure(r.map((i) => words[i]).join(' '), f).w)) * fs) / 100;
      if (mw <= W * 0.78 && rows.length * fs * 1.25 <= H * 0.7) break;
      fs *= 0.93;
    }
    const lh = fs * 1.25,
      top = (H - rows.length * lh) / 2,
      x0 = W * 0.12,
      us = [];
    let lastEnd = 0,
      lastY = 0;
    rows.forEach((r, j) => {
      const t = r.map((i) => words[i]).join(' '),
        w = (measure(t, f).w * fs) / 100,
        y = top + lh * (j + 0.5);
      us.push({
        ids: r,
        font: f,
        fs,
        x: x0 + w / 2,
        y,
        r: 0,
        mods: j === rows.length - 1 ? 'acc' : '',
        from: { x: x0 + w / 2, y, r: 0, s: 1 },
      });
      lastEnd = x0 + w;
      lastY = y;
    });
    us.push({
      deco: true,
      text: '▌',
      font: f,
      fs,
      x: lastEnd + fs * 0.45,
      y: lastY,
      r: 0,
      op: 0.8,
      mods: 'acc',
      from: { x: lastEnd + fs * 0.45, y: lastY, r: 0, s: 1 },
    });
    return us;
  }
  // headline: a small kicker above, a giant headline, a small line beneath
  function compHeadline(words) {
    const n = words.length;
    let k = 0;
    words.forEach((w, i) => {
      if ((!isSmall(w) && w.length > words[k].length) || isSmall(words[k])) k = i;
    });
    const before = words.map((_, i) => i).slice(0, k),
      after = words.map((_, i) => i).slice(k + 1),
      hf = pick(['f-black', 'f-impact', 'f-cond']);
    const hm = measure(words[k], hf),
      hfs = Math.min((100 * W * 0.86) / hm.w, (100 * H * 0.42) / hm.h),
      hh = (hm.h * hfs) / 100,
      us = [
        {
          ids: [k],
          font: hf,
          fs: hfs,
          x: W / 2,
          y: H / 2,
          r: 0,
          mods: 'acc',
          from: { x: W / 2, y: H / 2, r: 0, s: 1.3 },
        },
      ];
    const side = (ids, dir, f) => {
      if (!ids.length) return;
      const m = measure(ids.map((i) => words[i]).join(' '), f),
        fs = Math.min((100 * W * 0.7) / m.w, H * 0.07),
        y = H / 2 + dir * (hh / 2 + fs * 0.95);
      us.push({ ids, font: f, fs, x: W / 2, y, r: 0, mods: '', from: { x: W / 2, y: y + dir * H * 0.1, r: 0, s: 1 } });
    };
    side(before, -1, 'f-mono');
    side(after, 1, 'f-serif');
    return us;
  }
  // pillars: the line split into two tall vertical columns side by side
  function compPillars(words) {
    const f = pick(['f-cond', 'f-black', 'f-impact']),
      n = words.length,
      h = Math.ceil(n / 2),
      G = [words.map((_, i) => i).slice(0, h), words.map((_, i) => i).slice(h)].filter((g) => g.length);
    const us = [];
    G.forEach((g, j) => {
      const m = measure(g.map((i) => words[i]).join(' '), f),
        fs = Math.min((100 * H * 0.84) / m.w, (100 * W * 0.2) / m.h),
        x = G.length > 1 ? W * (j ? 0.62 : 0.38) : W / 2;
      us.push({
        ids: g,
        font: f,
        fs,
        x,
        y: H / 2,
        r: -90,
        mods: j ? 'acc' : 'outline',
        from: { x, y: j ? -H * 0.4 : H * 1.4, r: -90, s: 1 },
      });
    });
    return us;
  }
  // banners: each word hangs vertically from the top like a row of flags
  function compBanners(words) {
    const f = pick(['f-cond', 'f-impact', 'f-black']),
      n = words.length,
      ms = words.map((w) => measure(w, f)),
      cw = (W * 0.86) / n;
    let fs = Math.min(...ms.map((m) => Math.min((100 * H * 0.78) / m.w, (100 * cw * 0.85) / m.h)));
    return words.map((w, i) => {
      const len = (ms[i].w * fs) / 100,
        x = W * 0.07 + cw * (i + 0.5),
        y = H * 0.08 + len / 2;
      return {
        ids: [i],
        font: f,
        fs,
        x,
        y,
        r: 90,
        mods: i % 2 ? 'outline' : len === Math.max(...ms.map((m) => (m.w * fs) / 100)) ? 'acc' : '',
        from: { x, y: -len, r: 90, s: 1 },
      };
    });
  }
  // fan: words radiate from a point at the bottom like rays
  function compFan(words) {
    const f = pick(['f-cond', 'f-black', 'f-impact']),
      n = words.length,
      ms = words.map((w) => measure(w, f)),
      ox = W / 2,
      oy = H * 0.96,
      spread = (Math.min(150, 30 + n * 20) * Math.PI) / 180;
    let fs = H * 0.2;
    const maxW = Math.max(...ms.map((m) => m.w));
    for (let k = 0; k < 40; k++) {
      if ((maxW * fs) / 100 + H * 0.12 + (ms[0].h * fs) / 100 <= Math.min(H * 0.84, W * 0.42)) break;
      fs *= 0.93;
    }
    const inner = H * 0.12;
    return words.map((w, i) => {
      const a = -Math.PI / 2 - spread / 2 + spread * (n > 1 ? i / (n - 1) : 0.5),
        len = (ms[i].w * fs) / 100,
        d = inner + len / 2,
        x = ox + d * Math.cos(a),
        y = oy + d * Math.sin(a);
      return {
        ids: [i],
        font: f,
        fs,
        x,
        y,
        r: upr((a * 180) / Math.PI),
        mods: i === n - 1 ? 'acc' : i % 2 ? 'outline' : '',
        from: { x: ox, y: oy, r: upr((a * 180) / Math.PI), s: 0.2 },
      };
    });
  }
  // ransom: every word in a different face, size and slight tilt, packed into rows
  function compRansom(words) {
    const faces = ['f-cond', 'f-serif', 'f-impact', 'f-black', 'f-mono'],
      maxW = W * 0.86,
      cfg = words.map((w, i) => ({
        f: faces[(i * 3 + hashStr(w)) % faces.length],
        k: 0.6 + ((hashStr(w) >>> 3) % 50) / 100,
        r: ((hashStr(w) >>> 5) % 9) - 4,
      }));
    const lay = (base) => {
      const rows = [];
      let row = [],
        rw = 0;
      words.forEach((w, i) => {
        const c = cfg[i],
          m = measure(w, c.f),
          fs = base * c.k,
          ww = (m.w * fs) / 100,
          hh = (m.h * fs) / 100,
          gap = base * 0.18;
        if (row.length && rw + gap + ww > maxW) {
          rows.push({ row, rw });
          row = [];
          rw = 0;
        }
        row.push({ i, c, fs, ww, hh });
        rw += (row.length > 1 ? gap : 0) + ww;
      });
      if (row.length) rows.push({ row, rw });
      return rows;
    };
    let base = H * 0.3,
      rows;
    for (let k = 0; k < 40; k++) {
      rows = lay(base);
      const th = rows.reduce((a, r) => a + Math.max(...r.row.map((x) => x.hh)) * 1.1, 0);
      if (th <= H * 0.78 && rows.every((r) => r.rw <= maxW)) break;
      base *= 0.92;
    }
    const tot = rows.reduce((a, r) => a + Math.max(...r.row.map((x) => x.hh)) * 1.1, 0),
      us = [];
    let y = (H - tot) / 2;
    for (const r of rows) {
      const rh = Math.max(...r.row.map((x) => x.hh)) * 1.1;
      let x = (W - r.rw) / 2;
      for (const c of r.row) {
        us.push({
          ids: [c.i],
          font: c.c.f,
          fs: c.fs,
          x: x + c.ww / 2,
          y: y + rh / 2,
          r: c.c.r,
          mods: c.i % 4 === 1 ? 'acc' : c.i % 4 === 3 ? 'outline' : '',
          from: { x: x + c.ww / 2, y: y + rh / 2, r: c.c.r * 4, s: 0 },
        });
        x += c.ww + base * 0.18;
      }
      y += rh;
    }
    return us;
  }
  // tilt: a stacked block where each row leans the opposite way
  function compTilt(words) {
    const st = compStack(words);
    st.forEach((u, i) => {
      u.r = i % 2 ? 3.5 : -3.5;
      u.fs *= 0.92;
      u.from = { x: u.x + (i % 2 ? W * 0.6 : -W * 0.6), y: u.y, r: u.r * 3, s: 1 };
    });
    return st;
  }
  // bookends: first and last word stand vertical at the edges, the rest in the middle
  function compBookends(words) {
    const n = words.length,
      f = pick(['f-cond', 'f-impact']),
      cf = pick(['f-black', 'f-serif']);
    const side = (i, left) => {
      const m = measure(words[i], f),
        fs = Math.min((100 * H * 0.86) / m.w, (100 * W * 0.16) / m.h),
        th = (m.h * fs) / 100,
        x = left ? W * 0.04 + th / 2 : W * 0.96 - th / 2;
      return {
        u: {
          ids: [i],
          font: f,
          fs,
          x,
          y: H / 2,
          r: left ? -90 : 90,
          mods: left ? '' : 'acc',
          from: { x: left ? -W * 0.2 : W * 1.2, y: H / 2, r: left ? -90 : 90, s: 1 },
        },
        th,
      };
    };
    const a = side(0, true),
      b = side(n - 1, false),
      mid = words.map((_, i) => i).slice(1, -1),
      us = [a.u, b.u];
    if (mid.length) {
      const x0 = W * 0.04 + a.th + W * 0.04,
        x1 = W * 0.96 - b.th - W * 0.04,
        w0 = W,
        h0 = H;
      let st;
      W = x1 - x0;
      H = h0 * 0.8;
      try {
        st = compStack(mid.map((i) => words[i]));
      } finally {
        W = w0;
        H = h0;
      }
      for (const u of st) {
        u.ids = u.ids.map((k) => mid[k]);
        u.x += x0;
        u.y += H * 0.1;
        u.from = { x: u.x, y: u.y, r: 0, s: 1 };
        u.mods = (u.mods || '').replace('acc', '').trim();
        us.push(u);
      }
    }
    return us;
  }
  // diamond: rows grow then shrink, like a diamond
  function compDiamond(words) {
    const f = pick(['f-cond', 'f-black', 'f-impact']),
      n = words.length,
      sizes = [];
    let l = n,
      k = 1,
      up = true;
    while (l > 0) {
      sizes.push(Math.min(k, l));
      l -= k;
      if (up && k >= Math.ceil(Math.sqrt(n))) up = false;
      k += up ? 1 : -1;
      if (k < 1) k = 1;
    }
    const rows = [];
    let i = 0;
    for (const z of sizes) {
      rows.push(words.slice(i, i + z).map((_, j) => i + j));
      i += z;
    }
    const R = rows.length,
      mid = (R - 1) / 2,
      us = rows.map((r, j) => {
        const m = measure(r.map((q) => words[q]).join(' '), f),
          frac = R > 1 ? 1 - Math.abs(j - mid) / Math.max(1, mid) : 1,
          tw = W * (0.3 + 0.55 * frac);
        const fs = Math.min((100 * tw) / m.w, (100 * H * 0.24) / m.h);
        return { ids: r, fs, h: (m.h * fs) / 100 };
      });
    let tot = us.reduce((a, u) => a + u.h, 0) * 1.04;
    const sc = Math.min(1, (H * 0.82) / tot);
    tot *= sc;
    let y = (H - tot) / 2;
    return us.map((u, j) => {
      const hh = u.h * sc,
        yy = y + hh / 2;
      y += hh * 1.04;
      return {
        ids: u.ids,
        font: f,
        fs: u.fs * sc,
        x: W / 2,
        y: yy,
        r: 0,
        mods: Math.abs(j - mid) < 0.6 ? 'acc' : j % 2 ? 'outline' : '',
        from: { x: W / 2, y: H / 2, r: 0, s: 0.2 },
      };
    });
  }
  // ring: the first word large in the centre, the rest orbiting it on an ellipse
  function compRing(words) {
    const n = words.length,
      cf = pick(['f-black', 'f-impact', 'f-serif']),
      rf = pick(['f-cond', 'f-mono']),
      cm = measure(words[0], cf);
    const cfs = Math.min((100 * W * 0.4) / cm.w, (100 * H * 0.3) / cm.h),
      us = [
        {
          ids: [0],
          font: cf,
          fs: cfs,
          x: W / 2,
          y: H / 2,
          r: 0,
          mods: 'acc',
          from: { x: W / 2, y: H / 2, r: 0, s: 0.3 },
        },
      ];
    const rest = words.map((_, i) => i).slice(1),
      rx = W * 0.38,
      ry = H * 0.36;
    rest.forEach((id, j) => {
      const a = -Math.PI / 2 + (j * 2 * Math.PI) / rest.length,
        m = measure(words[id], rf),
        fs = Math.min((100 * W * 0.2) / m.w, H * 0.1),
        x = W / 2 + rx * Math.cos(a),
        y = H / 2 + ry * Math.sin(a);
      us.push({
        ids: [id],
        font: rf,
        fs,
        x,
        y,
        r: 0,
        mods: j % 2 ? 'outline' : '',
        from: { x: W / 2, y: H / 2, r: 0, s: 0 },
      });
    });
    return us;
  }

  // Lyric Stage WSS: a tall, narrow space of the room (a strip beside a
  // stream): the words in rows across its whole width, as big as they fit,
  // with the stack's mix of type, outlines and accent
  function compTall(words) {
    // very narrow (a strip between two pinned bars): the line turned along it
    if (W < 190) return compSpine(words);
    const font = pick(['f-cond', 'f-impact', 'f-black']),
      rows = chunk(
        words.map((_, i) => i),
        words,
        W < 300 ? 7 : 10,
      ),
      bw = W * 0.86,
      pad = H * 0.012;
    const us = rows.map((r) => {
      const m = measure(r.map((i) => words[i]).join(' '), font);
      const fs = Math.min((100 * bw) / m.w, H * 0.2);
      return { ids: r, font, fs, h: (m.h * fs) / 100 };
    });
    let tot = us.reduce((a, u) => a + u.h, 0) + pad * (us.length - 1);
    const k = Math.min(1, (H * 0.84) / tot);
    us.forEach((u) => {
      u.fs *= k;
      u.h *= k;
    });
    tot = us.reduce((a, u) => a + u.h, 0) + pad * (us.length - 1);
    let y = (H - tot) / 2,
      big = 0;
    us.forEach((u, i) => {
      if (u.fs > us[big].fs) big = i;
    });
    us.forEach((u, i) => {
      u.x = W / 2;
      u.y = y + u.h / 2;
      y += u.h + pad;
      u.r = 0;
      u.mods = i === big ? 'acc' : i % 2 && RR() < 0.6 ? 'outline' : '';
      u.from = { x: u.x + (i % 2 ? 1 : -1) * W * 0.7, y: u.y, r: 0, s: 1 };
    });
    return us;
  }

  // Lyric Stage WSS: a very narrow, tall strip: the line turned a quarter
  // along it, in one or two columns, read from bottom to top; the second
  // column in another type, the accent on one of them
  function compSpine(words) {
    const n = words.length,
      f1 = pick(['f-black', 'f-impact', 'f-cond']),
      f2 = pick(['f-serif', 'f-cond', 'f-black'].filter((f) => f !== f1)),
      all = words.map((_, i) => i),
      len = H * 0.88,
      one = measure(words.join(' '), f1),
      two = n >= 3 && (100 * len) / one.w < W * 0.42,
      cols = two ? [all.slice(0, Math.ceil(n / 2)), all.slice(Math.ceil(n / 2))] : [all],
      gap = W * 0.05;
    const us = cols.map((c, i) => {
      const font = i ? f2 : f1,
        m = measure(c.map((k) => words[k]).join(' '), font),
        fs = Math.min((100 * len) / m.w, (W * (two ? 0.4 : 0.72) * 100) / m.h);
      return { ids: c, font, fs, h: (m.h * fs) / 100 };
    });
    const tot = us.reduce((a, u) => a + u.h, 0) + gap * (us.length - 1);
    let x = (W - tot) / 2;
    us.forEach((u, i) => {
      u.x = x + u.h / 2;
      x += u.h + gap;
      u.y = H / 2;
      u.r = -90;
      u.mods = i ? (RR() < 0.5 ? 'outline' : '') : '';
      u.from = { x: u.x, y: u.y + (i % 2 ? -1 : 1) * H * 0.4, r: -90, s: 1 };
    });
    if (us.length > 1 && RR() < 0.5) us[1].mods = 'acc';
    else us[0].mods = (us[0].mods + ' acc').trim();
    return us;
  }

  // Lyric Stage WSS: a low, wide space of the room (a band above or below
  // the streams): one row, or two for a long line, as big as the band allows;
  // the second row in another type, the word sung longest in the accent
  function compWide(words) {
    const n = words.length,
      f1 = pick(['f-black', 'f-impact', 'f-cond']),
      f2 = pick(['f-serif', 'f-cond', 'f-black'].filter((f) => f !== f1)),
      all = words.map((_, i) => i),
      one = measure(words.join(' '), f1),
      // two rows when one would end up much lower than the band
      two = n >= 4 && (100 * W * 0.9) / one.w < H * 0.42,
      rows = two ? [all.slice(0, Math.ceil(n / 2)), all.slice(Math.ceil(n / 2))] : [all],
      gap = H * 0.04;
    const us = rows.map((r, i) => {
      const font = i ? f2 : f1,
        m = measure(r.map((k) => words[k]).join(' '), font),
        fs = Math.min((100 * W * 0.9) / m.w, (H * (two ? 0.4 : 0.7) * 100) / m.h, H * 0.75);
      return { ids: r, font, fs, h: (m.h * fs) / 100 };
    });
    const tot = us.reduce((a, u) => a + u.h, 0) + gap * (us.length - 1);
    let y = (H - tot) / 2;
    us.forEach((u, i) => {
      u.x = W / 2;
      u.y = y + u.h / 2;
      y += u.h + gap;
      u.r = 0;
      u.mods = i ? (RR() < 0.5 ? 'outline' : '') : '';
      u.from = { x: u.x + (i % 2 ? 1 : -1) * W * 0.4, y: u.y, r: 0, s: 1 };
    });
    if (us.length > 1 && RR() < 0.5) us[1].mods = 'acc';
    else us[0].mods = (us[0].mods + ' acc').trim();
    return us;
  }

  const COMPS = {
    wide: compWide,
    tall: compTall,
    zigzag: compZigzag,
    cross: compCross,
    frame: compFrame,
    tower: compTower,
    chaos: compChaos,
    stack: compStack,
    hero: compHero,
    scatter: compScatter,
    diag: compDiag,
    center: compCenter,
    flow: compFlow,
    stair: compStair,
    column: compColumn,
    split: compSplit,
    grid: compGrid,
    arc: compArc,
    pyramid: compPyramid,
    initial: compInitial,
    caps: compCaps,
    climb: compClimb,
    wave: compWave,
    sandwich: compSandwich,
    billboard: compBillboard,
    spiral: compSpiral,
    corner: compCorner,
    echo: compEcho,
    mirror: compMirror,
    quote: compQuote,
    typewriter: compTypewriter,
    headline: compHeadline,
    pillars: compPillars,
    banners: compBanners,
    fan: compFan,
    ransom: compRansom,
    tilt: compTilt,
    bookends: compBookends,
    diamond: compDiamond,
    ring: compRing,
  };
  S.layout = 'auto';
  S.chaos = 0.35;
  S.carry = true;
  // controlled choice: decided by the line itself and where it sits in the verse
  function layoutFor(words, ctx) {
    const n = words.length;
    if (ctx.adlibOnly) return 'center';
    const fits = (L) =>
      ({
        stair: n <= 7,
        column: n <= 7,
        grid: n <= 9,
        zigzag: n >= 2 && n <= 6,
        cross: n >= 3 && n <= 10,
        frame: n >= 4 && n <= 10,
        tower: n >= 3 && n <= 9,
        chaos: n >= 2 && n <= 9,
        arc: n >= 3 && n <= 8,
        pyramid: n >= 3 && n <= 10,
        caps: n >= 3 && n <= 7,
        climb: n >= 3 && n <= 7,
        wave: n >= 3 && n <= 7,
        sandwich: n >= 3 && n <= 12,
        billboard: n >= 2 && n <= 9,
        spiral: n >= 3 && n <= 5,
        corner: n >= 2 && n <= 10,
        echo: n >= 2 && n <= 7,
        mirror: n >= 2 && n <= 8,
        quote: n >= 3 && n <= 14,
        typewriter: n >= 2 && n <= 16,
        headline: n >= 2 && n <= 10,
        pillars: n >= 3 && n <= 10,
        banners: n >= 3 && n <= 7,
        fan: n >= 3 && n <= 5,
        ransom: n >= 3 && n <= 10,
        tilt: n >= 3 && n <= 10,
        bookends: n >= 3 && n <= 9,
        diamond: n >= 4 && n <= 12,
        ring: n >= 4 && n <= 7,
        initial: n >= 2 && n <= 12 && /^[\p{L}\p{N}]/u.test(words[0] || '') && !RTL.test(words.join(' ')),
      })[L] ?? true;
    if (S.layout !== 'auto' && S.layout !== 'classic' && COMPS[S.layout]) return fits(S.layout) ? S.layout : 'flow';
    const scn = sceneOf();
    if (scn && !(ctx.dur && ctx.dur < 1.5) && n > 2) {
      const pool = scn.layouts.filter(fits);
      if (pool.length) {
        const h0 = hashStr((ctx.text || words.join(' ')).toLowerCase());
        // chorus lines: fixed by their text; others: walk the pool through the section
        let j = ctx.chorus ? h0 + (ctx.rep || 0) * 3 : (S.sec.i || 0) + (S.sec.num || 1) * 2 + (ctx.rep || 0);
        let L = pool[j % pool.length];
        if (L === S.prevLay && pool.length > 1) L = pool[(j + 1) % pool.length];
        return L;
      }
    }
    // controlled chaos: a fixed share of lines (picked by the line's own text) get an unconventional structure
    const h = hashStr(words.join(' ').toLowerCase());
    let chaosEff = S.moodOn ? Math.min(1, S.chaos * (0.45 + S.mood.intensity * 1.1)) : S.chaos;
    const scc = sceneOf();
    if (scc) chaosEff = Math.min(1, chaosEff * scc.chaos);
    if (chaosEff > 0 && n >= 3 && !(ctx.dur && ctx.dur < 1.5) && h % 100 < chaosEff * 100) {
      const pool = ['zigzag', 'cross', 'frame', 'tower', 'chaos'].filter(fits);
      if (pool.length) {
        let L = pool[((h >>> 8) + (ctx.rep || 0)) % pool.length];
        if (L === S.prevLay && pool.length > 1) L = pool[((h >>> 8) + (ctx.rep || 0) + 1) % pool.length];
        return L;
      }
    }
    if (n <= 2) return 'hero';
    if (ctx.dur && ctx.dur < 1.5) return n <= 6 ? 'center' : 'flow';
    if (ctx.first) return n <= 6 ? 'hero' : 'diag';
    if (ctx.last) return n <= 9 ? 'stack' : 'flow';
    const pool = (
      n <= 4
        ? [
            'stair',
            'column',
            'grid',
            'split',
            'arc',
            'initial',
            'climb',
            'billboard',
            'headline',
            'echo',
            'mirror',
            'corner',
            'pillars',
            'banners',
            'fan',
            'ring',
          ]
        : n <= 7
          ? [
              'flow',
              'stair',
              'split',
              'column',
              'grid',
              'arc',
              'pyramid',
              'caps',
              'initial',
              'climb',
              'wave',
              'sandwich',
              'billboard',
              'spiral',
              'corner',
              'echo',
              'mirror',
              'quote',
              'typewriter',
              'headline',
              'pillars',
              'banners',
              'fan',
              'ransom',
              'tilt',
              'bookends',
              'diamond',
              'ring',
            ]
          : n <= 12
            ? [
                'flow',
                'split',
                'stack',
                'pyramid',
                'initial',
                'sandwich',
                'quote',
                'typewriter',
                'ransom',
                'tilt',
                'diamond',
                'corner',
                'pillars',
              ]
            : ['flow', 'stack', 'typewriter', 'quote']
    ).filter(fits);
    let L = pool[(ctx.k + (ctx.rep || 0)) % pool.length];
    if (L === S.prevLay && pool.length > 1) L = pool[(ctx.k + (ctx.rep || 0) + 1) % pool.length];
    return L;
  }
  function composeOne(words) {
    if (S.ghost) {
      S.lastComp = 'diag';
      return compDiag(words);
    }
    const n = words.length;
    // a tall, narrow space of the room: rows across it (the other layouts
    // would leave the words tiny there)
    // and a low, wide one: one or two rows along it
    const shape = !S.room || n < 2 || (S.lineCtx && S.lineCtx.adlibOnly) ? '' : W < H * 0.8 ? 'tall' : H < 230 && W > H * 3.2 ? 'wide' : '';
    if (shape) {
      S.lastComp = S.prevLay = shape;
      RNG = seeded(hashStr(words.join(' ').toLowerCase() + '|' + shape + '|' + ((S.lineCtx && S.lineCtx.rep) || 0)));
      try {
        return COMPS[shape](words);
      } finally {
        RNG = null;
      }
    }
    if (S.layout === 'classic') {
      let opts =
        n <= 2
          ? ['hero', 'hero', 'diag']
          : n <= 7
            ? ['hero', 'scatter', 'stack', 'diag', 'stack']
            : n <= 12
              ? ['stack', 'diag', 'hero']
              : ['stack'];
      const f = opts.filter((o) => o !== S.lastComp);
      if (f.length) opts = f;
      S.lastComp = pick(opts);
      return COMPS[S.lastComp](words);
    }
    const ctx = S.lineCtx || {};
    S.lastComp = layoutFor(words, ctx);
    S.prevLay = S.lastComp;
    RNG = seeded(hashStr(words.join(' ').toLowerCase() + '|' + S.lastComp + '|' + ((S.lineCtx && S.lineCtx.rep) || 0))); // same line -> same design, every time
    try {
      const us = COMPS[S.lastComp](words);
      if (ctx.chorus) {
        let big = null;
        for (const u of us) if (!u.deco && (!big || u.fs > big.fs)) big = u;
        if (big) big.mods = (big.mods || '').replace('outline', '').trim() + ' acc';
      }
      if (ctx.adlibOnly)
        for (const u of us) {
          u.fs *= 0.6;
          u.mods = '';
          u.font = 'f-serif';
        }
      return us;
    } finally {
      RNG = null;
    }
  }

  // run a composition inside one screen's box (compositions use W,H as their canvas)
  function inScreen(scr, fn) {
    const w = W,
      h = H;
    W = scr.w;
    H = scr.h;
    try {
      return fn();
    } finally {
      W = w;
      H = h;
    }
  }
  function compose(words) {
    const R0 = streamOn() && S.idx >= 0 ? S.scene : S.region || S.scene;
    return [
      {
        scr: R0,
        units: inScreen(R0, () => {
          const us = streamOn() && S.idx >= 0 ? compStream(words) : declutter(composeOne(words), words);
          if (RTL.test(words.join(' ')))
            for (const u of us) {
              u.x = W - u.x;
              if (u.from) u.from.x = W - u.from.x;
              if (u.r) u.r = -u.r;
            }
          S.followZ = 0;
          if (
            camEff() === 'follow' &&
            camOn() &&
            words.length >= 4 &&
            !(S.lineCtx && S.lineCtx.dur && S.lineCtx.dur < 2) &&
            camPick(words)
          ) {
            let Z = 1.6;
            for (const u of us) {
              if (u.deco) continue;
              const b = boxOf(u, words);
              Z = Math.min(Z, (0.8 * W) / Math.max(1, b.x1 - b.x0), (0.62 * H) / Math.max(1, b.y1 - b.y0));
            }
            if (Z >= 1.3) {
              const cx = W / 2,
                cy = H / 2;
              for (const u of us) {
                u.x = cx + (u.x - cx) * Z;
                u.y = cy + (u.y - cy) * Z;
                u.fs *= Z;
                if (u.from) {
                  u.from.x = cx + (u.from.x - cx) * Z;
                  u.from.y = cy + (u.from.y - cy) * Z;
                }
              }
              S.followZ = Z;
              const L = S.lastComp || '',
                path = ['arc', 'spiral', 'wave', 'climb', 'banners', 'fan', 'zigzag', 'chaos', 'diag'],
                stacked = [
                  'stack',
                  'caps',
                  'pyramid',
                  'diamond',
                  'typewriter',
                  'quote',
                  'sandwich',
                  'stair',
                  'column',
                  'tilt',
                  'tower',
                  'headline',
                  'split',
                  'grid',
                ],
                rows = new Set(us.filter((u) => !u.deco).map((u) => Math.round(u.y / (H * 0.08)))).size,
                h = hashStr(words.join(' ') + '|shot');
              S.camShot = path.includes(L)
                ? h % 4 === 0
                  ? 'open'
                  : 'follow'
                : stacked.includes(L) && rows >= 2
                  ? h % 3 === 0
                    ? 'open'
                    : 'crane'
                  : rows <= 1
                    ? h % 2
                      ? 'dolly'
                      : 'open'
                    : ['follow', 'open', 'dolly'][h % 3];
            }
          }
          if (camEff() === 'stream' && camOn() && S.lastComp !== 'stream') {
            let y0 = 1e9,
              y1 = -1e9;
            for (const u of us) {
              if (u.deco) continue;
              const b = boxOf(u, words);
              y0 = Math.min(y0, b.y0);
              y1 = Math.max(y1, b.y1);
            }
            const f = y1 > y0 ? Math.max(0.55, Math.min(1, (0.4 * H) / (y1 - y0))) : 1;
            if (f < 1) {
              const cx = W / 2,
                cy = (y0 + y1) / 2;
              for (const u of us) {
                u.x = cx + (u.x - cx) * f;
                u.y = cy + (u.y - cy) * f;
                u.fs *= f;
                if (u.from) {
                  u.from.x = cx + (u.from.x - cx) * f;
                  u.from.y = cy + (u.from.y - cy) * f;
                }
              }
            }
          }
          return us;
        }),
      },
    ];
  }
  // real footprint of a unit (rotated box), then shrink anything that touches until nothing overlaps
  function boxOf(u, words) {
    const txt = u.deco ? u.text : u.ids.map((i) => words[i]).join(' '),
      m = measure(txt, u.font),
      k = u.fs / 100;
    const w = m.w * k,
      h = m.h * k,
      a = Math.abs(((u.r || 0) * Math.PI) / 180),
      c = Math.cos(a),
      sn = Math.sin(a);
    const bw = w * c + h * sn,
      bh = w * sn + h * c;
    return { x0: u.x - bw / 2, x1: u.x + bw / 2, y0: u.y - bh / 2, y1: u.y + bh / 2, w, h };
  }
  function declutter(units, words) {
    const real = units.filter((u) => !u.deco);
    if (real.length < 2 && !real.some((u) => boxOf(u, words).x1 > W)) return fit(units, words);
    const pad = Math.min(W, H) * 0.012;
    real.forEach((u) => (u.fs0 = u.fs0 || u.fs));
    for (let it = 0; it < 80; it++) {
      let hit = false;
      const B = real.map((u) => boxOf(u, words));
      for (let i = 0; i < real.length; i++)
        for (let j = i + 1; j < real.length; j++) {
          const a = B[i],
            b = B[j];
          if (a.x0 < b.x1 + pad && b.x0 < a.x1 + pad && a.y0 < b.y1 + pad && b.y0 < a.y1 + pad) {
            hit = true;
            // shrink the bigger one more; also nudge them apart along the axis of least overlap
            const big = a.w * a.h > b.w * b.h ? i : j,
              sm = big === i ? j : i;
            if (real[big].fs > real[big].fs0 * 0.5) real[big].fs *= 0.92;
            if (real[sm].fs > real[sm].fs0 * 0.6) real[sm].fs *= 0.97;
            const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0),
              oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
            const ui = real[i],
              uj = real[j];
            if (ox < oy) {
              const d = (ui.x < uj.x ? -1 : 1) * (ox + pad) * 0.3;
              ui.x += d;
              uj.x -= d;
            } else {
              const d = (ui.y < uj.y ? -1 : 1) * (oy + pad) * 0.3;
              ui.y += d;
              uj.y -= d;
            }
          }
        }
      if (!hit) break;
    }
    return fit(units, words);
  }
  // keep every unit fully inside the scene
  function fit(units, words) {
    // in the room the scene's edges fade out (css/kinetic.css): a wider margin
    const m = Math.max(Math.min(W, H) * 0.02, S.room ? 16 : 0);
    for (const u of units) {
      if (u.deco) continue;
      for (let k = 0; k < 8; k++) {
        const b = boxOf(u, words);
        const bw = b.x1 - b.x0,
          bh = b.y1 - b.y0;
        if (bw > W - 2 * m || bh > H - 2 * m) {
          u.fs *= 0.9;
          continue;
        }
        if (b.x0 < m) u.x += m - b.x0;
        if (b.x1 > W - m) u.x -= b.x1 - (W - m);
        if (b.y0 < m) u.y += m - b.y0;
        if (b.y1 > H - m) u.y -= b.y1 - (H - m);
        break;
      }
      u.from.x += 0;
    }
    return units;
  }

  // biggest rectangle that sits fully inside the screens (so a line never gets cut by the dead corners)
  function bestRect(scs) {
    const xs = [...new Set(scs.flatMap((r) => [r.x, r.x + r.w]))].sort((a, b) => a - b),
      ys = [...new Set(scs.flatMap((r) => [r.y, r.y + r.h]))].sort((a, b) => a - b);
    const ok = (x, y) => scs.some((r) => x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h);
    const C = xs
      .slice(0, -1)
      .map((x, i) => ys.slice(0, -1).map((y, j) => ok((x + xs[i + 1]) / 2, (y + ys[j + 1]) / 2)));
    let best = null,
      ba = 0;
    for (let i1 = 0; i1 < xs.length - 1; i1++)
      for (let i2 = i1 + 1; i2 < xs.length; i2++)
        for (let j1 = 0; j1 < ys.length - 1; j1++)
          for (let j2 = j1 + 1; j2 < ys.length; j2++) {
            let all = true;
            for (let i = i1; i < i2 && all; i++)
              for (let j = j1; j < j2; j++)
                if (!C[i][j]) {
                  all = false;
                  break;
                }
            if (!all) continue;
            const w = xs[i2] - xs[i1],
              h = ys[j2] - ys[j1];
            if (w * h > ba) {
              ba = w * h;
              best = { x: xs[i1], y: ys[j1], w, h };
            }
          }
    return best || scs[0];
  }

  /* ---------- line rendering ---------- */
  const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u,
    RTL = /[\p{Script=Arabic}\p{Script=Hebrew}]/u;
  const SEG =
    typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'word' }) : null;
  // split a line into words; Chinese/Japanese have no spaces, so segment them into words/characters
  function tokenize(text) {
    if (!CJK.test(text)) return text.split(/\s+/).filter(Boolean);
    const out = [];
    if (SEG) {
      for (const sg of SEG.segment(text)) {
        const t = sg.segment.trim();
        if (!t) continue;
        if (!sg.isWordLike && out.length && /^[\p{P}\p{S}]+$/u.test(t)) {
          out[out.length - 1] += t;
          continue;
        }
        out.push(t);
      }
    } else for (const ch of text.replace(/\s+/g, '')) out.push(ch);
    // merge tiny fragments so a line isn't 30 one-character units
    const m = [];
    for (const t of out) {
      if (m.length && m[m.length - 1].length < 2 && CJK.test(t) && t.length < 2) m[m.length - 1] += t;
      else m.push(t);
    }
    return m;
  }
  function wordTimes(words, t0, t1) {
    const span = Math.min((t1 - t0) * 0.72, words.length * 0.42),
      wt = words.map((w) => w.length + 2),
      tot = wt.reduce((a, b) => a + b, 0);
    let acc = 0;
    return wt.map((x) => {
      const t = t0 + (span * acc) / tot;
      acc += x;
      return t;
    });
  }
  function fallOut(e, stagger = 55) {
    let k = 0,
      end = 0;
    const vh = innerHeight;
    for (const el of e.querySelectorAll('.u')) {
      if (el.style.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (!r.height) continue;
      const f = S.exitFast || 1,
        dist = vh - r.top + r.height * 0.15 + 60,
        dur = Math.round((650 + 520 * Math.min(1.6, dist / vh)) * f),
        delay = Math.round(k++ * stagger * f);
      el.animate(
        [
          { translate: '0 0', rotate: '0deg', opacity: 1 },
          { opacity: 1, offset: 0.35 },
          {
            translate: `${rnd(-r.width * 0.15, r.width * 0.15)}px ${dist}px`,
            rotate: `${rnd(-28, 28)}deg`,
            opacity: 0,
          },
        ],
        { duration: dur, delay, easing: 'cubic-bezier(.5,0,.85,.4)', fill: 'forwards' },
      );
      end = Math.max(end, delay + dur);
    }
    return end;
  }
  // y (in scene coords) that is fully above the top of the whole canvas
  const aboveTop = (i = 0) => -(S.scene ? S.scene.y : 0) - H * 0.45 - i * H * 0.08;
  const THEMES = {
    slam: {
      in: (u, i) => ({ x: u.x + (i % 2 ? 1 : -1) * W * 0.7, y: u.y, r: u.r || 0, s: 1 }),
      out: (e, sc) => {
        e.style.transform = `translateX(${pick([-1, 1]) * sc.w * 0.6}px) skewX(${rnd(-20, 20)}deg)`;
        e.style.opacity = 0;
      },
    },
    drop: { in: (u) => ({ x: u.x, y: aboveTop(), r: (u.r || 0) + rnd(-8, 8), s: 1 }), out: (e) => fallOut(e, 30) },
    zoom: {
      in: (u) => ({ x: u.x, y: u.y, r: u.r || 0, s: 3.2 }),
      out: (e) => {
        e.style.transform = 'scale(2.2)';
        e.style.opacity = 0;
      },
    },
    spin: {
      in: (u) => ({ x: u.x, y: u.y, r: (u.r || 0) + pick([-1, 1]) * 160, s: 0.15 }),
      out: (e) => {
        e.style.transform = `rotate(${pick([-1, 1]) * 30}deg) scale(.2)`;
        e.style.opacity = 0;
      },
    },
    fade: {
      in: (u) => ({ x: u.x, y: u.y + H * 0.03, r: u.r || 0, s: 1.04 }),
      out: (e) => {
        e.style.transform = `translateY(${-H * 0.03}px)`;
        e.style.opacity = 0;
      },
    },
    wipe: {
      in: (u) => ({ x: u.x, y: u.y, r: u.r || 0, s: 1 }),
      out: (e, sc) => {
        e.style.transform = `translateX(${sc.w * 0.15}px)`;
        e.style.opacity = 0;
      },
    },
    rise: {
      in: (u) => ({ x: u.x, y: u.y + H * 0.06, r: u.r || 0, s: 1 }),
      out: (e, sc) => {
        e.style.transform = `translateY(${-sc.h * 0.3}px)`;
        e.style.opacity = 0;
      },
    },
    glitch: {
      in: (u) => ({ x: u.x, y: u.y, r: u.r || 0, s: 1 }),
      out: (e) => {
        e.classList.add('ex-glitch');
      },
    },
    pop: {
      in: (u) => ({ x: u.x, y: u.y, r: u.r || 0, s: 0.3 }),
      out: (e) => {
        e.style.transform = 'scale(.6)';
        e.style.opacity = 0;
      },
    },
    collide: {
      in: (u) => ({ x: u.x, y: u.y, r: u.r || 0, s: 1 }),
      out: (e, sc) => {
        const cx = sc.w / 2,
          cy = sc.h / 2;
        for (const el of e.querySelectorAll('.u')) {
          if (el.style.visibility === 'hidden') continue;
          const m = /translate\(([-\d.]+)px, ?([-\d.]+)px\)/.exec(el.style.transform) || [0, cx, cy],
            dx = m[1] - cx,
            dy = m[2] - cy,
            d = Math.hypot(dx, dy) || 1;
          el.animate(
            [
              { translate: '0 0', scale: 1, opacity: 1 },
              { translate: `${(dx / d) * sc.w * 0.35}px ${(dy / d) * sc.h * 0.35}px`, scale: 1.6, opacity: 0 },
            ],
            { duration: Math.round(520 * (S.exitFast || 1)), easing: 'cubic-bezier(.1,.7,.3,1)', fill: 'forwards' },
          );
        }
      },
    },
    gravity: {
      in: (u, i) => ({ x: u.x + rnd(-W * 0.03, W * 0.03), y: aboveTop(i), r: (u.r || 0) + rnd(-14, 14), s: 1 }),
      out: (e) => fallOut(e, 55),
    },
    // 3D
    flip: {
      in: (u) => ({ x: u.x, y: u.y, r: u.r || 0, s: 1, ex: 'rotateX(-100deg)', id: 'rotateX(0deg)' }),
      out: (e) => {
        e.style.transform = 'perspective(1600px) rotateX(85deg)';
        e.style.opacity = 0;
      },
    },
    swing: {
      in: (u, i) => ({ x: u.x, y: u.y, r: u.r || 0, s: 1, ex: `rotateY(${i % 2 ? 95 : -95}deg)`, id: 'rotateY(0deg)' }),
      out: (e) => {
        e.style.transform = 'perspective(1600px) rotateY(-80deg)';
        e.style.opacity = 0;
      },
    },
    // shape
    stretch: {
      in: (u, i) => ({
        x: u.x + (i % 2 ? 1 : -1) * W * 0.25,
        y: u.y,
        r: u.r || 0,
        s: 1,
        ex: 'scale(3.2,.35)',
        id: 'scale(1,1)',
      }),
      out: (e, sc) => {
        e.style.transform = `translateX(${sc.w * 0.2}px) scale(3,.3)`;
        e.style.opacity = 0;
      },
    },
    squash: {
      in: (u) => ({ x: u.x, y: u.y, r: u.r || 0, s: 1, ex: 'scale(1.4,0)', id: 'scale(1,1)' }),
      out: (e) => {
        e.style.transform = 'scale(1.3,0)';
        e.style.opacity = 0;
      },
    },
    rubber: {
      in: (u) => ({ x: u.x, y: u.y, r: u.r || 0, s: 1, ex: 'scale(.2,1.9)', id: 'scale(1,1)' }),
      out: (e) => {
        e.style.transform = 'scale(.1,1.6)';
        e.style.opacity = 0;
      },
    },
    skew: {
      in: (u) => ({ x: u.x, y: u.y + H * 0.25, r: u.r || 0, s: 1, ex: 'skewX(-38deg)', id: 'skewX(0deg)' }),
      out: (e, sc) => {
        e.style.transform = `translateY(${-sc.h * 0.2}px) skewX(35deg)`;
        e.style.opacity = 0;
      },
    },
    // movement
    fly: {
      in: (u) => {
        const a = Math.random() * Math.PI * 2,
          d = Math.max(W, H) * 0.8;
        return { x: u.x + Math.cos(a) * d, y: u.y + Math.sin(a) * d, r: (u.r || 0) + rnd(-120, 120), s: 0.6 };
      },
      out: (e, sc) => {
        const a = Math.random() * Math.PI * 2;
        e.style.transform = `translate(${Math.cos(a) * sc.w * 0.6}px,${Math.sin(a) * sc.h * 0.6}px) rotate(${rnd(-60, 60)}deg)`;
        e.style.opacity = 0;
      },
    },
    orbit: {
      in: (u) => {
        const cx = W / 2,
          cy = H / 2,
          dx = u.x - cx,
          dy = u.y - cy,
          a = pick([-1, 1]) * 1.4,
          c = Math.cos(a),
          sn = Math.sin(a);
        return { x: cx + dx * c - dy * sn, y: cy + dx * sn + dy * c, r: (u.r || 0) + a * 57, s: 0.5 };
      },
      out: (e) => {
        e.style.transform = `rotate(${pick([-1, 1]) * 45}deg) scale(.4)`;
        e.style.opacity = 0;
      },
    },
    // reveals
    split: {
      in: (u) => ({ x: u.x, y: u.y, r: u.r || 0, s: 1 }),
      out: (e) => {
        e.style.transform = 'scale(1,.02)';
        e.style.opacity = 0;
      },
    },
    iris: {
      in: (u) => ({ x: u.x, y: u.y, r: u.r || 0, s: 1.08 }),
      out: (e) => {
        e.style.transform = 'scale(.85)';
        e.style.opacity = 0;
      },
    },
    // letter by letter
    cascade: {
      letters: true,
      in: (u) => ({ x: u.x, y: u.y, r: u.r || 0, s: 1 }),
      out: (e, sc) => {
        e.style.transform = `translateY(${sc.h * 0.25}px)`;
        e.style.opacity = 0;
      },
    },
    wave: {
      letters: true,
      in: (u) => ({ x: u.x, y: u.y, r: u.r || 0, s: 1 }),
      out: (e, sc) => {
        e.style.transform = `translateY(${-sc.h * 0.2}px)`;
        e.style.opacity = 0;
      },
    },
  };
  const THEME_SETS = {
    mixed: Object.keys(THEMES).filter((t) => t !== 'glitch'),
    energetic: [
      'collide',
      'gravity',
      'slam',
      'drop',
      'pop',
      'spin',
      'zoom',
      'stretch',
      'squash',
      'rubber',
      'fly',
      'flip',
      'skew',
    ],
    smooth: ['fade', 'wipe', 'rise', 'zoom', 'iris', 'split', 'swing', 'cascade', 'wave', 'orbit'],
    letters: ['cascade', 'wave'],
  };
  S.theme = 'mixed';
  function pickTheme() {
    if (S.low) return pick(['fade', 'rise', 'wipe']);
    if (THEMES[S.theme] && S.theme !== 'glitch') return S.theme;
    // a chorus line always gets the same transition, so the chorus feels like a recurring 'shot'
    if (S.lineCtx && S.lineCtx.chorus && S.lineCtx.text) {
      const scn0 = sceneOf();
      const set = (scn0 && S.theme === 'mixed' ? scn0.themes : THEME_SETS[S.theme] || THEME_SETS.mixed).filter(
        (t) => t !== 'glitch',
      );
      let j = hashStr(S.lineCtx.text.toLowerCase()) + (S.lineCtx.rep || 0) * 5,
        t = set[j % set.length];
      if (t === S.lastTheme && set.length > 1) t = set[(j + 1) % set.length];
      return (S.lastTheme = t);
    }
    let set = THEME_SETS[S.theme] || THEME_SETS.mixed;
    if (S.theme === 'mixed' && S.moodOn) {
      const m = S.moodNow;
      set = m < 0.35 ? THEME_SETS.smooth : m > 0.66 ? THEME_SETS.energetic : set;
    }
    const scn = sceneOf();
    if (scn && S.theme === 'mixed') set = scn.themes;
    const o = set.filter((t) => t !== S.lastTheme);
    return (S.lastTheme = pick(o.length ? o : set));
  }
  function build(words, times, lineT, lineDur, custom) {
    const g = document.createElement('div');
    g.className = 'grp';
    const parts = custom ? [{ scr: S.scene, units: custom }] : compose(words),
      U = [],
      spans = [],
      P = [];
    let th = pickTheme();
    if (THEMES[th] && THEMES[th].letters && RTL.test(words.join(' '))) th = 'fade';
    const TH = THEMES[th];
    // fast lines (rap verses): squeeze every animation so it finishes well inside the line
    let fast = lineDur && lineDur < 2.4 ? Math.max(0.28, lineDur / 2.4) : 1;
    if (S.moodOn) {
      const b = S.mood.bpm,
        sp = b ? (b > 140 ? 0.82 : b < 85 ? 1.25 : 1) : 1,
        e = S.moodNow < 0.3 ? 1.15 : S.moodNow > 0.7 ? 0.88 : 1;
      fast = Math.min(1.35, fast * sp * e);
    }
    for (const part of parts) {
      const sc = part.scr,
        box = document.createElement('div'),
        exit = document.createElement('div'),
        cam = document.createElement('div');
      box.className = 'box';
      exit.className = 'exit';
      cam.className = 'cam';
      Object.assign(box.style, { left: sc.x + 'px', top: sc.y + 'px', width: sc.w + 'px', height: sc.h + 'px' });
      box.appendChild(exit);
      exit.appendChild(cam);
      g.appendChild(box);
      P.push({ scr: sc, exit, cam });
      if (S.ghost)
        part.units.forEach((u) => {
          u.mods = 'ghost';
          u.op = u.deco ? u.op * 0.6 : 0.45;
        });
      for (const u of part.units) {
        const el = document.createElement('div');
        el.className = 'u ' + u.font + ' ' + (u.mods || '');
        el.style.fontSize = u.fs + 'px';
        if (u.deco) {
          if ((u.mods || '').includes('mirror')) {
            const sp = document.createElement('span');
            sp.style.cssText =
              'display:inline-block;transform:scaleY(-1);-webkit-mask-image:linear-gradient(to top,#000,transparent 85%)';
            sp.textContent = u.text;
            el.appendChild(sp);
          } else el.textContent = u.text;
        } else {
          if (RTL.test(words.join(' '))) el.dir = 'rtl';
          u.ids.forEach((id, j) => {
            const sp = document.createElement('span');
            sp.className = 'ws';
            sp.textContent = words[id];
            el.appendChild(sp);
            if (j < u.ids.length - 1) el.appendChild(document.createTextNode(CJK.test(words[id]) ? '' : ' '));
            spans.push({ el: sp, t: times[id], w: words[id], i: id, next: times[id + 1] ?? null });
          });
        }
        const fr = inScreen(sc, () => TH.in(u, U.length));
        el.classList.add('t-' + th);
        if (fast < 1) {
          el.style.transitionDuration = (0.7 * fast).toFixed(2) + 's';
          el.style.transitionDelay = '0s';
          el.style.animationDuration = (0.45 * fast).toFixed(2) + 's';
        } else if (fast > 1.02) el.style.transitionDuration = (0.9 * fast).toFixed(2) + 's';
        const pre = fr.ex ? 'perspective(1600px) ' : '',
          post = fr.ex ? ' ' + fr.ex : '',
          postF = fr.ex ? ' ' + fr.id : '';
        el.style.transform = pre + T(fr.x, fr.y, fr.r, fr.s) + post;
        el.style.opacity = 0;
        // reveal masks (wipe/rise/split/iris) would clip the glow into a hard box once finished -> drop the mask after the reveal
        if (th === 'wipe' || th === 'rise' || th === 'split' || th === 'iris')
          el.addEventListener('transitionend', (ev) => {
            if (ev.propertyName === 'clip-path' && el.classList.contains('on')) el.style.clipPath = 'none';
          });
        if (TH.letters && !u.deco) {
          let li = 0;
          for (const sp of el.querySelectorAll('.ws')) {
            const txt = sp.textContent,
              trail = /\s$/.test(txt);
            sp.textContent = '';
            for (const ch of txt.trimEnd()) {
              const l = document.createElement('span');
              l.className = 'l';
              l.textContent = ch;
              l.style.setProperty('--i', li++ % 14);
              sp.appendChild(l);
            }
            if (trail) sp.appendChild(document.createTextNode(' '));
          }
        }
        cam.appendChild(el);
        const key = u.deco
          ? null
          : u.ids
              .map((i) => words[i])
              .join(' ')
              .toLowerCase()
              .replace(/[^\p{L}\p{N}' ]/gu, '');
        const rec = {
          el,
          t: u.deco ? lineT : Math.min(...u.ids.map((i) => times[i])),
          final: pre + T(u.x, u.y, u.r || 0, 1) + postF,
          from: el.style.transform,
          op: u.op ?? 1,
          on: false,
          key,
          deco: !!u.deco,
          theta: u.theta,
          geo: { x: u.x, y: u.y, r: u.r || 0, fs: u.fs },
        };
        // a word that was on screen in the previous line travels from its old spot instead of re-entering
        const old = S.carryFrom && key && S.carryFrom.find((o) => o.key === key && o.on && !o.used);
        if (old && S.carry && !fr.ex) {
          old.used = true;
          old.el.style.visibility = 'hidden';
          rec.from = T(old.geo.x, old.geo.y, old.geo.r, old.geo.fs / u.fs);
          el.style.transform = rec.from;
          el.style.opacity = 1;
          el.classList.remove('t-' + th);
          el.classList.add('t-carry', 'carried');
          rec.t = lineT;
        }
        if (th === 'collide' && !u.deco && !el.classList.contains('carried')) rec.collide = true;
        U.push(rec);
      }
    }
    if (th === 'collide') {
      const C = U.filter((r) => r.collide),
        sc = parts[0].scr,
        dur = Math.round(1000 * Math.max(0.45, fast));
      C.forEach((r, k) => {
        const mate = C[k ^ 1] || null,
          g0 = r.geo,
          mid = mate ? { x: (g0.x + mate.geo.x) / 2, y: (g0.y + mate.geo.y) / 2 } : { x: sc.w / 2, y: g0.y };
        let dir = Math.sign(g0.x - mid.x) || (k % 2 ? 1 : -1);
        const st = T(mid.x + dir * sc.w * 0.75, mid.y + (g0.y - mid.y) * 0.3, g0.r, 1),
          hit = T(mid.x + dir * sc.w * 0.012, mid.y, g0.r, 0.55) + ' scale(.6,1.35)',
          over = T(g0.x, g0.y, g0.r, 1.16) + ' scale(1.12,.9)',
          fin = T(g0.x, g0.y, g0.r, 1) + ' scale(1,1)';
        r.kf = [
          { transform: st + ' scale(1,1)', offset: 0, easing: 'cubic-bezier(.5,0,.9,.5)' },
          { transform: hit, offset: 0.42, easing: 'cubic-bezier(.1,.8,.3,1)' },
          { transform: over, offset: 0.72, easing: 'cubic-bezier(.3,0,.3,1)' },
          { transform: fin, offset: 1 },
        ];
        r.kfDur = dur;
        r.final = fin;
        r.t = lineT;
        r.el.classList.add('carried');
        r.el.style.transform = st + ' scale(1,1)';
        r.impact = { x: sc.x + mid.x, y: sc.y + mid.y, at: dur * 0.42 };
      });
    }
    g.lsBox = parts[0].scr;
    stage.appendChild(g);
    g.offsetWidth;
    if (S.dive && (S.dive.idx !== S.idx || performance.now() - S.dive.at > 1500)) S.dive = null;
    if (S.dive) {
      const d = S.dive;
      S.dive = null;
      const K = d.sc.length - 1,
        at = `at ${d.cx.toFixed(1)}px ${d.cy.toFixed(1)}px`;
      g.style.clipPath = `circle(${d.r0.toFixed(1)}px ${at})`;
      const a = g.animate(
        d.sc.map((s, k) => ({ clipPath: `circle(${(d.r0 * s).toFixed(1)}px ${at})`, offset: k / K })),
        { duration: d.dur, easing: d.ease },
      );
      a.onfinish = () => {
        g.style.clipPath = '';
      };
    }
    // choreography camera: only inside detected sections (no push-in on ordinary lines)
    const scn = sceneOf(),
      R6 = S.react || 0.6;
    if (!S.low && lineDur > 1.2 && scn && S.sec && !camOn()) {
      const f0 = S.sec.n > 1 ? S.sec.i / (S.sec.n - 1) : 0,
        f1 = S.sec.n > 1 ? Math.min(1, (S.sec.i + 1) / (S.sec.n - 1)) : 1;
      const push = scn.push,
        s0 = scn.ramp ? 1 + push * f0 * 1.6 : 1,
        dir = S.sec.num % 2 ? 1 : -1,
        pan0 = (f0 - 0.5) * 2 * scn.pan * dir,
        pan1 = (f1 - 0.5) * 2 * scn.pan * dir;
      const W0 = (S.region || S.scene || { w: 1000 }).w;
      for (const q of P) {
        q.cam.animate([{ scale: s0 }, { scale: s0 + push * R6 }], {
          duration: lineDur * 1000,
          easing: 'linear',
          fill: 'forwards',
          composite: 'add',
        });
        if (pan0 || pan1)
          q.cam.animate([{ translate: `${(pan0 * W0).toFixed(1)}px` }, { translate: `${(pan1 * W0).toFixed(1)}px` }], {
            duration: lineDur * 1000,
            easing: 'linear',
            fill: 'forwards',
          });
      }
    }
    const follow = camEff() === 'follow' && S.followZ > 0;
    if (camOn() && !follow && punchy()) camEnter(P, U, lineDur);
    const C = {
      g,
      P,
      U,
      spans,
      hot: null,
      th,
      fast,
      follow,
      z: S.followZ,
      shot: S.camShot || 'follow',
      end: lineDur ? lineT + lineDur : 0,
      start: lineT,
      isTitle: lineT < -1e8,
    };
    if (follow) camFollowStart(C);
    if (journey() && S.canvasMove) canvasArrange(C);
    if (streamOn() && S.pathLine) pathArrange(C);
    return C;
  }
  function entryLead(u) {
    let d = 0;
    try {
      if (u.kf) d = (u.kfDur || 0) / 1000;
      else {
        const cs = getComputedStyle(u.el);
        const ds = cs.transitionDuration.split(',').map(parseFloat),
          dl = cs.transitionDelay.split(',').map(parseFloat);
        for (let i = 0; i < ds.length; i++) d = Math.max(d, (ds[i] || 0) * 0.55 + (dl[i] || 0));
      }
    } catch (e) {}
    return Math.max(0, Math.min(0.5, d));
  }
  function retire(c) {
    if (!c) return;
    // a line leaving early (head start of the next one) never hides words that were not reached yet
    try {
      if (c.U)
        for (const u of c.U)
          if (!u.on && !u.deco) {
            u.on = true;
            u.el.style.transform = u.final;
            u.el.style.opacity = u.op;
            u.el.classList.add('on');
          }
      if (c.spans) for (const sp of c.spans) sp.el.classList.add('on');
    } catch (e) {}
    if (!c.noCanvas && c.P && streamOn()) {
      if (CV.live.length) canvasClear();
      if (streamKeep(c)) return;
    } else if (!c.noCanvas && ST.live.length) streamClear();
    if (!c.noCanvas) {
      if (journey() && c.P) {
        if (canvasKeep(c)) return;
        if (diveMaybe(c)) return;
      } else if (CV.live.length) canvasClear();
    }
    if (c.bg) return;
    for (const { scr, exit } of c.P) {
      if (c.fast < 1) exit.style.transitionDuration = (0.4 * c.fast).toFixed(2) + 's';
      S.exitFast = c.fast < 1 ? Math.max(0.35, c.fast * 0.8) : 1;
      const ms = inScreen(scr, () => (THEMES[c.th] || THEMES.slam).out(exit, scr));
      if (ms) c.exitMs = Math.max(c.exitMs || 0, ms);
      if (c.fast < 1 && ms) {
        exit.style.transition = `opacity ${(0.45 * c.fast + 0.25).toFixed(2)}s ease ${(0.1 * c.fast).toFixed(2)}s`;
        exit.style.opacity = 0;
      }
    }
    setTimeout(
      () => {
        c.g.style.transition = 'opacity .45s ease';
        c.g.style.opacity = 0;
        setTimeout(() => c.g.remove(), 500);
      },
      Math.max(700, (c.exitMs || 0) + 60),
    );
  }
  function showLine(i) {
    crumb('L');
    S.carryFrom = S.cur && !journey() && !streamOn() ? S.cur.U : null;
    retire(S.cur);
    S.cur = null;
    S.idx = i;
    let words, times, t0;
    if (i < 0) {
      if (!S.title) return;
      words = S.title.split(/\s+/).filter(Boolean);
      times = words.map(() => -1e9);
      t0 = -1e9;
    } else {
      const L = S.lines[i],
        next = S.lines[i + 1];
      t0 = L.t;
      // verse = run of lines without a gap >3s or an empty line
      const gapBefore =
        i === 0 || !S.lines[i - 1].text || L.t - S.lines[i - 1].t > Math.max(3, (L.t - S.lines[i - 1].t) * 0 + 3.2);
      const gapAfter = !next || !next.text || next.t - L.t > 4.5;
      let st = i;
      while (st > 0 && S.lines[st - 1].text && S.lines[st].t - S.lines[st - 1].t <= 3.2) st--;
      S.lineCtx = {
        first: gapBefore && !gapAfter,
        last: gapAfter && !gapBefore,
        k: i - st,
        dur: next ? next.t - L.t : 0,
        chorus: !!L.chorus,
        rep: L.rep || 0,
        adlib: L.adlib || null,
        adlibOnly: !!L.adlibOnly,
        text: L.text,
      };
      if (!L.text) {
        S.region = null;
        showBreak(t0);
        return;
      }
      nextSpace(i);
      if (S.choreo && L.sec) {
        const k0 = S.sec && S.sec.type + S.sec.num,
          k1 = L.sec.type + L.sec.num;
        if (k0 !== k1) sectionChange(L.sec);
        else S.sec = L.sec;
        S.region = regionRect();
      } else {
        S.sec = null;
        S.region = null;
      }
      words = tokenize(L.text);
      times = L.wt && L.wt.length === words.length ? L.wt : wordTimes(words, t0, next ? next.t : t0 + 5);
    }
    if (i < 0) {
      S.lineCtx = { first: true, k: 0 };
      S.region = null;
      S.sec = null;
    }
    S.carryFrom = S.carryFrom || null;
    // a line repeated straight after itself (or mostly the same words) gets a fresh look instead of words sliding in place
    if (S.carryFrom && i > 0 && S.lines[i - 1] && S.lines[i - 1].text) {
      const k = (t) =>
          t
            .toLowerCase()
            .replace(/[^\p{L}\p{N} ]/gu, '')
            .split(/\s+/)
            .filter(Boolean),
        a = k(S.lines[i - 1].text),
        b = k(S.lines[i].text || '');
      const sh = b.filter((w) => a.includes(w)).length;
      if (b.length && sh / b.length > 0.6) S.carryFrom = null;
    }
    S.cur = build(words, times, t0, i >= 0 && S.lines[i + 1] ? S.lines[i + 1].t - t0 : 0);
    if (i >= 0) applyPhrases(S.cur, words, times);
    S.carryFrom = null;
    if (i >= 0 && S.lineCtx.adlib) addAdlib(S.cur, S.lineCtx.adlib, t0);
  }
  // instrumental break: song title + artist, calm and centred, breathing with the light
  function showBreak(t0) {
    const words = [S.title || '♪', S.artist || ''].filter(Boolean);
    S.lineCtx = { k: 0 };
    const units = inScreen(S.scene, () => {
      const f = 'f-serif',
        m = measure(words[0], f),
        fs = Math.min((100 * W * 0.5) / m.w, H * 0.16),
        th = (m.h * fs) / 100;
      const us = [
        {
          ids: [0],
          font: f,
          fs,
          x: W / 2,
          y: H * 0.48,
          r: 0,
          mods: 'ghost',
          op: 0.7,
          from: { x: W / 2, y: H * 0.5, r: 0, s: 1 },
        },
      ];
      if (words[1]) {
        const mf = Math.min(H * 0.03, (100 * W * 0.4) / measure(words[1], 'f-mono').w);
        us.push({
          ids: [1],
          font: 'f-mono',
          fs: mf,
          x: W / 2,
          y: H * 0.48 + th / 2 + mf * 1.6,
          r: 0,
          mods: '',
          op: 0.6,
          from: { x: W / 2, y: H * 0.5 + th, r: 0, s: 1 },
        });
      }
      return us;
    });
    const th0 = S.theme;
    S.theme = 'fade';
    S.cur = build(
      words,
      words.map(() => -1e9),
      t0,
      0,
      units,
    );
    S.theme = th0;
    S.cur.noHot = true;
    S.cur.isBreak = true;
  }
  // ad-libs: small lowercase side note in a free corner of the scene
  function addAdlib(c, text, t0) {
    if (!c || !c.P[0]) return;
    const sc = S.scene,
      cam = c.P[0].cam,
      el = document.createElement('div');
    const fs = Math.max(14, Math.min(sc.h * 0.035, ((sc.w * 0.5) / Math.max(4, text.length)) * 1.6));
    el.className = 'u adlib on';
    el.textContent = '(' + text + ')';
    el.style.fontSize = fs + 'px';
    // pick the corner farthest from the main words
    // corner farthest from every word; skip the bottom-left one when the track card lives there
    const pts = c.U.filter((u) => !u.el.classList.contains('ghost')).map((u) => u.geo),
      hud = S.showInfo && S.hud;
    const corners = [
      [0.93, 0.1],
      [0.07, 0.1],
      [0.93, 0.9],
      [0.07, 0.9],
    ].filter(
      ([cx, cy]) =>
        !(
          hud &&
          cx < 0.5 &&
          cy > 0.5 &&
          Math.abs(S.hud.x + S.hud.w * 0.05 - (sc.x + cx * sc.w)) < sc.w * 0.3 &&
          Math.abs(S.hud.y + S.hud.h * 0.9 - (sc.y + cy * sc.h)) < sc.h * 0.3
        ),
    );
    let best = corners[0],
      bd = -1;
    for (const [cx, cy] of corners) {
      const d = Math.min(...pts.map((g) => Math.hypot(g.x - cx * sc.w, (g.y - cy * sc.h) * 1.6)), 1e9);
      if (d > bd) {
        bd = d;
        best = [cx, cy];
      }
    }
    const x = best[0] * sc.w,
      y = best[1] * sc.h;
    el.style.transform = T(x, y, 0, 1);
    el.style.transformOrigin = x > sc.w / 2 ? '100% 50%' : '0 50%';
    el.style.translate = x > sc.w / 2 ? '-50% 0' : '50% 0';
    el.style.opacity = 0;
    el.style.transition = 'opacity .6s .3s';
    cam.appendChild(el);
    requestAnimationFrame(() => (el.style.opacity = 0.55));
  }

  S.moodOn = true;
  S.lfmKey = '';
  S.mood = { intensity: 0.5, dark: 0.5, bpm: 0, tags: [], src: 'none' };
  S.moodNow = 0.5;

  function applyMood() {
    const m = S.mood;
    S.fontBias = !S.moodOn ? null : m.intensity < 0.38 ? 'calm' : m.intensity > 0.62 ? 'intense' : null;
    if (S.baseAccent) setAccent(moodAccent(S.baseAccent));
  }
  // darker songs -> deeper, cooler accent; brighter songs -> warmer, lighter
  function moodAccent(hsl) {
    if (!S.moodOn || !hsl) return hsl && `hsl(${hsl[0]},${hsl[1]}%,${hsl[2]}%)`;
    const d = S.mood.dark - 0.5;
    let [h, sat, l] = hsl;
    if (sat > 12) {
      const toward = d > 0 ? 225 : 35;
      const dh = ((toward - h + 540) % 360) - 180;
      h = (h + dh * Math.abs(d) * 0.5 + 360) % 360;
    }
    l = Math.max(42, Math.min(74, l - d * 18));
    sat = Math.max(sat, sat > 12 ? 60 : sat);
    return `hsl(${h.toFixed(0)},${sat.toFixed(0)}%,${l.toFixed(0)}%)`;
  }
  // live: song baseline + how loud this section is compared with the song so far
  function updateMoodNow() {
    const sec = AU.secE ?? 0.5,
      base = S.mood.intensity;
    const live = Math.max(0, Math.min(1, base + (sec - 0.5) * 0.8));
    S.moodNow = S.moodNow * 0.97 + live * 0.03;
  }

  /* ---------- choreography: each section is a 'scene' ---------- */
  S.choreo = true;
  S.sec = null;
  S.region = null;
  const SCENES = {
    verse: {
      region: (n) => (n % 2 ? { x: 0.04, y: 0.06, w: 0.64, h: 0.88 } : { x: 0.32, y: 0.06, w: 0.64, h: 0.88 }),
      layouts: [
        'flow',
        'stair',
        'split',
        'column',
        'grid',
        'caps',
        'initial',
        'climb',
        'sandwich',
        'typewriter',
        'quote',
        'corner',
        'tilt',
      ],
      themes: ['fade', 'rise', 'wipe', 'slam', 'skew', 'fly'],
      sat: 0.55,
      light: 0.85,
      bg: 0.8,
      pan: 0.035,
      push: 0.03,
      kick: 0.8,
      chaos: 0.6,
      hue: 0,
    },
    pre: {
      region: () => ({ x: 0.14, y: 0.1, w: 0.72, h: 0.8 }),
      layouts: ['center', 'stack', 'zigzag', 'flow', 'arc', 'pyramid', 'climb', 'wave', 'echo', 'fan', 'diamond'],
      themes: ['zoom', 'stretch', 'pop', 'iris'],
      sat: 0.8,
      light: 1,
      bg: 0.95,
      pan: 0,
      push: 0.09,
      kick: 1,
      chaos: 0.8,
      hue: 0,
      ramp: true,
    },
    chorus: {
      region: () => ({ x: 0, y: 0, w: 1, h: 1 }),
      layouts: [
        'hero',
        'stack',
        'diag',
        'cross',
        'frame',
        'tower',
        'flow',
        'arc',
        'pyramid',
        'billboard',
        'wave',
        'headline',
        'banners',
        'ransom',
        'bookends',
      ],
      themes: ['collide', 'slam', 'gravity', 'zoom', 'flip', 'split'],
      sat: 1.15,
      light: 1.35,
      bg: 1.2,
      pan: 0,
      push: 0.05,
      kick: 1.6,
      chaos: 1.2,
      hue: 0,
      cut: 'burst',
    },
    bridge: {
      region: () => ({ x: 0.27, y: 0.2, w: 0.46, h: 0.6 }),
      layouts: ['center', 'hero', 'flow', 'column', 'arc', 'initial', 'billboard', 'mirror', 'quote', 'ring', 'spiral'],
      themes: ['fade', 'iris', 'wave', 'cascade', 'orbit'],
      sat: 0.5,
      light: 0.6,
      bg: 0.45,
      pan: 0.015,
      push: 0.06,
      kick: 0.5,
      chaos: 0.2,
      hue: -70,
      cut: 'dip',
    },
  };
  const sceneOf = () => (S.choreo && S.sec ? SCENES[S.sec.type] : null);
  // a sub-rectangle of the scene for this section (keeps the same screen geometry rules)
  function regionRect() {
    const sc = SCENES[S.sec && S.sec.type],
      base = S.scene;
    if (!S.choreo || !sc || !base) return base;
    // a small space of the room is used whole
    if (S.room && (base.w < 900 || base.h < 450)) return base;
    const r = sc.region(S.sec.num || 1),
      out = { x: base.x + base.w * r.x, y: base.y + base.h * r.y, w: base.w * r.w, h: base.h * r.h };
    if (out.w < base.w * 0.25 || out.h < base.h * 0.25) return base;
    return out;
  }
  function toHsl(c) {
    let m = /^#?([0-9a-f]{6})$/i.exec(c || ''),
      r,
      g,
      b;
    if (m) {
      const n = parseInt(m[1], 16);
      r = (n >> 16) & 255;
      g = (n >> 8) & 255;
      b = n & 255;
    } else {
      m = /rgba?\(([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)/.exec(c || '');
      if (!m) return null;
      r = +m[1];
      g = +m[2];
      b = +m[3];
    }
    r /= 255;
    g /= 255;
    b /= 255;
    const mx = Math.max(r, g, b),
      mn = Math.min(r, g, b),
      l = (mx + mn) / 2,
      d = mx - mn;
    let h = 0,
      sa = 0;
    if (d) {
      sa = d / (1 - Math.abs(2 * l - 1));
      h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
      h *= 60;
    }
    return [Math.round((h + 360) % 360), Math.max(8, sa * 100), Math.min(70, Math.max(45, l * 100))];
  }
  function sectionChange(sec) {
    crumb('SEC');
    const prev = S.sec;
    S.sec = sec;
    const sc = sceneOf();
    if (!sc) return;
    // palette for this section, from the album colour
    const ba = (S.autoAccent !== false && S.baseAccent) || toHsl(S.manualAccent || '#ff4d6d');
    if (ba) {
      const [h, sat, l] = ba;
      const nh = (h + sc.hue + (sec.type === 'verse' && sec.num % 2 === 0 ? -18 : 0) + 360) % 360;
      setAccent(
        moodAccent([
          nh,
          Math.max(8, Math.min(100, sat * sc.sat)),
          Math.max(40, Math.min(78, l * (sec.type === 'chorus' ? 1.04 : sec.type === 'bridge' ? 0.9 : 1))),
        ]),
      );
    }
    // section cuts
    if (!prev || prev.type !== sec.type || prev.num !== sec.num) {
      const L = lightEl;
      if (sc.cut === 'burst' && S.flashes !== false && !S.low) {
        S.fxAnim = true;
        const a = L.animate([{ opacity: 1 }, { opacity: +(S.fxBase || 0.3) }], {
          duration: 1100,
          easing: 'cubic-bezier(.12,.8,.25,1)',
        });
        a.onfinish = () => {
          S.fxAnim = false;
          L.style.opacity = S.fxBase || 0.3;
        };
        bgEl.animate([{ opacity: 1 }, { opacity: +(S.fxBg || 0.6) }], { duration: 900, easing: 'ease-out' });
      }
      if (sc.cut === 'dip' && !S.low) {
        root.animate([{ opacity: 1 }, { opacity: 0.15, offset: 0.35 }, { opacity: 1 }], {
          duration: 1400,
          easing: 'ease-in-out',
        });
        bgEl.animate([{ opacity: +(S.fxBg || 0.6) }, { opacity: 0.1, offset: 0.4 }, { opacity: +(S.fxBg || 0.6) }], {
          duration: 1800,
        });
      }
    }
  }

  function crumb() {}

  function prepLines(lines) {
    const out = [];
    const src = [];
    for (const L0 of lines) {
      const pv = src[src.length - 1];
      if (pv && L0.text && pv.text && !pv.inst && L0.t - pv.t < 0.35) {
        pv.text = pv.text + ' ' + L0.text;
        pv.wt = pv.wt && L0.wt ? pv.wt.concat(L0.wt) : null;
        continue;
      }
      src.push({ ...L0 });
    }
    lines = src;
    for (const L0 of lines) {
      let L = { ...L0 };
      // ad-libs: "(text)" -> side note
      const ad = [...(L.text || '').matchAll(/\(([^)]+)\)/g)].map((m) => m[1].trim()).filter(Boolean);
      if (ad.length) {
        const rest = L.text.replace(/\s*\([^)]*\)\s*/g, ' ').trim();
        if (rest) {
          L.text = rest;
          L.adlib = ad.join(' · ');
          if (L.wt) L.wt = null;
        } else {
          L.text = ad.join(' ');
          L.adlibOnly = true;
        }
      }
      // very long lines -> two beats
      const w = tokenize(L.text || '');
      if (w.length > 14) {
        const h = Math.ceil(w.length / 2),
          n = lines[lines.indexOf(L0) + 1],
          end = n ? n.t : L.t + 6;
        const tMid =
          L.wt && L.wt.length === w.length
            ? L.wt[h]
            : L.t + (end - L.t) * (w.slice(0, h).join(' ').length / Math.max(1, w.join(' ').length));
        out.push({
          ...L,
          text: w.slice(0, h).join(CJK.test(L.text) ? '' : ' '),
          wt: L.wt && L.wt.length === w.length ? L.wt.slice(0, h) : null,
        });
        out.push({
          ...L,
          t: tMid,
          text: w.slice(h).join(CJK.test(L.text) ? '' : ' '),
          wt: L.wt && L.wt.length === w.length ? L.wt.slice(h) : null,
          adlib: null,
        });
        continue;
      }
      out.push(L);
    }
    // chorus = a line that appears more than once
    const key = (t) =>
        (t || '')
          .toLowerCase()
          .replace(/[^\p{L}\p{N} ]/gu, '')
          .trim(),
      cnt = {};
    for (const L of out) if (L.text) cnt[key(L.text)] = (cnt[key(L.text)] || 0) + 1;
    for (const L of out) L.chorus = !!(L.text && cnt[key(L.text)] > 1 && tokenize(L.text).length >= 2);
    {
      const seen = {};
      for (const L of out)
        if (L.text) {
          const k = key(L.text);
          L.rep = seen[k] || 0;
          seen[k] = L.rep + 1;
        }
    }
    markSections(out);
    // long instrumental gaps -> a designed break instead of a stale line
    const fin = [];
    out.forEach((L, i) => {
      fin.push(L);
      const n = out[i + 1];
      if (L.text && n && n.t - L.t > 9) {
        const said = Math.min(6, tokenize(L.text).length * 0.45 + 2.5);
        fin.push({ t: L.t + said, text: '', inst: true });
      }
    });
    return fin;
  }
  // split the song into blocks (gaps / breaks) and label them: verse, pre-chorus, chorus, bridge
  function markSections(lines) {
    const blocks = [];
    let cur = null;
    lines.forEach((L, i) => {
      if (!L.text) {
        cur = null;
        return;
      }
      const prev = lines[i - 1];
      if (!cur || !prev || !prev.text || L.t - prev.t > 3.6) {
        cur = { lines: [], start: L.t };
        blocks.push(cur);
      }
      cur.lines.push(L);
      cur.end = L.t;
    });
    const T = lines.length ? lines[lines.length - 1].t : 1;
    blocks.forEach((b) => {
      const c = b.lines.filter((l) => l.chorus).length;
      b.type = c / b.lines.length >= 0.5 ? 'chorus' : 'verse';
    });
    // pre-chorus: a repeating block that leads straight into another repeating block (the real chorus)...
    blocks.forEach((b, i) => {
      const n = blocks[i + 1];
      if (b.type === 'chorus' && n && n.type === 'chorus' && n.start - b.end < 7 && b.lines.length <= 4) b.type = 'pre';
    });
    // ...or a short non-repeating lead-in right before a chorus
    blocks.forEach((b, i) => {
      const n = blocks[i + 1];
      if (b.type === 'verse' && n && n.type === 'chorus' && b.lines.length <= 3 && i > 0) b.type = 'pre';
    });
    // bridge: the last non-chorus block that comes after at least two choruses, late in the song
    let seen = 0;
    blocks.forEach((b) => {
      if (b.type === 'chorus') seen++;
      b.after = seen;
    });
    for (let i = blocks.length - 1; i >= 0; i--) {
      const b = blocks[i];
      if (b.type !== 'chorus' && b.after >= 2 && b.start > T * 0.5) {
        b.type = 'bridge';
        break;
      }
    }
    const num = {};
    blocks.forEach((b) => {
      num[b.type] = (num[b.type] || 0) + 1;
      b.num = num[b.type];
      b.lines.forEach((L, k) => {
        L.sec = { type: b.type, num: b.num, i: k, n: b.lines.length, start: b.start, end: b.end };
      });
    });
  }

  const AU = {
    low: 0,
    mid: 0,
    high: 0,
    tot: 0,
    lowA: 0.3,
    highA: 0.3,
    totA: 0.3,
    totSlow: 0.3,
    flat: 0,
    lastKick: 0,
    lastHat: 0,
    lastDrop: 0,
    dist: 0,
    vocal: 0,
    ev: { kick: 0, hat: 0, drop: 0 },
    cnt: { kick: 0, hat: 0, drop: 0 },
  };
  S.react = 0.6;
  S.flashes = true;

  /* ---------- colour ---------- */
  function setAccent(c) {
    root.style.setProperty('--accent', c);
    try {
      drawLight(c);
    } catch (e) {}
  }
  /* the light is a soft glow: drawn once into a small canvas the GPU stretches (as a CSS gradient it was re-painted at full size,
   up to 4352x4352 on three screens, every time the colour or size changed) */
  const _cx = document.createElement('canvas').getContext('2d');
  function rgbaOf(css, a) {
    _cx.fillStyle = '#000';
    _cx.fillStyle = css;
    const v = _cx.fillStyle;
    let r, g, b;
    if (v[0] === '#') {
      r = parseInt(v.slice(1, 3), 16);
      g = parseInt(v.slice(3, 5), 16);
      b = parseInt(v.slice(5, 7), 16);
    } else {
      [r, g, b] = v.match(/[\d.]+/g).map(Number);
    }
    return [r | 0, g | 0, b | 0, a];
  }
  // acc: the accent just set (reading it back from the page would cost a
  // style pass)
  function drawLight(acc) {
    const L = lightEl;
    if (!L || !L.getContext) return;
    acc = String(acc || '').trim() || '#fff';
    if (acc === drawLight.k) return;
    drawLight.k = acc;
    const x = L.getContext('2d');
    x.clearRect(0, 0, 256, 256);
    const [r, g, b] = rgbaOf(acc, 1),
      c = (rr, gg, bb, a) => `rgba(${rr},${gg},${bb},${a})`,
      w = (v) => Math.round(v * 0.85 + 255 * 0.15);
    const G = x.createRadialGradient(128, 128, 0, 128, 128, 128);
    G.addColorStop(0, c(w(r), w(g), w(b), 1));
    G.addColorStop(0.18, c(r, g, b, 0.7));
    G.addColorStop(0.4, c(r, g, b, 0.3));
    G.addColorStop(0.68, c(r, g, b, 0));
    x.fillStyle = G;
    x.fillRect(0, 0, 256, 256);
  }

  /* ---------- beat / vocal reactive fx ---------- */
  function linePulse(kf, o) {
    const c = S.cur;
    if (c && c.P)
      for (const q of c.P) {
        // in the room the box is the line's space (it clips): what is inside pulses
        const bx = S.room ? q.exit : q.exit.parentNode;
        if (bx && bx.animate) bx.animate(kf, o);
      }
  }
  function liveUnits() {
    const c = S.cur;
    return c ? c.U.filter((u) => u.on) : [];
  }
  // put the light behind the middle of the current line
  function aimLight() {
    const c = S.cur,
      L = lightEl;
    if (!c || !S.scene) {
      return;
    }
    let x = 0,
      y = 0,
      n = 0;
    for (const u of c.U) {
      if (!u.on) continue;
      const r = u.el.getBoundingClientRect();
      if (!r.width) continue;
      x += r.left + r.width / 2;
      y += r.top + r.height / 2;
      n++;
    }
    if (!n) return;
    x /= n;
    y /= n;
    const rb = root.getBoundingClientRect();
    x -= rb.left;
    y -= rb.top;
    const sz = Math.round(Math.max(S.scene.h * 1.7, 700));
    if (sz !== S.lsz) {
      S.lsz = sz;
      L.style.setProperty('--lsz', sz + 'px');
    }
    L.style.transform = `translate(${x.toFixed(0)}px,${y.toFixed(0)}px)`;
  }
  // The words that act out what they mean live in js/kinwords.js
  const KW = Lyric.kinwords;
  const wordKind = (w) => (KW ? KW.kindOf(w) : null);

  /* ---------- camera: tiktok-edit style moves (short, one at a time, zoom capped) ---------- */
  S.camMode = 'auto';
  const CAM = { pulse: null, move: null, lastPunch: 0, lastNudge: 0, dropPending: false };
  const camOn = () => S.camMode && S.camMode !== 'off' && !S.low && VIS.main;
  // auto: mostly the Follow canvas; an occasional verse flows as a Stream
  function camEff() {
    // a small space of the room has no room for the camera's long moves
    // (zooming along the words, the journey, the stream): it punches gently
    if (S.room && S.scene && (S.scene.w < 900 || S.scene.h < 450) && S.camMode !== 'off' && S.camMode !== 'tiktok')
      return 'subtle';
    if (S.camMode !== 'auto') return S.camMode;
    const L = S.lines && S.lines[S.idx];
    // Stream only now and then: some verses (not every one), never pre-choruses, choruses or bridges
    if (L && L.sec)
      return L.sec.type === 'verse' && hashStr((S.title || '') + '|v' + L.sec.num + '|stream') % 100 < 40
        ? 'stream'
        : 'follow';
    // no sections found: pick one for the whole song, livelier songs lean to Follow
    const h = hashStr((S.title || '') + '|' + (S.artist || '') + '|cam') % 100;
    return h < (S.fontBias === 'intense' ? 85 : 70) ? 'follow' : 'stream';
  }
  const camK = () => (camEff() === 'subtle' ? 0.45 : 1) * (0.55 + 0.75 * (S.react ?? 0.6));
  // the camera punches (on the beat, on the words): its own modes, and a small space of the room
  const punchy = () => {
    const e = camEff();
    return e === 'tiktok' || e === 'subtle';
  };
  function camCams() {
    const c = S.cur;
    return c && c.P ? c.P.map((q) => ({ cam: q.cam, scr: q.scr })) : [];
  }
  function camEnter(P, U, lineDur) {
    if (!camOn()) return;
    const k = camK(),
      ctx = S.lineCtx || {},
      h = hashStr((ctx.text || '') + '|cam|' + (ctx.rep || 0)),
      dir = h & 1 ? 1 : -1;
    const moves = ['whip', 'spin', 'swing', 'punch', 'rise', 'whipV', 'dutch', 'punch', 'whip'];
    let mv = moves[(h >>> 2) % moves.length];
    if (S.sec && S.sec.type === 'chorus' && S.sec.i === 0) mv = 'punch'; // chorus opens on a punch-in
    if (lineDur && lineDur < 1.4) mv = pick(['whip', 'whipV', 'rise']); // fast lines: quick moves only
    let big = null;
    for (const u of U) if (u.geo && !u.el.classList.contains('ghost') && (!big || u.geo.fs > big.geo.fs)) big = u;
    for (const q of P) {
      const cam = q.cam,
        W0 = q.scr.w,
        H0 = q.scr.h;
      let kf, o;
      cam.style.transformOrigin = '';
      if (mv === 'whip') {
        kf = [
          { transform: `translateX(${dir * W0 * 0.32 * k}px) skewX(${-dir * 16 * k}deg)` },
          { transform: `translateX(${-dir * W0 * 0.025 * k}px) skewX(${dir * 2.5 * k}deg)`, offset: 0.62 },
          { transform: 'none' },
        ];
        o = { duration: 520, easing: 'cubic-bezier(.15,.9,.3,1)' };
      } else if (mv === 'whipV') {
        kf = [
          { transform: `translateY(${dir * H0 * 0.38 * k}px) skewY(${dir * 6 * k}deg)` },
          { transform: `translateY(${-dir * H0 * 0.03 * k}px)`, offset: 0.65 },
          { transform: 'none' },
        ];
        o = { duration: 480, easing: 'cubic-bezier(.15,.9,.3,1)' };
      } else if (mv === 'spin') {
        kf = [
          { transform: `rotate(${dir * 16 * k}deg) scale(${1 + 0.12 * k})` },
          { transform: `rotate(${-dir * 1.8 * k}deg) scale(${1 - 0.02 * k})`, offset: 0.6 },
          { transform: 'none' },
        ];
        o = { duration: 640, easing: 'cubic-bezier(.2,.9,.25,1)' };
      } else if (mv === 'swing') {
        kf = [
          { transform: `perspective(1600px) rotateY(${dir * 40 * k}deg) rotateZ(${-dir * 3 * k}deg)` },
          { transform: `perspective(1600px) rotateY(${-dir * 7 * k}deg)`, offset: 0.58 },
          { transform: 'perspective(1600px) rotateY(0deg)' },
        ];
        o = { duration: 780, easing: 'cubic-bezier(.2,.85,.3,1)' };
      } else if (mv === 'punch') {
        if (big) cam.style.transformOrigin = `${big.geo.x}px ${big.geo.y}px`;
        const z = Math.min(1.3, 1 + 0.3 * k);
        kf = [
          { transform: `scale(${z})` },
          { transform: `scale(${(z - 1) * 0.88 + 1})`, offset: 0.3 },
          { transform: 'scale(1)' },
        ];
        o = { duration: Math.min(1100, Math.max(650, (lineDur || 1) * 380)), easing: 'cubic-bezier(.75,0,.2,1)' };
      } else if (mv === 'rise') {
        kf = [{ transform: `translateY(${H0 * 0.2 * k}px) scale(${1 + 0.05 * k})` }, { transform: 'none' }];
        o = { duration: 560, easing: 'cubic-bezier(.05,.9,.1,1)' };
      } else {
        kf = [
          { transform: 'rotate(0deg) scale(1)' },
          { transform: `rotate(${dir * 3.2 * k}deg) scale(${1 + 0.045 * k})` },
        ];
        o = { duration: Math.max(800, (lineDur || 2) * 1000), easing: 'cubic-bezier(.3,0,.2,1)', fill: 'forwards' };
      }
      try {
        cam.animate(kf, o);
      } catch (e) {}
    }
  }
  // beat punch: quick zoom + tilt that snaps back (individual props, so it layers on the entrance move)

  // which lines get the camera: by section, never two in a row (except inside a chorus), scaled by the slider
  function camPick(words) {
    const ctx = S.lineCtx || {},
      sec = S.sec && S.sec.type,
      base = { verse: 0.25, pre: 0.4, chorus: 0.6, bridge: 0.3 }[sec] ?? 0.35,
      amt = (S.camAmt ?? 50) / 50;
    const want = Math.min(1, base * amt),
      h = (hashStr(words.join(' ').toLowerCase() + '|cam|' + (ctx.rep || 0)) % 1000) / 1000;
    const prev = S.lastCamLine === S.idx - 1 && sec !== 'chorus';
    const ok = !prev && h < want;
    if (ok) S.lastCamLine = S.idx;
    return ok;
  }
  // follow cam: smooth, design-style camera. It only glides (no tilts, no shakes, no zoom-ins):
  // glide to each word, drift gently on held notes, pull back to reveal the line, travel to the next line
  const EASE = 'cubic-bezier(.65,0,.35,1)',
    EASE_OUT = 'cubic-bezier(.22,1,.36,1)';
  function camCur(cam, prop) {
    const v = getComputedStyle(cam)[prop];
    return v && v !== 'none' ? v : prop === 'scale' ? '1' : '0px 0px';
  }
  function camAnim(c, cam, kf, opt) {
    if (c.fa) {
      try {
        c.fa.commitStyles();
      } catch (e) {}
      c.fa.cancel();
    }
    const a = cam.animate(kf, Object.assign({ fill: 'forwards' }, opt));
    c.fa = a;
    a.onfinish = () => {
      try {
        a.commitStyles();
      } catch (e) {}
      a.cancel();
      if (c.fa === a) {
        c.fa = null;
        if (a.next) a.next();
      }
    };
    return a;
  }
  function camFollowTo(c, x, y, instant, hold, gap) {
    for (const q of c.P) {
      const cam = q.cam,
        tx = q.scr.w / 2 - x,
        ty = q.scr.h / 2 - y,
        tgt = `${tx.toFixed(1)}px ${ty.toFixed(1)}px`;
      if (instant) {
        cam.style.translate = tgt;
        cam.style.scale = '1';
        continue;
      }
      const dur = Math.round(Math.max(280, Math.min(620, (gap || 0.6) * 1000 * 0.85)));
      const a = camAnim(
        c,
        cam,
        [
          { translate: camCur(cam, 'translate'), scale: camCur(cam, 'scale') },
          { translate: tgt, scale: '1' },
        ],
        { duration: dur, easing: EASE },
      );
      // held note: keep drifting gently instead of freezing
      if (hold > 1.1) {
        const ang = (hashStr(tgt) % 628) / 100,
          d = Math.min(q.scr.w, q.scr.h) * 0.035,
          dx = Math.cos(ang) * d,
          dy = Math.sin(ang) * d;
        a.next = () =>
          camAnim(c, cam, [{ translate: tgt }, { translate: `${(tx + dx).toFixed(1)}px ${(ty + dy).toFixed(1)}px` }], {
            duration: Math.round((hold - dur / 1000) * 1000),
            easing: 'cubic-bezier(.3,0,.4,1)',
          });
      }
    }
  }
  function camFollowStart(c) {
    if (!c || !c.follow) return;
    let first = null;
    for (const u of c.U) if (u.geo && !u.el.classList.contains('ghost') && (!first || u.t < first.t)) first = u;
    if (!first) return;
    // travel in from the previous line's direction so the song feels like one canvas
    const tr = S.camTravel;
    S.camTravel = null;
    for (const q of c.P) {
      const cam = q.cam,
        tx = q.scr.w / 2 - first.geo.x,
        ty = q.scr.h / 2 - first.geo.y;
      if (tr) {
        cam.style.translate = `${(tx + tr.x * q.scr.w).toFixed(1)}px ${(ty + tr.y * q.scr.h).toFixed(1)}px`;
        camAnim(c, cam, [{ translate: cam.style.translate }, { translate: `${tx.toFixed(1)}px ${ty.toFixed(1)}px` }], {
          duration: 650,
          easing: EASE,
        });
      } else cam.style.translate = `${tx.toFixed(1)}px ${ty.toFixed(1)}px`;
    }
    if (c.shot === 'crane')
      for (const q of c.P) q.cam.style.translate = `0px ${(q.scr.h / 2 - first.geo.y).toFixed(1)}px`;
    if (c.shot === 'dolly') {
      let last = first;
      for (const u of c.U) if (u.geo && !u.el.classList.contains('ghost') && u.t >= last.t) last = u;
      const dur = Math.max(1200, ((c.end || 0) - (c.start || 0)) * 1000 * 0.82);
      for (const q of c.P) {
        const cam = q.cam,
          from = `${(q.scr.w / 2 - first.geo.x).toFixed(1)}px ${(q.scr.h / 2 - first.geo.y).toFixed(1)}px`,
          to = `${(q.scr.w / 2 - last.geo.x).toFixed(1)}px ${(q.scr.h / 2 - last.geo.y).toFixed(1)}px`;
        cam.style.translate = from;
        const go = () =>
          camAnim(c, cam, [{ translate: from }, { translate: to }], {
            duration: dur,
            easing: 'cubic-bezier(.45,0,.55,1)',
          });
        tr ? setTimeout(go, 720) : go();
      }
    }
  }
  function camFollowWord(c, s) {
    if (!c || !c.follow || !s || !s.el) return;
    const u = c.U.find((q) => q.el === s.el || q.el.contains(s.el));
    if (!u || !u.geo) return;
    const ur = u.el.getBoundingClientRect(),
      sr = s.el.getBoundingClientRect(),
      dx = sr.left + sr.width / 2 - (ur.left + ur.width / 2),
      dy = sr.top + sr.height / 2 - (ur.top + ur.height / 2);
    const gap = s.next != null ? s.next - s.t : 1.2,
      last = !c.spans.some((o) => o.t > s.t);
    if (c.shot === 'dolly') {
      if (last) c.revealAt = Math.max(s.t + 0.55, (c.end || s.t + 2) - 1.0);
      return;
    }
    if (c.shot === 'open') {
      if (!c.opened) {
        c.opened = true;
        c.revealed = true;
        const z = 1 / (c.z || 1),
          dur = Math.max(1400, Math.min(3200, ((c.end || 0) - s.t) * 1000 * 0.7));
        for (const q of c.P)
          camAnim(
            c,
            q.cam,
            [
              { translate: camCur(q.cam, 'translate'), scale: camCur(q.cam, 'scale') },
              { translate: '0px 0px', scale: z.toFixed(3) },
            ],
            { duration: dur, easing: 'cubic-bezier(.33,0,.15,1)' },
          );
      }
      return;
    }
    if (c.shot === 'crane') {
      for (const q of c.P) {
      }
      camFollowTo(c, c.P[0].scr.w / 2, u.geo.y + dy, false, last ? 0 : gap, gap);
    } else camFollowTo(c, u.geo.x + dx, u.geo.y + dy, false, last ? 0 : gap, gap);
    if (last) c.revealAt = Math.max(s.t + 0.55, (c.end || s.t + 2) - 1.0);
  }
  // pull back to show the whole line (a zoom-out, so it's free on memory)
  function camReveal(c) {
    if (!c || !c.follow || c.revealed) return;
    c.revealed = true;
    const z = 1 / (c.z || 1);
    for (const q of c.P)
      camAnim(
        c,
        q.cam,
        [
          { translate: camCur(q.cam, 'translate'), scale: camCur(q.cam, 'scale') },
          { translate: '0px 0px', scale: z.toFixed(3) },
        ],
        { duration: 900, easing: EASE },
      );
  }
  // hand-over: the old line slides away the way the camera is about to travel
  function journey() {
    return camEff() === 'follow' && camOn();
  }
  // ---- stream: each line pops up below the last, the camera moves down, older lines slide up and off the top ----
  function streamOn() {
    return camEff() === 'stream' && camOn();
  }
  const ST = { live: [], lastIdx: -9 };
  function streamClear() {
    const L = ST.live;
    ST.live = [];
    ST.path = null;
    ST.cam = null;
    for (const o of L) {
      o.noCanvas = true;
      retire(o);
    }
  }
  function streamKeep(c) {
    const i = S.idx,
      L = S.lines[i];
    if (c.isTitle || !c.end || !L || !L.text || ST.lastIdx !== i - 1 || !c.path) {
      streamClear();
      ST.lastIdx = i;
      return false;
    }
    ST.lastIdx = i;
    ST.live.push(c);
    return true;
  }
  const PATH_AIM = {
    right: [0.4, 0.52],
    down: [0.42, 0.4],
    diag: [0.42, 0.42],
    vert: [0.5, 0.38],
    wave: [0.42, 0.5],
    crescendo: [0.42, 0.56],
    rise: [0.42, 0.58],
    slam: [0.5, 0.5],
    arc: [0.5, 0.5],
  };
  function pathCamTo(x, y, dur, ease) {
    ST.cam = { x, y };
    const all = ST.live.concat(S.cur ? [S.cur] : [], ST.pending ? [ST.pending] : []),
      qs = [];
    for (const c of all) for (const q of c.P) qs.push([c, q]);
    // where every line is now (mid-glide too), all read before any write: one
    // style pass instead of two per line
    const froms = dur ? qs.map(([, q]) => getComputedStyle(q.exit).translate) : null;
    qs.forEach(([c, q], k) => {
      if (q.pa) q.pa.cancel();
      const o = c.o || { x: 0, y: 0 },
        from = froms ? froms[k] : 'none',
        to = `${(o.x - x).toFixed(1)}px ${(o.y - y).toFixed(1)}px`;
      q.exit.style.translate = to;
      q.pa = dur
        ? q.exit.animate([{ translate: from === 'none' ? '0px 0px' : from }, { translate: to }], {
            duration: dur,
            easing: ease || 'cubic-bezier(.33,0,.2,1)',
          })
        : null;
    });
    // words far from the camera don't render at all, so no line ever turns into a giant texture
    {
      const q0 = all[0] && all[0].P[0];
      if (q0) {
        const W0 = q0.scr.w,
          H0 = q0.scr.h;
        for (const c of all)
          for (const u of c.U) {
            if (!u.geo) continue;
            const o = c.o || { x: 0, y: 0 },
              r = u.geo.fs * 2.5,
              sx = u.geo.x + o.x - x,
              sy = u.geo.y + o.y - y;
            const far = sx + r < -W0 * 0.5 || sx - r > W0 * 1.5 || sy + r < -H0 * 0.5 || sy - r > H0 * 1.5;
            const d = far ? 'none' : '';
            if (u.el.style.display !== d) u.el.style.display = d;
          }
      }
    }
    // drop lines that have run well off screen
    const W0 = S.cur && S.cur.P[0] ? S.cur.P[0].scr.w : 1920,
      H0 = S.cur && S.cur.P[0] ? S.cur.P[0].scr.h : 1080;
    ST.live = ST.live.filter((o, k) => {
      const b = o.bbox,
        far = !b || b.x1 < x - W0 * 0.6 || b.x0 > x + W0 * 1.6 || b.y1 < y - H0 * 0.6 || b.y0 > y + H0 * 1.6;
      if (far || ST.live.length - k > 6) {
        o.g.style.transition = 'opacity .8s ease';
        o.g.style.opacity = 0;
        setTimeout(() => o.g.remove(), 850);
        return false;
      }
      return true;
    });
  }
  function pathAim(c, u) {
    const q = c.P[0],
      W = q.scr.w,
      H = q.scr.h;
    const o = c.o || { x: 0, y: 0 };
    if (c.wheel) return [c.wheel.cx + o.x - W * 0.5, c.wheel.cy + o.y - H * 0.55];
    const a = PATH_AIM[c.phase] || [0.45, 0.45];
    return [u.geo.x + o.x - W * a[0], u.geo.y + o.y - H * a[1]];
  }
  function pathArrange(C) {
    const pl = S.pathLine;
    S.pathLine = null;
    C.path = true;
    C.phase = pl.phase;
    C.wheel = pl.wheel;
    C.o = { x: pl.ox, y: pl.oy };
    ST.lastIdx = S.idx;
    let x0 = 1e9,
      y0 = 1e9,
      x1 = -1e9,
      y1 = -1e9;
    for (const u of C.U) {
      if (!u.geo) continue;
      const r = u.geo.fs * 3;
      x0 = Math.min(x0, u.geo.x - r);
      x1 = Math.max(x1, u.geo.x + r);
      y0 = Math.min(y0, u.geo.y - r);
      y1 = Math.max(y1, u.geo.y + r);
    }
    C.bbox = { x0: x0 + C.o.x, y0: y0 + C.o.y, x1: x1 + C.o.x, y1: y1 + C.o.y };
    if (C.wheel)
      for (const q of C.P) {
        q.cam.style.transformOrigin = `${C.wheel.cx.toFixed(1)}px ${C.wheel.cy.toFixed(1)}px`;
        q.cam.style.animation = 'none';
      }
    const first = C.U.filter((u) => u.geo && !u.deco).sort((a, b) => a.t - b.t)[0];
    if (!first) return;
    const [tx, ty] = pathAim(C, first),
      fresh = !ST.cam || !ST.live.length;
    if (fresh) {
      ST.pending = C;
      pathCamTo(tx, ty, 0);
      ST.pending = null;
      return;
    }
    for (const q of C.P)
      q.exit.style.translate = `${(C.o.x - ST.cam.x).toFixed(1)}px ${(C.o.y - ST.cam.y).toFixed(1)}px`;
    ST.pending = C;
    pathCamTo(tx, ty, 650);
    ST.pending = null;
    // older lines dim a little as the path moves on
    const n = ST.live.length;
    ST.live.forEach((o, k) => {
      const age = n - k;
      o.g.style.transition = 'opacity .7s';
      o.g.style.opacity = age === 1 ? 0.6 : age === 2 ? 0.38 : 0.22;
    });
  }
  function pathWord(c, s) {
    if (c !== S.cur || !s || !s.el) return;
    const u = c.U.find((q) => q.el === s.el || q.el.contains(s.el));
    if (!u || !u.geo) return;
    const gap = s.next != null ? s.next - s.t : 0.8,
      dur = c.phase === 'slam' ? 190 : Math.round(Math.max(280, Math.min(620, gap * 800)));
    if (c.wheel && u.theta != null) {
      for (const q of c.P) {
        if (q.wa) {
          try {
            q.wa.commitStyles();
          } catch (e) {}
          q.wa.cancel();
        }
        const from = getComputedStyle(q.cam).rotate,
          to = `${(-(u.theta + 90)).toFixed(2)}deg`;
        q.cam.style.rotate = to;
        q.wa = q.cam.animate([{ rotate: from === 'none' ? '0deg' : from }, { rotate: to }], {
          duration: dur,
          easing: 'cubic-bezier(.33,0,.2,1)',
        });
      }
      return;
    }
    const [tx, ty] = pathAim(c, u);
    pathCamTo(tx, ty, dur, c.phase === 'slam' ? 'cubic-bezier(.12,.9,.2,1)' : null);
  }
  function streamArrange(C) {
    if (C.isTitle) return;
    ST.lastIdx = S.idx;
    C.srect = [];
    C.sty = [];
    C.P.forEach((q, qi) => {
      const W = q.scr.w,
        H = q.scr.h;
      let x0 = 1e9,
        y0 = 1e9,
        x1 = -1e9,
        y1 = -1e9;
      for (const u of C.U) {
        if (!u.geo || u.el.classList.contains('ghost') || u.el.parentNode !== q.cam) continue;
        const ow = u.el.offsetWidth,
          oh = u.el.offsetHeight,
          ra = ((u.geo.r || 0) * Math.PI) / 180,
          cs = Math.abs(Math.cos(ra)),
          sn = Math.abs(Math.sin(ra)),
          w = (ow * cs + oh * sn) * 0.5,
          h = (ow * sn + oh * cs) * 0.5;
        x0 = Math.min(x0, u.geo.x - w);
        x1 = Math.max(x1, u.geo.x + w);
        y0 = Math.min(y0, u.geo.y - h);
        y1 = Math.max(y1, u.geo.y + h);
      }
      if (y1 < y0) {
        y0 = H * 0.4;
        y1 = H * 0.6;
      }
      const tn = H * (S.lastComp === 'stream' ? 0.56 : 0.6) - (y0 + y1) / 2;
      C.srect[qi] = { y0, y1 };
      C.sty[qi] = tn;
      q.exit.style.translate = `0px ${tn.toFixed(1)}px`;
      q.exit.animate([{ translate: `0px ${(tn + H * 0.32).toFixed(1)}px` }, { translate: `0px ${tn.toFixed(1)}px` }], {
        duration: 700,
        easing: EASE,
      });
      // the camera moves down: every older line slides up by the same amount, so the stack keeps its spacing
      const prev = ST.live[ST.live.length - 1];
      if (!prev || !prev.srect || !prev.srect[qi]) return;
      const gap = S.lastComp === 'stream' ? H * 0.012 : H * 0.08,
        bottom = prev.srect[qi].y1 + prev.sty[qi],
        delta = Math.min(-H * 0.1, y0 + tn - gap - bottom);
      for (const o of ST.live) {
        const pq = o.P[qi];
        if (!pq || !o.srect) continue;
        if (pq.sa) {
          try {
            pq.sa.commitStyles();
          } catch (e) {}
          pq.sa.cancel();
        }
        const from = getComputedStyle(pq.exit).translate,
          ny = o.sty[qi] + delta;
        o.sty[qi] = ny;
        pq.exit.style.translate = `0px ${ny.toFixed(1)}px`;
        pq.sa = pq.exit.animate(
          [{ translate: from === 'none' ? '0px 0px' : from }, { translate: `0px ${ny.toFixed(1)}px` }],
          { duration: 700, easing: EASE },
        );
      }
    });
    // fade a little with age, drop lines that are off the top
    const n = ST.live.length;
    ST.live.forEach((o, k) => {
      const age = n - k;
      o.g.style.transition = 'opacity .7s ease';
      o.g.style.opacity = age === 1 ? 0.7 : age === 2 ? 0.48 : 0.3;
    });
    ST.live = ST.live.filter((o) => {
      const off = o.P.every((q, qi) => !o.srect[qi] || o.srect[qi].y1 + o.sty[qi] < -q.scr.h * 0.02);
      if (off || (ST.live.length > 5 && o === ST.live[0])) {
        setTimeout(() => o.g.remove(), 750);
        return false;
      }
      return true;
    });
  }
  // ---- song canvas: lines stay where they were written, the camera travels to the next one ----
  const CV = { live: [], cam: { x: 0, y: 0 }, dir: null, n: 0, limit: 0, lastIdx: -9 };
  function canvasClear() {
    for (const o of CV.live) {
      o.c.bg = false;
      o.c.noCanvas = true;
      retire(o.c);
    }
    CV.live = [];
    CV.cam = { x: 0, y: 0 };
    CV.dir = null;
    CV.n = 0;
    S.canvasMove = null;
  }
  // ---- letter dive: the camera flies through the hole of a letter (O, A, R, e...) into the next line ----
  const DIVE_CH = /[OoAaRrPpBbDdQqegG04689@&]/;
  function counterOf(span, ch) {
    // find the enclosed hole of a glyph by drawing it and flood-filling from the outside
    const cs = getComputedStyle(span),
      w = span.offsetWidth,
      h = span.offsetHeight;
    if (w < 4 || h < 4) return null;
    const k = Math.min(4, 140 / h),
      W = Math.ceil(w * k) + 8,
      H = Math.ceil(h * k) + 8,
      cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const x = cv.getContext('2d', { willReadFrequently: true });
    x.font = `${cs.fontStyle} ${cs.fontWeight} ${parseFloat(cs.fontSize) * k}px ${cs.fontFamily}`;
    const t =
      cs.textTransform === 'uppercase' ? ch.toUpperCase() : cs.textTransform === 'lowercase' ? ch.toLowerCase() : ch;
    const m = x.measureText(t);
    x.fillStyle = '#000';
    x.textBaseline = 'alphabetic';
    x.fillText(t, 4, 4 + m.fontBoundingBoxAscent);
    const a = x.getImageData(0, 0, W, H).data,
      N = W * H,
      lab = new Int32Array(N);
    for (let i = 0; i < N; i++) lab[i] = a[i * 4 + 3] > 110 ? -1 : 0;
    const fill = (s0, id) => {
      const st = [s0];
      lab[s0] = id;
      let n = 0,
        sx = 0,
        sy = 0,
        x0 = 1e9,
        y0 = 1e9,
        x1 = -1,
        y1 = -1;
      while (st.length) {
        const p = st.pop(),
          px = p % W,
          py = (p / W) | 0;
        n++;
        sx += px;
        sy += py;
        if (px < x0) x0 = px;
        if (px > x1) x1 = px;
        if (py < y0) y0 = py;
        if (py > y1) y1 = py;
        for (const q of [px > 0 ? p - 1 : -1, px < W - 1 ? p + 1 : -1, py > 0 ? p - W : -1, py < H - 1 ? p + W : -1])
          if (q >= 0 && lab[q] === 0) {
            lab[q] = id;
            st.push(q);
          }
      }
      return { n, sx, sy, bw: x1 - x0 + 1, bh: y1 - y0 + 1 };
    };
    fill(0, 1);
    let best = null,
      id = 2;
    for (let i = 0; i < N; i++)
      if (lab[i] === 0) {
        const r = fill(i, id++);
        if (r.n > 40 && (!best || r.n > best.n)) best = r;
      }
    if (!best) return null;
    // only round, roomy holes: a sliver like A's triangle leaves the letter's ink filling the screen (a white flash)
    const round = best.n / (best.bw * best.bh),
      aspect = Math.min(best.bw, best.bh) / Math.max(best.bw, best.bh);
    if (round < 0.6 || aspect < 0.45) return null;
    return {
      fx: (best.sx / best.n - 4) / k / w,
      fy: (best.sy / best.n - 4) / k / h,
      r: (Math.min(best.bw, best.bh) * 0.45) / k,
    };
  }
  function diveMaybe(c) {
    try {
      return diveTry(c);
    } catch (e) {
      crumb('dive-err');
      return false;
    }
  }
  function diveTry(c) {
    const L = S.lines[S.idx];
    if (!L || !L.text || c.isTitle || !c.end || S.low || !c.P || !c.P[0]) return false;
    if (!S.diveAll) {
      // only at a real moment: a new section starting, or a breath before the line; never twice close together
      const prev = S.lines[S.idx - 1],
        secK = (x) => (x && x.sec ? x.sec.type + x.sec.num : '');
      const newSec = prev && L.sec && secK(L) !== secK(prev),
        intoBig = L.sec && (L.sec.type === 'chorus' || L.sec.type === 'bridge'),
        breath = prev && L.t - prev.t >= 2.6;
      if (!(newSec && intoBig) && !(breath && !L.sec)) return false;
      if (S.lastDiveT != null && Math.abs(L.t - S.lastDiveT) < 45) return false;
      if (hashStr(L.text + '|dive' + S.idx) % 100 >= 60) return false;
    }
    const st = stage.getBoundingClientRect(),
      cands = [];
    for (const u of c.U) {
      if (u.deco || !u.geo || !u.on || u.el.classList.contains('ghost') || u.el.style.visibility === 'hidden') continue;
      cands.push(u);
    }
    cands.sort((a, b) => b.geo.fs - a.geo.fs);
    for (const u of cands.slice(0, 4)) {
      const full = u.el.textContent,
        pos = [];
      for (let j = 0; j < full.length && pos.length < 6; j++) if (DIVE_CH.test(full[j])) pos.push(j);
      for (const gp of pos) {
        const walker = document.createTreeWalker(u.el, NodeFilter.SHOW_TEXT);
        let tn,
          acc = 0,
          j = -1;
        while ((tn = walker.nextNode())) {
          const n = tn.nodeValue.length;
          if (gp < acc + n) {
            j = gp - acc;
            break;
          }
          acc += n;
        }
        if (!tn || j < 0) continue;
        const ch = tn.nodeValue[j];
        {
          const sp = document.createElement('span');
          sp.style.display = 'inline-block';
          const after = j ? tn.splitText(j) : tn;
          if (after.nodeValue.length > 1) after.splitText(1);
          after.parentNode.insertBefore(sp, after);
          sp.appendChild(after);
          const co = counterOf(sp, ch),
            R = sp.getBoundingClientRect(),
            ratio = R.width / Math.max(1, sp.offsetWidth);
          if (
            !co ||
            co.r * ratio < (S.diveAll ? 5 : 12) ||
            R.right < st.left ||
            R.left > st.right ||
            R.bottom < st.top ||
            R.top > st.bottom
          ) {
            sp.replaceWith(...sp.childNodes);
            u.el.normalize();
            continue;
          }
          const cx = R.left - st.left + co.fx * R.width,
            cy = R.top - st.top + co.fy * R.height,
            r0 = co.r * ratio;
          const far = Math.max(
            Math.hypot(cx, cy),
            Math.hypot(st.width - cx, cy),
            Math.hypot(cx, st.height - cy),
            Math.hypot(st.width - cx, st.height - cy),
          );
          const Z = Math.min(140, (far / r0) * 2.2);
          if (Z < 4) {
            sp.replaceWith(...sp.childNodes);
            u.el.normalize();
            continue;
          }
          return diveRun(c, u, sp, co, { cx, cy, r0, Z });
        }
      }
    }
    return false;
  }
  function diveRun(c, u, sp, co, d) {
    // the whole line flies toward the camera around the hole (words rush past), the letter carries on through
    const dur = 1000,
      ease = 'cubic-bezier(.4,0,.2,1)',
      K = 10,
      E = Math.min(6, d.Z),
      sc = [],
      ex = [],
      lt = [];
    for (let k = 0; k <= K; k++) {
      const z = Math.pow(d.Z, k / K),
        e = Math.min(E, z);
      sc.push(z);
      ex.push(e);
      lt.push(z / e);
    }
    c.g.style.zIndex = 4;
    for (const q of c.P) {
      q.exit.style.transformOrigin = `${(d.cx - q.scr.x).toFixed(1)}px ${(d.cy - q.scr.y).toFixed(1)}px`;
      q.exit.animate(
        ex.map((e, k) => ({ transform: `scale(${e.toFixed(3)})`, offset: k / K })),
        { duration: dur, easing: ease, fill: 'forwards' },
      );
    }
    for (const o of c.U)
      if (o !== u)
        o.el.animate(
          [
            { opacity: getComputedStyle(o.el).opacity },
            { opacity: 1, offset: 0.3 },
            { opacity: 0, offset: 0.68 },
            { opacity: 0 },
          ],
          { duration: dur, easing: ease, fill: 'forwards' },
        );
    // the hole letter's own word flies with the line too; only the letter keeps going
    const fade = [{ opacity: 1 }, { opacity: 1, offset: 0.3 }, { opacity: 0, offset: 0.68 }, { opacity: 0 }];
    for (const n of [sp.previousSibling, sp.nextSibling])
      if (n && n.nodeType === 3 && n.nodeValue) {
        const w = document.createElement('span');
        n.replaceWith(w);
        w.appendChild(n);
        w.animate(fade, { duration: dur, easing: ease, fill: 'forwards' });
      }
    for (const w of u.el.querySelectorAll('.ws,.l'))
      if (!w.contains(sp)) w.animate(fade, { duration: dur, easing: ease, fill: 'forwards' });
    sp.style.transformOrigin = `${(co.fx * 100).toFixed(2)}% ${(co.fy * 100).toFixed(2)}%`;
    sp.animate(
      lt.map((s, k) => ({
        transform: `scale(${s.toFixed(3)})`,
        opacity: k / K > 0.8 ? Math.max(0, 1 - (k / K - 0.8) * 5) : 1,
        offset: k / K,
      })),
      { duration: dur, easing: ease, fill: 'forwards' },
    );
    S.dive = { ...d, sc, dur, ease, at: performance.now(), idx: S.idx };
    S.lastDiveT = (S.lines[S.idx] || {}).t;
    setTimeout(() => {
      c.g.style.transition = 'opacity .3s';
      c.g.style.opacity = 0;
      setTimeout(() => c.g.remove(), 320);
    }, dur);
    return true;
  }
  function lineRects(c) {
    // where this line's words actually sit on each screen right now
    return c.P.map((q) => {
      const br = q.exit.parentNode.getBoundingClientRect();
      let x0 = 1e9,
        y0 = 1e9,
        x1 = -1e9,
        y1 = -1e9;
      for (const u of c.U) {
        if (!u.geo || u.el.classList.contains('ghost') || u.el.style.visibility === 'hidden') continue;
        const r = u.el.getBoundingClientRect();
        if (!r.width) continue;
        x0 = Math.min(x0, r.left - br.left);
        y0 = Math.min(y0, r.top - br.top);
        x1 = Math.max(x1, r.right - br.left);
        y1 = Math.max(y1, r.bottom - br.top);
      }
      return x1 > x0 ? { x0, y0, x1, y1 } : null;
    });
  }
  function canvasKeep(c) {
    const i = S.idx,
      L = S.lines[i],
      prev = S.lines[i - 1];
    const secK = (x) => (x && x.sec ? x.sec.type + x.sec.num : '');
    const clear =
      c.isTitle ||
      !c.end ||
      !L ||
      !L.text ||
      !prev ||
      CV.lastIdx !== i - 1 ||
      L.t - prev.t > 4.2 ||
      secK(L) !== secK(prev) ||
      CV.n >= CV.limit ||
      S.low;
    if (clear) {
      canvasClear();
      CV.lastIdx = i;
      CV.n = 0;
      CV.limit = 2 + (hashStr(((L && L.text) || '') + '|cv') % 4);
      return false;
    }
    // park this line where it is in the world; the camera then travels to the next spot
    if (!CV.live.find((o) => o.c === c))
      CV.live.push({ c, x: CV.cam.x, y: CV.cam.y, rects: lineRects(c), tx: 0, ty: 0, s: 1 });
    c.bg = true;
    const dirs = [
        [1, 0],
        [0, 1],
        [-1, 0],
        [0.8, 0.8],
        [-0.8, 0.8],
        [0.8, -0.8],
        [0, -1],
      ],
      h = hashStr(L.text + '|dir' + i);
    let d = dirs[h % dirs.length];
    if (CV.dir && d[0] === -CV.dir[0] && d[1] === -CV.dir[1]) d = dirs[(h + 1) % dirs.length];
    CV.dir = d;
    const from = { ...CV.cam },
      to = { x: CV.cam.x + d[0] * 0.8, y: CV.cam.y + d[1] * 0.72 };
    CV.cam = to;
    CV.n++;
    CV.lastIdx = i;
    S.canvasMove = { from, to };
    while (CV.live.length > 2) {
      const o = CV.live.shift();
      o.c.g.style.transition = 'opacity .8s ease';
      o.c.g.style.opacity = 0;
      setTimeout(() => o.c.g.remove(), 850);
    }
    return true;
  }
  // once the new line exists: older lines shrink, fade with age and get pushed clear of it
  function canvasArrange(C) {
    const m = S.canvasMove;
    S.canvasMove = null;
    if (!m) return;
    for (const q of C.P) {
      const a = `${((m.to.x - m.from.x) * q.scr.w).toFixed(1)}px ${((m.to.y - m.from.y) * q.scr.h).toFixed(1)}px`;
      q.exit.animate([{ translate: a }, { translate: '0px 0px' }], { duration: 750, easing: EASE });
    }
    const n = CV.live.length;
    CV.live.forEach((o, k) => {
      const age = n - k,
        op = age === 1 ? 0.22 : 0.08,
        sc = age === 1 ? 0.62 : 0.45;
      o.c.g.style.transition = 'opacity .8s ease';
      o.c.g.style.opacity = op;
      C.P.forEach((q, qi) => {
        const pq = o.c.P[qi];
        if (!pq) return;
        const W = q.scr.w,
          H = q.scr.h,
          r = o.rects[qi];
        // new line's footprint (layout spot, before any zoom), padded
        let nx0 = 1e9,
          ny0 = 1e9,
          nx1 = -1e9,
          ny1 = -1e9;
        for (const u of C.U) {
          if (!u.geo || u.el.classList.contains('ghost')) continue;
          const w = u.el.offsetWidth * 0.5,
            hh = u.el.offsetHeight * 0.5;
          nx0 = Math.min(nx0, u.geo.x - w);
          nx1 = Math.max(nx1, u.geo.x + w);
          ny0 = Math.min(ny0, u.geo.y - hh);
          ny1 = Math.max(ny1, u.geo.y + hh);
        }
        const pad = Math.min(W, H) * 0.05;
        nx0 -= pad;
        ny0 -= pad;
        nx1 += pad;
        ny1 += pad;
        let tx = (o.x - CV.cam.x) * W,
          ty = (o.y - CV.cam.y) * H;
        if (r) {
          const cx = (r.x0 + r.x1) / 2,
            cy = (r.y0 + r.y1) / 2,
            hw = ((r.x1 - r.x0) / 2) * sc,
            hh = ((r.y1 - r.y0) / 2) * sc;
          pq.exit.style.transformOrigin = `${cx.toFixed(1)}px ${cy.toFixed(1)}px`;
          // push away from the new line until the shrunken old line no longer overlaps it
          let dx = cx + tx - (nx0 + nx1) / 2,
            dy = cy + ty - (ny0 + ny1) / 2;
          const L = Math.hypot(dx, dy) || 1;
          dx /= L;
          dy /= L;
          if (Math.abs(dx) < 0.15 && Math.abs(dy) < 0.15) {
            dx = CV.dir ? -CV.dir[0] : 1;
            dy = CV.dir ? -CV.dir[1] : 0;
          }
          for (let t = 0; t < 40; t++) {
            const X = cx + tx,
              Y = cy + ty;
            if (X + hw < nx0 || X - hw > nx1 || Y + hh < ny0 || Y - hh > ny1) break;
            tx += dx * W * 0.03;
            ty += dy * H * 0.03;
          }
          // older lines also stay clear of the newer parked ones
          if (age > 1) {
            const nb = CV.live[k + 1];
            if (nb && nb.place && nb.place[qi]) {
              const b = nb.place[qi];
              for (let t = 0; t < 30; t++) {
                const X = cx + tx,
                  Y = cy + ty;
                if (X + hw < b.x0 || X - hw > b.x1 || Y + hh < b.y0 || Y - hh > b.y1) break;
                tx += dx * W * 0.03;
                ty += dy * H * 0.03;
              }
            }
          }
          (o.place = o.place || [])[qi] = { x0: cx + tx - hw, x1: cx + tx + hw, y0: cy + ty - hh, y1: cy + ty + hh };
        }
        const cs = getComputedStyle(pq.exit),
          fromT = cs.translate === 'none' ? '0px 0px' : cs.translate,
          fromS = cs.scale === 'none' ? '1' : cs.scale;
        if (pq.cv) {
          try {
            pq.cv.commitStyles();
          } catch (e) {}
          pq.cv.cancel();
        }
        const toT = `${tx.toFixed(1)}px ${ty.toFixed(1)}px`;
        pq.exit.style.translate = toT;
        pq.exit.style.scale = String(sc);
        pq.cv = pq.exit.animate(
          [
            { translate: fromT, scale: fromS },
            { translate: toT, scale: String(sc) },
          ],
          { duration: 750, easing: EASE },
        );
      });
    });
  }
  function camTravelOut(c) {
    if (!c || !c.P) return;
    const h = hashStr(String(c.end || 0)),
      dirs = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
        [0.7, 0.7],
        [-0.7, 0.7],
      ],
      d = dirs[h % dirs.length];
    S.camTravel = { x: d[0] * 1.3, y: d[1] * 1.3 };
    for (const q of c.P) {
      const cam = q.cam;
      if (c.fa) {
        try {
          c.fa.commitStyles();
        } catch (e) {}
        c.fa.cancel();
        c.fa = null;
      }
      const cur = camCur(cam, 'translate').split(' ').map(parseFloat),
        sc = camCur(cam, 'scale');
      cam.animate(
        [
          { translate: `${cur[0] || 0}px ${cur[1] || 0}px`, scale: sc },
          {
            translate: `${((cur[0] || 0) - d[0] * q.scr.w * 1.3).toFixed(1)}px ${((cur[1] || 0) - d[1] * q.scr.h * 1.3).toFixed(1)}px`,
            scale: sc,
            opacity: 0.4,
          },
        ],
        { duration: 650, easing: EASE, fill: 'forwards' },
      );
    }
  }
  function camPunch(now) {
    if (!camOn() || now - CAM.lastPunch < 210) return;
    CAM.lastPunch = now;
    const k = camK();
    for (const { cam } of camCams()) {
      CAM.pulse && CAM.pulse.cancel();
      CAM.pulse =
        camEff() === 'follow'
          ? cam.animate([{ scale: `${1 + 0.035 * k}` }, { scale: '1' }], {
              duration: 200,
              easing: 'cubic-bezier(.15,.85,.3,1)',
            })
          : cam.animate(
              [
                { scale: `${1 + 0.055 * k}`, rotate: `${pick([-1, 1]) * 1.4 * k}deg` },
                { scale: '1', rotate: '0deg' },
              ],
              { duration: 230, easing: 'cubic-bezier(.15,.85,.3,1)' },
            );
    }
  }
  // drop: heavy zoom-shake that decays
  function camShake() {
    if (!camOn()) return;
    const k = camK(),
      kf = [];
    for (let i = 0; i <= 9; i++) {
      const d = 1 - i / 9,
        a = (i % 2 ? 1 : -1) * rnd(10, 22) * d * k,
        b = rnd(-14, 14) * d * k;
      kf.push({
        translate: `${a.toFixed(1)}px ${b.toFixed(1)}px`,
        scale: `${1 + 0.08 * d * k}`,
        rotate: `${(a * 0.08).toFixed(2)}deg`,
      });
    }
    kf[kf.length - 1] = { translate: '0px 0px', scale: '1', rotate: '0deg' };
    if (camEff() === 'follow')
      for (const f of kf) {
        delete f.translate;
        delete f.rotate;
      }
    for (const { cam } of camCams()) {
      CAM.pulse && CAM.pulse.cancel();
      CAM.pulse = cam.animate(kf, { duration: 520, easing: 'linear' });
    }
    CAM.lastPunch = performance.now() + 300;
  }
  // follow: a small look toward each word as it's sung
  function camWord(s) {
    if (!camOn() || !s || !s.el) return;
    const now = performance.now();
    if (now - CAM.lastPunch < 160 || now - CAM.lastNudge < 140) return;
    CAM.lastNudge = now;
    const k = camK();
    for (const { cam, scr } of camCams()) {
      if (!cam.contains(s.el)) continue;
      const r = s.el.getBoundingClientRect(),
        b = cam.parentNode.getBoundingClientRect(),
        cx = r.left + r.width / 2 - b.left,
        cy = r.top + r.height / 2 - b.top;
      const dx = (scr.w / 2 - cx) * 0.07 * k,
        dy = (scr.h / 2 - cy) * 0.07 * k;
      CAM.pulse && CAM.pulse.playState === 'running' && CAM.pulse.cancel();
      CAM.pulse = cam.animate(
        [
          { translate: '0px 0px', scale: '1' },
          { translate: `${dx.toFixed(1)}px ${dy.toFixed(1)}px`, scale: `${1 + 0.03 * k}`, offset: 0.35 },
          { translate: '0px 0px', scale: '1' },
        ],
        { duration: 460, easing: 'cubic-bezier(.25,.8,.3,1)' },
      );
    }
  }
  // A word acts out what it means (js/kinwords.js). It runs as the word shows
  // up (a moment before it is sung): the move waits for the sung time with its
  // first pose already on, so the word never shows at rest first and then jumps
  function fxCtx(s, p) {
    const c = S.cur,
      end = c && c.spans && c.spans.length ? c.spans[c.spans.length - 1] : null;
    return {
      delay: Math.max(0, s.t - p) * 1000,
      hold: s.next != null ? Math.max(0, s.next - s.t) : 0,
      react: S.react,
      flashes: S.flashes !== false,
      screen: S.screen && !S.low,
      root,
      under: fxUnder,
      over: fxOver,
      light: lightEl,
      flash: impactFlash,
      line: c,
      left: end ? Math.max(0, (end.next != null ? end.next : end.t + 1) - p) : 2,
      mid: AU.mid || 0,
    };
  }
  function wordFx(s, p) {
    if (S.low || !S.react || !S.words || s.morph || s.gone || !KW) return;
    KW.play(s, fxCtx(s, p));
  }
  // A new line: what its words mean together (turn → transform, fall apart,
  // black and white…) and which of them are in the song title
  function applyPhrases(c, words, times) {
    if (!c || !c.spans || !S.words || !KW) return;
    const ph = KW.phrases(words, S.title),
      plan = ph.morph,
      from = plan && c.spans.find((x) => x.i === plan.from);
    for (const x of c.spans) {
      if (ph.marks[x.i]) x.mark = ph.marks[x.i];
      if (ph.title[x.i]) x.title = true;
    }
    if (!from) return;
    for (const x of c.spans)
      if (plan.hide.includes(x.i)) {
        x.gone = true;
        x.el.classList.add('fx-gone');
      }
    from.morph = { text: words[plan.to], t: times[plan.to] };
  }
  const morphPlan = (words) => (KW ? KW.morphPlan(words) : null);
  function morphNow(s, p) {
    KW.morph(s, fxCtx(s, p));
  }

  function impactFlash(x, y) {
    const L = lightEl;
    if (!L) return;
    L.style.transform = `translate(${x.toFixed(0)}px,${y.toFixed(0)}px)`;
    if (S.flashes !== false) {
      S.fxAnim = true;
      const a = L.animate(
        [
          { opacity: 1, scale: 0.4 },
          { opacity: +(S.fxBase || 0.25), scale: 1.3 },
        ],
        { duration: 650, easing: 'cubic-bezier(.1,.8,.3,1)' },
      );
      a.onfinish = () => {
        S.fxAnim = false;
        L.style.opacity = S.fxBase || 0.25;
      };
    }
    for (const u of liveUnits()) if (!u.kf) u.el.animate([{ scale: 1.05 }, { scale: 1 }], { duration: 180 });
  }
  function runFx(now) {
    const R = S.low ? Math.min(S.react, 0.25) : S.react,
      L = lightEl;
    if (!R || !S.playing || S.clockMode) {
      if (S.fxOn) {
        S.fxOn = false;
        L.style.opacity = 0;
        bgEl.style.opacity = '';
      }
      return;
    }
    S.fxOn = true;
    if (S.cur && (S.cur !== S.fxLine || now - (S.fxAimT || 0) > 700) && now - (S.fxAimT || 0) > 250) {
      S.fxLine = S.cur;
      S.fxAimT = now;
      aimLight();
    } // follow the words as they land
    const ev = AU.ev;
    // base glow: bass breathes it, heavy/distorted sections push it brighter
    const heat = Math.min(1, AU.dist * 1.6);
    const scf = sceneOf(),
      chorusBoost = S.lineCtx && S.lineCtx.chorus ? 0.12 : 0,
      brk = S.cur && S.cur.isBreak ? -0.05 : 0,
      lm = scf ? scf.light : 1;
    const base = Math.min(
      1,
      Math.max(0.06, (0.18 + AU.low * AU.low * 0.35 * R + heat * 0.3 * R + chorusBoost * R + brk) * lm),
    ).toFixed(2);
    if (base !== S.fxBase) {
      S.fxBase = base;
      if (!S.fxAnim) L.style.opacity = base;
    }
    // bg also lifts a little with bass/heat
    const bg = Math.min(1, (0.42 + AU.low * 0.25 * R + heat * 0.2 * R) * (scf ? scf.bg : 1)).toFixed(2);
    if (bg !== S.fxBg) {
      S.fxBg = bg;
      bgEl.style.opacity = bg;
    }
    const pulse = (peak, dur) => {
      S.fxAnim = true;
      const a = L.animate([{ opacity: Math.min(1, peak) }, { opacity: +S.fxBase }], {
        duration: dur,
        easing: 'cubic-bezier(.2,.7,.3,1)',
      });
      a.onfinish = () => {
        S.fxAnim = false;
        L.style.opacity = S.fxBase;
      };
    };
    if (ev.kick) {
      const k = ev.kick;
      ev.kick = 0;
      pulse(+S.fxBase + (0.25 + 0.35 * k) * R, 260);
      linePulse([{ scale: 1 + 0.03 * R * (0.5 + k) }, { scale: 1 }], {
        duration: 190,
        easing: 'cubic-bezier(.2,.8,.3,1)',
      });
    }
    if (ev.hat) ev.hat = 0; // (hi-hat glint removed: it strobed a white shadow on the sung word)
    if (ev.drop) {
      ev.drop = 0;
      if (S.flashes) {
        S.fxAnim = true;
        const a = L.animate(
          [
            { opacity: 1, scale: 1.9 },
            { opacity: +S.fxBase, scale: 1 },
          ],
          { duration: 900, easing: 'cubic-bezier(.15,.8,.25,1)' },
        );
        a.onfinish = () => {
          S.fxAnim = false;
          L.style.opacity = S.fxBase;
        };
      }
      linePulse([{ scale: 1 + 0.07 * R }, { scale: 1 }], { duration: 420, easing: 'cubic-bezier(.2,1.4,.4,1)' });
    }
    // heavy sections: slow shimmering swell instead of flicker
    if (heat > 0.3 && S.flashes && !S.fxAnim && now - (S.fxSwT || 0) > 520) {
      S.fxSwT = now;
      pulse(Math.min(1, +S.fxBase + 0.3 * R * heat), 500);
    }
    if (now - (S.fxGlowT || 0) > 350) {
      S.fxGlowT = now;
      const g = (Math.round((0.08 + AU.vocal * 0.22 * R) / 0.04) * 0.04).toFixed(2);
      if (g !== S.fxGlow) {
        S.fxGlow = g;
        stage.style.setProperty('--glow', g + 'em');
      }
    }
  }

  function lineTick(p, now) {
    const lead = 0.5;
    let i = -1; // lines start their entrance early so the words LAND when they are sung
    for (let k = 0; k < S.lines.length; k++) {
      if (S.lines[k].t <= p + (k === 0 || (S.lines[k - 1] && S.lines[k].t - S.lines[k - 1].t > lead * 2.5) ? lead : 0))
        i = k;
      else break;
    }
    // ignore tiny backwards wobble near a line boundary (only go back on a real seek)
    if (i < S.idx && S.idx >= 0 && S.lines[S.idx] && p > S.lines[S.idx].t - 0.8) i = S.idx;
    if (i !== S.idx) {
      S.idx = i;
      if (VIS.main) {
        try {
          showLine(i);
        } catch (e) {
          S.lineErr = (S.lineErr || 0) + 1;
          S.cur = null;
        }
      }
    }
    const c = S.cur;
    if (!c) return;
    const kickNow = S.moodOn && now - AU.lastKick < 40;
    if (camOn() && punchy()) {
      if (CAM.dropPending) {
        CAM.dropPending = false;
        camShake();
      } else if (now - AU.lastKick < 34) camPunch(now);
    }
    CAM.dropPending = false;
    // every entrance's lead first: read between the writes below, each one
    // would make the browser work the styles out again
    for (const u of c.U) if (u.lead == null) u.lead = entryLead(u);
    for (const u of c.U) {
      const on = p + u.lead >= u.t || (kickNow && !u.on && u.t - p < 0.12 + u.lead && u.t - p > 0);
      if (on !== u.on) {
        u.on = on;
        if (on && u.kf) {
          u.el.style.opacity = u.op;
          u.el.classList.add('on');
          const a = u.el.animate(u.kf, { duration: u.kfDur, fill: 'forwards' });
          a.onfinish = () => {
            u.el.style.transform = u.final;
            a.cancel();
          };
          if (u.impact && !c.flashed) {
            c.flashed = true;
            setTimeout(() => impactFlash(u.impact.x, u.impact.y), u.impact.at);
          }
          continue;
        }
        u.el.style.transform = on ? u.final : u.from;
        u.el.style.opacity = on ? u.op : 0;
        u.el.classList.toggle('on', on);
      }
    }
    if (c.follow && c.revealAt && p >= c.revealAt) camReveal(c);
    let hot = null;
    for (const s of c.spans) {
      const on = p >= s.t,
        vis = p + 0.12 >= s.t;
      // the word's own effect starts as it shows up (its move waits for the
      // sung time); the camera reacts at the sung time
      if (vis && !s.fx && !c.noHot) {
        s.fx = true;
        wordFx(s, p);
      }
      if (s.morph && !s.morph.done && p >= s.morph.t) morphNow(s, p);
      if (on && !s.fired && !c.noHot) {
        s.fired = true;
        if (c.follow) camFollowWord(c, s);
        else if (c.path) pathWord(c, s);
        else if (punchy()) camWord(s);
      }
      s.el.classList.toggle('on', vis);
      if (on && (!hot || s.t >= hot.t)) hot = s;
    }
    if (hot !== c.hot) {
      c.hot && c.hot.el.classList.remove('hot');
      hot && hot.el.classList.add('hot');
      c.hot = hot;
    }
  }

  // ---------------------------------------------------------------------------
  // Adapter: Lyric Stage drives the engine
  // ---------------------------------------------------------------------------
  S.moodOn = false; // no song mood lookup: the sections and the live audio only

  const MOTION = { mixed: 1, energetic: 1, smooth: 1, letters: 1 };
  const CAMERA = { auto: 1, follow: 1, stream: 1, tiktok: 1, subtle: 1, off: 1 };
  const num = (v, lo, hi, d) => (isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

  let srcLines = null,
    lastAccent = '',
    lastText = '',
    lastBeats = -1,
    lastHat = 0,
    lastDrop = 0,
    lastSize = '';

  function init(parent) {
    if (root) return;
    root = document.createElement('div');
    root.className = 'ls-kin';
    root.hidden = true;
    lightEl = document.createElement('canvas');
    lightEl.className = 'ls-kin-light';
    lightEl.width = lightEl.height = 256;
    const tickBox = document.createElement('div');
    tickBox.className = 'ls-kin-tickbox';
    tickerEl = document.createElement('div');
    tickerEl.className = 'ls-kin-ticker';
    tickBox.appendChild(tickerEl);
    stage = document.createElement('div');
    stage.className = 'ls-kin-stage';
    // whole-screen word effects: night and sun behind the words, rain, snow
    // and lightning in front of them
    fxUnder = document.createElement('div');
    fxUnder.className = 'ls-kin-fx ls-kin-fx-under';
    fxOver = document.createElement('div');
    fxOver.className = 'ls-kin-fx ls-kin-fx-over';
    root.append(lightEl, fxUnder, tickBox, stage, fxOver, measBox);
    parent.appendChild(root);
  }

  // c: the typed settings (kinmotion, kinlayout, kinchaos, kincamera,
  // kinreact, kincarry, kinchoreo, kinflashes, kinlight, kinticker, kinwords,
  // kinscreen)
  function apply(c) {
    const was = [S.theme, S.layout, S.chaos, S.camMode, S.choreo].join('|');
    S.theme = MOTION[c.kinmotion] ? c.kinmotion : 'mixed';
    S.layout = c.kinlayout === 'simple' ? 'classic' : 'auto';
    S.chaos = num(+c.kinchaos, 0, 100, 35) / 100;
    S.camMode = CAMERA[c.kincamera] ? c.kincamera : 'auto';
    S.react = num(+c.kinreact, 0, 200, 60) / 100;
    S.carry = c.kincarry !== false;
    S.choreo = c.kinchoreo !== false;
    S.flashes = c.kinflashes !== false;
    S.words = c.kinwords !== false;
    S.screen = c.kinscreen !== false;
    if (!root) return;
    if (!S.screen || !S.words) clearScreenFx();
    root.classList.toggle('ls-kin-nolight', c.kinlight === false);
    root.classList.toggle('ls-kin-noticker', c.kinticker === false);
    // Another look: the line on screen is drawn again
    if ([S.theme, S.layout, S.chaos, S.camMode, S.choreo].join('|') !== was) clear();
  }

  // Our synced lines ({ t, text, words: [{ t, text }] }) → the engine's
  // ({ t, text, wt }, word times when ours match its words), then its own
  // preparation: chorus, repeats, ad-libs, long lines split, sections, breaks
  function setLines(list) {
    if (list === srcLines) return;
    srcLines = list;
    const src = [];
    for (const l of list || []) {
      const text = String(l.text || '').trim();
      let wt = null;
      if (text && l.words && l.words.length) {
        const w = tokenize(text);
        if (w.length === l.words.length) wt = l.words.map((x) => +x.t || 0);
      }
      src.push({ t: +l.t || 0, text, wt });
    }
    S.lines = src.length ? prepLines(src) : [];
    warm(S.lines);
    // the pictures this song's words show, painted ahead of time
    if (KW && src.length) KW.prepare(src.map((l) => (l.text ? tokenize(l.text) : null)));
    clear();
  }

  // The layer's size (CSS px) and the band kept free at the bottom (the song
  // card in the corner). room (Web Screen Share, null elsewhere): { free,
  // avoid, spaces } in the layer's px: the lines go to the empty spaces
  // (the best first; they take turns when there are two), clear of what
  // covers the wallpaper
  function layout(w, h, bottom, room) {
    if (!root || w < 50 || h < 50) return;
    const rk = (r) => [r.x, r.y, r.w, r.h].map(Math.round).join(',');
    const key =
      w + 'x' + h + ':' + bottom + (room ? '|' + room.spaces.map(rk).join(';') + '|' + room.avoid.map(rk).join(';') : '');
    if (key === lastSize) return;
    lastSize = key;
    const was = S.room;
    S.room = room && room.spaces && room.spaces.length ? room : null;
    root.classList.toggle('ls-kin-fit', !!S.room);
    if (S.room) {
      const b = S.room.spaces[0];
      S.scene = { x: b.x, y: b.y, w: b.w, h: b.h };
      S.hud = S.scene;
      S.showInfo = false;
    } else {
      S.scene = { x: 0, y: 0, w, h: Math.max(h * 0.6, h - (bottom || 0)) };
      S.hud = { x: 0, y: 0, w, h };
      S.showInfo = bottom > 0;
    }
    W = S.scene.w;
    H = S.scene.h;
    // the song title passing behind runs along the bottom of the scene
    const tb = tickerEl && tickerEl.parentNode;
    if (tb)
      Object.assign(tb.style, S.room
        ? { inset: 'auto', left: S.scene.x + 'px', top: S.scene.y + 'px', width: S.scene.w + 'px', height: S.scene.h + 'px' }
        : { inset: '', left: '', top: '', width: '', height: '' });
    root.style.setProperty('--rh', (S.room ? S.scene.h : h) + 'px');
    S.fxLine = null;
    S.lsz = 0;
    ticker();
    // in the room, a line on screen moves out of the way; elsewhere (or when
    // it would get too small) the current line is composed again
    if (S.room && was && S.cur && refit()) return;
    S.idx = -99;
  }

  // The room changed under the lines on screen: each one that now sits on
  // something covering the wallpaper (or out of the free area) glides into
  // the empty space it overlaps the most, shrunk to fit. Returns false when
  // the current line would end up too small (it is composed again instead)
  function refit() {
    const R = S.room;
    let ok = true,
      moved = false;
    const clear = (r) =>
      r.x >= R.free.x - 1 &&
      r.y >= R.free.y - 1 &&
      r.x + r.w <= R.free.x + R.free.w + 1 &&
      r.y + r.h <= R.free.y + R.free.h + 1 &&
      !R.avoid.some((a) => r.x < a.x + a.w - 1 && a.x < r.x + r.w - 1 && r.y < a.y + a.h - 1 && a.y < r.y + r.h - 1);
    for (const g of [...stage.children]) {
      if (!g.lsBox) continue;
      // where it is now: a glide still under way (two notices in a row) goes on from there
      let m = g.lsM || { x: 0, y: 0, k: 1 };
      if (g.lsGlide && g.lsGlide.playState === 'running') {
        const t = new DOMMatrixReadOnly(getComputedStyle(g).transform);
        m = { x: t.e, y: t.f, k: t.a || 1 };
        g.lsGlide.cancel();
      }
      const b = g.lsBox,
        C = { x: m.x + b.x * m.k, y: m.y + b.y * m.k, w: b.w * m.k, h: b.h * m.k };
      if (clear(C)) continue;
      let D = R.spaces[0],
        best = -1;
      for (const sp of R.spaces) {
        const ov =
          Math.max(0, Math.min(C.x + C.w, sp.x + sp.w) - Math.max(C.x, sp.x)) *
          Math.max(0, Math.min(C.y + C.h, sp.y + sp.h) - Math.max(C.y, sp.y));
        if (ov > best) {
          best = ov;
          D = sp;
        }
      }
      const k = Math.min(1, D.w / C.w, D.h / C.h),
        tx = D.x + (D.w - C.w * k) / 2,
        ty = D.y + (D.h - C.h * k) / 2,
        n = { x: tx + (m.x - C.x) * k, y: ty + (m.y - C.y) * k, k: m.k * k },
        tf = (q) => `translate(${q.x.toFixed(1)}px,${q.y.toFixed(1)}px) scale(${q.k.toFixed(4)})`;
      g.style.transformOrigin = '0 0';
      g.style.transform = tf(n);
      g.lsGlide = g.animate([{ transform: tf(m) }, { transform: tf(n) }], { duration: 450, easing: 'cubic-bezier(.3,.8,.3,1)' });
      g.lsM = n;
      moved = true;
      if (S.cur && g === S.cur.g && n.k < 0.72) ok = false;
    }
    if (moved) {
      // the camera's long moves (stream, journey) start again from here
      if (S.cur) S.cur.noCanvas = true;
      if (ST.live.length) streamClear();
      if (CV.live.length) canvasClear();
    }
    return ok;
  }

  // In the room, with two empty spaces (the two sides of a stream), the
  // lines take turns in them; the camera's long moves keep one
  function nextSpace(i) {
    const R = S.room;
    if (!R || i < 0) return;
    const sp = R.spaces.length > 1 && !streamOn() && !journey() ? R.spaces[(S.turn = (S.turn || 0) + 1) % R.spaces.length] : R.spaces[0];
    if (S.scene && sp.x === S.scene.x && sp.y === S.scene.y && sp.w === S.scene.w && sp.h === S.scene.h) return;
    S.scene = { x: sp.x, y: sp.y, w: sp.w, h: sp.h };
    S.hud = S.scene;
    W = sp.w;
    H = sp.h;
    S.carryFrom = null; // words do not travel from the other side
  }

  function show(on) {
    if (!root || on === !root.hidden) return;
    root.hidden = !on;
    clear();
    if (on) ticker();
  }

  // Everything off the layer at once (a new song, another look, hidden)
  function clear() {
    if (CAM.pulse) CAM.pulse.cancel();
    ST.live = [];
    ST.path = null;
    ST.cam = null;
    CV.live = [];
    CV.cam = { x: 0, y: 0 };
    CV.dir = null;
    CV.n = 0;
    S.canvasMove = null;
    S.cur = null;
    S.idx = -99;
    S.sec = null;
    S.region = null;
    S.carryFrom = null;
    S.fxOn = false;
    S.turn = 0;
    if (S.room) {
      const b = S.room.spaces[0];
      S.scene = { x: b.x, y: b.y, w: b.w, h: b.h };
      S.hud = S.scene;
      W = b.w;
      H = b.h;
    }
    if (stage) stage.textContent = '';
    if (lightEl) lightEl.style.opacity = 0;
    clearScreenFx();
  }
  function clearScreenFx() {
    if (fxUnder) fxUnder.textContent = '';
    if (fxOver) fxOver.textContent = '';
    if (KW) KW.reset();
  }

  // The song title passing behind: just enough copies to loop seamlessly
  function ticker() {
    if (!tickerEl) return;
    const one = S.title ? S.title + ' — ' : '';
    tickerEl.textContent = one;
    if (!one) return;
    const w = Math.max(1, tickerEl.scrollWidth),
      box = root.clientWidth || innerWidth;
    tickerEl.textContent = one.repeat(Math.max(2, Math.min(12, 2 * Math.ceil((1.15 * box) / w))));
  }

  // The album colors: the accent (tinted for the section of the song) and
  // the text
  function colors(accent, text) {
    if (text && text !== lastText) {
      lastText = text;
      root.style.setProperty('--text', text);
    }
    if (!accent || accent === lastAccent) return;
    lastAccent = accent;
    S.baseAccent = toHsl(accent);
    if (S.choreo && S.sec) sectionChange(S.sec);
    else setAccent(accent);
  }

  // Our audio → the engine's: levels, and kick, hat and drop events from our
  // beat count, treble hits and drops
  function feedAudio(s, now) {
    AU.low = s.bass || 0;
    AU.mid = s.mid || 0;
    AU.high = s.treble || 0;
    AU.tot = s.volume || 0;
    AU.vocal = AU.vocal * 0.92 + Math.min(1, AU.mid / Math.max(0.15, (AU.low + AU.high) * 0.6)) * 0.08;
    if (S.playing) {
      AU.e3 = (AU.e3 ?? AU.tot) * 0.985 + AU.tot * 0.015;
      AU.eSong = (AU.eSong ?? AU.tot) * 0.999 + AU.tot * 0.001;
      AU.secE = Math.max(0, Math.min(1, 0.5 + (AU.e3 - AU.eSong) * 2.2));
    }
    const beats = s.beats | 0;
    if (lastBeats >= 0 && beats !== lastBeats) {
      AU.ev.kick = Math.min(1, Math.max(0.3, s.beat || 0.6));
      AU.lastKick = now;
      AU.cnt.kick++;
    }
    lastBeats = beats;
    const hat = s.hat || 0;
    if (hat > 0.5 && hat > lastHat + 0.2) {
      AU.ev.hat = 1;
      AU.lastHat = now;
      AU.cnt.hat++;
    }
    lastHat = hat;
    const drop = s.drop || 0;
    if (drop > 0.6 && drop > lastDrop + 0.2) {
      AU.ev.drop = 1;
      AU.lastDrop = now;
      AU.cnt.drop++;
      CAM.dropPending = true;
    }
    lastDrop = drop;
  }

  // Every frame while the layer shows. s: { pos (s, the song position the
  // lyrics follow), playing, title, artist, accent, text (CSS colors), bass,
  // mid, treble, volume (0–1), beat (0–1), beats (counted), hat, drop }
  function update(dt, s) {
    if (!root || root.hidden || !s) return;
    const now = performance.now();
    if (warmQ.length && !warmBusy) warmNext();
    S.playing = s.playing !== false;
    if ((s.title || '') !== S.title || (s.artist || '') !== S.artist) {
      S.title = s.title || '';
      S.artist = s.artist || '';
      ticker();
    }
    colors(s.accent, s.text);
    feedAudio(s, now);
    S.beat = s.beat || 0;
    S.beatS += (S.beat - S.beatS) * (S.beat > S.beatS ? 0.12 : 0.04);
    try {
      updateMoodNow();
      runFx(now);
    } catch (e) {
      S.fxErr = (S.fxErr || 0) + 1;
    }
    if (S.lines.length) lineTick(+s.pos || 0, now);
  }

  function state() {
    const c = S.cur,
      L = S.idx >= 0 ? S.lines[S.idx] : null;
    return {
      shown: !!root && !root.hidden,
      lines: S.lines.length,
      idx: S.idx,
      text: L ? L.text : '',
      layout: S.lastComp,
      theme: c ? c.th : '',
      units: c ? c.U.length : 0,
      words: c ? c.spans.length : 0,
      lit: c ? c.spans.filter((x) => x.el.classList.contains('on')).length : 0,
      section: S.sec ? S.sec.type : '',
      textured: stage ? stage.querySelectorAll('.fx-tex').length : 0,
      overlays: (fxUnder ? fxUnder.childElementCount : 0) + (fxOver ? fxOver.childElementCount : 0),
      groups: stage ? stage.childElementCount : 0,
      errors: S.fxErr || 0,
    };
  }

  Lyric.kinetic = { init, apply, setLines, layout, show, update, clear, state, wordKind, morphPlan };
})(window.Lyric);
