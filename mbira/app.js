// FretFall's Mbira side, the page. Uses the shared library, mic and sounds, the piano side's MIDI reader and
// note listener (piano/core.js), and core.js for the keys.
{
  'use strict';
  const $ = id => document.getElementById(id);
  const L = window.FFLibrary, S = window.FFSound;
  const COLOR = { L: '#45d0bf', R: '#ff8a5c' }; // left thumb, right thumb
  const store = {
    get() { try { return JSON.parse(localStorage.getItem('fretfall.mbira')) || {}; } catch (e) { return {}; } },
    set(v) { try { localStorage.setItem('fretfall.mbira', JSON.stringify(v)); } catch (e) { /* storage may be off */ } }
  };
  const prefs = Object.assign({ count: 17, root: 60, big: null, sound: true, wait: true, tempo: 1, letters: false, last: 'b:ode' }, store.get());
  const save = () => store.set(prefs);
  let keys = Mbira.makeKeys(prefs.count, prefs.root);

  // ---------- songs ----------
  let songs = []; // { key, name, about, id, notes() }
  let song = null, play = { notes: [], moved: 0, dropped: 0 }, groups = [], end = 0;
  // Files with several parts: the highest one is nearly always the tune
  const tune = parts => parts.reduce((a, b) => { const av = p => p.notes.reduce((s, n) => s + n.midi, 0) / p.notes.length; return av(b) > av(a) ? b : a; }).notes;
  async function loadSongs() {
    let mine = [], piano = [];
    try { mine = L.newestFirst(await L.all('mbira')); piano = L.newestFirst(await L.all('piano')); }
    catch (e) { $('songMsg').textContent = 'This browser isn\'t letting FretFall keep songs. Private windows often block it.'; }
    const of = (u, own) => ({ key: 'u:' + u.id, id: u.id, own, name: u.title, group: own ? 'Your mbira songs' : 'Your piano songs', about: u.ext === 'txt' ? 'Typed notes' : 'MIDI file', file: u,
      notes: () => u.ext === 'txt' ? Mbira.readNotes(new TextDecoder().decode(u.data), u.tempo || 100, prefs.root).notes : tune(parseMidi(u.data).parts) });
    songs = [...mine.map(u => of(u, true)), ...BUILT_IN.map(b => ({ key: 'b:' + b.id, name: b.name, group: 'Starter songs', about: '', notes: () => builtInToSong(b).parts[0].notes })), ...piano.map(u => of(u, false))];
  }
  function drawSongs() {
    const box = $('songList'); box.replaceChildren();
    let g = '';
    for (const s of songs) {
      if (s.group !== g) { g = s.group; const h = document.createElement('h3'); h.textContent = g; box.append(h); }
      const row = document.createElement('div'); row.className = 'song' + (song === s ? ' cur' : '');
      const b = document.createElement('button'); b.type = 'button'; b.className = 'open';
      const n = document.createElement('b'); n.textContent = s.name; b.append(n);
      if (s.about) { const a = document.createElement('span'); a.textContent = s.about; b.append(a); }
      b.addEventListener('click', () => { openSong(s); shut(); });
      row.append(b);
      if (s.own && s.file.ext === 'txt') {
        const v = document.createElement('button'); v.type = 'button'; v.className = 'notes'; v.textContent = 'Notes'; v.setAttribute('aria-label', 'See or change the notes of ' + s.name);
        v.addEventListener('click', () => openWriter(s.file)); row.append(v);
      }
      if (s.own) {
        const x = document.createElement('button'); x.type = 'button'; x.className = 'x'; x.textContent = 'Remove';
        let sure = false;
        x.addEventListener('click', async () => {
          if (!sure) { sure = true; x.textContent = 'Sure?'; setTimeout(() => { sure = false; x.textContent = 'Remove'; }, 3000); return; }
          await L.remove(s.id); await loadSongs();
          if (song && song.key === s.key) openSong(songs.find(q => q.key === 'b:ode'));
          drawSongs();
        });
        row.append(x);
      }
      box.append(row);
    }
  }
  function openSong(s) {
    let notes;
    try { notes = s.notes(); } catch (e) { say('That song couldn\'t be opened.'); return; }
    song = s; prefs.last = s.key; save();
    if (s.id) L.markOpened(s.id);
    play = Mbira.fitSong(notes, keys);
    groups = buildGroups(play.notes);
    end = play.notes.reduce((m, n) => Math.max(m, n.start + n.len), 0);
    $('songName').textContent = s.name;
    restart(); layout();
    say(play.dropped ? play.dropped + ' of ' + notes.length + ' notes aren\'t on your mbira, so they\'re left out.' : 'Press Start, then pluck the glowing key.');
  }
  let sayTimer = 0;
  function say(t, ms) { clearTimeout(sayTimer); $('msg').textContent = t; if (ms) sayTimer = setTimeout(() => { $('msg').textContent = ''; }, ms); }

  // ---------- playing ----------
  let playing = false, demo = false, time = -2.5, at = 0, hits = 0, wrong = 0, last = 0;
  const lit = new Map(); // midi -> { color, until, since }
  function restart() {
    for (const n of play.notes) n.done = false;
    at = 0; hits = 0; wrong = 0; playing = false;
    time = (play.notes.length ? play.notes[0].start : 0) - 2.5;
    stats(); label(); awake(false);
  }
  function label() { $('play').textContent = playing ? 'Pause' : 'Start'; }
  function stats() { $('stats').textContent = hits + wrong ? 'Right ' + hits + ' · Wrong ' + wrong + ' · ' + Math.round(100 * hits / (hits + wrong)) + '%' : 'Tap to change song'; }
  function start(v) {
    if (v && !groups.length) return;
    if (v && at >= groups.length) restart();
    playing = v; last = performance.now(); label(); awake(v || !!mic); if (v) say('');
  }
  function glow(midi, color) { const now = performance.now(); lit.set(midi, { color, since: now, until: now + 420 }); }

  function pluck(midi, fromMic) {
    if (!fromMic && !mic) S.mbira(midi); // with the mic on, stay quiet so it doesn't hear itself
    const g = groups[at];
    if (!playing || demo || !g) { glow(midi, '#fff3d6'); return; }
    let n = g.find(x => !x.done && x.midi === midi);
    if (!n && fromMic) n = g.find(x => !x.done && x.midi % 12 === midi % 12); // the mic can be an octave off
    if (n && time >= g[0].start - 0.35) {
      n.done = true; hits++;
      if (fromMic) for (const x of g) x.done = true; // it hears one note, so one clears a chord
      glow(n.midi, '#4fdc8f');
      if (g.every(x => x.done)) at++;
    } else { wrong++; glow(midi, '#ff5a36'); }
    stats();
  }

  // ---------- drawing ----------
  const cv = $('cv'), c = cv.getContext('2d');
  let W = 0, H = 0, line = 0, cols = []; // cols: { x, w, len } for each key
  function layout() {
    const r = cv.getBoundingClientRect(), dpr = Math.min(3, devicePixelRatio || 1);
    W = r.width; H = r.height; cv.width = W * dpr; cv.height = H * dpr; c.setTransform(dpr, 0, 0, dpr, 0, 0);
    line = H * (H < 420 ? 0.52 : 0.56);
    const pad = Math.max(4, Math.min(20, W * 0.012)), room = W - pad * 2;
    // Bigger keys: on narrow screens the keys this song uses take most of the room; the others stay in place, just thin
    const used = new Set(play.notes.map(n => n.midi)), big = prefs.big === null ? room / keys.length < 34 : prefs.big;
    const size = keys.map(k => (big && used.size && !used.has(k.midi) ? 0.42 : 1)), sum = size.reduce((a, b) => a + b, 0);
    let x = pad; const mid = (keys.length - 1) / 2;
    cols = keys.map((k, i) => { const w = room * size[i] / sum, col = { x, w, len: (H - line) * (0.9 - 0.42 * Math.abs(i - (keys.length % 2 ? mid : mid - 0.5)) / mid) }; x += w; return col; });
    $('big').checked = big;
  }
  addEventListener('resize', layout);
  if (window.ResizeObserver) new ResizeObserver(layout).observe($('stage'));
  function box(x, y, w, h, r) { r = Math.max(0, Math.min(r, w / 2, h / 2)); c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
  function text(s, x, y, size, color, weight) { c.fillStyle = color; c.font = (weight || 700) + ' ' + size + 'px Archivo, system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(s, x, y); }
  // A number or letter with its octave dots, like the ones stamped on the keys
  function name(k, x, y, size, color) {
    const s = prefs.letters ? k.letter : String(k.num);
    text(s, x, y, s.length > 1 ? size * 0.78 : size, color, 800);
    c.fillStyle = color;
    for (let d = 0; d < k.dots; d++) { c.beginPath(); c.arc(x + (d - (k.dots - 1) / 2) * size * 0.34, y - size * 0.68, Math.max(1.3, size * 0.09), 0, 7); c.fill(); }
  }
  function draw(now) {
    c.clearRect(0, 0, W, H);
    // the wood, the sound hole
    const wood = c.createLinearGradient(0, line, 0, H); wood.addColorStop(0, '#8a5638'); wood.addColorStop(1, '#6b3f28');
    c.fillStyle = wood; c.fillRect(0, line, W, H - line);
    c.fillStyle = '#2b1710'; c.beginPath(); c.arc(W / 2, H * 1.0, Math.min(W * 0.16, (H - line) * 0.34), 0, 7); c.fill();
    const pps = Math.max(70, line / 3.2), g = groups[at], waiting = new Set(g && time >= g[0].start - 0.02 ? g.filter(n => !n.done).map(n => n.midi) : []);
    keys.forEach((k, i) => {
      const o = cols[i];
      c.fillStyle = k.thumb === 'L' ? 'rgba(69,208,191,.05)' : 'rgba(255,138,92,.05)'; c.fillRect(o.x + 1, 0, o.w - 2, line);
      if (waiting.has(k.midi)) { c.fillStyle = k.thumb === 'L' ? 'rgba(69,208,191,.18)' : 'rgba(255,138,92,.18)'; c.fillRect(o.x + 1, 0, o.w - 2, line); }
    });
    // falling notes
    const where = new Map(keys.map((k, i) => [k.midi, i]));
    for (const n of play.notes) {
      const y = line - (n.start - time) * pps;
      if (y < -20) break;
      const h = Math.max(20, n.len * pps * 0.92);
      if (n.done || y - h > line) continue;
      const i = where.get(n.midi), k = keys[i], o = cols[i], w = Math.min(o.w - 3, 64), x = o.x + (o.w - w) / 2;
      const bottom = Math.min(y, line);
      c.fillStyle = COLOR[k.thumb]; box(x, y - h, w, bottom - (y - h), 8); c.fill();
      if (w > 15 && bottom - (y - h) > 18) name(k, o.x + o.w / 2, h < 32 ? bottom - h * 0.44 : bottom - Math.min(14, w * 0.5), Math.min(18, w * 0.62), '#1b1211');
    }
    // keys
    keys.forEach((k, i) => {
      const o = cols[i], w = Math.min(o.w - 3, 58), x = o.x + (o.w - w) / 2, f = lit.get(k.midi);
      const on = f && now < f.until, wob = on ? Math.sin((now - f.since) / 9) * 2 * (1 - (now - f.since) / 420) : 0;
      const m = c.createLinearGradient(x, 0, x + w, 0); m.addColorStop(0, '#8f8b86'); m.addColorStop(0.35, '#f1eee8'); m.addColorStop(1, '#a5a09a');
      c.fillStyle = 'rgba(0,0,0,.3)'; box(x + 3, line + 5, w, o.len, w / 2); c.fill();
      c.fillStyle = on ? f.color : waiting.has(k.midi) ? COLOR[k.thumb] : m; box(x + wob, line - 6, w, o.len + 6, w / 2); c.fill();
      const s = Math.min(22, w * 0.62), ty = line + o.len - Math.max(16, w * 0.6);
      if (w > 9) name(k, x + w / 2 + wob, ty, Math.max(9, s), '#1b1211');
      if (w > 16) text(prefs.letters ? String(k.num) : k.letter, x + w / 2 + wob, ty - s * 1.75, s * 0.86, '#4a2c1c');
    });
    // the bar that holds the keys: play when a note reaches it
    const bar = c.createLinearGradient(0, line - 8, 0, line + 6); bar.addColorStop(0, '#f6f3ee'); bar.addColorStop(1, '#8f8b86');
    c.fillStyle = bar; box(1, line - 8, W - 2, 14, 7); c.fill();
  }
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (playing) {
      const g = groups[at]; let next = time + dt * prefs.tempo;
      if (demo) {
        while (groups[at] && next >= groups[at][0].start) { for (const n of groups[at]) { n.done = true; S.mbira(n.midi, 0, 0.5 / Math.sqrt(groups[at].length)); glow(n.midi, COLOR[keys.find(k => k.midi === n.midi).thumb]); } at++; }
      } else if (g && prefs.wait) next = Math.min(next, g[0].start);
      else while (groups[at] && next > groups[at][0].start + 0.35) at++;
      time = next;
      if (at >= groups.length && time > end + 0.3) { start(false); say(demo ? 'That\'s how it goes. Your turn!' : hits + wrong ? 'Song done! ' + Math.round(100 * hits / (hits + wrong)) + '% right. Press Start to go again.' : 'Song done.'); if (demo) { setDemo(false); restart(); } }
    }
    draw(now); requestAnimationFrame(frame);
  }

  // ---------- thumbs ----------
  const fingers = new Map(); // pointer -> last key, so a slide across the keys plays each one
  function keyAt(e) { const r = cv.getBoundingClientRect(), x = e.clientX - r.left, i = cols.findIndex(o => x >= o.x && x < o.x + o.w); return { i, y: e.clientY - r.top }; }
  cv.addEventListener('pointerdown', e => { e.preventDefault(); S.wake(); const { i, y } = keyAt(e); if (i < 0 || y < line - 30) return; fingers.set(e.pointerId, i); pluck(keys[i].midi); });
  cv.addEventListener('pointermove', e => { if (!fingers.has(e.pointerId)) return; const { i } = keyAt(e); if (i >= 0 && i !== fingers.get(e.pointerId)) { fingers.set(e.pointerId, i); if (!playing) pluck(keys[i].midi); } });
  for (const t of ['pointerup', 'pointercancel']) addEventListener(t, e => fingers.delete(e.pointerId));
  cv.addEventListener('touchstart', e => e.preventDefault(), { passive: false });
  cv.addEventListener('contextmenu', e => e.preventDefault());
  // Computer keys: 1-7, with Shift for an octave up
  addEventListener('keydown', e => {
    if (e.repeat || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || document.querySelector('.sheet.open')) { if (e.key === 'Escape') shut(); return; }
    const m = e.code.match(/^Digit([1-7])$/); if (!m) return;
    const k = keys.find(q => q.num === Number(m[1]) && q.dots === (e.shiftKey ? 1 : 0)); if (k) { S.wake(); pluck(k.midi); }
  });

  // ---------- mic: play along, and the tuner ----------
  let mic = null, tuning = false; // { ctx, stream, timer, tracker }
  async function openMic() {
    if (mic) return true;
    let stream;
    try { stream = await window.FFMic.getStream(); } catch (e) { say(window.FFMic.explain(e), 6000); $('tuneSay').textContent = window.FFMic.explain(e); return false; }
    const ctx = new (window.AudioContext || window.webkitAudioContext)(); await ctx.resume();
    const an = ctx.createAnalyser(); an.fftSize = 4096; ctx.createMediaStreamSource(stream).connect(an);
    const buf = new Float32Array(an.fftSize), tracker = new MicTracker(), seen = [];
    const low = 440 * Math.pow(2, (keys.reduce((m, k) => Math.min(m, k.midi), 127) - 72) / 12);
    const timer = setInterval(() => {
      an.getFloatTimeDomainData(buf);
      let sum = 0; for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      const rms = Math.sqrt(sum / buf.length), gate = 0.006, half = ctx.sampleRate > 30000;
      const p = rms >= gate ? detectPitch(half ? halfRate(buf) : buf, half ? ctx.sampleRate / 2 : ctx.sampleRate, low, 1800) : null;
      const ok = p && p.clarity > 0.8;
      if (tuning) { showTune(ok ? 69 + 12 * Math.log2(p.freq / 440) : null, seen); return; }
      for (const e of tracker.step(rms, ok ? freqToMidi(p.freq) : null, gate)) if (e.type === 'on') pluck(e.midi, true);
    }, 40);
    mic = { ctx, stream, timer }; awake(true);
    return true;
  }
  function closeMic() { if (!mic) return; clearInterval(mic.timer); mic.stream.getTracks().forEach(t => t.stop()); mic.ctx.close().catch(() => {}); mic = null; $('mic').setAttribute('aria-pressed', 'false'); awake(playing); }
  $('mic').addEventListener('click', async () => {
    if (mic) { closeMic(); say(''); return; }
    if (await openMic()) { $('mic').setAttribute('aria-pressed', 'true'); setDemo(false); say('Listening. Pluck one key at a time.', 3500); }
  });
  function showTune(m, seen) {
    if (m === null) return;
    seen.push(m); if (seen.length > 5) seen.shift();
    const { key, cents } = Mbira.nearestKey(seen.slice().sort((a, b) => a - b)[Math.floor(seen.length / 2)], keys);
    if (Math.abs(cents) > 90) return;
    $('tuneNote').textContent = key.letter + ' ' + key.num + '•'.repeat(key.dots);
    $('needle').style.left = 50 + Math.max(-50, Math.min(50, cents)) + '%';
    const good = Math.abs(cents) <= 8;
    $('tuneSay').textContent = good ? 'In tune' : cents < 0 ? 'Low. Make the key a little shorter.' : 'High. Make the key a little longer.';
    $('tuneSay').style.color = good ? 'var(--good)' : '';
  }
  async function setTuner(on) {
    if (on) { start(false); closeMic(); tuning = true; if (!await openMic()) { tuning = false; return; } $('tuneSay').textContent = 'Listening…'; }
    else if (tuning) { tuning = false; closeMic(); $('tuneSay').textContent = 'Tap Start tuner'; $('tuneSay').style.color = ''; }
    $('tuneBtn').textContent = on ? 'Stop tuner' : 'Start tuner';
  }
  $('tuneBtn').addEventListener('click', () => setTuner(!tuning));
  window.FFMic.picker($('micPick'), async () => { if (tuning) { await setTuner(false); await setTuner(true); } else if (mic) { closeMic(); $('mic').click(); } });

  // ---------- buttons ----------
  function setDemo(v) { demo = v; $('demo').setAttribute('aria-pressed', String(v)); }
  $('play').addEventListener('click', () => { S.wake(); start(!playing); });
  $('restart').addEventListener('click', () => { restart(); say(''); });
  $('wait').addEventListener('click', () => { prefs.wait = !prefs.wait; save(); showPrefs(); });
  $('names').addEventListener('click', () => { prefs.letters = !prefs.letters; save(); showPrefs(); say(prefs.letters ? 'Showing letters' : 'Showing numbers', 1200); });
  $('demo').addEventListener('click', () => { S.wake(); if (demo) { setDemo(false); restart(); return; } closeMic(); restart(); setDemo(true); start(true); });
  const setTempo = v => { prefs.tempo = Math.max(0.25, Math.min(1.5, Math.round(v * 20) / 20)); save(); showPrefs(); };
  $('slower').addEventListener('click', () => setTempo(prefs.tempo - 0.05)); $('faster').addEventListener('click', () => setTempo(prefs.tempo + 0.05));
  function showPrefs() {
    $('wait').setAttribute('aria-pressed', String(prefs.wait)); $('tempo').textContent = Math.round(prefs.tempo * 100) + '%';
    $('names').textContent = prefs.letters ? 'ABC' : '123'; $('names').setAttribute('aria-label', prefs.letters ? 'Notes show letters. Tap for numbers.' : 'Notes show numbers. Tap for letters.');
    $('count').value = prefs.count; $('root').value = prefs.root; $('sound').checked = prefs.sound; S.setOn(prefs.sound);
  }
  for (const id of ['count', 'root']) $(id).addEventListener('change', () => { prefs[id] = Number($(id).value); save(); keys = Mbira.makeKeys(prefs.count, prefs.root); if (tuning) setTuner(false); openSong(song); });
  $('big').addEventListener('change', () => { prefs.big = $('big').checked; save(); layout(); });
  $('sound').addEventListener('change', () => { prefs.sound = $('sound').checked; save(); S.setOn(prefs.sound); });
  let lock = null;
  async function awake(on) {
    try {
      if (on && 'wakeLock' in navigator && !lock) { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); }
      else if (!on && lock) { await lock.release(); lock = null; }
    } catch (e) { lock = null; }
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'visible') start(false); });

  // ---------- sheets ----------
  function open(id) { start(false); document.querySelectorAll('.sheet').forEach(s => s.classList.toggle('open', s.id === id)); $(id).querySelector('[data-close]').focus(); }
  function shut() { document.querySelectorAll('.sheet').forEach(s => s.classList.remove('open')); setTuner(false); }
  document.querySelectorAll('.sheet').forEach(s => s.addEventListener('click', e => { if (e.target === s || e.target.hasAttribute('data-close')) shut(); }));
  $('songBtn').addEventListener('click', () => { $('songMsg').textContent = ''; drawSongs(); open('songSheet'); });
  $('moreBtn').addEventListener('click', () => open('moreSheet'));
  $('writeBtn').addEventListener('click', () => { if (editing) { wText.value = ''; $('wName').value = ''; } openWriter(null); });
  $('fileBtn').addEventListener('click', () => $('file').click());
  async function show(id) { await loadSongs(); const s = songs.find(q => q.id === id); if (s) openSong(s); }
  $('file').addEventListener('change', async e => {
    const files = [...e.target.files], bad = []; e.target.value = ''; let id = null;
    for (const f of files) {
      try { const data = await f.arrayBuffer(); parseMidi(data); id = (await L.add({ instrument: 'mbira', title: L.stemOf(f.name), fileName: f.name, ext: L.extOf(f.name) || 'mid', data })).song.id; }
      catch (x) { bad.push(f.name); }
    }
    if (id) await show(id);
    if (bad.length) { drawSongs(); $('songMsg').textContent = 'Couldn\'t open: ' + bad.join(', ') + '. This side reads MIDI files (.mid).'; } else if (id) shut();
  });
  // ---------- typing, pasting and converting notes ----------
  let editing = null, named = false; // the saved song being changed; whether the name was typed by hand
  const wText = $('wText'), bpm = () => Math.max(30, Math.min(240, Number($('wBpm').value) || 120));
  function openWriter(u) {
    editing = u || null; named = !!u;
    $('writeH').textContent = u ? 'Change this song' : 'Type or paste notes';
    if (u) { wText.value = new TextDecoder().decode(u.data); $('wName').value = u.title; $('wBpm').value = u.tempo || 120; }
    else if (!wText.value) $('wName').value = '';
    looked(); $('wMsg').textContent = ''; open('writeSheet');
  }
  const parts = () => (editing ? [{ title: '', text: wText.value }] : Mbira.splitSongs(wText.value));
  function looked() {
    const p = parts(), st = Mbira.style(wText.value), many = p.length > 1;
    $('toNum').disabled = st === 'none' || st === 'numbers'; $('toLet').disabled = st === 'none' || st === 'letters';
    $('wManyWrap').hidden = !many;
    if (many) $('wManyText').textContent = 'Save as ' + p.length + ' songs: ' + p.map(x => x.title).join(', ');
    $('wNameWrap').hidden = many && $('wMany').checked;
    if (!named) $('wName').value = p[0].title;
    $('wSave').textContent = editing ? 'Save changes' : many && $('wMany').checked ? 'Save ' + p.length + ' songs' : 'Save song';
  }
  wText.addEventListener('input', looked); $('wMany').addEventListener('change', looked);
  $('wName').addEventListener('input', () => { named = !!$('wName').value; });
  for (const [id, to] of [['toNum', 'numbers'], ['toLet', 'letters']]) $(id).addEventListener('click', () => { wText.value = Mbira.convert(wText.value, to, prefs.root); looked(); $('wMsg').textContent = ''; });
  $('wCopy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(wText.value); } catch (e) { wText.select(); try { document.execCommand('copy'); } catch (x) { /* it's selected, so it can be copied by hand */ } }
    $('wCopy').textContent = 'Copied'; setTimeout(() => { $('wCopy').textContent = 'Copy'; }, 1500);
  });
  function read(text) {
    const r = Mbira.readNotes(text, bpm(), prefs.root);
    $('wMsg').textContent = r.notes.length ? '' : 'No notes found yet. Try something like C C G G A A G or 1 1 5 5 6 6 5';
    return r.notes;
  }
  $('wTry').addEventListener('click', () => { S.wake(); for (const n of Mbira.fitSong(read(parts()[0].text), keys).notes.slice(0, 40)) S.mbira(n.midi, n.start + 0.05); });
  $('wSave').addEventListener('click', async () => {
    if (!read(wText.value).length) return;
    const enc = t => new TextEncoder().encode(t).buffer;
    try {
      let id = null;
      if (editing) id = (await L.update(editing.id, { title: $('wName').value.trim() || editing.title, tempo: bpm(), data: enc(wText.value) })).id;
      else {
        const p = parts(), many = p.length > 1 && $('wMany').checked;
        for (const x of many ? p.slice().reverse() : [{ title: $('wName').value.trim() || 'My song', text: wText.value.trim() }]) id = (await L.add({ instrument: 'mbira', title: x.title, tempo: bpm(), ext: 'txt', fileName: L.safeName(x.title) + '.txt', data: enc(x.text) })).song.id;
      }
      wText.value = ''; $('wName').value = ''; editing = null; named = false;
      await show(id); shut();
    } catch (x) { $('wMsg').textContent = 'That song couldn\'t be saved. This device may be out of room.'; }
  });

  window.fretfallMbira = { get now() { return { time, at, hits, wrong, playing, keys, play, groups, cols, line }; } }; // for the tests
  showPrefs();
  loadSongs().then(() => { openSong(songs.find(s => s.key === prefs.last) || songs.find(s => s.key === 'b:ode')); requestAnimationFrame(frame); });
}
