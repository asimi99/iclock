/* EyeClock — words out.
 * Turns the structured record back into language: one-line finding
 * descriptions, the spoken read-back, the note that is pasted into the
 * chart, and the letter to the referring doctor. */
(function (root) {
  'use strict';
  const CH = (root.CH = root.CH || {});
  const geo = CH.geo;
  const S = (CH.summary = {});

  S.eyeName = eye => (eye === 'OD' ? 'right eye' : eye === 'OS' ? 'left eye' : 'both eyes');
  const cap = s => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
  const num = n => String(Math.round(n * 100) / 100);

  function unitLabel(u) { return u === 'DD' ? 'DD' : u === 'ch' ? 'clock hours' : 'mm'; }

  S.sizeText = function (f) {
    const z = f.size;
    if (!z || z.w == null) return '';
    const def = CH.lesions[f.type] || {};
    if (def.geom === 'level') return num(z.w) + ' mm';
    if (z.microns && z.microns === Math.round(z.w * 1000)) return num(z.microns) + ' microns';
    if (z.h != null && z.h !== z.w) return num(z.w) + ' × ' + num(z.h) + ' ' + unitLabel(z.unit);
    if (z.unit === 'ch') return num(z.w) + (z.w === 1 ? ' clock hour' : ' clock hours');
    return num(z.w) + ' ' + unitLabel(z.unit);
  };

  S.locText = function (f) {
    const loc = f.loc || {};
    const parts = [];
    if (loc.full) parts.push('360°');
    else if (loc.clockFrom != null && loc.clockTo != null) parts.push('from ' + geo.fmtClock(loc.clockFrom) + ' to ' + geo.fmtClock(loc.clockTo));
    // the quadrant and an hour: the hour is the more exact of the two
    else if (loc.quadrant && loc.clock != null && Math.abs(loc.clock - geo.quadrantClock(f.eye, loc.quadrant)) > 0.01) parts.push(loc.quadrant + ' at ' + geo.fmtClock(loc.clock));
    else if (loc.quadrant) parts.push(loc.quadrant);
    else if (loc.clock != null) parts.push('at ' + geo.fmtClock(loc.clock));

    const ref = loc.ref;
    if (ref && ref.landmark) {
      const d = ref.dist != null && !ref.assumed ? num(ref.dist) + ' ' + unitLabel(ref.unit) + ' ' : '';
      if (ref.landmark === 'limbus') parts.push(d + (ref.dir === 'outside' || ref.dir === 'posterior' ? 'posterior to the limbus' : 'from the limbus'));
      else if (ref.landmark === 'ora' || ref.landmark === 'equator') parts.push(d + (ref.dir === 'anterior' ? 'anterior' : 'posterior') + ' to the ' + ref.landmark);
      else {
        const dir = typeof ref.dir === 'number' ? geo.clockQuadrant(f.eye, ref.dir) + ' to' : 'from';
        parts.push(d + dir + ' the ' + ref.landmark);
        if (loc.quadrant && typeof ref.dir === 'number') parts.shift();
      }
    } else if (loc.zone && CH.zones[f.chart] && CH.zones[f.chart][loc.zone]) {
      parts.push(CH.zones[f.chart][loc.zone].label);
    } else if (typeof loc.r === 'number') {
      const z = geo.nearestZone(f.chart, loc.r);
      if (z) parts.push(CH.zones[f.chart][z].label);
    } else if (loc.at) parts.push('at the ' + loc.at);
    return parts.join(', ');
  };

  /** More said about a finding already charted. Words kept as said add up, and a later "lasered" replaces "not lasered". */
  S.addAttrs = function (into, from) {
    if (!from) return into;
    const undone = x => /^(?:not|no longer)\b.*\b(?:lasered|treated|sealed|closed|healed|repaired)\b/.test(x);
    let says = (into.says || []).slice();
    if (from.status) says = says.filter(x => !undone(x));
    else if ((from.says || []).some(undone)) delete into.status;
    (from.says || []).forEach(x => { if (says.indexOf(x) < 0) says.push(x); });
    Object.assign(into, from);
    if (says.length) into.says = says; else delete into.says;
    return into;
  };

  S.attrText = function (f) {
    const a = f.attrs || {};
    const out = [];
    if (a.maculaOn === true) out.push('macula on');
    if (a.maculaOn === false) out.push('macula off');
    if (a.grade) out.push(a.grade);
    if (a.severity) out.push(a.severity);
    if (a.count && a.count !== 'single') out.push(String(a.count));
    if (a.percent != null) out.push(num(a.percent) + '%');
    if (a.depth) out.push(a.depth);
    if (a.bullous) out.push('bullous');
    if (a.shallow) out.push('shallow');
    if (a.elevated) out.push('elevated');
    if (a.flat) out.push('flat');
    if (a.pigmented) out.push('pigmented');
    if (a.age) out.push(a.age);
    if (a.chronic) out.push('chronic');
    if (a.srf) out.push('with subretinal fluid');
    if (a.traction) out.push('with traction');
    if (a.says) a.says.forEach(x => out.push(x));
    return out.join(', ');
  };

  /** The finding's name in words: the one that was said, when the drawing is more exact than that. */
  S.label = function (f) {
    const def = CH.lesions[f.type] || { label: f.type };
    return f.called && def.called && Object.keys(def.called).some(k => def.called[k] === f.called) ? f.called : def.label;
  };
  /** "drawn as a horseshoe tear", when only "tear" was said. */
  S.drawnAs = function (f) {
    const def = CH.lesions[f.type];
    return def && S.label(f) !== def.label && f.type !== 'melanoma' ? 'drawn as ' + (/^[aeiou]/i.test(def.label) ? 'an ' : 'a ') + def.label.toLowerCase() : '';
  };

  // words the grammar leaves behind that say nothing on their own ("40%, fill", "2 DD, surrounding")
  const STRAY = '(?:hollenhorst|surrounding|surrounded|overlying|over|fill|filled|within|involving|post|past|already|quadrants?|with|and|of|the|a|an|also|on|in|at|by|to|from|for|is|are|size|per|cent)';
  const tidyNote = s => String(s || '').split(/\s*,\s*/).map(x => { let y = x.trim(), z; do { z = y; y = y.replace(new RegExp('^' + STRAY + '(?:\\s+|$)|(?:^|\\s+)' + STRAY + '$', 'gi'), '').trim(); } while (y !== z); return y; }).filter(Boolean).join(', ');
  /** "Horseshoe tear at 11:00, anterior to the equator, 0.5 DD, with subretinal fluid — sealed" */
  S.describe = function (f, opts) {
    const bits = [S.label(f)];
    const loc = bits[0] === 'Disc hemorrhage' ? S.locText(f).replace(/,? ?at the disc$/, '') : S.locText(f);
    if (loc) bits[0] += ' ' + loc;
    const size = S.sizeText(f);
    if (size) bits.push(size);
    const attrs = ACRO(S.attrText(f) || '');
    if (attrs) bits.push(attrs);
    const note = tidyNote(f.note);
    if (note) bits.push(f.type === 'pvr' ? f.note.replace(/\b(?:grade\s+[abcd]|cp|ca)\b/gi, x => (/^grade/i.test(x) ? 'grade ' + x.slice(-1).toUpperCase() : x.toUpperCase())) : ACRO(note));
    let s = bits.join(', ');
    if (f.attrs && f.attrs.status && CH.statuses[f.attrs.status]) s += ' — ' + CH.statuses[f.attrs.status].label;
    if (opts && opts.withEye) s = f.eye + ': ' + s;
    return s;
  };

  /** Short spoken confirmation for the read-back. */
  S.speak = function (result) {
    if (!result) return '';
    if (result.kind === 'finding' && result.finding) {
      const f = result.finding;
      const def = CH.lesions[f.type] || { label: f.type };
      const loc = f.loc || {};
      let where = '';
      if (loc.full) where = 'three sixty';
      else if (loc.clockFrom != null && loc.clockTo != null) where = spokenClock(loc.clockFrom) + ' to ' + spokenClock(loc.clockTo);
      else if (loc.quadrant) where = loc.quadrant;
      else if (loc.clock != null) where = spokenClock(loc.clock) + " o'clock";
      const a = f.attrs || {};
      const tail = a.maculaOn === true ? ', macula on' : a.maculaOn === false ? ', macula off' : '';
      return S.eyeName(f.eye).replace(' eye', '') + ', ' + S.label(f).toLowerCase() + (where ? ', ' + where : ', location not given') + tail;
    }
    if (result.kind === 'field') return (result.eye ? S.eyeName(result.eye).replace(' eye', '') + ' ' : '') + result.spoken;
    if (result.kind === 'update' || result.kind === 'command' || result.kind === 'macro') return result.label;
    return '';
  };
  function spokenClock(h) {
    h = geo.normClock(h);
    const H = Math.floor(h + 1e-6) || 12;
    const m = Math.round((h - Math.floor(h + 1e-6)) * 60);
    return m ? H + ' ' + m : String(H);
  }

  /* ── Intervals and dates ────────────────────────────────────────────────── */
  S.parseInterval = function (text) {
    if (!text) return null;
    const m = String(text).toLowerCase().match(/(\d+(?:\.\d+)?)\s*(day|week|wk|month|mo|year|yr)s?/);
    if (!m) return null;
    const n = parseFloat(m[1]);
    const u = m[2];
    const days = u.startsWith('d') ? n : u.startsWith('w') ? n * 7 : u.startsWith('m') ? n * 30.4375 : n * 365.25;
    const unit = u.startsWith('d') ? 'day' : u.startsWith('w') ? 'week' : u.startsWith('m') ? 'month' : 'year';
    return { n, unit, days: Math.round(days), label: num(n) + ' ' + unit + (n === 1 ? '' : 's') };
  };
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  S.fmtDate = function (d) { return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear(); };
  S.addDays = function (d, days) { const x = new Date(d.getTime()); x.setDate(x.getDate() + days); return x; };

  /* ── The note ───────────────────────────────────────────────────────────── */
  const pad = (s, n) => { s = String(s == null ? '' : s); return s.length >= n ? s + ' ' : s + ' '.repeat(n - s.length); };
  const yn = v => (v === 'yes' ? 'yes' : v === 'no' ? 'no' : '');

  function rxText(rx) {
    if (!rx || (!rx.sph && !rx.cyl)) return '';
    let s = rx.sph || 'plano';
    if (rx.cyl) s += ' ' + rx.cyl + (rx.axis ? ' × ' + rx.axis : '');
    if (rx.add) s += ' add ' + rx.add;
    if (rx.va) s += ' (' + rx.va + ')';
    return s;
  }
  S.rxText = rxText;

  function findingsFor(record, eye, chart) { return record.findings.filter(f => f.eye === eye && f.chart === chart); }

  /* Findings the diagram has no mark for. They are known by name, so a mis-heard word never reaches the note as a finding. */
  const NO_MARK_NAMES = 'retinitis pigmentosa|closed macular hole|peeled membrane|thickness [\\d.]+ (?:mm|microns?)|irma|intraretinal microvascular abnormalit(?:y|ies)|venous beading|(?:attenuated|narrowed|tortuous) (?:retinal )?(?:vessels|arterioles|arteries|vasculature)|neurosensory detachments?|(?:peripheral )?anterior synechiae?|pas|cilioretinal artery occlusion|snow ?banks?|snow ?banking|ppa|peripapillary atrophy|tilted (?:disc|disk|nerve)s?|myopic degeneration|n?pdr|(?:non-?)?proliferative (?:diabetic )?retinopathy|diabetic retinopathy|hypertensive retinopathy|amd|(?:age[ -]related )?macular degeneration|hollenhorst plaques?|cherry[ -]red spot|irf|intraretinal (?:fluid|cysts?)|optic neuritis|central serous(?: chorio ?retinopathy)?|csc|csr|fibrovascular proliferation|toxoplasmosis(?! scar)|coats(?:.s)? disease|macular telangiectasia|mactel|bullseye maculopathy|rpe tears?|iris (?:sphincter )?tears?|(?<!iris )sphincter tears?|zonular tears?|(?:(?:retinal|macular|choroidal) )?striae|(?:retinal|macular|choroidal) folds|macular star|intra-?ocular foreign body|iofb|myelinated (?:nerve fib(?:er|re) layer|nerve fib(?:er|re)s?|nfl)|cystoid degeneration|status post (?:ppv|vitrectomy)';
  S.noMark = NO_MARK_NAMES;
  const NO_MARK = new RegExp('\\b((?:(?:an?|the|some)\\s+)?(?:(?:small|large|shallow|bullous|serous|hemorrhagic|haemorrhagic|kissing|old|new|chronic|macular|foveal|subfoveal|drusenoid|superior|inferior|nasal|temporal|superotemporal|superonasal|inferotemporal|inferonasal|ischemic|non-ischemic|focal|broad|lamellar|mild|moderate|severe|very severe|early|intermediate|advanced|wet|dry|neovascular|high[ -]risk)\\s+){0,3})' +
    '(' + NO_MARK_NAMES + ')\\b([^.,;(\\n]*)', 'gi');
  const DENIED = /\b(?:no|not|without|denies|negative for|absence of|free of|never|rule out|possible|probable|suspected|query|history of|previous|risk of|if)\b(?:(?!\bbut\b)[^.,;])*$/i;
  /**
   * Keep list (of { eye, name, text, chart }) up to date with one sentence. "Remove the choroidal detachment" takes it off.
   * eye is the eye being charted once the sentence is read. Returns what was added or taken off.
   */
  S.undrawn = function (list, sentence, eye) {
    const s = String(sentence || ''), off = /^\s*(?:please\s+)?(?:remove|delete|erase|take (?:out|away)|get rid of|scratch|cancel)\b/i.test(s), done = [];
    NO_MARK.lastIndex = 0;
    let m;
    while ((m = NO_MARK.exec(s))) {
      const before = s.slice(0, m.index);
      if (!off && DENIED.test(before)) continue;
      const near = (before.match(/\b(?:right eye|left eye|both eyes|od|os|ou)\b/gi) || []).pop(), e = !near ? eye : /^(?:right eye|od)$/i.test(near) ? 'OD' : /^(?:left eye|os)$/i.test(near) ? 'OS' : 'OU';
      const name = m[2].toLowerCase().replace(/s$/, ''), stop = m[3].search(/\s(?:and|with|but|plus|then|also|in (?:the )?(?:right|left) eye|(?:right|left) eye|both eyes|od|os|ou)\b/i);
      const text = (m[1].replace(/^(?:an?|the|some)\s+/i, '') + m[2] + (stop < 0 ? m[3] : m[3].slice(0, stop))).replace(/\s+/g, ' ').trim().replace(/haem/gi, 'hem');
      if (stop >= 0) NO_MARK.lastIndex = m.index + m[1].length + m[2].length + stop;
      (e === 'OU' ? ['OD', 'OS'] : e === 'OD' || e === 'OS' ? [e] : off ? ['OD', 'OS'] : []).forEach(x => {
        const at = list.findIndex(y => y.eye === x && (off ? y.name === name : y.text.toLowerCase() === text.toLowerCase()));
        if (off) { if (at >= 0) done.push(list.splice(at, 1)[0]); return; }
        if (at >= 0) return;
        const it = { eye: x, name, text, chart: /synechia|^pa$/.test(name) ? 'anterior' : 'fundus' };
        list.push(it); done.push(it);
      });
    }
    return done;
  };
  /* A finding somebody only suspects is not drawn, but the suspicion belongs in the note, in the words it was said in. */
  const HEDGE = '(?:possible|possibly|probable|probably|questionable|equivocal|doubtful|suspicious for|suspected|may have|might have|might be|may be|could be|could have|query)';
  const NOT_TODAY = /\b(?:no|not|without|denies|denied|mother|father|brother|sister|son|daughter|parents?|siblings?|family|relatives?|history of|previous(?:ly)?|last (?:visit|year)|if|when|warned|discussed|counsel+ed|risk of|rule out|return)\b[^.;\n]*$/i;
  const TAKEN_BACK = /^[\s.,;]*(?:scratch|undo|strike|delete|cancel|remove|never ?mind|ignore) ?(?:that|it)?\b/i;
  const HOURS = 'one two three four five six seven eight nine ten eleven twelve'.split(' ');
  let hedged = null, nothingNew = null, nothingAtAll = null, noneOf = null;
  /** Add the suspected findings in a sentence to list, as undrawn() does. "Remove the possible tear" takes one off. */
  S.suspected = function (list, sentence, eye) {
    if (!CH.heard || !CH.heard.lesionRe) return [];
    hedged = hedged || new RegExp('\\b' + HEDGE + '\\s+(?:(?:an?|some|small|tiny|early|subtle|new|old|shallow|flat|localized|focal|mild|trace|faint|peripheral|superior|inferior|nasal|temporal|superotemporal|inferotemporal|superonasal|inferonasal|chronic)\\s+){0,3}(?:' + CH.heard.lesionRe() + '|' + NO_MARK_NAMES + ')\\b[^.,;\\n]*', 'gi');
    nothingNew = nothingNew || new RegExp('\\b(?:no|without)\\s+(?:any\\s+)?(?:new|other|additional|further|obvious|definite|visible|apparent|significant)\\s+(?:(?:retinal|peripheral|subretinal)\\s+)?(?:' + CH.heard.lesionRe() + ')\\b(?:\\s*(?:,\\s*)?or\\s+(?:new\\s+)?(?:' + CH.heard.lesionRe() + ')\\b)*', 'gi');
    nothingAtAll = nothingAtAll || /\bno (?:(?:intraretinal|preretinal) )?(?:fluid|heme|hemorrhages?|blood|exudates?|edema)\b/gi;
    noneOf = noneOf || new RegExp('\\b(?:no|without)\\s+(?:any\\s+)?(?:' + NO_MARK_NAMES + ')\\b(?!\\s*(?:,|or\\b))', 'gi');
    return unmarked(list, sentence, eye, hedged, false).concat(unmarked(list, sentence, eye, noneOf, true)).concat(unmarked(list, sentence, eye, nothingNew, true))
      // beside a finding, "no fluid" is about that finding
      .concat(CH.heard.hasLesion && CH.heard.hasLesion(sentence) ? [] : unmarked(list, sentence, eye, nothingAtAll, true));
  };
  function unmarked(list, sentence, eye, hedged, plain) {
    const s = String(sentence || '').replace(/\b(right|left) (?:i|high|hi)\b/gi, '$1 eye')
      .replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?=\s*o'?\s?clock\b)|\b(at|from|to)\s+(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/gi, (m, w, at, n) => (at ? at + ' ' : '') + (HOURS.indexOf((w || n).toLowerCase()) + 1)), done = [];
    const EYE = /\b(?:right eye|left eye|both eyes|other eye|od|os|ou)\b/gi;
    const which = (w, now) => (/^(?:right|od)/i.test(w) ? 'OD' : /^(?:left|os)/i.test(w) ? 'OS' : /^other/i.test(w) ? (now === 'OD' ? 'OS' : now === 'OS' ? 'OD' : null) : 'OU');
    let m;
    hedged.lastIndex = 0;
    while ((m = hedged.exec(s))) {
      const before = s.slice(0, m.index), sentenceSoFar = before.split(/[.;\n]/).pop();
      const off = /\b(?:remove|delete|erase|take (?:out|away)|get rid of)\s+(?:the\s+|that\s+)?$/i.test(before);
      let e = eye;
      (before.match(EYE) || []).forEach(w => { e = which(w, e); });
      let said = m[0];
      const inside = said.search(/\s+(?:in|of|on)\s+(?:the\s+)?(?:right eye|left eye|both eyes|other eye|od|os|ou)\b/i);
      if (!e && inside < 0) { const end = said.match(/\s(?:the\s+)?(right eye|left eye|both eyes|od|os|ou)\s*$/i); if (end) e = which(end[1], e); }
      const next = inside < 0 ? said.search(/\s+(?:(?:and|but)\s+)?(?:right eye|left eye|both eyes|od|os|ou)\b/i) : inside;
      if (inside >= 0) e = which(said.slice(inside).match(EYE)[0], e);
      if (next >= 0) { said = said.slice(0, next); if (inside < 0) hedged.lastIndex = m.index + next; }
      if (!off && (NOT_TODAY.test(sentenceSoFar) || TAKEN_BACK.test(s.slice(m.index + m[0].length)))) continue;
      const text = said.replace(/\s+/g, ' ').trim().replace(/haem/gi, 'hem').replace(/^without (?:any )?/i, 'no ');
      (e === 'OU' ? ['OD', 'OS'] : e === 'OD' || e === 'OS' ? [e] : off ? ['OD', 'OS'] : []).forEach(x => {
        const at = list.findIndex(y => y.eye === x && (off ? y.text.toLowerCase().indexOf(text.toLowerCase()) === 0 : y.text.toLowerCase() === text.toLowerCase()));
        if (off) { if (at >= 0) done.push(list.splice(at, 1)[0]); return; }
        if (at >= 0) return;
        const it = { eye: x, name: text.toLowerCase(), text, chart: /synechia|\bpas\b/i.test(text) ? 'anterior' : 'fundus' , ruledOut: plain };
        list.push(it); done.push(it);
      });
    }
    return done;
  }
  /* Short forms that were typed or said in small letters. */
  const ACRO = s => String(s).replace(/\b(?:srf|irf|rd|rrd|trd|nvi|nvd|nve|nv|pvr|ppa|amd|irma|npdr|pdr|srh|pvd|hst|cnv|cme|dme|csme|ga|erm|ped|vmt|chrpe|ac|iol|pco|csc|csr|rpe|k|od|os|ou)\b/gi, x => x.toUpperCase());
  S.undrawnLine = it => ACRO(undrawnText(it));
  /** What the drawing had to assume about a finding, for a picture that travels without the screen. */
  S.caveat = (f, g) => [S.drawnAs(f)].concat(!g || g.placed ? [] : ['not drawn'], g && g.placed && (g.assumed || []).indexOf('zone') >= 0 ? ['distance from centre assumed'] : [], g && g.placed && (g.assumed || []).indexOf('clock') >= 0 ? ['clock hour assumed'] : []).filter(Boolean).join(', ');
  const undrawnText = it => it.ruledOut ? cap(it.text).replace(/\bpvr\b/g, 'PVR') : (/^[bch]r[va]o\b|^(?:peds?|pas|vmt|rpe|cmv|pvr)\b/i.test(it.text) ? it.text.replace(/^\w+/, w => w.toUpperCase().replace(/^PEDS$/, 'PEDs')) : cap(it.text)).replace(/\bgrade ([a-d])\b/i, (m, g) => 'grade ' + g.toUpperCase()) + ' (not drawn)';
  /* Words about the exam that have no mark: "disc pale", "no holes", "NS 2+". What is worth listing beside the drawing comes
     back as { text, plain }, plain when it says something is absent. A normal exam, and anything else, comes back as null. */
  const FINE = /^(?:(?:is|are|both|all|the|and|very|entirely|completely|eyes?|normal|flat|dry|attached|clear|quiet|deep|healthy|unremarkable|pink|sharp|margins?|fine|good|full|round|regular|formed|intact|within|limits|wnl|white|open|disc|macula|retina|vessels?|periphery|vitreous|cornea|lens|iris|chamber|ac|k)\b[\s,]*)+$/i;
  const LENS = { ns: 'nuclear sclerosis', cortical: 'cortical cataract', psc: 'posterior subcapsular cataract', cells: 'cells', flare: 'flare' };
  S.fieldText = function (path, value, said) {
    const v = String(value || '').trim().replace(/\s+(?:in|of|on)$/i, ''), t = String(said || v).replace(/\s+/g, ' ').trim();
    if (!v) return null;
    let m = String(path).match(/^sle\.(\w+)$/);
    if (m) {
      if (LENS[m[1]]) return /^(?:no|none|0|nil|absent|clear)\b/i.test(v) ? { text: 'no ' + LENS[m[1]], plain: true, chart: 'anterior' } : { text: v.toLowerCase().indexOf(LENS[m[1]]) >= 0 ? v : LENS[m[1]] + ' ' + v, chart: 'anterior' };
      if (FINE.test(v)) return null;
      const part = { ac: 'AC', conj: 'conjunctiva' }[m[1]] || m[1];
      return /^no\b/i.test(v) ? { text: v, plain: true, chart: 'anterior' } : { text: new RegExp('\\b' + part + '\\b', 'i').test(v) ? v : part + ' ' + v, plain: /^no\b/i.test(v), chart: 'anterior' };
    }
    if (!/^fundus\./.test(path || '')) return null;
    if (path === 'fundus.cdr') return { text: 'cup to disc ' + v, plain: true, chart: 'fundus' };
    if (/^no\s+[a-z]/i.test(v)) return { text: v, plain: true, chart: 'fundus' };
    if (path === 'fundus.pvr' && /^(?:no|none|without|absent)\b/i.test(v + ' ' + t) || /^no\s+pvr\b/i.test(t)) return { text: 'no PVR', plain: true, chart: 'fundus' };
    if (path === 'fundus.pvr') return { text: /pvr|vitreoretinopathy|fold/i.test(t) ? t : 'PVR ' + v, chart: 'fundus' };
    if (path === 'fundus.disc' && /\b(?:edema|swelling|swollen|pallor|pale|atrophy|atrophic|notch|pit|drusen|tilted|hyperemic|elevated|blurred)\b/i.test(v)) return { text: /disc|nerve/i.test(t) ? t : 'disc ' + v, chart: 'fundus' };
    const neg = CH.heard && v.match(new RegExp('\\bno\\s+(?:new\\s+|other\\s+)?(?:' + CH.heard.lesionRe() + ')\\b.*$', 'i'));
    return neg ? { text: neg[0], plain: true, chart: 'fundus' } : null;
  };
  /** "No tear at 11": the hour belongs to what is not there. */
  S.joinNegatives = actions => actions.filter((a, i) => {
    const b = actions[i - 1];
    if (!b || b.kind !== 'field' || a.kind !== 'unparsed' || !/^no\s/i.test(b.value || '') || !/^(?:at\s+)?\d{1,2}(?::\d\d)?$/.test(String(a.text).trim())) return true;
    b.value += ' at ' + String(a.text).replace(/^at\s+/, '') + " o'clock";
    return false;
  });
  S.fine = v => FINE.test(String(v || '').trim());

  /** "Two atrophic holes within lattice at 1 o'clock": in one sentence, a lesion with no place of its own takes its neighbour's. */
  const PLACE = ['clock', 'clockFrom', 'clockTo', 'full', 'zone', 'r', 'at', 'ref', 'refSide', 'quadrant'];
  S.sharePlace = function (here) {
    const has = f => { const l = f.loc || {}; return l.clock != null || l.clockFrom != null || l.full || l.zone || l.at || l.ref || l.quadrant || typeof l.r === 'number'; };
    ['OD', 'OS'].forEach(e => {
      const mine = here.filter(f => f.eye === e), anchor = mine.filter(has)[0];
      if (!anchor) return;
      mine.forEach(f => {
        const L = CH.lesions[f.type] || {};
        if (has(f) || f.type === 'pvr' || L.at || !(L.geom === 'point' || f.type === 'laser_scars')) return;
        PLACE.forEach(q => { if (anchor.loc[q] != null) f.loc[q] = JSON.parse(JSON.stringify(anchor.loc[q])); });
        // a spot inside a band sits at the middle of the band
        if (L.geom === 'point' && f.loc.clockFrom != null && f.loc.clockTo != null) { f.loc.clock = CH.geo.mid(f.loc.clockFrom, f.loc.clockTo); f.loc.clockFrom = null; f.loc.clockTo = null; f.loc.full = false; }
      });
    });
  };
  const undrawnFor = (record, eye, chart) => (record.undrawn || []).filter(x => x.eye === eye && x.chart === chart);

  function segmentLines(record, eye, chart) {
    const e = record.eyes[eye];
    const lines = [];
    const kv = [];
    if (chart === 'anterior') {
      [['Lids', e.sle.lids], ['Conj', e.sle.conj], ['Cornea', e.sle.cornea], ['AC', e.sle.ac], ['Cells', e.sle.cells], ['Flare', e.sle.flare], ['Iris', e.sle.iris], ['Lens', e.sle.lens], ['NS', e.sle.ns], ['Cortical', e.sle.cortical], ['PSC', e.sle.psc], ['Angle', e.angle.vanHerick]].forEach(p => { if (p[1]) kv.push(p[0] + ' ' + p[1]); });
    } else {
      [['Vitreous', e.fundus.vitreous], ['Disc', e.fundus.disc], ['C/D', e.fundus.cdr], ['Macula', e.fundus.macula], ['Vessels', e.fundus.vessels], ['Periphery', e.fundus.periphery], ['PVR', e.fundus.pvr]].forEach(p => { if (p[1]) kv.push(p[0] + ' ' + p[1]); });
    }
    if (kv.length) lines.push(eye + ': ' + kv.join('; ') + '.');
    const fs = findingsFor(record, eye, chart);
    const un = undrawnFor(record, eye, chart);
    if ((fs.length || un.length) && !kv.length) lines.push(eye + ':');
    fs.forEach((f, i) => lines.push('   ' + (i + 1) + '. ' + S.describe(f)));
    un.forEach(x => lines.push('   ' + S.undrawnLine(x)));
    return lines;
  }

  S.note = function (record, opts) {
    opts = opts || {};
    const today = opts.today || new Date();
    const L = [];
    const p = record.patient, h = record.history, od = record.eyes.OD, os = record.eyes.OS;
    L.push('OPHTHALMIC EXAMINATION — ' + (record.visit.date || S.fmtDate(today)));
    if (p.name || p.mrn) L.push('Patient: ' + [p.name, p.mrn && 'MRN ' + p.mrn, p.dob && 'DOB ' + p.dob].filter(Boolean).join(' · '));
    if (record.visit.examiner) L.push('Examiner: ' + record.visit.examiner);
    if (p.referredBy) L.push('Referred by: ' + p.referredBy);

    const hist = [];
    if (h.cc) hist.push('Reason for visit: ' + h.cc);
    if (h.hpi) hist.push('History: ' + h.hpi);
    if (h.ocular) hist.push('Ocular history: ' + h.ocular);
    const sys = [];
    Object.keys(h.systemic).forEach(k => {
      const fd = CH.fields['history.systemic.' + k];
      const v = h.systemic[k];
      if (!v || !fd) return;
      sys.push(fd.type === 'yesno' ? fd.label.toLowerCase() + ' ' + yn(v) : fd.label.toLowerCase() + ': ' + v);
    });
    if (sys.length) hist.push('Systemic: ' + sys.join('; '));
    const fam = [];
    if (h.family) fam.push(h.family);
    if (fam.length) hist.push('Family history: ' + fam.join('; '));
    if (h.meds) hist.push('Medications: ' + h.meds);
    if (h.allergies) hist.push('Allergies: ' + h.allergies);
    if (hist.length) { L.push('', 'HISTORY'); hist.forEach(x => L.push(x)); }

    const rows = [
      ['VA sc', od.va.sc, os.va.sc], ['VA cc', od.va.cc, os.va.cc], ['Pinhole', od.va.ph, os.va.ph], ['Near', od.va.near, os.va.near],
      ['IOP (mmHg)', od.iop.value, os.iop.value],
      ['Pupils', [od.pupil.size && od.pupil.size + ' mm', od.pupil.reaction].filter(Boolean).join(', '), [os.pupil.size && os.pupil.size + ' mm', os.pupil.reaction].filter(Boolean).join(', ')],
      ['RAPD', od.pupil.rapd, os.pupil.rapd], ['Motility', od.motility, os.motility], ['Confrontation', od.cvf, os.cvf],
      ['Autorefraction', rxText(od.rx.auto), rxText(os.rx.auto)], ['Manifest', rxText(od.rx.manifest), rxText(os.rx.manifest)], ['Present Rx', rxText(od.rx.present), rxText(os.rx.present)],
    ].filter(r => r[1] || r[2]);
    if (rows.length) {
      L.push('', 'EXAMINATION');
      L.push(pad('', 16) + pad('OD', 22) + 'OS');
      rows.forEach(r => L.push(pad(r[0], 16) + pad(r[1] || '—', 22) + (r[2] || '—')));
      const m = od.iop.method || os.iop.method, t = od.iop.time || os.iop.time;
      if (m || t) L.push('Tonometry: ' + [m, t && 'at ' + t].filter(Boolean).join(' '));
    }

    const ant = segmentLines(record, 'OD', 'anterior').concat(segmentLines(record, 'OS', 'anterior'));
    if (ant.length) { L.push('', 'ANTERIOR SEGMENT'); ant.forEach(x => L.push(x)); }

    const post = segmentLines(record, 'OD', 'fundus').concat(segmentLines(record, 'OS', 'fundus'));
    if (post.length || record.visit.dilation || record.visit.method) {
      L.push('', 'POSTERIOR SEGMENT');
      if (record.visit.dilation) L.push('Dilated: ' + record.visit.dilation);
      if (record.visit.method) L.push('Examined with: ' + record.visit.method);
      post.forEach(x => L.push(x));
    }

    const oct = [];
    ['OD', 'OS'].forEach(eye => { const o = record.eyes[eye].oct; if (o.findings || o.cst) oct.push(eye + ': ' + [o.findings, o.cst && 'CST ' + o.cst + ' µm'].filter(Boolean).join('; ')); });
    if (oct.length) { L.push('', 'OCT'); oct.forEach(x => L.push(x)); }

    const inj = [];
    ['OD', 'OS'].forEach(eye => {
      const i = record.eyes[eye].inj;
      if (i.drug || i.number || i.interval || i.site || i.note) inj.push(eye + ': ' + [i.drug, i.number && 'injection #' + i.number, i.site && 'site ' + i.site, i.note, i.interval && 'interval ' + i.interval].filter(Boolean).join('; '));
    });
    if (inj.length) { L.push('', 'INTRAVITREAL INJECTION'); inj.forEach(x => L.push(x)); }

    if (record.assessment) L.push('', 'ASSESSMENT', record.assessment);
    if (record.plan) L.push('', 'PLAN', record.plan);
    if (record.followUp) L.push('', 'FOLLOW-UP: ' + record.followUp);
    return L.join('\n');
  };

  /* ── Letter to the referring doctor ─────────────────────────────────────── */
  function sentenceList(items) {
    if (!items.length) return '';
    if (items.length === 1) return items[0];
    return items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1];
  }
  function lower1(s) { return s ? s.charAt(0).toLowerCase() + s.slice(1) : s; }
  const NO_ARTICLE = /^(lattice|snail|white without|cobblestone|pigment|drusen|hard exudates|microaneurysms|asteroid|vitreous (hemorrhage|opacities)|silicone|gas|subretinal fluid|retinoschisis|panretinal|laser scars|cryotherapy|chorioretinal|geographic|macular edema|corneal edema|descemet|corneal neovasc|punctate|guttae|keratic|sutures|band keratopathy|conjunctival injection|posterior synechiae|iris neovasc|transillumination|posterior capsular|cataract|new vessels)/i;
  /** "a horseshoe tear …", "an operculated hole …", "lattice degeneration …" */
  function withArticle(desc) {
    if (NO_ARTICLE.test(desc)) return desc;
    return (/^[aeiou]/i.test(desc) ? 'an ' : 'a ') + desc;
  }

  S.letter = function (record, opts) {
    opts = opts || {};
    const today = opts.today || new Date();
    const p = record.patient, h = record.history, od = record.eyes.OD, os = record.eyes.OS;
    const who = p.name || 'this patient';
    const P = [];
    P.push(S.fmtDate(today));
    P.push('Dear ' + (p.referredBy || 'Colleague') + ',');
    P.push('Re: ' + [p.name || 'Patient', p.dob && 'DOB ' + p.dob, p.mrn && 'MRN ' + p.mrn].filter(Boolean).join(', '));

    let intro = 'Thank you for referring ' + who + ', whom I saw today' + (h.cc ? ' regarding ' + lower1(h.cc) : '') + '.';
    const sys = [];
    if (h.systemic.dm === 'yes') sys.push('diabetes');
    if (h.systemic.htn === 'yes') sys.push('hypertension');
    const neg = h.systemic.dm === 'no' && h.systemic.htn === 'no';
    if (sys.length) intro += ' Relevant medical history includes ' + sentenceList(sys) + '.';
    else if (neg) intro += ' There is no history of diabetes or hypertension.';
    if (h.ocular) intro += ' Ocular history: ' + h.ocular + '.';
    P.push(intro);

    const ex = [];
    const va = eye => { const e = record.eyes[eye]; return e.va.cc || e.va.sc ? (e.va.cc || e.va.sc) + (e.va.ph ? ' (pinhole ' + e.va.ph + ')' : '') : ''; };
    if (va('OD') || va('OS')) ex.push('Visual acuity was ' + [va('OD') && va('OD') + ' in the right eye', va('OS') && va('OS') + ' in the left'].filter(Boolean).join(' and ') + '.');
    if (od.iop.value || os.iop.value) ex.push('Intraocular pressure was ' + [od.iop.value && od.iop.value + ' mmHg right', os.iop.value && os.iop.value + ' mmHg left'].filter(Boolean).join(' and ') + '.');
    ['OD', 'OS'].forEach(eye => {
      const a = findingsFor(record, eye, 'anterior');
      const e = record.eyes[eye];
      const bits = [];
      if (e.sle.ns) bits.push(e.sle.ns + ' nuclear sclerosis');
      a.forEach(f => bits.push(withArticle(lower1(S.describe(f)))));
      undrawnFor(record, eye, 'anterior').forEach(x => bits.push(lower1(x.text)));
      if (bits.length) ex.push('Anterior segment of the ' + S.eyeName(eye) + ': ' + bits.join('; ') + '.');
    });
    ['OD', 'OS'].forEach(eye => {
      const fs = findingsFor(record, eye, 'fundus');
      const e = record.eyes[eye];
      if (fs.length) {
        ex.push('Dilated examination of the ' + S.eyeName(eye) + ' showed ' + sentenceList(fs.map(f => withArticle(lower1(S.describe(f))))) + '.' + (e.fundus.cdr ? ' Cup-to-disc ratio ' + e.fundus.cdr + '.' : ''));
      } else {
        const normal = [e.fundus.vitreous && 'vitreous ' + e.fundus.vitreous, e.fundus.disc && 'disc ' + e.fundus.disc, e.fundus.macula && 'macula ' + e.fundus.macula, e.fundus.periphery && 'periphery ' + e.fundus.periphery, e.fundus.pvr && 'PVR ' + e.fundus.pvr].filter(Boolean);
        if (normal.length) ex.push('The ' + S.eyeName(eye) + ' fundus: ' + normal.join(', ') + '.');
      }
      const un = undrawnFor(record, eye, 'fundus');
      if (un.length) ex.push('Also noted in the ' + S.eyeName(eye) + ': ' + sentenceList(un.map(x => S.undrawnLine(x).replace(' (not drawn)', '')).map(x => (/^[A-Z]{2}/.test(x) ? x : lower1(x)))) + '.');
      if (e.oct.findings || e.oct.cst) ex.push('OCT of the ' + S.eyeName(eye) + ': ' + [e.oct.findings, e.oct.cst && 'central subfield thickness ' + e.oct.cst + ' µm'].filter(Boolean).join(', ') + '.');
      if (e.inj.drug) ex.push('The ' + S.eyeName(eye) + ' received an intravitreal injection of ' + e.inj.drug + (e.inj.number ? ' (injection ' + e.inj.number + ')' : '') + (e.inj.interval ? '; the treatment interval is now ' + e.inj.interval : '') + '.');
    });
    if (ex.length) P.push(ex.join(' '));

    if (record.assessment) P.push('Impression: ' + record.assessment.replace(/\n+/g, '; ') + '.');
    if (record.plan) P.push('Plan: ' + record.plan.replace(/\n+/g, '; ') + '.');
    if (record.followUp) P.push('I will see ' + (p.name ? p.name.split(' ')[0] : 'the patient') + ' again in ' + record.followUp + '.');
    P.push('Thank you for involving me in this patient\'s care.');
    P.push('Sincerely,\n' + (record.visit.examiner || ''));
    return P.join('\n\n').replace(/\.\./g, '.');
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = CH;
})(typeof window !== 'undefined' ? window : globalThis);
