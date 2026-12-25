/* EyeClock as a drawing tool: one screen, two eyes, and a line to type or dictate into. The charting screens (vision, history,
   assessment, plan, the note) are switched off, not deleted: add ?charting to the address to see them. */
(function () {
  'use strict';
  var CH = window.CH;
  if (!CH.drawOnly) return;
  var $ = function (s) { return document.querySelector(s); };
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { if (k === 'text') n.textContent = attrs[k]; else n.setAttribute(k, attrs[k]); });
    (kids || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }
  function button(text, id, run) { var b = el('button', { type: 'button', id: id, text: text }); b.addEventListener('click', run); return b; }

  function start() {
    var bar = $('.bar'), form = $('#typeForm'), spec = $('.spec'), brand = $('.brand');
    // the three views sit in the top row, and choosing one always comes back to the drawing
    bar.insertBefore(spec, $('.topnav'));
    function home() { if (location.hash) history.replaceState(null, '', location.pathname + location.search); CH.showView('chart'); }
    spec.addEventListener('click', home); brand.addEventListener('click', home);
    // eye, words, Draw, Dictate: one row
    form.insertBefore($('#eyeInd'), form.firstChild);
    form.appendChild($('#micBtn'));
    $('#typeBox').setAttribute('aria-label', 'Findings'); $('#typeBox').rows = 1;
    // under the drawings
    var chart = $('#view-chart');
    chart.appendChild(el('div', { class: 'foot' }, [$('#undoBtn'), $('#redoBtn'),
      button('Clear', 'clearDrawing', function () { CH.store.clearDrawing(); }),
      button('Save image', 'saveImage', function () { var any = CH.store.state.record.findings.length; if (any) $('#pngBtn').click(); })]));
    // settings: listening, the doctor's own phrases, and what to say
    var set = $('#view-settings'), old = $('#settings');
    var voice = el('div', { class: 'set-group' }, [el('h3', { text: 'Voice' })]);
    Array.prototype.slice.call(old.children).forEach(function (c) { if (c.tagName !== 'SUMMARY') voice.appendChild(c); });
    old.remove();
    var demo = $('#demoBtn'); demo.className = '';
    var say = button('What to say', 'sayBtn', function () { location.hash = 'guide'; });
    set.appendChild(el('div', { class: 'view-head' }, [el('h2', { text: 'Settings' })]));
    set.appendChild(voice);
    set.appendChild(el('div', { class: 'set-group' }, [el('h3', { text: 'Help' }), el('div', { class: 'set-links' }, [say, demo])]));
    set.appendChild($('#view-macros'));
    // the first-visit notice is one line under the top row
    var notice = $('#firstVisit'); if (notice) { $('.shell').parentNode.insertBefore(notice, $('.shell')); $('#fvOk').textContent = 'OK'; }
    // a finding for the other part of the eye brings that drawing up
    CH.store.subscribe(function (s, change) {
      if (!change || !change.entry || document.body.classList.contains('demo-on')) return;
      var drew = change.entry.results.filter(function (r) { return r.ok && r.kind === 'finding'; }), now = CH.modes.get();
      if (drew.length && now !== 'peds' && drew.every(function (r) { return r.chart === (now === 'front' ? 'fundus' : 'anterior'); })) CH.modes.set(now === 'front' ? 'retina' : 'front');
    });
    CH.showView(CH.viewFromHash());
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
