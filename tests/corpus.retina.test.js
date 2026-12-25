/* Retina clinic corpus: how a vitreoretinal surgeon actually dictates at the
 * indirect ophthalmoscope, in the injection clinic and at post-op visits.
 *
 * Each case is either one utterance through the grammar (CH.parser.parse with
 * a stated starting ctx) or a sequence of utterances through CH.store.ingest
 * (corrections + shorthand + grammar + record, context carried between them).
 *
 * Assertions are clinical: eye, lesion type, clock / clockwise range /
 * quadrant mirrored per eye, zone, size, macula status, field values. Every
 * case collects all its mismatches and reports them together with what was
 * actually charted, so one failure message tells the whole story.
 *
 * Laterality reminder: charts are drawn as the examiner faces the patient.
 *   OD: nasal 3, temporal 9, superotemporal 10.5, superonasal 1.5, inferotemporal 7.5, inferonasal 4.5
 *   OS: nasal 9, temporal 3, superotemporal 1.5, superonasal 10.5, inferotemporal 4.5, inferonasal 7.5
 */
const test = require('node:test');
const assert = require('node:assert/strict');

require('../js/catalog.js');
require('../js/parser.js');
require('../js/fundus.js');
require('../js/anterior.js');
require('../js/summary.js');
require('../js/macros.js');
require('../js/store.js');
const CH = globalThis.CH;
const store = CH.store;
const today = new Date(2026, 9, 6);

/* ── grammar helpers (single utterance) ─────────────────────────────────── */
const C = (eye = null, section = null, capture = null) => ({ eye, section, capture });
const P = (text, ctx) => CH.parser.parse(text, ctx || C());
const acts = (r, k) => r.actions.filter(a => a.kind === k);
const fnds = r => acts(r, 'finding').map(a => a.finding);
const flds = r => acts(r, 'field');
const fld = (r, path, eye) => flds(r).find(a => a.path === path && (eye === undefined || a.eye === eye));
const fval = (r, path, eye) => { const f = fld(r, path, eye); return f ? f.value : undefined; };
const ofType = (fs, t) => fs.filter(f => f.type === t);
const attrs = f => (f && f.attrs) || {};
const clocks = fs => fs.map(f => f.loc.clock).sort((a, b) => a - b);

/* ── store helpers (sequences) ──────────────────────────────────────────── */
function fresh() { store.init(); store.newRecord(today); }
function say(...utts) { return utts.map(u => store.ingest(u, { source: 'voice' })); }
const rec = () => store.state.record;
const sf = (eye, type) => rec().findings.filter(f => (!eye || f.eye === eye) && (!type || f.type === type));
const ef = (eye, path) => CH.schema.get(rec().eyes[eye], path);
const pf = path => CH.schema.get(rec(), path);

/* ── reporting ──────────────────────────────────────────────────────────── */
function fdesc(f) {
  const l = f.loc || {};
  let s = `${f.eye} ${f.type}`;
  if (l.clock != null) s += ` @${l.clock}`;
  if (l.clockFrom != null || l.clockTo != null) s += ` ${l.clockFrom}->${l.clockTo}`;
  if (l.full) s += ' 360';
  if (l.zone) s += ` zone=${l.zone}`;
  if (l.quadrant) s += ` q=${l.quadrant}`;
  if (l.at) s += ` at=${l.at}`;
  if (l.ref) s += ` ref=${JSON.stringify(l.ref)}`;
  if (f.size) s += ` size=${JSON.stringify(f.size)}`;
  if (f.attrs && Object.keys(f.attrs).length) s += ` attrs=${JSON.stringify(f.attrs)}`;
  if (f.note) s += ` note=${JSON.stringify(f.note)}`;
  return s;
}
function adesc(a) {
  switch (a.kind) {
    case 'finding': return 'finding ' + fdesc(a.finding);
    case 'field': return `field ${a.path}[${a.eye}]=${JSON.stringify(a.value)}(${a.mode})`;
    case 'amend': return 'amend ' + JSON.stringify(a.patch);
    case 'update': return 'update ' + JSON.stringify({ eye: a.eye, match: a.match, set: a.set });
    case 'context': return `context eye=${a.eye} section=${a.section}`;
    case 'command': return 'command ' + a.name;
    default: return a.kind + ' ' + JSON.stringify(a.text);
  }
}
const rdump = r => '[' + r.actions.map(adesc).join(' | ') + '] ctx=' + JSON.stringify(r.ctx);
function flat(obj, pre, out) {
  for (const k in obj) {
    const v = obj[k];
    if (v && typeof v === 'object' && !Array.isArray(v)) flat(v, pre + k + '.', out);
    else if (v !== '' && v != null && !Array.isArray(v)) out.push(pre + k + '=' + JSON.stringify(v));
  }
  return out;
}
function sdump() {
  const r = rec();
  const pat = flat({ history: r.history, visit: r.visit, assessment: r.assessment, plan: r.plan, followUp: r.followUp }, '', []);
  return '\n    findings: ' + (r.findings.map(fdesc).join(' | ') || '(none)') +
    '\n    OD: ' + flat(r.eyes.OD, '', []).join(', ') +
    '\n    OS: ' + flat(r.eyes.OS, '', []).join(', ') +
    '\n    patient: ' + pat.join(', ') +
    '\n    ctx: ' + JSON.stringify(store.state.ctx);
}

/** Soft assertions: collect every clinical mismatch, then fail once with the full picture. */
function expectations(dump) {
  const errs = [];
  const c = (ok, msg) => { if (!ok) errs.push(msg); return !!ok; };
  c.eq = (got, want, msg) => c(got === want, `${msg}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
  c.match = (got, rx, msg) => c(typeof got === 'string' && rx.test(got), `${msg}: expected ${rx}, got ${JSON.stringify(got)}`);
  c.done = () => { if (errs.length) assert.fail('\n  - ' + errs.join('\n  - ') + '\n  GOT: ' + dump()); };
  return c;
}
const forParse = r => expectations(() => rdump(r));
const forStore = () => expectations(sdump);

/* ═══ 1. Retinal detachment work-up (single utterances at the indirect) ═══ */

test('R01 macula-off superior bullous RD 9 to 3 with a HST at 12 just posterior to the ora (OD)', () => {
  const r = P("macula off superior bullous RD from 9 to 3 with a horseshoe tear at 12 o'clock just posterior to the ora", C('OD', 'fundus'));
  const c = forParse(r); const fs = fnds(r);
  const rd = ofType(fs, 'rd')[0], t = ofType(fs, 'horseshoe_tear')[0];
  c.eq(fs.length, 2, 'finding count (RD + tear)');
  if (c(rd, 'RD drawn')) {
    c.eq(rd.eye, 'OD', 'RD eye'); c.eq(rd.loc.clockFrom, 9, 'RD from'); c.eq(rd.loc.clockTo, 3, 'RD to');
    c.eq(attrs(rd).maculaOn, false, 'RD macula off'); c.eq(attrs(rd).bullous, true, 'RD bullous');
  }
  if (c(t, 'tear drawn')) {
    c.eq(t.eye, 'OD', 'tear eye'); c.eq(t.loc.clock, 12, 'tear clock');
    c(t.loc.zone === 'ora' || (t.loc.ref && t.loc.ref.landmark === 'ora'), 'tear placed at / just behind the ora, got zone=' + t.loc.zone + ' ref=' + JSON.stringify(t.loc.ref));
    c.eq(attrs(t).maculaOn, undefined, 'macula status belongs to the RD, not the tear');
  }
  c.done();
});

test('R02 two tears superotemporally at 10:30 and 11 (OD)', () => {
  const r = P('two tears superotemporally at 10:30 and 11', C('OD', 'fundus'));
  const c = forParse(r); const t = ofType(fnds(r), 'horseshoe_tear');
  c.eq(t.length, 2, 'two tears');
  c.eq(JSON.stringify(clocks(t)), JSON.stringify([10.5, 11]), 'tear clocks');
  c(t.every(f => f.eye === 'OD'), 'all OD');
  c.done();
});

test('R03 two horseshoe tears superotemporally at 1 and 1:30 (OS mirror)', () => {
  const r = P('two horseshoe tears superotemporally at 1 and 1:30', C('OS', 'fundus'));
  const c = forParse(r); const t = ofType(fnds(r), 'horseshoe_tear');
  c.eq(t.length, 2, 'two tears');
  c.eq(JSON.stringify(clocks(t)), JSON.stringify([1, 1.5]), 'tear clocks');
  c(t.every(f => f.eye === 'OS'), 'all OS');
  c.done();
});

test('R04 lattice with atrophic holes inferotemporally (OS: 4:30)', () => {
  const r = P('lattice with atrophic holes inferotemporally', C('OS', 'fundus'));
  const c = forParse(r); const fs = fnds(r);
  const lat = ofType(fs, 'lattice')[0], h = ofType(fs, 'atrophic_hole')[0];
  if (c(lat, 'lattice drawn')) { c.eq(lat.eye, 'OS', 'lattice eye'); c.eq(lat.loc.clock, 4.5, 'lattice clock (OS inferotemporal)'); }
  if (c(h, 'atrophic holes drawn')) { c.eq(h.eye, 'OS', 'holes eye'); c.eq(h.loc.clock, 4.5, 'holes clock (OS inferotemporal)'); }
  c.done();
});

test('R05 lattice degeneration with atrophic holes from 7 to 8 (OD)', () => {
  const r = P('lattice degeneration with atrophic holes from 7 to 8', C('OD', 'fundus'));
  const c = forParse(r); const fs = fnds(r);
  const lat = ofType(fs, 'lattice')[0];
  if (c(lat, 'lattice drawn')) { c.eq(lat.loc.clockFrom, 7, 'lattice from'); c.eq(lat.loc.clockTo, 8, 'lattice to'); }
  c.eq(ofType(fs, 'atrophic_hole').length >= 1, true, 'atrophic holes drawn');
  c.done();
});

test('R06 fresh PVD with Weiss ring and tobacco dust', () => {
  const r = P('fresh PVD with Weiss ring and tobacco dust', C('OD', 'fundus'));
  const c = forParse(r); const fs = fnds(r);
  c.eq(ofType(fs, 'pvd').length, 1, 'one PVD (Weiss ring is the same finding)');
  c.eq(ofType(fs, 'vitreous_pigment').length, 1, 'tobacco dust charted');
  c.eq(fs.length, 2, 'finding count');
  c(fs.every(f => f.eye === 'OD'), 'all OD');
  c.done();
});

test('R07 "no PVR" draws nothing but is recorded', () => {
  const r = P('no PVR', C('OD', 'fundus'));
  const c = forParse(r);
  c.eq(fnds(r).length, 0, 'no findings');
  c.eq(acts(r, 'amend').length, 0, 'no amend');
  c(flds(r).some(a => a.path === 'fundus.pvr' || /pvr/i.test(a.value)), 'pertinent negative "no PVR" written to a field');
  c.done();
});

test('R08 demarcation line inferiorly (OS)', () => {
  const r = P('demarcation line inferiorly', C('OS', 'fundus'));
  const c = forParse(r); const f = ofType(fnds(r), 'demarcation_line')[0];
  if (c(f, 'demarcation line drawn')) { c.eq(f.eye, 'OS', 'eye'); c.eq(f.loc.clock, 6, 'clock'); c.eq(f.loc.quadrant, 'inferior', 'quadrant'); }
  c.done();
});

test('R09 chronic inferior RD from 4 to 8 with a demarcation line', () => {
  const r = P('chronic inferior RD from 4 to 8 with a demarcation line', C('OD', 'fundus'));
  const c = forParse(r); const fs = fnds(r); const rd = ofType(fs, 'rd')[0];
  if (c(rd, 'RD drawn')) { c.eq(rd.loc.clockFrom, 4, 'RD from'); c.eq(rd.loc.clockTo, 8, 'RD to'); }
  c.eq(ofType(fs, 'demarcation_line').length, 1, 'demarcation line drawn');
  c.done();
});

test('R10 inferior detachment with shifting fluid', () => {
  const r = P('inferior detachment with shifting fluid', C('OD', 'fundus'));
  const c = forParse(r); const fs = fnds(r); const rd = ofType(fs, 'rd')[0];
  if (c(rd, 'RD drawn')) { c.eq(rd.loc.clock, 6, 'clock'); c.eq(rd.loc.quadrant, 'inferior', 'quadrant'); }
  c.eq(fs.length, 1, 'shifting fluid is part of the detachment, not a second lesion');
  c.done();
});

test('R11 giant tear from 1 to 4 (OD)', () => {
  const r = P('giant tear from 1 to 4', C('OD', 'fundus'));
  const c = forParse(r); const f = ofType(fnds(r), 'giant_tear')[0];
  if (c(f, 'GRT drawn')) { c.eq(f.loc.clockFrom, 1, 'from'); c.eq(f.loc.clockTo, 4, 'to'); }
  c.done();
});

test('R12 GRT from eleven to three in words (OS)', () => {
  const r = P('GRT from eleven to three', C('OS', 'fundus'));
  const c = forParse(r); const f = ofType(fnds(r), 'giant_tear')[0];
  if (c(f, 'GRT drawn')) { c.eq(f.eye, 'OS', 'eye'); c.eq(f.loc.clockFrom, 11, 'from'); c.eq(f.loc.clockTo, 3, 'to'); }
  c.done();
});

test('R13 dialysis inferotemporally (OD: 7:30)', () => {
  const r = P('dialysis inferotemporally', C('OD', 'fundus'));
  const c = forParse(r); const f = ofType(fnds(r), 'dialysis')[0];
  if (c(f, 'dialysis drawn')) { c.eq(f.eye, 'OD', 'eye'); c.eq(f.loc.clock, 7.5, 'clock'); }
  c.done();
});

test('R14 dialysis inferotemporally (OS: 4:30)', () => {
  const r = P('dialysis inferotemporally', C('OS', 'fundus'));
  const c = forParse(r); const f = ofType(fnds(r), 'dialysis')[0];
  if (c(f, 'dialysis drawn')) { c.eq(f.eye, 'OS', 'eye'); c.eq(f.loc.clock, 4.5, 'clock'); }
  c.done();
});

test('R15 macula-on temporal detachment from 1 to 5 with a HST at 2 (OS)', () => {
  const r = P("macula on temporal detachment from 1 to 5 with a horseshoe tear at 2 o'clock", C('OS', 'fundus'));
  const c = forParse(r); const fs = fnds(r);
  const rd = ofType(fs, 'rd')[0], t = ofType(fs, 'horseshoe_tear')[0];
  if (c(rd, 'RD drawn')) { c.eq(rd.loc.clockFrom, 1, 'RD from'); c.eq(rd.loc.clockTo, 5, 'RD to'); c.eq(attrs(rd).maculaOn, true, 'macula on'); }
  if (c(t, 'tear drawn')) c.eq(t.loc.clock, 2, 'tear clock');
  c.eq(fs.length, 2, 'finding count');
  c.done();
});

test('R16 HST at 1 o\'clock 2 disc diameters posterior to the ora', () => {
  const r = P("horseshoe tear at 1 o'clock 2 disc diameters posterior to the ora", C('OD', 'fundus'));
  const c = forParse(r); const t = ofType(fnds(r), 'horseshoe_tear')[0];
  if (c(t, 'tear drawn')) {
    c.eq(t.loc.clock, 1, 'clock');
    const ref = t.loc.ref || {};
    c.eq(ref.landmark, 'ora', 'ref landmark'); c.eq(ref.dist, 2, 'ref dist'); c.eq(ref.unit, 'DD', 'ref unit'); c.eq(ref.dir, 'posterior', 'ref dir');
    c(!t.size || t.size.w !== 2, 'the 2 DD is a distance, not the tear size');
  }
  c.done();
});

test('R17 total retinal detachment macula off', () => {
  const r = P('total retinal detachment macula off', C('OD', 'fundus'));
  const c = forParse(r); const rd = ofType(fnds(r), 'rd')[0];
  if (c(rd, 'RD drawn')) { c.eq(rd.loc.full, true, 'total = 360'); c.eq(attrs(rd).maculaOn, false, 'macula off'); }
  c.done();
});

test('R18 HST at 11 with a cuff of subretinal fluid is one finding', () => {
  const r = P("horseshoe tear at 11 o'clock with a cuff of subretinal fluid", C('OD', 'fundus'));
  const c = forParse(r); const fs = fnds(r);
  c.eq(fs.length, 1, 'one finding');
  if (c(fs[0] && fs[0].type === 'horseshoe_tear', 'tear drawn')) { c.eq(fs[0].loc.clock, 11, 'clock'); c.eq(attrs(fs[0]).srf, true, 'SRF attribute'); }
  c.done();
});

test('R19 retinoschisis inferotemporally both eyes (mirrored)', () => {
  const r = P('retinoschisis inferotemporally both eyes', C(null, 'fundus'));
  const c = forParse(r); const fs = ofType(fnds(r), 'retinoschisis');
  c.eq(fs.length, 2, 'one per eye');
  const od = fs.find(f => f.eye === 'OD'), os = fs.find(f => f.eye === 'OS');
  if (c(od, 'OD schisis')) c.eq(od.loc.clock, 7.5, 'OD clock');
  if (c(os, 'OS schisis')) c.eq(os.loc.clock, 4.5, 'OS clock');
  c.done();
});

test('R20 no tears no detachment no PVR', () => {
  const r = P('no tears no detachment no PVR', C('OD', 'fundus'));
  const c = forParse(r);
  c.eq(fnds(r).length, 0, 'no findings');
  c.match(fval(r, 'fundus.periphery', 'OD'), /no tears/, 'periphery text');
  c.done();
});

test('R21 positive Shafer sign', () => {
  const r = P('positive shafer sign', C('OD', 'fundus'));
  const c = forParse(r);
  c.eq(ofType(fnds(r), 'vitreous_pigment').length, 1, 'pigment in the vitreous charted');
  c.done();
});

test('R22 no tobacco dust', () => {
  const r = P('no tobacco dust', C('OS', 'fundus'));
  const c = forParse(r);
  c.eq(fnds(r).length, 0, 'no findings');
  c.match(fval(r, 'fundus.vitreous', 'OS'), /no tobacco dust/, 'vitreous text');
  c.done();
});

test('R23 operculated hole at 12 near the ora with a small cuff of SRF', () => {
  const r = P('operculated hole at 12 near the ora with a small cuff of subretinal fluid', C('OD', 'fundus'));
  const c = forParse(r); const fs = fnds(r); const h = ofType(fs, 'operculated_hole')[0];
  c.eq(fs.length, 1, 'one finding');
  if (c(h, 'operculated hole drawn')) { c.eq(h.loc.clock, 12, 'clock'); c.eq(h.loc.zone, 'ora', 'zone'); c.eq(attrs(h).srf, true, 'SRF attribute'); }
  c.done();
});

test('R24 RD 12 to 6 macula off with horseshoe tears at 1 and 2', () => {
  const r = P("retinal detachment from 12 to 6 macula off with horseshoe tears at 1 and 2 o'clock", C('OD', 'fundus'));
  const c = forParse(r); const fs = fnds(r);
  const rd = ofType(fs, 'rd')[0], t = ofType(fs, 'horseshoe_tear');
  if (c(rd, 'RD drawn')) { c.eq(rd.loc.clockFrom, 12, 'RD from'); c.eq(rd.loc.clockTo, 6, 'RD to'); c.eq(attrs(rd).maculaOn, false, 'macula off'); }
  c.eq(t.length, 2, 'two tears');
  c.eq(JSON.stringify(clocks(t)), JSON.stringify([1, 2]), 'tear clocks');
  c.done();
});

test('R25 HST at eleven thirty anterior to the equator (number words)', () => {
  const r = P('horseshoe tear at eleven thirty anterior to the equator', C('OD', 'fundus'));
  const c = forParse(r); const t = ofType(fnds(r), 'horseshoe_tear')[0];
  if (c(t, 'tear drawn')) { c.eq(t.loc.clock, 11.5, 'clock'); c.eq(t.loc.zone, 'ant_equator', 'zone'); }
  c.done();
});

test('R26 bullous superotemporal RD macula on (OS: 1:30)', () => {
  const r = P('bullous superotemporal RD macula on', C('OS', 'fundus'));
  const c = forParse(r); const rd = ofType(fnds(r), 'rd')[0];
  if (c(rd, 'RD drawn')) {
    c.eq(rd.eye, 'OS', 'eye'); c.eq(rd.loc.clock, 1.5, 'clock (OS superotemporal)'); c.eq(rd.loc.quadrant, 'superotemporal', 'quadrant');
    c.eq(attrs(rd).maculaOn, true, 'macula on'); c.eq(attrs(rd).bullous, true, 'bullous');
  }
  c.done();
});

test('R27 HST one disc diameter at 1 o\'clock (size)', () => {
  const r = P("horseshoe tear at 1 o'clock one disc diameter", C('OD', 'fundus'));
  const c = forParse(r); const t = ofType(fnds(r), 'horseshoe_tear')[0];
  if (c(t, 'tear drawn')) { c.eq(t.loc.clock, 1, 'clock'); c.eq(t.size && t.size.w, 1, 'size'); c.eq(t.size && t.size.unit, 'DD', 'unit'); }
  c.done();
});

test('R28 lattice 2 clock hours superotemporally (OD)', () => {
  const r = P('lattice 2 clock hours superotemporally', C('OD', 'fundus'));
  const c = forParse(r); const f = ofType(fnds(r), 'lattice')[0];
  if (c(f, 'lattice drawn')) { c.eq(f.loc.clock, 10.5, 'clock'); c.eq(f.size && f.size.w, 2, 'extent'); c.eq(f.size && f.size.unit, 'ch', 'unit clock hours'); }
  c.done();
});

test('R29 choroidal nevus 3 by 2 disc diameters inferonasally (OS: 7:30)', () => {
  const r = P('choroidal nevus 3 by 2 disc diameters inferonasally', C('OS', 'fundus'));
  const c = forParse(r); const f = ofType(fnds(r), 'nevus')[0];
  if (c(f, 'nevus drawn')) { c.eq(f.loc.clock, 7.5, 'clock (OS inferonasal)'); c.eq(f.size && f.size.w, 3, 'w'); c.eq(f.size && f.size.h, 2, 'h'); c.eq(f.size && f.size.unit, 'DD', 'unit'); }
  c.done();
});

/* ═══ 2. Post-op ═════════════════════════════════════════════════════════ */

test('P01 gas bubble 60 percent', () => {
  const r = P('gas bubble 60 percent', C('OD', 'fundus'));
  const c = forParse(r); const g = ofType(fnds(r), 'gas');
  c.eq(g.length, 1, 'one gas finding');
  if (g[0]) c.eq(attrs(g[0]).percent, 60, 'percent');
  c.done();
});

test('P02 gas fill sixty percent (words)', () => {
  const r = P('gas fill sixty percent', C('OS', 'fundus'));
  const c = forParse(r); const g = ofType(fnds(r), 'gas');
  c.eq(g.length, 1, 'one gas finding');
  if (g[0]) { c.eq(g[0].eye, 'OS', 'eye'); c.eq(attrs(g[0]).percent, 60, 'percent'); }
  c.done();
});

test('P03 SF6 bubble 80 percent is one gas finding', () => {
  const r = P('SF6 bubble 80 percent', C('OD', 'fundus'));
  const c = forParse(r); const fs = fnds(r);
  c.eq(fs.length, 1, 'one finding (SF6 and bubble are the same gas)');
  const g = ofType(fs, 'gas')[0];
  if (c(g, 'gas drawn')) c.eq(attrs(g).percent, 80, 'percent');
  c.done();
});

test('P04 C3F8 20 percent', () => {
  const r = P('c3f8 20 percent', C('OD', 'fundus'));
  const c = forParse(r); const g = ofType(fnds(r), 'gas')[0];
  if (c(g, 'gas drawn')) c.eq(attrs(g).percent, 20, 'percent');
  c.done();
});

test('P05 oil fill', () => {
  const r = P('oil fill', C('OD', 'fundus'));
  const c = forParse(r);
  c.eq(ofType(fnds(r), 'oil').length, 1, 'oil charted');
  c.done();
});

test('P06 retina flat under oil', () => {
  const r = P('retina flat under oil', C('OD'));
  const c = forParse(r); const fs = fnds(r);
  c.eq(ofType(fs, 'oil').length, 1, 'oil charted');
  c.eq(fs.filter(f => f.type === 'rd' || f.type === 'trd').length, 0, 'flat retina draws no detachment');
  c(fs.every(f => f.eye === 'OD'), 'all OD');
  c.done();
});

test('P07 360 laser', () => {
  const r = P('360 laser', C('OD', 'fundus'));
  const c = forParse(r); const f = ofType(fnds(r), 'laser_scars')[0];
  if (c(f, 'laser drawn')) c.eq(f.loc.full, true, '360');
  c.done();
});

test('P08 encircling buckle with good indent', () => {
  const r = P('encircling buckle with good indent', C('OD', 'fundus'));
  const c = forParse(r); const b = ofType(fnds(r), 'buckle');
  c.eq(b.length, 1, 'one buckle');
  if (b[0]) {
    const g = CH.geo.resolve(b[0]);
    c(b[0].loc.full === true || (g.placed && g.full), 'encircling buckle drawn 360, got loc.full=' + b[0].loc.full + ' placed=' + g.placed + ' full=' + g.full);
  }
  c.done();
});

test('P09 segmental buckle from 10 to 2', () => {
  const r = P('segmental buckle from 10 to 2', C('OS', 'fundus'));
  const c = forParse(r); const b = ofType(fnds(r), 'buckle')[0];
  if (c(b, 'buckle drawn')) { c.eq(b.loc.clockFrom, 10, 'from'); c.eq(b.loc.clockTo, 2, 'to'); c.eq(b.eye, 'OS', 'eye'); }
  c.done();
});

test('P10 the break is well supported on the buckle (no new break)', () => {
  const r = P('the break is well supported on the buckle', C('OD', 'fundus'));
  const c = forParse(r);
  c.eq(fnds(r).filter(f => CH.lesions[f.type].cat === 'break').length, 0, 'refers to the existing break; draws no new break');
  c.done();
});

test('P11 residual subretinal fluid inferiorly', () => {
  const r = P('residual subretinal fluid inferiorly', C('OD', 'fundus'));
  const c = forParse(r); const f = ofType(fnds(r), 'srf')[0];
  if (c(f, 'SRF drawn')) { c.eq(f.loc.clock, 6, 'clock'); c.eq(f.loc.quadrant, 'inferior', 'quadrant'); }
  c.done();
});

test('P12 PVR grade C is recorded', () => {
  const r = P('PVR grade C', C('OD', 'fundus'));
  const c = forParse(r);
  c(fnds(r).length > 0 || flds(r).some(a => a.path === 'fundus.pvr' || /pvr/i.test(a.value)), 'PVR grade C charted as a finding or written to a field');
  c.done();
});

test('P13 the detachment has resolved (status update)', () => {
  const r = P('the detachment has resolved', C('OD', 'fundus'));
  const c = forParse(r); const u = acts(r, 'update');
  c.eq(fnds(r).length, 0, 'no new finding');
  if (c(u.length === 1, 'one update')) { c(u[0].match.types ? u[0].match.types.includes('rd') : u[0].match.cat === 'detachment', 'matches the RD'); c.eq(u[0].set.status, 'resolved', 'status'); c.eq(u[0].eye, 'OD', 'eye'); }
  c.done();
});

test('P14 the tear is well lasered (status update)', () => {
  const r = P('the tear is well lasered', C('OD', 'fundus'));
  const c = forParse(r); const u = acts(r, 'update');
  c.eq(fnds(r).length, 0, 'no new finding');
  if (c(u.length === 1, 'one update')) { c.eq(u[0].set.status, 'sealed', 'status'); c(u[0].match.cat === 'break' || (u[0].match.types || []).includes('horseshoe_tear'), 'matches the tear'); }
  c.done();
});

test('P15 pressure 32 in the right eye while charting the left (gas IOP spike)', () => {
  const r = P('pressure 32 in the right eye', C('OS', 'exam'));
  const c = forParse(r);
  c.eq(fval(r, 'iop.value', 'OD'), '32', 'OD pressure');
  c.eq(fval(r, 'iop.value', 'OS'), undefined, 'nothing written to OS');
  c.done();
});

test('P16 pressures 18 and 22 (bare values = right then left)', () => {
  const r = P('pressures 18 and 22');
  const c = forParse(r);
  c.eq(fval(r, 'iop.value', 'OD'), '18', 'OD'); c.eq(fval(r, 'iop.value', 'OS'), '22', 'OS');
  c.done();
});

test('P17 vision hand motions right eye 20/25 left eye', () => {
  const r = P('vision hand motions right eye 20/25 left eye');
  const c = forParse(r);
  c.match(fval(r, 'va.sc', 'OD'), /^HM/, 'OD hand motions'); c.eq(fval(r, 'va.sc', 'OS'), '20/25', 'OS');
  c.done();
});

/* ═══ 3. Laser and cryo ══════════════════════════════════════════════════ */

test('L01 laser retinopexy from 10 to 2 three rows', () => {
  const r = P('laser retinopexy from 10 to 2 three rows', C('OD', 'fundus'));
  const c = forParse(r); const fs = fnds(r); const f = ofType(fs, 'laser_scars')[0];
  c.eq(fs.length, 1, 'one finding');
  if (c(f, 'laser drawn')) { c.eq(f.loc.clockFrom, 10, 'from'); c.eq(f.loc.clockTo, 2, 'to'); }
  c.done();
});

test('L02 cryo scar at 6', () => {
  const r = P('cryo scar at 6', C('OD', 'fundus'));
  const c = forParse(r); const f = ofType(fnds(r), 'cryo_scar')[0];
  if (c(f, 'cryo scar drawn')) c.eq(f.loc.clock, 6, 'clock');
  c.done();
});

test('L03 cryotherapy scars superotemporally (OS: 1:30)', () => {
  const r = P('cryotherapy scars superotemporally', C('OS', 'fundus'));
  const c = forParse(r); const f = ofType(fnds(r), 'cryo_scar')[0];
  if (c(f, 'cryo scar drawn')) { c.eq(f.eye, 'OS', 'eye'); c.eq(f.loc.clock, 1.5, 'clock'); }
  c.done();
});

test('L04 PRP scars 360', () => {
  const r = P('PRP scars 360', C('OD', 'fundus'));
  const c = forParse(r); const f = ofType(fnds(r), 'prp')[0];
  if (c(f, 'PRP drawn')) c.eq(f.loc.full, true, '360');
  c.done();
});

test('L05 atrophic hole at 2 surrounded by laser', () => {
  const r = P("atrophic hole at 2 o'clock surrounded by laser", C('OD', 'fundus'));
  const c = forParse(r); const fs = fnds(r); const h = ofType(fs, 'atrophic_hole')[0];
  c.eq(fs.filter(f => CH.lesions[f.type].cat === 'break').length, 1, 'one break');
  if (c(h, 'hole drawn')) {
    c.eq(h.loc.clock, 2, 'clock');
    const laser = ofType(fs, 'laser_scars')[0];
    c(attrs(h).status === 'sealed' || (laser && laser.loc.clock === 2), 'laser recorded (hole sealed, or laser drawn at 2)');
  }
  c.done();
});

test('L06 laser scars 360 degrees (OS)', () => {
  const r = P('laser scars 360 degrees', C('OS', 'fundus'));
  const c = forParse(r); const f = ofType(fnds(r), 'laser_scars')[0];
  if (c(f, 'laser drawn')) { c.eq(f.loc.full, true, '360'); c.eq(f.eye, 'OS', 'eye'); }
  c.done();
});

test('L07 fill-in PRP inferiorly', () => {
  const r = P('fill in PRP inferiorly', C('OD', 'fundus'));
  const c = forParse(r); const f = ofType(fnds(r), 'prp')[0];
  if (c(f, 'PRP drawn')) c(f.loc.clock === 6 || f.loc.quadrant === 'inferior', 'inferior PRP, got ' + fdesc(f));
  c.done();
});

test('L08 barrier laser around the tear (store: laser goes to the tear, no second tear)', () => {
  fresh();
  say('right eye', "horseshoe tear at 11 o'clock", 'barrier laser around the tear');
  const c = forStore();
  c.eq(sf('OD', 'horseshoe_tear').length, 1, 'still one tear');
  const l = sf('OD', 'laser_scars')[0];
  if (c(l, 'laser drawn')) c.eq(l.loc.clock, 11, 'laser placed at the tear');
  c.eq(sf('OS').length, 0, 'nothing in OS');
  c.done();
});

/* ═══ 4. Medical retina and injection clinic ═════════════════════════════ */

test('M01 soft drusen both eyes', () => {
  const r = P('soft drusen both eyes', C(null, 'fundus'));
  const c = forParse(r); const d = ofType(fnds(r), 'drusen');
  c.eq(d.length, 2, 'one per eye');
  c(d.some(f => f.eye === 'OD') && d.some(f => f.eye === 'OS'), 'OD and OS');
  c.done();
});

test('M02 geographic atrophy left eye', () => {
  const r = P('geographic atrophy left eye', C('OD', 'fundus'));
  const c = forParse(r); const g = ofType(fnds(r), 'ga');
  c.eq(g.length, 1, 'one GA');
  if (g[0]) c.eq(g[0].eye, 'OS', 'eye after the finding owns it');
  c.done();
});

test('M03 subfoveal GA right eye (abbreviation)', () => {
  const r = P('subfoveal GA right eye', C(null, 'fundus'));
  const c = forParse(r); const g = ofType(fnds(r), 'ga')[0];
  if (c(g, 'GA drawn')) { c.eq(g.eye, 'OD', 'eye'); c.eq(g.loc.zone, 'fovea', 'zone'); }
  c.done();
});

test('M04 active CNV with subretinal hemorrhage', () => {
  const r = P('active CNV with subretinal hemorrhage', C('OD', 'fundus'));
  const c = forParse(r); const fs = fnds(r);
  c.eq(ofType(fs, 'cnv').length, 1, 'CNV');
  c.eq(ofType(fs, 'subretinal_heme').length, 1, 'subretinal heme');
  c.done();
});

test('M05 DME with CST 420', () => {
  const r = P('DME with CST 420', C('OD', 'fundus'));
  const c = forParse(r);
  c.eq(ofType(fnds(r), 'macular_edema').length, 1, 'DME charted');
  c.eq(fval(r, 'oct.cst', 'OD'), '420', 'CST');
  c.done();
});

test('M06 IRF and SRF on OCT (no peripheral SRF blob)', () => {
  const r = P('IRF and SRF on OCT', C('OD', 'fundus'));
  const c = forParse(r);
  const bad = fnds(r).filter(f => f.loc.at !== 'fovea' && f.loc.zone !== 'fovea' && f.loc.zone !== 'macula');
  c.eq(bad.length, 0, 'OCT fluid must not be drawn outside the macula');
  c.match(fval(r, 'oct.findings', 'OD'), /irf and srf/i, 'OCT findings');
  c.done();
});

test('M07 OCT shows IRF and SRF', () => {
  const r = P('OCT shows IRF and SRF', C('OD', 'fundus'));
  const c = forParse(r);
  c.eq(fnds(r).length, 0, 'verbatim, nothing drawn');
  c.match(fval(r, 'oct.findings', 'OD'), /irf and srf/i, 'OCT findings');
  c.done();
});

test('M08 OCT right eye fibrovascular PED with SRF left eye dry', () => {
  const r = P('oct right eye fibrovascular PED with subretinal fluid left eye dry');
  const c = forParse(r);
  c.eq(fnds(r).length, 0, 'nothing drawn');
  c.match(fval(r, 'oct.findings', 'OD'), /fibrovascular ped with subretinal fluid/i, 'OD OCT');
  c.eq(fval(r, 'oct.findings', 'OS'), 'dry', 'OS OCT');
  c.done();
});

test('M09 injection number 14 of Vabysmo extend to 12 weeks', () => {
  const r = P('injection number 14 of Vabysmo extend to 12 weeks', C('OD', 'fundus'));
  const c = forParse(r);
  c.eq(fval(r, 'inj.number', 'OD'), '14', 'number');
  c.eq(fval(r, 'inj.drug', 'OD'), 'Vabysmo (faricimab)', 'drug');
  c.eq(fval(r, 'inj.interval', 'OD'), '12 weeks', 'interval');
  c.done();
});

test('M10 Eylea HD left eye (said while on the right eye)', () => {
  const r = P('Eylea HD left eye', C('OD', 'fundus'));
  const c = forParse(r);
  c.eq(fval(r, 'inj.drug', 'OS'), 'Eylea HD (aflibercept 8 mg)', 'OS drug is the high dose');
  c.eq(fval(r, 'inj.drug', 'OD'), undefined, 'nothing written to OD');
  c.done();
});

test('M11 treat and extend to 10 weeks', () => {
  const r = P('treat and extend to 10 weeks', C('OS', 'fundus'));
  const c = forParse(r);
  c.eq(fval(r, 'inj.interval', 'OS'), '10 weeks', 'interval');
  c.done();
});

test('M12 see you in 8 weeks for injection', () => {
  const r = P('see you in 8 weeks for injection');
  const c = forParse(r);
  c.match(fval(r, 'followUp'), /^8 weeks/, 'follow-up');
  c.eq(flds(r).filter(a => a.path.startsWith('inj.')).length, 0, 'no injection fields');
  c.done();
});

test('M13 shorten to 6 weeks', () => {
  const r = P('shorten to 6 weeks', C('OD', 'fundus'));
  const c = forParse(r);
  c.eq(fval(r, 'inj.interval', 'OD'), '6 weeks', 'interval');
  c.done();
});

test('M14 Byooviz right eye injection number 3', () => {
  const r = P('byooviz right eye injection number 3');
  const c = forParse(r);
  c.eq(fval(r, 'inj.drug', 'OD'), 'Lucentis (ranibizumab)', 'drug');
  c.eq(fval(r, 'inj.number', 'OD'), '3', 'number');
  c.done();
});

test('M15 Vabysmo right eye injection 6 extend to 16 weeks', () => {
  const r = P('vabysmo right eye injection 6 extend to 16 weeks');
  const c = forParse(r);
  c.eq(fval(r, 'inj.drug', 'OD'), 'Vabysmo (faricimab)', 'drug');
  c.eq(fval(r, 'inj.number', 'OD'), '6', 'number ("injection 6")');
  c.eq(fval(r, 'inj.interval', 'OD'), '16 weeks', 'interval');
  c.done();
});

test('M16 CST 285 right 310 left', () => {
  const r = P('CST 285 right 310 left');
  const c = forParse(r);
  c.eq(fval(r, 'oct.cst', 'OD'), '285', 'OD'); c.eq(fval(r, 'oct.cst', 'OS'), '310', 'OS');
  c.done();
});

test('M17 OCT dry', () => {
  const r = P('OCT dry', C('OS', 'fundus'));
  const c = forParse(r);
  c.eq(fval(r, 'oct.findings', 'OS'), 'dry', 'OCT');
  c.done();
});

test('M18 Ozurdex left eye', () => {
  const r = P('Ozurdex left eye');
  const c = forParse(r);
  c.eq(fval(r, 'inj.drug', 'OS'), 'Ozurdex (dexamethasone implant)', 'drug');
  c.done();
});

test('M19 CNV with subretinal fluid (fluid is part of the CNV)', () => {
  const r = P('CNV with subretinal fluid', C('OS', 'fundus'));
  const c = forParse(r); const fs = fnds(r);
  c.eq(ofType(fs, 'cnv').length, 1, 'CNV');
  c.eq(ofType(fs, 'srf').filter(f => f.loc.at !== 'fovea' && f.loc.zone !== 'fovea' && f.loc.zone !== 'macula').length, 0, 'no SRF blob drawn in the periphery');
  c.done();
});

test('M20 high dose Eylea right eye injection number 1', () => {
  const r = P('high dose eylea right eye injection number 1');
  const c = forParse(r);
  c.eq(fval(r, 'inj.drug', 'OD'), 'Eylea HD (aflibercept 8 mg)', 'drug');
  c.eq(fval(r, 'inj.number', 'OD'), '1', 'number');
  c.done();
});

test('M21 central subfield thickness 420 microns', () => {
  const r = P('central subfield thickness 420 microns', C('OD', 'fundus'));
  const c = forParse(r);
  c.eq(fval(r, 'oct.cst', 'OD'), '420', 'CST');
  c.done();
});

/* ═══ 5. Diabetic retinopathy ════════════════════════════════════════════ */

test('D01 scattered dot blot hemorrhages in all four quadrants', () => {
  const r = P('scattered dot blot hemorrhages in all four quadrants', C('OD', 'fundus'));
  const c = forParse(r); const f = ofType(fnds(r), 'dot_blot')[0];
  if (c(f, 'DBH drawn')) c.eq(f.loc.full, true, 'all four quadrants');
  c.done();
});

test('D02 NVE superotemporally (OS: 1:30)', () => {
  const r = P('NVE superotemporally', C('OS', 'fundus'));
  const c = forParse(r); const f = ofType(fnds(r), 'nve')[0];
  if (c(f, 'NVE drawn')) { c.eq(f.eye, 'OS', 'eye'); c.eq(f.loc.clock, 1.5, 'clock'); }
  c.done();
});

test('D03 NVE superotemporally (OD: 10:30)', () => {
  const r = P('NVE superotemporally', C('OD', 'fundus'));
  const c = forParse(r); const f = ofType(fnds(r), 'nve')[0];
  if (c(f, 'NVE drawn')) { c.eq(f.eye, 'OD', 'eye'); c.eq(f.loc.clock, 10.5, 'clock'); }
  c.done();
});

test('D04 NVD', () => {
  const r = P('NVD', C('OD', 'fundus'));
  const c = forParse(r); const f = ofType(fnds(r), 'nvd')[0];
  c(f, 'NVD drawn');
  c.done();
});

test('D05 vitreous hemorrhage inferiorly', () => {
  const r = P('vitreous hemorrhage inferiorly', C('OD', 'fundus'));
  const c = forParse(r); const f = ofType(fnds(r), 'vitreous_heme')[0];
  if (c(f, 'VH drawn')) { c.eq(f.loc.clock, 6, 'clock'); c.eq(f.loc.quadrant, 'inferior', 'quadrant'); }
  c.done();
});

test('D06 hard exudates in the macula', () => {
  const r = P('hard exudates in the macula', C('OD', 'fundus'));
  const c = forParse(r); const f = ofType(fnds(r), 'exudates')[0];
  if (c(f, 'exudates drawn')) c.eq(f.loc.zone, 'macula', 'zone');
  c.done();
});

test('D07 cotton wool spots along the arcades', () => {
  const r = P('cotton wool spots along the arcades', C('OS', 'fundus'));
  const c = forParse(r); const f = ofType(fnds(r), 'cws')[0];
  if (c(f, 'CWS drawn')) c.eq(f.loc.zone, 'arcades', 'zone');
  c.done();
});

test('D08 dense vitreous hemorrhage no view', () => {
  const r = P('dense vitreous hemorrhage no view', C('OD', 'fundus'));
  const c = forParse(r);
  c.eq(ofType(fnds(r), 'vitreous_heme').length, 1, '"no view" does not negate the hemorrhage');
  c.done();
});

test('D09 tractional detachment along the superotemporal arcade (OD)', () => {
  const r = P('tractional detachment along the superotemporal arcade', C('OD', 'fundus'));
  const c = forParse(r); const f = ofType(fnds(r), 'trd')[0];
  if (c(f, 'TRD drawn')) { c.eq(f.loc.clock, 10.5, 'clock'); c.eq(f.loc.zone, 'arcades', 'zone'); }
  c.done();
});

test('D10 no NVD no NVE', () => {
  const r = P('no NVD no NVE', C('OD', 'fundus'));
  const c = forParse(r);
  c.eq(fnds(r).length, 0, 'no findings');
  c.match(fval(r, 'fundus.vessels', 'OD'), /no nvd/i, 'vessels text');
  c.done();
});

test('D11 NVE at 2 o\'clock along the arcade (OS)', () => {
  const r = P("NVE at 2 o'clock along the arcade", C('OS', 'fundus'));
  const c = forParse(r); const f = ofType(fnds(r), 'nve')[0];
  if (c(f, 'NVE drawn')) { c.eq(f.loc.clock, 2, 'clock'); c.eq(f.loc.zone, 'arcades', 'zone'); }
  c.done();
});

test('D12 microaneurysms and dot blot hemorrhages in the posterior pole', () => {
  const r = P('microaneurysms and dot blot hemorrhages in the posterior pole', C('OD', 'fundus'));
  const c = forParse(r); const fs = fnds(r);
  c.eq(ofType(fs, 'microaneurysms').length, 1, 'MAs');
  const d = ofType(fs, 'dot_blot')[0];
  if (c(d, 'DBH drawn')) c.eq(d.loc.zone, 'posterior_pole', 'zone');
  c.done();
});

/* ═══ 6. Mishearings fixed by the correction list (store) ════════════════ */

test('S01 "lettuce degeneration" from 1 to 2', () => {
  fresh(); say('right eye', 'lettuce degeneration from 1 to 2');
  const c = forStore(); const f = sf('OD', 'lattice')[0];
  if (c(f, 'lattice drawn')) { c.eq(f.loc.clockFrom, 1, 'from'); c.eq(f.loc.clockTo, 2, 'to'); }
  c.done();
});

test('S02 "vice ring"', () => {
  fresh(); say('left eye', 'vice ring');
  const c = forStore();
  c.eq(sf('OS', 'pvd').length, 1, 'PVD in OS');
  c.done();
});

test('S03 HST at 12 "at the aura"', () => {
  fresh(); say('right eye', "horseshoe tear at 12 o'clock at the aura");
  const c = forStore(); const t = sf('OD', 'horseshoe_tear')[0];
  if (c(t, 'tear drawn')) { c.eq(t.loc.clock, 12, 'clock'); c.eq(t.loc.zone, 'ora', 'zone'); }
  c.done();
});

test('S04 "mac off" retinal detachment from 3 to 9', () => {
  fresh(); say('right eye', 'mac off retinal detachment from 3 to 9');
  const c = forStore(); const rd = sf('OD', 'rd')[0];
  if (c(rd, 'RD drawn')) { c.eq(rd.loc.clockFrom, 3, 'from'); c.eq(rd.loc.clockTo, 9, 'to'); c.eq(attrs(rd).maculaOn, false, 'macula off'); }
  c.done();
});

test('S05 "horseshoe tier" at 11', () => {
  fresh(); say('left eye', "horseshoe tier at 11 o'clock");
  const c = forStore(); const t = sf('OS', 'horseshoe_tear')[0];
  if (c(t, 'tear drawn')) c.eq(t.loc.clock, 11, 'clock');
  c.done();
});

test('S06 "eye lea" left eye injection number 2', () => {
  fresh(); say('eye lea left eye injection number 2');
  const c = forStore();
  c.eq(ef('OS', 'inj.drug'), 'Eylea (aflibercept 2 mg)', 'drug'); c.eq(ef('OS', 'inj.number'), '2', 'number');
  c.eq(ef('OD', 'inj.drug'), '', 'nothing in OD');
  c.done();
});

test('S07 "wise ring" and tobacco dust', () => {
  fresh(); say('right eye', 'wise ring and tobacco dust');
  const c = forStore();
  c.eq(sf('OD', 'pvd').length, 1, 'PVD'); c.eq(sf('OD', 'vitreous_pigment').length, 1, 'tobacco dust');
  c.done();
});

test('S08 "atrophic whole" at 5', () => {
  fresh(); say('left eye', "atrophic whole at 5 o'clock");
  const c = forStore(); const h = sf('OS', 'atrophic_hole')[0];
  if (c(h, 'hole drawn')) c.eq(h.loc.clock, 5, 'clock');
  c.done();
});

test('S09 "the bismo" right eye extend to 16 weeks', () => {
  fresh(); say('the bismo right eye extend to 16 weeks');
  const c = forStore();
  c.eq(ef('OD', 'inj.drug'), 'Vabysmo (faricimab)', 'drug'); c.eq(ef('OD', 'inj.interval'), '16 weeks', 'interval');
  c.done();
});

test('S10 dialysis "at the aura serrata" inferotemporally (OS)', () => {
  fresh(); say('left eye', 'dialysis at the aura serrata inferotemporally');
  const c = forStore(); const d = sf('OS', 'dialysis')[0];
  if (c(d, 'dialysis drawn')) { c.eq(d.loc.clock, 4.5, 'clock (OS inferotemporal)'); c.eq(d.loc.zone, 'ora', 'zone'); }
  c.done();
});

test('S11 operculated hole at 7 "near the aura"', () => {
  fresh(); say('right eye', 'operculated hole at 7 near the aura');
  const c = forStore(); const h = sf('OD', 'operculated_hole')[0];
  if (c(h, 'hole drawn')) { c.eq(h.loc.clock, 7, 'clock'); c.eq(h.loc.zone, 'ora', 'zone'); }
  c.done();
});

test('S12 "mac on" said after the detachment amends it', () => {
  fresh(); say('right eye', 'retinal detachment from 7 to 11', 'mac on');
  const c = forStore(); const rd = sf('OD', 'rd');
  c.eq(rd.length, 1, 'one RD');
  if (rd[0]) { c.eq(rd[0].loc.clockFrom, 7, 'from'); c.eq(rd[0].loc.clockTo, 11, 'to'); c.eq(attrs(rd[0]).maculaOn, true, 'macula on'); }
  c.done();
});

/* ═══ 7. Context carried across utterances (store) ═══════════════════════ */

test('X01 eye set once, then several findings', () => {
  fresh(); say('left eye', 'lattice from 1 to 2', 'atrophic hole at 1:30', 'cryo scar at 6');
  const c = forStore();
  c.eq(sf('OD').length, 0, 'nothing in OD');
  const lat = sf('OS', 'lattice')[0], h = sf('OS', 'atrophic_hole')[0], cr = sf('OS', 'cryo_scar')[0];
  if (c(lat, 'lattice')) { c.eq(lat.loc.clockFrom, 1, 'lattice from'); c.eq(lat.loc.clockTo, 2, 'lattice to'); }
  if (c(h, 'hole')) c.eq(h.loc.clock, 1.5, 'hole clock');
  if (c(cr, 'cryo scar')) c.eq(cr.loc.clock, 6, 'cryo clock');
  c.done();
});

test('X02 switching eyes back and forth', () => {
  fresh(); say('right eye', "horseshoe tear at 11 o'clock", 'left eye', 'lattice inferotemporally', 'right eye', 'operculated hole at 8');
  const c = forStore();
  const t = sf('OD', 'horseshoe_tear')[0], lat = sf('OS', 'lattice')[0], h = sf('OD', 'operculated_hole')[0];
  if (c(t, 'OD tear')) c.eq(t.loc.clock, 11, 'tear clock');
  if (c(lat, 'OS lattice')) c.eq(lat.loc.clock, 4.5, 'lattice clock (OS inferotemporal)');
  if (c(h, 'OD operculated hole')) c.eq(h.loc.clock, 8, 'hole clock');
  c.eq(sf('OS').length, 1, 'only the lattice in OS');
  c.done();
});

test('X03 "other eye"', () => {
  fresh(); say('right eye', 'fundus', 'operculated hole at 10', 'other eye', 'atrophic hole at 2');
  const c = forStore();
  c.eq(sf('OD', 'operculated_hole').length, 1, 'operculated hole OD');
  const h = sf('OS', 'atrophic_hole')[0];
  if (c(h, 'atrophic hole OS')) c.eq(h.loc.clock, 2, 'clock');
  c.eq(sf('OD', 'atrophic_hole').length, 0, 'atrophic hole not in OD');
  c.done();
});

test('X04 pause between the lesion and its location', () => {
  fresh(); say('left eye', 'horseshoe tear', "at 1 o'clock anterior to the equator");
  const c = forStore(); const t = sf('OS', 'horseshoe_tear');
  c.eq(t.length, 1, 'one tear');
  if (t[0]) { c.eq(t[0].loc.clock, 1, 'clock'); c.eq(t[0].loc.zone, 'ant_equator', 'zone'); }
  c.done();
});

test('X05 quadrant said after a pause is mirrored for the eye (OD)', () => {
  fresh(); say('right eye', 'lattice', 'superotemporally');
  const c = forStore(); const l = sf('OD', 'lattice');
  c.eq(l.length, 1, 'one lattice');
  if (l[0]) c.eq(l[0].loc.clock, 10.5, 'clock (OD superotemporal)');
  c.done();
});

test('X06 quadrant said after a pause is mirrored for the eye (OS)', () => {
  fresh(); say('left eye', 'lattice', 'superotemporally');
  const c = forStore(); const l = sf('OS', 'lattice');
  c.eq(l.length, 1, 'one lattice');
  if (l[0]) c.eq(l[0].loc.clock, 1.5, 'clock (OS superotemporal)');
  c.done();
});

test('X07 "scratch that" in the middle', () => {
  fresh(); say('right eye', "horseshoe tear at 11 o'clock", "atrophic hole at 3 o'clock", 'scratch that', "atrophic hole at 9 o'clock");
  const c = forStore();
  c.eq(sf('OD', 'horseshoe_tear').length, 1, 'tear kept');
  const h = sf('OD', 'atrophic_hole');
  c.eq(h.length, 1, 'one hole');
  if (h[0]) c.eq(h[0].loc.clock, 9, 'the hole at 3 was scratched');
  c.done();
});

test('X08 sticky plan is ended by "right eye"', () => {
  fresh(); say('right eye', "horseshoe tear at 12 o'clock with subretinal fluid", 'plan pneumatic retinopexy tomorrow', 'with SF6 and cryo to the tear', 'right eye', 'lattice from 4 to 5');
  const c = forStore();
  c.match(pf('plan'), /pneumatic retinopexy tomorrow/, 'plan first part');
  c.match(pf('plan'), /sf6 and cryo to the tear/i, 'plan continued after the pause');
  c.eq(sf(null, 'gas').length + sf(null, 'cryo_scar').length, 0, 'plan words never draw');
  c.eq(sf('OD', 'horseshoe_tear').length, 1, 'one tear');
  const l = sf('OD', 'lattice')[0];
  if (c(l, 'lattice drawn after the plan ended')) { c.eq(l.loc.clockFrom, 4, 'from'); c.eq(l.loc.clockTo, 5, 'to'); }
  c(!/lattice/.test(pf('plan')), 'lattice not appended to the plan');
  c.eq(store.state.ctx.capture, null, 'capture ended');
  c.done();
});

test('X09 sticky assessment then plan then follow-up', () => {
  fresh(); say('assessment macula off rhegmatogenous retinal detachment left eye', 'with PVR grade B', 'plan vitrectomy and silicone oil left eye', 'follow up tomorrow');
  const c = forStore();
  c.match(pf('assessment'), /macula off rhegmatogenous retinal detachment left eye/, 'assessment');
  c.match(pf('assessment'), /pvr grade b/i, 'assessment continued');
  c.match(pf('plan'), /vitrectomy and silicone oil/, 'plan');
  c(!/silicone oil/.test(pf('assessment')), 'plan not in assessment');
  c.match(pf('followUp'), /tomorrow|1 day/, 'follow-up');
  c.eq(rec().findings.length, 0, 'nothing drawn from assessment / plan');
  c.done();
});

test('X10 sticky HPI then the exam', () => {
  fresh(); say('history of present illness flashes and floaters for 3 days', 'curtain coming down from above since this morning', 'left eye', "horseshoe tear at 1 o'clock");
  const c = forStore();
  c.match(pf('history.hpi'), /flashes and floaters/, 'HPI');
  c.match(pf('history.hpi'), /curtain coming down/, 'HPI continued');
  c(!/horseshoe/.test(pf('history.hpi')), 'exam not appended to HPI');
  const t = sf('OS', 'horseshoe_tear')[0];
  if (c(t, 'tear drawn OS')) c.eq(t.loc.clock, 1, 'clock');
  c.done();
});

test('X11 post-op visit: gas, flat retina, 360 laser, then fellow eye', () => {
  fresh(); say('right eye', 'gas bubble 50 percent', 'retina flat', 'laser scars 360', 'left eye', 'lattice inferotemporally with no holes');
  const c = forStore();
  const g = sf('OD', 'gas')[0];
  if (c(g, 'gas OD')) c.eq(attrs(g).percent, 50, 'percent');
  const l = sf('OD', 'laser_scars')[0];
  if (c(l, 'laser OD')) c.eq(l.loc.full, true, '360');
  c.eq(sf('OD', 'rd').length, 0, 'no RD drawn from "retina flat"');
  const lat = sf('OS', 'lattice')[0];
  if (c(lat, 'lattice OS')) c.eq(lat.loc.clock, 4.5, 'clock (OS inferotemporal)');
  c.eq(rec().findings.filter(f => CH.lesions[f.type].cat === 'break').length, 0, '"no holes" draws no hole');
  c.done();
});

test('X12 injection visit, left eye', () => {
  fresh(); say('left eye', 'injection number 14 of vabysmo', 'OCT dry', 'CST 265', 'extend to 12 weeks', 'see you in 12 weeks for injection');
  const c = forStore();
  c.eq(ef('OS', 'inj.drug'), 'Vabysmo (faricimab)', 'drug');
  c.eq(ef('OS', 'inj.number'), '14', 'number');
  c.eq(ef('OS', 'oct.findings'), 'dry', 'OCT');
  c.eq(ef('OS', 'oct.cst'), '265', 'CST');
  c.eq(ef('OS', 'inj.interval'), '12 weeks', 'interval');
  c.match(pf('followUp'), /^12 weeks/, 'follow-up');
  c.eq(ef('OD', 'inj.drug') + ef('OD', 'oct.findings') + ef('OD', 'oct.cst') + ef('OD', 'inj.interval'), '', 'nothing in OD');
  c.done();
});

test('X13 diabetic exam across both eyes', () => {
  fresh(); say('both eyes', 'scattered dot blot hemorrhages in all four quadrants', 'right eye', 'NVE superotemporally', 'left eye', 'NVD', 'PRP scars 360');
  const c = forStore();
  c.eq(sf('OD', 'dot_blot').length, 1, 'DBH OD'); c.eq(sf('OS', 'dot_blot').length, 1, 'DBH OS');
  const n = sf('OD', 'nve')[0];
  if (c(n, 'NVE OD')) c.eq(n.loc.clock, 10.5, 'NVE clock');
  c.eq(sf('OS', 'nve').length, 0, 'no NVE OS');
  c.eq(sf('OS', 'nvd').length, 1, 'NVD OS'); c.eq(sf('OD', 'nvd').length, 0, 'no NVD OD');
  const p = sf('OS', 'prp')[0];
  if (c(p, 'PRP OS')) c.eq(p.loc.full, true, 'PRP 360');
  c.eq(sf('OD', 'prp').length, 0, 'no PRP OD');
  c.done();
});

test('X14 gaze instructions at the indirect never switch the eye', () => {
  fresh(); say('right eye', 'look down and to your left', "horseshoe tear at 7 o'clock", 'now look up and to the right', 'lattice from 11 to 12');
  const c = forStore();
  c.eq(sf('OS').length, 0, 'nothing in OS');
  c.eq(sf('OD', 'horseshoe_tear').length, 1, 'tear OD');
  c.eq(sf('OD', 'lattice').length, 1, 'lattice OD');
  c.eq(store.state.ctx.eye, 'OD', 'still on the right eye');
  c.done();
});

test('X15 "look at my right ear" while on the left eye', () => {
  fresh(); say('left eye', 'look at my right ear', "atrophic hole at 3 o'clock");
  const c = forStore();
  c.eq(sf('OD').length, 0, 'nothing in OD');
  const h = sf('OS', 'atrophic_hole')[0];
  if (c(h, 'hole OS')) c.eq(h.loc.clock, 3, 'clock');
  c.done();
});

test('X16 eye said right after the finding owns it', () => {
  fresh(); say('left eye', "horseshoe tear at 11 o'clock in the right eye");
  const c = forStore();
  c.eq(sf('OD', 'horseshoe_tear').length, 1, 'tear in OD');
  c.eq(sf('OS').length, 0, 'nothing in OS');
  c.done();
});

test('X17 "fellow eye" after the detachment', () => {
  fresh(); say('left eye', 'macula off retinal detachment from 3 to 9', 'fellow eye', 'lattice inferotemporally');
  const c = forStore();
  const rd = sf('OS', 'rd')[0];
  if (c(rd, 'RD OS')) { c.eq(rd.loc.clockFrom, 3, 'from'); c.eq(rd.loc.clockTo, 9, 'to'); c.eq(attrs(rd).maculaOn, false, 'macula off'); }
  const l = sf('OD', 'lattice')[0];
  if (c(l, 'lattice OD')) c.eq(l.loc.clock, 7.5, 'clock (OD inferotemporal)');
  c.done();
});

test('X18 "scratch that" after charting the wrong eye', () => {
  fresh(); say('right eye', "horseshoe tear at 2 o'clock", 'scratch that', 'left eye', "horseshoe tear at 2 o'clock");
  const c = forStore();
  c.eq(sf('OD').length, 0, 'wrong-eye tear removed');
  const t = sf('OS', 'horseshoe_tear');
  c.eq(t.length, 1, 'tear in OS');
  if (t[0]) c.eq(t[0].loc.clock, 2, 'clock');
  c.done();
});

test('X19 two "scratch that" in a row', () => {
  fresh(); say('right eye', "horseshoe tear at 11 o'clock", 'lattice from 4 to 5', 'operculated hole at 6', 'scratch that', 'scratch that');
  const c = forStore();
  c.eq(sf('OD', 'horseshoe_tear').length, 1, 'tear kept');
  c.eq(sf('OD', 'lattice').length + sf('OD', 'operculated_hole').length, 0, 'last two removed');
  c.done();
});

test('X20 size said after a pause amends the tear', () => {
  fresh(); say('right eye', "horseshoe tear at 10 o'clock", '1 disc diameter');
  const c = forStore(); const t = sf('OD', 'horseshoe_tear');
  c.eq(t.length, 1, 'one tear');
  if (t[0]) { c.eq(t[0].loc.clock, 10, 'clock'); c.eq(t[0].size && t[0].size.w, 1, 'size'); c.eq(t[0].size && t[0].size.unit, 'DD', 'unit'); }
  c.done();
});

test('X21 status update in the same session', () => {
  fresh(); say('right eye', "horseshoe tear at 11 o'clock", 'the tear is well lasered');
  const c = forStore(); const t = sf('OD', 'horseshoe_tear');
  c.eq(t.length, 1, 'one tear');
  if (t[0]) c.eq(attrs(t[0]).status, 'sealed', 'status');
  c.done();
});

test('X22 sticky ocular history then the exam', () => {
  fresh(); say('past ocular history pneumatic retinopexy left eye 2019', 'cataract surgery both eyes', 'right eye', 'vision 20/30');
  const c = forStore();
  c.match(pf('history.ocular'), /pneumatic retinopexy left eye 2019/, 'ocular history');
  c.match(pf('history.ocular'), /cataract surgery both eyes/, 'ocular history continued');
  c.eq(ef('OD', 'va.sc'), '20/30', 'OD vision after history ended');
  c.eq(rec().findings.length, 0, 'history draws nothing');
  c.done();
});

/* ═══ 8. Talking to the patient charts nothing ═══════════════════════════ */

test('V01 explaining the gas bubble to the patient', () => {
  const r = P('you will see a line in your vision from the gas bubble', C('OD', 'fundus'));
  const c = forParse(r);
  c.eq(fnds(r).length, 0, 'no findings'); c.eq(flds(r).length, 0, 'no fields');
  c.done();
});

test('V02 positioning instructions', () => {
  const r = P('keep your head face down for one week', C('OD', 'fundus'));
  const c = forParse(r);
  c.eq(fnds(r).length, 0, 'no findings'); c.eq(flds(r).length, 0, 'no fields (not a follow-up)');
  c.done();
});

test('V03 the laser went well today', () => {
  const r = P('the laser went well today', C('OD', 'fundus'));
  const c = forParse(r);
  c.eq(fnds(r).length, 0, 'no findings');
  c.done();
});

test('V04 telling the patient about the tear', () => {
  const r = P('you have a tear in the retina and we need to laser it today', C('OD', 'fundus'));
  const c = forParse(r);
  c.eq(fnds(r).length, 0, 'no findings');
  c.done();
});

/* ═══ 9. More run-ons, mirroring and bilateral clinic days ═══════════════ */

test('R30 lattice from 7 to 8 right eye and from 4 to 5 left eye', () => {
  const r = P('lattice from 7 to 8 right eye and from 4 to 5 left eye', C(null, 'fundus'));
  const c = forParse(r); const l = ofType(fnds(r), 'lattice');
  const od = l.find(f => f.eye === 'OD'), os = l.find(f => f.eye === 'OS');
  c.eq(l.length, 2, 'one lattice per eye');
  if (c(od, 'OD lattice')) { c.eq(od.loc.clockFrom, 7, 'OD from'); c.eq(od.loc.clockTo, 8, 'OD to'); }
  if (c(os, 'OS lattice')) { c.eq(os.loc.clockFrom, 4, 'OS from'); c.eq(os.loc.clockTo, 5, 'OS to'); }
  c.done();
});

test('R31 operculated hole superonasally (OS: 10:30)', () => {
  const r = P('operculated hole superonasally', C('OS', 'fundus'));
  const c = forParse(r); const h = ofType(fnds(r), 'operculated_hole')[0];
  if (c(h, 'hole drawn')) { c.eq(h.loc.clock, 10.5, 'clock (OS superonasal)'); c.eq(h.loc.quadrant, 'superonasal', 'quadrant'); }
  c.done();
});

test('R32 no PVD', () => {
  const r = P('no PVD', C('OD', 'fundus'));
  const c = forParse(r);
  c.eq(fnds(r).length, 0, 'no findings');
  c.match(fval(r, 'fundus.vitreous', 'OD'), /no pvd/i, 'vitreous text');
  c.done();
});

test('R33 inferior bullous RD 4 to 8 macula off with a HST at 7 and lattice from 6 to 7', () => {
  const r = P('inferior bullous RD from 4 to 8 macula off with a horseshoe tear at 7 and lattice from 6 to 7', C('OD', 'fundus'));
  const c = forParse(r); const fs = fnds(r);
  const rd = ofType(fs, 'rd')[0], t = ofType(fs, 'horseshoe_tear')[0], l = ofType(fs, 'lattice')[0];
  c.eq(fs.length, 3, 'three findings');
  if (c(rd, 'RD')) { c.eq(rd.loc.clockFrom, 4, 'RD from'); c.eq(rd.loc.clockTo, 8, 'RD to'); c.eq(attrs(rd).maculaOn, false, 'macula off'); }
  if (c(t, 'tear')) c.eq(t.loc.clock, 7, 'tear clock');
  if (c(l, 'lattice')) { c.eq(l.loc.clockFrom, 6, 'lattice from'); c.eq(l.loc.clockTo, 7, 'lattice to'); }
  c.done();
});

test('P18 oil in situ', () => {
  const r = P('oil in situ', C('OS', 'fundus'));
  const c = forParse(r);
  c.eq(ofType(fnds(r), 'oil').filter(f => f.eye === 'OS').length, 1, 'oil OS');
  c.done();
});

test('P19 silicone oil left eye (said while on the right eye)', () => {
  const r = P('silicone oil left eye', C('OD', 'fundus'));
  const c = forParse(r); const o = ofType(fnds(r), 'oil');
  c.eq(o.length, 1, 'one oil');
  if (o[0]) c.eq(o[0].eye, 'OS', 'eye after the finding owns it');
  c.done();
});

/* M22 was first written as one breath ("lucentis right eye extend to 8 weeks left eye eylea maintain
 * at 6 weeks"). Under the contract an eye said right after a value owns it, so "8 weeks left eye" is
 * legitimately OS: the expectation was unreasonable for an unpunctuated run-on. Real dictation has a
 * pause before the second eye, so the case is now two utterances through the store. */
test('M22 bilateral injection day, a pause between the eyes', () => {
  fresh(); say('lucentis right eye extend to 8 weeks', 'left eye eylea maintain at 6 weeks');
  const c = forStore();
  c.eq(ef('OD', 'inj.drug'), 'Lucentis (ranibizumab)', 'OD drug');
  c.eq(ef('OD', 'inj.interval'), '8 weeks', 'OD interval');
  c.eq(ef('OS', 'inj.drug'), 'Eylea (aflibercept 2 mg)', 'OS drug');
  c.eq(ef('OS', 'inj.interval'), '6 weeks', 'OS interval');
  c.done();
});

test('M23 Vabysmo both eyes', () => {
  const r = P('vabysmo both eyes');
  const c = forParse(r);
  c.eq(fval(r, 'inj.drug', 'OD'), 'Vabysmo (faricimab)', 'OD'); c.eq(fval(r, 'inj.drug', 'OS'), 'Vabysmo (faricimab)', 'OS');
  c.done();
});

test('M24 "subfoveal GA" after a peripheral tear must not move the tear (store)', () => {
  fresh(); say('right eye', "horseshoe tear at 11 o'clock", 'subfoveal GA right eye');
  const c = forStore(); const t = sf('OD', 'horseshoe_tear')[0];
  if (c(t, 'tear')) { c.eq(t.loc.clock, 11, 'tear clock'); c(t.loc.zone !== 'fovea' && t.loc.zone !== 'macula', 'tear stays peripheral, got zone=' + t.loc.zone); }
  c.eq(sf('OD', 'ga').length, 1, 'GA drawn');
  c.done();
});

test('D13 NVD and NVE inferotemporally (OS): quadrant does not move the NVD off the disc', () => {
  const r = P('NVD and NVE inferotemporally', C('OS', 'fundus'));
  const c = forParse(r); const fs = fnds(r);
  const d = ofType(fs, 'nvd')[0], e = ofType(fs, 'nve')[0];
  if (c(d, 'NVD')) { const g = CH.geo.resolve(d); c(g.placed && Math.abs(g.x - CH.geo.discCenter('OS').x) < 0.05, 'NVD drawn at the OS disc, got ' + JSON.stringify({ x: g.x, y: g.y })); }
  if (c(e, 'NVE')) c.eq(e.loc.clock, 4.5, 'NVE clock (OS inferotemporal)');
  c.done();
});

test('D14 preretinal hemorrhage inferiorly', () => {
  const r = P('preretinal hemorrhage inferiorly', C('OD', 'fundus'));
  const c = forParse(r); const f = ofType(fnds(r), 'preretinal_heme')[0];
  if (c(f, 'preretinal heme')) c.eq(f.loc.clock, 6, 'clock');
  c.done();
});

test('X23 bilateral injection visit dictated eye by eye', () => {
  fresh(); say('right eye', 'eylea', 'injection number 9', 'left eye', 'eylea hd', 'injection number 2', 'OCT dry both eyes');
  const c = forStore();
  c.eq(ef('OD', 'inj.drug'), 'Eylea (aflibercept 2 mg)', 'OD drug'); c.eq(ef('OD', 'inj.number'), '9', 'OD number');
  c.eq(ef('OS', 'inj.drug'), 'Eylea HD (aflibercept 8 mg)', 'OS drug'); c.eq(ef('OS', 'inj.number'), '2', 'OS number');
  c.eq(ef('OD', 'oct.findings'), 'dry', 'OD OCT'); c.eq(ef('OS', 'oct.findings'), 'dry', 'OS OCT');
  c.done();
});

test('X24 both eyes, then back to one eye', () => {
  fresh(); say('both eyes', 'lattice inferotemporally', 'right eye', 'horseshoe tear at 7:30');
  const c = forStore();
  const lod = sf('OD', 'lattice')[0], los = sf('OS', 'lattice')[0];
  if (c(lod, 'lattice OD')) c.eq(lod.loc.clock, 7.5, 'OD clock');
  if (c(los, 'lattice OS')) c.eq(los.loc.clock, 4.5, 'OS clock');
  c.eq(sf('OD', 'horseshoe_tear').length, 1, 'tear OD'); c.eq(sf('OS', 'horseshoe_tear').length, 0, 'no tear OS');
  c.done();
});

test('X25 an unrecognized lesion with a location must not relocate the previous tear (store)', () => {
  fresh(); say('right eye', "horseshoe tear at 11 o'clock", 'large PED inferior to the fovea');
  const c = forStore(); const t = sf('OD', 'horseshoe_tear')[0];
  if (c(t, 'tear')) {
    c.eq(t.loc.clock, 11, 'tear clock');
    c(!t.loc.ref && t.loc.zone !== 'fovea', 'tear keeps its peripheral position, got ref=' + JSON.stringify(t.loc.ref));
  }
  c.done();
});
