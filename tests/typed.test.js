/* The typing box: text is tidied and cut into call-outs before the grammar reads it. */
const test = require('node:test');
const assert = require('node:assert/strict');
require('../js/catalog.js');
require('../js/parser.js');
require('../js/heard.js');
const CH = globalThis.CH;

// run typed text the way the page does: each call-out in turn, carrying the eye forward
function chart(text) {
  let ctx = { eye: null, section: null, capture: null }; const out = [];
  CH.typed(text).forEach(p => { const r = CH.parser.parse(p, ctx); ctx = r.ctx || ctx; r.actions.filter(a => a.kind === 'finding').forEach(a => out.push(a.finding.eye + ':' + a.finding.type + (a.finding.loc.clock != null ? '@' + a.finding.loc.clock : a.finding.loc.clockFrom != null ? '@' + a.finding.loc.clockFrom + '-' + a.finding.loc.clockTo : ''))); });
  return out;
}

test('T1 a plain call-out goes through unchanged', () => {
  assert.deepEqual(CH.typed("right eye horseshoe tear at 2 o'clock"), ["right eye horseshoe tear at 2 o'clock"]);
});
test('T2 two eyes typed in one go chart in both', () => {
  assert.deepEqual(chart("OD horseshoe tear at 11 o'clock with SRF. OS lattice from 4 to 6 o'clock."), ['OD:horseshoe_tear@11', 'OS:lattice@4-6']);
});
test('T3 typing slips and missing spaces are read', () => {
  assert.deepEqual(chart('horshoe tea 6 oclcok OS'), ['OS:horseshoe_tear@6']);
  assert.deepEqual(chart('horshoe tear 6oclockOS'), ['OS:horseshoe_tear@6']);
});
test('T4 clinic shorthand is read', () => {
  assert.deepEqual(chart('OD: PVD, HST 11:00. OS: lattice 4-6'), ['OD:pvd', 'OD:horseshoe_tear@11', 'OS:lattice@4-6']);
});
test('T5 a finding with no eye still says the eye is missing', () => {
  const r = CH.parser.parse(CH.typed("horseshoe tear at 2 o'clock")[0], { eye: null, section: null, capture: null });
  assert.ok(r.actions.some(a => a.kind === 'unparsed' && a.why === 'eye'));
});
test('T6 negatives are not charted', () => {
  assert.deepEqual(chart('OD PVD, no tears or breaks 360'), ['OD:pvd']);
});
