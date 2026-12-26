/* EyeClock: eye movements. Reads typed or dictated strabismus measurements and draws the nine positions of gaze,
   the two head tilts, near, and the versions of each eye. Deterministic: the same words always give the same chart.
   The chart is drawn as the examiner sees the patient: the patient's right is on the left of the page. */
(function (root) {
  'use strict';
  var CH = (root.CH = root.CH || {});
  var POS = ['upRight', 'up', 'upLeft', 'right', 'primary', 'left', 'downRight', 'down', 'downLeft'];
  var NAME = { upRight: 'Up and right', up: 'Up', upLeft: 'Up and left', right: 'Right gaze', primary: 'Primary', left: 'Left gaze',
    downRight: 'Down and right', down: 'Down', downLeft: 'Down and left', tiltRight: 'Right tilt', tiltLeft: 'Left tilt', near: 'Near' };
  var MUSCLES = ['SR', 'IO', 'LR', 'MR', 'IR', 'SO'];
  var WORDS = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
    fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };

  function numbers(s) {
    return s.replace(/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[ -](one|two|three|four|five|six|seven|eight|nine)\b/g, function (m, a, b) { return String(WORDS[a] + WORDS[b]); })
      .replace(/\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\b/g, function (m) { return String(WORDS[m]); });
  }
  // position words, longest first so "up and right" wins over "up"
  var POSRE = [
    [/\b(?:up(?: and)?(?: to the)? right|right(?: and)? up|dextro ?elevation)\b/, 'upRight'], [/\b(?:up(?: and)?(?: to the)? left|left(?: and)? up|l(?:a)?evo ?elevation)\b/, 'upLeft'],
    [/\b(?:down(?: and)?(?: to the)? right|right(?: and)? down|dextro ?depression)\b/, 'downRight'], [/\b(?:down(?: and)?(?: to the)? left|left(?: and)? down|l(?:a)?evo ?depression)\b/, 'downLeft'],
    [/\b(?:right head tilt|right tilt|head tilt (?:to the )?right|tilt (?:to the )?right)\b/, 'tiltRight'], [/\b(?:left head tilt|left tilt|head tilt (?:to the )?left|tilt (?:to the )?left)\b/, 'tiltLeft'],
    [/\b(?:right gaze|gaze right|dextroversion|looking right|to the right)\b/, 'right'], [/\b(?:left gaze|gaze left|l(?:a)?evoversion|looking left|to the left)\b/, 'left'],
    [/\b(?:up ?gaze|gaze up|supraversion|looking up|chin down)\b/, 'up'], [/\b(?:down ?gaze|gaze down|infraversion|looking down|chin up)\b/, 'down'],
    [/\b(?:at near|near)\b/, 'near'], [/\b(?:primary position|primary gaze|primary|straight ahead|at distance|distance)\b/, 'primary'],
  ];
  var TYPES = [
    [/\b(?:intermittent esotropia|e\(t\))/, 'E(T)'], [/\b(?:intermittent exotropia|x\(t\))/, 'X(T)'],
    [/\b(?:esotropia|et)\b/, 'ET'], [/\b(?:exotropia|xt)\b/, 'XT'], [/\b(?:esophoria|ep)\b/, 'E'], [/\b(?:exophoria|xp)\b/, 'X'],
    [/\b(?:right hypertropia|rht)\b/, 'RHT'], [/\b(?:left hypertropia|lht)\b/, 'LHT'], [/\b(?:right hypotropia|rhot|rhypot)\b/, 'RHoT'], [/\b(?:left hypotropia|lhot|lhypot)\b/, 'LHoT'],
    [/\b(?:hypertropia|ht)\b/, 'HT'], [/\b(?:hypotropia)\b/, 'HoT'],
  ];
  var MUS = { 'superior rectus': 'SR', 'inferior rectus': 'IR', 'medial rectus': 'MR', 'lateral rectus': 'LR', 'superior oblique': 'SO', 'inferior oblique': 'IO', sr: 'SR', ir: 'IR', mr: 'MR', lr: 'LR', so: 'SO', io: 'IO' };

  function blank() { return { dev: {}, vers: { OD: {}, OS: {} }, full: false, missed: [] }; }

  function parse(text) {
    var m = blank();
    var s = numbers(String(text || '').toLowerCase().replace(/[−–—]/g, '-').replace(/prism diopters?|prism dioptres?|diopters?|dioptres?|\bpd\b|Δ/g, ' ').replace(/\bo'?clock\b/g, ' '));
    s = s.replace(/\b(?:worse|greater|more|increases|increasing)\s+(?=(?:(?:in|on|to)\s+)?(?:the\s+)?(?:(?:right|left|up|down)\s?gaze|near|distance)\s+(?:to\s+)?\d)/g, '');
    s = s.replace(/\b(r|l)(et|xt)\b/g, function (x, e, d) { return (e === 'r' ? 'right ' : 'left ') + d; });
    s = s.replace(/\b(r|l)(so|io|sr|ir|mr|lr)\b/g, function (x, e, mu) { return (e === 'r' ? 'right ' : 'left ') + mu; });
    var clauses;
    s = s.replace(/\b(overaction|underaction|limitation|restriction|palsy|weakness)\s+of\s+(?:the\s+)?/g, '$1 ').replace(/\b(?:sixth|6th)\s+(?:cranial\s+)?nerve\s+palsy\b/g, 'lateral rectus palsy');
    clauses = [];
    s.split(/[.;\n]+|,|\band then\b|\bthen\b/).map(function (c) { return c.trim(); }).filter(Boolean).forEach(function (c) {
      // "left lateral rectus palsy, minus 3": the amount belongs to the muscle before it
      if (/^(?:plus|minus|[+-])\s*[0-4]$/.test(c) && clauses.length && !/[0-4]\s*$/.test(clauses[clauses.length - 1])) clauses[clauses.length - 1] += ' ' + c; else clauses.push(c);
    });
    var lastType = null, cur = 'primary';
    clauses.forEach(function (c) {
      var used = false, rest = c;
      if (/\b(?:full versions|versions full|full ductions|ductions full|full motility|motility full|full eoms?|eoms? full|full extraocular movements)\b/.test(c)) { m.full = true; used = true; rest = rest.replace(/\b(?:full versions|versions full|full ductions|ductions full|full motility|motility full|full eoms?|eoms? full|full extraocular movements)\b/, ' '); }
      // versions: "right inferior oblique overaction plus 2", "left so -1", "rio +3"
      var vre = /\b(right|left|od|os|both)?\s*(superior rectus|inferior rectus|medial rectus|lateral rectus|superior oblique|inferior oblique|sr|ir|mr|lr|so|io)\s*(overaction|over action|underaction|under action|limitation|restriction|palsy|weakness|oa|ua)?\s*(?:of\s*)?(plus|minus|\+|-)?\s*([0-4])\b/g, v;
      while ((v = vre.exec(c))) {
        var mu = MUS[v[2]], kind = (v[3] || '').replace(' ', ''), sign = v[4], n = +v[5];
        var neg = sign === 'minus' || sign === '-' || (!sign && /^(underaction|limitation|restriction|palsy|weakness|ua)$/.test(kind));
        var pos = sign === 'plus' || sign === '+' || (!sign && /^(overaction|oa)$/.test(kind));
        if (!neg && !pos) continue;
        var val = neg ? -n : n, eyes = v[1] === 'right' || v[1] === 'od' ? ['OD'] : v[1] === 'left' || v[1] === 'os' ? ['OS'] : v[1] === 'both' ? ['OD', 'OS'] : null;
        if (!eyes) continue;
        eyes.forEach(function (e) { m.vers[e][mu] = val; });
        used = true; rest = rest.replace(v[0], ' ').replace(/\b(?:over ?action|under ?action|limitation|restriction|palsy|weakness)\b/, ' ');
      }
      // one eye moves fully: nothing to mark there
      if (/^(?:(?:the )?(?:right|left)(?: eye)?|od|os)(?: is| moves)? (?:full|fully|normal)$/.test(c)) return;
      // the same said another way round: "-2 abduction deficit OS", "IO overaction 2+ OD", "OS LR -2". Abduction is read at the
      // lateral rectus and adduction at the medial rectus, where the chart has a place for them
      // "elevation in adduction" is a gaze between two muscles: said back, not guessed
      var mw = !used && !/\b(?:elevat|depress)\w*\b/.test(c) && c.match(/\b(superior rectus|inferior rectus|medial rectus|lateral rectus|superior oblique|inferior oblique|sr|ir|mr|lr|so|io|abduction|adduction|abduct|adduct)\b/), ew = mw && c.match(/\b(?:(right|left)(?! gaze| head| tilt)|(od)|(os)|(both|ou))\b/), nw = mw && c.match(/(plus|minus|[+-])\s*([0-4])\b|\b([0-4])\s*(\+|plus\b|minus\b|-(?!\d))/);
      if (mw && ew && nw) {
        var sg = nw[1] || nw[4], less = /minus|-/.test(sg), va = +(nw[2] || nw[3]);
        if (!less && /\b(?:deficit|under ?action|limitation|limited|restriction|restricted|palsy|weakness|ua)\b/.test(c)) less = true;
        var mu2 = /^ab/.test(mw[1]) ? 'LR' : /^ad/.test(mw[1]) ? 'MR' : MUS[mw[1]];
        (ew[1] === 'right' || ew[2] ? ['OD'] : ew[1] === 'left' || ew[3] ? ['OS'] : ['OD', 'OS']).forEach(function (e) { m.vers[e][mu2] = less ? -va : va; });
        used = true;
        rest = rest.replace(nw[0], ' ').replace(new RegExp('\\b' + mw[0] + '\\b'), ' ').replace(new RegExp('\\b' + ew[0] + '\\b'), ' ').replace(/\b(?:deficit|over ?action|under ?action|limitation|limited|restriction|restricted|palsy|weakness|oa|ua|eye|grade)\b/g, ' ');
      }
      // "6 LHT worse on right gaze": how much worse was not said, so the number stays where it was measured
      var worse = rest.match(/\b(?:worse|worst|greater|greatest|increas\w*|more|bigger|larger)\s+(?:in|on|at|with|to)\s+(?:the\s+)?([a-z ]+)$/);
      if (worse && /\d/.test(rest.slice(0, worse.index))) { rest = rest.slice(0, worse.index); m.missed.push(worse[0].trim()); }
      // position named in this clause (the first one found, longest phrases first)
      var here = null, at = Infinity;
      POSRE.forEach(function (p) { var k = rest.search(p[0]); if (k >= 0 && k < at && !(here && here.len > 0 && k === at)) { at = k; here = { key: p[1] }; } });
      // "up and right" must beat "up": re-check combined positions explicitly
      for (var i = 0; i < 6; i++) if (POSRE[i][0].test(rest)) { here = { key: POSRE[i][1] }; break; }
      if (here) { cur = here.key; POSRE.forEach(function (p) { rest = rest.replace(p[0], ' '); }); }
      // deviation: a number with a type either side, or "ortho"
      var d = m.dev[cur] || {}, found = false;
      if (/\b(?:ortho|orthophoric|orthotropic|orthophoria|no deviation|straight)\b/.test(rest)) { d.ortho = true; found = true; rest = rest.replace(/\b(?:ortho|orthophoric|orthotropic|orthophoria|no deviation|straight)\b/, ' '); }
      var guard = 0;
      while (guard++ < 4) {
        var hit = null;
        TYPES.forEach(function (t) { if (hit) return; var k = rest.match(t[0]); if (k) hit = { re: t[0], type: t[1], idx: k.index, len: k[0].length }; });
        if (!hit) break;
        var before = rest.slice(0, hit.idx).match(/(\d+(?:\.\d+)?)\s*(?:of\s*)?(?:right|left|alternating)?\s*$/), after = rest.slice(hit.idx + hit.len).match(/^\s*(?:of\s*)?(\d+(?:\.\d+)?)/);
        var side = (rest.slice(0, hit.idx).match(/\b(right|left|alternating)\s*$/) || [])[1];
        var num = before ? +before[1] : after ? +after[1] : null;
        var vertical = /H/.test(hit.type), type = hit.type;
        if (vertical && type === 'HT' && side && side !== 'alternating') type = (side === 'right' ? 'R' : 'L') + 'HT';
        if (vertical && type === 'HoT' && side && side !== 'alternating') type = (side === 'right' ? 'R' : 'L') + 'HoT';
        if (vertical) { d.v = type; d.vn = num; } else { d.h = type; d.hn = num; d.hside = side === 'right' ? 'OD' : side === 'left' ? 'OS' : null; }
        found = true;
        var cutFrom = before ? hit.idx - before[0].length : hit.idx, cutTo = hit.idx + hit.len + (after && !before ? after[0].length : 0);
        rest = rest.slice(0, Math.max(0, cutFrom)) + ' ' + rest.slice(cutTo);
      }
      // "35 ET in primary, 40 on left gaze": the same deviation, another amount
      var again = !found && !used && here && lastType && rest.match(/^\s*(?:is\s+|and\s+|it'?s\s+|in\s+|on\s+|at\s+)?(?:the\s+)?(\d{1,2})\s*(?:in|on|at)?\s*$/);
      if (again && /H/.test(lastType)) { d.v = lastType; d.vn = +again[1]; found = true; rest = ' '; }
      else if (again) { d.h = lastType; d.hn = +again[1]; found = true; rest = ' '; }
      if (found && (d.h || d.v)) lastType = d.h || d.v;
      if (found) { m.dev[cur] = d; used = true; }
      var left = rest.replace(/\b(?:in|at|on|the|with|and|of|is|was|measures?|measuring|there|a|an|to|gaze|position|deviation|eye|eyes|both|right|left|alternating|versions?|sc|cc)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
      if (!used || left.length > 2) { if (left.length > 2 || !used) m.missed.push(c); }
    });
    return m;
  }

  function label(d) {
    if (!d) return '';
    var out = [];
    if (d.h) out.push((d.hn != null ? d.hn + ' ' : '') + (d.hside ? (d.hside === 'OD' ? 'R' : 'L') : '') + d.h);
    if (d.v) out.push((d.vn != null ? d.vn + ' ' : '') + d.v);
    if (!out.length && d.ortho) out.push('Ortho');
    return out.join(', ');
  }

  function describe(m) {
    var lines = [];
    POS.concat(['tiltRight', 'tiltLeft', 'near']).forEach(function (k) { if (m.dev[k]) lines.push(NAME[k] + ': ' + label(m.dev[k])); });
    var v = [];
    ['OD', 'OS'].forEach(function (e) { MUSCLES.forEach(function (mu) { var n = m.vers[e][mu]; if (n) v.push((e === 'OD' ? 'R' : 'L') + mu + ' ' + (n > 0 ? '+' : '\u2212') + Math.abs(n)); }); });
    if (v.length) lines.push('Versions: ' + v.join(', ')); else if (m.full) lines.push('Versions: full');
    return lines;
  }
  function isEmpty(m) { return !Object.keys(m.dev).length && !m.full && !MUSCLES.some(function (mu) { return m.vers.OD[mu] || m.vers.OS[mu]; }); }

  /* ── drawing ─────────────────────────────────────────────── */
  var W = 440, H = 452, INK = '#1c1917', LINE = '#57534e', FAINT = '#d6d3d1', PAPER = '#fffdf8', BLUE = '#1d4ed8', RED = '#cf2a27';
  function n(x) { return Math.round(x * 100) / 100; }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'); }
  var GX = { upRight: -1, up: 0, upLeft: 1, right: -1, primary: 0, left: 1, downRight: -1, down: 0, downLeft: 1 };   // page direction: patient's right is page left
  var GY = { upRight: -1, up: -1, upLeft: -1, right: 0, primary: 0, left: 0, downRight: 1, down: 1, downLeft: 1 };

  // one pair of eyes; OD is on the page left. dx/dy move both eyes with gaze; the deviation is added on top.
  function eyes(cx, cy, key, d, scale) {
    var s = scale || 1, gap = 23 * s, rx = 15 * s, ry = 8.5 * s, ir = 5.4 * s, o = '';
    var gx = (GX[key] || 0) * 6 * s, gy = (GY[key] || 0) * 3.4 * s;
    var off = { OD: [0, 0], OS: [0, 0] };
    if (d && d.h && /T/.test(d.h)) {
      var mag = Math.min(d.hn == null ? 25 : d.hn, 60) / 60 * 6.5 * s + 1.2 * s, inward = /^E/.test(d.h) ? 1 : -1;
      // toward the nose is page right for OD and page left for OS
      if (d.hside === 'OD') off.OD[0] += inward * mag; else if (d.hside === 'OS') off.OS[0] -= inward * mag; else { off.OD[0] += inward * mag / 2; off.OS[0] -= inward * mag / 2; }
    }
    if (d && d.v && /^[RL]/.test(d.v)) {
      var vm = Math.min(d.vn == null ? 10 : d.vn, 30) / 30 * 4 * s + 1 * s, e = d.v[0] === 'R' ? 'OD' : 'OS';
      off[e][1] += /HoT/.test(d.v) ? vm : -vm;
    }
    [['OD', cx - gap], ['OS', cx + gap]].forEach(function (p) {
      var x = p[1], id = 'gz' + Math.round(x * 10) + '_' + Math.round(cy * 10);
      var ix = Math.max(-rx + ir * 0.7, Math.min(rx - ir * 0.7, gx + off[p[0]][0])), iy = Math.max(-ry + ir * 0.35, Math.min(ry - ir * 0.35, gy + off[p[0]][1]));
      var lid = 'M' + n(x - rx) + ' ' + n(cy) + 'Q' + n(x) + ' ' + n(cy - ry * 1.9) + ' ' + n(x + rx) + ' ' + n(cy) + 'Q' + n(x) + ' ' + n(cy + ry * 1.7) + ' ' + n(x - rx) + ' ' + n(cy) + 'Z';
      o += '<clipPath id="' + id + '"><path d="' + lid + '"/></clipPath><path d="' + lid + '" fill="#fff" stroke="none"/>' +
        '<g clip-path="url(#' + id + ')"><circle cx="' + n(x + ix) + '" cy="' + n(cy + iy) + '" r="' + n(ir) + '" fill="url(#gz-iris)" stroke="' + LINE + '" stroke-width="' + n(0.6 * s) + '"/>' +
        '<circle cx="' + n(x + ix) + '" cy="' + n(cy + iy) + '" r="' + n(ir * 0.42) + '" fill="' + INK + '"/></g>' +
        '<path d="' + lid + '" fill="none" stroke="' + LINE + '" stroke-width="' + n(1.05 * s) + '" stroke-linejoin="round"/>';
    });
    return o;
  }
  function cell(x, y, w, h, key, d, small) {
    var has = !!d, o = '<rect x="' + n(x) + '" y="' + n(y) + '" width="' + n(w) + '" height="' + n(h) + '" rx="7" fill="' + (has ? '#fff' : PAPER) + '" stroke="' + (has ? LINE : FAINT) + '" stroke-width="' + (has ? 1 : 0.8) + '"/>';
    o += '<text x="' + n(x + 7) + '" y="' + n(y + 13) + '" font-size="8.2" fill="#78716c">' + esc(NAME[key]) + '</text>';
    var ex = x + w / 2, ey = y + h / 2 - (small ? 0 : 2), rot = key === 'tiltRight' ? -11 : key === 'tiltLeft' ? 11 : 0;   // a right tilt leans toward the page left
    o += '<g opacity="' + (has ? 1 : 0.42) + '"' + (rot ? ' transform="rotate(' + rot + ' ' + n(ex) + ' ' + n(ey) + ')"' : '') + '>' + eyes(ex, ey, key, d, small ? 0.8 : 1) + '</g>';
    if (has) o += '<text x="' + n(x + w / 2) + '" y="' + n(y + h - 9) + '" font-size="' + (small ? 11 : 12.5) + '" font-weight="600" text-anchor="middle" fill="' + INK + '">' + esc(label(d)) + '</text>';
    return o;
  }
  // six-muscle "H" for one eye. side: -1 puts temporal on the page left (OD), +1 on the page right (OS).
  function versions(cx, cy, eye, v, full) {
    var side = eye === 'OD' ? -1 : 1, dx = 42, dy = 26, o = '';
    var P = { SR: [side * dx, -dy], IO: [-side * dx, -dy], LR: [side * dx * 1.75, 0], MR: [-side * dx * 1.75, 0], IR: [side * dx, dy], SO: [-side * dx, dy] };
    o += '<path d="M' + n(cx - dx) + ' ' + n(cy - dy) + 'V' + n(cy + dy) + 'M' + n(cx + dx) + ' ' + n(cy - dy) + 'V' + n(cy + dy) + 'M' + n(cx - dx * 1.75) + ' ' + n(cy) + 'H' + n(cx + dx * 1.75) + '" fill="none" stroke="' + FAINT + '" stroke-width="1.2" stroke-linecap="round"/>';
    o += '<text x="' + n(cx) + '" y="' + n(cy - dy - 12) + '" font-size="10.5" font-weight="600" text-anchor="middle" fill="' + INK + '">' + eye + '</text>';
    MUSCLES.forEach(function (mu) {
      var p = P[mu], val = v[mu], x = cx + p[0], y = cy + p[1];
      var txt = val ? (val > 0 ? '+' : '\u2212') + Math.abs(val) : full ? '0' : '', col = val > 0 ? BLUE : val < 0 ? RED : '#a8a29e';
      o += '<circle cx="' + n(x) + '" cy="' + n(y) + '" r="10.5" fill="' + (val ? '#fff' : PAPER) + '" stroke="' + (val ? col : FAINT) + '" stroke-width="' + (val ? 1.4 : 0.9) + '"/>';
      if (txt) o += '<text x="' + n(x) + '" y="' + n(y + 3.8) + '" font-size="10.5" font-weight="600" text-anchor="middle" fill="' + col + '">' + txt + '</text>';
      var mid = p[1] === 0, lx = mid ? x + (p[0] < 0 ? -15 : 15) : x, ly = mid ? y + 2.8 : y + (p[1] < 0 ? -15 : 21);
      o += '<text x="' + n(lx) + '" y="' + n(ly) + '" font-size="7.6" text-anchor="' + (mid ? (p[0] < 0 ? 'end' : 'start') : 'middle') + '" fill="#78716c">' + mu + '</text>';
    });
    return o;
  }
  function svg(m) {
    m = m || blank();
    var o = '<defs><radialGradient id="gz-iris" cx="42%" cy="38%" r="70%"><stop offset="0" stop-color="#b08968"/><stop offset=".7" stop-color="#7c5a3c"/><stop offset="1" stop-color="#5f4129"/></radialGradient></defs>';
    o += '<rect x="1" y="1" width="' + (W - 2) + '" height="' + (H - 2) + '" rx="10" fill="' + PAPER + '" stroke="' + FAINT + '"/>';
    o += '<g font-family="system-ui, -apple-system, Segoe UI, sans-serif">';
    o += '<text x="14" y="19" font-size="8.6" fill="#78716c">Patient\u2019s right</text><text x="' + (W - 14) + '" y="19" font-size="8.6" text-anchor="end" fill="#78716c">Patient\u2019s left</text>';
    var cw = 134, chh = 70, gx = 12, gy = 26, gap = 7;
    POS.forEach(function (k, i) { o += cell(gx + (i % 3) * (cw + gap), gy + Math.floor(i / 3) * (chh + gap), cw, chh, k, m.dev[k]); });
    var y2 = gy + 3 * (chh + gap) + 3, w3 = (W - 24 - 2 * gap) / 3;
    ['tiltRight', 'near', 'tiltLeft'].forEach(function (k, i) { o += cell(gx + i * (w3 + gap), y2, w3, 58, k, m.dev[k], true); });
    var y3 = y2 + 58 + 14;
    o += '<text x="14" y="' + (y3 + 2) + '" font-size="8.6" fill="#78716c">Versions</text>';
    o += versions(W * 0.26, y3 + 52, 'OD', m.vers.OD, m.full) + versions(W * 0.74, y3 + 52, 'OS', m.vers.OS, m.full);
    return o + '</g>';
  }

  CH.gaze = { parse: parse, describe: describe, label: label, svg: svg, isEmpty: isEmpty, blank: blank, VIEWBOX: [0, 0, W, H], POSITIONS: POS, NAMES: NAME };
})(typeof globalThis !== 'undefined' ? globalThis : this);
