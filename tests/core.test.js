// The thinking parts, with no browser: text tabs, MIDI files, hearing notes.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
require('../guitar/tabcore.js');
const T = globalThis.TabCore;
const P = vm.runInThisContext('(function(){' + read('piano/core.js') + ';return {parseMidi,writeMidi,buildPlay,buildGroups,detectPitch,freqToMidi,BUILT_IN,builtInToSong};})()');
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
test('every file the app lists for offline use exists', () => {
  const list = read('sw.js').match(/const FILES = \[([\s\S]*?)\];/)[1].match(/'([^']+)'/g).map(s => s.slice(1, -1));
  for (const f of list) assert.ok(fs.existsSync(path.join(__dirname, '..', f)), f + ' is missing');
});
