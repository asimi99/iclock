/* The Findings page: every drawing the tool can make, to go through with a doctor. Ticks are kept in this
   browser only. The pictures are made by the same code that draws the chart (tests/findings-pdf/site.py). */
(function () {
  'use strict';
  var CH = window.CH, KEY = 'iclock.keep', V = '?v=45';
  function read(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function write(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* storage unavailable */ } }
  var keep = {};
  try { keep = JSON.parse(read(KEY) || '{}') || {}; } catch (e) { keep = {}; }
  Object.keys(keep).forEach(function (k) { if (k.indexOf('draw:') === 0) delete keep[k]; });   // these have drawings now
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { if (k === 'text') n.textContent = attrs[k]; else n.setAttribute(k, attrs[k]); });
    (kids || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }
  function tick(id, name) {
    var c = el('input', { type: 'checkbox', 'aria-label': 'Keep ' + name, 'data-keep': id });
    c.checked = !!keep[id];
    c.addEventListener('change', function () { if (c.checked) keep[id] = name; else delete keep[id]; write(KEY, JSON.stringify(keep)); });
    return c;
  }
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
    v.appendChild(el('div', { class: 'view-head' }, [
      el('div', {}, [el('h2', { text: 'Findings' }), el('p', { class: 'lede', text: 'Everything EyeClock can draw, and what to say to get it. Tick the ones to keep.' })])]));
    v.appendChild(group('Retina, ' + d.fundus.length + ' findings', d.fundus));
    v.appendChild(group('Anterior segment, ' + d.anterior.length + ' findings', d.anterior));
    var gz = el('section', { class: 'fl-group' }, [el('h3', { text: 'Eye movements' }),
      el('p', { class: 'fine', text: 'Drawn as you look at the patient, with the patient\u2019s right on the left.' }),
      el('img', { class: 'fl-gaze', src: 'findings/gaze.jpg' + V, alt: 'Nine positions of gaze with measurements and versions', loading: 'lazy', width: 1100, height: 1130 }),
      el('p', { class: 'fine', text: '\u201cPrimary 30 ET and 5 RHT. Right gaze 25 ET. Left gaze 35 ET. RIO plus 2.\u201d' })]);
    v.appendChild(gz);
  };
})();
