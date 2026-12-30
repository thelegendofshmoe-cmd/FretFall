// FretFall's tile game, the page. Uses core.js (songs, MIDI files), game-core.js (tiles) and the shared song library.
{
  'use strict';
  const $ = id => document.getElementById(id);
  const L = window.FFLibrary;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const store = {
    get(k, d) { try { const v = localStorage.getItem('fretfall.game.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('fretfall.game.' + k, JSON.stringify(v)); } catch (e) { /* storage may be off */ } }
  };
  const prefs = Object.assign({ mode: 'song', speed: 1, sound: true }, store.get('prefs', {}));
  const best = store.get('best', {}); // "song key|mode" -> score
  const PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4.5v15l12-7.5z"/></svg>';
  const HEART = '<path d="M12 20.5C5 15.5 2.5 12 2.5 8.4A4.9 4.9 0 0 1 12 6.7a4.9 4.9 0 0 1 9.5 1.7c0 3.6-2.5 7.1-9.5 12.1z"/>';
  const COLORS = ['#ff5a36', '#ffc04d', '#45d0bf', '#f4e9de'];

  // ---------- sound ----------
  let ac = null, out = null;
  function wakeSound() {
    if (!prefs.sound) return;
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ac = new AC();
      out = ac.createDynamicsCompressor();
      out.connect(ac.destination);
    }
    if (ac.state !== 'running') ac.resume().catch(() => {});
  }
  function playNote(midi, wait, len, loud) {
    const t = ac.currentTime + Math.max(0, wait), f = 440 * Math.pow(2, (midi - 69) / 12), dur = Math.max(0.5, Math.min(len + 0.5, 2.6));
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(loud, t + 0.006);
    g.gain.exponentialRampToValueAtTime(loud * 0.35, t + Math.min(0.25, dur / 2));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(out);
    for (const [type, times, level] of [['triangle', 1, 1], ['sine', 2, 0.35], ['sine', 3, 0.1]]) {
      const o = ac.createOscillator(), v = ac.createGain();
      o.type = type; o.frequency.value = f * times; v.gain.value = level;
      o.connect(v); v.connect(g); o.start(t); o.stop(t + dur + 0.05);
    }
  }
  function playTile(x, rate) {
    if (!prefs.sound || !ac) return;
    const loud = 0.4 / Math.sqrt(Math.min(6, x.notes.length));
    for (const n of x.notes.slice(0, 16)) playNote(n.midi, n.dt / rate, n.len / rate, loud);
  }
  function thud() {
    if (!prefs.sound || !ac) return;
    const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime;
    o.type = 'square'; o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(60, t + 0.25);
    g.gain.setValueAtTime(0.18, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.3);
  }
  function showSound() {
    for (const id of ['sound', 'cardSound']) { $(id).textContent = prefs.sound ? 'Sound on' : 'Sound off'; $(id).setAttribute('aria-pressed', String(prefs.sound)); }
  }
  for (const id of ['sound', 'cardSound']) $(id).addEventListener('click', () => {
    prefs.sound = !prefs.sound; store.set('prefs', prefs); showSound();
    if (prefs.sound) wakeSound(); else if (ac) ac.suspend().catch(() => {});
  });

  // ---------- menu ----------
  let songs = []; // { key, name, notes() }
  async function loadSongs() {
    songs = BUILT_IN.map(b => ({ key: 'b:' + b.id, name: b.name, notes: () => builtInToSong(b).parts[0].notes }));
    // The liveliest starters first
    const first = ['mountain', 'cancan', 'turkish', 'jingle'];
    const rank = s => { const i = first.indexOf(s.key.slice(2)); return i < 0 ? 99 : i; };
    songs.sort((a, b) => rank(a) - rank(b));
    try {
      const mine = L.newestFirst(await L.all('piano'));
      songs = mine.map(u => ({ key: 'h:' + u.hash, name: u.title, mine: true, notes: () => parseMidi(u.data).parts.flatMap(p => p.notes) })).concat(songs);
    } catch (e) { /* no storage here: the starter songs still work */ }
  }
  function drawMenu() {
    for (const b of document.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === prefs.mode));
    for (const b of document.querySelectorAll('[data-speed]')) b.setAttribute('aria-pressed', String(Number(b.dataset.speed) === prefs.speed));
    $('songs').replaceChildren(...songs.map(s => {
      const b = document.createElement('button'); b.type = 'button';
      const t = document.createElement('div'); t.className = 't';
      const n = document.createElement('b'); n.textContent = s.name;
      const m = document.createElement('span'), top = best[s.key + '|' + prefs.mode];
      m.textContent = s.bad ? 'This one can\'t be made into tiles.' : (top ? 'Best ' + top.toLocaleString() : 'Not played yet') + (s.mine ? ' · your song' : '');
      t.append(n, m);
      const i = document.createElement('i'); i.innerHTML = PLAY;
      b.append(t, i);
      b.addEventListener('click', () => { wakeSound(); start(s); });
      return b;
    }));
  }
  for (const b of document.querySelectorAll('[data-mode]')) b.addEventListener('click', () => { prefs.mode = b.dataset.mode; store.set('prefs', prefs); drawMenu(); });
  for (const b of document.querySelectorAll('[data-speed]')) b.addEventListener('click', () => { prefs.speed = Number(b.dataset.speed); store.set('prefs', prefs); drawMenu(); });

  // ---------- the game ----------
  const cv = $('cv'), c = cv.getContext('2d');
  let W = 0, H = 0, hitY = 0, tileH = 0, pps = 0; // pps: pixels per second of song
  let G = null; // the game being played
  // state: 'ready' (first tile waits), 'play', 'pause', 'over'

  function layout() {
    const r = cv.getBoundingClientRect(), dpr = Math.min(3, devicePixelRatio || 1);
    W = r.width; H = r.height;
    cv.width = W * dpr; cv.height = H * dpr; c.setTransform(dpr, 0, 0, dpr, 0, 0);
    hitY = H * 0.76;
    if (!G) return;
    // Room for the closest tiles, but never less than about a second's warning, and never a crawl
    const want = Math.max(80, Math.min(150, H * 0.17)), S = G.song, base = S.base * G.speed;
    pps = Math.min(hitY / (0.95 * base), Math.max(hitY / (2.3 * base), want * 1.06 / S.tight));
    tileH = Math.max(52, Math.min(want, S.tight * pps * 0.96));
  }
  addEventListener('resize', layout);
  if (window.ResizeObserver) new ResizeObserver(() => layout()).observe($('game'));

  function start(s) {
    let song = null;
    try { song = makeTiles(s.notes()); } catch (e) { /* unreadable */ }
    if (!song) { s.bad = true; drawMenu(); return; }
    G = { from: s, song, mode: prefs.mode, speed: prefs.speed, state: 'ready', tiles: [], lap: 0, laps: [], next: 0,
      lives: prefs.mode === 'song' ? 3 : 1, score: 0, streak: 0, longest: 0, hits: 0, perfect: 0, marks: [], bad: 0, wrongUntil: 0, safeUntil: 0, shake: 0 };
    addLap();
    // Endless always has the next lap ready. In Song mode, very short songs repeat so a round lasts about half a minute.
    if (G.mode === 'endless') addLap();
    else while (G.laps.length < 3 && G.laps.length * song.length / song.base < 28) addLap();
    G.pos = G.tiles[0].t; G.rate = song.base * G.speed;
    $('menu').hidden = true; $('game').hidden = false; $('card').hidden = true;
    layout(); drawHud(); awake(true);
    last = performance.now();
    if (!looping) { looping = true; requestAnimationFrame(frame); }
  }
  function addLap() {
    const at = G.laps.length ? G.laps[G.laps.length - 1] + G.song.length : G.song.tiles[0].t;
    const shift = at - G.song.tiles[0].t;
    G.laps.push(at);
    for (const x of G.song.tiles) G.tiles.push({ t: x.t + shift, lane: x.lane, hold: x.hold, notes: x.notes, done: false, missed: false, finger: null, held: 0 });
  }
  // Each lap of Endless is 12% faster
  const speedNow = () => G.song.base * G.speed * Math.pow(1.12, G.lap);
  const yOf = t => hitY - (t - G.pos) * pps; // the middle of a tile's head

  function drawHud() {
    $('score').textContent = G.score.toLocaleString();
    $('lives').innerHTML = G.mode === 'song' ? [0, 1, 2].map(i => '<svg viewBox="0 0 24 24"' + (i < G.lives ? '' : ' class="gone"') + '>' + HEART + '</svg>').join('') : 'Lap ' + (G.lap + 1);
    $('lives').setAttribute('aria-label', G.mode === 'song' ? G.lives + ' lives left' : 'Lap ' + (G.lap + 1));
  }
  function call(text) { const e = $('call'); e.textContent = text; e.classList.remove('on'); void e.offsetWidth; e.classList.add('on'); }

  function waiting() {
    const list = [];
    for (let i = G.next; i < G.tiles.length && list.length < 2; i++) {
      const x = G.tiles[i];
      if (yOf(x.t) + tileH / 2 < 0) break; // not on screen yet
      if (!x.done && !x.missed) list.push(x);
    }
    return list;
  }
  function press(lane, finger) {
    if (!G || (G.state !== 'ready' && G.state !== 'play')) return;
    const now = performance.now(), x = pickTile(waiting(), lane, G.rate);
    if (G.state === 'ready') { if (!x || x !== G.tiles[0]) return; G.state = 'play'; last = now; }
    if (x === undefined) return;
    if (x === null) { if (now > G.wrongUntil) { G.marks.push({ lane, bad: true, at: now }); lose('Wrong tile'); } return; }
    x.done = true;
    const off = Math.abs(x.t - G.pos) / G.rate, perfect = off < 0.1;
    G.hits++; G.streak++; G.longest = Math.max(G.longest, G.streak);
    if (perfect) G.perfect++;
    G.score += Math.round((perfect ? 100 : 50) * (G.rate / G.song.base));
    if (x.hold) x.finger = finger;
    G.marks.push({ lane, at: now, perfect, y: Math.min(yOf(x.t), H - tileH / 2) });
    playTile(x, G.rate);
    if (G.streak % 25 === 0) call(G.streak + ' in a row');
    drawHud();
  }
  function release(finger) { if (G) for (const x of G.tiles.slice(Math.max(0, G.next - 8), G.next + 8)) if (x.finger === finger) x.finger = null; }

  function lose(why) {
    G.streak = 0; G.lives--; G.wrongUntil = performance.now() + 500; G.safeUntil = performance.now() + 900; // a moment to catch up
    G.shake = calm ? 0 : 1;
    thud();
    if (navigator.vibrate) try { navigator.vibrate(60); } catch (e) { /* not allowed here */ }
    drawHud();
    if (G.lives <= 0) finish(why, false); else call(why);
  }
  function finish(why, won) {
    G.state = 'over'; awake(false);
    const key = G.from.key + '|' + G.mode, old = best[key] || 0, record = G.score > old;
    if (record) { best[key] = G.score; store.set('best', best); }
    const pc = G.hits ? Math.round(100 * G.perfect / G.hits) : 0;
    setTimeout(() => card(won ? 'You played it all!' : why === 'Wrong tile' ? 'Wrong tile' : 'One got away',
      G.score.toLocaleString(),
      (record && G.score ? 'New best score! ' : 'Best ' + old.toLocaleString() + '. ') + G.hits + ' tiles, ' + pc + '% perfect' + (G.mode === 'endless' ? ', lap ' + (G.lap + 1) : '') + '.',
      'Play again'), won ? 700 : 550);
  }
  function card(h, big, text, go) {
    $('cardH').textContent = h; $('cardBig').textContent = big; $('cardText').textContent = text; $('again').textContent = go;
    $('card').hidden = false; $('again').focus({ preventScroll: true });
  }
  function pause() {
    if (!G || G.state !== 'play') { if (G && G.state === 'ready') leave(); return; }
    G.state = 'pause'; awake(false);
    for (const x of G.tiles) x.finger = null;
    card('Paused', '', G.from.name, 'Keep playing');
  }
  let counting = 0;
  $('again').addEventListener('click', () => {
    wakeSound();
    if (G.state !== 'pause') { start(G.from); return; }
    $('card').hidden = true; awake(true);
    let n = 3; clearInterval(counting); call('3');
    counting = setInterval(() => {
      if (--n > 0) { call(String(n)); return; }
      clearInterval(counting);
      if (G && G.state === 'pause') { G.state = 'play'; last = performance.now(); }
    }, 700);
  });
  function leave() { clearInterval(counting); G = null; awake(false); $('game').hidden = true; $('menu').hidden = false; drawMenu(); }
  $('leave').addEventListener('click', leave);
  $('pause').addEventListener('click', pause);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') { clearInterval(counting); if (G && G.state === 'play') pause(); else if (G && G.state === 'pause') card('Paused', '', G.from.name, 'Keep playing'); }
  });

  // ---------- fingers and keys ----------
  cv.addEventListener('pointerdown', e => {
    e.preventDefault(); wakeSound();
    const r = cv.getBoundingClientRect();
    press(Math.max(0, Math.min(LANES - 1, Math.floor((e.clientX - r.left) / r.width * LANES))), e.pointerId);
  });
  for (const t of ['pointerup', 'pointercancel']) addEventListener(t, e => release(e.pointerId));
  cv.addEventListener('contextmenu', e => e.preventDefault());
  cv.addEventListener('touchstart', e => e.preventDefault(), { passive: false }); // no zoom or scroll on iPads
  addEventListener('touchend', wakeSound, { passive: true }); // iPads only allow sound after a finger lifts
  const KEYS = { d: 0, f: 1, j: 2, k: 3 };
  addEventListener('keydown', e => {
    if (!G || e.repeat) return;
    const lane = KEYS[e.key.toLowerCase()];
    if (lane !== undefined) { wakeSound(); press(lane, 'k' + lane); } else if (e.key === 'Escape') pause();
  });
  addEventListener('keyup', e => { const lane = KEYS[e.key.toLowerCase()]; if (lane !== undefined) release('k' + lane); });

  let lock = null;
  async function awake(on) {
    try {
      if (on && 'wakeLock' in navigator && !lock) { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); }
      else if (!on && lock) { await lock.release(); lock = null; }
    } catch (e) { lock = null; }
  }

  // ---------- every frame ----------
  let last = 0, looping = false;
  function step(dt, now) {
    G.rate += (speedNow() - G.rate) * Math.min(1, dt * 2);
    G.pos += dt * G.rate;
    if (G.mode === 'endless' && G.laps[G.lap + 1] !== undefined && G.pos >= G.laps[G.lap + 1] - G.song.beat) {
      G.lap++; addLap(); drawHud(); call('Faster!');
    }
    for (let i = Math.max(0, G.next - 4); i < G.tiles.length; i++) {
      const x = G.tiles[i];
      if (x.t > G.pos + 1) break;
      if (x.finger !== null && x.hold) { // points for as long as it's held
        const h = Math.max(0, Math.min(x.hold, G.pos - x.t));
        if (h > x.held) { G.points = (G.points || 0) + (h - x.held) * 60; x.held = h; }
        if (h >= x.hold) x.finger = null;
      }
    }
    if (G.points >= 1) { G.score += Math.floor(G.points); G.points %= 1; $('score').textContent = G.score.toLocaleString(); }
    while (G.next < G.tiles.length && (G.tiles[G.next].done || G.tiles[G.next].missed)) G.next++;
    const x = G.tiles[G.next];
    if (x && yOf(x.t) - tileH / 2 > H) { x.missed = true; G.streak = 0; if (now > G.safeUntil) { G.marks.push({ lane: x.lane, bad: true, at: now }); lose('Missed one'); return; } }
    if (!x && G.mode === 'song') { const z = G.tiles[G.tiles.length - 1]; if (G.pos > z.t + z.hold + 0.3) finish('', true); }
  }
  function box(x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2); c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  }
  function draw(now) {
    const lw = W / LANES;
    c.clearRect(0, 0, W, H);
    c.save();
    if (G.shake > 0) { c.translate(Math.sin(now / 18) * 7 * G.shake, 0); G.shake = Math.max(0, G.shake - 0.05); }
    // tap glow
    G.marks = G.marks.filter(m => now - m.at < 380);
    for (const m of G.marks) {
      c.globalAlpha = (1 - (now - m.at) / 380) * (m.bad ? 0.5 : 0.22);
      c.fillStyle = m.bad ? '#ff2d12' : COLORS[m.lane]; c.fillRect(m.lane * lw, 0, lw, H);
    }
    c.globalAlpha = 1;
    // strings between lanes, and the fret to aim for
    for (let i = 0; i <= LANES; i++) { c.fillStyle = '#6b4c35'; const w = 1 + i * 0.7; c.fillRect(Math.max(0, Math.min(W - w, i * lw - w / 2)), 0, w, H); }
    c.fillStyle = 'rgba(244,233,222,.75)'; c.fillRect(0, hitY - 2, W, 4);
    for (let i = Math.max(0, G.next - 12); i < G.tiles.length; i++) {
      const x = G.tiles[i], y = yOf(x.t), tail = x.hold * pps, topY = y - tileH / 2 - tail;
      if (y + tileH / 2 < 0) break;
      if (topY > H) continue;
      const left = x.lane * lw + 5, w = lw - 10;
      c.globalAlpha = x.done ? (x.finger !== null ? 1 : 0.16) : 1;
      c.fillStyle = x.missed ? '#ff2d12' : COLORS[x.lane];
      if (tail) { const a = c.globalAlpha; c.globalAlpha = a * 0.45; box(left, topY, w, tileH + tail, 16); c.fill(); c.globalAlpha = a; }
      box(left, y - tileH / 2, w, tileH, 16); c.fill();
      if (x.held > 0) { const h = x.held * pps; box(left, y - tileH / 2 - h, w, tileH + h, 16); c.fill(); }
      if (G.state === 'ready' && i === 0) {
        c.fillStyle = '#1b1211'; c.font = '800 ' + Math.min(24, lw * 0.24) + 'px Archivo, system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('Start', left + w / 2, y);
      }
    }
    c.globalAlpha = 1;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const m of G.marks) if (m.perfect) {
      const p = (now - m.at) / 380; c.globalAlpha = 1 - p; c.fillStyle = '#fff'; c.font = '800 18px Archivo, system-ui, sans-serif'; c.lineWidth = 5; c.lineJoin = 'round'; c.strokeStyle = '#1b1211';
      c.strokeText('Perfect', (m.lane + 0.5) * lw, m.y - tileH / 2 - 14 - p * 16);
      c.fillText('Perfect', (m.lane + 0.5) * lw, m.y - tileH / 2 - 14 - p * 16);
    }
    c.restore();
  }
  function frame(now) {
    if (!G) { looping = false; return; }
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now;
    if (G.state === 'play') step(dt, now);
    draw(now);
    requestAnimationFrame(frame);
  }

  window.fretfallGame = { get state() { return G; } }; // for the tests
  showSound();
  loadSongs().then(drawMenu);
}
