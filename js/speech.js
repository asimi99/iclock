/* EyeClock — ears and voice.
 *
 * Wraps the browser's speech recognizer. Where Chrome offers on-device
 * recognition the audio never leaves the computer and the ophthalmic
 * vocabulary is boosted; otherwise Chrome sends audio to its cloud service,
 * and the app says so. Also: confirmation tones and spoken read-back, so the
 * doctor does not have to look away from the patient. */
(function (root) {
  'use strict';
  const CH = (root.CH = root.CH || {});
  const SP = (CH.speech = {});
  const SR = root.SpeechRecognition || root.webkitSpeechRecognition || null;
  SP.supported = !!SR;
  const LANG = 'en-US';

  /** Words worth biasing the recognizer toward: lesion names, zones, drugs. */
  function vocabulary() {
    const set = new Set();
    Object.keys(CH.lesions).forEach(k => CH.lesions[k].say.slice(0, 3).forEach(p => { if (p.length > 3) set.add(p); }));
    ['fundus', 'anterior'].forEach(c => Object.keys(CH.zones[c]).forEach(k => set.add(CH.zones[c][k].say[0])));
    Object.keys(CH.quadrants).forEach(k => set.add(k));
    const drugs = CH.fields['inj.drug'].values;
    Object.keys(drugs).forEach(k => drugs[k].slice(0, 2).forEach(p => set.add(p)));
    ["o'clock", 'disc diameter', 'macula on', 'macula off', 'cup to disc', 'right eye', 'left eye', 'both eyes', 'scratch that', 'pinhole', 'nuclear sclerosis', 'weiss ring'].forEach(p => set.add(p));
    return Array.from(set).slice(0, 220);
  }

  /**
   * handlers: onInterim(text), onFinal(text, hearings best first), onState({ listening, engine, error })
   * engine is 'device' (audio stays on this computer), 'cloud' or 'none'.
   */
  SP.create = function (handlers) {
    const h = handlers || {};
    let rec = null;
    let want = false;
    let listening = false;
    let engine = SR ? 'cloud' : 'none';
    let local = 'unknown';
    let mutedUntil = 0;
    let usePhrases = true;
    let restartTimer = null;
    let lastError = '';

    function state(extra) { if (h.onState) h.onState(Object.assign({ listening, engine, local, error: lastError }, extra || {})); }

    function build() {
      const r = new SR();
      r.continuous = true;
      r.interimResults = true;
      r.lang = LANG;
      r.maxAlternatives = 5;
      if (local === 'available') {
        try { r.processLocally = true; engine = 'device'; } catch (e) { engine = 'cloud'; }
        if (usePhrases && root.SpeechRecognitionPhrase) {
          try { r.phrases = vocabulary().map(p => new root.SpeechRecognitionPhrase(p, 3.0)); } catch (e) { /* biasing is optional */ }
        }
      } else engine = 'cloud';

      r.onstart = () => { listening = true; lastError = ''; state(); };
      r.onresult = e => {
        if (Date.now() < mutedUntil) return;
        let interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const res = e.results[i];
          const t = res[0] ? res[0].transcript : '';
          if (res.isFinal) { if (t.trim() && h.onFinal) h.onFinal(t.trim(), Array.from(res, a => a.transcript.trim())); }
          else interim += t;
        }
        if (h.onInterim) h.onInterim(interim.trim());
      };
      r.onerror = e => {
        const code = e.error || '';
        if (code === 'no-speech' || code === 'aborted') return;
        if (code === 'phrases-not-supported') { usePhrases = false; return; }
        lastError = code;
        if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'audio-capture' || code === 'language-not-supported') want = false;
        state();
      };
      r.onend = () => {
        listening = false;
        if (h.onInterim) h.onInterim('');
        state();
        if (want) { clearTimeout(restartTimer); restartTimer = setTimeout(begin, 250); }
      };
      return r;
    }

    function begin() {
      if (!SR || listening) return;
      try { rec = build(); rec.start(); }
      catch (e) { lastError = String(e && e.message || e); want = false; state(); }
    }

    const api = {
      start() { if (!SR) return; want = true; begin(); },
      stop() { want = false; clearTimeout(restartTimer); if (rec) { try { rec.stop(); } catch (e) { /* already stopped */ } } },
      isListening: () => listening,
      wants: () => want,
      engine: () => engine,
      /** Ignore what the microphone hears for a moment (while the app itself is speaking). */
      mute(ms) { mutedUntil = Date.now() + ms; },
      /** Ask Chrome whether on-device recognition is ready: 'available' | 'downloadable' | 'downloading' | 'unavailable' | 'unsupported'. */
      async checkLocal() {
        if (!SR || typeof SR.available !== 'function') { local = 'unsupported'; state(); return local; }
        try { local = await SR.available({ langs: [LANG], processLocally: true }); }
        catch (e) { local = 'unsupported'; }
        state();
        return local;
      },
      /** Download the on-device language pack. Must be called from a click. */
      async installLocal() {
        if (!SR || typeof SR.install !== 'function') return false;
        try {
          const ok = await SR.install({ langs: [LANG], processLocally: true });
          await api.checkLocal();
          return !!ok;
        } catch (e) { return false; }
      },
    };
    return api;
  };

  /* ── Tones ──────────────────────────────────────────────────────────────── */
  let ac = null;
  function ctx() {
    const AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return null;
    if (!ac) { try { ac = new AC(); } catch (e) { return null; } }
    if (ac.state === 'suspended') { try { ac.resume(); } catch (e) { /* needs a gesture */ } }
    return ac;
  }
  function beep(freq, at, dur, gain) {
    const a = ctx();
    if (!a) return;
    const o = a.createOscillator();
    const g = a.createGain();
    o.type = 'sine'; o.frequency.value = freq;
    const t0 = a.currentTime + at;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(a.destination);
    o.start(t0); o.stop(t0 + dur + 0.02);
  }
  /** 'ok' = charted, 'miss' = heard but not charted, 'eye' = the eye changed. */
  SP.tone = function (kind) {
    if (kind === 'ok') { beep(660, 0, 0.09, 0.08); beep(880, 0.08, 0.12, 0.08); }
    else if (kind === 'miss') beep(196, 0, 0.2, 0.07);
    else if (kind === 'eye') beep(523, 0, 0.14, 0.07);
    else if (kind === 'undo') { beep(660, 0, 0.08, 0.07); beep(440, 0.08, 0.12, 0.07); }
  };

  /* ── Read-back ──────────────────────────────────────────────────────────── */
  SP.canSpeak = !!(root.speechSynthesis && root.SpeechSynthesisUtterance);
  SP.say = function (text, recognizer) {
    if (!SP.canSpeak || !text) return;
    try {
      root.speechSynthesis.cancel();
      const u = new root.SpeechSynthesisUtterance(text);
      u.rate = 1.15; u.lang = 'en-US';
      // keep the app from transcribing its own voice
      if (recognizer) recognizer.mute(600 + text.length * 75);
      root.speechSynthesis.speak(u);
    } catch (e) { /* read-back is optional */ }
  };
})(typeof window !== 'undefined' ? window : globalThis);
