/* EyeClock: tests for the check after cataract surgery (CH.postop). Run with: node --test tests/postop.test.js */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../js/postop.js');
const P = globalThis.CH.postop;
const st = (t, f) => Object.fromEntries(P.check(t, f || []).rows.map(r => [r.key, r.state]));

test('nothing is marked normal unless it was said', () => { assert.deepEqual(Object.values(st('post-op day 1')), Array(6).fill('unsaid')); });
test('a routine check', () => {
  const r = P.check('Post-op day one. IOL centred in the bag, no retained fragments, wound sealed, cornea clear, AC deep and quiet, capsule clear. Nothing requiring laser.');
  assert.deepEqual(r.rows.map(x => x.state), Array(6).fill('ok')); assert.equal(r.noLaser, true); assert.equal(r.relevant, true);
  assert.equal(P.lines(r).length, 7);
});
test('a drawn finding beats the words', () => {
  const s = st('wound sealed, no pco', [{ type: 'wound_leak' }, { type: 'pco' }, { type: 'lens_fragment' }, { type: 'iol_decentered' }]);
  assert.equal(s.wound, 'found'); assert.equal(s.capsule, 'found'); assert.equal(s.fragment, 'found'); assert.equal(s.implant, 'found');
});
test('an implant that was drawn counts as in place', () => { assert.equal(st('', [{ type: 'iol' }]).implant, 'ok'); });
test('cells are reported', () => { const r = P.check('post op week 1, 2+ cells'); assert.equal(r.rows[4].state, 'found'); assert.equal(r.rows[4].text, '2+ cells'); });
test('no laser is only recorded when stated', () => { assert.equal(P.check('post-op, capsule clear').noLaser, false); assert.equal(P.check('no yag needed').noLaser, true); });
test('only shown for a post-op visit', () => { assert.equal(P.check('epithelial defect at 3').relevant, false); assert.equal(P.check('', [{ type: 'iol' }]).relevant, true); });
