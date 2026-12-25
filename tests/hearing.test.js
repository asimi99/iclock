/* Choosing between hearings, and what is left off the drawing on purpose. */
const test = require('node:test');
const assert = require('node:assert/strict');
['catalog', 'parser', 'heard', 'fundus', 'anterior', 'summary', 'macros', 'store', 'hear'].forEach(f => require('../js/' + f + '.js'));
const CH = globalThis.CH, H = CH.hearing;
const none = { eye: null, section: null, capture: null }, od = { eye: 'OD', section: 'fundus', capture: null };
const pick = (alts, ctx) => H.pick(alts, { ctx: ctx || none });
const voice = (t, ctx) => H.parts(t, { voice: true, ctx: ctx || none });

test('H1 an unreadable first hearing gives way to one that reads', () => {
  assert.equal(pick(['write I has a whole at 5', 'right eye has a hole at 5']), 'right eye has a hole at 5');
});
test('H2 the first hearing stays when both read', () => {
  assert.equal(pick(["right eye lattice from 1 to 3 o'clock", "right eye lattice from 1 to 4 o'clock"]), "right eye lattice from 1 to 3 o'clock");
});
test('H3 a hearing that loses a negative is never used', () => {
  assert.equal(pick(['right eye tier at 11 with no fluid blurb', 'right eye tear at 11 with fluid']), 'right eye tier at 11 with no fluid blurb');
});
test('H4 a hearing in the other eye, or with another number, is never used', () => {
  assert.equal(pick(['right eye bear at 11', 'left eye tear at 11']), 'right eye bear at 11');
  assert.equal(pick(['right eye bear at 11', 'right eye tear at 7']), 'right eye bear at 11');
});
test('H5 talk to the patient is not turned into a finding', () => {
  assert.equal(pick(['okay look up for me', 'okay lattice for me'], od), 'okay look up for me');
  assert.equal(pick(['those drops might tear you up', 'those drops might tear at 2'], od), 'those drops might tear you up');
});
test('H6 dictated text keeps the first hearing', () => {
  assert.equal(pick(['blurb', 'right eye tear at 5'], { eye: null, section: null, capture: 'plan' }), 'blurb');
});
test('H7 a suspected finding is held back and reported', () => {
  const r = voice("left eye possible tear at 5 o'clock");
  assert.deepEqual(r.parts, ['left eye']);
  assert.equal(r.held.length, 1);
});
test('H7b a hearing that loses the "possible" is never used', () => {
  assert.equal(pick(['right eye possible bear at 11', 'right eye tear at 11']), 'right eye possible bear at 11');
});
test('H7c a suspected finding goes in the note as text, and undo takes it off', () => {
  const s = CH.store; s.init(); s.newRecord();
  s.leaveOut("left eye possible tear at 5 o'clock", ["possible tear at 5 o'clock"], 'voice');
  assert.equal(s.state.record.findings.length, 0);
  assert.match(CH.summary.note(s.state.record), /Possible tear at 5 o'clock \(not drawn\)/);
  s.undo();
  assert.doesNotMatch(CH.summary.note(s.state.record), /ossible tear/);
});
test('H8 last year\'s repaired tear is not drawn today, and is reported', () => {
  const r = voice('she had a tear repaired last year', od);
  assert.deepEqual(r.parts, []);
  assert.equal(r.held.length, 1);
});
test('H9 measurements and the front of the eye are read as said', () => {
  ['visual acuity right eye twenty forty left eye twenty twenty five', 'left eye two millimeter hyphema', 'right eye subconjunctival hemorrhage temporally'].forEach(t => assert.deepEqual(voice(t).parts, [t]));
});
test('H10 names on screen use Canadian spelling', () => {
  Object.keys(CH.lesions).forEach(k => assert.doesNotMatch(CH.lesions[k].label, /haem|oedema|naev|aemia|isation|hyphaema/i, k));
});
test('H11 the older spellings are still understood', () => {
  [['vitreous haemorrhage', 'vitreous_heme'], ['choroidal naevus at 5', 'nevus'], ['macular oedema', 'macular_edema'], ['hyphaema', 'hyphema']].forEach(([t, type]) => {
    const f = CH.parser.parse('right eye ' + t, none).actions.filter(a => a.kind === 'finding').map(a => a.finding.type);
    assert.deepEqual(f, [type]);
  });
});
test('H12 what was left out is in the log', () => {
  CH.store.init(); const n = CH.store.state.log.length;
  CH.store.leaveOut('possible tear', ['possible tear'], 'voice');
  assert.equal(CH.store.state.log.length, n + 1);
  assert.equal(CH.store.state.record.findings.length, 0);
});
test('H13 the letter reads naturally with the Canadian names', () => {
  const s = CH.store; s.init(); s.newRecord(new Date(2026, 9, 5));
  ['right eye macular edema', 'right eye vitreous hemorrhage'].forEach(t => s.ingest(t, { source: 'typed' }));
  const letter = CH.summary.letter(s.state.record);
  assert.match(letter, /macular edema/i);
  assert.doesNotMatch(letter, /\ba (?:macular edema|vitreous hemorrhage)/i);
});
test('H14 a disc hemorrhage is drawn beside the disc, on the clock hour said', () => {
  ['OD', 'OS'].forEach(eye => {
    const f = CH.parser.parse((eye === 'OD' ? 'right' : 'left') + " eye disc hemorrhage at 5 o'clock", none).actions.find(a => a.kind === 'finding').finding;
    const p = CH.geo.resolve(f), d = CH.geo.discCenter(eye);
    // the anchor is the disc itself; the drawing puts the streak on its margin at the hour said
    assert.ok(Math.hypot(p.x - d.x, p.y - d.y) < 0.01, eye);
    assert.equal(f.loc.clock, 5);
    assert.notEqual(CH.fundus.svg({ eye, findings: [Object.assign({ id: 'a' }, f)], labels: {} }), CH.fundus.svg({ eye, findings: [Object.assign({ id: 'a' }, f, { loc: Object.assign({}, f.loc, { clock: 11 }) })], labels: {} }));
  });
});
test('H15 anterior synechiae are never drawn as posterior', () => {
  ['peripheral anterior synechiae', 'anterior synechiae at 6', 'PAS from 4 to 6'].forEach(t => {
    const a = CH.parser.parse('right eye ' + t, none).actions;
    assert.ok(!a.some(x => x.kind === 'finding'), t); assert.ok(a.some(x => x.kind === 'unparsed'), t);
  });
  assert.equal(CH.parser.parse('right eye posterior synechiae at 5', none).actions.find(x => x.kind === 'finding').finding.type, 'synechiae');
});
test('H16 a finding with no mark is in the note and the letter, survives undo and follow-up', () => {
  const s = CH.store; s.init(); s.newRecord(new Date(2026, 9, 5)); s.state.ctx = Object.assign({}, none);
  s.ingest("left eye neurosensory detachment inferiorly", { source: 'typed' });
  assert.match(CH.summary.note(s.state.record), /Neurosensory detachment inferiorly? ?\(not drawn\)|Neurosensory detachment inferior/);
  assert.match(CH.summary.letter(s.state.record), /Also noted in the left eye: neurosensory detachment/);
  assert.equal(s.state.record.findings.length, 0);
  s.startFollowUp(new Date(2026, 10, 5)); assert.equal(s.state.record.undrawn.length, 1);
  s.newRecord(new Date(2026, 9, 5)); s.ingest('left eye neurosensory detachment', { source: 'typed' }); s.undo();
  assert.equal(s.state.record.undrawn.length, 0);
});
test('H17 a denied or mis-heard one is not written', () => {
  ['right eye no evidence of a neurosensory detachment', 'right eye without a neurosensory detachment', 'right eye blurb at 5'].forEach(t => assert.equal(CH.summary.undrawn([], t, 'OD').length, 0, t));
});

/* The drawing tool: charting words change nothing, and "remove the lattice" takes it off. */
test('H20 as a drawing tool, history and plan are not kept', () => {
  const s = CH.store; s.init(); s.newRecord(new Date(2026, 9, 5)); s.drawOnly = true;
  try {
    ['chief complaint flashes', 'no diabetes', 'vision 20/40 right'].forEach(t => s.ingest(t, { source: 'typed' }));
    s.ingest('right eye tear at 11, cup to disc 0.6', { source: 'typed' });
    s.ingest('assessment retinal detachment left eye', { source: 'typed' }); s.ingest('plan laser at 5', { source: 'typed' });
    const r = s.state.record;
    assert.equal(r.history.cc + r.history.systemic.dm + r.eyes.OD.va.sc + r.assessment + r.plan, '');
    assert.equal(r.findings.length, 1); assert.equal(r.eyes.OD.fundus.cdr, '0.6');
    assert.equal(s.draws('plan laser today'), false); assert.equal(s.draws('left eye lattice at 4'), true);
    s.clearDrawing(); assert.equal(s.state.record.findings.length, 0); s.undo(); assert.equal(s.state.record.findings.length, 1);
  } finally { s.drawOnly = false; }
});
test('H21 "remove the lattice" takes off the newest one in that eye', () => {
  const s = CH.store; s.newRecord(new Date(2026, 9, 5));
  s.ingest('both eyes lattice at 4', { source: 'typed' }); s.ingest('right eye tear at 11', { source: 'typed' }); s.ingest('remove the lattice', { source: 'typed' });
  assert.deepEqual(s.state.record.findings.map(f => f.eye + f.type), ['OSlattice', 'ODhorseshoe_tear']);
  s.undo(); assert.equal(s.state.record.findings.length, 3);
});
