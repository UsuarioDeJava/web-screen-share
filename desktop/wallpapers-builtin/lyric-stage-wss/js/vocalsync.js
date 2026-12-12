/*
 * Lyric Stage — the lyrics' timing, checked against the singing.
 *
 * lrclib.net's synced lyrics are timed by people, one song at a time: most
 * are right, but some come early or late by the same amount all through the
 * song (timed for another version of it, or just off), and a player's
 * position reports can lag too. While a song plays, this listens for where
 * the voice comes in, compares that with when each line is stamped, and
 * slides the song's lyrics by the difference.
 *
 * The voice: the middle of the stereo image in the voice's range (a lead
 * vocal is mixed in the center, most instruments to the sides), i.e. for each
 * band from about 250 Hz to 3.5 kHz the smaller of the left and right levels.
 * Drum hits, shorter than a sung syllable, are left out. For each line: how
 * much louder that is just after a moment than just before it, for every
 * shift up to ±1.2 s. Two readings must agree before anything moves: the
 * shift where all the lines together rise the most, and the one most lines
 * pick on their own (at least 8 lines, and 35% of the lines heard). Shifts
 * under 0.2 s are left alone, so lyrics that are right stay as they are; the
 * lines of another song do not agree, so they are not moved. What a song's
 * lyrics needed is remembered (only their id and the shift): the next time
 * they start in place.
 *
 * Positions are the song clock's (before any shift), so the shift never
 * feeds back into what it measures.
 */
(function (S) {
  'use strict';

  var CELL = 0.02;          // s per cell of the song's voice track
  var MAXD = 1.2;           // s: the largest shift looked for
  var MIN_SHIFT = 0.2;      // s: smaller ones are left alone
  var MIN_LINES = 8;        // lines that must agree…
  var MIN_SHARE = 0.35;     // …and the share of the lines heard they make
  var DOUBT_LINES = 12, DOUBT_SHARE = 0.2;   // a shift found earlier is dropped when, with
                            // this many lines heard, fewer than this share still pick it
  var FILL = 4;             // cells: frames up to this far apart are joined (15 fps and up)
  var SPAN = 2;             // cells on each side: shorter hits than that (drums) are left out
  var NEAR = 0.1;           // s: a line agrees when its own pick is this close
  var MATCH = 0.12;         // s: how close the two readings must be
  var AFTER0 = 0.04, AFTER1 = 0.34, BEFORE0 = -0.3, BEFORE1 = -0.04;
  var SLIDE = 0.6;          // s of shift per second while it moves
  var EVERY = 3;            // s of song between two looks
  var V0 = 22, V1 = 48;     // the voice's bands (of 64): about 250 Hz – 3.5 kHz
  var STORE = 'lyric-stage-sync';
  var KEEP = 300;           // songs remembered

  function make(storeKey) {
    var sum = null, cnt = null, lv = null, P = null, C = null, cells = 0, top = 0, prevI = -1, prevV = 0;
    var key = '', src = null, stamps = [];
    var target = 0, shown = 0, found = false, nextAt = 0;
    var last = { agg: null, vote: null, agree: 0, of: 0 };
    var memo = load();

    function load() {
      try {
        var m = JSON.parse(localStorage.getItem(storeKey) || '{}');
        return m && typeof m === 'object' ? m : {};
      } catch (e) {
        return {};
      }
    }
    function save() {
      try {
        var ks = Object.keys(memo);
        while (ks.length > KEEP) delete memo[ks.shift()];
        localStorage.setItem(storeKey, JSON.stringify(memo));
      } catch (e) {}
    }

    // The song (k: what identifies its lyrics), its synced lines and its
    // length in seconds (0 = unknown). A new song starts with what its lyrics
    // needed last time.
    function song(k, lines, dur) {
      if (k !== key) {
        key = k;
        src = null;
        var n = Math.ceil(Math.min(1200, Math.max(240, (dur || 0) + 20)) / CELL) + 1;
        if (!sum || sum.length < n) {
          sum = new Float32Array(n);
          cnt = new Uint16Array(n);
          lv = new Float32Array(n);
          P = new Float64Array(n + 1);
          C = new Float64Array(n + 1);
        } else {
          sum.fill(0);
          cnt.fill(0);
        }
        cells = n;
        top = 0;
        prevI = -1;
        found = Object.prototype.hasOwnProperty.call(memo, k);
        target = shown = found ? +memo[k] || 0 : 0;
        nextAt = 0;
        last = { agg: null, vote: null, agree: 0, of: 0 };
      }
      if (lines !== src) {
        src = lines;
        stamps = [];
        for (var i = 0; i < (lines || []).length; i++) {
          var l = lines[i];
          if (l && l.text && String(l.text).trim() && isFinite(l.t)) stamps.push(+l.t);
        }
      }
    }

    // One frame of sound at song position pos (s): left and right levels of
    // the 64 bands. The cells since the last frame, when it was a moment ago,
    // get the levels in between (whatever the frame rate, every cell is heard)
    function feed(pos, left, right) {
      if (!sum || !left || !right || !(pos >= 0)) return;
      var i = Math.round(pos / CELL);
      if (i >= cells) return;
      var v = 0;
      for (var b = V0; b <= V1; b++) v += Math.min(left[b] || 0, right[b] || 0);
      var from = i - prevI > 0 && i - prevI <= FILL ? prevI + 1 : i;
      for (var j = from; j <= i; j++) {
        sum[j] += j === i ? v : prevV + (v - prevV) * (j - prevI) / (i - prevI);
        if (cnt[j] < 65535) cnt[j]++;
      }
      if (i > top) top = i;
      prevI = i;
      prevV = v;
    }

    // The voice's mean level from a to b (s), NaN where nothing was heard
    function mean(a, b) {
      var i = Math.max(0, Math.round(a / CELL)), j = Math.min(cells - 1, Math.round(b / CELL));
      if (j < i) return NaN;
      var n = C[j + 1] - C[i];
      return n > 0 ? (P[j + 1] - P[i]) / n : NaN;
    }
    // How much the voice rises at moment t (−1…1), NaN where unheard
    function rise(t) {
      var a = mean(t + AFTER0, t + AFTER1), b = mean(t + BEFORE0, t + BEFORE1);
      return a !== a || b !== b ? NaN : (a - b) / (a + b + 1e-6);
    }

    function look() {
      var i, j, k, n = Math.min(cells, top + 1);
      // the voice's level in each cell, without the short hits (drums): the
      // lowest of the cells around it
      for (i = 0; i < n; i++) lv[i] = cnt[i] ? sum[i] / cnt[i] : -1;
      P[0] = C[0] = 0;
      for (i = 0; i < cells; i++) {
        var lo = Infinity;
        if (i < n && cnt[i])
          for (j = Math.max(0, i - SPAN); j <= Math.min(n - 1, i + SPAN); j++) if (lv[j] >= 0 && lv[j] < lo) lo = lv[j];
        var has = lo < Infinity;
        P[i + 1] = P[i] + (has ? lo : 0);
        C[i + 1] = C[i] + (has ? 1 : 0);
      }
      // the lines heard all around (sound on both sides of every shift)
      var heard = [];
      for (k = 0; k < stamps.length; k++) {
        var t = stamps[k], i0 = Math.max(0, Math.round((t - MAXD + BEFORE0) / CELL)),
          i1 = Math.min(cells - 1, Math.round((t + MAXD + AFTER1) / CELL));
        if (i1 > i0 && C[i1 + 1] - C[i0] >= (i1 - i0) * 0.5) heard.push(t);
      }
      // how much the voice rises at each shift, for each line: the shift it
      // rises the most at is that line's pick
      var steps = Math.round((2 * MAXD) / CELL), tot = new Float64Array(steps + 1), num = new Uint16Array(steps + 1),
        picks = [];
      for (k = 0; k < heard.length; k++) {
        var best = -Infinity, bd = 0;
        for (i = 0; i <= steps; i++) {
          var r = rise(heard[k] - MAXD + i * CELL);
          if (r !== r) continue;
          tot[i] += r;
          num[i]++;
          if (r > best) {
            best = r;
            bd = i;
          }
        }
        // (a pick at the very edge may lie farther out: none)
        if (best > 0.05 && bd > 2 && bd < steps - 2) picks.push(-MAXD + bd * CELL);
      }
      // all the lines together
      var agg = null, peak = -Infinity;
      for (i = 0; i <= steps; i++)
        if (num[i] && tot[i] / num[i] > peak) {
          peak = tot[i] / num[i];
          agg = -MAXD + i * CELL;
        }
      // each line on its own: the shift most of them pick
      var vote = 0, most = 0;
      for (i = 0; i <= steps; i++) {
        var c = -MAXD + i * CELL, m = 0;
        for (k = 0; k < picks.length; k++) if (Math.abs(picks[k] - c) <= NEAR) m++;
        if (m > most) {
          most = m;
          vote = c;
        }
      }
      var near = picks.filter(function (p) { return Math.abs(p - vote) <= NEAR; }).sort(function (a, b) { return a - b; });
      if (near.length) vote = near[near.length >> 1];
      last = { agg: agg, vote: near.length ? vote : null, agree: near.length, of: heard.length };

      if (agg === null || near.length < MIN_LINES || near.length < heard.length * MIN_SHARE || Math.abs(agg - vote) > MATCH) {
        // what was found earlier no longer holds up with the lines heard
        // since: back to the stamps as they are
        if (target !== 0 && heard.length >= DOUBT_LINES) {
          var still = 0;
          for (k = 0; k < picks.length; k++) if (Math.abs(picks[k] - target) <= NEAR) still++;
          if (still < heard.length * DOUBT_SHARE) remember(0);
        }
        return;
      }
      var d = Math.round((agg + vote) / 2 / CELL) * CELL;
      if (Math.abs(d) < MIN_SHIFT) d = 0;
      // once found, only a clearly different reading moves it again
      if (!found || Math.abs(d - target) > NEAR) remember(+d.toFixed(2));
    }

    function remember(d) {
      target = d;
      found = true;
      delete memo[key];   // (to the end of the list: the oldest go first)
      memo[key] = d;
      save();
    }

    // Each frame: looks again now and then, and returns the shift (s) the
    // lyrics take now (> 0: they come later), sliding toward what was found
    function update(pos, dt) {
      if (!sum) return 0;
      // (a seek back looks again soon too)
      if (stamps.length && (pos >= nextAt || pos < nextAt - 2 * EVERY)) {
        nextAt = pos + EVERY;
        look();
      }
      var step = SLIDE * Math.max(0, dt || 0);
      shown = shown < target ? Math.min(target, shown + step) : Math.max(target, shown - step);
      return shown;
    }

    function state() {
      return { key: key, shift: shown, target: target, found: found, agg: last.agg, vote: last.vote, agree: last.agree, of: last.of };
    }

    return { song: song, feed: feed, update: update, state: state, create: make };
  }

  S.vocalsync = make(STORE);
})(window.Lyric = window.Lyric || {});
