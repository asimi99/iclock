/* EyeClock: the check after cataract surgery. Reads what was said and what was drawn and lists six things:
   implant, retained fragment, wound, cornea, chamber, capsule. A line is only marked normal when the words say so.
   Nothing is inferred and nothing is recommended. */
(function (root) {
  'use strict';
  var CH = (root.CH = root.CH || {});
  var ITEMS = [
    { key: 'implant', label: 'Lens implant', bad: { iol_decentered: 'Decentred' }, good: { iol: 'In place' },
      ok: /\biol (?:is )?(?:well )?(?:centred|centered|in (?:the )?bag|in good position|well positioned|stable|in place)|\b(?:implant|lens) (?:is )?(?:well )?(?:centred|centered|in good position|in place)|\bwell[- ]cent(?:red|ered) iol/, say: 'Centred' },
    { key: 'fragment', label: 'Retained fragment', bad: { lens_fragment: 'Present' },
      ok: /\bno (?:retained )?(?:lens |nuclear |cortical )?(?:fragments?|material|cortex)\b/, say: 'None' },
    { key: 'wound', label: 'Wound', bad: { wound_leak: 'Leaking' },
      ok: /\bwounds? (?:is |are )?(?:well )?(?:sealed|secure|intact|closed)|\bseidel negative|\bnegative seidel|\bno (?:wound )?leak/, say: 'Sealed' },
    { key: 'cornea', label: 'Cornea', bad: { corneal_edema: 'Edema', folds: 'Descemet folds' },
      ok: /\bcornea (?:is )?clear|\bclear cornea|\bno (?:corneal )?(?:edema|oedema)/, say: 'Clear' },
    { key: 'chamber', label: 'Anterior chamber', bad: { hyphema: 'Hyphema', hypopyon: 'Hypopyon' },
      ok: /\bdeep and quiet|\b(?:ac|anterior chamber) (?:is )?(?:deep|quiet|formed|clear)|\bno cells?\b/, say: 'Quiet' },
    { key: 'capsule', label: 'Capsule', bad: { pco: 'Opacified' }, good: { yag: 'Open after laser' },
      ok: /\bno pco\b|\bno posterior capsul\w+ opacif\w+|\b(?:posterior )?capsule (?:is )?(?:clear|intact)|\bclear (?:posterior )?capsule/, say: 'Clear' },
  ];
  var TRIGGER = /\bpost[- ]?op|\bpostoperative|\bpost operative|\bpod ?\d|\bday (?:one|1)\b|\bweek (?:one|1)\b|\bafter cataract|\bpseudophak|\bphaco\b/;
  var TYPES = { iol: 1, iol_decentered: 1, yag: 1, lens_fragment: 1, wound_leak: 1 };
  var NOLASER = /\bno(?:thing)? (?:requiring|needing|that needs|needs) (?:a |any )?(?:yag|laser)|\bno (?:yag|laser) (?:is )?(?:needed|required|indicated)/;

  function check(text, findings) {
    var t = String(text || '').toLowerCase(), types = {};
    (findings || []).forEach(function (f) { if (f && f.type) types[f.type] = true; });
    var relevant = TRIGGER.test(t) || Object.keys(types).some(function (k) { return TYPES[k]; });
    var rows = ITEMS.map(function (it) {
      var bad = Object.keys(it.bad || {}).filter(function (k) { return types[k]; }).map(function (k) { return it.bad[k]; });
      var good = Object.keys(it.good || {}).filter(function (k) { return types[k]; }).map(function (k) { return it.good[k]; });
      if (bad.length) return { key: it.key, label: it.label, state: 'found', text: bad.join(', ') };
      if (it.ok.test(t)) return { key: it.key, label: it.label, state: 'ok', text: it.say };
      if (good.length) return { key: it.key, label: it.label, state: 'ok', text: good.join(', ') };
      return { key: it.key, label: it.label, state: 'unsaid', text: 'Not mentioned' };
    });
    var cells = t.match(/\b(trace|rare|occasional|[1-4] ?\+|[1-4] plus) (?:ac )?cells?\b/);
    if (cells) { var r = rows[4]; if (r.state !== 'found') { r.state = 'found'; r.text = cells[1].replace(' plus', '+').replace(' ', '') + ' cells'; } }
    return { relevant: relevant, rows: rows, noLaser: NOLASER.test(t) };
  }
  function lines(res) {
    var out = res.rows.filter(function (r) { return r.state !== 'unsaid'; }).map(function (r) { return r.label + ': ' + r.text.charAt(0).toLowerCase() + r.text.slice(1); });
    if (res.noLaser) out.push('No laser needed, as stated');
    return out;
  }
  function understands(p) { p = String(p || '').toLowerCase(); return NOLASER.test(p) || TRIGGER.test(p) || ITEMS.some(function (i) { return i.ok.test(p); }); }
  CH.postop = { check: check, lines: lines, understands: understands, noLaser: function (p) { return NOLASER.test(String(p || '').toLowerCase()); }, ITEMS: ITEMS.map(function (i) { return i.key; }) };
})(typeof globalThis !== 'undefined' ? globalThis : this);
