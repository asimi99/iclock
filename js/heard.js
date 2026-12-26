/* Tidies dictated or typed text before it reaches the grammar. It fixes what speech recognition and chart
   shorthand commonly do to eye findings ("right I", "6:00", "HST 11", "lettuce"), works out which eye each
   part belongs to ("lattice at 6 in the right eye"), and drops things that are not findings (denied,
   suspected, resolved). It does not change the grammar: everything it produces is plain text the grammar reads. */
(function (root) {
  'use strict';
  var NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
  var NW = Object.keys(NUM).join('|');
  var ABBR = ['hst', 'pvd', 'erm', 'grt', 'wwop', 'srf', 'dbh', 'cws', 'nvd', 'nve', 'prp', 'chrpe', 'ftmh', 'cme', 'dme', 'csme', 'cnv', 'trd', 'rrd', 'npdr', 'pdr'];
  var LES = null, LESRE = null;
  function esc(w) { return w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  // every name a fundus lesion goes by, longest first, as one alternation
  function lesionRe() {
    if (LES) return LES;
    var CH = root.CH || {}, words = [];
    Object.keys(CH.lesions || {}).forEach(function (k) {
      var L = CH.lesions[k]; if (L.chart !== 'fundus') return;
      (L.say || []).concat(L.sayCtx || [], L.abbr ? [L.abbr.toLowerCase()] : []).forEach(function (w) { words.push(esc(w).replace(/\s+/g, '\\s+')); });
    });
    words.sort(function (a, b) { return b.length - a.length; });
    LES = words.length ? '(?:' + words.join('|') + ')s?' : '(?!)';
    return LES;
  }
  function hasLesion(x) { LESRE = LESRE || new RegExp('\\b' + lesionRe() + '\\b', 'i'); return LESRE.test(x); }
  function firstLesion(x) { var m = new RegExp('\\b' + lesionRe() + '\\b', 'i').exec(x); return m ? m.index : -1; }
  function lastLesion(x) { var re = new RegExp('\\b' + lesionRe() + '\\b', 'gi'), m, at = null; while ((m = re.exec(x))) { at = { index: m.index, text: m[0] }; if (m.index === re.lastIndex) re.lastIndex++; } return at; }
  function num(w) { return NUM[String(w).toLowerCase()] || w; }

  // "possible tear at 2, scratch that" takes back the suspicion, not the finding before it
  function takeBack(t) { return String(t || '').replace(/\b(?:possible|probable|questionable|suspected|query|might be|may be|could be)\b[^.,;\n]*[.,;\s]+(?:scratch|undo|strike|delete|cancel|remove) (?:that|it)\b/gi, ' '); }

  // small words the recognizer swaps that would turn a finding round: "know fluid", "not lasers", "from one two three o'clock"
  var HOUR = "(?:1[0-2]|[1-9]|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?:[: ](?:30|thirty))?";
  var ONE_AT = new RegExp("(^|[,;]\\s*|\\b(?:and|with|tears?|holes?|breaks?|patches|scars)\\s+)one\\s+(?:is\\s+)?(?=at\\s+" + HOUR + "\\b)", 'gi');
  var NOT_THAT = new RegExp("(\\bat\\s+" + HOUR + "(?:\\s*o'?\\s?clock)?)[\\s,]+(?:(?:oh\\s+)?(?:no|wait|sorry|actually|i mean|i meant|make (?:that|it)|move (?:it|that|this) to|change (?:it|that|this) to|rather)[\\s,]+)+(?:at\\s+)?(" + HOUR + ")(?:\\s*o'?\\s?clock)?(?=\\s*(?:$|[,.;]|and\\b|with\\b))", 'gi');
  function slips(t) {
    return String(t || '')
         .replace(/\b(cup[\s-]to[\s-]disc(?: ratio)?|c\/?d(?: ratio)?)\s+(?:of\s+|is\s+)?(0?\.\d+)[\s,]+(?:and\s+)?((?:right|left) eye|od|os)\s+(0?\.\d+)/gi, '$1 $2. $3 $1 $4')
         // "one at 10 and one at 2": "one" is a tear, not one o'clock
         .replace(ONE_AT, '$1')
         // "at 2, no wait, 3 o'clock": the second hour replaces the first
         .replace(NOT_THAT, function (m, was, now) { return "at " + now + " o'clock"; })
         .replace(/\bknow\s+(?=(?:orange pigment|(?:subretinal |sub retinal )?fluid|srf|traction|drusen|pigment|edema|bleeding|hemorrhage)\b)/gi, 'no ')
         .replace(/\bnot\s+(?:laser|lasers|laserd|laser'd|lazered)\b(?!\s+(?:scars?|marks?|spots?))/gi, 'not lasered')
         .replace(/\bfrom\s+(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(?:two|too|2)\s+(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?=\s*o'?\s?clock)/gi, 'from $1 to $2')
         // "inferior retinue attached": whatever the middle word was heard as, the attached part is not where the detachment is
         .replace(/\b(sup|inf)[\s.\/-]*(temp|nas(?:al)?)\b\.?/gi, function (m, a, b) { return (/^s/i.test(a) ? 'supero' : 'infero') + (/^t/i.test(b) ? 'temporal' : 'nasal'); })   // 'sup temp'
         .replace(/\b(superior|inferior|nasal|temporal|superotemporal|superonasal|inferotemporal|inferonasal)\s+(?!retina\b)(?:(?!(?:and|with|but|at|from|to|is|macula|fovea|vitreous|hyaloid|flap|operculum|membrane|traction|detachment|tear|hole|lattice|band|half|quadrant|periphery|retina)\b)[a-z]+\s+){1,3}attached\b/gi, '$1 retina attached');
  }

  function tidy(text, notes) {
    var t = ' ' + String(text || '').replace(/[\u2018\u2019`\u00b4]/g, "'").replace(/[\u201c\u201d]/g, '"') + ' ';

    /* 1. punctuation that was spoken */
    t = t.replace(/\s+(?:period|full stop)\b(?!\s+of)/gi, '. ').replace(/\s+comma\b/gi, ', ')
         .replace(/\b(?:new line|next line|new paragraph|semicolon)\b/gi, '. ')
         .replace(/\s+next\b(?!\s+(?:to|visit|appointment|week|month|year|time|step|review|follow))/gi, '. ');

    // typed in a hurry with no spaces: "6oclockOS", "tear11", "OD:PVD"
    t = t.replace(/(\d)\s*(o'?\s?clock)(O[DSU])\b/g, '$1 $2 $3').replace(/(o'?clock)(O[DSU])\b/g, '$1 $2').replace(/\b(O[DSU])([:,;])(?=\S)/g, '$1$2 ');
    // "macular hold", "full macular hole tear": a macular hole. "not a horseshoe tear though": said to rule it out
    t = t.replace(/\b(macular?)\s+(?:hold|whole|hol|hoel)\b/gi, 'macular hole').replace(/\bfull(?:[\s-]thickness)?\s+macular\s+hole(?:\s+tear)?\b/gi, 'full thickness macular hole').replace(/\bmacular\s+hole\s+tear\b/gi, 'macular hole')
         .replace(/\b(?:but\s+|and\s+)?(?:it'?s\s+|it is\s+|this is\s+|that'?s\s+)?not\s+(?:an?\s+|the\s+)?(?:hor(?:se)?\s?shoe\s+tear|flap\s+tear|tear|hole|break|detachment|lattice)\b(?:\s+(?:tho|though|however))?/gi, ' ');
    // typing slips: a word that is one or two letters off a retina word, and is not a word in its own right, is that word
    t = t.replace(/\b(horse\s?shoe|horshoe|flap|retinal|giant)\s+tea\b/gi, '$1 tear').replace(/[a-z][a-z']{3,}/gi, function (w) { return spell(w); });
    /* 2. the eye, however it was said or spelled */
    // "drusen OD > OS", "worse in the right eye than the left": a comparison of the two eyes means it is in both
    var EY = "(?:OD|OS|OU|RE|LE|R|L|[Rr]ight(?:\\s+eye)?|[Ll]eft(?:\\s+eye)?)";
    t = t.replace(new RegExp('\\b' + EY + '\\s*(?:>{1,3}|<{1,3}|more than|greater than|worse than|less than|more so than|less so than)\\s*(?:the\\s+)?' + EY + '\\b', 'g'), ' both eyes ')
         .replace(/\b(?:worse|more|greater|denser|heavier|less|fewer|milder)\s+(?:in|on)\s+(?:the\s+)?(?:right|left|OD|OS)(?:\s+eye)?\s+than\s+(?:in\s+|on\s+)?(?:the\s+)?(?:right|left|OD|OS)(?:\s+eye)?(?=[\s,.;]|$)/gi, ' both eyes ');
    t = t.replace(/\b(?:all\s+)?(?:right|write|rite|wright)\s+(?:i|eye|eyes|aye|ai)\b(?:'s)?/gi, 'right eye')
         .replace(/\bleft\s+(?:i|eye|eyes|aye|ai)\b(?:'s)?/gi, 'left eye')
         .replace(/\bboth\s+(?:eyes|eye|i's|ayes)\b/gi, 'both eyes')
         .replace(/\b(?:o\.?\s?d\.?|odie|oh\s?dee)(?=[\s,:.)-])/gi, 'right eye')
         .replace(/\b(?:o\.?\s?s\.?|oh\s?ess)(?=[\s,:.)-])/gi, 'left eye')
         .replace(/\b(?:o\.?\s?u\.?|oh\s?you)(?=[\s,:.)-])/gi, 'both eyes')
         .replace(/\boculus dexter\b/gi, 'right eye').replace(/\boculus sinister\b/gi, 'left eye').replace(/\boculus uterque\b/gi, 'both eyes')
         .replace(/\bRE(?=[\s,:.)-])/g, 'right eye').replace(/\bLE(?=[\s,:.)-])/g, 'left eye')
         .replace(/\b(?:R|Rt|RT|rt)\.?\s+eye\b/g, 'right eye').replace(/\b(?:L|Lt|LT|lt)\.?\s+eye\b/g, 'left eye')
         .replace(/(^|[.;\n]\s*|^\s*)(?:RT|Rt)\.?\s*[:\-\u2013]\s/g, '$1right eye ').replace(/(^|[.;\n]\s*|^\s*)(?:LT|Lt)\.?\s*[:\-\u2013]\s/g, '$1left eye ')
         .replace(/(^|[\s.;(])R\)/g, '$1right eye ').replace(/(^|[\s.;(])L\)/g, '$1left eye ')
         .replace(/\(R\)/g, ' right eye ').replace(/\(L\)/g, ' left eye ')
         .replace(/(^|[.;\n]\s*|^\s*)R:\s/g, '$1right eye ').replace(/(^|[.;\n]\s*|^\s*)L:\s/g, '$1left eye ')
         .replace(/(^|[.;,\n]\s*|\band\s+|\bwhile\s+|\bbut\s+|^\s*)(?:(?:on|in)\s+)?(?:the\s+)?(right|left)\s+(?:side|fundus|retina)\b(?!\s+of)/gi, '$1$2 eye')
         .replace(/\b(?:now|then|next|and)\s+(?:(?:for|on|in|to)\s+)?the\s+(right|left)\b(?!\s+(?:eye|side|half|quadrant|hand|upper|lower|superior|inferior|of|as well|too\b|also\b|likewise|does too|is too))/gi, '. $1 eye')
         .replace(/\bthe\s+(right|left)\s+(?=(?:has|have|had|shows?|is|was|there|with|also|reveals?|demonstrates?)\b)/gi, '$1 eye ')
         .replace(/\b(in|on|for)\s+the\s+(right|left)\s+(?=(?:there|has|is|we|i|a|an|it)\b)/gi, '$1 the $2 eye ')
         .replace(/\b(?:right eye and left eye|left eye and right eye|right and left eyes?|left and right eyes?)\b(?:\s+both)?/gi, 'both eyes')
         .replace(/\b(bilateral(?:ly)?|each eye|in both)\b/gi, 'both eyes')
         .replace(/\b(?:the\s+)?(?:other|fellow|contralateral|opposite|second)\s+eye\b/gi, 'other eye');

    // "right at 6 o'clock", "right next to the disc": here "right" means exactly, not the right eye
    t = t.replace(/([a-z0-9,'])\s+(?<!\bthe\s)right\s+(?=(?:at|next to|beside|near|under|above|below|along|over|behind|against|adjacent|through|where|around|up to|up against|by the|on the (?:edge|ora|equator|arcade|disc|fovea|macula|margin)|in the (?:middle|centre|center|fovea|macula))\b)/gi, '$1 ')
         // a vessel beside the lesion is a remark about it, not the place it is at
         .replace(/\s+(?:next to|near|beside|adjacent to|close to|alongside|along)\s+(?:a|an|the|some)\s+((?:(?:blood|retinal|bridging|large|small|major)\s+)*vessels?)\b/gi, ' ');

    /* 3. words the recognizer swaps for the real ones, and spellings */
    t = t.replace(/(\d(?:\.\d+)?)\s*(mm|dd|millimet(?:er|re)s?|disc diameters?)\s+(?:by|x)\s+(?=\d+(?:\.\d+)?\s*(?:mm|dd|millimet|disc diam))/gi, '$1 by ');
    // a plural the recognizer wrote as a possessive ("microaneurysm's", "tear's"), and "with out"
    t = t.replace(/\b(microaneurysm|micro aneurysm|aneurysm|exudate|hemorrhage|haemorrhage|tear|hole|break|scar|spot|tuft|drusen|vessel|floater)'s\b(?!\s+(?:edge|margin|flap|size|base|apex|operculum|border))/gi, function (m, w) { return /drusen/i.test(w) ? w : w + 's'; })
         .replace(/\bwith\s+out\b/gi, 'without');
    t = slips(t);
    // "tear at 7, new tear at 9": the word belongs to the finding after it, not the one before
    t = t.replace(new RegExp('(\\d(?:\\s*o\'clock)?|lasered|sealed|treated|scars)\\s*,?\\s+(?:and\\s+)?(?:an?\\s+)?(?=(?:new|old|fresh)\\s+(?:' + lesionRe() + ')\\s+(?:at|from)\\b)', 'gi'), '$1. ');
    t = t.replace(/\b(horse\s?shoe|flap|retinal|u[\s-]?shaped)[\s-]+(?:tare|tier|tair|terror|tears)\b/gi, '$1 tear')
         .replace(/\b(?:tare|tier|tair)\s+(?=at\b|from\b)/gi, 'tear ')
         .replace(/\bhorse[\s-]?shoe[\s-]+tear/gi, 'horseshoe tear')
         .replace(/\b(?:lettuce|latice|lattis|lattes|lad is|let us)\b/gi, 'lattice')
         .replace(/\blattice\s+(?:the|de)\s+generation\b/gi, 'lattice degeneration')
         .replace(/\b(?:our d|are d|ar dee)(?=\s)/gi, 'retinal detachment')
         .replace(/\bdetach\s?(?:meant|mint|ment)\b/gi, 'detachment').replace(/\bretinal[\s-]+detachment/gi, 'retinal detachment')
         .replace(/\bretinal? attachment(?=\s+(?:from|at|extending|involving|\d))/gi, 'retinal detachment')
         .replace(/\b(macular|atrophic|operculated|round|retinal|lamellar)\s+wholes?\b/gi, '$1 hole').replace(/\ba\s+trophic\b/gi, 'atrophic')
         .replace(/\b(?:cobble|paving)\s+stones?\b/gi, function (m) { return /cobble/i.test(m) ? 'cobblestone' : 'pavingstone'; })
         .replace(/\b(?:drew sin|drusin|druzen|drewsen|droosen|drew son|true zen)\b/gi, 'drusen')
         .replace(/\bcotton\s+(?:will|wall|wolf|well)\s+spot/gi, 'cotton wool spot')
         .replace(/\bmicro\s?aneur[iy]sms?\b/gi, 'microaneurysms')
         .replace(/\bneo[\s-]vasculari([sz])ation\b/gi, 'neovasculari$1ation')
         .replace(/\bvitr(?:ious|ous|eus|ius|ios)\b/gi, 'vitreous').replace(/\bha?em+or+h?a+ge?(s?)\b/gi, 'hemorrhage$1')
         .replace(/\bsub[\s-]retinal\b/gi, 'subretinal').replace(/\bpre[\s-]retinal\b/gi, 'preretinal').replace(/\bepi[\s-]retinal\b/gi, 'epiretinal')
         .replace(/\bretino[\s-]schisis\b/gi, 'retinoschisis').replace(/\bchorio[\s-]retinal\b/gi, 'chorioretinal').replace(/\bsub[\s-]hyaloid\b/gi, 'subhyaloid')
         .replace(/\bintra[\s-]retinal\b/gi, 'intraretinal').replace(/\bpan[\s-]retinal\b/gi, 'panretinal')
         .replace(/\bscarring\b/gi, 'scar').replace(/\b(?:nevis|nevous|nevi|naevi)\b/gi, 'nevus')
         .replace(/\bsilicon oil\b/gi, 'silicone oil').replace(/\bsclera buckle\b/gi, 'scleral buckle')
         .replace(/\b(?:silicone\s+)?oil emulsification\b|\bemulsified (?:silicone\s+)?oil\b/gi, 'silicone oil')
         .replace(/\bcryo(?:therapy|pexy)?\b(?!\s*(?:scars?|pexy|therapy))/gi, 'cryo scar')
         .replace(/\b(shaf+er|schaffer)(?:'s|s)\b/gi, '$1').replace(/\bhemes\b/gi, 'hemorrhages').replace(/\b(?<!vit )heme\b/gi, 'hemorrhage')
         .replace(/\b(?:pigment(?:ary)?|rpe)\s+(?:mottling|changes|disturbance|alterations?|irregularit(?:y|ies)|stippling)\b/gi, 'pigmentary changes')
         .replace(/\b(?<!posterior )vitreous detachment\b/gi, 'posterior vitreous detachment')
         .replace(/\bchoroidal neovasculari[sz]ation\b/gi, 'CNV').replace(/\bCNVM\b/g, 'CNV')
         .replace(/\s@\s?/g, ' at ').replace(/\bw\/\s?/gi, 'with ').replace(/\bs\/p\b/gi, 'status post');
    // letters said or typed one at a time: "h s t", "P.V.D."
    ABBR.forEach(function (a) { t = t.replace(new RegExp('\\b' + a.split('').join('[\\s.]') + '\\b\\.?', 'gi'), a.toUpperCase()); });
    t = t.replace(/\b[rR]\.[dD]\.?(?=\s)/g, 'retinal detachment');
    // chart shorthand the grammar does not carry
    t = t.replace(/\b((?:small|shallow|thin|localized|localised|limited)\s+)?cuff\s+of\s+(?:SRF|(?:subretinal\s+|sub retinal\s+)?fluid)\b/gi, 'cuff of subretinal fluid');
    // abbreviations written in the plural: "2 HSTs", "RDs", "CWSs"
    t = t.replace(/\bHSTs\b/gi, 'horseshoe tears').replace(/\bGRTs\b/gi, 'giant retinal tears').replace(/\bR?RDs\b/g, 'retinal detachments')
         .replace(/\bERMs\b/g, 'epiretinal membranes').replace(/\bCWSs?\b/g, 'cotton wool spots').replace(/\bPVDs\b/g, 'PVD').replace(/\bDBHs?\b/g, 'dot blot hemorrhages')
         .replace(/\bIRHs?\b/g, 'intraretinal hemorrhages').replace(/\bPRHs?\b/g, 'preretinal hemorrhage').replace(/\bCRSs?\b/g, 'chorioretinal scar');
    t = t.replace(/\bSB\b/g, 'scleral buckle').replace(/\bMAs?\b/g, 'microaneurysms').replace(/\bHE\b/g, 'hard exudates')
         .replace(/\bSRH\b/g, 'subretinal hemorrhage').replace(/\bflame\s+hemorrhages?\b/gi, 'flame hemorrhages').replace(/\bRRD\b/g, 'retinal detachment');

    // pure filler, and hedges in front of a number
    t = t.replace(/\b(?:i'd say|i would say|let's say|let us say|i think|i guess|i believe|i reckon|kind of|sort of|basically|essentially|more or less|pretty much|unfortunately|fortunately|you know|i mean to say|let me see|oh)\b/gi, ' ')
         .replace(/\b(?:the\s+)?vitreous\s+(?:has|with|shows|contains|had)\s+(?:some\s+|a little\s+|a bit of\s+|a few\s+)?pigment(?:ed cells)?(?:\s+in it)?\b/gi, 'pigment in the vitreous')
         .replace(/\b(neovasculari[sz]ation|new vessels)\b([^.;\n]*?)\band\s+(?:also\s+)?elsewhere\b/gi, '$1$2and neovascularization elsewhere');
    /* 4. clock hours, however they were said */
    t = t.replace(new RegExp('\\b(' + NW + ')(?=\\s*(?:o\'?\\s?clock|oclock|a clock|thirty)\\b)', 'gi'), function (m, w) { return num(w); })
         .replace(new RegExp('\\b(at|from|to|through|until|between|around|about|approximately|near|past)\\s+(' + NW + ')\\b(?=\\s*(?:$|[.,;]|and\\b|to\\b|through\\b|until\\b|or\\b|\\d|(?:' + NW + ')\\b))', 'gi'), function (m, a, w) { return a + ' ' + num(w); })
         .replace(new RegExp('\\band\\s+(' + NW + ')\\b(?=\\s*(?:$|[.,;]|o\'?\\s?clock))', 'gi'), function (m, w) { return 'and ' + num(w); });
    for (var pass = 0; pass < 3; pass++) t = t.replace(new RegExp('(\\d)(\\s*,?\\s+(?:and\\s+)?)(' + NW + ')\\b(?=\\s*(?:$|[.,;]|and\\b|o\'?\\s?clock|\\d|(?:' + NW + ')\\b))', 'gi'), function (m, d, gap, w) { return d + gap + num(w); });
    t = t.replace(/\bhalf past (\d{1,2})\b/gi, '$1:30').replace(/\b(\d{1,2})\s+thirty\b/gi, '$1:30').replace(/\bnoon\b/gi, "12 o'clock")
         .replace(/\b0(\d):/g, '$1:')
         .replace(/\b(at|from|to|through|until|and)\s+(1[0-2]|[1-9])\.30\b/gi, '$1 $2:30')
         .replace(/\b(at|from|to|through|until)\s+(1[0-2]|[1-9])(00|30)\b/gi, function (m, w, hr, mn) { return w + ' ' + hr + (mn === '30' ? ':30' : " o'clock"); })
         .replace(/\b(\d{1,2})\s+30\b(?!\s*(?:mm|percent|%|degrees|microns))/g, '$1:30')
         .replace(/\b(\d{1,2})\s?(?:a\.?m\.?|p\.?m\.?)(?=\s|[.,;]|$)/gi, "$1 o'clock").replace(/\b(\d{1,2})\s?-?ish\b/gi, "$1 o'clock")
         .replace(/\b(\d{1,2}):00\b/g, "$1 o'clock")
         .replace(/\b(\d{1,2}(?::30)?)\s*(?:o'?\s?clock|oclock|a clock|oh clock|clock)\b(?!\s+hours?)/gi, "$1 o'clock")
         .replace(/(o'clock)(?:\s+o'clock)+/gi, '$1').replace(/(o'clock)\s+(?:hour|position|meridian)\b/gi, '$1')
         .replace(/\b(\d{1,2}(?::30)?)(?:\s*o'clock)?\s*[-\u2013\u2014]\s*(\d{1,2}(?::30)?)\b(?!\s*(?:mm|dd|percent|%|microns|x|by|disc|clock hours|rows|weeks|days|months|years))/gi, 'from $1 to $2')
         .replace(/\b(?:at|from)\s+from\b/gi, 'from')
         .replace(/\b(\d{1,2}(?::30)?)\s*o'clock\s+(?:clockwise\s+)?(to|through|until|and)\s+(\d{1,2}(?::30)?)\s*o'clock/gi, "$1 $2 $3 o'clock")
         .replace(/\bfrom\s+(\d{1,2}(?::30)?)(\s*o'clock)?\s+(?:counter[\s-]?clockwise|anti[\s-]?clockwise)\s+(?:to|through|until)\s+(\d{1,2}(?::30)?)/gi, 'from $3 to $1')
         .replace(/\b(?:going\s+)?clockwise\b/gi, ' ')
         .replace(/\b(at|from|to|through|until|and)\s+(?:(?:about|around|approximately|roughly|maybe|say|probably|nearly|almost|just (?:before|past|after))\s+)+(?=\d)/gi, '$1 ')
         .replace(/\bfrom\s+(\d{1,2}(?::30)?)(?:\s*o'clock)?(?:\s+(?:all the way|right|around|round|over|up|down|across|extending|going|sweeping|continuing|on|that goes|goes)){1,4}\s+to\s+(\d{1,2}(?::30)?)/gi, 'from $1 to $2');
    // "tear 5 o'clock": the same with the "at" left out
    t = t.replace(/\b(HST|tears?|holes?|breaks?|lattice|tufts?|scars?|nevus|CHRPE)\s+(?=(?:1[0-2]|[1-9])(?::30)?\s*o'clock\b)/gi, '$1 at ');
    // "HST 11", "lattice 5": a bare number after a lesion is its clock hour
    t = t.replace(/\b(HST|horseshoe tears?|flap tears?|tears?|holes?|breaks?|lattice|tufts?|scars?|nevus|CHRPE)\s+(1[0-2]|[1-9])(:30)?(?=\s*(?:[,;)]|\.(?!\d)|$|and\b|with\b|right eye|left eye|both eyes))/gi, "$1 at $2$3 o'clock");
    // "another one at 7": in the same breath it is one more place, at the start of a sentence it waits for the last finding
    t = t.replace(/(^|[.;\n]\s*)(?:and\s+|then\s+|also\s+|plus\s+)*(?:there(?:'s| is)\s+)?(?:another|a second|a third|a fourth|one more|a further)(?:\s+(one|tear|hole|break|patch))?\s+(?=at\b|from\b|\d)/gi, function (m0, pre, noun) { return pre + 'anotherone' + (noun && noun !== 'one' ? '_' + noun.toLowerCase() : '') + ' '; });
    t = t.replace(/[\s,]+(?:and\s+)?(?:another|a second|a third|a fourth|one more|a further)(?:\s+(?:one|tear|hole|break|patch))?\s+(?=at\b|from\b|\d)/gi, ' and ');
    // "HST 12, 1, 2": more bare numbers after that clock hour are the same lesion again at each of them
    t = t.replace(/\b(HST|horseshoe tear|flap tear|retinal tear|tear|atrophic hole|operculated hole|round hole|retinal hole|hole|break|tuft|cryo scar|scar)s?\s+at\s+(1[0-2]|[1-9])(:30)?\s*o'clock((?:\s*(?:,\s*and|,|and|&)\s*(?:at\s+)?(?:1[0-2]|[1-9])(?::30)?(?:\s*o'clock)?)+)(?=\s*(?:[.;)]|$|,\s*(?![\d\s])|with\b|right eye|left eye|both eyes))/gi, function (m, les, h, half, rest) {
      var out = les + ' at ' + h + (half || '') + " o'clock";
      // each as a sentence of its own: the grammar reads a repeated lesion name in one sentence as a single lesion
      rest.replace(/(1[0-2]|[1-9])(:30)?/g, function (n) { out += '. ' + les + ' at ' + n + " o'clock"; return n; });
      return out;
    });
    // "at 12, at 3 and at 6" is one list of places
    t = t.replace(/(\d(?:\s*o'clock)?)\s*,?\s*(?:and\s+)?at\s+(?=\d)/gi, '$1 and ');

    /* 5. things that are not findings */
    var L = lesionRe();
    // choroidal and pigment epithelial detachments and pseudoholes are left for the grammar, which names them as not drawn
    // gone, closed, peeled, removed: no longer there
    t = t.replace(/[^.,;\n]*\b(?:has|have|is|are|was|were|now|since|been|completely|fully|\s)*\b(?:closed(?!\s+(?:funnel|angle|loop))|resolved|peeled|removed|absorbed|resorbed|reabsorbed|gone|cleared|no longer (?:present|seen|there))\b[^.,;\n]*/gi, ' ')
         .replace(/\b(?:status post|post|after|following|previous|prior|history of)\s+[^.,;\n]*?\b(?:peel|peeling|repair|removal|closure|drainage)\b[^.,;\n]*/gi, ' ')
         .replace(/\b(?:family history of|past history of|history of|hx of|h\/o)\s+[^.;\n]*/gi, ' ');
    // "no tears or breaks 360", "no holes in any quadrant": the extent belongs to the negative, not to the finding before it
    t = t.replace(/\b(no|without|nil|negative for|free of)\b([^.,;\n]*?)[\s]+(?:(?:for|over|through)\s+)?(?:360|three\s+sixty)(?:\s*(?:degrees|°))?(?=\s*(?:[.,;\n]|$))/gi, '$1$2')
         .replace(/\b(no|without|nil|negative for|free of)\b([^.,;\n]*?)[\s]+(?:in\s+|on\s+)?(?:all|any|either|all four|all 4)\s+(?:quadrants?|sectors?)(?=\s*(?:[.,;\n]|$))/gi, '$1$2')
         .replace(/\b(no|without|nil|negative for|free of)\b([^.,;\n]*?)[\s]+(?:on|with|to)\s+(?:scleral\s+)?(?:depression|indentation)(?=\s*(?:[.,;\n]|$))/gi, '$1$2');
    // "Shafer sign negative", "negative for tears", "no outer wall breaks"
    t = t.replace(new RegExp('\\b' + L + '\\s+(?:sign\\s+)?(?:is\\s+|are\\s+|was\\s+|were\\s+)?(?:negative|absent|not\\s+(?:seen|present|visible|identified|appreciated|found))\\b', 'gi'), ' ')
         .replace(new RegExp('\\b(?:negative for|absence of|free of|free from|nil|neg)\\s+(?:any\\s+)?' + L + '\\b(?:\\s*(?:,|or|and|nor)\\s*' + L + '\\b)*', 'gi'), ' ')
         .replace(new RegExp('\\b(?:no|without|nil)\\s+(?:(?!' + L + '\\b|(?:fluid|srf|pigment|traction|edema|blood|exudation|leak|leakage|involvement)\\b)[a-z-]+\\s+){1,3}' + L + '\\b(?:\\s*(?:,|or|and|nor|\\/)\\s*(?:(?!' + L + '\\b)[a-z-]+\\s+){0,2}' + L + '\\b)*', 'gi'), function (m) {
           // "no new tears" is not a finding, and is kept for the note
           if (notes && /^(?:no|without)\s+(?:any\s+)?(?:new|other|additional|further|obvious|definite|visible|apparent|significant)\s/i.test(m)) notes.push(m.replace(/\s+/g, ' ').trim());
           return ' ';
         });
    // "some fluid around it" belongs to the tear just named
    t = t.replace(/[\s,.;]+(?:and\s+)?(?:then\s+)?(?:there(?:'s| is)\s+)?(?:some\s+|a (?:little|small|shallow)\s+|a cuff of\s+|shallow\s+|surrounding\s+)*(?:subretinal\s+)?(?:fluid|srf)\s+(?:around|surrounding|about)\s+(?:it|this|that)\b/gi, ' with subretinal fluid');
    // the tear film, and the front of the eye
    t = t.replace(/\btears?\s+(?:are|is|were|look|looks|appear|appears)\b(?!\s+(?:(?:now|well|already|still|not|also|fully|both|all)\s+)*(?:lasered|treated|sealed|surrounded|at\b|located|open|untreated|unsealed))[^.,;\n]*/gi, ' ').replace(/\b(?:tearing|teary)\b[^.,;\n]*/gi, ' ')
         .replace(/\b(?:sub)?conjunctival\s+\w+[^.,;\n]*/gi, ' ').replace(/\bhyphema\b(?:[^.,;\n]|\.(?=\d))*/gi, ' ');
    // "worse on the left" after both eyes compares them, and "inferior retina is attached" is not where the detachment is
    if (/\bboth eyes\b/i.test(t)) t = t.replace(/\bworse\s+(?:in|on)\s+(?:the\s+)?(right|left)(?:\s+eye)?\b(?!\s+than)/gi, function (m, e) { return 'worse' + e.toLowerCase(); });
    t = t.replace(/[\s,]*\b(?:and\s+|but\s+)?(?:the\s+)?(?:superior|inferior|nasal|temporal|superotemporal|superonasal|inferotemporal|inferonasal|upper|lower)\s+(?:retina|periphery|half|quadrant)\s+(?:is|was|looks|appears|remains?|stays?)\s+(?:still\s+)?(?:attached|flat|spared|uninvolved)\b/gi, ' ');
    // "otherwise flat", "left eye is fine", "retina looks attached under it": a normal remark, cut without taking the rest of the sentence
    var OKW = '(?:fine|normal|unremarkable|healthy|clear|ok|okay|good|flat|attached|quiet|intact|wnl|within normal limits|negative)';
    t = t.replace(new RegExp('[\\s,]*(?:and\\s+)?\\b(?:otherwise|the rest(?: of (?:the )?(?:retina|fundus|periphery|exam))?|everything else|elsewhere)\\b(?:\\s+(?:it\'?s|it is|the retina is|the periphery is|is|looks|appears))?\\s+(?:still\\s+)?' + OKW + '\\b(?:\\s+(?:and\\s+)?(?:' + OKW + '|360|throughout|everywhere))*', 'gi'), ' ')
         .replace(/\botherwise\b/gi, ' ')
         .replace(new RegExp('\\b(?:is|was|looks|appears|are|were|look|appear|remains?|stays?)\\s+(?:still\\s+|basically\\s+|completely\\s+|entirely\\s+)*' + OKW + '\\b(?:\\s+(?:and\\s+)?(?:' + OKW + '|360|throughout|everywhere|under (?:it|gas|oil|the (?:gas|oil|bubble))))*', 'gi'), ' ');
    // not seen, ruled out
    t = t.replace(/\b(?:i\s+)?(?:do not|don't|did not|didn't|cannot|can't|can not|could not|couldn't|unable to|not able to|failed to|never)\s+(?:see|find|found|identify|appreciate|detect|visuali[sz]e|make out|locate|view)\b[^.;\n]*/gi, ' ')
         .replace(/[^.,;\n]*\b(?:ruled out|excluded)\b[^.,;\n]*/gi, ' ');
    // only suspected: kept as text, never drawn
    t = t.replace(new RegExp('\\b(?:possible|possibly a|probable|questionable|equivocal|doubtful|suspicious|may have|might have|might be|may be|could be|could have|query)\\s*(?:(?:an?|some|small|tiny|early|subtle|new|shallow|flat|localized|focal|mild|trace|faint|peripheral|superior|inferior|nasal|temporal|superotemporal|inferotemporal|superonasal|inferonasal|chronic)\\s+){0,3}' + L + '[^.,;\\n]*', 'gi'), function (m) { if (notes) notes.push(m.replace(/\s+/g, ' ').trim()); return ' '; })
         .replace(new RegExp('(^|\\s)\\?\\s*(?:(?:an?|some|small|tiny|early|subtle|new)\\s+){0,3}' + L + '[^.,;\\n]*', 'gi'), function (m) { if (notes) notes.push(m.replace(/\s+/g, ' ').trim()); return ' '; });
    // symptoms, history, other people, advice and plans
    t = t.replace(/\b(?:reports?|reported|complains? of|complaining of|c\/o|describes?|noticed?|noticing|experiencing|presents? with|presented with|symptoms? of|signs and symptoms|warning signs|precautions)\b[^.;\n]*/gi, ' ')
         .replace(/\b(?:(?:has|have)\s+)?(?:previously\s+|already\s+)?had\s+(?:an?\s+|some\s+|previous\s+|prior\s+|the\s+)*(?=(?:[a-z0-9-]+\s+){0,3}?(?:buckle|band|laser|retinopexy|cryo[a-z]*|prp|panretinal|photocoagulation)\b)/gi, ' ')
         .replace(/\b(?:previously had|had)\s+[^.;\n]*/gi, ' ')
         .replace(new RegExp('\\b(?:previous|prior|old|past)\\s+' + L + '[^.;\\n]*\\b(?:other eye|years? ago|last year)\\b[^.;\\n]*', 'gi'), ' ')
         .replace(/\b(?:mother|father|brother|sister|son|daughter|parents?|siblings?|family|relatives?|grandmother|grandfather|aunt|uncle|wife|husband)\b[^.;\n]*/gi, ' ')
         .replace(/\b(?:if|should (?:she|he|they|the patient|you)|in case of|when(?:ever)? (?:she|he|they|you))\s+[^.;\n]*/gi, ' ')
         .replace(/\b(?:denies|denied|rule out|r\/o|concern(?:ed)? (?:for|about)|worried about|suspicious for|suspect(?:ed)?|risk of|warned about|counsel+ed (?:on|about)|discussed|reviewed|return if|plan(?:ned|s)?(?: for| to)?|consider(?:ing)?|for consideration of|will|going to|schedule[ds]?|book(?:ed|ing)?(?: for)?|arrange[ds]?|recommend(?:ed|ing|s)?|advised?|needs?|requires?|refer(?:red)?(?: for)?|to undergo|awaiting|offered)\b[^.;\n]*/gi, ' ');

    /* 6. corrections that move or copy the last finding between eyes */
    t = t.replace(/[\s,;.]+(?:clear|erase|wipe|reset|empty)\s+(?:out\s+)?(?:the\s+)?(right|left) eye\b/gi, '. cleareye_$1. ')
         .replace(/[\s,;.]+(?:that(?:'s| is| was)\s+)?(?:the\s+)?wrong eye\b/gi, '. swapto_other. ')
         .replace(/[\s,;.]+(?:switch|move|change|put|shift)\s+(?:it|that|this)\s+(?:over\s+)?(?:to|into|in|on)\s+(?:the\s+)?(right|left)(?:\s+eye|\s+side)?\b/gi, '. swapto_$1. ')
         .replace(/[\s,;.]+(?:no|nope|sorry|actually|i meant?|i mean)?[\s,]*(?:that(?:'s| is| was)|it(?:'s| is| was))\s+(?:in\s+|on\s+)?the\s+(right|left)(?:\s+(?:one|side))?(?=\s*(?:[.,;]|$))/gi, '. swapto_$1. ');
    t = t.replace(/[\s,;.]+(?:no|nope|sorry|actually|i meant?|i mean|wrong eye|that(?:'s| is| was)|it(?:'s| is| was)|that should be|should be)[\s,]+(?:(?:in|on|for)\s+)?(?:the\s+)?(right|left) eye(?=\s*(?:[.,;]|$))/gi, '. swapto_$1. ')
         .replace(/[\s,;.]+(?:and\s+)?(?:the\s+)?same(?:\s+(?:thing|findings?|picture))?\s+(?:in|on|for|with)\s+(?:the\s+)?(right|left)(?:\s+eye|\s+side)?\b/gi, '. copyto_$1. ')
         .replace(/[\s,;.]+(?:and\s+)?(?:the\s+)?(right|left) eye\s+(?:has|shows|is|with|had)?\s*(?:the\s+|exactly the\s+)?(?:same|similar|identical)\b(?:\s+(?:thing|findings?))?/gi, '. copyall_$1. ')
         .replace(/[\s,;.]+(?:ditto|likewise|similarly)\s+(?:(?:in|on|for)\s+)?(?:the\s+)?(right|left)(?:\s+eye|\s+side)?\b/gi, '. copyto_$1. ')
         // "and so does the left", "as does the right eye", "and the left as well"
         .replace(/[\s,;.]+(?:and\s+)?(?:so|as)\s+(?:does|is|has|do|did)\s+(?:the\s+)?(right|left)(?:\s+eye|\s+side|\s+one)?(?=[\s,.;]|$)/gi, '. copyto_$1. ')
         .replace(/[\s,;.]+(?:and|as well as|along with|plus)\s+(?:in\s+)?(?:the\s+)?(right|left)(?:\s+eye|\s+side|\s+one)?\s+(?:as well|too|also|likewise|does too|is too)(?=[\s,.;]|$)/gi, '. copyto_$1. ');

    /* 7. which eye each part belongs to, then tidy each clause */
    return structure(t).map(clause).filter(Boolean).join('. ').trim();
  }

  // Splits text into clauses that each start with their eye. Handles the eye said first ("right eye, lattice at 6"),
  // said last ("lattice at 6 in the right eye") and mixed in one sentence.
  var EYEG = "(?:\\b(?:and|then|but|while|whereas|now)\\s+)*(?:\\b(in|on|of|for|involving|within|to|at)\\s+)?(?:\\b(?:the|his|her|their|my|this|that)\\s+)?(?:patient'?s\\s+)?\\b(right eye|left eye|both eyes|other eye)\\b";
  // Damerau distance, stopping early; and the retina words a slip is corrected to
  function dist(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    var p2 = null, p1 = [], i, j; for (j = 0; j <= b.length; j++) p1[j] = j;
    for (i = 1; i <= a.length; i++) {
      var cur = [i], low = i;
      for (j = 1; j <= b.length; j++) {
        var c = a[i - 1] === b[j - 1] ? 0 : 1, v = Math.min(p1[j] + 1, cur[j - 1] + 1, p1[j - 1] + c);
        if (p2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, p2[j - 2] + 1);
        cur[j] = v; if (v < low) low = v;
      }
      if (low > max) return max + 1;
      p2 = p1; p1 = cur;
    }
    return p1[b.length];
  }
  var KNOWN = null, TARGETS = null, EVERYDAY = {};
  function words() {
    if (KNOWN) return; KNOWN = {}; TARGETS = [];
    function add(t, target) { String(t).toLowerCase().split(/[^a-z']+/).forEach(function (w) { if (!w) return; if (target && w.length >= 5 && !KNOWN[w]) TARGETS.push(w); KNOWN[w] = 1; }); }
    Object.keys(CH.lesions || {}).forEach(function (k) { var L = CH.lesions[k]; (L.say || []).concat(L.sayCtx || [], [L.label || '']).forEach(function (x) { add(x, true); }); });
    add("oclock o'clock superior inferior nasal temporal superotemporal superonasal inferotemporal inferonasal macula periphery equator arcade posterior anterior quadrant subretinal vitreous retinal detachment degeneration horseshoe operculated atrophic lattice hemorrhage", true);
    add('staphyloma staphylomas lacquer crack cracks roth spots cmv viral toxoplasma herpetic retinitis chorioretinitis choroiditis vasculitis vitritis snowball snowballs snowbank snowbanks snowbanking retinoblastoma sclopetaria commotio retinae angioid streak streaks rupture papilledema optic pit myopic');
    add('right left both eyes other fellow there their these those which where with without from through until about around between within inside outside along across actually sorry wait scratch another same also then that this have has had were was been being small large tiny shallow flat fresh chronic single multiple several scattered three four five seven eight nine eleven twelve thirty about approximately roughly just near next beside above below upper lower half full fill percent degrees measuring size sized disc discs diameter diameters millimeter millimeters millimetre millimetres micron microns clock hour hours lasered treated sealed laser normal clear quiet attached detached involving sparing threatening looks seen noted view exam dilated lettuce tare tier whole write side fundus retina nerve optic fovea central centrally peripheral possible probable questionable suspected history previous previously prior status post peel repair closed resolved removed absorbed negative positive sign signs fluid blood heme vessel vessels bridging traction rolled edge edges margin border flap base apex macular pole stop listening insert into note patient undo delete remove make move change extend bigger smaller larger more less than worse better greater macroaneurysm macroaneurysms exudative tractional rhegmatogenous serous hemorrhagic haemorrhagic pigmentary neovascular proliferative diabetic hypertensive vascular occlusion ischemic ischaemic atrophy dystrophy degenerative inflammatory vitritis retinitis choroiditis uveitis papilledema glaucoma cataract pseudophakic phakic aphakic cornea lens iris pupil sclera scleral choroid choroidal hyaloid subhyaloid intraretinal preretinal epiretinal vitrectomy retinopexy cryotherapy photocoagulation panretinal injection membrane membranes');
  }
  // everyday words that sit a letter or two from a retina word
  'sphincter layer layers outer inner leaf proliferation venous beading spicule spicules trace track train trade tract traced threaten threatened threatening threatens hypertropia hypotropia hyperopia patient patent posture place placed plate please print point power present presents pressure previous proper pupil quarter ratio regular round second several severe sheen shape sharp shift shows since slight slightly small smooth space stable stage start state still stretch strong study style surface surgery surrounding table taken temple tender tested thick thickness thinning tissue total touch toxic trauma trial under unable upper usual value vision visit visual watch water weeks white width wound yellow colour color consistent consistently dense diffuse distance early eccentric extent faint field flow focal follow following front grade green group heavy light limited little lower major margin margins mature medium mild minimal minor moderate months nearly newly normal object onset order outer overlying pain partial patch patches pattern paler pinkish pupils raised rapid recent reduced region related remain remains result cells flare intact palsy abduct abduction adduction elevation depression restriction duction ductions versions overaction underaction oblique rectus esotropia exotropia tilted tilt'.split(' ').forEach(function (w) { EVERYDAY[w] = 1; });
  function spell(w) {
    words(); var l = w.toLowerCase(); if (KNOWN[l] || EVERYDAY[l] || KNOWN[l.replace(/'?s$/, '')] || l.length < 4) return w;
    var max = l.length >= 7 ? 2 : 1, best = null, bd = max + 1;
    for (var i = 0; i < TARGETS.length; i++) { var x = TARGETS[i]; if (x[0] !== l[0] && x[1] !== l[1]) continue; var d = dist(l, x, max); if (d < bd) { bd = d; best = x; if (d === 1) break; } }
    if (best && /(?:ive|al|ic|ed|ing|ly|ous|ary|itis|osis|opathy)$/.test(l) && !new RegExp('(?:ive|al|ic|ed|ing|ly|ous|ary|itis|osis|opathy)$').test(best) && l.slice(0, 4) === best.slice(0, 4) && l.length > best.length) return w;   // another form of the word, not a slip
    return best ? best : w;
  }

  function structure(t) {
    var out = [], lastEye = null;
    t.split(/\n+|[.;](?=\s|$)/).forEach(function (s) {
      if (!s.trim()) return;
      var re = new RegExp(EYEG, 'gi'), m, ms = [];
      while ((m = re.exec(s))) {
        var eye = m[2].toLowerCase();
        if (eye === 'other eye') eye = lastEye === 'right eye' ? 'left eye' : lastEye === 'left eye' ? 'right eye' : null;
        if (eye) { ms.push({ start: m.index, end: re.lastIndex, eye: eye, prep: m[1] ? m[1].toLowerCase() : '' }); if (eye !== 'both eyes') lastEye = eye; else lastEye = lastEye; }
      }
      if (!ms.length) { out.push(s); return; }
      var segs = [s.slice(0, ms[0].start)];
      ms.forEach(function (x, i) { segs.push(s.slice(x.end, i + 1 < ms.length ? ms[i + 1].start : s.length)); });
      var clauses = [];
      if (hasLesion(segs[0])) {
        // the eye is said after the finding: each eye claims the text before it
        var owner = null;                                   // a clause still open for trailing words
        ms.forEach(function (x, i) {
          var seg = segs[i], k = i === 0 ? 0 : firstLesion(seg);
          // "tear at 10 in the right eye and at 2 in the left eye": a place with no lesion of its own is the same lesion in this eye
          var again = i > 0 && k < 0 && owner && /\b(?:at|from)\s+\d|\b\d{1,2}(?::30)?\s*o'clock/i.test(seg) ? lastLesion(owner.text) : null;
          // "PVD in the right eye and in the left eye": the last eye, with nothing new said about it, has the same finding
          if (!again && i > 0 && i === ms.length - 1 && k < 0 && owner && x.prep && !seg.replace(/[\s,]|\b(?:and|also|as well as|plus)\b/gi, '') && !hasLesion(segs[ms.length])) again = lastLesion(owner.text);
          if (again) { owner = { eye: x.eye, text: again.text + ' ' + seg.replace(/^[\s,]*(?:(?:and|then|also|plus|but|as well as)\b\s*)*/i, '') }; clauses.push(owner); return; }
          if (i > 0 && owner) { owner.text += ' ' + (k < 0 ? seg : seg.slice(0, k)); }
          if (i === 0 || k >= 0) { owner = { eye: x.eye, text: i === 0 ? seg : seg.slice(k) }; clauses.push(owner); }
          else { owner = { eye: x.eye, text: '' }; clauses.push(owner); }   // nothing before it: this eye leads what follows
        });
        owner.text += ' ' + segs[ms.length];
      } else {
        // the eye is said first: each eye leads the text after it
        if (segs[0].trim()) clauses.push({ eye: null, text: segs[0] });
        var cur = null;
        ms.forEach(function (x, i) {
          var after = segs[i + 1];
          if (cur && /^(?:in|on|of|involving|within)$/.test(x.prep) && !hasLesion(after) && hasLesion(cur.text)) {
            // "PVD with lattice in the right eye at 6": only the nearest lesion goes to that eye
            var ll = lastLesion(cur.text), tail = cur.text.slice(ll.index);
            cur.text = cur.text.slice(0, ll.index);
            cur = { eye: x.eye, text: tail + ' ' + after }; clauses.push(cur);
          } else { cur = { eye: x.eye, text: after }; clauses.push(cur); }
        });
      }
      clauses.forEach(function (c) { out.push((c.eye ? c.eye + ' ' : '') + c.text.replace(/\s+(?:and|with|,)\s*$/i, '')); });
    });
    return out;
  }

  function clause(c) {
    c = c.trim(); if (!c) return '';
    var L = lesionRe();
    // said a range twice with nothing between: the last one is the correction
    var R = "from\\s+\\d{1,2}(?::30)?\\s+(?:to|through|until)\\s+\\d{1,2}(?::30)?(?:\\s*o'clock)?";
    c = c.replace(new RegExp('\\b' + R + '(?:\\s+|\\s*,?\\s*(?:or|no|sorry|i mean|actually|rather|make that)[\\s,]*)(?=' + R + ')', 'gi'), '');
    // "lattice 11-1, 5-7": two ranges for one lesion are two of that lesion
    var rr = new RegExp('\\b' + R, 'gi'), ms = [], m;
    while ((m = rr.exec(c))) ms.push({ index: m.index, end: rr.lastIndex });
    if (ms.length > 1) {
      var owner = lastLesion(c.slice(0, ms[0].index));
      if (owner) for (var i = ms.length - 1; i > 0; i--) {
        if (/^\s*(?:,|and|,\s*and|&)\s*$/i.test(c.slice(ms[i - 1].end, ms[i].index))) c = c.slice(0, ms[i - 1].end) + ', ' + owner.text + ' ' + c.slice(ms[i].index);
      }
    }
    // "lattice from 5 to 7 with two atrophic holes at 6": the number and the hour are the holes', so they get a call-out of their own
    var two = c.match(new RegExp('^((?:right eye|left eye|both eyes)\\b)(.*?\\b' + L + '\\b.*?\\b\\d.*?)\\s+(?:with|and)\\s+((?:\\d+|an?|one|two|three|four|five|several|multiple|a few|few)\\s+(?:[a-z-]+\\s+){0,2}?' + L + '\\s+(?:at|from)\\s+\\d.*)$', 'i'));
    if (two && !/\b(?:laser|fluid|srf)\b/i.test(two[3])) return clause(two[1] + two[2]) + '. ' + clause(two[1] + ' ' + two[3]);
    // a full-thickness tear at the macula is a macular hole, never a horseshoe tear
    c = c.replace(/\b(?:full[\s-]?thickness\s+)?(?:macular\s+(?:tear|break)|(?:tear|hole|break)\s+(?:of|in|at|on|through)\s+the\s+macula)\b/gi, 'full thickness macular hole')
         .replace(/\bfull[\s-]?thickness\s+(?:retinal\s+)?(?:tear|hole|break)\s+(?:of|in|at|on)\s+the\s+(?:fovea|centre|center)\b/gi, 'full thickness macular hole');
    // "macula: full thickness hole", "full thickness hole" with no clock hour: a macular hole
    if (!/\b(?:at|from)\s+\d|\d\s*o'clock/i.test(c)) c = c.replace(/\b(full[\s-]?thickness|lamellar)\s+(?:retinal\s+)?(?:hole|defect)\b/gi, '$1 macular hole');
    c = c.replace(/\bmacula\b[\s:,-]+(?:(?:has|with|shows|there is|is)\s+)?(?:an?\s+)?(?:small\s+|large\s+|tiny\s+)?hole\b(?!\s+(?:at|from)\s+\d)/gi, 'macular hole');
    // "disc: new vessels": new vessels named under the disc are at the disc
    c = c.replace(/\b(?:optic\s+)?(?:disc|disk|nerve head|nerve)\b[\s:,-]+(?:(?:has|with|shows|there (?:is|are)|is)\s+)?(?:(?:some|fine|florid|early|active)\s+)*(?:new vessels|neovasculari[sz]ation|nv)\b(?!\s+(?:elsewhere|of the|at the|on the))/gi, 'new vessels at the disc');
    // "central serous with subretinal fluid at the macula": no lesion was named, so the fluid is the finding
    var wf = c.match(/^(.*?)\bwith\s+((?:(?:a|some|shallow|a cuff of|a little)\s+)*(?:subretinal fluid|srf)\b.*)$/i);
    if (wf && !hasLesion(wf[1]) && wf[1].replace(/^\s*(?:right eye|left eye|both eyes)\b[\s,:]*/i, '').replace(/\b(?:both|all|each|they|these|those|them|it|are|is|were|of|and)\b/gi, '').trim()) { var lead = wf[1].match(/^\s*(right eye|left eye|both eyes)\b[\s,:]*/i); c = (lead ? lead[1] + ' ' : '') + wf[2]; }
    // a tear described as huge and given an extent is a giant retinal tear
    if (/\bfrom\s+\d{1,2}(?::30)?\s+(?:to|through|until)\s+\d{1,2}/i.test(c)) c = c.replace(/\b(?:huge|massive|very large|large|big|giant)\s+(?:retinal\s+)?tear\b/i, 'giant retinal tear');
    // spoken filler the grammar would otherwise keep as a note
    c = c.replace(/^((?:right eye|left eye|both eyes)\s+)?(?:(?:so|ok|okay|um+|uh+|and|then|now|well|one|also|just|for|first|give me|we have|we've got|i see|i can see|i have|there's|shows?|reveals?|demonstrates?)\b[\s,]*)+/i, '$1')
         .replace(/\b(?:give me|just)\s+(?:an?\s+)?/gi, '').replace(/\bmeasuring\s+/gi, ', ');
    c = c.replace(/\b(?:it|there)\s+(?:was|is|has)\s+(?:an?\s+)?/gi, '').replace(/\b(?:has|have|had)\s+(?:an?\s+)?/gi, '')
         .replace(/\bthat(?:'s| is|s)\s+/gi, ', ').replace(/\bof the (?:entire|whole)\s+\w+\s+side(?:\s+of\s+the\s+\w+(?:\s+and\s+are)?)?/gi, '')
         .replace(/\s+,/g, ',').replace(/^[\s,:-]+/, '').replace(/\s{2,}/g, ' ').trim();
    return c;
  }
  root.CH = root.CH || {}; root.CH.heard = { slips: slips, takeBack: takeBack, tidy: tidy, lesionRe: lesionRe, hasLesion: hasLesion };
  // Typed text, tidied and cut into one call-out per line for the grammar. If the tidy step leaves something the
  // grammar does not know, the text goes through as typed.
  root.CH.typed = function (text) {
    var t = String(text || '');
    try { var c0 = tidy(t), c = c0.replace(/(\d(?:\s*o'clock)?)\s*[.;]\s*anotherone(?:_[a-z]+)?\s+(?:at\s+)?(?=\d)/gi, '$1 and '); if (c !== c0) c = tidy(c); if (c && !/\banotherone/.test(c)) t = c; } catch (e) {}
    return t.split(/[.;\n]+(?=\s|$)|\n+/).map(function (s) { return s.trim(); }).filter(Boolean);
  };

})(typeof globalThis !== 'undefined' ? globalThis : this);
