/* EyeClock — the screen.
 * Builds the record sheet once, then keeps it in step with the store:
 * charts and legends are redrawn, input values are updated in place (so a
 * field being typed in is never disturbed), and whatever speech just
 * changed is flashed and scrolled into view. */
(function () {
  'use strict';
  const CH = window.CH;
  const store = CH.store, S = CH.summary, geo = CH.geo, schema = CH.schema;
  const state = store.state;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const EYES = ['OD', 'OS'];
  const SIDE = { OD: 'right eye', OS: 'left eye' };

  function el(tag, attrs) {
    const n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(k => {
      const v = attrs[k];
      if (v == null || v === false) return;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k === 'html') n.innerHTML = v;
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? '' : v);
    });
    for (let i = 2; i < arguments.length; i++) {
      const c = arguments[i];
      if (c == null || c === false) continue;
      (Array.isArray(c) ? c : [c]).forEach(x => { if (x != null && x !== false) n.appendChild(typeof x === 'string' ? document.createTextNode(x) : x); });
    }
    return n;
  }
  const svgEl = (cls, viewBox, extra) => {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('class', cls); s.setAttribute('viewBox', viewBox);
    Object.keys(extra || {}).forEach(k => s.setAttribute(k, extra[k]));
    return s;
  };

  let toastTimer = null;
  /** back, when given, is what an Undo button in the message does. */
  function toast(msg, ms, back) {
    const t = $('#toast');
    t.textContent = msg; t.hidden = false;
    if (back) t.appendChild(el('button', { type: 'button', class: 'plain', id: 'toastUndo', text: 'Undo', onclick: () => { t.hidden = true; back(); } }));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, ms || 3200);
  }

  /* ══ Record sheet ══════════════════════════════════════════════════════ */

  const TABLES = {
    fundus: ['fundus.vitreous', 'fundus.disc', 'fundus.cdr', 'fundus.macula', 'fundus.vessels', 'fundus.periphery', 'fundus.pvr', { wide: 'visit.dilation' }, { wide: 'visit.method' }, { wide: 'visit.procedure' }],
    oct: ['oct.findings', 'oct.cst', 'inj.drug', 'inj.number', 'inj.site', 'inj.note', 'inj.interval'],
    anterior: ['sle.lids', 'sle.conj', 'sle.cornea', 'sle.ac', 'sle.cells', 'sle.flare', 'sle.iris', 'sle.lens', 'sle.ns', 'sle.cortical', 'sle.psc', 'angle.vanHerick'],
    exam: ['va.sc', 'va.cc', 'va.ph', 'va.near', 'iop.value', 'iop.method', 'iop.time', 'pupil.size', 'pupil.reaction', 'pupil.rapd', 'motility', 'cvf',
      { rx: 'rx.auto', parts: ['sph', 'cyl', 'axis'] }, { rx: 'rx.manifest', parts: ['sph', 'cyl', 'axis', 'add', 'va'] }, { rx: 'rx.present', parts: ['sph', 'cyl', 'axis', 'add'] }],
  };
  const PART_LABEL = { sph: 'sphere', cyl: 'cylinder', axis: 'axis', add: 'add', va: 'vision' };

  function cell(eye, path, opts) {
    opts = opts || {};
    const label = store.fieldLabel(path) + (eye ? ', ' + SIDE[eye] : '');
    const a = { class: 'cell' + (opts.sm ? ' sm' : ''), 'data-path': path, 'data-eye': eye || '', id: 'c-' + (eye || 'pt') + '-' + path.replace(/\./g, '-'), 'aria-label': label, autocomplete: 'off', spellcheck: 'false', placeholder: opts.placeholder || '' };
    const n = opts.area ? el('textarea', Object.assign(a, { rows: opts.rows || 2 })) : el('input', Object.assign(a, { type: 'text' }));
    n.addEventListener('change', () => store.setField(eye || null, path, n.value.trim()));
    return n;
  }
  const dot = (eye, path) => el('span', { class: 'src-dot', 'data-dot': (eye || 'pt') + ':' + path, 'aria-hidden': 'true' });

  function table(rows) {
    const t = el('div', { class: 'tbl' });
    t.appendChild(el('div', { class: 'th', text: '' }));
    t.appendChild(el('div', { class: 'th od', text: 'OD · RIGHT' }));
    t.appendChild(el('div', { class: 'th os', text: 'OS · LEFT' }));
    rows.forEach(r => {
      if (typeof r === 'string') {
        t.appendChild(el('div', { class: 'lab', text: CH.fields[r].label }));
        EYES.forEach(eye => t.appendChild(el('div', null, dot(eye, r), cell(eye, r))));
      } else if (r.rx) {
        t.appendChild(el('div', { class: 'lab', text: CH.fields[r.rx].label }));
        EYES.forEach(eye => {
          const d = el('div');
          r.parts.forEach((p, i) => {
            if (p === 'axis') d.appendChild(el('span', { class: 'rxsep', text: '×' }));
            if (p === 'add') d.appendChild(el('span', { class: 'rxsep', text: 'add' }));
            if (p === 'va') d.appendChild(el('span', { class: 'rxsep', text: '→' }));
            d.appendChild(cell(eye, r.rx + '.' + p, { sm: true, placeholder: i === 0 ? 'sph' : p === 'va' ? 'VA' : p }));
          });
          t.appendChild(d);
        });
      } else if (r.wide) {
        t.appendChild(el('div', { class: 'lab', text: CH.fields[r.wide].label }));
        t.appendChild(el('div', { class: 'wide' }, dot(null, r.wide), cell(null, r.wide)));
      }
    });
    return t;
  }

  function chartCard(chart, eye) {
    const vb = CH[chart].VIEWBOX;
    const card = el('div', { class: 'chart-card', 'data-eye': eye, 'data-chart': chart },
      el('div', { class: 'chart-top' }, el('span', { class: 'eye-badge ' + eye.toLowerCase(), text: eye }), el('span', { class: 'side', text: SIDE[eye] })),
      el('div', { class: 'chart-wrap' }),
      el('ol', { class: 'legend', 'data-eye': eye, 'data-chart': chart, 'aria-label': (chart === 'fundus' ? 'Fundus' : 'Anterior segment') + ' findings, ' + SIDE[eye] }));
    const wrap = $('.chart-wrap', card);
    const svg = svgEl('chart', vb, { 'data-eye': eye, 'data-chart': chart, role: 'img', 'aria-label': (chart === 'fundus' ? 'Fundus drawing, ' : 'Anterior segment drawing, ') + SIDE[eye] });
    const ghost = svgEl('ghost', vb, { 'data-eye': eye, 'data-chart': chart, 'aria-hidden': 'true' });
    ghost.style.display = 'none';
    wrap.appendChild(svg); wrap.appendChild(ghost);
    bindChart(svg);
    return card;
  }

  function colourKey(chart) {
    const d = el('details', { class: 'key' }, el('summary', { text: 'Colour code' }));
    const g = el('div', { class: 'key-grid' });
    CH.colourCode[chart].forEach(r => g.appendChild(el('div', { class: 'key-row' }, el('i', { style: 'background:' + CH.ink[r.ink] }), el('span', { text: r.means }))));
    d.appendChild(g);
    return d;
  }

  function triState(path) {
    const fd = CH.fields[path];
    const box = el('span', { class: 'tri', 'data-path': path, role: 'group', 'aria-label': fd.label });
    ['yes', 'no'].forEach(v => box.appendChild(el('button', { type: 'button', 'data-v': v, 'aria-pressed': 'false', text: v, onclick: () => { const cur = schema.get(state.record, path); store.setField(null, path, cur === v ? '' : v); } })));
    return el('span', { class: 'yn-item' }, el('span', { text: fd.label.replace('Family: ', '') }), box);
  }

  function section(id, title, hint) {
    const s = el('section', { class: 'sec', id });
    s.appendChild(el('div', { class: 'sec-head' }, el('h2', { text: title }), hint ? el('span', { class: 'hint', text: hint }) : null, el('div', { class: 'tools' })));
    return s;
  }
  const field = (path, label, opts) => el('label', { class: 'fld' }, el('span', { text: label || CH.fields[path].label }), cell(null, path, Object.assign({ area: true }, opts || {})));

  function buildChartView() {
    const v = $('#view-chart');
    v.appendChild(el('div', { class: 'print-head' }, el('h1', { text: 'Ophthalmic record' }), el('p', { id: 'printLine' })));

    const f = section('sec-fundus', 'Posterior segment');
    $('.tools', f).appendChild(el('label', { id: 'ghostWrap', hidden: true }, el('input', { type: 'checkbox', id: 'ghostToggle', onchange: e => { ghostOn = e.target.checked; renderCharts(); } }), ' Show last visit underneath'));
    f.appendChild(el('div', { class: 'charts' }, chartCard('fundus', 'OD'), chartCard('fundus', 'OS')));
    f.appendChild(colourKey('fundus'));
    f.appendChild(table(TABLES.fundus));
    v.appendChild(f);

    const o = section('sec-oct', 'OCT and injections');
    o.appendChild(table(TABLES.oct));
    o.appendChild(el('div', { id: 'injLog' }));
    v.appendChild(o);

    const a = section('sec-anterior', 'Anterior segment');
    a.appendChild(el('div', { class: 'charts' }, chartCard('anterior', 'OD'), chartCard('anterior', 'OS')));
    a.appendChild(colourKey('anterior'));
    a.appendChild(table(TABLES.anterior));
    v.appendChild(a);

    const e = section('sec-exam', 'Vision, pressure and refraction', 'Right first, then left');
    e.appendChild(table(TABLES.exam));
    e.appendChild(el('div', { class: 'src-key' },
      el('span', null, el('i', { class: 'src-dot src-voice' }), 'spoken'), el('span', null, el('i', { class: 'src-dot src-macro' }), 'from your phrase'),
      el('span', null, el('i', { class: 'src-dot src-import' }), 'already in the chart'), el('span', null, el('i', { class: 'src-dot' }), 'typed')));
    v.appendChild(e);

    const h = section('sec-history', 'History');
    h.appendChild(el('div', { class: 'stack' }, field('history.cc', null, { rows: 1 }), el('div', { class: 'two' }, field('history.hpi'), field('history.ocular')), el('div', { class: 'two' }, field('history.meds', null, { rows: 1 }), field('history.allergies', null, { rows: 1 }))));
    const yn = el('div', { class: 'yn' });
    ['dm', 'htn'].forEach(k => yn.appendChild(triState('history.systemic.' + k)));
    h.appendChild(yn);
    h.appendChild(el('div', { class: 'stack' }, field('history.systemic.other', null, { rows: 1 })));
    v.appendChild(h);

    const p = section('sec-plan', 'Assessment and plan');
    p.appendChild(el('div', { class: 'stack' }, el('div', { class: 'two' }, field('assessment', null, { rows: 3 }), field('plan', null, { rows: 3 })), field('followUp', 'Follow-up', { rows: 1 })));
    v.appendChild(p);
  }

  /* ══ Rendering ═════════════════════════════════════════════════════════ */

  let ghostOn = true;

  function findingsFor(rec, eye, chart) { return rec.findings.filter(f => f.eye === eye && f.chart === chart); }

  function renderCharts() {
    const rec = state.record;
    $$('svg.chart').forEach(svg => {
      const eye = svg.dataset.eye, chart = svg.dataset.chart;
      const labels = {};
      findingsFor(rec, eye, chart).forEach((f, i) => { labels[f.id] = String(i + 1); });
      svg.innerHTML = CH.soft(CH[chart].svg({ eye, findings: rec.findings, exam: rec.eyes[eye], selectedId: state.selectedId, labels }), chart);
      const ghost = svg.parentNode.querySelector('svg.ghost');
      const prev = state.previous && state.previous.record;
      const show = !!(prev && ghostOn && findingsFor(prev, eye, chart).length);
      ghost.style.display = show ? '' : 'none';
      ghost.innerHTML = show ? CH.soft(CH[chart].svg({ eye, findings: prev.findings.map(x => Object.assign({}, x, { attrs: Object.assign({}, x.attrs) })), exam: prev.eyes[eye], selectedId: null, labels: {} }), chart) : '';
      svg.closest('.chart-card').classList.toggle('current', state.ctx.eye === eye || state.ctx.eye === 'OU');
    });
    const gw = $('#ghostWrap');
    gw.hidden = !state.previous;
    $('#ghostToggle').checked = ghostOn;
  }

  const FLAG = { zone: 'distance from centre assumed', clock: 'clock hour assumed', extent: 'extent assumed', percent: 'fill not stated' };
  const HOW = { carried: 'from last visit', moved: 'moved by hand', macro: 'from your phrase', demo: '', typed: '', voice: '' };

  /** Moving a finding from its line in the list: left and right go round the clock, up and down go out and in. */
  function nudge(e, f, g) {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); store.select(state.selectedId === f.id ? null : f.id); return; }
    const round = { ArrowLeft: -0.25, ArrowRight: 0.25 }[e.key] || 0, out = { ArrowUp: 0.03, ArrowDown: -0.03 }[e.key] || 0;
    if (!round && !out || !g.placed || !store.movable(f)) return;
    e.preventDefault();
    const l = f.loc, mid = l.clockFrom != null && l.clockTo != null ? l.clockFrom + CH.geo.span(l.clockFrom, l.clockTo) / 2 : g.clock != null ? g.clock : 12;
    const max = f.chart === 'fundus' ? 0.985 : CH.ANTERIOR.R_MAX;
    if (state.selectedId !== f.id) store.select(f.id);
    store.checkpoint();
    store.moveFinding(f.id, CH.geo.normClock(mid + round), Math.max(0.03, Math.min(max, (g.r || 0) + out)), true);
  }

  function renderLegends() {
    const rec = state.record;
    // the list is drawn again after every change: keep the keyboard where it was
    const at = document.activeElement && document.activeElement.closest && document.activeElement.closest('.legend li[data-id]'), back = at && document.activeElement.getAttribute('role') === 'button' ? at.dataset.id : null;
    $$('.legend').forEach(ol => {
      const eye = ol.dataset.eye, chart = ol.dataset.chart;
      const fs = findingsFor(rec, eye, chart);
      ol.innerHTML = '';
      const un = (rec.undrawn || []).filter(x => x.eye === eye && x.chart === chart);
      const cup = chart === 'fundus' && CH.drawOnly && rec.eyes[eye].fundus.cdr;
      if (!fs.length && !cup) ol.appendChild(el('li', { class: 'none', text: 'Nothing drawn' }));
      fs.forEach((f, i) => {
        const g = geo.resolve(f, store.pupilRadius(eye));
        const flags = el('div', { class: 'flags' });
        if (!g.placed) flags.appendChild(el('span', { class: 'flag', text: 'not drawn, say where' }));
        if (CH.summary.drawnAs(f)) flags.appendChild(el('span', { class: 'flag', text: CH.summary.drawnAs(f) }));
        // with no place at all there is one thing to say, and it is said above
        const guess = g.placed ? (g.assumed || []).filter(a => FLAG[a]) : [];
        guess.forEach(a => flags.appendChild(el('span', { class: 'flag' + (a === 'zone' ? ' soft' : ''), text: FLAG[a] })));
        if (HOW[f.how]) flags.appendChild(el('span', { class: 'flag src', text: HOW[f.how] }));
        const sel = el('select', { class: 'plain', 'aria-label': 'Status', onchange: e => store.setStatus(f.id, e.target.value), onclick: e => e.stopPropagation() });
        sel.appendChild(el('option', { value: '', text: 'status' }));
        Object.keys(CH.statuses).forEach(k => sel.appendChild(el('option', { value: k, text: CH.statuses[k].label, selected: f.attrs.status === k })));
        const li = el('li', { 'data-id': f.id, class: state.selectedId === f.id ? 'sel' : '', title: f.text ? 'Heard: “' + f.text + '”' : '', onclick: () => store.select(state.selectedId === f.id ? null : f.id) },
          el('span', { class: 'n', text: String(i + 1) }),
          el('div', { class: 'd', tabindex: '0', role: 'button', 'aria-pressed': String(state.selectedId === f.id), 'aria-label': S.describe(f) + (g.placed && store.movable(f) ? '. Arrow keys move it' : ''), onkeydown: e => nudge(e, f, g) }, S.describe(f), flags.childNodes.length ? flags : null),
          el('div', { class: 'acts' }, sel, el('button', { type: 'button', text: 'Remove', 'aria-label': 'Remove ' + S.describe(f), onclick: e => { e.stopPropagation(); store.removeFinding(f.id); } })));
        ol.appendChild(li);
      });
      if (cup) ol.appendChild(el('li', { class: 'undrawn' }, el('span', { class: 'n', text: '\u2013' }), el('div', { class: 'd', text: 'Cup to disc ' + cup }), el('div', { class: 'acts' }, el('button', { type: 'button', text: 'Remove', 'aria-label': 'Remove cup to disc', onclick: () => store.setField(eye, 'fundus.cdr', '') }))));
      un.forEach(x => ol.appendChild(el('li', { class: 'undrawn' }, el('span', { class: 'n', text: '\u2013' }),
        el('div', { class: 'd' }, CH.summary.undrawnLine(x).replace(/ \(not drawn\)$/, ''), el('div', { class: 'flags' }, el('span', { class: 'flag', text: CH.drawOnly ? 'not drawn' : 'in the note only' }))),
        el('div', { class: 'acts' }, el('button', { type: 'button', text: 'Remove', 'aria-label': 'Remove ' + x.text, onclick: () => store.removeUndrawn(x) })))));
    });
    if (back) { const li = document.querySelector('.legend li[data-id="' + back + '"] .d'); if (li) li.focus({ preventScroll: true }); }
  }

  function syncInputs(flash) {
    const rec = state.record;
    $$('.cell[data-path]').forEach(n => {
      const eye = n.dataset.eye;
      const v = schema.get(eye ? rec.eyes[eye] : rec, n.dataset.path) || '';
      const pv = state.prov[(eye || 'pt') + ':' + n.dataset.path];
      n.title = pv && pv.text ? 'Heard: “' + pv.text + '”' : '';
      if (n.dataset.v === v) return;
      const first = n.dataset.v === undefined;
      n.dataset.v = v;
      if (document.activeElement !== n) n.value = v;
      if (flash && !first && v) { n.classList.add('flash'); setTimeout(() => n.classList.remove('flash'), 500); }
    });
    $$('.src-dot[data-dot]').forEach(d => {
      const pv = state.prov[d.dataset.dot];
      const eye = d.dataset.dot.split(':')[0], path = d.dataset.dot.slice(eye.length + 1);
      const has = !!schema.get(eye === 'pt' ? rec : rec.eyes[eye], path);
      d.className = 'src-dot' + (has && pv ? ' src-' + (pv.how === 'demo' ? 'voice' : pv.how) : '');
      d.style.visibility = has ? 'visible' : 'hidden';
    });
    $$('.tri[data-path]').forEach(t => {
      const v = schema.get(rec, t.dataset.path) || '';
      if (flash && t.dataset.v !== undefined && t.dataset.v !== v && v) { t.classList.add('flash'); setTimeout(() => t.classList.remove('flash'), 900); }
      t.dataset.v = v;
      $$('button', t).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
    });
  }

  function chipFor(r) {
    const eyeCls = r.eye === 'OD' ? ' od' : r.eye === 'OS' ? ' os' : '';
    if (r.kind === 'finding') return el('span', { class: 'chip' + eyeCls }, el('b', { text: r.eye + ' ' }), r.label + (r.placed === false ? ' (not drawn, say where)' : ''));
    if (r.kind === 'field') return el('span', { class: 'chip' + eyeCls }, r.eye ? el('b', { text: r.eye + ' ' }) : null, r.label);
    if (r.kind === 'update') return el('span', { class: 'chip', text: r.label });
    if (r.kind === 'undrawn') return el('span', { class: 'chip' + eyeCls }, el('b', { text: r.eye + ' ' }), CH.drawOnly ? r.label : r.label.replace(' (not drawn)', ' (in the note only)'));
    if (r.kind === 'context') return el('span', { class: 'chip ctx', text: r.label });
    if (r.kind === 'command') return el('span', { class: 'chip cmd', text: r.label });
    if (r.why === 'held') return el('span', { class: 'chip miss', text: 'not drawn, unsure or not from today: ' + r.label });
    if (r.why === 'eye') return el('span', { class: 'chip miss', text: 'which eye?' });
    if (r.why === 'charting') return el('span', { class: 'chip ctx', text: r.label });
    return el('span', { class: 'chip miss', text: 'skipped: ' + r.label });
  }

  // small change of an exam, not worth a line of its own
  const SMALL = /^(?:(?:status post|ppv|vitrectomy|pt|patient|k|consistent|patent|the|and|also|noted|seen|today|normal|attached|flat|under|fill|overlying)\b|[\W\d])*$/i;
  /** Everything the last thing typed or said led to, on one line: what was drawn, what is only listed, what was not used. */
  function lastSaid() {
    const last = state.log[state.log.length - 1], batch = state.log.filter(e => e === last || (last.batch && e.batch === last.batch)), all = [].concat.apply([], batch.map(e => e.results.map(r => Object.assign({ heard: e.heard }, r))));
    const li = el('li', { class: 'latest' }), chips = el('div', { class: 'chips' }), macros = [].concat.apply([], batch.map(e => e.macros || []));
    if (macros.length) li.appendChild(el('span', { class: 'via', text: 'your phrase: ' + macros.join(', ') }));
    // as it stands now: a finding dragged since says its new place, one taken off is not listed
    const was = all.filter((r, i) => r.kind === 'finding' && !all.some((x, j) => j > i && x.kind === 'finding' && x.id && x.id === r.id)), drew = was.map(r => { const f = r.id && state.record.findings.find(x => x.id === r.id); return f ? Object.assign({}, r, { label: S.describe(f) }) : r.id ? null : r; }).filter(Boolean), other = all.filter(r => r.kind !== 'finding' && r.kind !== 'context' && r.kind !== 'unparsed'), plain = [], miss = [];
    drew.slice(0, 5).forEach(r => chips.appendChild(chipFor(r)));
    if (drew.length > 5) chips.appendChild(el('span', { class: 'chip', text: 'and ' + (drew.length - 5) + ' more' }));
    other.forEach(r => chips.appendChild(chipFor(r)));
    all.filter(r => r.kind === 'unparsed').forEach(r => {
      const t = String(r.label || r.heard).trim();
      if (r.why === 'eye') { if (!miss.some(m => m.eye)) miss.push({ eye: true, text: 'which eye?' }); } else if (r.why === 'held') miss.push({ text: 'not drawn, unsure or not from today: ' + t });
      else if (r.why === 'left') miss.push({ t, text: 'not drawn: ' + t });
      else if (r.why === 'charting') { if (plain.indexOf(t) < 0) plain.push(t); }
      else if (S.fine(t)) { if (plain.indexOf(t) < 0) plain.push(t); }
      else if (!SMALL.test(t) && !miss.some(m => m.t === t)) miss.push({ t, text: 'not understood: ' + t });
    });
    miss.forEach(m => chips.appendChild(el('span', { class: 'chip miss', text: m.text })));
    if (plain.length) chips.appendChild(el('span', { class: 'chip none', text: 'nothing to draw: ' + plain.join(', ') }));
    if (!chips.childNodes.length && was.length) return el('li', { class: 'log-empty', text: 'Nothing yet' });
    if (!chips.childNodes.length) { const ctx = all.filter(r => r.kind === 'context').pop(); chips.appendChild(el('span', { class: 'chip none', text: ctx ? ctx.label : 'nothing to draw: ' + last.heard })); }
    li.appendChild(chips);
    return li;
  }

  function renderLog() {
    const ol = $('#log');
    ol.innerHTML = '';
    if (!state.log.length) { ol.appendChild(el('li', { class: 'log-empty', text: 'Nothing yet' })); return; }
    if (CH.drawOnly) { ol.appendChild(lastSaid()); return; }
    state.log.slice(-120).forEach(en => {
      const charted = en.results.some(r => r.ok);
      const li = el('li', { class: charted ? '' : 'miss' }, el('span', { class: 'heard', text: en.heard }));
      if (en.macros && en.macros.length) li.appendChild(el('span', { class: 'via', text: 'your phrase: ' + en.macros.join(', ') }));
      const chips = el('div', { class: 'chips' });
      if (CH.drawOnly && !en.results.some(r => r.kind !== 'context' && r.why !== 'charting') && en.results.some(r => r.why === 'charting')) { li.className = 'miss'; chips.appendChild(el('span', { class: 'chip miss', text: 'nothing to draw' })); li.appendChild(chips); ol.appendChild(li); return; }
      const only = en.results.length === 1 && en.results[0].kind === 'unparsed';
      if (only) chips.appendChild(el('span', { class: 'chip miss', text: en.results[0].why === 'eye' ? 'which eye?' : en.results[0].why === 'held' ? 'not drawn, unsure or not from today' : 'skipped' }));
      else en.results.forEach(r => chips.appendChild(chipFor(r)));
      li.appendChild(chips);
      ol.appendChild(li);
    });
    ol.scrollTop = ol.scrollHeight;
  }

  function renderNow() {
    const now = $('#now');
    now.innerHTML = '';
    const c = state.ctx;
    if (c.capture && CH.fields[c.capture]) now.appendChild(el('span', { class: 'pill cap', text: 'Dictating: ' + CH.fields[c.capture].label.toLowerCase() }));
    if (c.eye === 'OD' || c.eye === 'OS') now.appendChild(el('span', { class: 'pill ' + c.eye.toLowerCase(), text: c.eye + ' · ' + SIDE[c.eye] }));
    else if (c.eye === 'OU') now.appendChild(el('span', { class: 'pill', text: 'Both eyes' }));
    else now.appendChild(el('span', { class: 'pill', text: 'Which eye?' }));
    const sec = { fundus: 'Posterior segment', anterior: 'Anterior segment', exam: 'Examination', history: 'History' }[c.section];
    if (sec && !c.capture) now.appendChild(el('span', { class: 'pill', text: sec }));
    $$('#eyeInd button').forEach(b => b.setAttribute('aria-pressed', String(c.eye === b.dataset.eye || c.eye === 'OU')));
    const map = { fundus: 'sec-fundus', anterior: 'sec-anterior', exam: 'sec-exam', history: 'sec-history' };
    $$('.sec').forEach(s => s.classList.toggle('active', !c.capture && map[c.section] === s.id));
    if (c.capture === 'assessment' || c.capture === 'plan') $('#sec-plan').classList.add('active');
  }

  function renderHeader() {
    const p = state.record.patient;
    $('#pName').textContent = p.name || 'No patient';
    $('#pMeta').textContent = [p.mrn, p.dob && 'born ' + p.dob, state.record.visit.date].filter(Boolean).join(' · ');
    $('#demoBadge').hidden = !state.demo;
    $('#printLine').textContent = [p.name, p.mrn && 'MRN ' + p.mrn, p.dob && 'DOB ' + p.dob, state.record.visit.date, state.record.visit.examiner].filter(Boolean).join('   ·   ');
    $('#undoBtn').disabled = !state.undo.length;
    $('#redoBtn').disabled = !state.redo.length;
    const st = state.stats;
    $('#stats').textContent = st.items ? st.items + ' by voice this visit' : '';
  }

  function renderInjections() {
    const box = $('#injLog');
    box.innerHTML = '';
    const rows = state.injHistory.slice();
    EYES.forEach(eye => { const i = state.record.eyes[eye].inj; if (i.drug) rows.push({ date: state.record.visit.date || 'today', eye, drug: i.drug, number: i.number, interval: i.interval, today: true }); });
    if (!rows.length) return;
    const wrap = el('div', { class: 'injlog' }, el('h3', { text: 'Injection record' }));
    const weeks = rows.map(r => { const iv = S.parseInterval(r.interval); return iv ? iv.days / 7 : 0; });
    const max = Math.max.apply(null, weeks.concat([1]));
    if (weeks.some(w => w > 0)) {
      const tr = el('div', { class: 'track', role: 'img', 'aria-label': 'Treatment interval at each injection, in weeks: ' + weeks.map(w => Math.round(w)).join(', ') });
      weeks.forEach((w, i) => tr.appendChild(el('i', { class: rows[i].today ? 'now' : '', style: 'height:' + Math.max(12, Math.round((w / max) * 100)) + '%', title: rows[i].date + ': ' + (rows[i].interval || 'interval not recorded') })));
      wrap.appendChild(tr);
    }
    const t = el('table');
    t.appendChild(el('tr', null, el('th', { text: 'Date' }), el('th', { text: 'Eye' }), el('th', { text: '#' }), el('th', { text: 'Drug' }), el('th', { text: 'Interval set' })));
    rows.forEach(r => t.appendChild(el('tr', { class: r.today ? 'today' : '' }, el('td', { text: r.date }), el('td', { text: r.eye }), el('td', { text: r.number || '' }), el('td', { text: r.drug }), el('td', { text: r.interval || '' }))));
    wrap.appendChild(t);
    box.appendChild(wrap);
  }

  function renderAll(change) {
    change = change || {};
    renderCharts();
    if (change.drag) return;
    renderLegends();
    syncInputs(!!change.entry);
    renderNow();
    renderHeader();
    renderInjections();
    if (change.log || change.replaced || (CH.drawOnly && change.record)) renderLog();
    if (!$('#view-note').hidden) renderNote();
  }

  /* ══ Dragging a lesion on the chart ════════════════════════════════════ */

  function bindChart(svg) {
    let drag = null;
    const toChart = e => {
      const pt = svg.createSVGPoint();
      pt.x = e.clientX; pt.y = e.clientY;
      const p = pt.matrixTransform(svg.getScreenCTM().inverse());
      return svg.dataset.chart === 'fundus' ? geo.fundusFromPx(p.x, p.y) : geo.anteriorFromPx(p.x, p.y);
    };
    svg.addEventListener('pointerdown', e => {
      const g = e.target.closest ? e.target.closest('.ch-f, .ch-num') : null;
      const id = g ? (g.getAttribute('data-id') || g.getAttribute('data-for')) : null;
      if (!id) { if (state.selectedId) store.select(null); return; }
      if (state.selectedId !== id) store.select(id);
      const f = state.record.findings.find(x => x.id === id);
      if (!f || !store.movable(f)) return;
      drag = { id, x: e.clientX, y: e.clientY, moved: false };
      try { svg.setPointerCapture(e.pointerId); } catch (err) { /* not capturable */ }
    });
    svg.addEventListener('pointermove', e => {
      if (!drag) return;
      if (!drag.moved) {
        if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return;
        drag.moved = true; store.checkpoint(); svg.classList.add('dragging');
      }
      const p = toChart(e);
      const max = svg.dataset.chart === 'fundus' ? 0.985 : CH.ANTERIOR.R_MAX;
      drag.last = { clock: p.clock, r: Math.min(max, p.r) };
      store.moveFinding(drag.id, drag.last.clock, drag.last.r, false);
    });
    const end = () => {
      if (drag && drag.moved && drag.last) store.moveFinding(drag.id, drag.last.clock, drag.last.r, true);
      drag = null; svg.classList.remove('dragging');
    };
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);
  }

  /* ══ Voice ═════════════════════════════════════════════════════════════ */

  let recog = null;
  let pttDown = false;
  let pttTimer = null;

  function sectionOf(r) {
    if (r.kind === 'finding') return r.chart === 'anterior' ? 'sec-anterior' : 'sec-fundus';
    if (r.kind === 'update') return 'sec-fundus';
    if (r.kind !== 'field') return null;
    const p = r.path;
    if (/^(fundus|visit)\./.test(p)) return 'sec-fundus';
    if (/^(oct|inj)\./.test(p)) return 'sec-oct';
    if (/^(sle|angle)\./.test(p)) return 'sec-anterior';
    if (/^history\./.test(p)) return 'sec-history';
    if (p === 'assessment' || p === 'plan' || p === 'followUp') return 'sec-plan';
    return 'sec-exam';
  }

  /** Tones, read-back and scrolling after an utterance has been applied. */
  function feedback(entry, opts) {
    if (!entry) return;
    opts = opts || {};
    const st = state.settings;
    const ok = entry.results.filter(r => r.ok && (r.kind === 'finding' || r.kind === 'field' || r.kind === 'update'));
    const eyeOnly = !ok.length && entry.results.some(r => r.kind === 'context');
    const undone = entry.results.some(r => r.kind === 'command' && (r.name === 'undo' || r.name === 'redo'));

    if (entry.effects.indexOf('pause') >= 0 && recog) { recog.stop(); toast('Stopped listening'); }
    if (entry.effects.indexOf('read_back') >= 0) {
      const last = state.log.slice(0, -1).reverse().find(e => e.results.some(r => r.ok && r.kind !== 'context'));
      if (last) CH.speech.say(last.results.filter(r => r.ok).slice(0, 3).map(S.speak).filter(Boolean).join('. '), recog);
    }
    if (opts.sound && st.sounds) {
      if (undone) CH.speech.tone('undo');
      else if (ok.length) CH.speech.tone('ok');
      else if (eyeOnly) CH.speech.tone('eye');
      else if (st.mode === 'ptt') CH.speech.tone('miss');
    }
    if (opts.sound && st.readBack && ok.length) CH.speech.say(ok.slice(0, 2).map(S.speak).filter(Boolean).join('. ') + (ok.length > 2 ? ', and ' + (ok.length - 2) + ' more' : ''), recog);
    if (st.follow && ok.length && !$('#view-chart').hidden) {
      if (CH.drawOnly) {
        if (entry.source !== 'voice' && entry.source !== 'demo') return;   // someone typing keeps the box in front of them
        const at = ok.find(r => r.kind === 'finding'), card = at && document.querySelector('.chart-card[data-eye="' + at.eye + '"][data-chart="' + at.chart + '"] .chart-wrap');
        if (card && window.innerWidth <= 760) card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        return;
      }
      const id = sectionOf(ok[0]);
      const target = id && document.getElementById(id);
      if (target) target.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }

  function hear(text, source) {
    if (CH.modes && CH.modes.take(text, source)) return null;
    const entry = store.ingest(text, { source });
    feedback(entry, { sound: source === 'voice' });
    return entry;
  }

  /** What was said last and has no eye yet, or ''. */
  function whichEye() {
    const now = state.log[state.log.length - 1];
    return now ? state.log.filter(e => e.batch === now.batch && e.results.some(r => r.why === 'eye')).map(e => e.heard).join('. ') : '';
  }

  /** Chart what was typed or said, and list what was left out on purpose ("possible tear", "her mother had a detachment"). */
  function hearAll(text, source, runOn) {
    if (playing && source !== 'demo') interruptDemo();
    // it had just asked which eye, and this is only an eye: the answer goes with what was asked about
    const only = CH.drawOnly && String(text).match(/^\s*(?:it'?s\s+|in\s+)?(?:the\s+)?(right(?:\s+eye)?|left(?:\s+eye)?|both(?:\s+eyes)?|OD|OS|OU)\s*[.,]?\s*$/i), asked = only && whichEye();
    if (asked) { const e = only[1].toLowerCase(); return hearAll((/^(?:r|od)/.test(e) ? 'right eye ' : /^(?:l|os)/.test(e) ? 'left eye ' : 'both eyes ') + asked, source); }
    // "OS clear all". "OS clear" on its own means nothing is wrong there
    const wipe = CH.drawOnly && String(text).match(/^\s*(right eye|left eye|OD|OS)\s*[,:]?\s*(?:clear|erase|remove|delete)\s+(?:all|everything|it\s+all)\s*\.?\s*$/i);
    if (wipe) text = 'clear the ' + (/^(?:r|od)/i.test(wipe[1]) ? 'right' : 'left') + ' eye';
    // it had just asked where, and this is only an hour or two
    const hrs = CH.drawOnly && String(text).match(/^\s*(?:it'?s\s+)?(?:at|from)?\s*((?:1[0-2]|[1-9])(?::[0-5]\d)?)(?:\s*(?:-|\u2013|to)\s*((?:1[0-2]|[1-9])(?::[0-5]\d)?))?\s*(?:o'?\s?clock)?\s*\.?\s*$/i);
    if (hrs) {
      const last = state.record.findings.filter(f => f.id === state.lastFindingId)[0] || state.record.findings[state.record.findings.length - 1];
      if (last && CH.geo.resolve(last).placed === false) text = hrs[2] ? 'from ' + hrs[1] + ' to ' + hrs[2] + " o'clock" : 'at ' + hrs[1] + " o'clock";
    }
    if (!runOn) { store.newBatch(); store.newStep(); }
    if (CH.modes && CH.modes.get() === 'peds') { CH.modes.take(text, source); return { parts: [], held: [] }; }
    const plan = CH.hearing.parts(text, { voice: source === 'voice', ctx: state.ctx, profile: state.profile, retina: !CH.modes || CH.modes.get() === 'retina' });
    const eye = state.ctx.eye;
    plan.parts.forEach(p => hear(p, source));
    if (plan.held.length) { const en = store.leaveOut(text, plan.held, source, eye, plan.held.said); if (!plan.parts.length) feedback(en, { sound: source === 'voice' }); }
    if (CH.drawOnly && !(state.ctx && state.ctx.capture)) store.reportUnheard(text);
    return plan;
  }

  function micUI(s) {
    const btn = $('#micBtn'), label = $('#micLabel'), note = $('#engineNote');
    const st = state.settings;
    if (!CH.speech.supported) {
      btn.classList.add('off'); btn.disabled = true; label.textContent = 'Voice needs Chrome';
      note.innerHTML = ''; note.className = 'fine engine cloud';
      note.textContent = 'Open EyeClock in Chrome to dictate. Typing works everywhere.';
      $('#interim').dataset.idle = 'Type your findings';
      return;
    }
    const listening = !!(s && s.listening);
    btn.setAttribute('aria-pressed', String(listening));
    label.textContent = listening ? 'Listening' : st.mode === 'ptt' ? 'Hold Space to talk' : 'Dictate';
    $('#interim').dataset.idle = listening ? 'Listening…' : st.mode === 'ptt' ? 'Hold Space and speak' : 'Mic off';
    note.className = 'fine engine cloud';
    note.textContent = 'Audio goes to Google to become text. Made-up patients only.';
    if (s && s.error) {
      const msg = { 'not-allowed': 'The microphone was blocked. Allow it for this page in the address bar, then try again.', 'service-not-allowed': 'Speech recognition is not allowed in this browser window.', 'audio-capture': 'No microphone was found.', network: 'The speech service could not be reached.' }[s.error];
      if (msg) toast(msg, 6000);
    }
  }

  function setupVoice() {
    recog = CH.speech.create({
      onInterim: t => { $('#interim').textContent = t; },
      onFinal: (t, alts) => { $('#interim').textContent = ''; hearAll(CH.hearing.pick(alts, { ctx: state.ctx, profile: state.profile, retina: !CH.modes || CH.modes.get() === 'retina' }) || t, 'voice'); },
      onState: micUI,
    });
    micUI(null);

    $('#micBtn').addEventListener('click', () => {
      if (!CH.speech.supported) return;
      if (state.settings.mode === 'ptt') { toast('Hold Space while you speak'); return; }
      if (recog.wants()) recog.stop(); else recog.start();
    });

    const typing = t => t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    document.addEventListener('keydown', e => {
      if (typing(e.target)) return;
      if (e.code === 'Space' && state.settings.mode === 'ptt' && CH.speech.supported) {
        e.preventDefault();
        if (!pttDown) { pttDown = true; clearTimeout(pttTimer); recog.start(); }
      } else if (e.key === 'Escape') store.select(null);
      else if ((e.key === 'Delete' || e.key === 'Backspace') && state.selectedId) { e.preventDefault(); store.removeFinding(state.selectedId); }
      else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) store.redo(); else store.undo(); }
    });
    document.addEventListener('keyup', e => {
      if (e.code === 'Space' && pttDown) { pttDown = false; pttTimer = setTimeout(() => recog.stop(), 450); }
    });

    $('#typeForm').addEventListener('submit', e => {
      e.preventDefault();
      const box = $('#typeBox');
      if (!box.value.trim()) return;
      const typed = box.value, parts = hearAll(typed, 'typed', midway).parts;
      midway = false; box.value = '';
      // nothing in it was understood: leave the words there to be put right
      const now = state.log[state.log.length - 1], rs = now ? [].concat.apply([], state.log.filter(x => x.batch === now.batch).map(x => x.results)) : [];
      if (CH.drawOnly && now && CH.modes.get() !== 'peds' && rs.length && rs.every(r => r.kind === 'context' || r.kind === 'unparsed' && r.why !== 'charting' && r.why !== 'held') && rs.some(r => r.kind === 'unparsed')) { box.value = typed; box.select(); }
      const hint = $('#typeHint');
      if (hint) hint.textContent = 'Read ' + parts.length + (parts.length === 1 ? ' line' : ' lines') + ' at ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) + '';
    });
    // chart each finding as its sentence is finished, so the words and the drawing keep pace with each other
    // sentences read this way are one entry until Enter, so what was not understood in the first is still on screen after the second
    let midway = false;
    // half a sentence survives a reload
    const DRAFT = 'iclock.draft', keepDraft = () => { try { sessionStorage.setItem(DRAFT, $('#typeBox').value); } catch (e) { /* not kept */ } };
    try { $('#typeBox').value = sessionStorage.getItem(DRAFT) || ''; } catch (e) { /* nothing kept */ }
    window.addEventListener('pagehide', keepDraft);
    $('#typeBox').addEventListener('input', () => {
      // a sentence is finished when its period or semicolon is followed by a space, or by a new line ("0.3" is not an end)
      const box = $('#typeBox'), m = box.value.match(/^([\s\S]*(?:[.;]\s|\n))([^\n]*)$/);
      if (!m || !m[1].replace(/[.;\s]/g, '') || /\b(?:vs|approx|sup|inf|temp|nas|assoc|bilat|mod|hem|vit|dr)\.\s$/i.test(m[1])) return;
      hearAll(m[1], 'typed', midway); midway = true;
      box.value = m[2].replace(/^\s+/, '');
      const hint = $('#typeHint'); if (hint) hint.textContent = 'Press Enter to draw';
    });
    $('#typeBox').addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#typeForm').requestSubmit(); }
    });
    $('#undoBtn').addEventListener('click', () => store.undo());
    $('#redoBtn').addEventListener('click', () => store.redo());
    $$('#eyeInd button').forEach(b => b.addEventListener('click', () => {
      const asked = CH.drawOnly && !$('#typeBox').value.trim() && whichEye();
      store.setContext({ eye: b.dataset.eye });
      if (asked) { hearAll(asked, 'typed'); return; }
      // it had just asked which eye: that is the answer
      const now = state.log[state.log.length - 1];
      if (CH.drawOnly && $('#typeBox').value.trim() && now && now.results.some(r => r.why === 'eye')) $('#typeForm').requestSubmit();
    }));

    const st = state.settings;
    $('#modeHands').checked = st.mode !== 'ptt'; $('#modePtt').checked = st.mode === 'ptt';
    $('#setReadBack').checked = !!st.readBack; $('#setSounds').checked = !!st.sounds; $('#setFollow').checked = !!st.follow;
    $$('input[name="mode"]').forEach(r => r.addEventListener('change', () => { st.mode = r.value; if (recog) recog.stop(); store.saveSettings(); micUI(null); }));
    $('#setReadBack').addEventListener('change', e => { st.readBack = e.target.checked; store.saveSettings(); });
    $('#setSounds').addEventListener('change', e => { st.sounds = e.target.checked; store.saveSettings(); });
    $('#setFollow').addEventListener('change', e => { st.follow = e.target.checked; store.saveSettings(); });
  }

  /* ══ Demo playback ═════════════════════════════════════════════════════ */

  let playing = false, demoMuted = false;
  const wait = ms => new Promise(r => setTimeout(r, ms));
  // each demo line is a recorded clip; if one will not play, its caption still stays up long enough to read
  let clip = null, clipEnd = null;
  function say(text, who, src) { return Promise.all([voice(src), wait(450 + text.length * 34)]); }
  function voice(src) {
    return new Promise(res => {
      if (demoMuted || !src || typeof Audio === 'undefined') { res(); return; }
      let done = false; const end = () => { if (!done) { done = true; res(); } };
      clipEnd = end;
      try {
        clip = new Audio(src); clip.onended = end; clip.onerror = end;
        const p = clip.play(); if (p && p.catch) p.catch(end);
      } catch (e) { end(); }
      setTimeout(end, 20000);
    });
  }
  function hush() { if (clip) { try { clip.pause(); } catch (e) {} clip = null; } if (clipEnd) { clipEnd(); clipEnd = null; } }
  function caption(who, text, kind) {
    let c = $('#demoCap');
    if (!who) { if (c) c.remove(); return; }
    if (!c) {
      c = el('div', { id: 'demoCap', class: 'demo-cap', role: 'status' });
      c.innerHTML = '<span class="who"></span><span class="said"></span><span class="cap-tag"></span><button type="button" class="quiet" id="demoMute"></button><button type="button" class="quiet" id="demoStop">Stop demo</button>';
      const bar = document.querySelector('header.bar, .bar'); bar.parentNode.insertBefore(c, bar.nextSibling);
      c.querySelector('#demoStop').addEventListener('click', () => { if (playing) finishDemo(); });
      c.querySelector('#demoMute').addEventListener('click', () => { demoMuted = !demoMuted; if (demoMuted) hush(); c.querySelector('#demoMute').textContent = demoMuted ? 'Sound on' : 'Mute'; });
    }
    c.dataset.who = who; c.dataset.kind = kind;
    c.querySelector('.who').textContent = who; c.querySelector('.said').textContent = text;
    c.querySelector('.cap-tag').textContent = kind === 'talk' ? 'Skipped' : 'Drawn';
    c.querySelector('#demoMute').textContent = demoMuted ? 'Sound on' : 'Mute';
  }
  let finishDemo = null;
  /** Typing or talking during the demo ends it, and goes on with the person's own drawing. */
  function interruptDemo() {
    const had = finishDemo && finishDemo(true);
    if (!had) store.clearDrawing();
  }
  async function playDemo() {
    const btn = $('#demoBtn');
    if (playing) { finishDemo(); return; }
    playing = true; btn.textContent = 'Stop demo';
    const mine = store.beginDemo();   // whatever is on screen comes back with one Undo
    let over = false;
    finishDemo = quiet => {
      if (over) return false;
      over = true; playing = false; hush(); caption(null); $('#interim').textContent = ''; btn.textContent = 'Play demo';
      const kept = store.endDemo(mine);
      // the person's own drawing comes back by itself
      if (kept) { store.undo(); state.redo = []; renderHeader(); if (!quiet) toast('Your drawing is back'); }
      return kept;
    };
    if (CH.modes) CH.modes.set('retina');
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    showView('chart'); window.scrollTo(0, 0);
    const key = state.demo || 'tear';
    const lines = CH.demo.load(key, 'stage'), chat = (CH.demo.chat && CH.demo.chat[key]) || {};
    const interim = $('#interim');
    const at = name => 'audio/' + key + '/' + name + '.mp3?v=21';
    for (let i = 0; i < lines.length && playing && !over; i++) {
      // the talk in the room first: heard, shown, and left off the chart
      let j = 0; for (const t of (chat[i] || [])) { if (!playing || over) break; caption(t[0], t[1], 'talk'); await say(t[1], t[0], at('t' + i + '_' + j)); j++; await wait(220); }
      if (!playing || over) break;
      const line = lines[i];
      if (CH.drawOnly && !store.draws(line)) continue;
      caption('Doctor', line, 'call');
      const spoken = say(line, 'Doctor', at('c' + i));
      for (let k = 1; k <= line.length && playing && !over; k += 3) { interim.textContent = line.slice(0, k); await wait(16); }
      interim.textContent = line;
      await spoken;
      if (!playing || over) break;
      interim.textContent = '';
      hear(line, 'demo');
      await wait(500);
    }
    if (!over) finishDemo();
  }

  /* ══ Note and exports ═════════════════════════════════════════════ */

  function renderNote() { $('#noteText').textContent = S.note(state.record, { today: new Date() }); }

  function copyText(text) {
    const done = () => toast('Copied');
    const fallback = () => {
      const ta = el('textarea', { style: 'position:fixed;left:-999px;top:0' });
      ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); done(); } catch (e) { toast('Could not copy. Select the text and copy it by hand.'); }
      ta.remove();
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fallback); else fallback();
  }
  function download(name, blob) {
    const a = el('a', { href: URL.createObjectURL(blob), download: name });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  function svgToPng(svg, name) {
    const vb = svg.getAttribute('viewBox').split(/\s+/).map(Number);
    const xml = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="' + vb.join(' ') + '" width="' + vb[2] * 3 + '" height="' + vb[3] * 3 + '">' + svg.innerHTML + '</svg>';
    const img = new Image();
    img.onload = () => {
      const c = el('canvas'); c.width = vb[2] * 3; c.height = vb[3] * 3;
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      c.toBlob(b => { if (b) download(name, b); }, 'image/png');
    };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml);
  }
  function fileStem() { return (state.record.patient.mrn || 'record').replace(/[^\w-]+/g, '_') + '_' + (state.record.visit.date || '').replace(/\s+/g, '-'); }

  function setupOutputs() {
    $('#copyNote').addEventListener('click', () => copyText($('#noteText').textContent));
    $('#printBtn').addEventListener('click', () => window.print());
    $('#pngBtn').addEventListener('click', () => {
      const had = state.selectedId; if (had) store.select(null);
      $$('svg.chart').forEach((svg, i) => { if (findingsFor(state.record, svg.dataset.eye, svg.dataset.chart).length) setTimeout(() => svgToPng(svg, fileStem() + '_' + svg.dataset.chart + '_' + svg.dataset.eye + '.png'), i * 250); });
    });
    $('#jsonBtn').addEventListener('click', () => download(fileStem() + '.json', new Blob([JSON.stringify({ app: 'EyeClock', version: CH.VERSION, record: state.record, previous: state.previous, injHistory: state.injHistory }, null, 2)], { type: 'application/json' })));
  }

  /* ══ My shorthand ══════════════════════════════════════════════════════ */

  function buildMacros() {
    const v = $('#view-macros');
    v.innerHTML = '';
    const prof = state.profile;
    const save = () => store.saveProfile();
    // what the phrases were a moment ago, for the Undo in the message
    const keepProfile = () => { const was = JSON.stringify(state.profile); return () => { state.profile = JSON.parse(was); store.saveProfile(); buildMacros(); }; };

    v.appendChild(el('div', { class: 'view-head' },
      el('div', null, el('h2', { text: 'My phrases' }), el('p', { class: 'lede', text: 'Say something you already tell patients, and EyeClock fills in the findings.' })),
      el('div', { class: 'btns' },
        el('button', { type: 'button', text: 'Add a phrase', onclick: () => { prof.macros.unshift({ id: 'm' + Date.now(), name: 'New phrase', enabled: true, triggers: [], expansion: '' }); save(); buildMacros(); } }),
        el('button', { type: 'button', class: 'quiet', text: 'Save to a file', onclick: () => download('iclock-profile.json', new Blob([JSON.stringify(prof, null, 2)], { type: 'application/json' })) }),
        el('label', { class: 'quiet', style: CH.drawOnly ? 'cursor:pointer;color:var(--accent)' : 'cursor:pointer;padding:6px 12px;font-weight:600;font-size:13.5px;color:var(--accent)' }, 'Load a file', el('input', { type: 'file', accept: 'application/json,.json', class: 'sr', onchange: e => { const f = e.target.files[0]; if (!f) return; const rd = new FileReader(); rd.onload = () => { try { const o = JSON.parse(rd.result); if (!Array.isArray(o.macros)) throw new Error('not a profile'); const back = keepProfile(); state.profile = { name: o.name || '', macros: o.macros, corrections: Array.isArray(o.corrections) ? o.corrections : [] }; save(); buildMacros(); toast('Phrases loaded', 10000, back); } catch (err) { toast('That file has no EyeClock phrases in it'); } }; rd.readAsText(f); } })),
        el('button', { type: 'button', class: 'quiet', text: 'Reset', onclick: () => { const back = keepProfile(); store.resetProfile(); buildMacros(); toast('Your phrases were reset', 10000, back); } }))));

    const out = el('div', { class: 'out chips' });
    const tester = el('input', { type: 'text', id: 'testPhrase', autocomplete: 'off', spellcheck: 'false' });
    const runTest = () => {
      out.innerHTML = '';
      if (!tester.value.trim()) return;
      const en = store.ingest(tester.value, { dry: true, source: 'typed' });
      if (!en) return;
      if (en.macros.length) out.appendChild(el('span', { class: 'chip warn', text: 'your phrase: ' + en.macros.join(', ') }));
      en.results.forEach(r => out.appendChild(chipFor(r)));
    };
    tester.addEventListener('input', runTest);
    v.appendChild(el('div', { class: 'tester' }, el('label', { for: 'testPhrase' }, el('h3', { text: 'Try one' })), tester, out));

    const list = el('div', { class: 'list' });
    prof.macros.forEach((m, idx) => {
      // starter phrases that only fill in charting have no place in the drawing tool
      if (CH.drawOnly && /^m[1-7]$/.test(m.id) && !store.draws(m.expansion || '')) return;
      const name = el('input', { type: 'text', value: m.name, 'aria-label': 'Name', id: 'mn-' + m.id, onchange: e => { m.name = e.target.value; save(); } });
      const trig = el('input', { type: 'text', value: (m.triggers || []).join(', '), id: 'mt-' + m.id, spellcheck: 'false', onchange: e => { m.triggers = e.target.value.split(',').map(x => x.trim()).filter(Boolean); save(); runTest(); } });
      const exp = el('textarea', { id: 'me-' + m.id, spellcheck: 'false', onchange: e => { m.expansion = e.target.value; save(); runTest(); } });
      exp.value = m.expansion || '';
      list.appendChild(el('div', { class: 'macro' },
        el('div', { class: 'macro-top' },
          el('input', { type: 'checkbox', checked: m.enabled !== false, 'aria-label': 'Enabled', id: 'mc-' + m.id, onchange: e => { m.enabled = e.target.checked; save(); } }), name,
          el('button', { type: 'button', class: 'quiet danger', text: 'Delete', onclick: () => { const back = keepProfile(); prof.macros.splice(idx, 1); save(); buildMacros(); toast('Phrase deleted', 10000, back); } })),
        el('div', { class: 'macro-grid' },
          el('label', null, 'When I say (commas between versions, {eye} for either eye)', trig),
          el('label', null, 'Write this', exp))));
    });

    const corr = el('div');
    const drawCorr = () => {
      corr.innerHTML = '';
      prof.corrections.forEach((c, i) => corr.appendChild(el('div', { class: 'corr' },
        el('input', { type: 'text', value: c.heard, 'aria-label': 'Heard', id: 'ch-' + i, spellcheck: 'false', onchange: e => { c.heard = e.target.value; save(); } }),
        el('span', { class: 'arrow', text: '→' }),
        el('input', { type: 'text', value: c.meant, 'aria-label': 'Meant', id: 'cm-' + i, spellcheck: 'false', onchange: e => { c.meant = e.target.value; save(); } }),
        el('button', { type: 'button', class: 'quiet danger', text: '×', 'aria-label': 'Delete correction', onclick: () => { const back = keepProfile(); prof.corrections.splice(i, 1); save(); drawCorr(); toast('Correction deleted', 10000, back); } }))));
    };
    drawCorr();
    v.appendChild(el('div', { class: 'cols' }, list,
      el('details', { class: 'misheard' }, el('summary', { text: 'Misheard words' }), el('p', { class: 'fine', text: 'What it hears, then what you meant' }),
        el('div', { style: 'margin:8px 0' }, el('button', { type: 'button', text: 'Add a correction', onclick: () => { prof.corrections.unshift({ heard: '', meant: '' }); save(); drawCorr(); } })), corr)));
  }

  /* ══ What to say ═══════════════════════════════════════════════════════ */

  function buildGuide() {
    const v = $('#view-guide');
    if (v.childNodes.length) return;
    v.appendChild(el('div', { class: 'view-head' }, el('div', null, el('h2', { text: 'What to say' }), el('p', { class: 'lede', text: 'Say it the way you would to a scribe. Small talk is skipped.' }))));
    const card = (title, rows, extra) => {
      const c = el('div', { class: 'gcard' }, el('h3', { text: title }));
      if (rows) { const g = el('div', { class: 'say' }); rows.forEach(r => { g.appendChild(el('q', { text: r[0] })); g.appendChild(el('span', { text: r[1] })); }); c.appendChild(g); }
      if (extra) c.appendChild(extra);
      return c;
    };
    const g = el('div', { class: 'guide' });
    g.appendChild(card('The basics', [
      ['right eye', 'stays on this eye until you switch'],
      ["horseshoe tear at 2 o'clock, anterior to the equator, half a disc diameter", 'where it is and how big'],
      ["lattice from 10 to 12 o'clock", 'always clockwise'],
      ['retinal detachment inferiorly, macula off', 'a quadrant instead of a clock hour'],
      ["at 2 o'clock", 'adds to the last finding'],
      ['both eyes: lattice inferotemporally', 'drawn in both eyes'],
    ]));
    g.appendChild(card('Where', [
      ["at 7:30 · at 11 o'clock", 'clock hour, as you face the patient'],
      ['superotemporal · nasally · inferiorly', 'quadrants follow the eye: nasal is 3 o’clock on the right eye, 9 on the left'],
      ['posterior pole · along the arcade · mid-periphery', 'inside the equator'],
      ['at the equator · anterior to the equator · at the ora', 'the three rings of the chart'],
      ['1 disc diameter temporal to the disc', 'measured from the disc or the fovea'],
      ['2 millimetres from the limbus · central · paracentral', 'on the cornea'],
      ['360 · all four quadrants', 'all the way round'],
    ]));
    g.appendChild(card('How big, how much', [
      ['half a disc diameter · 2 disc diameters', 'fundus sizes'],
      ['2 by 3 millimetres', 'anterior segment sizes'],
      ['3 clock hours', 'extent of lattice, a tear or a detachment'],
      ['hyphema 2 millimetres', 'height of a level'],
      ['trace cells · 2 plus nuclear sclerosis', 'grades'],
      ['gas bubble 70 percent', 'how full'],
    ]));
    if (!CH.drawOnly) g.appendChild(card('Measurements', [
      ['vision 20/40 right, 20/25 left', 'right first, then left'],
      ['pinhole 20/25 · vision count fingers', ''],
      ['pressures 15 and 17 by Goldmann at 10:30', 'with method and time'],
      ['cup to disc 0.4', 'changes the cup in the drawing'],
      ['autorefraction right minus 2.50 minus 0.75 axis 180', ''],
      ['cornea clear · chamber deep and quiet · macula flat', 'name the part, then what you see'],
    ]));
    if (!CH.drawOnly) g.appendChild(card('Injections, OCT and follow-up', [
      ['Eylea right eye, injection number 8', 'drug, eye and count'],
      ['extend to 10 weeks · maintain at 8 weeks', 'treatment interval'],
      ['OCT right eye dry, left eye persistent subretinal fluid', 'what you read off the scan'],
      ['central subfield thickness 310 right 268 left', ''],
      ['procedure laser retinopexy right eye 180 spots', 'procedure note'],
      ['see you in 12 weeks', 'follow-up'],
    ]));
    if (!CH.drawOnly) g.appendChild(card('History, assessment and plan', [
      ['chief complaint flashes and floaters for three days', ''],
      ['no diabetes · history of hypertension', 'ticks the history'],
      ['assessment …', 'keeps writing until you name an eye or a heading'],
      ['plan …', 'same'],
    ]));
    g.appendChild(card('Fixing things', [
      ['scratch that', 'removes the last thing'],
      ['the tear has healed · the detachment has resolved', 'updates the drawing'],
      ['other eye', 'switches eye'],
      ['stop listening', 'turns the microphone off'],
      ['read that back', 'repeats the last entry aloud'],
    ], el('p', { class: 'fine', style: 'margin-top:8px', text: 'You can also drag a finding on the drawing, or select it in the list and use the arrow keys.' })));
    const vocab = chart => {
      const d = el('div', { class: 'vocab' });
      Object.keys(CH.lesions).map(k => CH.lesions[k]).filter(l => l.chart === chart).sort((a, b) => a.label.localeCompare(b.label)).forEach(l => d.appendChild(el('div', null, l.label + ' ', el('small', { text: l.say.slice(0, 2).filter(x => x !== l.label.toLowerCase()).join(' · ') }))));
      return d;
    };
    g.appendChild(card('Retina', null, vocab('fundus')));
    g.appendChild(card('Anterior segment', null, vocab('anterior')));
    v.appendChild(g);
  }

  /* ══ Views, patient dialog ═════════════════════════════════════════════ */

  function showView(name) {
    $$('button[data-view]').forEach(b => b.setAttribute(b.closest('.tabs') ? 'aria-selected' : 'aria-pressed', String(b.dataset.view === name)));
    if (CH.drawOnly) name = name === 'note' ? 'chart' : name === 'macros' ? 'settings' : name;
    $$('.view').forEach(v => { v.hidden = v.id !== 'view-' + name && !(CH.drawOnly && name === 'settings' && v.id === 'view-macros'); });
    if (name === 'note') renderNote();
    if (name === 'macros' || (CH.drawOnly && name === 'settings')) buildMacros();
    if (name === 'guide') buildGuide();
    if (name === 'findings') CH.buildFindings();
    document.body.setAttribute('data-view', name);
  }

  CH.showView = showView;
  CH.viewFromHash = () => { const view = (location.hash || '').replace('#', ''); return ['note', 'macros', 'guide', 'findings', 'settings'].indexOf(view) >= 0 ? view : 'chart'; };

  function setupDialog() {
    const dlg = $('#patientDlg');
    const map = { pfName: 'name', pfMrn: 'mrn', pfDob: 'dob', pfRef: 'referredBy', pfExaminer: 'visit.examiner', pfDate: 'visit.date' };
    const fill = () => Object.keys(map).forEach(id => { const k = map[id]; $('#' + id).value = k.indexOf('visit.') === 0 ? schema.get(state.record, k) || '' : state.record.patient[k] || ''; });
    $('#patientBtn').addEventListener('click', () => { fill(); if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', ''); });
    Object.keys(map).forEach(id => $('#' + id).addEventListener('change', e => {
      store.setPatient(map[id], e.target.value.trim());
      if (id === 'pfExaminer') { state.settings.examiner = e.target.value.trim(); store.saveSettings(); }
    }));
    $$('[data-load]', dlg).forEach(b => b.addEventListener('click', () => { playing = false; CH.demo.load(b.dataset.load, 'instant'); fill(); dlg.close(); showView('chart'); window.scrollTo(0, 0); }));
    $('#followUpBtn').addEventListener('click', () => { store.startFollowUp(); fill(); dlg.close(); toast('Last visit’s drawing is loaded. Say what changed.'); });
    $('#blankBtn').addEventListener('click', () => { store.newRecord(); fill(); dlg.close(); });
    $('#arImport').addEventListener('click', () => {
      const raw = $('#arPaste').value.trim();
      if (!raw) return;
      const said = 'autorefraction ' + raw.replace(/\b(r|re|od|right)\b\s*[:=]?/gi, ' right eye ').replace(/\b(l|le|os|left)\b\s*[:=]?/gi, ' left eye ');
      const en = hear(said, 'typed');
      const n = en ? en.results.filter(r => r.ok && r.kind === 'field').length : 0;
      if (n) { ['OD', 'OS'].forEach(eye => ['sph', 'cyl', 'axis'].forEach(p => { const k = eye + ':rx.auto.' + p; if (state.prov[k]) state.prov[k].how = 'import'; })); syncInputs(false); $('#arPaste').value = ''; toast('Autorefraction imported.'); }
      else toast('Could not read that. Try: R -2.50 -0.75 x 180  L -1.25 -0.50 x 90');
    });
    let armed = false;
    $('#clearBtn').addEventListener('click', e => {
      if (!armed) { armed = true; e.target.textContent = 'Click again to erase'; setTimeout(() => { armed = false; e.target.textContent = 'Erase everything'; }, 3500); return; }
      armed = false; e.target.textContent = 'Erase everything';
      store.clearAll(); fill(); dlg.close(); toast('Erased');
    });
  }

  /* ══ Start ═════════════════════════════════════════════════════════════ */

  function start() {
    buildChartView();
    store.drawOnly = !!CH.drawOnly;
    const had = store.init();
    store.subscribe((s, change) => renderAll(change));
    setupVoice();
    setupOutputs();
    setupDialog();
    $$('button[data-view]').forEach(b => b.addEventListener('click', () => { history.replaceState(null, '', b.dataset.view === 'chart' ? location.pathname + location.search : '#' + b.dataset.view); showView(b.dataset.view); }));
    $('#demoBtn').addEventListener('click', playDemo);
    if (!had && CH.drawOnly) store.newRecord();
    else if (!had) CH.demo.load('tear', 'instant');
    else renderAll({ log: true, replaced: true });
    const fromHash = () => showView(CH.viewFromHash());
    fromHash();
    window.addEventListener('hashchange', fromHash);
  }

  CH.toast = toast;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
