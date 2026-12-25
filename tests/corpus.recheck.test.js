/* Recheck corpus: 40 fresh utterances / short sequences written blind from the catalog
 * and the acceptance examples only (the grammar source was not read). Each test states
 * what a vitreoretinal surgeon would expect to see charted. Do not tune the grammar to it
 * without reviewing the expectation first. */
const test = require('node:test');
const assert = require('node:assert/strict');
require('../js/catalog.js');
require('../js/parser.js');
require('../js/macros.js');
require('../js/summary.js');
require('../js/store.js');
const CH = globalThis.CH;

const C = (eye = null, section = null, capture = null) => ({ eye, section, capture });
const run = (text, ctx) => CH.parser.parse(text, ctx || C());
const kind = (r, k) => r.actions.filter(a => a.kind === k);
const findings = r => kind(r, 'finding').map(a => a.finding);
const fields = r => kind(r, 'field');
const field = (r, path, eye) => fields(r).find(a => a.path === path && (eye === undefined || a.eye === eye));
const val = (r, path, eye) => { const f = field(r, path, eye); return f ? f.value : undefined; };
const centre = f => (f.loc.clock != null ? f.loc.clock
  : (f.loc.clockFrom != null && f.loc.clockTo != null ? CH.geo.mid(f.loc.clockFrom, f.loc.clockTo) : null));

const brief = a => {
  if (a.kind === 'finding') {
    const f = a.finding, l = f.loc || {};
    return { F: f.type, eye: f.eye, clock: l.clock, from: l.clockFrom, to: l.clockTo, full: l.full || undefined, zone: l.zone, q: l.quadrant, ref: l.ref || undefined, size: f.size || undefined, attrs: Object.keys(f.attrs || {}).length ? f.attrs : undefined };
  }
  if (a.kind === 'field') return { field: a.path, eye: a.eye, value: a.value, mode: a.mode };
  const o = Object.assign({}, a); delete o.text; return o;
};
const dump = r => JSON.stringify({ actions: r.actions.map(brief), ctx: r.ctx });
const ok = (cond, what, r) => assert.ok(cond, what + '\n    got: ' + (typeof r === 'string' ? r : dump(r)));
const eq = (got, want, what, r) => assert.deepEqual(got, want, `${what}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}\n    got: ${typeof r === 'string' ? r : dump(r)}`);

/* store sequences */
const S = () => CH.store.state;
const seq = lines => { CH.store.newRecord(new Date()); lines.forEach(t => CH.store.ingest(t)); return S(); };
const rec = () => S().record;
const sdump = () => JSON.stringify({
  findings: rec().findings.map(f => brief({ kind: 'finding', finding: f })),
  ctx: S().ctx,
  assessment: rec().assessment, plan: rec().plan, followUp: rec().followUp,
  OD: { iop: rec().eyes.OD.iop.value, inj: rec().eyes.OD.inj, fundus: rec().eyes.OD.fundus.macula },
  OS: { iop: rec().eyes.OS.iop.value, inj: rec().eyes.OS.inj, fundus: rec().eyes.OS.fundus.macula },
});
CH.store.init();

/* ── Retina call-outs: clock hours, ranges, quadrants per eye, zones ───────── */

test('R01 atrophic hole at one thirty just posterior to the equator, left eye', () => {
  const r = run('left eye atrophic hole at one thirty just posterior to the equator');
  const fs = findings(r);
  eq(fs.length, 1, 'finding count', r);
  eq([fs[0].eye, fs[0].type, fs[0].loc.clock, fs[0].loc.zone], ['OS', 'atrophic_hole', 1.5, 'post_equator'], 'eye/type/clock/zone', r);
});

test('R02 lattice temporally in the right eye sits at 9', () => {
  const r = run('right eye lattice temporally anterior to the equator');
  const [f] = findings(r);
  ok(f, 'a lattice finding', r);
  eq([f.eye, f.type, centre(f), f.loc.quadrant, f.loc.zone], ['OD', 'lattice', 9, 'temporal', 'ant_equator'], 'eye/type/centre/quadrant/zone', r);
});

test('R04 nasal snail track in both eyes mirrors (OD 3, OS 9)', () => {
  const r = run('snail track degeneration nasally in both eyes');
  const fs = findings(r);
  eq(fs.length, 2, 'one finding per eye', r);
  const od = fs.find(f => f.eye === 'OD'), os = fs.find(f => f.eye === 'OS');
  ok(od && os, 'one OD and one OS', r);
  eq([od.type, centre(od), os.type, centre(os)], ['snail_track', 3, 'snail_track', 9], 'type and centre per eye', r);
});

test('R05 retinoschisis from three thirty to five thirty, left eye', () => {
  const r = run('left eye retinoschisis from three thirty to five thirty');
  const [f] = findings(r);
  ok(f, 'a schisis finding', r);
  eq([f.eye, f.type, f.loc.clockFrom, f.loc.clockTo], ['OS', 'retinoschisis', 3.5, 5.5], 'eye/type/from/to', r);
});

test('R07 tear one disc diameter posterior to the ora', () => {
  const r = run("horseshoe tear at 10 o'clock 1 disc diameter posterior to the ora", C('OS', 'fundus'));
  const [f] = findings(r);
  ok(f, 'a tear', r);
  eq([f.type, f.loc.clock], ['horseshoe_tear', 10], 'type/clock', r);
  ok(f.loc.ref, 'a reference to the ora', r);
  eq([f.loc.ref.landmark, f.loc.ref.dist, f.loc.ref.unit, f.loc.ref.dir], ['ora', 1, 'DD', 'posterior'], 'ref', r);
});

test('R08 two horseshoe tears at 1 and 2 o clock (plural)', () => {
  const r = run("two horseshoe tears at 1 and 2 o'clock", C('OD', 'fundus'));
  const fs = findings(r);
  eq(fs.map(f => f.type), ['horseshoe_tear', 'horseshoe_tear'], 'two tears', r);
  eq(fs.map(f => f.loc.clock), [1, 2], 'clocks', r);
});

test('R09 cystic tuft at the vitreous base', () => {
  const r = run("cystic retinal tuft at 8 o'clock at the vitreous base", C('OS', 'fundus'));
  const [f] = findings(r);
  ok(f, 'a tuft', r);
  eq([f.eye, f.type, f.loc.clock, f.loc.zone], ['OS', 'retinal_tuft', 8, 'ora'], 'eye/type/clock/zone', r);
});

test('R10 naevus superotemporal to the disc in the left eye points to 1:30', () => {
  const r = run('choroidal nevus one and a half disc diameters superotemporal to the disc', C('OS', 'fundus'));
  const [f] = findings(r);
  ok(f && f.type === 'nevus', 'a naevus', r);
  eq(f.loc.ref, { landmark: 'disc', dist: 1.5, unit: 'DD', dir: 1.5 }, 'ref from the disc', r);
});

test('R11 flame haemorrhages along the superotemporal arcade, left eye', () => {
  const r = run('flame hemorrhages along the superotemporal arcade', C('OS', 'fundus'));
  const fs = findings(r);
  eq(fs.length, 1, 'finding count', r);
  eq([fs[0].type, centre(fs[0]), fs[0].loc.zone], ['flame', 1.5, 'arcades'], 'type/centre/zone', r);
});

test('R12 eye said after the finding overrides the context eye', () => {
  const r = run("operculated hole at 5 o'clock in the left eye", C('OD', 'fundus'));
  const fs = findings(r);
  eq(fs.length, 1, 'finding count', r);
  eq([fs[0].eye, fs[0].type, fs[0].loc.clock], ['OS', 'operculated_hole', 5], 'eye/type/clock', r);
});

test('R13 "2:00" from the recognizer is a clock hour, not a time', () => {
  const r = run('atrophic hole at 2:00 near the ora', C('OD', 'fundus'));
  const fs = findings(r);
  eq(fs.length, 1, 'finding count', r);
  eq([fs[0].type, fs[0].loc.clock, fs[0].loc.zone], ['atrophic_hole', 2, 'ora'], 'type/clock/zone', r);
  eq(fields(r).length, 0, 'no fields', r);
});

test('R14 "other eye" moves the next finding to the fellow eye', () => {
  seq(["right eye horseshoe tear at 1 o'clock", 'other eye', "atrophic hole at 11 o'clock"]);
  const fs = rec().findings;
  eq(fs.map(f => [f.eye, f.type, f.loc.clock]), [['OD', 'horseshoe_tear', 1], ['OS', 'atrophic_hole', 11]], 'two findings', sdump());
});

/* ── Detachments with macula status ───────────────────────────────────────── */

test('D01 superonasal detachment with the macula on, right eye', () => {
  const r = run('superonasal detachment with the macula on', C('OD', 'fundus'));
  const fs = findings(r);
  eq(fs.length, 1, 'finding count', r);
  eq([fs[0].type, centre(fs[0]), fs[0].loc.quadrant, fs[0].attrs.maculaOn], ['rd', 1.5, 'superonasal', true], 'type/centre/quadrant/macula', r);
});

test('D02 inferotemporal RD macula off in the left eye (4:30), duration ignored', () => {
  const r = run('inferotemporal retinal detachment macula off for about 3 days', C('OS'));
  const fs = findings(r);
  eq(fs.length, 1, 'finding count', r);
  eq([fs[0].eye, fs[0].type, centre(fs[0]), fs[0].attrs.maculaOn], ['OS', 'rd', 4.5, false], 'eye/type/centre/macula', r);
});

test('D03 bullous superior RD 10 to 2 with a tear at 12', () => {
  const r = run("bullous superior retinal detachment from 10 to 2 o'clock with a horseshoe tear at 12", C('OD', 'fundus'));
  const fs = findings(r);
  const rd = fs.find(f => f.type === 'rd'), t = fs.find(f => f.type === 'horseshoe_tear');
  ok(rd && t && fs.length === 2, 'one RD and one tear', r);
  eq([rd.loc.clockFrom, rd.loc.clockTo, rd.attrs.bullous], [10, 2, true], 'RD extent and bullous', r);
  eq(t.loc.clock, 12, 'tear clock', r);
});

test('D04 "macula on" said after a pause amends the detachment', () => {
  seq(['left eye retinal detachment inferiorly', 'macula on']);
  const fs = rec().findings;
  eq(fs.length, 1, 'finding count', sdump());
  eq([fs[0].eye, fs[0].type, fs[0].attrs.maculaOn], ['OS', 'rd', true], 'eye/type/macula', sdump());
  eq(rec().eyes.OS.fundus.macula, '', 'macula field untouched', sdump());
});

test('D05 "mac off" (correction list) on a 9 to 1 detachment', () => {
  seq(['right eye retinal detachment from 9 to 1 mac off']);
  const fs = rec().findings;
  eq(fs.length, 1, 'finding count', sdump());
  eq([fs[0].eye, fs[0].type, fs[0].loc.clockFrom, fs[0].loc.clockTo, fs[0].attrs.maculaOn], ['OD', 'rd', 9, 1, false], 'eye/type/extent/macula', sdump());
});

/* ── Anterior segment sizes ───────────────────────────────────────────────── */

test('A01 inferior ulcer 3 by 2 mm with a 1 mm hypopyon', () => {
  const r = run('corneal ulcer 3 by 2 millimeters inferiorly with a 1 millimeter hypopyon', C('OS', 'anterior'));
  const fs = findings(r);
  const u = fs.find(f => f.type === 'ulcer'), h = fs.find(f => f.type === 'hypopyon');
  ok(u && h && fs.length === 2, 'an ulcer and a hypopyon', r);
  eq(u.size, { w: 3, h: 2, unit: 'mm' }, 'ulcer size', r);
  eq(centre(u), 6, 'ulcer inferior', r);
  eq([h.size && h.size.w, h.size && h.size.unit], [1, 'mm'], 'hypopyon height', r);
});

test('A02 metallic foreign body at 4 o clock paracentral with a rust ring', () => {
  const r = run("metallic foreign body at 4 o'clock paracentral with a rust ring", C('OD', 'anterior'));
  const fs = findings(r);
  const fb = fs.find(f => f.type === 'foreign_body');
  ok(fb, 'a foreign body', r);
  eq([fb.loc.clock, fb.loc.zone], [4, 'paracentral'], 'FB clock/zone', r);
  ok(fs.some(f => f.type === 'rust_ring'), 'a rust ring', r);
});

test('A05 decimal epithelial defect inferior paracentral', () => {
  const r = run('epithelial defect 4.5 by 3.2 millimeters inferior paracentral', C('OD', 'anterior'));
  const fs = findings(r);
  eq(fs.length, 1, 'finding count', r);
  eq(fs[0].size, { w: 4.5, h: 3.2, unit: 'mm' }, 'size', r);
  eq([fs[0].loc.zone, centre(fs[0])], ['paracentral', 6], 'zone/centre', r);
});

/* ── Vision and pressure pairs ────────────────────────────────────────────── */

test('V01 two pressures with the tono pen', () => {
  const r = run('pressures 21 and 9 with the tono pen');
  eq([val(r, 'iop.value', 'OD'), val(r, 'iop.value', 'OS')], ['21', '9'], 'IOP OD/OS', r);
  eq([val(r, 'iop.method', 'OD'), val(r, 'iop.method', 'OS')], ['Tono-Pen', 'Tono-Pen'], 'method', r);
});

test('V02 two bare acuities mean right then left', () => {
  const r = run('vision 20/60 and 20/200');
  eq([val(r, 'va.sc', 'OD'), val(r, 'va.sc', 'OS')], ['20/60', '20/200'], 'VA OD/OS', r);
});

test('V03 eye-first pressures said left before right', () => {
  const r = run('pressure left 32 right 15');
  eq([val(r, 'iop.value', 'OS'), val(r, 'iop.value', 'OD')], ['32', '15'], 'IOP OS/OD', r);
});

test('V04 hand motions and light perception', () => {
  const r = run('vision right hand motions left light perception');
  const od = val(r, 'va.sc', 'OD'), os = val(r, 'va.sc', 'OS');
  ok(/^(HM|hand motions?)$/i.test(od || ''), `OD hand motions, got ${JSON.stringify(od)}`, r);
  ok(/^(LP|light perception)$/i.test(os || ''), `OS light perception, got ${JSON.stringify(os)}`, r);
});

test('V05 pressures in words, eye after value, icare', () => {
  const r = run('iop eighteen right twenty two left icare');
  eq([val(r, 'iop.value', 'OD'), val(r, 'iop.value', 'OS')], ['18', '22'], 'IOP OD/OS', r);
  eq([val(r, 'iop.method', 'OD'), val(r, 'iop.method', 'OS')], ['iCare', 'iCare'], 'method', r);
});

/* ── Injection clinic ─────────────────────────────────────────────────────── */

test('I01 vabysmo left eye, injection number twelve, maintain at eight weeks', () => {
  const r = run('left eye vabysmo injection number twelve maintain at eight weeks');
  eq([val(r, 'inj.drug', 'OS'), val(r, 'inj.number', 'OS'), val(r, 'inj.interval', 'OS')], ['Vabysmo (faricimab)', '12', '8 weeks'], 'drug/number/interval', r);
  eq(fields(r).filter(a => a.eye === 'OD').length, 0, 'nothing on OD', r);
});

test('I02 eylea hd is the 8 mg product, shorten to six weeks', () => {
  const r = run('eylea hd right eye shorten to six weeks');
  eq([val(r, 'inj.drug', 'OD'), val(r, 'inj.interval', 'OD')], ['Eylea HD (aflibercept 8 mg)', '6 weeks'], 'drug/interval', r);
});

test('I03 OCT text then CST in one breath', () => {
  const r = run('oct left eye new intraretinal fluid cst 412');
  const oct = val(r, 'oct.findings', 'OS');
  ok(/new intraretinal fluid/.test(oct || '') && !/412/.test(oct || ''), `OCT text without the number, got ${JSON.stringify(oct)}`, r);
  eq(val(r, 'oct.cst', 'OS'), '412', 'CST', r);
  eq(findings(r).length, 0, 'no drawings', r);
});

test('I04 injection visit dictated across four pauses', () => {
  seq(['right eye avastin', 'injection number 3', 'extend to 6 weeks', 'follow up in 6 weeks for injection']);
  const inj = rec().eyes.OD.inj;
  eq([inj.drug, inj.number, inj.interval], ['Avastin (bevacizumab)', '3', '6 weeks'], 'OD drug/number/interval', sdump());
  ok(/^6 weeks/.test(rec().followUp), `follow-up 6 weeks, got ${JSON.stringify(rec().followUp)}`, sdump());
  eq(rec().eyes.OS.inj.drug, '', 'nothing on OS', sdump());
});

test('I05 "the bismo" (correction) then the standard-injection shorthand', () => {
  seq(['left eye the bismo injection number 4', 'standard injection']);
  const inj = rec().eyes.OS.inj;
  eq([inj.drug, inj.number], ['Vabysmo (faricimab)', '4'], 'OS drug/number', sdump());
  ok(/inferotemporal 3\.5/.test(inj.site), `site from the macro, got ${JSON.stringify(inj.site)}`, sdump());
  ok(/povidone/.test(inj.note), `note from the macro, got ${JSON.stringify(inj.note)}`, sdump());
  eq(rec().findings.length, 0, 'no drawings', sdump());
  eq(rec().eyes.OD.inj.site, '', 'nothing on OD', sdump());
});

/* ── Sticky assessment then a new eye ─────────────────────────────────────── */

test('F01 impression and plan stay verbatim, then a new eye draws', () => {
  seq([
    'impression macula off retinal detachment left eye with inferior horseshoe tear',
    'plan pneumatic retinopexy versus vitrectomy tomorrow',
    "right eye lattice at 6 o'clock",
  ]);
  const fs = rec().findings;
  eq(fs.map(f => [f.eye, f.type, centre(f)]), [['OD', 'lattice', 6]], 'only the lattice is drawn', sdump());
  ok(/macula off retinal detachment left eye with inferior horseshoe tear/.test(rec().assessment), 'assessment verbatim', sdump());
  ok(/pneumatic retinopexy versus vitrectomy tomorrow/.test(rec().plan) && !/lattice/.test(rec().plan), 'plan verbatim and closed', sdump());
  eq(S().ctx.capture, null, 'capture ended', sdump());
});

test('F02 assessment continues over a pause, then a new eye ends it', () => {
  seq(['assessment proliferative diabetic retinopathy right eye', 'with vitreous hemorrhage and traction', 'left eye pressure 19']);
  ok(/proliferative diabetic retinopathy right eye/.test(rec().assessment), 'first part verbatim', sdump());
  ok(/vitreous hemorrhage and traction/.test(rec().assessment), 'second part appended', sdump());
  ok(!/19/.test(rec().assessment), 'pressure not in the assessment', sdump());
  eq(rec().findings.length, 0, 'no drawings', sdump());
  eq([rec().eyes.OS.iop.value, rec().eyes.OD.iop.value], ['19', ''], 'IOP on OS only', sdump());
});

/* ── Negatives ────────────────────────────────────────────────────────────── */

test('N01 no NVD or NVE draws nothing and writes to vessels', () => {
  const r = run('no neovascularization of the disc or elsewhere', C('OS', 'fundus'));
  eq(findings(r).length, 0, 'no drawings', r);
  ok(/no neovascularization/.test(val(r, 'fundus.vessels', 'OS') || ''), 'vessels text', r);
  ok(!field(r, 'fundus.disc'), 'no stray disc field', r);
});

test('N02 negation ends at "but": lattice still drawn', () => {
  const r = run("no holes but there is lattice at 7 o'clock", C('OD', 'fundus'));
  const fs = findings(r);
  eq(fs.map(f => [f.type, centre(f)]), [['lattice', 7]], 'only the lattice', r);
});

test('N03 denies blood thinners', () => {
  const r = run('denies blood thinners');
  eq(r.actions.filter(a => a.kind === 'field' || a.kind === 'finding').length, 0, 'charts nothing now the tick is gone', r);
});

/* ── Small talk ───────────────────────────────────────────────────────────── */

test('S01 "look to your right" during the exam charts nothing and keeps the eye', () => {
  const r = run('now look up and to your right', C('OS', 'fundus'));
  eq([fields(r).length, findings(r).length], [0, 0], 'nothing charted', r);
  eq(r.ctx.eye, 'OS', 'eye unchanged', r);
});

test('S02 injection reassurance charts nothing', () => {
  const r = run('the injection might sting a little bit afterwards', C('OD', 'fundus'));
  eq([fields(r).length, findings(r).length], [0, 0], 'nothing charted', r);
});

test('S03 posturing advice about the bubble charts nothing', () => {
  const r = run('keep your head down for a week until the bubble goes away', C('OD', 'fundus'));
  eq([fields(r).length, findings(r).length], [0, 0], 'nothing charted', r);
});

/* ── Mishearing and undo ──────────────────────────────────────────────────── */

test('M01 "horseshoe tier ... at the aura" (corrections) draws a tear at the ora', () => {
  seq(["right eye horseshoe tier at 11 o'clock at the aura"]);
  const fs = rec().findings;
  eq(fs.map(f => [f.eye, f.type, f.loc.clock, f.loc.zone]), [['OD', 'horseshoe_tear', 11, 'ora']], 'tear at the ora', sdump());
});

test('U01 "scratch that" at the end of an utterance cancels only that utterance', () => {
  seq(['right eye horseshoe tear at 12', "lattice at 2 o'clock scratch that"]);
  const fs = rec().findings;
  eq(fs.map(f => [f.eye, f.type, f.loc.clock]), [['OD', 'horseshoe_tear', 12]], 'tear kept, lattice gone', sdump());
});
