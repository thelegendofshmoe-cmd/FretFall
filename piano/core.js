// FretFall's Piano side, the thinking part (from Keyfall): starter songs, reading MIDI files,
// building what falls, and hearing notes. No page access in here, so it can be tested on its own.

// ---------- Built-in songs (public domain melodies only) ----------
// Each song is a list of notes: { midi, beat, len, hand }. C4 (middle C) = 60.
// seq() lays notes end to end; null is a rest.
function seq(list, startBeat, hand) {
  const out = []; let t = startBeat;
  for (const [m, len] of list) { if (m !== null) out.push({ midi: m, beat: t, len, hand }); t += len; }
  return out;
}
const q = (notes, len) => notes.map(m => [m, len]); // same length for a run of notes

const BUILT_IN = [
  { id: 'ode', name: 'Ode to Joy (Beethoven)', bpm: 90, notes: seq([
      ...q([64,64,65,67, 67,65,64,62, 60,60,62,64], 1), [64,1.5],[62,0.5],[62,2],
      ...q([64,64,65,67, 67,65,64,62, 60,60,62,64], 1), [62,1.5],[60,0.5],[60,2],
    ], 0, 'R') },
  { id: 'twinkle', name: 'Twinkle Twinkle Little Star', bpm: 90, notes: seq([
      ...q([60,60,67,67,69,69],1),[67,2], ...q([65,65,64,64,62,62],1),[60,2],
      ...q([67,67,65,65,64,64],1),[62,2], ...q([67,67,65,65,64,64],1),[62,2],
      ...q([60,60,67,67,69,69],1),[67,2], ...q([65,65,64,64,62,62],1),[60,2],
    ], 0, 'R') },
  { id: 'jingle', name: 'Jingle Bells (chorus)', bpm: 100, notes: seq([
      [64,1],[64,1],[64,2], [64,1],[64,1],[64,2], [64,1],[67,1],[60,1.5],[62,0.5],[64,4],
      [65,1],[65,1],[65,1.5],[65,0.5], [65,1],[64,1],[64,1],[64,0.5],[64,0.5],
      [64,1],[62,1],[62,1],[64,1], [62,2],[67,2],
      [64,1],[64,1],[64,2], [64,1],[64,1],[64,2], [64,1],[67,1],[60,1.5],[62,0.5],[64,4],
      [65,1],[65,1],[65,1.5],[65,0.5], [65,1],[64,1],[64,1],[64,0.5],[64,0.5],
      [67,1],[67,1],[65,1],[62,1], [60,4],
    ], 0, 'R') },
  // Für Elise opening theme. One beat = an eighth note; a sixteenth = 0.5.
  { id: 'elise', name: 'Für Elise, opening (Beethoven)', bpm: 120, notes: [
      ...seq([
        [76,.5],[75,.5],                                   // pickup
        [76,.5],[75,.5],[76,.5],[71,.5],[74,.5],[72,.5],   // bar 1
        [69,1],[null,.5],[60,.5],[64,.5],[69,.5],          // bar 2
        [71,1],[null,.5],[64,.5],[68,.5],[71,.5],          // bar 3
        [72,1],[null,.5],[64,.5],[76,.5],[75,.5],          // bar 4
        [76,.5],[75,.5],[76,.5],[71,.5],[74,.5],[72,.5],   // bar 5
        [69,1],[null,.5],[60,.5],[64,.5],[69,.5],          // bar 6
        [71,1],[null,.5],[64,.5],[72,.5],[71,.5],          // bar 7
        [69,2],                                            // bar 8
      ], 0, 'R'),
      ...seq(q([45,52,57],.5), 4, 'L'),  ...seq(q([40,52,56],.5), 7, 'L'),
      ...seq(q([45,52,57],.5), 10, 'L'), ...seq(q([45,52,57],.5), 16, 'L'),
      ...seq(q([40,52,56],.5), 19, 'L'), ...seq(q([45,52,57],.5), 22, 'L'),
    ] },
  // Grieg, 1875. Creeps up from low notes; made for speeding up.
  { id: 'mountain', name: 'In the Hall of the Mountain King (Grieg)', bpm: 138, notes: (() => {
      const low = [...q([59,61,62,64,66,62],.5),[66,1], [65,.5],[61,.5],[65,1],[64,.5],[60,.5],[64,1], ...q([59,61,62,64,66,62,66,71,69,66,62,66],.5),[69,2]];
      const high = [...q([66,68,70,71,73,70],.5),[73,1], [74,.5],[70,.5],[74,1],[73,.5],[70,.5],[73,1], ...q([66,68,70,71,73,70],.5),[73,1], [74,.5],[70,.5],[74,1],[73,2]];
      return seq([...low, ...high, ...low], 0, 'R');
    })() },
  // Offenbach, 1858
  { id: 'cancan', name: 'Can-can (Offenbach)', bpm: 132, notes: seq([
      [60,2], ...q([62,65,64,62],.5), [67,1],[67,1], ...q([67,69,64,65],.5), [62,1],[62,1], ...q([62,65,64,62],.5), ...q([60,72,71,69,67,65,64,62],.5),
      [60,2], ...q([62,65,64,62],.5), [67,1],[67,1], ...q([67,69,64,65],.5), [62,1],[62,1], ...q([62,65,64,62],.5), ...q([60,67,62,64],.5), [60,2],
    ], 0, 'R') },
  // Mozart, about 1783. Fast runs.
  { id: 'turkish', name: 'Turkish March, opening (Mozart)', bpm: 88, notes: (() => {
      const once = [...q([71,69,68,69],.25),[72,.5],[null,.5], ...q([74,72,71,72],.25),[76,.5],[null,.5], ...q([77,76,75,76,83,81,80,81,83,81,80,81],.25),
        [84,1],[81,.5],[84,.5], ...q([83,81,79,81,83,81,79,81,83,81,79,78],.5), [76,1],[null,1]];
      return seq([...once, ...once], 0, 'R');
    })() },
];

// Turn a built-in song into the shape the player uses (times in seconds, one "part").
function builtInToSong(b) {
  const spb = 60 / b.bpm;
  return { name: b.name, parts: [{ name: 'Melody', notes: b.notes.map(n => ({ midi: n.midi, start: n.beat * spb, len: n.len * spb, hand: n.hand })) }], presetHands: true };
}

// ---------- Standard MIDI file reader (.mid / .midi) ----------
// Returns { name, parts:[{name, notes:[{midi,start,len,channel}]}] }, times in seconds.
// With drums = true it returns { name, hits: [{midi, start}] } from the drum channel instead.
function parseMidi(buf, drums) {
  let bytes = new Uint8Array(buf);
  // Find "MThd" (also handles .rmi files that wrap a MIDI file)
  let off = -1;
  for (let i = 0; i + 4 <= Math.min(bytes.length, 4096); i++) {
    if (bytes[i] === 0x4D && bytes[i+1] === 0x54 && bytes[i+2] === 0x68 && bytes[i+3] === 0x64) { off = i; break; }
  }
  if (off < 0) throw new Error('This does not look like a MIDI file.');
  bytes = bytes.subarray(off);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let p = 0;
  const str4 = at => String.fromCharCode(bytes[at], bytes[at+1], bytes[at+2], bytes[at+3]);
  const hdrLen = dv.getUint32(4);
  const format = dv.getUint16(8), nTracks = dv.getUint16(10), division = dv.getUint16(12);
  p = 8 + hdrLen;
  let ppq = 480, smpteTicksPerSec = 0;
  if (division & 0x8000) {
    const fps = 256 - (division >> 8); // stored as a negative byte
    smpteTicksPerSec = (fps === 29 ? 29.97 : fps) * (division & 0xff);
  } else ppq = division || 480;

  const tempos = [];     // {tick, usPerQ}
  const tracks = [];     // {name, notes:[{midi, startTick, endTick, channel}], channels:Set}
  let songTitle = '';
  for (let t = 0; t < nTracks && p + 8 <= bytes.length; t++) {
    const id = str4(p), len = dv.getUint32(p + 4); p += 8;
    const end = Math.min(bytes.length, p + len);
    if (id !== 'MTrk') { p = end; t--; continue; } // skip unknown chunks
    const tr = { name: '', notes: [], channels: new Set(), instrument: -1 };
    const open = new Map(); // key: channel*128+midi -> stack of {startTick, vel}
    let tick = 0, running = 0;
    const readVar = () => { let v = 0, b; do { b = bytes[p++]; v = (v << 7) | (b & 0x7f); } while (b & 0x80 && p < end); return v; };
    while (p < end) {
      tick += readVar();
      let st = bytes[p];
      if (st & 0x80) { p++; if (st < 0xF0) running = st; }
      else { st = running; if (!st) { p++; continue; } } // running status (data byte comes first)
      if (st === 0xFF) {
        const type = bytes[p++], l = readVar(), data = bytes.subarray(p, p + l); p += l;
        if (type === 0x51 && l >= 3) tempos.push({ tick, usPerQ: (data[0] << 16) | (data[1] << 8) | data[2] });
        else if (type === 0x03 || type === 0x04) { const s = new TextDecoder('latin1').decode(data).trim(); if (type === 0x03 && !tr.name) tr.name = s; }
        else if (type === 0x2F) break;
      } else if (st === 0xF0 || st === 0xF7) {
        const l = readVar(); p += l;
      } else {
        const cmd = st & 0xF0, ch = st & 0x0F;
        const d1 = bytes[p++], d2 = (cmd === 0xC0 || cmd === 0xD0) ? 0 : bytes[p++];
        if (cmd === 0xC0) { if (tr.instrument < 0) tr.instrument = d1; }
        const key = ch * 128 + d1;
        if (cmd === 0x90 && d2 > 0) {
          if (!open.has(key)) open.set(key, []);
          open.get(key).push(tick);
        } else if (cmd === 0x80 || (cmd === 0x90 && d2 === 0)) {
          const stack = open.get(key);
          if (stack && stack.length) { const s = stack.shift(); tr.notes.push({ midi: d1, startTick: s, endTick: tick, channel: ch }); tr.channels.add(ch); }
        }
      }
    }
    for (const [key, stack] of open) for (const s of stack) { tr.notes.push({ midi: key % 128, startTick: s, endTick: Math.max(s + ppq / 2, tick), channel: Math.floor(key / 128) }); tr.channels.add(Math.floor(key / 128)); }
    p = end;
    if (t === 0 && format === 1 && !tr.notes.length && tr.name) songTitle = tr.name;
    tracks.push(tr);
  }

  // Ticks to seconds, following tempo changes
  tempos.sort((a, b) => a.tick - b.tick);
  const map = []; let sec = 0, lastTick = 0, us = 500000;
  for (const tp of tempos) { sec += (tp.tick - lastTick) / ppq * us / 1e6; map.push({ tick: tp.tick, sec, us: tp.usPerQ }); lastTick = tp.tick; us = tp.usPerQ; }
  const toSec = tick => {
    if (smpteTicksPerSec) return tick / smpteTicksPerSec;
    let base = { tick: 0, sec: 0, us: 500000 };
    for (const m of map) { if (m.tick <= tick) base = m; else break; }
    return base.sec + (tick - base.tick) / ppq * base.us / 1e6;
  };

  if (drums) {
    const hits = tracks.flatMap(tr => tr.notes.filter(n => n.channel === 9).map(n => ({ midi: n.midi, start: toSec(n.startTick) }))).sort((a, b) => a.start - b.start);
    if (!hits.length) throw new Error('No drums found in this MIDI file.');
    return { name: songTitle, hits };
  }

  // Make parts: one per track; a lone track with several channels is split by channel.
  // Channel 10 (drums) is left out.
  const withNotes = tracks.map((tr, i) => ({ tr, i })).filter(x => x.tr.notes.some(n => n.channel !== 9));
  const parts = [];
  const mk = (name, notes) => {
    const ns = notes.filter(n => n.channel !== 9).map(n => ({ midi: n.midi, start: toSec(n.startTick), len: Math.max(0.05, toSec(n.endTick) - toSec(n.startTick)), channel: n.channel }));
    ns.sort((a, b) => a.start - b.start || a.midi - b.midi);
    if (ns.length) parts.push({ name, notes: ns });
  };
  if (withNotes.length === 1 && withNotes[0].tr.channels.size > 1) {
    const tr = withNotes[0].tr;
    for (const ch of [...tr.channels].sort((a,b)=>a-b)) if (ch !== 9) mk((tr.name ? tr.name + ' ' : '') + 'channel ' + (ch + 1), tr.notes.filter(n => n.channel === ch));
  } else {
    for (const { tr, i } of withNotes) mk(tr.name || ('Track ' + (i + 1)), tr.notes);
  }
  if (!parts.length) throw new Error('No piano notes found in this MIDI file.');
  return { name: songTitle, parts };
}

// ---------- Build what the player plays ----------
// partIdx: -1 = all parts. hands: 'both' | 'R' | 'L'. keys: 'auto' or a key count.
const KEY_RANGES = { 25:[48,72], 37:[48,84], 49:[36,84], 61:[36,96], 76:[28,103], 88:[21,108] };
function buildPlay(song, partIdx, hands, keys) {
  const chosen = partIdx < 0 ? song.parts : [song.parts[partIdx]];
  let notes = [];
  if (song.presetHands) {
    for (const pt of chosen) for (const n of pt.notes) notes.push({ ...n });
  } else if (song.parts.length === 2) {
    // Two parts (usually right hand + left hand staves): the higher one is the right hand
    const avg = pt => pt.notes.reduce((s, n) => s + n.midi, 0) / pt.notes.length;
    const rIdx = avg(song.parts[0]) >= avg(song.parts[1]) ? 0 : 1;
    song.parts.forEach((pt, i) => { if (partIdx < 0 || partIdx === i) for (const n of pt.notes) notes.push({ ...n, hand: i === rIdx ? 'R' : 'L' }); });
  } else {
    // One part or many: split at middle C
    for (const pt of chosen) for (const n of pt.notes) notes.push({ ...n, hand: n.midi >= 60 ? 'R' : 'L' });
  }
  if (hands === 'R' || hands === 'L') notes = notes.filter(n => n.hand === hands);

  // Keyboard range
  let low, high, moved = 0;
  const minM = notes.length ? Math.min(...notes.map(n => n.midi)) : 60, maxM = notes.length ? Math.max(...notes.map(n => n.midi)) : 72;
  if (!KEY_RANGES[keys]) {
    low = Math.max(21, Math.floor(minM / 12) * 12); high = Math.min(108, Math.ceil((maxM + 1) / 12) * 12);
    while (high - low < 24) { if (low > 21) low = Math.max(21, low - 12); if (high - low < 24 && high < 108) high = Math.min(108, high + 12); if (low === 21 && high === 108) break; }
  } else { [low, high] = KEY_RANGES[keys]; }
  // Notes the keyboard can't show are moved by whole octaves (same note name) to fit
  for (const n of notes) {
    let m = n.midi;
    while (m < low) m += 12;
    while (m > high) m -= 12;
    if (m < low) m = low; // only possible on a range smaller than an octave
    if (m !== n.midi) { n.orig = n.midi; n.midi = m; moved++; }
  }
  // Same key twice at the same moment (e.g. after moving octaves) only needs one press
  notes.sort((a, b) => a.start - b.start || a.midi - b.midi);
  const kept = [];
  for (const n of notes) {
    const dup = kept.slice(-12).some(k => k.midi === n.midi && Math.abs(k.start - n.start) < 0.06);
    if (!dup) kept.push(n);
  }
  for (const n of kept) n.done = false;
  return { notes: kept, low, high, moved };
}

// ---------- One hand: the tune only, few big keys, and which finger plays each note ----------
const whiteNo = m => 7 * Math.floor(m / 12) + [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6][m % 12]; // counts white keys; a black key shares its left neighbor's
const whiteMidi = w => 12 * Math.floor(w / 7) + [0, 2, 4, 5, 7, 9, 11][w % 7];
const HAND_KEYS = 8; // at most this many white keys on screen, so they stay big
function buildOneHand(song, partIdx, hand) {
  // One note at a time: the top one of each chord
  const groups = buildGroups(buildPlay(song, partIdx, hand, '88').notes);
  const notes = groups.map(g => ({ ...g[g.length - 1], orig: undefined, done: false }));
  if (!notes.length) return { notes, low: 60, high: 67, moved: 0 };
  // Pick the stretch of keys that holds the most notes; the rest move by octaves
  const ws = notes.map(n => whiteNo(n.midi)), min = Math.min(...ws), max = Math.max(...ws);
  const count = Math.max(5, Math.min(HAND_KEYS, max - min + 1));
  let low = min, best = -1;
  for (let w = min; w <= Math.max(min, max - count + 1); w++) { const hit = ws.filter(x => x >= w && x < w + count).length; if (hit > best) { best = hit; low = w; } }
  let moved = 0;
  for (const n of notes) {
    const was = n.midi;
    while (whiteNo(n.midi) < low) n.midi += 12;
    while (whiteNo(n.midi) >= low + count) n.midi -= 12;
    if (whiteNo(n.midi) < low) n.midi += 12; // fits neither way when fewer than 8 keys show: keep it just outside, then clamp
    if (whiteNo(n.midi) >= low + count) n.midi = whiteMidi(low + count - 1);
    if (n.midi !== was) moved++;
  }
  // Fingers: the hand covers five white keys and only shifts when a note is out of reach
  let at = null;
  notes.forEach((n, i) => {
    const w = whiteNo(n.midi);
    if (at === null || w < at || w > at + 4) {
      // Look ahead for a place that covers the most notes from here
      let a = w, far = -1;
      for (let s = Math.max(low, w - 4); s <= Math.min(w, low + count - 5); s++) { let k = i; while (k < notes.length && whiteNo(notes[k].midi) >= s && whiteNo(notes[k].midi) <= s + 4) k++; if (k > far) { far = k; a = s; } }
      n.shift = at !== null; at = a;
    }
    n.finger = hand === 'L' ? 5 - (w - at) : w - at + 1;
    n.home = at;
  });
  return { notes, low: whiteMidi(low), high: whiteMidi(low + count - 1), moved };
}

// Notes that start within 60 ms of each other are one chord: wait mode asks for all of them.
function buildGroups(notes) {
  const groups = [];
  for (const n of notes) {
    const g = groups[groups.length - 1];
    if (g && n.start - g[0].start < 0.06) g.push(n); else groups.push([n]);
  }
  return groups;
}
// ---------- Hearing notes through the microphone ----------
// detectPitch: YIN method on a short stretch of sound. Returns { freq, clarity } or null.
function detectPitch(buf, sr, minF = 55, maxF = 2200) {
  const n = buf.length;
  const tauMin = Math.max(2, Math.floor(sr / maxF)), tauMax = Math.min(Math.floor(sr / minF), Math.floor(n / 2));
  const W = n - tauMax, d = new Float32Array(tauMax + 1);
  for (let tau = 1; tau <= tauMax; tau++) {
    let sum = 0;
    for (let i = 0; i < W; i++) { const x = buf[i] - buf[i + tau]; sum += x * x; }
    d[tau] = sum;
  }
  d[0] = 1; let run = 0;
  for (let tau = 1; tau <= tauMax; tau++) { run += d[tau]; d[tau] = run ? d[tau] * tau / run : 1; }
  let tau = -1;
  for (let t = tauMin; t <= tauMax; t++) {
    if (d[t] < 0.15) { while (t + 1 <= tauMax && d[t + 1] < d[t]) t++; tau = t; break; }
  }
  if (tau < 0) { // no clear dip: take the deepest one if it is fairly clear
    let best = tauMin; for (let t = tauMin; t <= tauMax; t++) if (d[t] < d[best]) best = t;
    if (d[best] > 0.3) return null; tau = best;
  }
  const a = d[tau - 1], b = d[tau], c = tau < tauMax ? d[tau + 1] : b, den = a - 2 * b + c;
  const better = den ? tau + 0.5 * (a - c) / den : tau;
  return { freq: sr / better, clarity: 1 - b };
}
const freqToMidi = f => Math.round(69 + 12 * Math.log2(f / 440));
// Turns a stream of "how loud, which note" readings into note presses.
// A new press comes when the note changes, or when the sound jumps up again (the same key struck twice).
// Octave slips (E4 heard as E5 while it rings) don't count as a new press.
class MicTracker {
  constructor() { this.env = 0; this.prev = null; this.stable = 0; this.current = null; this.armed = true; this.cool = 0; }
  step(rms, midi, gate) {
    const ev = [];
    if (this.cool > 0) this.cool--; // the sound keeps rising for a few readings after a strike: don't count it twice
    else if (rms > gate && rms > this.env * 1.3) { this.armed = true; this.stable = 0; this.prev = null; } // a fresh strike: read its note anew
    this.env = Math.max(rms, this.env * 0.8);
    if (rms < gate || midi === null) {
      this.stable = 0; this.prev = null;
      if (rms < gate * 0.7 && this.current !== null) { ev.push({ type: 'off', midi: this.current }); this.current = null; this.armed = true; }
      return ev;
    }
    if (midi === this.prev) this.stable++; else { this.prev = midi; this.stable = 1; }
    const sameName = this.current !== null && midi % 12 === this.current % 12;
    if (this.stable >= 2 && ((!sameName && midi !== this.current) || this.armed)) {
      if (this.current !== null) ev.push({ type: 'off', midi: this.current });
      ev.push({ type: 'on', midi }); this.current = midi; this.armed = false; this.cool = 3;
    }
    return ev;
  }
}
const MIC_GATES = { high: 0.004, med: 0.01, low: 0.025 };
// Shrinks a stretch of sound to half its sample rate (keeps the work small on phones)
function halfRate(buf) { const out = new Float32Array(buf.length >> 1); for (let i = 0; i < out.length; i++) out[i] = (buf[2 * i] + buf[2 * i + 1]) * 0.5; return out; }

// ---------- Write a MIDI file from recorded notes ----------
// events: [{t (ms from the first note), type:'on'|'off', ch, midi, vel}]. One track per channel, 120 bpm.
function writeMidi(events, title) {
  const vlq = n => { const b = [n & 0x7f]; while ((n >>= 7)) b.unshift((n & 0x7f) | 0x80); return b; };
  const u32 = n => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const text = (type, str) => { const b = [...new TextEncoder().encode(str)].slice(0, 120); return [0, 0xFF, type, ...vlq(b.length), ...b]; };
  const chunk = body => [0x4D, 0x54, 0x72, 0x6B, ...u32(body.length), ...body];
  const PPQ = 480, toTick = ms => Math.max(0, Math.round(ms * PPQ / 500)); // 500 ms per beat at 120 bpm
  const tracks = [chunk([...text(0x03, title || 'Recording'), 0, 0xFF, 0x51, 3, 0x07, 0xA1, 0x20, 0, 0xFF, 0x2F, 0])];
  const chans = [...new Set(events.map(e => e.ch))].sort((a, b) => a - b);
  for (const ch of chans) {
    const evs = events.filter(e => e.ch === ch).map((e, i) => ({ ...e, tick: toTick(e.t), i }));
    evs.sort((a, b) => a.tick - b.tick || (a.type === 'off' ? -1 : 1) - (b.type === 'off' ? -1 : 1) || a.i - b.i);
    const body = [...text(0x03, ch === 9 ? 'Drums (channel 10)' : 'Channel ' + (ch + 1))];
    let last = 0;
    for (const e of evs) {
      body.push(...vlq(e.tick - last)); last = e.tick;
      body.push((e.type === 'on' ? 0x90 : 0x80) | ch, e.midi & 127, e.type === 'on' ? Math.max(1, e.vel & 127) : 0);
    }
    body.push(0, 0xFF, 0x2F, 0);
    tracks.push(chunk(body));
  }
  const n = tracks.length;
  return Uint8Array.from([0x4D, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, (n >> 8) & 255, n & 255, (PPQ >> 8) & 255, PPQ & 255, ...tracks.flat()]).buffer;
}
