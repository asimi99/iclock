/* EyeClock — tests for the anterior-segment renderer (CH.anterior).
 * Run with:  node --test tests/render-anterior.test.js
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

require('../js/catalog.js');
require('../js/anterior.js');
const CH = globalThis.CH;
const A = CH.ANTERIOR;
const W = A.VIEWBOX[2], H = A.VIEWBOX[3];

const BAD = /NaN|undefined|null|Infinity/;
const TYPES = Object.keys(CH.lesions).filter(k => CH.lesions[k].chart === 'anterior');
const EYES = ['OD', 'OS'];

/* ── helpers ──────────────────────────────────────────────────────────────── */
let seq = 0;
function mk(eye, type, loc, extra) {
  seq += 1;
  return Object.assign({ id: 't' + seq, eye, chart: 'anterior', type, loc: loc || {}, size: null, attrs: {}, note: '', text: '', assumed: [] }, extra || {});
}
function render(eye, findings, more) {
  return CH.anterior.svg(Object.assign({ eye, findings, exam: undefined, selectedId: null, labels: undefined }, more || {}));
}
/** The whole <g>…</g> that starts at index `start`. */
function sliceGroup(svg, start) {
  const re = /<g\b|<\/g>/g;
  re.lastIndex = start;
  let depth = 0, m;
  while ((m = re.exec(svg))) {
    if (m[0] === '</g>') { depth -= 1; if (depth === 0) return svg.slice(start, re.lastIndex); }
    else depth += 1;
  }
  throw new Error('unbalanced <g> at ' + start);
}
function groupOf(svg, id) {
  const i = svg.indexOf('<g class="ch-f" data-id="' + id + '"');
  return i < 0 ? null : sliceGroup(svg, i);
}
function part(markup, cls) {
  const i = markup.indexOf('<g class="' + cls + '"');
  return i < 0 ? null : sliceGroup(markup, i);
}
/** The number callout of a finding: exactly one, in the top layer of numbers, naming its finding.
 *  null when the finding is not drawn (then it has no callout either). */
function numberOf(svg, id) {
  const tag = '<g class="ch-num" data-for="' + id + '">';
  const count = svg.split(tag).length - 1;
  if (!groupOf(svg, id)) { assert.equal(count, 0, id + ': a callout without its finding'); return null; }
  assert.equal(count, 1, id + ': one callout per drawn finding');
  const layer = part(svg, 'ch-nums');
  assert.ok(layer && layer.includes(tag), id + ': the callout is in the numbers layer');
  assert.ok(!groupOf(svg, id).includes('class="ch-num"'), id + ': and not inside the finding group');
  return sliceGroup(svg, svg.indexOf(tag));
}
function groups(svg) {
  const out = [];
  const re = /<g class="ch-f" /g;
  let m;
  while ((m = re.exec(svg))) out.push(sliceGroup(svg, m.index));
  return out;
}
function attr(tag, name) {
  const m = new RegExp('(?:^|\\s)' + name + '="([^"]*)"').exec(tag);
  return m ? m[1] : null;
}
function tags(markup, name) { return markup.match(new RegExp('<' + name + '\\b[^>]*>', 'g')) || []; }
/** Points along a circular SVG arc from p0 to p1 (endpoint parameterisation, rx = ry = r). */
function arcSamples(p0, r, large, sweep, p1) {
  const dx = (p0[0] - p1[0]) / 2, dy = (p0[1] - p1[1]) / 2, d2 = dx * dx + dy * dy;
  if (d2 < 1e-9 || !(r > 0)) return [];
  const rr = Math.max(r, Math.sqrt(d2));
  const k = Math.sqrt(Math.max(0, rr * rr - d2) / d2) * (large === sweep ? -1 : 1);
  const cx = (p0[0] + p1[0]) / 2 + k * dy, cy = (p0[1] + p1[1]) / 2 - k * dx;
  const a0 = Math.atan2(p0[1] - cy, p0[0] - cx);
  let da = Math.atan2(p1[1] - cy, p1[0] - cx) - a0;
  if (sweep && da < 0) da += Math.PI * 2;
  if (!sweep && da > 0) da -= Math.PI * 2;
  const out = [];
  for (let i = 1; i < 24; i++) out.push([cx + rr * Math.cos(a0 + (da * i) / 24), cy + rr * Math.sin(a0 + (da * i) / 24)]);
  return out;
}
/** Points of an absolute-command path (the renderer only emits M L C Q A Z); arcs are sampled. */
function pathPoints(d) {
  const out = [];
  const re = /([MLCQAZ])([^MLCQAZ]*)/g;
  let m, cur = null;
  while ((m = re.exec(d))) {
    const nums = (m[2].match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
    if (m[1] === 'A') {
      for (let i = 0; i + 6 < nums.length; i += 7) {
        const end = [nums[i + 5], nums[i + 6]];
        if (cur) arcSamples(cur, nums[i], nums[i + 3], nums[i + 4], end).forEach(p => out.push(p));
        out.push(end);
        cur = end;
      }
    } else {
      for (let i = 0; i + 1 < nums.length; i += 2) { cur = [nums[i], nums[i + 1]]; out.push(cur); }
    }
  }
  return out;
}
/** Every coordinate a piece of markup draws at (paths, circles, ellipses, rects, text). */
function points(markup) {
  const out = [];
  tags(markup, 'path').forEach(t => pathPoints(attr(t, 'd') || '').forEach(p => out.push(p)));
  tags(markup, 'circle').forEach(t => {
    const x = +attr(t, 'cx'), y = +attr(t, 'cy'), r = +attr(t, 'r');
    out.push([x - r, y], [x + r, y], [x, y - r], [x, y + r]);
  });
  tags(markup, 'ellipse').forEach(t => {
    const x = +attr(t, 'cx'), y = +attr(t, 'cy'), rx = +attr(t, 'rx'), ry = +attr(t, 'ry');
    out.push([x - rx, y], [x + rx, y], [x, y - ry], [x, y + ry]);
  });
  tags(markup, 'rect').forEach(t => {
    const x = +attr(t, 'x'), y = +attr(t, 'y');
    out.push([x, y], [x + +attr(t, 'width'), y + +attr(t, 'height')]);
  });
  tags(markup, 'text').forEach(t => out.push([+attr(t, 'x'), +attr(t, 'y')]));
  return out;
}
/** Even-odd point-in-polygon. */
function inPoly(pts, p) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}
function bbox(pts) {
  assert.ok(pts.length > 0, 'nothing drawn');
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const b = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  b.cx = (b.x0 + b.x1) / 2; b.cy = (b.y0 + b.y1) / 2;
  return b;
}
/** Tags open and close in order; attribute values are quoted; nothing is left open. */
function assertWellFormed(svg) {
  const stack = [];
  const re = /<(\/?)([a-zA-Z][\w-]*)((?:\s+[\w:-]+="[^"<]*")*)\s*(\/?)>/g;
  let m, last = 0;
  while ((m = re.exec(svg))) {
    const between = svg.slice(last, m.index);
    assert.ok(!/[<>]/.test(between), 'stray markup near: ' + between.slice(0, 80));
    last = re.lastIndex;
    if (m[1]) assert.equal(stack.pop(), m[2], 'mismatched </' + m[2] + '>');
    else if (!m[4]) stack.push(m[2]);
  }
  assert.ok(!/[<>]/.test(svg.slice(last)), 'stray markup at the end');
  assert.deepEqual(stack, [], 'unclosed tags');
}
function assertClean(svg, what) {
  assert.equal(typeof svg, 'string');
  const m = BAD.exec(svg);
  assert.ok(!m, (what || 'output') + ' contains "' + (m && m[0]) + '" near: ' + (m ? svg.slice(Math.max(0, m.index - 70), m.index + 30) : ''));
  assertWellFormed(svg);
}
function placed(f) { return CH.geo.resolveAnterior(f, A.R_PUPIL).placed !== false; }

/** A few places to try each lesion type. */
const PLACES = [
  { name: 'nothing said', loc: {} },
  { name: '3 o\'clock', loc: { clock: 3 } },
  { name: '7:30 paracentral', loc: { clock: 7.5, zone: 'paracentral' } },
  { name: '10 to 2', loc: { clockFrom: 10, clockTo: 2 } },
  { name: '360', loc: { full: true } },
  { name: '12 o\'clock on the far conjunctiva', loc: { clock: 12, r: A.R_MAX } },
  { name: '1 mm outside the limbus at 5', loc: { clock: 5, ref: { landmark: 'limbus', dist: 1, unit: 'mm', dir: 'outside' } } },
];

/* ── 1. every lesion type renders ─────────────────────────────────────────── */
test('the module exposes the contract', () => {
  assert.equal(CH.anterior.VIEWBOX, '0 0 440 330');
  assert.equal(CH.anterior.VIEWBOX, A.VIEWBOX.join(' '));
  assert.equal(typeof CH.anterior.svg, 'function');
  assert.ok(TYPES.length >= 30, 'catalogue has the anterior lesions');
});

test('the renderer has a glyph for every anterior glyph key in the catalogue', () => {
  const keys = Array.from(new Set(TYPES.map(t => CH.lesions[t].glyph))).sort();
  keys.forEach(k => assert.ok(CH.anterior.GLYPHS.includes(k), 'no glyph for "' + k + '"'));
});

test('every anterior lesion type renders cleanly for OD and OS at several locations', () => {
  let drawn = 0;
  for (const type of TYPES) {
    for (const eye of EYES) {
      for (const place of PLACES) {
        const f = mk(eye, type, place.loc);
        const what = type + ' ' + eye + ' ' + place.name;
        const svg = render(eye, [f]);
        assertClean(svg, what);
        const g = groupOf(svg, f.id);
        if (!placed(f)) { assert.equal(g, null, what + ': unplaced but drawn'); continue; }
        drawn += 1;
        assert.ok(g, what + ': placed but not drawn');
        assert.equal(groups(svg).length, 1, what);
        assert.equal(attr(g, 'data-type'), type, what);
        assert.ok(!g.includes('ch-fallback'), what + ': fell back to the labelled outline');
        const body = part(g, 'ch-body');
        assert.ok(body && /<(path|circle|ellipse)\b/.test(body), what + ': empty body');
        const b = bbox(points(body));
        assert.ok(b.x1 - b.x0 >= 2 || b.y1 - b.y0 >= 2, what + ': body is a speck');
        assert.ok(numberOf(svg, f.id), what + ': no number callout');
      }
    }
  }
  assert.ok(drawn > TYPES.length * 2 * 4, 'most combinations were actually drawn (' + drawn + ')');
});

test('every type is drawn when it is given a clock, a size and a status', () => {
  for (const eye of EYES) {
    const fs = TYPES.map((type, i) => mk(eye, type, { clock: (i % 12) + 1 }, {
      size: { w: 1 + (i % 4), h: i % 3 ? null : 2, unit: 'mm' },
      attrs: { status: ['sealed', 'resolved', 'stable', 'worse'][i % 4], count: i % 5 },
    }));
    const svg = render(eye, fs, { selectedId: fs[3].id });
    assertClean(svg, 'all types ' + eye);
    assert.equal(groups(svg).length, TYPES.length);
    fs.forEach(f => assert.ok(groupOf(svg, f.id), f.type + ' missing'));
    // a glyph that throws is replaced by the labelled outline, which would hide the bug: never for a catalogue type
    fs.forEach(f => assert.ok(!groupOf(svg, f.id).includes('ch-fallback'), f.type + ' fell back to the labelled outline'));
  }
});

test('size extremes stay clean and on the paper', () => {
  const sizes = [null, { w: 0, unit: 'mm' }, { w: 0.01, h: 0.01, unit: 'mm' }, { w: 30, h: 30, unit: 'mm' }, { w: 12, unit: 'ch' }, { w: 0.2, h: 9, unit: 'ch' }, { w: -4, unit: 'mm' }];
  for (const type of TYPES) {
    for (const size of sizes) {
      const f = mk('OS', type, { clock: 8 }, { size });
      const svg = render('OS', [f]);
      assertClean(svg, type + ' size ' + JSON.stringify(size));
      const g = groupOf(svg, f.id);
      if (!g) continue;
      const hit = tags(g, 'circle').concat(tags(g, 'path')).filter(t => attr(t, 'class') === 'ch-hit');
      assert.equal(hit.length, 1, type);
    }
  }
});

/* ── 2. laterality ────────────────────────────────────────────────────────── */
test('LATERALITY: a default pterygium is on the right half for OD and the left half for OS', () => {
  const od = mk('OD', 'pterygium', {}), os = mk('OS', 'pterygium', {});
  const gOD = groupOf(render('OD', [od]), od.id), gOS = groupOf(render('OS', [os]), os.id);
  assert.ok(gOD && gOS, 'both drawn');
  const bOD = bbox(points(part(gOD, 'ch-body'))), bOS = bbox(points(part(gOS, 'ch-body')));
  // the whole wedge, apex included, is on the nasal side of the corneal centre
  assert.ok(bOD.x0 > A.CX, 'OD pterygium lies right of centre (x0=' + bOD.x0 + ')');
  assert.ok(bOS.x1 < A.CX, 'OS pterygium lies left of centre (x1=' + bOS.x1 + ')');
  assert.ok(+attr(gOD, 'data-cx') > A.CX && +attr(gOS, 'data-cx') < A.CX, 'anchors agree');
  // and the two are mirror images in position
  assert.ok(Math.abs((bOD.cx - A.CX) + (bOS.cx - A.CX)) < 1.5, 'mirrored about the vertical midline');
  assert.ok(Math.abs(bOD.cy - A.CY) < 3 && Math.abs(bOS.cy - A.CY) < 3, 'on the horizontal meridian');
  // base on the conjunctiva, apex on the cornea
  const limbus = A.R_LIMBUS * A.PX_PER_MM;
  assert.ok(bOD.x0 < A.CX + limbus && bOD.x1 > A.CX + limbus, 'OD wedge crosses the limbus');
  assert.ok(bOS.x1 > A.CX - limbus && bOS.x0 < A.CX - limbus, 'OS wedge crosses the limbus');
  // nothing was said about where, so the cue is there
  assert.match(attr(gOD, 'data-assumed'), /clock/);
  assert.ok(gOD.includes('class="ch-assumed"') && gOS.includes('class="ch-assumed"'));
});

test('LATERALITY: the other nasal-by-default lesion (pinguecula) follows the nose too', () => {
  const od = mk('OD', 'pinguecula', {}), os = mk('OS', 'pinguecula', {});
  assert.ok(bbox(points(part(groupOf(render('OD', [od]), od.id), 'ch-body'))).x0 > A.CX);
  assert.ok(bbox(points(part(groupOf(render('OS', [os]), os.id), 'ch-body'))).x1 < A.CX);
});

test('LATERALITY: a finding at clock 3 is on the right for both eyes, whatever the lesion', () => {
  let checked = 0;
  for (const type of TYPES) {
    const def = CH.lesions[type];
    if (def.geom !== 'point' && def.geom !== 'arc') continue;       // levels and whole-eye signs have no clock
    for (const eye of EYES) {
      const loc = { clock: 3 };
      if (def.zone === 'central') loc.zone = 'paracentral';         // a central lesion has no side
      const f = mk(eye, type, loc);
      const geom = CH.geo.resolveAnterior(f, A.R_PUPIL);
      if (geom.full) continue;                                      // a 360 degree default has no side either
      const g = groupOf(render(eye, [f]), f.id);
      assert.ok(g, type + ' ' + eye + ' drawn');
      const b = bbox(points(part(g, 'ch-body')));
      assert.ok(b.cx > A.CX + 4, type + ' ' + eye + ' at 3 o\'clock is drawn right of centre (cx=' + b.cx.toFixed(1) + ')');
      assert.ok(Math.abs(b.cy - A.CY) < 14, type + ' ' + eye + ' at 3 o\'clock is on the horizontal meridian (cy=' + b.cy.toFixed(1) + ')');
      assert.ok(+attr(g, 'data-cx') > A.CX, type + ' ' + eye + ' anchor right of centre');
      checked += 1;
    }
  }
  assert.ok(checked >= 40, 'checked ' + checked);
});

test('LATERALITY: clock positions are not mirrored between the eyes', () => {
  const expect = { 12: [0, -1], 3: [1, 0], 6: [0, 1], 9: [-1, 0] };
  for (const eye of EYES) {
    for (const h of [12, 3, 6, 9]) {
      const f = mk(eye, 'foreign_body', { clock: h, zone: 'midperipheral' });
      const b = bbox(points(part(groupOf(render(eye, [f]), f.id), 'ch-body')));
      const r = CH.zones.anterior.midperipheral.r * A.PX_PER_MM;
      assert.ok(Math.abs(b.cx - (A.CX + expect[h][0] * r)) < 1.5, eye + ' ' + h + ' x');
      assert.ok(Math.abs(b.cy - (A.CY + expect[h][1] * r)) < 1.5, eye + ' ' + h + ' y');
    }
  }
  // the same finding record drawn as OD and as OS lands in the same place
  const a = mk('OD', 'infiltrate', { clock: 4.5, zone: 'midperipheral' });
  const b = Object.assign({}, a, { eye: 'OS' });
  assert.equal(groupOf(render('OD', [a]), a.id), groupOf(render('OS', [b]), b.id));
});

test('LATERALITY: the N label is right of centre for OD and left of centre for OS', () => {
  const side = (svg, letter) => {
    const m = new RegExp('<text x="([\\d.]+)"[^>]*>' + letter + '</text>').exec(svg);
    assert.ok(m, 'label ' + letter + ' present');
    return +m[1];
  };
  const od = render('OD', []), os = render('OS', []);
  assert.ok(side(od, 'N') > A.CX, 'OD: N on the right');
  assert.ok(side(od, 'T') < A.CX, 'OD: T on the left');
  assert.ok(side(os, 'N') < A.CX, 'OS: N on the left');
  assert.ok(side(os, 'T') > A.CX, 'OS: T on the right');
  // the hooks agree with the letters
  assert.ok(+attr(tags(od, 'text').find(t => attr(t, 'data-side') === 'nasal'), 'x') > A.CX);
  assert.ok(+attr(tags(os, 'text').find(t => attr(t, 'data-side') === 'nasal'), 'x') < A.CX);
  // the caruncle is drawn at the nasal canthus
  assert.ok(+attr(tags(od, 'ellipse').find(t => attr(t, 'class') === 'ch-caruncle'), 'cx') > A.CX);
  assert.ok(+attr(tags(os, 'ellipse').find(t => attr(t, 'class') === 'ch-caruncle'), 'cx') < A.CX);
  // and the eye is named
  assert.match(od, />OD<\/text>/); assert.match(os, />OS<\/text>/);
  assert.ok(!/>OS<\/text>/.test(od) && !/>OD<\/text>/.test(os));
});

test('LATERALITY: quadrant words resolve to the correct side before drawing', () => {
  for (const eye of EYES) {
    const nasal = mk(eye, 'conj_nevus', { clock: CH.geo.quadrantClock(eye, 'nasal'), quadrant: 'nasal' });
    const temporal = mk(eye, 'sch', { clock: CH.geo.quadrantClock(eye, 'temporal'), quadrant: 'temporal' });
    const svg = render(eye, [nasal, temporal]);
    const s = eye === 'OD' ? 1 : -1;
    assert.ok((bbox(points(part(groupOf(svg, nasal.id), 'ch-body'))).cx - A.CX) * s > 20, eye + ' nasal lesion on the nose side');
    assert.ok((bbox(points(part(groupOf(svg, temporal.id), 'ch-body'))).cx - A.CX) * s < -20, eye + ' temporal lesion on the ear side');
  }
});

/* ── 3. determinism ───────────────────────────────────────────────────────── */
function sampleCase(eye) {
  seq = 1000;
  return [
    mk(eye, 'injection', { full: true }), mk(eye, 'pee', {}), mk(eye, 'kp', {}), mk(eye, 'guttae', {}),
    mk(eye, 'dendrite', {}), mk(eye, 'ulcer', { clock: 5 }), mk(eye, 'corneal_scar', { clock: 2 }),
    mk(eye, 'corneal_nv', { clock: 11 }), mk(eye, 'folds', {}), mk(eye, 'laceration', { clock: 9 }),
    mk(eye, 'sch', { clock: 7 }), mk(eye, 'pterygium', {}), mk(eye, 'synechiae', { clock: 6 }),
    mk(eye, 'rubeosis', { full: true }), mk(eye, 'tid', { full: true }), mk(eye, 'band_k', {}),
    mk(eye, 'pco', {}), mk(eye, 'cataract', {}), mk(eye, 'hyphema', {}),
  ];
}
test('DETERMINISM: the same input gives byte-identical output', () => {
  for (const eye of EYES) {
    const fs = sampleCase(eye);
    const opts = { selectedId: fs[4].id, labels: { [fs[0].id]: 'A' }, exam: { pupil: { size: '5 mm' }, sle: { ns: '2+' } } };
    const a = render(eye, fs, opts);
    const b = render(eye, JSON.parse(JSON.stringify(fs)), JSON.parse(JSON.stringify(opts)));
    const c = render(eye, sampleCase(eye), opts);
    assert.equal(a, b);
    assert.equal(a, c);
    assertClean(a);
  }
});

test('DETERMINISM: Math.random is never called', () => {
  const real = Math.random;
  let calls = 0;
  Math.random = () => { calls += 1; return 0.5; };
  try {
    for (const eye of EYES) render(eye, sampleCase(eye).concat(TYPES.map(t => mk(eye, t, { clock: 4 }))));
  } finally { Math.random = real; }
  assert.equal(calls, 0);
});

test('DETERMINISM: rendering does not change its input', () => {
  const fs = sampleCase('OD');
  const opts = { eye: 'OD', findings: fs, exam: CH.schema.emptyEye(), selectedId: fs[1].id, labels: { [fs[1].id]: '7' } };
  const before = JSON.stringify(opts);
  CH.anterior.svg(opts);
  assert.equal(JSON.stringify(opts), before);
});

test('DETERMINISM: scatter is keyed on the finding id, or on type and clock when there is no id', () => {
  const dots = (svg, id) => part(id == null ? groups(svg)[0] : groupOf(svg, id), 'ch-body');
  const a = mk('OD', 'pee', {}), b = Object.assign({}, a, { id: a.id + 'x' });
  assert.notEqual(dots(render('OD', [a]), a.id), dots(render('OD', [b]), b.id), 'a different id scatters differently');
  const anon = { eye: 'OD', chart: 'anterior', type: 'pee', loc: { clock: 6 } };
  const one = render('OD', [anon]), two = render('OD', [Object.assign({}, anon)]);
  assert.equal(one, two);
  assertClean(one);
  assert.equal(groups(one).length, 1);
  assert.equal(attr(groups(one)[0], 'data-id'), '');
  const moved = render('OD', [Object.assign({}, anon, { loc: { clock: 7 } })]);
  assert.notEqual(part(groups(moved)[0], 'ch-body'), part(groups(one)[0], 'ch-body'));
});

/* ── 4. unplaced findings ─────────────────────────────────────────────────── */
test('UNPLACED: a finding the resolver cannot place draws nothing at all', () => {
  let tried = 0;
  for (const eye of EYES) {
    const empty = render(eye, []);
    for (const type of TYPES) {
      const f = mk(eye, type, {});
      if (placed(f)) continue;
      tried += 1;
      const svg = render(eye, [f], { selectedId: f.id, labels: { [f.id]: 'Z' } });
      assert.equal(svg, empty, type + ' ' + eye + ': unplaced finding changed the chart');
    }
  }
  assert.ok(tried >= 1, 'the catalogue has lesions with no default clock (' + tried + ')');
});

test('UNPLACED: placed === false from the resolver is honoured even when coordinates come with it', () => {
  const real = CH.geo.resolveAnterior;
  const f = mk('OD', 'foreign_body', { clock: 3, zone: 'paracentral' });
  const g = mk('OD', 'sch', { clock: 9 });
  const empty = render('OD', []);
  assert.notEqual(render('OD', [f, g]), empty, 'drawn when placed');
  CH.geo.resolveAnterior = function (finding, pupilR) {
    const out = real.call(CH.geo, finding, pupilR);
    if (finding.id === f.id || finding.id === g.id) out.placed = false;
    return out;
  };
  try {
    assert.equal(render('OD', [f, g], { selectedId: f.id }), empty, 'nothing drawn for placed === false');
    const other = mk('OD', 'rust_ring', { clock: 6, zone: 'paracentral' });
    const svg = render('OD', [f, other, g]);
    assert.equal(groups(svg).length, 1);
    assert.ok(groupOf(svg, other.id));
  } finally { CH.geo.resolveAnterior = real; }
  // a resolver that throws for one finding does not take the chart down
  CH.geo.resolveAnterior = function (finding, pupilR) {
    if (finding.id === f.id) throw new Error('boom');
    return real.call(CH.geo, finding, pupilR);
  };
  try {
    const svg = render('OD', [f, g]);
    assertClean(svg);
    assert.equal(groupOf(svg, f.id), null);
    assert.ok(groupOf(svg, g.id));
  } finally { CH.geo.resolveAnterior = real; }
});

test('the pupil radius drawn is the one handed to the resolver', () => {
  const real = CH.geo.resolveAnterior;
  const seen = [];
  CH.geo.resolveAnterior = function (finding, pupilR) { seen.push(pupilR); return real.call(CH.geo, finding, pupilR); };
  try {
    render('OD', [mk('OD', 'synechiae', { clock: 3 })], { exam: { pupil: { size: '6 mm' } } });
    render('OD', [mk('OD', 'synechiae', { clock: 3 })]);
  } finally { CH.geo.resolveAnterior = real; }
  assert.deepEqual(seen, [3, A.R_PUPIL]);
});

test('UNPLACED: numbering still counts the unplaced finding, so numbers match the written list', () => {
  const a = mk('OD', 'foreign_body', { clock: 2, zone: 'midperipheral' });
  const ghost = mk('OD', 'infiltrate', {});
  const c = mk('OD', 'rust_ring', { clock: 8, zone: 'midperipheral' });
  const svg = render('OD', [a, ghost, c]);
  assert.equal(groups(svg).length, 2);
  assert.equal(groupOf(svg, ghost.id), null);
  assert.equal(numberOf(svg, ghost.id), null);
  assert.match(numberOf(svg, a.id), />1<\/text>/);
  assert.match(numberOf(svg, c.id), />3<\/text>/);
});

test('UNPLACED: a position that is not a finite number is not drawn (never guessed)', () => {
  const empty = render('OD', []);
  [{ clock: 'three' }, { clock: NaN, zone: 'limbus' }, { clock: Infinity, r: 3 }, { clock: 3, r: NaN, zone: 'nowhere' }].forEach(loc => {
    const svg = render('OD', [mk('OD', 'foreign_body', loc)]);
    assertClean(svg, JSON.stringify(loc));
    if (!isFinite(Number(loc.clock))) assert.equal(svg, empty, JSON.stringify(loc));
  });
});

/* ── contract details ─────────────────────────────────────────────────────── */
test('only this eye and this chart are drawn', () => {
  const mine = mk('OD', 'foreign_body', { clock: 3, zone: 'paracentral' });
  const otherEye = mk('OS', 'foreign_body', { clock: 3, zone: 'paracentral' });
  const fundus = { id: 'fx', eye: 'OD', chart: 'fundus', type: 'horseshoe_tear', loc: { clock: 2 }, attrs: {} };
  const wrongChart = mk('OD', 'foreign_body', { clock: 6, zone: 'paracentral' }, { chart: 'fundus' });
  // no chart of its own: CH.geo.resolve and the app's legend treat it as fundus, so it is not drawn here
  const noChart = { id: 'nc', eye: 'OD', type: 'rust_ring', loc: { clock: 9, zone: 'paracentral' } };
  const svg = render('OD', [mine, otherEye, fundus, wrongChart, noChart]);
  assertClean(svg);
  assert.deepEqual(groups(svg).map(g => attr(g, 'data-id')), [mine.id]);
  assert.equal(numberOf(svg, mine.id).includes('>1</text>'), true, 'numbered among this chart only');
  assert.equal(groups(render('OS', [mine, otherEye, fundus, wrongChart, noChart])).length, 1);
});

test('each finding is one group with id, type, assumed list and exactly one generous hit target', () => {
  for (const eye of EYES) {
    const fs = TYPES.map((t, i) => mk(eye, t, { clock: ((i * 5) % 12) + 1 }));
    const svg = render(eye, fs);
    assert.equal((svg.match(/class="ch-hit"/g) || []).length, fs.length);
    assert.equal((svg.match(/fill="transparent"/g) || []).length, fs.length);
    fs.forEach(f => {
      const g = groupOf(svg, f.id);
      assert.ok(g, f.type);
      const open = /^<g [^>]*>/.exec(g)[0];
      assert.equal(attr(open, 'class'), 'ch-f');
      assert.equal(attr(open, 'data-type'), f.type);
      assert.equal(attr(open, 'data-assumed'), CH.geo.resolveAnterior(f, A.R_PUPIL).assumed.join(','));
      const hits = tags(g, 'circle').concat(tags(g, 'path')).filter(t => attr(t, 'class') === 'ch-hit');
      assert.equal(hits.length, 1, f.type + ': one hit target');
      assert.equal(attr(hits[0], 'fill'), 'transparent');
      assert.equal(attr(hits[0], 'pointer-events'), 'all');
      // generous: at least 20 px across, and it contains the lesion's anchor region
      const hb = bbox(points(hits[0]));
      assert.ok(hb.x1 - hb.x0 >= 20 || hb.y1 - hb.y0 >= 20, f.type + ': hit target is at least 20 px (' + (hb.x1 - hb.x0) + ' x ' + (hb.y1 - hb.y0) + ')');
      const bb = bbox(points(part(g, 'ch-body')));
      assert.ok(hb.x0 <= bb.cx && hb.x1 >= bb.cx && hb.y0 <= bb.cy && hb.y1 >= bb.cy, f.type + ': hit target covers the lesion centre');
    });
  }
});

test('a tiny lesion still gets a hit target of at least 22 px', () => {
  const f = mk('OD', 'pi', { clock: 12 });
  const g = groupOf(render('OD', [f]), f.id);
  const hit = tags(g, 'circle').find(t => attr(t, 'class') === 'ch-hit');
  assert.ok(+attr(hit, 'r') >= 11);
});

test('number callouts: default numbering, labels, never on the lesion, always on the paper', () => {
  for (const eye of EYES) {
    const fs = [
      mk(eye, 'foreign_body', { clock: 2, zone: 'paracentral' }), mk(eye, 'ulcer', { clock: 5 }),
      mk(eye, 'hypopyon', {}), mk(eye, 'pterygium', {}), mk(eye, 'conj_cyst', { clock: 12, r: A.R_MAX }),
      mk(eye, 'conj_nevus', { clock: 6, r: A.R_MAX }), mk(eye, 'iol', {}), mk(eye, 'injection', { full: true }),
    ];
    const plain = render(eye, fs);
    fs.forEach((f, i) => {
      const num = numberOf(plain, f.id);
      assert.ok(num, f.type + ' has a callout');
      assert.match(num, new RegExp('>' + (i + 1) + '</text>'), f.type + ' is number ' + (i + 1));
      const c = tags(num, 'circle')[0];
      const x = +attr(c, 'cx'), y = +attr(c, 'cy'), r = +attr(c, 'r');
      assert.ok(x - r >= 1 && x + r <= W - 1 && y - r >= 1 && y + r <= H - 1, f.type + ' callout is on the paper');
      // offset: the number does not sit on the lesion's own anchor
      const g = groupOf(plain, f.id);
      assert.ok(Math.hypot(x - +attr(g, 'data-cx'), y - +attr(g, 'data-cy')) > r, f.type + ' callout is off the lesion');
    });
    // callouts do not sit on each other
    const centres = fs.map(f => { const c = tags(numberOf(plain, f.id), 'circle')[0]; return [+attr(c, 'cx'), +attr(c, 'cy')]; });
    for (let i = 0; i < centres.length; i++) for (let j = i + 1; j < centres.length; j++) {
      assert.ok(Math.hypot(centres[i][0] - centres[j][0], centres[i][1] - centres[j][1]) > 12, 'callouts ' + (i + 1) + ' and ' + (j + 1) + ' overlap');
    }
    const labels = { [fs[0].id]: 'A', [fs[1].id]: '12', [fs[2].id]: 'IOP<3>', [fs[3].id]: '', [fs[4].id]: 7 };
    const named = render(eye, fs, { labels });
    assertClean(named);
    assert.match(numberOf(named, fs[0].id), />A<\/text>/);
    assert.match(numberOf(named, fs[1].id), />12<\/text>/);
    assert.match(numberOf(named, fs[2].id), />IOP&lt;3&gt;<\/text>/, 'labels are escaped');
    assert.match(numberOf(named, fs[3].id), />4<\/text>/, 'an empty label falls back to the order');
    assert.match(numberOf(named, fs[4].id), />7<\/text>/, 'a numeric label is shown');
    assert.match(numberOf(named, fs[5].id), />6<\/text>/, 'a missing label falls back to the order');
  }
});

test('number callouts stay next to their lesion, are painted above everything, and hide no filled lesion', () => {
  // the three harness cases plus a crowded eye: every number within reach of its own lesion
  const cases = [
    ['OD', [mk('OD', 'injection', { full: true }), mk('OD', 'infiltrate', { clock: 5, zone: 'paracentral' }, { size: { w: 2.5, unit: 'mm' } }),
      mk('OD', 'epi_defect', { clock: 5, zone: 'paracentral' }, { size: { w: 1.5, unit: 'mm' } }), mk('OD', 'hypopyon', {}, { size: { w: 1, unit: 'mm' } })]],
    ['OS', [mk('OS', 'laceration', { clock: 1.5, zone: 'midperipheral' }, { size: { w: 4, unit: 'mm' } }), mk('OS', 'hyphema', {}, { size: { w: 2, unit: 'mm' } }),
      mk('OS', 'foreign_body', { clock: 8, zone: 'paracentral' }), mk('OS', 'rust_ring', { clock: 8, zone: 'paracentral' }), mk('OS', 'sch', { clock: 3 })]],
    ['OD', [mk('OD', 'iol', {}), mk('OD', 'pi', { clock: 12 }), mk('OD', 'bleb', {}), mk('OD', 'sutures', { clock: 10 }), mk('OD', 'sutures', { clock: 12 }), mk('OD', 'sutures', { clock: 2 })]],
    ['OS', [mk('OS', 'graft', {}), mk('OS', 'corneal_edema', {}), mk('OS', 'folds', {}), mk('OS', 'kp', {}), mk('OS', 'hypopyon', {}, { size: { w: 1.5, unit: 'mm' } }),
      mk('OS', 'injection', { full: true }), mk('OS', 'tube', {}), mk('OS', 'iol', {})]],
  ];
  const LIMBUS = A.R_LIMBUS * A.PX_PER_MM;
  cases.forEach(([eye, fs]) => {
    const svg = render(eye, fs, { exam: { pupil: { size: '4 mm' } } });
    const centre = f => { const c = tags(numberOf(svg, f.id), 'circle')[0]; return [+attr(c, 'cx'), +attr(c, 'cy')]; };
    // the numbers layer is the last thing painted: no lesion, hit target or hour number lies above a number
    const layerAt = svg.indexOf('<g class="ch-nums">');
    assert.ok(layerAt > svg.lastIndexOf('class="ch-f"') && layerAt > svg.indexOf('class="ch-hours"'), eye + ': numbers are painted last');
    assert.ok(svg.endsWith(part(svg, 'ch-nums')), eye + ': nothing after the numbers');
    fs.forEach(f => {
      const g = groupOf(svg, f.id);
      const [x, y] = centre(f), def = CH.lesions[f.type];
      const b = bbox(points(part(g, 'ch-body')));
      // within a callout's reach of the lesion's own drawing (levels and whole-eye signs: of the limbus)
      const far = def.geom === 'level' || def.geom === 'global' ? 0 : Math.hypot(Math.max(b.x0 - x, 0, x - b.x1), Math.max(b.y0 - y, 0, y - b.y1));
      assert.ok(far <= 26, eye + ' ' + f.type + ': number is ' + far.toFixed(0) + ' px from its lesion');
      if (def.geom === 'level' || def.geom === 'global') assert.ok(Math.hypot(x - A.CX, y - A.CY) <= LIMBUS + 20, eye + ' ' + f.type + ': number near the cornea');
    });
    // a number never sits on the filled body of another finding (the hit target traces that body a
    // few px out, so a number centred inside it would hide part of the lesion and read as its label)
    fs.forEach(f => {
      const [x, y] = centre(f);
      fs.filter(o => o !== f && /^(level|patch|pterygium|solid|blob|ulcer|scar|bleb|tube)$/.test(CH.lesions[o.type].glyph)).forEach(o => {
        const hit = tags(groupOf(svg, o.id), 'circle').concat(tags(groupOf(svg, o.id), 'path')).find(t => attr(t, 'class') === 'ch-hit');
        const under = /^<circle/.test(hit) ? Math.hypot(x - +attr(hit, 'cx'), y - +attr(hit, 'cy')) < +attr(hit, 'r') - 3 : inPoly(pathPoints(attr(hit, 'd')), [x, y]);
        assert.ok(!under, eye + ': number of ' + f.type + ' lies on ' + o.type);
      });
    });
  });
});

test('a deep finding keeps a readable, clickable number under a crowded cornea (IOL under graft, oedema, folds, KP)', () => {
  // regression: when numbers lived inside their finding's group, the IOL's number was painted over by a
  // graft suture and lay under the graft's hit ring, so a tap on it selected the graft
  const fs = [mk('OS', 'graft', {}), mk('OS', 'corneal_edema', {}), mk('OS', 'folds', {}), mk('OS', 'kp', {}),
    mk('OS', 'hypopyon', {}, { size: { w: 1.5, unit: 'mm' } }), mk('OS', 'injection', { full: true }), mk('OS', 'tube', {}), mk('OS', 'iol', {})];
  const svg = render('OS', fs, { exam: { pupil: { size: '4 mm' } }, selectedId: fs[7].id });
  assertClean(svg);
  const iol = fs[7];
  const num = numberOf(svg, iol.id);
  assert.match(num, />8<\/text>/);
  assert.ok(svg.indexOf(num) > svg.lastIndexOf('class="ch-hit"'), 'the number comes after every hit target');
  const c = tags(num, 'circle')[0];
  assert.equal(attr(c, 'fill'), CH.ink.black, 'selected: the number is inverted');
  // and it is not drawn across a graft suture tick
  const x = +attr(c, 'cx'), y = +attr(c, 'cy'), r = +attr(c, 'r');
  const graftBody = part(groupOf(svg, fs[0].id), 'ch-body');
  const ticks = tags(graftBody, 'path').map(t => attr(t, 'd')).filter(d => (d.match(/M/g) || []).length === 16)[0];
  assert.ok(ticks, 'graft has 16 suture ticks');
  const segs = ticks.split('M').filter(Boolean).map(s => s.split('L').map(p => p.trim().split(/\s+/).map(Number)));
  segs.forEach(([p, q]) => {
    const dx = q[0] - p[0], dy = q[1] - p[1], t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (y - p[1]) * dy) / (dx * dx + dy * dy)));
    assert.ok(Math.hypot(x - p[0] - t * dx, y - p[1] - t * dy) > r, 'the IOL number is clear of the graft sutures');
  });
});

test('a 360-degree conjunctival sign is numbered on the conjunctiva, not on the cornea', () => {
  for (const eye of EYES) {
    const f = mk(eye, 'injection', { full: true });
    const c = tags(numberOf(render(eye, [f, mk(eye, 'infiltrate', { clock: 5, zone: 'paracentral' })]), f.id), 'circle')[0];
    const r = Math.hypot(+attr(c, 'cx') - A.CX, +attr(c, 'cy') - A.CY);
    assert.ok(r > A.R_LIMBUS * A.PX_PER_MM + +attr(c, 'r'), eye + ': injection number outside the limbus (r=' + r.toFixed(1) + ')');
  }
});

test('a number keeps clear of other lesions: it does not touch one and read as its label', () => {
  // regression: in a busy eye the injection's number sat 1 px from the tube's end, on its dashed outline
  const fs = [mk('OS', 'graft', {}), mk('OS', 'corneal_edema', {}), mk('OS', 'folds', {}), mk('OS', 'kp', {}),
    mk('OS', 'hypopyon', {}, { size: { w: 1.5, unit: 'mm' } }), mk('OS', 'injection', { full: true }), mk('OS', 'tube', {}), mk('OS', 'iol', {})];
  const svg = render('OS', fs, { exam: { pupil: { size: '4 mm' } } });
  const inj = fs[5], tube = fs[6];
  const c = tags(numberOf(svg, inj.id), 'circle')[0], p = [+attr(c, 'cx'), +attr(c, 'cy')], r = +attr(c, 'r');
  const gap = Math.min(...segments(groupOf(svg, tube.id)).map(s => segDist(p, s))) - r;
  assert.ok(gap > 3, 'the injection number is ' + gap.toFixed(1) + ' px from the tube');
});

test('the small lesion next to the callout is not covered by it', () => {
  // foreign body with its rust ring and an infiltrate with its defect share a location
  const fs = [
    mk('OD', 'foreign_body', { clock: 8, zone: 'paracentral' }), mk('OD', 'rust_ring', { clock: 8, zone: 'paracentral' }),
    mk('OD', 'infiltrate', { clock: 5, zone: 'paracentral' }), mk('OD', 'epi_defect', { clock: 5, zone: 'paracentral' }),
  ];
  const svg = render('OD', fs);
  fs.forEach(f => {
    const c = tags(numberOf(svg, f.id), 'circle')[0];
    fs.forEach(o => {
      const g = groupOf(svg, o.id);
      const d = Math.hypot(+attr(c, 'cx') - +attr(g, 'data-cx'), +attr(c, 'cy') - +attr(g, 'data-cy'));
      assert.ok(d > +attr(c, 'r') + 2, 'callout of ' + f.type + ' covers ' + o.type);
    });
  });
});

test('stacking: small lesions are drawn after (on top of) the broad ones they sit on', () => {
  const kp = mk('OD', 'kp', {}), fb = mk('OD', 'foreign_body', { clock: 6, zone: 'paracentral' });
  const edema = mk('OD', 'corneal_edema', {}), iol = mk('OD', 'iol', {}), hyp = mk('OD', 'hyphema', {});
  const defect = mk('OD', 'epi_defect', { clock: 5, zone: 'paracentral' }, { size: { w: 1.5, unit: 'mm' } });
  const infiltrate = mk('OD', 'infiltrate', { clock: 5, zone: 'paracentral' }, { size: { w: 2.5, unit: 'mm' } });
  for (const list of [[fb, kp, edema, iol, hyp, defect, infiltrate], [infiltrate, defect, hyp, iol, edema, kp, fb]]) {
    const svg = render('OD', list);
    const at = f => svg.indexOf('<g class="ch-f" data-id="' + f.id + '"');
    assert.ok(at(iol) < at(hyp) && at(hyp) < at(edema), 'lens, then chamber, then corneal haze');
    assert.ok(at(edema) < at(kp) && at(kp) < at(fb), 'the foreign body is above the KP cluster and the haze');
    assert.ok(at(infiltrate) < at(defect), 'the overlying defect is drawn over its infiltrate');
    // numbers keep the order of the list whatever the stacking
    list.forEach((f, i) => assert.match(numberOf(svg, f.id), new RegExp('>' + (i + 1) + '</text>')));
  }
});

test('selection draws a halo on the selected finding only', () => {
  const fs = [mk('OD', 'ulcer', { clock: 5 }), mk('OD', 'sch', { clock: 9 }), mk('OD', 'hyphema', {}), mk('OD', 'pco', {})];
  assert.ok(!render('OD', fs).includes('ch-halo'));
  fs.forEach(sel => {
    const svg = render('OD', fs, { selectedId: sel.id });
    assertClean(svg);
    assert.equal((svg.match(/class="ch-halo"/g) || []).length, 1);
    assert.ok(groupOf(svg, sel.id).includes('class="ch-halo"'), sel.type);
    const halo = part(groupOf(svg, sel.id), 'ch-halo');
    assert.ok(halo.includes('stroke="' + CH.ink.orange + '"'));
    // the halo is outside the lesion body
    const hb = bbox(points(halo)), bb = bbox(points(part(groupOf(svg, sel.id), 'ch-body')));
    assert.ok(hb.x1 - hb.x0 >= (bb.x1 - bb.x0) * 0.9, sel.type + ' halo spans the lesion');
  });
  assert.ok(!render('OD', fs, { selectedId: 'nobody' }).includes('ch-halo'));
  assert.ok(!render('OD', [{ eye: 'OD', chart: 'anterior', type: 'ulcer', loc: { clock: 5 } }], { selectedId: '' }).includes('ch-halo'), 'an empty id selects nothing');
  // a numeric id selects too
  assert.ok(render('OD', [mk('OD', 'ulcer', { clock: 5 }, { id: 42 })], { selectedId: 42 }).includes('ch-halo'));
});

test('status: sealed is ringed with black laser dots, resolved is faded with a dashed outline, others are unchanged', () => {
  for (const type of ['infiltrate', 'corneal_nv', 'sch', 'hyphema', 'pterygium', 'sutures', 'pco', 'band_k']) {
    const base = mk('OS', type, { clock: 4 });
    const plain = groupOf(render('OS', [base]), base.id);
    assert.ok(!plain.includes('ch-sealed') && !plain.includes('ch-resolved') && !plain.includes('opacity="0.3"'), type);

    const sealed = groupOf(render('OS', [Object.assign({}, base, { attrs: { status: 'sealed' } })]), base.id);
    const ring = part(sealed, 'ch-sealed');
    assert.ok(ring, type + ' sealed ring');
    const dots = tags(ring, 'circle').filter(t => attr(t, 'fill') === CH.ink.black);
    assert.ok(dots.length >= 6, type + ': at least six laser dots (' + dots.length + ')');
    dots.forEach(d => assert.ok(+attr(d, 'r') <= 2, 'small dots'));
    assert.equal(part(sealed, 'ch-body'), part(plain, 'ch-body'), type + ': sealed does not change the lesion');
    // the ring surrounds the lesion
    const rb = bbox(points(ring)), bb = bbox(points(part(plain, 'ch-body')));
    assert.ok(rb.x0 <= bb.x0 + 3 && rb.x1 >= bb.x1 - 3 && rb.y0 <= bb.y0 + 3 && rb.y1 >= bb.y1 - 3, type + ': ring surrounds the lesion');

    const resolved = groupOf(render('OS', [Object.assign({}, base, { attrs: { status: 'resolved' } })]), base.id);
    assert.match(resolved, /<g class="ch-body" opacity="0\.3">/, type + ' faded to 30%');
    const outline = tags(resolved, 'circle').concat(tags(resolved, 'path')).filter(t => attr(t, 'class') === 'ch-resolved');
    assert.equal(outline.length, 1, type + ' dashed outline');
    assert.ok(attr(outline[0], 'stroke-dasharray'), type);
    assert.equal(attr(outline[0], 'fill'), 'none');

    for (const status of ['stable', 'worse', 'something else', 7, null]) {
      const other = groupOf(render('OS', [Object.assign({}, base, { attrs: { status } })]), base.id);
      assert.equal(other, plain, type + ' with status ' + status + ' is drawn as usual');
    }
  }
});

test('the "location assumed" cue is drawn exactly when zone or clock was defaulted', () => {
  let withCue = 0, without = 0;
  for (const eye of EYES) {
    for (const type of TYPES) {
      for (const loc of [{}, { clock: 5 }, { clock: 5, zone: 'paracentral' }, { clock: 2, r: 4 }, { full: true }]) {
        const f = mk(eye, type, loc);
        const g = groupOf(render(eye, [f]), f.id);
        if (!g) continue;
        const assumed = CH.geo.resolveAnterior(f, A.R_PUPIL).assumed;
        const want = assumed.includes('zone') || assumed.includes('clock');
        const cues = tags(g, 'circle').concat(tags(g, 'path')).filter(t => attr(t, 'class') === 'ch-assumed');
        assert.equal(cues.length, want ? 1 : 0, type + ' ' + JSON.stringify(loc) + ' assumed=' + assumed);
        if (want) {
          withCue += 1;
          assert.equal(attr(cues[0], 'stroke'), CH.ink.line, 'grey');
          assert.ok(attr(cues[0], 'stroke-dasharray'), 'dashed');
          assert.ok(+attr(cues[0], 'stroke-width') <= 1, 'thin');
          assert.equal(attr(cues[0], 'fill'), 'none');
        } else without += 1;
      }
    }
  }
  assert.ok(withCue > 50 && without > 50, withCue + ' with, ' + without + ' without');
  // a small lesion gets a circle
  const p = mk('OD', 'pinguecula', {});
  assert.match(groupOf(render('OD', [p]), p.id), /<circle [^>]*class="ch-assumed"/);
});

test('every colour is a CH.ink value and appearance is inline', () => {
  const inks = new Set(Object.values(CH.ink).map(v => v.toLowerCase()));
  for (const eye of EYES) {
    const fs = TYPES.map((t, i) => mk(eye, t, { clock: (i % 12) + 1 }, { attrs: { status: ['sealed', 'resolved', ''][i % 3] } }));
    fs.push({ id: 'unk', eye, chart: 'anterior', type: 'mystery', loc: { clock: 1, r: 9 } });
    const svg = render(eye, fs, { selectedId: fs[0].id, exam: { pupil: { size: '6' }, sle: { ns: '3+', cortical: '2+', psc: '1+' } } });
    assertClean(svg);
    const hexes = svg.match(/#[0-9a-fA-F]{3,8}\b/g) || [];
    assert.ok(hexes.length > 20);
    hexes.forEach(h => assert.ok(inks.has(h.toLowerCase()), 'colour ' + h + ' is not a CH.ink value'));
    assert.ok(!/\bstyle=/.test(svg), 'no style attributes');
    assert.ok(!/<style\b/.test(svg), 'no style element');
    assert.ok(!/rgb\(|hsl\(|currentColor/i.test(svg), 'no computed colours');
    const named = svg.match(/(?:fill|stroke)="([a-zA-Z]+)"/g) || [];
    named.forEach(a => assert.match(a, /="(none|transparent)"/, 'unexpected colour keyword ' + a));
    tags(svg, 'text').forEach(t => assert.equal(attr(t, 'font-family'), 'system-ui, -apple-system, Segoe UI, sans-serif'));
    assert.ok(!/<(image|foreignObject|script|a)\b/.test(svg), 'nothing external');
    assert.ok(!/href=/.test(svg), 'no links');
  }
});

test('defs ids are prefixed with the chart and eye, unique, and every reference resolves', () => {
  const out = {};
  for (const eye of EYES) {
    const fs = TYPES.map((t, i) => mk(eye, t, { clock: (i % 12) + 1 }));
    const svg = render(eye, fs);
    const ids = (svg.match(/\sid="([^"]+)"/g) || []).map(s => /"([^"]+)"/.exec(s)[1]);
    assert.ok(ids.length >= 1);
    assert.equal(new Set(ids).size, ids.length, 'ids are unique within the chart');
    ids.forEach(id => assert.ok(id.startsWith('ch-anterior-' + eye + '-'), id));
    const refs = (svg.match(/url\(#([^)]+)\)/g) || []).map(s => /#([^)]+)\)/.exec(s)[1]);
    assert.ok(refs.length >= 1);
    refs.forEach(r => assert.ok(ids.includes(r), 'dangling reference ' + r));
    out[eye] = ids;
  }
  out.OD.forEach(id => assert.ok(!out.OS.includes(id), 'OD and OS charts share the id ' + id));
});

/* ── base chart ───────────────────────────────────────────────────────────── */
test('base chart: paper, limbus, hour ticks and the 12 / 3 / 6 / 9 numbers', () => {
  for (const eye of EYES) {
    const svg = render(eye, []);
    assertClean(svg);
    const paper = tags(svg, 'rect').find(t => attr(t, 'class') === 'ch-paper');
    assert.equal(attr(paper, 'fill'), CH.ink.paper);
    assert.ok(+attr(paper, 'rx') > 0, 'rounded corners');
    const limbus = tags(svg, 'circle').find(t => attr(t, 'class') === 'ch-limbus');
    assert.equal(+attr(limbus, 'cx'), A.CX); assert.equal(+attr(limbus, 'cy'), A.CY);
    assert.ok(Math.abs(+attr(limbus, 'r') - A.R_LIMBUS * A.PX_PER_MM) < 0.11);
    const pos = { 12: [0, -1], 3: [1, 0], 6: [0, 1], 9: [-1, 0] };
    const hours = tags(svg, 'text').filter(t => attr(t, 'data-hour'));
    assert.deepEqual(hours.map(t => attr(t, 'data-hour')).sort(), ['12', '3', '6', '9']);
    hours.forEach(t => {
      const h = attr(t, 'data-hour'), x = +attr(t, 'x') - A.CX, y = +attr(t, 'y') - 3.2 - A.CY;
      const r = Math.hypot(x, y);
      assert.ok(r > A.R_LIMBUS * A.PX_PER_MM && r < A.R_LIMBUS * A.PX_PER_MM + 24, h + ' sits just outside the limbus');
      assert.ok(Math.abs(x / r - pos[h][0]) < 0.02 && Math.abs(y / r - pos[h][1]) < 0.02, h + ' is at its clock position');
      assert.ok(new RegExp('data-hour="' + h + '">' + h + '</text>').test(svg));
    });
    assert.equal(groups(svg).length, 0);
    assert.ok(!svg.includes('ch-num"'), 'no callouts on an empty chart');
  }
});

test('hour numbers stay readable: on top of fine vessels, left out under a filled lesion', () => {
  const hours = svg => tags(part(svg, 'ch-hours'), 'text').map(t => attr(t, 'data-hour')).filter(Boolean).sort();
  // diffuse injection crosses all four numbers: they are drawn after it
  const inj = render('OD', [mk('OD', 'injection', { full: true })]);
  assert.deepEqual(hours(inj), ['12', '3', '6', '9']);
  assert.ok(inj.indexOf('class="ch-hours"') > inj.indexOf('class="ch-f"'), 'numbers come after the findings');
  assert.ok(part(inj, 'ch-hours').startsWith('<g class="ch-hours" pointer-events="none">'), 'and never take the pointer');
  // a pinguecula sits exactly on the nasal number: that number is omitted rather than printed on the lesion
  assert.deepEqual(hours(render('OD', [mk('OD', 'pinguecula', {})])), ['12', '6', '9']);
  assert.deepEqual(hours(render('OS', [mk('OS', 'pinguecula', {})])), ['12', '3', '6']);
  assert.deepEqual(hours(render('OD', [mk('OD', 'bleb', {})])), ['3', '6', '9']);
  assert.deepEqual(hours(render('OS', [mk('OS', 'pterygium', {})])), ['12', '3', '6']);
  // a corneal lesion is nowhere near them
  assert.deepEqual(hours(render('OD', [mk('OD', 'ulcer', { clock: 3 })])), ['12', '3', '6', '9']);
});

test('base chart: pupil size comes from the exam, clamped to 0.5 to 4.5 mm radius', () => {
  const pupilR = exam => +attr(tags(render('OD', [], { exam }), 'circle').find(t => attr(t, 'class') === 'ch-pupil'), 'r');
  const P = A.PX_PER_MM, near = (a, b) => Math.abs(a - b) < 0.11;
  assert.ok(near(pupilR(undefined), A.R_PUPIL * P));
  assert.ok(near(pupilR(null), A.R_PUPIL * P));
  assert.ok(near(pupilR({}), A.R_PUPIL * P));
  assert.ok(near(pupilR(CH.schema.emptyEye()), A.R_PUPIL * P));
  assert.ok(near(pupilR({ pupil: { size: '6 mm' } }), 3 * P));
  assert.ok(near(pupilR({ pupil: { size: '3.5mm' } }), 1.75 * P));
  assert.ok(near(pupilR({ pupil: { size: 'about 4' } }), 2 * P));
  assert.ok(near(pupilR({ pupil: { size: 5 } }), 2.5 * P));
  assert.ok(near(pupilR({ pupil: { size: '0.2' } }), 0.5 * P), 'clamped up');
  assert.ok(near(pupilR({ pupil: { size: '14 mm' } }), 4.5 * P), 'clamped down');
  assert.ok(near(pupilR({ pupil: { size: 'round and reactive' } }), A.R_PUPIL * P), 'no number, default');
  assert.ok(near(pupilR({ pupil: null }), A.R_PUPIL * P));
  assert.ok(near(pupilR({ pupil: { size: null } }), A.R_PUPIL * P));
  assert.ok(near(pupilR('garbage'), A.R_PUPIL * P));
});

test('CH.anterior.pupilRadius gives the radius the chart draws', () => {
  assert.equal(CH.anterior.pupilRadius(undefined), A.R_PUPIL);
  assert.equal(CH.anterior.pupilRadius({ pupil: { size: '6 mm' } }), 3);
  assert.equal(CH.anterior.pupilRadius({ pupil: { size: '20' } }), 4.5);
  assert.equal(CH.anterior.pupilRadius({ pupil: { size: '0.4 mm' } }), 0.5);
  assert.equal(CH.anterior.pupilRadius({ pupil: { size: 'sluggish' } }), A.R_PUPIL);
});

test('base chart: pupil-margin lesions follow the pupil size', () => {
  const f = mk('OD', 'synechiae', { clock: 3 });
  const small = bbox(points(part(groupOf(render('OD', [f], { exam: { pupil: { size: '2' } } }), f.id), 'ch-body')));
  const large = bbox(points(part(groupOf(render('OD', [f], { exam: { pupil: { size: '8' } } }), f.id), 'ch-body')));
  assert.ok(small.cx < A.CX + 1.6 * A.PX_PER_MM, 'on a 1 mm radius pupil');
  assert.ok(large.cx > A.CX + 3.2 * A.PX_PER_MM, 'on a 4 mm radius pupil');
});

test('base chart: lens state from the exam is drawn inside the pupil', () => {
  const clear = render('OD', [], { exam: CH.schema.emptyEye() });
  assert.equal(clear, render('OD', []), 'an empty exam changes nothing');
  assert.ok(!/ch-lens-/.test(clear));
  const withLens = sle => render('OD', [], { exam: { pupil: { size: '6' }, sle } });
  const ns1 = withLens({ ns: '1+' }), ns3 = withLens({ ns: '3+' });
  const nsOp = svg => +attr(tags(svg, 'circle').find(t => attr(t, 'class') === 'ch-lens-ns'), 'fill-opacity');
  assert.equal(attr(tags(ns1, 'circle').find(t => attr(t, 'class') === 'ch-lens-ns'), 'fill'), CH.ink.orange);
  assert.ok(ns3.includes('fill="' + CH.ink.brown + '"'), 'amber-brown');
  assert.ok(nsOp(ns3) > nsOp(ns1), 'stronger with the grade');
  assert.ok(!/ch-lens-(cortical|psc)/.test(ns3));
  const co = withLens({ cortical: '2+' });
  const spokes = tags(co, 'path').find(t => attr(t, 'class') === 'ch-lens-cortical');
  assert.ok(spokes && (attr(spokes, 'd').match(/M/g) || []).length >= 5, 'cortical spokes');
  const psc = withLens({ psc: 'trace' });
  const plaque = tags(psc, 'circle').find(t => attr(t, 'class') === 'ch-lens-psc');
  assert.ok(plaque && +attr(plaque, 'cx') === A.CX && +attr(plaque, 'cy') === A.CY, 'central plaque');
  assert.ok(+attr(plaque, 'r') < 3 * A.PX_PER_MM);
  // everything stays inside the pupil
  [ns3, co, psc].forEach(svg => {
    tags(svg, 'circle').concat(tags(svg, 'path')).filter(t => /ch-lens-/.test(attr(t, 'class') || '')).forEach(t => {
      points(t).forEach(p => assert.ok(Math.hypot(p[0] - A.CX, p[1] - A.CY) <= 3 * A.PX_PER_MM + 0.2, 'inside the pupil'));
    });
  });
  for (const none of ['', 'none', 'clear', 'no', '0', null, undefined, 0]) {
    assert.ok(!/ch-lens-/.test(withLens({ ns: none, cortical: none, psc: none })), 'no lens change for ' + JSON.stringify(none));
  }
  for (const odd of ['dense', 'moderate', '4+', 'grade 2', 2, 'tr', {}, []]) assertClean(withLens({ ns: odd, cortical: odd, psc: odd }), 'lens ' + JSON.stringify(odd));
});

/* ── glyph geometry ───────────────────────────────────────────────────────── */
test('levels rise from 6 o\'clock with a flat top and are clipped to the cornea', () => {
  const rl = A.R_LIMBUS * A.PX_PER_MM;
  for (const [type, ink] of [['hyphema', CH.ink.red], ['hypopyon', CH.ink.yellow]]) {
    for (const eye of EYES) {
      const tops = [1, 2, 4].map(hmm => {
        const f = mk(eye, type, {}, { size: { w: hmm, unit: 'mm' } });
        const body = part(groupOf(render(eye, [f]), f.id), 'ch-body');
        assert.ok(body.includes('clip-path="url(#ch-anterior-' + eye + '-cornea)"'), 'clipped to the cornea');
        assert.ok(body.includes('fill="' + ink + '"'), type + ' ink');
        const b = bbox(points(body));
        assert.ok(Math.abs(b.cx - A.CX) < 0.6, 'centred on the 6 o\'clock meridian');
        assert.ok(Math.abs(b.y0 - (A.CY + rl - hmm * A.PX_PER_MM)) < 0.6, hmm + ' mm high (top at ' + b.y0 + ')');
        assert.ok(b.y1 <= A.CY + rl + 0.5 && b.y1 > A.CY + rl - 3, 'sits on the inferior limbus');
        // flat top: the first path segment is horizontal
        const d = attr(tags(body, 'path')[0], 'd'), p = pathPoints(d);
        assert.equal(p[0][1], p[1][1], 'flat top');
        points(body).forEach(q => assert.ok(Math.hypot(q[0] - A.CX, q[1] - A.CY) <= rl + 0.3, 'inside the cornea'));
        return b.y0;
      });
      assert.ok(tops[0] > tops[1] && tops[1] > tops[2], 'a higher level rises further');
    }
  }
  // defaults and nonsense heights still draw something sensible
  for (const size of [null, { w: 'lots', unit: 'mm' }, { w: 100, unit: 'mm' }, { w: -2, unit: 'mm' }, { w: 0, unit: 'mm' }]) {
    const f = mk('OD', 'hyphema', {}, { size });
    const svg = render('OD', [f]);
    assertClean(svg, 'hyphema ' + JSON.stringify(size));
    assert.ok(groupOf(svg, f.id));
  }
});

/** Every element with an id (clip paths, patterns): { id: its whole markup }. */
function defsOf(svg) {
  const out = {};
  const re = /<(clipPath|pattern)\b[^>]*\sid="([^"]+)"[^>]*>[\s\S]*?<\/\1>/g;
  let m;
  while ((m = re.exec(svg))) out[m[2]] = m[0];
  return out;
}
/** Every straight segment a piece of markup draws (consecutive path points, closed paths closed). */
function segments(markup) {
  const out = [];
  tags(markup, 'path').forEach(t => {
    const d = attr(t, 'd') || '';
    d.split('M').filter(Boolean).forEach(sub => {
      const pts = pathPoints('M' + sub);
      for (let i = 1; i < pts.length; i++) out.push([pts[i - 1], pts[i]]);
      if (/Z\s*$/.test(sub) && pts.length > 2) out.push([pts[pts.length - 1], pts[0]]);
    });
  });
  return out;
}
function segDist(p, [a, b]) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

test('LEVELS: a hyphaema and a hypopyon of about the same height both stay visible (a striped, mixed level)', () => {
  // regression: both 1 mm (nothing said) or both 8 mm, the hypopyon was painted exactly over the hyphaema and hid it
  const mm = w => (w == null ? null : { w, unit: 'mm' });
  for (const eye of EYES) {
    for (const [a, b] of [[null, null], [1, 1], [8, 8], [2, 1.8], [1.6, 2], [12, 12]]) {
      const hy = mk(eye, 'hyphema', {}, { size: mm(a) }), po = mk(eye, 'hypopyon', {}, { size: mm(b) });
      const svg = render(eye, [hy, po]);
      const what = eye + ' hyphaema ' + a + ' / hypopyon ' + b;
      assertClean(svg, what);
      // the higher level is behind; on a tie the one said first is behind
      const [front, back] = CH.geo.resolveAnterior(po).height <= CH.geo.resolveAnterior(hy).height ? [po, hy] : [hy, po];
      const fg = groupOf(svg, front.id), bg = groupOf(svg, back.id);
      assert.ok(svg.indexOf(fg) > svg.indexOf(bg), what + ': the lower level is painted in front');
      const mix = part(fg, 'ch-mix');
      assert.ok(mix, what + ': the level in front is striped');
      assert.ok(!part(bg, 'ch-mix'), what + ': the level behind is not striped');
      // the stripes fill the front level's own outline with a chart-and-eye prefixed pattern, defined once in
      // this chart's <defs>, in the colour of the level behind it
      const ref = /fill="url\(#([^)]+)\)"/.exec(mix)[1];
      assert.ok(ref.startsWith('ch-anterior-' + eye + '-'), ref);
      const pat = defsOf(svg)[ref];
      assert.ok(pat && pat.startsWith('<pattern'), 'pattern ' + ref + ' is defined');
      assert.equal(svg.split('id="' + ref + '"').length - 1, 1, 'defined once');
      assert.ok(pat.includes('fill="' + CH.ink[CH.lesions[back.type].ink.fill] + '"'), what + ': striped in the colour of the level behind it');
      // and they stay inside the cornea (the whole level is clipped to it)
      assert.ok(part(fg, 'ch-body').includes('clip-path="url(#ch-anterior-' + eye + '-cornea)"'));
    }
    // clearly different heights: each shows its own band, no stripes, the higher one behind, whichever was said first
    for (const [a, b] of [[2, 1], [1, 3], [3, 1], [1, 2]]) {
      const hy = mk(eye, 'hyphema', {}, { size: mm(a) }), po = mk(eye, 'hypopyon', {}, { size: mm(b) });
      for (const order of [[hy, po], [po, hy]]) {
        const svg = render(eye, order);
        assert.ok(!svg.includes('ch-mix'), eye + ' ' + a + '/' + b + ': no stripes');
        const [tall, low] = a > b ? [hy, po] : [po, hy];
        assert.ok(svg.indexOf(groupOf(svg, low.id)) > svg.indexOf(groupOf(svg, tall.id)), eye + ' ' + a + '/' + b + ': the higher level is behind');
      }
    }
  }
  // two hyphaemas (same ink) are not striped; a resolved level behind gives faded stripes
  const two = render('OD', [mk('OD', 'hyphema', {}), mk('OD', 'hyphema', {})]);
  assert.ok(!two.includes('ch-mix'));
  const faded = render('OD', [mk('OD', 'hyphema', {}, { attrs: { status: 'resolved' } }), mk('OD', 'hypopyon', {})]);
  assert.match(defsOf(faded)[/fill="url\(#([^)]+)\)"/.exec(part(faded, 'ch-mix'))[1]], /fill-opacity="0\.3"/);
});

test('an id means the same thing in every chart of an eye (the app layers last visit\'s chart on the same page)', () => {
  // the app draws the previous visit's chart of the same eye under this one, in the same document, so a
  // url(#id) may resolve to the other chart's definition: what an id draws must depend only on the id
  const mm = w => ({ w, unit: 'mm' });
  for (const eye of EYES) {
    const scenes = [
      [mk(eye, 'hyphema', {}), mk(eye, 'hypopyon', {})],
      [mk(eye, 'hyphema', {}, { size: mm(8) }), mk(eye, 'hypopyon', {}, { size: mm(8) }), mk(eye, 'injection', { full: true })],
      [mk(eye, 'hypopyon', {}, { size: mm(3) }), mk(eye, 'hyphema', {}, { size: mm(2.7), attrs: { status: 'resolved' } })],
      [mk(eye, 'hypopyon', {}, { size: mm(2) }), mk(eye, 'hyphema', {}, { size: mm(2) }), mk(eye, 'pterygium', {}), mk(eye, 'sch', { clock: 7 })],
      TYPES.map((t, i) => mk(eye, t, { clock: (i % 12) + 1 })),
    ];
    const seen = {};
    scenes.forEach((fs, k) => {
      [undefined, { pupil: { size: '7 mm' } }].forEach(exam => {
        const defs = defsOf(render(eye, fs, { exam }));
        Object.keys(defs).forEach(id => {
          if (id in seen) assert.equal(defs[id], seen[id], eye + ' scene ' + k + ': ' + id + ' draws something else in another chart');
          else seen[id] = defs[id];
        });
      });
    });
    assert.ok(Object.keys(seen).some(id => /mix/.test(id)), 'the scenes exercise the stripe pattern');
  }
});

test('arc lesions follow the said extent, read clockwise', () => {
  // corneal vessels from 1 to 3 o'clock: upper right quadrant in both eyes
  for (const eye of EYES) {
    const f = mk(eye, 'corneal_nv', { clockFrom: 1, clockTo: 3 });
    const b = bbox(points(part(groupOf(render(eye, [f]), f.id), 'ch-body')));
    assert.ok(b.x0 > A.CX && b.y1 < A.CY + 6, eye + ' vessels in the upper right quadrant');
    // 9 to 3 going clockwise passes through 12: the superior half
    const top = mk(eye, 'tid', { clockFrom: 9, clockTo: 3 });
    const tb = bbox(points(part(groupOf(render(eye, [top]), top.id), 'ch-body')));
    assert.ok(tb.y1 < A.CY + 8 && tb.x0 < A.CX - 20 && tb.x1 > A.CX + 20, eye + ' superior half');
    // 3 to 9 clockwise passes through 6: the inferior half
    const bottom = mk(eye, 'tid', { clockFrom: 3, clockTo: 9 });
    const bb = bbox(points(part(groupOf(render(eye, [bottom]), bottom.id), 'ch-body')));
    assert.ok(bb.y0 > A.CY - 8, eye + ' inferior half');
  }
});

test('vessels: pannus grows inward from the limbus, injection outward on the conjunctiva', () => {
  const rl = A.R_LIMBUS * A.PX_PER_MM;
  const nv = mk('OD', 'corneal_nv', { clock: 12 });
  points(part(groupOf(render('OD', [nv]), nv.id), 'ch-body')).forEach(p => assert.ok(Math.hypot(p[0] - A.CX, p[1] - A.CY) <= rl + 0.5, 'pannus inside the limbus'));
  const inj = mk('OD', 'injection', { full: true });
  const body = part(groupOf(render('OD', [inj]), inj.id), 'ch-body');
  points(body).forEach(p => assert.ok(Math.hypot(p[0] - A.CX, p[1] - A.CY) >= rl - 0.5, 'injection outside the limbus'));
  const b = bbox(points(body));
  assert.ok(b.x0 < A.CX - rl && b.x1 > A.CX + rl && b.y0 < A.CY - rl && b.y1 > A.CY + rl, 'diffuse injection goes all the way round');
  assert.ok(body.includes('stroke="' + CH.ink.red + '"'));
});

test('injection is drawn on the band the resolver gives: the said radius, never onto the cornea', () => {
  // regression: the renderer drew every injection from the limbus out, whatever radius was said
  const P = A.PX_PER_MM;
  for (const eye of EYES) {
    for (const loc of [{ full: true }, { full: true, r: 11 }, { full: true, zone: 'limbus' }, { clockFrom: 1, clockTo: 4, r: 10 }, {}]) {
      const f = mk(eye, 'injection', loc);
      const g = CH.geo.resolveAnterior(f);
      const rs = points(part(groupOf(render(eye, [f]), f.id), 'ch-body')).map(p => Math.hypot(p[0] - A.CX, p[1] - A.CY));
      const what = eye + ' ' + JSON.stringify(loc);
      assert.ok(Math.min(...rs) >= Math.max(g.rInner, A.R_LIMBUS + 0.1) * P - 1.5, what + ': starts at the resolver\'s inner edge (' + Math.min(...rs).toFixed(1) + ')');
      assert.ok(Math.max(...rs) <= Math.max(g.rOuter, g.rInner + 1.2) * P + 1.5, what + ': ends at its outer edge (' + Math.max(...rs).toFixed(1) + ')');
    }
  }
  // ciliary flush at the limbus is a narrow perilimbal band; injection said far out leaves the limbus clear
  const flush = mk('OD', 'injection', { full: true, zone: 'limbus' }), far = mk('OD', 'injection', { full: true, r: 11 });
  const reach = f => Math.max(...points(part(groupOf(render('OD', [f]), f.id), 'ch-body')).map(p => Math.hypot(p[0] - A.CX, p[1] - A.CY)));
  const near = f => Math.min(...points(part(groupOf(render('OD', [f]), f.id), 'ch-body')).map(p => Math.hypot(p[0] - A.CX, p[1] - A.CY)));
  assert.ok(reach(flush) < 7.5 * P, 'ciliary flush stays near the limbus');
  assert.ok(near(far) > 9 * P, 'injection on the far conjunctiva leaves the perilimbal conjunctiva clear');
});

test('the resolver decides extent and band: all-round signs go 360 when no extent is said; conjunctival bands sit on their radius', () => {
  const P = A.PX_PER_MM;
  for (const eye of EYES) {
    // injection, arcus, rubeosis and TID are all-round by default (resolver: full, assumed extent)
    for (const type of ['injection', 'arcus', 'rubeosis', 'tid']) {
      const f = mk(eye, type, {});
      const g = CH.geo.resolveAnterior(f, A.R_PUPIL);
      assert.ok(g.full && g.assumed.includes('extent'), type + ': the resolver says all round');
      const grp = groupOf(render(eye, [f]), f.id);
      assert.equal(attr(grp, 'data-assumed').split(',').includes('extent'), true, type + ': extent listed as assumed');
      const pts = points(part(grp, 'ch-body'));
      const b = bbox(pts), k = g.r * P * 0.6;
      assert.ok(b.x0 < A.CX - k && b.x1 > A.CX + k && b.y0 < A.CY - k && b.y1 > A.CY + k, eye + ' ' + type + ': drawn all the way round');
      // in every quadrant, not just at the extremes
      [[1, -1], [1, 1], [-1, 1], [-1, -1]].forEach(([sx, sy]) => assert.ok(pts.some(p => (p[0] - A.CX) * sx > 2 && (p[1] - A.CY) * sy > 2), eye + ' ' + type + ': a quadrant is empty'));
      // and no "location assumed" cue: where it is was not guessed
      assert.ok(!grp.includes('ch-assumed'), type + ': no location cue');
    }
    // a subconjunctival haemorrhage band is centred on its radius and never crosses onto the cornea
    for (const loc of [{ clock: 3 }, { clockFrom: 11, clockTo: 1 }, { clock: 7, r: 10 }, { full: true }]) {
      const f = mk(eye, 'sch', loc);
      const g = CH.geo.resolveAnterior(f, A.R_PUPIL);
      const rs = points(part(groupOf(render(eye, [f]), f.id), 'ch-body')).map(p => Math.hypot(p[0] - A.CX, p[1] - A.CY));
      assert.ok(Math.min(...rs) >= (A.R_LIMBUS + 0.1) * P - 1.5, eye + ' sch ' + JSON.stringify(loc) + ': outside the limbus');
      assert.ok(Math.min(...rs) >= g.rInner * P - 1.5 && Math.max(...rs) <= g.rOuter * P + 1.5, eye + ' sch ' + JSON.stringify(loc) + ': inside the resolver band');
      const mid = (Math.min(...rs) + Math.max(...rs)) / 2 / P;
      assert.ok(Math.abs(mid - (g.rInner + g.rOuter) / 2) < 0.6, eye + ' sch ' + JSON.stringify(loc) + ': centred on its band (' + mid.toFixed(2) + ')');
    }
  }
});

test('a said graft size sets the drawn graft diameter; 8 mm when nothing is said', () => {
  const radius = size => {
    const f = mk('OD', 'graft', {}, { size });
    const g = groupOf(render('OD', [f]), f.id);
    assert.ok(!g.includes('ch-fallback'), JSON.stringify(size) + ': drawn as a graft');
    return +attr(tags(part(g, 'ch-body'), 'circle')[0], 'r') / A.PX_PER_MM;
  };
  assert.equal(radius(null), 4);
  assert.equal(radius({ w: 7, unit: 'mm' }), 3.5);
  assert.ok(Math.abs(radius({ w: 9.5, unit: 'mm' }) - 4.75) < 0.01);
  assert.equal(radius({ w: 2, unit: 'ch' }), 4, 'clock hours are not a diameter');
  assert.equal(radius({ w: 'big', unit: 'mm' }), 4);
  // the biggest graft and its sutures stay inside the limbus
  const f = mk('OD', 'graft', {}, { size: { w: 30, unit: 'mm' } });
  points(part(groupOf(render('OD', [f]), f.id), 'ch-body')).forEach(p => assert.ok(Math.hypot(p[0] - A.CX, p[1] - A.CY) <= A.R_LIMBUS * A.PX_PER_MM, 'inside the limbus'));
});

test('lens signs stay inside the pupil; sutures count their ticks', () => {
  const rp = 2.5 * A.PX_PER_MM;
  for (const type of ['pco', 'cataract']) {
    const f = mk('OS', type, {});
    points(part(groupOf(render('OS', [f], { exam: { pupil: { size: '5' } } }), f.id), 'ch-body'))
      .forEach(p => assert.ok(Math.hypot(p[0] - A.CX, p[1] - A.CY) <= rp + 0.5, type + ' inside the pupil'));
  }
  const ticks = f => (attr(tags(part(groupOf(render('OD', [f]), f.id), 'ch-body'), 'path').pop(), 'd').match(/M/g) || []).length;
  assert.equal(ticks(mk('OD', 'sutures', { clock: 10 })), 1, 'one suture at one clock position');
  assert.ok(ticks(mk('OD', 'sutures', { clockFrom: 10, clockTo: 2 })) >= 3, 'several across an arc');
  assert.equal(ticks(mk('OD', 'sutures', { clock: 10 }, { attrs: { count: 4 } })), 4, 'the said count wins');
  assert.equal(ticks(mk('OD', 'sutures', { full: true })), 16, 'a running suture');
});

test('a spoken count (a number or a count word) sets how many ticks and dots are drawn', () => {
  const ticks = f => (attr(tags(part(groupOf(render('OD', [f]), f.id), 'ch-body'), 'path').pop(), 'd').match(/M/g) || []).length;
  const arc = { clockFrom: 10, clockTo: 2 };
  const dflt = ticks(mk('OD', 'sutures', arc));
  assert.equal(ticks(mk('OD', 'sutures', { clock: 3 }, { attrs: { count: 'single' } })), 1, 'single');
  assert.equal(ticks(mk('OD', 'sutures', arc, { attrs: { count: 'single' } })), 1, 'single, even across an arc');
  assert.equal(ticks(mk('OD', 'sutures', { clock: 3 }, { attrs: { count: 'few' } })), 3, 'a few');
  assert.equal(ticks(mk('OD', 'sutures', { clock: 3 }, { attrs: { count: 'a few' } })), 3, '"a few"');
  assert.equal(ticks(mk('OD', 'sutures', { clock: 3 }, { attrs: { count: 'several' } })), 5, 'several');
  assert.equal(ticks(mk('OD', 'sutures', arc, { attrs: { count: '3' } })), 3, 'a numeric string');
  assert.ok(ticks(mk('OD', 'sutures', arc, { attrs: { count: 'numerous' } })) > dflt, 'numerous is more than the default');
  assert.equal(ticks(mk('OD', 'sutures', arc, { attrs: { count: 'gibberish' } })), dflt, 'an unknown word keeps the default');
  // dots: one circle per dot in the top layer of the body (each dot has a paper rim under it)
  const dots = f => tags(part(groupOf(render('OS', [f]), f.id), 'ch-body'), 'circle').length / 2;
  const kp = extra => mk('OS', 'kp', {}, extra);
  const base = dots(kp());
  assert.ok(base >= 6, 'a default patch of KP');
  assert.equal(dots(kp({ attrs: { count: 'single' } })), 1, 'a single KP');
  const one = groupOf(render('OS', [kp({ id: 'one', attrs: { count: 'single' } })]), 'one');
  const c = tags(part(one, 'ch-body'), 'circle').pop();
  assert.equal(+attr(c, 'cx'), +attr(one, 'data-cx'), 'a single dot sits where it was said');
  assert.equal(dots(kp({ attrs: { count: 'few' } })), 3, 'a few KP');
  assert.ok(dots(kp({ attrs: { count: 'numerous' } })) > base, 'numerous KP is more than the default');
  assert.equal(dots(kp({ attrs: { count: 7 } })), 7, 'a number');
  for (const v of [0, -3, 1e9, NaN, '', 'scattered', 'multiple', {}, [], null, true]) {
    const svg = render('OS', [kp({ attrs: { count: v } }), mk('OS', 'sutures', arc, { attrs: { count: v } })]);
    assertClean(svg, 'count ' + String(v));
    assert.equal(groups(svg).length, 2);
  }
});

test('an unknown glyph key or lesion type falls back to a labelled outline', () => {
  CH.lesions.__test_new = { id: '__test_new', chart: 'anterior', cat: 'cornea', label: 'Brand new sign', abbr: 'BNS', geom: 'point', glyph: 'no_such_glyph', ink: { stroke: 'blue' }, zone: 'paracentral', size: { w: 2, unit: 'mm' } };
  CH.lesions.__test_noink = { id: '__test_noink', chart: 'anterior', geom: 'point', glyph: 'constructor', zone: 'paracentral' };
  try {
    for (const eye of EYES) {
      const f = mk(eye, '__test_new', { clock: 2 });
      const svg = render(eye, [f, mk(eye, '__test_noink', { clock: 7 })], { selectedId: f.id });
      assertClean(svg);
      const g = groupOf(svg, f.id);
      assert.ok(g.includes('class="ch-fallback"'), 'outline');
      assert.match(g, />BNS<\/text>/, 'labelled');
      assert.ok(g.includes('stroke="' + CH.ink.blue + '"'), 'in the lesion ink');
      assert.equal(groups(svg).length, 2);
      assert.match(svg, />__test_noink<\/text>/);
    }
  } finally { delete CH.lesions.__test_new; delete CH.lesions.__test_noink; }
  // a type that is not in the catalogue at all, but has an explicit position
  const svg = render('OD', [{ id: 'q', eye: 'OD', chart: 'anterior', type: 'whatsit', loc: { clock: 4, r: 3 } }]);
  assertClean(svg);
  assert.ok(groupOf(svg, 'q').includes('class="ch-fallback"'));
  assert.match(groupOf(svg, 'q'), />whatsit<\/text>/);
  // the label sits off the pupil, on the side away from the corneal centre, and its number does not cover it
  const rp = A.R_PUPIL * A.PX_PER_MM;
  for (const eye of EYES) {
    for (const h of [1, 2, 4, 5, 7, 8, 10, 11]) {
      const f = { id: 'u' + h, eye, chart: 'anterior', type: 'not_a_lesion', loc: { clock: h, r: 3 } };
      const out = render(eye, [f]);
      const label = tags(groupOf(out, f.id), 'text').pop();
      const tx = +attr(label, 'x'), ty = +attr(label, 'y'), half = 'not_a_lesion'.length * 2.3;
      const box = { x0: tx - half, x1: tx + half, y0: ty - 7, y1: ty + 2 };
      const dx = Math.max(box.x0 - A.CX, 0, A.CX - box.x1), dy = Math.max(box.y0 - A.CY, 0, A.CY - box.y1);
      assert.ok(Math.hypot(dx, dy) > rp, eye + ' ' + h + ': the label is off the pupil');
      const num = tags(numberOf(out, f.id), 'circle')[0];
      const cx = +attr(num, 'cx'), cy = +attr(num, 'cy'), r = +attr(num, 'r');
      const ex = Math.max(box.x0 - cx, 0, cx - box.x1), ey = Math.max(box.y0 - cy, 0, cy - box.y1);
      assert.ok(Math.hypot(ex, ey) > r, eye + ' ' + h + ': the number does not cover the label');
    }
  }
});

test('everything stays on the paper, even at the drawing limit', () => {
  for (const eye of EYES) {
    for (const type of TYPES) {
      for (const clock of [12, 1.5, 3, 4.5, 6, 7.5, 9, 10.5]) {
        const f = mk(eye, type, { clock, r: A.R_MAX }, { size: { w: 4, h: 4, unit: 'mm' }, attrs: { status: 'sealed' } });
        const svg = render(eye, [f], { selectedId: f.id });
        const g = groupOf(svg, f.id);
        if (!g) continue;
        // the hit target and the number must be reachable; drawing is clipped to the paper anyway
        const num = tags(numberOf(svg, f.id), 'circle')[0];
        assert.ok(+attr(num, 'cx') >= 7 && +attr(num, 'cx') <= W - 7 && +attr(num, 'cy') >= 7 && +attr(num, 'cy') <= H - 7, type + ' callout on paper at ' + clock);
        assert.ok(+attr(g, 'data-cx') >= 0 && +attr(g, 'data-cx') <= W && +attr(g, 'data-cy') >= 0 && +attr(g, 'data-cy') <= H, type + ' anchor on paper at ' + clock);
        if (CH.lesions[type].geom === 'point') {
          const b = bbox(points(part(g, 'ch-body')));
          assert.ok(b.x0 >= 0 && b.x1 <= W && b.y0 >= 0 && b.y1 <= H, type + ' body on paper at ' + clock + ' ' + JSON.stringify(b));
        }
      }
    }
    assert.ok(render(eye, []).includes('<g class="ch-findings" clip-path="url(#ch-anterior-' + eye + '-paper)">'));
  }
});

/* ── robustness ───────────────────────────────────────────────────────────── */
test('hostile and incomplete input never throws and never prints NaN, undefined or null', () => {
  const junk = [undefined, null, NaN, Infinity, -Infinity, '', 'x', 0, -1, 1e9, {}, [], true, () => 1];
  assertClean(CH.anterior.svg());
  assertClean(CH.anterior.svg(null));
  assertClean(CH.anterior.svg('nope'));
  assertClean(CH.anterior.svg({}));
  junk.forEach(j => {
    assertClean(CH.anterior.svg({ eye: j, findings: j, exam: j, selectedId: j, labels: j }), 'opts all ' + String(j));
    assertClean(CH.anterior.svg({ eye: 'OD', findings: [j, j], exam: { pupil: j, sle: j }, selectedId: 'a', labels: { a: j } }), 'findings of ' + String(j));
    assertClean(CH.anterior.svg({ eye: 'OS', findings: [], exam: { pupil: { size: j }, sle: { ns: j, cortical: j, psc: j } } }), 'exam of ' + String(j));
  });
  for (const type of TYPES.concat(['', 'nonsense', 'constructor', '__proto__', 'toString', 'hasOwnProperty'])) {
    for (const j of junk) {
      const variants = [
        { id: j, eye: 'OD', chart: 'anterior', type, loc: j, size: j, attrs: j, assumed: j },
        { id: 'a', eye: 'OD', chart: 'anterior', type, loc: { clock: j, clockFrom: j, clockTo: j, full: j, zone: j, r: j, at: j, ref: j, quadrant: j } },
        { id: 'a', eye: 'OD', chart: 'anterior', type, loc: { clock: 5, zone: 'paracentral' }, size: { w: j, h: j, unit: j }, attrs: { status: j, count: j, depth: j, height: j } },
        { id: 'a', eye: 'OD', chart: 'anterior', type, loc: { clock: 5, clockFrom: 2, clockTo: j } },
        { id: 'a', eye: 'OD', chart: 'anterior', type, loc: { clock: 5, ref: { landmark: 'limbus', dist: j, unit: j, dir: j } } },
        { id: 'a', eye: 'OD', chart: 'anterior', type, loc: { clock: 3, r: typeof j === 'number' ? j : 2 } },
      ];
      for (const f of variants) {
        let svg;
        assert.doesNotThrow(() => { svg = CH.anterior.svg({ eye: 'OD', findings: [f], selectedId: 'a', labels: { a: j } }); }, type + ' ' + String(j));
        assertClean(svg, type + ' with ' + String(j));
      }
    }
  }
  // a type that is not a string
  junk.forEach(j => assertClean(CH.anterior.svg({ eye: 'OD', findings: [{ id: 'a', eye: 'OD', chart: 'anterior', type: j, loc: { clock: 3, r: 3 } }] }), 'type ' + String(j)));
});

test('text from the record is escaped', () => {
  const f = mk('OD', 'foreign_body', { clock: 3, zone: 'paracentral' }, { id: 'a"><script>x</script>' });
  const svg = render('OD', [f], { labels: { [f.id]: '<b>' }, selectedId: f.id });
  assert.ok(!/<script/.test(svg) && !/<b>/.test(svg));
  assertWellFormed(svg);
  assert.equal(groups(svg).length, 1);
});
