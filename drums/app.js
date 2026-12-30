// FretFall's Drums side, the page. Uses the shared library and sounds, the piano side's MIDI reader (piano/core.js),
// and core.js for pads and drum tabs. No mic here: it can't tell real drums apart well enough.
{
  'use strict';
  const $ = id => document.getElementById(id);
  const L = window.FFLibrary, S = window.FFSound, PADS = Drums.PADS;
  const store = {
    get() { try { return JSON.parse(localStorage.getItem('fretfall.drums')) || {}; } catch (e) { return {}; } },
    set(v) { try { localStorage.setItem('fretfall.drums', JSON.stringify(v)); } catch (e) { /* storage may be off */ } }
  };
  const prefs = Object.assign({ wait: false, click: true, sound: true, tempo: 1, last: 'b:rock' }, store.get());
  const save = () => store.set(prefs);

  // ---------- beats and songs ----------
  let songs = [], song = null, play = { hits: [], beat: 0.6, length: 0 }, groups = [], pads = PADS;
  async function loadSongs() {
    let mine = [];
    try { mine = L.newestFirst(await L.all('drums')); } catch (e) { $('songMsg').textContent = 'This browser isn\'t letting FretFall keep songs. Private windows often block it.'; }
    songs = [...mine.map(u => ({ key: 'u:' + u.id, id: u.id, name: u.title, group: 'Your beats and songs', about: u.ext === 'txt' ? 'Drum tab' : 'MIDI file',
      read: () => u.ext === 'txt' ? Drums.readTab(new TextDecoder().decode(u.data), u.tempo || 90) : Drums.fromMidi(parseMidi(u.data, true).hits) })),
    ...Drums.BEATS.map(b => ({ key: 'b:' + b.id, name: b.name, group: 'Starter beats', about: b.about + ' ' + b.bpm + ' beats a minute.', read: () => Drums.readTab(b.tab, b.bpm) }))];
  }
  function drawSongs() {
    const box = $('songList'); box.replaceChildren(); let g = '';
    for (const s of songs) {
      if (s.group !== g) { g = s.group; const h = document.createElement('h3'); h.textContent = g; box.append(h); }
      const row = document.createElement('div'); row.className = 'song' + (song === s ? ' cur' : '');
      const b = document.createElement('button'); b.type = 'button'; b.className = 'open';
      const n = document.createElement('b'); n.textContent = s.name; const a = document.createElement('span'); a.textContent = s.about; b.append(n, a);
      b.addEventListener('click', () => { openSong(s); shut(); }); row.append(b);
      if (s.id) {
        const x = document.createElement('button'); x.type = 'button'; x.className = 'x'; x.textContent = 'Remove'; let sure = false;
        x.addEventListener('click', async () => {
          if (!sure) { sure = true; x.textContent = 'Sure?'; setTimeout(() => { sure = false; x.textContent = 'Remove'; }, 3000); return; }
          await L.remove(s.id); await loadSongs(); if (song && song.key === s.key) openSong(songs.find(q => q.key === 'b:rock')); drawSongs();
        });
        row.append(x);
      }
      box.append(row);
    }
  }
  function openSong(s) {
    let r; try { r = s.read(); if (!r.hits.length) throw new Error('empty'); } catch (e) { say('That one couldn\'t be opened.'); return; }
    song = s; prefs.last = s.key; save(); if (s.id) L.markOpened(s.id);
    play = Drums.repeat(r, 24);
    groups = [];
    for (const h of play.hits) { const g = groups[groups.length - 1]; const x = { pad: h.pad, start: h.start, done: false, miss: false }; if (g && h.start - g[0].start < 0.03) { if (!g.some(q => q.pad === h.pad)) g.push(x); } else groups.push([x]); }
    const used = new Set(play.hits.map(h => h.pad));
    pads = PADS.filter(p => used.has(p.id));
    $('songName').textContent = s.name;
    restart(); layout(); say('Press Start. You get four clicks first.');
  }
  let sayTimer = 0;
  function say(t, ms) { clearTimeout(sayTimer); $('msg').textContent = t; if (ms) sayTimer = setTimeout(() => { $('msg').textContent = ''; }, ms); }

  // ---------- playing ----------
  const SOON = 0.16, TIGHT = 0.06; // seconds either side that count as a hit, and as right on time
  let playing = false, demo = false, free = false, time = 0, at = 0, hits = 0, tight = 0, missed = 0, extra = 0, beatNo = 0, last = 0;
  const lit = new Map(), marks = [];
  function restart() {
    for (const g of groups) for (const n of g) { n.done = false; n.miss = false; }
    at = 0; hits = 0; tight = 0; missed = 0; extra = 0; playing = false;
    time = -4 * play.beat - 0.05; beatNo = -4; stats(); label(); awake(false);
  }
  function label() { $('play').textContent = playing ? 'Pause' : 'Start'; }
  function score() { const n = hits + missed; return n ? Math.round(100 * hits / n) : 0; }
  function stats() { $('stats').textContent = free ? 'Tap to pick a beat' : hits + missed ? 'Hit ' + hits + ' · Missed ' + missed + ' · On time ' + (hits ? Math.round(100 * tight / hits) : 0) + '%' : 'Tap to change beat'; }
  function start(v) {
    if (v && free) { free = false; openSong(song); }
    if (v && at >= groups.length) restart();
    playing = v; last = performance.now(); label(); awake(v); if (v) say('');
  }
  const glow = (pad, color) => { const now = performance.now(); lit.set(pad, { color, since: now, until: now + 220 }); };
  function strike(pad, quiet) {
    if (!quiet) S.drum(pad);
    glow(pad, '#fff');
    if (!playing || demo || free) return;
    // The closest hit on this pad that is still open
    const wait = prefs.wait, now = time; let best = null, gap = SOON * Math.max(1, prefs.tempo);
    for (let i = Math.max(0, at - 6); i < groups.length && groups[i][0].start < now + 0.5; i++) for (const n of groups[i]) {
      const d = Math.abs(n.start - now); if (n.pad === pad && !n.done && !n.miss && d <= gap) { best = n; gap = d; }
    }
    if (!best) { extra++; if (groups[at] && now > -SOON) { glow(pad, '#ff5a36'); } return; }
    best.done = true; hits++;
    const real = gap / prefs.tempo, on = wait || real <= TIGHT; if (on) tight++;
    marks.push({ pad, text: on ? 'On time' : best.start > now ? 'Early' : 'Late', good: on, at: performance.now() });
    glow(pad, '#4fdc8f'); stats();
  }

  // ---------- drawing ----------
  const cv = $('cv'), c = cv.getContext('2d'); let W = 0, H = 0, line = 0, padTop = 0;
  function layout() {
    const r = cv.getBoundingClientRect(), dpr = Math.min(3, devicePixelRatio || 1);
    W = r.width; H = r.height; cv.width = W * dpr; cv.height = H * dpr; c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const show = free ? PADS.length : pads.length, padH = Math.min(H * (H < 420 ? 0.42 : 0.34), Math.max(120, W / show * 1.15));
    padTop = H - padH; line = padTop - 4;
  }
  addEventListener('resize', layout); if (window.ResizeObserver) new ResizeObserver(layout).observe($('stage'));
  const shown = () => (free ? PADS : pads);
  // Just playing uses the whole screen: a kit in two rows
  function boxes() {
    const list = shown(), g = 6;
    if (!free) { const w = W / list.length; return list.map((p, i) => ({ p, x: i * w + g / 2, y: padTop, w: w - g, h: H - padTop - g })); }
    const top = H < 420 ? 58 : g, rows = [['crash', 'tom', 'floor', 'ride'], ['hat', 'snare', 'kick']], h = (H - top) / 2;
    return rows.flatMap((row, r) => row.map((id, i) => ({ p: PADS.find(q => q.id === id), x: i * W / row.length + g / 2, y: top + r * h, w: W / row.length - g, h: h - g })));
  }
  function box(x, y, w, h, r) { r = Math.max(0, Math.min(r, w / 2, h / 2)); c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
  function text(s, x, y, size, color) { c.fillStyle = color; c.font = '800 ' + size + 'px Archivo, system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(s, x, y); }
  function draw(now) {
    c.clearRect(0, 0, W, H);
    const bs = boxes(), pps = Math.max(110, line / 2.4);
    if (!free) {
      // beat lines, stronger at the start of each bar
      for (let b = Math.ceil(Math.max(0, time - 0.1) / play.beat); b * play.beat < time + line / pps + 0.1 && b * play.beat <= play.length; b++) { const y = line - (b * play.beat - time) * pps; c.fillStyle = b % 4 ? 'rgba(244,233,222,.10)' : 'rgba(244,233,222,.28)'; c.fillRect(0, y - 1, W, 2); }
      for (let i = Math.max(0, at - 10); i < groups.length; i++) {
        const y = line - (groups[i][0].start - time) * pps; if (y < -30) break;
        for (const n of groups[i]) {
          if (n.done || y > line + 30) continue;
          const b = bs.find(q => q.p.id === n.pad); c.globalAlpha = n.miss ? 0.3 : 1; c.fillStyle = b.p.color;
          const h = n.pad === 'kick' ? 26 : 22, w = Math.min(b.w - 4, 130); box(b.x + (b.w - w) / 2, y - h / 2, w, h, 11); c.fill(); c.globalAlpha = 1;
        }
      }
      c.fillStyle = 'rgba(244,233,222,.85)'; c.fillRect(0, line - 2, W, 4);
    }
    const next = playing && prefs.wait && groups[at] && time >= groups[at][0].start - 0.02 ? new Set(groups[at].filter(n => !n.done).map(n => n.pad)) : new Set();
    for (const b of bs) {
      const f = lit.get(b.p.id), on = f && now < f.until, k = on ? 3 : 0, y = b.y + 8, h = b.h - 8;
      c.fillStyle = 'rgba(0,0,0,.35)'; box(b.x + 2, y + 5, b.w - 4, h, 20); c.fill();
      c.fillStyle = on ? f.color : '#3a2621'; box(b.x + k, y + k, b.w - 2 * k, h - 2 * k, 20); c.fill();
      c.strokeStyle = b.p.color; c.lineWidth = next.has(b.p.id) ? 9 : 4; box(b.x + 3 + k, y + 3 + k, b.w - 6 - 2 * k, h - 6 - 2 * k, 17); c.stroke();
      const parts = b.w < 120 ? b.p.name.split(' ') : [b.p.name], s = Math.min(22, b.w * (b.w < 120 ? 0.225 : 0.17));
      parts.forEach((t, i) => text(t, b.x + b.w / 2, y + h / 2 + (i - (parts.length - 1) / 2) * s * 1.1, s, on ? '#1b1211' : '#f4e9de'));
    }
    while (marks.length && now - marks[0].at > 500) marks.shift();
    for (const m of marks) { const b = bs.find(q => q.p.id === m.pad); if (!b) continue; const p = (now - m.at) / 500; c.globalAlpha = 1 - p; text(m.text, b.x + b.w / 2, line - 30 - p * 20, Math.min(17, b.w * 0.22), m.good ? '#4fdc8f' : '#ffc04d'); c.globalAlpha = 1; }
  }
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (playing) {
      const g = groups[at]; let next = time + dt * prefs.tempo;
      if (demo) { while (groups[at] && next >= groups[at][0].start) { for (const n of groups[at]) { n.done = true; S.drum(n.pad); glow(n.pad, '#fff'); } at++; } }
      else if (prefs.wait) { while (groups[at] && groups[at].every(n => n.done)) at++; if (groups[at]) next = Math.min(next, groups[at][0].start); }
      else while (groups[at] && (groups[at].every(n => n.done) || next > groups[at][0].start + SOON * Math.max(1, prefs.tempo))) { for (const n of groups[at]) if (!n.done) { n.miss = true; missed++; } at++; stats(); }
      time = next;
      while (beatNo * play.beat <= time && beatNo * play.beat < play.length) { if (beatNo < 0 || (prefs.click && song.key[0] === 'b') || (prefs.click && play.bars)) S.click(beatNo % 4 === 0); beatNo++; }
      if (at >= groups.length && time > play.length) {
        start(false);
        if (demo) { setDemo(false); restart(); say('That\'s how it goes. Your turn!'); }
        else say(score() + '% hit, ' + (hits ? Math.round(100 * tight / hits) : 0) + '% right on time.' + (score() >= 90 && !prefs.wait ? ' Try it a bit faster!' : ' Press Start to go again.'));
      }
    }
    draw(now); requestAnimationFrame(frame);
  }

  // ---------- hands, keys and USB ----------
  cv.addEventListener('pointerdown', e => {
    e.preventDefault(); S.wake();
    const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    const b = boxes().find(q => x >= q.x - 3 && x < q.x + q.w + 3 && (free ? y >= q.y && y < q.y + q.h + 6 : y > line - 40));
    if (b) strike(b.p.id);
  });
  cv.addEventListener('touchstart', e => e.preventDefault(), { passive: false });
  cv.addEventListener('contextmenu', e => e.preventDefault());
  const KEYS = { ' ': 'kick', b: 'kick', s: 'snare', d: 'snare', j: 'hat', k: 'hat', c: 'crash', t: 'tom', y: 'floor', l: 'ride' };
  addEventListener('keydown', e => {
    if (e.key === 'Escape') { shut(); return; }
    if (e.repeat || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || document.querySelector('.sheet.open')) return;
    const p = KEYS[e.key.toLowerCase()]; if (p) { e.preventDefault(); S.wake(); strike(p); }
  });
  $('usb').addEventListener('click', async () => {
    S.wake();
    if (!navigator.requestMIDIAccess) { say('This browser can\'t connect a USB kit. Tap the pads, or use Chrome on Android or a computer.', 6000); return; }
    try {
      const a = await navigator.requestMIDIAccess();
      const hook = () => {
        const names = [];
        for (const i of a.inputs.values()) { names.push(i.name); i.onmidimessage = e => { const [st, n, v] = e.data; if ((st & 0xf0) === 0x90 && v > 0) { const p = Drums.padOfMidi(n); if (p) strike(p, true); } }; } // a kit makes its own sound
        $('usb').textContent = names.length ? 'USB on' : 'USB kit';
        say(names.length ? 'Connected: ' + names.join(', ') : 'No kit found. Plug it in, turn it on, then tap USB kit again.', 5000);
      };
      a.onstatechange = hook; hook();
    } catch (e) { say('Your browser blocked the USB kit. Allow MIDI for this page, then try again.', 6000); }
  });

  // ---------- buttons and sheets ----------
  function setDemo(v) { demo = v; $('demo').setAttribute('aria-pressed', String(v)); }
  $('play').addEventListener('click', () => { S.wake(); start(!playing); });
  $('restart').addEventListener('click', () => { if (free) { free = false; openSong(song); } restart(); say(''); });
  $('demo').addEventListener('click', () => { S.wake(); if (demo) { setDemo(false); restart(); return; } if (free) { free = false; openSong(song); } restart(); setDemo(true); start(true); });
  for (const k of ['wait', 'click', 'sound']) $(k).addEventListener('click', () => { prefs[k] = !prefs[k]; save(); showPrefs(); });
  const setTempo = v => { prefs.tempo = Math.max(0.4, Math.min(1.5, Math.round(v * 20) / 20)); save(); showPrefs(); };
  $('slower').addEventListener('click', () => setTempo(prefs.tempo - 0.05)); $('faster').addEventListener('click', () => setTempo(prefs.tempo + 0.05));
  function showPrefs() { for (const k of ['wait', 'click', 'sound']) $(k).setAttribute('aria-pressed', String(prefs[k])); $('tempo').textContent = Math.round(prefs.tempo * 100) + '%'; S.setOn(prefs.sound); }
  let lock = null;
  async function awake(on) {
    try {
      if (on && 'wakeLock' in navigator && !lock) { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); }
      else if (!on && lock) { await lock.release(); lock = null; }
    } catch (e) { lock = null; }
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'visible') start(false); });
  function open(id) { if (playing) start(false); document.querySelectorAll('.sheet').forEach(s => s.classList.toggle('open', s.id === id)); $(id).querySelector('[data-close]').focus(); }
  function shut() { document.querySelectorAll('.sheet').forEach(s => s.classList.remove('open')); }
  document.querySelectorAll('.sheet').forEach(s => s.addEventListener('click', e => { if (e.target === s || e.target.hasAttribute('data-close')) shut(); }));
  $('songBtn').addEventListener('click', () => { $('songMsg').textContent = ''; drawSongs(); open('songSheet'); });
  $('writeBtn').addEventListener('click', () => open('writeSheet'));
  $('freeBtn').addEventListener('click', () => { restart(); setDemo(false); free = true; $('songName').textContent = 'Just playing'; stats(); layout(); say(''); shut(); });
  $('fileBtn').addEventListener('click', () => $('file').click());
  async function show(id) { await loadSongs(); const s = songs.find(q => q.id === id); if (s) { free = false; openSong(s); } }
  $('file').addEventListener('change', async e => {
    const files = [...e.target.files], bad = []; e.target.value = ''; let id = null;
    for (const f of files) {
      try { const data = await f.arrayBuffer(); if (!Drums.fromMidi(parseMidi(data, true).hits).hits.length) throw new Error('none'); id = (await L.add({ instrument: 'drums', title: L.stemOf(f.name), fileName: f.name, ext: L.extOf(f.name) || 'mid', data })).song.id; }
      catch (x) { bad.push(f.name); }
    }
    if (id) await show(id);
    if (bad.length) { drawSongs(); $('songMsg').textContent = 'No drums found in: ' + bad.join(', ') + '.'; } else if (id) shut();
  });
  $('wSave').addEventListener('click', async () => {
    const text = $('wText').value, bpm = Number($('wBpm').value) || 90, r = Drums.readTab(text, bpm);
    if (!r.hits.length) { $('wMsg').textContent = 'No drum lines found. Each line needs a drum name and a bar, like HH|x-x-x-x-|'; return; }
    const title = $('wName').value.trim() || 'My beat';
    try {
      const { song: s } = await L.add({ instrument: 'drums', title, tempo: bpm, ext: 'txt', fileName: L.safeName(title) + '.txt', data: new TextEncoder().encode(text) });
      $('wText').value = ''; $('wName').value = ''; $('wMsg').textContent = ''; await show(s.id); shut();
    } catch (x) { $('wMsg').textContent = 'That beat couldn\'t be saved. This device may be out of room.'; }
  });

  window.fretfallDrums = { get now() { return { time, at, hits, tight, missed, playing, groups, boxes: boxes(), free }; } }; // for the tests
  showPrefs();
  loadSongs().then(() => { openSong(songs.find(s => s.key === prefs.last) || songs.find(s => s.key === 'b:rock')); requestAnimationFrame(frame); });
}
