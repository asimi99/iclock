/* EyeClock — the record and everything that changes it.
 *
 * ingest() is the whole pipeline for one utterance:
 *   heard text → personal corrections and macros → grammar → actions → record
 * Every utterance is logged with what it produced, so the doctor can see
 * exactly which words put which mark on the chart, and undo it. */
(function (root) {
  'use strict';
  const CH = (root.CH = root.CH || {});
  const schema = CH.schema;
  const KEY = 'clockhour.v1';
  const PROFILE_KEY = 'clockhour.profile';
  const SETTINGS_KEY = 'clockhour.settings';

  const mem = {};
  function load(k) {
    try { const s = root.localStorage ? root.localStorage.getItem(k) : mem[k]; return s ? JSON.parse(s) : null; } catch (e) { return null; }
  }
  function save(k, v) {
    try { const s = JSON.stringify(v); if (root.localStorage) root.localStorage.setItem(k, s); else mem[k] = s; } catch (e) { /* storage unavailable: keep working in memory */ }
  }
  const clone = o => JSON.parse(JSON.stringify(o));

  const DEFAULT_SETTINGS = { mode: 'handsfree', readBack: false, sounds: true, follow: true, examiner: '' };

  const state = {
    record: schema.emptyRecord(),
    ctx: { eye: null, section: null, capture: null },
    log: [],
    prov: {},
    previous: null,
    injHistory: [],
    selectedId: null,
    lastFindingId: null,
    demo: null,
    stats: { utterances: 0, items: 0 },
    undo: [],
    redo: [],
    profile: null,
    settings: Object.assign({}, DEFAULT_SETTINGS),
    seq: 0,
    logSeq: 0,
  };

  const subs = new Set();
  const store = (CH.store = {});
  store.state = state;
  store.subscribe = fn => { subs.add(fn); return () => subs.delete(fn); };
  function emit(change) { subs.forEach(fn => { try { fn(state, change || {}); } catch (e) { if (root.console) root.console.error(e); } }); }

  function persist() {
    if (state.demoOn) return;
    save(KEY, { record: state.record, ctx: state.ctx, log: state.log.slice(-200), prov: state.prov, previous: state.previous, injHistory: state.injHistory, demo: state.demo, stats: state.stats, seq: state.seq, logSeq: state.logSeq, lastFindingId: state.lastFindingId });
  }
  store.saveProfile = () => { save(PROFILE_KEY, state.profile); emit({ profile: true }); };
  store.saveSettings = () => { save(SETTINGS_KEY, state.settings); emit({ settings: true }); };

  /** Bring a stored record up to the current shape (new fields get their empty defaults). */
  function upgrade(rec) {
    const base = schema.emptyRecord();
    const merge = (into, from) => {
      Object.keys(from || {}).forEach(k => {
        if (from[k] && typeof from[k] === 'object' && !Array.isArray(from[k]) && into[k] && typeof into[k] === 'object') merge(into[k], from[k]);
        else into[k] = from[k];
      });
      return into;
    };
    return merge(base, rec);
  }

  store.init = function () {
    state.profile = load(PROFILE_KEY) || Object.assign({ name: '' }, CH.macros.starters());
    state.settings = Object.assign({}, DEFAULT_SETTINGS, load(SETTINGS_KEY) || {});
    const saved = load(KEY);
    if (saved && saved.record) {
      state.record = upgrade(saved.record);
      state.ctx = Object.assign({ eye: null, section: null, capture: null }, saved.ctx || {});
      state.log = saved.log || [];
      state.prov = saved.prov || {};
      state.previous = saved.previous ? { date: saved.previous.date, record: upgrade(saved.previous.record) } : null;
      state.injHistory = saved.injHistory || [];
      state.demo = saved.demo || null;
      state.stats = saved.stats || { utterances: 0, items: 0 };
      state.seq = saved.seq || 0;
      state.logSeq = saved.logSeq || 0;
      state.lastFindingId = saved.lastFindingId || null;
      return true;
    }
    return false;
  };

  /* ── Undo ───────────────────────────────────────────────────────────────── */
  function snapshot() {
    return JSON.stringify({ record: state.record, ctx: state.ctx, prov: state.prov, lastFindingId: state.lastFindingId, seq: state.seq });
  }
  function restore(s) {
    const o = JSON.parse(s);
    state.record = o.record; state.ctx = o.ctx; state.prov = o.prov; state.lastFindingId = o.lastFindingId; state.seq = o.seq;
    if (state.selectedId && !state.record.findings.some(f => f.id === state.selectedId)) state.selectedId = null;
  }
  function pushUndo(snap) { state.undo.push(snap); if (state.undo.length > 100) state.undo.shift(); state.redo.length = 0; }
  /* The sentences of one entry come off together: one Undo for one Enter. */
  function pushStep(snap) { if (state.step && state.stepAt === state.step + ':' + state.undo.length) { state.redo.length = 0; return; } pushUndo(snap); state.stepAt = state.step + ':' + state.undo.length; }
  store.newStep = function () { state.step = (state.step || 0) + 1; };
  store.checkpoint = function () { pushUndo(snapshot()); };
  store.undo = function () {
    if (!state.undo.length) return false;
    state.redo.push(snapshot());
    restore(state.undo.pop());
    persist(); emit({ record: true, undo: true });
    return true;
  };
  store.redo = function () {
    if (!state.redo.length) return false;
    state.undo.push(snapshot());
    restore(state.redo.pop());
    persist(); emit({ record: true, undo: true });
    return true;
  };

  /* ── Applying actions ───────────────────────────────────────────────────── */
  const EMPTY_LOC = { clock: null, clockFrom: null, clockTo: null, full: false, zone: null, r: null, at: null, ref: null, quadrant: null };
  const eyeLabel = eye => (eye === 'OD' ? 'Right eye' : eye === 'OS' ? 'Left eye' : eye === 'OU' ? 'Both eyes' : '');
  const sectionLabel = { fundus: 'Posterior segment', anterior: 'Anterior segment', exam: 'Examination', history: 'History' };

  function fieldLabel(path) {
    if (CH.fields[path]) return CH.fields[path].label;
    const m = path.match(/^(rx\.\w+)\.(\w+)$/);
    if (m && CH.fields[m[1]]) return CH.fields[m[1]].label + ' ' + m[2];
    return path;
  }
  store.fieldLabel = fieldLabel;

  function sameLoc(a, b) {
    return a.clock === b.clock && a.clockFrom === b.clockFrom && a.clockTo === b.clockTo && !!a.full === !!b.full && a.zone === b.zone && a.at === b.at && JSON.stringify(a.ref || null) === JSON.stringify(b.ref || null);
  }

  function addFinding(src, how) {
    const def = CH.lesions[src.type];
    if (!def || (src.eye !== 'OD' && src.eye !== 'OS')) return { kind: 'unparsed', label: src.text || src.type };
    const f = {
      id: null, eye: src.eye, chart: def.chart, type: src.type,
      loc: Object.assign({}, EMPTY_LOC, src.loc || {}),
      size: src.size ? { w: src.size.w, h: src.size.h == null ? null : src.size.h, unit: src.size.unit || (def.chart === 'fundus' ? 'DD' : 'mm'), microns: src.size.microns } : null,
      attrs: Object.assign({}, src.attrs || {}),
      called: src.called || null, note: src.note || '', text: src.text || '', how: how || 'voice',
    };
    if (f.loc.near) {   // "barrier laser around the tear": take the place of the latest matching finding in this eye
      const near = f.loc.near;
      delete f.loc.near;
      const target = state.record.findings.slice().reverse().find(x => x.eye === f.eye && (near.types || []).indexOf(x.type) >= 0) ||
        state.record.findings.slice().reverse().find(x => x.eye === f.eye && near.cat && (CH.lesions[x.type] || {}).cat === near.cat);
      if (target) ['clock', 'clockFrom', 'clockTo', 'full', 'zone', 'r', 'at', 'ref', 'quadrant'].forEach(k => { f.loc[k] = target.loc[k] == null ? f.loc[k] : JSON.parse(JSON.stringify(target.loc[k])); });
    }
    const dup = state.record.findings.find(x => x.eye === f.eye && x.type === f.type && sameLoc(x.loc, f.loc));
    if (dup) {
      dup.called = f.called;
      if (f.size) dup.size = f.size;
      CH.summary.addAttrs(dup.attrs, f.attrs);
      if (f.note && dup.note.indexOf(f.note) < 0) dup.note = (dup.note ? dup.note + ', ' : '') + f.note;
      state.lastFindingId = dup.id;
      return findingResult(dup, 'Updated');
    }
    f.id = 'f' + (++state.seq);
    state.record.findings.push(f);
    state.lastFindingId = f.id;
    return findingResult(f);
  }
  function findingResult(f, prefix) {
    const g = CH.geo.resolve(f, pupilRadius(f.eye));
    return { kind: 'finding', ok: true, id: f.id, eye: f.eye, chart: f.chart, finding: clone(f), placed: g.placed, assumed: g.assumed || [], label: (prefix ? prefix + ': ' : '') + CH.summary.describe(f) };
  }
  function pupilRadius(eye) {
    const s = state.record.eyes[eye] && state.record.eyes[eye].pupil.size;
    const n = parseFloat(s);
    return isFinite(n) && n > 0 ? Math.min(4.5, Math.max(0.5, n / 2)) : undefined;
  }
  store.pupilRadius = pupilRadius;

  function setField(eye, path, value, mode, text, how) {
    const fd = CH.fields[path];
    const scopeEye = eye === 'OD' || eye === 'OS';
    const target = scopeEye ? state.record.eyes[eye] : state.record;
    const probe = scopeEye ? schema.emptyEye() : schema.emptyRecord();
    if (typeof schema.get(probe, path) !== 'string') return { kind: 'unparsed', label: text || path };
    value = String(value == null ? '' : value).trim();
    let next = value;
    if (mode === 'append') {
      const cur = schema.get(target, path) || '';
      const sep = path === 'assessment' || path === 'plan' ? '\n' : '; ';
      next = !cur ? value : cur.toLowerCase().indexOf(value.toLowerCase()) >= 0 ? cur : cur + sep + value;
    }
    schema.set(target, path, next);
    state.prov[(scopeEye ? eye : 'pt') + ':' + path] = { text: text || '', how: how || 'voice' };
    const label = fieldLabel(path);
    const shown = fd && fd.type === 'yesno' ? label + ': ' + value : label + ' ' + value;
    return { kind: 'field', ok: true, eye: scopeEye ? eye : null, path, value: next, label: shown, spoken: label.toLowerCase() + ' ' + value };
  }

  function amend(patch, text) {
    const f = state.record.findings.find(x => x.id === state.lastFindingId);
    if (!f) return { kind: 'unparsed', label: text };
    if (patch.loc) {
      const loc = Object.assign({}, patch.loc);
      // words that depend on the eye ("nasally", "superior half", "temporal to the disc") resolve against this finding's eye
      if (loc.half) {
        const c = CH.geo.quadrantClock(f.eye, loc.half);
        loc.clockFrom = CH.geo.normClock(c - 3); loc.clockTo = CH.geo.normClock(c + 3); loc.quadrant = loc.half;
      }
      delete loc.half;
      if (loc.quadrant && loc.clock == null && loc.clockFrom == null && !loc.full) loc.clock = CH.geo.quadrantClock(f.eye, loc.quadrant);
      if (loc.ref && loc.ref.dirQ) { loc.ref = Object.assign({}, loc.ref, { dir: CH.geo.quadrantClock(f.eye, loc.ref.dirQ) }); loc.refSide = loc.ref.dirQ; delete loc.ref.dirQ; }
      if (patch.zones) loc.zone = (f.chart === 'anterior' ? patch.zones.a : patch.zones.f) || null;
      if (loc.clock != null) { f.loc.clockFrom = null; f.loc.clockTo = null; f.loc.full = false; }
      if (loc.clockFrom != null || loc.full) f.loc.clock = null;
      Object.keys(loc).forEach(k => { const v = loc[k]; if (v !== null && v !== undefined && v !== false) f.loc[k] = v; });
      if (loc.clock != null || loc.zone || loc.ref || loc.at) f.loc.r = loc.r != null ? loc.r : null;
      if (loc.clock != null && loc.quadrant == null) f.loc.quadrant = null;
    }
    if (patch.size) f.size = { w: patch.size.w, h: patch.size.h == null ? null : patch.size.h, unit: patch.size.unit };
    if (patch.attrs) CH.summary.addAttrs(f.attrs, patch.attrs);
    if (patch.note) f.note = (f.note ? f.note + ', ' : '') + patch.note;
    return findingResult(f, 'Updated');
  }

  function update(action) {
    const m = action.match || {};
    const eyes = action.eye === 'OD' || action.eye === 'OS' ? [action.eye] : ['OD', 'OS'];
    const hits = state.record.findings.filter(f => eyes.indexOf(f.eye) >= 0 && (m.cat ? (CH.lesions[f.type] || {}).cat === m.cat : (m.types || []).indexOf(f.type) >= 0));
    if (!hits.length) return { kind: 'unparsed', label: action.text + ' (nothing on the chart to update)' };
    hits.forEach(f => { CH.summary.addAttrs(f.attrs, action.set); });
    const st = action.set && action.set.says ? action.set.says.join(', ') : action.set && action.set.status && CH.statuses[action.set.status] ? CH.statuses[action.set.status].label : 'updated';
    const what = hits.length === 1 ? CH.lesions[hits[0].type].label + ' ' + hits[0].eye : hits.length + ' findings';
    return { kind: 'update', ok: true, ids: hits.map(f => f.id), label: what + ' marked ' + st };
  }

  function command(action, sideEffects) {
    const name = action.name;
    const def = CH.commands[name];
    if (name === 'clear_drawing') {
      if (store.drawOnly && !/\b(?:right|left|od|os)\b/i.test(action.text || '')) {   // the drawing is the whole page here
        state.record.findings = []; state.record.undrawn = []; state.record.eyes = schema.emptyRecord().eyes;
        return { kind: 'command', ok: true, name, label: 'Cleared' };
      }
      const eye = state.ctx.eye === 'OD' || state.ctx.eye === 'OS' ? state.ctx.eye : null;
      const chart = state.ctx.section === 'anterior' ? 'anterior' : state.ctx.section === 'fundus' ? 'fundus' : null;
      const before = state.record.findings.length;
      state.record.findings = state.record.findings.filter(f => (eye && f.eye !== eye) || (chart && f.chart !== chart));
      state.record.undrawn = (state.record.undrawn || []).filter(f => (eye && f.eye !== eye) || (chart && f.chart !== chart));
      return { kind: 'command', ok: true, name, label: 'Cleared ' + (before - state.record.findings.length) + ' drawn findings' + (eye ? ' ' + eye : '') };
    }
    if (name === 'switch_eye') {
      const to = state.ctx.eye === 'OD' ? 'OS' : 'OD';
      return { kind: 'context', ok: true, switchTo: to, label: eyeLabel(to) };
    }
    sideEffects.push(name);
    return { kind: 'command', ok: true, name, label: def ? def.label : name };
  }

  /* As a drawing tool, the only measurements kept are the ones the drawing shows: the cup in the disc, and the pupil. */
  const DRAWN_FIELDS = ['fundus.cdr', 'pupil.size'];
  /** Would this sentence change the drawing, or say which eye? (the demo skips the rest) */
  store.draws = function (text) {
    const en = store.ingest(text, { dry: true });
    return !!en && en.results.some(r => r.kind === 'finding' || r.kind === 'update' || r.kind === 'context' || r.kind === 'field');
  };
  /* One thing typed or said can be several call-outs: they share a batch number, so the screen can answer for all of them. */
  store.newBatch = function () { state.batch = (state.batch || 0) + 1; };
  /** The demo draws over the page without being saved, and hands back what was there. */
  store.beginDemo = function () {
    const had = store.hasDrawing();
    const mine = { snap: had ? snapshot() : null, undo: state.undo.slice() };
    state.demoOn = true;
    return mine;
  };
  store.endDemo = function (mine) {
    state.demoOn = false;
    if (!mine.snap) return false;
    state.undo = mine.undo.concat([mine.snap]); state.redo = [];
    emit({ record: true });
    return true;
  };
  /** Anything on the page: a finding, a line beside the drawing, or a cup drawn in the disc. */
  store.hasDrawing = () => !!(state.record.findings.length || (state.record.undrawn || []).length || ['OD', 'OS'].some(e => DRAWN_FIELDS.some(p => schema.get(state.record.eyes[e], p))));
  store.clearDrawing = function () {
    if (!store.hasDrawing()) return;
    pushUndo(snapshot());
    const eyes = schema.emptyRecord().eyes;
    state.record.findings = []; state.record.undrawn = []; state.record.eyes = eyes;
    state.selectedId = null; state.lastFindingId = null; state.log = [];
    persist(); emit({ record: true, log: true });
  };

  /**
   * One utterance in, one log entry out.
   * opts: { source: 'voice'|'typed'|'demo'|'macro-test', dry: boolean }
   * dry runs parse and describe without touching the record (macro testing).
   */
  store.ingest = function (text, opts) {
    opts = opts || {};
    const heard = String(text == null ? '' : text).trim();
    if (!heard || !CH.parser || typeof CH.parser.parse !== 'function') return null;
    const exp = CH.macros.expand(heard, state.profile);
    // "no, 11", "sorry, 11 o'clock": the last finding, moved
    const slip = /^(?:(?:no|nope|sorry|wait|oops|actually|correction|i mean(?:t)?|rather|make (?:that|it))[\s,]+)+(?:at\s+)?((?:1[0-2]|[1-9])(?::[0-5]\d)?)(?:\s*o'?\s?clock)?[\s.]*$/i.exec(exp.text);
    if (slip && state.lastFindingId) exp.text = 'at ' + slip[1] + " o'clock";
    const parsed = CH.parser.parse(exp.text, state.ctx);
    const actions = CH.summary.joinNegatives(parsed.actions || []);

    const entry = { id: 'u' + (++state.logSeq), batch: state.batch, heard, text: exp.text !== heard ? exp.text : '', macros: exp.used, corrected: exp.corrected, source: opts.source || 'typed', results: [], effects: [] };

    const cmd = actions.find(a => a.kind === 'command' && (a.name === 'undo' || a.name === 'redo'));
    if (cmd && !opts.dry) {
      const ok = cmd.name === 'undo' ? store.undo() : store.redo();
      entry.results.push({ kind: 'command', ok, name: cmd.name, label: ok ? CH.commands[cmd.name].label : 'Nothing to ' + cmd.name });
      state.log.push(entry); state.stats.utterances++;
      persist(); emit({ record: true, log: true, entry });
      return entry;
    }

    // "same in the left eye", "that's the left eye", "clear the right eye": carried out on the findings of the entry before
    const move = /^(copyto|copyall|swapto|cleareye)_(right|left|other)$/i.exec(heard);
    if (move && !opts.dry) return moveEye(entry, move[1].toLowerCase(), move[2].toLowerCase());
    // "delete the first one": counted in the order they were drawn
    const nth = /^\s*(?:please\s+)?(?:remove|delete|erase|take (?:out|away)|get rid of)\s+(?:the\s+)?(first|second|third|1st|2nd|3rd|last)(?:\s+(?:one|finding))?[.\s]*$/i.exec(exp.text);
    if (nth && !opts.dry) {
      const all = state.record.findings, i = /^last/i.test(nth[1]) ? all.length - 1 : { f: 0, s: 1, t: 2, 1: 0, 2: 1, 3: 2 }[nth[1][0].toLowerCase()], hit = all[i];
      if (hit) { pushUndo(snapshot()); all.splice(i, 1); if (state.lastFindingId === hit.id) state.lastFindingId = null; }
      entry.results.push({ kind: 'command', ok: !!hit, name: 'remove', label: hit ? 'Removed: ' + hit.eye + ' ' + CH.summary.describe(hit) : 'Nothing to remove' });
      state.log.push(entry); state.stats.utterances++;
      persist(); emit({ record: !!hit, log: true, entry });
      return entry;
    }

    // "remove the lattice" takes the newest one off, in the eye being drawn when there is one
    const off = /^\s*(?:please\s+)?(?:(?:in\s+the\s+)?(right|left)\s+eye,?\s+)?(?:remove|delete|erase|take (?:out|away)|get rid of)\s+(?:the\s+|that\s+)?(?!possible\b|suspected\b)(.+?)[.\s]*$/i.exec(exp.text);
    if (off && !opts.dry) {
      const types = /^(?:tear|break)s?$/i.test(off[2]) ? ['horseshoe_tear', 'giant_tear', 'operculated_hole', 'atrophic_hole'] : CH.parser.parse(off[2], { eye: 'OD', section: null, capture: null }).actions.filter(a => a.kind === 'finding' && a.finding).map(a => a.finding.type);
      const eye = off[1] ? (/^r/i.test(off[1]) ? 'OD' : 'OS') : state.ctx.eye;
      const hit = types.length ? state.record.findings.slice().reverse().find(f => types.indexOf(f.type) >= 0 && ((eye !== 'OD' && eye !== 'OS') || f.eye === eye)) : null;
      if (types.length) {
        if (hit) { pushUndo(snapshot()); state.record.findings.splice(state.record.findings.indexOf(hit), 1); if (state.lastFindingId === hit.id) state.lastFindingId = null; }
        entry.results.push({ kind: 'command', ok: !!hit, name: 'remove', label: hit ? 'Removed: ' + hit.eye + ' ' + CH.summary.describe(hit) : 'Nothing to remove' });
        state.log.push(entry); state.stats.utterances++;
        persist(); emit({ record: !!hit, log: true, entry });
        return entry;
      }
    }

    const before = snapshot();
    const how = exp.used.length ? 'macro' : entry.source;
    // "two tears at 10 and 2" is two tears, not two at each hour
    const same = a => actions.filter(b => b.kind === 'finding' && b.finding && b.finding.type === a.finding.type && b.finding.eye === a.finding.eye).length;
    actions.forEach(a => { if (a.kind === 'finding' && a.finding && a.finding.attrs && a.finding.attrs.count && same(a) > 1) a.finding = Object.assign({}, a.finding, { attrs: Object.assign({}, a.finding.attrs, { count: undefined }) }); });
    CH.summary.sharePlace(actions.filter(a => a.kind === 'finding' && a.finding && a.finding.loc && !a.finding.loc.near).map(a => a.finding));
    // "make it a hole", "actually a hole": the last finding gets another name and stays where it is
    const FIXED = /^\s*(?:(?:no|sorry|wait)[\s,]+)*(?:(?:make|change|call)\s+(?:it|that)(?:\s+(?:in)?to)?|(?:(?:it|that)(?:'s|\s+is)\s+)?actually)\s+(?:an?\s+)/i;
    const lastOne = () => state.record.findings.find(x => x.id === state.lastFindingId);
    const renamed = a => { const l = a.finding.loc || {}, f = lastOne(); return FIXED.test(exp.text) && f && f.chart === a.finding.chart && actions.filter(b => b.kind === 'finding').length === 1 && l.clock == null && l.clockFrom == null && !l.quadrant && !l.full; };
    const rename = a => { const f = lastOne(); f.type = a.finding.type; f.called = a.finding.called; return { kind: 'update', ok: true, id: f.id, eye: f.eye, label: CH.summary.describe(f) }; };
    const said = [];   // words with no mark, to list beside the drawing
    actions.forEach(a => {
      let r = null;
      if (a.kind === 'context') {
        const bits = [];
        if (a.eye) bits.push(eyeLabel(a.eye));
        if (a.section) bits.push(sectionLabel[a.section] || a.section);
        if (bits.length) r = { kind: 'context', ok: true, label: bits.join(' · ') };
      } else if (a.kind === 'finding' && a.finding && renamed(a)) r = rename(a);
      else if (a.kind === 'finding' && a.finding) r = addFinding(Object.assign({ text: a.text }, a.finding), how);
      else if (a.kind === 'field' && store.drawOnly && DRAWN_FIELDS.indexOf(a.path) < 0) {
        const w = a.eye === 'OD' || a.eye === 'OS' ? CH.summary.fieldText(a.path, a.value, a.text) : null;
        if (w) said.push({ eye: a.eye, name: w.text.toLowerCase(), text: w.text, chart: w.chart, ruledOut: w.plain });
        else r = { kind: 'unparsed', why: 'charting', label: a.text || a.value };
      }
      else if (a.kind === 'field') r = setField(a.eye, a.path, a.value, a.mode, a.text, how);
      else if (a.kind === 'amend') {
        // "OD tear at 11. OS flat": the other eye was named, so this is not about the last finding
        const named = actions.filter(x => x.kind === 'context' && x.eye).map(x => x.eye).pop(), f = state.record.findings.find(x => x.id === state.lastFindingId);
        r = named && named !== 'OU' && f && f.eye !== named ? { kind: 'unparsed', why: a.patch && a.patch.loc ? null : 'charting', label: a.text } : amend(a.patch || {}, a.text);
      }
      else if (a.kind === 'update') r = update(a);
      else if (a.kind === 'command') r = command(a, entry.effects);
      else if (a.kind === 'unparsed' && a.text) r = { kind: 'unparsed', label: a.text, why: a.why || null };
      if (r) entry.results.push(r);
    });
    // a finding with no mark on the diagram still goes in the note
    if (!parsed.ctx || !parsed.ctx.capture) {
      state.record.undrawn = state.record.undrawn || [];
      const eyeNow = (parsed.ctx && parsed.ctx.eye) || state.ctx.eye, had = state.record.undrawn.length;
      const un = CH.summary.undrawn(state.record.undrawn, exp.text, eyeNow).concat(CH.summary.suspected(state.record.undrawn, exp.text, state.ctx.eye || eyeNow));
      if (un.length) {
        entry.results = entry.results.filter(r => r.kind !== 'unparsed' || r.why === 'eye' || !un.some(x => { const l = String(r.label).toLowerCase(); return l.indexOf(x.name) >= 0 || (l.length > 3 && x.text.toLowerCase().indexOf(l) >= 0); }));
        un.forEach(x => entry.results.push(state.record.undrawn.length >= had ? { kind: 'undrawn', ok: true, eye: x.eye, label: CH.summary.undrawnLine(x) } : { kind: 'command', ok: true, name: 'undrawn', label: 'Removed: ' + x.text }));
      }
    }
    said.forEach(x => {
      if (state.record.undrawn.some(y => y.eye === x.eye && y.name === x.name)) return;
      state.record.undrawn.push(x);
      entry.results.push({ kind: 'undrawn', ok: true, eye: x.eye, label: CH.summary.undrawnLine(x) });
    });
    // "flat and attached", "normal": a normal exam is not something that was missed
    if (entry.results.length > 1) entry.results = entry.results.filter(r => r.kind !== 'unparsed' || r.why || !CH.summary.fine(r.label));
    if (!entry.results.length) entry.results.push({ kind: 'unparsed', label: heard });

    const after = snapshot();
    const changed = after !== before;
    if (opts.dry) { restore(before); return entry; }

    state.ctx = Object.assign({ eye: null, section: null, capture: null }, parsed.ctx || {});
    const sw = entry.results.find(r => r.switchTo);
    if (sw) { state.ctx.eye = sw.switchTo; state.ctx.capture = null; }
    if (changed) pushStep(before);
    const items = entry.results.filter(r => r.ok && (r.kind === 'finding' || r.kind === 'field' || r.kind === 'update')).length;
    state.stats.utterances++;
    if (entry.source === 'voice') state.stats.items += items;
    state.log.push(entry);
    if (state.log.length > 400) state.log.splice(0, state.log.length - 400);
    persist();
    emit({ record: true, log: true, entry });
    return entry;
  };

  function moveEye(entry, how, to) {
    const before = snapshot(), all = state.record.findings;
    const prev = state.log.slice().reverse().find(e => e.results.some(r => r.kind === 'finding' && r.ok));
    const ids = how === 'cleareye' || !prev ? [] : prev.results.filter(r => r.kind === 'finding' && r.ok).map(r => r.id);
    let last = all.filter(f => ids.indexOf(f.id) >= 0);
    const eye = to === 'other' ? (last.length && last[0].eye === 'OD' ? 'OS' : 'OD') : to === 'right' ? 'OD' : 'OS';
    if (how === 'copyall') last = all.filter(f => f.eye !== eye);   // "left eye the same": everything in the other eye
    entry.heard = how === 'copyto' || how === 'copyall' ? 'the same in the ' + eyeLabel(eye).toLowerCase() : how === 'swapto' ? 'that is the ' + eyeLabel(eye).toLowerCase() : 'clear the ' + eyeLabel(eye).toLowerCase();
    if (how === 'cleareye') {
      state.record.findings = all.filter(f => f.eye !== eye); state.record.undrawn = (state.record.undrawn || []).filter(u => u.eye !== eye);
      entry.results.push({ kind: 'command', ok: true, name: 'clear_drawing', label: 'Cleared the ' + eyeLabel(eye).toLowerCase() });
    } else {
      last.filter(f => f.eye !== eye).forEach(f => {
        // a place given as a side of the eye ("nasal") turns over with it, a clock hour stays as it was said
        const c = clone(f); c.eye = eye;
        CH.geo.turn(c.loc, f.eye, eye);
        if (how === 'swapto') state.record.findings.splice(state.record.findings.indexOf(f), 1);
        entry.results.push(addFinding(c, f.how));
      });
      if (how === 'copyall') (state.record.undrawn || []).filter(u => u.eye !== eye).forEach(u => {
        if (state.record.undrawn.some(x => x.eye === eye && x.name === u.name)) return;
        const c = Object.assign({}, u, { eye }); state.record.undrawn.push(c);
        entry.results.push({ kind: 'undrawn', ok: true, eye, label: CH.summary.undrawnLine(c) });
      });
      state.ctx = Object.assign({}, state.ctx, { eye, capture: null });
      if (!entry.results.length) entry.results.push({ kind: 'unparsed', label: entry.heard + ' (nothing to copy)' });
    }
    if (snapshot() !== before) pushUndo(before);
    state.log.push(entry); state.stats.utterances++;
    persist(); emit({ record: true, log: true, entry });
    return entry;
  }

  store.removeUndrawn = function (item) {
    const i = (state.record.undrawn || []).indexOf(item);
    if (i < 0) return;
    pushUndo(snapshot());
    state.record.undrawn.splice(i, 1);
    persist(); emit({ record: true });
  };

  /** Findings named in the last thing said that came out nowhere: said back, so nothing goes without a word. */
  store.reportUnheard = function (text) {
    const last = state.log[state.log.length - 1];
    if (!last || !CH.unheard) return;
    const rs = [].concat.apply([], state.log.filter(e => e === last || (e.batch && e.batch === last.batch)).map(e => e.results));
    const gone = CH.unheard(text, rs.filter(r => r.finding).map(r => r.finding.type), rs.map(r => r.label || '').join(' ; '));
    if (!gone.length) return;
    last.results = last.results.filter(r => !(r.kind === 'unparsed' && r.label === last.heard)).concat(gone.map(label => ({ kind: 'unparsed', why: 'left', label })));
    persist(); emit({ log: true });
  };

  /** Something heard and left off the drawing on purpose. It goes in the log so it is never dropped without a word. */
  store.leaveOut = function (heard, list, source, eye, plain) {
    const entry = { id: 'u' + (++state.logSeq), batch: state.batch, heard, text: '', macros: [], corrected: [], source: source || 'typed', results: [], effects: [] };
    // a suspected finding is written in the note in the words it was said in; the rest is only logged
    const before = snapshot(), had = (state.record.undrawn = state.record.undrawn || []).length;
    const un = CH.summary.suspected(state.record.undrawn, plain || heard, eye === undefined ? state.ctx.eye : eye), added = state.record.undrawn.length >= had;
    un.forEach(x => entry.results.push(added ? { kind: 'undrawn', ok: true, eye: x.eye, label: CH.summary.undrawnLine(x) } : { kind: 'command', ok: true, name: 'undrawn', label: 'Removed: ' + x.text }));
    list.filter(h => !un.some(x => h.toLowerCase().indexOf(x.name) >= 0 || x.name.indexOf(h.toLowerCase()) >= 0)).forEach(label => entry.results.push({ kind: 'unparsed', label, why: 'held' }));
    if (un.length) pushStep(before);
    state.log.push(entry);
    persist(); emit({ record: un.length > 0, log: true, entry });
    return entry;
  };

  /* ── Edits by hand ──────────────────────────────────────────────────────── */
  store.setField = function (eye, path, value) {
    const target = eye ? state.record.eyes[eye] : state.record;
    if ((schema.get(target, path) || '') === value) return;
    pushUndo(snapshot());
    schema.set(target, path, value);
    state.prov[(eye || 'pt') + ':' + path] = { text: '', how: 'typed' };
    persist(); emit({ record: true, quiet: true });
  };
  store.setPatient = function (key, value) {
    if (key.indexOf('visit.') === 0) schema.set(state.record, key, value); else state.record.patient[key] = value;
    persist(); emit({ record: true, quiet: true });
  };
  store.setContext = function (patch) {
    state.ctx = Object.assign({}, state.ctx, patch, { capture: null });
    persist(); emit({ context: true });
  };
  /** Whether a lesion can be dragged: levels and whole-eye signs sit where convention puts them. */
  store.movable = function (f) {
    const def = CH.lesions[f.type] || {};
    return def.geom !== 'level' && def.geom !== 'global' && !f.loc.full;
  };
  store.select = function (id) { state.selectedId = id; emit({ selection: true }); };
  store.removeFinding = function (id) {
    pushUndo(snapshot());
    state.record.findings = state.record.findings.filter(f => f.id !== id);
    if (state.selectedId === id) state.selectedId = null;
    persist(); emit({ record: true });
  };
  store.setStatus = function (id, status) {
    const f = state.record.findings.find(x => x.id === id);
    if (!f) return;
    pushUndo(snapshot());
    if (status) f.attrs.status = status; else delete f.attrs.status;
    persist(); emit({ record: true });
  };
  /** Dragging a lesion: keep its shape, move its centre. Call checkpoint() once when the drag starts. */
  store.moveFinding = function (id, clock, r, final) {
    const f = state.record.findings.find(x => x.id === id);
    if (!f) return;
    if (f.loc.clockFrom != null && f.loc.clockTo != null && !f.loc.full) {
      const half = CH.geo.span(f.loc.clockFrom, f.loc.clockTo) / 2, q = h => CH.geo.normClock(Math.round(h * 4) / 4);
      f.loc.clockFrom = q(clock - half);   // on the quarter hour, the same as a spot
      f.loc.clockTo = CH.geo.normClock(f.loc.clockFrom + half * 2);
      f.loc.clock = null;
    } else f.loc.clock = Math.round(clock * 4) / 4;
    f.loc.r = r; f.loc.zone = null; f.loc.at = null; f.loc.ref = null; delete f.loc.refSide; f.loc.quadrant = null;
    f.how = 'moved';
    if (final) persist();
    emit({ record: true, drag: !final });
  };

  /* ── Whole records ──────────────────────────────────────────────────────── */
  store.replace = function (o) {
    state.record = upgrade(o.record || schema.emptyRecord());
    state.previous = o.previous ? { date: o.previous.date, record: upgrade(o.previous.record) } : null;
    state.injHistory = o.injHistory || [];
    state.demo = o.demo || null;
    state.ctx = { eye: null, section: null, capture: null };
    state.log = []; state.prov = o.prov || {}; state.undo = []; state.redo = [];
    state.selectedId = null; state.lastFindingId = null;
    state.stats = { utterances: 0, items: 0 };
    state.seq = state.record.findings.reduce((m, f) => Math.max(m, parseInt(String(f.id).slice(1), 10) || 0), 0);
    persist(); emit({ record: true, log: true, replaced: true });
  };
  store.newRecord = function (today) {
    const rec = schema.emptyRecord();
    rec.visit.date = CH.summary.fmtDate(today || new Date());
    rec.visit.examiner = state.settings.examiner || '';
    store.replace({ record: rec });
  };
  /** Start today's visit from the last one: the drawing carries forward, today's measurements start empty. */
  store.startFollowUp = function (today) {
    const prev = clone(state.record);
    const rec = schema.emptyRecord();
    rec.patient = clone(prev.patient);
    rec.history = clone(prev.history);
    rec.history.cc = ''; rec.history.hpi = '';
    rec.visit.date = CH.summary.fmtDate(today || new Date());
    rec.visit.examiner = prev.visit.examiner;
    rec.findings = clone(prev.findings).map(f => Object.assign(f, { how: 'carried' }));
    rec.undrawn = clone(prev.undrawn || []);
    ['OD', 'OS'].forEach(eye => {
      rec.eyes[eye].rx = clone(prev.eyes[eye].rx);
      rec.eyes[eye].inj.interval = prev.eyes[eye].inj.interval;
    });
    const hist = state.injHistory.slice();
    ['OD', 'OS'].forEach(eye => { const i = prev.eyes[eye].inj; if (i.drug) hist.push({ date: prev.visit.date, eye, drug: i.drug, number: i.number, interval: i.interval }); });
    store.replace({ record: rec, previous: { date: prev.visit.date, record: prev }, injHistory: hist, demo: state.demo });
  };
  store.clearAll = function () {
    try { if (root.localStorage) { root.localStorage.removeItem(KEY); } } catch (e) { /* ignore */ }
    store.newRecord();
  };
  /** The same page open twice: take up what the other one drew, so neither writes over it. */
  if (root.addEventListener) root.addEventListener('storage', e => {
    if (e.key !== KEY || state.demoOn) return;
    const o = load(KEY);
    if (!o || !o.record) return;
    pushUndo(snapshot());
    state.record = upgrade(o.record); state.log = [];
    state.seq = state.record.findings.reduce((m, f) => Math.max(m, parseInt(String(f.id).slice(1), 10) || 0), state.seq);
    if (!state.record.findings.some(f => f.id === state.selectedId)) state.selectedId = null;
    emit({ record: true, log: true });
  });
  store.resetProfile = function () { state.profile = Object.assign({ name: state.profile.name || '' }, CH.macros.starters()); store.saveProfile(); };

  if (typeof module !== 'undefined' && module.exports) module.exports = CH;
})(typeof window !== 'undefined' ? window : globalThis);
