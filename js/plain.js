/* EyeClock: rewrites the turns of phrase that change which eye, which hour or whether a finding is there at all, before
   anything else reads the text. "Macula flat OD, drusen OS" becomes one call-out per eye, "HST vs hole at 1" becomes a
   suspicion, "tear at 11 is not present" becomes "no tear at 11". Used by the site and by the extension, so both
   start from the same sentence. It only moves words about: it never adds a finding. */
(function (root) {
  'use strict';
  var CH = (root.CH = root.CH || {});
  var EYE = '(?:(?:the\\s+)?(?:right|left)\\s+eye|both\\s+eyes|O\\.?D\\.?|O\\.?S\\.?|O\\.?U\\.?|RE|LE)';
  var HOUR = "(?:1[0-2]|[1-9])(?::[0-5]\\d)?(?:\\s*o'?\\s?clock)?";
  var LES = null, LESG = null;
  // every name a lesion goes by, in any part of the eye
  function lesion() {
    if (LES) return LES;
    var w = [];
    Object.keys(CH.lesions || {}).forEach(function (k) {
      var L = CH.lesions[k];
      (L.say || []).concat(L.sayCtx || [], L.abbr ? [L.abbr.toLowerCase()] : []).forEach(function (x) { if (x.length > 1) w.push(x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')); });
    });
    w.sort(function (a, b) { return b.length - a.length; });
    LES = w.length ? '(?:' + w.join('|') + ')s?' : '(?!)';
    return LES;
  }
  function first(t) { LESG = LESG || new RegExp('\\b' + lesion() + '\\b', 'i'); var m = LESG.exec(t); return m ? m.index : -1; }
  function re(s, f) { return new RegExp(s, f || 'gi'); }
  function eyeRe() { return re('(^|[\\s,(])(?:in\\s+(?:the\\s+)?|on\\s+(?:the\\s+)?|of\\s+(?:the\\s+)?)?(' + EYE + ')(?=[\\s,:;).]|$)', 'g'); }

  // full stops inside an abbreviation, and the fractions of an hour
  function marks(t) {
    return t
      // "right disc pale", "the left macula is flat": the eye, then the part of it
      .replace(/\b(right|left)\s+(?=(?:optic\s+)?(?:disc|disk|nerve|macula|fovea|retina|vitreous|cornea|lens|iris|pupil|lid|conjunctiva)\b)/gi, '$1 eye ')
      .replace(/\b(sup|inf|temp|nas|approx|vs|assoc|bilat|mod|hem|vit)\.(?=\s+[a-z0-9(])/g, '$1')
      .replace(/[\s,]*\bb[\s-]?scan\s+(?:shows?|showed|reveals?|:)\s*/gi, '. ')
      .replace(/(\d)\s*o'c(?:lk)?\b\.?/gi, "$1 o'clock")
      .replace(/\b(?:a\s+)?quarter\s+past\s+(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b(?:\s*o'?\s?clock)?/gi, function (m, h) { return n(h) + ':15'; })
      .replace(/\b(?:a\s+)?quarter\s+(?:to|of|before)\s+(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b(?:\s*o'?\s?clock)?/gi, function (m, h) { var x = n(h) - 1; return (x || 12) + ':45'; })
      .replace(/\b(?:around|about|near|roughly)\s+(?=\d{1,2}:(?:15|45)\b)/gi, 'at ');
  }
  var WORDS = 'one two three four five six seven eight nine ten eleven twelve'.split(' ');
  function n(w) { var i = WORDS.indexOf(String(w).toLowerCase()); return i >= 0 ? i + 1 : +w; }

  // what is said to be there, not there, or one of two things
  function whether(t) {
    var L = lesion();
    return t
      // "tear at 11 is not present": no tear
      .replace(re('\\b(' + L + ')\\b((?:\\s+(?:at|from|to|in|near)\\b[^.,;\\n]*?)?)\\s+(?:is|are|was|were)\\s+(?:not\\s+(?:present|seen|visible|there|identified|found|evident)|absent)\\b', 'gi'), function (m, les, where) { return 'no ' + les + where; })
      // "HST vs operculated hole at 1", "nevus versus melanoma": neither has been found yet
      .replace(re('(\\b(?:possible|probable|suspected|query|questionable)\\s+)?\\b((?:(?:small|large|old|new|flat|early)\\s+)?' + L + '\\b[^.,;\\n]{0,40}?)\\s+(?:vs|versus)\\.?\\s+(?=(?:an?\\s+)?(?:[a-z-]+\\s+){0,2}?' + L + '\\b)', 'gi'), function (m, had, a) { return 'possible ' + a + ' vs '; })
      // what was done before, not what is there now
      .replace(/\b(?:status\s+post|s\/p|post|after|following)[\s-]+(?:uncomplicated\s+)?(?:cataract|phaco\w*)(?:\s*(?:surgery|extraction|removal|op|sx))?\b(?!\s+(?:post|day|week|check|list))/gi, 'postop')
      .replace(/\bcataract\s+(?:surgery|extraction|removal|sx)\b(?!\s+(?:check|list|planned|booked))/gi, 'postop')
      // "drusen OU, more on the left": still in both eyes
      .replace(/\b(?:more|greater|denser|heavier|more\s+so)\s+(?=(?:in|on)\s+(?:the\s+)?(?:right|left)\b(?!\s+(?:eye\s+)?than))/gi, 'worse ')
      .replace(/\balready\s+(?=(?:lasered|treated|sealed)\b)/gi, '')
      .replace(/\b(?:4|four)[\s-]+quadrants?\s+([a-z][a-z -]*?)(?=\s*(?:$|[,.;]|and\b|with\b|OD\b|OS\b|OU\b|right\b|left\b|both\b))/g, '$1 in all four quadrants')
      .replace(/\b(mac(?:ula)?)\s+(?:is\s+|was\s+|remains\s+)?(?:threatened\s+)?(?:but\s+)?(?:is\s+)?(?:still\s+)(on|off|attached|detached)\b/gi, '$1 $2')
      .replace(/\b(mac(?:ula)?)\s+(?:is\s+)?threatened\s+but\s+(?:still\s+)?(?:is\s+)?(on|off|attached|detached)\b/gi, '$1 $2')
      // how long the macula has been off is history, and its number is not a count of tears
      .replace(/\b((?:macula|mac)\s+(?:on|off))\s+(?:for|x|since)\s+(?:about\s+|approximately\s+)?(?:\d+|a|one|two|three|four|five|six|seven|several|a few)\s+(?:days?|weeks?|months?|hours?)\b/gi, '$1');
  }

  // a size is not a clock hour
  function sizes(t) {
    var NUM = '\\d+(?:\\.\\d+)?', U = '(?:mm|millimet(?:er|re)s?|dd|disc\\s+diameters?|microns?)';
    return t
      // "melanoma at 4 OD, 8 by 10 mm": the eye goes first so the size sits beside its finding
      .replace(re('(\\bat\\s+' + HOUR + ')\\s+((?:in\\s+the\\s+)?' + EYE + ')\\s*,?\\s*(?=' + NUM + '\\s*(?:(?:by|x|\u00d7)\\s*' + NUM + '\\s*){0,2}' + U + '\\b)', 'gi'), '$2 $1, ')
      // "8 by 10 by 3 mm": across, along, and thick
      .replace(re('(' + NUM + '\\s*(?:by|x|\u00d7)\\s*' + NUM + ')\\s*(?:by|x|\u00d7)\\s*(' + NUM + ')\\s*(' + U + ')\\b', 'gi'), '$1 $3, $2 $3 thick')
      .replace(re('(\\bat\\s+' + HOUR + ')\\s*,\\s*(?=' + NUM + '\\s*(?:(?:by|x|\u00d7)\\s*' + NUM + '\\s*)?' + U + '\\b)', 'gi'), function (m, at) { return at.replace(/\s*o'?\s?clock$/i, '') + " o'clock, size "; })
      // "tear at 11 with 2 disc diameters of fluid": the size of the fluid, not of the tear
      .replace(re('(\\bat\\s+' + HOUR + ')([^.;\\n]*?)[\\s,]+with\\s+(?:about\\s+)?(' + NUM + '|one|two|three|four)\\s*(' + U + ')\\s+(?:cuff\\s+)?of\\s+(?:surrounding\\s+)?(?:subretinal\\s+)?(?:fluid|srf)\\b', 'gi'), '$1$2. subretinal fluid $1, $3 $4')
      // "two small holes": the number goes with the holes
      .replace(re('\\b(two|three|four|five|six|[2-6])\\s+((?:(?:small|tiny|large|old|new|fresh|pigmented)\\s+)+)(' + lesion() + ')\\b', 'gi'), '$1 $3 $2')
      .replace(/\boptic\s+(?:disc|disk|nerve(?:\s+head)?)\s+drusen\b|\b(?:disc|disk|nerve\s+head)\s+drusen\b/gi, 'drusen at the disc');
  }

  // "at 3 o'clock OS, no make that 4 o'clock", "right eye tear at 10, sorry, left eye tear at 10"
  function corrections(t) {
    var OOPS = '(?:no|nope|sorry|wait|actually|correction|i\\s+mean|i\\s+meant|rather|scratch\\s+that|make\\s+(?:that|it)|change\\s+(?:that|it)\\s+to)';
    var said = '[\\s,]+(?:' + OOPS + '[\\s,]+)+';
    t = t.replace(re('\\bat\\s+(' + HOUR + ')\\s+((?:in\\s+the\\s+)?' + EYE + ')' + said + '(?:at\\s+)?(' + HOUR + ')(?=\\s*(?:$|[.,;]))', 'g'), 'at $3 $2');
    t = t.replace(re('(\\bat\\s+)' + HOUR + '\\s*[.;]\\s*(?:' + OOPS + '[\\s,]+)+(?:at\\s+)?(' + HOUR + ')(?=\\s*(?:$|[.,;\\n]))', 'gi'), '$1$2');
    var L = lesion();
    return t.replace(re('^(\\s*)((?:' + EYE + '\\s+)?)([^.,;]*?\\b(' + L + ')\\b[^.,;]*?)' + said + '(' + EYE + ')\\s+([^.,;]*?\\b(' + L + ')\\b)', 'gim'), function (m, lead, e1, whole, a, e2, rest, b) {
      return a.toLowerCase() === b.toLowerCase() ? lead + e2 + ' ' + rest : m;
    });
  }

  // an instruction about what is already there, not a finding with its eye said last
  var ORDER = /\b(?:no|nope|sorry|actually|wait|i\s+mean(?:t)?|that'?s|that\s+(?:is|was)|it'?s|it\s+(?:is|was)|should\s+be|wrong|same|ditto|likewise|similarly|as\s+well|also|too|scratch|undo)\b[\s,]*(?:(?:in|on|for|to|with)\s+)?(?:the\s+)?(?:right|left|both|other|OD|OS|OU)\b|\b(?:switch|move|change|shift|copy|clear|erase|wipe|reset|empty|remove|delete|take|get\s+rid|put)\b/i;
  // parts of the eye and signs that are words beside the drawing, not marks on it
  var PART = /\b(?:disc|disk|nerve|cup|macula|fovea|vessels?|periphery|retina|vitreous|cornea|lens|iris|chamber|ac|k|ns|psc|cells?|flare|pvr|ppa|tilted|amd|n?pdr|retinopathy|irf|csc|csr|myopic|degeneration)\b/i;
  var JOIN = /^[\s,]*(?:(?:and|but|while|whereas|then|also|plus)\b[\s,]*)*/i;
  // the eye said last in each part of a sentence: "macula flat OD, drusen OS"
  function eyes(s) {
    if (!s.trim()) return s;
    var R = eyeRe(), m, at = [];
    while ((m = R.exec(s))) { at.push({ start: m.index + m[1].length, end: m.index + m[0].length, eye: m[2] }); R.lastIndex = m.index + m[0].length; }
    if (!at.length) return s;
    var x, i;
    // "C/D 0.7 OD 0.4 OS"
    x = s.match(re('^\\s*(cup[\\s-](?:to|\\/)[\\s-]disc(?:\\s+ratio)?|c\\/?d(?:\\s+ratio)?|cdr)\\s+(?:of\\s+|is\\s+)?(0?\\.\\d+)\\s*(' + EYE + ')[\\s,]+(?:and\\s+)?(0?\\.\\d+)\\s*(' + EYE + ')\\s*$', 'i'));
    if (x) return x[3] + ' ' + x[1] + ' ' + x[2] + '. ' + x[5] + ' ' + x[1] + ' ' + x[4];
    // "tear OD at 11 and OS at 1"
    x = s.match(re('^\\s*([^.,;]*?\\b' + lesion() + ')\\s+(' + EYE + ')\\s+((?:at|from)\\s+[^.,;]*?)[\\s,]+(?:and\\s+)?(' + EYE + ')\\s+((?:at|from)\\s+[^.,;]*)$', 'i'));
    if (x && at[0].start > first(s) && first(x[3]) < 0 && first(x[5]) < 0) return x[2] + ' ' + x[1] + ' ' + x[3] + '. ' + x[4] + ' ' + x[1] + ' ' + x[5];
    // "geographic atrophy OU, foveal sparing on the right": the remark is about one of the two eyes
    x = s.match(/^\s*(?:(OU|both eyes)\s+([^.,;]+?)|([^.,;]+?)\s+(?:in\s+)?(OU|both eyes))\s*,\s*(?:with\s+)?([^.,;]+?)\s+(?:on|in)\s+(?:the\s+)?(right|left|OD|OS)(?:\s+eye)?\s*$/i);
    if (x && first(x[5]) < 0 && first(x[2] || x[3]) >= 0 && !/\b(?:worse|more|greater|denser|heavier|less|fewer|milder|larger|smaller)\b/i.test(x[5])) {
      var les = x[2] || x[3], one = /^(?:right|od)$/i.test(x[6]) ? 'OD' : 'OS';
      return (one === 'OD' ? 'OS ' : 'OD ') + les + '. ' + one + ' ' + les + ', ' + x[5];
    }
    // one eye, said last, for something with no mark: "optic disc pallor left eye"
    if (ORDER.test(s)) return s;
    var lead = s.slice(0, at[0].start).replace(JOIN, '').trim(), rest = s.slice(at[0].end);
    if (at.length === 1 && lead && (!rest.trim() || (first(lead) < 0 && PART.test(lead) && /^\s*(?:,|with\b|w\/)/i.test(rest)))) return at[0].eye + ' ' + lead + rest;
    // every part has its eye at the end
    if (at.length < 2 || !s.slice(0, at[0].start).replace(JOIN, '').trim()) return s;
    var chunks = [];
    for (i = 0; i < at.length; i++) {
      var c = s.slice(i ? at[i - 1].end : 0, at[i].start);
      if (i) {
        if (!/^\s*(?:,|and\b|but\b|while\b|whereas\b|w\/|with\b)/i.test(c)) return s;
        var k = first(c), head = k < 0 ? c.slice(0, c.lastIndexOf(',') + 1 || 0) : c.slice(0, c.slice(0, k).lastIndexOf(',') + 1 || 0);
        if (/^\s*(?:w\/|with\b)/i.test(c)) { head = c.slice(0, c.lastIndexOf(',')); if (c.lastIndexOf(',') < 0) return s; }
        if (head.replace(JOIN, '').trim()) { chunks[i - 1].text += ' ' + head.replace(/,\s*$/, '').trim(); c = c.slice(head.length); }
        c = c.replace(JOIN, '');
        if (!c.trim() || /^(?:in|on|at|from)\b/i.test(c.trim())) return s;
      } else c = c.replace(JOIN, '');
      chunks.push({ eye: at[i].eye, text: c.trim() });
    }
    var tail = s.slice(at[at.length - 1].end);
    return chunks.map(function (q, j) { return q.eye + ' ' + q.text + (j === chunks.length - 1 ? tail : ''); }).join('. ');
  }

  CH.plain = function (text) {
    var t = String(text == null ? '' : text).replace(/[\u2018\u2019`\u00b4]/g, "'");
    if (!t.trim() || !CH.lesions) return t;
    try {
      t = corrections(sizes(whether(marks(t))));
      return t.split(/([.;\n]+(?=\s|$)|\n+)/).map(function (s, i) { return i % 2 ? s : eyes(s); }).join('');
    } catch (e) { return String(text); }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = CH;
})(typeof window !== 'undefined' ? window : globalThis);
