// FretFall's Drums side, the thinking part: the pads, starter beats, and reading drum tabs.
// No page access in here, so it can be tested on its own.
const Drums = (() => {
  'use strict';
  // Left to right on screen. midi: the standard drum notes that USB kits and MIDI files send.
  const PADS = [
    { id: 'crash', name: 'Crash', color: '#ffc04d', midi: [49, 52, 55, 57], tab: ['CC', 'C', 'CR', 'C1', 'C2'] },
    { id: 'hat', name: 'Hi-hat', color: '#f4e9de', midi: [42, 44, 46], tab: ['HH', 'H', 'HO', 'OH', 'HC'] },
    { id: 'snare', name: 'Snare', color: '#45d0bf', midi: [37, 38, 39, 40], tab: ['SD', 'S', 'SN'] },
    { id: 'kick', name: 'Kick', color: '#ff5a36', midi: [35, 36], tab: ['BD', 'B', 'K', 'KD', 'BA'] },
    { id: 'tom', name: 'Tom', color: '#8fb8ff', midi: [45, 47, 48, 50], tab: ['T', 'T1', 'T2', 'HT', 'MT', 'LT', 'ST'] },
    { id: 'floor', name: 'Floor tom', color: '#c79bff', midi: [41, 43], tab: ['FT', 'F', 'T3'] },
    { id: 'ride', name: 'Ride', color: '#ff9ec4', midi: [51, 53, 59], tab: ['RD', 'R', 'RC', 'RI'] }
  ];
  const padOfMidi = m => { const p = PADS.find(q => q.midi.includes(m)); return p ? p.id : null; };
  const padOfTab = t => { const p = PADS.find(q => q.tab.includes(t.toUpperCase())); return p ? p.id : null; };

  // Plain practice beats. One line per drum, x = hit, | between bars, 16 steps to a bar (12 for the shuffle).
  const BEATS = [
    { id: 'rock', name: 'First rock beat', bpm: 80, about: 'Hi-hat, snare and kick. Start here.', tab: 'HH|x-x-x-x-x-x-x-x-|\nSD|----x-------x---|\nBD|x-------x-------|' },
    { id: 'four', name: 'Four on the floor', bpm: 110, about: 'Kick on every beat. The dance beat.', tab: 'HH|--x---x---x---x-|\nSD|----x-------x---|\nBD|x---x---x---x---|' },
    { id: 'rock2', name: 'Rock with extra kicks', bpm: 88, about: 'The next step up from the first beat.', tab: 'HH|x-x-x-x-x-x-x-x-|x-x-x-x-x-x-x-x-|\nSD|----x-------x---|----x-------x---|\nBD|x-----x-x-------|x-----x-x-x-----|' },
    { id: 'half', name: 'Half-time', bpm: 120, about: 'Slow and heavy. One snare each bar.', tab: 'CC|x---------------|----------------|\nHH|--x-x-x-x-x-x-x-|x-x-x-x-x-x-x-x-|\nSD|--------x-------|--------x-------|\nBD|x-----------x---|x---------x-x---|' },
    { id: 'shuffle', name: 'Blues shuffle', bpm: 95, about: 'Long, short, long, short. On the ride.', tab: 'RD|x-xx-xx-xx-x|\nSD|---x-----x--|\nBD|x-----x-----|' },
    { id: 'funk', name: 'Funky sixteenths', bpm: 84, about: 'Snares in the cracks. Go slow first.', tab: 'HH|x-x-x-x-x-x-x-x-|x-x-x-x-x-x-x-x-|\nSD|----x--x-x--x---|----x--x-x--x--x|\nBD|x-x-------x-----|x-x-------x--x--|' },
    { id: 'fill', name: 'Beat with a fill', bpm: 84, about: 'Three bars of beat, then around the toms.', tab: 'CC|x---------------|----------------|----------------|----------------|\nHH|--x-x-x-x-x-x-x-|x-x-x-x-x-x-x-x-|x-x-x-x-x-x-x-x-|----------------|\nSD|----x-------x---|----x-------x---|----x-------x---|xxxx------------|\nT1|----------------|----------------|----------------|----xxxx--------|\nFT|----------------|----------------|----------------|--------xxxx----|\nBD|x-------x-------|x-------x-------|x-------x-------|x---x---x---x-x-|' }
  ];

  // Reads a drum tab. Lines without a drum name and a | are skipped. Blocks of lines follow each other.
  // Returns { hits: [{pad, start}], beat, length, bars, skipped }
  function readTab(text, bpm) {
    const beat = 60 / (bpm || 90), blocks = []; let cur = [], skipped = 0;
    const flush = () => { if (cur.length) blocks.push(cur); cur = []; };
    for (const raw of String(text || '').split(/\r?\n/)) {
      const m = raw.trim().match(/^([A-Za-z][A-Za-z0-9]?)\s*[|:]?\s*[|:](.*)$/), pad = m && padOfTab(m[1]);
      if (!m || !pad || !/^[-xXoOgfbdrlRL@#.*|:\s]*$/.test(m[2])) { if (raw.trim()) skipped++; flush(); continue; }
      cur.push({ pad, bars: m[2].replace(/\s+$/, '').replace(/[|:]+$/, '').split('|') });
    }
    flush();
    const hits = []; let t = 0, bars = 0;
    for (const b of blocks) {
      const count = Math.max(...b.map(l => l.bars.length));
      for (let i = 0; i < count; i++) {
        const steps = Math.max(1, ...b.map(l => (l.bars[i] || '').length));
        const long = 4 * beat; // every bar counts four
        for (const l of b) [...(l.bars[i] || '')].forEach((c, k) => { if (/[A-Za-z@#*]/.test(c)) hits.push({ pad: l.pad, start: t + k * long / steps }); });
        t += long; bars++;
      }
    }
    hits.sort((a, b2) => a.start - b2.start);
    return { hits, beat, length: t, bars, skipped };
  }
  // Repeats a short beat so there's time to settle in
  function repeat(song, seconds) {
    const times = Math.max(1, Math.min(16, Math.ceil(seconds / song.length)));
    return Object.assign({}, song, { hits: Array.from({ length: times }, (_, i) => song.hits.map(h => ({ pad: h.pad, start: h.start + i * song.length }))).flat(), length: song.length * times });
  }
  // From a MIDI file's drum channel
  function fromMidi(hits) {
    const out = hits.map(h => ({ pad: padOfMidi(h.midi), start: h.start })).filter(h => h.pad);
    const from = out.length ? out[0].start : 0;
    out.forEach(h => { h.start -= from; });
    return { hits: out, beat: 0.5, length: out.length ? out[out.length - 1].start + 0.5 : 0, left: hits.length - out.length };
  }
  return { PADS, BEATS, padOfMidi, readTab, repeat, fromMidi };
})();
