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

  /* One picture: both eyes side by side, with the findings listed under each. A second row when the other part of the eye has findings too. */
  CH.savePicture = function () {
    var rec = CH.store.state.record, W = 1720, M = 40, COL = 800, SIZE = 24, LINE = 34;
    if (CH.store.state.selectedId) CH.store.select(null);
    var rows = ['fundus', 'anterior'].map(function (chart) {
      return ['OD', 'OS'].map(function (eye) {
        var list = rec.findings.filter(function (f) { return f.eye === eye && f.chart === chart; }).map(function (f, i) { var c = CH.summary.caveat(f, CH.geo.resolve(f, CH.store.pupilRadius(eye))); return (i + 1) + '  ' + CH.summary.describe(f) + (c ? ' (' + c + ')' : ''); });
        (rec.undrawn || []).forEach(function (u) { if (u.eye === eye && u.chart === chart) list.push('\u2013  ' + CH.summary.undrawnLine(u)); });
        var cup = chart === 'fundus' && rec.eyes[eye].fundus.cdr; if (cup) list.push('\u2013  Cup to disc ' + cup);
        return { eye: eye, svg: document.querySelector('svg.chart[data-eye="' + eye + '"][data-chart="' + chart + '"]'), list: list };
      });
    }).filter(function (r) { return r[0].list.length || r[1].list.length; });
    if (!rows.length) { CH.toast('Nothing to save yet'); return; }
    var pen = document.createElement('canvas').getContext('2d'), font = SIZE + 'px "Helvetica Neue", Helvetica, Arial, sans-serif'; pen.font = font;
    function wrap(t) { var out = [], line = ''; t.split(' ').forEach(function (w) { var next = line ? line + ' ' + w : w; if (pen.measureText(next).width > COL - 20 && line) { out.push(line); line = '    ' + w; } else line = next; }); out.push(line); return out; }
    var y = M, jobs = [];
    rows.forEach(function (r) {
      var vb = r[0].svg.getAttribute('viewBox').split(/\s+/).map(Number), h = COL * vb[3] / vb[2], tall = 0;
      r.forEach(function (e, i) { e.x = M + i * (COL + M); e.y = y + 40; e.h = h; e.lines = [].concat.apply([], e.list.length ? e.list.map(wrap) : [['No findings']]); tall = Math.max(tall, e.lines.length); jobs.push(e); });
      y += 40 + h + 20 + tall * LINE + M;
    });
    Promise.all(jobs.map(function (e) {
      return new Promise(function (ok, no) {
        var vb = e.svg.getAttribute('viewBox').split(/\s+/), img = new Image();
        img.onload = function () { e.img = img; ok(); }; img.onerror = no;
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="' + vb.join(' ') + '" width="' + COL + '" height="' + e.h + '">' + e.svg.innerHTML + '</svg>');
      });
    })).then(function () {
      var c = document.createElement('canvas'), g; c.width = W; c.height = Math.ceil(y); g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, W, c.height);
      jobs.forEach(function (e) {
        g.drawImage(e.img, e.x, e.y, COL, e.h);
        g.fillStyle = '#1c1917'; g.font = '600 ' + font; g.fillText(e.eye === 'OD' ? 'OD, right eye' : 'OS, left eye', e.x, e.y - 14);
        g.font = font; e.lines.forEach(function (l, i) { g.fillText(l, e.x, e.y + e.h + 20 + SIZE + i * LINE); });
      });
      c.toBlob(function (b) {
        if (!b) { CH.toast('Could not make the image'); return; }
        var d = new Date(), two = function (n) { return (n < 10 ? '0' : '') + n; }, a = document.createElement('a');
        a.href = URL.createObjectURL(b); a.download = 'eyeclock-' + d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()) + '-' + two(d.getHours()) + two(d.getMinutes()) + '.png';
        a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000); CH.toast('Image saved');
      }, 'image/png');
    }, function () { CH.toast('Could not make the image'); });
  };

  function start() {
    var bar = $('.bar'), form = $('#typeForm'), spec = $('.spec'), brand = $('.brand'), root = document.documentElement;
    // the side menu holds everything: the three views, the pages, then the demo, saving and a new drawing
    bar.id = 'side'; bar.setAttribute('aria-label', 'Menu');
    bar.insertBefore(spec, $('.topnav'));
    var pages = $('.topnav'), phrases = $('#tab-macros'), guide = $('#tab-guide');
    guide.textContent = 'What to say';
    pages.insertBefore(guide, $('#navSettings')); pages.insertBefore(phrases, $('#navSettings'));
    function peds() { return CH.modes.get() === 'peds'; }
    var demo = $('#demoBtn'); demo.className = '';
    bar.appendChild(el('div', { class: 'side-end' }, [demo,
      button('Save image', 'sideSave', function () { home(); if (peds()) $('#gazeSave').click(); else CH.savePicture(); }),
      button('New drawing', 'sideNew', function () { home(); $(peds() ? '#gazeClear' : '#clearDrawing').click(); $('#typeBox').focus(); })]));
    // on a phone the menu slides in, and the pages used most sit along the bottom
    function drawer(on) { root.classList.toggle('drawer', on); if (on) bar.querySelector('.spec button').focus(); }
    var menu = button('', 'menuBtn', function () { drawer(true); }); menu.setAttribute('aria-label', 'Menu');
    bar.parentNode.insertBefore(el('div', { class: 'mtop' }, [menu, brand.cloneNode(true)]), bar.nextSibling);
    var scrim = el('div', { class: 'scrim' }); bar.parentNode.insertBefore(scrim, bar.nextSibling);
    scrim.addEventListener('click', function () { drawer(false); });
    bar.addEventListener('click', function () { root.classList.remove('drawer'); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') root.classList.remove('drawer'); });
    var tabs = el('nav', { class: 'btabs', 'aria-label': 'Main' });
    [['retina', 'Retina'], ['front', 'Anterior'], ['peds', 'Movements']].forEach(function (m) {
      var b = button(m[1], 'tab-' + m[0], function () { spec.querySelector('[data-mode="' + m[0] + '"]').click(); }); b.setAttribute('data-tab', m[0]); tabs.appendChild(b);
    });
    var tf = button('Findings', 'tab-find', function () { $('#navFindings').click(); }); tf.setAttribute('data-tab', 'findings'); tabs.appendChild(tf);
    var tm = button('More', 'tab-more', function () { drawer(true); }); tm.setAttribute('data-tab', 'more'); tabs.appendChild(tm);
    document.body.appendChild(tabs);
    function home() { if (location.hash) history.replaceState(null, '', location.pathname + location.search); CH.showView('chart'); }
    spec.addEventListener('click', home); brand.addEventListener('click', home);
    // eye, words, Draw, Dictate: one row
    form.insertBefore($('#eyeInd'), form.firstChild);
    form.appendChild($('#micBtn'));
    $('#typeBox').setAttribute('aria-label', 'Findings'); $('#typeBox').rows = 1;
    // the name of the view, and what can be done with the drawing, sit above the box
    var con = $('.console');
    con.insertBefore(el('div', { class: 'page-head' }, [el('h1', {}, [['retina', 'Retina'], ['front', 'Anterior segment'], ['peds', 'Eye movements']].map(function (m) { return el('span', { 'data-for': m[0], text: m[1] }); })),
      el('div', { class: 'foot' }, [$('#undoBtn'), $('#redoBtn'),
      button('Clear', 'clearDrawing', function () {
        // the view that is not on screen is cleared as well, so say so
        var here = CH.modes.get() === 'front' ? 'anterior' : 'fundus', r = CH.store.state.record, hidden = r.findings.concat(r.undrawn || []).some(function (f) { return f.chart !== here; });
        CH.store.clearDrawing(); if (hidden) CH.toast('Retina and Anterior segment cleared', 8000, function () { CH.store.undo(); });
      }),
      button('Save image', 'saveImage', CH.savePicture)])]), con.firstChild);
    // the colour code is open where there is room for it
    if (window.innerWidth > 820) Array.prototype.forEach.call(document.querySelectorAll('.key'), function (k) { k.open = true; });
    // settings: listening
    var set = $('#view-settings'), old = $('#settings');
    var voice = el('div', { class: 'set-group' }, [el('h3', { text: 'Voice' })]);
    Array.prototype.slice.call(old.children).forEach(function (c) { if (c.tagName !== 'SUMMARY') voice.appendChild(c); });
    old.remove();
    set.appendChild(el('div', { class: 'view-head' }, [el('h2', { text: 'Settings' })]));
    set.appendChild(voice);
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
