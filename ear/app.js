// FretFall's ear test, the page. It plays a key or a chord, and you find it by tapping, by USB, or through the mic.
{
  'use strict';
  const $ = id => document.getElementById(id), S = window.FFSound;
  const ROUNDS = 10, TRIES = 3;
  const load = (k, d) => { try { return Object.assign(d, JSON.parse(localStorage.getItem(k)) || {}); } catch (e) { return d; } };
  const prefs = load('fretfall.ear', { mode: 'key', level: 0, on: 'piano', best: {} });
  const save = () => { try { localStorage.setItem('fretfall.ear', JSON.stringify(prefs)); } catch (e) { /* storage may be off */ } };
  const mb = load('fretfall.mbira', { count: 17, root: 60, letters: false }); // the mbira is set up on its own page
  const tines = Mbira.makeKeys(mb.count, mb.root), root = () => (prefs.on === 'mbira' ? mb.root : 60);

  // ---------- the instrument on screen ----------
  let list = [], keyEl = new Map(); // midi -> button
  function build() {
    const m = prefs.on === 'mbira';
    const have = m ? tines.map(k => k.midi).sort((a, b) => a - b) : Array.from({ length: prefs.mode === 'key' ? 13 : 17 }, (_, i) => 60 + i);
    list = Ear.questions(prefs.mode, prefs.level, have, root());
    const used = list.flatMap(q => q.midis), top = Math.max(...used), box = $('keys');
    box.replaceChildren(); box.classList.toggle('mbira', m); keyEl = new Map();
    const make = (midi, cls, parts) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = cls; b.tabIndex = 0; b.dataset.m = midi; b.setAttribute('aria-label', Ear.nameOf(midi));
      for (const [tag, t] of parts) { const e = document.createElement(tag); e.textContent = t; b.append(e); }
      box.append(b); keyEl.set(midi, b); return b;
    };
    if (m) {
      const mid = (tines.length - 1) / 2, on = new Set(used);
      tines.forEach((k, i) => { make(k.midi, 't' + (on.has(k.midi) ? '' : ' off'), [['small', '•'.repeat(k.dots)], ['b', mb.letters ? k.letter : k.num]]).style.height = 92 - 44 * Math.abs(i - Math.ceil(mid)) / mid + '%'; });
    } else {
      const isB = x => [1, 3, 6, 8, 10].includes(x % 12), keys = [];
      for (let x = 60; x <= top || keys.length < 5; x++) keys.push(x);
      if (isB(keys[keys.length - 1])) keys.push(keys[keys.length - 1] + 1);
      const n = keys.filter(x => !isB(x)).length; let w = 0;
      for (const x of keys) { if (!isB(x)) { make(x, 'w', [['span', Ear.nameOf(x)]]); w++; } else { const b = make(x, 'b', []); b.style.left = 'calc(' + 100 * w / n + '% - ' + 30 / n + '%)'; b.style.width = 60 / n + '%'; } }
    }
  }
  const paint = (midi, cls, ms) => { const b = keyEl.get(midi); if (!b) return; b.classList.remove('lit', 'good', 'bad'); if (!cls) return; void b.offsetWidth; b.classList.add(cls); if (ms) setTimeout(() => b.classList.remove(cls), ms); };
  const wipe = () => { for (const m of keyEl.keys()) paint(m); };

  // ---------- sound ----------
  let deafUntil = 0; // the mic ignores what FretFall itself plays
  const deaf = s => { deafUntil = Math.max(deafUntil, performance.now() + s * 1000); };
  function sound(midis, wait) {
    const loud = 0.45 / Math.sqrt(midis.length);
    for (const m of midis) if (prefs.on === 'mbira') S.mbira(m, wait || 0, loud); else S.piano(m, wait || 0, 1.1, loud);
    deaf((wait || 0) + (prefs.on === 'mbira' ? 2.3 : 1.7));
  }

  // ---------- the test ----------
  let T = null; // { n, results, q, found, wrong, given, busy }
  function start() {
    S.wake(); T = { n: 0, results: [], q: null };
    $('setup').hidden = true; $('run').hidden = false; $('start').blur(); ask();
  }
  function ask() {
    T.q = Ear.next(list, T.q); T.found = new Set(); T.wrong = 0; T.shown = false; T.busy = false;
    wipe(); dots();
    const chord = prefs.mode === 'chord', easy = prefs.level === 0;
    say(chord ? 'Find the chord' : 'Find the key', '');
    if (chord && easy) { T.found.add(T.q.midis[0]); paint(T.q.midis[0], 'good'); $('small').textContent = 'The lowest note is lit. Find the other 2.'; }
    else if (chord) $('small').textContent = 'It has ' + T.q.midis.length + ' notes. Play them one at a time.';
    else $('small').textContent = easy ? 'First you hear ' + homeName() + ', then the one to find.' : 'Need a starting point? Tap Hear ' + homeName() + '.';
    if (!chord && easy) { sound([root()]); sound(T.q.midis, 1); } else sound(T.q.midis);
  }
  const homeName = () => (prefs.on === 'mbira' && !mb.letters ? '1 (' + Ear.nameOf(root()) + ')' : Ear.nameOf(root()));
  const label = m => { const k = prefs.on === 'mbira' && !mb.letters && tines.find(t => t.midi === m); return k ? k.num + '•'.repeat(k.dots) + ' (' + k.letter + ')' : Ear.nameOf(m); };
  function say(t, cls) { $('big').textContent = t; $('big').className = cls || ''; }
  function dots() {
    $('dots').replaceChildren(...Array.from({ length: ROUNDS }, (_, i) => { const d = document.createElement('i'); d.className = i < T.results.length ? (T.results[i] ? 'good' : 'miss') : i === T.n ? 'now' : ''; return d; }));
    $('dots').setAttribute('aria-label', 'Question ' + Math.min(ROUNDS, T.n + 1) + ' of ' + ROUNDS + ', ' + T.results.filter(Boolean).length + ' right');
  }
  function answer(midi, how) { // how: 'tap', 'usb' or 'mic'
    if (how === 'tap') sound([midi]);
    if (!T || T.busy) { if (how === 'tap') paint(midi, 'lit', 200); return; }
    const chord = prefs.mode === 'chord', r = Ear.check(T.q, T.found, midi, how !== 'tap');
    if (r.result === 'again') return;
    if (r.result === 'right') { paint(r.midi, 'good'); const left = T.q.midis.length - T.found.size; if (!T.shown) say('Yes!', 'good'); $('small').textContent = left + ' more to find.'; return; }
    if (r.result === 'done') { paint(r.midi, 'good'); done(T.wrong < TRIES && !T.shown); return; }
    T.wrong++;
    paint(midi, 'bad', 350);
    if (T.shown) return;
    if (T.wrong >= TRIES) { show(); return; }
    say(chord ? 'Not in this one' : 'Go ' + r.hint, 'bad');
    $('small').textContent = (TRIES - T.wrong) + (TRIES - T.wrong === 1 ? ' try' : ' tries') + ' left.';
  }
  // Out of tries, or asked for help: light the answer up, and let them play it
  function show() {
    if (!T || T.busy || T.shown) return;
    T.shown = true; for (const m of T.q.midis) if (!T.found.has(m)) paint(m, 'lit');
    say(prefs.mode === 'chord' ? 'It was ' + T.q.name : 'It was ' + label(T.q.midis[0]), ''); $('small').textContent = 'Play the lit ' + (T.q.midis.length - T.found.size > 1 ? 'keys' : 'key') + ' to go on.';
    sound(T.q.midis);
  }
  function done(good) {
    T.busy = true; T.results.push(good); T.n++; dots();
    if (good) say(prefs.mode === 'chord' ? T.q.name + '!' : label(T.q.midis[0]) + '!', 'good'); else say('Got it', '');
    $('small').textContent = '';
    const chord = prefs.mode === 'chord'; if (chord) sound(T.q.midis, 0.35);
    const me = T; setTimeout(() => { if (T !== me) return; if (T.n < ROUNDS) ask(); else finish(); }, chord ? 1900 : 1100);
  }
  function finish() {
    const score = T.results.filter(Boolean).length, key = [prefs.mode, prefs.level, prefs.on].join(), old = prefs.best[key] || 0;
    if (score > old) prefs.best[key] = score; save(); T = null; setup();
    $('about').textContent = score + ' out of ' + ROUNDS + '. ' + (score > old ? 'Your new best!' : 'Your best is ' + old + '.') + (score >= 9 && prefs.level < 2 ? ' You\'re ready for the next level.' : '');
    $('start').textContent = 'Go again';
  }
  function setup() { $('run').hidden = true; $('setup').hidden = false; wipe(); showPrefs(); }
  const ABOUT = { key: ['Five keys in a row. You hear the home note first.', 'Eight keys, a full octave.', { piano: 'Every key, black ones too.', mbira: 'Every key you have.' }],
    chord: ['The three chords most songs use, with one note given.', 'Six chords, major and minor.', { piano: 'Major and minor chords, black keys too, notes in any order.', mbira: 'Every chord your mbira has, notes in any order.' }] };
  function showPrefs() {
    for (const b of document.querySelectorAll('[data-k]')) b.setAttribute('aria-pressed', String(String(prefs[b.dataset.k]) === b.dataset.v));
    const a = ABOUT[prefs.mode][prefs.level], best = prefs.best[[prefs.mode, prefs.level, prefs.on].join()];
    $('about').textContent = (a[prefs.on] || a) + (best ? ' Best: ' + best + ' out of ' + ROUNDS + '.' : '');
    $('homeNote').textContent = 'Hear ' + homeName();
  }
  for (const b of document.querySelectorAll('[data-k]')) b.addEventListener('click', () => { prefs[b.dataset.k] = b.dataset.k === 'level' ? Number(b.dataset.v) : b.dataset.v; save(); $('start').textContent = 'Start'; build(); showPrefs(); });
  $('start').addEventListener('click', start);
  $('stop').addEventListener('click', () => { T = null; $('start').textContent = 'Start'; setup(); });
  $('again').addEventListener('click', () => { S.wake(); if (T && !T.busy) sound(T.q.midis); });
  $('homeNote').addEventListener('click', () => { S.wake(); sound([root()]); });
  $('skip').addEventListener('click', show);

  // ---------- fingers, USB and mic ----------
  $('keys').addEventListener('pointerdown', e => { const b = e.target.closest('[data-m]'); if (!b) return; e.preventDefault(); S.wake(); answer(Number(b.dataset.m), 'tap'); });
  $('keys').addEventListener('keydown', e => { const b = e.target.closest('[data-m]'); if (b && !e.repeat && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); S.wake(); answer(Number(b.dataset.m), 'tap'); } });
  $('keys').addEventListener('touchstart', e => e.preventDefault(), { passive: false });
  $('keys').addEventListener('contextmenu', e => e.preventDefault());
  function note(t) { $(T ? 'small' : 'about').textContent = t; }
  $('usb').addEventListener('click', async () => {
    S.wake();
    if (!navigator.requestMIDIAccess) { note('This browser can\'t connect a USB keyboard. Use the mic or tap, or try Chrome on Android or a computer.'); return; }
    try {
      const a = await navigator.requestMIDIAccess(), hook = () => {
        const names = []; for (const i of a.inputs.values()) { names.push(i.name); i.onmidimessage = e => { const [s, n, v] = e.data; if ((s & 0xf0) === 0x90 && v > 0) answer(n, 'usb'); }; }
        $('usb').setAttribute('aria-pressed', String(!!names.length)); note(names.length ? 'Connected: ' + names.join(', ') : 'No keyboard found. Plug it in, turn it on, then tap USB again.');
      };
      a.onstatechange = hook; hook();
    } catch (e) { note('Your browser blocked the keyboard. Allow MIDI for this page, then try again.'); }
  });
  let mic = null;
  function closeMic() { clearInterval(mic.timer); mic.stream.getTracks().forEach(t => t.stop()); mic.ctx.close().catch(() => {}); mic = null; $('mic').setAttribute('aria-pressed', 'false'); }
  $('mic').addEventListener('click', async () => {
    if (mic) { closeMic(); return; }
    S.wake(); let stream;
    try { stream = await window.FFMic.getStream(); } catch (e) { note(window.FFMic.explain(e)); return; }
    const ctx = new (window.AudioContext || window.webkitAudioContext)(); await ctx.resume();
    const an = ctx.createAnalyser(); an.fftSize = 4096; ctx.createMediaStreamSource(stream).connect(an);
    const buf = new Float32Array(an.fftSize), gate = 0.008, half = ctx.sampleRate > 30000; let tracker = new MicTracker(), wasDeaf = false;
    const timer = setInterval(() => {
      if (performance.now() < deafUntil) { wasDeaf = true; return; }
      if (wasDeaf) { tracker = new MicTracker(); wasDeaf = false; }
      an.getFloatTimeDomainData(buf); let sum = 0; for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      const rms = Math.sqrt(sum / buf.length), p = rms >= gate ? detectPitch(half ? halfRate(buf) : buf, half ? ctx.sampleRate / 2 : ctx.sampleRate, 75, 1800) : null;
      for (const e of tracker.step(rms, p && p.clarity > 0.8 ? freqToMidi(p.freq) : null, gate)) if (e.type === 'on') answer(e.midi, 'mic');
    }, 40);
    mic = { ctx, stream, timer }; $('mic').setAttribute('aria-pressed', 'true');
    note('Listening. Play one note at a time, after the sound fades. Any instrument works.');
  });

  window.fretfallEar = { get now() { return { T, list, deafFor: deafUntil - performance.now() }; } }; // for the tests
  S.setOn(true); build(); showPrefs();
}
