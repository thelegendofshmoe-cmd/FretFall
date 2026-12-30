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

  // Number notes, the way kalimba songs are usually shared: 1 1 5 5 6 6 5-
  // 1° or 1' or 1* is an octave up, 1, an octave down, - holds a beat longer, _ is half as long, 0 rests, (1 3 5) together.
  // Letters work too: C E G, or C5. Lines that aren't notes (lyrics, titles) are skipped.
  const NOTE = "(?:([0-7])|([A-G])(#|b)?([3-7])?)([°'’`*.·•˙^]*)(,*)(_*)(-*)";
  function readNumbers(text, bpm, root) {
    const beat = 60 / (bpm || 100), notes = [];
    let t = 0, skipped = 0, lastLen = 0, lastFrom = 0;
    const one = m => {
      if (m[1] === '0') return null;
      let midi;
      if (m[1]) midi = root + SCALE[m[1] - 1];
      else {
        const pc = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[2]] + (m[3] === '#' ? 1 : m[3] === 'b' ? -1 : 0);
        midi = m[4] ? 12 * (Number(m[4]) + 1) + pc : root + ((pc - root) % 12 + 12) % 12;
      }
      return midi + 12 * m[5].length - 12 * m[6].length;
    };
    for (const raw of String(text || '').split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) continue;
      const left = line.replace(/\(([^)]*)\)([_-]*)/g, (_, a) => a.replace(new RegExp(NOTE, 'g'), '')).replace(new RegExp(NOTE, 'g'), '').replace(/[-|\s:/]/g, '');
      if (left || !/[1-7A-G]/.test(line)) { skipped++; continue; }
      const re = new RegExp('\\(([^)]*)\\)(_*)(-*)|' + NOTE + '|(-)', 'g');
      let m;
      while ((m = re.exec(line))) {
        if (m[0] === '-') { for (const n of notes.slice(lastFrom)) n.len += beat; t += beat; continue; } // a dash on its own
        const chord = m[1] !== undefined;
        const midis = chord ? [...m[1].matchAll(new RegExp(NOTE, 'g'))].map(one) : [one(m.slice(3))];
        const half = chord ? m[2] : m[10], hold = chord ? m[3] : m[11];
        lastLen = beat * (1 + hold.length) * Math.pow(0.5, half.length);
        lastFrom = notes.length;
        for (const midi of midis) if (midi !== null) notes.push({ midi, start: t, len: lastLen });
        t += lastLen;
      }
    }
    return { notes, skipped };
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
  return { makeKeys, readNumbers, fitSong, nearestKey };
})();
