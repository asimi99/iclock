/* End to end: the demo scripts run through corrections, shorthand, grammar
 * and the record store exactly as they do in the browser. */
const test = require('node:test');
const assert = require('node:assert/strict');

require('../js/catalog.js');
require('../js/parser.js');
require('../js/fundus.js');
require('../js/anterior.js');
require('../js/summary.js');
require('../js/macros.js');
require('../js/store.js');
require('../js/demo.js');
const CH = globalThis.CH;
const store = CH.store;
const today = new Date(2026, 9, 5);

function fresh() { store.init(); store.newRecord(today); }
function findings(eye, chart) { return store.state.record.findings.filter(f => f.eye === eye && (!chart || f.chart === chart)); }
function field(eye, path) { return CH.schema.get(eye ? store.state.record.eyes[eye] : store.state.record, path); }

test('demo: flashes and floaters charts the tear, lattice and detachment in the right eye only', () => {
  fresh();
  CH.demo.load('tear', 'instant', today);
  const r = store.state.record;
  assert.equal(r.history.systemic.dm, 'no');
  assert.equal(r.history.systemic.htn, 'no');
  assert.match(r.history.cc, /flashes and floaters/);
  assert.match(r.visit.dilation, /tropicamide/);
  const od = findings('OD', 'fundus').map(f => f.type);
  assert.ok(od.includes('horseshoe_tear'), 'horseshoe tear drawn OD: ' + od.join(','));
  assert.ok(od.includes('lattice'), 'lattice drawn OD');
  assert.ok(od.includes('rd'), 'detachment drawn OD');
  assert.ok(od.includes('pvd'), 'PVD recorded OD');
  const tear = findings('OD', 'fundus').find(f => f.type === 'horseshoe_tear');
  assert.equal(tear.loc.clock, 11);
  assert.equal(tear.loc.zone, 'ant_equator');
  assert.equal(tear.size.w, 0.5);
  assert.equal(tear.attrs.srf, true);
  const rd = findings('OD', 'fundus').find(f => f.type === 'rd');
  assert.equal(rd.loc.clockFrom, 10);
  assert.equal(rd.loc.clockTo, 12);
  assert.equal(rd.attrs.maculaOn, true);
  assert.equal(findings('OS').length, 0, 'nothing drawn in the left eye');
  assert.equal(field('OD', 'sle.ns'), '1+');
  assert.equal(field('OD', 'fundus.cdr'), '0.3');
  assert.equal(field('OS', 'fundus.cdr'), '0.3');
  assert.match(field('OS', 'fundus.periphery'), /no holes or tears/);
  assert.match(field('OS', 'fundus.disc'), /pink/);
  assert.match(r.assessment, /horseshoe tear/);
  assert.match(r.plan, /laser retinopexy/);
  assert.equal(r.followUp, '1 week');
  assert.equal(CH.summary.booking, undefined, 'the front desk booking request is gone');
  assert.match(CH.summary.note(r, today), /FOLLOW-UP: 1 week$/m, 'note gives the follow-up with no booking week');
  assert.ok(CH.fundus.svg({ eye: 'OD', findings: r.findings, exam: r.eyes.OD }).includes('data-type="horseshoe_tear"'));
});

test('demo: one week after laser carries the drawing forward and updates its status', () => {
  fresh();
  CH.demo.load('postlaser', 'instant', today);
  const st = store.state;
  assert.ok(st.previous && st.previous.record.findings.length >= 3, 'previous visit kept');
  const tear = findings('OD', 'fundus').find(f => f.type === 'horseshoe_tear');
  assert.ok(tear, 'tear carried forward');
  assert.equal(tear.attrs.status, 'sealed');
  const rd = findings('OD', 'fundus').find(f => f.type === 'rd');
  assert.equal(rd.attrs.status, 'resolved');
  assert.ok(findings('OD', 'fundus').some(f => f.type === 'laser_scars'), 'laser scars drawn');
  assert.equal(st.record.followUp, '6 weeks');
});

test('demo: injection visit records drug, number, interval, OCT and follow-up', () => {
  fresh();
  CH.demo.load('injection', 'instant', today);
  const r = store.state.record;
  assert.equal(r.eyes.OD.inj.drug, 'Eylea (aflibercept 2 mg)');
  assert.equal(r.eyes.OD.inj.number, '8');
  assert.equal(r.eyes.OD.inj.interval, '8 weeks');
  assert.match(r.eyes.OD.inj.site, /inferotemporal/);
  assert.match(r.eyes.OD.inj.note, /povidone/);
  assert.match(r.eyes.OD.oct.findings, /subretinal fluid/);
  assert.equal(r.eyes.OS.oct.findings, 'dry');
  assert.equal(r.eyes.OD.oct.cst, '310');
  assert.equal(r.eyes.OS.oct.cst, '268');
  assert.ok(findings('OD', 'fundus').some(f => f.type === 'cnv'), 'CNV drawn at the fovea');
  assert.ok(findings('OS', 'fundus').some(f => f.type === 'drusen'), 'drusen drawn OS');
  assert.equal(r.followUp, '8 weeks');
  assert.equal(store.state.injHistory.length, 7);
  assert.match(CH.summary.note(r, today), /FOLLOW-UP: 8 weeks$/m);
});

test('scratch that undoes the last charted utterance', () => {
  fresh();
  store.ingest('right eye', { source: 'typed' });
  store.ingest("horseshoe tear at 2 o'clock", { source: 'typed' });
  assert.equal(findings('OD').length, 1);
  store.ingest('scratch that', { source: 'typed' });
  assert.equal(findings('OD').length, 0);
});

test('ordinary conversation charts nothing', () => {
  fresh();
  ['how are the kids', 'look up and to the right for me', 'your pressure is a bit high today', 'we will see how it goes'].forEach(t => store.ingest(t, { source: 'voice' }));
  assert.equal(store.state.record.findings.length, 0);
  assert.equal(store.state.stats.items, 0);
});

test('a modifier said after a pause lands on the last finding', () => {
  fresh();
  store.ingest('left eye operculated hole', { source: 'typed' });
  store.ingest("at 5 o'clock near the ora", { source: 'typed' });
  const f = findings('OS')[0];
  assert.equal(f.loc.clock, 5);
  assert.equal(f.loc.zone, 'ora');
});

test('both eyes are mirrored and the written note reads correctly', () => {
  fresh();
  store.ingest('both eyes lattice inferotemporally', { source: 'typed' });
  const od = findings('OD')[0], os = findings('OS')[0];
  assert.equal(od.loc.clock, 7.5);
  assert.equal(os.loc.clock, 4.5);
  const note = CH.summary.note(store.state.record, { today });
  assert.match(note, /OD:\n   1\. Lattice degeneration inferotemporal/);
});

test('a status update touches only lesions of the same kind ("the detachment" is not the PVD)', () => {
  fresh();
  ['right eye', 'posterior vitreous detachment', "retinal detachment from 10 to 12 o'clock", 'the detachment has resolved'].forEach(t => store.ingest(t, { source: 'typed' }));
  assert.equal(findings('OD').find(f => f.type === 'rd').attrs.status, 'resolved');
  assert.equal(findings('OD').find(f => f.type === 'pvd').attrs.status, undefined);
});
