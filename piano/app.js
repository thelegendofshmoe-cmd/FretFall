// FretFall's Piano side, the page (from Keyfall). Uses core.js, the shared song library and the shared mic.

// ---------- Song list ----------
const L = window.FFLibrary;
let userSongs = [];   // this device's piano songs, from the shared library
async function loadUserSongs() {
  try { userSongs = (await L.all('piano')).sort((a, b) => a.added - b.added); }
  catch (e) { userSongs = []; info('This browser is not letting FretFall keep songs. Private windows often block it.', true); }
}
// Settings are kept for next time. The first time, they start from what Keyfall had (Keyfall's own copy is left alone).
const setting = (k, v) => { try { if (v === undefined) return localStorage.getItem('fretfall.piano.' + k) || localStorage.getItem('keyfall.' + k); localStorage.setItem('fretfall.piano.' + k, v); } catch (e) { return null; } };

const $ = id => document.getElementById(id);
const msg = $('msg');
const songSel = $('songSel'), partSel = $('partSel'), handSel = $('handSel'), keysSel = $('keysSel');
function fillSongList(selectId) {
  songSel.innerHTML = '';
  const g1 = document.createElement('optgroup'); g1.label = 'Starter songs';
  for (const b of BUILT_IN) g1.appendChild(new Option(b.name, 'b:' + b.id));
  songSel.appendChild(g1);
  if (userSongs.length) {
    const g2 = document.createElement('optgroup'); g2.label = 'Your MIDI files';
    for (const u of userSongs) g2.appendChild(new Option(u.title, 'u:' + u.id));
    songSel.appendChild(g2);
  }
  if (selectId) songSel.value = selectId;
}

// ---------- Player state ----------
let handReady = false; // One hand: five fingers are on the keys
const oneHandOn = () => $('oneHand').checked;
let current = null;          // song from builtInToSong / parseMidi
let play = { notes: [], low: 48, high: 84, moved: 0 };
let groups = [], songEnd = 0;
let tempo = 1.0, playing = false, songTime = -3; // seconds; starts early so notes fall in
let groupIdx = 0, hits = 0, wrong = 0;
const held = new Set(), flashes = new Map();
let lastFrame = performance.now();
let LOW = 48, HIGH = 84;
const isBlack = m => [1,3,6,8,10].includes(m % 12);

function info(text, warn) { const el = $('songInfo'); el.textContent = text; el.className = warn ? 'warn' : ''; }

function selectSong(value) {
  try {
    if (value.startsWith('b:')) current = builtInToSong(BUILT_IN.find(b => 'b:' + b.id === value));
    else {
      const u = userSongs.find(s => 'u:' + s.id === value);
      current = parseMidi(u.data); current.name = u.title;
      L.markOpened(u.id);
    }
  } catch (err) { info('Could not open that song: ' + err.message, true); return; }
  $('removeBtn').classList.toggle('hidden', !value.startsWith('u:'));
  $('saveMidBtn').classList.toggle('hidden', !value.startsWith('u:'));
  partSel.innerHTML = '';
  if (current.parts.length > 1) partSel.appendChild(new Option('All parts', '-1'));
  current.parts.forEach((pt, i) => {
    const lo = Math.min(...pt.notes.map(n => n.midi)), hi = Math.max(...pt.notes.map(n => n.midi));
    partSel.appendChild(new Option(`${pt.name} (${pt.notes.length} notes, ${noteName(lo)}-${noteName(hi)})`, String(i)));
  });
  $('partWrap').classList.toggle('hidden', current.parts.length < 2);
  rebuild();
}

function rebuild() {
  if (!current) return;
  play = oneHandOn() ? buildOneHand(current, Number(partSel.value || 0), handSel.value === 'L' ? 'L' : 'R') : buildPlay(current, Number(partSel.value || 0), handSel.value, keysSel.value);
  LOW = play.low; HIGH = play.high;
  groups = buildGroups(play.notes);
  const last = play.notes[play.notes.length - 1];
  songEnd = last ? Math.max(...play.notes.map(n => n.start + n.len)) : 0;
  layout();
  restart();
  if (!play.notes.length) { info('No notes for that hand in this part. Try Both or another part.', true); return; }
  const mins = Math.floor(songEnd / 60), secs = Math.round(songEnd % 60);
  let t = `${play.notes.length} notes, about ${mins}:${String(secs).padStart(2, '0')} at full speed. Keys ${noteName(LOW)} to ${noteName(HIGH)}.`;
  if (play.moved) t += ` ${play.moved} notes were outside your keys, so they moved up or down an octave.`;
  info(t, play.moved > 0);
}

function restart() {
  for (const n of play.notes) n.done = false;
  groupIdx = 0; hits = 0; wrong = 0;
  songTime = (play.notes.length ? play.notes[0].start : 0) - 3;
  playing = false; setPlayLabel(); keepAwake(false);
  handReady = false; setGate(null);
  updateStats();
}

const NAMES = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
const noteName = m => NAMES[m % 12] + (Math.floor(m / 12) - 1);

// ---------- Loading a MIDI file ----------
async function loadFiles(files) {
  const bad = [];
  let last = null, added = 0, had = 0;
  for (const file of files) {
    let buf, parsed;
    try { buf = await file.arrayBuffer(); parsed = parseMidi(buf); } // check it reads before saving
    catch (err) { bad.push(file.name); continue; }
    try {
      const r = await L.add({ instrument: 'piano', title: L.stemOf(file.name) || parsed.name || 'My song', fileName: file.name, ext: L.extOf(file.name) || 'mid', data: buf });
      last = r.song; if (r.added) added++; else had++;
    } catch (err) { info('There was no room to save ' + file.name + '.', true); return; }
  }
  if (last) await showSong(last.id);
  if (bad.length) info('Could not read: ' + bad.join(', ') + '. The piano side opens MIDI files (.mid).', true);
  else if (files.length > 1) info('Added ' + added + ' song' + (added === 1 ? '' : 's') + '.' + (had ? ' ' + had + ' already in your list.' : ''));
}
async function showSong(id) {
  await loadUserSongs();
  fillSongList('u:' + id);
  selectSong('u:' + id);
}

// ---------- Recording from the keyboard ----------
// Catches every note from the keyboard (all channels), from the first note until Stop.
let rec = null; // { events, t0, open: Map(key -> count) }
const recBtn = $('recBtn');
const REC_TIP = 'Recording starts with the first note. To catch one of the keyboard\'s own songs, turn on Song Out in its Function menu, then start the song on the keyboard. Press Stop when it ends.';
function recEvent(type, ch, midi, vel) {
  if (!rec) return;
  const now = performance.now();
  if (rec.t0 === null) { if (type !== 'on') return; rec.t0 = now; info('Recording... press Stop when you are done.'); }
  const key = ch * 128 + midi, open = rec.open.get(key) || 0;
  if (type === 'off') { if (!open) return; rec.open.set(key, open - 1); } else rec.open.set(key, open + 1);
  rec.events.push({ t: now - rec.t0, type, ch, midi, vel });
  if (now - rec.t0 > 30 * 60 * 1000) stopRec(); // 30 minute limit
}
function startRec() {
  rec = { events: [], t0: null, open: new Map() };
  recBtn.textContent = 'Stop'; recBtn.classList.add('on');
  if (playing) $('play').click();
  info(REC_TIP + (midiConnected ? '' : ' (No keyboard is connected yet: press Connect USB.)'));
}
async function stopRec() {
  const r = rec; rec = null;
  recBtn.textContent = 'Record'; recBtn.classList.remove('on');
  if (!r || !r.events.length) { info('Nothing was recorded. Press Record, then play or start a song on the keyboard.', true); return; }
  const end = performance.now() - r.t0;
  for (const [key, n] of r.open) for (let i = 0; i < n; i++) r.events.push({ t: end, type: 'off', ch: Math.floor(key / 128), midi: key % 128, vel: 0 });
  const d = new Date();
  const def = 'Recording ' + d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ' ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  let name = prompt('Name this recording', def);
  if (name === null || !name.trim()) name = def;
  try {
    const buf = writeMidi(r.events, name.trim());
    parseMidi(buf);
    const title = name.trim().slice(0, 200);
    const r2 = await L.add({ instrument: 'piano', title, fileName: L.safeName(title) + '.mid', ext: 'mid', data: buf });
    await showSong(r2.song.id);
  } catch (err) { info('Could not save the recording: ' + err.message, true); }
}
recBtn.onclick = () => rec ? stopRec() : startRec();

// Save a loaded or recorded song as a .mid file on this device
$('saveMidBtn').onclick = () => {
  const u = userSongs.find(s => 'u:' + s.id === songSel.value); if (!u) return;
  L.download(L.safeName(u.title) + '.' + (u.ext || 'mid'), u.data, 'audio/midi');
};
$('loadBtn').onclick = () => $('fileIn').click();
$('fileIn').onchange = e => { const fs = [...e.target.files]; e.target.value = ''; loadFiles(fs); };
$('removeBtn').onclick = async () => {
  const v = songSel.value; if (!v.startsWith('u:')) return;
  if (!confirm('Remove this song from FretFall? A copy you saved somewhere else stays.')) return;
  await L.remove(v.slice(2)); await loadUserSongs();
  fillSongList('b:' + BUILT_IN[0].id); selectSong(songSel.value);
};
// Drag and drop (computer)
const stage = $('stage'), dropHint = $('dropHint');
addEventListener('dragover', e => { e.preventDefault(); dropHint.style.display = 'flex'; });
addEventListener('dragleave', e => { if (e.target === document.documentElement || e.clientX <= 0) dropHint.style.display = 'none'; });
addEventListener('drop', e => { e.preventDefault(); dropHint.style.display = 'none'; loadFiles([...e.dataTransfer.files]); });

songSel.onchange = () => selectSong(songSel.value);
partSel.onchange = rebuild; handSel.onchange = rebuild;
// The Keys choice is kept for next time (set it once to match your keyboard)
{ const k = setting('keys'); if (k && [...keysSel.options].some(o => o.value === k)) keysSel.value = k; }
keysSel.onchange = () => { setting('keys', keysSel.value); rebuild(); };

// ---------- Input ----------
function noteOn(midi, fromMic) {
  held.add(midi);
  if (!playing) return;
  const group = groups[groupIdx];
  if (!group) return;
  // The mic can hear a note an octave off, so it only needs the right note name.
  let target = group.find(n => n.midi === midi && !n.done);
  if (!target && fromMic) target = group.find(n => n.midi % 12 === midi % 12 && !n.done);
  const atLine = songTime >= group[0].start - 0.25; // allow pressing a hair early
  if (target && atLine) {
    target.done = true; hits++;
    if (fromMic) for (const n of group) n.done = true; // the mic hears one note, so one note clears a chord
    flashes.set(target.midi, { color: getCss('--ok'), until: performance.now() + 250 });
    if (group.every(n => n.done)) groupIdx++;
  } else {
    wrong++;
    flashes.set(midi, { color: getCss('--bad'), until: performance.now() + 300 });
  }
  updateStats();
}
function noteOff(midi) { held.delete(midi); }

// USB keyboards (Chrome or Edge on Android, Windows, Mac and Linux; iPads and iPhones can't)
let midiConnected = false;
$('connect').onclick = async () => {
  const status = $('midiStatus');
  if (!navigator.requestMIDIAccess) { status.textContent = 'This browser can\'t connect a USB keyboard. Use the mic or tap the keys, or try Chrome on Android or a computer.'; return; }
  try {
    const access = await navigator.requestMIDIAccess();
    const hook = () => {
      const names = [];
      for (const input of access.inputs.values()) {
        names.push(input.name);
        input.onmidimessage = (e) => {
          const [st, note, vel] = e.data, cmd = st & 0xf0, ch = st & 0x0f;
          if (cmd === 0x90 && vel > 0) { recEvent('on', ch, note, vel); if (ch !== 9) noteOn(note); }
          else if (cmd === 0x80 || (cmd === 0x90 && vel === 0)) { recEvent('off', ch, note, 0); if (ch !== 9) noteOff(note); }
        };
      }
      status.textContent = names.length ? 'Connected: ' + names.join(', ') : 'No keyboard found. Plug it in, turn it on, then press Connect again.';
      status.className = names.length ? 'stat ok' : 'stat';
      midiConnected = names.length > 0;
    };
    access.onstatechange = hook; hook();
  } catch (err) { status.textContent = 'Your browser blocked the keyboard. Allow MIDI for this page, then try again.'; }
};

// ---------- Mic mode ----------
let mic = null; // { ctx, stream, an, timer, tracker }
const micBtn = $('micBtn'), micStatus = $('micStatus'), micSens = $('micSens');
{ const v = setting('micSens'); if (v && MIC_GATES[v]) micSens.value = v; }
micSens.onchange = () => { setting('micSens', micSens.value); };
async function startMic() {
  let stream;
  try { stream = await window.FFMic.getStream(); }
  catch (err) { micStatus.textContent = window.FFMic.explain(err); return; }
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  await ctx.resume();
  const src = ctx.createMediaStreamSource(stream), an = ctx.createAnalyser();
  an.fftSize = 4096; src.connect(an);
  const buf = new Float32Array(an.fftSize), tracker = new MicTracker();
  let heard = '';
  const timer = setInterval(() => {
    an.getFloatTimeDomainData(buf);
    let sum = 0; for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
    const rms = Math.sqrt(sum / buf.length), gate = MIC_GATES[micSens.value] || MIC_GATES.med;
    let midi = null;
    if (rms >= gate) {
      const small = ctx.sampleRate > 30000 ? halfRate(buf) : buf, rate = ctx.sampleRate > 30000 ? ctx.sampleRate / 2 : ctx.sampleRate;
      const p = detectPitch(small, rate);
      if (p && p.clarity > 0.8) { const m = freqToMidi(p.freq); if (m >= 21 && m <= 108) midi = m; }
    }
    for (const e of tracker.step(rms, midi, gate)) {
      if (e.type === 'on') { recEvent('on', 0, e.midi, 90); noteOn(e.midi, true); }
      else { recEvent('off', 0, e.midi, 0); noteOff(e.midi); }
    }
    const now = tracker.current !== null ? 'hearing ' + noteName(tracker.current) : (rms >= gate ? 'listening...' : 'listening (quiet)');
    if (now !== heard) { heard = now; micStatus.textContent = 'Mic on, ' + now; }
  }, 40);
  mic = { ctx, stream, timer, tracker };
  micBtn.textContent = 'Stop mic'; micBtn.classList.add('on');
  $('micSensWrap').classList.remove('hidden'); $('micPickWrap').classList.remove('hidden');
  micStatus.textContent = 'Mic on. Play one note at a time; it only needs the right note name.';
}
function stopMic() {
  if (!mic) return;
  clearInterval(mic.timer); mic.stream.getTracks().forEach(t => t.stop()); mic.ctx.close();
  if (mic.tracker.current !== null) noteOff(mic.tracker.current);
  mic = null; micBtn.textContent = 'Use mic'; micBtn.classList.remove('on');
  $('micSensWrap').classList.add('hidden'); $('micPickWrap').classList.add('hidden'); micStatus.textContent = '';
}
micBtn.onclick = () => mic ? stopMic() : startMic();
window.FFMic.picker($('micPick'), async () => { if (mic) { stopMic(); await startMic(); } });

// Computer keys for testing: A S D F G H J K = C4..C5 white keys
const keyMap = { a:60, s:62, d:64, f:65, g:67, h:69, j:71, k:72, w:61, e:63, t:66, y:68, u:70 };
addEventListener('keydown', e => { if (e.target.tagName === 'SELECT' || e.target.tagName === 'INPUT') return; const m = keyMap[e.key.toLowerCase()]; if (m && !e.repeat) { FFSound.wake(); if (!mic) FFSound.piano(m, 0, 0.8); recEvent('on', 0, m, 90); noteOn(m); } });
addEventListener('keyup',   e => { const m = keyMap[e.key.toLowerCase()]; if (m) { recEvent('off', 0, m, 0); noteOff(m); } });

// ---------- Controls ----------
// ---------- One hand: for playing on a phone's screen without two thumbs ----------
// It asks for the phone sideways, then for five fingers on the keys, then shows which finger plays each note.
// With a USB keyboard or the mic, the player is at a real piano, so it doesn't ask.
const coarse = matchMedia('(pointer: coarse)').matches, isPhone = coarse && Math.min(screen.width, screen.height) < 600;
$('oneHand').checked = (setting('oneHand') || (isPhone ? 'on' : 'off')) === 'on';
$('oneHand').onchange = () => { setting('oneHand', $('oneHand').checked ? 'on' : 'off'); rebuild(); };
$('tapSound').checked = (setting('tapSound') || 'on') === 'on';
$('tapSound').onchange = () => { setting('tapSound', $('tapSound').checked ? 'on' : 'off'); FFSound.setOn($('tapSound').checked); };
FFSound.setOn($('tapSound').checked);
let gate = null, gateTimer = 0, tapNext = 1; // gate: null, 'turn', 'five' (all at once) or 'order' (one by one)
function setGate(g) {
  gate = g; clearTimeout(gateTimer);
  if (!g) { document.body.classList.remove('gated'); return; }
  document.body.classList.add('gated');
  msg.style.display = 'flex';
  if (g === 'turn') msg.innerHTML = 'Turn your phone sideways<br><span class="stat">Then your whole hand fits on the keys.</span>';
  if (g === 'five') {
    msg.innerHTML = 'Lay your phone flat and put all five fingers on the keys<br><span class="stat">Thumb is 1, pinky is 5.</span>';
    gateTimer = setTimeout(() => setGate('order'), 9000); // some phones grab a five-finger touch for themselves
  }
  if (g === 'order') { tapNext = 1; msg.innerHTML = 'Tap each finger once: 1, 2, 3, 4, 5<br><span class="stat">Start with your thumb.</span>'; }
}
const startGate = () => setGate(isPhone && innerHeight > innerWidth ? 'turn' : (navigator.maxTouchPoints || 0) >= 5 ? 'five' : 'order');
function gatePress(midi) {
  if (gate === 'five' && fingersDown.size >= 5 && new Set(fingersDown.values()).size >= 4) passGate();
  else if (gate === 'order') { if (whiteNo(midi) === fingerKey(tapNext) && ++tapNext > 5) passGate(); }
}
function passGate() { setGate(null); handReady = true; $('play').onclick(); }
const fingerKey = f => { const home = play.notes[0] ? play.notes[0].home : 0; return handSel.value === 'L' ? home + 5 - f : home + f - 1; };
addEventListener('resize', () => { if (gate === 'turn' && innerWidth > innerHeight) startGate(); });

$('play').onclick = (e) => {
  if (!play.notes.length) return;
  if (gate) { setGate(null); msg.style.display = 'none'; return; }
  if (!playing && !handReady && oneHandOn() && coarse && !midiConnected && !mic) { startGate(); return; }
  playing = !playing; setPlayLabel();
  keepAwake(playing);
  msg.style.display = 'none'; lastFrame = performance.now();
};
$('restart').onclick = () => { restart(); msg.style.display = 'none'; };
const setTempo = v => { tempo = Math.min(1.5, Math.max(0.25, Math.round(v*100)/100)); $('tempoLabel').textContent = Math.round(tempo*100) + '%'; };
$('slower').onclick = () => setTempo(tempo - 0.05);
$('faster').onclick = () => setTempo(tempo + 0.05);
function setPlayLabel() { $('play').textContent = $('play2').textContent = playing ? 'Pause' : 'Start'; }
$('play2').onclick = () => $('play').onclick();
function updateStats() {
  $('miniStats').innerHTML = 'Right <b>' + hits + '</b> &middot; Wrong <b>' + wrong + '</b>';
  $('hits').textContent = hits;
  $('wrong').textContent = wrong;
  $('acc').textContent = (hits + wrong) ? Math.round(100*hits/(hits+wrong)) + '%' : '-';
}
const cssCache = {};
const getCss = v => cssCache[v] || (cssCache[v] = getComputedStyle(document.documentElement).getPropertyValue(v).trim());

// ---------- Drawing ----------
const cv = $('cv'), ctx = cv.getContext('2d');
let W = 0, H = 0, keyH = 0, lineY = 0, keyRects = new Map();
function layout() {
  const dpr = devicePixelRatio || 1, r = cv.getBoundingClientRect();
  W = r.width; H = r.height; cv.width = W*dpr; cv.height = H*dpr; ctx.setTransform(dpr,0,0,dpr,0,0);
  keyH = oneHandOn() ? Math.min(260, H * 0.46) : Math.min(140, H * 0.28); lineY = H - keyH;
  const whites = []; for (let m = LOW; m <= HIGH; m++) if (!isBlack(m)) whites.push(m);
  const ww = W / whites.length; keyRects = new Map();
  $('rotateHint').classList.toggle('wide', ww < 16);
  whites.forEach((m, i) => keyRects.set(m, { x: i*ww, w: ww, black: false }));
  for (let m = LOW; m <= HIGH; m++) if (isBlack(m)) {
    const left = keyRects.get(m-1);
    if (left) keyRects.set(m, { x: left.x + ww*0.65, w: ww*0.7, black: true });
  }
}
addEventListener('resize', layout);
if (window.ResizeObserver) new ResizeObserver(() => layout()).observe($('stage'));

// Tap on-screen keys (several fingers at once is fine)
const fingersDown = new Map(); // pointer -> key
cv.addEventListener('pointerdown', e => {
  const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  if (y < lineY) return;
  let hit = null;
  for (const [m, k] of keyRects) if (k.black && y < lineY + keyH*0.62 && x >= k.x && x <= k.x + k.w) hit = m;
  if (hit === null) for (const [m, k] of keyRects) if (!k.black && x >= k.x && x <= k.x + k.w) hit = m;
  if (hit === null) return;
  e.preventDefault();
  FFSound.wake();
  if (!mic && gate !== 'five') FFSound.piano(hit, 0, 0.8); // quiet with the mic on, so it doesn't hear itself
  fingersDown.set(e.pointerId, hit);
  recEvent('on', 0, hit, 90); noteOn(hit);
  if (gate) gatePress(hit);
});
for (const t of ['pointerup', 'pointercancel']) addEventListener(t, e => {
  const m = fingersDown.get(e.pointerId); if (m === undefined) return;
  fingersDown.delete(e.pointerId);
  recEvent('off', 0, m, 0); if (![...fingersDown.values()].includes(m)) noteOff(m);
});
cv.addEventListener('touchstart', e => e.preventDefault(), { passive: false });

function frame(now) {
  const dt = Math.min(0.1, (now - lastFrame) / 1000); lastFrame = now;
  const waitOn = $('waitMode').checked;
  let group = groups[groupIdx];
  if (playing) {
    let next = songTime + dt * tempo;
    if (waitOn && group && next >= group[0].start) next = group[0].start;   // freeze at the key
    if (!waitOn) while (group && next > group[0].start + 0.3) { groupIdx++; group = groups[groupIdx]; } // play-along: move on
    songTime = next;
    if (!group && songTime >= songEnd) {
      playing = false; setPlayLabel(); keepAwake(false);
      msg.innerHTML = 'Song done! Accuracy ' + $('acc').textContent + '<br><span class="stat">Press Restart to go again.</span>'; msg.style.display = 'flex';
    }
  }
  const pxPerSec = Math.max(80, lineY / 3.5);
  ctx.clearRect(0, 0, W, H);

  // lane guides at each C
  ctx.strokeStyle = 'rgba(255,255,255,0.05)';
  for (const [m, k] of keyRects) if (!k.black && m % 12 === 0) { ctx.beginPath(); ctx.moveTo(k.x, 0); ctx.lineTo(k.x, lineY); ctx.stroke(); }

  // falling notes (only those on screen)
  const waitingMidis = new Set(group && songTime >= group[0].start - 0.01 ? group.filter(n => !n.done).map(n => n.midi) : []);
  const viewEnd = songTime + lineY / pxPerSec + 0.1;
  for (const n of play.notes) {
    if (n.start > viewEnd) break;
    if (n.start + n.len < songTime - 0.5) continue;
    const k = keyRects.get(n.midi); if (!k) continue;
    const bottom = lineY - (n.start - songTime) * pxPerSec;
    const top = bottom - Math.max(n.len * pxPerSec, 8);
    if (bottom < 0 || top > lineY) continue;
    ctx.globalAlpha = n.done ? 0.25 : 1;
    ctx.fillStyle = n.hand === 'L' ? getCss('--lh') : getCss('--rh');
    roundRect(k.x + 2, top, k.w - 4, Math.min(bottom, lineY) - top - 2, 6); ctx.fill();
    if (n.finger && !n.done) {
      const h = Math.min(bottom, lineY) - top - 2, small = h < 22, s = small ? 18 : Math.min(30, k.w * 0.5, h * 0.8);
      const x = k.x + k.w / 2, y = small ? top + h / 2 : Math.min(bottom, lineY) - 4 - s * 0.55, t = (n.shift ? '\u2194 ' : '') + n.finger; // the arrow means: move your hand
      ctx.font = '800 ' + s + 'px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      if (small) { ctx.lineWidth = 5; ctx.lineJoin = 'round'; ctx.strokeStyle = '#0f1220'; ctx.strokeText(t, x, y); }
      ctx.fillStyle = small ? '#fff' : '#0f1220'; ctx.fillText(t, x, y);
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    }
    ctx.globalAlpha = 1;
  }
  ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(0, lineY - 2, W, 2);

  // keyboard
  const t = performance.now();
  const waitHand = new Map(); if (group) for (const n of group) if (!n.done) waitHand.set(n.midi, n.hand);
  const drawKey = (m, k) => {
    const h = k.black ? keyH * 0.62 : keyH;
    let fill = k.black ? '#111' : '#f4f4f4';
    if (waitingMidis.has(m)) fill = waitHand.get(m) === 'L' ? getCss('--lh') : getCss('--rh');
    if (held.has(m)) fill = k.black ? '#555' : '#cfd8dc';
    const f = flashes.get(m); if (f && f.until > t) fill = f.color;
    ctx.fillStyle = fill; ctx.fillRect(k.x + (k.black ? 0 : 1), lineY, k.w - (k.black ? 0 : 2), h);
    if (!k.black && m % 12 === 0 && k.w >= 14) { ctx.fillStyle = '#666'; ctx.font = '11px system-ui'; ctx.fillText('C' + (m/12 - 1), k.x + 3, lineY + keyH - 8); }
  };
  for (const [m, k] of keyRects) if (!k.black) drawKey(m, k);
  for (const [m, k] of keyRects) if (k.black) drawKey(m, k);
  // One hand: where each finger goes
  if (oneHandOn() && play.notes.length) {
    const next = group ? group[0] : play.notes[0], home = next.home;
    for (let f = 1; f <= 5; f++) {
      const w = handSel.value === 'L' ? home + 5 - f : home + f - 1, k = keyRects.get(whiteMidi(w)); if (!k) continue;
      const on = gate === 'five' ? [...fingersDown.values()].some(m => whiteNo(m) === w) : gate === 'order' && f < tapNext, r = Math.min(26, k.w * 0.3), y = lineY + keyH * 0.8;
      ctx.beginPath(); ctx.arc(k.x + k.w / 2, y, r, 0, 7);
      ctx.fillStyle = on ? getCss('--ok') : gate ? getCss('--rh') : 'rgba(15,18,32,0.12)'; ctx.fill();
      ctx.fillStyle = '#0f1220'; ctx.font = '700 ' + r + 'px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(f, k.x + k.w / 2, y + 1);
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    }
  }

  requestAnimationFrame(frame);
}
function roundRect(x, y, w, h, r) { if (h <= 0) return; r = Math.min(r, h/2, w/2); ctx.beginPath(); ctx.moveTo(x+r, y); ctx.arcTo(x+w, y, x+w, y+h, r); ctx.arcTo(x+w, y+h, x, y+h, r); ctx.arcTo(x, y+h, x, y, r); ctx.arcTo(x, y, x+w, y, r); ctx.closePath(); }

// ---------- Settings show/hide ----------
const hdr = $('hdr');
function setSetup(show) { hdr.classList.toggle('compact', !show); $('setupBtn').innerHTML = show ? 'Settings &#9652;' : 'Settings &#9662;'; }
$('setupBtn').onclick = () => setSetup(hdr.classList.contains('compact'));
setSetup(true);

// ---------- Sideways phone: play view ----------
// A phone (touch screen) turned sideways shows only the notes, the keys and Start/Pause.
// Turn it upright to get the full menu back; a song keeps going through the turn.
// Computers keep the full menu. Adding ?playview to the address forces it (for testing).
const playMq = matchMedia('(orientation: landscape) and (max-height: 520px) and (pointer: coarse)');
const forcePlayView = /[?&]playview/.test(location.search);
function applyView() { document.body.classList.toggle('playview', forcePlayView || playMq.matches); layout(); }
if (playMq.addEventListener) playMq.addEventListener('change', applyView); else if (playMq.addListener) playMq.addListener(applyView);
applyView();

// ---------- Keep the screen on while a song is playing ----------
var wakeLock = null; // var: restart() may call keepAwake before this line runs
async function keepAwake(on) {
  try {
    if (on && 'wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); }
    else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch (e) { wakeLock = null; }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && playing) keepAwake(true); });

// ---------- Install as an app ----------
window.FFApp.onInstallable(ok => $('installBtn').classList.toggle('hidden', !ok));
$('installBtn').onclick = () => window.FFApp.install();
if (!window.FFApp.hasUsbKeys) $('midiStatus').textContent = 'USB keyboards need Chrome on Android or a computer';

fillSongList('b:' + BUILT_IN[0].id);
selectSong(songSel.value);
updateStats(); requestAnimationFrame(frame);
loadUserSongs().then(() => fillSongList(songSel.value));
