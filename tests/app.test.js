// The whole app in a real browser, served from /FretFall/ like GitHub Pages does.
const { test, before, after } = require('node:test'), assert = require('node:assert');
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
let server, base, browser, wav;

// A microphone that "plays" E4 plucks, so Listen mode can be tested.
function makeWav() {
  const sr = 48000, n = sr * 2, pcm = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) { const t = (i / sr) % 0.5; pcm.writeInt16LE(Math.round(t < 0.35 ? 9000 * Math.exp(-t * 4) * Math.sin(2 * Math.PI * 329.63 * i / sr) : 0), i * 2); }
  const h = Buffer.alloc(44); h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(sr, 24); h.writeUInt32LE(sr * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  const f = path.join(os.tmpdir(), 'fretfall-e4.wav'); fs.writeFileSync(f, Buffer.concat([h, pcm])); return f;
}
before(async () => {
  server = http.createServer((q, r) => {
    let p = decodeURIComponent(new URL(q.url, 'http://x').pathname);
    if (p === '/blank') { r.writeHead(200, { 'Content-Type': 'text/html' }); return r.end('<title>blank</title>'); }
    if (!p.startsWith('/FretFall/')) { r.writeHead(404); return r.end(); }
    p = path.join(ROOT, p.slice(10) || 'index.html');
    fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream' }); r.end(d); });
  });
  await new Promise(ok => server.listen(0, 'localhost', ok));
  base = 'http://localhost:' + server.address().port;
  wav = makeWav();
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || undefined, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + wav, '--autoplay-policy=no-user-gesture-required'] });
});
after(async () => { await browser.close(); server.close(); });

async function open(where, opts = {}) {
  const ctx = await browser.newContext(Object.assign({ viewport: { width: 390, height: 844 }, permissions: ['microphone'] }, opts));
  const page = await ctx.newPage();
  page.problems = [];
  page.on('pageerror', e => page.problems.push(e.message));
  if (opts.init) await page.addInitScript(opts.init);
  await page.goto(base + (where[0] === '/' ? where : '/FretFall/' + where));
  return page;
}
const clean = async page => { assert.deepEqual(page.problems, []); await page.context().close(); };
const guitarReady = page => page.waitForFunction(() => document.getElementById('status').hidden && document.querySelectorAll('#at svg').length > 0, null, { timeout: 30000 });
const TAB = 'e|--0--3--|--5--3--|\nB|--1-----|--------|\nG|--------|--------|\nD|--------|--------|\nA|--------|--------|\nE|--------|--------|';
const XML = '<?xml version="1.0"?><score-partwise version="3.1"><work><work-title>XML Song</work-title></work><part-list><score-part id="P1"><part-name>G</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes><note><pitch><step>E</step><octave>4</octave></pitch><duration>4</duration><type>whole</type></note></measure></part></score-partwise>';
const songs = page => page.evaluate(async () => (await FFLibrary.all()).map(s => ({ instrument: s.instrument, title: s.title, ext: s.ext, fileName: s.fileName, text: new TextDecoder().decode(s.data) })));

test('home shows every instrument, and the unfinished ones say so', async () => {
  const page = await open('');
  await page.waitForSelector('.string');
  assert.deepEqual(await page.locator('.string b').allTextContents(), ['Guitar', 'Piano', 'Mbira', 'Drums', 'Bass guitar']);
  await page.getByRole('button', { name: /Bass/ }).click();
  assert.match(await page.locator('#soon').innerText(), /Coming soon: Bass guitar/);
  await page.locator('#soonClose').click();
  await page.getByRole('link', { name: /Guitar/ }).click();
  await guitarReady(page);
  await page.locator('.home').click();
  await page.waitForSelector('.string');
  await clean(page);
});

test('guitar: a starter song draws, and plays', async () => {
  const page = await open('guitar/index.html');
  await guitarReady(page);
  assert.match(await page.locator('#songTitle').innerText(), /Ode to Joy/);
  await page.waitForFunction(() => document.getElementById('play').style.opacity === '1', null, { timeout: 30000 });
  await page.locator('#play').click();
  await page.waitForFunction(() => fretfallGuitar.tickPosition > 900, null, { timeout: 15000 });
  await clean(page);
});

test('guitar: pasted and opened songs are kept, as the original file, once each', async () => {
  const page = await open('guitar/index.html');
  await guitarReady(page);
  await page.locator('#btnSongs').click(); await page.locator('#btnPaste').click();
  await page.locator('#pasteTitle').fill('My riff'); await page.locator('#pasteText').fill(TAB); await page.locator('#pasteGo').click();
  await page.waitForFunction(() => /My riff/.test(document.getElementById('songTitle').textContent));
  const xml = { name: 'song.musicxml', mimeType: 'text/xml', buffer: Buffer.from(XML) };
  await page.locator('#file').setInputFiles([xml, { name: 'junk.gp5', mimeType: 'application/octet-stream', buffer: Buffer.from('not a tab') }]);
  await page.waitForFunction(() => /XML Song/.test(document.getElementById('songTitle').textContent));
  await page.waitForFunction(() => /junk\.gp5/.test(document.getElementById('msg').textContent));
  await page.locator('#file').setInputFiles([{ name: 'riff again.txt', mimeType: 'text/plain', buffer: Buffer.from(TAB) }]);
  await page.waitForFunction(() => /already in your list/.test(document.querySelector('.toast').textContent));
  await page.waitForFunction(() => document.querySelectorAll('#at svg').length > 0);
  assert.doesNotMatch(await page.locator('#msg').innerText(), /damaged/, 'sheet music with no tab still opens');
  const list = await songs(page);
  assert.equal(list.length, 2);
  assert.equal(list.find(s => s.title === 'My riff').text, TAB);
  assert.equal(list.find(s => s.title === 'XML Song').text, XML);
  await page.reload(); await guitarReady(page);
  await page.waitForFunction(() => /My riff/.test(document.getElementById('songTitle').textContent));
  await page.locator('#btnSongs').click();
  const x = page.locator('#mine .item', { hasText: 'My riff' }).locator('.x'); await x.click(); await x.click();
  await page.waitForFunction(() => document.querySelectorAll('#mine .item').length === 1);
  await clean(page);
});

test('guitar: Listen mode hears the note and moves on', async () => {
  const page = await open('guitar/index.html');
  await guitarReady(page);
  await page.waitForFunction(() => document.getElementById('play').style.opacity === '1', null, { timeout: 30000 });
  await page.locator('#btnWait').click();
  // Ode to Joy starts E E F: the test mic only plays E, so it should pass two notes and wait at the third.
  await page.waitForFunction(() => /^3 of/.test(document.getElementById('waitCount').textContent), null, { timeout: 15000 });
  await page.waitForTimeout(1500);
  assert.match(await page.locator('#waitCount').innerText(), /^3 of/);
  await page.locator('#btnMore').click();
  assert.ok(await page.locator('#micPick option').count() >= 2, 'the input list fills in');
  await page.locator('#micPick').selectOption({ index: 1 });
  await clean(page);
});

const FAKE_MIDI = () => {
  const input = { name: 'Test keyboard' };
  navigator.requestMIDIAccess = async () => ({ inputs: new Map([['1', input]]) });
  window.press = (m, vel = 90, ch = 0) => input.onmidimessage({ data: [0x90 | ch, m, vel] });
};
test('piano: USB keys play a song and Wait mode waits', async () => {
  const page = await open('piano/index.html', { init: FAKE_MIDI });
  await page.locator('#connect').click();
  await page.waitForFunction(() => /Test keyboard/.test(document.getElementById('midiStatus').textContent));
  await page.locator('#play').click();
  await page.waitForTimeout(3600);
  await page.evaluate(() => { press(61); press(61, 0); press(64); press(64, 0); });
  assert.equal(await page.locator('#hits').innerText(), '1');
  assert.equal(await page.locator('#wrong').innerText(), '1');
  await clean(page);
});

test('piano: load, record, save and remove songs', async () => {
  const page = await open('piano/index.html', { init: FAKE_MIDI });
  page.on('dialog', d => d.accept(d.type() === 'prompt' ? 'My take' : undefined));
  const mid = await page.evaluate(() => [...new Uint8Array(writeMidi([{ t: 0, type: 'on', ch: 0, midi: 60, vel: 90 }, { t: 400, type: 'off', ch: 0, midi: 60, vel: 0 }], 'T'))]);
  await page.locator('#fileIn').setInputFiles([{ name: 'One Note.mid', mimeType: 'audio/midi', buffer: Buffer.from(mid) }, { name: 'bad.mid', mimeType: 'audio/midi', buffer: Buffer.from('nope') }]);
  await page.waitForFunction(() => /bad\.mid/.test(document.getElementById('songInfo').textContent));
  assert.equal(await page.locator('#songSel option:checked').innerText(), 'One Note');
  await page.locator('#connect').click(); await page.locator('#recBtn').click();
  await page.evaluate(async () => { for (const m of [60, 62]) { press(m); await new Promise(r => setTimeout(r, 80)); press(m, 0); } });
  await page.locator('#recBtn').click();
  await page.waitForFunction(() => document.querySelector('#songSel option:checked').textContent === 'My take');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#saveMidBtn').click()]);
  assert.equal(dl.suggestedFilename(), 'My take.mid');
  await page.reload();
  await page.waitForFunction(() => document.querySelectorAll('#songSel option').length === 9);
  await page.locator('#songSel').selectOption({ label: 'My take' }); await page.locator('#removeBtn').click();
  await page.waitForFunction(() => document.querySelectorAll('#songSel option').length === 8);
  await page.goto(base + '/FretFall/');
  await page.waitForFunction(() => /1 of your songs/.test(document.getElementById('strings').textContent));
  await clean(page);
});

// Plays the tile game by itself, tapping each tile as it reaches the line.
const BOT = until => new Promise(ok => {
  const cv = document.getElementById('cv'), end = performance.now() + until;
  const tap = (lane, type) => { const r = cv.getBoundingClientRect(); (type === 'pointerup' ? window : cv).dispatchEvent(new PointerEvent(type, { clientX: r.left + (lane + .5) * r.width / 4, clientY: r.top + 300, pointerId: lane + 1, bubbles: true, cancelable: true })); };
  (function go() {
    const G = fretfallGame.state;
    if (!G || G.state === 'over' || performance.now() > end) return ok(G && { state: G.state, score: G.score, lap: G.lap, rate: G.rate, base: G.song.base, lives: G.lives, hits: G.hits, perfect: G.perfect });
    const x = G.tiles[G.next];
    if (x && !x.done && (G.state === 'ready' || x.t <= G.pos)) { tap(x.lane, 'pointerdown'); if (!x.hold) tap(x.lane, 'pointerup'); }
    requestAnimationFrame(go);
  })();
});
test('piano: One hand asks a phone to turn, then for five fingers, then plays', async () => {
  const page = await open('piano/index.html', { viewport: { width: 390, height: 780 }, screen: { width: 390, height: 780 }, isMobile: true, hasTouch: true, init: () => Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 10 }) });
  assert.ok(await page.locator('#oneHand').isChecked(), 'on by default on a phone');
  await page.locator('#play').click();
  assert.match(await page.locator('#msg').innerText(), /Turn your phone sideways/);
  await page.setViewportSize({ width: 780, height: 390 });
  await page.waitForFunction(() => /all five fingers/.test(document.getElementById('msg').textContent));
  const touch = (type, id, midi) => page.evaluate(([type, id, midi]) => { const k = keyRects.get(midi), c = document.getElementById('cv'), r = c.getBoundingClientRect(); c.dispatchEvent(new PointerEvent(type, { clientX: r.left + k.x + k.w / 2, clientY: r.top + lineY + keyH * 0.85, pointerId: id, bubbles: true, cancelable: true })); }, [type, id, midi]);
  await touch('pointerdown', 1, 60); await touch('pointerdown', 2, 67); // two thumbs
  assert.equal(await page.evaluate(() => playing), false);
  await touch('pointerdown', 3, 62); await touch('pointerdown', 4, 64); await touch('pointerdown', 5, 65);
  assert.equal(await page.evaluate(() => playing), true);
  for (let i = 1; i <= 5; i++) await touch('pointerup', i, 60);
  await page.waitForTimeout(3300);
  await touch('pointerdown', 1, 64); await touch('pointerup', 1, 64);
  assert.equal(await page.evaluate(() => hits), 1);
  await clean(page);
});
test('piano: One hand can be turned off, and computers keep both hands', async () => {
  const page = await open('piano/index.html');
  assert.equal(await page.locator('#oneHand').isChecked(), false);
  await page.locator('#oneHand').check(); await page.reload();
  assert.ok(await page.locator('#oneHand').isChecked());
  await page.locator('#oneHand').uncheck();
  await page.locator('#play').click();
  assert.equal(await page.evaluate(() => playing), true);
  await clean(page);
});
test('game: a song can be played to the end, and the best score is kept', async () => {
  const page = await open('piano/index.html');
  await page.locator('#gameBtn').click();
  await page.locator('#songs button', { hasText: 'Can-can' }).click();
  const r = await page.evaluate(BOT, 60000);
  assert.equal(r.state, 'over'); assert.equal(r.lives, 3); assert.equal(r.hits, 94); assert.ok(r.perfect > 75, r.perfect + ' perfect');
  await page.waitForSelector('#card:not([hidden])');
  assert.match(await page.locator('#card').innerText(), /You played it all![\s\S]*New best/);
  await page.reload();
  await page.waitForFunction(s => document.getElementById('songs').textContent.includes('Best ' + s.toLocaleString()), r.score);
  await clean(page);
});
test('game: one stumble costs one life, not all three', async () => {
  const page = await open('piano/game.html');
  await page.locator('#songs button', { hasText: 'Mountain King' }).click();
  await page.evaluate(BOT, 2500);
  await page.waitForFunction(() => fretfallGame.state.lives < 3, null, { polling: 'raf' });
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => fretfallGame.state.lives), 2);
  assert.equal((await page.evaluate(BOT, 3000)).lives, 2);
  await clean(page);
});
test('game: Endless speeds up, wrong taps and missed tiles end it, and pausing works', async () => {
  const page = await open('piano/game.html');
  await page.locator('[data-mode=endless]').click(); await page.locator('[data-speed="1.35"]').click(); await page.locator('#sound').click();
  await page.locator('#songs button', { hasText: 'Mountain King' }).click();
  await page.waitForTimeout(700);
  assert.equal(await page.evaluate(() => fretfallGame.state.state), 'ready', 'waits for the first tap');
  const r = await page.evaluate(BOT, 24000);
  assert.equal(r.state, 'play'); assert.ok(r.lap >= 1, 'lap ' + r.lap); assert.ok(r.rate > r.base * 1.35 * 1.1);
  await page.locator('#pause').click();
  const at = await page.evaluate(() => fretfallGame.state.pos); await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => fretfallGame.state.pos), at);
  await page.locator('#again').click();
  await page.waitForFunction(() => fretfallGame.state.state === 'over', null, { timeout: 15000 }); // nobody taps
  await page.waitForSelector('#card:not([hidden])');
  assert.match(await page.locator('#cardH').innerText(), /One got away/);
  await page.locator('#again').click();
  await page.evaluate(() => { const G = fretfallGame.state, c = document.getElementById('cv'), r = c.getBoundingClientRect(); const t = l => c.dispatchEvent(new PointerEvent('pointerdown', { clientX: r.left + (l + .5) * r.width / 4, clientY: 300, pointerId: 9, bubbles: true, cancelable: true })); t(G.tiles[0].lane); const next = [G.tiles[1].lane, G.tiles[2].lane]; t([0, 1, 2, 3].find(l => !next.includes(l))); });
  assert.equal(await page.evaluate(() => fretfallGame.state.state), 'over');
  await clean(page);
});

test('piano: the mic works too', async () => {
  const page = await open('piano/index.html');
  await page.locator('#micBtn').click();
  await page.waitForFunction(() => /hearing E4/.test(document.getElementById('micStatus').textContent), null, { timeout: 10000 });
  await clean(page);
});

const TAPPER = () => { window.tapKey = midi => { const s = fretfallMbira.now, o = s.cols[s.keys.findIndex(k => k.midi === midi)], c = document.getElementById('cv'), r = c.getBoundingClientRect(); const at = { clientX: r.left + o.x + o.w / 2, clientY: r.top + s.line + 40, pointerId: 5, bubbles: true, cancelable: true }; c.dispatchEvent(new PointerEvent('pointerdown', at)); window.dispatchEvent(new PointerEvent('pointerup', at)); }; };
test('mbira: thumbs play a song, and it waits for the right key', async () => {
  const page = await open('mbira/index.html', { init: TAPPER });
  await page.waitForFunction(() => /Ode to Joy/.test(document.getElementById('songName').textContent));
  await page.locator('#play').click();
  await page.waitForFunction(() => { const s = fretfallMbira.now; return s.time >= s.groups[0][0].start - 0.01; });
  await page.evaluate(() => { tapKey(60); tapKey(64); });
  await page.waitForTimeout(1500);
  let s = await page.evaluate(() => { const { at, hits, wrong, time, groups } = fretfallMbira.now; return { at, hits, wrong, waits: Math.abs(time - groups[1][0].start) < 0.01 }; });
  assert.deepEqual(s, { at: 1, hits: 1, wrong: 1, waits: true });
  await page.evaluate(() => new Promise(ok => (function go() { const n = fretfallMbira.now; if (!n.groups[n.at]) return ok(); if (n.time >= n.groups[n.at][0].start - 0.02) tapKey(n.groups[n.at][0].midi); requestAnimationFrame(go); })()));
  await page.waitForFunction(() => /Song done/.test(document.getElementById('msg').textContent), null, { timeout: 15000 });
  await clean(page);
});
test('mbira: typed number notes are saved, and old piano songs show up too', async () => {
  const page = await open('mbira/index.html');
  await page.evaluate(() => FFLibrary.add({ instrument: 'piano', title: 'From piano', ext: 'mid', data: writeMidi([{ t: 0, type: 'on', ch: 0, midi: 60, vel: 90 }, { t: 400, type: 'off', ch: 0, midi: 60, vel: 0 }], 'T') }));
  await page.reload(); await page.waitForFunction(() => /Ode/.test(document.getElementById('songName').textContent));
  await page.locator('#songBtn').click();
  assert.match(await page.locator('#songList').innerText(), /Your piano songs\s*From piano/);
  await page.locator('#writeBtn').click();
  await page.locator('#wName').fill('Star'); await page.locator('#wText').fill('Twinkle twinkle\n1 1 5 5 6 6 5-'); await page.locator('#wSave').click();
  await page.waitForFunction(() => document.getElementById('songName').textContent === 'Star');
  assert.deepEqual(await page.evaluate(() => fretfallMbira.now.play.notes.map(n => n.midi)), [60, 60, 67, 67, 69, 69, 67]);
  await page.reload(); await page.waitForFunction(() => document.getElementById('songName').textContent === 'Star');
  await page.locator('#demo').click();
  await page.waitForFunction(() => /Your turn/.test(document.getElementById('msg').textContent), null, { timeout: 15000 });
  await clean(page);
});
test('mbira: paste two letter tabs, change them to numbers, save both, then change one', async () => {
  const page = await open('mbira/index.html');
  await page.waitForFunction(() => /Ode/.test(document.getElementById('songName').textContent));
  await page.locator('#songBtn').click(); await page.locator('#writeBtn').click();
  await page.locator('#wText').fill('Star Song\nC C G G A A G\nF F E E D D C\nRepeat\n\nJoy Song\nE E F G\nG F E D');
  assert.match(await page.locator('#wManyText').innerText(), /2 songs: Star Song, Joy Song/);
  await page.locator('#toNum').click();
  assert.match(await page.locator('#wText').inputValue(), /Star Song\n1 1 5 5 6 6 5\n/);
  await page.locator('#toLet').click(); assert.match(await page.locator('#wText').inputValue(), /Joy Song\nE E F G\n/);
  await page.locator('#wSave').click();
  await page.waitForFunction(() => document.getElementById('songName').textContent === 'Star Song');
  assert.equal(await page.evaluate(() => fretfallMbira.now.play.notes.length), 28);
  assert.deepEqual((await songs(page)).map(s => s.title).sort(), ['Joy Song', 'Star Song']);
  await page.locator('#songBtn').click(); await page.locator('.song', { hasText: 'Joy Song' }).locator('.notes').click();
  await page.locator('#toNum').click(); await page.locator('#wName').fill('Joy in numbers'); await page.locator('#wSave').click();
  await page.waitForFunction(() => document.getElementById('songName').textContent === 'Joy in numbers');
  const list = await songs(page);
  assert.equal(list.length, 2); assert.equal(list.find(s => s.title === 'Joy in numbers').text, '3 3 4 5\n5 4 3 2');
  await clean(page);
});
test('mbira: notes switch between numbers and letters, and it remembers', async () => {
  const drawn = () => { window.drawn = new Set(); const f = CanvasRenderingContext2D.prototype.fillText; CanvasRenderingContext2D.prototype.fillText = function (t, ...a) { if (/^800/.test(this.font)) window.drawn.add(t); return f.call(this, t, ...a); }; };
  const page = await open('mbira/index.html', { init: drawn });
  await page.waitForFunction(() => drawn.has('3') && !drawn.has('E'));
  await page.locator('#names').click();
  assert.equal(await page.locator('#names').innerText(), 'ABC');
  await page.reload();
  await page.waitForFunction(() => drawn.has('E') && !drawn.has('3'));
  await clean(page);
});
test('mbira: the mic hears a plucked key, and the tuner names it', async () => {
  const page = await open('mbira/index.html');
  await page.waitForFunction(() => /Ode/.test(document.getElementById('songName').textContent));
  await page.locator('#mic').click(); await page.locator('#play').click();
  await page.waitForFunction(() => fretfallMbira.now.hits >= 2, null, { timeout: 15000 });
  await page.locator('#moreBtn').click(); await page.locator('#tuneBtn').click();
  await page.waitForFunction(() => /^E 3$/.test(document.getElementById('tuneNote').textContent) && /In tune/.test(document.getElementById('tuneSay').textContent), null, { timeout: 10000 });
  await clean(page);
});

test('drums: a USB kit plays a beat in time', async () => {
  const page = await open('drums/index.html', { init: FAKE_MIDI });
  await page.waitForFunction(() => /First rock/.test(document.getElementById('songName').textContent));
  await page.locator('#usb').click(); await page.waitForFunction(() => /Test keyboard/.test(document.getElementById('msg').textContent));
  await page.locator('#play').click();
  const NOTE = { hat: 42, snare: 38, kick: 36 };
  const r = await page.evaluate(NOTE => new Promise(ok => { const end = performance.now() + 9000; (function go() { const n = fretfallDrums.now; for (const g of n.groups.slice(n.at, n.at + 3)) if (n.time >= g[0].start) for (const x of g) if (!x.done && !x.miss) press(NOTE[x.pad]); if (performance.now() > end) return ok(n); requestAnimationFrame(go); })(); }), NOTE);
  assert.ok(r.hits > 15, r.hits + ' hits'); assert.equal(r.missed, 0); assert.ok(r.tight / r.hits > 0.9);
  await clean(page);
});
test('drums: missing counts, waiting waits, and pasted tabs are kept', async () => {
  const page = await open('drums/index.html');
  await page.waitForFunction(() => /First rock/.test(document.getElementById('songName').textContent));
  await page.locator('#play').click();
  await page.waitForFunction(() => fretfallDrums.now.missed >= 4, null, { timeout: 15000 });
  await page.locator('#restart').click(); await page.locator('#wait').click(); await page.locator('#play').click();
  await page.waitForTimeout(4200);
  assert.deepEqual(await page.evaluate(() => { const n = fretfallDrums.now; return [n.at, n.missed, n.time === n.groups[0][0].start]; }), [0, 0, true]);
  await page.locator('#songBtn').click(); await page.locator('#writeBtn').click();
  await page.locator('#wName').fill('Mine'); await page.locator('#wText').fill('My beat\nHH|x-x-x-x-|\nBD|o---o---|'); await page.locator('#wSave').click();
  await page.waitForFunction(() => document.getElementById('songName').textContent === 'Mine');
  await page.reload(); await page.waitForFunction(() => document.getElementById('songName').textContent === 'Mine');
  await page.locator('#songBtn').click(); await page.locator('#freeBtn').click();
  assert.equal(await page.evaluate(() => fretfallDrums.now.boxes.length), 7);
  await clean(page);
});

const PLAY = () => { window.tapEar = m => document.querySelector('#keys [data-m="' + m + '"]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true })); };
test('ear test: ten keys, with hints, help and a score', async () => {
  const page = await open('', { init: PLAY });
  await page.locator('#ear').click();
  await page.locator('#start').click();
  const want = () => page.evaluate(() => fretfallEar.now.T.q.midis);
  const [m] = await want(), bad = m === 60 ? 67 : 60;
  await page.evaluate(x => tapEar(x), bad);
  assert.equal(await page.locator('#big').innerText(), bad < m ? 'Go higher' : 'Go lower');
  await page.evaluate(x => tapEar(x), m); // right on the second try still counts
  await page.waitForFunction(() => fretfallEar.now.T.n === 1 && !fretfallEar.now.T.busy);
  await page.locator('#skip').click(); // asking for help doesn't
  assert.match(await page.locator('#small').innerText(), /Play the lit key/);
  for (let n = 1; n < 10; n++) { await page.waitForFunction(k => fretfallEar.now.T && fretfallEar.now.T.n === k && !fretfallEar.now.T.busy, n); const [x] = await want(); await page.evaluate(y => tapEar(y), x); }
  await page.waitForSelector('#setup:not([hidden])');
  assert.match(await page.locator('#about').innerText(), /9 out of 10\. Your new best!/);
  await clean(page);
});
test('ear test: a chord on the mbira, and by USB in another octave', async () => {
  const page = await open('ear/index.html', { init: '(' + PLAY + ')();(' + FAKE_MIDI + ')()' });
  await page.locator('[data-v=chord]').click(); await page.locator('[data-v=mbira]').click(); await page.locator('[data-k=level][data-v="1"]').click();
  await page.locator('#start').click();
  let q = await page.evaluate(() => fretfallEar.now.T.q.midis);
  for (const m of q) await page.evaluate(x => tapEar(x), m);
  assert.match(await page.locator('#big').innerText(), /(major|minor)!/);
  await page.waitForFunction(() => fretfallEar.now.T.n === 1 && !fretfallEar.now.T.busy);
  await page.locator('#usb').click(); q = await page.evaluate(() => fretfallEar.now.T.q.midis);
  for (const m of q) await page.evaluate(x => { press(x - 12); press(x - 12, 0); }, m);
  assert.equal(await page.evaluate(() => fretfallEar.now.T.results.filter(Boolean).length), 2);
  await clean(page);
});
test('ear test: the mic answers, but never hears FretFall\'s own sound', async () => {
  const page = await open('ear/index.html');
  await page.locator('#mic').click(); await page.waitForFunction(() => document.getElementById('mic').getAttribute('aria-pressed') === 'true');
  await page.evaluate(() => { fretfallEar.now.list.splice(0, 99, { midis: [64], name: 'E' }); });
  await page.locator('#start').click();
  await page.waitForTimeout(1200);
  assert.equal(await page.evaluate(() => fretfallEar.now.T.n), 0, 'quiet while the question plays');
  await page.waitForFunction(() => fretfallEar.now.T.n >= 1, null, { timeout: 10000 }); // the test mic plays E
  assert.equal(await page.evaluate(() => fretfallEar.now.T.results[0]), true);
  await clean(page);
});
test('backups move songs over, including old Tab Buddy backups', async () => {
  const page = await open('');
  const old = { app: 'Tab Buddy', format: 1, songs: [{ id: 'a', name: 'Old one', kind: 'tex', data: '\\title "Old one"\n.\n0.1' }, { id: 'b', name: 'Old file', kind: 'file', data: Buffer.from(XML).toString('base64') }] };
  await page.locator('#backupFile').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(old)) });
  await page.waitForFunction(() => /Added 2 songs/.test(document.getElementById('msg').textContent));
  const text = await page.evaluate(async () => (await FFLibrary.makeBackup()).text);
  const p2 = await open('');
  await p2.locator('#backupFile').setInputFiles({ name: 'c.json', mimeType: 'application/json', buffer: Buffer.from(text) });
  await p2.waitForFunction(() => /Added 2 songs/.test(document.getElementById('msg').textContent));
  assert.deepEqual((await songs(p2)).map(s => s.fileName).sort(), ['Old file.xml', 'Old one.tex']);
  await clean(p2); await clean(page);
});

test('old songs come over from Tab Buddy and Keyfall, and the old copies stay', async () => {
  const page = await open('/blank');
  await page.evaluate(async XML => {
    localStorage.setItem('keyfall.songs.v1', JSON.stringify([{ id: 'mj5abc', name: 'Old tune', b64: btoa('MThd-pretend') }]));
    const d = await new Promise(ok => { const r = indexedDB.open('tabbuddy', 1); r.onupgradeneeded = () => { const s = r.result.createObjectStore('songs', { keyPath: 'id' }); s.put({ id: 'a', name: 'Riff', kind: 'tex', data: '0.1', added: 5 }); s.put({ id: 'b', name: 'File', kind: 'file', data: new TextEncoder().encode(XML).buffer, added: 6 }); }; r.onsuccess = () => ok(r.result); });
    d.close();
  }, XML);
  await page.goto(base + '/FretFall/');
  await page.waitForSelector('#old:not([hidden])');
  assert.match(await page.locator('#oldText').innerText(), /Found 3 songs/);
  await page.locator('#btnOld').click();
  await page.waitForFunction(() => /Brought in 2 guitar songs and 1 piano song\./.test(document.getElementById('msg').textContent));
  assert.deepEqual((await songs(page)).map(s => s.instrument + ' ' + s.fileName).sort(), ['guitar File.xml', 'guitar Riff.tex', 'piano Old tune.mid']);
  await page.waitForSelector('#old', { state: 'hidden' });
  assert.equal(await page.evaluate(() => FFOldSongs.count()), 3, 'the old copies are still there');
  await clean(page);
  const fresh = await open('');
  await fresh.waitForTimeout(500);
  assert.ok(await fresh.locator('#old').isHidden());
  assert.ok(!(await fresh.evaluate(async () => (await indexedDB.databases()).map(d => d.name))).includes('tabbuddy'), 'looking doesn\'t create an empty Tab Buddy database');
  await clean(fresh);
});
test('the old apps\' songs, settings and offline files are left alone', async () => {
  const page = await open('/blank');
  await page.evaluate(async () => {
    localStorage.setItem('keyfall.songs.v1', '[{"id":"k","name":"K","b64":"AAAA"}]'); localStorage.setItem('tabbuddy.prefs', '{"speed":70}');
    const d = await new Promise(ok => { const r = indexedDB.open('tabbuddy', 1); r.onupgradeneeded = () => r.result.createObjectStore('songs', { keyPath: 'id' }).put({ id: 't', name: 'T', kind: 'tex', data: 'x' }); r.onsuccess = () => ok(r.result); });
    d.close();
    await (await caches.open('tabbuddy-v1')).put('/x', new Response('t')); await (await caches.open('keyfall-v2')).put('/y', new Response('k'));
  });
  for (const p of ['', 'guitar/index.html', 'piano/index.html']) { await page.goto(base + '/FretFall/' + p); await page.evaluate(() => navigator.serviceWorker.ready); await page.waitForTimeout(500); }
  const now = await page.evaluate(async () => {
    const d = await new Promise(ok => { const r = indexedDB.open('tabbuddy'); r.onsuccess = () => ok(r.result); });
    const all = await new Promise(ok => { const r = d.transaction('songs').objectStore('songs').getAll(); r.onsuccess = () => ok(r.result); });
    return { all, v: d.version, k: localStorage.getItem('keyfall.songs.v1'), t: localStorage.getItem('tabbuddy.prefs'), c: (await caches.keys()).sort() };
  });
  assert.deepEqual(now, { all: [{ id: 't', name: 'T', kind: 'tex', data: 'x' }], v: 1, k: '[{"id":"k","name":"K","b64":"AAAA"}]', t: '{"speed":70}', c: ['fretfall-v1', 'keyfall-v2', 'tabbuddy-v1'] });
  await clean(page);
});

test('everything opens with no internet, even sides not opened before', async () => {
  const page = await open('');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.evaluate(() => FFLibrary.add({ instrument: 'guitar', title: 'Offline song', ext: 'tex', data: new TextEncoder().encode('\\title "Offline song"\n.\n0.1 1.1') }));
  await page.context().setOffline(true);
  await page.goto(base + '/FretFall/guitar/index.html');
  await guitarReady(page);
  await page.waitForFunction(() => document.getElementById('play').style.opacity === '1', null, { timeout: 30000 });
  await page.locator('#btnSongs').click(); await page.locator('#mine .item .t').click();
  await page.waitForFunction(() => /Offline song/.test(document.getElementById('songTitle').textContent));
  await page.goto(base + '/FretFall/piano/index.html');
  await page.waitForFunction(() => /notes, about/.test(document.getElementById('songInfo').textContent));
  await clean(page);
});
