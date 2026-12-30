// FretFall's Mbira side, the thinking part: the keys, number notes, and fitting any song to the keys.
// No page access in here, so it can be tested on its own.
const Mbira = (() => {
  'use strict';
  const SCALE = [0, 2, 4, 5, 7, 9, 11];
  // Thumb pianos put the lowest key in the middle, then go left, right, left, right as the notes climb.
  // Returns the keys from left to right: { midi, letter, num (1-7), dots (octaves up), thumb: 'L' | 'R' }
  function makeKeys(count, root) {
    const L = [], R = [];
    for (let i = 0; i < count; i++) {
      const midi = root + 12 * Math.floor(i / 7) + SCALE[i % 7];
      const k = { midi, letter: ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'][midi % 12], num: i % 7 + 1, dots: Math.floor(i / 7), thumb: i % 2 ? 'L' : 'R' };
      if (i % 2) L.unshift(k); else R.push(k);
    }
    return [...L, ...R];
  }

  // Notes written as text, the way kalimba songs are usually shared.
  // Numbers: 1 1 5 5 6 6 5-   Letters: C C G G A A G-   Both work, even mixed.
  // An octave up is ^ or ° or ' or *, twice for two. A comma is an octave down. C5 (letter and octave) works too.
  // - holds a beat longer, _ is half as long, 0 rests, (1 3 5) together. "Repeat" plays everything above it again.
  // Lines that aren't notes (lyrics, titles) are skipped.
  const UP = "°'’`*.·•˙^";
  const NOTE = "(?:([0-7])(#|b)?|([A-G])(#|b)?([3-7])?)([" + UP + "]*)(,*)(_*)(-*)";
  const all = () => new RegExp(NOTE, 'g');
  const REPEAT = /^[\s(\[]*repeat(?:\s*(?:x\s*)?(\d)\s*x?|\s+(?:all|song|from (?:the )?(?:start|beginning|top)))?[\s)\].!:]*$/i;
  const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const bend = a => (a === '#' ? 1 : a === 'b' ? -1 : 0);
  const mod = (n, m) => ((n % m) + m) % m;

  // One line of text: { kind: 'notes' | 'words' | 'repeat' | 'blank', text, times }
  function readLine(raw) {
    let text = raw.trim();
    if (!text) return { kind: 'blank', text };
    const r = text.match(REPEAT);
    if (r) return { kind: 'repeat', text, times: Math.max(1, Math.min(8, Number(r[1]) || 1)) };
    // Small letters count only when the whole line is spaced-out single notes, so "a bad cab" stays words
    if (new RegExp('^[a-g][#b]?[' + UP + ',_-]*(\\s+[a-g][#b]?[' + UP + ',_-]*)+$').test(text)) text = text.replace(/(^|\s)([a-g])/g, (_, a, b) => a + b.toUpperCase());
    const left = text.replace(/\(([^)]*)\)([_-]*)/g, (_, a) => a.replace(all(), '')).replace(all(), '').replace(/[-|\s:/]/g, '');
    return { kind: left || !/[1-7A-G]/.test(text) ? 'words' : 'notes', text };
  }
  // The pitch of one written note. m: a match of NOTE. Returns null for a rest.
  function pitch(m, root) {
    if (m[1] === '0') return null;
    let midi;
    if (m[1]) midi = root + SCALE[m[1] - 1] + bend(m[2]);
    else { const pc = PC[m[3]] + bend(m[4]); midi = m[5] ? 12 * (Number(m[5]) + 1) + pc : root + mod(pc - root, 12); }
    return midi + 12 * m[6].length - 12 * m[7].length;
  }

  function readNotes(text, bpm, root) {
    const beat = 60 / (bpm || 100), notes = [], lines = String(text || '').split(/\r?\n/).map(readLine);
    // Most shared tabs don't mark any rhythm. Then the last note of each line rings longer, so it breathes.
    const plain = !lines.some(l => l.kind === 'notes' && /[-_]|\b0\b/.test(l.text));
    let t = 0, skipped = 0, from = 0;
    for (const l of lines) {
      if (l.kind === 'words') skipped++;
      if (l.kind === 'repeat' && t > 0) {
        const once = notes.slice(), long = t;
        for (let i = 1; i <= l.times; i++) for (const n of once) notes.push({ midi: n.midi, start: n.start + i * long, len: n.len });
        t = long * (l.times + 1);
      }
      if (l.kind !== 'notes') continue;
      const re = new RegExp('\\(([^)]*)\\)(_*)(-*)|' + NOTE + '|(-)', 'g'); let m;
      while ((m = re.exec(l.text))) {
        if (m[0] === '-') { for (const n of notes.slice(from)) n.len += beat; t += beat; continue; } // a dash on its own
        const chord = m[1] !== undefined, midis = chord ? [...m[1].matchAll(all())].map(x => pitch(x, root)) : [pitch(m.slice(3), root)];
        const half = chord ? m[2] : m[11], hold = chord ? m[3] : m[12], len = beat * (1 + hold.length) * Math.pow(0.5, half.length);
        from = notes.length;
        for (const midi of midis) if (midi !== null) notes.push({ midi, start: t, len });
        t += len;
      }
      if (plain) { for (const n of notes.slice(from)) n.len += beat; t += beat; }
    }
    return { notes, skipped };
  }

  // Changes letters to numbers or numbers to letters. Marks, spacing, titles and lyrics stay as they are.
  function convert(text, to, root) {
    const names = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
    return String(text || '').split(/\r?\n/).map(raw => {
      const l = readLine(raw);
      if (l.kind !== 'notes') return raw;
      return l.text.replace(all(), (...m) => {
        const [whole, num, , letter, , oct, up, down, half, hold] = m, midi = pitch(m, root);
        if (midi === null || (to === 'letters' ? letter && !oct : num)) return whole;
        const rel = midi - root, octs = Math.floor(rel / 12), step = mod(rel, 12);
        // Keep the marks as written unless the octave came as a number (C5)
        const marks = oct ? '^'.repeat(Math.max(0, octs)) + ','.repeat(Math.max(0, -octs)) : up + down;
        const at = SCALE.indexOf(step);
        return (to === 'letters' ? names[mod(midi, 12)] : at >= 0 ? at + 1 : (SCALE.indexOf(step - 1) + 1) + '#') + marks + half + hold;
      });
    }).join('\n');
  }
  // Does the text use letters, numbers or both?
  function style(text) {
    let n = 0, a = 0;
    for (const raw of String(text || '').split(/\r?\n/)) { const l = readLine(raw); if (l.kind === 'notes') for (const m of l.text.matchAll(all())) { if (m[3]) a++; else if (m[1] !== '0') n++; } }
    return n && a ? 'both' : n ? 'numbers' : a ? 'letters' : 'none';
  }
  // Several songs pasted at once: a line of words at the top, or after a blank line, starts a new one.
  // It only splits when every part has a title and at least two lines of notes. Returns [{ title, text }].
  function splitSongs(text) {
    const lines = String(text || '').split(/\r?\n/), parts = []; let gap = true, cur = null;
    for (const raw of lines) {
      const k = readLine(raw).kind;
      if (k === 'words' && gap) { cur = { title: raw.trim().replace(/[:\s]+$/, ''), lines: [], notes: 0, words: 0 }; parts.push(cur); }
      else { if (!cur) { cur = { title: '', lines: [], notes: 0, words: 0 }; parts.push(cur); } cur.lines.push(raw); if (k === 'notes') cur.notes++; if (k === 'words') cur.words++; }
      gap = k === 'blank';
    }
    const out = parts.map(p => ({ title: p.title, text: p.lines.join('\n').trim() }));
    if (parts.length > 1 && parts.every(p => p.title && p.notes > 1 && !p.words)) return out;
    return [{ title: parts.length && parts[0].title && parts[0].notes ? parts[0].title : '', text: String(text || '').trim() }];
  }

  // Moves a whole song up or down so as many notes as possible land on real keys.
  // Any note still off the keys tries another octave; what's left can't be played and is dropped.
  function fitSong(notes, keys) {
    const have = new Set(keys.map(k => k.midi));
    let best = { hit: -1 };
    for (let s = 0; s <= 30; s++) for (const shift of s ? [s, -s] : [0]) {
      let hit = 0; for (const n of notes) if (have.has(n.midi + shift)) hit++;
      if (hit > best.hit) best = { hit, shift };
    }
    const out = []; let moved = 0, dropped = 0;
    for (const n of notes) {
      const want = n.midi + best.shift, at = [0, 12, -12, 24, -24, 36, -36].map(o => want + o).find(m => have.has(m));
      if (at === undefined) { dropped++; continue; }
      if (at !== want) moved++;
      if (!out.slice(-10).some(p => p.midi === at && Math.abs(p.start - n.start) < 0.06)) out.push({ midi: at, start: n.start, len: n.len, done: false });
    }
    out.sort((a, b) => a.start - b.start || a.midi - b.midi);
    return { notes: out, shift: best.shift, moved, dropped };
  }

  // Which key was plucked, for the tuner: the nearest key and how far off it is (100 cents = 1 half step)
  function nearestKey(exactMidi, keys) {
    const k = keys.reduce((a, b) => (Math.abs(b.midi - exactMidi) < Math.abs(a.midi - exactMidi) ? b : a));
    return { key: k, cents: Math.round((exactMidi - k.midi) * 100) };
  }
  return { makeKeys, readNotes, convert, style, splitSongs, fitSong, nearestKey };
})();
