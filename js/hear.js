/* EyeClock: between the ears and the grammar.
 *
 * The recognizer offers several hearings of each sentence. pick() keeps the first one unless another is read
 * clearly better, and never one that loses a "no" or names the other eye. parts() decides whether a sentence is
 * tidied before it is read: tidying is made for the back of the eye, and dictated text, measurements and the
 * front of the eye are read as they were said. Nothing here touches the chart. */
(function (root) {
  'use strict';
  const CH = (root.CH = root.CH || {});
  const NUMBERS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, noon: 12 };
  const fundus = f => (CH.lesions[f.type] || {}).chart === 'fundus';

  /** Read one or more sentences without charting them. */
  function read(list, ctx, profile) {
    const r = { fundus: 0, front: 0, other: 0, eye: false, words: 0, unread: [] };
    let c = Object.assign({ eye: null, section: null, capture: null }, ctx || {});
    list.forEach(s => {
      let t = s;
      if (profile && CH.macros) { try { t = CH.macros.expand(s, profile).text; } catch (e) { /* read as said */ } }
      const p = CH.parser.parse(t, c);
      c = p.ctx || c;
      p.actions.forEach(a => {
        if (a.kind === 'finding') { r[fundus(a.finding) ? 'fundus' : 'front']++; if (a.finding.note) r.words += a.finding.note.split(/\s+/).length; }
        else if (a.kind === 'context') r.eye = r.eye || !!a.eye;
        else if (a.kind === 'unparsed') { r.words += String(a.text).split(/\s+/).length; r.unread.push(a.text); }
        else r.other++;
      });
    });
    return r;
  }
  const count = r => r.fundus + r.front + r.other;

  // "tears at 1 and 2, both lasered": "both" is the tears, not both eyes
  const lasered = t => String(t).replace(/[\s,]+(?:both|all|each)(?:\s+of\s+(?:them|these|those))?(?:\s+(?:are|were|have been|been|now|well))*\s+(?=(?:lasered|treated|sealed|surrounded|cryo|flat|small|large|old|new|fresh|pigmented|with\s+(?:laser|srf|subretinal))\b)/gi,
    (m, at) => (CH.heard && CH.heard.hasLesion(t.slice(0, at)) ? ', ' : m));

  /**
   * One sentence, as the call-outs to chart. retina is false in the other views, where nothing is tidied.
   * { parts, held }: held are the findings only suspected, or belonging to somebody else, that are not drawn.
   */
  function parts(text, opts) {
    const o = opts || {}, plain = CH.plain ? CH.plain(text) : String(text || ''), clean = (CH.heard ? CH.heard.takeBack(plain) : plain).trim(), held = [];
    const said = lasered(o.voice && CH.heard && o.retina !== false && !(o.ctx && o.ctx.capture) ? CH.heard.slips(clean) : clean);
    held.said = plain;
    if (!said) return { parts: [], held };
    const asSaid = said.split(/[.;\n]+(?=\s|$)|\n+/).map(s => s.trim()).filter(Boolean);
    const raw = read(asSaid, o.ctx, o.profile);
    if (o.ctx && o.ctx.capture) return { parts: o.voice ? [said] : CH.typed(said), held };
    // the front of the eye is read as it was said, in every view: the tidy step only knows the retina
    if (raw.front && !raw.fundus) return { parts: o.voice ? [said] : asSaid, held };
    if (o.retina === false && !raw.fundus) return { parts: o.voice || raw.other ? asSaid : CH.typed(said), held };
    if (raw.front && !o.voice) {
      // both parts of the eye in one entry: each run of sentences goes its own way
      const runs = [];
      let c = o.ctx;
      asSaid.forEach(s => { const r = read([s], c, o.profile), k = r.front && !r.fundus; if (runs.length && runs[runs.length - 1].front === k) runs[runs.length - 1].list.push(s); else runs.push({ front: k, list: [s] }); });
      if (runs.length > 1) return { parts: [].concat.apply([], runs.map(x => { if (x.front) return x.list; const q = parts(x.list.join('. '), o); q.held.forEach(h => held.push(h)); return q.parts; })), held };
    }
    if (!raw.fundus) {
      if (o.voice && count(raw)) return { parts: [said], held };
      return { parts: CH.typed(said), held };
    }
    try { CH.heard.tidy(said, held); } catch (e) { /* read as said */ }
    if (o.voice && (raw.other || raw.front) && !held.length) return { parts: [said], held };
    const cut = CH.typed(said), r = read(cut, o.ctx, o.profile);
    // a finding in somebody else, in the past or only suspected: the eye may still have been named, the finding is not drawn
    if (!count(r)) { if (!held.length) held.push(said); return { parts: cut.filter(s => read([s], o.ctx, o.profile).eye && !read([s], o.ctx, o.profile).unread.length), held }; }
    if (held.length && r.fundus && said === cut[0]) return { parts: [], held };
    return { parts: cut, held };
  }

  const negatives = t => (String(t).toLowerCase().match(/\b(?:no|not|without|never|none|nor|denies|negative|non)\b|n't\b/g) || []).length;
  const hedges = t => (String(t).toLowerCase().match(/\b(?:possibl[ey]|probabl[ey]|questionable|equivocal|doubtful|suspicious|suspected|query|(?:may|might|could) (?:be|have))\b/g) || []).length;
  const eyes = t => { const s = ' ' + String(t).toLowerCase() + ' ', e = []; if (/\b(?:right eye|od)\b/.test(s)) e.push('OD'); if (/\b(?:left eye|os)\b/.test(s)) e.push('OS'); if (/\b(?:both eyes|ou)\b/.test(s)) e.push('OU'); return e.join(); };
  const digits = t => String(t).toLowerCase().replace(/\b[a-z]+\b/g, w => (NUMBERS[w] ? String(NUMBERS[w]) : w)).match(/\d+(?:[:.]\d+)?/g) || [];
  /** Whether b could be the same sentence as a: the same negatives and doubts, the same eye where both name one, and every number kept. */
  function sameSense(a, b) {
    if (negatives(a) !== negatives(b) || hedges(a) !== hedges(b)) return false;
    const ea = eyes(a), eb = eyes(b);
    if (ea && ea !== eb) return false;
    const had = digits(b);
    return digits(a).every(n => { const i = had.indexOf(n); if (i < 0) return false; had.splice(i, 1); return true; });
  }

  /** The hearing to use, from the recognizer's list, best guess first. */
  function pick(alts, opts) {
    const o = Object.assign({ voice: true }, opts), list = (alts || []).map(a => String(a || '').trim()).filter(Boolean);
    if (list.length < 2 || (o.ctx && o.ctx.capture)) return list[0] || '';
    const score = t => read(parts(t, o).parts, o.ctx, o.profile);
    const first = score(list[0]);
    // talk that has nothing of an exam in it stays talk, whatever else it could have been heard as
    if (!count(first) && !first.eye && !digits(list[0]).length && !(CH.heard && CH.heard.hasLesion(list[0]))) return list[0];
    if (/\byou(?:r|rs|rself)?\b/i.test(list[0])) return list[0];
    let best = list[0], bs = first;
    list.slice(1).forEach(t => {
      if (!sameSense(list[0], t)) return;
      const s = score(t), n = count(s), m = count(bs);
      if ((n > m && s.words <= bs.words) || (n >= m && n > 0 && s.words < bs.words)) { best = t; bs = s; }
    });
    return best;
  }

  CH.hearing = { pick, parts, sameSense };
})(typeof window !== 'undefined' ? window : globalThis);
