// The thinking parts, with no browser: text tabs, MIDI files, hearing notes.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
require('../guitar/tabcore.js');
const T = globalThis.TabCore;
const P = vm.runInThisContext('(function(){' + read('piano/core.js') + ';' + read('piano/game-core.js') + ';return {buildOneHand,makeTiles,pickTile,parseMidi,writeMidi,buildPlay,buildGroups,detectPitch,freqToMidi,BUILT_IN,builtInToSong};})()');
const tone = (f, n, sr) => Float32Array.from({ length: n }, (_, i) => 0.3 * Math.sin(2 * Math.PI * f * i / sr));

test('a text tab turns into bars', () => {
  const r = T.textTabToAlphaTex('e|--0--3--|\nB|--1-----|\nG|--------|\nD|--------|\nA|--------|\nE|--------|', { title: 'x', tempo: 100 });
  assert.equal(r.bars, 1); assert.equal(r.strings, 6);
  assert.match(r.tex, /0\.1/); assert.match(r.tex, /3\.1/);
});
test('plain text is not mistaken for a tab', () => assert.equal(T.textTabToAlphaTex('hello\nthere', {}).bars, 0));
test('a recorded song reads back the same', () => {
  const ev = [60, 64, 67].flatMap((m, i) => [{ t: i * 500, type: 'on', ch: 0, midi: m, vel: 90 }, { t: i * 500 + 400, type: 'off', ch: 0, midi: m, vel: 0 }]);
  const s = P.parseMidi(P.writeMidi(ev, 'Test'));
  assert.deepEqual(s.parts[0].notes.map(n => n.midi), [60, 64, 67]);
  assert.ok(Math.abs(s.parts[0].notes[2].start - 1) < 0.01);
});
test('a broken MIDI file is refused', () => assert.throws(() => P.parseMidi(new Uint8Array(50).buffer)));
test('both sides hear the right note', () => {
  assert.equal(P.freqToMidi(P.detectPitch(tone(261.63, 2048, 22050), 22050).freq), 60);
  assert.equal(Math.round(T.freqToMidi(T.detectPitch(tone(329.63, 2048, 44100), 44100, {}).freq)), 64);
});
test('every starter piano song builds', () => { for (const b of P.BUILT_IN) assert.ok(P.buildGroups(P.buildPlay(P.builtInToSong(b), 0, 'both', 'auto').notes).length > 5); });
test('every song makes playable tiles, with no notes lost', () => {
  for (const b of P.BUILT_IN) {
    const notes = P.builtInToSong(b).parts[0].notes, s = P.makeTiles(notes);
    assert.equal(s.tiles.reduce((n, x) => n + x.notes.length, 0), notes.length, b.id);
    s.tiles.forEach((x, i) => {
      assert.ok(x.lane >= 0 && x.lane < 4);
      const p = s.tiles[i - 1]; if (!p) return;
      assert.ok(x.t - p.t > 0.155, b.id + ' tiles too close');
      assert.ok(p.t + p.hold < x.t, b.id + ' a hold runs into the next tile');
      if (p.lane === x.lane) assert.ok(x.t - p.t >= s.beat * 0.94, b.id + ' same lane too soon');
    });
  }
  const trill = P.makeTiles(Array.from({ length: 100 }, (_, i) => ({ midi: 60 + i % 2, start: i * 0.05, len: 0.05 })));
  assert.ok(trill.tiles.length < 30);
});
test('two quick tiles can be tapped nearly together, others must go in order', () => {
  const a = { lane: 0, t: 0 }, b = { lane: 2, t: 0.2 };
  assert.equal(P.pickTile([a, b], 2, 1), b); assert.equal(P.pickTile([a, { lane: 2, t: 1 }], 2, 1), null); assert.equal(P.pickTile([], 2, 1), undefined);
});
const M = vm.runInThisContext('(function(){' + read('mbira/core.js') + ';return Mbira;})()');
test('mbira keys are laid out like a real 17-key kalimba in C', () => {
  assert.equal(M.makeKeys(17, 60).map(k => k.letter + k.num + '.'.repeat(k.dots)).join(' '), 'D2.. B7. G5. E3. C1. A6 F4 D2 C1 E3 G5 B7 D2. F4. A6. C1.. E3..');
});
test('number notes read right, and words are skipped', () => {
  const r = M.readNotes('Some words\n1 1° 5- (1 3 5)\n4433 0 C5 5_5_', 60, 60);
  assert.equal(r.skipped, 1);
  assert.deepEqual(r.notes.map(n => n.midi), [60, 72, 67, 60, 64, 67, 65, 65, 64, 64, 72, 67, 67]);
  assert.deepEqual(r.notes.map(n => n.start), [0, 1, 2, 4, 4, 4, 5, 6, 7, 8, 10, 11, 11.5]);
});
const TWINKLE = 'Twinkle\nC C G G A A G\nF F E E D D C\nC^ B C5 b^\nRepeat';
test('letters and numbers change into each other and back', () => {
  const num = M.convert(TWINKLE, 'numbers', 60);
  assert.equal(num, 'Twinkle\n1 1 5 5 6 6 5\n4 4 3 3 2 2 1\n1^ 7 1^ b^\nRepeat'.replace('1^ 7 1^ b^', 'C^ B C5 b^'), 'a line with a stray small letter is left alone');
  const t = 'C^ B, (C E G)- F#_ D^^ 0';
  assert.equal(M.convert(t, 'numbers', 60), '1^ 7, (1 3 5)- 4#_ 2^^ 0');
  assert.equal(M.convert(M.convert(t, 'numbers', 60), 'letters', 60), t);
  assert.equal(M.convert('C4 C5 B3', 'numbers', 60), '1 1^ 7,');
  assert.equal(M.convert('1 2 7 1°', 'letters', 55), 'G A F# G°', 'an mbira tuned to G');
  for (const x of [TWINKLE, t]) assert.deepEqual(M.readNotes(M.convert(x, 'numbers', 60), 90, 60).notes, M.readNotes(x, 90, 60).notes);
  assert.deepEqual([M.style('C D'), M.style('1 2'), M.style('1 D'), M.style('hello')], ['letters', 'numbers', 'both', 'none']);
});
test('tabs with ^ marks, no rhythm and Repeat read right', () => {
  const r = M.readNotes('C G C^\nd e\nRepeat', 60, 60);
  assert.deepEqual(r.notes.map(n => n.midi), [60, 67, 72, 62, 64, 60, 67, 72, 62, 64]);
  assert.deepEqual(r.notes.map(n => n.start), [0, 1, 2, 4, 5, 7, 8, 9, 11, 12]);
  assert.equal(M.readNotes('C D\nRepeat x3', 60, 60).notes.length, 8);
  assert.equal(M.readNotes('a bad cab', 60, 60).notes.length, 0);
});
test('several titled songs pasted together are split, lyrics are not', () => {
  assert.deepEqual(M.splitSongs('First One\nC D\nE F\n\nSecond One\nG A\nB C^').map(s => s.title), ['First One', 'Second One']);
  assert.equal(M.splitSongs('My Song\nC D\nsome words\nE F\n\nmore words\nG A').length, 1);
  assert.equal(M.splitSongs('My Song\nC D\nE F').at(0).title, 'My Song');
});
test('a song in another key is moved to fit the mbira', () => {
  const f = M.fitSong([62, 66, 69, 74].map((midi, i) => ({ midi, start: i, len: 1 })), M.makeKeys(17, 60));
  assert.equal(f.dropped, 0); assert.equal(f.moved, 0); assert.equal(f.notes.length, 4);
});
test('One hand: every starter fits on 8 big keys or fewer, with a real finger for each note', () => {
  for (const b of P.BUILT_IN) for (const hand of b.id === 'elise' ? ['R', 'L'] : ['R']) {
    const p = P.buildOneHand(P.builtInToSong(b), 0, hand);
    assert.ok(p.notes.length > 10 && p.notes.every(n => n.finger >= 1 && n.finger <= 5 && n.midi >= p.low && n.midi <= p.high + 1), b.id);
  }
  const ode = P.buildOneHand(P.builtInToSong(P.BUILT_IN[0]), 0, 'R');
  assert.deepEqual([ode.low, ode.high], [60, 67]);
  assert.deepEqual(ode.notes.slice(0, 8).map(n => n.finger), [3, 3, 4, 5, 5, 4, 3, 2]);
});
const D = vm.runInThisContext('(function(){' + read('drums/core.js') + ';return Drums;})()');
test('drum tabs read right, and every starter beat fills its bars', () => {
  const r = D.readTab('Intro\nHH|x-x-x-x-|\nSD|--o---o-|\nBD|o---o---|\n\nBD|o-o-|', 60);
  assert.equal(r.bars, 2); assert.equal(r.skipped, 1); assert.equal(r.length, 8);
  assert.deepEqual(r.hits.filter(h => h.pad === 'kick').map(h => h.start), [0, 2, 4, 6]);
  for (const b of D.BEATS) { const t = D.readTab(b.tab, b.bpm); assert.equal(t.skipped, 0, b.id); assert.ok(t.hits.length > 5); const w = b.tab.split('\n').map(l => l.length); assert.ok(w.every(n => n === w[0]), b.id + ' lines match'); }
});
test('drums in a MIDI file are found', () => {
  const s = P.parseMidi(P.writeMidi([36, 42, 38].flatMap((m, i) => [{ t: i * 250, type: 'on', ch: 9, midi: m, vel: 90 }, { t: i * 250 + 60, type: 'off', ch: 9, midi: m, vel: 0 }]), 'D'), true);
  assert.deepEqual(D.fromMidi(s.hits).hits.map(h => h.pad), ['kick', 'hat', 'snare']);
});
const E = vm.runInThisContext('(function(){' + read('ear/core.js') + ';return Ear;})()');
test('ear test: every question can be played on the instrument it is for', () => {
  const piano = Array.from({ length: 17 }, (_, i) => 60 + i), mbira = M.makeKeys(17, 60).map(k => k.midi).sort((a, b) => a - b);
  for (const have of [piano, mbira]) for (const mode of ['key', 'chord']) for (const level of [0, 1, 2]) {
    const q = E.questions(mode, level, have, 60);
    assert.ok(q.length >= 3); assert.ok(q.every(x => x.midis.length === (mode === 'key' ? 1 : 3) && x.midis.every(m => have.includes(m)) && !/undefined/.test(x.name)));
  }
  assert.deepEqual(E.questions('chord', 1, mbira, 60).map(q => q.name), ['C major', 'D minor', 'E minor', 'F major', 'G major', 'A minor']);
  assert.ok(E.questions('chord', 2, mbira, 55).every(q => q.midis.every(m => mbira.includes(m))), 'keys it does not have are never asked');
  const list = E.questions('key', 0, piano, 60); let last = null;
  for (let i = 0; i < 50; i++) { const n = E.next(list, last); assert.notEqual(n, last); last = n; }
});
test('ear test: answers are checked right', () => {
  const q = { midis: [60, 64, 67], name: 'C major' }, f = new Set();
  assert.deepEqual(E.check(q, f, 72, false).result, 'wrong', 'tapping the wrong octave is wrong');
  assert.deepEqual([E.check(q, f, 72, true).result, E.check(q, f, 60, true).result, E.check(q, f, 52, true).result, E.check(q, f, 67, true).result], ['right', 'again', 'right', 'done']);
  const one = { midis: [64] };
  assert.equal(E.check(one, new Set(), 60, false).hint, 'higher'); assert.equal(E.check(one, new Set(), 67, false).hint, 'lower');
  assert.equal(E.check(one, new Set(), 50, true).hint, 'higher', 'the hint fits the octave being played');
});
test('every file the app lists for offline use exists', () => {
  const list = read('sw.js').match(/const FILES = \[([\s\S]*?)\];/)[1].match(/'([^']+)'/g).map(s => s.slice(1, -1));
  for (const f of list) assert.ok(fs.existsSync(path.join(__dirname, '..', f)), f + ' is missing');
});
