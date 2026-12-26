/* EyeClock: rewrites the turns of phrase that change which eye, which hour or whether a finding is there at all, before
   anything else reads the text. "Macula flat OD, drusen OS" becomes one call-out per eye, "HST vs hole at 1" becomes a
   suspicion, "tear at 11 is not present" becomes "no tear at 11". Used by the site and by the extension, so both
   start from the same sentence. It only moves words about: it never adds a finding. */
(function (root) {
  'use strict';
  var CH = (root.CH = root.CH || {});
  var EYE = '(?:(?:the\\s+)?(?:right|left)\\s+eye|both\\s+eyes|O\\.?D\\.?|O\\.?S\\.?|O\\.?U\\.?|RE|LE)';
  var HOUR = "(?:1[0-2]|[1-9])(?::[0-5]\\d)?(?:\\s*o'?\\s?clock)?";
  var NUMBER = '(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)';
  var SAID = '(?:' + HOUR + '|' + NUMBER + "(?:\\s+thirty)?(?:\\s*o'?\\s?clock)?)";   // an hour in figures or in words
  var HOURS;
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
      .replace(/\b(?:hge|h'age)(s?)\b/gi, 'hemorrhage$1').replace(/\b(?:hem|heme)'s\b/gi, 'hemorrhages')
      // "3DD ST to fovea"
      .replace(/\b(ST|IT|SN|IN)\s+(?=(?:to|of)\s+(?:the\s+)?(?:fovea|disc|disk|macula|nerve)\b)/g, function (m, q) { return { ST: 'superotemporal ', IT: 'inferotemporal ', SN: 'superonasal ', IN: 'inferonasal ' }[q]; })
      .replace(/\bperiphery\s+(?=\d+(?:\.\d+)?\s*(?:dd|mm)\b)/gi, 'in the periphery, ')
      .replace(/\s+(?:all\s+)?(?:4|four)\s+quad(?:rant)?s\b(?=\s*(?:$|[,.;]|(?:OD|OS|OU|right|left|and|with)\b))/gi, function (m, at, all) { return /\bin\s*(?:all)?$/i.test(all.slice(0, at)) ? m : ' in all four quadrants'; })
      // "SO in situ", "buckle and oil", "SO fill"
      .replace(/\bSO\b(?=\s*(?:$|[,.;]|(?:in\s+(?:situ|place)|fill(?:ed)?|tamponade|bubble|\d+\s*%)))/g, 'silicone oil')
      .replace(/(\b(?:and|with|under|plus|has|,)\s*)(?<!silicone\s)oil\b(?!\s+(?:gland|red|is|was|has|removed|out))/gi, '$1silicone oil')
      .replace(/(?<!silicone\s)\boil\s+(?=fill|in\s+situ|in\s+place)/gi, 'silicone oil ')
      .replace(/\b(prp)\b([^.;]*?),\s*scars?\s+360\b/gi, '$1 360$2')
      .replace(/\b(silicone\s+oil|gas|buckle|iol|tube)\s+(?:fill|in\s+situ)\b/gi, '$1')
      .replace(re('\\b((?:ppv|vitrectomy|mp|mpp|el|c3f8|sf6)(?:\\s*\\/\\s*\\w+)*)\\s+for\\s+(?:an?\\s+)?' + lesion() + '\\b(?!\\s+(?:at|from|in)\\b)', 'gi'), '$1')
      .replace(/\bin\s+(?=(?:macula|fovea|periphery)\b)/gi, 'in the ').replace(/\bb\/w\b/gi, 'between')
      .replace(/\b(cystoid\s+)?(?:o?edema)\s+(?:in|at|of|involving)\s+(?:the\s+)?(?:macula|fovea)\b/gi, function (m, c) { return (c || '') + 'macular edema'; })
      // "2 HSTs, 10 and 11"
      .replace(re('\\b(?:2|two)\\s+(' + lesion() + ')\\s*[,:]\\s*(' + HOUR + '\\s*(?:and|&)\\s*' + HOUR + ')(?=\\s*(?:$|[.,;]|' + EYE + '))', 'gi'), '$1 at $2')
      // "laser to both tears at 10 and 11", "tears at 10 and 11, laser to both": both tears, not both eyes
      .replace(re('\\blaser(?:ed)?\\s+(?:to|around|of)\\s+(?:both|the\\s+two)\\s+(' + lesion() + '\\s+at\\s+' + HOUR + '\\s*(?:and|&)\\s*' + HOUR + ')', 'gi'), '$1, both lasered')
      .replace(/\blaser(?:ed)?\s+(?:to|around)\s+both\b(?!\s+(?:eyes|maculas?|discs?))(?:\s+(?:tears|holes|breaks))?/gi, 'both lasered')
      .replace(/\bmaybe\s+(?:an?\s+)?/gi, 'possible ').replace(/\bc\/f\s+/gi, 'possible ').replace(/\bconcerning\s+for\s+/gi, 'possible ')
      // asked about, not found
      .replace(re('\\b(' + lesion() + ')\\s+r\\/o(?![\\w\'])', 'gi'), 'possible $1').replace(/\br\/o\s+(?=[a-z])/gi, 'possible ')
      .replace(/\bpost\.?\s+(?=to\s+(?:the\s+)?(?:ora|equator|limbus|lens|arcades?)\b|synechiae?\b|vitreous\b|pole\b|capsul)/gi, 'posterior ')
      .replace(/\bin\s+(?:a\s+)?good\s+position\b/gi, 'in place')
      // "macula's on", "tractional RD", "spares the fovea", "from like 10 to 2", "@ 0200"
      .replace(/\b(mac(?:ula)?)'?s\s+(?=(?:still\s+|now\s+)*(?:on|off|attached|detached)\b)/gi, '$1 ')
      .replace(/\b(mac(?:ula)?)\s+(?:still|now)\s+(?=(?:on|off|attached|detached)\b)/gi, '$1 ')
      .replace(/\btractional\s+(?:RD|detachment)\b/gi, 'tractional retinal detachment')
      .replace(/\bspares\s+(?=(?:the\s+)?(?:fovea|macula)\b)/gi, 'sparing ')
      .replace(re('\\b(from|at|to)\\s+(?:like|maybe|say)\\s+(?=' + HOUR + '(?![\\w%]))', 'gi'), '$1 ')
      .replace(/(@|\bat)\s*0([1-9])(00|30)\b/gi, function (m, a, h, mm) { return 'at ' + h + (mm === '30' ? ':30' : " o'clock"); })
      .replace(/\bjust\s+(above|below)\s+(?=(?:the\s+)?(?:fovea|macula|disc|disk)\b)/gi, '$1 ')
      .replace(/\b(above|below)\s+(?=(?:the\s+)?(?:fovea|disc|disk)\b)/gi, function (m, a) { return /^a/i.test(a) ? 'superior to ' : 'inferior to '; })
      // "the right has a tear at 12 and the left has one at 6"
      .replace(/\bthe\s+(right|left)\s+(?=(?:has|had|shows|one\s+(?:at|from|has))\b)/gi, '$1 eye ')
      // "lattice at 6 left, tear at 5 right eye": the bare word is an eye when the other one is named in full
      .replace(/(?:[^.;\n]|\.(?=\d))+/g, function (s) {
        return s.replace(/(\S+)(\s+)(right|left)(?=\s*(?:,|and\b|$))/gi, function (m, w, gap, e) {
          var o = /^r/i.test(e) ? '(?:left\\s+eye|OS|LE)' : '(?:right\\s+eye|OD|RE)';
          return re('\\b' + o + '\\b').test(s) && !/^(?:in|on|to|the|gaze|than|up|down|and|or|of)$/i.test(w) ? w + gap + e + ' eye' : m;
        });
      })
      // "no RD, PVD present": the PVD is there
      .replace(re('(\\b(?:no|without)\\b[^.;\\n]*?),\\s*(?:and\\s+)?((?:(?!(?:no|or|nor|and|not|without)\\b)[a-z-]+\\s+){0,2}?' + lesion() + ')\\s+(?:is\\s+|are\\s+)?present\\b', 'gi'), '$1. $2')
      // "atrophic hole in the lattice at 12": one hole at 12, in lattice already told
      .replace(re('\\b((?:hole|tear|break)s?)\\s+(?:with)?in\\s+(?:the\\s+|an?\\s+)?(?:area\\s+of\\s+|patch\\s+of\\s+)?lattice(?:\\s+degeneration)?\\s+(at\\s+' + HOUR + ')', 'gi'), function (m, h, at, off, all) { return /\blattice\b/i.test(all.slice(0, off)) ? h + ' ' + at : m; })
      .replace(re('\\b((?:superior|inferior|nasal|temporal|(?:supero|infero)(?:nasal|temporal))\\s+)?(lattice(?:\\s+degeneration)?|t?rr?d|retinal\\s+detachment)\\s*,\\s*(?:from\\s+)?(' + HOUR + '\\s*(?:-|\u2013|to)\\s*' + HOUR + ')(?=\\s*(?:[,.;]|$))', 'gi'), '$1$2 from $3')
      // "RD inferior involving the macula": the macula is off, and the detachment stays where it was said to be
      .replace(/(\b(?:t?rr?d|(?:retinal|tractional)\s+detachment)\b[^.;\n]*?)[\s,]+(?:(?:and\s+)?(?:is\s+)?(?:now\s+)?(?:involving|involves)\s+(?:the\s+)?(?:macula|fovea|mac)|with\s+(?:macular?|foveal?)\s+involvement)\b(?!\s+(?:hole|pucker|edema))/gi, function (m, a) { return /\b(?:not|no|without|possibly)$/i.test(a) ? m : /\b(?:nearly|almost)$/i.test(a) ? a.replace(/[\s,]+\w+$/, '') + ', macula on' : a + ', macula off'; })
      .replace(re('(\\bat\\s+)(' + HOUR + ')\\s*,?\\s*or\\s+(?:at\\s+)?(' + HOUR + ')(?=\\s*(?:[,.;]|$))', 'gi'), '$1$2, or possibly $3')
      // "HST at 10 OD and one at 2 OS", "OD nevus at 4, another at 7 OS": the same finding in the other eye
      .replace(re('(^|[.;\\n]\\s*)(?:(' + EYE + ')\\s+)?([^.;,\\n]*?\\b' + lesion() + ')\\s+(?:at\\s+)?(' + SAID + ')\\s*(?:(?:in\\s+(?:the\\s+)?)?(' + EYE + ')\\s*)?(?:,\\s*and\\b|,|and\\b|&)\\s*(?:another|a\\s+second|one|1)(?:\\s+one)?\\s+(?:at\\s+)?(' + SAID + ')\\s+(?:in\\s+(?:the\\s+)?)?(' + EYE + ')(?=\\s*(?:$|[.,;\\n]))', 'gi'), function (m, a, e1, what, h1, e2, h2, e3) {
        var e = e1 || e2; return !e || (e1 && e2) || re('(?:^|\\s)' + EYE + '(?:\\s|$)').test(what) ? m : a + e + ' ' + what + ' at ' + h1 + '. ' + e3 + ' ' + what + ' at ' + h2;
      })
      .replace(/\bWWP\b/gi, 'white without pressure').replace(/\biris\s+sphincter\s+(tears?|ruptures?)\b/gi, 'iris $1')
      // "not visually significant"
      .replace(/\bnot\s+(visually|clinically|hemodynamically)?\s*significant\b/gi, function (m, a) { return (a ? a + ' ' : '') + 'insignificant'; })
      // "tear at 3?": asked, not found
      .replace(re('(^|[.;,\\n]\\s*|' + EYE + '\\s*:?\\s+)([^.;,?\\n]*?\\b' + lesion() + '\\b[^.;,?\\n]*)\\?(?=\\s*(?:$|[.,;\\n]|r/o\\b|possible\\b))', 'gi'), function (m, a, b) { return /\b(?:possible|no|not|without)\b/i.test(b) ? a + b : a + 'possible ' + b; })
      .replace(/\b(?:waxy\s+)?pallor\s+(?:of|at|in)\s+(?:the\s+)?(?:optic\s+)?(?:disc|disk|nerve(?:\s+head)?)\b/gi, 'disc pallor')
      // "sorry temporal tear, at 9"
      .replace(re('(\\b' + lesion() + ')\\s*,\\s*(?=at\\s+' + HOUR + '\\s*(?:$|[.,;\\n]))', 'gi'), '$1 ')
      // "1 HST at 10, 1 at 2": the second 1 is a tear, not an hour
      .replace(re('(\\bat\\s+' + HOUR + ')\\s*(?:,\\s*and|,|and|&)\\s*(?:1|one)\\s+(?=at\\s+' + HOUR + ')', 'gi'), '$1 and ')
      // "holes: 5, 7 and 9", "3 tears: 10, 11:30 and 2"
      .replace(re('\\b(' + lesion() + ')\\s*:\\s*(?=' + HOUR + '\\s*(?:[,.;]|and\\b|&|$))', 'gi'), '$1 at ')
      // "HST around 10:30", "tear near 10"
      .replace(re('(?<!\\b(?:at|from|to|between|until|through|mm|dd|\\d)\\s+)\\b(?:around|about|near|roughly|approx(?:imately)?|close\\s+to)\\s+(?=' + HOUR + '\\s*(?:[,.;]|$|(?:and|with)\\b|(?:in\\s+(?:the\\s+)?)?' + EYE + '))', 'gi'), 'at ')
      .replace(re('(\\bat\\s+' + HOUR + ')\\s+periphery\\b', 'gi'), '$1 in the periphery')
      .replace(/(?<!(?:mm|dd|diameters?|hours?)\s+)\b(?:just\s+)?posterior\s+to\s+(?:the\s+)?ora\b(?:\s+serrata\b)?/gi, 'in the periphery')
      // "absent PVD", "PVD absent"
      .replace(re('\\babsent\\s+(?=(?:\\w+\\s+)?' + lesion() + '\\b)', 'gi'), 'no ')
      .replace(re('(^|[.;,\\n]\\s*|' + EYE + '\\s*:?\\s+)(' + lesion() + ')\\s+absent\\b', 'gi'), '$1no $2')
      .replace(/\bno\s+hemes?\b/gi, 'no hemorrhage')
      // "drusen > OS": in both, worse in one
      .replace(re('\\b(?:OD|OS|RE|LE)\\s+(' + lesion() + ')\\s*>{1,3}\\s*(?:OD|OS|RE|LE)\\b', 'gi'), 'OU $1')
      .replace(re('(\\b' + lesion() + ')\\s*>{1,3}\\s*(?:OD|OS|RE|LE)\\b', 'gi'), '$1 OU')
      // "R HST 10, L lattice 6"
      .replace(re('(^|[.;,\\n]\\s*|\\band\\s+)([RL])\\s+(?=(?:(?:small|large|old|new|flat|early)\\s+)?' + lesion() + '\\b)', 'gi'), function (m, a, e) { return e === 'R' ? a + 'OD ' : e === 'L' ? a + 'OS ' : m; })
      .replace(re('\\bregressed\\s+(' + lesion() + ')\\b', 'gi'), '$1 regressed')
      .replace(re(',\\s*(?=\\d+\\s*%\\s+' + lesion() + '\\b)', 'gi'), '. ')
      .replace(/\bC\s*:\s*D\s+(?=(?:ratio\s+)?0?\.\d)/g, 'c/d ')
      // "no RT/RD": none of either
      .replace(/\bno\s+((?:RT|HT|HST|RD|VH|SRF|IRF|NVD|NVE|NVI|tears?|holes?|breaks?|PVR|CME|heme|cells?)(?:\s*\/\s*(?:RT|HT|HST|RD|VH|SRF|IRF|NVD|NVE|NVI|tears?|holes?|breaks?|PVR|CME|heme|flare))+)\b/gi, function (m, a) { return 'no ' + a.replace(/\bRT\b/gi, 'tears').replace(/\s*\/\s*/g, ', no '); })
      .replace(/\bno\s+RT\b/g, 'no tears').replace(/\bno\s+([^.,;]*?)\s+or\s+RT\b/g, 'no $1 or tears')
      .replace(/\bquads?\b(?!\s*muscle)/gi, 'quadrants')
      // the lens well placed, then a new finding: the grade after the comma is not the lens's
      .replace(/\b((?:pc\s?iol|pciol|iol|intraocular\s+lens)\b[^.;,\n]*?),\s*(?=(?:trace|mild|moderate|dense|early|[0-4]\s?\+)\s+(?:pco|posterior\s+caps))/gi, '$1. ')
      .replace(/\b((?:full[\s-]thickness\s+)?macular\s+hole)\s*,?\s*stage\s+([1-4])\b/gi, 'stage $2 $1')
      .replace(/\bbull'?s[\s-]?eye\s+maculopathy\b/gi, 'bullseye maculopathy')
      // rows of laser are not an hour and not a count of findings
      .replace(/\b(laser(?:\s+(?:retinopexy|scars?))?|retinopexy)\s*,?\s*(?:x|\u00d7)?\s*(\d|two|three|four)\s+rows?\b/gi, '$1')
      .replace(/\b(?:\d|two|three|four)\s+rows?\s+of\s+(?=laser|retinopexy)/gi, '')
      .replace(/\b((?:retina\s+)?(?:flat|attached))\s+(?:x\s*)?360\b(?:\s*(?:degrees|\u00b0))?/gi, '$1')
      .replace(/(^|[.;,\n]\s*)(?:(?:pt|patient)\s+)?denies\s+(?:any\s+)?(?:(?:new|flashes|floaters|pain|photopsias?|curtains?|vision|visual|loss|changes?|trauma|diplopia|redness|and|or|of|a)\b[\s\/]*)+(?=[.,;\n]|$)\s*[.,;]?\s*/gi, '$1')
      .replace(/\bw\s+(?=[a-z])/g, 'with ')
      .replace(/\s+but\s+(?:the\s+)?mac(?:ula)?\s+(?:is\s+|still\s+|remains\s+)*(on|off|attached|detached)\b/gi, ', macula $1')
      .replace(/(\d)\s*(?:um|\u00b5m|\u03bcm)\b/gi, '$1 microns')
      .replace(/(^|[\s,.;])\?\s*(?=[a-z])/gi, '$1possible ')
      .replace(/^\s*(?:EOMs?|motility)\s*:\s*/i, '')
      .replace(/\b(?:over|under|beneath|overlying|underlying|involving)\s+(?:the\s+)?(?=(?:macula|fovea)\b)/gi, function (m) { return /^inv/i.test(m) ? m : 'in the '; })
      .replace(/\bin\s+(?:all\s+)?(?:4|four)\s+quadrants\b/gi, 'in all four quadrants')
      .replace(/\bworse\s+(?:in\s+|on\s+)?(?:the\s+)?(OD|OS)\b/g, function (m, e) { return 'worse on the ' + (e === 'OD' ? 'right' : 'left'); })
      .replace(/\bK\s+(?=edema|haze|scar|ulcer|infiltrate|abrasion)/g, 'corneal ')
      .replace(/\bcd\s+(?:ratio\s+)?(?=0?\.\d)/gi, 'c/d ')
      .replace(/\bPK\b/g, 'penetrating keratoplasty')
      .replace(/\bin\s+either\s+eye\b/gi, 'in both eyes')
      .replace(/\b(ST|IT|SN|IN)\s+(?=(?:[BH]R[VA]O|RD|RRD|CWS|HST|DBH|MAs?|NVE|SRF|SRH|PRH)\b)/g, function (m, q) { return { ST: 'superotemporal ', IT: 'inferotemporal ', SN: 'superonasal ', IN: 'inferonasal ' }[q]; })
      .replace(/\b(pale|swollen|(?:o)?edematous|cupped|hyperemic|tilted)\s+(?:optic\s+)?(disc|disk|nerve)s?\b/gi, '$2 $1')
      .replace(/\bno\s+view\s+(?:to|of|into)\s+(?:the\s+)?(?:fundus|retina|back|posterior\s+pole)\b/gi, 'no view')
      .replace(/\b(?:sixth|6th|CN\s*(?:VI|6))\s+(?:cranial\s+)?nerve\s+palsy\b/gi, 'lateral rectus palsy')
      .replace(/\bw\/o\b\.?/gi, 'without').replace(/\bw\/(?=\s|[a-z])\s*/gi, 'with ')
      .replace(/\bmod\b\.?(?=\s+(?:n?pdr|cme|csme|erm|vh|vit|dry|wet|ns|nuclear|cataract|myop))/gi, 'moderate')
      .replace(/\bRP\b/g, 'retinitis pigmentosa').replace(/\bhemi[\s-]?(?:C?RVO|retinal vein occlusion)\b/gi, 'hemiretinal vein occlusion')
      .replace(/\b(S|I)(T|N)\s+(?=arcades?\b)/g, function (m, a, b) { return (a === 'S' ? 'supero' : 'infero') + (b === 'T' ? 'temporal ' : 'nasal '); })
      // both arcades are in one eye
      .replace(/\bboth\s+(?:the\s+|temporal\s+|vascular\s+)*(?=arcades?\b)/gi, 'the ')
      .replace(/\bsubmacular\s+(heme|hemorrhage|blood|fluid)\b/gi, 'subretinal $1 in the macula')
      .replace(/\b([0-4]\s*\+|trace)\s+cells?\s+(?:and|&|\/)\s+flare\b/gi, '$1 cell, $1 flare')
      // the dye is how it was seen
      .replace(/[\s,]+(?:with|w\/|on)\s+(?:positive\s+)?(?:fluorescein|fluoro?)(?:\s+(?:staining|stain|uptake))?\b/gi, '')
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
      // the operation says what it was for, not what is there now
      .replace(re('((?:\\bs\\/p|\\bstatus\\s+post|\\bpost)\\b[^.;,\\n]*?)\\s+for\\s+(?:an?\\s+)?(?:mac\\s+hole|macular?\\s+hole|' + L + ')\\b(?!\\s+(?:at|from|in)\\b)', 'gi'), '$1')
      .replace(/\b(?:mac(?:ular)?\s+|retinal\s+)?hole\b(?:\s+(?:s\/p|status\s+post|after)\s+(?:repair|surgery|ppv|vitrectomy)\s*,?)?\s+(?:is\s+|now\s+|has\s+|remains\s+)*(?:closed|sealed\s+shut)\b/gi, 'closed macular hole')
      .replace(re('\\b(?:pigmented|dark|elevated|flat)\\s+lesion\\s+((?:at|from)\\s+' + HOUR + ')\\s*[,:]\\s*((?:\\w+\\s+){0,2}?' + L + ')\\s+(?:vs|versus|or)\\.?\\s+((?:\\w+\\s+){0,2}?' + L + ')\\b', 'gi'), 'possible $2 vs $3 $1')
      .replace(re('\\b(no|without)\\s+(?:(?:obvious|visible|definite)\\s+)?(?:outer|inner)\\s+(?:(?:layer|leaf|wall|retinal)\\s+)?(?=' + L + '\\b)', 'gi'), '$1 ')
      // taken off or gone: listed as that, never drawn as still there
      .replace(/\b(?:erm|epiretinal\s+membrane|ilm)\s+(?:(?:is|was|has\s+been|now)\s+)*peeled\b/gi, 'peeled membrane')
      .replace(/\b(?:silicone\s+)?oil\s+(?:(?:is|was|has\s+been|now)\s+)*(?:removed|out)\b/gi, 'silicone oil removed')
      // "VMT ruled out", "tear excluded at 3": not there
      .replace(re('\\b(' + L + '|' + ((CH.summary && CH.summary.noMark) || 'n?pdr') + ')((?:\\s+(?:at|from)\\s+' + HOUR + ')?)\\s+(?:(?:is|was|were|has\\s+been|have\\s+been)\\s+)?(?:ruled\\s+out|excluded|r\\/o\'?d)\\b((?:\\s+at\\s+' + HOUR + ')?)', 'gi'), 'no $1$2$3')
      // "no outer or inner holes", "no orange pigment or SRF": the "no" goes for both
      .replace(re('\\bno\\s+(?:outer|inner)\\s+(?:or|and)\\s+(?:outer|inner)\\s+(?:(?:layer|leaf|retinal)\\s+)?(?=' + L + '\\b)', 'gi'), 'no ')
      .replace(re('\\bno\\s+((?:[a-z-]+\\s+){1,4}?)(?:or|nor)\\s+(?=(?:[a-z]+\\s+)?' + L + '\\b)', 'gi'), function (m, a) { return first(a) >= 0 ? m : 'no ' + a.trim() + ', no '; })
      // "laser around the tear at 10": with its hour it is a tear being told, not one already drawn
      .replace(re('\\b((?:laser|retinopexy|scars?|cryo\\w*|lasered)\\b[^.;,\\n]*?\\b(?:around|surrounding|about|encircling)\\s+)the\\s+(?=(?:\\w+\\s+)?' + L + '\\s+at\\s+' + HOUR + ')', 'gi'), '$1a ')
      // "severe NPDR OD, moderate OS"
      .replace(re('\\b(mild|moderate|severe|early|advanced|wet|dry)\\s+(' + ((CH.summary && CH.summary.noMark) || 'n?pdr') + '|' + L + ')\\s+(' + EYE + ')\\s*(?:,|and\\b)\\s*(?:and\\s+)?(mild|moderate|severe|early|advanced|wet|dry)\\s+(?:in\\s+(?:the\\s+)?)?(' + EYE + '|right|left)(?=\\s*(?:$|[.,;]))', 'gi'), function (m, a, what, e1, b, e2) { return e1 + ' ' + a + ' ' + what + '. ' + (/^r/i.test(e2) && !/eye/i.test(e2) ? 'OD' : /^l/i.test(e2) && !/eye/i.test(e2) ? 'OS' : e2) + ' ' + b + ' ' + what; })
      // "lattice at 6 without holes": said the way every other negative is
      .replace(re('[\\s,]+without\\s+(?:any\\s+)?((?:(?:associated|obvious|subretinal|macular)\\s+)*' + L + '\\b)', 'gi'), ', no $1')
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
      // "hole at 7, 1.5 DD OS": the size goes in front so the eye stays with the hour
      .replace(re('\\b((?:(?:flame|dot|blot|drance|disc|preretinal|subretinal)\\s+)?' + lesion() + ')\\s+(at\\s+' + HOUR + ')\\s*,\\s*(' + NUM + '\\s*' + U + ')\\s+(?=(?:in\\s+the\\s+)?' + EYE + '(?:\\s|[.,;]|$))', 'gi'), '$3 $1 $2 ')
      // "nevus at 5 o'clock and 8", "HST 10:30 and 1:30": two hours of one finding
      .replace(re('\\b(' + lesion() + ')\\s+(?:at\\s+)?(' + HOUR + ')\\s*(and|&)\\s*(?:at\\s+)?(' + HOUR + ')(?=\\s*(?:$|[.,;]|' + EYE + '|(?:in\\s+the\\s+)?(?:right|left)))', 'gi'), function (m, les, a, and, b) { return les + ' at ' + a.replace(/\s*o'?\s?clock/i, '') + ' and ' + b.replace(/\s*o'?\s?clock/i, ''); })
      // "lattice 2 to 4 and 7 to 9": two places of one finding
      .replace(re('\\b(' + lesion() + ')\\s+((?:from\\s+)?' + HOUR + '\\s*(?:-|\u2013|to|through)\\s*' + HOUR + ')((?:\\s*(?:,|and|&|,\\s*and)\\s*(?:from\\s+)?' + HOUR + '\\s*(?:-|\u2013|to|through)\\s*' + HOUR + '(?!\\s*(?:mm|dd|disc|microns?|%|clock\\s+hours)))+)', 'gi'), function (m, les, a, more) {
        return les + ' ' + a + more.replace(re('\\s*(?:,\\s*and|,|and|&)\\s*(?=(?:from\\s+)?' + HOUR + '\\s*(?:-|\u2013|to|through))', 'gi'), ' and ' + les + ' ');
      })
      // "CWS x3": how many
      .replace(re('\\b(' + lesion() + ')\\s*(?:x|\u00d7)\\s?([2-9])\\b(?!\\s*(?:rows?|mm|dd|x|by|\\d|\\.))', 'gi'), '$2 $1')
      .replace(re('(' + NUM + '\\s*(?:by|x|\u00d7)\\s*' + NUM + ')\\s*(?:by|x|\u00d7)\\s*(' + NUM + ')\\s*(' + U + ')\\b', 'gi'), '$1 $3, $2 $3 thick')
      // thickness has no place on a flat drawing: listed on its own, after the finding
      .replace(re('([^.;\\n]*?\\b' + lesion() + '\\b[^.;\\n]*?)[\\s,]+(?:and\\s+|with\\s+)?(' + NUM + ')\\s*(mm|microns?)\\s+(?:thick|high|tall|in\\s+height|in\\s+thickness)\\b([^.;\\n]*)', 'gi'), '$1$4. thickness $2 $3')
      .replace(re('(\\bat\\s+' + HOUR + ')\\s*,\\s*(?=' + NUM + '\\s*(?:(?:by|x|\u00d7)\\s*' + NUM + '\\s*)?' + U + '\\b)', 'gi'), function (m, at) { return at.replace(/\s*o'?\s?clock$/i, '') + " o'clock, size "; })
      // "tear at 11 with 2 disc diameters of fluid": the size of the fluid, not of the tear
      .replace(re('(\\bat\\s+' + HOUR + ')([^.;\\n]*?)[\\s,]+with\\s+(?:about\\s+)?(' + NUM + '|one|two|three|four)\\s*(' + U + ')\\s+(?:cuff\\s+)?of\\s+(?:surrounding\\s+)?(?:subretinal\\s+)?(?:fluid|srf)\\b', 'gi'), '$1$2. subretinal fluid $1, $3 $4')
      // "ulcer 2 mm with hypopyon 1 mm": each has its own size
      .replace(re('(' + NUM + '\\s*' + U + ')\\s+(?:with|and)\\s+(?=(?:an?\\s+)?' + lesion() + '\\s+(?:of\\s+)?' + NUM + '\\s*' + U + '\\b)', 'gi'), '$1. ')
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
    // "tear at 1, no wait, make that the left eye", "correction left eye"
    t = t.replace(re('[\\s,]+(?:(?:no|nope|sorry|wait|actually|correction|make\\s+(?:that|it)|rather|should\\s+be|scratch\\s+that)[\\s,:]+)+(?:(?:in|on)\\s+)?(?:the\\s+)?(right\\s+eye|left\\s+eye|OD|OS|RE|LE)(?=\\s*(?:$|[.;\\n]))', 'gi'), function (m, e) { return ', I mean the ' + (/^(?:r|od)/i.test(e) ? 'right' : 'left') + ' eye'; });
    var L = lesion();
    t = t.replace(/[\s,]+(?:(?:no|wait|sorry|actually|hold\s+on)[\s,]*)+(?=\s*(?:$|[.;\n]))/gi, '');
    // "left eye tear at 2, scratch that, retinal hole at 2": the eye was not taken back
    t = t.replace(re('(^|[.;\\n]\\s*)((?:in\\s+the\\s+)?' + EYE + ')\\s+([^.;\\n]*?' + L + '[^.;\\n]*?)[\\s,.]+(?:no\\s+)?(?:scratch|strike|cancel|forget)\\s+that[\\s,.]+(?=([^.;\\n]*))', 'gi'), function (m, a, e, was, now) {
      return first(now) < 0 || re('(?:^|\\s)' + EYE + '(?:\\s|$)').test(now) ? m : a + e + ' ';
    });
    return t.replace(re('^(\\s*)((?:' + EYE + '\\s+)?)([^.,;]*?\\b(' + L + ')\\b[^.,;]*?)' + said + '(' + EYE + ')\\s+([^.,;]*?\\b(' + L + ')\\b)', 'gim'), function (m, lead, e1, whole, a, e2, rest, b) {
      return a.toLowerCase() === b.toLowerCase() ? lead + e2 + ' ' + rest : m;
    });
  }

  var FIX = /\b(?:no|nope|sorry|actually|wait|i\s+mean(?:t)?|that'?s|that\s+(?:is|was)|it'?s|it\s+(?:is|was)|should\s+be|wrong|same|ditto|likewise|similarly|as\s+well|also|too|scratch|undo|switch|move|change|copy|erase|remove|delete)\b[\s,]*(?:(?:\w+\s+){0,3}(?:in|on|for|to|with|from)\s+)?(?:the\s+)?(?:right|left|both|other|OD|OS|OU)\b/i;
  // an instruction about what is already there, not a finding with its eye said last
  var ORDER = /\b(?:no|nope|sorry|actually|wait|i\s+mean(?:t)?|that'?s|that\s+(?:is|was)|it'?s|it\s+(?:is|was)|should\s+be|wrong|same|ditto|likewise|similarly|as\s+well|also|too|scratch|undo)\b[\s,]*(?:(?:in|on|for|to|with)\s+)?(?:the\s+)?(?:right|left|both|other|OD|OS|OU)\b|\b(?:switch|move|change|shift|copy|clear|erase|wipe|reset|empty|remove|delete|take|get\s+rid|put)\b/i;
  // parts of the eye and signs that are words beside the drawing, not marks on it
  var PART = /\b(?:c\/?d|cdr|disc|disk|nerve|cup|macula|fovea|vessels?|periphery|retina|vitreous|cornea|lens|iris|chamber|ac|k|ns|psc|cells?|flare|pvr|ppa|tilted|amd|n?pdr|retinopathy|irma|beading|irf|csc|csr|myopic|degeneration)\b/i;
  var JOIN = /^[\s,]*(?:(?:and|but|while|whereas|then|also|plus)\b[\s,]*)*/i;
  HOURS = '(?:at\\s+|from\\s+)?' + HOUR + '(?:\\s*(?:-|\u2013|to|through)\\s*' + HOUR + ')?';
  // the other eye named part way through, in shorthand or after its finding
  function mixed(s, at) {
    var L = lesion(), x, k;
    // "lattice 1-3 OS, 10-11 OD", "tear at 11 OD and 1 OS": the second eye has the same finding at its own hour
    x = s.match(re('^\\s*([^.;]*?\\b' + L + '(?:\\s+(?:patent|open|closed|treated|lasered))?)[\\s,]+(' + HOURS + ')\\s+(?:in\\s+(?:the\\s+)?)?(' + EYE + ')\\s*(?:,|and\\b|&|/)\\s*(?:and\\s+)?(' + HOURS + ')\\s+(?:in\\s+(?:the\\s+)?)?(' + EYE + ')(?=\\s*(?:$|,))', 'i'));
    if (x && !re('(?:^|\\s)' + EYE + '(?:\\s|$)').test(x[1])) {
      k = x[1].lastIndexOf(',') + 1;
      var place = function (h) { return /^(?:at|from)\b/i.test(h) ? h : (/-|\u2013|to|through/.test(h) ? 'from ' : 'at ') + h; }, what = x[1].slice(k).replace(/\b(?:at|from)\s*$/i, '').trim();
      return x[3] + ' ' + x[1].trim() + ' ' + place(x[2]) + '. ' + x[5] + ' ' + what + ' ' + place(x[4]) + s.slice(x[0].length);
    }
    // "dot blot hemes nasal OD and temporal OS", "lattice inferiorly OD and superiorly OS"
    var Q = '(?:(?:supero|infero)?(?:nasal|temporal)|superior|inferior)(?:ly)?';
    x = s.match(re('^\\s*([^.;,]*?\\b' + L + ')\\s+(' + Q + ')\\s+(?:in\\s+(?:the\\s+)?)?(' + EYE + ')\\s*(?:,|and\\b|&)\\s*(?:and\\s+)?(' + Q + ')\\s+(?:in\\s+(?:the\\s+)?)?(' + EYE + ')(?=\\s*(?:$|,))', 'i'));
    if (x && !re('(?:^|\\s)' + EYE + '(?:\\s|$)').test(x[1])) return x[3] + ' ' + x[1].trim() + ' ' + x[2] + '. ' + x[5] + ' ' + x[1].trim() + ' ' + x[4] + s.slice(x[0].length);
    // "OD tear at 11, OS at 1", "HST OD 10, OS 2"
    x = s.match(re('^\\s*(?:(' + EYE + ')\\s+([^.,;]*?\\b' + L + ')|([^.,;]*?\\b' + L + ')\\s+(' + EYE + '))\\s+(' + HOURS + ')\\s*(?:,|and\\b|&)\\s*(?:and\\s+)?(' + EYE + ')\\s+(' + HOURS + ')(?=\\s*(?:$|,))', 'i'));
    if (x) {
      var at2 = function (h) { return /^(?:at|from)\b/i.test(h) ? h : (/-|\u2013|to|through/.test(h) ? 'from ' : 'at ') + h; }, it = (x[2] || x[3]).trim();
      return (x[1] || x[4]) + ' ' + it + ' ' + at2(x[5]) + '. ' + x[6] + ' ' + it + ' ' + at2(x[7]) + s.slice(x[0].length);
    }
    // "RD OD from 9 to 1, PVR grade C, OS PVD": the last eye comes before its own finding
    k = at[at.length - 1];
    if (at.length > 1 && s.slice(0, at[0].start).replace(JOIN, '').trim() && /,\s*(?:and\s+|but\s+)?$/i.test(s.slice(0, k.start)) && !/^\s*(?:,|with\b)/i.test(s.slice(k.end)) && first(s.slice(k.end)) >= 0) {
      return eyes(s.slice(0, k.start).replace(/[\s,]+(?:and\s+|but\s+)?$/i, '')) + '. ' + s.slice(k.start).trim();
    }
    // "angioid streaks OU with CNV on the right": the first is still in both eyes
    x = s.match(re('^\\s*(?:(OU|both\\s+eyes)\\s+([^.;]*?\\b' + L + '\\b[^.;]*?)|([^.;]*?\\b' + L + '\\b[^.;]*?)\\s+(?:in\\s+)?(OU|both\\s+eyes))\\s*(?:,\\s*)?(?:(?:with|and|plus)\\s+|,\\s*)([^.;]*?\\b' + L + '\\b[^.;]*?)\\s+(?:(?:on|in)\\s+(?:the\\s+)?)?(right|left|OD|OS)(?:\\s+eye)?\\s*$', 'i'));
    if (x && at.length <= 2) return 'OU ' + (x[2] || x[3]).trim() + '. ' + (/^(?:right|od)$/i.test(x[6]) ? 'OD ' : 'OS ') + x[5].trim();
    // "OS lattice 5 to 7, horseshoe tear OD at 11": one eye first, then a finding with its own eye after it
    if (at.length < 2 || s.slice(0, at[0].start).replace(JOIN, '').trim()) return null;
    if (/^\s*(?:OU|both\s+eyes)\b/i.test(s)) s = s.replace(/\s+with\s+(?=[^,]*\b(?:OD|OS|right|left)\b)/i, ', ');
    var bits = s.split(/(\s*,\s*(?:(?:and|but|while|whereas)\s+)?|\s+(?:and|but|while|whereas)\s+)/), out = bits[0], moved = false;
    for (var i = 2; i < bits.length; i += 2) {
      var b = bits[i], m = eyeRe().exec(b), before = m ? b.slice(0, m.index + m[1].length).trim() : '';
      if (before && first(b.slice(m.index + m[0].length)) >= 0) { out += bits[i - 1] + before + '. ' + b.slice(m.index + m[1].length); moved = true; continue; }
      if (before && !/\b(?:in|on|of|to|than|from|with)$/i.test(before) && (first(before) >= 0 || PART.test(before))) { out += '. ' + m[2] + ' ' + before + b.slice(m.index + m[0].length); moved = true; }
      else out += (m && !before ? '. ' : bits[i - 1]) + b;
    }
    return moved ? out : null;
  }
  // "mild CME, moderate ERM": how bad or how big belongs to the finding it stands before
  function apart(s) {
    // "PVD, superotemporal lattice": the quadrant is the lattice's
    s = s.replace(re('(^|,)([^,]*?\\b' + lesion() + '\\b[^,]*?),\\s*(?:and\\s+)?(?=(?:(?:small|large|old|new|chronic|fresh|shallow|bullous)\\s+)*(?:(?:supero|infero)(?:nasal|temporal)|superior|inferior)\\s+(?:(?:small|large|old|new|chronic|fresh|shallow|bullous|choroidal|flame|dot|blot|dot-blot|preretinal|subretinal)\\s+)*' + lesion() + '\\b)', 'gi'), function (m, a, b) { return /\b(?:no|not|without|denies|possible|possibly|probable|suspected|query|vs|versus)\b/i.test(b) ? m : a + b + '. '; });
    if (/\b(?:no|not|without|denies|possible|possibly|probable|suspected|query|vs|versus)\b/i.test(s)) return s;
    return s.replace(re('\\b(' + ((CH.summary && CH.summary.noMark) || 'n?pdr') + ')\\s*(?:,|with\\b)\\s*(?=(?!no\\b)[a-z]{3,})', 'gi'), '$1. ')
      .replace(re('(\\b' + lesion() + '\\b[^.,;]*?(?:,\\s*mac(?:ula)?\\s+(?:on|off))?)\\s*,\\s*(?:and\\s+)?(?=(?:(?:[0-4]\\s?\\+|mild|moderate|severe|small|large|tiny|big|scattered|dense|diffuse|extensive|few|a\\s+few|several|multiple|many|occasional|rare|early|subtle|old|chronic|new|fresh)\\s+)+(?!(?:\\w+\\s+){0,3}(?:cuff|fluid|srf)\\b)(?:\\w+\\s+)?' + lesion() + '\\b)', 'gi'), '$1. ')
      // "CWS, disc hemorrhage at 5", "exudates, peripapillary atrophy": the disc belongs to the second
      .replace(re('(\\b' + lesion() + '\\b[^.,;]*?)\\s*,\\s*(?:and\\s+)?(?=(?:optic\\s+)?(?:disc|disk|peripapillary|macular|foveal)\\s+(?:' + lesion() + '|atrophy|edema|pallor|drusen)\\b)', 'gi'), '$1. ')
      .replace(/\b(peripapillary\s+atrophy|ppa)\s*,\s*(?=(?!no\b)[a-z])/gi, '$1. ')
      // "drusen with superonasal RD": the quadrant is the detachment's
      .replace(re('(\\b' + lesion() + '\\b[^.,;]*?)\\s+with\\s+(?=(?:(?:supero|infero)(?:nasal|temporal)|superior|inferior|nasal|temporal)\\s+' + lesion() + '\\b)', 'gi'), '$1. ')
      // "1+ flare, 2 mm hypopyon", "CNV with 2+ SRF": the number goes with what follows it
      .replace(re('(\\b(?:cells?|flare)\\b)\\s*(?:,|and\\b|with\\b)\\s*(?=\\d+(?:\\.\\d+)?\\s*(?:mm|%)\\s+(?:\\w+\\s+)?' + lesion() + '\\b)', 'gi'), '$1. ')
      .replace(re('(\\b' + lesion() + '\\b[^.,;]*?)\\s+(?:with|and)\\s+(?=(?:[0-4]\\s?\\+|trace)\\s*' + lesion() + '\\b(?![^.;]*\\b' + EYE + '))', 'gi'), '$1. ')
      // "NVE nasal to disc and along IT arcade": two places of one finding
      .replace(re('(\\b' + lesion() + ')((?:\\s+(?:nasal|temporal|superior|inferior))?\\s+(?:to|at|along)\\s+(?:the\\s+)?(?:disc|disk|fovea|macula|(?:[a-z]+\\s+)?arcades?))\\s+and\\s+(?=(?:along|at)\\s+(?:the\\s+)?(?:disc|disk|(?:[a-z]+\\s+)?arcades?)\\b)', 'gi'), '$1$2. $1 ')
      .replace(/\b(keratoplasty|corneal\s+graft)\s+with\s+(?=\d)/gi, '$1. ')
      .replace(/[\s,]+(?:with|and)\s+(?=fibrovascular\s+proliferation\b)/gi, '. ')
      // "laser scar at 3 with new tear at 5", "scar superonasal with adjacent active retinitis"
      .replace(re('(\\b' + lesion() + '\\b[^.,;]*?)\\s*,?\\s*(?:now\\s+)?(?:with|and)\\s+(?=(?:(?:adjacent|new|active|fresh|old|recurrent|residual|overlying|underlying|associated)\\s+)+' + lesion() + '\\b)', 'gi'), function (m, a, off, all) {
        // fluid with no hour of its own lies at the finding it came with
        var h = a.match(re('\\bat\\s+' + HOUR, 'i')), rest = all.slice(off + m.length), fluid = /^(?:\w+\s+)+?(?:srf|subretinal\s+fluid)\b/i.exec(rest);
        return a + '. ' + (h && fluid && !/\bat\s+\d/.test(rest) ? h[0] + ' ' : '');
      })
      .replace(/\s*,\s*(?=(?:attenuated|narrowed|tortuous)\s+(?:\w+\s+)?(?:vessels|arterioles|arteries|vasculature)\b)/gi, '. ');
  }
  // the eye said last in each part of a sentence: "macula flat OD, drusen OS"
  function eyes(s) {
    if (!s.trim()) return s;
    var y = s.match(re('^\\s*(' + EYE + ')\\s+([^.;]*?\\b' + lesion() + '\\b)([^.;]*?)[\\s,]+(?:and\\s+|but\\s+)?(' + EYE + ')\\s*:?\\s*(?:has\\s+|with\\s+)?(?:the\\s+)?(?:same|similar|another|one)(?:\\s+(?:thing|finding|one|lesion))?\\s+(?:at\\s+|from\\s+)?(' + HOURS + ')\\s*$', 'i'));
    // "OD horseshoe tear at 11, OS same at 1"
    if (y && !re('(?:^|\\s)' + EYE + '(?:[\\s,]|$)').test(y[2] + y[3])) return y[1] + ' ' + y[2] + y[3] + '. ' + y[4] + ' ' + y[2].slice(y[2].lastIndexOf(',') + 1).trim() + ' ' + (/^(?:at|from)\b/i.test(y[5]) ? y[5] : (/-|\u2013|to/.test(y[5]) ? 'from ' : 'at ') + y[5]);
    // each part opens with its own eye: "OD 2+ NS, 1+ PSC, OS PCIOL clear", "OD tear at 11, OS flat"
    if (!FIX.test(s) && re('^\\s*' + EYE + '\\b', 'i').test(s)) {
      s = s.replace(re('\\s*,\\s*(?:and\\s+|but\\s+|while\\s+)?(?=' + EYE + '\\s*:?\\s+(?!with\\b|and\\b|at\\b|from\\b|0?\\.\\d|\\d+(?:\\s*(?:-|to)\\s*\\d+)?\\s*(?:$|,))\\S)', 'g'), '. ');
      if (/\.\s/.test(s)) return s.split(/(\.\s+)/).map(function (q, i) { return i % 2 ? q : eyes(q); }).join('');
    }
    // "ERM OD with lamellar hole, OS macula normal": what comes after "with" is in the first eye
    y = s.match(re('^\\s*([^.;,]*?\\b' + lesion() + '(?:\\b[^.;,]*?)?)\\s+(?:in\\s+(?:the\\s+)?)?(' + EYE + ')\\s+((?:(?:at|from)\\s+[^.;,]*?)?with\\b[^.;,]*?(?:,?\\s*(?:size\\s+)?\\d+(?:\\.\\d+)?\\s*(?:mm|dd)\\b[^.;,]*?)?)\\s*(?:,|\\bbut\\b|\\band\\b)\\s*(?:and\\s+|but\\s+)?(' + EYE + '\\b[\\s\\S]*)$', 'i'));
    if (y && !/^(?:both|O\.?U)/i.test(y[2]) && !re('(?:^|\\s)' + EYE + '(?:\\s|$)').test(y[1] + ' ' + y[3])) return y[2] + ' ' + y[1] + ' ' + y[3] + '. ' + eyes(y[4]);
    var R = eyeRe(), m, at = [];
    while ((m = R.exec(s))) { at.push({ start: m.index + m[1].length, end: m.index + m[0].length, eye: m[2] }); R.lastIndex = m.index + m[0].length; }
    if (!at.length) return s;
    var x, i;
    // "C/D 0.7 OD 0.4 OS"
    x = s.match(re('^\\s*(cup[\\s-](?:to|\\/)[\\s-]disc(?:\\s+ratio)?|c\\/?d(?:\\s+ratio)?|cdr)\\s+(?:of\\s+|is\\s+)?(0?\\.\\d+)\\s*(' + EYE + ')[\\s,]+(?:and\\s+)?(0?\\.\\d+)\\s*(' + EYE + ')(?=\\s*(?:$|,|with\\b))([\\s\\S]*)$', 'i'));
    if (x) {
      var tail2 = x[6].replace(/^[\s,]*(?:with\s+)?/i, '').trim(), who = tail2.match(re('^(.*?)\\s+(' + EYE + ')\\s*$', 'i'));
      return x[3] + ' ' + x[1] + ' ' + x[2] + '. ' + x[5] + ' ' + x[1] + ' ' + x[4] + (tail2 ? '. ' + (who ? who[2] + ' ' + who[1] : x[5] + ' ' + tail2) : '');
    }
    // "tear OD at 11 and OS at 1"
    x = s.match(re('^\\s*([^.,;]*?\\b' + lesion() + ')\\s+(' + EYE + ')\\s+((?:at|from)\\s+[^.,;]*?)[\\s,]+(?:and\\s+)?(' + EYE + ')\\s+((?:at|from)\\s+[^.,;]*)$', 'i'));
    if (x && at[0].start > first(s) && first(x[3]) < 0 && first(x[5]) < 0) return x[2] + ' ' + x[1] + ' ' + x[3] + '. ' + x[4] + ' ' + x[1] + ' ' + x[5];
    // "geographic atrophy OU, foveal sparing on the right": the remark is about one of the two eyes
    x = s.match(/^\s*(?:(OU|both eyes)\s+([^.,;]+?)|([^.,;]+?)\s+(?:in\s+)?(OU|both eyes))\s*,\s*(?:with\s+)?([^.,;]+?)\s+(?:(?:on|in)\s+(?:the\s+)?)?(right|left|OD|OS)(?:\s+eye)?\s*$/i);
    if (x && first(x[5]) < 0 && first(x[2] || x[3]) >= 0 && !/\b(?:worse|more|greater|denser|heavier|less|fewer|milder|larger|smaller)\b/i.test(x[5])) {
      var les = x[2] || x[3], one = /^(?:right|od)$/i.test(x[6]) ? 'OD' : 'OS';
      return (one === 'OD' ? 'OS ' : 'OD ') + les + '. ' + one + ' ' + les + ', ' + x[5];
    }
    // one eye, said last, for something with no mark: "optic disc pallor left eye"
    if (ORDER.test(s)) return s;
    var mix = mixed(s, at); if (mix) return mix;
    var lead = s.slice(0, at[0].start).replace(JOIN, '').trim(), rest = s.slice(at[0].end);
    if (at.length === 1 && lead && (!rest.trim() || (first(lead) < 0 && PART.test(lead) && /^\s*(?:,|with\b|w\/|(?:supero|infero)?(?:nasal|temporal)|superior|inferior|in\s+all)/i.test(rest)))) return at[0].eye + ' ' + lead + rest;
    // "hyphema OS 2 mm", "history of RD OS, now flat, buckle in place": one eye was named, so all of it is in that eye
    if (at.length === 1 && lead && (first(lead) >= 0 || PART.test(lead) || /^(?:s\/p|status|history|possible)\b/i.test(lead)) && !/\b(?:bilateral\w*|both|worse|more|less|greater|than|looking|exam\w*|other|fellow|same|shows?)\b/i.test(lead + rest)) return at[0].eye + ' ' + lead + (/^\s*[,:]/.test(rest) ? '' : ' ') + rest.replace(/^\s+/, '');
    // every part has its eye at the end
    if (at.length < 2 || !s.slice(0, at[0].start).replace(JOIN, '').trim()) return s;
    var chunks = [], L = lesion();
    for (i = 0; i < at.length; i++) {
      var c = s.slice(i ? at[i - 1].end : 0, at[i].start);
      if (i) {
        var ou = /^(?:O\.?U|both)/i.test(at[i - 1].eye), where = /^\s*(?:(?:at|from|in|on|along|near|over|under|with|w\/)\b|\d|(?:supero|infero)?(?:nasal|temporal)|superior|inferior)/i.test(c) && !(ou && /^\s*with\b/i.test(c));
        if (!where && !/^\s*(?:,|and\b|but\b|while\b|whereas\b|with\b)/i.test(c)) return s;
        if (ou) c = c.replace(/^\s*with\b/i, ', ');
        // "lattice OD at 6 and tear OS": the joining word ends the first eye's part
        if (where && c.indexOf(',') < 0) { var cut = c.match(re('^(.*?)\\s(?:and|but)\\s+(?=[^,]*' + L + ')', 'i')); if (!cut) return s; c = cut[1] + ',' + c.slice(cut[0].length); }
        var segs = c.split(','), n0 = where ? 1 : 0;
        // what has no finding in it, or says something is not there, goes on with the eye before it
        while (n0 < segs.length - 1 && (/^\s*(?:and\s+|but\s+)?(?:no|not|without)\b/i.test(segs[n0]) || (first(segs[n0]) < 0 && !(CH.summary && CH.summary.noMark && re('\\b(?:' + CH.summary.noMark + '|ns|psc|cells?|flare)\\b', 'i').test(segs[n0]))) || ou)) n0++;
        var head = segs.slice(0, n0).join(',');
        if (head.replace(JOIN, '').trim()) chunks[i - 1].text += (/^\s*(?:and|but)?\s*$/.test(head) ? '' : (where ? ' ' : ', ') + head.replace(/^[\s,]+/, '').trim());
        c = segs.slice(n0).join(',');
        c = c.replace(JOIN, '');
        if (!c.trim() || /^(?:in|on|at|from)\b/i.test(c.trim())) return s;
      } else c = c.replace(JOIN, '');
      chunks.push({ eye: at[i].eye, text: c.trim() });
    }
    var tail = s.slice(at[at.length - 1].end);
    return chunks.map(function (q, j) { return q.eye + ' ' + q.text + (j === chunks.length - 1 ? tail : ''); }).join('. ');
  }

  // a sentence cut in two whose one eye was said in the middle: both parts are in that eye
  function led(was, now) {
    if (was === now) return now;
    var m = was.match(eyeRe());
    if (!m || m.length !== 1 || re('^\\s*' + EYE + '\\b', 'i').test(was)) return now;
    var e = m[0].replace(/^[\s,(]*(?:(?:in|on|of)\s+(?:the\s+)?)?/i, '').trim();
    return now.split(/\.\s+/).map(function (p) { return p.match(eyeRe()) || !p.trim() ? p : e + ' ' + p; }).join('. ');
  }

  /**
   * The last check: every finding named in the text has to come out somewhere, drawn, listed or said back. types are the kinds
   * drawn, said is every other word shown. Returns the names that did not, so they can be reported instead of vanishing.
   */
  var KIND = null;
  CH.unheard = function (text, types, said) {
    // after a correction or a removal, what was said first is meant to be gone
    if (!CH.lesions || /\b(?:undo|delete|remove|erase|scratch|cancel|never ?mind|get rid|take (?:that|it|out|away)|start (?:over|again)|reset|new patient|next patient|make (?:it|that)|actually|correction|sorry|wait|i mean(?:t)?|that'?s|should be|not an?|clear (?:the|all|everything|it|that))\b/i.test(String(text))) return [];
    if (!KIND) { KIND = {}; Object.keys(CH.lesions).forEach(function (k) { var L = CH.lesions[k]; (L.say || []).concat(L.sayCtx || [], L.abbr ? [L.abbr.toLowerCase()] : []).forEach(function (x) { (KIND[x] = KIND[x] || []).push(k); }); }); }
    var t = CH.plain(text), all = String(said || '').toLowerCase(), g = re('\\b(' + lesion() + ')\\b', 'gi'), m, out = [];
    while ((m = g.exec(t))) {
      var w = m[1].toLowerCase().replace(/\s+/g, ' '), one = w.replace(/s$/, ''), kinds = KIND[w] || KIND[one] || [];
      if (!kinds.length || kinds.some(function (k) { return types.indexOf(k) >= 0; })) continue;
      // "flame hemes", "Drance heme": the plain word went with the kind of hemorrhage that was drawn
      if (/^(?:hemes?|hemorrhages?|haemorrhages?)$/.test(w) && types.some(function (k) { return CH.lesions[k] && CH.lesions[k].cat === 'hemorrhage' || /heme/.test(k); })) continue;
      if (all.indexOf(one) >= 0 || kinds.some(function (k) { var L = CH.lesions[k]; return (L.say || []).concat(L.label.toLowerCase(), L.abbr ? L.abbr.toLowerCase() : []).some(function (x) { return x.length > 1 && all.indexOf(x) >= 0; }); })) continue;
      if (out.indexOf(m[1]) < 0) out.push(m[1]);
    }
    return out;
  };

  CH.plain = function (text) {
    var t = String(text == null ? '' : text).replace(/[\u2018\u2019`\u00b4]/g, "'");
    if (!t.trim() || !CH.lesions) return t;
    try {
      t = corrections(sizes(whether(marks(t))));
      return t.split(/([.;\n]+(?=\s|$)|\n+)/).map(function (s, i) { return i % 2 ? s : eyes(s); }).join('').split(/([.;\n]+(?=\s|$)|\n+)/).map(function (s, i) { return i % 2 ? s : led(s, apart(s)); }).join('');
    } catch (e) { return String(text); }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = CH;
})(typeof window !== 'undefined' ? window : globalThis);
