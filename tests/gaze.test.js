/* EyeClock: tests for the eye movements chart (CH.gaze). Run with: node --test tests/gaze.test.js */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../js/gaze.js');
const G = globalThis.CH.gaze;
const d = (t, k) => G.label(G.parse(t).dev[k]);

test('a deviation with no position is primary', () => { assert.equal(d('30 ET', 'primary'), '30 ET'); assert.equal(d('esotropia of 30', 'primary'), '30 ET'); assert.equal(d('thirty prism diopters esotropia', 'primary'), '30 ET'); });
test('each position is read', () => {
  const m = G.parse('Primary 30 ET. Right gaze 25 ET. Left gaze 35 ET. Up gaze 20 ET. Down gaze 40 ET.');
  assert.deepEqual(['primary', 'right', 'left', 'up', 'down'].map(k => G.label(m.dev[k])), ['30 ET', '25 ET', '35 ET', '20 ET', '40 ET']);
  assert.equal(m.missed.length, 0);
});
test('oblique positions beat the plain ones', () => {
  const m = G.parse('up and right 10 XT, down and left 15 XT, up left 12 XT, down right 8 XT');
  assert.equal(G.label(m.dev.upRight), '10 XT'); assert.equal(G.label(m.dev.downLeft), '15 XT'); assert.equal(G.label(m.dev.upLeft), '12 XT'); assert.equal(G.label(m.dev.downRight), '8 XT');
  assert.equal(m.dev.up, undefined); assert.equal(m.dev.right, undefined);
});
test('vertical deviations keep their side', () => {
  assert.equal(d('primary 10 RHT', 'primary'), '10 RHT'); assert.equal(d('left hypertropia of 6', 'primary'), '6 LHT'); assert.equal(d('8 right hypertropia', 'primary'), '8 RHT');
});
test('horizontal and vertical together', () => { assert.equal(d('primary 30 ET and 5 RHT', 'primary'), '30 ET, 5 RHT'); });
test('a named eye is kept for a horizontal deviation', () => { const m = G.parse('primary 25 right esotropia'); assert.equal(m.dev.primary.hside, 'OD'); assert.equal(G.label(m.dev.primary), '25 RET'); });
test('head tilts and near', () => {
  const m = G.parse('right head tilt 15 RHT. left tilt 2 RHT. near 35 ET');
  assert.equal(G.label(m.dev.tiltRight), '15 RHT'); assert.equal(G.label(m.dev.tiltLeft), '2 RHT'); assert.equal(G.label(m.dev.near), '35 ET');
});
test('ortho', () => { assert.equal(d('primary ortho', 'primary'), 'Ortho'); assert.equal(d('up gaze orthophoric', 'up'), 'Ortho'); });
test('intermittent and phorias', () => { assert.equal(d('primary 20 X(T)', 'primary'), '20 X(T)'); assert.equal(d('intermittent exotropia of 25', 'primary'), '25 X(T)'); assert.equal(d('near 6 exophoria', 'near'), '6 X'); });
test('versions', () => {
  const m = G.parse('right inferior oblique overaction plus 2, left superior oblique minus 1, RIO +3, LLR -2, right lateral rectus limitation 3');
  assert.equal(m.vers.OD.IO, 3); assert.equal(m.vers.OS.SO, -1); assert.equal(m.vers.OS.LR, -2); assert.equal(m.vers.OD.LR, -3);
});
test('a version with no eye is not guessed', () => { const m = G.parse('inferior oblique overaction plus 2'); assert.equal(Object.keys(m.vers.OD).length + Object.keys(m.vers.OS).length, 0); assert.equal(m.missed.length, 1); });
test('full versions', () => { const m = G.parse('full versions'); assert.equal(m.full, true); assert.deepEqual(G.describe(m), ['Versions: full']); });
test('words that are not understood are reported, not dropped', () => { const m = G.parse('primary 30 ET. patient was cooperative'); assert.equal(m.missed.length, 1); assert.match(m.missed[0], /cooperative/); });
test('describe lists what was read', () => { assert.deepEqual(G.describe(G.parse('primary 30 ET, right gaze 25 ET, RIO +2')), ['Right gaze: 25 ET', 'Primary: 30 ET', 'Versions: RIO +2']); });
test('the chart draws cleanly, empty and full', () => {
  for (const t of ['', 'primary 30 ET', 'Primary 30 ET and 5 RHT. Right gaze 25 ET. Left gaze 35 ET. Up 20 ET. Down 40 ET. up and right 22 ET. right tilt 15 RHT. near 40 ET. RIO +2. LSO -1. full versions']) {
    const s = G.svg(G.parse(t)); assert.ok(!/NaN|undefined|null|Infinity/.test(s), t); assert.ok(s.length > 2000);
  }
});
test('laterality: the patient\'s right is on the page left', () => {
  const s = G.svg(G.parse('right gaze 25 ET'));
  const cells = [...s.matchAll(/<rect x="([\d.]+)" y="([\d.]+)"[^>]*stroke="#465272"/g)].map(x => +x[1]);
  assert.equal(cells.length, 1); assert.ok(cells[0] < 100, 'right gaze cell is in the left column');
  assert.ok(s.indexOf('Patient\u2019s right') < s.indexOf('Patient\u2019s left'));
});
test('the same words always give the same chart', () => { const t = 'primary 30 ET, RIO +2'; assert.equal(G.svg(G.parse(t)), G.svg(G.parse(t))); });
test('versions said the other way round', () => {
  for (const [t, eye, mu, n] of [['-2 abduction deficit OS', 'OS', 'LR', -2], ['OD adduction -1', 'OD', 'MR', -1], ['OS LR -2', 'OS', 'LR', -2], ['overaction of the IO 2+ OD', 'OD', 'IO', 2], ['IO overaction 2+ right eye', 'OD', 'IO', 2], ['limitation of abduction 3 in the left eye'.replace(' 3', ' -3'), 'OS', 'LR', -3]]) {
    const m = G.parse(t); assert.equal(m.vers[eye][mu], n, t); assert.deepEqual(m.missed, [], t); assert.equal(Object.keys(m.vers[eye === 'OD' ? 'OS' : 'OD']).length, 0, t);
  }
  const e = G.parse('-2 elevation in adduction left eye'); assert.equal(Object.keys(e.vers.OS).length, 0); assert.equal(e.missed.length, 1);
  assert.equal(G.parse('right LR palsy').missed.length, 1);   // no amount given: said back, not guessed
});
test('how much, after the muscle, and the same deviation in another gaze', () => {
  let m = G.parse('left 6th nerve palsy, minus 3'); assert.equal(m.vers.OS.LR, -3); assert.deepEqual(m.missed, []);
  m = G.parse('overaction of the left inferior oblique +2'); assert.equal(m.vers.OS.IO, 2); assert.deepEqual(m.missed, []);
  m = G.parse('35 ET in primary, 40 on left gaze'); assert.deepEqual(G.describe(m), ['Primary: 35 ET', 'Left gaze: 40 ET']); assert.deepEqual(m.missed, []);
  assert.equal(G.parse('40 on left gaze').missed.length, 1);   // forty of what was never said
});
