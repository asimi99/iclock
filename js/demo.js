/* EyeClock — invented patients for demonstrations.
 * Every name, number and finding here is made up. The scripts are exactly
 * what a doctor would say; they run through the same pipeline as live speech. */
(function (root) {
  'use strict';
  const CH = (root.CH = root.CH || {});
  const D = (CH.demo = {});
  const S = CH.summary;

  D.scripts = {
    tear: [
      'presenting with flashes and floaters in the right eye for three days',
      "you're otherwise healthy",
      'standard dilation',
      'depressed exam',
      'right eye',
      'front of the eye looks good',
      'lens one plus nuclear sclerosis',
      'fundus posterior vitreous detachment with weiss ring',
      'pigment in the vitreous',
      "horseshoe tear at 11 o'clock anterior to the equator half a disc diameter with subretinal fluid",
      "lattice degeneration from 12 to 2 o'clock",
      "retinal detachment from 10 to 12 o'clock anterior to the equator macula on",
      'cup to disc 0.3',
      'macula flat',
      'your left eye looks good',
      'left eye cup to disc 0.3',
      'assessment acute horseshoe tear right eye with localized superotemporal detachment macula on',
      'plan laser retinopexy today and review warning symptoms',
      'follow up in one week',
    ],
    postlaser: [
      'right eye',
      'the tear is well sealed',
      'the detachment has resolved',
      "laser scars from 10 to 12 o'clock anterior to the equator",
      'your left eye looks good',
      'assessment retinal tear right eye well sealed one week after laser retinopexy',
      'plan routine review and return sooner with new flashes floaters or a curtain',
      'follow up in 6 weeks',
    ],
    injection: [
      'right eye fundus drusen in the macula',
      'choroidal neovascular membrane at the fovea',
      'left eye drusen in the macula',
      'oct right eye persistent subretinal fluid',
      'oct left eye dry',
      'central subfield thickness 310 right 268 left',
      'eylea right eye injection number 8',
      'standard injection',
      'maintain at 8 weeks',
      'assessment neovascular age related macular degeneration right eye with persistent fluid',
      'plan continue eylea every 8 weeks',
      'see you in 8 weeks',
    ],
  };

  /* What is said in the room around the call-outs of the "tear" visit, keyed by the call-out it comes before.
   * It is ordinary talk: it is spoken and captioned during the demo and is never charted. */
  D.chat = {
    tear: {
      0: [['Doctor', "Good morning, Avery. What brings you in today?"], ['Patient', "Well, I've been getting these flashes in my right eye, and a whole bunch of new floaters. It's been about three days now."]],
      1: [['Doctor', "I see. Have you noticed a curtain or shadow across your vision?"], ['Patient', "No, nothing like that."], ['Doctor', "Good. Any history of diabetes or high blood pressure?"], ['Patient', "Nope, I'm pretty healthy."]],
      2: [['Doctor', "Your drops have taken effect, so let's have a look."]],
      4: [['Doctor', "Please rest your chin here, and look straight ahead."]],
      9: [['Doctor', "Now look up and to your left. Good, please hold it there."], ['Patient', "Is everything okay?"], ['Doctor', "I can see a small tear here. Give me a moment, and I'll map it out."]],
      14: [['Doctor', "Now let's examine the other eye."]],
      16: [['Patient', "So, what happens now?"], ['Doctor', "There is some fluid around the tear, so I recommend sealing it with laser today. It's a quick procedure, and you'll go home right after."]],
      18: [['Patient', "Okay, that's a relief. When should I come back?"]],
    },
  };

  D.titles = { tear: 'Flashes and floaters', postlaser: 'One week after laser', injection: 'Injection visit' };

  function base(key, today) {
    const rec = CH.schema.emptyRecord();
    const prov = {};
    const pulled = (eye, path, value) => { CH.schema.set(rec.eyes[eye], path, value); prov[eye + ':' + path] = { text: '', how: 'import' }; };
    rec.visit.date = S.fmtDate(today);
    rec.visit.examiner = CH.store.state.settings.examiner || 'Retina service';
    if (key === 'injection') {
      rec.patient = { name: 'Morgan Example', mrn: 'DEMO-0003', dob: '2 Feb 1948', sex: '', referredBy: 'Dr. Sample (optometry)' };
      rec.history.cc = 'scheduled injection visit, right eye';
      rec.history.ocular = 'neovascular AMD right eye, treated since last year';
      rec.history.systemic.htn = 'yes';
      pulled('OD', 'va.cc', '20/50'); pulled('OS', 'va.cc', '20/25');
      pulled('OD', 'iop.value', '14'); pulled('OS', 'iop.value', '15');
      pulled('OD', 'iop.method', 'iCare'); pulled('OS', 'iop.method', 'iCare');
    } else {
      rec.patient = { name: 'Avery Sample', mrn: 'DEMO-0001', dob: '14 Mar 1961', sex: '', referredBy: 'Dr. Example (optometry)' };
      pulled('OD', 'va.sc', '20/25'); pulled('OS', 'va.sc', '20/20');
      pulled('OD', 'iop.value', '15'); pulled('OS', 'iop.value', '16');
      pulled('OD', 'iop.method', 'Goldmann'); pulled('OS', 'iop.method', 'Goldmann');
      pulled('OD', 'rx.auto.sph', '-2.50'); pulled('OD', 'rx.auto.cyl', '-0.75'); pulled('OD', 'rx.auto.axis', '180');
      pulled('OS', 'rx.auto.sph', '-2.25'); pulled('OS', 'rx.auto.cyl', '-0.50'); pulled('OS', 'rx.auto.axis', '5');
    }
    return { rec, prov };
  }

  function injHistory(today) {
    const out = [];
    for (let k = 7; k >= 1; k--) {
      out.push({ date: S.fmtDate(S.addDays(today, -56 * k)), eye: 'OD', drug: 'Eylea (aflibercept 2 mg)', number: String(8 - k), interval: k > 5 ? '4 weeks' : k > 2 ? '6 weeks' : '8 weeks' });
    }
    return out;
  }

  function run(lines) { lines.forEach(line => CH.store.ingest(line, { source: 'demo' })); }

  /**
   * Put a demo patient on screen.
   * mode 'instant' charts the whole scripted exam at once; 'stage' loads only
   * what would already be in the chart and returns the lines for live playback.
   */
  D.load = function (key, mode, today) {
    today = today || new Date();
    const store = CH.store;
    if (key === 'postlaser') {
      const weekAgo = S.addDays(today, -7);
      const b0 = base('tear', weekAgo);
      store.replace({ record: b0.rec, prov: b0.prov, demo: key });
      run(D.scripts.tear);
      store.startFollowUp(today);
      const st = store.state;
      st.record.history.cc = 'review one week after laser retinopexy, right eye';
      CH.schema.set(st.record.eyes.OD, 'va.sc', '20/25'); CH.schema.set(st.record.eyes.OS, 'va.sc', '20/20');
      CH.schema.set(st.record.eyes.OD, 'iop.value', '14'); CH.schema.set(st.record.eyes.OS, 'iop.value', '15');
      ['OD:va.sc', 'OS:va.sc', 'OD:iop.value', 'OS:iop.value'].forEach(k => { st.prov[k] = { text: '', how: 'import' }; });
      store.replace({ record: st.record, previous: st.previous, prov: st.prov, injHistory: [], demo: key });
    } else {
      const b = base(key, today);
      store.replace({ record: b.rec, prov: b.prov, demo: key, injHistory: key === 'injection' ? injHistory(today) : [] });
    }
    const lines = D.scripts[key] || [];
    if (mode !== 'stage') { run(lines); store.state.undo.length = 0; }
    return lines;
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = CH;
})(typeof window !== 'undefined' ? window : globalThis);
