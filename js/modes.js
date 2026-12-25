/* EyeClock: the three views. Retina shows the back of the eye, Anterior segment shows the front of the eye with the check
   after cataract surgery, Eye movements shows the nine positions of gaze. The choice is kept on this device. */
(function () {
  'use strict';
  var CH = window.CH, KEY = 'iclock.specialty', GKEY = 'iclock.gaze', SKEY = 'iclock.said';
  var MODES = [['retina', 'Retina', 'Back of the eye'], ['front', 'Anterior segment', 'Cornea, lens and cataract checks'], ['peds', 'Eye movements', 'Nine positions of gaze']];
  function get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function set(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} }
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { if (k === 'text') n.textContent = attrs[k]; else n.setAttribute(k, attrs[k]); });
    (kids || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }
  var mode = get(KEY), gazeText = get(GKEY) || '', said = get(SKEY) || '';
  if (!MODES.some(function (m) { return m[0] === mode; })) mode = null;

  /* ── the switch above the chart ── */
  var bar = el('div', { class: 'spec', role: 'radiogroup', 'aria-label': 'View' });
  MODES.forEach(function (m) {
    var b = el('button', { type: 'button', role: 'radio', 'data-mode': m[0], 'aria-checked': 'false', text: m[1] });
    b.addEventListener('click', function () { choose(m[0]); });
    bar.appendChild(b);
  });

  /* ── eye movements card ── */
  var NS = 'http://www.w3.org/2000/svg';
  var gSvg = document.createElementNS(NS, 'svg'); gSvg.setAttribute('viewBox', CH.gaze.VIEWBOX.join(' ')); gSvg.setAttribute('role', 'img'); gSvg.setAttribute('aria-label', 'Nine positions of gaze'); gSvg.id = 'gazeSvg';
  var gList = el('ol', { class: 'legend gaze-lines', id: 'gazeLines' }), gMiss = el('p', { class: 'gaze-miss', id: 'gazeMiss' });
  var gClear = el('button', { type: 'button', class: 'quiet', id: 'gazeClear', text: 'Clear' }), gSave = el('button', { type: 'button', class: 'quiet', id: 'gazeSave', text: 'Save image' });
  var gCard = el('section', { class: 'sec gaze', id: 'sec-gaze' }, [
    el('div', { class: 'sec-head' }, [el('h2', { text: 'Eye movements' }), el('span', { class: 'hint', text: 'Say the position, then the measurement: \u201cright gaze 25 ET\u201d, \u201cRIO plus 2\u201d' }), el('div', { class: 'tools' }, [gSave, gClear])]),
    el('div', { class: 'gaze-wrap' }, [gSvg, el('div', { class: 'gaze-side' }, [gList, gMiss])]),
  ]);
  function drawGaze() {
    var m = CH.gaze.parse(gazeText);
    gSvg.innerHTML = CH.gaze.svg(m);
    gList.textContent = '';
    var lines = CH.gaze.describe(m);
    lines.forEach(function (l) { gList.appendChild(el('li', { text: l })); });
    if (!lines.length) gList.appendChild(el('li', { class: 'empty', text: 'Nothing charted yet' }));
    gMiss.textContent = m.missed.length ? 'Not understood: ' + m.missed.join(' \u00b7 ') : '';
  }
  gClear.addEventListener('click', function () { gazeText = ''; set(GKEY, null); drawGaze(); });
  gSave.addEventListener('click', function () {
    var vb = CH.gaze.VIEWBOX, s = '<svg xmlns="' + NS + '" viewBox="' + vb.join(' ') + '" width="' + vb[2] * 3 + '" height="' + vb[3] * 3 + '">' + gSvg.innerHTML + '</svg>';
    var url = URL.createObjectURL(new Blob([s], { type: 'image/svg+xml' })), img = new Image();
    img.onload = function () { var c = document.createElement('canvas'); c.width = vb[2] * 3; c.height = vb[3] * 3; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      var a = document.createElement('a'); a.download = 'eyeclock-eye-movements.png'; a.href = c.toDataURL('image/png'); a.click(); };
    img.src = url;
  });

  /* ── the check after cataract surgery ── */
  var pList = el('ul', { class: 'postop-list', id: 'postopList' });
  var pCard = el('section', { class: 'sec postop', id: 'sec-postop', hidden: '' }, [el('div', { class: 'sec-head' }, [el('h2', { text: 'After cataract surgery' }), el('span', { class: 'hint', text: 'Marked only from what was said or drawn' })]), pList]);
  function drawPostop() {
    var st = CH.store && CH.store.state, fs = st && st.record ? st.record.findings.filter(function (f) { return f.chart === 'anterior'; }) : [];
    var words = CH.front.byEye(said), res = {}, eyes = [];
    ['OD', 'OS'].forEach(function (e) { res[e] = CH.postop.check(words[e], fs.filter(function (f) { return f.eye === e; })); if (res[e].relevant) eyes.push(e); });
    pCard.hidden = !(mode === 'front' && eyes.length);
    pList.textContent = '';
    if (!eyes.length) return;
    pList.appendChild(el('li', { class: 'po-head' }, [el('span', { class: 'po-k' })].concat(eyes.map(function (e) { return el('span', { class: 'po-v', text: e }); }))));
    res[eyes[0]].rows.forEach(function (r, i) {
      pList.appendChild(el('li', {}, [el('span', { class: 'po-k', text: r.label })].concat(eyes.map(function (e) { var x = res[e].rows[i]; return el('span', { class: 'po-v po-' + x.state, text: x.text }); }))));
    });
    if (eyes.some(function (e) { return res[e].noLaser; })) pList.appendChild(el('li', {}, [el('span', { class: 'po-k', text: 'Laser' })].concat(eyes.map(function (e) { return el('span', { class: 'po-v ' + (res[e].noLaser ? 'po-ok' : 'po-unsaid'), text: res[e].noLaser ? 'Not needed, as stated' : 'Not mentioned' }); }))));
  }

  /* ── choosing ── */
  var PH = { retina: "OD horseshoe tear at 11 o'clock with SRF. OS lattice from 4 to 6 o'clock.", front: 'OD post-op day one. IOL centred in the bag, no retained fragments, wound sealed. OS PCO.', peds: 'Primary 30 ET. Right gaze 25 ET. Left gaze 35 ET. RIO plus 2.' };
  function apply() {
    var m = mode || 'retina';
    document.body.setAttribute('data-mode', m);
    Array.prototype.forEach.call(bar.children, function (b) { b.setAttribute('aria-checked', String(b.getAttribute('data-mode') === m)); });
    var box = document.getElementById('typeBox'); if (box) box.placeholder = PH[m];
    drawPostop(); if (m === 'peds') drawGaze();
  }
  function choose(m) { mode = m; set(KEY, m); apply(); var d = document.getElementById('specDlg'); if (d && d.open) d.close(); }
  function picker() {
    var d = el('dialog', { id: 'specDlg', 'aria-labelledby': 'specT' }), box = el('div', { class: 'dlg spec-dlg' }, [el('h2', { id: 'specT', text: 'What do you chart' })]);
    MODES.forEach(function (m) {
      var b = el('button', { type: 'button', class: 'spec-pick', 'data-mode': m[0] }, [el('b', { text: m[1] }), el('span', { text: m[2] })]);
      b.addEventListener('click', function () { choose(m[0]); });
      box.appendChild(b);
    });
    box.appendChild(el('p', { class: 'fine', text: 'You can switch at any time above the chart' }));
    d.appendChild(box); document.body.appendChild(d);
    d.addEventListener('cancel', function () { choose('retina'); });
    try { d.showModal(); } catch (e) { choose('retina'); }
  }

  /* ── text coming in (called by the app for every call-out, typed or spoken) ── */
  CH.modes = {
    get: function () { return mode || 'retina'; },
    set: choose,
    take: function (text, source) {
      var t = String(text || '').trim(); if (!t) return false;
      if ((mode || 'retina') !== 'peds') { var laser = mode === 'front' && CH.postop.noLaser(t); said += (said ? '. ' : '') + t; if (said.length > 6000) said = said.slice(-6000); set(SKEY, said); setTimeout(drawPostop, 0); return laser; }   // "nothing requiring laser" is a statement for the check, not a laser scar to draw
      if (/^(?:scratch that|undo(?: that)?|delete that|remove that)$/i.test(t)) gazeText = gazeText.replace(/[^.]*\.?\s*$/, '').trim();
      else if (/^(?:clear|start over|erase everything|new patient)$/i.test(t)) gazeText = '';
      else gazeText += (gazeText ? ' ' : '') + t.replace(/[.]+$/, '') + '.';
      set(GKEY, gazeText); drawGaze();
      return true;
    },
  };

  function mount() {
    var view = document.getElementById('view-chart'); if (!view) return;
    view.parentNode.insertBefore(bar, view);
    var ant = document.getElementById('sec-anterior');
    if (ant && ant.parentNode) ant.parentNode.insertBefore(pCard, ant.nextSibling); else view.appendChild(pCard);
    view.insertBefore(gCard, view.firstChild);
    if (CH.store && CH.store.subscribe) CH.store.subscribe(function (s, change) {
      if (change && change.record && s.record && !s.record.findings.length && !(s.log || []).length) { said = ''; set(SKEY, null); }
      drawPostop();
    });
    // the demo exam is a retina visit: show everything while it plays
    var demo = document.getElementById('demoBtn');
    if (demo) new MutationObserver(function () { document.body.classList.toggle('demo-on', /stop/i.test(demo.textContent)); }).observe(demo, { childList: true, characterData: true, subtree: true });
    drawGaze(); apply();
    if (!mode) picker();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
})();
