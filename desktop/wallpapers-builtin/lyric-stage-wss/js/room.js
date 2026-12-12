/*
 * Lyric Stage WSS — the room of Web Screen Share around the wallpaper.
 *
 * Inside the app (window.wssHost) the room tells where the wallpaper can
 * still be seen: `free`, the area of the streams (without the room's top and
 * without the people bar and the chat when they are pinned), and `avoid`,
 * what covers the wallpaper inside it (the streams, the "nobody is
 * streaming" text, the "now playing" band). The lyrics go to the empty
 * spaces left around them. Outside the app nothing arrives and the stage
 * keeps the whole screen.
 *
 * spaces(free, avoid) finds the maximal empty rectangles (coordinate
 * compression over the edges of the obstacles, a prefix sum to test each
 * candidate), keeps those big enough for a line and sorts them by how well
 * a line fits in them. Pure and cheap: it only runs when the room changes.
 *
 * API: active(), layout(), onChange(fn), spaces(free, avoid, opts), score(r)
 */
(function (S) {
  'use strict';

  var MIN_W = 150;      // px: a space narrower than this holds no line…
  var MIN_H = 58;       // …nor one lower than this
  var MIN_AREA = 20000; // px²
  var TALL_W = 110;     // px: a tall strip (beside streams, between two pinned bars) holds rows of words down to this width…
  var TALL_H = 300;     // …when it is at least this tall
  var GAP = 10;         // px kept around what covers the wallpaper
  var EDGE = 8;         // px kept inside the edges of the free area

  var last = null, subs = [];

  function num(v) { v = +v; return isFinite(v) ? v : 0; }

  function rect(r) {
    if (!r) return null;
    var o = { x: num(r.x), y: num(r.y), w: Math.max(0, num(r.width != null ? r.width : r.w)), h: Math.max(0, num(r.height != null ? r.height : r.h)) };
    if (r.kind) o.kind = String(r.kind);
    return o;
  }

  // The room's message → { w, h, free, avoid } (CSS px of the window)
  function normalize(l) {
    if (!l || typeof l !== 'object') return null;
    var w = num(l.width) || window.innerWidth, h = num(l.height) || window.innerHeight;
    var free = rect(l.free) || { x: 0, y: 0, w: w, h: h };
    var avoid = [];
    if (Array.isArray(l.avoid)) {
      for (var i = 0; i < l.avoid.length && i < 64; i++) {
        var a = rect(l.avoid[i]);
        if (a && a.w > 0 && a.h > 0) avoid.push(a);
      }
    }
    return { w: w, h: h, free: free, avoid: avoid };
  }

  // How well a line fits: posters are wide, so height beyond a third of the
  // width and width beyond 3.5 heights count for nothing
  function score(r) {
    return Math.min(r.w, r.h * 3.5) * Math.min(r.h, r.w);
  }

  function overlap(a, b) {
    var w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    var h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    return w > 0 && h > 0 ? w * h : 0;
  }

  // The maximal empty rectangles of `free` around `avoid`, best first.
  // opts: { gap, edge, minW, minH } (px)
  function spaces(free, avoid, opts) {
    opts = opts || {};
    var gap = opts.gap != null ? opts.gap : GAP, edge = opts.edge != null ? opts.edge : EDGE;
    var minW = opts.minW || MIN_W, minH = opts.minH || MIN_H;
    var F = { x: free.x + edge, y: free.y + edge, w: free.w - 2 * edge, h: free.h - 2 * edge };
    var fits = function (w, h) { return h >= minH && (w >= minW || (w >= TALL_W && h >= TALL_H)) && w * h >= MIN_AREA; };
    if (!fits(F.w, F.h)) return [];
    var x1 = F.x + F.w, y1 = F.y + F.h;
    // The obstacles, with the gap around them, cut to the free area
    var obs = [];
    for (var i = 0; i < (avoid || []).length; i++) {
      var a = avoid[i];
      var o = {
        x0: Math.max(F.x, a.x - gap), y0: Math.max(F.y, a.y - gap),
        x1: Math.min(x1, a.x + a.w + gap), y1: Math.min(y1, a.y + a.h + gap)
      };
      if (o.x1 > o.x0 && o.y1 > o.y0) obs.push(o);
    }
    if (!obs.length) return [{ x: F.x, y: F.y, w: F.w, h: F.h, score: score(F) }];
    var xs = [F.x, x1], ys = [F.y, y1];
    obs.forEach(function (o) { xs.push(o.x0, o.x1); ys.push(o.y0, o.y1); });
    xs = uniq(xs);
    ys = uniq(ys);
    var nx = xs.length - 1, ny = ys.length - 1;
    // Blocked cells and their prefix sums
    var P = [];
    for (var j = 0; j <= ny; j++) { P.push(new Array(nx + 1).fill(0)); }
    for (j = 0; j < ny; j++) {
      var cy = (ys[j] + ys[j + 1]) / 2;
      for (i = 0; i < nx; i++) {
        var cx = (xs[i] + xs[i + 1]) / 2, b = 0;
        for (var k = 0; k < obs.length; k++) {
          var q = obs[k];
          if (cx > q.x0 && cx < q.x1 && cy > q.y0 && cy < q.y1) { b = 1; break; }
        }
        P[j + 1][i + 1] = b + P[j][i + 1] + P[j + 1][i] - P[j][i];
      }
    }
    function blocked(i0, i1, j0, j1) {   // cells i0…i1-1, j0…j1-1
      if (i0 < 0 || j0 < 0 || i1 > nx || j1 > ny) return true;
      return P[j1][i1] - P[j0][i1] - P[j1][i0] + P[j0][i0] > 0;
    }
    var out = [];
    for (var i0 = 0; i0 < nx; i0++) {
      for (var i1 = i0 + 1; i1 <= nx; i1++) {
        if (xs[i1] - xs[i0] < TALL_W && i1 < nx) continue;
        for (var j0 = 0; j0 < ny; j0++) {
          for (var j1 = j0 + 1; j1 <= ny; j1++) {
            if (blocked(i0, i1, j0, j1)) break;   // taller only gets more blocked
            // maximal: no side can grow by one cell
            if (!blocked(i0, i1, j1, j1 + 1)) continue;
            if (!blocked(i0, i1, j0 - 1, j0)) continue;
            if (!blocked(i0 - 1, i0, j0, j1)) continue;
            if (!blocked(i1, i1 + 1, j0, j1)) continue;
            var r = { x: xs[i0], y: ys[j0], w: xs[i1] - xs[i0], h: ys[j1] - ys[j0] };
            if (!fits(r.w, r.h)) continue;
            r.score = score(r);
            out.push(r);
          }
        }
      }
    }
    out.sort(function (a, b) { return b.score - a.score || a.y - b.y || a.x - b.x; });
    return out;
  }

  function uniq(a) {
    a.sort(function (p, q) { return p - q; });
    var o = [];
    for (var i = 0; i < a.length; i++) if (!o.length || a[i] - o[o.length - 1] > 0.5) o.push(a[i]);
    return o;
  }

  // The spaces the lines take turns in: the best one, and the next good one
  // that does not mostly overlap it (the other side of a stream)
  function turns(list) {
    if (!list.length) return [];
    var best = list[0], out = [best];
    for (var i = 1; i < list.length; i++) {
      var r = list[i];
      if (r.score < best.score * 0.5) break;
      if (overlap(r, best) < r.w * r.h * 0.25) {
        out.push(r);
        break;
      }
    }
    return out;
  }

  function onChange(fn) {
    if (typeof fn === 'function') subs.push(fn);
  }

  if (window.wssHost && typeof window.wssRegisterLayoutListener === 'function') {
    try {
      window.wssRegisterLayoutListener(function (l) {
        var n = normalize(l);
        if (!n) return;
        last = n;
        for (var i = 0; i < subs.length; i++) {
          try { subs[i](n); } catch (e) { /* one listener must not stop the others */ }
        }
      });
    } catch (e) { /* not in the room: the whole screen */ }
  }

  S.room = {
    active: function () { return !!last; },
    layout: function () { return last; },
    onChange: onChange,
    spaces: spaces,
    turns: turns,
    score: score,
    overlap: overlap,
    normalize: normalize,
    // For the test page: a room message, as the app sends it
    feed: function (l) {
      var n = normalize(l);
      if (!n) return;
      last = n;
      for (var i = 0; i < subs.length; i++) subs[i](n);
    }
  };
})(window.Lyric = window.Lyric || {});
