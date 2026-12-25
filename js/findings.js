/* The Findings page: every drawing the tool can make, to go through with a doctor. Ticks and the notes box are kept
   in this browser only. The pictures are made by the same code that draws the chart (tests/findings-pdf/site.py). */
(function () {
  'use strict';
  var CH = window.CH, KEY = 'iclock.keep', NKEY = 'iclock.keep.notes', V = '?v=28';
  var NODRAW = ['Vein occlusion', 'Artery occlusion', 'Macroaneurysm', 'Roth spots', 'Angioid streaks', 'Vitreomacular traction', 'Pseudohole', 'Pigment epithelial detachment', 'Lacquer cracks', 'Vitritis', 'Snowballs', 'Retinitis', 'Choroiditis', 'Vasculitis', 'Choroidal detachment', 'Staphyloma', 'Choroidal rupture', 'Commotio', 'Sclopetaria', 'Retinoblastoma', 'Papilledema', 'Optic pit', 'PVR'];
  function read(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function write(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* storage unavailable */ } }
  var keep = {};
  try { keep = JSON.parse(read(KEY) || '{}') || {}; } catch (e) { keep = {}; }
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { if (k === 'text') n.textContent = attrs[k]; else n.setAttribute(k, attrs[k]); });
    (kids || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }
  function tick(id, name) {
    var c = el('input', { type: 'checkbox', 'aria-label': 'Keep ' + name, 'data-keep': id });
    c.checked = !!keep[id];
    c.addEventListener('change', function () { if (c.checked) keep[id] = name; else delete keep[id]; write(KEY, JSON.stringify(keep)); count(); });
    return c;
  }
  var total;
  function count() { var n = Object.keys(keep).length; if (total) total.textContent = n ? n + ' ticked' : ''; }

  var big;
  function enlarge(src, name) {
    if (!big) {
      big = el('dialog', { class: 'fl-big', 'aria-label': 'Drawing' }, [el('img', { alt: '' }), el('p')]);
      big.addEventListener('click', function () { big.close(); });
      document.body.appendChild(big);
    }
    big.firstChild.src = src; big.firstChild.alt = name; big.lastChild.textContent = name;
    big.showModal();
  }
  function card(r) {
    var name = r[1] + (r[2] ? ' (' + r[2] + ')' : ''), src = 'findings/' + r[0] + '.jpg' + V;
    var pic = el('button', { type: 'button', class: 'plain fl-pic', 'aria-label': 'Enlarge ' + r[1] }, [el('img', { src: src, alt: '', loading: 'lazy', width: 520, height: 520 })]);
    pic.addEventListener('click', function () { enlarge(src, name); });
    return el('li', {}, [pic, el('label', {}, [tick(r[0], r[1]), el('span', { text: name })]), el('p', { text: '\u201c' + r[3] + '\u201d' })]);
  }
  function group(title, rows) {
    return el('section', { class: 'fl-group' }, [el('h3', { text: title }), el('ul', { class: 'fl-grid' }, rows.map(card))]);
  }
  CH.buildFindings = function () {
    var v = document.getElementById('view-findings');
    if (!v || v.childNodes.length) return;
    var d = CH.findingsList;
    var copy = el('button', { type: 'button', text: 'Copy ticked list' });
    total = el('span', { class: 'fl-count', role: 'status' });
    var notes = el('textarea', { id: 'flNotes', rows: '4' });
    notes.value = read(NKEY) || '';
    notes.addEventListener('input', function () { write(NKEY, notes.value); });
    copy.addEventListener('click', function () {
      var t = Object.keys(keep).map(function (k) { return keep[k]; }).join('\n') + (notes.value.trim() ? '\n\nMissing or different:\n' + notes.value.trim() : '');
      if (!t.trim()) { copy.textContent = 'Nothing ticked yet'; }
      else if (navigator.clipboard) navigator.clipboard.writeText(t).then(function () { copy.textContent = 'Copied'; }, function () { copy.textContent = 'Could not copy'; });
      setTimeout(function () { copy.textContent = 'Copy ticked list'; }, 1600);
    });
    v.appendChild(el('div', { class: 'view-head' }, [
      el('div', {}, [el('h2', { text: 'Findings' }), el('p', { class: 'lede', text: 'Everything EyeClock can draw, and what to say to get it. Tick the ones to keep.' })]),
      el('div', { class: 'btns' }, [total, copy])]));
    v.appendChild(group('Retina, ' + d.fundus.length + ' findings', d.fundus));
    v.appendChild(el('section', { class: 'fl-group' }, [el('h3', { text: 'Retina, no drawing yet' }),
      el('p', { class: 'fine', text: 'These are written in the note as text. Tick any that need a drawing.' }),
      el('ul', { class: 'fl-names' }, NODRAW.map(function (n) { return el('li', {}, [el('label', {}, [tick('draw:' + n, n + ' (needs a drawing)'), el('span', { text: n })])]); }))]));
    v.appendChild(group('Anterior segment, ' + d.anterior.length + ' findings', d.anterior));
    var gz = el('section', { class: 'fl-group' }, [el('h3', { text: 'Eye movements' }),
      el('p', { class: 'fine', text: 'Drawn as you look at the patient, with the patient\u2019s right on the left.' }),
      el('img', { class: 'fl-gaze', src: 'findings/gaze.jpg' + V, alt: 'Nine positions of gaze with measurements and versions', loading: 'lazy', width: 1100, height: 1130 }),
      el('p', { class: 'fine', text: '\u201cPrimary 30 ET and 5 RHT. Right gaze 25 ET. Left gaze 35 ET. RIO plus 2.\u201d' })]);
    v.appendChild(gz);
    v.appendChild(el('section', { class: 'fl-group' }, [el('h3', {}, [el('label', { for: 'flNotes', text: 'Missing or should look different' })]), notes]));
    count();
  };
})();
