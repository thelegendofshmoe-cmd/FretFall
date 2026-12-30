// The tile game, the thinking part: turns any piano song into tiles in four lanes.
// Uses buildGroups() from core.js. No page access in here, so it can be tested on its own.

const LANES = 4;
const middle = (list, at) => { const s = list.slice().sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(s.length * at))]; };

// notes: [{midi, start, len}] in seconds.
// Returns { tiles, beat (usual gap between tiles), tight (a short gap), base (starting speed), length }.
// A tile: { t, lane, hold (seconds, 0 for a tap), notes: [{midi, dt, len}] }. Tapping it plays its notes.
function makeTiles(notes) {
  const minGap = 0.16;
  const tiles = [];
  for (const g of buildGroups(notes.slice().sort((a, b) => a.start - b.start || a.midi - b.midi))) {
    const t = g[0].start, last = tiles[tiles.length - 1];
    // Too quick to tap: these notes ride along with the tile before, so the music stays whole
    if (last && t - last.t < minGap - 0.001) { for (const n of g) last.notes.push({ midi: n.midi, dt: n.start - last.t, len: n.len }); continue; }
    const top = g.reduce((a, b) => (b.midi > a.midi ? b : a));
    tiles.push({ t, top: top.midi, len: Math.max(...g.map(n => n.len)), notes: g.map(n => ({ midi: n.midi, dt: n.start - t, len: n.len })) });
  }
  if (!tiles.length) return null;
  const gaps = tiles.slice(1).map((x, i) => x.t - tiles[i].t);
  const beat = gaps.length ? middle(gaps, 0.5) : 0.5, tight = gaps.length ? middle(gaps, 0.12) : 0.5;

  let prev = null, same = 0;
  tiles.forEach((x, i) => {
    const gap = i < gaps.length ? gaps[i] : Math.max(x.len, beat);
    const long = Math.min(x.len, gap);
    x.hold = long >= beat * 1.6 && long >= 0.6 ? long - beat * 0.35 : 0;
    // Higher notes step right, lower notes step left; the edges bounce back
    if (!prev) x.lane = 1;
    else {
      const d = x.top - prev.top;
      if (!d && same < 1 && !prev.hold && x.t - prev.t >= beat * 0.95) { x.lane = prev.lane; same++; }
      else {
        const step = Math.abs(d) > 4 ? 2 : 1, dir = d > 0 ? 1 : d < 0 ? -1 : (i % 2 ? 1 : -1);
        let to = prev.lane + dir * step;
        if (to < 0 || to >= LANES) to = prev.lane - dir * step;
        if (to < 0 || to >= LANES) to = prev.lane - dir;
        x.lane = to; same = 0;
      }
    }
    prev = x;
  });
  // Slow songs start a little quicker so they're still a game. Fast ones keep their own speed.
  const base = Math.min(1.8, Math.max(1, beat / 0.42));
  const last = tiles[tiles.length - 1];
  return { tiles, beat, tight, base, length: last.t - tiles[0].t + Math.max(beat, last.hold + beat * 0.35) };
}

// Which tile does a tap in this lane hit? Tiles go in order, but two quick ones may be tapped nearly together.
// waiting: tiles not tapped yet, soonest first, only those on screen. Returns the tile, or null for a wrong tap.
function pickTile(waiting, lane, rate) {
  const a = waiting[0], b = waiting[1];
  if (!a) return undefined; // nothing on screen: not a mistake
  if (a.lane === lane) return a;
  if (b && b.lane === lane && (b.t - a.t) / rate < 0.25) return b;
  return null;
}
