/* EyeClock — anterior-segment chart (CH.anterior).
 *
 * A pure string builder: CH.anterior.svg(opts) returns the INNER markup for an
 * <svg viewBox="0 0 440 330"> element. No DOM access, so it runs under node.
 *
 *   opts = { eye: 'OD'|'OS', findings: Finding[], exam: record.eyes[eye]|undefined,
 *            selectedId: string|null, labels: { [findingId]: string }|undefined }
 *
 * The chart is a frontal view as the examiner faces the patient: 12 is
 * superior and 3 o'clock is on the examiner's right, so the nose is on the
 * RIGHT for OD and on the LEFT for OS. Every lesion position comes from
 * CH.geo.resolveAnterior; nothing here mirrors or re-interprets laterality.
 *
 * Output, bottom to top:
 *   <defs> + base chart
 *   <g class="ch-findings">            one group per drawn finding, broad signs first:
 *     <g class="ch-f" data-id data-type data-assumed data-cx data-cy>
 *       <title>                        lesion name
 *       [.ch-assumed]                  thin grey dashes: the location was defaulted
 *       <g class="ch-body">            the glyph; 30% opacity when resolved
 *       [.ch-resolved]                 dashed outline of a resolved lesion
 *       [g.ch-sealed]                  ring of laser scars round a treated lesion
 *       [g.ch-halo]                    selection halo
 *       .ch-hit                        the one invisible, generous pointer target
 *     </g> ...
 *   <g class="ch-hours">               12 / 3 / 6 / 9, kept readable over any lesion
 *   <g class="ch-nums">                the number callouts, on top of everything:
 *     <g class="ch-num" data-for>      one circled number per drawn finding (data-for = the finding id)
 * The anterior segment stacks (a lens sign lies behind the iris, the chamber
 * and the cornea), so findings are painted deep-to-superficial. The numbers
 * are painted last, in their own layer: a deep finding's number (an IOL under
 * a graft and oedema) can never be painted over or sit under another finding's
 * hit target, and a click on it selects its own finding (the app resolves
 * .ch-num through data-for). Placement keeps each number next to its lesion and
 * off the others. data-cx / data-cy are the lesion's anchor in viewBox pixels
 * (the point a drag should start from).
 * Class names are hooks only; all appearance is inline presentation attributes
 * and every colour is a CH.ink value, so the SVG can be exported as a
 * standalone image. <defs> ids are prefixed "ch-anterior-<eye>-", and what an id draws depends
 * only on the id (never on this chart's findings): the app layers last visit's chart of the same
 * eye on the same page, so a url(#id) may resolve to that chart's copy.
 *
 * A finding the resolver cannot place (placed === false), or whose position is
 * not a finite number, is not drawn at all: a lesion in the wrong place is
 * worse than a lesion that is only in the written list.
 */
(function (root) {
  'use strict';
  const CH = (root.CH = root.CH || {});
  const TAU = Math.PI * 2;
  const FONT = 'system-ui, -apple-system, Segoe UI, sans-serif';
  const BAD = /NaN|undefined|null/;
  const CALL_R = 6.4;                 // radius of a number callout, px
  const TOUCH = 3.5;                  // a number nearer than this to another lesion's edge looks like its label, px

  const anterior = (CH.anterior = {});
  anterior.VIEWBOX = '0 0 440 330';

  /* ── Small helpers ──────────────────────────────────────────────────────── */
  function fin(v, d) { return typeof v === 'number' && isFinite(v) ? v : d; }
  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  /** Number → attribute text, one decimal, never NaN and never "-0". */
  function n(v) {
    v = +v;
    if (!isFinite(v)) return '0';
    const r = Math.round(v * 10) / 10;
    return r === 0 ? '0' : String(r);
  }
  /** Opacity → attribute text, two decimals, clamped to 0..1. */
  function op(v) {
    v = +v;
    if (!isFinite(v)) return '1';
    return String(Math.round(clamp(v, 0, 1) * 100) / 100);
  }
  /** A number, or a numeric string, or the fallback. */
  function num(v, d) {
    if (typeof v === 'number') return isFinite(v) ? v : d;
    if (typeof v === 'string' && v.trim() !== '') { const x = Number(v); return isFinite(x) ? x : d; }
    return d;
  }
  /** How many of something to draw: a said count (a number, or one of the parser's count words
   *  'single' / 'few' / 'several' / 'multiple' / 'scattered' / 'numerous'), else the default. */
  function countOf(v, dflt, max) {
    let k = num(v, NaN);
    if (!isFinite(k) && typeof v === 'string') {
      const s = v.trim().toLowerCase().replace(/^an?\s+/, '');
      if (s === 'single' || s === 'one' || s === 'solitary') k = 1;
      else if (s === 'few' || s === 'couple') k = 3;
      else if (s === 'several') k = 5;
      else if (s === 'multiple') k = Math.max(5, dflt);
      else if (s === 'scattered') k = Math.max(4, Math.round(dflt * 0.6));
      else if (s === 'numerous' || s === 'many') k = Math.max(12, Math.round(dflt * 1.6));
    }
    return isFinite(k) ? clamp(Math.round(k), 1, max) : dflt;
  }
  /** Any id or label → text that is safe to print ('' when there is nothing usable). */
  function str(v) {
    if (typeof v === 'string') return v;
    if (typeof v === 'number' && isFinite(v)) return String(v);
    return '';
  }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function xy(p) { return n(p[0]) + ' ' + n(p[1]); }
  function path(d, attrs) { return '<path d="' + d + '" ' + attrs + '/>'; }
  function circle(x, y, r, attrs) { return '<circle cx="' + n(x) + '" cy="' + n(y) + '" r="' + n(r) + '" ' + attrs + '/>'; }
  function text(x, y, s, size, attrs) {
    return '<text x="' + n(x) + '" y="' + n(y) + '" font-family="' + FONT + '" font-size="' + n(size) + '" ' + attrs + '>' + esc(s) + '</text>';
  }
  /** Text that stays readable on any background: a paper-coloured outline under the glyphs. */
  function haloText(env, x, y, s, size, attrs, fill, hook) {
    return text(x, y, s, size, attrs + ' fill="none" stroke="' + env.ink.paper + '" stroke-opacity="0.9" stroke-width="2.6" stroke-linejoin="round"') +
      text(x, y, s, size, attrs + ' fill="' + fill + '"' + (hook ? ' ' + hook : ''));
  }

  /* Seeded PRNG (FNV-1a hash → mulberry32). Never Math.random. */
  function hash(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** Pixel point at radius rpx and angle a (radians, clockwise from 12 o'clock). */
  function pol(env, rpx, a) { return [env.CX + rpx * Math.sin(a), env.CY - rpx * Math.cos(a)]; }

  /** Smooth curve through points (Catmull-Rom → cubic Bézier). */
  function smooth(pts, closed) {
    const k = pts.length;
    if (k < 2) return '';
    if (k === 2) return 'M' + xy(pts[0]) + 'L' + xy(pts[1]);
    const get = function (i) { return closed ? pts[((i % k) + k) % k] : pts[clamp(i, 0, k - 1)]; };
    let d = 'M' + xy(pts[0]);
    const segs = closed ? k : k - 1;
    for (let i = 0; i < segs; i++) {
      const p0 = get(i - 1), p1 = get(i), p2 = get(i + 1), p3 = get(i + 2);
      d += 'C' + n(p1[0] + (p2[0] - p0[0]) / 6) + ' ' + n(p1[1] + (p2[1] - p0[1]) / 6) + ' ' +
        n(p2[0] - (p3[0] - p1[0]) / 6) + ' ' + n(p2[1] - (p3[1] - p1[1]) / 6) + ' ' + xy(p2);
    }
    return closed ? d + 'Z' : d;
  }
  function polyline(pts, closed) {
    let d = '';
    for (let i = 0; i < pts.length; i++) d += (i ? 'L' : 'M') + xy(pts[i]);
    return closed ? d + 'Z' : d;
  }
  function ringD(cx, cy, r) {
    return 'M' + n(cx - r) + ' ' + n(cy) + 'A' + n(r) + ' ' + n(r) + ' 0 1 0 ' + n(cx + r) + ' ' + n(cy) +
      'A' + n(r) + ' ' + n(r) + ' 0 1 0 ' + n(cx - r) + ' ' + n(cy) + 'Z';
  }
  /** Annular sector from angle a0 sweeping clockwise by da, between radii r1 < r2 (px). */
  function sectorD(env, a0, da, r1, r2, full) {
    r1 = Math.max(0, r1); r2 = Math.max(r1 + 0.5, r2);
    if (full || da >= TAU - 1e-6) return ringD(env.CX, env.CY, r2) + (r1 > 0.5 ? ringD(env.CX, env.CY, r1) : '');
    const a1 = a0 + da, big = da > Math.PI ? 1 : 0;
    return 'M' + xy(pol(env, r2, a0)) + 'A' + n(r2) + ' ' + n(r2) + ' 0 ' + big + ' 1 ' + xy(pol(env, r2, a1)) +
      'L' + xy(pol(env, r1, a1)) + 'A' + n(r1) + ' ' + n(r1) + ' 0 ' + big + ' 0 ' + xy(pol(env, r1, a0)) + 'Z';
  }
  /** Irregular rounded patch. */
  function blobD(cx, cy, rx, ry, rnd, k, jitter) {
    const pts = [], rot = rnd() * TAU;
    for (let i = 0; i < k; i++) {
      const a = rot + (i / k) * TAU, j = 1 + (rnd() - 0.5) * 2 * jitter;
      pts.push([cx + Math.cos(a) * rx * j, cy + Math.sin(a) * ry * j]);
    }
    return smooth(pts, true);
  }

  /* ── Shapes: what the halo, hit target, cues and callout are built from ── */
  function circ(cx, cy, r) { return { kind: 'circle', cx: cx, cy: cy, r: Math.max(2, r) }; }
  function sector(a0, da, r1, r2, full) {
    r1 = Math.max(0, r1);
    return { kind: 'sector', a0: a0, da: full ? TAU : da, r1: r1, r2: Math.max(r1 + 1, r2), full: !!full };
  }
  function poly(pts) {
    let cx = 0, cy = 0, r = 0;
    pts.forEach(function (p) { cx += p[0]; cy += p[1]; });
    cx /= pts.length; cy /= pts.length;
    pts.forEach(function (p) { r = Math.max(r, Math.hypot(p[0] - cx, p[1] - cy)); });
    return { kind: 'poly', pts: pts, cx: cx, cy: cy, r: r };
  }
  /** The polygon grown outward by pad px on every side (mitred corners, with a limit on sharp ones). */
  function expand(shape, pad) {
    const pts = shape.pts.filter(function (p, i, all) {
      const q = all[(i + all.length - 1) % all.length];
      return Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.05;
    });
    const k = pts.length;
    if (k < 3) return shape.pts.slice();
    let area = 0;
    for (let i = 0; i < k; i++) { const p = pts[i], q = pts[(i + 1) % k]; area += p[0] * q[1] - q[0] * p[1]; }
    const sgn = area >= 0 ? 1 : -1;
    const normal = function (p, q) {
      const dx = q[0] - p[0], dy = q[1] - p[1], d = Math.hypot(dx, dy);
      return [(dy / d) * sgn, (-dx / d) * sgn];
    };
    const out = [];
    for (let i = 0; i < k; i++) {
      const n1 = normal(pts[(i + k - 1) % k], pts[i]), n2 = normal(pts[i], pts[(i + 1) % k]);
      const sc = pad / Math.max(0.4, 1 + n1[0] * n2[0] + n1[1] * n2[1]);
      out.push([pts[i][0] + (n1[0] + n2[0]) * sc, pts[i][1] + (n1[1] + n2[1]) * sc]);
    }
    return out;
  }
  function sectorPad(shape, pad) {
    const dA = pad / Math.max((shape.r1 + shape.r2) / 2, 12);
    return { a0: shape.a0 - dA, da: shape.da + 2 * dA, r1: Math.max(0, shape.r1 - pad), r2: shape.r2 + pad, full: shape.full || shape.da + 2 * dA >= TAU };
  }
  /** One element tracing the shape, grown by pad px. */
  function outlineEl(env, shape, pad, attrs) {
    if (shape.kind === 'circle') return circle(shape.cx, shape.cy, shape.r + pad, attrs);
    if (shape.kind === 'sector') {
      const s = sectorPad(shape, pad);
      return path(sectorD(env, s.a0, s.da, s.r1, s.r2, s.full), 'fill-rule="evenodd" ' + attrs);
    }
    return path(polyline(expand(shape, pad), true), attrs);
  }
  /** Closed loops (px polylines) tracing the shape grown by pad. */
  function loops(env, shape, pad) {
    const ringPts = function (cx, cy, r) {
      const k = Math.max(12, Math.round(r * TAU / 4)), out = [];
      for (let i = 0; i < k; i++) out.push([cx + r * Math.cos(i / k * TAU), cy + r * Math.sin(i / k * TAU)]);
      return out;
    };
    if (shape.kind === 'circle') return [ringPts(shape.cx, shape.cy, shape.r + pad)];
    if (shape.kind === 'poly') return [expand(shape, pad)];
    const s = sectorPad(shape, pad);
    if (s.full) return s.r1 > 8 ? [ringPts(env.CX, env.CY, s.r2), ringPts(env.CX, env.CY, s.r1)] : [ringPts(env.CX, env.CY, s.r2)];
    const k = Math.max(4, Math.round(s.r2 * s.da / 4)), out = [];
    for (let i = 0; i <= k; i++) out.push(pol(env, s.r2, s.a0 + s.da * i / k));
    for (let i = k; i >= 0; i--) out.push(pol(env, s.r1, s.a0 + s.da * i / k));
    return [out];
  }
  /** Evenly spaced points along closed loops. */
  function along(loopList, spacing) {
    const out = [];
    loopList.forEach(function (pts) {
      const k = pts.length;
      let total = 0;
      const seg = [];
      for (let i = 0; i < k; i++) { const q = pts[(i + 1) % k]; const l = Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]); seg.push(l); total += l; }
      if (total < 1) return;
      const count = Math.max(6, Math.round(total / spacing)), step = total / count;
      let i = 0, acc = 0;
      for (let j = 0; j < count; j++) {
        const target = j * step;
        while (i < k - 1 && acc + seg[i] < target) { acc += seg[i]; i++; }
        const t = seg[i] > 0 ? clamp((target - acc) / seg[i], 0, 1) : 0, p = pts[i], q = pts[(i + 1) % k];
        out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
      }
    });
    return out;
  }
  function inPoly(pts, p) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[i], b = pts[j];
      if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
    }
    return inside;
  }
  /** Distance from point p to the segment [x1, y1, x2, y2]. */
  function segDist(p, s) {
    const dx = s[2] - s[0], dy = s[3] - s[1], l2 = dx * dx + dy * dy;
    const t = l2 > 0 ? clamp(((p[0] - s[0]) * dx + (p[1] - s[1]) * dy) / l2, 0, 1) : 0;
    return Math.hypot(p[0] - s[0] - t * dx, p[1] - s[1] - t * dy);
  }
  function inShape(env, shape, p, pad) {
    if (shape.kind === 'circle') return Math.hypot(p[0] - shape.cx, p[1] - shape.cy) <= shape.r + pad;
    if (shape.kind === 'poly') return Math.hypot(p[0] - shape.cx, p[1] - shape.cy) <= shape.r + pad && inPoly(expand(shape, pad), p);
    const dx = p[0] - env.CX, dy = p[1] - env.CY, r = Math.hypot(dx, dy);
    if (r < shape.r1 - pad || r > shape.r2 + pad) return false;
    if (shape.full) return true;
    let a = Math.atan2(dx, -dy) - shape.a0;
    a = ((a % TAU) + TAU) % TAU;
    const dA = pad / Math.max(r, 12);
    return a <= shape.da + dA || a >= TAU - dA;
  }
  /** Rough footprint area in px², for stacking big things under small ones. */
  function shapeSize(shape) {
    if (typeof shape.area === 'number' && isFinite(shape.area)) return shape.area;
    if (shape.kind === 'sector') return 0.5 * shape.da * (shape.r2 * shape.r2 - shape.r1 * shape.r1);
    return Math.PI * shape.r * shape.r * (shape.kind === 'poly' ? 0.5 : 1);
  }
  function anchor(env, shape) {
    if (shape.kind !== 'sector') return [shape.cx, shape.cy];
    if (shape.full) return [env.CX, env.CY];
    return pol(env, (shape.r1 + shape.r2) / 2, shape.a0 + shape.da / 2);
  }

  /* ── Exam values that change the base chart ─────────────────────────────── */
  /** Pupil radius in mm from exam.pupil.size ("6 mm" → 3), clamped to 0.5–4.5; R_PUPIL when no number was charted. */
  function pupilRadius(exam) {
    const A = CH.ANTERIOR;
    const v = exam && exam.pupil ? exam.pupil.size : null;
    let mm = null;
    if (typeof v === 'number') mm = v;
    else if (typeof v === 'string') { const m = v.match(/\d+(?:\.\d+)?/); if (m) mm = parseFloat(m[0]); }
    if (mm == null || !isFinite(mm)) return A.R_PUPIL;
    return clamp(mm / 2, 0.5, 4.5);
  }
  /** A lens grade as dictated: "2+" → 2, "trace" → 0.5, "moderate" → 2; nothing recognisable → 0 (not drawn). */
  function grade(v) {
    if (typeof v === 'number') return isFinite(v) ? clamp(v, 0, 4) : 0;
    if (typeof v !== 'string') return 0;
    const s = v.trim().toLowerCase();
    if (!s || /^(no|none|nil|clear|absent|negative|normal|not)\b/.test(s)) return 0;
    const m = s.match(/\d+(?:\.\d+)?/);
    if (m) return clamp(parseFloat(m[0]), 0, 4);
    if (/^\++$/.test(s)) return clamp(s.length, 1, 4);
    if (/\btr(ace)?\b/.test(s)) return 0.5;
    if (/mild|early|slight|minimal/.test(s)) return 1;
    if (/moderate/.test(s)) return 2;
    if (/severe|dense|marked|advanced|mature|significant/.test(s)) return 3.5;
    if (/present|yes|positive/.test(s)) return 1.5;
    return 0;
  }

  /* ── Base chart ─────────────────────────────────────────────────────────── */
  function lidGeom(env) {
    const a = env.CX - 24, bt = env.CY - 23, bb = env.CY - 25;
    return { a: a, bt: bt, bb: bb, rt: (a * a + bt * bt) / (2 * bt), rb: (a * a + bb * bb) / (2 * bb) };
  }
  function baseChart(env, exam) {
    const ink = env.ink, CX = env.CX, CY = env.CY, P = env.P;
    const rl = env.RL * P, rp = env.pr * P;
    const nasal = env.eye === 'OS' ? -1 : 1;           // +1: the nose is on the right of the chart
    const L = lidGeom(env), x0 = CX - L.a, x1 = CX + L.a;
    const upper = 'M' + n(x0) + ' ' + n(CY) + 'A' + n(L.rt) + ' ' + n(L.rt) + ' 0 0 1 ' + n(x1) + ' ' + n(CY);
    const lower = 'M' + n(x1) + ' ' + n(CY) + 'A' + n(L.rb) + ' ' + n(L.rb) + ' 0 0 1 ' + n(x0) + ' ' + n(CY);
    const lid = upper + 'A' + n(L.rb) + ' ' + n(L.rb) + ' 0 0 1 ' + n(x0) + ' ' + n(CY) + 'Z';
    const paperRect = 'x="1" y="1" width="' + n(env.W - 2) + '" height="' + n(env.H - 2) + '" rx="10"';
    let s = '';

    s += '<defs>' +
      '<clipPath id="' + env.pre + 'paper"><rect ' + paperRect + '/></clipPath>' +
      '<clipPath id="' + env.pre + 'eye"><path d="' + lid + '"/></clipPath>' +
      '<clipPath id="' + env.pre + 'cornea">' + circle(CX, CY, rl, '') + '</clipPath>' +
      Object.keys(env.defs).sort().map(function (k) { return env.defs[k]; }).join('') +
      '</defs>';

    // paper, the lids as a faint tint around the open eye, white sclera inside
    s += '<rect class="ch-paper" ' + paperRect + ' fill="' + ink.paper + '"/>';
    s += '<rect ' + paperRect + ' fill="' + ink.faint + '" fill-opacity="0.3" stroke="' + ink.faint + '" stroke-width="1"/>';
    s += path(lid, 'class="ch-sclera" fill="' + ink.paper + '"');

    // caruncle and plica mark the nasal canthus
    const cxn = CX + nasal * (L.a - 14);
    s += '<ellipse class="ch-caruncle" cx="' + n(cxn) + '" cy="' + n(CY + 1) + '" rx="8" ry="5.5" fill="' + ink.red + '" fill-opacity="0.16"/>';
    s += path('M' + n(cxn - nasal * 13) + ' ' + n(CY - 13) + 'Q' + n(cxn - nasal * 19) + ' ' + n(CY) + ' ' + n(cxn - nasal * 13) + ' ' + n(CY + 13),
      'fill="none" stroke="' + ink.line + '" stroke-opacity="0.3" stroke-width="0.8"');

    // lid margins and a few lashes
    s += path(upper, 'fill="none" stroke="' + ink.line + '" stroke-opacity="0.6" stroke-width="1.6" stroke-linecap="round"');
    s += path(lower, 'fill="none" stroke="' + ink.line + '" stroke-opacity="0.45" stroke-width="1.1" stroke-linecap="round"');
    let lash = '';
    const yc = CY - L.bt + L.rt;
    [-140, -70, 0, 70, 140].forEach(function (dx) {
      const yy = yc - Math.sqrt(L.rt * L.rt - dx * dx), nx = dx / L.rt, ny = (yy - yc) / L.rt;
      lash += 'M' + n(CX + dx) + ' ' + n(yy) + 'L' + n(CX + dx + nx * 6 - nasal * 1.5) + ' ' + n(yy + ny * 6);
    });
    s += path(lash, 'fill="none" stroke="' + ink.line + '" stroke-opacity="0.4" stroke-width="0.9" stroke-linecap="round"');

    // iris with a light radial texture
    s += circle(CX, CY, rl, 'class="ch-iris" fill="' + ink.line + '" fill-opacity="0.17"');
    if (rl - rp > 10) {
      let tex = '';
      const k = 72;
      for (let i = 0; i < k; i++) {
        const a = (i / k) * TAU;
        const r0 = rp + 3 + (i % 2 ? 5 : 0) + (i % 5 === 0 ? 3 : 0);
        const r1 = rl - 4 - (i % 3 === 0 ? 7 : 0);
        if (r1 > r0 + 2) tex += 'M' + xy(pol(env, r0, a)) + 'L' + xy(pol(env, r1, a));
      }
      s += path(tex, 'fill="none" stroke="' + ink.line + '" stroke-opacity="0.22" stroke-width="0.5"');
      s += circle(CX, CY, rp + (rl - rp) * 0.34, 'fill="none" stroke="' + ink.line + '" stroke-opacity="0.25" stroke-width="0.7"');
    }

    // pupil, then the lens state seen through it
    s += circle(CX, CY, rp, 'class="ch-pupil" fill="' + ink.black + '"');
    const sle = exam && exam.sle && typeof exam.sle === 'object' ? exam.sle : {};
    const ns = grade(sle.ns), co = grade(sle.cortical), psc = grade(sle.psc);
    if (ns > 0) {
      // nuclear sclerosis: amber deepening to brown with the grade
      s += circle(CX, CY, rp, 'class="ch-lens-ns" fill="' + ink.orange + '" fill-opacity="' + op(Math.min(0.8, 0.2 + 0.14 * ns)) + '"');
      s += circle(CX, CY, rp * 0.72, 'fill="' + ink.brown + '" fill-opacity="' + op(Math.min(0.6, 0.1 + 0.12 * ns)) + '"');
    }
    if (co > 0) {
      // cortical: pale spokes pointing in from the pupil edge, longer with the grade
      const k = clamp(4 + Math.round(co * 2), 5, 12), inner = rp * clamp(0.72 - 0.13 * co, 0.2, 0.75);
      let sp = '';
      for (let i = 0; i < k; i++) {
        const a = ((i + 0.35) / k) * TAU, hw = 0.12;
        sp += 'M' + xy(pol(env, rp - 0.4, a - hw)) + 'L' + xy(pol(env, inner, a)) + 'L' + xy(pol(env, rp - 0.4, a + hw)) + 'Z';
      }
      s += path(sp, 'class="ch-lens-cortical" fill="' + ink.faint + '" fill-opacity="0.88"');
    }
    if (psc > 0) {
      // posterior subcapsular: a central granular plaque
      const r = rp * clamp(0.24 + 0.1 * psc, 0.24, 0.68);
      s += circle(CX, CY, r, 'class="ch-lens-psc" fill="' + ink.faint + '" fill-opacity="0.82"');
      for (let i = 0; i < 5; i++) {
        const a = i * 2.4, rr = r * (0.25 + 0.12 * i);
        s += circle(CX + Math.cos(a) * rr, CY + Math.sin(a) * rr, 0.9, 'fill="' + ink.paper + '"');
      }
    }

    // limbus and clock ticks (the hour numbers go on top of the findings, see hourNumbers)
    s += circle(CX, CY, rl, 'class="ch-limbus" fill="none" stroke="' + ink.line + '" stroke-width="1.4"');
    let ticks = '';
    for (let h = 1; h <= 12; h++) {
      const a = (h % 12) * (TAU / 12);
      ticks += 'M' + xy(pol(env, rl + 3, a)) + 'L' + xy(pol(env, rl + (h % 3 === 0 ? 8 : 6), a));
    }
    s += path(ticks, 'fill="none" stroke="' + ink.line + '" stroke-opacity="0.7" stroke-width="0.9" stroke-linecap="round"');

    // eye and side labels
    s += text(13, 25, env.eye, 15, 'font-weight="700" fill="' + ink.black + '" data-label="eye"');
    s += text(13, 36, env.eye === 'OS' ? 'Left eye' : 'Right eye', 8, 'fill="' + ink.line + '"');
    const xn = nasal > 0 ? env.W - 12 : 12, xt = nasal > 0 ? 12 : env.W - 12;
    s += text(xn, CY + 4, 'N', 11, 'text-anchor="middle" font-weight="700" fill="' + ink.line + '" data-side="nasal"');
    s += text(xt, CY + 4, 'T', 11, 'text-anchor="middle" font-weight="700" fill="' + ink.line + '" data-side="temporal"');
    return s;
  }

  /** Where the 12 / 3 / 6 / 9 numbers sit, just outside the limbus. */
  function hourPoint(env, h) { return pol(env, env.RL * env.P + 15.5, (h % 12) * (TAU / 12)); }
  /** Glyphs with a filled body: an hour number under one is left out (on top it would read as a label). */
  const SOLID = { blob: 1, solid: 1, ring: 1, bleb: 1, pterygium: 1, patch: 1, scar: 1, ulcer: 1, tube: 1, fallback: 1 };
  /** The hour numbers, drawn after the findings so that fine lines (injection, vessels) never
   *  half-hide one. A number that a filled lesion sits on is omitted; its tick stays. */
  function hourNumbers(env, items) {
    let s = '<g class="ch-hours" pointer-events="none">';
    [12, 3, 6, 9].forEach(function (h) {
      const p = hourPoint(env, h);
      for (let i = 0; i < items.length; i++) if (SOLID[items[i].key] === 1 && inShape(env, items[i].shape, p, 4)) return;
      s += haloText(env, p[0], p[1] + 3.2, String(h), 9, 'text-anchor="middle"', env.ink.line, 'data-hour="' + h + '"');
    });
    return s + '</g>';
  }

  /* ── Glyphs ─────────────────────────────────────────────────────────────
   * One per CH.lesions[...].glyph key of this chart. Each takes a drawing context c:
   *   c.x, c.y  centre in px        c.w, c.h   size in px (c.wmm, c.hmm in mm)
   *   c.a       angle of the clock  c.arc      { a0, da, full, span } for arc lesions
   *   c.r1mm / c.r2mm  radial band  c.fill / c.stroke  ink colours (or null)
   *   c.rnd     seeded PRNG         c.g        the resolved geometry, c.attrs the finding's attrs
   * and returns
   *   body      the lesion's markup
   *   shape     its footprint (circ / sector / poly): halo, hit target, cues and stacking come from it
   *   callouts  optional preferred places for the number, best first
   *   obst      optional fine marks [x1, y1, x2, y2] inside a broad footprint that a number must not cover */
  const G = {};

  function casing(env, d, w) {
    return path(d, 'fill="none" stroke="' + env.ink.paper + '" stroke-opacity="0.75" stroke-width="' + n(w) + '" stroke-linecap="round" stroke-linejoin="round"');
  }

  G.blob = function (c) {
    const ink = c.env.ink, rx = c.w / 2, ry = c.h / 2;
    const d = blobD(c.x, c.y, rx, ry, c.rnd, 9, 0.13);
    const fill = c.fill || c.stroke || ink.line, stroke = c.stroke || c.fill || ink.line;
    return {
      body: path(d, 'fill="' + ink.paper + '" fill-opacity="0.82"') +
        path(d, 'fill="' + fill + '" fill-opacity="0.6" stroke="' + stroke + '" stroke-width="1.3" stroke-linejoin="round"'),
      shape: circ(c.x, c.y, Math.max(rx, ry) * 1.08),
    };
  };

  G.dots = function (c) {
    const ink = c.env.ink, rx = Math.max(c.w / 2 - 1.5, 1.5), ry = Math.max(c.h / 2 - 1.5, 1.5);
    const col = c.fill || c.stroke || ink.line;
    const count = countOf(c.attrs.count, clamp(Math.round(rx * ry * Math.PI / 55), 6, 30), 60);
    const pts = [];
    for (let i = 0; i < count; i++) {
      let p = null;
      if (count === 1) { pts.push([c.x, c.y, 1.4]); break; }    // a single one sits where it was said
      for (let k = 0; k < 10; k++) {
        const rr = Math.sqrt(c.rnd()), aa = c.rnd() * TAU;
        p = [c.x + Math.cos(aa) * rr * rx, c.y + Math.sin(aa) * rr * ry, 0.9 + c.rnd() * 0.7];
        let ok = true;
        for (let j = 0; j < pts.length; j++) if (Math.hypot(pts[j][0] - p[0], pts[j][1] - p[1]) < 3.6) { ok = false; break; }
        if (ok) break;
      }
      pts.push(p);
    }
    let under = '', over = '';
    pts.forEach(function (p) {
      under += circle(p[0], p[1], p[2] + 1.1, 'fill="' + ink.paper + '" fill-opacity="0.75"');
      over += circle(p[0], p[1], p[2], 'fill="' + col + '"');
    });
    return { body: under + over, shape: circ(c.x, c.y, Math.max(c.w, c.h) / 2 + 1) };
  };

  G.dendrite = function (c) {
    const ink = c.env.ink, L = Math.max(c.w, 9), col = c.stroke || c.fill || ink.line;
    const th = 0.5 + (c.rnd() - 0.5) * 1.4;
    const ux = Math.cos(th), uy = Math.sin(th);
    // built around the origin, then scaled so the whole figure spans the said size
    const at = function (t, o) { return [ux * t - uy * o, uy * t + ux * o]; };
    const trunk = [], k = 5, twigs = [];
    for (let i = 0; i <= k; i++) trunk.push(at(-L / 2 + (L * i) / k, i === 0 || i === k ? 0 : (c.rnd() - 0.5) * L * 0.16));
    const bulbs = [trunk[0], trunk[k]];
    for (let i = 1; i < k; i++) {
      const side = i % 2 ? 1 : -1, len = L * (0.2 + c.rnd() * 0.14);
      const ang = th + side * (0.75 + c.rnd() * 0.5) + (i > k / 2 ? 0 : Math.PI);
      const b = trunk[i], tip = [b[0] + Math.cos(ang) * len, b[1] + Math.sin(ang) * len];
      twigs.push([b, tip]);
      bulbs.push(tip);
      if (c.rnd() < 0.55) {
        const mid = [b[0] + (tip[0] - b[0]) * 0.55, b[1] + (tip[1] - b[1]) * 0.55], a2 = ang - side * 0.95;
        const tip2 = [mid[0] + Math.cos(a2) * len * 0.5, mid[1] + Math.sin(a2) * len * 0.5];
        twigs.push([mid, tip2]);
        bulbs.push(tip2);
      }
    }
    let reach = 1;
    bulbs.forEach(function (p) { reach = Math.max(reach, Math.hypot(p[0], p[1])); });
    const sc = (L / 2) / reach;
    const px = function (p) { return [c.x + p[0] * sc, c.y + p[1] * sc]; };
    let d = smooth(trunk.map(px), false), b = '';
    twigs.forEach(function (t) { d += 'M' + xy(px(t[0])) + 'L' + xy(px(t[1])); });
    const rb = clamp(L * 0.07, 1.3, 1.9);
    bulbs.forEach(function (p) { const q = px(p); b += circle(q[0], q[1], rb, 'fill="' + col + '"'); });
    return {
      body: casing(c.env, d, 4) + path(d, 'fill="none" stroke="' + col + '" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"') + b,
      shape: circ(c.x, c.y, L / 2 + rb),
    };
  };

  G.ulcer = function (c) {
    const ink = c.env.ink, rx = c.w / 2, ry = c.h / 2;
    const infil = c.fill || ink.yellow, stain = c.stroke || ink.green;
    const d1 = blobD(c.x, c.y, rx, ry, c.rnd, 9, 0.12);
    const d2 = blobD(c.x + (c.rnd() - 0.5) * rx * 0.25, c.y + (c.rnd() - 0.5) * ry * 0.25, rx * 0.6, ry * 0.6, c.rnd, 8, 0.14);
    return {
      body: path(d1, 'fill="' + ink.paper + '" fill-opacity="0.85"') +
        path(d1, 'fill="' + infil + '" fill-opacity="0.75" stroke="' + infil + '" stroke-width="1.1" stroke-linejoin="round"') +
        path(d2, 'fill="' + stain + '" fill-opacity="0.5" stroke="' + stain + '" stroke-width="1.2" stroke-linejoin="round"'),
      shape: circ(c.x, c.y, Math.max(rx, ry) * 1.08),
    };
  };

  G.scar = function (c) {
    const ink = c.env.ink, rx = c.w / 2, ry = c.h / 2, col = c.stroke || c.fill || ink.black;
    const d = blobD(c.x, c.y, rx, ry, c.rnd, 9, 0.12);
    // hatch: chords of a slightly smaller ellipse, at 45 degrees
    const ex = rx * 0.84, ey = ry * 0.84, dx = Math.SQRT1_2, dy = -Math.SQRT1_2, nx = Math.SQRT1_2, ny = Math.SQRT1_2;
    const reach = Math.max(ex, ey);
    let hd = '';
    for (let o = -reach + 1.6; o < reach; o += 3.2) {
      const A = (dx * dx) / (ex * ex) + (dy * dy) / (ey * ey);
      const B = 2 * o * ((nx * dx) / (ex * ex) + (ny * dy) / (ey * ey));
      const C = o * o * ((nx * nx) / (ex * ex) + (ny * ny) / (ey * ey)) - 1;
      const disc = B * B - 4 * A * C;
      if (disc <= 0) continue;
      const s1 = (-B - Math.sqrt(disc)) / (2 * A), s2 = (-B + Math.sqrt(disc)) / (2 * A);
      hd += 'M' + n(c.x + o * nx + s1 * dx) + ' ' + n(c.y + o * ny + s1 * dy) + 'L' + n(c.x + o * nx + s2 * dx) + ' ' + n(c.y + o * ny + s2 * dy);
    }
    return {
      body: path(d, 'fill="' + ink.paper + '" fill-opacity="0.85"') +
        path(d, 'fill="' + col + '" fill-opacity="0.16"') +
        (hd ? path(hd, 'fill="none" stroke="' + col + '" stroke-opacity="0.8" stroke-width="0.7"') : '') +
        path(d, 'fill="none" stroke="' + col + '" stroke-width="1.3" stroke-linejoin="round"'),
      shape: circ(c.x, c.y, Math.max(rx, ry) * 1.08),
    };
  };

  G.haze = function (c) {
    const ink = c.env.ink, rx = c.w / 2, ry = c.h / 2, col = c.fill || c.stroke || ink.blue;
    const el = function (k, attrs) { return '<ellipse cx="' + n(c.x) + '" cy="' + n(c.y) + '" rx="' + n(rx * k) + '" ry="' + n(ry * k) + '" ' + attrs + '/>'; };
    return {
      body: el(1, 'fill="' + ink.paper + '" fill-opacity="0.38"') +
        el(1, 'fill="' + col + '" fill-opacity="0.12"') + el(0.78, 'fill="' + col + '" fill-opacity="0.1"') + el(0.52, 'fill="' + col + '" fill-opacity="0.1"') +
        el(1, 'fill="none" stroke="' + col + '" stroke-opacity="0.7" stroke-width="0.9" stroke-dasharray="2.5 2.5"'),
      shape: circ(c.x, c.y, Math.max(rx, ry)),
    };
  };

  G.folds = function (c) {
    const ink = c.env.ink, R = Math.max(c.w, c.h) / 2, col = c.stroke || c.fill || ink.blue;
    const k = clamp(Math.round((R * 2) / 11), 3, 6), tilt = (c.rnd() - 0.5) * 0.4;
    const ct = Math.cos(tilt), st = Math.sin(tilt);
    let d = '';
    for (let i = 0; i < k; i++) {
      const ox = -R * 0.62 + (R * 1.24 * (i + 0.5)) / k + (c.rnd() - 0.5) * 2;
      const half = Math.sqrt(Math.max(R * R - ox * ox, 9)) * (0.7 + c.rnd() * 0.18);
      const pts = [];
      for (let j = 0; j <= 4; j++) {
        const lx = ox + (j % 2 ? 1 : -1) * (1 + c.rnd() * 1.3), ly = -half + (2 * half * j) / 4;
        pts.push([c.x + lx * ct - ly * st, c.y + lx * st + ly * ct]);
      }
      d += smooth(pts, false);
    }
    return {
      body: casing(c.env, d, 2.8) + path(d, 'fill="none" stroke="' + col + '" stroke-width="1.2" stroke-linecap="round"'),
      shape: circ(c.x, c.y, R),
    };
  };

  G.vessels_in = function (c) {
    const env = c.env, rl = env.RL * env.P, col = c.stroke || c.fill || env.ink.red, arc = c.arc;
    const tip = clamp(c.r1mm, 0.4, env.RL - 0.5) * env.P;
    const count = arc.full ? 38 : Math.max(3, Math.round(arc.span * 3.3));
    let d = '';
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count + (c.rnd() - 0.5) * (0.5 / count), a = arc.a0 + t * arc.da;
      const bell = arc.full ? 1 : 0.55 + 0.45 * Math.sin(Math.PI * clamp(t, 0, 1));
      const len = (rl - tip) * bell * (0.8 + 0.2 * c.rnd());
      const j = function () { return (c.rnd() - 0.5) * 0.07; };
      const a2 = a + j(), a3 = a + j();
      d += smooth([pol(env, rl, a), pol(env, rl - len * 0.35, a2), pol(env, rl - len * 0.7, a3), pol(env, rl - len, a3 + j())], false);
      const side = c.rnd() < 0.5 ? -1 : 1;
      d += 'M' + xy(pol(env, rl - len * 0.5, (a2 + a3) / 2)) + 'L' + xy(pol(env, rl - len * 0.9, a3 + side * (0.06 + c.rnd() * 0.04)));
    }
    return {
      body: path(d, 'fill="none" stroke="' + col + '" stroke-width="0.85" stroke-linecap="round" stroke-linejoin="round"'),
      shape: sector(arc.a0, arc.da, tip, rl + 1, arc.full),
    };
  };

  G.vessels_out = function (c) {
    const env = c.env, col = c.stroke || c.fill || env.ink.red, arc = c.arc;
    // the band the resolver gives (centred on the said radius, never onto the cornea)
    const r0mm = clamp(c.r1mm, env.RL + 0.1, env.RMAX - 1.2);
    const r0 = r0mm * env.P, r1 = clamp(c.r2mm, r0mm + 1.2, env.RMAX) * env.P;
    const count = arc.full ? 40 : Math.max(3, Math.round(arc.span * 3.4));
    let d = '';
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count + (c.rnd() - 0.5) * (0.5 / count), a = arc.a0 + t * arc.da;
      const outer = r0 + (r1 - r0) * (0.72 + 0.28 * c.rnd());
      const j = function () { return (c.rnd() - 0.5) * 0.08; };
      const aj = a + j(), fork = [r0 + (outer - r0) * 0.42, aj + j() * 0.6];
      d += smooth([pol(env, outer, a + j()), pol(env, r0 + (outer - r0) * 0.7, aj), pol(env, fork[0], fork[1])], false);
      d += 'M' + xy(pol(env, fork[0], fork[1])) + 'L' + xy(pol(env, r0, fork[1] - 0.03 - c.rnd() * 0.03));
      d += 'M' + xy(pol(env, fork[0], fork[1])) + 'L' + xy(pol(env, r0 + (outer - r0) * 0.1, fork[1] + 0.035 + c.rnd() * 0.03));
    }
    return {
      body: '<g clip-path="url(#' + env.pre + 'eye)">' + path(d, 'fill="none" stroke="' + col + '" stroke-opacity="0.9" stroke-width="0.75" stroke-linecap="round"') + '</g>',
      shape: sector(arc.a0, arc.da, r0, r1, arc.full),
    };
  };

  G.vessels_pupil = function (c) {
    const env = c.env, col = c.stroke || c.fill || env.ink.red, arc = c.arc;
    const rp = clamp(c.rmm > 0 ? c.rmm : env.pr, 0.4, env.RL - 1) * env.P;
    const count = arc.full ? 26 : Math.max(3, Math.round(arc.span * 2.2));
    let d = '';
    const run = [];
    for (let i = 0; i < count; i++) {
      const a = arc.a0 + ((i + 0.5) / count) * arc.da + (c.rnd() - 0.5) * 0.06;
      const len = 4 + c.rnd() * 4.5, w = (c.rnd() - 0.5) * 0.16;
      d += smooth([pol(env, rp + 0.8, a), pol(env, rp + len * 0.5, a + w), pol(env, rp + len, a + w * 0.3)], false);
      run.push(pol(env, rp + 1.6 + c.rnd() * 1.2, a + (0.5 / count) * arc.da));
    }
    d += smooth(run, arc.full);
    return {
      body: path(d, 'fill="none" stroke="' + col + '" stroke-width="0.85" stroke-linecap="round"'),
      shape: sector(arc.a0, arc.da, Math.max(0, rp - 2), rp + 10, arc.full),
    };
  };

  G.solid = function (c) {
    const ink = c.env.ink, rx = Math.max(c.w / 2, 2.5), ry = Math.max(c.h / 2, 2.5);
    const fill = c.fill || c.stroke || ink.black, stroke = c.stroke || c.fill || ink.black;
    const el = function (grow, attrs) { return '<ellipse cx="' + n(c.x) + '" cy="' + n(c.y) + '" rx="' + n(rx + grow) + '" ry="' + n(ry + grow) + '" ' + attrs + '/>'; };
    return {
      body: el(1.4, 'fill="' + ink.paper + '" fill-opacity="0.8"') + el(0, 'fill="' + fill + '" stroke="' + stroke + '" stroke-width="0.8"'),
      shape: circ(c.x, c.y, Math.max(rx, ry) + 0.5),
    };
  };

  G.ring = function (c) {
    const ink = c.env.ink, r = Math.max(Math.max(c.w, c.h) / 2, 2.8), col = c.stroke || c.fill || ink.black;
    return {
      body: circle(c.x, c.y, r, 'fill="none" stroke="' + ink.paper + '" stroke-opacity="0.75" stroke-width="3.6"') +
        circle(c.x, c.y, r, 'fill="' + col + '" fill-opacity="' + (r > 6 ? '0.08' : '0') + '" stroke="' + col + '" stroke-width="1.6"'),
      shape: circ(c.x, c.y, r + 1),
    };
  };

  G.line = function (c) {
    const ink = c.env.ink, L = Math.max(c.w, 7), col = c.stroke || c.fill || ink.black;
    const th = -0.45 + (c.rnd() - 0.5) * 0.9, ux = Math.cos(th), uy = Math.sin(th);
    const k = L > 20 ? 5 : 3, pts = [];
    for (let i = 0; i <= k; i++) {
      const t = -L / 2 + (L * i) / k;
      const o = i === 0 || i === k ? 0 : (i % 2 ? 1 : -1) * L * (0.035 + c.rnd() * 0.035);
      pts.push([c.x + ux * t - uy * o, c.y + uy * t + ux * o]);
    }
    const d = polyline(pts, false);
    return {
      body: casing(c.env, d, 4.2) + path(d, 'fill="none" stroke="' + col + '" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"'),
      shape: circ(c.x, c.y, L / 2 + 1),
    };
  };

  G.sutures = function (c) {
    const env = c.env, col = c.stroke || c.fill || env.ink.black, arc = c.arc;
    let r1 = c.r1mm * env.P, r2 = c.r2mm * env.P;
    if (r2 - r1 < 6) { const m = (r1 + r2) / 2; r1 = Math.max(0, m - 5); r2 = r1 + 10; }
    if (r2 - r1 > 26) r1 = r2 - 26;
    const count = countOf(c.attrs.count, arc.full ? 16 : arc.span <= 1.25 ? 1 : Math.max(2, Math.round(arc.span * 1.34)), 32);
    let d = '';
    const single = count === 1, rm = (r1 + r2) / 2, obst = [];
    for (let i = 0; i < count; i++) {
      const a = single ? arc.a0 + arc.da / 2 : arc.full ? (i / count) * TAU : arc.a0 + ((i + 0.5) / count) * arc.da;
      const p = pol(env, r1, a), q = pol(env, r2, a);
      d += 'M' + xy(p) + 'L' + xy(q);
      obst.push([p[0], p[1], q[0], q[1]]);
    }
    const am = arc.a0 + arc.da / 2, mid = pol(env, rm, am), side = 11 / Math.max(rm, 11);
    const alone = single && !arc.full;
    return {
      body: casing(env, d, 3.6) + path(d, 'fill="none" stroke="' + col + '" stroke-width="1.5" stroke-linecap="round"'),
      shape: alone ? circ(mid[0], mid[1], (r2 - r1) / 2 + 1) : sector(arc.a0, arc.da, r1, r2, arc.full),
      callouts: alone ? [pol(env, rm, am - side), pol(env, rm, am + side)] : null,
      obst: obst,
    };
  };

  G.graft = function (c) {
    // an 8 mm graft unless a size was said ("7.5 mm graft"): then the resolver's width is its diameter
    const env = c.env, col = c.stroke || c.fill || env.ink.black;
    const said = !!(c.f.size && typeof c.f.size === 'object' && c.f.size.unit !== 'ch' && fin(c.g.w, 0) > env.MIN);
    const R = (said ? clamp(c.wmm / 2, 2, env.RL - 0.6) : 4) * env.P;
    // endothelial grafts have no sutures
    const endo = /\b(dsaek|dsek|dmek)\b/i.test(String(c.f.text || '') + ' ' + String(c.f.note || ''));
    let body = circle(env.CX, env.CY, R, 'fill="none" stroke="' + env.ink.paper + '" stroke-opacity="0.6" stroke-width="3.4"') +
      circle(env.CX, env.CY, R, 'fill="none" stroke="' + col + '" stroke-width="1.2"' + (endo ? ' stroke-dasharray="4 3"' : ''));
    const obst = [];
    if (!endo) {
      let d = '';
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * TAU, p = pol(env, R - 6, a), q = pol(env, R + 6, a);
        d += 'M' + xy(p) + 'L' + xy(q);
        obst.push([p[0], p[1], q[0], q[1]]);
      }
      body += casing(env, d, 3) + path(d, 'fill="none" stroke="' + col + '" stroke-width="1.1" stroke-linecap="round"');
    }
    return { body: body, shape: sector(0, TAU, R - 7, R + 7, true), obst: obst };
  };

  G.outline_band = function (c) {
    const env = c.env, col = c.stroke || c.fill || env.ink.black, arc = c.arc;
    const r1 = c.r1mm * env.P, r2 = Math.max(r1 + 4, c.r2mm * env.P);
    const d = sectorD(env, arc.a0, arc.da, r1, r2, arc.full);
    return {
      body: path(d, 'fill-rule="evenodd" fill="' + env.ink.paper + '" fill-opacity="0.45"') +
        path(d, 'fill-rule="evenodd" fill="' + col + '" fill-opacity="0.1" stroke="' + col + '" stroke-width="0.9" stroke-linejoin="round"'),
      shape: sector(arc.a0, arc.da, r1, r2, arc.full),
    };
  };

  G.band = function (c) {
    const env = c.env, ink = env.ink, CX = env.CX, CY = env.CY, col = c.fill || c.stroke || ink.black;
    const Rb = (env.RL - 0.55) * env.P, hh = Math.min(1.35 * env.P, Rb * 0.5), xa = Math.sqrt(Rb * Rb - hh * hh);
    const arcTo = function (x, y) { return 'A' + n(Rb) + ' ' + n(Rb) + ' 0 0 1 ' + n(x) + ' ' + n(y); };
    const d = 'M' + n(CX - xa) + ' ' + n(CY - hh) + 'L' + n(CX + xa) + ' ' + n(CY - hh) + arcTo(CX + xa, CY + hh) +
      'L' + n(CX - xa) + ' ' + n(CY + hh) + arcTo(CX - xa, CY - hh) + 'Z';
    let dots = '', holes = '';
    for (let i = 0; i < 34; i++) {
      const x = (c.rnd() * 2 - 1) * (Rb - 3), y = (c.rnd() * 2 - 1) * (hh - 2.5);
      if (x * x + y * y > (Rb - 3) * (Rb - 3)) continue;
      if (i % 5 === 0) holes += circle(CX + x, CY + y, 1.4 + c.rnd() * 0.9, 'fill="' + ink.paper + '" fill-opacity="0.9"');
      else dots += circle(CX + x, CY + y, 0.7 + c.rnd() * 0.4, 'fill="' + col + '" fill-opacity="0.7"');
    }
    const rl = env.RL * env.P, ac = Math.atan2(xa, hh);
    return {
      body: path(d, 'fill="' + ink.faint + '" fill-opacity="0.88"') + path(d, 'fill="' + col + '" fill-opacity="0.2"') + dots + holes +
        path('M' + n(CX - xa) + ' ' + n(CY - hh) + 'L' + n(CX + xa) + ' ' + n(CY - hh) + 'M' + n(CX - xa) + ' ' + n(CY + hh) + 'L' + n(CX + xa) + ' ' + n(CY + hh),
          'fill="none" stroke="' + col + '" stroke-width="0.9"'),
      shape: poly([[CX - xa, CY - hh], [CX + xa, CY - hh], [CX + Rb, CY], [CX + xa, CY + hh], [CX - xa, CY + hh], [CX - Rb, CY]]),
      callouts: [pol(env, rl + 11, ac), pol(env, rl + 11, TAU - ac), pol(env, rl + 11, Math.PI - ac), pol(env, rl + 11, Math.PI + ac)],
    };
  };

  G.pterygium = function (c) {
    const env = c.env, ink = env.ink, P = env.P, a = c.a;
    const fill = c.fill || c.stroke || ink.red, stroke = c.stroke || c.fill || ink.red;
    const u = [Math.sin(a), -Math.cos(a)], t = [Math.cos(a), Math.sin(a)];
    const at = function (rmm, omm) { return [env.CX + (u[0] * rmm + t[0] * omm) * P, env.CY + (u[1] * rmm + t[1] * omm) * P]; };
    const reach = clamp(c.wmm, 0.7, env.RL - 0.6);              // mm of cornea covered
    const ra = env.RL - reach, rb = Math.min(env.RL + 4.4, env.RMAX - 0.6), bw = 2.7;
    const B1 = at(rb, bw), B2 = at(rb, -bw), apex = at(ra, 0);
    const d = 'M' + xy(B1) + 'C' + xy(at(env.RL + 1.5, 1.5)) + ' ' + xy(at(ra + 0.9, 0.8)) + ' ' + xy(apex) +
      'C' + xy(at(ra + 0.9, -0.8)) + ' ' + xy(at(env.RL + 1.5, -1.5)) + ' ' + xy(B2) +
      'Q' + xy(at(rb + 0.9, 0)) + ' ' + xy(B1) + 'Z';
    let v = '';
    for (let k = -2; k <= 2; k++) {
      const s = at(rb - 0.1, k * bw * 0.36), e = at(ra + 0.8 + Math.abs(k) * 0.45, k * 0.2);
      const m = at((rb + ra) / 2 + 0.4, k * bw * 0.2 + (c.rnd() - 0.5) * 0.3);
      v += 'M' + xy(s) + 'Q' + xy(m) + ' ' + xy(e);
    }
    const mid = at((rb + env.RL) / 2, 0);
    return {
      body: '<g clip-path="url(#' + env.pre + 'eye)">' + path(d, 'fill="' + ink.paper + '" fill-opacity="0.7"') +
        path(d, 'fill="' + fill + '" fill-opacity="0.28" stroke="' + stroke + '" stroke-width="1.1" stroke-linejoin="round"') +
        path(v, 'fill="none" stroke="' + stroke + '" stroke-opacity="0.9" stroke-width="0.6" stroke-linecap="round"') + '</g>',
      shape: poly([B1, at(env.RL + 1.2, 1.75), at(env.RL - reach * 0.4, 0.95), apex, at(env.RL - reach * 0.4, -0.95), at(env.RL + 1.2, -1.75), B2, at(rb + 0.45, 0)]),
      callouts: [[mid[0] + t[0] * (bw * 0.75 * P + 11), mid[1] + t[1] * (bw * 0.75 * P + 11)], [mid[0] - t[0] * (bw * 0.75 * P + 11), mid[1] - t[1] * (bw * 0.75 * P + 11)], at(rb + 1.9, 0)],
    };
  };

  G.patch = function (c) {
    const env = c.env, ink = env.ink, col = c.fill || c.stroke || ink.red, arc = c.arc;
    const r1 = clamp(c.r1mm, env.RL + 0.1, env.RMAX - 1) * env.P;
    const r2 = clamp(c.r2mm, r1 / env.P + 1, env.RMAX) * env.P;
    const rm = (r1 + r2) / 2;
    let d;
    if (arc.full) {
      const outer = [], inner = [];
      for (let i = 0; i < 24; i++) outer.push(pol(env, r2 * (0.97 + c.rnd() * 0.03), (i / 24) * TAU));
      for (let i = 0; i < 24; i++) inner.push(pol(env, r1 * (1 + c.rnd() * 0.04), (i / 24) * TAU));
      d = smooth(outer, true) + smooth(inner, true);
    } else {
      const k = Math.max(5, Math.round(arc.span * 3)), pts = [];
      for (let i = 0; i < k; i++) {
        const t = (i + 0.5) / k, e = Math.sqrt(Math.sin(Math.PI * t));
        pts.push(pol(env, rm + (r2 - rm) * e * (0.9 + c.rnd() * 0.1), arc.a0 + t * arc.da));
      }
      for (let i = k - 1; i >= 0; i--) {
        const t = (i + 0.5) / k, e = Math.sqrt(Math.sin(Math.PI * t));
        pts.push(pol(env, rm - (rm - r1) * e * (0.9 + c.rnd() * 0.1), arc.a0 + t * arc.da));
      }
      d = smooth(pts, true);
    }
    return {
      body: '<g clip-path="url(#' + env.pre + 'eye)">' + path(d, 'fill-rule="evenodd" fill="' + col + '" fill-opacity="0.78" stroke="' + col + '" stroke-width="0.8" stroke-linejoin="round"') + '</g>',
      shape: sector(arc.a0, arc.da, r1, r2, arc.full),
    };
  };

  G.bleb = function (c) {
    const env = c.env, ink = env.ink, col = c.stroke || c.fill || ink.blue, a = c.a;
    const hw = clamp(c.w, 14, 90) / 2, hr = clamp(hw * 0.72, 6, 28);
    const u = [Math.sin(a), -Math.cos(a)], t = [Math.cos(a), Math.sin(a)];
    const at = function (tt, uu) { return [c.x + t[0] * tt + u[0] * uu, c.y + t[1] * tt + u[1] * uu]; };
    const rho = Math.max(Math.hypot(c.x - env.CX, c.y - env.CY) - hr, hw);
    const sag = (hw * hw) / (2 * rho);
    const dome = function (k) {
      return 'M' + xy(at(-hw * k, -hr)) + 'C' + xy(at(-hw * k * 1.05, -hr + 2.5 * hr * k)) + ' ' + xy(at(hw * k * 1.05, -hr + 2.5 * hr * k)) + ' ' + xy(at(hw * k, -hr));
    };
    const d = dome(1) + 'Q' + xy(at(0, -hr + 2 * sag)) + ' ' + xy(at(-hw, -hr)) + 'Z';
    return {
      body: path(d, 'fill="' + ink.paper + '" fill-opacity="0.7"') +
        path(d, 'fill="' + col + '" fill-opacity="0.12" stroke="' + col + '" stroke-width="1.3" stroke-linejoin="round"') +
        path(dome(0.58), 'fill="none" stroke="' + col + '" stroke-opacity="0.65" stroke-width="0.8" stroke-linecap="round"'),
      shape: circ(c.x, c.y, Math.max(hw, hr) + 1),
    };
  };

  G.tube = function (c) {
    const env = c.env, ink = env.ink, P = env.P, col = c.stroke || c.fill || ink.black, a = c.a;
    const u = [Math.sin(a), -Math.cos(a)], t = [Math.cos(a), Math.sin(a)];
    const at = function (rpx, o) { return [env.CX + u[0] * rpx + t[0] * o, env.CY + u[1] * rpx + t[1] * o]; };
    const rLim = env.RL * P, rOut = Math.min(env.RL + 3.4, env.RMAX) * P;
    const rTip = clamp(env.RL - clamp(c.wmm, 0.8, 4.5), 0.8, env.RL - 0.8) * P;
    const hw = 3, bevel = 5;
    const inner = [at(rLim, hw), at(rTip + bevel, hw), at(rTip, -hw), at(rLim, -hw)];
    const outer = [at(rLim, hw), at(rOut, hw), at(rOut, -hw), at(rLim, -hw)];
    const mid = (rTip + rOut) / 2;
    return {
      body: path(polyline(outer, true), 'fill="' + ink.paper + '" fill-opacity="0.65"') +
        path('M' + xy(outer[0]) + 'L' + xy(outer[1]) + 'L' + xy(outer[2]) + 'L' + xy(outer[3]), 'fill="none" stroke="' + col + '" stroke-opacity="0.8" stroke-width="1" stroke-dasharray="3 2"') +
        path(polyline(inner, true), 'fill="' + ink.paper + '" fill-opacity="0.92"') +
        path(polyline(inner, false), 'fill="none" stroke="' + col + '" stroke-width="1.25" stroke-linejoin="round" stroke-linecap="round"'),
      shape: poly([at(rTip - 1, hw + 1), at(rOut + 1, hw + 1), at(rOut + 1, -hw - 1), at(rTip - 1, -hw - 1)]),
      callouts: [at(mid, hw + 12), at(mid, -hw - 12), at(rOut + 12, 0), at(rLim + 8, hw + 12), at(rLim + 8, -hw - 12)],
    };
  };

  G.level = function (c) {
    const env = c.env, ink = env.ink, CX = env.CX, CY = env.CY, P = env.P;
    const col = c.fill || c.stroke || ink.red;
    const Rc = (env.RL - 0.12) * P, rl = env.RL * P;
    const hmm = clamp(fin(c.g.height, 1), 0.2, env.RL * 2);
    const yt = clamp((env.RL - hmm) * P, -Rc, Rc - 2);       // flat top, px below the corneal centre
    let d, pts = [], top = '', callouts;
    if (yt <= -Rc + 0.5) {
      d = ringD(CX, CY, Rc);
      for (let i = 0; i < 24; i++) pts.push(pol(env, Rc, (i / 24) * TAU));
      callouts = [pol(env, rl + 11, 4.1), pol(env, rl + 11, 2.2)];
    } else {
      const xa = Math.sqrt(Rc * Rc - yt * yt);
      d = 'M' + n(CX - xa) + ' ' + n(CY + yt) + 'L' + n(CX + xa) + ' ' + n(CY + yt) +
        'A' + n(Rc) + ' ' + n(Rc) + ' 0 ' + (yt < 0 ? 1 : 0) + ' 1 ' + n(CX - xa) + ' ' + n(CY + yt) + 'Z';
      top = path('M' + n(CX - xa) + ' ' + n(CY + yt) + 'L' + n(CX + xa) + ' ' + n(CY + yt), 'fill="none" stroke="' + ink.line + '" stroke-opacity="0.6" stroke-width="1"');
      const aR = Math.atan2(xa, -yt), aL = TAU - aR;
      pts.push([CX - xa, CY + yt], [CX + xa, CY + yt]);
      for (let i = 1; i < 14; i++) pts.push(pol(env, Rc, aR + ((aL - aR) * i) / 14));
      callouts = [pol(env, rl + 11, aR - 0.1), pol(env, rl + 11, aL + 0.1), pol(env, rl + 11, Math.PI + 0.42), pol(env, rl + 11, Math.PI - 0.42)];
    }
    const fill = path(d, 'fill="' + col + '" fill-opacity="0.86" stroke="' + col + '" stroke-width="0.8"');
    const wrap = function (mix) { return '<g clip-path="url(#' + env.pre + 'cornea)">' + fill + (mix || '') + top + '</g>'; };
    // the exact area of the circular segment, so a higher level always stacks behind a lower one
    const shape = poly(pts), dy = clamp(yt, -Rc, Rc);
    shape.area = Rc * Rc * Math.acos(dy / Rc) - dy * Math.sqrt(Math.max(0, Rc * Rc - dy * dy));
    return {
      body: wrap(''),
      shape: shape,
      callouts: callouts,
      // what mixLevels needs to stripe this level when another one of about its height lies behind it
      level: { d: d, h: hmm, wrap: wrap },
    };
  };

  G.synechiae = function (c) {
    const env = c.env, ink = env.ink, col = c.stroke || c.fill || ink.brown, arc = c.arc;
    const rp = clamp(c.rmm > 0 ? c.rmm : env.pr, 0.4, env.RL - 0.6) * env.P;
    const count = arc.full ? 14 : Math.max(2, Math.round(arc.span * 2));
    const bw = 2.7 / Math.max(rp, 4);
    let d = '';
    for (let i = 0; i < count; i++) {
      const a = arc.a0 + ((i + 0.5) / count) * arc.da + (c.rnd() - 0.5) * (0.25 / count) * arc.da;
      const depth = Math.min(4 + c.rnd() * 2.5, rp * 0.5);
      d += 'M' + xy(pol(env, rp + 1.4, a - bw)) + 'L' + xy(pol(env, rp - depth, a + (c.rnd() - 0.5) * bw * 0.6)) + 'L' + xy(pol(env, rp + 1.4, a + bw)) + 'Z';
    }
    return {
      body: path(d, 'fill="' + col + '" stroke="' + ink.paper + '" stroke-opacity="0.85" stroke-width="0.6" stroke-linejoin="round"'),
      shape: sector(arc.a0, arc.da, Math.max(0, rp - 8), rp + 3, arc.full),
    };
  };

  G.ticks = function (c) {
    const env = c.env, col = c.stroke || c.fill || env.ink.red, arc = c.arc;
    const lo = env.pr + 0.7, hi = env.RL - 0.8;
    const rm = (lo < hi ? clamp(c.rmm > 0 ? c.rmm : 3.3, lo, hi) : (env.pr + env.RL) / 2) * env.P;
    const half = Math.min(5, Math.max(2, ((env.RL - env.pr) * env.P) / 4));
    const count = arc.full ? 28 : Math.max(2, Math.round(arc.span * 2.4));
    let d = '';
    const obst = [];
    for (let i = 0; i < count; i++) {
      const a = arc.a0 + ((i + 0.5) / count) * arc.da + (c.rnd() - 0.5) * (0.4 / count) * arc.da;
      const r = rm + (c.rnd() - 0.5) * half;
      const p = pol(env, r - half, a), q = pol(env, r + half, a);
      d += 'M' + xy(p) + 'L' + xy(q);
      obst.push([p[0], p[1], q[0], q[1]]);
    }
    return {
      body: path(d, 'fill="none" stroke="' + col + '" stroke-width="1.5" stroke-linecap="round"'),
      shape: sector(arc.a0, arc.da, rm - half * 1.6, rm + half * 1.6, arc.full),
      obst: obst,
    };
  };

  G.iol = function (c) {
    const env = c.env, ink = env.ink, CX = env.CX, CY = env.CY, col = c.stroke || c.fill || ink.black;
    const rp = env.pr * env.P, ro = Math.max(Math.min(3 * env.P, rp - 2.5), 2.5);
    let body = circle(CX, CY, ro, 'fill="none" stroke="' + ink.paper + '" stroke-opacity="0.92" stroke-width="1.2"');
    if (ro > 6) body += path('M' + xy(pol(env, ro - 2.6, 5.35)) + 'A' + n(ro - 2.6) + ' ' + n(ro - 2.6) + ' 0 0 1 ' + xy(pol(env, ro - 2.6, 6.2)),
      'fill="none" stroke="' + ink.paper + '" stroke-opacity="0.55" stroke-width="1" stroke-linecap="round"');
    // two C-loop haptic hints leaving the optic edge at 1:30 and 7:30: light where they cross the
    // pupil, a thin solid line with a paper casing where they lie over the iris (solid, so they are
    // never mistaken for the dashed "location assumed" cue)
    let inside = '', outside = '';
    const reach = Math.min(2.2 * env.P, (env.RL - 0.9) * env.P - ro);
    [Math.PI / 4, Math.PI * 1.25].forEach(function (h0) {
      const inPts = [], outPts = [];
      for (let i = 0; i <= 18; i++) {
        const s = i / 18, r = ro + reach * Math.pow(Math.sin((s * Math.PI) / 2), 0.8), p = pol(env, r, h0 + 0.25 + s * 1.05);
        if (r <= rp) inPts.push(p);
        else { if (!outPts.length && inPts.length) outPts.push(inPts[inPts.length - 1]); outPts.push(p); }
      }
      if (inPts.length > 1) inside += smooth(inPts, false);
      if (outPts.length > 1) outside += smooth(outPts, false);
    });
    if (inside) body += path(inside, 'fill="none" stroke="' + ink.paper + '" stroke-opacity="0.9" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"');
    if (outside) body += casing(env, outside, 3) + path(outside, 'fill="none" stroke="' + col + '" stroke-opacity="0.75" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"');
    // the number goes where the haptics are not: straight above or below the pupil
    const rc = rp + CALL_R + 4.5;
    return { body: body, shape: circ(CX, CY, rp), callouts: [pol(env, rc, Math.PI), pol(env, rc, 0), pol(env, rc, Math.PI * 0.92), pol(env, rc, Math.PI * 1.92)] };
  };

  // A lens implant that has shifted: the optic sits off centre, toward the clock hour given (down when none is).
  G.iol_off = function (c) {
    const env = c.env, ink = env.ink, CX = env.CX, CY = env.CY, col = c.stroke || c.fill || ink.black;
    const rp = env.pr * env.P, ro = Math.max(rp * 1.05, 6), d = Math.max(rp * 0.7, 5);
    const has = c.f && c.f.loc && typeof c.f.loc.clock === 'number' && isFinite(c.f.loc.clock);
    const a = has ? c.a : Math.PI, o = pol(env, d, a);
    let body = circle(o[0], o[1], ro, 'fill="' + ink.paper + '" fill-opacity="0.18" stroke="' + ink.paper + '" stroke-opacity="0.9" stroke-width="3"') +
      circle(o[0], o[1], ro, 'fill="none" stroke="' + col + '" stroke-opacity="0.85" stroke-width="1.2"');
    // the optic edge that now crosses the pupil, and where the centre should have been
    body += path('M' + n(CX - 2.4) + ' ' + n(CY) + 'H' + n(CX + 2.4) + 'M' + n(CX) + ' ' + n(CY - 2.4) + 'V' + n(CY + 2.4), 'fill="none" stroke="' + ink.paper + '" stroke-opacity="0.85" stroke-width="1"');
    [a + Math.PI / 2, a - Math.PI / 2].forEach(function (h) {
      const p0 = [o[0] + ro * Math.sin(h), o[1] - ro * Math.cos(h)], p1 = [o[0] + (ro + 2.2 * env.P) * Math.sin(h + 0.5), o[1] - (ro + 2.2 * env.P) * Math.cos(h + 0.5)];
      const d1 = 'M' + xy(p0) + 'Q' + n(o[0] + (ro + 1.6 * env.P) * Math.sin(h)) + ' ' + n(o[1] - (ro + 1.6 * env.P) * Math.cos(h)) + ' ' + xy(p1);
      body += casing(env, d1, 3) + path(d1, 'fill="none" stroke="' + col + '" stroke-opacity="0.75" stroke-width="1.1" stroke-linecap="round"');
    });
    const rc = rp + CALL_R + 4.5;
    return { body: body, shape: circ(o[0], o[1], ro), callouts: [pol(env, rc, a + Math.PI), pol(env, rc, a + Math.PI * 0.75), pol(env, rc, a - Math.PI * 0.75)] };
  };

  // A laser opening in the capsule behind the implant: a clear ragged window in the middle of the pupil.
  G.capsulotomy = function (c) {
    const env = c.env, ink = env.ink, CX = env.CX, CY = env.CY, col = c.stroke || c.fill || ink.black;
    const rp = env.pr * env.P, r = Math.max(rp * 0.55, 3), pts = [];
    for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU, rr = r * (0.82 + c.rnd() * 0.36); pts.push([CX + Math.cos(a) * rr, CY + Math.sin(a) * rr]); }
    const d = polyline(pts, true);
    return {
      body: path(d, 'fill="' + ink.paper + '" fill-opacity="0.28" stroke="' + ink.paper + '" stroke-opacity="0.95" stroke-width="2.4" stroke-linejoin="round"') +
        path(d, 'fill="none" stroke="' + col + '" stroke-opacity="0.55" stroke-width="0.8" stroke-linejoin="round" stroke-dasharray="2.4 1.6"'),
      shape: circ(CX, CY, rp),
    };
  };

  G.pco = function (c) {
    const env = c.env, ink = env.ink, CX = env.CX, CY = env.CY, col = c.fill || c.stroke || ink.green;
    const rp = env.pr * env.P, r = Math.max(rp - 0.6, 2);
    let dots = '';
    const count = clamp(Math.round((r * r * Math.PI) / 24), 6, 60);
    for (let i = 0; i < count; i++) {
      const rr = Math.sqrt(c.rnd()) * Math.max(r - 2, 1), aa = c.rnd() * TAU;
      dots += circle(CX + Math.cos(aa) * rr, CY + Math.sin(aa) * rr, 0.7 + c.rnd() * 0.7, 'fill="' + ink.paper + '" fill-opacity="0.8"');
    }
    return {
      body: circle(CX, CY, r, 'fill="' + ink.faint + '" fill-opacity="0.5"') +
        circle(CX, CY, r, 'fill="' + col + '" fill-opacity="0.32" stroke="' + col + '" stroke-width="1"') + dots,
      shape: circ(CX, CY, rp),
    };
  };

  G.cataract = function (c) {
    const env = c.env, ink = env.ink, CX = env.CX, CY = env.CY, col = c.fill || c.stroke || ink.green;
    const rp = env.pr * env.P, r = Math.max(rp - 0.5, 2);
    let clefts = '';
    for (let i = 0; i < 7; i++) {
      const a = ((i + c.rnd() * 0.6) / 7) * TAU;
      clefts += 'M' + xy(pol(env, r * 0.3, a)) + 'L' + xy(pol(env, r * 0.92, a + (c.rnd() - 0.5) * 0.15));
    }
    return {
      body: circle(CX, CY, r, 'fill="' + ink.faint + '" fill-opacity="0.97"') +
        circle(CX, CY, r * 0.6, 'fill="' + ink.paper + '" fill-opacity="0.6"') +
        path(clefts, 'fill="none" stroke="' + ink.line + '" stroke-opacity="0.3" stroke-width="0.7" stroke-linecap="round"') +
        circle(CX, CY, r, 'fill="none" stroke="' + col + '" stroke-width="1.3"'),
      shape: circ(CX, CY, rp),
    };
  };

  /** Unknown glyph key: a labelled outline. */
  G.fallback = function (c) {
    const env = c.env, ink = env.ink, r = Math.max(Math.max(c.w, c.h) / 2, 7), col = c.stroke || c.fill || ink.line;
    const label = (str(c.def.abbr) || str(c.def.label) || str(c.f.type) || '?').slice(0, 28);
    // the label goes on the side away from the corneal centre (off the pupil), if the paper allows
    const roomBelow = c.y + r + 9 < env.H - 6, roomAbove = c.y - r - 4 > 12;
    const below = roomBelow && (c.y >= env.CY || !roomAbove);
    // the number goes beside the outline or on the far side from the label, never on the label
    const off = r + CALL_R + 3, away = below ? -1 : 1;
    return {
      body: circle(c.x, c.y, r, 'class="ch-fallback" fill="' + ink.paper + '" fill-opacity="0.6" stroke="' + col + '" stroke-width="1.1" stroke-dasharray="3 2"') +
        haloText(env, clamp(c.x, 8 + label.length * 2.2, env.W - 8 - label.length * 2.2), below ? c.y + r + 9 : c.y - r - 4, label, 8, 'text-anchor="middle"', ink.black),
      shape: circ(c.x, c.y, r),
      callouts: [[c.x + off, c.y], [c.x - off, c.y], [c.x, c.y + away * off], [c.x + off * 0.7, c.y + away * off * 0.7], [c.x - off * 0.7, c.y + away * off * 0.7]],
    };
  };

  anterior.GLYPHS = Object.keys(G).filter(function (k) { return k !== 'fallback'; });

  /* Stacking: lens first, then iris, chamber and conjunctiva, then broad corneal
   * signs, then discrete lesions on top. */
  const LAYER = {
    iol: 0, pco: 0, cataract: 0,
    ticks: 1, vessels_pupil: 1, synechiae: 1,
    level: 2, vessels_out: 2, patch: 2,
    haze: 3, band: 3, outline_band: 3, graft: 3, vessels_in: 3, folds: 3, pterygium: 3, bleb: 3, sutures: 3,
  };

  /* ── One finding ────────────────────────────────────────────────────────── */
  function arcOf(g, clock) {
    let span = fin(g.span, NaN), from = fin(g.from, NaN);
    const full = !!g.full || span >= 12;
    if (!isFinite(span) || span <= 0) span = 1;
    span = Math.min(12, span);
    if (!isFinite(from)) from = clock - span / 2;
    return { a0: CH.geo.clockAngle(from), da: full ? TAU : (span * TAU) / 12, full: full, span: full ? 12 : span };
  }
  function lesionDef(type) {
    const L = CH.lesions;
    return typeof type === 'string' && L && Object.prototype.hasOwnProperty.call(L, type) && L[type] && typeof L[type] === 'object' ? L[type] : {};
  }
  function inkOf(def, k) {
    const name = def.ink && def.ink[k];
    return typeof name === 'string' && Object.prototype.hasOwnProperty.call(CH.ink, name) && typeof CH.ink[name] === 'string' ? CH.ink[name] : null;
  }
  function buildItem(env, f, order) {
    const def = lesionDef(f.type);
    let g = null;
    try { g = CH.geo.resolveAnterior(f, env.pr); } catch (e) { g = null; }
    if (!g || g.placed === false) return null;
    // Levels and whole-eye signs have a conventional place; everything else needs a real position.
    const conventional = def.geom === 'level' || def.geom === 'global';
    if (!conventional && !(isFinite(fin(g.x, NaN)) && isFinite(fin(g.y, NaN)))) return null;

    const id = str(f.id);
    const clock = fin(g.clock, 12);
    const seed = hash(id !== '' ? id : str(f.type) + ':' + n(clock));
    const px = CH.geo.anteriorPx(fin(g.x, 0), fin(g.y, 0));
    const wmm = clamp(fin(g.w, env.MIN), env.MIN, 13), hmm = clamp(fin(g.h, wmm), env.MIN, 13);
    const w = wmm * env.P, h = hmm * env.P;
    const m = Math.min(Math.max(w, h) / 2, 44) + 5;
    const rmm = clamp(fin(g.r, 0), 0, env.RMAX);
    const r1mm = clamp(fin(g.rInner, rmm - 0.6), 0, env.RMAX);
    const c = {
      env: env, f: f, def: def, g: g,
      attrs: f.attrs && typeof f.attrs === 'object' ? f.attrs : {},
      x: clamp(fin(px.x, env.CX), 1 + m, env.W - 1 - m), y: clamp(fin(px.y, env.CY), 1 + m, env.H - 1 - m),
      w: w, h: h, wmm: wmm, hmm: hmm,
      a: CH.geo.clockAngle(clock), rmm: rmm,
      r1mm: r1mm, r2mm: clamp(fin(g.rOuter, rmm + 0.6), r1mm + 0.3, env.RMAX + 0.5),
      arc: arcOf(g, clock),
      fill: inkOf(def, 'fill'), stroke: inkOf(def, 'stroke'),
      rnd: rng(seed),
    };
    const key = typeof def.glyph === 'string' && Object.prototype.hasOwnProperty.call(G, def.glyph) && def.glyph !== 'fallback' ? def.glyph : 'fallback';
    let res = null;
    try { res = G[key](c); } catch (e) { res = null; }
    if (!res || !res.shape || typeof res.body !== 'string' || BAD.test(res.body)) {
      c.rnd = rng(seed);
      try { res = G.fallback(c); } catch (e) { return null; }
      if (!res || BAD.test(res.body)) return null;
    }
    const an = anchor(env, res.shape);
    return {
      f: f, id: id, g: g, attrs: c.attrs, order: order, key: key, layer: LAYER[key] != null ? LAYER[key] : 4,
      name: str(def.label) || str(f.type),
      ink: c.stroke || c.fill || env.ink.line,
      body: res.body, shape: res.shape, callouts: res.callouts || null, obst: res.obst || null,
      level: key === 'level' && res.level ? res.level : null,
      ax: an[0], ay: an[1], cp: an, lead: null,
    };
  }

  /* ── Fluid levels that share the chamber ────────────────────────────────
   * Each level is drawn at its own said height from 6 o'clock, the higher one behind. When a
   * hyphaema and a hypopyon are about the same height (both 1 mm), the one in front would hide
   * the other completely, so it is striped with the colour of the one behind it: a mixed level,
   * with both heights still true. The stripe pattern goes in the chart's <defs> (env.defs). */
  const MIX_MM = 0.6;
  function mixLevels(env, items) {
    const levels = items.filter(function (it) { return it.level; });
    levels.forEach(function (front) {
      const fi = items.indexOf(front);
      let back = null;
      levels.forEach(function (o) {
        if (o === front || items.indexOf(o) > fi || o.ink === front.ink) return;
        if (o.level.h - front.level.h < MIX_MM && (!back || o.level.h < back.level.h)) back = o;
      });
      if (!back) return;
      // the stripes are a pattern whose id names only what it draws (ink, faded or not): the app layers
      // last visit's chart of the same eye on the same page, and an id shared with that chart must
      // mean the same thing in both, so nothing here may depend on this chart's findings
      const faded = !!(back.attrs && back.attrs.status === 'resolved');
      const id = env.pre + 'mix-' + back.ink.replace(/[^0-9a-zA-Z]/g, '') + (faded ? '-faded' : '');
      env.defs[id] = '<pattern id="' + id + '" patternUnits="userSpaceOnUse" width="5" height="5" patternTransform="rotate(45)">' +
        '<rect x="0" y="0" width="2.4" height="5" fill="' + back.ink + '" fill-opacity="' + (faded ? '0.3' : '0.95') + '"/></pattern>';
      front.body = front.level.wrap('<g class="ch-mix">' + path(front.level.d, 'fill="url(#' + id + ')"') + '</g>');
    });
  }

  /* ── Number callouts: next to the lesion, clear of other lesions and labels ── */
  function candidates(env, it) {
    const sh = it.shape, off = CALL_R + 4, out = [];
    if (it.callouts) it.callouts.forEach(function (p) { out.push(p); });
    if (sh.kind === 'sector') {
      const rOut = sh.r2 + off, rIn = sh.r1 - off;
      if (sh.full) {
        [1.5, 10.5, 4.5, 7.5, 0.75, 2.25, 5.25, 8.25].forEach(function (h) { out.push(pol(env, rOut, (h * TAU) / 12)); });
        if (rIn > 16) [1.5, 10.5, 4.5, 7.5].forEach(function (h) { out.push(pol(env, rIn, (h * TAU) / 12)); });
      } else {
        const am = sh.a0 + sh.da / 2, rm = (sh.r1 + sh.r2) / 2, dA = off / Math.max(rm, 10);
        out.push(pol(env, rOut, am), pol(env, rm, sh.a0 - dA), pol(env, rm, sh.a0 + sh.da + dA));
        if (rIn > 16) out.push(pol(env, rIn, am));
        out.push(pol(env, rOut, sh.a0 + sh.da * 0.2), pol(env, rOut, sh.a0 + sh.da * 0.8));
      }
    } else {
      // outward from the corneal centre first, then round the lesion; a second, wider ring for crowded spots
      const dx = sh.cx - env.CX, dy = sh.cy - env.CY;
      const base = Math.hypot(dx, dy) > 6 ? Math.atan2(dy, dx) : -Math.PI / 4;
      const ring = function (d, k) {
        const a = base + (k * Math.PI) / 8;
        out.push([sh.cx + Math.cos(a) * (sh.r + d), sh.cy + Math.sin(a) * (sh.r + d)]);
      };
      const steps = [0, 2, -2, 4, -4, 6, -6, 8, 1, -1, 3, -3, 5, -5, 7, -7];
      [off, off + 9].forEach(function (d) { steps.forEach(function (k) { ring(d, k); }); });
      // half steps last: radial marks spaced like these sixteen (graft sutures) can block every one of them
      [off, off + 9].forEach(function (d) { steps.forEach(function (k) { ring(d, k + 0.5); }); });
    }
    return out;
  }
  /** Glyphs made of fine lines or scattered dots: a paper-backed number sitting on them still reads. */
  const FINE = { vessels_in: 1, vessels_out: 1, vessels_pupil: 1, ticks: 1, sutures: 1, graft: 1, folds: 1, outline_band: 1, dots: 1, haze: 1, pco: 1 };
  /** How far a candidate number position is from its own lesion, px. A 360-degree sign is
   *  measured from its band (its anchor is the corneal centre, which says nothing about where
   *  the sign is), so the number of diffuse injection sits on the conjunctiva, not the cornea. */
  function reach(env, it, p) {
    const sh = it.shape;
    if (sh.kind === 'sector' && sh.full) {
      const r = Math.hypot(p[0] - env.CX, p[1] - env.CY);
      return r < sh.r1 ? sh.r1 - r : r > sh.r2 ? r - sh.r2 : 0;
    }
    return Math.hypot(p[0] - it.ax, p[1] - it.ay);
  }
  /** Where the number goes: next to its lesion, clear of other lesions, other numbers and the hour
   *  numbers. Numbers are painted above every finding, so what matters is what a number would hide. */
  function placeCallouts(env, items) {
    const rp = env.pr * env.P, lo = CALL_R + 3.5, placed = [];
    const fixed = [12, 3, 6, 9].map(function (h) { return hourPoint(env, h); });
    fixed.push([22, 20], [22, 33], [12, env.CY], [env.W - 12, env.CY]);
    // small discrete lesions choose first: they have the fewest good places
    const queue = items.slice().sort(function (p, q) { return q.layer - p.layer || p.order - q.order; });
    queue.forEach(function (it) {
      let best = null, bestScore = Infinity;
      const explicit = it.callouts ? it.callouts.length : 0;
      candidates(env, it).forEach(function (p, k) {
        if (!(p[0] >= lo && p[0] <= env.W - lo && p[1] >= lo && p[1] <= env.H - lo)) return;
        // candidates come nearest first, and the places a glyph names for itself come before the
        // generic ring round its footprint; a small distance term keeps the number close to its lesion
        let sc = (k < explicit ? k * 0.15 : (explicit ? 1.5 : 0) + (k - explicit) * 0.15) + 0.03 * reach(env, it, p);
        placed.forEach(function (q) { const d = Math.hypot(p[0] - q[0], p[1] - q[1]); if (d < CALL_R * 2 + 2) sc += 60 - d; });
        items.forEach(function (o) {
          if (o === it) return;
          if (!inShape(env, o.shape, p, CALL_R)) {
            // clear of it, but touching its edge: the number would read as that lesion's label
            if (FINE[o.key] !== 1 && inShape(env, o.shape, p, CALL_R + TOUCH)) sc += 3;
            return;
          }
          const fine = FINE[o.key] === 1;
          // covering a small lesion is worst, then a filled shape (level, wedge, tube), then a broad arc;
          // fine lines and dots round a paper-backed number still read, a diffuse 360 sign barely counts
          if (o.shape.kind === 'circle') sc += fine ? 4 : o.shape.r < 30 ? 12 : 5;
          else if (o.shape.kind === 'poly') sc += 8;
          else sc += fine ? (o.shape.full ? 1 : 2.5) : o.shape.full ? 3 : 4;
          // fine marks inside a broad footprint (suture ticks, slits): do not sit on one
          if (o.obst) for (let i = 0; i < o.obst.length; i++) {
            if (segDist(p, o.obst[i]) < CALL_R + 1.5) { sc += 9; break; }
          }
          // a filled body under the number would lose a piece of itself, and read as this number's lesion
          if (!fine) sc += 18;
        });
        fixed.forEach(function (q) { if (Math.hypot(p[0] - q[0], p[1] - q[1]) < CALL_R + 8) sc += 25; });
        if (Math.hypot(p[0] - env.CX, p[1] - env.CY) < rp + CALL_R) sc += 1.5;
        if (sc < bestScore) { bestScore = sc; best = p; }
      });
      if (!best) best = [clamp(it.ax, lo, env.W - lo), clamp(it.ay, lo, env.H - lo)];
      it.cp = [fin(best[0], env.CX), fin(best[1], env.CY)];
      // a short leader when the number had to move away from a small lesion
      const sh = it.shape;
      if (sh.kind === 'circle') {
        const d = Math.hypot(it.cp[0] - sh.cx, it.cp[1] - sh.cy);
        if (d > sh.r + CALL_R + 7) {
          const ux = (it.cp[0] - sh.cx) / d, uy = (it.cp[1] - sh.cy) / d;
          it.lead = [[sh.cx + ux * (sh.r + 1.5), sh.cy + uy * (sh.r + 1.5)], [it.cp[0] - ux * CALL_R, it.cp[1] - uy * CALL_R]];
        }
      }
      placed.push(it.cp);
    });
  }
  function calloutSvg(env, it, label, selected) {
    const ink = env.ink, x = it.cp[0], y = it.cp[1], len = label.length;
    const fillC = selected ? ink.black : ink.paper, textC = selected ? ink.paper : ink.black;
    let s = '<g class="ch-num" data-for="' + esc(it.id) + '">';
    if (it.lead) s += path('M' + xy(it.lead[0]) + 'L' + xy(it.lead[1]), 'fill="none" stroke="' + ink.line + '" stroke-width="0.6"');
    if (len <= 2) s += circle(x, y, CALL_R, 'fill="' + fillC + '" stroke="' + ink.black + '" stroke-width="0.9"');
    else {
      const wpx = Math.min(44, 7 + len * 4.3), cx = clamp(x, 2 + wpx / 2, env.W - 2 - wpx / 2);
      s += '<rect x="' + n(cx - wpx / 2) + '" y="' + n(y - CALL_R) + '" width="' + n(wpx) + '" height="' + n(CALL_R * 2) + '" rx="' + n(CALL_R) + '" fill="' + fillC + '" stroke="' + ink.black + '" stroke-width="0.9"/>';
      return s + text(cx, y + 2.7, label, 7.4, 'text-anchor="middle" font-weight="700" fill="' + textC + '"') + '</g>';
    }
    return s + text(x, y + (len > 1 ? 2.7 : 2.9), label, len > 1 ? 7.4 : 8.2, 'text-anchor="middle" font-weight="700" fill="' + textC + '"') + '</g>';
  }

  function isSelected(it, selectedId) { return selectedId !== null && it.id !== '' && it.id === selectedId; }
  /** The number: labels[id] when given, else the finding's place in this eye's list. */
  function numberSvg(env, it, labels, selectedId) {
    let label = labels && it.id !== '' && Object.prototype.hasOwnProperty.call(labels, it.id) ? str(labels[it.id]).trim() : '';
    if (!label) label = String(it.order + 1);
    return calloutSvg(env, it, label.slice(0, 6), isSelected(it, selectedId));
  }

  function itemSvg(env, it, selectedId) {
    const ink = env.ink, sh = it.shape;
    const status = typeof it.attrs.status === 'string' ? it.attrs.status : '';
    const assumed = Array.isArray(it.g.assumed) ? it.g.assumed.filter(function (s) { return typeof s === 'string'; }) : [];
    const selected = isSelected(it, selectedId);
    let s = '<g class="ch-f" data-id="' + esc(it.id) + '" data-type="' + esc(str(it.f.type)) + '" data-assumed="' + esc(assumed.join(',')) +
      '" data-cx="' + n(it.ax) + '" data-cy="' + n(it.ay) + '">';
    if (it.name) s += '<title>' + esc(it.name) + '</title>';

    // the doctor did not say where: a thin grey dashed line round the lesion flags the defaulted position
    if (assumed.indexOf('zone') >= 0 || assumed.indexOf('clock') >= 0) {
      s += outlineEl(env, sh, 6.5, 'class="ch-assumed" fill="none" stroke="' + ink.line + '" stroke-opacity="0.8" stroke-width="0.6" stroke-dasharray="2.6 2.4"');
    }
    const resolved = status === 'resolved';
    s += '<g class="ch-body"' + (resolved ? ' opacity="0.3"' : '') + '>' + it.body + '</g>';
    if (resolved) {
      s += outlineEl(env, sh, 2, 'class="ch-resolved" fill="none" stroke="' + it.ink + '" stroke-opacity="0.85" stroke-width="0.9" stroke-dasharray="3 2.2"');
    }
    if (status === 'sealed') {
      // treated: a ring of laser-scar dots, each with a paper rim so it reads on iris and pupil alike
      let rims = '', dots = '';
      along(loops(env, sh, 4.5), 6).forEach(function (p) {
        rims += circle(p[0], p[1], 1.9, 'fill="' + ink.paper + '" fill-opacity="0.85"');
        dots += circle(p[0], p[1], 1.15, 'fill="' + ink.black + '"');
      });
      s += '<g class="ch-sealed">' + rims + dots + '</g>';
    }
    if (selected) {
      s += '<g class="ch-halo">' +
        outlineEl(env, sh, 5, 'fill="none" stroke="' + ink.orange + '" stroke-opacity="0.25" stroke-width="6.5" stroke-linejoin="round"') +
        outlineEl(env, sh, 5, 'fill="none" stroke="' + ink.orange + '" stroke-width="1.8" stroke-linejoin="round"') + '</g>';
    }

    // one generous invisible pointer target, above the lesion so small things are easy to grab
    const hit = 'class="ch-hit" fill="transparent" stroke="none" pointer-events="all"';
    s += sh.kind === 'circle' ? circle(sh.cx, sh.cy, Math.max(sh.r + 5, 11), hit) : outlineEl(env, sh, 5, hit);
    return s + '</g>';
  }

  /* ── Entry point ────────────────────────────────────────────────────────── */
  /** The pupil radius (mm) this chart draws for an exam: pass it to CH.geo.resolveAnterior so that
   *  pupil-margin lesions resolve where they are drawn. */
  anterior.pupilRadius = pupilRadius;

  anterior.svg = function (opts) {
    opts = opts && typeof opts === 'object' ? opts : {};
    const A = CH.ANTERIOR;
    const eye = opts.eye === 'OS' ? 'OS' : 'OD';
    const env = {
      eye: eye, pre: 'ch-anterior-' + eye + '-', ink: CH.ink,
      W: A.VIEWBOX[2], H: A.VIEWBOX[3], CX: A.CX, CY: A.CY, P: A.PX_PER_MM,
      RL: A.R_LIMBUS, RMAX: A.R_MAX, MIN: A.MIN_GLYPH, pr: pupilRadius(opts.exam), defs: {},
    };
    const list = Array.isArray(opts.findings) ? opts.findings : [];
    // this eye, this chart only: the app numbers its legend, and CH.geo.resolve picks the resolver,
    // by f.chart, so a finding without chart: 'anterior' is not this chart's to draw or number
    const mine = list.filter(function (f) {
      return !!f && typeof f === 'object' && f.eye === eye && f.chart === 'anterior';
    });
    const labels = opts.labels && typeof opts.labels === 'object' ? opts.labels : null;
    const sel = str(opts.selectedId);
    const selectedId = sel !== '' ? sel : null;

    const items = [];
    mine.forEach(function (f, i) { const it = buildItem(env, f, i); if (it) items.push(it); });
    // deep and broad signs first, then within a layer the larger footprint first, so small
    // lesions stay visible and their hit targets stay on top
    items.sort(function (p, q) { return p.layer - q.layer || shapeSize(q.shape) - shapeSize(p.shape) || p.order - q.order; });
    mixLevels(env, items);
    placeCallouts(env, items);

    let out = baseChart(env, opts.exam);
    out += '<g class="ch-findings" clip-path="url(#' + env.pre + 'paper)">';
    items.forEach(function (it) { out += itemSvg(env, it, selectedId); });
    out += '</g>' + hourNumbers(env, items);
    if (items.length) {
      // numbers last: nothing paints over one, and no other finding's hit target lies above it
      out += '<g class="ch-nums">';
      items.forEach(function (it) { out += numberSvg(env, it, labels, selectedId); });
      out += '</g>';
    }
    return out;
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = CH;
})(typeof window !== 'undefined' ? window : globalThis);
