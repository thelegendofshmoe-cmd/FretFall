// FretFall's ear test, the thinking part: which keys and chords to ask, and checking answers.
// No page access in here, so it can be tested on its own.
const Ear = (() => {
  'use strict';
  const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  const SCALE = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 21, 23, 24, 26, 28];
  const nameOf = m => NAMES[((m % 12) + 12) % 12];
  // steps up from the lowest note -> what the chord is called
  const KIND = { '4,7': ' major', '3,7': ' minor', '3,6': ' diminished' };

  // All the questions for a setup. mode: 'key' | 'chord', level: 0 easy, 1 medium, 2 hard.
  // have: the notes the on-screen instrument has, lowest first. root: its home note.
  // Returns [{ midis (lowest first), name }]
  function questions(mode, level, have, root) {
    const on = new Set(have), white = SCALE.map(s => root + s).filter(m => on.has(m));
    if (mode === 'key') {
      const pick = level === 0 ? white.slice(0, 5) : level === 1 ? white.slice(0, 8) : have;
      return pick.map(m => ({ midis: [m], name: nameOf(m) }));
    }
    const out = [];
    const triad = (low, third, fifth, turn) => {
      const kind = KIND[(third - low) + ',' + (fifth - low)]; if (!kind) return;
      const m = [low, third, fifth]; for (let i = 0; i < turn; i++) m.push(m.shift() + 12);
      if (m.every(x => on.has(x))) out.push({ midis: m, name: nameOf(low) + kind });
    };
    const scaleChord = (i, turn) => { const s = k => root + SCALE[i + k]; triad(s(0), s(2), s(4), turn); };
    if (level === 0) for (const i of [0, 3, 4]) scaleChord(i, 0);            // the three chords most songs use
    else if (level === 1) for (const i of [0, 1, 2, 3, 4, 5]) scaleChord(i, 0); // the majors and minors
    else {
      const chromatic = have.some(m => !SCALE.some(s => root + s === m));
      for (const turn of [0, 1, 2]) {
        if (chromatic) for (let r = root; r < root + 12; r++) { triad(r, r + 4, r + 7, turn); triad(r, r + 3, r + 7, turn); }
        else for (let i = 0; i < 7; i++) scaleChord(i, turn);
      }
    }
    return out;
  }
  // A random question that isn't the one just asked
  function next(list, last, random) {
    const other = list.filter(q => !last || q.midis.join() !== last.midis.join());
    const from = other.length ? other : list;
    return from[Math.floor((random || Math.random)() * from.length)];
  }
  // Checks one played note. found: the notes already matched (a Set, changed here).
  // anyOctave: for the mic and USB, where the player may be in another octave.
  // Returns { result: 'right' | 'done' | 'again' | 'wrong', midi (the matched note), hint: 'higher' | 'lower' }
  function check(q, found, midi, anyOctave) {
    const same = m => (anyOctave ? (m - midi) % 12 === 0 : m === midi);
    const hit = q.midis.find(m => !found.has(m) && same(m));
    if (hit !== undefined) { found.add(hit); return { result: found.size === q.midis.length ? 'done' : 'right', midi: hit }; }
    if (q.midis.some(same)) return { result: 'again', midi };
    let want = q.midis[0];
    if (anyOctave) while (Math.abs(want + 12 - midi) < Math.abs(want - midi)) want += 12;
    if (anyOctave) while (Math.abs(want - 12 - midi) < Math.abs(want - midi)) want -= 12;
    return { result: 'wrong', midi, hint: want > midi ? 'higher' : 'lower' };
  }
  return { questions, next, check, nameOf };
})();
