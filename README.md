# EyeClock

A voice charting prototype for ophthalmology. The doctor calls out findings at the
indirect ophthalmoscope or slit lamp ("right eye, horseshoe tear at 11 o'clock,
anterior to the equator, half a disc diameter") and EyeClock draws them on the
fundus and anterior-segment charts in the standard colour code, fills the exam
fields, and writes the note and the booking
request for the front desk.

**Live site: https://asimi99.github.io/iclock/**

It is a prototype for demonstration with invented cases only. Nothing leaves your
computer except the audio Chrome's speech service hears (see "Privacy" below).

## Using it

1. Open the live site in Chrome (or Edge). Safari and Firefox do not support the
   speech recognition it needs.
2. Read the notice and click **Got it**.
3. Click **Start listening** and allow the microphone when Chrome asks.
4. On a phone, open the same link in Chrome. The mic is the round button, the
   strip beside it opens the voice log, and the browser menu has
   **Add to Home screen** to keep it as an app.
5. No microphone? Type call-outs in the box under the log, or press
   **Play demo exam**.

## Running it on your own Mac (optional)

These two files are for local use only. The live site does not need them.

1. Double-click **Start EyeClock.command**. (The first time, macOS may say it is
   from an unidentified developer: right-click it, choose Open, then Open.)
2. Chrome opens at `http://localhost:8787`. Keep the small Terminal window open
   while you use the app; close it to stop.

Without the launcher: in a terminal in this folder run `python3 serve.py`, then
open `http://localhost:8787` in Chrome.

## Demo run-sheet (about 5 minutes)

Before the meeting
- Open the site once and allow the microphone, so the permission prompt does not
  interrupt the demo.
- Open **Voice settings** and turn on **Read each entry back aloud** if the room is
  quiet; leave it off in a busy clinic.
- Click the patient name, then **Demo: flashes and floaters**, to load a finished
  example. Then **Blank record** when you want to start live.

In the meeting
1. Show the finished example first (the chart, then the Note tab).
   This is the "what you get" moment.
2. Click **Blank record**, then **Start listening**, and hand over: ask the doctor to
   dictate a real-looking (invented) exam the way he would to a scribe. Good openers:
   - "right eye"
   - "horseshoe tear at 2 o'clock anterior to the equator half a disc diameter"
   - "lattice from 10 to 12 o'clock"
   - "retinal detachment from 10 to 1 macula on"
   - "scratch that" (watch it disappear)
   - "pressures 15 and 17"
   - "your left eye looks good" (his own shorthand: charts a normal left fundus)
   - "assessment ... plan ... see you in one week"
3. Show **My shorthand**: every doctor keeps their own phrases, and corrections for
   words the recogniser gets wrong.
4. Show **What to say** for the call-out pattern.
5. If the microphone misbehaves, type the same call-outs in the box under the
   log, or press **Play demo exam**: it types and charts a scripted exam on its own.

Things to say out loud while demoing
- Every mark on the chart shows the words that made it (hover a finding).
- Anything not said is marked "assumed" rather than silently guessed.
- Small talk with the patient is ignored; only call-outs chart.
- It never diagnoses or suggests anything: it records what the doctor says.

## What it does

- Fundus chart (equator, ora serrata, pars plana; clock hours; disc on the correct
  side for each eye) and anterior-segment chart, drawn in the conventional colour
  code. 82 lesion types, from horseshoe tears, lattice and detachments to gas and
  oil tamponade, laser and buckles; corneal, conjunctival, chamber, iris and lens
  findings.
- Locations by clock hour, clockwise range, quadrant (mirrored correctly for each
  eye), zone, or distance from the disc, fovea, ora, equator or limbus. Sizes in
  disc diameters, millimetres or clock hours.
- 64 exam and history fields: vision, pinhole, pressures with method and time,
  refraction, pupils, slit-lamp structures and grades, C/D, PVR grade, OCT, injections
  (drug, number, interval), history, assessment, plan, follow-up.
- Personal shorthand and mis-hearing corrections, editable in the app, saved per
  browser and exportable as a file.
- Follow-up visits carry the last drawing forward (shown faintly underneath), and
  "the tear is sealed" updates what is already drawn.
- Outputs: the note to paste into the chart, a printable record sheet with both
  drawings (print to PDF to attach), PNG images of the drawings,
  and the booking request for the front desk.

## How it works

Plain static web app, no build step and no dependencies.

| File | Role |
| --- | --- |
| `js/catalog.js` | The shared contract: lesion and field vocabulary, colour code, chart geometry |
| `js/parser.js` | The grammar: speech text to chart actions (deterministic; no AI model) |
| `js/fundus.js`, `js/anterior.js` | The two chart renderers (SVG) |
| `js/macros.js` | Personal shorthand and mis-hearing corrections |
| `js/store.js` | The record, undo, and applying actions |
| `js/summary.js` | Note and booking request |
| `js/speech.js` | Chrome speech recognition, tones and read-back |
| `js/app.js`, `index.html`, `css/app.css` | The screen |

Tests (run each with `node --test tests/<file>`; 576 checks, all passing): the
grammar's acceptance examples, end-to-end demo exams, both renderers, and three
independent corpora of realistic dictation (354 cases) written by testers who never
saw the grammar code.

## Privacy

This is not approved for real patient information. Chrome's default speech
recognition sends audio to Google's speech service; Chrome can instead recognise
speech on the device for some languages (the app offers to install it under Voice
settings when available). The record is kept only in this browser's local storage.
Before any real patient use in Manitoba, the facility (the trustee under PHIA) must
approve the tool, and a privacy impact assessment and an information-manager
agreement are needed.
