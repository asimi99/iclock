/* EyeClock: reads front-of-the-eye findings from typed or dictated text, for the Front of eye view. It uses the same
   grammar as the rest of EyeClock and adds nothing to it: text is tidied, cut into call-outs and parsed in order, with
   the eye carried forward. Back-of-the-eye findings said in this view are set aside and reported, not drawn. */
(function (root) {
  'use strict';
  var CH = (root.CH = root.CH || {});
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function callouts(text) { return String(text || '').split(/[.;\n]+(?=\s|$)|\n+/).map(function (s) { return s.trim(); }).filter(Boolean); }
  var NEG = /^(?:no|not|nothing|without|denies|negative for|nil)\b|\bno (?:evidence|sign|signs) of\b/;
  var EYEWORDS = /\b(?:od|os|ou|right eye|left eye|both eyes|right|left|eye|eyes|the|in|on|is|a|an|and|with|post[- ]?op|postoperative|day|week|one|two|three|\d+)\b/gi;
  function front(r) { return (r.actions || []).some(function (a) { return a.kind === 'finding' && a.finding && a.finding.chart === 'anterior'; }); }
  // the words as typed go to the grammar first; the tidy step (typos, "R eye") is only tried when that finds nothing
  function parse(p, ctx) {
    var r; try { r = CH.parser.parse(p, ctx); } catch (e) { r = { actions: [], ctx: ctx }; }
    if (front(r) || !CH.heard || !CH.heard.tidy) return r;
    var t = ''; try { t = CH.heard.tidy(p); } catch (e) {}
    if (!t || t === p || /\b(?:copyto_|copyall_|swapto_|cleareye_|anotherone)/.test(t)) return r;
    var r2; try { r2 = CH.parser.parse(t.replace(/[.]+\s*$/, ''), ctx); } catch (e) { return r; }
    return front(r2) ? r2 : r;
  }
  function read(text) {
    var out = { OD: [], OS: [], missed: [], noEye: [], suspected: [], other: [], aside: [], order: [], text: String(text || '') };
    var ctx = { eye: null, section: 'anterior', capture: null }, seq = 0;
    text = CH.plain ? CH.plain(text) : text;
    callouts(text).forEach(function (c) {
      // "no PCO", "no retained fragments": a negative is a statement, never a drawing. Split so "IOL centred, no PCO" still draws the implant.
      var parts = c.split(/,(?!\s*size\b)|\band\b(?= no\b)/).map(function (s) { return s.trim(); }).filter(Boolean), drewAny = false, understood = false, leftover = [];
      parts.forEach(function (p) {
        var neg = NEG.test(p.replace(/^(?:od|os|ou|right eye|left eye|both eyes)\s*[:,-]?\s*/i, '').toLowerCase());
        var r = parse(p, ctx), meant = false;
        ctx = Object.assign({ capture: null }, r.ctx || ctx, { section: 'anterior' });
        var eyes = ctx.eye === 'OU' ? ['OD', 'OS'] : ctx.eye === 'OD' || ctx.eye === 'OS' ? [ctx.eye] : [], put = function (es, w, plain) {
          (es || []).forEach(function (e) { if (w && !out.aside.some(function (x) { return x.eye === e && x.text === w; })) out.aside.push({ eye: e, text: w, name: w.toLowerCase(), chart: 'anterior', ruledOut: !!plain }); });
        };
        // said about this part of the eye with no mark of its own: "NS 2+", "no NVI". Listed, never dropped
        if (neg && !/^nothing\b/i.test(p) && !(CH.postop && CH.postop.understands(p))) { var no = p.match(/\b(?:no|without|negative for|denies)\b.*$/i); if (no && !CH.summary.fine(no[0])) put(eyes, no[0].replace(/^(?:without|negative for)\b/i, 'no').replace(/\s+(?:in\s+(?:the\s+)?)?(?:od|os|ou|right eye|left eye|both eyes)\s*$/i, ''), true); }
        else CH.summary.undrawn([], p, ctx.eye).forEach(function (u) { put([u.eye], u.text); });
        (r.actions || []).forEach(function (a) {
          if (a.kind === 'field' && !neg && CH.summary.fieldText) { var w = CH.summary.fieldText(a.path, a.value, a.said || a.text); if (w && w.chart === 'anterior') put(a.eye === 'OU' ? ['OD', 'OS'] : a.eye ? [a.eye] : eyes, w.text, w.plain); }
          if (a.kind === 'field' || a.kind === 'command') { meant = true; return; }
          if (a.kind !== 'finding' || !a.finding) return;
          meant = true;
          if (neg) return;
          var f = clone(a.finding);
          if (f.chart !== 'anterior') { out.other.push((CH.lesions[f.type] || {}).label || f.type); return; }
          if (f.eye !== 'OD' && f.eye !== 'OS') { if (out.noEye.indexOf(p) < 0) out.noEye.push(p); return; }
          f.id = 'a' + (++seq); f.src = 'own'; f.attrs = f.attrs || {}; f.loc = f.loc || {};
          // one of each whole-eye finding per eye: saying it twice does not stack it
          var L = CH.lesions[f.type] || {};
          if (L.geom === 'global' && out[f.eye].some(function (x) { return x.type === f.type; })) return;
          out[f.eye].push(f); out.order.push(f.id); drewAny = true;
        });
        if (neg || meant || p.replace(EYEWORDS, ' ').replace(/[^a-z]/gi, '').length < 3) understood = true; else leftover.push(p);
      });
      leftover.forEach(function (p) { if (!(CH.postop && CH.postop.understands(p))) out.missed.push(p); });
    });
    return out;
  }
  // the words said about each eye, so a check can be made per eye. The eye is carried forward the way the grammar carries it.
  function byEye(text) {
    var out = { OD: '', OS: '' }, ctx = { eye: null, section: 'anterior', capture: null };
    callouts(text).forEach(function (c) {
      c.split(',').map(function (s) { return s.trim(); }).filter(Boolean).forEach(function (p) {
        var r; try { r = CH.parser.parse(p, ctx); } catch (e) { r = { ctx: ctx }; }
        ctx = Object.assign({ capture: null }, r.ctx || ctx, { section: 'anterior' });
        (ctx.eye === 'OU' ? ['OD', 'OS'] : ctx.eye === 'OD' || ctx.eye === 'OS' ? [ctx.eye] : []).forEach(function (e) { out[e] += (out[e] ? '. ' : '') + p; });
      });
    });
    return out;
  }
  // can this finding be placed on the chart, and what was assumed to place it
  function placed(f) { try { var g = CH.geo.resolveAnterior(f); return g; } catch (e) { return { placed: false }; } }
  CH.front = { read: read, placed: placed, byEye: byEye };
})(typeof globalThis !== 'undefined' ? globalThis : this);
