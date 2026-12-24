/* EyeClock — tests for the fundus chart renderer (CH.fundus).
 *
 *   node --test tests/render-fundus.test.js
 *
 * The renderer returns a string, so these tests read the markup the way the
 * browser would: they find the finding groups, the hit targets and the number
 * callouts, and check where they are. Laterality is checked on the drawn
 * output, not on the resolver, because the drawing is what the surgeon reads.
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

require('../js/catalog.js');
require('../js/fundus.js');
const CH = globalThis.CH;
const F = CH.FUNDUS;

const FUNDUS_TYPES = Object.keys(CH.lesions).filter(k => CH.lesions[k].chart === 'fundus');
const JUNK = /NaN|undefined|null|Infinity/;
const FONT = 'system-ui, -apple-system, Segoe UI, sans-serif';

/* ── Helpers ────────────────────────────────────────────────────────────── */
let seq = 0;
function finding(eye, type, loc, more) {
  more = more || {};
  seq += 1;
  return {
    id: 'id' in more ? more.id : 't' + seq, eye, chart: more.chart || 'fundus', type,
    loc: Object.assign({ clock: null, clockFrom: null, clockTo: null, full: false, zone: null, r: null, at: null, ref: null, quadrant: null }, loc || {}),
    size: more.size || null, attrs: more.attrs || {}, note: '', text: '', assumed: [],
  };
}
function render(eye, findings, opts) {
  return CH.fundus.svg(Object.assign({ eye, findings, exam: undefined, selectedId: null }, opts || {}));
}
function attr(tag, name) {
  const m = new RegExp('(?:^|\\s)' + name + '="([^"]*)"').exec(tag);
  return m ? m[1] : null;
}
function num(tag, name) { return parseFloat(attr(tag, name)); }
/** Opening tags of every <name ...> element. */
function tags(svg, name) { return svg.match(new RegExp('<' + name + '(?=[\\s>/])[^>]*>', 'g')) || []; }
/** The first opening tag carrying class="cls". */
function byClass(svg, cls) {
  const m = new RegExp('<[a-zA-Z]+[^>]*\\sclass="' + cls + '"[^>]*>').exec(svg);
  return m ? m[0] : null;
}
/** Markup of a <g ...> element starting at `start`, through its matching </g>. */
function groupAt(svg, start) {
  const re = /<g[\s>]|<\/g>/g;
  re.lastIndex = start;
  let depth = 0, m;
  while ((m = re.exec(svg))) {
    depth += m[0] === '</g>' ? -1 : 1;
    if (depth === 0) return svg.slice(start, m.index + 4);
  }
  return null;
}
/** The whole <g class="ch-f"> of one finding, or null when it was not drawn. */
function group(svg, id) {
  const i = svg.indexOf('<g class="ch-f" data-id="' + id + '"');
  return i < 0 ? null : groupAt(svg, i);
}
function part(markup, cls) {
  const i = markup.indexOf('<g class="' + cls + '"');
  return i < 0 ? null : groupAt(markup, i);
}
function drawnIds(svg) { return tags(svg, 'g').filter(t => attr(t, 'class') === 'ch-f').map(t => attr(t, 'data-id')); }

/** Points named by a path (end points and control points; relative arcs and h are followed). */
function pathPoints(d) {
  const out = [];
  const re = /([MLCQAahZz])([^MLCQAahZz]*)/g;
  let m, cur = { x: 0, y: 0 };
  while ((m = re.exec(d))) {
    const v = (m[2].match(/-?\d*\.?\d+(?:e[-+]?\d+)?/g) || []).map(Number);
    const c = m[1];
    if (c === 'M' || c === 'L') for (let i = 0; i + 1 < v.length; i += 2) { cur = { x: v[i], y: v[i + 1] }; out.push(cur); }
    else if (c === 'C') for (let i = 0; i + 5 < v.length; i += 6) { out.push({ x: v[i], y: v[i + 1] }, { x: v[i + 2], y: v[i + 3] }); cur = { x: v[i + 4], y: v[i + 5] }; out.push(cur); }
    else if (c === 'Q') for (let i = 0; i + 3 < v.length; i += 4) { out.push({ x: v[i], y: v[i + 1] }); cur = { x: v[i + 2], y: v[i + 3] }; out.push(cur); }
    else if (c === 'A') for (let i = 0; i + 6 < v.length; i += 7) { cur = { x: v[i + 5], y: v[i + 6] }; out.push(cur); }
    else if (c === 'a') for (let i = 0; i + 6 < v.length; i += 7) { cur = { x: cur.x + v[i + 5], y: cur.y + v[i + 6] }; out.push(cur); }
    else if (c === 'h') { cur = { x: cur.x + v[0], y: cur.y }; out.push(cur); }
  }
  return out;
}
function bbox(pts) {
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  const b = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  b.cx = (b.x0 + b.x1) / 2; b.cy = (b.y0 + b.y1) / 2;
  return b;
}
/** Where a finding sits: the middle of its hit target. */
function where(svg, id) {
  const g = group(svg, id);
  assert.ok(g, 'finding ' + id + ' should be drawn');
  const hit = byClass(g, 'ch-hit');
  assert.ok(hit, 'finding ' + id + ' should have a hit target');
  return bbox(pathPoints(attr(hit, 'd')));
}
/** Centre and label of a finding's number callout. */
function callout(svg, id) {
  const g = group(svg, id);
  assert.ok(g, 'finding ' + id + ' should be drawn');
  const numG = part(g, 'ch-num');
  assert.ok(numG, 'finding ' + id + ' should have a number callout');
  const circle = tags(numG, 'circle')[0], rect = tags(numG, 'rect')[0];
  const text = /<text[^>]*>([^<]*)<\/text>/.exec(numG);
  const box = circle
    ? { x0: num(circle, 'cx') - num(circle, 'r'), x1: num(circle, 'cx') + num(circle, 'r'), y0: num(circle, 'cy') - num(circle, 'r'), y1: num(circle, 'cy') + num(circle, 'r') }
    : { x0: num(rect, 'x'), x1: num(rect, 'x') + num(rect, 'width'), y0: num(rect, 'y'), y1: num(rect, 'y') + num(rect, 'height') };
  return Object.assign(box, { cx: (box.x0 + box.x1) / 2, cy: (box.y0 + box.y1) / 2, label: text ? text[1] : null, filled: attr(circle || rect, 'fill') });
}
function inPolygon(p, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
/** Every element is closed, in order. */
function assertWellFormed(svg, what) {
  const re = /<(\/?)([a-zA-Z][\w-]*)([^<>]*?)(\/?)>/g;
  const stack = [];
  let m;
  while ((m = re.exec(svg))) {
    if (m[1]) assert.equal(stack.pop(), m[2], what + ': unbalanced </' + m[2] + '>');
    else if (!m[4]) stack.push(m[2]);
  }
  assert.deepEqual(stack, [], what + ': unclosed elements');
  assert.equal(svg.replace(re, '').replace(/[^<>]/g, ''), '', what + ': stray angle brackets');
}
function assertClean(svg, what) {
  assert.equal(typeof svg, 'string', what);
  const m = JUNK.exec(svg);
  assert.ok(!m, what + ': output contains "' + (m && m[0]) + '" near …' + (m ? svg.slice(Math.max(0, m.index - 70), m.index + 20) : '') + '…');
}
/** Deterministic junk for the robustness test. */
function lcg(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }

/* ── API ────────────────────────────────────────────────────────────────── */
test('CH.fundus exposes VIEWBOX and svg()', () => {
  assert.equal(CH.fundus.VIEWBOX, '0 0 440 440');
  assert.equal(CH.fundus.VIEWBOX, F.VIEWBOX.join(' '));
  assert.equal(typeof CH.fundus.svg, 'function');
  const svg = render('OD', []);
  assert.ok(!/^\s*<svg/.test(svg), 'returns inner markup, not an <svg> element');
  assertClean(svg, 'empty OD');
  assertWellFormed(svg, 'empty OD');
});

test('svg() tolerates missing options', () => {
  [undefined, null, {}, { eye: 'OS' }, { eye: 'OD', findings: null }, { eye: 'OD', findings: 'nope', labels: 'nope', exam: 3 }].forEach((opts, i) => {
    const svg = CH.fundus.svg(opts);
    assertClean(svg, 'options #' + i);
    assertWellFormed(svg, 'options #' + i);
  });
});

/* ── (1) Every lesion type renders ──────────────────────────────────────── */
const LOCATIONS = [
  ['12 o\'clock', { clock: 12 }],
  ['3 o\'clock at the equator', { clock: 3, zone: 'equator' }],
  ['7:30 at the ora', { clock: 7.5, zone: 'ora' }],
  ['pars plana at 10', { clock: 10, zone: 'pars_plana' }],
  ['10 to 2', { clockFrom: 10, clockTo: 2 }],
  ['5 to 7 in the mid-periphery', { clockFrom: 5, clockTo: 7, zone: 'mid_periphery' }],
  ['360 degrees', { full: true }],
  ['at the disc', { at: 'disc' }],
  ['2 DD from the fovea at 4', { clock: 4, ref: { landmark: 'fovea', dist: 2, unit: 'DD', dir: null } }],
  ['nowhere said', {}],
];
const SIZES = [null, { w: 0.25, h: null, unit: 'DD' }, { w: 3, h: 2, unit: 'DD' }, { w: 4, h: null, unit: 'ch' }, { w: 6, h: null, unit: 'mm' }];
const ATTRS = [{}, { status: 'sealed' }, { status: 'resolved', srf: true }, { maculaOn: false }, { maculaOn: true, percent: 70, count: 3 }];

test('the catalogue has fundus lesions, including gas and oil', () => {
  assert.ok(FUNDUS_TYPES.length >= 40);
  assert.ok(FUNDUS_TYPES.includes('gas') && FUNDUS_TYPES.includes('oil'));
});

test('every glyph named by a fundus lesion has its own drawing routine', () => {
  FUNDUS_TYPES.forEach(k => {
    assert.ok(CH.fundus.glyphs.includes(CH.lesions[k].glyph), k + ' uses glyph "' + CH.lesions[k].glyph + '", which the renderer does not know');
  });
});

for (const type of FUNDUS_TYPES) {
  test('renders ' + type + ' for OD and OS at several locations, sizes and states', () => {
    for (const eye of ['OD', 'OS']) {
      LOCATIONS.forEach(([name, loc], li) => {
        const f = finding(eye, type, loc, { size: SIZES[li % SIZES.length], attrs: ATTRS[li % ATTRS.length] });
        const what = type + ' ' + eye + ' ' + name;
        const svg = render(eye, [f], { selectedId: li % 2 ? f.id : null });
        assertClean(svg, what);
        assertWellFormed(svg, what);
        const placed = CH.geo.resolveFundus(f).placed;
        const g = group(svg, f.id);
        if (!placed) { assert.equal(g, null, what + ': unplaced, so nothing is drawn'); return; }
        assert.ok(g, what + ': placed, so it is drawn');
        const body = part(g, 'ch-body');
        assert.ok(body && /<(path|circle|ellipse|g|text)\s/.test(body.slice(18)), what + ': the glyph draws something');
        assert.ok(byClass(g, 'ch-hit'), what + ': has a hit target');
        assert.ok(part(g, 'ch-num'), what + ': has a number callout');
      });
      // Bare findings: no size, no attrs, no loc object at all.
      const bare = { id: 'bare', eye, chart: 'fundus', type };
      assertClean(render(eye, [bare]), type + ' ' + eye + ' bare');
      const clockOnly = { id: 'bare2', eye, chart: 'fundus', type, loc: { clock: 5 } };
      const svg = render(eye, [clockOnly]);
      assertClean(svg, type + ' ' + eye + ' clock only');
      assert.ok(group(svg, 'bare2'), type + ' with only a clock hour is drawn');
    }
  });
}

test('an unknown glyph key falls back to a labelled outline', () => {
  CH.lesions.zz_test = { id: 'zz_test', chart: 'fundus', cat: 'scar', label: 'Mystery lesion', abbr: 'MYS', geom: 'point', glyph: 'no_such_glyph', ink: { stroke: 'brown' }, zone: 'equator', size: { w: 1, unit: 'DD' } };
  try {
    const svg = render('OD', [finding('OD', 'zz_test', { clock: 2 }, { id: 'zz' })]);
    assertClean(svg, 'fallback glyph');
    const g = group(svg, 'zz');
    assert.ok(g, 'drawn');
    assert.match(part(g, 'ch-body'), />MYS</, 'labelled with the lesion abbreviation');
    assert.match(part(g, 'ch-body'), /stroke-dasharray/, 'outlined');
    assert.ok(where(svg, 'zz').cx > F.CX, 'at 2 o\'clock, right of centre');
  } finally { delete CH.lesions.zz_test; }
  // A type the catalogue has never heard of is still drawn when it says where it is.
  const svg = render('OS', [finding('OS', 'not_in_catalogue', { clock: 9, r: 0.5 }, { id: 'nc' })]);
  assertClean(svg, 'unknown type');
  assert.match(part(group(svg, 'nc'), 'ch-body'), />not_in_catalogue</);
});

test('junk input never throws and never leaks NaN, undefined, null or Infinity', () => {
  const rnd = lcg(20261004);
  const pick = a => a[Math.floor(rnd() * a.length)];
  const weird = [undefined, null, NaN, Infinity, -Infinity, 0, -1, 1e9, '3', 'abc', {}, [], true, 12, 6.5, 0.3, 2, 4, 9.5];
  for (let i = 0; i < 2500; i++) {
    const eye = pick(['OD', 'OS']);
    const f = {
      id: pick(['a', undefined, null, 7, 'x"<y>&', NaN, Infinity, {}]), eye, chart: 'fundus', type: pick(FUNDUS_TYPES.concat(['mystery', undefined, NaN, Infinity])),
      loc: pick([undefined, null, {}, {
        clock: pick(weird), clockFrom: pick(weird), clockTo: pick(weird), full: pick([true, false, undefined, 'yes']),
        zone: pick([null, 'ora', 'equator', 'nope', 'fovea', 'disc', undefined]), r: pick(weird), at: pick([null, 'fovea', 'disc', 'x']),
        ref: pick([null, undefined, { landmark: pick(['disc', 'fovea', 'ora', 'equator', 'limbus']), dist: pick(weird), unit: pick(['DD', 'mm', 'zz']), dir: pick(['anterior', 'posterior', 3, null, NaN]) }]),
      }]),
      size: pick([undefined, null, { w: pick(weird), h: pick(weird), unit: pick(['DD', 'mm', 'ch', undefined]) }]),
      attrs: pick([undefined, null, {}, { status: pick(['sealed', 'resolved', 'stable', undefined, 5]), srf: pick([true, false, 'x']), maculaOn: pick([true, false, undefined, null]), percent: pick(weird), count: pick(weird) }]),
    };
    const opts = {
      eye, findings: [f, null, undefined, 5, 'x'],
      exam: pick([undefined, null, {}, { fundus: null }, { fundus: { cdr: pick(weird) } }]),
      selectedId: pick([null, undefined, 'a', 7, NaN]), labels: pick([undefined, null, { a: '1' }, { a: null }, { a: 12 }, 'zz', { a: NaN, NaN: Infinity, Infinity: {} }]),
    };
    let svg;
    assert.doesNotThrow(() => { svg = CH.fundus.svg(opts); }, 'case ' + i + ' ' + JSON.stringify(f));
    assertClean(svg, 'case ' + i + ' ' + JSON.stringify(f));
    assert.ok(svg.length < 200000, 'case ' + i + ': output stays bounded (' + svg.length + ' bytes)');
  }
});

test('ids and labels are escaped', () => {
  const f = finding('OD', 'atrophic_hole', { clock: 3 }, { id: 'a"b<c>&d' });
  const svg = render('OD', [f], { labels: { 'a"b<c>&d': '<&>' } });
  assertWellFormed(svg, 'escaped');
  assert.ok(svg.includes('data-id="a&quot;b&lt;c&gt;&amp;d"'));
  assert.ok(svg.includes('>&lt;&amp;&gt;</text>'));
});

/* ── (2) Laterality ─────────────────────────────────────────────────────── */
test('laterality: the disc is right of the fovea for OD and left for OS', () => {
  const od = byClass(render('OD', []), 'ch-disc'), os = byClass(render('OS', []), 'ch-disc');
  assert.ok(num(od, 'cx') > F.CX, 'OD disc centre x > CX');
  assert.ok(num(os, 'cx') < F.CX, 'OS disc centre x < CX');
  assert.ok(Math.abs(num(od, 'cx') - F.CX - (F.CX - num(os, 'cx'))) < 0.02, 'mirror images');
  assert.equal(num(od, 'cy'), num(os, 'cy'));
  // and it is where the contract puts it
  const d = CH.geo.discCenter('OD'), p = CH.geo.fundusPx(d.x, d.y);
  assert.ok(Math.abs(num(od, 'cx') - p.x) < 0.01 && Math.abs(num(od, 'cy') - p.y) < 0.01);
  assert.ok(Math.abs(num(od, 'rx') - F.DISC_RX * F.R) < 0.01 && Math.abs(num(od, 'ry') - F.DISC_RY * F.R) < 0.01);
  // the fovea is the centre of the chart in both
  ['OD', 'OS'].forEach(eye => {
    const fovea = byClass(render(eye, []), 'ch-fovea');
    assert.equal(num(fovea, 'cx'), F.CX);
    assert.equal(num(fovea, 'cy'), F.CY);
  });
});

test('laterality: the eye is labelled, and N and T are on the right sides', () => {
  for (const eye of ['OD', 'OS']) {
    const svg = render(eye, []);
    assert.match(svg, new RegExp('<text class="ch-eye"[^>]*>' + eye + '</text>'));
    assert.match(svg, new RegExp('>' + (eye === 'OD' ? 'right' : 'left') + ' eye<'));
    const sides = {};
    for (const m of svg.matchAll(/<text x="([\d.]+)"[^>]*>(?:<tspan[^>]*>[^<]*<\/tspan>)?<tspan class="ch-side"[^>]*>([NT])<\/tspan>/g)) sides[m[2]] = parseFloat(m[1]);
    assert.ok('N' in sides && 'T' in sides, eye + ': both N and T are marked');
    const discX = num(byClass(svg, 'ch-disc'), 'cx');
    assert.equal(sides.N > F.CX, discX > F.CX, eye + ': N is on the side of the disc');
    assert.equal(sides.T > F.CX, discX < F.CX, eye + ': T is on the other side');
    if (eye === 'OD') assert.ok(sides.N > F.CX && sides.T < F.CX, 'OD: nasal on the examiner\'s right');
    else assert.ok(sides.N < F.CX && sides.T > F.CX, 'OS: nasal on the examiner\'s left');
  }
});

test('laterality: a finding at 3 o\'clock is drawn right of centre for both eyes', () => {
  for (const eye of ['OD', 'OS']) {
    for (const type of ['horseshoe_tear', 'atrophic_hole', 'dot_blot', 'lattice', 'cr_scar']) {
      const f = finding(eye, type, { clock: 3 });
      const at = where(render(eye, [f]), f.id);
      assert.ok(at.cx > F.CX + 20, eye + ' ' + type + ' at 3 is right of centre (x=' + at.cx + ')');
      assert.ok(Math.abs(at.cy - F.CY) < 12, eye + ' ' + type + ' at 3 is level with the fovea');
    }
  }
});

test('laterality: clock hours do not flip with the eye', () => {
  for (const eye of ['OD', 'OS']) {
    const fs9 = finding(eye, 'atrophic_hole', { clock: 9 }), f12 = finding(eye, 'atrophic_hole', { clock: 12 }), f6 = finding(eye, 'atrophic_hole', { clock: 6 });
    const svg = render(eye, [fs9, f12, f6]);
    assert.ok(where(svg, fs9.id).cx < F.CX - 20, eye + ': 9 is left');
    assert.ok(where(svg, f12.id).cy < F.CY - 20, eye + ': 12 is up');
    assert.ok(where(svg, f6.id).cy > F.CY + 20, eye + ': 6 is down');
  }
  // every clock hour lands where CH.geo says
  for (let h = 1; h <= 12; h++) {
    const f = finding('OS', 'atrophic_hole', { clock: h, zone: 'equator' });
    const at = where(render('OS', [f]), f.id), g = CH.geo.resolveFundus(f), p = CH.geo.fundusPx(g.x, g.y);
    assert.ok(Math.hypot(at.cx - p.x, at.cy - p.y) < 0.6, 'hour ' + h);
  }
});

test('laterality: superotemporal is upper-LEFT for OD and upper-RIGHT for OS', () => {
  const place = eye => {
    const f = finding(eye, 'horseshoe_tear', { clock: CH.geo.quadrantClock(eye, 'superotemporal'), quadrant: 'superotemporal' });
    return where(render(eye, [f]), f.id);
  };
  const od = place('OD'), os = place('OS');
  assert.ok(od.cx < F.CX && od.cy < F.CY, 'OD superotemporal is upper-left (' + od.cx + ', ' + od.cy + ')');
  assert.ok(os.cx > F.CX && os.cy < F.CY, 'OS superotemporal is upper-right (' + os.cx + ', ' + os.cy + ')');
  assert.ok(Math.abs(od.cx - F.CX + (os.cx - F.CX)) < 0.6 && Math.abs(od.cy - os.cy) < 0.6, 'mirror images');
});

test('laterality: every quadrant word lands on the anatomically correct side', () => {
  const expect = { superior: [0, -1], inferior: [0, 1], nasal: [1, 0], temporal: [-1, 0], superonasal: [1, -1], inferonasal: [1, 1], inferotemporal: [-1, 1], superotemporal: [-1, -1] };
  for (const eye of ['OD', 'OS']) {
    const flip = eye === 'OS' ? -1 : 1;                       // nasal is +x for OD, −x for OS
    for (const q of Object.keys(expect)) {
      const f = finding(eye, 'atrophic_hole', { clock: CH.geo.quadrantClock(eye, q), zone: 'equator' });
      const at = where(render(eye, [f]), f.id);
      const sx = Math.abs(at.cx - F.CX) < 2 ? 0 : Math.sign(at.cx - F.CX), sy = Math.abs(at.cy - F.CY) < 2 ? 0 : Math.sign(at.cy - F.CY);
      assert.deepEqual([sx, sy], [expect[q][0] * flip || 0, expect[q][1]], eye + ' ' + q);
    }
  }
});

test('laterality: lesions at the disc follow the disc', () => {
  for (const eye of ['OD', 'OS']) {
    const nvd = finding(eye, 'nvd', {}), pvd = finding(eye, 'pvd', {});
    const svg = render(eye, [nvd, pvd]);
    const disc = byClass(svg, 'ch-disc'), dx = num(disc, 'cx'), dy = num(disc, 'cy');
    const a = where(svg, nvd.id), b = where(svg, pvd.id);
    assert.ok(Math.hypot(a.cx - dx, a.cy - dy) < 3, eye + ': NVD is on the disc');
    assert.ok(Math.hypot(b.cx - dx, b.cy - dy) < 22, eye + ': the Weiss ring floats beside the disc');
    assert.equal(b.cx > F.CX, dx > F.CX, eye + ': on the disc\'s side of the fovea');
  }
});

/* ── (3) Determinism ────────────────────────────────────────────────────── */
function everything(eye) {
  seq = 1000;
  return FUNDUS_TYPES.map((type, i) => finding(eye, type, i % 3 === 0 ? { clockFrom: (i % 12) + 1, clockTo: ((i + 2) % 12) + 1 } : { clock: (i % 12) + 1 },
    { attrs: i % 5 === 0 ? { status: 'sealed' } : i % 7 === 0 ? { status: 'resolved' } : {} }));
}

test('determinism: the same input gives byte-identical output', () => {
  for (const eye of ['OD', 'OS']) {
    const a = render(eye, everything(eye), { selectedId: 't1003', exam: { fundus: { cdr: '0.6' } } });
    const b = render(eye, everything(eye), { selectedId: 't1003', exam: { fundus: { cdr: '0.6' } } });
    assert.equal(a, b);
    assertClean(a, 'everything ' + eye);
    assertWellFormed(a, 'everything ' + eye);
  }
});

test('determinism: Math.random is never used', () => {
  const real = Math.random;
  Math.random = () => { throw new Error('Math.random called'); };
  try {
    assert.doesNotThrow(() => render('OD', everything('OD')));
    assert.doesNotThrow(() => render('OS', everything('OS').map(f => Object.assign(f, { id: undefined }))));
  } finally { Math.random = real; }
  const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'fundus.js'), 'utf8');
  assert.ok(!/Math\s*\.\s*random/.test(src), 'no Math.random in the source');
  assert.ok(!/\bDate\b/.test(src), 'no clock in the source');
});

test('determinism: scatter is keyed on the finding id, or on type and clock without one', () => {
  const dots = id => part(group(render('OD', [finding('OD', 'microaneurysms', { clock: 2, zone: 'mid_periphery' }, { id })]), id), 'ch-body');
  assert.equal(dots('same'), dots('same'));
  assert.notEqual(dots('one'), dots('two'), 'different ids scatter differently');
  const anon = clock => render('OD', [finding('OD', 'pigment', { clock, zone: 'mid_periphery' }, { id: undefined })]);
  assert.equal(anon(4), anon(4));
  assertClean(anon(4), 'no id');
  assert.ok(anon(4).includes('data-id=""'), 'a missing id becomes an empty attribute');
  // one finding's scatter does not depend on its neighbours
  const a = finding('OD', 'exudates', { clock: 7, zone: 'posterior_pole' }, { id: 'ex' });
  const alone = part(group(render('OD', [a]), 'ex'), 'ch-body');
  const crowd = part(group(render('OD', [finding('OD', 'drusen', {}), a, finding('OD', 'pigment', { clock: 1 })]), 'ex'), 'ch-body');
  assert.equal(alone, crowd);
});

/* ── (4) Unplaced findings ──────────────────────────────────────────────── */
test('unplaced findings draw nothing', () => {
  const empty = render('OD', []);
  const types = FUNDUS_TYPES.filter(t => CH.geo.resolveFundus(finding('OD', t, {})).placed === false);
  assert.ok(types.includes('horseshoe_tear') && types.includes('lattice'), 'a tear or lattice with no location cannot be placed');
  types.forEach(t => {
    const f = finding('OD', t, {});
    const svg = render('OD', [f], { selectedId: f.id, labels: { [f.id]: '9' } });
    assert.equal(group(svg, f.id), null, t + ' with no location is not drawn');
    assert.deepEqual(drawnIds(svg), []);
    assert.equal(svg.replace(/<g class="ch-findings"[^>]*><\/g>/, ''), empty.replace(/<g class="ch-findings"[^>]*><\/g>/, ''), t + ': the chart is the empty chart');
  });
});

test('an unplaced finding still takes its number in the list', () => {
  const a = finding('OD', 'horseshoe_tear', { clock: 11 }), lost = finding('OD', 'atrophic_hole', {}), b = finding('OD', 'lattice', { clockFrom: 1, clockTo: 2 });
  const svg = render('OD', [a, lost, b]);
  assert.deepEqual(drawnIds(svg).sort(), [a.id, b.id].sort());
  assert.equal(callout(svg, a.id).label, '1');
  assert.equal(callout(svg, b.id).label, '3');
});

/* ── Which findings are drawn ───────────────────────────────────────────── */
test('only this eye\'s fundus findings are drawn', () => {
  const od = finding('OD', 'atrophic_hole', { clock: 2 }), os = finding('OS', 'atrophic_hole', { clock: 2 });
  const ant = finding('OD', 'ulcer', { clock: 5 }, { chart: 'anterior' });
  const wrongChart = finding('OD', 'atrophic_hole', { clock: 8 }, { chart: 'anterior' });
  const od2 = finding('OD', 'lattice', { clock: 6 });
  const all = [os, ant, od, wrongChart, od2];
  assert.deepEqual(drawnIds(render('OD', all)).sort(), [od.id, od2.id].sort());
  assert.deepEqual(drawnIds(render('OS', all)), [os.id]);
  // numbering counts only this eye's fundus findings, in record order
  const svg = render('OD', all);
  assert.equal(callout(svg, od.id).label, '1');
  assert.equal(callout(svg, od2.id).label, '2');
});

/* ── Wrapper, hit target, callout ───────────────────────────────────────── */
test('each finding is wrapped in g.ch-f with data-id, data-type and data-assumed', () => {
  const said = finding('OD', 'horseshoe_tear', { clock: 11, zone: 'ant_equator' }, { size: { w: 1, h: null, unit: 'DD' } });
  const dflt = finding('OD', 'horseshoe_tear', { clock: 2 });
  const svg = render('OD', [said, dflt]);
  const open = id => /^<g[^>]*>/.exec(group(svg, id))[0];
  assert.equal(attr(open(said.id), 'class'), 'ch-f');
  assert.equal(attr(open(said.id), 'data-type'), 'horseshoe_tear');
  assert.equal(attr(open(said.id), 'data-assumed'), '');
  assert.equal(attr(open(dflt.id), 'data-assumed'), CH.geo.resolveFundus(dflt).assumed.join(','));
  assert.deepEqual(attr(open(dflt.id), 'data-assumed').split(',').sort(), ['size', 'zone']);
});

test('each finding has exactly one invisible, generous hit target', () => {
  for (const type of FUNDUS_TYPES) {
    const f = finding('OD', type, { clock: 4 });
    const g = group(render('OD', [f]), f.id);
    const hits = (g.match(/class="ch-hit"/g) || []).length;
    assert.equal(hits, 1, type + ': one hit target');
    const hit = byClass(g, 'ch-hit');
    assert.equal(attr(hit, 'fill'), 'transparent', type);
    assert.equal(attr(hit, 'pointer-events'), 'all', type);
    const b = bbox(pathPoints(attr(hit, 'd')));
    assert.ok(b.x1 - b.x0 >= 20, type + ': hit target is at least 20 px wide (' + (b.x1 - b.x0) + ')');
  }
  // a quarter-DD hole is still easy to grab
  const tiny = finding('OD', 'atrophic_hole', { clock: 9, zone: 'ora' }, { size: { w: 0.25, h: null, unit: 'DD' } });
  const b = where(render('OD', [tiny]), tiny.id);
  assert.ok(b.x1 - b.x0 >= 20);
});

test('number callouts show 1-based order, or the caller\'s labels', () => {
  const a = finding('OS', 'horseshoe_tear', { clock: 10 }), b = finding('OS', 'cws', { clock: 2, zone: 'arcades' }), c = finding('OS', 'rd', { clockFrom: 4, clockTo: 8 });
  let svg = render('OS', [a, b, c]);
  assert.deepEqual([a, b, c].map(f => callout(svg, f.id).label), ['1', '2', '3']);
  svg = render('OS', [a, b, c], { labels: { [a.id]: '7', [b.id]: '2a', [c.id]: 'RD' } });
  assert.deepEqual([a, b, c].map(f => callout(svg, f.id).label), ['7', '2a', 'RD']);
  svg = render('OS', [a, b, c], { labels: { [b.id]: 12 } });
  assert.deepEqual([a, b, c].map(f => callout(svg, f.id).label), ['1', '12', '3'], 'a missing label falls back to the order');
});

test('number callouts sit beside the lesion, not on it, and stay on the paper', () => {
  const [vx, vy, vw, vh] = F.VIEWBOX;
  for (const eye of ['OD', 'OS']) {
    for (const type of FUNDUS_TYPES) {
      for (const zone of ['pars_plana', 'equator']) {
        for (let h = 1; h <= 12; h += 1) {
          const f = finding(eye, type, { clock: h, zone });
          const svg = render(eye, [f], { labels: h % 4 === 0 ? { [f.id]: 'label' } : undefined });
          const c = callout(svg, f.id);
          assert.ok(c.x0 >= vx + 1 && c.x1 <= vx + vw - 1 && c.y0 >= vy + 1 && c.y1 <= vy + vh - 1,
            eye + ' ' + type + ' at ' + h + ' ' + zone + ': callout inside the paper ' + JSON.stringify(c));
        }
      }
    }
    // a small lesion is not hidden under its own number
    for (const type of ['atrophic_hole', 'horseshoe_tear', 'operculated_hole', 'retinal_tuft', 'cws', 'nevus']) {
      for (let h = 1; h <= 12; h++) {
        const f = finding(eye, type, { clock: h });
        const svg = render(eye, [f]);
        const c = callout(svg, f.id), g = CH.geo.resolveFundus(f), p = CH.geo.fundusPx(g.x, g.y);
        assert.ok(Math.hypot(c.cx - p.x, c.cy - p.y) >= 6.4 + 0.5 * g.w * F.R, eye + ' ' + type + ' at ' + h + ': the number clears the lesion');
        assert.ok(Math.hypot(c.cx - p.x, c.cy - p.y) < 45, eye + ' ' + type + ' at ' + h + ': the number is next to the lesion');
      }
    }
  }
});

test('callouts of neighbouring lesions do not sit on each other', () => {
  const fsr = [10, 10.4, 10.8, 11.2, 11.6].map(h => finding('OD', 'atrophic_hole', { clock: h, zone: 'ant_equator' }));
  const svg = render('OD', fsr);
  const cs = fsr.map(f => callout(svg, f.id));
  for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) {
    assert.ok(Math.hypot(cs[i].cx - cs[j].cx, cs[i].cy - cs[j].cy) > 9, 'callouts ' + (i + 1) + ' and ' + (j + 1) + ' are apart');
  }
});

test('neighbouring callouts keep a visible gap between their rings, not a hairline', () => {
  // Review finding: a tear at 10 and a detachment 8 to 12 both put their numbers outside the ora at
  // 10, and the two circles cleared each other by 1.8 px: under 1 px of paper between their rings.
  /** Smallest distance between two callout outlines (circles or pills), ignoring the 0.9 px ring. */
  const gapBetween = (a, b) => {
    const dx = Math.max(0, Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1));
    const dy = Math.max(0, Math.max(a.y0, b.y0) - Math.min(a.y1, b.y1));
    const round = c => Math.abs((c.x1 - c.x0) - (c.y1 - c.y0)) < 0.01;
    if (round(a) && round(b)) return Math.hypot(a.cx - b.cx, a.cy - b.cy) - (a.x1 - a.x0) / 2 - (b.x1 - b.x0) / 2;
    return Math.hypot(dx, dy);
  };
  const scenes = [
    ['OS', [finding('OS', 'horseshoe_tear', { clock: 10, zone: 'ant_equator' }, { id: 'la' }), finding('OS', 'atrophic_hole', { clock: 10.6, zone: 'ant_equator' }, { id: 'lb' }),
      finding('OS', 'operculated_hole', { clock: 9.4, zone: 'ant_equator' }, { id: 'lc' }), finding('OS', 'rd', { clockFrom: 8, clockTo: 12 }, { id: 'ld', attrs: { maculaOn: true } })],
    { la: '1', lb: '2a', lc: '12', ld: 'RD' }],
    ['OD', [10, 10.3, 10.6, 11, 11.3].map((h, i) => finding('OD', i % 2 ? 'atrophic_hole' : 'horseshoe_tear', { clock: h, zone: i % 2 ? 'equator' : 'ant_equator' }, { id: 'n' + i })), undefined],
  ];
  for (const [eye, fs, labels] of scenes) {
    const svg = render(eye, fs, { labels });
    const cs = fs.map(f => callout(svg, f.id));
    for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) {
      const g = gapBetween(cs[i], cs[j]);
      assert.ok(g >= 2.5, eye + ': callouts ' + cs[i].label + ' and ' + cs[j].label + ' are ' + g.toFixed(2) + ' px apart');
    }
  }
});

/* ── Selection, status, assumed, SRF ────────────────────────────────────── */
test('selectedId draws a halo round that finding only', () => {
  const a = finding('OD', 'horseshoe_tear', { clock: 1 }), b = finding('OD', 'lattice', { clockFrom: 4, clockTo: 6 });
  let svg = render('OD', [a, b], { selectedId: a.id });
  assert.ok(part(group(svg, a.id), 'ch-halo'), 'selected has a halo');
  assert.equal(part(group(svg, b.id), 'ch-halo'), null, 'the other does not');
  assert.equal((svg.match(/class="ch-halo"/g) || []).length, 1);
  // the halo surrounds the lesion
  const halo = bbox(pathPoints(attr(tags(part(group(svg, a.id), 'ch-halo'), 'path')[0], 'd'))), at = where(svg, a.id);
  assert.ok(Math.abs(halo.cx - at.cx) < 1 && Math.abs(halo.cy - at.cy) < 1 && halo.x1 - halo.x0 > 20);
  // arcs can be selected too, and nothing is haloed without a selection
  svg = render('OD', [a, b], { selectedId: b.id });
  assert.ok(part(group(svg, b.id), 'ch-halo'));
  assert.ok(!render('OD', [a, b]).includes('ch-halo'));
  assert.ok(!render('OD', [a, b], { selectedId: 'someone-else' }).includes('ch-halo'));
  // ids are compared as text, so a numeric id works
  const n7 = finding('OD', 'atrophic_hole', { clock: 9 }, { id: 7 });
  assert.ok(render('OD', [n7], { selectedId: '7' }).includes('ch-halo'));
});

test('status sealed surrounds the lesion with black laser-scar dots', () => {
  for (const [type, loc] of [['horseshoe_tear', { clock: 1, zone: 'ant_equator' }], ['atrophic_hole', { clock: 10 }], ['lattice', { clockFrom: 4, clockTo: 5 }]]) {
    const f = finding('OD', type, loc, { attrs: { status: 'sealed' } });
    const svg = render('OD', [f]);
    const ring = part(group(svg, f.id), 'ch-sealed');
    assert.ok(ring, type + ': has a laser ring');
    const paths = tags(ring, 'path');
    assert.equal(attr(paths[0], 'stroke'), CH.ink.black, 'black scars');
    const dots = pathPoints(attr(paths[0], 'd')).filter((p, i) => i % 2 === 0);
    assert.ok(dots.length >= 8, type + ': a ring of at least 8 dots (' + dots.length + ')');
    const at = where(svg, f.id);
    if (type !== 'lattice') {
      const g = CH.geo.resolveFundus(f);
      dots.forEach(p => assert.ok(Math.hypot(p.x - at.cx, p.y - at.cy) > 0.5 * g.w * F.R, type + ': dots lie outside the lesion'));
    }
    const ringBox = bbox(dots);
    assert.ok(Math.abs(ringBox.cx - at.cx) < 2.5 && Math.abs(ringBox.cy - at.cy) < 2.5, type + ': the ring is centred on the lesion');
    assert.equal(attr(part(group(svg, f.id), 'ch-body'), 'opacity'), null, 'a sealed lesion keeps its full ink');
  }
});

test('status resolved fades the lesion to about 30% with a dashed outline', () => {
  const f = finding('OD', 'dot_blot', { clock: 7, zone: 'mid_periphery' }, { attrs: { status: 'resolved' } });
  const g = group(render('OD', [f]), f.id);
  const body = /^<g[^>]*>/.exec(part(g, 'ch-body'))[0];
  assert.ok(Math.abs(num(body, 'opacity') - 0.3) <= 0.05, 'body opacity ' + attr(body, 'opacity'));
  const outline = byClass(g, 'ch-resolved');
  assert.ok(outline && attr(outline, 'stroke-dasharray'), 'dashed outline');
  assert.equal(attr(outline, 'fill'), 'none');
  assert.equal(part(g, 'ch-sealed'), null);
});

test('other statuses change nothing', () => {
  const mk = attrs => render('OD', [finding('OD', 'horseshoe_tear', { clock: 1 }, { id: 'st', attrs })]);
  const plain = mk({});
  for (const status of ['stable', 'worse', '', 'something else', null, undefined]) assert.equal(mk({ status }), plain, 'status ' + status);
  assert.notEqual(mk({ status: 'sealed' }), plain);
  assert.notEqual(mk({ status: 'resolved' }), plain);
});

test('a defaulted location gets a thin grey dashed cue; a said location does not', () => {
  const cases = [
    [finding('OD', 'horseshoe_tear', { clock: 2 }), true],
    [finding('OD', 'horseshoe_tear', { clock: 2, zone: 'ant_equator' }), false],
    [finding('OD', 'lattice', { clock: 10 }), true],
    [finding('OD', 'lattice', { clockFrom: 9, clockTo: 11, zone: 'equator' }), false],
    [finding('OD', 'rd', { clockFrom: 5, clockTo: 7 }), true],
    [finding('OD', 'rd', { clockFrom: 5, clockTo: 7, zone: 'equator' }), false],
    [finding('OD', 'macular_hole', {}), false],
    [finding('OD', 'pvd', {}), false],
  ];
  for (const [f, expected] of cases) {
    const g = group(render('OD', [f]), f.id);
    const assumed = CH.geo.resolveFundus(f).assumed;
    assert.equal(assumed.includes('zone') || assumed.includes('clock'), expected, f.type + ': resolver agrees with the test');
    const cue = byClass(g, 'ch-assumed');
    assert.equal(!!cue, expected, f.type + ' ' + JSON.stringify(f.loc) + (expected ? ' should' : ' should not') + ' carry the cue');
    if (cue) {
      assert.equal(attr(cue, 'stroke'), CH.ink.line, 'grey');
      assert.ok(attr(cue, 'stroke-dasharray'), 'dashed');
      assert.equal(attr(cue, 'fill'), 'none');
      assert.ok(num(cue, 'stroke-width') <= 0.8, 'thin');
    }
  }
  // for a point lesion the cue is a circle round it
  const f = finding('OS', 'atrophic_hole', { clock: 4 });
  const svg = render('OS', [f]);
  const cue = bbox(pathPoints(attr(byClass(group(svg, f.id), 'ch-assumed'), 'd'))), at = where(svg, f.id);
  assert.ok(Math.abs(cue.cx - at.cx) < 0.5 && Math.abs(cue.cy - at.cy) < 0.5 && cue.x1 - cue.x0 > 12);
});

test('attrs.srf adds a thin blue halo of subretinal fluid', () => {
  const wet = finding('OD', 'horseshoe_tear', { clock: 8, zone: 'ant_equator' }, { attrs: { srf: true } });
  const dry = finding('OD', 'horseshoe_tear', { clock: 4, zone: 'ant_equator' }, { attrs: { srf: false } });
  const svg = render('OD', [wet, dry]);
  const halo = byClass(group(svg, wet.id), 'ch-srf');
  assert.ok(halo, 'halo present');
  assert.equal(attr(halo, 'stroke'), CH.ink.blue);
  assert.ok(num(halo, 'stroke-width') <= 1.2);
  const h = bbox(pathPoints(attr(halo, 'd'))), at = where(svg, wet.id);
  assert.ok(Math.abs(h.cx - at.cx) < 0.5 && Math.abs(h.cy - at.cy) < 0.5, 'round the lesion');
  assert.equal(byClass(group(svg, dry.id), 'ch-srf'), null);
  assert.equal(byClass(group(render('OD', [finding('OD', 'horseshoe_tear', { clock: 4 }, { id: 'q', attrs: { srf: 'yes' } })]), 'q'), 'ch-srf'), null, 'only srf === true');
});

/* ── Base chart ─────────────────────────────────────────────────────────── */
test('base chart: paper, three circles, twelve meridians and Roman numerals', () => {
  for (const eye of ['OD', 'OS']) {
    const svg = render(eye, []);
    const paper = tags(svg, 'rect')[0];
    assert.equal(attr(paper, 'fill'), CH.ink.paper);
    assert.ok(num(paper, 'rx') > 0, 'rounded corners');
    const radii = tags(svg, 'circle').filter(t => num(t, 'cx') === F.CX && num(t, 'cy') === F.CY && attr(t, 'fill') === 'none').map(t => num(t, 'r'));
    assert.ok(radii.some(r => Math.abs(r - F.R * F.R_EQ) < 0.01), 'equator circle');
    assert.ok(radii.some(r => Math.abs(r - F.R * F.R_PP) < 0.01), 'outer circle');
    // the ora is a scalloped path that stays within a few pixels of R_ORA
    const ora = tags(svg, 'path').map(t => pathPoints(attr(t, 'd'))).find(pts => pts.length > 100 && pts.every(p => Math.abs(Math.hypot(p.x - F.CX, p.y - F.CY) - F.R * F.R_ORA) < 4));
    assert.ok(ora, 'scalloped ora serrata at R_ORA');
    const numerals = [...svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)"[^>]*>([IVX]+)<\/text>/g)];
    assert.deepEqual(numerals.map(m => m[3]), ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII']);
    numerals.forEach((m, i) => {
      const x = parseFloat(m[1]), y = parseFloat(m[2]), p = CH.geo.polar(1, i + 1);
      assert.ok(Math.hypot(x - F.CX, y - 3.3 - F.CY) > F.R, m[3] + ' is outside the outer circle');
      assert.ok(Math.abs(Math.atan2(y - 3.3 - F.CY, x - F.CX) - Math.atan2(p.y, p.x)) < 0.02, m[3] + ' is on its meridian');
    });
    // twelve meridians from the equator to the outer circle
    const spokes = tags(svg, 'path').map(t => pathPoints(attr(t, 'd'))).find(pts => pts.length === 24 && pts.every((p, i) => Math.abs(Math.hypot(p.x - F.CX, p.y - F.CY) - F.R * (i % 2 ? F.R_PP : F.R_EQ)) < 0.02));
    assert.ok(spokes, 'twelve radial lines, equator to outer circle');
    ['equator', 'ora serrata', 'pars plana'].forEach(w => assert.ok(svg.includes('>' + w + '</text>'), 'ring label "' + w + '"'));
  }
});

test('base chart: the cup follows exam.fundus.cdr', () => {
  const ratio = exam => {
    const svg = render('OD', [], { exam });
    return num(byClass(svg, 'ch-cup'), 'rx') / num(byClass(svg, 'ch-disc'), 'rx');
  };
  const near = (a, b) => assert.ok(Math.abs(a - b) < 0.02, a + ' ≈ ' + b);
  near(ratio(undefined), 0.3);
  near(ratio({}), 0.3);
  near(ratio({ fundus: {} }), 0.3);
  near(ratio({ fundus: { cdr: '' } }), 0.3);
  near(ratio({ fundus: { cdr: 'not recorded' } }), 0.3);
  near(ratio({ fundus: { cdr: '0.6' } }), 0.6);
  near(ratio({ fundus: { cdr: 'C/D .45 with a notch' } }), 0.45);
  near(ratio({ fundus: { cdr: '0.8 vertically, 0.6 horizontally' } }), 0.8);
  near(ratio({ fundus: { cdr: 0.5 } }), 0.5);
  near(ratio({ fundus: { cdr: '0.02' } }), 0.1);
  near(ratio({ fundus: { cdr: '1.0' } }), 0.95);
  near(ratio({ fundus: { cdr: '7' } }), 0.95);
});

test('base chart: arcade vessels are faint, red arterioles and thicker blue venules, mirrored for OS', () => {
  const vessels = eye => tags(render(eye, []), 'path').filter(t => (attr(t, 'stroke') === CH.ink.red || attr(t, 'stroke') === CH.ink.blue) && attr(t, 'stroke-opacity'));
  const od = vessels('OD'), os = vessels('OS');
  assert.equal(od.length, 2);
  const art = od.find(t => attr(t, 'stroke') === CH.ink.red), ven = od.find(t => attr(t, 'stroke') === CH.ink.blue);
  assert.ok(num(ven, 'stroke-width') > num(art, 'stroke-width'), 'venule thicker than arteriole');
  assert.ok(num(art, 'stroke-opacity') < 0.6 && num(ven, 'stroke-opacity') < 0.6, 'faint');
  const a = pathPoints(attr(art, 'd')), b = pathPoints(attr(os.find(t => attr(t, 'stroke') === CH.ink.red), 'd'));
  assert.equal(a.length, b.length);
  a.forEach((p, i) => assert.ok(Math.abs(p.x - F.CX + (b[i].x - F.CX)) < 0.02 && Math.abs(p.y - b[i].y) < 0.02, 'OS vessels mirror OD'));
  // temporal arcades reach further from the disc than the nasal branches
  const discX = CH.geo.fundusPx(CH.geo.discCenter('OD').x, 0).x, bb = bbox(pathPoints(attr(ven, 'd')));
  assert.ok(discX - bb.x0 > 2 * (bb.x1 - discX), 'OD: vessels reach further temporally (left) than nasally');
  // every vessel stays inside the equator circle region of the posterior pole and mid-periphery
  pathPoints(attr(ven, 'd')).forEach(p => assert.ok(Math.hypot(p.x - F.CX, p.y - F.CY) < F.R * F.R_ORA));
});

/* ── Appearance rules ───────────────────────────────────────────────────── */
test('all colour comes from CH.ink, with inline presentation attributes only', () => {
  const allowed = new Set(Object.values(CH.ink).concat(['none', 'transparent']));
  for (const eye of ['OD', 'OS']) {
    const fsAll = everything(eye);
    fsAll.push(finding(eye, 'horseshoe_tear', { clock: 3 }, { attrs: { srf: true, status: 'sealed' } }));
    const svg = render(eye, fsAll, { selectedId: fsAll[0].id });
    for (const m of svg.matchAll(/\s(fill|stroke)="([^"]*)"/g)) assert.ok(allowed.has(m[2]), m[1] + '="' + m[2] + '" is not a CH.ink colour');
    assert.ok(!/<style|\sstyle=|url\(|<defs|<pattern|<clipPath|<linearGradient|<radialGradient|<filter|<image|<use|\sid="|href=/.test(svg), 'no stylesheets, defs, ids or external references');
    assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(svg.replace(/\s(fill|stroke)="[^"]*"/g, '')), 'no colour outside fill and stroke');
    const fonts = new Set([...svg.matchAll(/font-family="([^"]*)"/g)].map(m => m[1]));
    assert.deepEqual([...fonts], [FONT]);
    // every <text> sits inside a group that sets the font
    const baseEnd = svg.indexOf('<g class="ch-findings"');
    assert.ok(/^<g class="ch-base" font-family=/.test(svg) && /^<g class="ch-findings" font-family=/.test(svg.slice(baseEnd)));
    assert.equal(groupAt(svg, 0).length, baseEnd, 'base group is closed before the findings group');
  }
});

test('lesions use the ink the catalogue names for them', () => {
  for (const type of FUNDUS_TYPES) {
    const def = CH.lesions[type];
    const f = finding('OD', type, { clock: 5 });
    const body = part(group(render('OD', [f]), f.id), 'ch-body');
    const used = new Set([...body.matchAll(/\s(?:fill|stroke)="([^"]*)"/g)].map(m => m[1]));
    for (const key of ['fill', 'stroke']) {
      if (def.ink[key]) assert.ok(used.has(CH.ink[def.ink[key]]), type + ' should use ' + def.ink[key] + ' ink (' + key + ')');
    }
    used.forEach(col => {
      const ok = col === 'none' || col === CH.ink.paper || Object.values(def.ink).some(k => CH.ink[k] === col) || (def.glyph === 'scar' && col === CH.ink.black) || (def.glyph === 'laser' && col === CH.ink.black) || (def.glyph === 'prp' && col === CH.ink.black);
      assert.ok(ok, type + ' uses an ink the catalogue did not name: ' + col);
    });
  }
});

/* ── Glyph specifics ────────────────────────────────────────────────────── */
test('horseshoe tear: apex toward the posterior pole, open ends toward the ora', () => {
  for (const eye of ['OD', 'OS']) {
    for (const h of [12, 1.5, 3, 6, 9, 10.5]) {
      const f = finding(eye, 'horseshoe_tear', { clock: h, zone: 'ant_equator' });
      const svg = render(eye, [f]);
      const body = part(group(svg, f.id), 'ch-body');
      const frame = /<g transform="translate\(([-\d.]+) ([-\d.]+)\) rotate\(([-\d.]+)\)">/.exec(body);
      assert.ok(frame, 'drawn in a local frame');
      const tx = +frame[1], ty = +frame[2], rot = (+frame[3] * Math.PI) / 180;
      const shape = tags(body, 'path')[0];
      assert.equal(attr(shape, 'fill'), CH.ink.red, 'red interior');
      assert.equal(attr(shape, 'stroke'), CH.ink.blue, 'blue outline');
      const local = pathPoints(attr(shape, 'd'));
      const toChart = p => ({ x: tx + p.x * Math.cos(rot) - p.y * Math.sin(rot), y: ty + p.x * Math.sin(rot) + p.y * Math.cos(rot) });
      const radius = p => Math.hypot(p.x - F.CX, p.y - F.CY);
      const horn = toChart(local[0]);                                             // the path starts at a horn tip
      const deepest = Math.max(...local.map(p => p.y));                          // the bottom of the U, local +y
      const apex = toChart({ x: 0, y: deepest });
      const centre = radius({ x: tx, y: ty });
      assert.ok(radius(apex) < centre - 3, eye + ' ' + h + ': apex points at the posterior pole');
      assert.ok(radius(horn) > centre + 3, eye + ' ' + h + ': horns reach toward the ora');
      assert.ok(local.some(p => Math.abs(p.x) < 0.01 && Math.abs(p.y - deepest) < 0.01), 'the apex is on the meridian');
      const sumX = local.reduce((s, p) => s + p.x, 0) - local[0].x;              // the closing point repeats the start
      assert.ok(Math.abs(sumX) < 0.05, 'the U is symmetric about its meridian');
      // the two horns are apart and the flap lies between them
      const horns = local.filter(p => Math.abs(p.y - local[0].y) < 0.01);
      assert.ok(Math.max(...horns.map(p => p.x)) - Math.min(...horns.map(p => p.x)) > 8, 'open ends are apart');
    }
  }
  // size follows w
  const width = w => { const f = finding('OD', 'horseshoe_tear', { clock: 12, zone: 'equator' }, { size: { w, h: null, unit: 'DD' } }); const b = bbox(pathPoints(attr(tags(part(group(render('OD', [f]), f.id), 'ch-body'), 'path')[0], 'd'))); return b.x1 - b.x0; };
  assert.ok(width(3) > 1.8 * width(1.2), 'a 3 DD tear is drawn larger than a 1.2 DD tear');
});

test('operculated hole: the operculum floats central to the hole', () => {
  const f = finding('OS', 'operculated_hole', { clock: 5, zone: 'ant_equator' });
  const body = part(group(render('OS', [f]), f.id), 'ch-body');
  const hole = tags(body, 'circle')[0], lid = tags(body, 'ellipse')[0];
  assert.equal(attr(hole, 'fill'), CH.ink.red);
  assert.equal(attr(hole, 'stroke'), CH.ink.blue);
  assert.ok(lid, 'a separate operculum');
  assert.ok(num(lid, 'cy') > num(hole, 'r'), 'in the local frame +y is toward the posterior pole: the operculum lies beyond the hole edge');
});

test('detachment: macula off includes the fovea, macula on spares it, full is total', () => {
  const region = (eye, loc, attrs) => {
    const f = finding(eye, 'rd', loc, { attrs });
    const svg = render(eye, [f]);
    const shape = tags(part(group(svg, f.id), 'ch-body'), 'path')[0];
    return { shape, pts: pathPoints(attr(shape, 'd')), d: attr(shape, 'd') };
  };
  const fovea = { x: F.CX, y: F.CY };
  for (const eye of ['OD', 'OS']) {
    for (const [from, to] of [[4, 8], [3, 9], [10, 2], [7, 5], [1, 4], [8, 9]]) {
      const off = region(eye, { clockFrom: from, clockTo: to }, { maculaOn: false });
      assert.ok(inPolygon(fovea, off.pts), eye + ' macula-off ' + from + ' to ' + to + ': the fovea is inside the detachment');
      const on = region(eye, { clockFrom: from, clockTo: to }, { maculaOn: true });
      assert.ok(!inPolygon(fovea, on.pts), eye + ' macula-on ' + from + ' to ' + to + ': the fovea is spared');
      on.pts.forEach(p => assert.ok(Math.hypot(p.x - F.CX, p.y - F.CY) > 0.2 * F.R - 0.6, 'macula-on border keeps off the fovea'));
      // both reach the ora on the meridians that were said
      for (const r of [off, on]) {
        const a = CH.geo.fundusPx(CH.geo.polar(F.R_ORA, from).x, CH.geo.polar(F.R_ORA, from).y), b = CH.geo.fundusPx(CH.geo.polar(F.R_ORA, to).x, CH.geo.polar(F.R_ORA, to).y);
        assert.ok(r.pts.some(p => Math.hypot(p.x - a.x, p.y - a.y) < 0.6), 'starts on the ' + from + ' o\'clock meridian at the ora');
        assert.ok(r.pts.some(p => Math.hypot(p.x - b.x, p.y - b.y) < 0.6), 'ends on the ' + to + ' o\'clock meridian at the ora');
        r.pts.forEach(p => assert.ok(Math.hypot(p.x - F.CX, p.y - F.CY) <= F.R * F.R_ORA + 0.6, 'never beyond the ora'));
      }
      assert.equal(attr(off.shape, 'fill'), CH.ink.blue);
      assert.equal(attr(off.shape, 'stroke'), CH.ink.blue);
      assert.ok(num(off.shape, 'fill-opacity') < 0.4, 'translucent');
    }
    // a detachment between 4 and 8 covers 6 o'clock, not 12
    const inf = region(eye, { clockFrom: 4, clockTo: 8 }, { maculaOn: true });
    assert.ok(inPolygon({ x: F.CX, y: F.CY + F.R * 0.7 }, inf.pts) && !inPolygon({ x: F.CX, y: F.CY - F.R * 0.7 }, inf.pts));
    const sup = region(eye, { clockFrom: 8, clockTo: 4 }, { maculaOn: true });
    assert.ok(inPolygon({ x: F.CX, y: F.CY - F.R * 0.7 }, sup.pts) && !inPolygon({ x: F.CX, y: F.CY + F.R * 0.7 }, sup.pts), 'extent is read clockwise from → to');
    // total detachment
    const total = region(eye, { full: true }, { maculaOn: false });
    assert.equal((total.d.match(/M/g) || []).length, 1, 'macula-off total detachment is one disc out to the ora');
    assert.ok(Math.abs(bbox(total.pts).x1 - (F.CX + F.R * F.R_ORA)) < 0.1);
    const ring = region(eye, { full: true }, { maculaOn: true });
    assert.equal((ring.d.match(/M/g) || []).length, 2, 'macula-on total detachment leaves the posterior pole attached');
    assert.equal(attr(ring.shape, 'fill-rule'), 'evenodd');
  }
  // wavy contour lines
  const f = finding('OD', 'rd', { clockFrom: 10, clockTo: 1 }, { attrs: { maculaOn: true } });
  assert.ok(tags(part(group(render('OD', [f]), f.id), 'ch-body'), 'path').length >= 3, 'outline plus contour lines');
});

test('retinoschisis: blue outline, no fill, within its clock hours', () => {
  const f = finding('OD', 'retinoschisis', { clockFrom: 7, clockTo: 9, zone: 'equator' });
  const body = part(group(render('OD', [f]), f.id), 'ch-body');
  const shape = tags(body, 'path')[0];
  assert.equal(attr(shape, 'fill'), 'none');
  assert.equal(attr(shape, 'stroke'), CH.ink.blue);
  const b = bbox(pathPoints(attr(shape, 'd')));
  assert.ok(b.x1 < F.CX && b.y0 > F.CY - 20, 'inferotemporal-to-temporal for OD: left, and not above the horizontal');
  pathPoints(attr(shape, 'd')).forEach(p => assert.ok(Math.hypot(p.x - F.CX, p.y - F.CY) > F.R * F.R_EQ - 0.6, 'not posterior to the equator that was said'));
});

test('arc lesions follow the circumference between their clock hours', () => {
  for (const type of ['lattice', 'snail_track', 'wwop', 'cobblestone', 'laser_scars', 'giant_tear', 'demarcation_line', 'buckle']) {
    const f = finding('OD', type, { clockFrom: 1, clockTo: 3, zone: 'equator' });
    const svg = render('OD', [f]);
    const b = where(svg, f.id);
    assert.ok(b.x0 > F.CX - 8 && b.y1 < F.CY + 12, type + ' 1 to 3 lies in the upper-right quadrant');
    assert.ok(b.x1 - b.x0 > 30 && b.y1 - b.y0 > 30, type + ' spans two clock hours');
    const full = finding('OD', type, { full: true, zone: 'equator' });
    const fb = where(render('OD', [full]), full.id);
    assert.ok(Math.abs(fb.cx - F.CX) < 1 && Math.abs(fb.cy - F.CY) < 1 && fb.x1 - fb.x0 > 2 * F.R * F.R_EQ - 2, type + ' 360 is a full circle');
  }
});

test('gas: a horizontal meniscus with the bubble above it, set by attrs.percent', () => {
  const rOra = F.R * F.R_ORA;
  const gas = (eye, attrs) => {
    const f = finding(eye, 'gas', {}, { attrs });
    const svg = render(eye, [f]);
    const g = group(svg, f.id);
    const line = byClass(g, 'ch-meniscus');
    return { g, line, pts: line ? pathPoints(attr(line, 'd')) : null, hatch: byClass(g, 'ch-hatch'), label: (/<text class="ch-tag"[^>]*>([^<]*)</.exec(g) || [])[1] };
  };
  for (const eye of ['OD', 'OS']) {
    const ys = {};
    for (const pc of [20, 50, 70, 90]) {
      const r = gas(eye, { percent: pc });
      assert.equal(r.pts.length, 2);
      assert.equal(r.pts[0].y, r.pts[1].y, pc + '%: the meniscus is horizontal');
      r.pts.forEach(p => assert.ok(Math.hypot(p.x - F.CX, p.y - F.CY) < rOra, pc + '%: the meniscus stays inside the ora circle'));
      assert.ok(Math.abs((r.pts[0].x + r.pts[1].x) / 2 - F.CX) < 0.01, 'centred');
      ys[pc] = r.pts[0].y;
      assert.equal(r.label, 'gas ' + pc + '%');
      assert.equal(attr(r.line, 'stroke'), CH.ink.blue);
      // hatching is light blue and entirely above the meniscus, inside the ora
      assert.equal(attr(r.hatch, 'stroke'), CH.ink.blue);
      assert.ok(num(r.hatch, 'stroke-opacity') < 0.5 && num(r.hatch, 'stroke-width') < 1, 'light');
      const hp = pathPoints(attr(r.hatch, 'd'));
      assert.ok(hp.length >= 6);
      hp.forEach(p => {
        assert.ok(p.y <= ys[pc] + 0.02, pc + '%: hatching is above the meniscus');
        assert.ok(Math.hypot(p.x - F.CX, p.y - F.CY) < rOra, pc + '%: hatching is inside the ora');
      });
    }
    assert.ok(ys[20] < ys[50] && ys[50] < ys[70] && ys[70] < ys[90], 'more gas, lower meniscus');
    assert.ok(ys[20] < F.CY - 0.5 * rOra, '20% is near the top');
    assert.ok(Math.abs(ys[50] - F.CY) < 1, '50% is across the middle');
    assert.ok(ys[90] > F.CY + 0.7 * rOra, '90% is near the bottom');
    // 100%: the whole cavity, meniscus at the very bottom
    const fullFill = gas(eye, { percent: 100 });
    assert.equal(fullFill.label, 'gas 100%');
    const hb = bbox(pathPoints(attr(fullFill.hatch, 'd')));
    assert.ok(hb.y1 > F.CY + 0.85 * rOra && hb.y0 < F.CY - 0.85 * rOra, 'hatching fills the cavity');
    // not said: half full, and the label makes no claim
    const dflt = gas(eye, {});
    assert.ok(Math.abs(dflt.pts[0].y - F.CY) < 1, 'default is 50%');
    assert.equal(dflt.label, 'gas');
    assert.ok(attr(dflt.line, 'stroke-dasharray'), 'an unsaid level is drawn dashed');
    assert.equal(attr(gas(eye, { percent: 50 }).line, 'stroke-dasharray'), null);
    // out-of-range values are clamped by the resolver
    assert.equal(gas(eye, { percent: 250 }).label, 'gas 100%');
    assert.equal(gas(eye, { percent: -5 }).label, 'gas 0%');
  }
});

test('gas: the fill drawn is the resolver\'s, so the chart agrees with the legend\'s "fill not stated"', () => {
  for (const eye of ['OD', 'OS']) {
    for (const percent of [undefined, 70, '70%', '70', NaN, null, 0, 100]) {
      const f = finding(eye, 'gas', {}, { attrs: percent === undefined ? {} : { percent } });
      const g = CH.geo.resolveFundus(f);
      const grp = group(render(eye, [f]), f.id);
      const assumed = attr(/^<g[^>]*>/.exec(grp)[0], 'data-assumed').split(',');
      const notSaid = g.assumed.includes('percent');
      assert.equal(assumed.includes('percent'), notSaid, eye + ' ' + JSON.stringify(percent) + ': data-assumed is the resolver\'s');
      const line = byClass(grp, 'ch-meniscus'), label = (/<text class="ch-tag"[^>]*>([^<]*)</.exec(grp) || [])[1];
      // a string is not a said number for the resolver, so it is drawn as the default, dashed and unnumbered
      assert.equal(label, notSaid ? 'gas' : 'gas ' + Math.round(g.percent) + '%', eye + ' ' + JSON.stringify(percent) + ': label');
      if (line) {
        assert.equal(!!attr(line, 'stroke-dasharray'), notSaid, eye + ' ' + JSON.stringify(percent) + ': dashed only when the fill was not said');
        const y = pathPoints(attr(line, 'd'))[0].y, rB = F.R * F.R_ORA - 4.5;
        assert.ok(Math.abs(y - (F.CY - rB + (2 * rB * Math.max(2, g.percent)) / 100)) < 0.05, eye + ' ' + JSON.stringify(percent) + ': the level is the resolver\'s ' + g.percent + '%');
      }
    }
  }
});

test('oil: a thin blue double outline just inside the ora, labelled', () => {
  for (const eye of ['OD', 'OS']) {
    const f = finding(eye, 'oil', {});
    const g = group(render(eye, [f]), f.id);
    const body = part(g, 'ch-body');
    const rings = tags(body, 'circle');
    assert.equal(rings.length, 2, 'double outline');
    rings.forEach(c => {
      assert.equal(attr(c, 'stroke'), CH.ink.blue);
      assert.equal(attr(c, 'fill'), 'none');
      assert.ok(num(c, 'stroke-width') <= 1, 'thin');
      assert.equal(num(c, 'cx'), F.CX);
      assert.equal(num(c, 'cy'), F.CY);
      assert.ok(num(c, 'r') < F.R * F.R_ORA - 3 && num(c, 'r') > F.R * F.R_ORA - 12, 'just inside the ora (r=' + attr(c, 'r') + ')');
    });
    assert.match(body, /<text class="ch-tag"[^>]*>oil<\/text>/);
  }
});

test('tamponade and wide lesions are drawn under small lesions', () => {
  const tear = finding('OD', 'horseshoe_tear', { clock: 12, zone: 'ant_equator' });
  const fsAll = [tear, finding('OD', 'gas', {}, { attrs: { percent: 80 } }), finding('OD', 'oil', {}), finding('OD', 'rd', { clockFrom: 10, clockTo: 2 }), finding('OD', 'prp', {}), finding('OD', 'lattice', { clockFrom: 1, clockTo: 2 })];
  const order = drawnIds(render('OD', fsAll));
  assert.equal(order[order.length - 1], tear.id, 'the tear is drawn last, on top');
  assert.ok(order.indexOf(fsAll[5].id) > Math.max(...[1, 2, 3, 4].map(i => order.indexOf(fsAll[i].id))), 'lattice is above gas, oil, detachment and PRP');
  // whatever the record order, the tamponade is underneath and the smaller of two regions is on top,
  // so a click lands on the most specific thing under the pointer
  const gas = finding('OS', 'gas', {}, { attrs: { percent: 90 } }), total = finding('OS', 'rd', { full: true }, { attrs: { maculaOn: false } });
  const small = finding('OS', 'rd', { clockFrom: 1, clockTo: 2, zone: 'equator' }), hole = finding('OS', 'atrophic_hole', { clock: 1.5, zone: 'ant_equator' });
  for (const list of [[gas, total, small, hole], [hole, small, total, gas], [small, gas, hole, total]]) {
    assert.deepEqual(drawnIds(render('OS', list)), [gas.id, total.id, small.id, hole.id]);
  }
});

test('PRP covers the mid-periphery and spares the macula and disc', () => {
  for (const eye of ['OD', 'OS']) {
    const f = finding(eye, 'prp', {});
    const body = part(group(render(eye, [f]), f.id), 'ch-body');
    const dots = pathPoints(attr(tags(body, 'path')[0], 'd')).filter((p, i) => i % 2 === 0);
    assert.ok(dots.length > 150, 'many scars (' + dots.length + ')');
    const d = CH.geo.discCenter(eye), disc = CH.geo.fundusPx(d.x, d.y);
    const rs = dots.map(p => Math.hypot(p.x - F.CX, p.y - F.CY) / F.R);
    assert.ok(Math.min(...rs) > 0.27, 'none inside the arcades (macula spared)');
    assert.ok(Math.max(...rs) > F.R_EQ && Math.max(...rs) < F.R_ORA, 'reaches beyond the equator, short of the ora');
    dots.forEach(p => assert.ok(Math.hypot(p.x - disc.x, p.y - disc.y) > F.DISC_RY * F.R + 4, 'disc spared'));
    // all four quadrants are treated
    [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([sx, sy]) => assert.ok(dots.some(p => Math.sign(p.x - F.CX) === sx && Math.sign(p.y - F.CY) === sy)));
  }
});

test('a spoken count ("a few", "numerous") changes how many haemorrhages or dots are drawn', () => {
  // Review finding: the parser keeps count as the word that was said, and the renderer read only
  // numbers, so "a few blot haemorrhages" and "numerous blot haemorrhages" drew the same cluster.
  const marks = (type, count) => {
    const f = finding('OD', type, { clock: 8, zone: 'mid_periphery' }, { id: 'k', attrs: count === undefined ? {} : { count } });
    const body = part(group(render('OD', [f]), 'k'), 'ch-body');
    return type === 'dot_blot' ? tags(body, 'circle').length : (body.match(/h0\.01/g) || []).length;
  };
  for (const type of ['dot_blot', 'microaneurysms', 'exudates', 'drusen']) {
    const dflt = marks(type);
    assert.equal(marks(type, 'single'), 1, type + ': single');
    assert.equal(marks(type, 'few'), 3, type + ': few');
    assert.equal(marks(type, 'a few'), 3, type + ': "a few"');
    assert.equal(marks(type, 'several'), 5, type + ': several');
    assert.ok(marks(type, 'numerous') > dflt, type + ': numerous draws more than the default (' + marks(type, 'numerous') + ' vs ' + dflt + ')');
    assert.ok(marks(type, 'numerous') >= 12, type + ': numerous is at least a dozen');
    assert.equal(marks(type, 4), 4, type + ': a number is drawn as said');
    assert.equal(marks(type, '4'), 4, type + ': a numeric string is drawn as said');
    for (const junk of ['lots and lots', '', 0, -2, NaN, null, {}, []]) assert.equal(marks(type, junk), dflt, type + ': ' + JSON.stringify(junk) + ' falls back to the default');
  }
  assert.equal(marks('dot_blot', 99), 14, 'a huge count is capped');
});

test('a dense vitreous haemorrhage is shaded darker than a mild one; vitreous opacities thicken with the grade', () => {
  // Review finding: severity was dropped, so "dense VH" (no view, needs a B-scan) drew like "trace VH".
  const body = (type, attrs) => {
    const f = finding('OD', type, {}, { id: 'v', attrs: attrs || {} });
    return part(group(render('OD', [f]), 'v'), 'ch-body');
  };
  const cloudOp = b => Math.max(...tags(b, 'path').filter(t => attr(t, 'fill') !== 'none').map(t => num(t, 'fill-opacity')));
  const dotsN = b => (b.match(/h0\.01/g) || []).length;
  const plain = cloudOp(body('vitreous_heme'));
  assert.ok(cloudOp(body('vitreous_heme', { severity: 'dense' })) > plain * 1.4, 'dense is darker than unstated');
  assert.ok(cloudOp(body('vitreous_heme', { severity: 'trace' })) < plain * 0.7, 'trace is paler than unstated');
  assert.ok(cloudOp(body('vitreous_heme', { severity: 'mild' })) < cloudOp(body('vitreous_heme', { severity: 'severe' })), 'mild is paler than severe');
  assert.ok(cloudOp(body('vitreous_heme', { grade: '3+' })) > plain, 'a grade such as 3+ counts too');
  assert.ok(Math.abs(cloudOp(body('vitreous_heme', { severity: 'moderate' })) / plain - 1) <= 0.15, 'moderate is about the unstated default');
  for (const junk of ['', 'zzz', 0, NaN, null, {}]) assert.equal(cloudOp(body('vitreous_heme', { severity: junk })), plain, JSON.stringify(junk) + ' leaves the default');
  for (const type of ['floaters', 'asteroid', 'vitreous_pigment']) {
    assert.ok(dotsN(body(type, { severity: 'dense' })) > dotsN(body(type)), type + ': dense has more opacities');
    assert.ok(dotsN(body(type, { severity: 'trace' })) < dotsN(body(type)), type + ': trace has fewer');
  }
});

test('pigmented lattice carries black pigment flecks inside its blue hatching; plain lattice has none', () => {
  const black = CH.ink.black;
  for (const eye of ['OD', 'OS']) {
    for (const loc of [{ clockFrom: 10, clockTo: 12, zone: 'ant_equator' }, { clock: 4 }, { full: true, zone: 'equator' }]) {
      const body = pigmented => part(group(render(eye, [finding(eye, 'lattice', loc, { id: 'p', attrs: pigmented ? { pigmented: true } : {} })]), 'p'), 'ch-body');
      const flecks = b => tags(b, 'path').filter(t => attr(t, 'stroke') === black);
      assert.equal(flecks(body(false)).length, 0, eye + ' ' + JSON.stringify(loc) + ': plain lattice is blue only');
      const f = flecks(body(true));
      assert.equal(f.length, 1, eye + ' ' + JSON.stringify(loc) + ': pigmented lattice has black flecks');
      const pts = pathPoints(attr(f[0], 'd'));
      assert.ok(pts.length >= 6, 'several flecks');
      const g = CH.geo.resolveFundus(finding(eye, 'lattice', loc));
      for (const p of pts) {
        const r = Math.hypot(p.x - F.CX, p.y - F.CY) / F.R;
        assert.ok(r >= g.rInner - 0.04 && r <= g.rOuter + 0.04, 'flecks lie inside the band (r ' + r.toFixed(3) + ')');
      }
    }
  }
});

test('dot-blot haemorrhages stay separate blots, by default and when numerous', () => {
  // Review finding: every blot touched another, so a cluster drew as one lumpy blot.
  for (const count of [undefined, 'numerous']) {
    let share = 0, n = 0;
    for (let h = 1; h <= 12; h++) {
      const f = finding('OD', 'dot_blot', { clock: h, zone: 'mid_periphery' }, { id: 'b' + h, attrs: count ? { count } : {} });
      const cs = tags(part(group(render('OD', [f]), 'b' + h), 'ch-body'), 'circle').map(t => ({ x: num(t, 'cx'), y: num(t, 'cy'), r: num(t, 'r') }));
      share += cs.filter((a, i) => cs.some((b, j) => j !== i && Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r)).length / cs.length;
      n++;
    }
    assert.ok(share / n <= 0.5, (count || 'default') + ': on average ' + Math.round((100 * share) / n) + '% of blots touch another');
  }
});

test('preretinal haemorrhage keeps its fluid level horizontal wherever it is', () => {
  for (const h of [2, 5, 8, 11]) {
    const f = finding('OD', 'preretinal_heme', { clock: h, zone: 'arcades' });
    const body = part(group(render('OD', [f]), f.id), 'ch-body');
    assert.ok(!/rotate\(/.test(body), 'not rotated with the clock hour');
    const pts = pathPoints(attr(tags(body, 'path')[0], 'd'));
    assert.equal(pts[0].y, pts[1].y, 'flat top');
    assert.ok(pts.every(p => p.y >= pts[0].y - 0.01), 'everything else hangs below the level');
  }
});

test('a lesion measured to a point off the chart is brought back onto the paper', () => {
  for (const eye of ['OD', 'OS']) {
    // The resolver clamps such a point itself; the renderer must still cope if it ever did not.
    const f = finding(eye, 'cr_scar', { clock: 2, ref: { landmark: 'disc', dist: 40, unit: 'DD', dir: 2 } });
    const real = CH.geo.resolveFundus;
    CH.geo.resolveFundus = x => { const g = real(x); if (x === f) { g.x = 1.3; g.y = -1.3; g.r = Math.hypot(g.x, g.y); g.clock = 1.5; } return g; };
    let svg;
    try { svg = render(eye, [f]); } finally { CH.geo.resolveFundus = real; }
    assertClean(svg, 'off-chart point');
    const at = where(svg, f.id);
    assert.ok(Math.hypot(at.cx - F.CX, at.cy - F.CY) <= F.R + 0.5, 'drawn within the outer circle');
    assert.ok(at.cx > F.CX && at.cy < F.CY, 'still on its own meridian (upper right)');
    assert.ok(at.x0 > 0 && at.x1 < 440 && at.y0 > 0 && at.y1 < 440);
    // and the resolver's own clamp lands it on the paper too
    const at2 = where(render(eye, [f]), f.id);
    assert.ok(Math.hypot(at2.cx - F.CX, at2.cy - F.CY) <= F.R + 0.5 && at2.cx > F.CX && at2.cy < F.CY);
  }
});

test('the number callout names its finding (data-for), so a click on the number selects it', () => {
  const a = finding('OD', 'horseshoe_tear', { clock: 1 }, { id: 'x"y' }), b = finding('OD', 'rd', { clockFrom: 4, clockTo: 7 });
  const svg = render('OD', [a, b]);
  assert.ok(group(svg, 'x&quot;y').includes('<g class="ch-num" data-for="x&quot;y">'));
  assert.ok(group(svg, b.id).includes('<g class="ch-num" data-for="' + b.id + '">'));
  for (const m of svg.matchAll(/<g class="ch-num"([^>]*)>/g)) assert.match(m[1], /^ data-for="[^"]+"$/);
});

test('PRP keeps a said extent: "PRP from 4 to 8" scars only the inferior retina', () => {
  for (const eye of ['OD', 'OS']) {
    const f = finding(eye, 'prp', { clockFrom: 4, clockTo: 8 });
    const g = CH.geo.resolveFundus(f);
    assert.equal(g.from, 4); assert.equal(g.span, 4);
    const body = part(group(render(eye, [f]), f.id), 'ch-body');
    const dots = pathPoints(attr(tags(body, 'path')[0], 'd')).filter((p, i) => i % 2 === 0);
    assert.ok(dots.length > 40, 'a sector of scars (' + dots.length + ')');
    dots.forEach(p => {
      const h = CH.geo.pointClock(p.x - F.CX, p.y - F.CY);
      assert.ok(CH.geo.span(4, h) <= 4.05, eye + ': a scar at ' + h.toFixed(2) + ' is outside 4 to 8');
      assert.ok(p.y > F.CY, 'inferior');
    });
    // the extent is read clockwise: 8 to 4 is the superior retina
    const sup = finding(eye, 'prp', { clockFrom: 8, clockTo: 4 });
    const ds = pathPoints(attr(tags(part(group(render(eye, [sup]), sup.id), 'ch-body'), 'path')[0], 'd')).filter((p, i) => i % 2 === 0);
    assert.ok(ds.length > 100 && ds.every(p => CH.geo.span(8, CH.geo.pointClock(p.x - F.CX, p.y - F.CY)) <= 8.05));
    assert.ok(ds.some(p => p.y < F.CY - 0.5 * F.R));
  }
});

test('sector lesions have a smooth dome: deepest on the middle meridian, rising to the ora at both ends', () => {
  const rO = F.R * F.R_ORA;
  for (const eye of ['OD', 'OS']) {
    // the last one is a narrow, deep lobe: its sides lean apart, so only its apex and depth are checked
    for (const [type, from, to, zone, lobe] of [['rd', 4, 8, 'post_equator'], ['rd', 10, 1, 'equator'], ['retinoschisis', 7, 9, 'equator'], ['rd', 2, 11, 'mid_periphery'], ['rd', 12.5, 1.5, 'equator', true]]) {
      const f = finding(eye, type, { clockFrom: from, clockTo: to, zone }, { attrs: { maculaOn: true } });
      const g = CH.geo.resolveFundus(f), rIn = g.rInner * F.R;
      const shape = tags(part(group(render(eye, [f]), f.id), 'ch-body'), 'path')[0];
      const pts = pathPoints(attr(shape, 'd'));
      const rad = p => Math.hypot(p.x - F.CX, p.y - F.CY);
      const hour = p => CH.geo.pointClock(p.x - F.CX, p.y - F.CY);
      // the posterior border: points short of the ora, keyed by how far they are from the middle meridian
      const mid = CH.geo.mid(from, to);
      const border = pts.filter(p => rad(p) < rO - 1).map(p => ({ d: Math.abs(CH.geo.span(mid, hour(p)) > 6 ? 12 - CH.geo.span(mid, hour(p)) : CH.geo.span(mid, hour(p))), r: rad(p) })).sort((a, b) => a.d - b.d);
      const what = eye + ' ' + type + ' ' + from + ' to ' + to;
      assert.ok(border.length > 6, what + ': a sampled border');
      assert.ok(Math.abs(border[0].r - rIn) < 2.5, what + ': the apex touches rIn (' + border[0].r.toFixed(1) + ' vs ' + rIn.toFixed(1) + ')');
      border.forEach(b => assert.ok(b.r >= rIn - 0.6, what + ': never inside rIn'));
      // monotonic: further from the middle, further from the fovea (within sampling tolerance)
      if (!lobe) for (let i = 1; i < border.length; i++) assert.ok(border[i].r >= border[i - 1].r - 1.2, what + ': the border rises steadily toward the ends');
      pts.forEach(p => assert.ok(rad(p) <= rO + 0.6, what + ': never beyond the ora'));
      // (a narrow lobe may bulge a little past its meridians; an end point rounded to 3.99 reads as 11.99 hours past 4)
      pts.forEach(p => assert.ok(CH.geo.span(from, hour(p)) <= CH.geo.span(from, to) + 0.45 || CH.geo.span(hour(p), from) <= 0.45, what + ': stays close to its clock hours'));
    }
  }
});

/* ── Review fixes (reconciled with the current resolver) ────────────────── */
test('TRD is a band between the resolver\'s rInner and rOuter, with concave borders, not a sector to the ora', () => {
  const rad = p => Math.hypot(p.x - F.CX, p.y - F.CY);
  const hour = p => CH.geo.pointClock(p.x - F.CX, p.y - F.CY);
  for (const eye of ['OD', 'OS']) {
    for (const [from, to, zone] of [[10, 12, 'arcades'], [4, 6, 'arcades'], [1, 2, 'mid_periphery'], [7, 10, 'posterior_pole']]) {
      const f = finding(eye, 'trd', { clockFrom: from, clockTo: to, zone });
      const g = CH.geo.resolveFundus(f), rI = g.rInner * F.R, rO = g.rOuter * F.R;
      assert.ok(g.rOuter < F.R_ORA, 'the resolver keeps a TRD short of the ora');
      const what = eye + ' TRD ' + from + ' to ' + to + ' ' + zone;
      const shape = tags(part(group(render(eye, [f]), f.id), 'ch-body'), 'path')[0];
      assert.equal(attr(shape, 'fill'), CH.ink.blue, what + ': blue');
      assert.equal(attr(shape, 'stroke'), CH.ink.blue, what + ': blue outline');
      const pts = pathPoints(attr(shape, 'd'));
      pts.forEach(p => assert.ok(rad(p) >= rI - 0.6 && rad(p) <= rO + 0.6, what + ': within rInner..rOuter (' + rad(p).toFixed(1) + ')'));
      assert.ok(Math.max(...pts.map(rad)) < F.R * F.R_ORA - 10, what + ': does not reach the ora');
      assert.ok(!inPolygon({ x: F.CX, y: F.CY }, pts), what + ': the fovea is not inside');
      const span = CH.geo.span(from, to);
      pts.forEach(p => assert.ok(CH.geo.span(from, hour(p)) <= span + 0.02 || CH.geo.span(hour(p), from) <= 0.02, what + ': within its clock hours'));
      // both ends are full-thickness edges on the said meridians, not points
      for (const h of [from, to]) {
        const end = pts.filter(p => Math.min(CH.geo.span(h, hour(p)), CH.geo.span(hour(p), h)) < 0.02).map(rad);
        assert.ok(end.some(r => Math.abs(r - rO) < 0.6) && end.some(r => Math.abs(r - rI) < 0.6), what + ': the end at ' + h + ' spans rInner to rOuter');
      }
      // concave: on the middle meridian both borders are pulled in toward the middle of the band
      const mid = CH.geo.mid(from, to), off = p => Math.min(CH.geo.span(mid, hour(p)), CH.geo.span(hour(p), mid));
      const nearest = side => pts.filter(side).sort((a, b) => off(a) - off(b))[0];
      const outerMid = nearest(p => rad(p) > (rI + rO) / 2), innerMid = nearest(p => rad(p) < (rI + rO) / 2);
      assert.ok(off(outerMid) < 0.2 && off(innerMid) < 0.2, what + ': sampled near the middle meridian');
      assert.ok(rad(outerMid) < rO - 3 && rad(innerMid) > rI + 3, what + ': concave borders (' + rad(innerMid).toFixed(1) + '..' + rad(outerMid).toFixed(1) + ' within ' + rI.toFixed(1) + '..' + rO.toFixed(1) + ')');
    }
    // with no zone said the location is flagged; 360 is a ring at its own radius; an RD still reaches the ora
    const bare = finding(eye, 'trd', { clock: 3 });
    const gb = group(render(eye, [bare]), bare.id);
    assert.ok(byClass(gb, 'ch-assumed'), 'TRD with only a clock carries the assumed cue');
    const cue = bbox(pathPoints(attr(byClass(gb, 'ch-assumed'), 'd'))), body = bbox(pathPoints(attr(tags(part(gb, 'ch-body'), 'path')[0], 'd')));
    assert.ok(cue.x0 < body.x0 && cue.x1 > body.x1 && cue.y0 < body.y0 && cue.y1 > body.y1, 'the cue surrounds the band');
    const ring = finding(eye, 'trd', { full: true, zone: 'arcades' });
    const rg = CH.geo.resolveFundus(ring), rs = tags(part(group(render(eye, [ring]), ring.id), 'ch-body'), 'path')[0];
    assert.equal((attr(rs, 'd').match(/M/g) || []).length, 2, '360 TRD is a ring');
    const rr = pathPoints(attr(rs, 'd')).map(rad);
    assert.ok(Math.abs(Math.min(...rr) - rg.rInner * F.R) < 0.6 && Math.abs(Math.max(...rr) - rg.rOuter * F.R) < 0.6, '360 TRD ring is rInner to rOuter');
    const rd = finding(eye, 'rd', { clockFrom: 10, clockTo: 12, zone: 'arcades' });
    const rdPts = pathPoints(attr(tags(part(group(render(eye, [rd]), rd.id), 'ch-body'), 'path')[0], 'd'));
    assert.ok(Math.abs(Math.max(...rdPts.map(rad)) - F.R * F.R_ORA) < 0.6, 'a rhegmatogenous detachment still runs to the ora');
  }
});

/** Every page coordinate a finding draws, other than its number and its local-frame glyph parts. */
function drawnBox(g) {
  const markup = g.replace(/<g class="ch-num"[\s\S]*?<\/g>/g, '').replace(/<g transform="[^"]*">[\s\S]*?<\/g>/g, '');
  const pts = [];
  for (const m of markup.matchAll(/\sd="([^"]*)"/g)) pts.push(...pathPoints(m[1]));
  for (const t of tags(markup, 'circle').concat(tags(markup, 'ellipse'))) {
    const rx = attr(t, 'r') != null ? num(t, 'r') : num(t, 'rx'), ry = attr(t, 'r') != null ? num(t, 'r') : num(t, 'ry');
    pts.push({ x: num(t, 'cx') - rx, y: num(t, 'cy') - ry }, { x: num(t, 'cx') + rx, y: num(t, 'cy') + ry });
  }
  return bbox(pts);
}

test('a large lesion near the edge stays on the paper, halo and laser ring included', () => {
  const [vx, vy, vw, vh] = F.VIEWBOX;
  const points = FUNDUS_TYPES.filter(t => CH.lesions[t].geom === 'point' || CH.lesions[t].geom === 'global');
  for (const eye of ['OD', 'OS']) {
    for (const type of points) {
      for (const zone of ['ora', 'pars_plana']) {
        for (const h of [12, 1.5, 3, 4.5, 6, 7.5, 9, 10.5]) {
          for (const w of [6, 12]) {
            const f = finding(eye, type, { clock: h, zone }, { size: { w, h: null, unit: 'DD' }, attrs: { status: 'sealed', srf: true } });
            const svg = render(eye, [f], { selectedId: f.id });
            const g = group(svg, f.id);
            if (!g) continue;
            const b = drawnBox(g), halo = 3.3;     // half the halo's stroke width
            const what = eye + ' ' + type + ' ' + w + ' DD at ' + h + ' ' + zone;
            assert.ok(b.x0 - halo >= vx + 1 && b.y0 - halo >= vy + 1 && b.x1 + halo <= vx + vw - 1 && b.y1 + halo <= vy + vh - 1, what + ': on the paper ' + JSON.stringify(b));
          }
        }
      }
    }
  }
  // and a lesion with room keeps the size that was said
  const m = finding('OD', 'melanoma', { clock: 9, zone: 'mid_periphery' }, { size: { w: 4, h: null, unit: 'DD' } });
  const el = tags(part(group(render('OD', [m]), m.id), 'ch-body'), 'ellipse')[0];
  assert.ok(Math.abs(num(el, 'rx') - 2 * F.DD * F.R) < 0.05, 'a 4 DD mass in the mid-periphery is drawn 4 DD wide');
});

test('the number callout is a circle for one or two digits and a pill when the text is wider', () => {
  const shapeOf = label => {
    const f = finding('OD', 'atrophic_hole', { clock: 2, zone: 'equator' }, { id: 'cw' });
    const n = part(group(render('OD', [f], { labels: { cw: label } }), 'cw'), 'ch-num');
    const c = tags(n, 'circle')[0], r = tags(n, 'rect')[0];
    return c ? { k: 'circle', w: 2 * num(c, 'r') } : { k: 'rect', w: num(r, 'width') };
  };
  for (const l of ['7', '12', '99', '2a']) assert.equal(shapeOf(l).k, 'circle', l);
  // two bold capitals fill a 12.8 px circle edge to edge, so they get a pill (seen in the harness)
  const rd = shapeOf('RD');
  assert.equal(rd.k, 'rect', 'RD does not touch the ring of a circle');
  assert.ok(rd.w >= 16, 'RD pill is wide enough (' + rd.w + ')');
  const half = shapeOf('9½');
  assert.equal(half.k, 'rect', 'a wide two-character label does not overflow a circle');
  assert.ok(half.w >= 18, '9½ pill is wide enough (' + half.w + ')');
  assert.ok(shapeOf('label').w > shapeOf('lab').w, 'wider text, wider pill');
  assert.ok(shapeOf('a very long label indeed').w <= 60, 'long labels are truncated and capped');
});

test('only findings with chart "fundus" are drawn and numbered, as the app lists them', () => {
  const a = finding('OD', 'atrophic_hole', { clock: 2 }), b = finding('OD', 'atrophic_hole', { clock: 4 });
  const noChart = { id: 'nc', eye: 'OD', type: 'atrophic_hole', loc: { clock: 6 } };
  const svg = render('OD', [a, noChart, b]);
  assert.deepEqual(drawnIds(svg).sort(), [a.id, b.id].sort());
  assert.equal(callout(svg, b.id).label, '2', 'numbered among this chart\'s findings only');
});

test('data-assumed and the dashed cue follow the resolver for every type (fixedZone, macula status, full)', () => {
  for (const eye of ['OD', 'OS']) {
    for (const type of FUNDUS_TYPES) {
      for (const loc of [{ clock: 5 }, {}, { clockFrom: 1, clockTo: 3 }, { full: true }]) {
        const f = finding(eye, type, loc);
        const g = CH.geo.resolveFundus(f), grp = group(render(eye, [f]), f.id);
        if (!g.placed) { assert.equal(grp, null); continue; }
        assert.equal(attr(/^<g[^>]*>/.exec(grp)[0], 'data-assumed'), g.assumed.join(','), eye + ' ' + type + ' ' + JSON.stringify(loc));
        const where = g.assumed.includes('zone') || g.assumed.includes('clock');
        const cue = byClass(grp, 'ch-assumed');
        // a sector's own cue is drawn only along its posterior border; full rings and tamponade have none
        if (!where) assert.equal(cue, null, eye + ' ' + type + ' ' + JSON.stringify(loc) + ': no cue when the location was said or is fixed by anatomy');
        else if (!g.full && CH.lesions[type].geom !== 'global') assert.ok(cue, eye + ' ' + type + ' ' + JSON.stringify(loc) + ': cue');
      }
    }
  }
  // lesions whose zone is fixed by anatomy carry no cue with only a clock said
  for (const type of ['buckle', 'cobblestone', 'wwop', 'dialysis']) {
    const f = finding('OD', type, { clock: 7 });
    assert.equal(byClass(group(render('OD', [f]), f.id), 'ch-assumed'), null, type);
  }
  // a detachment whose macula status is said is placed by it, so it carries no cue
  for (const maculaOn of [true, false]) {
    const f = finding('OS', 'rd', { clockFrom: 2, clockTo: 5 }, { attrs: { maculaOn } });
    assert.equal(byClass(group(render('OS', [f]), f.id), 'ch-assumed'), null, 'maculaOn ' + maculaOn);
  }
});
