/* Blind corpus: everyday vitreoretinal / injection clinic speech as Chrome's recognizer
 * hands it over (no punctuation, "oclock" / "o clock", "disk", number words and digits
 * mixed, fillers, restarts, run-ons), and what a clinician expects to see charted.
 *
 * Written from the contract only (js/catalog.js, tests/parser.test.js, js/macros.js).
 * Single utterances go through the doctor's corrections + shorthand and then the grammar,
 * exactly as CH.store.ingest does; sequences go through the store itself so context
 * (eye, section, sticky capture) carries between pauses.
 *
 * Ids: R retina/vitreous, A anterior segment, E exam fields, H history/assessment/plan/
 * injections/OCT, S status/amend/commands, C ordinary conversation (must chart nothing). */
const test = require('node:test');
const assert = require('node:assert/strict');
['catalog', 'parser', 'fundus', 'anterior', 'summary', 'macros', 'store'].forEach(m => require('../js/' + m + '.js'));
const CH = globalThis.CH;

/* ── single utterance helpers ──────────────────────────────────────────── */
const PROFILE = CH.macros.starters();
const C = (eye = null, section = null, capture = null) => ({ eye, section, capture });
const run = (text, ctx) => CH.parser.parse(CH.macros.expand(text, PROFILE).text, ctx || C());
const kind = (r, k) => r.actions.filter(a => a.kind === k);
const findings = r => kind(r, 'finding').map(a => a.finding);
const fields = r => kind(r, 'field');
const field = (r, path, eye) => fields(r).find(a => a.path === path && (eye === undefined || a.eye === eye));
const val = (r, path, eye) => { const f = field(r, path, eye); return f ? f.value : undefined; };
const brief = r => JSON.stringify(r.actions.map(a => a.kind === 'finding'
  ? ['finding', a.finding.eye, a.finding.type, a.finding.loc, a.finding.size, a.finding.attrs]
  : a.kind === 'field' ? ['field', a.eye, a.path, a.value]
  : [a.kind, a.eye || a.name || '', a.patch || a.set || a.text || '']));
/** exactly one finding of this type */
function one(r, type) {
  const fs = findings(r).filter(f => f.type === type);
  assert.equal(fs.length, 1, 'expected one ' + type + ', got ' + brief(r));
  return fs[0];
}
function types(r) { return findings(r).map(f => f.type); }
/** nothing that changes the chart: no finding, field, status update or amendment */
function silent(r) {
  const charted = r.actions.filter(a => ['finding', 'field', 'update', 'amend'].includes(a.kind));
  assert.equal(charted.length, 0, 'charted: ' + brief(r));
}

/* ── store helpers (multi-utterance) ──────────────────────────────────── */
const today = new Date(2026, 9, 5);
function dictate(...lines) {
  CH.store.init();
  CH.store.newRecord(today);
  lines.forEach(t => CH.store.ingest(t, { source: 'voice' }));
  return CH.store.state;
}
const eyeVal = (st, eye, path) => CH.schema.get(st.record.eyes[eye], path);
const recFindings = (st, eye) => st.record.findings.filter(f => !eye || f.eye === eye);
const showRec = st => JSON.stringify(st.record.findings.map(f => [f.eye, f.type, f.loc.clock, f.loc.clockFrom, f.loc.clockTo, f.attrs]));

/* ═══ R: retina and vitreous ═══════════════════════════════════════════ */

test('R01 tear with clock word, zone and size in one breath', () => {
  const r = run('right eye horseshoe tear at one oclock just anterior to the equator about one disc diameter');
  const f = one(r, 'horseshoe_tear');
  assert.equal(f.eye, 'OD'); assert.equal(f.chart, 'fundus');
  assert.equal(f.loc.clock, 1); assert.equal(f.loc.zone, 'ant_equator');
  assert.ok(f.size, 'size said'); assert.equal(f.size.w, 1); assert.equal(f.size.unit, 'DD');
});

test('R02 two patches of lattice in one run-on', () => {
  const r = run('left eye lattice from one to three oclock and lattice at seven oclock');
  const fs = findings(r).filter(f => f.type === 'lattice');
  assert.equal(fs.length, 2, brief(r));
  assert.ok(fs.every(f => f.eye === 'OS'));
  assert.equal(fs[0].loc.clockFrom, 1); assert.equal(fs[0].loc.clockTo, 3);
  assert.equal(fs[1].loc.clock, 7);
});

test('R03 macula status said before the detachment', () => {
  const f = one(run('macula off retinal detachment from eight to one oclock', C('OS')), 'rd');
  assert.equal(f.eye, 'OS'); assert.equal(f.loc.clockFrom, 8); assert.equal(f.loc.clockTo, 1);
  assert.equal(f.attrs.maculaOn, false);
});

test('R04 superior bullous detachment macula on', () => {
  const f = one(run('superior bullous retinal detachment macula on', C('OD', 'fundus')), 'rd');
  assert.equal(f.loc.clock, 12); assert.equal(f.loc.quadrant, 'superior');
  assert.equal(f.attrs.maculaOn, true); assert.equal(f.attrs.bullous, true);
});

test('R05 detachment extent with "going through" and "the macula is off"', () => {
  const r = run('retinal detachment from 3 to 9 going through 6 the macula is off', C('OD', 'fundus'));
  assert.equal(findings(r).length, 1, brief(r));
  const f = one(r, 'rd');
  assert.equal(f.loc.clockFrom, 3); assert.equal(f.loc.clockTo, 9); assert.equal(f.attrs.maculaOn, false);
});

test('R06 half-hour clock in words', () => {
  const f = one(run('operculated hole at eleven thirty', C('OD', 'fundus')), 'operculated_hole');
  assert.equal(f.loc.clock, 11.5);
});

test('R07 atrophic hole at the ora, left eye from context', () => {
  const f = one(run('small atrophic hole at 6 oclock at the ora', C('OS')), 'atrophic_hole');
  assert.equal(f.eye, 'OS'); assert.equal(f.loc.clock, 6); assert.equal(f.loc.zone, 'ora');
});

test('R08 "aura" mishearing through the store', () => {
  const st = dictate('left eye', 'small atrophic hole at 6 oclock near the aura');
  const fs = recFindings(st, 'OS');
  assert.equal(fs.length, 1, showRec(st));
  assert.equal(fs[0].type, 'atrophic_hole'); assert.equal(fs[0].loc.clock, 6); assert.equal(fs[0].loc.zone, 'ora');
});

test('R09 surrounding subretinal fluid is an attribute of the tear', () => {
  const r = run('horseshoe tear at ten oclock with surrounding subretinal fluid', C('OD', 'fundus'));
  assert.equal(findings(r).length, 1, brief(r));
  assert.equal(one(r, 'horseshoe_tear').attrs.srf, true);
});

test('R10 giant retinal tear range', () => {
  const f = one(run('giant retinal tear from 9 to 12 oclock', C('OD')), 'giant_tear');
  assert.equal(f.loc.clockFrom, 9); assert.equal(f.loc.clockTo, 12);
});

test('R11 inferotemporal dialysis in the left eye mirrors to 4:30', () => {
  const f = one(run('inferotemporal dialysis', C('OS')), 'dialysis');
  assert.equal(f.eye, 'OS'); assert.equal(f.loc.clock, 4.5); assert.equal(f.loc.quadrant, 'inferotemporal');
});

test('R12 superonasal lattice in the left eye mirrors to 10:30', () => {
  const f = one(run('lattice superonasally', C('OS', 'fundus')), 'lattice');
  assert.equal(f.loc.clock, 10.5);
});

test('R13 temporal lattice with atrophic holes in it', () => {
  const r = run('temporal lattice with atrophic holes', C('OD', 'fundus'));
  const lat = one(r, 'lattice');
  assert.equal(lat.loc.clock, 9);
  assert.ok(types(r).includes('atrophic_hole'), 'holes drawn too: ' + brief(r));
});

test('R14 eye said after the finding belongs to it', () => {
  const f = one(run('weiss ring in the left eye'), 'pvd');
  assert.equal(f.eye, 'OS');
});

test('R15 vitreous heme inferiorly', () => {
  const f = one(run('mild vitreous heme inferiorly', C('OD', 'fundus')), 'vitreous_heme');
  assert.equal(f.eye, 'OD'); assert.equal(f.loc.clock, 6);
});

test('R16 barrier laser range without oclock', () => {
  const f = one(run('barrier laser from ten to two', C('OD', 'fundus')), 'laser_scars');
  assert.equal(f.loc.clockFrom, 10); assert.equal(f.loc.clockTo, 2);
});

test('R17 prp scars 360', () => {
  const f = one(run('prp scars 360', C('OS', 'fundus')), 'prp');
  assert.equal(f.eye, 'OS');
});

test('R18 naevus size plus distance and direction from the disc, left eye', () => {
  const r = run('flat choroidal nevus about two disc diameters located three disc diameters inferotemporal to the disc', C('OS', 'fundus'));
  const f = one(r, 'nevus');
  assert.ok(f.size, 'size'); assert.equal(f.size.w, 2); assert.equal(f.size.unit, 'DD');
  assert.ok(f.loc.ref, 'ref from the disc: ' + brief(r));
  assert.equal(f.loc.ref.landmark, 'disc'); assert.equal(f.loc.ref.dist, 3); assert.equal(f.loc.ref.unit, 'DD');
  assert.equal(f.loc.ref.dir, 4.5, 'OS inferotemporal is 4:30');
});

test('R19 macular hole left eye', () => {
  const f = one(run('full thickness macular hole left eye'), 'macular_hole');
  assert.equal(f.eye, 'OS');
});

test('R20 cnv with subretinal hemorrhage in the left eye', () => {
  const r = run('cnv in the left eye with subretinal hemorrhage');
  assert.equal(one(r, 'cnv').eye, 'OS');
  assert.equal(one(r, 'subretinal_heme').eye, 'OS');
  assert.equal(findings(r).filter(f => f.eye === 'OD').length, 0);
});

test('R21 drusen both eyes', () => {
  const fs = findings(run('drusen both eyes')).filter(f => f.type === 'drusen');
  assert.deepEqual(fs.map(f => f.eye).sort(), ['OD', 'OS']);
});

test('R22 diabetic signs in the posterior pole', () => {
  const r = run('dot blot hemorrhages and microaneurysms in the posterior pole', C('OS', 'fundus'));
  assert.ok(types(r).includes('dot_blot'), brief(r)); assert.ok(types(r).includes('microaneurysms'), brief(r));
  assert.ok(findings(r).every(f => f.eye === 'OS'));
  assert.equal(one(r, 'microaneurysms').loc.zone, 'posterior_pole');
});

test('R23 cotton wool spot along the superior arcade', () => {
  const f = one(run('cotton wool spot along the superior arcade', C('OD', 'fundus')), 'cws');
  assert.equal(f.loc.zone, 'arcades'); assert.equal(f.loc.clock, 12);
});

test('R24 NVE superotemporally, left eye', () => {
  const f = one(run('neovascularization elsewhere superotemporally', C('OS', 'fundus')), 'nve');
  assert.equal(f.loc.clock, 1.5);
});

test('R25 retinoschisis both eyes mirrored', () => {
  const fs = findings(run('retinoschisis inferotemporally both eyes')).filter(f => f.type === 'retinoschisis');
  assert.equal(fs.length, 2);
  assert.equal(fs.find(f => f.eye === 'OD').loc.clock, 7.5); assert.equal(fs.find(f => f.eye === 'OS').loc.clock, 4.5);
});

test('R26 tear measured from the ora', () => {
  const r = run('tear at 1 oclock 2 disc diameters posterior to the ora', C('OD', 'fundus'));
  const f = one(r, 'horseshoe_tear');
  assert.equal(f.loc.clock, 1);
  assert.ok(f.loc.ref, brief(r));
  assert.equal(f.loc.ref.landmark, 'ora'); assert.equal(f.loc.ref.dist, 2); assert.equal(f.loc.ref.unit, 'DD'); assert.equal(f.loc.ref.dir, 'posterior');
});

test('R27 flap tear at twelve thirty', () => {
  assert.equal(one(run('flap tear at twelve thirty', C('OD', 'fundus')), 'horseshoe_tear').loc.clock, 12.5);
});

test('R28 four findings in one run-on', () => {
  const r = run('right eye pvd horseshoe tear at 11 oclock lattice from 1 to 2 oclock and a small operculated hole at 7 oclock');
  assert.equal(findings(r).length, 4, brief(r));
  assert.ok(findings(r).every(f => f.eye === 'OD'));
  one(r, 'pvd');
  assert.equal(one(r, 'horseshoe_tear').loc.clock, 11);
  const lat = one(r, 'lattice'); assert.equal(lat.loc.clockFrom, 1); assert.equal(lat.loc.clockTo, 2);
  assert.equal(one(r, 'operculated_hole').loc.clock, 7);
});

test('R29 detachment and its causative tear', () => {
  const r = run('macula on detachment from nine to twelve with the tear at eleven', C('OD', 'fundus'));
  const rd = one(r, 'rd');
  assert.equal(rd.loc.clockFrom, 9); assert.equal(rd.loc.clockTo, 12); assert.equal(rd.attrs.maculaOn, true);
  assert.equal(one(r, 'horseshoe_tear').loc.clock, 11);
});

test('R30 post-op gas fill', () => {
  const f = one(run('about a 40 percent gas fill', C('OD', 'fundus')), 'gas');
  assert.equal(f.attrs.percent, 40);
});

test('R31 silicone oil, retina attached draws no detachment', () => {
  const r = run('silicone oil in situ retina attached', C('OS'));
  assert.equal(findings(r).length, 1, brief(r));
  assert.equal(one(r, 'oil').eye, 'OS');
});

test('R32 encircling buckle', () => {
  one(run('encircling buckle with a good indent 360', C('OD', 'fundus')), 'buckle');
});

test('R33 chorioretinal scar with clock and zone', () => {
  const f = one(run('chorioretinal scar at 3 oclock in the mid periphery', C('OS', 'fundus')), 'cr_scar');
  assert.equal(f.loc.clock, 3); assert.equal(f.loc.zone, 'mid_periphery');
});

test('R34 tobacco dust', () => {
  one(run('tobacco dust present', C('OD', 'fundus')), 'vitreous_pigment');
});

test('R35 asteroid hyalosis left eye', () => {
  assert.equal(one(run('asteroid hyalosis left eye'), 'asteroid').eye, 'OS');
});

test('R36 white without pressure inferiorly', () => {
  assert.equal(one(run('white without pressure inferiorly', C('OD', 'fundus')), 'wwop').loc.clock, 6);
});

test('R37 eye said after the finding overrides the context eye', () => {
  const f = one(run('lattice from 2 to 4 left eye', C('OD', 'fundus')), 'lattice');
  assert.equal(f.eye, 'OS'); assert.equal(f.loc.clockFrom, 2); assert.equal(f.loc.clockTo, 4);
});

test('R38 hemorrhage measured from the fovea', () => {
  const r = run('small hemorrhage 2 disc diameters superior to the fovea', C('OD', 'fundus'));
  const f = one(r, 'dot_blot');
  assert.ok(f.loc.ref, brief(r));
  assert.equal(f.loc.ref.landmark, 'fovea'); assert.equal(f.loc.ref.dist, 2); assert.equal(f.loc.ref.dir, 12);
});

test('R39 recognizer spells disc "disk"', () => {
  const r = run('flame hemorrhage on the disk', C('OD', 'fundus'));
  const f = one(r, 'flame');
  assert.ok(f.loc.zone === 'disc' || f.loc.at === 'disc', 'at the disc: ' + brief(r));
});

test('R40 recognizer splits "o clock"', () => {
  assert.equal(one(run('horseshoe tear at 2 o clock', C('OD', 'fundus')), 'horseshoe_tear').loc.clock, 2);
});

test('R41 "between five and seven"', () => {
  const f = one(run('lattice between five and seven oclock', C('OS', 'fundus')), 'lattice');
  assert.equal(f.loc.clockFrom, 5); assert.equal(f.loc.clockTo, 7);
});

test('R42 "lettuce" mishearing through the store', () => {
  const st = dictate('right eye', 'lettuce from 10 to 11 oclock');
  const fs = recFindings(st, 'OD');
  assert.equal(fs.length, 1, showRec(st));
  assert.equal(fs[0].type, 'lattice'); assert.equal(fs[0].loc.clockFrom, 10); assert.equal(fs[0].loc.clockTo, 11);
});

test('R43 eye at the end of a finding beats the context eye (safety)', () => {
  const f = one(run('retinal hole at 4 oclock anterior to the equator right eye', C('OS', 'fundus')), 'atrophic_hole');
  assert.equal(f.eye, 'OD'); assert.equal(f.loc.clock, 4); assert.equal(f.loc.zone, 'ant_equator');
});

test('R44 demarcation line range', () => {
  const f = one(run('pigmented demarcation line from 5 to 8', C('OD', 'fundus')), 'demarcation_line');
  assert.equal(f.loc.clockFrom, 5); assert.equal(f.loc.clockTo, 8);
});

test('R45 tractional detachment along the inferior arcade', () => {
  const f = one(run('trd along the inferior arcade', C('OD', 'fundus')), 'trd');
  assert.equal(f.loc.zone, 'arcades'); assert.equal(f.loc.clock, 6);
});

test('R46 macular edema left eye', () => {
  assert.equal(one(run('macular edema left eye'), 'macular_edema').eye, 'OS');
});

test('R47 fillers from the recognizer', () => {
  assert.equal(one(run('um horseshoe tear at uh two oclock', C('OD', 'fundus')), 'horseshoe_tear').loc.clock, 2);
});

test('R48 stutter in a range', () => {
  const f = one(run('lattice from 10 to to 12 oclock', C('OD', 'fundus')), 'lattice');
  assert.equal(f.loc.clockFrom, 10); assert.equal(f.loc.clockTo, 12);
});

test('R49 self-correction of the clock hour mid sentence', () => {
  const r = run('horseshoe tear at 3 sorry 4 oclock', C('OD', 'fundus'));
  assert.equal(findings(r).length, 1, brief(r));
  assert.equal(one(r, 'horseshoe_tear').loc.clock, 4);
});

test('R50 "mac off" mishearing through the store', () => {
  const st = dictate('left eye', 'rd from 1 to 6 mac off');
  const fs = recFindings(st, 'OS');
  assert.equal(fs.length, 1, showRec(st));
  assert.equal(fs[0].type, 'rd'); assert.equal(fs[0].loc.clockFrom, 1); assert.equal(fs[0].loc.clockTo, 6);
  assert.equal(fs[0].attrs.maculaOn, false);
});

test('R51 geographic atrophy both eyes', () => {
  const fs = findings(run('geographic atrophy both eyes')).filter(f => f.type === 'ga');
  assert.deepEqual(fs.map(f => f.eye).sort(), ['OD', 'OS']);
});

/* ═══ A: anterior segment ═══════════════════════════════════════════════ */

test('A01 cornea and conjunctiva text', () => {
  const r = run('cornea clear conjunctiva white and quiet', C('OD', 'anterior'));
  assert.equal(val(r, 'sle.cornea', 'OD'), 'clear'); assert.equal(val(r, 'sle.conj', 'OD'), 'white and quiet');
  assert.equal(findings(r).length, 0);
});

test('A02 abrasion size and zone', () => {
  const r = run('corneal abrasion 3 mm centrally', C('OS'));
  const f = one(r, 'epi_defect');
  assert.equal(f.eye, 'OS'); assert.equal(f.loc.zone, 'central'); assert.equal(f.size.w, 3); assert.equal(f.size.unit, 'mm');
  assert.equal(r.ctx.section, 'anterior');
});

test('A03 dendrite with zone and clock', () => {
  const f = one(run('dendrite paracentral at 4 oclock', C('OD', 'anterior')), 'dendrite');
  assert.equal(f.loc.clock, 4); assert.equal(f.loc.zone, 'paracentral');
});

test('A04 ulcer two dimensions, inferior paracentral', () => {
  const f = one(run('corneal ulcer 2 by 2.5 millimeters inferior paracentral', C('OS', 'anterior')), 'ulcer');
  assert.equal(f.size.w, 2); assert.equal(f.size.h, 2.5); assert.equal(f.size.unit, 'mm');
  assert.equal(f.loc.clock, 6); assert.equal(f.loc.zone, 'paracentral');
});

test('A05 foreign body measured from the limbus', () => {
  const r = run('metallic foreign body at 8 oclock 3 millimeters from the limbus', C('OD', 'anterior'));
  const f = one(r, 'foreign_body');
  assert.equal(f.loc.clock, 8);
  assert.ok(f.loc.ref, brief(r));
  assert.equal(f.loc.ref.landmark, 'limbus'); assert.equal(f.loc.ref.dist, 3); assert.equal(f.loc.ref.unit, 'mm');
});

test('A06 hypopyon height in words', () => {
  const r = run('hypopyon one point five millimeters', C('OS'));
  const f = one(r, 'hypopyon');
  assert.equal(f.eye, 'OS'); assert.equal(f.size.w, 1.5); assert.equal(f.size.unit, 'mm');
});

test('A07 layered hyphema', () => {
  assert.equal(one(run('layered hyphema about one millimeter', C('OD', 'anterior')), 'hyphema').size.w, 1);
});

test('A08 cells and flare grades before the key', () => {
  const r = run('three plus cells and two plus flare', C('OD', 'anterior'));
  assert.equal(val(r, 'sle.cells', 'OD'), '3+'); assert.equal(val(r, 'sle.flare', 'OD'), '2+');
});

test('A09 cells and flare grades after the key', () => {
  const r = run('cells 1 plus flare trace', C('OS', 'anterior'));
  assert.equal(val(r, 'sle.cells', 'OS'), '1+'); assert.equal(val(r, 'sle.flare', 'OS'), 'trace');
});

test('A10 anterior chamber text', () => {
  assert.equal(val(run('ac deep and quiet', C('OS', 'anterior')), 'sle.ac', 'OS'), 'deep and quiet');
});

test('A11 pinguecula temporally in the left eye is at 3', () => {
  assert.equal(one(run('pinguecula temporally', C('OS', 'anterior')), 'pinguecula').loc.clock, 3);
});

test('A12 pterygium temporally in the right eye is at 9', () => {
  assert.equal(one(run('pterygium temporally', C('OD', 'anterior')), 'pterygium').loc.clock, 9);
});

test('A13 subconjunctival hemorrhage inferotemporally, left eye', () => {
  const f = one(run('subconjunctival hemorrhage inferotemporally', C('OS')), 'sch');
  assert.equal(f.eye, 'OS'); assert.equal(f.loc.clock, 4.5);
});

test('A14 fine KP inferiorly', () => {
  assert.equal(one(run('fine kps inferiorly', C('OD', 'anterior')), 'kp').loc.clock, 6);
});

test('A15 patent PI at 11', () => {
  assert.equal(one(run('peripheral iridotomy at 11 oclock patent', C('OD', 'anterior')), 'pi').loc.clock, 11);
});

test('A16 posterior synechiae range', () => {
  const f = one(run('posterior synechiae from 4 to 6', C('OS', 'anterior')), 'synechiae');
  assert.equal(f.loc.clockFrom, 4); assert.equal(f.loc.clockTo, 6);
});

test('A17 iris naevus at 7', () => {
  assert.equal(one(run('iris nevus at 7 oclock', C('OD', 'anterior')), 'iris_nevus').loc.clock, 7);
});

test('A18 pseudophakia, eye after the finding', () => {
  assert.equal(one(run('posterior chamber iol well centred left eye'), 'iol').eye, 'OS');
});

test('A19 lens grades before the keys', () => {
  const r = run('two plus nuclear sclerosis and one plus cortical', C('OS', 'anterior'));
  assert.equal(val(r, 'sle.ns', 'OS'), '2+'); assert.equal(val(r, 'sle.cortical', 'OS'), '1+');
});

test('A20 nuclear sclerosis grade after the key', () => {
  assert.equal(val(run('nuclear sclerosis 2 plus', C('OD', 'anterior')), 'sle.ns', 'OD'), '2+');
});

test('A21 corneal edema with descemet folds', () => {
  const r = run('corneal edema with descemet folds', C('OD', 'anterior'));
  one(r, 'corneal_edema'); one(r, 'folds');
});

test('A22 infiltrate size and distance from the limbus', () => {
  const r = run('infiltrate 1 mm at 10 oclock 1 mm from the limbus', C('OS', 'anterior'));
  const f = one(r, 'infiltrate');
  assert.equal(f.loc.clock, 10); assert.equal(f.size.w, 1);
  assert.ok(f.loc.ref, brief(r)); assert.equal(f.loc.ref.landmark, 'limbus'); assert.equal(f.loc.ref.dist, 1);
});

test('A23 lids and lashes text', () => {
  assert.equal(val(run('lids and lashes mild blepharitis', C('OD', 'anterior')), 'sle.lids', 'OD'), 'mild blepharitis');
});

test('A24 bleb superiorly', () => {
  assert.equal(one(run('bleb superiorly diffuse and avascular', C('OS', 'anterior')), 'bleb').loc.clock, 12);
});

test('A25 conjunctival injection is a sign, not an intravitreal injection', () => {
  const r = run('one plus conjunctival injection', C('OD', 'anterior'));
  one(r, 'injection');
  assert.equal(field(r, 'inj.drug'), undefined); assert.equal(field(r, 'inj.note'), undefined);
});

test('A26 trace PCO', () => {
  one(run('trace pco', C('OD', 'anterior')), 'pco');
});

test('A27 corneal scar paracentrally at 2', () => {
  const f = one(run('corneal scar paracentrally at 2 oclock', C('OS', 'anterior')), 'corneal_scar');
  assert.equal(f.loc.clock, 2); assert.equal(f.loc.zone, 'paracentral');
});

test('A28 epithelial defect size in words', () => {
  const f = one(run('epithelial defect three by four millimeters', C('OD', 'anterior')), 'epi_defect');
  assert.equal(f.size.w, 3); assert.equal(f.size.h, 4); assert.equal(f.size.unit, 'mm');
});

test('A29 "high fema" mishearing through the store', () => {
  const st = dictate('right eye', 'high fema 2 mm');
  const fs = recFindings(st, 'OD');
  assert.equal(fs.length, 1, showRec(st));
  assert.equal(fs[0].type, 'hyphema'); assert.equal(fs[0].size.w, 2);
});

/* ═══ E: exam fields ═══════════════════════════════════════════════════ */

test('E01 vision 20 30 with the slash dropped', () => {
  const r = run('vision right eye 20 30 left eye 20 25');
  assert.equal(val(r, 'va.sc', 'OD'), '20/30'); assert.equal(val(r, 'va.sc', 'OS'), '20/25');
});

test('E02 metric vision, two bare values right then left', () => {
  const r = run('va six twelve right six nine left');
  assert.equal(val(r, 'va.sc', 'OD'), '6/12'); assert.equal(val(r, 'va.sc', 'OS'), '6/9');
});

test('E03 hand motion', () => {
  assert.equal(val(run('vision hand motion right eye'), 'va.sc', 'OD'), 'HM');
});

test('E04 light perception', () => {
  assert.equal(val(run('vision light perception left'), 'va.sc', 'OS'), 'LP');
});

test('E05 no light perception is a value, not a negation', () => {
  assert.equal(val(run('vision no light perception right eye'), 'va.sc', 'OD'), 'NLP');
});

test('E06 best corrected', () => {
  assert.equal(val(run('best corrected 20/40 right'), 'va.cc', 'OD'), '20/40');
});

test('E07 pinholing to', () => {
  const r = run('left eye vision 20/200 pinholing to 20/60');
  assert.equal(val(r, 'va.sc', 'OS'), '20/200'); assert.equal(val(r, 'va.ph', 'OS'), '20/60');
});

test('E08 count fingers at a distance', () => {
  assert.match(String(val(run('vision count fingers at three feet right eye'), 'va.sc', 'OD')), /^CF/);
});

test('E09 pressure pair with tonopen and time', () => {
  const r = run('pressures 18 and 22 with the tonopen at 2:15');
  assert.equal(val(r, 'iop.value', 'OD'), '18'); assert.equal(val(r, 'iop.value', 'OS'), '22');
  assert.equal(val(r, 'iop.method', 'OD'), 'Tono-Pen'); assert.equal(val(r, 'iop.time', 'OS'), '2:15');
});

test('E10 eye after each pressure, icare', () => {
  const r = run('iop 14 right 15 left by icare');
  assert.equal(val(r, 'iop.value', 'OD'), '14'); assert.equal(val(r, 'iop.value', 'OS'), '15');
  assert.equal(val(r, 'iop.method', 'OD'), 'iCare');
});

test('E11 eye after the value beats the context eye', () => {
  const r = run('pressure twenty one left eye', C('OD', 'exam'));
  assert.equal(val(r, 'iop.value', 'OS'), '21'); assert.equal(field(r, 'iop.value', 'OD'), undefined);
});

test('E12 applanation pair', () => {
  const r = run('applanation 12 and 13');
  assert.equal(val(r, 'iop.value', 'OD'), '12'); assert.equal(val(r, 'iop.value', 'OS'), '13');
});

test('E13 cup to disc per eye', () => {
  const r = run('cup to disc 0.6 right eye 0.7 left eye');
  assert.equal(val(r, 'fundus.cdr', 'OD'), '0.6'); assert.equal(val(r, 'fundus.cdr', 'OS'), '0.7');
});

test('E14 c d ratio point five both', () => {
  const r = run('c d ratio point 5 both');
  assert.equal(val(r, 'fundus.cdr', 'OD'), '0.5'); assert.equal(val(r, 'fundus.cdr', 'OS'), '0.5');
});

test('E15 manifest refraction digits', () => {
  const r = run('manifest refraction right eye minus 3.25 minus 1.00 axis 175');
  assert.equal(val(r, 'rx.manifest.sph', 'OD'), '-3.25'); assert.equal(val(r, 'rx.manifest.cyl', 'OD'), '-1.00'); assert.equal(val(r, 'rx.manifest.axis', 'OD'), '175');
});

test('E16 manifest plus sphere with an add in words', () => {
  const r = run('manifest left plus one fifty sphere add plus two fifty');
  assert.equal(val(r, 'rx.manifest.sph', 'OS'), '+1.50'); assert.equal(val(r, 'rx.manifest.add', 'OS'), '+2.50');
});

test('E17 pupils with a right APD', () => {
  const r = run('pupils round and reactive with a right apd');
  const od = val(r, 'pupil.rapd', 'OD');
  assert.ok(od && od !== 'none', 'OD rapd positive: ' + brief(r));
  const os = val(r, 'pupil.rapd', 'OS');
  assert.ok(os === undefined || os === 'none', 'OS not positive');
});

test('E18 positive rapd left eye', () => {
  const v = val(run('positive rapd left eye', C(null, 'exam')), 'pupil.rapd', 'OS');
  assert.ok(v && v !== 'none', String(v));
});

test('E19 EOMs full, no eye said means both', () => {
  const r = run('eoms full');
  assert.match(String(val(r, 'motility', 'OD')), /full/); assert.match(String(val(r, 'motility', 'OS')), /full/);
});

test('E20 confrontation fields both eyes', () => {
  const r = run('confrontation fields full to finger counting both eyes');
  assert.match(String(val(r, 'cvf', 'OD')), /full/); assert.match(String(val(r, 'cvf', 'OS')), /full/);
});

test('E21 autorefraction with "times" for the axis', () => {
  const r = run('autorefraction left eye minus 0.25 minus 0.50 times 95');
  assert.equal(val(r, 'rx.auto.sph', 'OS'), '-0.25'); assert.equal(val(r, 'rx.auto.cyl', 'OS'), '-0.50'); assert.equal(val(r, 'rx.auto.axis', 'OS'), '95');
});

test('E22 near vision J1 both eyes', () => {
  const r = run('near vision j1 both eyes');
  assert.match(String(val(r, 'va.near', 'OD')), /J1/i); assert.match(String(val(r, 'va.near', 'OS')), /J1/i);
});

test('E23 pupil size left', () => {
  assert.equal(val(run('pupil size 6 mm left'), 'pupil.size', 'OS'), '6');
});

test('E24 goldmann pair with a clock time', () => {
  const r = run('iop by goldmann 17 right 19 left at 9:45');
  assert.equal(val(r, 'iop.value', 'OD'), '17'); assert.equal(val(r, 'iop.value', 'OS'), '19');
  assert.equal(val(r, 'iop.method', 'OS'), 'Goldmann'); assert.match(String(val(r, 'iop.time', 'OD')), /9:45/);
});

test('E25 vision with glasses both eyes', () => {
  const r = run('vision with glasses 20/25 both eyes');
  assert.equal(val(r, 'va.cc', 'OD'), '20/25'); assert.equal(val(r, 'va.cc', 'OS'), '20/25');
});

test('E26 partial line in words', () => {
  assert.match(String(val(run('vision twenty fifty minus two right'), 'va.sc', 'OD')), /^20\/50/);
});

test('E27 tensions with a pm time', () => {
  const r = run('tensions 21 and 19 at 4 pm');
  assert.equal(val(r, 'iop.value', 'OD'), '21'); assert.equal(val(r, 'iop.value', 'OS'), '19');
});

test('E28 van herick grade both eyes', () => {
  const r = run('van herick grade 3 both eyes');
  assert.match(String(val(r, 'angle.vanHerick', 'OD')), /3/); assert.match(String(val(r, 'angle.vanHerick', 'OS')), /3/);
});

test('E29 "cup to disk" through the store', () => {
  const st = dictate('cup to disk 0.4 both eyes');
  assert.equal(eyeVal(st, 'OD', 'fundus.cdr'), '0.4'); assert.equal(eyeVal(st, 'OS', 'fundus.cdr'), '0.4');
});

/* ═══ H: history, assessment, plan, follow-up, injections, OCT ═══════ */

test('H01 HPI keeps capturing across pauses and draws nothing', () => {
  const st = dictate(
    'history of present illness 62 year old man with new floaters in the right eye for 3 days',
    'he also noticed a curtain coming down from above yesterday',
    'no pain and no recent trauma');
  const hpi = st.record.history.hpi;
  assert.match(hpi, /floaters in the right eye/); assert.match(hpi, /curtain coming down/); assert.match(hpi, /no recent trauma/);
  assert.equal(st.record.findings.length, 0, showRec(st));
  assert.equal(st.ctx.capture, 'history.hpi'); assert.equal(st.ctx.eye, null);
});

test('H02 an eye word ends the HPI and the exam goes to that eye', () => {
  const st = dictate(
    'history of present illness new floaters in the right eye for 3 days',
    'right eye',
    'horseshoe tear at 11 oclock');
  assert.doesNotMatch(st.record.history.hpi, /horseshoe/);
  const fs = recFindings(st, 'OD');
  assert.equal(fs.length, 1, showRec(st)); assert.equal(fs[0].type, 'horseshoe_tear'); assert.equal(fs[0].loc.clock, 11);
});

test('H03 ocular history sticky, lesion and eye words stay text', () => {
  const st = dictate('past ocular history cataract surgery both eyes in 2019', 'and laser for a retinal tear in the left eye in 2021');
  assert.match(st.record.history.ocular, /cataract surgery both eyes/);
  assert.match(st.record.history.ocular, /laser for a retinal tear in the left eye/);
  assert.equal(st.record.findings.length, 0, showRec(st));
  assert.equal(st.ctx.eye, null);
});

test('H04 medications', () => {
  assert.match(String(val(run('medications metformin lisinopril and atorvastatin'), 'history.meds')), /metformin lisinopril and atorvastatin/);
});

test('H05 allergic to', () => {
  assert.match(String(val(run('allergic to penicillin'), 'history.allergies')), /penicillin/);
});

test('H06 no known drug allergies', () => {
  assert.ok(field(run('no known drug allergies'), 'history.allergies'), 'allergies charted');
});

test('H07 blood thinners are no longer a history tick and chart nothing', () => {
  const r = run('on blood thinners apixaban');
  assert.equal(CH.fields['history.systemic.anticoag'], undefined);
  assert.equal(fields(r).length + findings(r).length, 0, brief(r));
});

test('H08 family history of glaucoma goes in the family history box', () => {
  const r = run('family history of glaucoma in her mother');
  assert.equal(val(r, 'history.family'), 'glaucoma in her mother');
  assert.equal(findings(r).length, 0, brief(r));
});

test('H09 assessment, plan and follow-up across five pauses', () => {
  const st = dictate(
    'assessment macula on rhegmatogenous retinal detachment right eye',
    'superior with a single horseshoe tear at eleven oclock',
    'plan pneumatic retinopexy today',
    'with sf6 gas and cryo',
    'follow up tomorrow');
  const r = st.record;
  assert.equal(r.findings.length, 0, showRec(st));
  assert.match(r.assessment, /rhegmatogenous retinal detachment right eye/); assert.match(r.assessment, /horseshoe tear/);
  assert.doesNotMatch(r.assessment, /pneumatic/);
  assert.match(r.plan, /pneumatic retinopexy today/); assert.match(r.plan, /sf6 gas and cryo/);
  assert.match(r.followUp, /tomorrow|1 day/);
  assert.equal(st.ctx.capture, null);
});

test('H10 faricimab, number and interval', () => {
  const r = run('vabysmo left eye injection number 4 extend to 12 weeks');
  assert.equal(val(r, 'inj.drug', 'OS'), 'Vabysmo (faricimab)'); assert.equal(val(r, 'inj.number', 'OS'), '4'); assert.equal(val(r, 'inj.interval', 'OS'), '12 weeks');
});

test('H11 "the bismo" mishearing through the store', () => {
  const st = dictate('the bismo right eye');
  assert.equal(eyeVal(st, 'OD', 'inj.drug'), 'Vabysmo (faricimab)');
});

test('H12 avastin injected, eye after the drug', () => {
  assert.equal(val(run('avastin injected in the right eye today'), 'inj.drug', 'OD'), 'Avastin (bevacizumab)');
});

test('H13 OCT text with the eye at the end', () => {
  const r = run('oct shows subretinal fluid and intraretinal cysts in the left eye');
  assert.match(String(val(r, 'oct.findings', 'OS')), /subretinal fluid and intraretinal cysts/);
  assert.equal(field(r, 'oct.findings', 'OD'), undefined);
  assert.equal(findings(r).length, 0, brief(r));
});

test('H14 CST with units said', () => {
  assert.equal(val(run('central subfield thickness 412 microns left eye'), 'oct.cst', 'OS'), '412');
});

test('H15 plan mentioning a repeat OCT stays in the plan', () => {
  const r = run('plan observe for now and repeat oct in 3 months');
  assert.match(String(val(r, 'plan')), /repeat oct in 3 months/);
  assert.equal(field(r, 'oct.findings'), undefined, brief(r));
});

test('H16 follow-up range', () => {
  assert.match(String(val(run('follow up in 4 to 6 weeks'), 'followUp')), /4 to 6 weeks/);
});

test('H17 rtc shorthand', () => {
  assert.equal(val(run('rtc 6 weeks'), 'followUp'), '6 weeks');
});

test('H18 "see you next year" macro', () => {
  assert.equal(dictate('see you next year').record.followUp, '12 months');
});

test('H19 standard injection macro', () => {
  const st = dictate('right eye', 'standard injection');
  assert.match(eyeVal(st, 'OD', 'inj.site'), /inferotemporal/); assert.match(eyeVal(st, 'OD', 'inj.note'), /povidone/);
  assert.equal(eyeVal(st, 'OS', 'inj.site'), '');
});

test('H20 diagnosis keeps its eye words as text', () => {
  const r = run('diagnosis wet amd left eye');
  assert.match(String(val(r, 'assessment')), /wet amd left eye/); assert.equal(r.ctx.eye, null);
});

test('H21 impression with lesion words draws nothing', () => {
  const r = run('impression lattice degeneration both eyes no treatment needed');
  assert.match(String(val(r, 'assessment')), /lattice degeneration both eyes/); assert.equal(findings(r).length, 0, brief(r));
});

test('H22 a drug ends the sticky assessment', () => {
  const st = dictate('assessment neovascular amd left eye', 'eylea left eye today');
  assert.equal(eyeVal(st, 'OS', 'inj.drug'), 'Eylea (aflibercept 2 mg)');
  assert.doesNotMatch(st.record.assessment, /eylea/i);
  assert.equal(st.ctx.capture, null);
});

test('H23 reason for visit', () => {
  const r = run('here for a second opinion on a macular hole');
  assert.match(String(val(r, 'history.cc')), /second opinion on a macular hole/); assert.equal(findings(r).length, 0, brief(r));
});

test('H24 high-dose aflibercept interval', () => {
  const r = run('eylea hd right eye extend to 16 weeks');
  assert.equal(val(r, 'inj.drug', 'OD'), 'Eylea HD (aflibercept 8 mg)'); assert.equal(val(r, 'inj.interval', 'OD'), '16 weeks');
});

test('H25 diabetes with duration', () => {
  assert.equal(val(run('type 2 diabetes for 20 years on insulin'), 'history.systemic.dm'), 'yes');
});

/* ═══ S: status updates, amendments after a pause, commands ════════════ */

test('S01 tear surrounded by laser is a status, not new laser', () => {
  const r = run('the tear is flat and surrounded by laser', C('OD', 'fundus'));
  const u = kind(r, 'update');
  assert.equal(u.length, 1, brief(r)); assert.equal(u[0].set.status, 'sealed'); assert.equal(u[0].eye, 'OD');
  assert.equal(findings(r).length, 0, brief(r));
});

test('S02 detachment has resolved', () => {
  const u = kind(run('the detachment has resolved', C('OD', 'fundus')), 'update');
  assert.equal(u.length, 1); assert.equal(u[0].set.status, 'resolved');
  assert.ok((u[0].match.types || []).includes('rd') || u[0].match.cat === 'detachment');
});

test('S03 lattice unchanged updates, does not duplicate', () => {
  const r = run('lattice unchanged', C('OS', 'fundus'));
  const u = kind(r, 'update');
  assert.equal(u.length, 1, brief(r)); assert.equal(u[0].set.status, 'stable'); assert.equal(u[0].eye, 'OS');
  assert.ok((u[0].match.types || []).includes('lattice'));
  assert.equal(findings(r).length, 0, brief(r));
});

test('S04 location and size said after pauses amend the tear', () => {
  const st = dictate('left eye', 'horseshoe tear', 'at 1 oclock', 'about 2 disc diameters');
  const fs = recFindings(st);
  assert.equal(fs.length, 1, showRec(st));
  assert.equal(fs[0].eye, 'OS'); assert.equal(fs[0].loc.clock, 1);
  assert.ok(fs[0].size); assert.equal(fs[0].size.w, 2); assert.equal(fs[0].size.unit, 'DD');
});

test('S05 macula status after a pause', () => {
  const st = dictate('right eye', 'retinal detachment from 9 to 1', 'macula on');
  const fs = recFindings(st);
  assert.equal(fs.length, 1, showRec(st)); assert.equal(fs[0].attrs.maculaOn, true);
});

test('S06 scratch that removes only the last finding', () => {
  const st = dictate('right eye', 'lattice at 6 oclock', 'atrophic hole at 7 oclock', 'scratch that');
  assert.deepEqual(recFindings(st, 'OD').map(f => f.type), ['lattice']);
});

test('S07 scratch that at the end of the same utterance', () => {
  const st = dictate('right eye', 'lattice at 9 oclock', 'horseshoe tear at 3 oclock oh scratch that');
  const ts = recFindings(st, 'OD').map(f => f.type);
  assert.ok(!ts.includes('horseshoe_tear'), 'tear retracted: ' + showRec(st));
  assert.ok(ts.includes('lattice'), 'earlier lattice kept: ' + showRec(st));
});

test('S08 other eye mirrors the next quadrant', () => {
  const st = dictate('right eye', 'lattice inferotemporally', 'other eye', 'lattice inferotemporally');
  assert.equal(recFindings(st, 'OD')[0].loc.clock, 7.5);
  assert.equal(recFindings(st, 'OS').length, 1, showRec(st)); assert.equal(recFindings(st, 'OS')[0].loc.clock, 4.5);
  assert.equal(st.ctx.eye, 'OS');
});

test('S09 read that back', () => {
  const r = run('read that back', C('OD', 'fundus'));
  assert.equal(kind(r, 'command').length, 1); assert.equal(kind(r, 'command')[0].name, 'read_back');
  silent(r);
});

test('S10 undo that', () => {
  const r = run('undo that', C('OS', 'exam'));
  assert.equal(kind(r, 'command')[0].name, 'undo'); silent(r);
});

test('S11 vitreous hemorrhage has cleared', () => {
  const u = kind(run('the vitreous hemorrhage has cleared', C('OD', 'fundus')), 'update');
  assert.equal(u.length, 1); assert.equal(u[0].set.status, 'resolved');
  assert.ok((u[0].match.types || []).includes('vitreous_heme'));
});

test('S12 scratch that after a pressure', () => {
  const st = dictate('left eye', 'pressure 30', 'scratch that');
  assert.equal(eyeVal(st, 'OS', 'iop.value'), '');
});

test('S13 "actually make that 3 oclock" moves the tear', () => {
  const st = dictate('right eye', 'horseshoe tear at 2 oclock', 'actually make that 3 oclock');
  const fs = recFindings(st);
  assert.equal(fs.length, 1, showRec(st)); assert.equal(fs[0].loc.clock, 3);
});

test('S14 tear well sealed, left eye', () => {
  const u = kind(run('the tear is well sealed', C('OS', 'fundus')), 'update');
  assert.equal(u.length, 1); assert.equal(u[0].set.status, 'sealed'); assert.equal(u[0].eye, 'OS');
});

test('S15 fellow eye switches', () => {
  const st = dictate('left eye', 'fellow eye', 'atrophic hole at 5 oclock');
  assert.equal(recFindings(st, 'OD').length, 1, showRec(st));
});

/* ═══ C: ordinary conversation charts nothing ═════════════════════════ */

const chat = [
  ['C01', 'does your eye hurt when you look to the right', C('OS', 'exam')],
  ['C02', 'we lasered that tear last time remember', C('OD', 'fundus')],
  ['C03', 'your vision is better today', C('OD', 'exam')],
  ['C04', 'the pressure in your right eye is fine today', C('OS', 'exam')],
  ['C05', 'any flashes or floaters since last time', C('OD', 'fundus')],
  ['C06', 'okay look up and to the left', C('OD', 'fundus')],
  ['C07', 'this might feel a little cold', C('OD', 'fundus')],
  ['C08', 'you might see some floaters after the injection that is normal', C('OD', 'fundus')],
  ['C09', 'is the curtain still there in your left eye', C('OD', 'fundus')],
  ['C10', 'keep your head positioned so the bubble floats up', C('OD', 'fundus')],
  ['C11', 'we will check the pressure again in 20 minutes', C('OD', 'exam')],
  ['C12', 'how long have you had diabetes', C(null, 'history')],
  ['C13', 'follow my finger with your eyes', C('OD', 'exam')],
  ['C14', 'i am going to put some drops in to dilate your pupils', C(null, 'exam')],
  ['C15', 'the detachment is the reason your vision went dark', C('OD', 'fundus')],
  ['C16', 'do you take any blood thinners', C(null, 'history')],
  ['C17', 'see you in a bit', C()],
  ['C18', 'you had a tear in the right eye that we treated', C('OS', 'fundus')],
  ['C19', 'the eye drops might sting a little', C('OD', 'anterior')],
  ['C20', 'can you read the smallest line you can see', C('OD', 'exam')],
  ['C21', 'your retina is still attached which is great news', C('OD', 'fundus')],
  ['C22', 'the injection went well you did great', C('OD', 'fundus')],
  ['C23', 'look down toward your feet for me', C('OS', 'fundus')],
];
chat.forEach(([id, text, ctx]) => {
  test(id + ' conversation: "' + text + '"', () => silent(run(text, ctx)));
});

test('C24 small talk between exam lines does not move the charting eye', () => {
  const st = dictate('left eye', 'does your eye hurt when you look to the right', 'horseshoe tear at 2 oclock');
  const fs = recFindings(st);
  assert.equal(fs.length, 1, showRec(st)); assert.equal(fs[0].eye, 'OS', 'tear belongs to the left eye being examined');
});

test('C25 telling the patient about the other eye does not move the charting eye', () => {
  const st = dictate('left eye', 'your right eye is doing fine too', 'lattice at 6 oclock');
  const fs = recFindings(st);
  assert.equal(fs.length, 1, showRec(st)); assert.equal(fs[0].eye, 'OS');
});

test('C26 a stretch of clinic chatter leaves the record empty', () => {
  const st = dictate(
    'good morning how have you been',
    'any new flashes or floaters',
    'okay look up for me',
    'now look to the right',
    'we lasered that tear last time remember',
    'your pressure is fine today',
    'you can sit back now');
  assert.equal(st.record.findings.length, 0, showRec(st));
  assert.deepEqual(st.record.eyes, { OD: CH.schema.emptyEye(), OS: CH.schema.emptyEye() });
  assert.equal(st.record.assessment + st.record.plan + st.record.followUp, '');
});
